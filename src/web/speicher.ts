import { type DBSchema, deleteDB, type IDBPDatabase, openDB } from 'idb';
import type { Ereignis, Paket } from '../core/types.ts';

export interface Fachinfo {
  id: string;
  name: string;
  modulname?: string | null;
  version: string;
  /** Sätze, die seit dem letzten ZIP einzeln geändert wurden. */
  geaendert?: number;
}
/** Wie das Fach in der App heißt. */
export const modulname = (f: Fachinfo): string => f.modulname ?? f.name;

interface Meta {
  geraet: string;
  nr: number;
  /** Bis hierhin ist das Protokoll des Servers bekannt. */
  stand: number;
  /** Letztes bekanntes Ereignis des Servers, siehe `Abgleich.marke`. */
  marke: string | null;
  faecher: Fachinfo[];
}

interface Schema extends DBSchema {
  ereignis: { key: string; value: { id: string; e: Ereignis; offen: 0 | 1 }; indexes: { offen: number } };
  inhalt: { key: string; value: { fach: string; marke: string; paket: Paket } };
  meta: { key: string; value: unknown };
}

const name = (konto: string) => `engram-${konto}`;

/** Alles, was ein Konto auf diesem Gerät braucht, um ohne Verbindung zu lernen. Je Konto eine eigene Datenbank. */
export class Speicher {
  private readonly db: IDBPDatabase<Schema>;
  /** Ein anderes Fenster hat sich abgemeldet und diese Datenbank gelöscht, siehe `Lager.wach`. */
  zu = false;
  private constructor(db: IDBPDatabase<Schema>) { this.db = db; }

  static async oeffne(konto: string): Promise<Speicher> {
    let s: Speicher | undefined;
    const db = await openDB<Schema>(name(konto), 1, {
      upgrade(db) {
        db.createObjectStore('ereignis', { keyPath: 'id' }).createIndex('offen', 'offen');
        db.createObjectStore('inhalt', { keyPath: 'fach' });
        db.createObjectStore('meta');
      },
      // Beim Abmelden in einem anderen Fenster nicht im Weg stehen
      blocking: (_alt, _neu, e) => { (e.target as IDBDatabase).close(); if (s) s.zu = true; },
      terminated: () => { if (s) s.zu = true; },
    });
    return (s = new Speicher(db));
  }

  static loesche = (konto: string): Promise<void> => deleteDB(name(konto));
  schliesse = (): void => this.db.close();

  async lies<K extends keyof Meta>(feld: K): Promise<Meta[K] | undefined> { return (await this.db.get('meta', feld)) as Meta[K] | undefined; }
  async setze<K extends keyof Meta>(feld: K, wert: Meta[K]): Promise<void> { await this.db.put('meta', wert, feld); }

  ereignisse = () => this.db.getAll('ereignis');
  /** Noch nicht übertragene, auch aus anderen Fenstern. */
  offene = async (): Promise<Ereignis[]> => (await this.db.getAllFromIndex('ereignis', 'offen', 1)).map((x) => x.e);

  /** Der Server kennt ein anderes Protokoll: alles gilt wieder als nicht übertragen. */
  async vonVorn(): Promise<void> {
    const t = this.db.transaction(['ereignis', 'meta'], 'readwrite'), s = t.objectStore('ereignis');
    for (const x of await s.getAll()) void s.put({ ...x, offen: 1 });
    void t.objectStore('meta').put(0, 'stand');
    void t.objectStore('meta').put(null, 'marke');
    await t.done;
  }

  /** Schreibt neue Ereignisse samt Laufnummer, alle oder keines. Erst danach gilt eine Antwort als gegeben. */
  async neu(es: Ereignis[]): Promise<void> {
    const t = this.db.transaction(['ereignis', 'meta'], 'readwrite', { durability: 'strict' });
    await Promise.all([...es.map((e) => t.objectStore('ereignis').put({ id: e.id, e, offen: 1 })), t.objectStore('meta').put(es.at(-1)!.nr, 'nr'), t.done]);
  }

  /** Übernimmt eine Antwort des Servers in einem Zug: Bestätigtes, Neues und den Stand. */
  async uebernimm(bestaetigt: Ereignis[], vomServer: Ereignis[], stand: number, marke: string | null): Promise<void> {
    const t = this.db.transaction(['ereignis', 'meta'], 'readwrite'), s = t.objectStore('ereignis');
    for (const e of bestaetigt) void s.put({ id: e.id, e, offen: 0 });
    for (const e of vomServer) void s.put({ id: e.id, e, offen: 0 });
    void t.objectStore('meta').put(stand, 'stand');
    void t.objectStore('meta').put(marke, 'marke');
    await t.done;
  }

  /** Füllt eine neu angelegte Datenbank mit dem, was das offene Fenster noch weiß. */
  async fuelle(meta: Meta, ereignisse: Ereignis[], offen: ReadonlySet<string>): Promise<void> {
    const t = this.db.transaction(['ereignis', 'meta'], 'readwrite');
    for (const e of ereignisse) void t.objectStore('ereignis').put({ id: e.id, e, offen: offen.has(e.id) ? 1 : 0 });
    for (const [k, v] of Object.entries(meta)) void t.objectStore('meta').put(v, k);
    await t.done;
  }

  inhalt = (fach: string) => this.db.get('inhalt', fach);
  async setzeInhalt(fach: string, marke: string, paket: Paket): Promise<void> { await this.db.put('inhalt', { fach, marke, paket }); }
}
