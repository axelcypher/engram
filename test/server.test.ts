import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ereignis, Paket } from '../src/core/types.ts';
import { baueApp } from '../src/server/app.ts';
import { type Db, migriere, verbinde } from '../src/server/db.ts';
import { ladeKonfiguration } from '../src/server/konfiguration.ts';
import { japanisch } from './daten/ja.ts';

const url = process.env.TEST_DATABASE_URL, origin = 'http://localhost:8080';

const TON = Array.from({ length: 35 }, (_, i) => strToU8(`Ton ${i}`));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
function zip(p: Paket): Buffer {
  const datei = (art: string) => p.manifest.fach.arten.find((a) => a.art === art)!.datei, dateien: Record<string, unknown[]> = { beziehungen: p.beziehungen, medien: p.medien };
  for (const a of p.manifest.fach.arten) dateien[a.datei] = [];
  for (const e of p.eintraege) dateien[datei(e.art)]!.push(e);
  const manifest = { ...p.manifest, dateien: Object.fromEntries(Object.entries(dateien).map(([n, l]) => [n, { datei: `${n}.json`, anzahl: l.length }])) };
  return Buffer.from(zipSync({ 'x/manifest.json': strToU8(JSON.stringify(manifest)), ...Object.fromEntries(Object.entries(dateien).map(([n, l]) => [`x/${n}.json`, strToU8(JSON.stringify({ eintraege: l }))])) }));
}
const paket = () => { const p = japanisch(); p.medien.forEach((m, i) => { m.sha256 = sha(TON[i]!); }); return p; };

describe.skipIf(!url)('Server', () => {
  let db: Db, app: FastifyInstance, cookie: string, konto: string;
  const hole = (pfad: string, c = cookie) => app.inject({ url: pfad, headers: { cookie: c } });
  const sende = (pfad: string, daten: unknown, mehr: Record<string, string> = {}) => app.inject({ method: 'POST', url: pfad, headers: { cookie, origin, ...mehr }, payload: daten as object });
  const lade = (b: Buffer) => sende('/api/einspielen', b, { 'content-type': 'application/zip' });

  beforeAll(async () => {
    db = verbinde(url!);
    await db.query('drop schema public cascade; create schema public');
    await migriere(db, 'migrations');
    const k = ladeKonfiguration({ DATABASE_URL: url, TEST_LOGIN: 'true', PUBLIC_URL: origin, MEDIA_DIR: await mkdtemp(join(tmpdir(), 'engram-')) });
    app = await baueApp(db, k);
    const r = await app.inject('/auth/login');
    cookie = String(r.headers['set-cookie']).split(';')[0]!;
    konto = (await hole('/api/ich')).json<{ id: string }>().id;
  });
  afterAll(async () => { await app?.close(); await db?.end(); });

  it('wiederholt Migrationen nicht', async () => expect(await migriere(db, 'migrations')).toEqual([]));
  it('verlangt eine Anmeldung und die eigene Herkunft', async () => {
    for (const p of ['/api/ich', '/api/faecher', '/api/inhalt/ja', `/api/medien/${'0'.repeat(64)}`]) expect((await hole(p, '')).statusCode).toBe(401);
    expect((await sende('/api/abgleich', {}, { origin: 'https://fremd.example' })).statusCode).toBe(403);
    expect((await app.inject('/health')).json()).toEqual({ ok: true });
  });
  it('erlaubt die Testanmeldung nur auf localhost', () => {
    expect(() => ladeKonfiguration({ DATABASE_URL: 'x', TEST_LOGIN: 'true', PUBLIC_URL: 'https://engram.example' })).toThrow(/localhost/);
    expect(() => ladeKonfiguration({ DATABASE_URL: 'x' })).toThrow(/OIDC/);
  });

  it('spielt Ton und Kartensatz ein, ganz oder gar nicht', async () => {
    const zuFrueh = await lade(zip(paket()));
    expect(zuFrueh.statusCode).toBe(422);
    expect(zuFrueh.json().fehler[0]).toMatch(/35 Tondateien fehlen/);
    expect((await hole('/api/faecher')).json()).toEqual([]);

    const ton = Buffer.from(zipSync(Object.fromEntries(TON.map((t, i) => [`audio/${i}.mp3`, t]))));
    expect((await lade(ton)).json()).toEqual({ ton: 35 });
    expect((await lade(zip(paket()))).json().bericht).toMatchObject({ fach: 'ja', geaendert: 0, entfallen: 0, neu: paket().eintraege.length });
    const inhalt = (await hole('/api/inhalt/ja'));
    expect(inhalt.headers.etag).toMatch(/^"ja-1-\d+"$/);
    expect((await app.inject({ url: '/api/inhalt/ja', headers: { cookie, 'if-none-match': String(inhalt.headers.etag) } })).statusCode).toBe(304);
    const m = await hole(`/api/medien/${sha(TON[3]!)}`);
    expect([m.headers['content-type'], m.body]).toEqual(['audio/mpeg', 'Ton 3']);
  });
  it('zählt Änderungen und lehnt verschwundene Einträge ab', async () => {
    const p = paket();
    p.eintraege[0]!.merkhilfe = 'neu';
    expect((await lade(zip(p))).json().bericht).toMatchObject({ neu: 0, geaendert: 1, vorher: 'test' });
    p.eintraege = p.eintraege.filter((e) => e.id !== 'ja:p-02');
    const r = await lade(zip(p));
    expect([r.statusCode, r.json().fehler]).toEqual([422, ['ja:p-02: fehlt in der Lieferung, ohne als entfallen markiert zu sein.']]);
    expect((await hole('/api/inhalt/ja')).headers.etag).toMatch(/^"ja-2-/);
    expect((await lade(Buffer.from('kein zip'))).statusCode).toBe(422);
    const q = paket();
    delete (q.manifest.fach as Partial<typeof q.manifest.fach>).beziehungsarten;
    expect((await lade(zip(q))).statusCode).toBe(422);
    for (const kaputt of [(x: Paket) => { x.eintraege[0]!.position = 1.5; }, (x: Paket) => { x.eintraege[0]!.merkhilfe = 'a\u0000b'; }, (x: Paket) => { delete (x.manifest as Partial<Paket['manifest']>).datenVersion; }]) {
      const x = paket();
      kaputt(x);
      const a = await lade(zip(x));
      expect([a.statusCode, a.json().fehler[0]]).toEqual([422, expect.stringMatching(/nicht richtig aufgebaut/)]);
    }
  });
  it('entzieht die Verwaltung sofort, wenn die Kennung nicht mehr in der Liste steht', async () => {
    const andere = await baueApp(db, ladeKonfiguration({ DATABASE_URL: url, TEST_LOGIN: 'true', PUBLIC_URL: origin, ADMIN_SUBJECTS: 'jemand' }));
    expect((await andere.inject({ url: '/api/ich', headers: { cookie } })).json().verwaltet).toBe(false);
    await andere.close();
    expect((await hole('/api/ich')).json().verwaltet).toBe(true);
  });

  const ereignis = (nr: number, zeit = '2026-01-01T10:00:00.000Z'): Ereignis =>
    ({ id: randomUUID(), geraet: 'pc', nr, zeit, lerntag: zeit.slice(0, 10), typ: 'mehr', daten: { fach: 'ja' } });
  const marken = new Map<number, string>();
  const gleiche = async (seit: number, ereignisse: unknown[], k = konto, marke = marken.get(seit)) => {
    const r = await sende('/api/abgleich', { konto: k, seit, marke, ereignisse }), b = r.json();
    if (b.marke) marken.set(b.stand, b.marke);
    return r;
  };

  it('nimmt Ereignisse einmal an und liefert sie jedem Gerät', async () => {
    const alt = '2026-01-01T10:00:00.000Z', a = ereignis(1, alt), b = ereignis(2, alt);
    const r = (await gleiche(0, [a, b, a])).json();
    expect(r).toMatchObject({ stand: 2, mehr: false });
    expect(r.ereignisse).toEqual([a, b]);
    expect((await gleiche(2, [a, b])).json()).toEqual({ ereignisse: [], stand: 2, marke: b.id, mehr: false, abgelehnt: [] });
    const c = ereignis(3, alt);
    expect((await gleiche(1, [c], konto, a.id)).json().ereignisse).toEqual([b, c]);
  });
  it('setzt Zeitpunkte in der Zukunft auf den Empfang', async () => {
    const e = ereignis(4, '2999-01-01T00:00:00.000Z'), r = (await gleiche(3, [e])).json();
    expect(Math.abs(Date.parse(r.ereignisse[0].zeit) - Date.now())).toBeLessThan(5000);
  });
  it('berichtigt den Lerntag einer vorgehenden Uhr', async () => {
    const heute = new Date(), voraus = new Date(heute.getTime() + 400 * 86_400_000 + 60_000), tag = (d: Date) => d.toISOString().slice(0, 10);
    const r = (await gleiche(4, [{ ...ereignis(5, voraus.toISOString()), lerntag: tag(voraus) }])).json();
    expect(Date.parse(r.ereignisse[0].lerntag) - Date.parse(tag(heute))).toBeLessThanOrEqual(86_400_000);
    expect(Date.parse(r.ereignisse[0].lerntag) - Date.parse(tag(heute))).toBeGreaterThanOrEqual(0);
  });
  it('bemerkt ein anderes Protokoll nach einer zurückgespielten Sicherung', async () => {
    expect((await gleiche(3, [], konto, randomUUID())).json()).toEqual({ vonVorn: true });
    expect((await gleiche(99, [])).json()).toEqual({ vonVorn: true });
  });
  it('verliert bei gleichzeitigem Abgleich nichts', async () => {
    const r = await Promise.all(Array.from({ length: 12 }, (_, i) => gleiche(5, [ereignis(10 + i), ereignis(50 + i)])));
    expect(r.every((x) => x.statusCode === 200)).toBe(true);
    const alle = (await gleiche(5, [])).json();
    expect([alle.ereignisse.length, alle.stand]).toEqual([24, 29]);
  });
  it('lehnt fremde Konten und Unsinn ab', async () => {
    expect((await gleiche(0, [], randomUUID())).statusCode).toBe(400);
    for (const kaputt of [{}, null]) expect((await gleiche(0, [kaputt])).statusCode).toBe(400);
  });
  it('lehnt kaputte Ereignisse einzeln ab', async () => {
    const kaputt = [{ typ: 'x' }, { lerntag: '2027-13-01' }, { lerntag: '2027-02-30' }, { zeit: 'Foo 1' }, { daten: [] }, { daten: { a: '\u0000' } }, { daten: { a: '\ud800' } }].map((x) => ({ ...ereignis(1), ...x }));
    const gut = ereignis(90, '2026-01-01T10:00:00.000Z'), r = (await gleiche(29, [...kaputt, gut])).json();
    expect(r.ereignisse).toEqual([gut]);
    expect(r.abgelehnt).toEqual(kaputt.map((x) => x.id));
  });
  it('liest Inhalte erst nach der Anmeldung ein', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/einspielen', headers: { origin, 'content-type': 'application/zip' }, payload: Buffer.alloc(8) });
    expect(r.statusCode).toBe(401);
    expect((await sende('/api/abgleich', Buffer.alloc(8), { 'content-type': 'application/zip' })).statusCode).toBe(415);
  });
  it('meldet ab', async () => {
    expect((await sende('/auth/logout', {})).json()).toEqual({ ziel: '/' });
    expect((await hole('/api/ich')).statusCode).toBe(401);
  });
});
