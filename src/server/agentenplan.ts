import { randomUUID } from 'node:crypto';
import type { Neu } from '../core/eigen.ts';
import type { Inhalt } from '../core/inhalt.ts';
import { Lernplan } from '../core/lernplan.ts';
import { ordne } from '../core/lernstand.ts';
import type { Schalter } from '../core/sitzung.ts';
import type { Ereignis, Paket } from '../core/types.ts';
import { modulFuer } from '../subjects/index.ts';
import { gleicheAb, Zwischendurch } from './abgleich.ts';
import { Importfehler, liesPaket } from './bestand.ts';
import type { Db } from './db.ts';

export interface Kontozeile { id: string; name: string; antworten: number; zuletzt: string | null }

/** Konten ohne Adresse und Kennung des Anbieters; ein Agent braucht nur, welches gemeint ist. */
export const konten = async (db: Db): Promise<Kontozeile[]> =>
  (await db.query<Kontozeile>("select k.id, k.name, count(e.id) filter (where e.typ = 'antwort')::int as antworten, max(e.lerntag) as zuletzt from konto k left join ereignis e on e.konto = k.id group by k.id order by k.id")).rows;

/** Kartensätze im Speicher, bis eine neue Fassung da ist. */
const pakete = new WeakMap<Db, Map<string, { marke: string; paket: Promise<Paket | undefined> }>>();
async function ladePakete(db: Db): Promise<{ id: string; paket: Paket }[]> {
  let je = pakete.get(db);
  if (!je) pakete.set(db, (je = new Map()));
  const faecher = (await db.query<{ id: string; marke: string }>("select id, fassung || '-' || eingespielt as marke from fach order by angelegt, id")).rows, aus: { id: string; paket: Paket }[] = [];
  for (const { id, marke } of faecher) {
    let p = je.get(id);
    if (p?.marke !== marke) {
      je.set(id, (p = { marke, paket: liesPaket(db, id) }));
      p.paket.catch(() => je.delete(id));
    }
    const paket = await p.paket;
    if (paket) aus.push({ id, paket });
  }
  return aus;
}

/**
 * Ein Konto, wie es ein Agent sieht: dieselbe Rechnung wie auf dem Gerät, nur kommt das Protokoll aus der Datenbank.
 * Geschrieben wird wie von einem weiteren Gerät, angehängt und nie überschrieben.
 */
export class Agentenplan extends Lernplan {
  private stand = 0;
  private marke: string | null = null;
  private faecher: { id: string }[] = [];
  private readonly db: Db;
  readonly konto: string;

  private constructor(db: Db, konto: string) { super(modulFuer); this.db = db; this.konto = konto; }

  static async oeffne(db: Db, konto: string, fach?: string, schalter: Schalter = {}): Promise<Agentenplan> {
    const da = (await db.query('select 1 from konto where id::text = $1', [konto])).rowCount;
    if (!da) throw new Importfehler([`Das Konto „${konto}“ gibt es nicht. „konten“ zeigt alle.`]);
    const p = new Agentenplan(db, konto), alle = await ladePakete(db);
    p.schalter = schalter;
    await p.hole([]);
    // Ein Kartensatz, der sich nicht berechnen lässt, hält die übrigen nicht auf
    for (const { id, paket } of alle) try { p.berechne(id, paket); p.faecher.push({ id }); } catch (e) { console.error(e); }
    p.fach = fach ?? p.faecher[0]?.id ?? '';
    if (fach && !p.je.has(fach)) throw new Importfehler([alle.some((x) => x.id === fach) ? `Das Fach „${fach}“ lässt sich nicht berechnen.` : `Das Fach „${fach}“ gibt es nicht.`]);
    return p;
  }

  override get aktive(): { id: string }[] { return this.faecher; }
  get protokoll(): readonly Ereignis[] { return this.ereignisse; }
  inhalt = (fach = this.fach): Inhalt => this.je.get(fach)!.inhalt;

  /** Überträgt und holt, bis beide Seiten dasselbe kennen. */
  private async hole(neu: Ereignis[]): Promise<void> {
    const bekannt = new Map(this.ereignisse.map((e) => [e.id, e]));
    for (let mehr = true, senden = neu; mehr; senden = []) {
      const a = await gleicheAb(this.db, this.konto, this.stand, this.marke, senden, senden.length > 0);
      if (!a) throw new Error('Das Protokoll hat sich während des Lesens geändert.');
      for (const e of a.ereignisse) bekannt.set(e.id, e);
      this.stand = a.stand;
      this.marke = a.marke;
      mehr = a.mehr;
    }
    this.ereignisse = [...bekannt.values()].sort(ordne);
  }

  /** Hängt Ereignisse an, alle oder keines. `wer` steht als Gerät im Protokoll. */
  async schreibe(wer: string, neue: Neu[]): Promise<Ereignis[]> {
    if (!neue.length) return [];
    const geraet = `mcp:${wer}`.slice(0, 64), nr = this.ereignisse.reduce((n, e) => (e.geraet === geraet ? Math.max(n, e.nr) : n), 0), letzte = this.ereignisse.at(-1)?.zeit ?? '', lerntag = this.lerntag;
    const jetzt = Date.now(), zeit = new Date(letzte > new Date(jetzt).toISOString() ? Date.parse(letzte) + 1 : jetzt).toISOString();
    const es = neue.map(({ typ, daten }, i) => ({ id: randomUUID(), geraet, nr: nr + 1 + i, zeit, lerntag, typ, daten }) as Ereignis);
    try { await this.hole(es); } catch (e) {
      if (e instanceof Zwischendurch) throw new Importfehler(['Auf einem anderen Gerät ging es gerade weiter. Bitte den Stand neu ansehen und noch einmal versuchen.']);
      throw e;
    }
    this.schaetzungen.clear();
    this.berechneAlle();
    return es;
  }
}
