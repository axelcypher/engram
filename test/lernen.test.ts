import { beforeEach, describe, expect, it } from 'vitest';
import { Inhalt } from '../src/core/inhalt.ts';
import { pruefePaket } from '../src/core/importpruefung.ts';
import { kartenId, Lernstand, ordne, ueberlagerungAus, vereinige } from '../src/core/lernstand.ts';
import { type Aufgabe, faellige, inPause, naechsteAufgabe, plane, waehleKontext, wartende } from '../src/core/sitzung.ts';
import { lerntagVon, tagPlus } from '../src/core/tag.ts';
import { fragenFuer, heute, teileAuf } from '../src/core/tagesziel.ts';
import type { Paket } from '../src/core/types.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01', tag = (n: number) => tagPlus(T, n);
const inhalt = new Inhalt(japanisch(), modulFuer('ja'));
const W = 'ja:w-01', V = 'verstehen';
let l: Lerner;
beforeEach(() => { l = new Lerner(inhalt); });
const karte = (x: Lerner, e = W, f = V) => x.stand.karten.get(kartenId(e, f));
const gekonnt = (x: Lerner, ...ids: string[]) => { for (const id of ids) x.bewerte(tag(-1), id, V, 4); };
const lernaufgabe = (a: Aufgabe | null) => { if (a?.art !== 'lernen') throw new Error('Lernaufgabe erwartet'); return a; };

describe('Bewertung und Gedächtnisstand', () => {
  it('ist nach zweimal richtig gekonnt, mit S um 11', () => {
    l.bewerte(T, W, V, 3);
    expect(karte(l)!.s).toBeCloseTo(2.3, 1);
    expect(karte(l)!.faellig).toBe(tag(2));
    l.bewerte(tag(2), W, V, 3);
    expect(karte(l)!.s).toBeGreaterThan(10);
    expect(l.stand.gekonnt.get(W)?.tag).toBe(tag(2));
  });
  it('ist nach „Kenne ich schon“ sofort gekonnt', () => {
    l.bewerte(T, W, V, 4);
    expect(karte(l)!.s).toBeCloseTo(8.3, 1);
    expect(l.stand.gekonnt.has(W)).toBe(true);
  });
  it('zählt nur die erste Antwort am Tag', () => {
    l.bewerte(T, W, V, 1);
    const nurFalsch = karte(l)!.s;
    l.bewerte(T, W, V, 3);
    expect(karte(l)!.s).toBe(nurFalsch);
  });
  it('bleibt gekonnt, auch wenn S wieder unter 7 fällt', () => {
    l.bewerte(T, W, V, 4);
    l.bewerte(tag(8), W, V, 1);
    expect(karte(l)!.s).toBeLessThan(7);
    expect(l.stand.gekonnt.has(W)).toBe(true);
    expect(wartende(l.lage(tag(8))).map((x) => x.faehigkeit)).toEqual(['abrufen', 'kanji_lesen']);
  });
  it('nimmt mit „Rückgängig“ auch gekonnt und geöffnete Fähigkeiten zurück', () => {
    const e = l.bewerte(T, W, V, 4);
    l.schreibe(T, 'rueckgaengig', { zu: e.id });
    l.rechneNeu();
    expect(l.stand.gekonnt.size).toBe(0);
    expect(l.stand.eingefuehrt.size).toBe(0);
    expect(wartende(l.lage(T))).toEqual([]);
  });
  it('wertet Korrekturen als Good oder Again und merkt sich die Antwort', () => {
    const e = l.bewerte(T, W, V, 1);
    l.schreibe(T, 'korrektur', { zu: e.id, ergebnis: 'richtig', akzeptiert: 'futtern' });
    l.rechneNeu();
    expect(karte(l)!.s).toBeCloseTo(2.3, 1);
    expect([...ueberlagerungAus(l.protokoll, 'ja').akzeptiert.get(kartenId(W, V))!.values()].map((x) => x.text)).toEqual(['futtern']);
    l.schreibe(T, 'korrektur', { zu: e.id, ergebnis: 'falsch' });
    l.rechneNeu();
    expect(karte(l)!.s).toBeLessThan(1);
    expect(ueberlagerungAus(l.protokoll, 'ja').akzeptiert.size).toBe(0);
  });
  it('meldet eine Fähigkeit nach 6 Fehlern als schwierig, bis sie wieder sitzt', () => {
    l.bewerte(T, W, V, 3);
    for (let i = 1; i <= 6; i++) l.bewerte(tag(i), W, V, 1);
    expect(karte(l)!.schwierig).toBe(true);
    l.bewerte(tag(7), W, V, 3);
    expect(karte(l)!.schwierig).toBe(false);
  });
});

describe('Zwei Geräte und Konten', () => {
  it('zählt die frühere Antwort, egal wer zuerst abgleicht', () => {
    const handy = new Lerner(inhalt, 'handy');
    const falsch = handy.bewerte(T, W, V, 1, '08:00'), richtig = l.bewerte(T, W, V, 3, '12:00');
    const a = new Lernstand(inhalt, vereinige([richtig], [falsch])), b = new Lernstand(inhalt, vereinige([falsch], [richtig]));
    expect(a.karten.get(kartenId(W, V))!.s).toBeLessThan(1);
    expect([...a.karten]).toEqual([...b.karten]);
  });
  it('ist nach doppelter Übertragung unverändert', () => {
    l.lerne(T);
    const vorher = JSON.stringify([...l.stand.karten]);
    l.rechneNeu(l.protokoll, [...l.protokoll]);
    expect(JSON.stringify([...l.stand.karten])).toBe(vorher);
  });
  it('kommt beim Anhängen und beim Neuberechnen zum selben Stand', () => {
    for (let i = 0; i < 12; i++) l.lerne(tag(i), (_, n) => n % 4 !== 1);
    const neu = new Lernstand(inhalt, [...l.protokoll].sort(ordne));
    for (const f of ['karten', 'eingefuehrt', 'gekonnt', 'kontexte', 'paare', 'tage'] as const) expect(neu[f]).toEqual(l.stand[f]);
  });
  it('trennt Lerntage um 04:00 Uhr Ortszeit', () => {
    expect(lerntagVon(new Date(2027, 2, 2, 3, 59))).toBe(T);
    expect(lerntagVon(new Date(2027, 2, 2, 4, 0))).toBe(tag(1));
  });
});

describe('Sitzung', () => {
  it('führt neue Einträge ein, übt sie und fragt am Ende frei', () => {
    const h = l.lerne(T).map(lernaufgabe), von = (z: string) => h.filter((a) => a.zweck === z);
    expect(von('einfuehrung')).toHaveLength(6);
    expect(von('einfuehrung').filter((a) => a.eintrag.art === 'phrase')).toHaveLength(1);
    expect(von('uebung')).toHaveLength(6);
    expect(von('erste')).toHaveLength(6);
    expect(h.findIndex((a) => a.zweck === 'erste')).toBeGreaterThan(h.findLastIndex((a) => a.zweck === 'einfuehrung'));
    for (const [i, a] of h.entries()) if (i) expect(a.eintrag.id).not.toBe(h[i - 1]!.eintrag.id);
  });
  it('fragt nach einem Fehler erst mit Auswahl, dann frei, höchstens zwei Wiederholungen', () => {
    const h = l.lerne(T, (a) => !(a.art === 'lernen' && a.eintrag.id === W && a.typ.art === 'tippen')).map(lernaufgabe).filter((a) => a.eintrag.id === W);
    expect(h.map((a) => a.typ.id)).toEqual(['EINF', 'MC-HOER', 'TIPP-DE', 'MC-HOER', 'TIPP-DE', 'MC-HOER', 'TIPP-DE']);
  });
  it('gibt nach „Kenne ich schon“ sofort eine freie Prüfung; falsch führt zur Einführung', () => {
    const a = lernaufgabe(naechsteAufgabe(l.lage(T)));
    l.antworte(T, a, true, true);
    const p = lernaufgabe(naechsteAufgabe(l.lage(T)));
    expect(p).toMatchObject({ zweck: 'pruefung', eintrag: { id: a.eintrag.id }, typ: { id: 'TIPP-DE' } });
    l.antworte(T, p, false);
    expect(naechsteAufgabe(l.lage(T))).toMatchObject({ zweck: 'einfuehrung', eintrag: { id: a.eintrag.id } });
    expect(l.stand.karten.size).toBe(0);
  });
  it('stellt nach „Rückgängig“ dieselbe Aufgabe noch einmal', () => {
    for (let i = 0; i < 8; i++) l.antworte(T, naechsteAufgabe(l.lage(T))!, true);
    const a = naechsteAufgabe(l.lage(T))!, e = l.antworte(T, a, false);
    l.schreibe(T, 'rueckgaengig', { zu: e.id });
    l.rechneNeu();
    expect(naechsteAufgabe(l.lage(T))).toEqual(a);
  });
  it('holt eine fehlende erste Bewertung am nächsten Tag zuerst nach', () => {
    l.antworte(T, naechsteAufgabe(l.lage(T))!, true);
    expect(naechsteAufgabe(l.lage(tag(1)))).toMatchObject({ zweck: 'erste', eintrag: { id: W } });
  });
  it('bringt Neues erst nach allen Wiederholungen und nur bis 75 % der Zeit', () => {
    gekonnt(l, 'ja:w-02', 'ja:w-03');
    const h = l.lerne(tag(9)).map(lernaufgabe);
    expect(h.slice(0, 2).map((a) => a.zweck)).toEqual(['wiederholung', 'wiederholung']);
    expect(h.some((a) => a.zweck === 'einfuehrung')).toBe(true);
    const voll = new Lerner(inhalt);
    gekonnt(voll, 'ja:w-02');
    voll.schreibe(tag(9), 'antwort', voll.daten({ eintrag: 'ja:w-02', faehigkeit: V, bewertung: 3, dauerMs: 60_000 }));
    expect(plane(voll.lage(tag(9), { minuten: 1.2 })).neu).toEqual([]);
    expect(plane(voll.lage(tag(9), { minuten: 2 })).neu).toHaveLength(6);
  });
  it('macht nach einer Pause nichts Neues und höchstens 60 Wiederholungen', () => {
    const viele = grosserBestand(200), x = new Lerner(viele);
    for (const e of viele.reihe) x.bewerte(T, e.id, V, 3);
    const lage = x.lage(tag(12), { minuten: 60, fragen: 500 });
    expect(faellige(lage)).toHaveLength(200);
    expect(inPause(lage, faellige(lage))).toBe(true);
    const h = x.lerne(tag(12), () => true, { minuten: 60, fragen: 500 });
    expect(h).toHaveLength(60);
    expect(h.every((a) => a.art === 'lernen' && a.zweck === 'wiederholung')).toBe(true);
    expect(inPause(x.lage(tag(13)), faellige(x.lage(tag(13))))).toBe(true);
  });
  it('gibt mit „Mehr lernen“ drei weitere Einträge', () => {
    l.lerne(T);
    l.schreibe(T, 'mehr', { fach: 'ja' });
    expect(l.lerne(T).filter((a) => a.art === 'lernen' && a.zweck === 'einfuehrung')).toHaveLength(3);
  });
  it('ersetzt Tippen und Ton durch andere Typen, wenn es unterwegs nicht geht', () => {
    gekonnt(l, 'ja:w-02');
    const ohne = lernaufgabe(naechsteAufgabe(l.lage(tag(9), { schalter: { ohneTippen: true } })));
    expect(ohne.typ.id).toBe('AUFDECKEN');
    expect(lernaufgabe(naechsteAufgabe(l.lage(tag(9)))).typ.id).toBe('HOER-DE');
    expect(lernaufgabe(naechsteAufgabe(l.lage(tag(9), { schalter: { ohneTon: true } }))).typ.id).toBe('TIPP-DE');
  });
  it('lässt freies Üben ohne Wirkung auf den Lernplan', () => {
    l.lerne(T);
    const vorher = JSON.stringify([[...l.stand.karten], [...l.stand.tage], [...l.stand.paare], naechsteAufgabe(l.lage(tag(1)))]);
    for (const id of [W, 'ja:w-29', 'ja:w-15']) l.schreibe(T, 'antwort', l.daten({ eintrag: id, faehigkeit: V, modus: 'frei', ergebnis: 'falsch', verwechselt: 'ja:w-30' }));
    expect(JSON.stringify([[...l.stand.karten], [...l.stand.tage], [...l.stand.paare], naechsteAufgabe(l.lage(tag(1)))])).toBe(vorher);
  });
  it('lässt Ausgesetztes und Verschobenes weg', () => {
    gekonnt(l, 'ja:w-02', 'ja:w-03');
    l.schreibe(tag(9), 'setze', { bereich: 'eintrag', id: 'ja:w-02', feld: 'ausgesetzt', wert: true });
    l.schreibe(tag(9), 'setze', { bereich: 'eintrag', id: 'ja:w-03', feld: 'verschoben', wert: tag(9) });
    expect(faellige(l.lage(tag(9)))).toEqual([]);
    expect(faellige(l.lage(tag(10))).map((k) => k.eintrag)).toEqual(['ja:w-03']);
  });
  it('zieht ein Thema vor', () => {
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: 'ja:t-1', feld: 'vorgezogen', wert: '2027-03-01T10:00:00Z' });
    expect(plane(l.lage(T)).neu.every((e) => inhalt.beziehungenVon(e.id).some((b) => b.nach === 'ja:t-1'))).toBe(true);
  });
});

describe('Kontexte und falsche Antworten', () => {
  it('zeigt einen Satz nur mit höchstens einem unbekannten Wort', () => {
    const ziel = inhalt.eintrag('ja:w-25')!;
    gekonnt(l, ziel.id);
    expect(waehleKontext(l.lage(T), ziel, false)).toBeUndefined();
    gekonnt(l, 'ja:w-07');
    expect(waehleKontext(l.lage(T), ziel, false)).toMatchObject({ eintrag: { id: 'ja:s-04' }, unbekannt: { text: '明日' } });
  });
  it('verlangt vor „gekonnt“, dass jedes andere Wort bekannt ist', () => {
    const ziel = inhalt.eintrag('ja:w-24')!;
    l.bewerte(T, ziel.id, V, 3);
    expect(waehleKontext(l.lage(T), ziel, false)).toBeUndefined();
    gekonnt(l, 'ja:w-32');
    expect(waehleKontext(l.lage(T), ziel, false)?.eintrag.id).toBe('ja:s-03');
  });
  it('bietet nie gesperrte, gleich klingende oder gleichbedeutende Antworten an', () => {
    for (const e of inhalt.reihe) for (const f of inhalt.faehigkeiten(e)) for (const s of [true, false]) {
      const x = inhalt.falscheAntworten(e, f.id, { eingefuehrt: () => s, aehnlichErlaubt: s, rnd: Math.random });
      if (e.art === 'wort') expect(x).toHaveLength(3);
      for (const o of x) {
        expect(inhalt.sperrt(e.id, o.id)).toBe(false);
        expect(inhalt.gemeinsameAntwort(e, o, f.id)).toBe(false);
        expect([e.id, o.id].sort()).not.toEqual(['ja:w-15', 'ja:w-16']);
      }
    }
  });
});

describe('Verwechslungen', () => {
  const verwechsle = (x: Lerner, t: string) => x.schreibe(t, 'antwort', x.daten({ eintrag: 'ja:w-29', faehigkeit: V, ergebnis: 'falsch', bewertung: 1, verwechselt: 'ja:w-30' }));
  const paar = (x: Lerner) => [...x.stand.paare.values()][0]!;
  it('macht ein Paar nach zwei Ereignissen in 30 Tagen aktiv', () => {
    verwechsle(l, T);
    expect(paar(l).aktivSeit).toBeUndefined();
    verwechsle(l, tag(30));
    expect(paar(l).aktivSeit).toBeUndefined();
    verwechsle(l, tag(31));
    expect(paar(l).aktivSeit).toBe(tag(31));
  });
  it('übt aktive Paare und beendet sie nach drei fehlerfreien Tagen', () => {
    verwechsle(l, T);
    verwechsle(l, tag(1));
    const ueben = (t: string, ok: boolean) => l.lerne(t, (a) => a.art === 'paarschau' || a.zweck !== 'paar' || ok);
    const h = ueben(tag(2), false);
    expect(h.filter((a) => a.art === 'paarschau')).toHaveLength(1);
    const fragen = h.filter((a) => a.art === 'lernen' && a.zweck === 'paar').map(lernaufgabe);
    expect(fragen.map((a) => a.eintrag.id).sort()).toEqual(['ja:w-29', 'ja:w-29', 'ja:w-30', 'ja:w-30']);
    expect(fragen.every((a) => a.angebot?.length === 2)).toBe(true);
    expect(paar(l).geschafft).toEqual([]);
    for (const n of [3, 4, 5]) ueben(tag(n), true);
    expect(paar(l).beendet).toBe(tag(5));
    verwechsle(l, tag(6));
    expect(paar(l).beendet).toBeUndefined();
  });
});

describe('Mehrere Fächer', () => {
  const f = (geschaetzt: number, ziel = 6) => [{ fach: 'ja', geschaetzt: 30, ziel: 20 }, { fach: 'song', geschaetzt, ziel }];
  it('teilt das Tagesziel auf', () => {
    expect(teileAuf(20, 100, 'ja', f(9)).get('song')!.minuten).toBe(6);
    expect(teileAuf(20, 100, 'ja', f(9)).get('ja')!.minuten).toBe(14);
    expect(teileAuf(20, 100, 'ja', f(2)).get('ja')!.minuten).toBe(18);
    expect(teileAuf(20, 100, 'ja', f(30, 15)).get('ja')!.minuten).toBe(10);
  });
  it('lernt ein Fach ohne eigenes Modul', () => {
    const p = testfach();
    expect(pruefePaket(p)).toEqual([]);
    const x = new Lerner(new Inhalt(p, modulFuer('test')));
    for (let i = 0; i < 6; i++) x.lerne(tag(i));
    expect(x.stand.gekonnt.size).toBe(4);
  });
});

describe('Importprüfung', () => {
  const mit = (aendere: (p: Paket) => void) => { const p = structuredClone(japanisch()); aendere(p); return pruefePaket(p, { eintraege: japanisch().eintraege.map((e) => ({ id: e.id, entfallen: false })) }); };
  const e = (p: Paket, id: string) => p.eintraege.find((x) => x.id === id)!;
  it('nimmt ein vollständiges Paket an', () => expect(mit(() => {})).toEqual([]));
  it.each<[string, (p: Paket) => void, RegExp]>([
    ['verschwundene Einträge', (p) => { p.eintraege = p.eintraege.filter((x) => x.id !== 'ja:w-12'); p.medien = []; p.beziehungen = []; }, /ja:w-12: fehlt in der Lieferung/],
    ['fehlenden Sinn', (p) => { delete e(p, 'ja:s-03').teile![2]!.sinn; }, /keinen gültigen Sinn/],
    ['tote Verweise', (p) => { p.beziehungen[0]!.nach = 'ja:t-9'; }, /ja:t-9 fehlt/],
    ['doppelte IDs', (p) => { p.eintraege.push(p.eintraege[0]!); }, /doppelte ID/],
    ['eigene IDs', (p) => { p.eintraege.push({ id: 'eigen:1', art: 'thema' }); }, /vorbehalten/],
    ['Beziehungen von Sätzen', (p) => { p.beziehungen.push({ id: 'x', art: 'thema', von: 'ja:s-01', nach: 'ja:t-1' }); }, /nicht von einem Kontext/],
    ['Sperren gegen die Lösung', (p) => { p.beziehungen.push({ id: 'x', art: 'nicht_als_falsche_antwort', von: 'ja:s-01', nach: W }); }, /selbst die richtige/],
    ['Umbruch in der Lücke', (p) => { e(p, 'ja:s-01').teile![2]!.text = 'a\nb'; }, /Zeilenumbruch/],
    ['fehlende Prüfsummen', (p) => { p.medien[0]!.sha256 = ''; }, /Prüfsumme/],
    ['neues Schema', (p) => { p.manifest.schemaVersion = 3; }, /Schema 3/],
  ])('lehnt %s ab', (_, aendere, meldung) => expect(mit(aendere).join('\n')).toMatch(meldung));
});

function testfach(): Paket {
  return {
    beziehungen: [], medien: [],
    eintraege: ['Rot', 'Blau', 'Gelb', 'Weiß'].map((t, i) => ({ id: `test:${i}`, art: 'farbe', position: i, titel: t, fachdaten: { frage: `Farbe ${i}` } })),
    manifest: { schema: 'x', schemaVersion: 2, datenVersion: '1', dateien: {}, fach: { id: 'test', name: 'Test', ausgangssprache: 'de', beziehungsarten: [], arten: [{ art: 'farbe', datei: 'farben', faehigkeiten: [{ id: 'nennen', frageAus: ['fachdaten.frage'], antwortAus: ['titel'], antwortsprache: 'de', leitend: true }] }] } },
  };
}
function grosserBestand(n: number): Inhalt {
  const p = japanisch();
  p.beziehungen = []; p.medien = [];
  p.eintraege = Array.from({ length: n }, (_, i) => ({ ...p.eintraege[1]!, id: `ja:w-${i}`, position: i, titel: `語${i}`, bedeutungen: [{ nr: 1, texte: [`Wort ${i}`] }] }));
  return new Inhalt(p, modulFuer('ja'));
}

describe('Tagesplan und Zeitziel', () => {
  const faelligeWoerter = (x: Lerner, n: number) => { for (let i = 1; i <= n; i++) x.bewerte(tag(-4), `ja:w-${String(i).padStart(2, '0')}`, V, 3); x.bewerte(tag(-1), 'ja:w-32', V, 4); };
  it('zeigt nur, was in die Zeit passt, und nennt den Rest', () => {
    faelligeWoerter(l, 25);
    const kurz = heute(l.lage(T, { minuten: 1 })), lang = heute(l.lage(T, { minuten: 60 }));
    expect(kurz.faellig.length).toBeLessThan(10);
    for (const x of [kurz, lang]) expect([...x.je.karten.values()].reduce((n, z) => n + z, x.je.paare)).toBe(x.aufgaben);
    expect(kurz.neu).toEqual([]);
    expect(kurz.minuten).toBeLessThan(1.5);
    expect(kurz.bleiben).toBe(25 - kurz.faellig.length);
    expect(lang.bleiben).toBe(0);
    expect(lang.neu.length).toBeGreaterThan(0);
  });
  it('gibt mit „Mehr lernen“ immer etwas Neues, auch lange nach dem Ziel', () => {
    l.lerne(T, () => true, { minuten: 1 });
    l.schreibe(T, 'mehr', { fach: 'ja' });
    expect(naechsteAufgabe(l.lage(T, { minuten: 1 }))).toMatchObject({ zweck: 'einfuehrung' });
  });
  it('nennt Paare, für die keine Frage mehr übrig ist', () => {
    gekonnt(l, W, 'ja:w-02');
    l.schreibe(tag(-1), 'verwechslung', { fach: 'ja', a: W, b: 'ja:w-02' });
    expect(heute(l.lage(T))).toMatchObject({ paareBleiben: 0 });
    expect(heute(l.lage(T, { fragen: 0 }))).toMatchObject({ paare: [], paareBleiben: 1, grenze: 'fragen' });
  });
  it('erlaubt bei mehr Zeit auch mehr Fragen', () => expect([5, 20, 60].map(fragenFuer)).toEqual([100, 100, 300]));
  it('kommt damit zurecht, wenn ein Eintrag seine Fähigkeiten verliert', () => {
    gekonnt(l, W, 'ja:w-02');
    l.bewerte(T, 'ja:w-03', V, 1);
    l.schreibe(tag(-1), 'verwechslung', { fach: 'ja', a: W, b: 'ja:w-02' });
    const p = japanisch(), ohne = p.manifest.fach.arten.find((a) => !a.faehigkeiten.length)!.art;
    for (const e of p.eintraege) if ([W, 'ja:w-03'].includes(e.id)) e.art = ohne;
    const neu = new Inhalt(p, modulFuer('ja')), lage = { ...l.lage(tag(30)), inhalt: neu, stand: new Lernstand(neu, l.protokoll) };
    for (const t of [T, tag(30)]) { expect(() => heute({ ...lage, lerntag: t })).not.toThrow(); expect(() => naechsteAufgabe({ ...lage, lerntag: t })).not.toThrow(); }
  });
  it('übt keine Paare mit ausgesetzten Einträgen', () => {
    gekonnt(l, W, 'ja:w-02');
    l.schreibe(tag(-1), 'verwechslung', { fach: 'ja', a: W, b: 'ja:w-02' });
    expect(plane(l.lage(T)).paare).toHaveLength(1);
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: W, feld: 'ausgesetzt', wert: true });
    expect(plane(l.lage(T)).paare).toHaveLength(0);
  });
});

describe('„Meine Antwort war richtig“', () => {
  /** Meldet eine Eingabe als richtig und prüft danach mit dem neuen Inhalt. */
  const nach = (nr: string, faehigkeit: string, eingabe: string, satz?: string) => {
    const id = `ja:w-${nr}`, kontext = satz && `ja:s-${satz}`;
    const e = l.schreibe(T, 'antwort', l.daten({ eintrag: id, faehigkeit, eingaben: [eingabe], kontext, ergebnis: 'falsch', bewertung: 1 }));
    l.schreibe(T, 'korrektur', { zu: e.id, ergebnis: 'richtig', akzeptiert: eingabe });
    const neu = new Inhalt(japanisch(), modulFuer('ja'), ueberlagerungAus(l.protokoll, 'ja'));
    return (text: string, s?: string) => {
      const x = neu.eintrag(id)!, k = s ? neu.eintrag(`ja:s-${s}`)! : undefined;
      return neu.pruefregel(x, faehigkeit).pruefe(text, neu.soll(x, faehigkeit, () => 0, k && { eintrag: k, teil: k.teile!.find((t) => t.eintrag === id)!, luecke: true })).ergebnis;
    };
  };
  it('geht zu ungenauen Antworten vor', () => {
    const p = nach('22', 'verstehen', 'leihen');
    expect([p('leihen'), p('Leihen!'), p('ausleihen')]).toEqual(['richtig', 'richtig', 'fast']);
  });
  it('geht der Antwort eines anderen Eintrags vor', () => {
    expect(nach('17', 'verstehen', 'sich öffnen')('sich öffnen')).toBe('richtig');
    expect(nach('15', 'verstehen', 'Essstäbchen')('essstaebchen')).toBe('richtig');
  });
  it('gilt nur für die Form, nach der gefragt war', () => {
    const p = nach('25', 'kanji_lesen', 'yukimasu', '04');
    expect([p('ゆきます', '04'), p('yukimasu', '04')]).toEqual(['richtig', 'richtig']);
    expect(p('ゆきます')).not.toBe('richtig');
    const g = nach('01', 'abrufen', 'くう');
    expect([g('くう'), g('くう', '01')]).toEqual(['richtig', 'fast']);
  });
});

describe('„Kenne ich schon“ über den Lerntag hinaus', () => {
  const kenne = () => l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: W, wahl: 'kenne', dauerMs: 0 });
  it('prüft am nächsten Tag, ohne eine falsche Antwort zu bewerten', () => {
    kenne();
    const a = naechsteAufgabe(l.lage(tag(1)))!;
    expect(a).toMatchObject({ zweck: 'pruefung', eintrag: { id: W } });
    l.antworte(tag(1), a, false);
    expect(l.stand.karten.size).toBe(0);
    expect(naechsteAufgabe(l.lage(tag(1)))).toMatchObject({ zweck: 'einfuehrung', eintrag: { id: W } });
  });
  it('holt nach einer falschen Prüfung auch später die Einführung nach', () => {
    kenne();
    l.antworte(T, naechsteAufgabe(l.lage(T))!, false);
    expect(naechsteAufgabe(l.lage(tag(1)))).toMatchObject({ zweck: 'einfuehrung', eintrag: { id: W } });
  });
});

describe('Mischung von Neuem', () => {
  it('folgt dem Verhältnis der Tagesmengen, auch in der Vorschau', () => {
    for (let i = 0; i < 4; i++) l.lerne(tag(i));
    const t = tag(4);
    l.schreibe(t, 'setze', { bereich: 'fach', id: 'ja', feld: 'neueEintraege', wert: 2 });
    l.schreibe(t, 'setze', { bereich: 'fach', id: 'ja', feld: 'neueFaehigkeiten', wert: 4 });
    const vorschau = heute(l.lage(t));
    expect([vorschau.neu.length, vorschau.neueFaehigkeiten.length]).toEqual([2, 4]);
    const folge = l.lerne(t).map(lernaufgabe).filter((a) => a.zweck === 'einfuehrung' || (a.zweck === 'uebung' && a.faehigkeit !== 'verstehen')).map((a) => (a.zweck === 'einfuehrung' ? 'E' : 'F')).join('');
    expect(folge.slice(0, 6)).toBe('FEFFEF');
  });
});
