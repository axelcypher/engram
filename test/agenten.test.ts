import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Inhalt } from '../src/core/inhalt.ts';
import { Lernstand } from '../src/core/lernstand.ts';
import { lerntagVon, tagPlus } from '../src/core/tag.ts';
import type { Ereignis } from '../src/core/types.ts';
import { Agentenplan } from '../src/server/agentenplan.ts';
import { baueApp } from '../src/server/app.ts';
import { type Db, migriere, verbinde } from '../src/server/db.ts';
import { spieleEin } from '../src/server/import.ts';
import { ladeKonfiguration } from '../src/server/konfiguration.ts';
import { Medienablage } from '../src/server/medien.ts';
import { holePaket } from '../src/server/pakete.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { mitSchrift } from './daten/schrift.ts';

const url = process.env.TEST_DATABASE_URL, schluessel = 'x'.repeat(40);
const mp3 = (n: number) => Buffer.from([0x49, 0x44, 0x33, n]), sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
type Antwort = any;

describe.skipIf(!url)('Lernen über MCP', () => {
  let db: Db, app: FastifyInstance, ablage: Medienablage, konto: string, anderes: string;
  const paket = mitSchrift();
  paket.medien.forEach((m, i) => { m.sha256 = sha(mp3(i)); });
  const roh = async (name: string, args: object) => {
    const r = await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${schluessel}`, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } });
    const j = JSON.parse(r.body.startsWith('{') ? r.body : r.body.split('\n').find((z) => z.startsWith('data: {'))!.slice(6)) as Antwort;
    if (!j.result) throw new Error(j.error?.message);
    return j.result;
  };
  const rufe = async (name: string, args: object = {}): Promise<Antwort> => { const r = await roh(name, args), t = r.content[0].text; return r.isError ? { fehler: t } : JSON.parse(t); };
  const lies = (name: string, args: object = {}) => rufe(name, { konto, ...args });
  const tu = (name: string, args: object = {}) => rufe(name, { konto, wer: 'Test', ...args });
  const protokoll = async (k = konto) => (await db.query<{ typ: string; daten: Antwort; geraet: string }>('select typ, daten, geraet from ereignis where konto = $1 order by lauf', [k])).rows;
  const vokabeln = { fach: 'ja', bereich: 'vokabeln' }, schrift = { fach: 'ja', bereich: 'schrift' };
  /** Geht Fragen durch, bis `ziel` zutrifft. Neues wird gelesen, der Rest nicht gewusst. */
  const bis = async (wo: object, ziel: (a: Antwort) => boolean): Promise<Antwort> => {
    for (let i = 0; i < 60; i++) {
      const a = await lies('naechste_aufgabe', wo);
      if (a.fehler || a.fertig) throw new Error(a.fehler ?? 'fertig');
      if (ziel(a)) return a;
      const r = await tu('beantworte', { aufgabe: a.aufgabe, ...(a.antworte_mit?.startsWith('weiter') ? { weiter: true } : { weiss_nicht: true }) });
      if (r.fehler) throw new Error(r.fehler);
    }
    throw new Error('nicht gefunden');
  };
  const getippt = (a: Antwort) => a.antworte_mit?.startsWith('antwort (Text)');

  beforeAll(async () => {
    db = verbinde(url!);
    await db.query('drop schema public cascade; create schema public');
    await migriere(db, 'migrations');
    const k = ladeKonfiguration({ DATABASE_URL: url, TEST_LOGIN: 'true', PUBLIC_URL: 'http://localhost:8080', MCP_API_KEY: schluessel, MEDIA_DIR: await mkdtemp(join(tmpdir(), 'engram-')) });
    app = await baueApp(db, k);
    ablage = new Medienablage(k.medien);
    for (let i = 0; i < paket.medien.length; i++) await ablage.lege(mp3(i));
    await spieleEin(db, ablage, paket);
  });
  beforeEach(async () => {
    await db.query('truncate konto cascade');
    const neu = async (name: string) => (await db.query<{ id: string }>("insert into konto (aussteller, subjekt, name) values ('t', $1, $1) returning id", [name])).rows[0]!.id;
    konto = await neu('Kim');
    anderes = await neu('Alex');
  });
  afterAll(async () => { await app?.close(); await db?.end(); });

  it('zeigt Konten, Stand und Einstellungen, ohne etwas zu schreiben', async () => {
    const { konten } = await rufe('konten');
    expect(konten.map((k: Antwort) => k.name).sort()).toEqual(['Alex', 'Kim']);
    expect(Object.keys(konten[0]).sort()).toEqual(['antworten', 'id', 'name', 'zuletzt']);
    const s = await lies('lernstand', { fach: 'ja', ausfuehrlich: true });
    expect(s).toMatchObject({ lerntag: lerntagVon(new Date()), einstellungen: { minuten_am_tag: 20, faecher: { ja: { bereiche: { vokabeln: { neue_eintraege: null }, schrift: { gruppe: 'hiragana' } } } } } });
    expect(s.faecher[0].heute.map((h: Antwort) => h.bereich)).toEqual(['vokabeln', 'schrift']);
    expect(s.faecher[0].heute[0].neu[0]).toMatchObject({ id: expect.stringMatching(/^ja:/), titel: expect.any(String) });
    expect(s.faecher[0].schleife.gruppen[0]).toMatchObject({ gruppe: 'hiragana', naechste_lektion: 'Vokale' });
    expect((await lies('lernstand', schrift)).faecher[0].schleife.gruppen[0].lektionen[0]).toMatchObject({ id: 'ja:l-1', neu: 'あ い う え お' });
    expect(s.faecher[0].statistik.bestand_verlauf).toBeDefined();
    expect((await lies('lernliste', { fach: 'ja', bereich: 'vokabeln', grenze: 3 })).eintraege).toHaveLength(3);
    expect((await lies('lernliste', { fach: 'ja', text: '新聞' })).eintraege[0]).toMatchObject({ id: 'ja:w-02', zustand: 'neu' });
    expect(await protokoll()).toEqual([]);
    expect((await rufe('lernstand', { konto: randomUUID() })).fehler).toMatch(/gibt es nicht/);
    expect((await lies('lernstand', { fach: 'ja', bereich: 'nix' })).fehler).toMatch(/vokabeln, schrift/);
  });

  it('stellt Fragen, ohne die Lösung zu verraten, und wertet wie die App', async () => {
    const neu = await lies('naechste_aufgabe', { fach: 'ja' });
    expect(neu).toMatchObject({ bereich: 'vokabeln', antworte_mit: 'weiter oder kenne_ich_schon' });
    expect(neu.neu.eintrag).toMatch(/^ja:w-/);
    expect((await tu('beantworte', { aufgabe: neu.aufgabe, antwort: 'x' })).fehler).toMatch(/weiter/);
    const fertig = await tu('beantworte', { aufgabe: neu.aufgabe, weiter: true });
    expect(fertig.ereignis).toMatch(/-/);
    expect((await tu('beantworte', { aufgabe: neu.aufgabe, weiter: true })).fehler).toMatch(/nicht mehr offen/);
    const a = await bis(vokabeln, (x) => !!x.zur_wahl);
    expect(a.neu).toBeUndefined();
    expect(JSON.stringify(a)).not.toMatch(/ja:w-|"loesung"/);
    expect((await rufe('beantworte', { konto: anderes, wer: 'Test', aufgabe: a.aufgabe, wahl: 1 })).fehler).toMatch(/nicht mehr offen/);
    expect((await tu('beantworte', { aufgabe: a.aufgabe, wahl: 1, weiss_nicht: true })).fehler).toMatch(/Genau eine/);
    expect((await tu('beantworte', { aufgabe: a.aufgabe, wahl: 9 })).fehler).toMatch(/nicht zur Wahl/);
    const r = await tu('beantworte', { aufgabe: a.aufgabe, wahl: 1 });
    expect(['richtig', 'falsch']).toContain(r.ergebnis);
    expect(r.loesung.antwort).toBeTruthy();
    const es = await protokoll();
    expect(es.at(-1)).toMatchObject({ typ: 'antwort', geraet: 'mcp:Test', daten: { ergebnis: r.ergebnis, grundart: 'auswahl' } });
    expect(await protokoll(anderes)).toEqual([]);
  });

  it('wertet eine getippte Antwort um und lässt sie künftig gelten', async () => {
    const a = await bis({ ...vokabeln, ohne_ton: true }, getippt);
    const r = await tu('beantworte', { aufgabe: a.aufgabe, antwort: 'Quatsch' });
    expect(r).toMatchObject({ ergebnis: 'falsch' });
    expect(await tu('korrigiere', { ereignis: r.ereignis, ergebnis: 'richtig' })).toMatchObject({ gilt_ab_jetzt_auch: 'Quatsch' });
    expect(await tu('korrigiere', { ereignis: r.ereignis, ergebnis: 'richtig' })).toMatchObject({ text: 'Das gilt schon so.' });
    expect((await lies('eintrag_lernstand', { id: r.loesung.eintrag })).eigene_antworten).toMatchObject([{ text: 'Quatsch' }]);
  });

  it('zählt zwei gleichzeitige Antworten auf dieselbe Aufgabe nur einmal', async () => {
    const { aufgabe } = await lies('naechste_aufgabe', { fach: 'ja' });
    const r = await Promise.all([1, 2, 3].map(() => tu('beantworte', { aufgabe, weiter: true })));
    expect(r.filter((x) => x.ereignis)).toHaveLength(1);
    expect(await protokoll()).toHaveLength(1);
  });

  it('weist eine Aufgabe ab, wenn inzwischen woanders weitergelernt wurde', async () => {
    const [a, b] = [await lies('naechste_aufgabe', { fach: 'ja' }), await lies('naechste_aufgabe', { fach: 'ja' })];
    await tu('beantworte', { aufgabe: a.aufgabe, weiter: true });
    expect((await tu('beantworte', { aufgabe: b.aufgabe, weiter: true })).fehler).toMatch(/überholt/);
  });

  it('übt Schriftzeichen in Lektionen und stuft ein', async () => {
    const erste = await lies('naechste_aufgabe', schrift);
    expect(erste).toMatchObject({ neue_lektion: { id: 'ja:l-1' }, frage: 'あ', laut: 'a', antworte_mit: 'weiter' });
    const a = await bis(schrift, getippt), laut: Record<string, string> = { あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o' };
    expect(JSON.stringify(a)).not.toMatch(/Eselsbrücke|laut/);
    expect(await tu('beantworte', { aufgabe: a.aufgabe, antwort: laut[a.frage] })).toMatchObject({ ergebnis: 'richtig' });
    const e = await rufe('uebe', { konto: anderes, ...schrift, einstufung: 'grundlage', lektion: 'ja:l-1' });
    expect(e).toMatchObject({ fragen: 5, nr: '1 von 5' });
    let f = e;
    for (let i = 0; i < 5; i++) {
      await rufe('beantworte', { konto: anderes, wer: 'Test', aufgabe: f.aufgabe, antwort: i ? laut[f.frage] : 'zz' });
      f = await rufe('naechste_aufgabe', { konto: anderes, ...schrift, uebung: e.uebung });
    }
    expect(f).toMatchObject({ fertig: true, richtig: 4, beantwortet: 5 });
    expect(f.falsch).toHaveLength(1);
    const lektion = (await rufe('lernstand', { konto: anderes, ...schrift })).faecher[0].schleife.gruppen[0].lektionen[0];
    expect(lektion.neu).toHaveLength(1);
  });

  it('übt frei, ohne den Lernplan zu ändern', async () => {
    const r = await lies('uebe', { ...vokabeln, mit_neu: true, anzahl: 3, ohne_ton: true });
    expect(r).toMatchObject({ fragen: 3, nr: '1 von 3' });
    let a = r;
    while (!a.fertig) {
      await tu('beantworte', { aufgabe: a.aufgabe, weiss_nicht: true });
      a = await lies('naechste_aufgabe', { fach: 'ja', uebung: r.uebung });
    }
    expect(a).toMatchObject({ richtig: 0, beantwortet: 3 });
    expect((await protokoll()).map((e) => e.daten.modus)).toEqual(['frei', 'frei', 'frei']);
    expect((await lies('lernliste', { fach: 'ja', zustand: 'neu', bereich: 'vokabeln', grenze: 200 })).gesamt).toBe((await rufe('lernliste', { konto: anderes, fach: 'ja', zustand: 'neu', bereich: 'vokabeln', grenze: 200 })).gesamt);
    expect(await lies('uebe', { fach: 'ja', nochmal: r.uebung, nur_falsche: true })).toMatchObject({ nr: '1 von 3' });
    expect((await lies('uebe', { ...vokabeln, arten_zu_fragen: ['nix'] })).fehler).toMatch(/Es gibt:/);
  });

  it('nimmt Kacheln mit Zeichen und Leerstellen an, aber keine fremden', async () => {
    const a = await lies('uebe', { ...vokabeln, mit_neu: true, anzahl: 1, arten_zu_fragen: ['abrufen|KACHELN'] });
    expect(a.kacheln.length).toBeGreaterThan(1);
    expect((await tu('beantworte', { aufgabe: a.aufgabe, antwort: 'xyz' })).fehler).toMatch(/nicht legen/);
    expect((await tu('beantworte', { aufgabe: a.aufgabe, antwort: '。、 ' })).fehler).toMatch(/passt nicht/);
    const l = await tu('beantworte', { aufgabe: a.aufgabe, weiss_nicht: true }), b = await lies('uebe', { fach: 'ja', nochmal: a.uebung });
    expect(await tu('beantworte', { aufgabe: b.aufgabe, antwort: `${[...l.loesung.antwort].join(' ')}。`, gewusst: false, hilfe: false })).toMatchObject({ ergebnis: 'richtig' });
  });
  it('nennt bei Lücken das fehlende Wort und die Übersetzung getrennt', async () => {
    const a = await lies('uebe', { ...vokabeln, mit_neu: true, anzahl: 1, arten_zu_fragen: ['abrufen|LUECKE'] });
    expect(a.frage).toContain('＿＿');
    const { loesung } = await tu('beantworte', { aufgabe: a.aufgabe, weiss_nicht: true });
    expect(loesung.satz).toContain(`【${loesung.antwort}】`);
    expect(loesung.uebersetzung).toBeTruthy();
  });
  it('stellt eine zurückgenommene Übungsfrage noch einmal', async () => {
    const a = await lies('uebe', { ...vokabeln, mit_neu: true, anzahl: 2, ohne_ton: true }), r = await tu('beantworte', { aufgabe: a.aufgabe, weiss_nicht: true });
    expect(await lies('naechste_aufgabe', { fach: 'ja', uebung: a.uebung })).toMatchObject({ nr: '2 von 2', bisher_richtig: '0 von 1' });
    await tu('nimm_schritt_zurueck', { fach: 'ja', ereignis: r.ereignis, bestaetigt: true });
    const b = await lies('naechste_aufgabe', { fach: 'ja', uebung: a.uebung });
    expect(b).toMatchObject({ nr: '1 von 2', frage: a.frage });
    expect(b.bisher_richtig).toBeUndefined();
  });
  it('zählt auch eine früher umgewertete Übungsantwort', async () => {
    const a = await lies('uebe', { ...vokabeln, mit_neu: true, anzahl: 2, arten_zu_fragen: ['verstehen|TIPP-DE'] }), r = await tu('beantworte', { aufgabe: a.aufgabe, antwort: 'Quatsch' });
    await tu('beantworte', { aufgabe: (await lies('naechste_aufgabe', { fach: 'ja', uebung: a.uebung })).aufgabe, antwort: 'Quatsch' });
    await tu('korrigiere', { ereignis: r.ereignis, ergebnis: 'richtig' });
    const e = await lies('naechste_aufgabe', { fach: 'ja', uebung: a.uebung });
    expect(e).toMatchObject({ fertig: true, richtig: 1, beantwortet: 2 });
    expect(e.falsch).toHaveLength(1);
  });
  it('zählt Angefangenes in der Übersicht mit', async () => {
    await tu('beantworte', { aufgabe: (await lies('naechste_aufgabe', vokabeln)).aufgabe, weiter: true });
    const h = (await lies('lernstand', { fach: 'ja' })).faecher[0].heute[0];
    expect(h.neu.length).toBe(h.neue_eintraege);
    expect(h.wiederholungen + h.neue_eintraege + h.neue_richtungen).toBeGreaterThan(0);
  });
  it('wertet Schriftzeichen nicht um', async () => {
    const a = await lies('uebe', { ...schrift, einstufung: 'grundlage' }), r = await tu('beantworte', { aufgabe: a.aufgabe, antwort: 'zz' });
    expect((await tu('korrigiere', { ereignis: r.ereignis, ergebnis: 'richtig' })).fehler).toMatch(/Umwerten/);
    expect((await protokoll()).at(-1)!.daten.verwechselt).toBeUndefined();
  });
  it('schreibt nichts, wenn auf einem anderen Gerät gerade etwas dazukam', async () => {
    const p = await Agentenplan.oeffne(db, konto, 'ja'), q = await Agentenplan.oeffne(db, konto, 'ja'), mehr = [{ typ: 'mehr' as const, daten: { fach: 'ja' } }];
    await p.schreibe('a', mehr);
    await expect(q.schreibe('b', mehr)).rejects.toMatchObject({ fehler: [expect.stringMatching(/anderen Gerät/)] });
    await p.schreibe('a', mehr);
    expect(await protokoll()).toHaveLength(2);
  });
  it('blickt auf den Tag zurück', async () => {
    await bis(vokabeln, (x) => !!x.zur_wahl);
    const a = await bis({ ...vokabeln, ohne_ton: true }, getippt);
    await tu('beantworte', { aufgabe: a.aufgabe, antwort: 'Quatsch' });
    const h = (await lies('lernstand', { fach: 'ja', bereich: 'vokabeln' })).faecher[0].heute[0];
    expect(h.rueckblick.neu_gelernt.length).toBeGreaterThan(0);
    expect(h.rueckblick.noch_einmal_ansehen.map((x: Antwort) => x.eingabe)).toContain('Quatsch');
  });

  it('nimmt Schritte erst nach Bestätigung zurück', async () => {
    const { aufgabe } = await lies('naechste_aufgabe', { fach: 'ja' }), { ereignis } = await tu('beantworte', { aufgabe, weiter: true });
    const schau = await tu('nimm_schritt_zurueck', { fach: 'ja', bestaetigt: true });
    expect(schau).toMatchObject({ zurueckgenommen: false, wuerde_zuruecknehmen: { ereignis } });
    expect(await tu('nimm_schritt_zurueck', { fach: 'ja', ereignis })).toMatchObject({ zurueckgenommen: false });
    expect(await protokoll()).toHaveLength(1);
    expect(await tu('nimm_schritt_zurueck', { fach: 'ja', ereignis, bestaetigt: true })).toMatchObject({ zurueckgenommen: { ereignis } });
    expect((await tu('nimm_schritt_zurueck', { fach: 'ja', ereignis, bestaetigt: true })).fehler).toMatch(/schon zurückgenommen/);
    const p = await lies('lernprotokoll', { fach: 'ja' });
    expect(p).toMatchObject({ gesamt: 1, ereignisse: [{ id: ereignis, zurueckgenommen: true }] });
  });
  it('nimmt keinen älteren Schritt zurück', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) ids.push((await tu('beantworte', { aufgabe: (await lies('naechste_aufgabe', { fach: 'ja' })).aufgabe, weiter: true })).ereignis);
    expect((await tu('nimm_schritt_zurueck', { fach: 'ja', ereignis: ids[0], bestaetigt: true })).fehler).toMatch(/letzte Schritt/);
  });

  it('stellt dasselbe ein wie die App, in denselben Grenzen', async () => {
    const r = await tu('stelle_ein', { minuten_am_tag: 30, ...vokabeln, neue_eintraege: 4 });
    expect(r.einstellungen).toMatchObject({ minuten_am_tag: 30, faecher: { ja: { bereiche: { vokabeln: { neue_eintraege: 4, neue_eintraege_gelten: 4 } } } } });
    expect((await tu('stelle_ein', { ...vokabeln, neue_eintraege: null })).einstellungen.faecher.ja.bereiche.vokabeln.neue_eintraege).toBeNull();
    expect((await tu('stelle_ein', { ...schrift, gruppe: 'katakana', minuten: 5, pausiert: true })).einstellungen.faecher.ja.bereiche.schrift).toMatchObject({ gruppe: 'katakana', minuten: 5, pausiert: true });
    const vorher = (await protokoll()).length;
    for (const [args, text] of [
      [{ minuten_am_tag: 500 }, /5 bis 180/], [{ ...vokabeln, minuten: 5 }, /Hauptbereich/], [{ fach: 'ja', neue_eintraege: 3 }, /je Bereich/], [{ ...schrift, neue_eintraege: 3 }, /Lektionen/],
      [{ fach: 'ja', pausiert: true }, /einzige Fach/], [{ ...vokabeln, gruppe: 'hiragana' }, /schrift/], [{ ...schrift, gruppe: 'nix' }, /hiragana, katakana/], [{ hauptfach: 'nix' }, /gibt es nicht/], [{}, /nichts angegeben/], [{ minuten: 3 }, /„fach“/],
    ] as [object, RegExp][]) expect((await tu('stelle_ein', args)).fehler).toMatch(text);
    expect(await protokoll()).toHaveLength(vorher);
  });

  it('bearbeitet, was nur das Konto betrifft', async () => {
    const id = 'ja:w-02';
    const r = await tu('bearbeite_eintrag', { id, notiz: ' Merken ', als_naechstes: true, antwort_ergaenzen: { richtung: 'verstehen', text: 'Blatt' }, fehler_melden: { grund: 'Ton', text: 'rauscht' } });
    expect(r.eintrag).toMatchObject({ notiz: 'Merken', als_naechstes: true, eigene_antworten: [{ richtung: 'verstehen', text: 'Blatt' }], gemeldet: [{ grund: 'Ton' }] });
    expect(await rufe('meldungen', { fach: 'ja' })).toMatchObject([{ eintrag: id, grund: 'Ton' }]);
    expect((await lies('naechste_aufgabe', vokabeln)).neu.eintrag).toBe(id);
    const s = await tu('bearbeite_eintrag', { id, notiz: null, aussetzen: 30, antwort_entfernen: { richtung: 'verstehen', text: 'Blatt' } });
    expect(s.eintrag).toMatchObject({ ausgesetzt: tagPlus(lerntagVon(new Date()), 30) });
    expect(s.eintrag.notiz ?? s.eintrag.eigene_antworten).toBeUndefined();
    expect((await tu('bearbeite_eintrag', { id, aussetzen: false })).eintrag.ausgesetzt).toBeUndefined();
    expect((await tu('bearbeite_eintrag', { id: 'ja:w-05', kenne_ich_schon: true })).eintrag.eingefuehrt_am).toBe(lerntagVon(new Date()));
    expect((await tu('bearbeite_eintrag', { id: 'ja:t-1', aussetzen: true })).eintrag.ausgesetzt).toBe(true);
    const vorher = (await protokoll()).length;
    for (const [args, text] of [
      [{ id: 'ja:w-05', kenne_ich_schon: true }, /neuen/], [{ id: 'ja:w-07', auf_morgen: true }, /nicht dran/], [{ id, antwort_entfernen: { richtung: 'verstehen', text: 'x' } }, /gibt es nicht/], [{ id, verwechsle_mit: id }, /vergleichen/], [{ id: 'ja:nix', notiz: 'a' }, /gibt es/], [{ id }, /nichts angegeben/],
    ] as [object, RegExp][]) expect((await tu('bearbeite_eintrag', args)).fehler).toMatch(text);
    expect(await protokoll()).toHaveLength(vorher);
    expect(await protokoll(anderes)).toEqual([]);
  });

  it('legt eigene Einträge an, ändert sie und holt Gelöschtes zurück', async () => {
    const f = await tu('eigener_eintrag', { aktion: 'formular', fach: 'ja' }), wort = f.arten.find((a: Antwort) => a.art === 'wort');
    const werte = Object.fromEntries(wort.felder.filter((x: Antwort) => x.pflicht).map((x: Antwort) => [x.id, x.werte ? Object.keys(x.werte)[0] : x.id.includes('esung') || x.id.includes('iel') || x.id === 'titel' ? 'ねこ' : 'Katze']));
    expect((await tu('eigener_eintrag', { aktion: 'anlegen', fach: 'ja', art: 'wort', werte: {} })).fehler).toMatch(/werte\./);
    expect((await tu('eigener_eintrag', { aktion: 'anlegen', fach: 'ja', art: 'wort', werte: { ...werte, quark: 'x' } })).fehler).toMatch(/Unbekannte Felder: quark/);
    expect((await tu('eigener_eintrag', { aktion: 'anlegen', fach: 'ja', art: 'wort', werte: { ...werte, wortart: 'quatsch' } })).fehler).toMatch(/werte\.wortart/);
    const r = await tu('eigener_eintrag', { aktion: 'anlegen', fach: 'ja', art: 'wort', werte: { ...werte, notiz: 'Miau' } });
    expect(r).toMatchObject({ angelegt: true, eintrag: { eigen: true, zustand: 'neu', notiz: 'Miau' } });
    const id = r.eintrag.id;
    expect(r.eintrag.werte).toMatchObject(werte);
    expect(await tu('eigener_eintrag', { aktion: 'anlegen', fach: 'ja', art: 'wort', werte })).toMatchObject({ angelegt: false, gibt_es_schon: { id } });
    const b = await tu('eigener_eintrag', { aktion: 'anlegen', zu: id, beispiel: { text: 'ねこがいる', ziel: 'ねこ', uebersetzung: 'Da ist eine Katze' } });
    expect(b.eintrag.eigene_beispiele).toMatchObject([{ uebersetzung: 'Da ist eine Katze' }]);
    expect((await tu('eigener_eintrag', { aktion: 'aendern', id: b.beispiel, beispiel: { uebersetzung: 'Eine Katze ist da' } })).eintrag.eigene_beispiele[0].uebersetzung).toBe('Eine Katze ist da');
    expect((await tu('eigener_eintrag', { aktion: 'aendern', id, werte: {} })).fehler).toMatch(/nichts anders/);
    expect(await tu('eigener_eintrag', { aktion: 'loeschen', id })).toMatchObject({ geloescht: false, wuerde_loeschen: { eigene_beispiele: 1 } });
    expect(await lies('eintrag_lernstand', { id })).toMatchObject({ id });
    expect((await tu('eigener_eintrag', { aktion: 'loeschen', id, bestaetigt: true })).geloescht).toEqual([id, b.beispiel]);
    expect((await lies('eintrag_lernstand', { id })).fehler).toMatch(/gibt es/);
    expect((await tu('eigener_eintrag', { aktion: 'wiederherstellen', id })).wiederhergestellt.sort()).toEqual([id, b.beispiel].sort());
    expect((await lies('eintrag_lernstand', { id })).eigene_beispiele).toHaveLength(1);
    expect((await tu('eigener_eintrag', { aktion: 'wiederherstellen', id })).fehler).toMatch(/nicht gelöscht/);
    expect((await tu('eigener_eintrag', { aktion: 'loeschen', id: 'ja:w-02', bestaetigt: true })).fehler).toMatch(/kein eigener/);
  });

  it('liefert Aufnahmen, aber keine, die zu früh etwas verrät', async () => {
    expect((await roh('hoere', { id: 'ja:z-01' })).content[0]).toMatchObject({ type: 'audio', mimeType: 'audio/mpeg' });
    const a = await bis(schrift, getippt);
    expect((await lies('hoere', { aufgabe: a.aufgabe })).fehler).toMatch(/nichts zu hören/);
    expect((await rufe('hoere', {})).fehler).toMatch(/Entweder/);
  });

  it('schreibt ein Protokoll, aus dem das Gerät denselben Stand rechnet', async () => {
    await bis({ ...vokabeln }, getippt);
    const es = (await db.query<{ id: string; zeit: Date; geraet: string; nr: number; lerntag: string; typ: string; daten: object }>('select id, zeit, geraet, nr, lerntag, typ, daten from ereignis where konto = $1 order by zeit, geraet, nr', [konto])).rows;
    const inhalt = new Inhalt(paket, modulFuer('ja')), stand = new Lernstand(inhalt, es.map((e) => ({ ...e, zeit: e.zeit.toISOString() }) as unknown as Ereignis));
    const neu = (await lies('lernliste', { fach: 'ja', bereich: 'vokabeln', zustand: 'neu', grenze: 200 })).gesamt, alle = (await lies('lernliste', { fach: 'ja', bereich: 'vokabeln', grenze: 200 })).gesamt;
    expect(alle - neu).toBe(stand.eingefuehrt.size);
  });
});

describe('Paket holen', () => {
  const datei = Buffer.from('ein Paket'), quellen = ['pakete.example.org', 'ablage.example.org'], gesehen: string[] = [];
  const netz = (antworten: Record<string, () => Response>) => (async (u: string | URL | Request) => { gesehen.push(String(u)); return (antworten[String(u)] ?? (() => new Response(null, { status: 404 })))(); }) as typeof fetch;
  const zu = (ziel: string) => () => new Response(null, { status: 302, headers: { location: ziel } });
  const fehler = async (adresse: string, hole: typeof fetch, summe = sha(datei)) => holePaket(adresse, summe, quellen, hole).then(() => '', (e: { fehler: string[] }) => e.fehler.join());

  it('nimmt nur eine Datei mit der genannten Prüfsumme von einer erlaubten Quelle', async () => {
    const hole = netz({ 'https://pakete.example.org/a.zip?k=geheim': zu('https://ablage.example.org/b'), 'https://ablage.example.org/b': () => new Response(datei), 'https://pakete.example.org/fremd': zu('https://intern.example.net/x'), 'https://pakete.example.org/http': zu('http://ablage.example.org/b'), 'https://pakete.example.org/kreis': zu('/kreis') });
    expect(Buffer.from(await holePaket('https://pakete.example.org/a.zip?k=geheim', sha(datei), quellen, hole))).toEqual(datei);
    expect(await fehler('https://ablage.example.org/b', hole, 'a'.repeat(64))).toMatch(/Prüfsumme/);
    gesehen.length = 0;
    expect(await fehler('https://pakete.example.org/fremd', hole)).toMatch(/intern\.example\.net/);
    expect(gesehen).toEqual(['https://pakete.example.org/fremd']);
    expect(await fehler('https://pakete.example.org/http', hole)).toMatch(/nur über https/);
    expect(await fehler('https://pakete.example.org/kreis', hole)).toMatch(/zu oft/);
    const weg = await fehler('https://pakete.example.org/weg?k=geheim', hole);
    expect(weg).toMatch(/404/);
    expect(weg).not.toMatch(/geheim/);
  });
  it('fragt fremde Adressen gar nicht erst an', async () => {
    gesehen.length = 0;
    for (const a of ['http://pakete.example.org/a', 'https://127.0.0.1/a', 'https://a:b@pakete.example.org/a', 'https://pakete.example.org:8443/a', 'https://pakete.example.org.evil.net/a', 'file:///etc/passwd', 'quatsch']) expect(await fehler(a, netz({}))).not.toBe('');
    expect(gesehen).toEqual([]);
  });
});
