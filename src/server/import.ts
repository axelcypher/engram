import { unzipSync } from 'fflate';
import { pruefePaket } from '../core/importpruefung.ts';
import { Inhalt } from '../core/inhalt.ts';
import { Lernstand } from '../core/lernstand.ts';
import { naechsteAufgabe } from '../core/sitzung.ts';
import type { Beziehung, Eintrag, Manifest, Medium, Paket } from '../core/types.ts';
import { modulFuer } from '../subjects/index.ts';
import { type Db, transaktion } from './db.ts';
import type { Medienablage } from './medien.ts';

export class Importfehler extends Error {
  readonly fehler: string[];
  constructor(fehler: string[]) {
    super(fehler[0] ?? 'Import abgelehnt');
    this.fehler = fehler;
  }
}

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
}

/** Neben der Prüfung ein Probelauf: Was hier nicht rechnet, liefe auch auf keinem Gerät. */
function pruefeGanz(paket: Paket, bestand: { id: string; entfallen: boolean }[]): string[] {
  try {
    const fehler = pruefePaket(paket, { eintraege: bestand }, modulFuer(paket.manifest.fach.id));
    if (fehler.length) return fehler;
    const inhalt = new Inhalt(paket, modulFuer(paket.manifest.fach.id));
    naechsteAufgabe({ inhalt, stand: new Lernstand(inhalt), lerntag: '2030-01-01', minuten: 20, fragen: 100 });
    return [];
  } catch (e) {
    return [`Der Kartensatz ist nicht richtig aufgebaut: ${(e as Error).message}`];
  }
}

/** Spielt ein Paket ganz oder gar nicht ein. */
export async function spieleEin(db: Db, ablage: Medienablage, paket: Paket): Promise<Bericht> {
  const fach = paket.manifest.fach;
  try { return await inTransaktion(db, ablage, paket, fach); } catch (e) {
    // Klasse 22 und 23: Die Daten passen nicht zum Schema.
    if (/^2[23]/.test((e as { code?: string }).code ?? '')) throw new Importfehler([`Der Kartensatz ist nicht richtig aufgebaut: ${(e as Error).message}`]);
    throw e;
  }
}

function inTransaktion(db: Db, ablage: Medienablage, paket: Paket, fach: Manifest['fach']): Promise<Bericht> {
  return transaktion(db, async (v) => {
    await v.query("select pg_advisory_xact_lock(hashtext('import'))");
    const bestand = (await v.query<{ id: string; entfallen: boolean; daten: Eintrag }>('select id, entfallen, daten from eintrag where fach = $1', [fach.id])).rows;
    const vorher = (await v.query<{ version: string }>('select version from fach where id = $1', [fach.id])).rows[0]?.version;
    const fehler = pruefeGanz(paket, bestand);
    if (!fehler.length) {
      const fehlend = await ablage.fehlende([...new Set(paket.medien.filter((m) => !m.entfallen).map((m) => m.sha256))]);
      if (fehlend.length) fehler.push(`${fehlend.length} Tondateien fehlen noch. Bitte zuerst die Tonpakete hochladen.`);
    }
    if (fehler.length) throw new Importfehler(fehler);

    await v.query(
      `insert into fach (id, version, fassung, manifest) values ($1, $2, 1, $3)
       on conflict (id) do update set version = excluded.version, fassung = fach.fassung + 1, manifest = excluded.manifest, eingespielt = now()`,
      [fach.id, paket.manifest.datenVersion, paket.manifest],
    );
    await v.query('delete from beziehung where fach = $1', [fach.id]);
    await v.query('delete from medium where fach = $1', [fach.id]);
    await v.query(
      `insert into eintrag (id, fach, art, position, entfallen, daten)
       select d->>'id', $1, d->>'art', (d->>'position')::int, coalesce((d->>'entfallen')::boolean, false), d from jsonb_array_elements($2::jsonb) d
       on conflict (id) do update set art = excluded.art, position = excluded.position, entfallen = excluded.entfallen, daten = excluded.daten`,
      [fach.id, JSON.stringify(paket.eintraege)],
    );
    await v.query(`insert into beziehung (id, fach, art, von, nach, daten) select d->>'id', $1, d->>'art', d->>'von', d->>'nach', d from jsonb_array_elements($2::jsonb) d`, [fach.id, JSON.stringify(paket.beziehungen)]);
    await v.query(`insert into medium (id, fach, zu, sha256, daten) select d->>'id', $1, d->>'zu', d->>'sha256', d from jsonb_array_elements($2::jsonb) d`, [fach.id, JSON.stringify(paket.medien)]);

    const alt = new Map(bestand.map((b) => [b.id, b])), gleich = (a: unknown, b: unknown) => ordnung(a) === ordnung(b);
    return {
      fach: fach.id, version: paket.manifest.datenVersion, vorher, gesamt: paket.eintraege.length,
      neu: paket.eintraege.filter((e) => !alt.has(e.id)).length,
      entfallen: paket.eintraege.filter((e) => e.entfallen && !alt.get(e.id)?.entfallen).length,
      geaendert: paket.eintraege.filter((e) => { const a = alt.get(e.id); return a && !e.entfallen && !gleich(a.daten, e); }).length,
    };
  });
}

/** JSON mit sortierten Schlüsseln, weil jsonb die Reihenfolge nicht behält. */
const ordnung = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
