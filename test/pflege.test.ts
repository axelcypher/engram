import { createHash, randomUUID } from 'node:crypto';
import { zipSync } from 'fflate';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Eintrag, Paket } from '../src/core/types.ts';
import { baueApp } from '../src/server/app.ts';
import { type Db, migriere, verbinde } from '../src/server/db.ts';
import { fuehreZusammen, spieleEin } from '../src/server/import.ts';
import { ladeKonfiguration } from '../src/server/konfiguration.ts';
import { tonart } from '../src/server/mcp.ts';
import { Medienablage } from '../src/server/medien.ts';
import { flicke } from '../src/server/pflege.ts';
import { japanisch } from './daten/ja.ts';
import { zip } from './daten/zip.ts';

const url = process.env.TEST_DATABASE_URL, schluessel = 'x'.repeat(40);
const mp3 = (n: number) => Buffer.from([0x49, 0x44, 0x33, n]), sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('Zusammenführen', () => {
  const e = (mehr: object) => ({ id: 'ja:w-1', art: 'wort', position: 1, merkhilfe: 'a', ...mehr }) as Eintrag;
  it('nimmt je Feld die Seite, die etwas geändert hat', () => {
    expect(fuehreZusammen(e({}), e({ merkhilfe: 'b' }), e({ position: 5 }))).toEqual({ satz: e({ merkhilfe: 'b', position: 5 }), streit: false });
    expect(fuehreZusammen(e({}), e({ merkhilfe: 'b' }), e({ merkhilfe: 'c' }))).toEqual({ satz: e({ merkhilfe: 'b' }), streit: true });
    expect(fuehreZusammen(e({}), e({ merkhilfe: 'b' }), e({ merkhilfe: 'b' })).streit).toBe(false);
  });
  it('bewahrt entfernte Felder und auf dem Server angelegte Sätze', () => {
    const { merkhilfe: _, ...ohne } = e({});
    expect(fuehreZusammen(e({}), ohne as Eintrag, e({})).satz).toEqual(ohne);
    expect(fuehreZusammen(null, e({}), undefined)).toEqual({ satz: e({}), streit: false });
    expect(fuehreZusammen(null, e({ entfallen: true }), e({})).streit).toBe(true);
    expect(fuehreZusammen(null, e({ titel: 'a' }), e({ titel: 'b', ungenau: {} }))).toEqual({ satz: e({ titel: 'a' }), streit: true });
  });
  it('führt auch innerhalb von Objekten zusammen, Listen aber ganz', () => {
    const f = (a: number, b: number, l = [1]) => e({ fachdaten: { a, b, l } });
    expect(fuehreZusammen(f(1, 1), f(2, 1), f(1, 2))).toEqual({ satz: f(2, 2), streit: false });
    expect(fuehreZusammen(f(1, 1), f(1, 1, [1, 2]), f(1, 1, [1, 3]))).toEqual({ satz: f(1, 1, [1, 2]), streit: true });
  });
  it('flickt nach RFC 7396', () => {
    expect(flicke({ a: { b: 1, c: 2 }, l: [1, 2] }, { a: { b: null, d: 3 }, l: [3] })).toEqual({ a: { c: 2, d: 3 }, l: [3] });
  });
  it('erkennt Aufnahmen an ihrem Inhalt', () => {
    expect([mp3(0), Buffer.from('OggS'), Buffer.from('RIFF0000WAVE'), Buffer.from('<html>'), Buffer.alloc(0)].map(tonart)).toEqual(['mp3', 'ogg', 'wav', undefined, undefined]);
  });
});

describe.skipIf(!url)('Pflege über MCP', () => {
  let db: Db, app: FastifyInstance, ablage: Medienablage, konfiguration: ReturnType<typeof ladeKonfiguration>;
  const paket = (): Paket => { const p = japanisch(); p.medien.forEach((m, i) => { m.sha256 = sha(mp3(i)); }); return p; };
  const rufe = (methode: string, params: object = {}, kopf: Record<string, string> = {}) => app.inject({
    method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${schluessel}`, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18', ...kopf }, payload: { jsonrpc: '2.0', id: 1, method: methode, params },
  });
  // Die Antwort kommt je nach Fassung des Protokolls als JSON oder als einzelnes Ereignis.
  const lies = (t: string) => JSON.parse(t.startsWith('{') ? t : t.split('\n').find((z) => z.startsWith('data: {'))!.slice(6)) as { result?: { isError?: boolean; content: { text: string }[]; tools: { name: string; annotations: { readOnlyHint: boolean } }[]; instructions: string }; error?: { message: string } };
  const werkzeug = async (name: string, args: object) => {
    const r = lies((await rufe('tools/call', { name, arguments: args })).body);
    if (!r.result) throw new Error(r.error?.message);
    const text = r.result.content[0]!.text;
    return r.result.isError ? { fehler: text } : JSON.parse(text);
  };
  const anlass = { fach: 'ja', wer: 'Test', grund: 'weil' };
  const aendere = (aenderungen: object[], mehr: object = {}) => werkzeug('aendere', { ...anlass, ...mehr, aenderungen });
  const eintrag = async (id: string) => (await werkzeug('lies', { ids: [id] })).eintraege[0]?.daten;

  beforeAll(async () => {
    db = verbinde(url!);
    await db.query('drop schema public cascade; create schema public');
    await migriere(db, 'migrations');
    konfiguration = ladeKonfiguration({ DATABASE_URL: url, TEST_LOGIN: 'true', PUBLIC_URL: 'http://localhost:8080', MCP_API_KEY: schluessel, MCP_INSTRUCTIONS: 'Nur nach Absprache.', MEDIA_DIR: await mkdtemp(join(tmpdir(), 'engram-')) });
    app = await baueApp(db, konfiguration);
    ablage = new Medienablage(konfiguration.medien);
    for (let i = 0; i < 35; i++) await ablage.lege(mp3(i));
  });
  beforeEach(async () => {
    await db.query('truncate fach, konto cascade');
    await spieleEin(db, ablage, paket());
  });
  afterAll(async () => { await app?.close(); await db?.end(); });

  it('verlangt den Schlüssel', async () => {
    for (const authorization of ['', 'Bearer falsch', `Bearer ${schluessel}x`]) expect((await rufe('tools/list', {}, { authorization })).statusCode).toBe(401);
    expect(() => ladeKonfiguration({ DATABASE_URL: 'x', TEST_LOGIN: 'true', MCP_API_KEY: 'kurz' })).toThrow(/32/);
    const { mcp: _, ...ohne } = konfiguration, zu = await baueApp(db, ohne);
    expect((await zu.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${schluessel}`, origin: 'http://localhost:8080' }, payload: {} })).statusCode).toBe(404);
    await zu.close();
    // Der Schlüssel öffnet nur den Anschluss, nicht die übrige Schnittstelle.
    expect((await app.inject({ url: '/api/ich', headers: { authorization: `Bearer ${schluessel}` } })).statusCode).toBe(401);
  });
  it('stellt sich vor und kennzeichnet lesende Werkzeuge', async () => {
    const r = lies((await rufe('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).body);
    expect(r.result!.instructions).toMatch(/Der Server ist führend[^]*Nur nach Absprache\.$/);
    const { tools } = lies((await rufe('tools/list')).body).result!;
    expect(tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name)).toEqual(['faecher', 'suche', 'lies', 'verlauf', 'meldungen', 'konten', 'lernstand', 'lernliste', 'eintrag_lernstand', 'lernprotokoll', 'naechste_aufgabe', 'uebe', 'hoere']);
    expect(tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name)).toEqual(['aendere', 'nimm_zurueck', 'lege_ton_ab', 'lade_teil', 'spiele_ein', 'hole_paket', 'einspielfreigabe', 'meldung_erledigt', 'beantworte', 'korrigiere', 'mehr_lernen', 'nimm_schritt_zurueck', 'stelle_ein', 'bearbeite_eintrag', 'eigener_eintrag']);
  });

  it('sucht in Titel, Lesung, Bedeutung und Satztext', async () => {
    const ids = async (s: object) => (await werkzeug('suche', { fach: 'ja', ...s })).treffer.map((t: { id: string }) => t.id);
    expect((await ids({ text: '橋' }))[0]).toBe('ja:w-15');
    expect(await ids({ text: 'はし' })).toEqual(['ja:w-15', 'ja:w-16']);
    expect(await ids({ text: 'nasenbluten' })).toEqual(['ja:w-12']);
    expect(await ids({ text: '家で食べます' })).toEqual(['ja:s-01']);
    expect(await ids({ text: '%' })).toEqual([]);
    expect(await werkzeug('suche', { fach: 'ja', arten: ['wort'], grenze: 2, ab: 1 })).toMatchObject({ gesamt: 35, treffer: [{ id: 'ja:w-02', bedeutungen: '1: Zeitung' }, { id: 'ja:w-03' }] });
    expect(await ids({ verbunden_mit: 'ja:w-29' })).toEqual(['ja:t-2', 'ja:w-30']);
  });
  it('verträgt leere Felder aus einem ZIP', async () => {
    await db.query(`update eintrag set daten = daten || '{"bedeutungen": null, "teile": null}' where id = 'ja:t-1'`);
    expect((await werkzeug('suche', { fach: 'ja', arten: ['thema'] })).gesamt).toBe(2);
  });
  it('liest Einträge mit allem, was daran hängt', async () => {
    const r = await werkzeug('lies', { ids: ['ja:w-31', 'ja:w-99'] });
    expect(r.unbekannt).toEqual(['ja:w-99']);
    expect(r.eintraege[0]).toMatchObject({ daten: { titel: '家' }, medien: [{ id: 'ja:a-31' }], kontexte: { anzahl: 1, beispiele: [{ id: 'ja:s-01', text: '家で食べます。' }] } });
    expect(r.eintraege[0].beziehungen).toContainEqual({ id: 'ja:r-nicht_als_falsche_antwort-1', art: 'nicht_als_falsche_antwort', von: 'ja:w-31', nach: 'ja:w-19', titel: '通り' });
    expect((await werkzeug('faecher', {}))[0]).toMatchObject({ id: 'ja', seitZipGeaendert: 0, saetze: expect.arrayContaining([{ satz: 'eintrag', art: 'wort', anzahl: 35, entfallen: 0, letzte: 'ja:w-35' }]) });
  });

  const neuesWort = (daten: object = {}) => ({ id: 'ja:w-36', neu: true, daten: { art: 'wort', position: 36, titel: '犬', bedeutungen: [{ nr: 1, texte: ['Hund'] }], fachdaten: { schreibungen: ['犬'], lesungen: ['いぬ'], furigana: [{ text: '犬', lesung: 'いぬ' }], wortart: 'nomen', formen: [] }, ...daten } });
  it('legt ein Wort mit Beziehung und Ton in einem Zug an', async () => {
    const ton = Buffer.concat([mp3(99), randomBytesFest]);
    const medium = { satz: 'medium', id: 'ja:a-36', neu: true, daten: { art: 'ton', zu: 'ja:w-36', datei: 'audio/36.mp3', sha256: sha(ton) } };
    const beziehung = { satz: 'beziehung', id: 'ja:r-neu', neu: true, daten: { art: 'thema', von: 'ja:w-36', nach: 'ja:t-1' } };
    expect((await aendere([medium, beziehung, neuesWort()])).fehler).toMatch(/1 Tondatei fehlt/);
    expect((await werkzeug('lege_ton_ab', { wer: 'Test', base64: ton.toString('base64'), sha256: sha(mp3(1)) })).fehler).toMatch(/nicht vollständig/);
    expect((await werkzeug('lege_ton_ab', { wer: 'Test', base64: Buffer.from('<html>').toString('base64') })).fehler).toMatch(/keine Aufnahme/);
    expect(await werkzeug('lege_ton_ab', { wer: 'Test', base64: ton.toString('base64'), sha256: sha(ton) })).toMatchObject({ sha256: sha(ton), datei: expect.stringMatching(/^audio\/[0-9a-f]{16}\.mp3$/) });
    const probe = await aendere([medium, beziehung, neuesWort()], { probe: true });
    expect([probe.probe, probe.angelegt.length, await eintrag('ja:w-36')]).toEqual([true, 3, undefined]);
    const r = await aendere([medium, beziehung, neuesWort()]);
    expect([r.angelegt.sort(), r.aenderungen.length]).toEqual([['ja:a-36', 'ja:r-neu', 'ja:w-36'], 3]);
    expect((await werkzeug('lies', { ids: ['ja:w-36'] })).eintraege[0]).toMatchObject({ seitZipGeaendert: true, medien: [{ id: 'ja:a-36' }], beziehungen: [{ id: 'ja:r-neu', titel: 'Alltag' }] });
  });
  it('lehnt Fehlerhaftes ganz ab', async () => {
    const gut = { id: 'ja:w-02', daten: { merkhilfe: 'gut' } };
    for (const [schlecht, fehler] of [
      [{ id: 'ja:w-99', daten: {} }, /gibt es nicht/],
      [{ id: 'ja:w-01', neu: true, daten: {} }, /gibt es schon/],
      [{ id: 'ja:w-01', daten: { art: 'phrase' } }, /Die Art bleibt gleich/],
      [{ id: 'ja:w-01', daten: { id: 'ja:w-50' } }, /ID bleibt/],
      [{ id: 'ja:w-01', daten: { bedeutungen: null } }, /keine Antwort für „verstehen“/],
      [{ id: 'ja:w-01', daten: { antworten: { verstehen: 'speisen' } } }, /antworten\.verstehen/],
      [{ id: 'ja:w-01', daten: { antworten: { kennen: ['speisen'] } } }, /antworten\.kennen/],
      [{ id: 'ja:w-01', daten: { fachdaten: { lesungen: 'たべる' } } }, /fachdaten\.lesungen“ ist sonst Liste, hier Text/],
      [{ id: 'ja:w-01', daten: { fachdaten: { lesungen: [] } } }, /fachdaten\.lesungen“ fehlt/],
      [{ id: 'ja:w-01', daten: { bedeutungen: [{ texte: ['essen'] }] } }, /ohne Nummer/],
      [{ id: 'ja:w-01', daten: { teile: '' } }, /laut Format Liste/],
      [{ satz: 'beziehung', id: 'ja:w-01', neu: true, daten: { art: 'thema', von: 'ja:w-01', nach: 'ja:t-1' } }, /doppelte ID/],
      [{ id: 'ja:w-01', daten: { titel: ' ' } }, /leerer Titel/],
      [{ id: 'ja:w-01', daten: { entfallen: 'false' } }, /weder true noch false/],
      [{ id: 'ja:s-01', daten: { teile: [{ text: '家', inhaltswort: true, eintrag: 'ja:w-31', fachdaten: { furigana: 'x' } }] } }, /teile\[\]\.fachdaten\.furigana“ ist sonst Liste, hier Text/],
      [{ satz: 'medium', id: 'ja:a-01', daten: { datei: null } }, /nennt keine Aufnahme/],
      [{ id: 'ja:w-01', daten: { position: 1.5 } }, /nicht richtig aufgebaut/],
      [{ id: 'en:w-01', neu: true, daten: { art: 'wort' } }, /gehört nicht zum Fach/],
      [{ id: 'ja:w-24', daten: { bedeutungen: [{ nr: 1, texte: ['teuer'] }] } }, /nennt keinen gültigen Sinn/],
      [{ satz: 'beziehung', id: 'ja:r-x', neu: true, daten: { art: 'thema', von: 'ja:w-01', nach: 'ja:w-77' } }, /fehlt/],
      [{ satz: 'beziehung', id: 'en:r-x', neu: true, daten: { art: 'thema', von: 'ja:w-01', nach: 'ja:t-1' } }, /gehört nicht zum Fach/],
    ] as const) expect((await aendere([gut, schlecht])).fehler).toMatch(fehler);
    expect((await eintrag('ja:w-02')).merkhilfe).toBeUndefined();
    expect((await werkzeug('verlauf', { fach: 'ja' })).aenderungen).toEqual([]);
    expect((await aendere([{ id: 'ja:w-02', daten: { merkhlife: 'x' } }], { probe: true })).hinweise).toEqual(['ja:w-02: Das Feld „merkhlife“ gibt es bei dieser Art sonst nicht.']);
  });
  it('meldet eine neue Fassung an die Geräte, aber nur bei echten Änderungen', async () => {
    const fassung = async () => (await werkzeug('faecher', {}))[0].fassung, davor = await fassung();
    await aendere([{ id: 'ja:w-02', daten: { merkhilfe: 'a' } }], { probe: true });
    expect((await aendere([{ id: 'ja:w-02', daten: { titel: '新聞', entfallen: false } }])).unveraendert).toEqual(['ja:w-02']);
    expect(await fassung()).toBe(davor);
    await aendere([{ id: 'ja:w-02', daten: { merkhilfe: 'a' } }]);
    expect(await fassung()).toBe(davor + 1);
  });
  it('führt einen Verlauf und nimmt Änderungen zurück', async () => {
    const vorher = await eintrag('ja:w-02');
    const a = (await aendere([{ id: 'ja:w-02', daten: { merkhilfe: 'a' } }, neuesWort()])).aenderungen, b = (await aendere([{ id: 'ja:w-02', daten: { merkhilfe: 'b' } }])).aenderungen;
    const v = await werkzeug('verlauf', { fach: 'ja', id: 'ja:w-02' });
    expect(v).toMatchObject({ mehr: false, aenderungen: [{ wer: 'Test', grund: 'weil', felder: { merkhilfe: { vorher: null, nachher: 'a' } } }, { felder: { merkhilfe: { vorher: 'a', nachher: 'b' } } }] });
    expect((await werkzeug('nimm_zurueck', { ...anlass, nummern: [a[0]] })).fehler).toMatch(/noch einmal geändert/);
    const c = (await aendere([{ id: 'ja:w-02', daten: { fachdaten: { x: 1 } } }])).aenderungen;
    expect((await werkzeug('nimm_zurueck', { ...anlass, nummern: [...a, ...b] })).geaendert.sort()).toEqual(['ja:w-02', 'ja:w-36']);
    expect((await eintrag('ja:w-02')).fachdaten.x).toBe(1);
    await werkzeug('nimm_zurueck', { ...anlass, nummern: c });
    expect([await eintrag('ja:w-02'), (await eintrag('ja:w-36')).entfallen]).toEqual([vorher, true]);
    expect((await werkzeug('faecher', {}))[0].seitZipGeaendert).toBe(1);
  });
  it('lässt Einträge entfallen und nennt Kontexte, die noch auf sie zeigen', async () => {
    const r = await aendere([{ id: 'ja:w-31', daten: { entfallen: true } }]);
    expect(r.hinweise).toEqual(['ja:w-31: ist noch in 1 Kontext verknüpft.']);
    expect((await werkzeug('suche', { fach: 'ja', text: '家', arten: ['wort'] })).gesamt).toBe(0);
  });

  it('bewahrt Änderungen beim nächsten ZIP', async () => {
    await aendere([neuesWort(), { id: 'ja:w-02', daten: { merkhilfe: 'Server' } }, { id: 'ja:w-03', daten: { merkhilfe: 'Server' } }, { id: 'ja:w-04', daten: { merkhilfe: 'gleich' } }, { satz: 'beziehung', id: 'ja:r-verwechselbar-1', daten: { entfallen: true } }]);
    const zip = paket(), im = (id: string) => zip.eintraege.find((e) => e.id === id)!;
    im('ja:w-02').position = 77;
    im('ja:w-03').merkhilfe = 'ZIP';
    im('ja:w-04').merkhilfe = 'gleich';
    im('ja:w-05').merkhilfe = 'ZIP';
    expect(await spieleEin(db, ablage, zip)).toMatchObject({ behalten: ['ja:w-03'], neu: 0 });
    expect(await eintrag('ja:w-02')).toMatchObject({ merkhilfe: 'Server', position: 77 });
    expect([(await eintrag('ja:w-03')).merkhilfe, (await eintrag('ja:w-05')).merkhilfe, (await eintrag('ja:w-36')).titel]).toEqual(['Server', 'ZIP', '犬']);
    expect((await db.query<{ daten: { entfallen: boolean } }>("select daten from beziehung where id = 'ja:r-verwechselbar-1'")).rows[0]!.daten.entfallen).toBe(true);
    // ja:w-04 lautet jetzt überall gleich, dasselbe ZIP ergibt keinen neuen Streit.
    expect((await werkzeug('faecher', {}))[0].seitZipGeaendert).toBe(4);
    expect((await spieleEin(db, ablage, zip)).behalten).toEqual([]);
    expect((await eintrag('ja:w-03')).merkhilfe).toBe('Server');
    zip.eintraege = zip.eintraege.filter((e) => e.id !== 'ja:w-02');
    await expect(spieleEin(db, ablage, zip)).rejects.toMatchObject({ fehler: expect.arrayContaining(['ja:w-02: fehlt in der Lieferung, ohne als entfallen markiert zu sein.']) });
  });
  it('lässt strittige Sätze entscheiden', async () => {
    const strittig = async () => (await werkzeug('faecher', {}))[0].strittig;
    const nummern = (await aendere(['02', '03'].map((n) => ({ id: `ja:w-${n}`, daten: { merkhilfe: 'Server' } })))).aenderungen;
    const zip = paket();
    for (const e of zip.eintraege) if (['ja:w-02', 'ja:w-03'].includes(e.id)) e.merkhilfe = 'ZIP';
    await spieleEin(db, ablage, zip);
    expect(await strittig()).toEqual(['ja:w-02', 'ja:w-03']);
    expect((await werkzeug('lies', { ids: ['ja:w-02'] })).eintraege[0]).toMatchObject({ streit: true, daten: { merkhilfe: 'Server' }, zipFassung: { merkhilfe: 'ZIP' } });
    expect((await werkzeug('nimm_zurueck', { ...anlass, nummern })).fehler).toMatch(/neuere Fassung/);
    expect((await werkzeug('nimm_zurueck', { ...anlass })).fehler).toMatch(/Entweder/);
    await werkzeug('nimm_zurueck', { ...anlass, ids: ['ja:w-02'] });
    await aendere([{ id: 'ja:w-03', daten: {} }], { probe: true });
    expect((await aendere([{ id: 'ja:w-03', daten: { position: 99 } }])).hinweise).toEqual([expect.stringMatching(/weiter strittig/)]);
    await expect(aendere([{ id: 'ja:w-03', daten: {} }], { prob: true })).resolves.toMatchObject({ fehler: expect.stringMatching(/prob/) });
    expect([(await eintrag('ja:w-02')).merkhilfe, await strittig()]).toEqual(['ZIP', ['ja:w-03']]);
    await aendere([{ id: 'ja:w-03', daten: {} }]);
    expect([(await eintrag('ja:w-03')).merkhilfe, await strittig()]).toEqual(['Server', []]);
  });
  it('überschreibt keine Sätze eines anderen Fachs und verrät keine Interna', async () => {
    await db.query("insert into fach (id, version, fassung, manifest) values ('xx', '1', 1, '{}'); insert into eintrag (id, fach, art, daten) values ('ja:w-36', 'xx', 'wort', '{}')");
    expect((await aendere([neuesWort()])).fehler).toMatch(/anderen Fach/);
    expect((await werkzeug('suche', { fach: 'ja', text: 'a\u0000b' })).fehler).toBe('Die Eingabe enthält ungültige Zeichen oder Werte.');
  });
  it('verliert bei gleichzeitigen Änderungen keine', async () => {
    await Promise.all(Array.from({ length: 6 }, (_, i) => aendere([{ id: 'ja:w-02', daten: { fachdaten: { [`x${i}`]: i } } }])));
    expect((await eintrag('ja:w-02')).fachdaten).toMatchObject({ x0: 0, x1: 1, x2: 2, x3: 3, x4: 4, x5: 5 });
  });

  const schicke = async (z: Buffer, laenge = 3000) => {
    const von = Math.ceil(z.length / laenge);
    let r: { fehlend: number[] } | undefined;
    // Rückwärts, denn die Reihenfolge ist frei
    for (let nr = von; nr; nr--) { const d = z.subarray((nr - 1) * laenge, nr * laenge); r = await werkzeug('lade_teil', { zip_sha256: sha(z), nr, von, base64: d.toString('base64'), teil_sha256: sha(d) }); }
    return r;
  };
  const einspielen = (z: Buffer, mehr: object = {}) => werkzeug('spiele_ein', { zip_sha256: sha(z), wer: 'Test', grund: 'neu', ...mehr });
  it('spielt ein neues Fach in Teilen ein, erst zur Probe', async () => {
    await db.query('truncate fach cascade');
    const z = zip(paket());
    expect(await schicke(z)).toMatchObject({ fehlend: [] });
    expect(await einspielen(z, { probe: true })).toMatchObject({ probe: true, bericht: { fach: 'ja', gesamt: paket().eintraege.length } });
    expect(await werkzeug('faecher', {})).toEqual([]);
    const r = await einspielen(z);
    expect(r).toMatchObject({ probe: false, bericht: { fach: 'ja', behalten: [] } });
    expect((await werkzeug('verlauf', { fach: 'ja' })).aenderungen).toMatchObject([{ satz: 'zip', wer: 'Test', grund: 'neu', eingespielt: { neu: r.bericht.neu } }]);
    expect((await einspielen(z)).fehler).toMatch(/nichts da/);
    const { nr } = (await werkzeug('verlauf', { fach: 'ja' })).aenderungen[0];
    expect((await werkzeug('nimm_zurueck', { ...anlass, nummern: [nr] })).fehler).toMatch(/ganzes ZIP/);
  });
  it('behält die Reihenfolge der Fächer, wenn eines erneuert wird', async () => {
    await db.query("insert into fach (id, version, fassung, manifest) values ('xx', '1', 1, '{}')");
    await spieleEin(db, ablage, paket());
    expect((await werkzeug('faecher', {})).map((f: { id: string }) => f.id)).toEqual(['ja', 'xx']);
  });
  it('bemerkt fehlende und beschädigte Teile', async () => {
    const z = zip(paket()), teil = (nr: number, mehr: object = {}) => { const d = z.subarray((nr - 1) * 9000, nr * 9000); return werkzeug('lade_teil', { zip_sha256: sha(z), nr, von: 9, base64: d.toString('base64'), teil_sha256: sha(d), ...mehr }); };
    expect((await teil(1, { base64: 'AAAA' })).fehler).toMatch(/Teil 1 passt nicht/);
    expect(await teil(1)).toEqual({ da: 1, von: 9, fehlend: [2, 3, 4, 5, 6, 7, 8, 9] });
    expect(await teil(1, { von: 2 })).toEqual({ da: 1, von: 2, fehlend: [2] });
    expect(await teil(1)).toMatchObject({ da: 1, von: 9 });
    expect((await teil(10, { base64: 'AAAA' })).fehler).toMatch(/gibt es nicht/);
    expect((await einspielen(z)).fehler).toMatch(/fehlen noch die Teile 2, 3/);
    const falsch = 'a'.repeat(64);
    await werkzeug('lade_teil', { zip_sha256: falsch, nr: 1, von: 1, base64: 'AAAA', teil_sha256: sha(Buffer.alloc(3)) });
    expect((await werkzeug('spiele_ein', { zip_sha256: falsch, wer: 'Test', grund: 'x' })).fehler).toMatch(/verworfen/);
  });
  it('prüft ein ZIP aus Teilen wie in der App, ganz oder gar nicht', async () => {
    const p = paket();
    p.medien[0]!.sha256 = sha(Buffer.from('fehlt'));
    const z = zip(p);
    await schicke(z);
    expect((await einspielen(z)).fehler).toMatch(/1 Tondatei fehlt/);
    const k = paket();
    k.beziehungen[0]!.nach = 'ja:gibtsnicht';
    const y = zip(k);
    await schicke(y);
    expect((await einspielen(y)).fehler).toMatch(/gibtsnicht/);
    expect((await werkzeug('verlauf', { fach: 'ja' })).aenderungen).toEqual([]);
  });
  it('legt bei einer Probe keinen Ton ab', async () => {
    const neu = mp3(200), z = Buffer.from(zipSync({ 'audio/a.mp3': neu }));
    await schicke(z);
    expect(await einspielen(z, { probe: true })).toEqual({ probe: true, ton: 1 });
    expect(await ablage.hat(sha(neu))).toBe(false);
    await einspielen(z);
    expect(await ablage.hat(sha(neu))).toBe(true);
  });
  it('nimmt mit einer Freigabe genau ein ZIP direkt an', async () => {
    const { befehl } = await werkzeug('einspielfreigabe', { wer: 'Test', grund: 'groß' }) as { befehl: string };
    expect(befehl).toContain("'http://localhost:8080/einspielen'");
    const kopf = /Authorization: ([^']+)/.exec(befehl)![1]!;
    const sende = (authorization: string, z = zip(paket())) => app.inject({ method: 'POST', url: '/einspielen', headers: { authorization, 'content-type': 'application/zip' }, payload: z });
    for (const k of ['', 'Bearer x', `Bearer ${schluessel}`]) expect((await sende(k)).statusCode).toBe(401);
    // Ein Fehler verbraucht sie nicht.
    expect((await sende(kopf, Buffer.from('kein ZIP'))).statusCode).toBe(422);
    const zwei = await Promise.all([sende(kopf), sende(kopf)]);
    expect(zwei.map((r) => r.statusCode).sort()).toEqual([200, 401]);
    expect(zwei.find((r) => r.statusCode === 200)!.json()).toMatchObject({ probe: false, bericht: { fach: 'ja' } });
    expect((await app.inject({ url: '/api/ich', headers: { authorization: kopf } })).statusCode).toBe(401);
  });
  it('ändert die Deklaration, bewahrt sie beim nächsten ZIP und nimmt sie zurück', async () => {
    const dekl = async () => (await werkzeug('faecher', {}))[0].deklaration, vorher = await dekl();
    const setze = (daten: object, mehr: object = {}) => aendere([{ satz: 'fach', id: 'ja', daten }], mehr);
    expect((await setze({ arten: [] })).fehler).toMatch(/Fach-Deklaration/);
    expect((await setze({ arten: vorher.arten.filter((a: { art: string }) => a.art !== 'wort') })).fehler).toMatch(/unbekannte Art „wort“/);
    expect((await setze({ id: 'xx' })).fehler).toMatch(/für immer gleich/);
    expect((await setze({ name: null, modulname: { a: 1 } })).fehler).toMatch(/„name“[^]*„modulname“/);
    expect((await aendere([{ satz: 'fach', id: 'xx', neu: true, daten: vorher }])).fehler).toMatch(/Ein neues Fach kommt als ZIP/);
    await setze({ name: 'Probe' }, { probe: true });
    expect(await dekl()).toEqual(vorher);
    const { aenderungen } = await setze({ name: 'Server', einstiege: [{ id: 'a' }] });
    expect(await dekl()).toEqual({ ...vorher, name: 'Server', einstiege: [{ id: 'a' }] });
    const p = paket();
    p.manifest.fach = { ...p.manifest.fach, ausgangssprache: 'en' };
    expect((await spieleEin(db, ablage, p)).behalten).toEqual([]);
    expect(await dekl()).toMatchObject({ name: 'Server', ausgangssprache: 'en', einstiege: [{ id: 'a' }] });
    await werkzeug('nimm_zurueck', { ...anlass, nummern: aenderungen });
    expect(await dekl()).toEqual({ ...vorher, ausgangssprache: 'en' });
    expect((await werkzeug('faecher', {}))[0].seitZipGeaendert).toBe(0);
    await setze({ name: 'Server' });
    p.manifest.fach = { ...p.manifest.fach, name: 'ZIP' };
    expect((await spieleEin(db, ablage, p)).behalten).toEqual(['ja']);
    expect((await werkzeug('lies', { ids: ['ja'] }))).toMatchObject({ geaendert: [{ satz: 'fach', daten: { name: 'Server' }, zipFassung: { name: 'ZIP' }, streit: true }], unbekannt: [] });
    await werkzeug('nimm_zurueck', { ...anlass, ids: ['ja'] });
    expect((await dekl()).name).toBe('ZIP');
  });
  it('führt die Arten der Deklaration mit dem nächsten ZIP einzeln zusammen', async () => {
    const { arten } = (await werkzeug('faecher', {}))[0].deklaration as Paket['manifest']['fach'];
    await aendere([{ satz: 'fach', id: 'ja', daten: { arten: arten.map((a) => (a.art === 'wort' ? { ...a, einstieg: 'vokabeln' } : a)) } }]);
    const p = paket(), neu = { art: 'neuart', datei: 'neu', faehigkeiten: [] };
    p.manifest.fach = { ...p.manifest.fach, arten: [...p.manifest.fach.arten, neu] };
    p.eintraege.push({ id: 'ja:n-1', art: 'neuart', titel: 'x' });
    expect((await spieleEin(db, ablage, p)).behalten).toEqual([]);
    const danach = (await werkzeug('faecher', {}))[0].deklaration.arten as object[];
    expect(danach).toHaveLength(arten.length + 1);
    expect(danach).toEqual(expect.arrayContaining([neu, expect.objectContaining({ art: 'wort', einstieg: 'vokabeln' })]));
  });

  it('nimmt Lernbereiche ganz, wenn sie sich einzeln nicht zusammenführen lassen', async () => {
    const dekl = async () => (await werkzeug('faecher', {}))[0].deklaration as Paket['manifest']['fach'], { arten } = await dekl();
    const alles = arten.flatMap((a) => (a.faehigkeiten.length ? [{ art: a.art, faehigkeiten: a.faehigkeiten.map((f) => f.id) }] : []));
    const hier = [{ id: 'hier', name: 'Hier', haupt: true, umfasst: alles }], dort = [{ id: 'dort', name: 'Dort', haupt: true, umfasst: alles }];
    await aendere([{ satz: 'fach', id: 'ja', daten: { bereiche: hier } }]);
    const p = paket();
    p.manifest.fach = { ...p.manifest.fach, bereiche: dort };
    expect((await spieleEin(db, ablage, p)).behalten).toEqual(['ja']);
    expect((await dekl()).bereiche).toEqual(hier);
    // Passt die Fassung des Servers nicht zu den neuen Arten, gilt die des ZIPs
    const neu = { art: 'neuart', datei: 'neu', faehigkeiten: [{ ...arten[0]!.faehigkeiten[0]!, id: 'x', leitend: true }] };
    p.manifest.fach = { ...p.manifest.fach, arten: [...p.manifest.fach.arten, neu], bereiche: [{ ...dort[0]!, umfasst: [...alles, { art: 'neuart', faehigkeiten: ['x'] }] }] };
    const { fach } = (await spieleEin(db, ablage, p).catch((e: { fehler: string[] }) => ({ fach: e.fehler.join() })));
    expect(fach).toBe('ja');
    expect((await dekl()).bereiche?.map((x) => x.id)).toEqual(['dort']);
  });

  it('zeigt gemeldete Fehler ohne Namen, bis sie erledigt sind', async () => {
    const konto = (await db.query<{ id: string }>("insert into konto (aussteller, subjekt, name) values ('t', 't', 'Geheimer Name') returning id")).rows[0]!.id, id = randomUUID();
    await db.query("insert into ereignis (konto, id, lauf, geraet, nr, zeit, lerntag, typ, daten) values ($1, $2, 1, 'pc', 1, now(), current_date, 'meldung', $3)", [konto, id, { eintrag: 'ja:w-02', grund: 'loesung', text: 'stimmt nicht' }]);
    const r = await werkzeug('meldungen', { fach: 'ja' });
    expect(r).toMatchObject([{ id, eintrag: 'ja:w-02', titel: '新聞', text: 'stimmt nicht', erledigt: null }]);
    expect(JSON.stringify(r)).not.toMatch(/Geheimer|konto/);
    expect(await werkzeug('meldung_erledigt', { ids: [id], wer: 'Test', vermerk: 'berichtigt' })).toEqual({ erledigt: 1 });
    expect(await werkzeug('meldungen', {})).toEqual([]);
    expect(await werkzeug('meldungen', { erledigte: true })).toMatchObject([{ vermerk: 'Test: berichtigt' }]);
    expect((await db.query('select count(*)::int as n from ereignis')).rows[0]).toEqual({ n: 1 });
  });
});

const randomBytesFest = Buffer.alloc(300, 7);
