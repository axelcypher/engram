import { createHash, timingSafeEqual } from 'node:crypto';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { Konsole } from './anmeldung.ts';
import { Aufrufe } from './aufruf.ts';
import { type Anfrage, type Cli, CLIS, type Einrichtung, ordner } from './befehle.ts';

export interface Dienstkonfiguration extends Einrichtung { schluessel: string; tmp: string; loginMs?: number; antwortMs?: number }

const MAX_ANFRAGE = 512 * 1024;
const fingerabdruck = (t: string) => createHash('sha256').update(t).digest();
const antworte = (r: ServerResponse, status: number, daten: object = {}): void => { r.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(daten)); };

async function koerper(q: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const teile: Buffer[] = [];
  let n = 0;
  for await (const t of q) { n += (t as Buffer).length; if (n > MAX_ANFRAGE) return undefined; teile.push(t as Buffer); }
  try { const j: unknown = JSON.parse(Buffer.concat(teile).toString('utf8') || '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : undefined; } catch { return undefined; }
}

export function pruefeAnfrage(b: Record<string, unknown>): Anfrage | undefined {
  const text = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;
  const { cli, modell, aufwand, grund, anfrage, schema } = b;
  if (!CLIS.includes(cli as Cli) || !text(modell, 80) || !/^[a-z0-9][a-z0-9.-]*$/.test(modell) || (aufwand !== 'low' && aufwand !== 'medium') || !text(grund, 20_000) || !text(anfrage, 200_000)) return undefined;
  if (!schema || typeof schema !== 'object' || JSON.stringify(schema).length > 50_000) return undefined;
  return { cli: cli as Cli, modell, aufwand, grund, anfrage, schema };
}

/** Der Dienst neben Engram: Er kennt keine Konten und keine Themen, nur die beiden CLIs. */
export async function baueDienst(k: Dienstkonfiguration): Promise<Server> {
  for (const cli of CLIS) { await mkdir(ordner(k, cli), { recursive: true, mode: 0o700 }); await chmod(ordner(k, cli), 0o700); }
  await writeFile(join(ordner(k, 'codex'), 'config.toml'), 'cli_auth_credentials_store = "file"\n', { mode: 0o600 });
  await mkdir(k.tmp, { recursive: true });
  const konsole = new Konsole(k, k.tmp, k.loginMs), aufrufe = new Aufrufe(k, k.tmp, k.antwortMs), soll = fingerabdruck(`Bearer ${k.schluessel}`);

  const bearbeite = async (q: IncomingMessage, r: ServerResponse): Promise<void> => {
    const weg = (q.url ?? '').split('?')[0]!, art = q.method;
    if (art === 'GET' && weg === '/health') return antworte(r, 200, { ok: true });
    if (!timingSafeEqual(fingerabdruck(q.headers.authorization ?? ''), soll)) return antworte(r, 401);
    const m = /^\/anmeldung\/(claude|codex)(?:\/(eingabe|abbrechen|stand))?$/.exec(weg), cli = m?.[1] as Cli | undefined;
    if (art === 'GET' && cli && !m![2]) return antworte(r, 200, { lauf: konsole.zeige(cli) ?? null });
    if (art !== 'POST') return antworte(r, 404);
    const b = await koerper(q);
    if (!b) return antworte(r, 400);
    if (weg === '/frage') {
      const a = pruefeAnfrage(b);
      if (!a) return antworte(r, 400);
      const e = await aufrufe.frage(a);
      // Nur Zahlen und die Art eines Fehlers, keine Texte.
      console.log(JSON.stringify({ aufruf: a.cli, modell: a.modell, dauer_ms: e.dauer_ms, tokens_ein: e.tokens_ein, tokens_aus: e.tokens_aus, fehler: e.fehler ?? null }));
      return antworte(r, 200, e);
    }
    if (weg === '/anmeldung') { const l = konsole.starte(b.cli, b.aktion); return l ? antworte(r, 200, { lauf: l }) : antworte(r, 400); }
    if (cli && m![2] === 'eingabe') return konsole.gibEin(cli, b.text) ? antworte(r, 200, { lauf: konsole.zeige(cli) }) : antworte(r, 400);
    if (cli && m![2] === 'abbrechen') { konsole.brichAb(cli); return antworte(r, 200, { lauf: konsole.zeige(cli) ?? null }); }
    if (cli && m![2] === 'stand') return antworte(r, 200, { stand: (await konsole.stand(cli)) ?? null });
    return antworte(r, 404);
  };
  const server = createServer((q, r) => { bearbeite(q, r).catch((e: unknown) => { console.error(JSON.stringify({ fehler: e instanceof Error ? e.name : 'unbekannt' })); if (!r.headersSent) antworte(r, 500); else r.end(); }); });
  // Eine Antwort des Modells darf dauern, und mehrere warten hintereinander.
  server.requestTimeout = 0;
  server.on('close', () => { konsole.schliesse(); aufrufe.schliesse(); });
  return server;
}
