import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { type AddressInfo, connect, createServer as netz } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { codeAus, linksAus, pruefeEingabe, saeubere, standAus } from '../src/tutor/anmeldung.ts';
import { baueAusgang, erlaubt } from '../src/tutor/ausgang.ts';
import { fehlerart, liesClaude, liesCodex } from '../src/tutor/aufruf.ts';
import { BEFEHLE, befehlFuer, CLIS } from '../src/tutor/befehle.ts';
import { baueDienst } from '../src/tutor/dienst.ts';

const schluessel = 's'.repeat(40), schema = { type: 'object' };
type Antwort = any;

describe('Tutor-Dienst', () => {
  let server: Server, basis: string, daten: string;
  const ruf = async (weg: string, koerper?: object, kopf: Record<string, string> = { authorization: `Bearer ${schluessel}` }) => {
    const r = await fetch(basis + weg, koerper ? { method: 'POST', headers: { ...kopf, 'content-type': 'application/json' }, body: JSON.stringify(koerper) } : { headers: kopf });
    return { status: r.status, j: (await r.json()) as Antwort };
  };
  const starts = async (cli: string) => (await readFile(join(daten, cli, 'starts.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map((z) => JSON.parse(z) as Antwort);
  const warte = (cli: string, ob: (l: Antwort) => boolean) => vi.waitFor(async () => { const l = (await ruf(`/anmeldung/${cli}`)).j.lauf; if (!l || !ob(l)) throw new Error(JSON.stringify(l)); return l; }, { timeout: 10_000, interval: 30 });
  const frage = (x: object = {}) => ({ cli: 'claude', modell: 'modell-1', aufwand: 'low', grund: 'Grund', anfrage: 'Frage', schema, ...x });

  beforeAll(async () => {
    const ort = await mkdtemp(join(tmpdir(), 'tutor-')), bin = join(import.meta.dirname, 'daten/cli');
    daten = join(ort, 'daten');
    process.env.GEHEIM_IM_DIENST = 'x';
    server = await baueDienst({ schluessel, programme: { claude: join(bin, 'claude'), codex: join(bin, 'codex') }, daten, tmp: join(ort, 'tmp'), proxy: 'http://ausgang:8091', antwortMs: 1500 });
    await new Promise<void>((gut) => server.listen(0, '127.0.0.1', gut));
    basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { delete process.env.GEHEIM_IM_DIENST; server.closeAllConnections(); return new Promise((gut) => server.close(gut)); });

  it('kennt genau sechs feste Befehle', () => {
    expect(BEFEHLE).toEqual({
      claude: { anmelden: ['auth', 'login', '--claudeai'], status: ['auth', 'status', '--text'], abmelden: ['auth', 'logout'] },
      codex: { anmelden: ['login', '--device-auth'], status: ['login', 'status'], abmelden: ['logout'] },
    });
    expect(CLIS.flatMap((c) => Object.keys(BEFEHLE[c]))).toHaveLength(6);
    expect(befehlFuer('claude', 'constructor')).toBeUndefined();
    expect(befehlFuer('__proto__', 'status')).toBeUndefined();
  });

  it('startet über die Konsole nichts anderes', async () => {
    const vorher = [...(await starts('claude')), ...(await starts('codex'))].length;
    const versuche: object[] = [
      { cli: 'claude' }, { cli: 'claude', aktion: 'mcp' }, { cli: 'claude', aktion: '-p' }, { cli: 'claude', aktion: 'status; id' }, { cli: 'claude', aktion: ['auth', 'login'] }, { cli: 'claude', aktion: 'toString' }, { cli: 'claude', aktion: '' },
      { cli: 'codex', aktion: 'exec' }, { cli: 'codex', aktion: 'anmelden --with-api-key' }, { cli: 'bash', aktion: 'status' }, { cli: '../claude', aktion: 'status' }, { cli: '__proto__', aktion: 'status' }, { cli: ['claude'], aktion: 'status' }, { befehl: 'claude' },
    ];
    for (const v of versuche) expect((await ruf('/anmeldung', v)).status, JSON.stringify(v)).toBe(400);
    for (const w of ['/anmeldung/bash', '/anmeldung/claude/exec', '/exec', '/anmeldung/claude/../../x']) expect((await ruf(w, {})).status, w).toBe(404);
    expect([...(await starts('claude')), ...(await starts('codex'))]).toHaveLength(vorher);
    // Zusätze zu einem gültigen Knopf bleiben ohne Wirkung.
    await ruf('/anmeldung', { cli: 'claude', aktion: 'status', args: ['-p', 'x'], text: 'x' });
    await warte('claude', (l) => !l.laeuft);
    expect((await starts('claude')).at(-1)!.a).toEqual(['auth', 'status', '--text']);
  });

  it('antwortet nur mit Schlüssel', async () => {
    for (const w of ['/anmeldung/claude', '/frage']) { expect((await ruf(w, undefined, {})).status).toBe(401); expect((await ruf(w, undefined, { authorization: 'Bearer falsch' })).status).toBe(401); }
    expect((await ruf('/health', undefined, {})).status).toBe(200);
  });

  it('meldet Claude mit Link und Code an', async () => {
    expect((await ruf('/anmeldung/claude/stand', {})).j.stand).toEqual({ angemeldet: false });
    expect((await ruf('/anmeldung/claude/eingabe', { text: 'zu früh' })).status).toBe(400);
    await ruf('/anmeldung', { cli: 'claude', aktion: 'anmelden' });
    const l = await warte('claude', (x) => x.eingabe);
    expect(l.links).toEqual(['https://claude.ai/oauth/authorize?code=true&state=abc']);
    // Ein zweiter Druck startet nichts Neues, und die Auskunft stört den Login nicht.
    expect((await ruf('/anmeldung', { cli: 'claude', aktion: 'abmelden' })).j.lauf.aktion).toBe('anmelden');
    expect((await ruf('/anmeldung/claude/stand', {})).j.stand).toBeNull();
    for (const text of ['', 'a\nb', 'a\u001b[A', 'x'.repeat(513), 5]) expect((await ruf('/anmeldung/claude/eingabe', { text })).status).toBe(400);
    expect((await ruf('/anmeldung/claude/eingabe', { text: ' richtig ' })).status).toBe(200);
    expect((await warte('claude', (x) => !x.laeuft)).ende).toBe('fertig');
    expect((await ruf('/anmeldung/claude/stand', {})).j.stand).toEqual({ angemeldet: true, bis: '2030-11-20' });
    expect((await ruf('/anmeldung/claude')).j.lauf.aktion).toBe('anmelden');
    expect((await ruf('/anmeldung/claude/eingabe', { text: 'zu spät' })).status).toBe(400);
  });

  it('zeigt bei Codex Link und Einmalcode und lässt sich abbrechen', async () => {
    await ruf('/anmeldung', { cli: 'codex', aktion: 'anmelden' });
    const l = await warte('codex', (x) => x.code);
    expect(l).toMatchObject({ code: 'ABCD-12EFG', links: ['https://auth.openai.com/codex/device'], eingabe: false, laeuft: true });
    expect(l.ausgabe).not.toContain('\u001b');
    expect((await ruf('/anmeldung/codex/eingabe', { text: 'x' })).status).toBe(400);
    await ruf('/anmeldung/codex/abbrechen', {});
    expect((await warte('codex', (x) => !x.laeuft)).ende).toBe('abgebrochen');
  });

  it('ruft Claude mit leerem Ordner, eigener Umgebung und der Anfrage über stdin auf', async () => {
    const r = await ruf('/frage', frage({ anfrage: 'Geheimer Text' }));
    expect(r.j).toMatchObject({ antwort: { laenge: 13, grund: 'Grund' }, tokens_ein: 15, tokens_aus: 7 });
    const s = (await starts('claude')).at(-1)!;
    expect(s.cwd).toEqual([]);
    expect(s.a).toEqual(expect.arrayContaining(['--tools', '', '--strict-mcp-config', '--permission-prompts', 'none']));
    expect(JSON.stringify(s.a)).not.toContain('Geheimer');
    expect(s.env).toEqual(expect.arrayContaining(['CLAUDE_CONFIG_DIR', 'HTTPS_PROXY', 'DISABLE_AUTOUPDATER']));
    expect(s.env.filter((x: string) => /GEHEIM|TUTOR|KEY|TOKEN/.test(x))).toEqual([]);
  });

  it('ruft Codex ohne Werkzeuge auf, die Grundanweisung steht vorn', async () => {
    const r = await ruf('/frage', frage({ cli: 'codex' }));
    expect(r.j).toMatchObject({ antwort: { laenge: 'Grund\n\nFrage'.length }, tokens_ein: 20, tokens_aus: 3 });
    const a = (await starts('codex')).at(-1)!.a as string[];
    expect(a.at(-1)).toBe('-');
    expect(a.filter((_, i) => a[i - 1] === '--disable')).toEqual(['shell_tool', 'unified_exec', 'apps', 'plugins', 'browser_use', 'computer_use', 'image_generation', 'view_image', 'multi_agent']);
    expect((await ruf('/frage', frage({ cli: 'codex', anfrage: 'KAPUTT' }))).j.fehler).toBe('format');
  });

  it('nennt Limit und Zeitüberschreitung und nimmt nur passende Anfragen an', async () => {
    expect((await ruf('/frage', frage({ anfrage: 'LIMIT' }))).j.fehler).toBe('limit');
    expect((await ruf('/frage', frage({ anfrage: 'LANGE' }))).j.fehler).toBe('zeit');
    for (const x of [{ modell: '--danger' }, { modell: 'a b' }, { aufwand: 'max' }, { cli: 'sh' }, { schema: 'x' }, { anfrage: '' }]) expect((await ruf('/frage', frage(x))).status, JSON.stringify(x)).toBe(400);
  });

  it('schreibt Codex vor, die Anmeldung als Datei abzulegen', async () => {
    expect(await readFile(join(daten, 'codex', 'config.toml'), 'utf8')).toContain('cli_auth_credentials_store = "file"');
    await writeFile(join(daten, 'codex', 'da'), '');
    expect((await ruf('/anmeldung/codex/stand', {})).j.stand).toEqual({ angemeldet: true });
  });
});

describe('Bausteine der Konsole', () => {
  it('macht nur Adressen der Anbieter anklickbar', () => {
    expect(linksAus('https://claude.ai/a https://claude.ai.boese.org/ http://claude.ai/ https://x@claude.ai/ https://chatgpt.com/b https://auth.openai.com:8443/')).toEqual(['https://claude.ai/a', 'https://chatgpt.com/b']);
  });
  it('entfernt Steuerzeichen', () => { expect(saeubere('\u001b[1mA\u001b[0m\r\nB\u202e\u001b]8;;x\u0007C')).toBe('A\nBC'); expect(codeAus('Code\n  AB12-CDEF3\n')).toBe('AB12-CDEF3'); expect(pruefeEingabe('  abc#def ')).toBe('abc#def'); });
  it('erinnert, bevor die Anmeldung bei Claude abläuft', () => {
    const t = (b: string) => `Login method: x\nSign-in ends: between ${b} and 2027-01-20`;
    expect(standAus('claude', 0, t('2027-01-10'), Date.parse('2027-01-05'))).toEqual({ angemeldet: true, bis: '2027-01-10', bald: true });
    expect(standAus('claude', 0, t('2027-01-10'), Date.parse('2026-12-05'))).toEqual({ angemeldet: true, bis: '2027-01-10' });
    expect(standAus('claude', 0, 'Sign-in ends: any day now')).toEqual({ angemeldet: true, bald: true });
    expect(standAus('codex', 1, 'Not logged in')).toEqual({ angemeldet: false });
  });
  it('ordnet Fehler ein', () => {
    expect(fehlerart('Error: Not logged in. Run `codex login`')).toBe('anmeldung');
    expect(fehlerart('You\'ve hit your usage limit')).toBe('limit');
    expect(fehlerart('kaputt')).toBe('fehler');
    expect(liesClaude('kein JSON', '').fehler).toBe('fehler');
    expect(liesClaude('{"is_error":false,"result":"x"}', '').fehler).toBe('format');
    expect(liesCodex('{"type":"turn.failed","error":{"message":"rate limit reached"}}', '', undefined, 1).fehler).toBe('limit');
  });
});

describe('Ausgang', () => {
  it('lässt nur bekannte Adressen durch', async () => {
    expect(erlaubt('claude.ai:443')).toBe('claude.ai');
    for (const z of ['claude.ai:80', 'example.org:443', 'claude.ai.example.org:443', '10.0.0.1:443', '', 'claude.ai:443/x']) expect(erlaubt(z)).toBeUndefined();
    const ziel = netz((s) => { s.end('hallo'); });
    await new Promise<void>((gut) => ziel.listen(0, '127.0.0.1', gut));
    const a = baueAusgang(['claude.ai'], () => connect((ziel.address() as AddressInfo).port, '127.0.0.1'));
    await new Promise<void>((gut) => a.listen(0, '127.0.0.1', gut));
    const sprich = (z: string) => new Promise<string>((gut) => { let t = ''; const s = connect((a.address() as AddressInfo).port, '127.0.0.1', () => s.write(`CONNECT ${z} HTTP/1.1\r\nHost: ${z}\r\n\r\n`)); s.on('data', (d) => { t += String(d); }); s.on('close', () => gut(t)); });
    expect(await sprich('claude.ai:443')).toMatch(/200[\s\S]*hallo/);
    expect(await sprich('example.org:443')).toMatch(/^HTTP\/1.1 403/);
    a.close(); ziel.close();
  });
});
