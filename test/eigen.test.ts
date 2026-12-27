import { describe, expect, it } from 'vitest';
import { baueBeispiel, doppelte, eigenformen, formFuer, fuehreEigenenZusammen, type Neu, WERT, type Werte, stellenOhneEintrag, zusammenfuehrbar } from '../src/core/eigen.ts';
import { Inhalt } from '../src/core/inhalt.ts';
import { Lernstand, ueberlagerungAus } from '../src/core/lernstand.ts';
import { liste } from '../src/core/liste.ts';
import { neueEintraege, waehleKontext } from '../src/core/sitzung.ts';
import { type Eintrag, type Ereignis, type Paket, ZUORDNUNG } from '../src/core/types.ts';
import { furigana, wort } from '../src/subjects/ja/eigen.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2026-03-02', ID = 'eigen:1';
const inhaltAus = (p: Ereignis[], paket: Paket = japanisch()) => new Inhalt(paket, modulFuer('ja'), ueberlagerungAus(p, 'ja'));
const schreibe = (l: Lerner, neue: Neu[], tag = T) => { for (const n of neue) l.schreibe(tag, n.typ, n.daten as never); };
const lege = (l: Lerner, id: string, felder: object, tag = T) => schreibe(l, Object.entries({ fach: 'ja', ...felder }).map(([feld, wert]): Neu => ({ typ: 'setze', daten: { bereich: 'eigen', id, feld, wert } })), tag);
/** Derselbe Lerner mit den Inhalten, die sich aus seinem Protokoll ergeben. */
const weiter = (l: Lerner, paket?: Paket) => { const n = new Lerner(inhaltAus(l.protokoll, paket)); n.rechneNeu(l.protokoll); Object.assign(n, { nr: l.protokoll.length }); return n; };
const KATZE = { lesung: 'neko', bedeutung: 'Katze, Mieze', schreibung: '猫', wortart: 'nomen', auch: 'Kater' }, MALEN = { lesung: 'ぬる', bedeutung: 'streichen', schreibung: '塗る', wortart: 'verb' };
const werte = (w: Werte) => Object.fromEntries(Object.entries(w).map(([k, v]) => [WERT + k, v]));
const katze = wort.baue(KATZE).wert!;
const malen = wort.baue(MALEN).wert!;
const mitKatze = () => { const l = new Lerner(inhaltAus([])); lege(l, ID, { art: 'wort', ...werte(KATZE) }); return weiter(l); };

describe('Formular für Japanisch', () => {
  it('macht aus Rōmaji Kana und trennt Synonyme von Bedeutungen', () => {
    expect(katze).toMatchObject({ titel: '猫', ohne: [], antworten: { verstehen: ['Kater'] }, bedeutungen: [{ nr: 1, texte: ['Katze', 'Mieze'] }], fachdaten: { lesungen: ['ねこ'], furigana: [{ text: '猫', lesung: 'ねこ' }] } });
    expect(wort.baue({ lesung: 'テレビ', bedeutung: 'Bank (Geld, Konto); Ufer' }).wert).toMatchObject({ titel: 'テレビ', ohne: ['kanji_lesen'], bedeutungen: [{ nr: 1, texte: ['Bank (Geld, Konto)'] }, { nr: 2, texte: ['Ufer'] }] });
    expect([wort.vorbelegt!('飲込'), wort.vorbelegt!('のむ'), wort.vorbelegt!('trinken')].map((x) => Object.keys(x)[0])).toEqual(['schreibung', 'lesung', 'bedeutung']);
  });
  it('nennt, was fehlt', () => {
    expect(Object.keys(wort.baue({}).fehler!)).toEqual(['lesung', 'bedeutung']);
    expect(wort.baue({ lesung: '猫', bedeutung: 'Katze' }).fehler).toHaveProperty('lesung');
  });
  it('setzt die Lesung nur über die Kanji', () => {
    expect(furigana('塗ります', 'ぬります')).toEqual([{ text: '塗', lesung: 'ぬ' }, { text: 'ります', lesung: null }]);
    expect(furigana('お茶', 'おちゃ')).toEqual([{ text: 'お', lesung: null }, { text: '茶', lesung: 'ちゃ' }]);
    expect(furigana('ねこ', 'ねこ')).toEqual([{ text: 'ねこ', lesung: null }]);
  });
  it('erkennt Doppelte an Schreibung und Lesung, Ähnliche an einem von beiden', () => {
    const inhalt = inhaltAus([]), e = (lesung: string, schreibung: string): Eintrag => ({ id: ID, art: 'wort', ...wort.baue({ lesung, schreibung, bedeutung: 'x' }).wert! });
    expect(doppelte(inhalt, wort, e('はし', '橋')).map((x) => [x.e.id, x.gleich])).toEqual([['ja:w-15', true], ['ja:w-16', false]]);
    expect(doppelte(inhalt, wort, e('ねこ', '猫'))).toEqual([]);
    expect(doppelte(inhalt, wort, e('koohii', '')).map((x) => x.e.id)).toEqual(['ja:w-06']);
    expect(doppelte(inhalt, wort, e('おばさん', '')).map((x) => x.e.id)).toEqual(['ja:w-05']);
  });
});

describe('Eigene Einträge', () => {
  it('kommen vor der Lernreihenfolge und werden wie andere gelernt', () => {
    const l = mitKatze();
    expect(neueEintraege(l.lage(T), 1, [])[0]!.id).toBe(ID);
    const typen = new Set<string>();
    for (let i = 0; i < 40; i++) for (const a of l.lerne(new Date(Date.parse(T) + i * 86400000).toISOString().slice(0, 10))) if (a.art === 'lernen' && a.eintrag.id === ID) typen.add(a.typ.id);
    expect([...typen]).toEqual(expect.arrayContaining(['EINF', 'MC-HOER', 'TIPP-DE', 'TIPP-JP', 'TIPP-LES']));
    expect(l.stand.gekonnt.has(ID)).toBe(true);
    expect(liste(l.inhalt, l.stand, T, { besonders: 'eigen' }).map((z) => z.e.id)).toEqual([ID]);
  });
  it('bleiben bei einem neuen Kartensatz, verschwinden nach dem Löschen und kommen zurück', () => {
    const l = mitKatze(), neu = japanisch();
    neu.eintraege = neu.eintraege.slice(3);
    expect(weiter(l, neu).inhalt.eintrag(ID)?.titel).toBe('猫');
    lege(l, ID, { geloescht: true });
    expect(weiter(l).inhalt.eintrag(ID)).toBeUndefined();
    lege(l, ID, { geloescht: false });
    expect(weiter(l).inhalt.eintrag(ID)?.titel).toBe('猫');
  });
  it('gehören zu einem Thema und zeigen ihre Notiz', () => {
    const l = mitKatze();
    lege(l, ID, { thema: 'ja:t-1' });
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: ID, feld: 'notiz', wert: 'macht miau' });
    const w = weiter(l);
    expect(liste(w.inhalt, w.stand, T, { gruppe: 'ja:t-1' }).map((z) => z.e.id)).toContain(ID);
    expect(w.inhalt.eintrag(ID)!.notiz).toBe('macht miau');
  });
  it('sperren falsche Antworten, die auch richtig wären', () => {
    const l = new Lerner(inhaltAus([]));
    lege(l, ID, { art: 'wort', ...werte({ lesung: 'おうち', bedeutung: 'Haus' }) });
    const w = weiter(l), falsch = w.inhalt.falscheAntworten(w.inhalt.eintrag(ID)!, 'verstehen', { eingefuehrt: () => false, aehnlichErlaubt: true, rnd: () => 0.5 });
    expect(falsch).toHaveLength(3);
    expect(falsch.map((x) => x.id)).not.toEqual(expect.arrayContaining(['ja:w-31']));
  });
  it('gibt es auch in einem Fach ohne eigene Formulare', () => {
    const p = japanisch(), form = eigenformen(new Inhalt(p, { id: 'x' })).find((f) => f.art === 'wort')!;
    expect(form.baue({ titel: 'a', bedeutung: 'b, c' }).wert).toMatchObject({ titel: 'a', bedeutungen: [{ nr: 1, texte: ['b, c'] }] });
    expect(form.baue({ titel: 'a' }).fehler).toHaveProperty('bedeutung');
  });
});

describe('Eigene Beispiele', () => {
  const e = (x: object): Eintrag => ({ id: ID, art: 'wort', ...x });
  it('markieren das Ziel und prüfen die Angaben', () => {
    const b = baueBeispiel(wort, e(katze), { text: '猫がいる。', ziel: '猫', uebersetzung: 'Da ist eine Katze.' });
    expect(b.wert!.teile).toEqual([{ text: '猫', inhaltswort: true, eintrag: ID, form: 'grundform', haupt: true, luecke: true, fachdaten: { furigana: [{ text: '猫', lesung: 'ねこ' }] } }, { text: 'がいる。', inhaltswort: false }]);
    expect(baueBeispiel(wort, e(katze), { text: '犬', ziel: '猫', uebersetzung: '' }).fehler).toMatchObject({ ziel: expect.any(String), uebersetzung: expect.any(String) });
  });
  it('finden gebeugte Formen und fragen nach ihrer Lesung', () => {
    expect(wort.findeIn!(e(malen), '壁を塗りました。')).toBe('塗りました');
    const lernen = wort.baue({ lesung: 'べんきょうする', schreibung: '勉強する', bedeutung: 'lernen', wortart: 'verb' }).wert!, munter = wort.baue({ lesung: 'げんき', schreibung: '元気', bedeutung: 'munter', wortart: 'adjektiv' }).wert!;
    expect(wort.findeIn!(e(lernen), '毎日勉強します。')).toBe('勉強します');
    expect(wort.findeIn!(e(munter), '元日です。')).toBeUndefined();
    const b = { text: '壁を塗ります。', ziel: '塗ります', uebersetzung: 'Ich streiche die Wand.' };
    expect(baueBeispiel(wort, e(malen), b).fehler).toHaveProperty('lesung');
    expect(baueBeispiel(wort, e(malen), { ...b, lesung: 'nutte' }).fehler).toHaveProperty('lesung');
    expect(baueBeispiel(wort, e(malen), { ...b, lesung: 'nurimasu' }).wert!.teile![1]).toMatchObject({ form: 'andere', fachdaten: { furigana: [{ text: '塗', lesung: 'ぬ' }, { text: 'ります', lesung: null }] } });
  });
  it('zählen beim Lernen, auch in der Lücke nur mit der Form aus dem Satz', () => {
    const l = new Lerner(inhaltAus([]));
    lege(l, ID, { art: 'wort', ...werte(MALEN) });
    lege(l, 'eigen:2', { art: 'satz', zu: ID, ...werte({ text: '壁を塗ります。', ziel: '塗ります', lesung: 'ぬります', uebersetzung: 'Ich streiche die Wand.' }) });
    const w = weiter(l), ziel = w.inhalt.eintrag(ID)!, k = waehleKontext(w.lage(T), ziel, true)!;
    expect(k.eintrag.id).toBe('eigen:2');
    const soll = w.inhalt.soll(ziel, 'abrufen', () => 0, { eintrag: k.eintrag, teil: k.teil, luecke: true });
    expect(soll.akzeptiert).toEqual(expect.arrayContaining(['塗ります', 'ぬります']));
    expect(soll.akzeptiert).not.toContain('ぬる');
    expect(soll.formen).toContain('ぬる');
  });
  it('lassen sich an Stellen ohne Eintrag zuordnen', () => {
    const paket = japanisch(), satz = paket.eintraege.find((x) => x.id === 'ja:s-02')!;
    satz.teile = [{ text: 'まど', inhaltswort: true }, { text: 'が', inhaltswort: false }, ...satz.teile!.slice(1)];
    const l = new Lerner(inhaltAus([], paket)), FENSTER = { lesung: 'まど', bedeutung: 'Fenster', schreibung: '窓' }, fenster = wort.baue(FENSTER).wert!;
    expect(stellenOhneEintrag(l.inhalt, wort, e(fenster)).map((s) => [s.kontext.id, s.text])).toEqual([['ja:s-02', 'まど']]);
    lege(l, ID, { art: 'wort', ...werte(FENSTER) });
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: 'ja:s-02', feld: `${ZUORDNUNG}まど`, wert: ID });
    expect(weiter(l, paket).inhalt.kontexteVon(ID).map((k) => k.id))
      .toEqual(['ja:s-02']);
    expect(weiter(l, paket).inhalt.eintrag('ja:s-02')!.teile![0]).toMatchObject({ eintrag: ID, form: 'grundform' });
    lege(l, ID, { geloescht: true });
    expect(weiter(l, paket).inhalt.eintrag('ja:s-02')!.teile![0]).not.toHaveProperty('eintrag');
  });
});

describe('Zusammenführen mit dem Kartensatz', () => {
  const spaeter = () => { const p = japanisch(); p.eintraege.push({ id: 'ja:w-99', art: 'wort', position: 99, titel: '猫', bedeutungen: [{ nr: 1, texte: ['Katze'] }], ohne: [], antworten: {}, fachdaten: { schreibungen: ['猫'], lesungen: ['ねこ'], wortart: 'nomen', formen: [] } }); return p; };
  it('schlägt es vor und behält Lernstand, Notiz, Beispiele und Antworten', () => {
    let l = mitKatze();
    lege(l, 'eigen:2', { art: 'satz', zu: ID, ...werte({ text: '猫だ。', ziel: '猫', uebersetzung: 'Eine Katze.' }) });
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: ID, feld: 'notiz', wert: 'macht miau' });
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: ID, wahl: 'weiter', dauerMs: 1 });
    l.bewerte(T, ID, 'verstehen', 3);
    l.schreibe(T, 'verwechslung', { fach: 'ja', a: ID, b: 'ja:w-15' });
    expect(zusammenfuehrbar(weiter(l).inhalt)).toEqual([]);
    l = weiter(l, spaeter());
    const [x] = zusammenfuehrbar(l.inhalt), s = l.stand.karten.get(`${ID}|verstehen`)!.s;
    expect([x!.eigen.id, x!.ziel.id]).toEqual([ID, 'ja:w-99']);
    schreibe(l, fuehreEigenenZusammen(x!.eigen, x!.ziel));
    const w = weiter(l, spaeter()), ziel = w.inhalt.eintrag('ja:w-99')!;
    expect(w.inhalt.eintrag(ID)).toBeUndefined();
    expect(w.stand.karten.get('ja:w-99|verstehen')!.s).toBe(s);
    expect(w.stand.eingefuehrt.get('ja:w-99')).toBe(T);
    expect([...w.stand.paare.keys()]).toEqual(['ja:w-15~ja:w-99']);
    expect(ziel.notiz).toBe('macht miau');
    expect(w.inhalt.kontexteVon('ja:w-99').map((k) => k.id)).toEqual(['eigen:2']);
    expect(w.inhalt.akzeptiert(ziel, 'verstehen')).toEqual(['Katze', 'Mieze', 'Kater']);
    expect(zusammenfuehrbar(w.inhalt)).toEqual([]);
    // Auf einem Gerät ohne den neuen Kartensatz bleibt das eigene Wort, bis er da ist
    expect(weiter(l).inhalt.eintrag(ID)?.titel).toBe('猫');
    // Die Notiz gehört jetzt dem Ziel, und Antworten lassen sich dort wieder entfernen
    lege(w, ID, { [`${WERT}auch`]: 'Kater, Samtpfote' });
    w.schreibe(T, 'setze', { bereich: 'eintrag', id: 'ja:w-99', feld: 'notiz', wert: null });
    w.schreibe(T, 'akzeptiert', { eintrag: 'ja:w-99', faehigkeit: 'verstehen', text: 'Mieze', weg: true });
    const n = weiter(w, spaeter()).inhalt, z = n.eintrag('ja:w-99')!;
    expect(n.akzeptiert(z, 'verstehen')).toEqual(['Katze', 'Kater', 'Samtpfote']);
    expect(z.notiz).toBeNull();
    // Dasselbe für alles, was erst später unter der eigenen ID ankommt
    w.schreibe(T, 'setze', { bereich: 'eintrag', id: ID, feld: 'notiz', wert: 'spät' });
    w.schreibe(T, 'akzeptiert', { eintrag: ID, faehigkeit: 'verstehen', text: 'Miez' });
    const n2 = weiter(w, spaeter()).inhalt;
    expect([n2.eintrag('ja:w-99')!.notiz, n2.akzeptiert(n2.eintrag('ja:w-99')!, 'verstehen').includes('Miez')]).toEqual(['spät', true]);
    w.schreibe(T, 'setze', { bereich: 'eintrag', id: 'ja:w-99', feld: 'notiz', wert: null });
    w.schreibe(T, 'akzeptiert', { eintrag: 'ja:w-99', faehigkeit: 'verstehen', text: 'Miez', weg: true });
    const n3 = weiter(w, spaeter()).inhalt;
    expect([n3.eintrag('ja:w-99')!.notiz, n3.akzeptiert(n3.eintrag('ja:w-99')!, 'verstehen').includes('Miez')]).toEqual([null, false]);
    // Was ein anderes Gerät noch unter der eigenen ID geschrieben hat, zählt auch
    const spaet = new Lernstand(w.inhalt, [...w.protokoll, { ...l.bewerte('2026-03-09', ID, 'verstehen', 3) }]);
    expect(spaet.karten.get('ja:w-99|verstehen')!.bewertungen).toBe(2);
  });
});
it('lässt zwei Geräte verschiedene Felder ändern', () => {
  const l = mitKatze();
  lege(l, ID, { [`${WERT}lesung`]: 'ねこちゃん' });
  lege(l, ID, { [`${WERT}bedeutung`]: 'Kätzchen' });
  expect(weiter(l).inhalt.eintrag(ID)).toMatchObject({ bedeutungen: [{ texte: ['Kätzchen'] }], fachdaten: { lesungen: ['ねこちゃん'] } });
});
it('überspringt Unbrauchbares im Protokoll, statt das Fach aufzuhalten', () => {
  const l = mitKatze();
  lege(l, 'eigen:x', { art: 'wort', [`${WERT}lesung`]: 5, thema: {}, teile: 'x', titel: 7 });
  lege(l, 'eigen:y', { art: 'satz', zu: ID, [`${WERT}text`]: [] });
  lege(l, 'eigen:z', { art: 'gibt es nicht', zu: 'fehlt' });
  lege(l, 'eigen:v', { verweis: 'ja:w-01' });
  l.protokoll.push({ ...l.schreibe(T, 'paarschau', { fach: 'ja', paar: 'a~b', dauerMs: 1 }), id: 'kaputt', daten: { fach: 'ja' } } as never);
  expect(weiter(l).inhalt.eigene.map((e) => e.id)).toEqual([ID]);
});
it('kennt die Form auch für fremde Arten nicht', () => expect(formFuer(inhaltAus([]), 'satz')).toBeUndefined());
