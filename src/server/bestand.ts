import { bereicheVon, inSchleife, sicht } from '../core/bereiche.ts';
import { pruefePaket } from '../core/importpruefung.ts';
import { Inhalt } from '../core/inhalt.ts';
import { Lernstand } from '../core/lernstand.ts';
import { aufbau, gruppen, naechsteInSchleife } from '../core/schleife.ts';
import { naechsteAufgabe } from '../core/sitzung.ts';
import type { Beziehung, Eintrag, Manifest, Medium, Paket } from '../core/types.ts';
import { modulFuer } from '../subjects/index.ts';
import type { Verbindung } from './db.ts';
import type { Medienablage } from './medien.ts';

export class Importfehler extends Error {
  readonly fehler: string[];
  constructor(fehler: string[]) {
    super(fehler[0] ?? 'Import abgelehnt');
    this.fehler = fehler;
  }
}

/** Kein Fehler, sondern Absicht: Die Transaktion einer Probe wird zurückgenommen, ihr Bericht bleibt. */
export class Probe<T> extends Error { readonly bericht: T; constructor(b: T) { super('Probe'); this.bericht = b; } }

export type Satzart = 'eintrag' | 'beziehung' | 'medium';
export type Satz = Eintrag | Beziehung | Medium;
export const LISTE = { eintrag: 'eintraege', beziehung: 'beziehungen', medium: 'medien' } as const satisfies Record<Satzart, keyof Paket>;
export const SATZARTEN = Object.keys(LISTE) as Satzart[];
/** Was sich ändern lässt: Sätze und die Deklaration des Fachs unter seiner Kennung. */
export type Ort = Satzart | 'fach';

/** Sortierte Schlüssel, weil jsonb die Reihenfolge nicht behält. Fehlend, `null` und `entfallen: false` sind dasselbe. */
export const ordnung = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).filter(([k, w]) => w !== null && !(k === 'entfallen' && w === false)).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? 'null';
export const gleich = (a: unknown, b: unknown): boolean => ordnung(a) === ordnung(b);

let zuletzt: Promise<unknown> = Promise.resolve();
/** Änderungen am Kartensatz warten hier aufeinander, statt dabei Verbindungen zur Datenbank zu belegen. */
export function nacheinander<T>(arbeit: () => Promise<T>): Promise<T> {
  const r = zuletzt.then(arbeit);
  zuletzt = r.catch(() => {});
  return r;
}
/** Dasselbe über mehrere Prozesse hinweg. */
export const sperre = (v: Verbindung) => v.query("select pg_advisory_xact_lock(hashtext('import'))");

export async function liesPaket(v: Pick<Verbindung, 'query'>, fach: string): Promise<Paket | undefined> {
  const manifest = (await v.query<{ manifest: Manifest }>('select manifest from fach where id = $1', [fach])).rows[0]?.manifest;
  if (!manifest) return undefined;
  const lies = async <T,>(tabelle: Satzart) => (await v.query<{ daten: T }>(`select daten from ${tabelle} where fach = $1`, [fach])).rows.map((r) => r.daten);
  return { manifest, eintraege: await lies<Eintrag>('eintrag'), beziehungen: await lies<Beziehung>('beziehung'), medien: await lies<Medium>('medium') };
}

/** Neben der Prüfung ein Probelauf: Was hier nicht rechnet, liefe auch auf keinem Gerät. */
export function pruefeGanz(paket: Paket, bestand: { id: string; entfallen: boolean }[] = []): string[] {
  try {
    const modul = modulFuer(paket.manifest.fach.id), fehler = pruefePaket(paket, { eintraege: bestand }, modul);
    if (fehler.length) return fehler;
    const inhalt = new Inhalt(paket, modul);
    naechsteAufgabe({ inhalt, stand: new Lernstand(inhalt), lerntag: '2030-01-01', minuten: 20, fragen: 100 });
    const lage = { inhalt, stand: new Lernstand(inhalt), lerntag: '2030-01-01', minuten: 20, fragen: 100 }, kreis = bereicheVon(inhalt).find((b) => inSchleife(inhalt, b));
    if (kreis) for (const gruppe of gruppen(inhalt)) for (const x of aufbau(inhalt, gruppe).lektionen) naechsteInSchleife(sicht(lage, kreis.id), { gruppe, lektion: x.id });
    return [];
  } catch (e) {
    return [`Der Kartensatz ist nicht richtig aufgebaut: ${(e as Error).message}`];
  }
}

export async function pruefeTon(ablage: Medienablage, medien: Medium[], dabei: ReadonlySet<string> = new Set()): Promise<string[]> {
  const fehlend = await ablage.fehlende([...new Set(medien.filter((m) => !m.entfallen).map((m) => m.sha256))].filter((s) => !dabei.has(s)));
  return fehlend.length ? [`${fehlend.length} ${fehlend.length === 1 ? 'Tondatei fehlt' : 'Tondateien fehlen'} noch. Bitte zuerst den Ton hochladen.`] : [];
}

const SPALTEN: Record<Satzart, [string, string][]> = {
  eintrag: [['art', "d->>'art'"], ['position', "(d->>'position')::int"], ['entfallen', "coalesce((d->>'entfallen')::boolean, false)"]],
  beziehung: [['art', "d->>'art'"], ['von', "d->>'von'"], ['nach', "d->>'nach'"]],
  medium: [['zu', "d->>'zu'"], ['sha256', "d->>'sha256'"]],
};

export async function schreibe(v: Verbindung, fach: string, art: Satzart, saetze: Satz[]): Promise<void> {
  if (!saetze.length) return;
  const s = SPALTEN[art];
  const r = await v.query(
    `insert into ${art} (id, fach, ${s.map(([n]) => n).join(', ')}, daten) select d->>'id', $1, ${s.map(([, w]) => w).join(', ')}, d from jsonb_array_elements($2::jsonb) d
     on conflict (id) do update set ${s.map(([n]) => `${n} = excluded.${n}`).join(', ')}, daten = excluded.daten where ${art}.fach = excluded.fach`,
    [fach, JSON.stringify(saetze)],
  );
  if (r.rowCount !== saetze.length) throw new Importfehler(['Eine ID gehört schon zu einem anderen Fach.']);
}

/** Klasse 22 und 23: Die Daten passen nicht zum Schema. */
export async function mitSchemafehlern<T>(arbeit: () => Promise<T>): Promise<T> {
  try { return await arbeit(); } catch (e) {
    if (/^2[23]/.test((e as { code?: string }).code ?? '')) throw new Importfehler([`Der Kartensatz ist nicht richtig aufgebaut: ${(e as Error).message}`]);
    throw e;
  }
}
