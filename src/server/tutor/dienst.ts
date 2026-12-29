import type { TutorCli } from '../../core/tutor.ts';
import type { Lauf, Stand } from '../../tutor/anmeldung.ts';
import type { Ergebnis } from '../../tutor/aufruf.ts';
import type { Anfrage } from '../../tutor/befehle.ts';
import type { Tutorkonfiguration } from '../konfiguration.ts';

/** Länger als der Dienst selbst einem Aufruf gibt, auch wenn vorher noch einer läuft. */
const FRAGE_MS = 520_000, KURZ_MS = 45_000;
export class Dienstfehler extends Error {}

/** Verbindung zum Tutor-Dienst. Nur Engram kennt Adresse und Schlüssel. */
export class Tutordienst {
  constructor(private k: Tutorkonfiguration) {}

  private async rufe<T>(weg: string, koerper: object | undefined, ms: number): Promise<{ status: number; daten: T }> {
    try {
      const r = await fetch(this.k.url + weg, { method: koerper ? 'POST' : 'GET', headers: { authorization: `Bearer ${this.k.schluessel}`, ...(koerper && { 'content-type': 'application/json' }) }, body: koerper && JSON.stringify(koerper), signal: AbortSignal.timeout(ms), redirect: 'error' });
      if (r.status !== 200 && r.status !== 400) throw new Dienstfehler(`Status ${r.status}`);
      return { status: r.status, daten: (await r.json()) as T };
    } catch (e) { throw e instanceof Dienstfehler ? e : new Dienstfehler((e as Error).name); }
  }
  async frage(a: Anfrage): Promise<Ergebnis> { const r = await this.rufe<Ergebnis>('/frage', a, FRAGE_MS); if (r.status !== 200) throw new Dienstfehler('Anfrage abgelehnt'); return r.daten; }

  /** Nur welche CLI und welcher Knopf. Was davon es gibt, entscheidet der Dienst. */
  starte = async (cli: unknown, aktion: unknown): Promise<Lauf | null> => { const r = await this.rufe<{ lauf?: Lauf }>('/anmeldung', { cli, aktion }, KURZ_MS); return r.daten.lauf ?? null; };
  zeige = async (cli: TutorCli): Promise<Lauf | null> => (await this.rufe<{ lauf: Lauf | null }>(`/anmeldung/${cli}`, undefined, KURZ_MS)).daten.lauf;
  gibEin = async (cli: TutorCli, text: unknown): Promise<Lauf | null> => (await this.rufe<{ lauf?: Lauf }>(`/anmeldung/${cli}/eingabe`, { text }, KURZ_MS)).daten.lauf ?? null;
  brichAb = async (cli: TutorCli): Promise<Lauf | null> => (await this.rufe<{ lauf: Lauf | null }>(`/anmeldung/${cli}/abbrechen`, {}, KURZ_MS)).daten.lauf;
  stand = async (cli: TutorCli): Promise<Stand | null> => (await this.rufe<{ stand: Stand | null }>(`/anmeldung/${cli}/stand`, {}, KURZ_MS)).daten.stand;
}
