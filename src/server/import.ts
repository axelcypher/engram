import { unzipSync } from 'fflate';
import type { Beziehung, Eintrag, FachDeklaration, Manifest, Medium, Paket } from '../core/types.ts';
import { pruefeBereiche } from '../core/importpruefung.ts';
import { gleich, Importfehler, LISTE, liesPaket, mitSchemafehlern, nacheinander, type Ort, Probe, pruefeGanz, pruefeTon, SATZARTEN, type Satz, schreibe, sperre } from './bestand.ts';
import { type Db, transaktion } from './db.ts';
import type { Medienablage } from './medien.ts';

const TON = /\.(mp3|ogg|opus|m4a|wav)$/i;
const ENTPACKT_HOECHSTENS = 400 * 1024 * 1024;

export type Lieferung = { art: 'ton'; dateien: Uint8Array[] } | { art: 'inhalt'; paket: Paket; ton: Uint8Array[] };

/** Liest ein ZIP: mit manifest.json ein Kartensatz, sonst ein Tonpaket. */
export function liesZip(zip: Uint8Array): Lieferung {
  let summe = 0, dateien: Record<string, Uint8Array>;
  try {
    dateien = unzipSync(zip, {
      filter: (f) => {
        summe += f.originalSize;
        if (summe > ENTPACKT_HOECHSTENS) throw new Importfehler(['Das ZIP ist entpackt zu groß.']);
        return /\.json$/i.test(f.name) || TON.test(f.name);
      },
    });
  } catch (e) {
    throw e instanceof Importfehler ? e : new Importfehler(['Die Datei ist kein lesbares ZIP.']);
  }
  const namen = Object.keys(dateien), ton = namen.filter((n) => TON.test(n)).map((n) => dateien[n]!);
  const manifestName = namen.filter((n) => n.split('/').at(-1) === 'manifest.json').sort((a, b) => a.length - b.length)[0];
  if (!manifestName) {
    if (!ton.length) throw new Importfehler(['Im ZIP ist weder ein manifest.json noch eine Tondatei.']);
    return { art: 'ton', dateien: ton };
  }
  const wurzel = manifestName.slice(0, -'manifest.json'.length);
  const json = <T,>(name: string): T => {
    const d = dateien[wurzel + name];
    if (!d) throw new Importfehler([`${name} fehlt im ZIP.`]);
    try { return JSON.parse(new TextDecoder().decode(d)) as T; } catch { throw new Importfehler([`${name} ist kein gültiges JSON.`]); }
  };
  const manifest = json<Manifest>('manifest.json');
  if (!Array.isArray(manifest?.fach?.arten) || !manifest.dateien) throw new Importfehler(['Im Manifest fehlt die Fach-Deklaration.']);
  const fehler: string[] = [];
  const liste = <T,>(schluessel: string): T[] => {
    const d = manifest.dateien[schluessel];
    if (!d) { fehler.push(`Das Manifest nennt keine Datei „${schluessel}“.`); return []; }
    const inhalt = json<{ fach?: string; eintraege?: T[] }>(d.datei), l = inhalt.eintraege;
    if (!Array.isArray(l)) { fehler.push(`${d.datei}: keine Liste „eintraege“.`); return []; }
    if (inhalt.fach && inhalt.fach !== manifest.fach.id) fehler.push(`${d.datei}: gehört zum Fach ${inhalt.fach}.`);
    if (l.length !== d.anzahl) fehler.push(`${d.datei}: ${l.length} Einträge, laut Manifest ${d.anzahl}.`);
    return l;
  };
  const paket: Paket = {
    manifest,
    eintraege: [...new Set(manifest.fach.arten.map((a) => a.datei))].flatMap((d) => liste<Eintrag>(d)),
    beziehungen: liste<Beziehung>('beziehungen'),
    medien: liste<Medium>('medien'),
  };
  if (fehler.length) throw new Importfehler(fehler);
  return { art: 'inhalt', paket, ton };
}

export interface Bericht {
  fach: string;
  version: string;
  vorher?: string;
  neu: number;
  geaendert: number;
  entfallen: number;
  gesamt: number;
  /** Sätze, die auf dem Server und im ZIP verschieden geändert wurden. Es gilt die Fassung des Servers. */
  behalten: string[];
}

type Felder = Record<string, unknown>;
const istObjekt = (v: unknown): v is Felder => !!v && typeof v === 'object' && !Array.isArray(v);

/** Woran die Glieder einer Liste in der Deklaration zu erkennen sind. */
const SCHLUESSEL = ['id', 'art', 'form'];
const eindeutig = (l: unknown[], k: string) => l.every((x) => istObjekt(x) && typeof x[k] === 'string') && new Set(l.map((x) => (x as Felder)[k])).size === l.length;
const platz = (reihe: unknown[], x: unknown) => { const i = reihe.indexOf(x); return i < 0 ? reihe.length : i; };

/** `jeSchluessel` führt auch Listen Glied für Glied zusammen, statt sie als Ganzes zu nehmen. */
function mische(basis: unknown, server: unknown, zip: unknown, jeSchluessel = false): { wert: unknown; streit: boolean } {
  if (istObjekt(server) && istObjekt(zip)) {
    const b = istObjekt(basis) ? basis : {}, wert: Felder = {};
    let streit = false;
    for (const k of new Set([...Object.keys(zip), ...Object.keys(server)])) {
      const r = mische(b[k], server[k], zip[k], jeSchluessel);
      if (r.wert !== undefined) wert[k] = r.wert;
      streit ||= r.streit;
    }
    return { wert, streit };
  }
  if (Array.isArray(server) && Array.isArray(zip) && jeSchluessel) {
    const k = SCHLUESSEL.find((n) => [server, zip, ...(Array.isArray(basis) ? [basis] : [])].every((l) => eindeutig(l, n)));
    if (k) {
      const als = (l: unknown) => new Map((Array.isArray(l) ? l as Felder[] : []).map((x) => [x[k], x])), b = als(basis), h = als(server), z = als(zip);
      let streit = false;
      const wert = [...new Set([...z.keys(), ...h.keys()])].flatMap((n) => { const r = mische(b.get(n), h.get(n), z.get(n), true); streit ||= r.streit; return r.wert === undefined ? [] : [r.wert]; });
      // Gleiche Glieder in anderer Reihenfolge: Die hier gewählte bleibt.
      const reihe = [...h.keys()], umgestellt = !gleich([...b.keys()].filter((n) => h.has(n)), reihe.filter((n) => b.has(n)));
      if (umgestellt) wert.sort((x, y) => platz(reihe, (x as Felder)[k]) - platz(reihe, (y as Felder)[k]));
      return { wert, streit };
    }
  }
  const hier = !gleich(server, basis), dort = !gleich(zip, basis);
  return { wert: hier ? server : zip, streit: hier && dort && !gleich(server, zip) };
}

/**
 * Führt einen auf dem Server geänderten Satz mit dem ZIP zusammen, Feld für Feld gegen die gemeinsame Fassung.
 * Haben beide dasselbe Feld geändert, gilt der Server.
 */
export function fuehreZusammen(basis: Satz | null, server: Satz, zip: Satz | undefined, jeSchluessel = false): { satz: Satz; streit: boolean } {
  if (!zip) return { satz: server, streit: basis !== null && !server.entfallen };
  // Beide haben unter derselben ID etwas angelegt, das muss nicht dasselbe sein: nicht mischen.
  if (!basis) return { satz: server, streit: !gleich(server, zip) };
  const { wert, streit } = mische(basis, server, zip, jeSchluessel);
  return { satz: wert as Satz, streit };
}

/** Einzeln zusammengeführt können Lernbereiche sich widersprechen. Dann gilt eine Fassung ganz: die des Servers, wenn sie zu den Arten passt. */
function ganzeBereiche(g: { satz: Satz; streit: boolean }, server: FachDeklaration['bereiche'], zip: FachDeklaration['bereiche']): { satz: Satz; streit: boolean } {
  const fach = g.satz as unknown as FachDeklaration, passt = (bereiche: FachDeklaration['bereiche']) => !bereiche || !pruefeBereiche({ ...fach, bereiche }).length;
  if (passt(fach.bereiche)) return g;
  const ganz = [server, zip].find((b) => b && passt(b));
  return ganz ? { satz: { ...fach, bereiche: ganz } as unknown as Satz, streit: true } : g;
}

export interface Umstaende {
  probe?: boolean;
  /** Aufnahmen, die bei einer Probe mitkämen, aber nicht abgelegt sind. */
  ton?: ReadonlySet<string>;
  /** Steht im Verlauf. */
  anlass?: { wer: string | null; grund: string };
}

/**
 * Spielt ein Paket ganz oder gar nicht ein. Was seit dem letzten ZIP auf dem Server geändert wurde, bleibt.
 */
export const spieleEin = (db: Db, ablage: Medienablage, zip: Paket, { probe = false, ton, anlass }: Umstaende = {}): Promise<Bericht> => nacheinander(() => mitSchemafehlern(() => transaktion(db, async (v) => {
  let fach = zip.manifest.fach;
  const behalten: string[] = [];
  await sperre(v);
  const bestand = await liesPaket(v, fach.id), alt = new Map(bestand?.eintraege.map((e) => [e.id, e]));
  const basis = (await v.query<{ satz: Ort; id: string; daten: Satz | null }>('select satz, id, daten from basis where fach = $1', [fach.id])).rows;
  const paket: Paket = { ...zip };
  for (const art of SATZARTEN) {
    const eigene = basis.filter((b) => b.satz === art);
    if (!eigene.length || !bestand) continue;
    const liste = [...(zip[LISTE[art]] as Satz[])], stelle = new Map(liste.map((x, i) => [x.id, i])), hier = new Map((bestand[LISTE[art]] as Satz[]).map((x) => [x.id, x]));
    for (const b of eigene) {
      const server = hier.get(b.id), i = stelle.get(b.id), z = i === undefined ? undefined : liste[i];
      // Ein Eintrag aus einem früheren ZIP muss auch hier ausdrücklich entfallen; das meldet die Prüfung.
      if (!server || (art === 'eintrag' && b.daten && !z)) continue;
      const { satz, streit } = fuehreZusammen(b.daten, server, z);
      if (i === undefined) liste.push(satz); else liste[i] = satz;
      if (streit) behalten.push(b.id);
      if (z && gleich(satz, z)) await v.query('delete from basis where satz = $1 and id = $2', [art, b.id]);
      else await v.query('update basis set daten = $3, streit = streit or $4 where satz = $1 and id = $2', [art, b.id, z ? JSON.stringify(z) : null, streit]);
    }
    (paket[LISTE[art]] as Satz[]) = liste;
  }
  const eigene = basis.find((b) => b.satz === 'fach' && b.id === fach.id);
  if (eigene && bestand) {
    const server = bestand.manifest.fach, gemischt = fuehreZusammen(eigene.daten, server as unknown as Satz, fach as unknown as Satz, true);
    const { satz, streit } = ganzeBereiche(gemischt, server.bereiche, fach.bereiche);
    if (streit) behalten.push(fach.id);
    if (gleich(satz, fach)) await v.query("delete from basis where satz = 'fach' and id = $1", [fach.id]);
    else await v.query("update basis set daten = $2, streit = streit or $3 where satz = 'fach' and id = $1", [fach.id, fach, streit]);
    fach = satz as unknown as FachDeklaration;
    paket.manifest = { ...zip.manifest, fach };
  }

  const fehler = pruefeGanz(paket, bestand?.eintraege.map((e) => ({ id: e.id, entfallen: e.entfallen ?? false })));
  if (!fehler.length) fehler.push(...(await pruefeTon(ablage, paket.medien, ton)));
  if (fehler.length) throw new Importfehler(fehler);

  await v.query(
    `insert into fach (id, version, fassung, manifest) values ($1, $2, 1, $3)
     on conflict (id) do update set version = excluded.version, fassung = fach.fassung + 1, manifest = excluded.manifest, eingespielt = now()`,
    [fach.id, zip.manifest.datenVersion, paket.manifest],
  );
  await v.query('delete from beziehung where fach = $1', [fach.id]);
  await v.query('delete from medium where fach = $1', [fach.id]);
  for (const art of SATZARTEN) await schreibe(v, fach.id, art, paket[LISTE[art]]);

  const bericht: Bericht = {
    fach: fach.id, version: zip.manifest.datenVersion, vorher: bestand?.manifest.datenVersion, gesamt: paket.eintraege.length, behalten,
    neu: paket.eintraege.filter((e) => !alt.has(e.id)).length,
    entfallen: paket.eintraege.filter((e) => e.entfallen && !alt.get(e.id)?.entfallen).length,
    geaendert: paket.eintraege.filter((e) => { const a = alt.get(e.id); return a && !e.entfallen && !gleich(a, e); }).length,
  };
  if (anlass) await v.query("insert into aenderung (fach, satz, id, wer, grund, nachher) values ($1, 'zip', $1, $2, $3, $4)", [fach.id, anlass.wer, anlass.grund, bericht]);
  if (probe) throw new Probe(bericht);
  return bericht;
}))).catch((e: unknown) => { if (e instanceof Probe) return e.bericht as Bericht; throw e; });
