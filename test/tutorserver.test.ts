import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { baueGraph, ganzer, zustand } from '../src/core/graph.ts';
import { heute } from '../src/core/tagesziel.ts';
import type { Tat, Tutorsicht } from '../src/core/tutor.ts';
import { Agentenplan } from '../src/server/agentenplan.ts';
import { baueApp } from '../src/server/app.ts';
import { type Db, migriere, verbinde } from '../src/server/db.ts';
import { ladeKonfiguration } from '../src/server/konfiguration.ts';
import { baueDienst } from '../src/tutor/dienst.ts';

const url = process.env.TEST_DATABASE_URL, origin = 'http://localhost:8080', schluessel = 't'.repeat(40), mcp = 'x'.repeat(40);
type Antwort = any;
const m = (...t: string[]) => t.map((text, i) => ({ text, denkfehler: i ? `Irrtum ${i}` : null }));
const vorfrage = { frage: { text: 'Was hält eine Brücke?', prueft: 'Kräfte', moeglichkeiten: m('Der Bogen', 'Das Geländer', 'Die Farbe'), richtig: 0 }, einschaetzung: null };
const einschaetzung = { frage: null, einschaetzung: { ziel: 'Warum ein Bogen trägt', gedanken: [{ name: 'Druck', traegt: 'Druck geht nach unten', endet: 'Seitenkraft', offen: null }] } };
const weg = { titel: 'Bögen', schritte: [
  { id: 'a', name: 'Druck geht nach unten', aussage: 'Gewicht drückt nach unten.', baut_auf: [], bekannt: true, eintrag: null, geltung: 'fest' },
  { id: 'b', name: 'Bogen lenkt um', aussage: 'Ein Bogen lenkt Druck zur Seite.', baut_auf: ['a'], bekannt: false, eintrag: null, geltung: 'fest' },
  { id: 'c', name: 'Widerlager hält', aussage: 'Das Widerlager hält die Seitenkraft.', baut_auf: ['b'], bekannt: false, eintrag: null, geltung: 'faustregel' },
] };
const frage = (text: string) => ({ art: 'wahl', text, moeglichkeiten: m('Genau so', 'Andersherum', 'Gar nicht'), richtig: 0, erwartet: null, bestaetigung: 'Darum.' });
const schritt = (t = 'Was passiert?') => ({ erklaerung: 'So geht das.', anschauung: { art: 'zeilen', titel: null, zeilen: [{ text: 'Zeile', marke: 'a' }] }, frage: frage(t) });
const anders = { richtig: false, rueckmeldung: 'Noch nicht.', vorstellung: 'x', erklaerung: 'Andersherum erklärt.', anschauung: null, frage: frage('Und jetzt?'), fehlt: null };
const gilt = { ...anders, richtig: true, rueckmeldung: 'Trägt.', vorstellung: null, erklaerung: null, frage: null };
const abschluss = { zusammenhang: ['Erst Druck.', 'Dann Bogen.'], karten: [{ schritt: 's2', frage: 'Warum trägt ein Bogen?', antwort: 'Weil er Druck zur Seite lenkt.', kernpunkt: 'Druck zur Seite' }, { schritt: 's3', frage: 'Was hält die Seitenkraft?', antwort: 'Das Widerlager.', kernpunkt: 'Widerlager' }] };

describe.skipIf(!url)('Tutor in Engram', () => {
  let db: Db, app: FastifyInstance, dienst: Server, daten: string, ich: string, fremd: string, konto: string, k: ReturnType<typeof ladeKonfiguration>;
  const hole = async (pfad: string, c = ich) => { const r = await app.inject({ url: pfad, headers: { cookie: c } }); return { status: r.statusCode, j: r.json() as Antwort }; };
  const sende = async (pfad: string, payload: object, c = ich) => { const r = await app.inject({ method: 'POST', url: pfad, headers: { cookie: c, origin }, payload }); return { status: r.statusCode, j: r.json() as Antwort }; };
  const lege = (cli: string, ...a: object[]) => writeFile(join(daten, cli, 'antworten.json'), JSON.stringify(a));
  const starts = async () => (await Promise.all(['claude', 'codex'].map((c) => readFile(join(daten, c, 'starts.jsonl'), 'utf8').catch(() => '')))).join('').split('\n').filter(Boolean).map((z) => JSON.parse(z).a as string[]);
  const ruhig = (id: string) => vi.waitFor(async () => { const t = (await hole(`/api/tutor/themen/${id}`)).j as Tutorsicht; if ((t.wartet && !t.wartet.fehler) || t.zwischen.some((z) => z.antwort === undefined && !z.fehler)) throw new Error('wartet'); return t; }, { timeout: 10_000, interval: 40 });
  const tu = async (id: string, tat: Tat) => { const r = await sende(`/api/tutor/themen/${id}`, tat); expect(r.status, JSON.stringify(r.j)).toBe(200); return ruhig(id); };
  const antworte = (t: Tutorsicht, text: string): Tat => { const r = t.runden[t.jetzt!]!; return { art: 'antworte', schritt: t.jetzt!, runde: r.length - 1, wahl: r.at(-1)!.frage.moeglichkeiten.indexOf(text), grund: 'Deshalb.' }; };
  const beginne = async (cli = 'claude') => { const r = await sende('/api/tutor/themen', { ziel: 'Warum trägt ein Bogen?', cli }); expect(r.status, JSON.stringify(r.j)).toBe(200); return r.j.id as string; };
  /** Bis zum ersten Schritt. */
  const bisSchritt = async (cli = 'claude', ...mehr: object[]) => {
    await lege(cli, vorfrage, einschaetzung, weg, ...mehr);
    const id = await beginne(cli), t = await ruhig(id);
    await tu(id, { art: 'vorwissen', frage: 0, wahl: t.vorfrage!.moeglichkeiten.indexOf('Der Bogen'), grund: 'Weil er drückt.' });
    return id;
  };
  const starte = async () => {
    const env = { DATABASE_URL: url, TEST_LOGIN: 'true', PUBLIC_URL: origin, MCP_API_KEY: mcp, MEDIA_DIR: await mkdtemp(join(tmpdir(), 'engram-')), TUTOR_URL: `http://127.0.0.1:${(dienst.address() as AddressInfo).port}/`, TUTOR_KEY: schluessel, TUTOR_GPT_MODEL: 'gpt-test' };
    k = ladeKonfiguration(env);
    app = await baueApp(db, k);
  };

  beforeAll(async () => {
    db = verbinde(url!);
    await db.query('drop schema public cascade; create schema public');
    await migriere(db, 'migrations');
    const ort = await mkdtemp(join(tmpdir(), 'tutor-')), bin = join(import.meta.dirname, 'daten/cli');
    daten = join(ort, 'daten');
    dienst = await baueDienst({ schluessel, programme: { claude: join(bin, 'claude'), codex: join(bin, 'codex') }, daten, tmp: join(ort, 'tmp') });
    await new Promise<void>((gut) => dienst.listen(0, '127.0.0.1', gut));
    await starte();
    ich = String((await app.inject('/auth/login')).headers['set-cookie']).split(';')[0]!;
    konto = (await hole('/api/ich')).j.id;
    // Ein zweites Konto ohne Freischaltung, angemeldet wie das erste
    const anderes = (await db.query<{ id: string }>("insert into konto (aussteller, subjekt, name) values ('t', 'x', 'Alex') returning id")).rows[0]!.id, { createHash } = await import('node:crypto');
    await db.query("insert into anmeldung (schluessel, konto, ablauf) values ($1, $2, now() + interval '1 day')", [createHash('sha256').update('fremd').digest('hex'), anderes]);
    fremd = 'engram=fremd';
  });
  beforeEach(() => db.query('delete from ereignis; delete from tutor_thema; delete from tutor_aufruf'));
  afterEach(() => { vi.useRealTimers(); });
  afterAll(async () => { await app?.close(); await db?.end(); dienst?.closeAllConnections(); dienst?.close(); });

  it('ist ohne Einrichtung aus und braucht einen langen Schlüssel', async () => {
    const env = { DATABASE_URL: url, TEST_LOGIN: 'true', PUBLIC_URL: origin };
    expect(ladeKonfiguration(env).tutor).toBeUndefined();
    expect(() => ladeKonfiguration({ ...env, TUTOR_URL: 'http://tutor', TUTOR_KEY: 'kurz' })).toThrow(/32/);
    const ohne = await baueApp(db, ladeKonfiguration(env));
    expect((await ohne.inject({ url: '/api/tutor', headers: { cookie: ich } })).statusCode).toBe(404);
    expect((await ohne.inject({ url: '/api/ich', headers: { cookie: ich } })).json()).not.toHaveProperty('tutor');
    expect((await ohne.inject({ url: '/api/faecher', headers: { cookie: ich } })).json()).toEqual([]);
    await ohne.close();
  });

  it('ist nur für freigeschaltete Konten da', async () => {
    expect((await hole('/api/ich', fremd)).j).toMatchObject({ name: 'Alex' });
    expect((await hole('/api/ich', fremd)).j).not.toHaveProperty('tutor');
    expect((await hole('/api/faecher', fremd)).j).toEqual([]);
    const id = await bisSchritt(), vorher = (await starts()).length;
    for (const p of ['/api/tutor', '/api/tutor/stand', '/api/tutor/messung', `/api/tutor/themen/${id}`, '/api/tutor/anmeldung/claude']) { expect((await hole(p, fremd)).status, p).toBe(403); expect((await hole(p, '')).status, p).toBe(401); }
    for (const [p, b] of [['/api/tutor/themen', { ziel: 'Warum so?', cli: 'claude' }], [`/api/tutor/themen/${id}`, { art: 'beginne' }], ['/api/tutor/anmeldung', { cli: 'claude', aktion: 'status' }], ['/api/tutor/anmeldung/claude/eingabe', { text: 'x' }], ['/api/tutor/anmeldung/claude/abbrechen', {}]] as const) expect((await sende(p, b, fremd)).status, p).toBe(403);
    expect(await starts()).toHaveLength(vorher);
    expect((await hole('/api/ich')).j).toMatchObject({ tutor: true });
    expect((await hole('/api/faecher')).j).toMatchObject([{ id: 'wissen', name: 'Wissen' }]);
  });

  it('startet über die Konsole nur die sechs Befehle', async () => {
    const vorher = (await starts()).length;
    for (const b of [{ cli: 'claude', aktion: 'exec' }, { cli: 'claude', aktion: '-p' }, { cli: 'codex', aktion: 'exec' }, { cli: 'claude', aktion: 'status && id' }, { cli: 'claude', aktion: ['status'] }, { cli: 'sh', aktion: 'status' }, { cli: '__proto__', aktion: 'status' }, { befehl: 'claude auth status' }, {}]) expect((await sende('/api/tutor/anmeldung', b)).status, JSON.stringify(b)).toBe(400);
    for (const p of ['/api/tutor/anmeldung/bash/eingabe', '/api/tutor/anmeldung/bash/abbrechen']) expect((await sende(p, { text: 'x' })).status).toBe(400);
    expect((await sende('/api/tutor/anmeldung/claude/eingabe', { text: 'x' })).status).toBe(400);
    expect(await starts()).toHaveLength(vorher);
    for (const cli of ['claude', 'codex']) for (const aktion of ['anmelden', 'status', 'abmelden']) {
      expect((await sende('/api/tutor/anmeldung', { cli, aktion, args: ['x'] })).status).toBe(200);
      await sende(`/api/tutor/anmeldung/${cli}/abbrechen`, {});
      await vi.waitFor(async () => { if ((await hole(`/api/tutor/anmeldung/${cli}`)).j.lauf.laeuft) throw new Error('läuft'); }, { timeout: 8000 });
    }
    const erlaubt = ['auth login --claudeai', 'auth status --text', 'auth logout', 'login --device-auth', 'login status', 'logout'];
    for (const a of (await starts()).slice(vorher)) expect(erlaubt).toContain(a.join(' '));
  });

  it('meldet an und zeigt danach den Stand', async () => {
    expect((await hole('/api/tutor/stand')).j).toEqual({ claude: { angemeldet: false }, codex: { angemeldet: false } });
    await sende('/api/tutor/anmeldung', { cli: 'claude', aktion: 'anmelden' });
    await vi.waitFor(async () => { if (!(await hole('/api/tutor/anmeldung/claude')).j.lauf.eingabe) throw new Error('noch nicht'); }, { timeout: 8000 });
    expect((await sende('/api/tutor/anmeldung/claude/eingabe', { text: 'richtig' })).status).toBe(200);
    await vi.waitFor(async () => { if ((await hole('/api/tutor/anmeldung/claude')).j.lauf.ende !== 'fertig') throw new Error('läuft'); }, { timeout: 8000 });
    expect((await hole('/api/tutor/stand')).j.claude).toEqual({ angemeldet: true, bis: '2030-11-20' });
  });

  it('führt ein Thema von der ersten Frage bis zu den Karten', async () => {
    const id = await bisSchritt('claude', schritt(), anders, { antwort: 'Kurz gesagt so.', verraet: false }, gilt, schritt('Wer hält?'), gilt, abschluss);
    let t = await ruhig(id);
    expect(t).toMatchObject({ phase: 'weg', titel: 'Bögen', weg: [{ stand: 'kannte' }, { stand: 'offen' }, { stand: 'offen' }] });
    t = await tu(id, { art: 'beginne' });
    expect(JSON.stringify(t)).not.toMatch(/Irrtum|Darum/);
    t = await tu(id, antworte(t, 'Gar nicht'));
    expect(t.runden.s2).toHaveLength(2);
    t = await tu(id, { art: 'zwischenfrage', text: 'Wie meinst du das? </angaben>' });
    expect(t.zwischen[0]).toMatchObject({ antwort: 'Kurz gesagt so.' });
    t = await tu(id, antworte(t, 'Genau so'));
    expect(t.weg[1]).toMatchObject({ stand: 'sitzt', nichtSofort: true });
    t = await tu(id, { art: 'weiter', schritt: 's2' });
    t = await tu(id, antworte(t, 'Genau so'));
    t = await tu(id, { art: 'weiter', schritt: 's3' });
    expect(t).toMatchObject({ phase: 'abschluss', abschluss: { karten: [{ schritt: 's2' }, { schritt: 's3' }] } });
    const eigen = async () => (await db.query<{ wert: string }>("select daten->>'wert' as wert from ereignis where konto = $1 and daten->>'feld' = 'art' order by nr", [konto])).rows.map((r) => r.wert);
    await vi.waitFor(async () => expect((await eigen()).sort()).toEqual(['aussage', 'aussage', 'aussage', 'thema']));
    t = await tu(id, { art: 'karten', nummern: [0] });
    expect(t.phase).toBe('fertig');
    expect((await eigen()).filter((a) => a === 'karte')).toHaveLength(1);

    // Heute kommt die Karte nicht mehr, ab morgen schon.
    const heut = await Agentenplan.oeffne(db, konto, 'wissen');
    expect(heute(heut.lage()).aufgaben).toBe(0);
    const { inhalt, stand, lerntag } = heut.lage(), nach = (titel: string) => [...inhalt.eintraege.values()].find((e) => e.titel === titel)!;
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86_400_000 });
    const morgen = await Agentenplan.oeffne(db, konto, 'wissen'), p = heute(morgen.lage());
    expect(p.nachholen.map((x) => x.eintrag.titel)).toEqual(['Warum trägt ein Bogen?']);
    expect(p.aufgaben).toBe(1);
    vi.useRealTimers();

    // Der Graph zeigt den Weg, Grundlagen zuerst, und die Karte an ihrem Schritt.
    const g = baueGraph(inhalt, stand), an = new Set(g.linien.filter((l) => l.an).map((l) => l.id)), bild = ganzer(g, inhalt, { linien: an }, new Map());
    const titel = (x: string) => inhalt.eintrag(x)!.titel;
    expect(bild.kanten.map((x) => [x.art.id, titel(x.a), titel(x.b)]).sort()).toEqual([['baut_auf', 'Bogen lenkt um', 'Widerlager hält'], ['baut_auf', 'Druck geht nach unten', 'Bogen lenkt um'], ['gehoert_zu', 'Warum trägt ein Bogen?', 'Bogen lenkt um']]);
    expect(zustand(inhalt, stand, nach('Bogen lenkt um'), lerntag)).toBe('gekonnt');
    expect(inhalt.beziehungenVon(nach('Bögen').id)).toHaveLength(4);

    const messung = (await hole('/api/tutor/messung')).j;
    expect(messung.letzte).toHaveLength(10);
    expect(messung.je).toContainEqual(expect.objectContaining({ cli: 'claude', schritt: 'schritt', aufrufe: 2, fehler: 0, tokens_ein: 200, tokens_aus: 40 }));
    expect((await hole('/api/tutor')).j.themen).toMatchObject([{ id, titel: 'Bögen', phase: 'fertig', schritte: 3, fertig: 3, karten: 1 }]);
  });

  it('gibt beim nächsten Thema mit, was schon da ist, und verbindet statt zu verdoppeln', async () => {
    const id = await bisSchritt('claude', schritt(), gilt);
    await tu(id, antworte(await tu(id, { art: 'beginne' }), 'Genau so'));
    const plan = await vi.waitFor(async () => { const p = await Agentenplan.oeffne(db, konto, 'wissen'); if (p.inhalt().eigene.length < 2) throw new Error('noch nicht'); return p; });
    const da = plan.inhalt().eigene.find((e) => e.art === 'aussage')!;
    await lege('claude', vorfrage, einschaetzung, { ...weg, schritte: weg.schritte.map((s) => (s.id === 'b' ? { ...s, eintrag: da.id } : { ...s, name: `${s.name} neu`, eintrag: 'erfunden' })) }, schritt(), gilt, schritt('Wer?'), gilt);
    const zwei = await beginne(), t0 = await ruhig(zwei);
    await tu(zwei, { art: 'vorwissen', frage: 0, wahl: null });
    expect(t0.vorfrage).toBeDefined();
    const anfragen = (await readFile(join(daten, 'claude', 'anfragen.jsonl'), 'utf8')).trim().split('\n').map((z) => JSON.parse(z) as string), letzte = anfragen.at(-1)!;
    expect(letzte).toContain(`"id":"${da.id}"`);
    expect(anfragen.at(-3)).toContain('"bekannt":[{"name":"Bogen lenkt um","stand":"gekonnt"}]');
    let t = await tu(zwei, { art: 'beginne' });
    t = await tu(zwei, { art: 'weiter', schritt: (await tu(zwei, antworte(t, 'Genau so'))).jetzt! });
    await tu(zwei, antworte(t, 'Genau so'));
    await vi.waitFor(async () => {
      const i = (await Agentenplan.oeffne(db, konto, 'wissen')).inhalt();
      expect(i.eigene.filter((e) => e.titel === 'Bogen lenkt um')).toHaveLength(1);
      expect(i.beziehungenVon(da.id).filter((b) => b.art === 'baut_auf' && b.nach === da.id)).toHaveLength(1);
    });
  });

  it('läuft genauso mit GPT', async () => {
    const id = await bisSchritt('codex', schritt()), t = await tu(id, { art: 'beginne' });
    expect(t).toMatchObject({ cli: 'codex', phase: 'lernen', runden: { s2: [{ erklaerung: 'So geht das.' }] } });
    expect((await starts()).at(-1)).toEqual(expect.arrayContaining(['exec', '--model', 'gpt-test', '--effort', 'low']));
    expect((await starts()).at(-2)).toEqual(expect.arrayContaining(['--effort', 'medium']));
  });

  it('fordert Unpassendes einmal neu an und behält sonst den Stand', async () => {
    await lege('claude', { frage: null, einschaetzung: null }, vorfrage);
    const id = await beginne();
    expect((await ruhig(id)).vorfrage).toBeDefined();
    await lege('claude', { quatsch: 1 }, { frage: 'x' });
    let t = await tu(id, { art: 'vorwissen', frage: 0, wahl: null });
    expect(t.wartet).toEqual({ art: 'vorwissen', fehler: 'Claude hat zweimal unpassend geantwortet.' });
    await lege('claude', { limit: true });
    t = await tu(id, { art: 'nochmal' });
    expect(t.wartet!.fehler).toMatch(/Limit bei Claude/);
    await lege('codex', einschaetzung, weg);
    t = await tu(id, { art: 'nochmal', cli: 'codex' });
    expect(t).toMatchObject({ cli: 'codex', phase: 'weg' });
    expect((await hole('/api/tutor/messung')).j.letzte.map((x: Antwort) => x.fehler)).toEqual([null, null, 'limit', 'format', 'format', null, 'format']);
  });

  it('lässt einen unterbrochenen Aufruf wiederholen und nimmt nichts Fremdes an', async () => {
    const id = await bisSchritt();
    await db.query(`update tutor_thema set stand = jsonb_set(jsonb_set(stand, '{phase}', '"lernen"'), '{wartet}', '{"art":"schritt"}') where id = $1`, [id]);
    expect((await hole(`/api/tutor/themen/${id}`)).j.wartet.fehler).toMatch(/unterbrochen/);
    for (const b of [{}, { art: 'x' }, { art: 'beginne', mehr: 1 }, { art: 'antworte', schritt: 's2', runde: -1 }]) expect((await sende(`/api/tutor/themen/${id}`, b)).status).toBe(400);
    expect((await sende('/api/tutor/themen/kein', { art: 'beginne' })).status).toBe(400);
    expect((await sende('/api/tutor/themen', { ziel: '', cli: 'claude' })).status).toBe(400);
  });

  it('bietet Agenten dasselbe an, aber keine Anmeldung', async () => {
    const ruf = async (method: string, params: object) => { const r = await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${mcp}`, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' }, payload: { jsonrpc: '2.0', id: 1, method, params } }); return JSON.parse(r.body.startsWith('{') ? r.body : r.body.split('\n').find((x) => x.startsWith('data: {'))!.slice(6)).result as Antwort; };
    expect((await ruf('tools/list', {})).tools.map((x: Antwort) => x.name).filter((n: string) => /tutor|anmeld|login|konsole/.test(n))).toEqual(['tutor_lies', 'tutor_tu']);
    await lege('claude', vorfrage);
    const r = JSON.parse((await ruf('tools/call', { name: 'tutor_tu', arguments: { konto, beginn: { ziel: 'Warum trägt ein Bogen?', cli: 'claude' } } })).content[0].text);
    await ruhig(r.id);
    expect(JSON.parse((await ruf('tools/call', { name: 'tutor_lies', arguments: { konto, thema: r.id, messung: true } })).content[0].text)).toMatchObject({ vorfrage: { nummer: 0 }, messung: { letzte: [{ schritt: 'vorwissen' }] } });
    const anderes = (await db.query<{ id: string }>("select id from konto where name = 'Alex'")).rows[0]!.id;
    expect((await ruf('tools/call', { name: 'tutor_lies', arguments: { konto: anderes } })).isError).toBe(true);
  });
});
