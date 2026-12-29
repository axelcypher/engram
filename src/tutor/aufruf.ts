import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beende } from './anmeldung.ts';
import { type Anfrage, argumente, type Cli, type Einrichtung, umgebung } from './befehle.ts';

export type Fehlerart = 'limit' | 'anmeldung' | 'zeit' | 'format' | 'fehler';
export interface Ergebnis { antwort?: unknown; fehler?: Fehlerart; dauer_ms: number; tokens_ein: number | null; tokens_aus: number | null }
const ANTWORT_MS = 240_000, MAX_AUSGABE = 4_000_000;

type Lose = Record<string, unknown>;
const objekt = (x: unknown): Lose => (x && typeof x === 'object' ? (x as Lose) : {});
const zahl = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const lies = (t: string): unknown => { try { return JSON.parse(t); } catch { return undefined; } };

/** Ordnet eine Meldung der CLI ein. Der Text selbst wird nicht weitergegeben. */
export function fehlerart(text: string, status?: unknown): Fehlerart {
  if (status === 401 || /not logged in|log ?in again|\/login|login (?:expired|reached)|unauthorized|invalid (?:authentication|bearer)|refresh token|\b401\b/i.test(text)) return 'anmeldung';
  if (status === 429 || /usage limit|rate.?limit|limit reached|hit your .*limit|too many requests|\b429\b/i.test(text)) return 'limit';
  return 'fehler';
}

type Ausgabe = Omit<Ergebnis, 'dauer_ms'>;
export function liesClaude(aus: string, err: string): Ausgabe {
  const j = objekt(lies(aus)), u = objekt(j.usage), da = Object.keys(u).length > 0;
  const tokens = { tokens_ein: da ? zahl(u.input_tokens) + zahl(u.cache_creation_input_tokens) + zahl(u.cache_read_input_tokens) : null, tokens_aus: da ? zahl(u.output_tokens) : null };
  if (j.is_error !== false) return { fehler: j.subtype === 'error_max_structured_output_retries' ? 'format' : fehlerart(`${String(j.result ?? '')} ${err}`, j.api_error_status), ...tokens };
  return j.structured_output && typeof j.structured_output === 'object' ? { antwort: j.structured_output, ...tokens } : { fehler: 'format', ...tokens };
}

export function liesCodex(aus: string, err: string, datei: string | undefined, code: number | null): Ausgabe {
  const zeilen = aus.split('\n').map((z) => objekt(lies(z))), fertig = zeilen.findLast((z) => z.type === 'turn.completed'), u = objekt(fertig?.usage);
  const tokens = { tokens_ein: fertig ? zahl(u.input_tokens) : null, tokens_aus: fertig ? zahl(u.output_tokens) : null };
  if (code !== 0 || !fertig) return { fehler: fehlerart(`${zeilen.filter((z) => z.type === 'turn.failed' || z.type === 'error').map((z) => JSON.stringify(z)).join(' ')} ${err}`), ...tokens };
  const antwort = datei === undefined ? undefined : lies(datei);
  return antwort && typeof antwort === 'object' ? { antwort, ...tokens } : { fehler: 'format', ...tokens };
}

/** Je CLI läuft höchstens ein Aufruf, weitere warten. */
export class Aufrufe {
  #reihe = new Map<Cli, Promise<unknown>>();
  #offen = new Set<ReturnType<typeof spawn>>();
  constructor(private e: Einrichtung, private tmp: string, private antwortMs = ANTWORT_MS) {}

  frage(a: Anfrage): Promise<Ergebnis> {
    const davor = this.#reihe.get(a.cli) ?? Promise.resolve(), jetzt = davor.then(() => this.#rufe(a));
    this.#reihe.set(a.cli, jetzt.catch(() => {}));
    return jetzt;
  }

  async #rufe(a: Anfrage): Promise<Ergebnis> {
    const d = await mkdtemp(join(this.tmp, 'aufruf-')), leer = join(d, 'leer'), dateien = { grund: join(d, 'grund.txt'), schema: join(d, 'schema.json'), antwort: join(d, 'antwort.json') }, beginn = Date.now();
    try {
      await mkdir(leer);
      await writeFile(dateien.grund, a.grund);
      await writeFile(dateien.schema, JSON.stringify(a.schema));
      const p = spawn(this.e.programme[a.cli], argumente(a, dateien), { cwd: leer, env: umgebung(this.e, d), shell: false, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
      this.#offen.add(p);
      let aus = '', err = '', zeit = false;
      p.stdout.setEncoding('utf8').on('data', (t: string) => { aus += t; if (aus.length > MAX_AUSGABE) beende(p); });
      p.stderr.setEncoding('utf8').on('data', (t: string) => { err = (err + t).slice(-20_000); });
      p.stdin.on('error', () => {});
      p.stdin.end(a.cli === 'claude' ? a.anfrage : `${a.grund}\n\n${a.anfrage}`);
      const uhr = setTimeout(() => { zeit = true; beende(p); }, this.antwortMs);
      const code = await new Promise<number | null>((gut) => { p.on('error', () => gut(null)); p.on('close', gut); });
      clearTimeout(uhr);
      this.#offen.delete(p);
      const dauer_ms = Date.now() - beginn;
      if (zeit) return { fehler: 'zeit', dauer_ms, tokens_ein: null, tokens_aus: null };
      return { ...(a.cli === 'claude' ? liesClaude(aus, err) : liesCodex(aus, err, await readFile(dateien.antwort, 'utf8').catch(() => undefined), code)), dauer_ms };
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  }
  schliesse(): void { for (const p of this.#offen) beende(p); }
}
