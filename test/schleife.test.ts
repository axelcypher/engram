import { beforeEach, describe, expect, it } from 'vitest';
import { antwortDaten } from '../src/core/antwort.ts';
import { sicht } from '../src/core/bereiche.ts';
import { baueGraph } from '../src/core/graph.ts';
import { pruefePaket } from '../src/core/importpruefung.ts';
import { Inhalt } from '../src/core/inhalt.ts';
import { kartenId } from '../src/core/lernstand.ts';
import * as S from '../src/core/schleife.ts';
import type { Lage, Lernaufgabe } from '../src/core/sitzung.ts';
import { tagPlus } from '../src/core/tag.ts';
import { heute } from '../src/core/tagesziel.ts';
import type { Paket } from '../src/core/types.ts';
import { darstellungFuer } from '../src/subjects/darstellungen.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';
import { mitSchrift } from './daten/schrift.ts';

const T = '2027-03-01', tag = (n: number) => tagPlus(T, n), modul = modulFuer('ja');
const i = new Inhalt(mitSchrift(), modul), ohne = new Inhalt(japanisch(), modul);
const z = (titel: string) => i.schleifenreihe.find((e) => e.titel === titel)!, titel = (id: string) => i.eintrag(id)!.titel!;

let l: Lerner;
beforeEach(() => { l = new Lerner(i); });
const lage = (am = T, mehr: Partial<Lage> = {}) => sicht(l.lage(am, { minuten: 3, ...mehr }), 'schrift');
const fuehreEin = (am: string, ...t: string[]) => t.forEach((x) => l.schreibe(am, 'einfuehrung', { fach: 'ja', eintrag: z(x).id, wahl: 'weiter', dauerMs: 3000 }));
const aufgabe = (t: string, typ = 'TIPP-KANA'): Lernaufgabe => ({ art: 'lernen', zweck: 'schleife', eintrag: z(t), faehigkeit: 'lesen', typ: i.typ(typ) });
const tippe = (am: string, t: string, gut = true, anderer?: string) => l.schreibe(am, 'antwort', antwortDaten('ja', aufgabe(t), { eingaben: [''], ergebnis: gut ? 'richtig' : 'falsch', anderer: anderer && z(anderer).id, dauerMs: 2000 }));
const karte = (t: string) => l.stand.karten.get(kartenId(z(t).id, 'lesen'));
const serie = (t: string) => S.serie(l.stand.schleife, z(t).id).n;
const sitzen = (am: string, ...t: string[]) => { fuehreEin(am, ...t); for (const x of t) for (let n = 0; n < 3; n++) tippe(am, x); };

interface Gelaufen { art: string; id: string; gut: boolean; nr: number }
/** Lernt in der Schleife, bis die Lektion geschafft ist oder `hoechstens` Schritte vorbei sind. */
function lerne(am: string, gruppe = 'hiragana', gut: (a: S.Schleifenaufgabe, nr: number) => boolean = () => true, hoechstens = 300, mehr: Partial<Lage> = {}): Gelaufen[] {
  const aus: Gelaufen[] = [], erklaert = new Set<string>(), lektion = S.naechsteLektion(lage(am), gruppe)?.id;
  for (let nr = 0; nr < hoechstens; nr++) {
    const a = S.naechsteInSchleife(lage(am, mehr), { gruppe, lektion, erklaert });
    if (!a) return aus;
    const richtig = gut(a, nr), e = a.art === 'lernen' ? a.eintrag.id : a.art === 'wort' ? a.wort.id : a.art === 'paarschau' ? a.paar.schluessel : a.lektion.id;
    aus.push({ art: a.art === 'lernen' ? (a.paar ? `paar ${a.typ.id}` : a.typ.id) : a.art, id: e, gut: richtig, nr });
    if (a.art === 'geschafft') return aus;
    if (a.art === 'lektion') erklaert.add(a.lektion.id);
    else if (a.art === 'wort') l.schreibe(am, 'antwort', S.wortantwort(i, a, { eingabe: '', richtig, abweichend: [], dauerMs: 5000 }));
    else if (a.art === 'paarschau' || a.zweck === 'einfuehrung') l.antworte(am, a, true);
    else l.schreibe(am, 'antwort', antwortDaten('ja', a, { eingaben: [''], ergebnis: richtig ? 'richtig' : 'falsch', dauerMs: 2000 }));
  }
  return aus;
}

describe('Lernen in der Schleife', () => {
  it('erklärt die Lektion, zeigt fünf neue Zeichen, lässt jedes hören und fragt dann, bis alle sitzen', () => {
    const x = lerne(T), arten = x.map((y) => y.art);
    expect(arten[0]).toBe('lektion');
    expect(arten.slice(1, 6)).toEqual(Array(5).fill('EINF-KANA'));
    expect(arten.slice(6, 11)).toEqual(Array(5).fill('HOER-KANA'));
    expect(new Set(x.slice(6, 11).map((y) => y.id)).size).toBe(5);
    expect(arten.at(-1)).toBe('geschafft');
    for (const t of 'あいうえお') { expect(serie(t)).toBeGreaterThanOrEqual(3); expect(karte(t)).toBeDefined(); }
    expect(S.naechsteLektion(lage(), 'hiragana')!.titel).toBe('K-Reihe');
  });
  it('ist mit dem Abschluss einer Lektion auch in der Übersicht fertig', () => {
    for (let saat = 1; saat < 12; saat++) {
      l = new Lerner(i);
      const x = lerne(T, 'hiragana', (_, nr) => (nr * saat) % 5 !== 2, 600);
      expect(x.at(-1)!.art).toBe('geschafft');
      l.rechneNeu();
      expect(S.naechsteLektion(lage(), 'hiragana')!.titel).toBe('K-Reihe');
    }
  });
  it('fragt nie zweimal hintereinander dasselbe und bringt Falsches nach zwei oder drei anderen Fragen wieder', () => {
    fuehreEin(T, ...'あいうえお', ...'かきくけこ');
    const x = lerne(T, 'hiragana', (_, nr) => nr % 7 !== 3, 120, { schalter: { ohneTon: true, ohneTippen: false } }).filter((y) => y.art === 'TIPP-KANA' || y.art === 'wort');
    for (let n = 1; n < x.length; n++) expect(x[n]!.id).not.toBe(x[n - 1]!.id);
    const falsch = x.flatMap((y, n) => (y.art === 'TIPP-KANA' && !y.gut && n + 5 < x.length ? [x.slice(n + 1).findIndex((w) => w.id === y.id && w.art === 'TIPP-KANA')] : []));
    expect(falsch.length).toBeGreaterThan(3);
    for (const abstand of falsch) { expect(abstand).toBeGreaterThanOrEqual(2); expect(abstand).toBeLessThanOrEqual(5); }
  });
  it('streut lesbare Wörter ein und nimmt nur solche aus bekannten Zeichen', () => {
    const x = lerne(T), worte = x.filter((y) => y.art === 'wort');
    expect(worte.length).toBeGreaterThan(1);
    for (const w of worte) expect(['いえ', 'あおい', 'いう']).toContain((i.eintrag(w.id)!.fachdaten!.lesungen as string[])[0]);
  });
  it('lässt ohne Ton die Hörfragen weg und deckt ohne Tippen auf', () => {
    fuehreEin(T, ...'あいうえお');
    const x = lerne(T, 'hiragana', undefined, 60, { schalter: { ohneTon: true, ohneTippen: true } });
    expect(x.length).toBeGreaterThan(10);
    expect(x.map((y) => y.art)).not.toContain('HOER-KANA');
    expect(new Set(l.protokoll.flatMap((e) => (e.typ === 'antwort' ? [e.daten.grundart] : [])))).toEqual(new Set(['aufdecken']));
  });
  it('bietet beim Hören nie ein Zeichen mit gleichem Laut an', () => {
    fuehreEin(T, 'ぢ', 'じ', 'ち', 'て', 'と');
    const a = S.naechsteInSchleife(lage(), { gruppe: 'hiragana', lektion: 'ja:l-3' });
    for (let n = 0, x = a; n < 5 && x?.art === 'lernen' && x.typ.id === 'HOER-KANA'; n++) {
      const laute = x.angebot!.map((id) => (i.eintrag(id)!.fachdaten!.lesungen as string[])[0]);
      expect(new Set(laute).size).toBe(4);
      l.schreibe(T, 'antwort', antwortDaten('ja', x, { eingaben: [''], ergebnis: 'richtig', dauerMs: 1000 }));
      x = S.naechsteInSchleife(lage(), { gruppe: 'hiragana', lektion: 'ja:l-3' });
    }
  });
  it('hält die Schriften getrennt', () => {
    lerne(T);
    const x = lerne(T, 'katakana');
    expect(x.filter((y) => y.art !== 'lektion' && y.art !== 'geschafft' && y.art !== 'wort').every((y) => i.eintrag(y.id)!.fachdaten!.schrift === 'katakana')).toBe(true);
  });
  it('rechnet den gleichen Stand, wenn das Protokoll neu gelesen wird', () => {
    for (let n = 0; n < 12; n++) lerne(tag(n), n % 3 ? 'hiragana' : 'katakana', (_, nr) => nr % 5 !== 2, 60);
    const vorher = [JSON.stringify([...l.stand.karten]), JSON.stringify([...l.stand.schleife.je]), JSON.stringify([...l.stand.paare])];
    l.rechneNeu();
    expect([JSON.stringify([...l.stand.karten]), JSON.stringify([...l.stand.schleife.je]), JSON.stringify([...l.stand.paare])]).toEqual(vorher);
  });
});

describe('Serie und Bewertung', () => {
  it('lässt ein Zeichen nach drei richtigen Antworten in Folge sitzen, nach einem Fehler als schwer', () => {
    fuehreEin(T, 'あ', 'い');
    tippe(T, 'あ'); tippe(T, 'あ');
    expect(karte('あ')).toBeUndefined();
    expect(S.schleifenzustand(i, l.stand, z('あ').id)).toBe('arbeit');
    tippe(T, 'あ');
    tippe(T, 'い', false); tippe(T, 'い'); tippe(T, 'い'); tippe(T, 'い');
    expect(S.schleifenzustand(i, l.stand, z('あ').id)).toBe('sitzt');
    expect(karte('あ')!.faellig > karte('い')!.faellig).toBe(true);
  });
  it('bewertet Fälliges mit der ersten Antwort des Tages und sonst nichts', () => {
    sitzen(T, 'あ');
    const f = karte('あ')!.faellig;
    tippe(tag(1), 'あ', false);
    expect(karte('あ')!.faellig).toBe(f);
    tippe(f, 'あ', false);
    const danach = karte('あ')!.faellig;
    tippe(f, 'あ'); tippe(f, 'あ'); tippe(f, 'あ');
    expect(karte('あ')!.faellig).toBe(danach);
  });
  it('öffnet eine geschaffte Lektion nach einem späteren Fehler nicht wieder', () => {
    sitzen(T, ...'あいうえお');
    tippe(T, 'う', false);
    expect(S.offenIn(lage(), i.eintrag('ja:l-1')!)).toEqual([]);
    expect(serie('う')).toBe(0);
  });
  it('zählt ein falsches Wort für das Zeichen, an dem es lag, und bewertet damit nichts', () => {
    sitzen(T, ...'あいうえお');
    const f = karte('え')!.faellig, wort = i.eintrag('ja:w-31')!;
    l.schreibe(f, 'antwort', S.wortantwort(i, { art: 'wort', wort, typ: i.typ('WORT-KANA') }, { eingabe: 'io', richtig: false, abweichend: [z('え').id], dauerMs: 4000 }));
    expect([serie('え'), serie('い')]).toEqual([0, 3]);
    expect(karte('え')!.faellig).toBe(f);
    expect(l.stand.karten.has(kartenId(wort.id, 'verstehen'))).toBe(false);
  });
  it('lernt kleine Zeichen ohne eigenen Laut nur in Wörtern', () => {
    fuehreEin(T, 'き', 'て', 'っ');
    const wort = i.eintrag('ja:w-03')!;
    for (let n = 0; n < 3; n++) l.schreibe(T, 'antwort', S.wortantwort(i, { art: 'wort', wort, typ: i.typ('WORT-KANA') }, { eingabe: 'kitte', richtig: true, abweichend: [], dauerMs: 4000 }));
    expect(karte('っ')).toBeDefined();
    expect([serie('き'), karte('き')]).toEqual([0, undefined]);
    for (let n = 0; n < 40; n++) { const a = S.naechsteInSchleife(lage(), { gruppe: 'hiragana' }); if (a?.art === 'lernen') { expect(a.eintrag.titel).not.toBe('っ'); tippe(T, a.eintrag.titel!, n % 3 > 0); } else break; }
  });
  it('setzt っ mit „Weiß nicht“ zurück, statt endlos danach zu fragen, und bewertet Fälliges als vergessen', () => {
    sitzen(T, ...'あいうえお', ...'かきくけこ', 'て');
    fuehreEin(T, 'っ');
    const wort = i.eintrag('ja:w-03')!, a = { art: 'wort', wort, typ: i.typ('WORT-KANA') } as const, w = { eingabe: '', abweichend: [], dauerMs: 4000 };
    for (let n = 0; n < 3; n++) l.schreibe(T, 'antwort', S.wortantwort(i, a, { ...w, richtig: true }));
    const f = karte('っ')!.faellig;
    l.schreibe(f, 'antwort', S.wortantwort(i, a, { ...w, richtig: false, leer: true }));
    expect(serie('っ')).toBe(0);
    expect(karte('っ')!.warRichtig).toBe(true);
    expect(karte('っ')!.fehlerNachRichtig).toBe(1);
    // Auch wer selbst urteilt oder ganz andere Silben tippt, hat っ nicht gewusst
    expect(S.wortantwort(i, { ...a, fuer: z('っ').id }, { ...w, richtig: false }).einzeln).toEqual([{ eintrag: z('っ').id, richtig: false }]);
    let hintereinander = 0;
    for (let n = 0; n < 30; n++) {
      const x = S.naechsteInSchleife(lage(f), { gruppe: 'hiragana' })!;
      hintereinander = x.art === 'wort' && x.fuer === z('っ').id ? hintereinander + 1 : 0;
      expect(hintereinander).toBeLessThan(2);
      if (x.art === 'wort') l.schreibe(f, 'antwort', S.wortantwort(i, x, { ...w, richtig: !x.fuer, leer: !!x.fuer }));
      else if (x.art === 'lernen') l.schreibe(f, 'antwort', antwortDaten('ja', x, { eingaben: [''], ergebnis: 'richtig', dauerMs: 2000 }));
    }
  });
  it('fragt öfter nach dem Rest, wenn in einer Lektion nur ein Zeichen fehlt', () => {
    sitzen(T, ...'あいうえお', ...'かきくけ');
    const x = lerne(T).filter((y) => y.art !== 'lektion' && y.art !== 'geschafft');
    expect(x.length).toBeLessThan(16);
  });
  it('zählt Einstufung und neue Lektionen nicht als Zeit für Fälliges', () => {
    sitzen(T, ...'あいうえお');
    const f = karte('あ')!.faellig, n = heute(lage(f)).aufgaben;
    for (const t of 'かきくけこ') l.schreibe(f, 'antwort', antwortDaten('ja', { ...aufgabe(t), zweck: 'pruefung' }, { eingaben: [''], ergebnis: 'richtig', bewertung: 3, dauerMs: 60_000 }));
    expect(heute(lage(f)).aufgaben).toBe(n);
    tippe(f, 'あ');
    expect(heute(lage(f)).aufgaben).toBe(n - 1);
  });
  it('hält kaputte Einzelangaben im Protokoll aus', () => {
    for (const einzeln of [5, {}, [null]]) l.schreibe(T, 'antwort', { ...S.wortantwort(i, { art: 'wort', wort: i.eintrag('ja:w-31')!, typ: i.typ('WORT-KANA') }, { eingabe: '', richtig: true, abweichend: [], dauerMs: 1 }), einzeln: einzeln as never });
    expect(l.stand.schleife.nr).toBe(3);
  });
  it('übt Verwechseltes nebeneinander: beide ansehen, dann vier Fragen', () => {
    sitzen(T, ...'あいうえお');
    tippe(T, 'あ', false, 'お'); tippe(T, 'う'); tippe(T, 'え'); tippe(T, 'い'); tippe(T, 'あ', false, 'お'); tippe(T, 'う'); tippe(T, 'え'); tippe(T, 'い');
    const x = lerne(T, 'hiragana', () => true, 20).map((y) => y.art), n = x.indexOf('paarschau');
    expect(n).toBeGreaterThanOrEqual(0);
    expect(x.slice(n + 1, n + 5).every((y) => y.startsWith('paar '))).toBe(true);
    expect(x.slice(n + 1, n + 5).filter((y) => y === 'paar HOER-KANA')).toHaveLength(2);
  });
});

describe('Einstufung', () => {
  const pruefe = (t: string, gut: boolean) => l.schreibe(T, 'antwort', antwortDaten('ja', { ...aufgabe(t), zweck: 'pruefung' }, { eingaben: [''], ergebnis: gut ? 'richtig' : 'falsch', bewertung: gut ? 3 : 1, dauerMs: 2000 }));
  it('fragt zuerst die Grundzeichen und nichts, was nur in Wörtern vorkommt', () => {
    const x = S.einstufung(lage(), 'hiragana');
    expect(x.grundlage.map((e) => e.titel).join('')).toBe('あいうえおかきくけこ');
    expect(x.rest.map((e) => e.titel)).not.toContain('っ');
    expect(S.einstufung(lage(), 'hiragana', 'ja:l-3').grundlage.map((e) => e.titel)).toEqual(['ち', 'て', 'と', 'ぢ', 'じ']);
  });
  it('lässt Richtiges sitzen und Falsches neu', () => {
    pruefe('あ', true); pruefe('い', false);
    expect([S.schleifenzustand(i, l.stand, z('あ').id), S.schleifenzustand(i, l.stand, z('い').id)]).toEqual(['gekonnt', 'neu']);
    expect(karte('い')).toBeUndefined();
    expect(S.einstufung(lage(), 'hiragana').grundlage.map((e) => e.titel).join('')).toBe('いうえおかきくけこ');
    for (const t of 'いうえお') pruefe(t, true);
    expect(S.naechsteLektion(lage(), 'hiragana')!.titel).toBe('K-Reihe');
    expect(S.grundlageSitzt(lage())).toBe(false);
    for (const t of 'かきくけこ') pruefe(t, true);
    expect(S.grundlageSitzt(lage())).toBe(true);
  });
});

describe('Freies Üben in der Schleife', () => {
  it('bleibt in der gewählten Lektion und braucht keinen Fortschritt', () => {
    sitzen(T, ...'あいうえお', ...'かきくけこ');
    const s = { ...l.stand.schleife, je: new Map(l.stand.schleife.je), worte: new Map(l.stand.schleife.worte) }, vorher = JSON.stringify([...l.stand.karten]);
    let letzter: string | undefined;
    for (let n = 0; n < 40; n++) {
      const a = S.naechsteInSchleife(lage(), { gruppe: 'hiragana', nur: { lektion: 'ja:l-2' } }, s, letzter)!;
      if (a.art === 'lernen') expect('かきくけこ').toContain(a.eintrag.titel);
      const d = a.art === 'wort' ? S.wortantwort(i, a, { eingabe: '', richtig: true, abweichend: [], dauerMs: 1 }) : antwortDaten('ja', a as Lernaufgabe, { eingaben: [''], ergebnis: 'richtig', dauerMs: 1 });
      expect(d.eintrag).not.toBe(letzter);
      letzter = d.eintrag;
      S.zaehle(s, d, i.schleife!);
    }
    expect(JSON.stringify([...l.stand.karten])).toBe(vorher);
    for (let n = 0; n < 5; n++) expect(S.naechsteInSchleife(lage(), { gruppe: 'hiragana', nur: { woerter: true } }, s)!.art).toBe('wort');
    expect(S.naechsteInSchleife(lage(), { gruppe: 'katakana', nur: {} })).toBeNull();
  });
});

describe('Neben den anderen Bereichen', () => {
  it('zählt am Tag nur Fälliges und mischt sich nirgends ein', () => {
    expect(heute(lage()).aufgaben).toBe(0);
    sitzen(T, ...'あいうえお');
    const f = karte('あ')!.faellig;
    expect(heute(lage(f)).aufgaben).toBeGreaterThan(0);
    expect(heute(lage(f)).neu).toEqual([]);
    const vok = (x: Lerner, y: Inhalt) => { const h = heute(y === i ? sicht(x.lage(f), 'vokabeln') : x.lage(f)); return [h.neu.length, h.aufgaben]; };
    expect(vok(l, i)[0]).toBe(vok(new Lerner(ohne), ohne)[0]);
    expect(i.reihe.some((e) => i.abseits(e))).toBe(false);
    expect([...baueGraph(i, l.stand).je.keys()].filter((id) => /^ja:[zly]-/.test(id))).toEqual([]);
  });
  it('bleibt ohne Zeichen im Kartensatz unsichtbar', () => {
    expect(ohne.schleife).toBeUndefined();
    expect(ohne.schleifenreihe).toEqual([]);
  });
});

describe('Lesungen in Rōmaji', () => {
  const pruefe = (t: string, x: string) => { const e = z(t), r = i.pruefregel(e, 'lesen').pruefe(x, i.soll(e, 'lesen', () => 0)); return r.ergebnis + (r.anderer ? ` ${titel(r.anderer)}` : ''); };
  it.each([
    ['ち', 'chi', 'richtig'], ['ち', 'ti', 'richtig'], ['ち', ' CHI ', 'richtig'], ['ツ', 'tu', 'richtig'], ['シ', 'si', 'richtig'], ['ん', 'nn', 'richtig'], ['ん', "n'", 'richtig'], ['を', 'wo', 'richtig'], ['を', 'o', 'richtig'], ['ぢ', 'ji', 'richtig'], ['ぢ', 'di', 'richtig'],
    ['か', 'か', 'richtig'], ['コ', 'こ', 'richtig'], ['は', 'wa', 'falsch'], ['き', 'chi', 'falsch ち'], ['か', 'き', 'falsch き'], ['シ', 'tsu', 'falsch ツ'], ['ティ', 'ti', 'richtig'], ['ティ', 'chi', 'falsch チ'], ['あ', 'x', 'falsch'], ['あ', ' ', 'leer'],
  ])('%s mit „%s“: %s', (t, x, soll) => expect(pruefe(t, x)).toBe(soll));

  const wort = (w: string, x: string) => {
    for (const g of S.gruppen(i)) { const b = S.aufbau(i, g), y = b.worte.find((q) => (q.wort.fachdaten!.lesungen as string[])[0] === w); if (y) { const r = i.modul.schleife!.pruefeWort(x, y.wort, b.nachTitel); return [r.ergebnis, ...r.abweichend.map(titel)].join(' '); } }
    return 'fehlt';
  };
  it.each([
    ['コーヒー', 'koohii', 'richtig'], ['コーヒー', 'ko-hi-', 'richtig'], ['コーヒー', 'kōhī', 'richtig'], ['きって', 'kitte', 'richtig'], ['きって', 'kite', 'falsch っ'], ['きをつける', 'kiotsukeru', 'fehlt'], ['こんにちは', 'konnichiwa', 'richtig'], ['こんにちは', 'konnichiha', 'richtig'],
    ['ここ', 'koko', 'richtig'], ['ここ', 'kiko', 'falsch こ'], ['いえ', 'io', 'falsch え'], ['きゃく', 'kyaku', 'richtig'], ['あおい', 'aoi', 'richtig'], ['いえ', '', 'leer'],
  ])('%s als „%s“: %s', (w, x, soll) => expect(wort(w, x)).toBe(soll));

  it('zeigt bei einem Wort die Lesung jedes Zeichens', () => {
    const bild = (id: string, g: string) => { const y = S.aufbau(i, g).worte.find((q) => q.wort.id === id)!; return darstellungFuer('ja').schleife!.wort(y.wort, y.aus.map((x) => i.eintrag(x)!)).silben.map((s) => s.laut); };
    expect(bild('ja:w-03', 'hiragana')).toEqual(['ki', 't', 'te']);
    expect(bild('ja:w-06', 'katakana')).toEqual(['ko', 'o', 'hi', 'i']);
    expect(bild('ja:y-5', 'hiragana')).toEqual(['kya', 'ku']);
  });
  it('ordnet die Tafel nach Vokalen', () => {
    const t = darstellungFuer('ja').schleife!.tafel(i.schleifenreihe.slice(0, 10));
    expect(t.spalten).toEqual([...'aiueo']);
    expect(t.zeilen.map((y) => y.map((e) => e?.titel).join(''))).toEqual(['あいうえお', 'かきくけこ']);
  });
});

describe('Einspielen von Zeichen', () => {
  const fehler = (f: (p: Paket) => void) => { const p = mitSchrift(); f(p); return pruefePaket(p, undefined, modul).join('\n'); };
  const e = (p: Paket, id: string) => p.eintraege.find((x) => x.id === id)!;
  it('nimmt den Bestand an', () => expect(fehler(() => {})).toBe(''));
  it.each<[string, (p: Paket) => void, string]>([
    ['ohne Lernbereich', (p) => { p.manifest.fach.bereiche = undefined; }, 'eigenen Lernbereich'],
    ['in zwei Lektionen', (p) => { (e(p, 'ja:l-2').fachdaten!.zeichen as string[]).push('ja:z-01'); }, 'zwei Lektionen'],
    ['in keiner Lektion', (p) => { (e(p, 'ja:l-1').fachdaten!.zeichen as string[]).shift(); }, 'keiner Lektion'],
    ['andere Schrift als die Lektion', (p) => { e(p, 'ja:z-01').fachdaten!.schrift = 'katakana'; }, 'andere Schrift'],
    ['ohne Lesung', (p) => { e(p, 'ja:z-01').fachdaten!.lesungen = []; }, 'lesen'],
    ['doppelt', (p) => { e(p, 'ja:z-02').titel = 'あ'; }, 'schon'],
    ['Lektion ohne Erklärung', (p) => { delete e(p, 'ja:l-1').fachdaten!.erklaerung; }, 'erklaerung'],
    ['nur im Hauptbereich', (p) => { const b = p.manifest.fach.bereiche!; b[0]!.umfasst.push(...b.pop()!.umfasst); }, 'eigenen Lernbereich'],
    ['unbekannte Schrift', (p) => { e(p, 'ja:z-01').fachdaten!.schrift = 'Kana'; }, 'schrift'],
    ['Lesewort ohne lesbare Lesung', (p) => { e(p, 'ja:y-1').fachdaten!.lesungen = [5]; }, 'lesungen'],
    ['Wort, das keins ist', (p) => { (e(p, 'ja:l-1').fachdaten!.woerter as string[]).push('ja:z-02'); }, 'passt nicht'],
  ])('lehnt ab: %s', (_, f, soll) => expect(fehler(f)).toContain(soll));
});
