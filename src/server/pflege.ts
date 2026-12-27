import type { Eintrag, Paket } from '../core/types.ts';
import { gleich, Importfehler, LISTE, liesPaket, mitSchemafehlern, nacheinander, type Ort, Probe, pruefeGanz, pruefeTon, type Satz, type Satzart, SATZARTEN, schreibe, sperre } from './bestand.ts';
import { type Db, transaktion } from './db.ts';
import { fuehreZusammen } from './import.ts';
import type { Medienablage } from './medien.ts';

type Felder = Record<string, unknown>;

export interface Aenderung {
  satz: Ort;
  id: string;
  /** Anlegen statt ändern. */
  neu?: boolean;
  /** JSON Merge Patch: `null` entfernt ein Feld, Objekte werden zusammengeführt, Listen ganz ersetzt. */
  daten: Felder;
}
export interface Anlass { grund: string; wer?: string; probe?: boolean }
export interface Pflegebericht { probe: boolean; angelegt: string[]; geaendert: string[]; unveraendert: string[]; aenderungen: number[]; hinweise: string[] }

const satzIm = (p: Paket, ort: Ort, id: string): Satz | undefined => (ort === 'fach' ? p.manifest.fach as unknown as Satz : (p[LISTE[ort]] as Satz[]).find((s) => s.id === id));

const istObjekt = (v: unknown): v is Felder => !!v && typeof v === 'object' && !Array.isArray(v);

/** RFC 7396 */
export function flicke(alt: unknown, neu: unknown): unknown {
  if (!istObjekt(neu)) return neu;
  const r: Felder = istObjekt(alt) ? { ...alt } : {};
  for (const [k, v] of Object.entries(neu)) if (v === null) delete r[k]; else r[k] = flicke(r[k], v);
  return r;
}

const typ = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'Liste' : { string: 'Text', number: 'Zahl', boolean: 'Ja/Nein', object: 'Objekt' }[typeof v as string] ?? typeof v);

const leer = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) ? !v.length : istObjekt(v) && !Object.keys(v).length);

/** Besucht jeden Wert mit seinem Pfad, Listenplätze heißen „[]“. */
function besuche(wert: unknown, pfad: string, f: (pfad: string, wert: unknown) => void): void {
  f(pfad, wert);
  if (Array.isArray(wert)) for (const x of wert) besuche(x, `${pfad}[]`, f);
  else if (istObjekt(wert)) for (const [k, v] of Object.entries(wert)) besuche(v, pfad ? `${pfad}.${k}` : k, f);
}

/** Felder des Formats, siehe docs/kartensatz.md. */
const FORMAT: Record<string, string> = {
  id: 'Text', art: 'Text', entfallen: 'Ja/Nein', position: 'Zahl', titel: 'Text', bedeutungen: 'Liste', antworten: 'Objekt', ungenau: 'Objekt', ohne: 'Liste', merkhilfe: 'Text', situation: 'Text', teile: 'Liste', fachdaten: 'Objekt',
  von: 'Text', nach: 'Text', reihenfolge: 'Zahl', zu: 'Text', datei: 'Text', sha256: 'Text', dauerMs: 'Zahl', bevorzugt: 'Ja/Nein', nennung: 'Text', quelle: 'Text', lizenz: 'Text', nurPrivat: 'Ja/Nein',
};
/** Ab so vielen Vorbildern gilt ein Feld, das nie fehlt, als Pflicht. */
const VORBILDER = 10;

/**
 * Vergleicht mit den übrigen Sätzen derselben Art. Ein Feld mit anderem Typ oder ein fehlendes, das sonst immer
 * gefüllt ist, ist ein Fehler, ein unbekanntes ein Hinweis. So sind auch die Angaben geprüft, die nur das Fach kennt.
 */
function vergleicheFelder(saetze: Satz[], neue: Satz[]): { fehler: string[]; hinweise: string[] } {
  const fehler = new Set<string>(), hinweise = new Set<string>();
  for (const art of new Set(neue.map((n) => n.art))) {
    const typen = new Map<string, Set<string>>(), objekte = new Map<string, { anzahl: number; gefuellt: Map<string, number> }>();
    for (const s of saetze) if (s.art === art && !s.entfallen) besuche(s, '', (pfad, w) => {
      const m = typen.get(pfad);
      if (m) m.add(typ(w)); else typen.set(pfad, new Set([typ(w)]));
      if (!istObjekt(w)) return;
      let o = objekte.get(pfad);
      if (!o) objekte.set(pfad, (o = { anzahl: 0, gefuellt: new Map() }));
      o.anzahl++;
      for (const [k, x] of Object.entries(w)) if (!leer(x)) o.gefuellt.set(k, (o.gefuellt.get(k) ?? 0) + 1);
    });
    for (const n of neue) if (n.art === art) besuche(n, '', (pfad, w) => {
      const t = typen.get(pfad);
      if (!t) {
        const soll = FORMAT[pfad];
        if (soll) { if (typ(w) !== soll) fehler.add(`${n.id}: „${pfad}“ ist laut Format ${soll}, hier ${typ(w)}.`); }
        else if (!pfad.endsWith('[]') && !/^(antworten|ungenau)\./.test(pfad)) hinweise.add(`${n.id}: Das Feld „${pfad}“ gibt es bei dieser Art sonst nicht.`);
        return;
      }
      if (!t.has(typ(w)) && !(t.size === 1 && t.has('null'))) { fehler.add(`${n.id}: „${pfad}“ ist sonst ${[...t].join(' oder ')}, hier ${typ(w)}.`); return; }
      const o = objekte.get(pfad);
      if (n.entfallen || !istObjekt(w) || !o || o.anzahl < VORBILDER) return;
      for (const [k, zahl] of o.gefuellt) if (k !== 'entfallen' && zahl === o.anzahl && leer(w[k])) fehler.add(`${n.id}: „${pfad ? `${pfad}.` : ''}${k}“ fehlt, bei dieser Art ist es sonst immer angegeben.`);
    });
  }
  return { fehler: [...fehler], hinweise: [...hinweise] };
}

async function wendeAn(db: Db, ablage: Medienablage, fach: string, anlass: Anlass, bestimme: (paket: Paket, lies: (sql: string, werte: unknown[]) => Promise<Felder[]>) => Aenderung[] | Promise<Aenderung[]>, flicken = true): Promise<Pflegebericht> {
  const arbeit = () => transaktion(db, async (v) => {
    await sperre(v);
    const alt = await liesPaket(v, fach);
    if (!alt) throw new Importfehler([`Das Fach „${fach}“ gibt es nicht.`]);
    const saetze = Object.fromEntries([...SATZARTEN.map((a) => [a, new Map((alt[LISTE[a]] as Satz[]).map((s) => [s.id, s]))]), ['fach', new Map([[fach, alt.manifest.fach]])]]) as Record<Ort, Map<string, Satz>>;
    const betroffen = new Map<string, { satz: Ort; id: string; vorher: Satz | null; felder: string[] }>(), fehler: string[] = [];
    for (const a of await bestimme(alt, async (sql, werte) => (await v.query<Felder>(sql, werte)).rows)) {
      const da = saetze[a.satz].get(a.id), schluessel = `${a.satz} ${a.id}`;
      if (a.satz === 'fach' && (a.neu || a.id !== fach)) { fehler.push(`${a.id}: „fach“ ändert nur die Deklaration von „${fach}“. Ein neues Fach kommt als ZIP, siehe „spiele_ein“.`); continue; }
      if (a.neu && da) { fehler.push(`${a.id}: gibt es schon.`); continue; }
      if (!a.neu && !da) { fehler.push(`${a.id}: gibt es nicht. Zum Anlegen „neu“ setzen.`); continue; }
      if (a.daten.id !== undefined && a.daten.id !== a.id) { fehler.push(`${a.id}: Die ID bleibt für immer gleich.`); continue; }
      const neu = { ...(flicken ? flicke(da ?? {}, a.daten) as Felder : a.daten), id: a.id } as unknown as Satz;
      if (da && a.satz === 'eintrag' && neu.art !== da.art) { fehler.push(`${a.id}: Die Art bleibt gleich, weil der Lernstand an ihr hängt.`); continue; }
      if (!betroffen.has(schluessel)) betroffen.set(schluessel, { satz: a.satz, id: a.id, vorher: da ?? null, felder: [] });
      betroffen.get(schluessel)!.felder.push(...Object.keys(a.daten));
      saetze[a.satz].set(a.id, neu);
    }
    if (fehler.length) throw new Importfehler(fehler);

    const bericht: Pflegebericht = { probe: anlass.probe ?? false, angelegt: [], geaendert: [], unveraendert: [], aenderungen: [], hinweise: [] };
    const wirklich = [...betroffen.values()].filter((b) => { const anders = !gleich(b.vorher, saetze[b.satz].get(b.id)); if (!anders) bericht.unveraendert.push(b.id); return anders; });
    // Entschieden ist ein Streit, wenn der Satz mit leeren Daten genannt oder das strittige Feld selbst geändert wird.
    for (const s of (await v.query<{ satz: Ort; id: string; daten: Felder | null }>('select satz, id, daten from basis where fach = $1 and streit and id = any($2)', [fach, [...betroffen.values()].map((b) => b.id)])).rows) {
      const b = betroffen.get(`${s.satz} ${s.id}`);
      if (!b) continue;
      const vorher = b.vorher as unknown as Felder;
      if (!b.felder.length || b.felder.some((k) => !gleich(vorher[k], s.daten?.[k]))) await v.query('update basis set streit = false where satz = $1 and id = $2', [s.satz, s.id]);
      else bericht.hinweise.push(`${s.id}: ist weiter strittig, das ZIP hat andere Felder anders geändert.`);
    }
    if (!wirklich.length) { if (anlass.probe) throw new Probe(bericht); return bericht; }

    for (const art of SATZARTEN) {
      const neue = wirklich.filter((w) => w.satz === art).map((w) => saetze[art].get(w.id)!);
      if (!neue.length) continue;
      const r = vergleicheFelder(alt[LISTE[art]] as Satz[], neue);
      fehler.push(...r.fehler);
      bericht.hinweise.push(...r.hinweise);
    }
    const paket: Paket = { manifest: { ...alt.manifest, fach: saetze.fach.get(fach) as unknown as Paket['manifest']['fach'] }, eintraege: [...saetze.eintrag.values()] as Paket['eintraege'], beziehungen: [...saetze.beziehung.values()] as Paket['beziehungen'], medien: [...saetze.medium.values()] as Paket['medien'] };
    const neueFehler = pruefeGanz(paket);
    // Was schon vorher nicht stimmte, soll andere Änderungen nicht aufhalten.
    if (neueFehler.length) { const vorher = new Set(pruefeGanz(alt)); fehler.push(...neueFehler.filter((f) => !vorher.has(f))); }
    fehler.push(...(await pruefeTon(ablage, wirklich.filter((w) => w.satz === 'medium').map((w) => saetze.medium.get(w.id) as Paket['medien'][number]))));
    if (fehler.length) throw new Importfehler([...new Set(fehler)]);
    for (const w of wirklich) if (w.satz === 'eintrag' && (saetze.eintrag.get(w.id) as Eintrag).entfallen && !(w.vorher as Eintrag | null)?.entfallen) {
      const n = paket.eintraege.filter((e) => !e.entfallen && e.teile?.some((t) => t.eintrag === w.id)).length;
      if (n) bericht.hinweise.push(`${w.id}: ist noch in ${n} ${n === 1 ? 'Kontext' : 'Kontexten'} verknüpft.`);
    }

    const kann = (p: Paket) => p.manifest.fach.arten.flatMap((a) => a.faehigkeiten.map((x) => `${a.art}/${x.id}`)), jetzt = new Set(kann(paket));
    for (const x of kann(alt)) if (!jetzt.has(x)) bericht.hinweise.push(`${fach}: „${x}“ gibt es nicht mehr. Was dort schon gelernt ist, zählt dann nicht mehr.`);

    for (const art of SATZARTEN) await schreibe(v, fach, art, wirklich.filter((w) => w.satz === art).map((w) => saetze[art].get(w.id)!));
    if (wirklich.some((w) => w.satz === 'fach')) await v.query('update fach set manifest = $2 where id = $1', [fach, paket.manifest]);
    for (const w of wirklich) {
      const neu = saetze[w.satz].get(w.id)!;
      const r = await v.query<{ nr: number }>('insert into aenderung (fach, satz, id, wer, grund, vorher, nachher) values ($1, $2, $3, $4, $5, $6, $7) returning nr', [fach, w.satz, w.id, anlass.wer ?? null, anlass.grund, w.vorher, neu]);
      bericht.aenderungen.push(r.rows[0]!.nr);
      (w.vorher ? bericht.geaendert : bericht.angelegt).push(w.id);
      const b = (await v.query<{ daten: Satz | null }>('insert into basis (satz, id, fach, daten) values ($1, $2, $3, $4) on conflict (satz, id) do update set fach = excluded.fach returning daten', [w.satz, w.id, fach, w.vorher])).rows[0]!.daten;
      if (b && gleich(b, neu)) await v.query('delete from basis where satz = $1 and id = $2', [w.satz, w.id]);
    }
    await v.query('update fach set fassung = fassung + 1 where id = $1', [fach]);
    if (anlass.probe) throw new Probe({ ...bericht, aenderungen: [] });
    return bericht;
  });
  try { return await nacheinander(() => mitSchemafehlern(arbeit)); } catch (e) { if (e instanceof Probe) return e.bericht as Pflegebericht; throw e; }
}

/** Ändert Sätze eines Fachs, alle oder keinen. */
export const pflege = (db: Db, ablage: Medienablage, fach: string, aenderungen: Aenderung[], anlass: Anlass) => wendeAn(db, ablage, fach, anlass, () => aenderungen);

const entfallen = (s: object): Felder => ({ ...s, entfallen: true });

/** Macht einzelne Änderungen rückgängig, ohne spätere an anderen Feldern zu berühren. Angelegtes entfällt, statt zu verschwinden. */
export const nimmZurueck = (db: Db, ablage: Medienablage, fach: string, nummern: number[], anlass: Anlass) => wendeAn(db, ablage, fach, anlass, async (paket, lies) => {
  const zeilen = await lies('select nr, satz, id, vorher, nachher from aenderung where fach = $1 and nr = any($2::bigint[]) order by nr desc', [fach, nummern]) as unknown as { nr: number; satz: Ort | 'zip'; id: string; vorher: Satz | null; nachher: Satz }[];
  const strittig = new Set((await lies('select satz, id from basis where fach = $1 and streit', [fach])).map((b) => `${b.satz} ${b.id}`));
  const fehler = nummern.filter((n) => !zeilen.some((z) => z.nr === n)).map((n) => `Die Änderung ${n} gibt es nicht.`);
  const stand = new Map<string, Satz>(), r: Aenderung[] = [];
  for (const z of zeilen) {
    if (z.satz === 'zip') { fehler.push(`Die Änderung ${z.nr} ist ein ganzes ZIP und lässt sich nicht zurücknehmen. Dafür das vorige ZIP einspielen.`); continue; }
    const k = `${z.satz} ${z.id}`, jetzt = stand.get(k) ?? satzIm(paket, z.satz, z.id);
    if (strittig.has(k)) { fehler.push(`${z.id}: Das letzte ZIP hat eine neuere Fassung. Mit „ids“ gilt sie.`); continue; }
    if (!jetzt) { fehler.push(`${z.id}: gibt es nicht mehr.`); continue; }
    const { satz, streit } = z.vorher ? fuehreZusammen(z.nachher, jetzt, z.vorher, z.satz === 'fach') : { satz: entfallen(jetzt) as unknown as Satz, streit: false };
    if (streit) { fehler.push(`${z.id}: Dasselbe Feld wurde nach der Änderung ${z.nr} noch einmal geändert.`); continue; }
    stand.set(k, satz);
    r.push({ satz: z.satz, id: z.id, daten: satz as unknown as Felder });
  }
  if (fehler.length) throw new Importfehler(fehler);
  return r;
}, false);

/** Verwirft alles, was seit dem letzten ZIP an diesen Sätzen geändert wurde. */
export const nimmZip = (db: Db, ablage: Medienablage, fach: string, ids: string[], anlass: Anlass) => wendeAn(db, ablage, fach, anlass, async (paket, lies) => {
  const zeilen = await lies('select satz, id, daten from basis where fach = $1 and id = any($2)', [fach, ids]) as unknown as { satz: Ort; id: string; daten: Felder | null }[];
  const fehler = ids.filter((id) => !zeilen.some((z) => z.id === id)).map((id) => `${id}: wurde seit dem letzten ZIP nicht geändert.`);
  if (fehler.length) throw new Importfehler(fehler);
  return zeilen.map((z) => ({ satz: z.satz, id: z.id, daten: z.daten ?? entfallen(satzIm(paket, z.satz, z.id)!) }));
}, false);
