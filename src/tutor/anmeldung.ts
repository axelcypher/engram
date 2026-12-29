import { type ChildProcess, spawn } from 'node:child_process';
import { type Aktion, befehlFuer, type Cli, type Einrichtung, umgebung } from './befehle.ts';

export const LOGIN_MS = 15 * 60_000;
const KURZ_MS = 30_000, MAX_AUSGABE = 8000, MAX_EINGABE = 512;
const ERLAUBTE_LINKS = new Set(['claude.ai', 'claude.com', 'auth.openai.com', 'chatgpt.com']);

export type Ende = 'fertig' | 'fehler' | 'abgebrochen' | 'zeit';
export interface Lauf {
  cli: Cli; aktion: Aktion; laeuft: boolean; ausgabe: string; links: string[]; code?: string;
  /** Hier darf eine Zeile eingegeben werden. */
  eingabe: boolean;
  bis: string; ende?: Ende;
}
export interface Stand { angemeldet: boolean; bis?: string; bald?: boolean }

const STEUER = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
export const saeubere = (t: string): string => t.replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '').replace(STEUER, '');

/** Nur Adressen der Anbieter werden anklickbar. */
export function linksAus(t: string): string[] {
  return [...new Set(t.match(/https:\/\/[^\s"'<>]+/g) ?? [])].filter((x) => { try { const u = new URL(x); return u.protocol === 'https:' && ERLAUBTE_LINKS.has(u.hostname) && !u.username && !u.port; } catch { return false; } });
}
export const codeAus = (t: string): string | undefined => /^\s*([A-Z0-9]{4,5}-[A-Z0-9]{4,6})\s*$/m.exec(t)?.[1];

/** Eine Zeile, keine Steuerzeichen, begrenzte Länge. */
export function pruefeEingabe(t: unknown): string | undefined {
  if (typeof t !== 'string') return undefined;
  const z = t.trim();
  return z && z.length <= MAX_EINGABE && z.replace(STEUER, '') === z && !z.includes('\n') ? z : undefined;
}

export function standAus(cli: Cli, code: number | null, text: string, jetzt = Date.now()): Stand {
  const angemeldet = code === 0 && !/not logged in/i.test(text);
  if (!angemeldet || cli !== 'claude') return { angemeldet };
  const zeile = /^\s*Sign-in.*$/m.exec(text)?.[0] ?? '', bis = /\b(\d{4}-\d{2}-\d{2})\b/.exec(zeile)?.[1];
  const bald = /any day now|may have ended/i.test(zeile) || (bis !== undefined && Date.parse(bis) - jetzt < 7 * 86_400_000);
  return { angemeldet, ...(bis && { bis }), ...(bald && { bald }) };
}

/** Beendet das Programm samt allem, was es gestartet hat. */
export function beende(p: ChildProcess): void {
  const weg = (s: NodeJS.Signals) => { try { process.kill(-p.pid!, s); } catch { p.kill(s); } };
  if (p.pid === undefined || p.exitCode !== null || p.signalCode !== null) return;
  weg('SIGTERM');
  setTimeout(() => { if (p.exitCode === null && p.signalCode === null) weg('SIGKILL'); }, 3000).unref();
}

/** Die Login-Konsole: je CLI höchstens ein Lauf. Aus- und Eingaben bleiben im Speicher und stehen in keinem Protokoll. */
export class Konsole {
  #laeufe = new Map<Cli, { lauf: Lauf; roh: string; p: ChildProcess; fertig: Promise<number | null> }>();
  constructor(private e: Einrichtung, private tmp: string, private loginMs = LOGIN_MS) {}

  starte(cli: unknown, aktion: unknown): Lauf | undefined {
    const befehl = befehlFuer(cli, aktion);
    if (!befehl) return undefined;
    const c = cli as Cli, a = aktion as Aktion;
    if (this.#laeufe.get(c)?.lauf.laeuft) return this.zeige(c);
    const dauer = a === 'anmelden' ? this.loginMs : KURZ_MS;
    const lauf: Lauf = { cli: c, aktion: a, laeuft: true, ausgabe: '', links: [], eingabe: false, bis: new Date(Date.now() + dauer).toISOString() };
    const p = spawn(this.e.programme[c], [...befehl], { cwd: this.tmp, env: umgebung(this.e, this.tmp), shell: false, detached: true, stdio: [c === 'claude' && a === 'anmelden' ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const x = { lauf, roh: '', p, fertig: Promise.resolve<number | null>(null) };
    const nimm = (d: string) => {
      x.roh = (x.roh + d).slice(-4 * MAX_AUSGABE);
      lauf.ausgabe = saeubere(x.roh).slice(-MAX_AUSGABE);
      lauf.links = linksAus(lauf.ausgabe);
      lauf.code = c === 'codex' && a === 'anmelden' ? codeAus(lauf.ausgabe) : undefined;
      lauf.eingabe = lauf.laeuft && c === 'claude' && a === 'anmelden' && lauf.links.length > 0;
    };
    for (const s of [p.stdout, p.stderr]) s?.setEncoding('utf8').on('data', nimm);
    p.stdin?.on('error', () => {});
    const uhr = setTimeout(() => { lauf.ende ??= 'zeit'; beende(p); }, dauer);
    x.fertig = new Promise((gut) => {
      const zu = (code: number | null) => { clearTimeout(uhr); if (!lauf.laeuft) return; lauf.laeuft = lauf.eingabe = false; lauf.ende ??= code === 0 ? 'fertig' : 'fehler'; gut(code); };
      p.on('error', () => { nimm('\nDas Programm lässt sich nicht starten.\n'); zu(null); });
      p.on('close', zu);
    });
    this.#laeufe.set(c, x);
    return this.zeige(c);
  }

  zeige(cli: Cli): Lauf | undefined { const x = this.#laeufe.get(cli); return x && { ...x.lauf }; }

  gibEin(cli: Cli, text: unknown): boolean {
    const x = this.#laeufe.get(cli), zeile = pruefeEingabe(text);
    if (!x?.lauf.laeuft || !x.lauf.eingabe || zeile === undefined || !x.p.stdin?.writable) return false;
    x.p.stdin.write(`${zeile}\n`);
    return true;
  }

  brichAb(cli: Cli): void {
    const x = this.#laeufe.get(cli);
    if (!x?.lauf.laeuft) return;
    x.lauf.ende = 'abgebrochen';
    beende(x.p);
  }

  /** Fragt die CLI selbst. Läuft gerade etwas anderes, gibt es keine Auskunft. */
  async stand(cli: Cli): Promise<Stand | undefined> {
    const vorher = this.#laeufe.get(cli);
    if (vorher?.lauf.laeuft && vorher.lauf.aktion !== 'status') return undefined;
    this.starte(cli, 'status');
    const x = this.#laeufe.get(cli)!, code = await x.fertig;
    // Was vorher in der Konsole stand, bleibt dort stehen.
    if (vorher && !vorher.lauf.laeuft && this.#laeufe.get(cli) === x) this.#laeufe.set(cli, vorher);
    else if (!vorher && this.#laeufe.get(cli) === x) this.#laeufe.delete(cli);
    return x.lauf.ende === 'zeit' || code === null ? undefined : standAus(cli, code, x.lauf.ausgabe);
  }
  schliesse(): void { for (const { p } of this.#laeufe.values()) beende(p); }
}
