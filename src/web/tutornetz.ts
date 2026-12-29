import type { TutorCli, Tutorsicht } from '../core/tutor.ts';
import type { Lauf, Stand } from '../tutor/anmeldung.ts';

/** Der Tutor lebt auf dem Server. Anders als das Lernen geht er nur mit Verbindung. */
export async function frage<T>(pfad: string, koerper?: object): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api/tutor${pfad}`, { cache: 'no-store', ...(koerper && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(koerper) }) }); } catch { throw new Error('Keine Verbindung.'); }
  const json = r.headers.get('content-type')?.includes('json') ? ((await r.json().catch(() => ({}))) as T & { fehler?: string[] }) : undefined;
  if (r.status === 401) throw new Error('Deine Anmeldung ist abgelaufen.');
  if (!r.ok || !json) throw new Error(json?.fehler?.[0] ?? 'Der Server antwortet gerade nicht.');
  return json;
}
export const alsText = (e: unknown): string => (e as Error).message;

export interface Uebersicht {
  clis: { cli: TutorCli; name: string; modell: string }[];
  themen: { id: string; titel: string; phase: Tutorsicht['phase']; schritte: number; fertig: number; karten: number; geaendert: string }[];
}
export type Staende = Partial<Record<TutorCli, Stand | null>>;
export type Thema = { id: string } & Tutorsicht;
export interface Messung {
  je: { cli: TutorCli; schritt: string; aufrufe: number; fehler: number; dauer_ms: number; laengste_ms: number; tokens_ein: number; tokens_aus: number }[];
  letzte: { schritt: string; cli: TutorCli; modell: string; dauer_ms: number; tokens_ein: number | null; tokens_aus: number | null; fehler: string | null; zeit: string }[];
}
export type { Lauf, Stand };

export const datum = (tag: string): string => new Date(`${tag}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
/** Was an einer Anmeldung zu tun ist, oder nichts. */
export function hinweis(name: string, s: Stand | null | undefined): string {
  if (!s) return '';
  if (!s.angemeldet) return `${name} ist noch nicht angemeldet.`;
  return s.bald ? `Die Anmeldung bei ${name} läuft ${s.bis ? `am ${datum(s.bis)}` : 'bald'} ab.` : '';
}
