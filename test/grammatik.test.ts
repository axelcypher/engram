import { beforeEach, describe, expect, it } from 'vitest';
import { bereichDes, sicht } from '../src/core/bereiche.ts';
import { pruefePaket } from '../src/core/importpruefung.ts';
import { Inhalt } from '../src/core/inhalt.ts';
import { faeden, type Lage, type Lernaufgabe, naechsteAufgabe } from '../src/core/sitzung.ts';
import { rundenstand, rundenwertung } from '../src/core/pruefung.ts';
import { kartenId, Lernstand } from '../src/core/lernstand.ts';
import { heute } from '../src/core/tagesziel.ts';
import { tagPlus } from '../src/core/tag.ts';
import { liste } from '../src/core/liste.ts';
import { aufgabentypen, trefferquote, verstaendlich } from '../src/core/statistik.ts';
import { entpacke, uebungsrunde, verpacke } from '../src/core/ueben.ts';
import { antwortDaten } from '../src/core/antwort.ts';
import { darstellungFuer } from '../src/subjects/darstellungen.ts';
import { furigana, vorgabeText } from '../src/subjects/ja/grammatik.ts';
import { modulFuer } from '../src/subjects/index.ts';
import type { Eintrag } from '../src/core/types.ts';
import { mitGrammatik } from './daten/grammatik.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01', tag = (n: number) => tagPlus(T, n), inhalt = new Inhalt(mitGrammatik(), modulFuer('ja'));
const A = 'anwenden', E = 'erkennen', d = darstellungFuer('ja');
let l: Lerner;
beforeEach(() => { l = new Lerner(inhalt); });
const lage = (am: string, mehr: Partial<Lage> = {}) => sicht(l.lage(am, mehr), 'grammatik');
const naechste = (am: string, mehr: Partial<Lage> = {}) => naechsteAufgabe(lage(am, mehr)) as Lernaufgabe | null;
/** Beantwortet wie die Oberfläche, damit Runden und Kontexte im Protokoll stehen. */
function antworte(am: string, a: Lernaufgabe, gut = true) {
  if (a.typ.art === 'einfuehrung') return l.antworte(am, a, true);
  return l.schreibe(am, 'antwort', antwortDaten('ja', a, { eingaben: [''], ergebnis: gut ? 'richtig' : 'falsch', bewertung: gut ? 3 : 1, dauerMs: 5000 }));
}
function lerne(am: string, gut: (a: Lernaufgabe, i: number) => boolean = () => true, mehr: Partial<Lage> = {}): Lernaufgabe[] {
  const aus: Lernaufgabe[] = [];
  for (let i = 0; i < 200; i++) { const a = naechste(am, mehr); if (!a) return aus; aus.push(a); antworte(am, a, gut(a, i)); }
  throw new Error('Die Sitzung endet nicht.');
}
/** Ein Thema, dessen Anwenden heute fällig ist. */
function faellig(g: string) { l.bewerte(tag(-9), g, E, 4); l.bewerte(tag(-3), g, A, 3); l.stand.karten.get(kartenId(g, A))!.faellig = T; for (const k of l.stand.karten.values()) if (k.faehigkeit === E) k.faellig = tag(30); }

describe('Grammatikfragen prüfen', () => {
  const pruefe = (g: string, u: string, eingabe: string) => {
    const e = inhalt.eintrag(`ja:g-${g}`)!, k = inhalt.eintrag(`ja:u-${u}`)!, teil = k.teile!.find((t) => t.eintrag === e.id)!;
    return inhalt.pruefregel(e, A).pruefe(eingabe, inhalt.soll(e, A, () => 0, { eintrag: k, teil, luecke: true }));
  };
  it.each([
    ['02', '20', 'たべません', 'richtig'], ['02', '20', 'tabemasen', 'richtig'], ['02', '20', '食べません', 'richtig'], ['02', '20', 'たべない', 'fast', 'andere Form'], ['02', '20', 'たべないです', 'andere'],
    ['02', '20', 'たべます', 'falsch'], ['02', '20', 'tabemasendeshita', 'falsch'], ['02', '20', '', 'leer'],
    ['01', '10', 'は', 'richtig'], ['01', '10', 'わ', 'fast', 'Gesprochen wa, geschrieben は'], ['01', '10', 'wa', 'fast'], ['01', '10', 'が', 'falsch'], ['01', '10', 'ha', 'richtig'],
    ['06', '60', 'たかかった', 'fast', 'höflich oder locker'], ['06', '60', 'たかいでした', 'falsch'], ['06', '60', 'takakattadesu', 'richtig'], ['06', '60', 'たかいでした', 'falsch'],
    ['04', '40', 'たべれません', 'andere', '食べられません'], ['04', '40', 'たべられません', 'richtig'],
    ['03', '30', 'のみて', 'falsch'], ['03', '30', 'nonde', 'richtig'], ['03', '30', 'のんて', 'falsch', 'Dakuten'], ['03', '30', 'のむ', 'fast', 'andere Form'],
  ])('%s, Satz %s: „%s“ ist %s', (g, u, eingabe, ergebnis, hinweis?: string) => {
    const p = pruefe(g, u, eingabe);
    expect(p.ergebnis).toBe(ergebnis);
    if (hinweis) expect(p.hinweis).toContain(hinweis);
    expect(p.anderer).toBeUndefined();
  });
  it.each([
    ['高くない', 'たかくない', 'たかくありません', 'fast'], ['高くない', 'たかくない', 'たかくないです', 'fast'], ['高くなかった', 'たかくなかった', 'takakuarimasendeshita', 'fast'], ['静かだった', 'しずかだった', 'しずかでした', 'fast'],
    ['静かじゃない', 'しずかじゃない', 'しずかではない', 'richtig'], ['静かじゃない', 'しずかじゃない', 'shizukadewanai', 'fast'], ['静かじゃない', 'しずかじゃない', 'しずかくない', 'falsch'], ['高かった', 'たかかった', 'たかいでした', 'falsch'],
  ])('%s: „%s“ gegen „%s“ ist %s', (text, lesung, eingabe, ergebnis) => {
    const e = inhalt.eintrag('ja:g-04')!, soll = inhalt.soll(e, A, () => 0, undefined, { wort: 'ja:w-24', loesungen: [text, lesung] });
    expect(inhalt.pruefregel(e, A).pruefe(eingabe, soll).ergebnis).toBe(ergebnis);
  });
  it.each([
    ['飲んでいます', 'のんでいます', 'のんでいる', 'fast', 'höflich oder locker'], ['飲んだことがあります', 'のんだことがあります', 'nondakotogaaru', 'fast'], ['飲まないでください', 'のまないでください', 'のまないで', 'fast'],
    ['飲んではいけない', 'のんではいけない', 'のんではいけません', 'fast'], ['飲んでしまった', 'のんでしまった', 'のんでしまいました', 'fast'], ['飲むだろう', 'のむだろう', 'のむでしょう', 'fast'], ['飲んでいます', 'のんでいます', 'のんでいない', 'falsch'],
    ['飲んでもいいですよ', 'のんでもいいですよ', 'のんでもいいです', 'richtig', 'よ'], ['続きます', 'つづきます', 'tsuzukimasu', 'richtig', 'つづきます'], ['続きます', 'つづきます', 'つつきます', 'falsch'],
  ])('%s: „%s“ gegen „%s“ ist %s, mit Hinweis', (text, lesung, eingabe, ergebnis, hinweis?: string) => {
    const e = inhalt.eintrag('ja:g-03')!, soll = inhalt.soll(e, A, () => 0, undefined, { wort: 'ja:w-24', loesungen: [text, lesung] }), p = inhalt.pruefregel(e, A).pruefe(eingabe, soll);
    expect(p.ergebnis).toBe(ergebnis);
    if (hinweis) expect(p.hinweis).toContain(hinweis);
  });
  it('prüft FORM am gezogenen Wort, auch ohne ら', () => {
    const e = inhalt.eintrag('ja:g-04')!, soll = inhalt.soll(e, A, () => 0, undefined, { wort: 'ja:w-62', loesungen: ['見られる', 'みられる'] }), p = (x: string) => inhalt.pruefregel(e, A).pruefe(x, soll);
    expect(p('mirareru').ergebnis).toBe('richtig');
    expect(p('みれる')).toMatchObject({ ergebnis: 'andere', hinweis: expect.stringContaining('見られる') });
    expect(p('みる').ergebnis).toBe('fast');
    expect(p('みます').ergebnis).toBe('falsch');
  });
  it('nimmt selbst Akzeptiertes nur für denselben Satz an', () => {
    const e = inhalt.eintrag('ja:g-02')!, x = mitGrammatik();
    const i = new Inhalt(x, modulFuer('ja')), a = new Lerner(i), k = (nr: string) => { const s = i.eintrag(`ja:u-${nr}`)!; return { eintrag: s, teil: s.teile!.find((t) => t.eintrag === e.id)!, luecke: true }; };
    const v = a.schreibe(T, 'antwort', { fach: 'ja', eintrag: e.id, faehigkeit: A, typ: 'LUECKE-GR', grundart: 'luecke', kontext: 'ja:u-20', eingaben: ['くわない'], ergebnis: 'falsch', bewertung: 1, modus: 'lernen', dauerMs: 1 });
    a.schreibe(T, 'korrektur', { zu: v.id, ergebnis: 'richtig', akzeptiert: 'くわない' });
    i.ueber.akzeptiert.set(`${e.id}|${A}`, new Map([['くわない', { text: 'くわない', kontext: 'ja:u-20' }]]) as never);
    const p = (nr: string) => i.pruefregel(e, A).pruefe('くわない', i.soll(e, A, () => 0, k(nr))).ergebnis;
    expect([p('20'), p('21')]).toEqual(['richtig', 'falsch']);
  });
});

describe('Grammatik lernen', () => {
  it('lässt sich ohne ein einziges gelerntes Wort beginnen und zeigt die Bedeutung der Wörter', () => {
    const a = lerne(T);
    expect(a.map((x) => x.typ.id)).toEqual(['EINF-GR', 'MC-GR', 'SATZ-GR']);
    expect(a[1]!.angebot).toHaveLength(4);
    expect(a[1]!.angebot).toContain(a[1]!.kontext!.eintrag.bedeutungen![0]!.texte[0]);
    const mitWort = { ...a[2]!, kontext: { ...a[2]!.kontext!, eintrag: inhalt.eintrag('ja:u-11')!, teil: inhalt.eintrag('ja:u-11')!.teile!.find((t) => t.haupt)! } };
    const b = d.bild(mitWort, { lage: lage(T), phase: 'frage', hilfen: new Set(), unterschied: false });
    expect(b.frage).toMatchObject({ segmente: expect.arrayContaining([expect.objectContaining({ unter: 'Zeitung' })]) });
    // Wörter in Grammatiksätzen gelten nicht als eingeführt
    expect([...l.stand.eingefuehrt.keys()]).toEqual(['ja:g-01']);
  });
  it('verrät das Thema erst nach der Antwort', () => {
    faellig('ja:g-02');
    const a = naechste(T)!, bild = (phase: 'frage' | 'fertig') => d.bild(a, { lage: lage(T), phase, hilfen: new Set(), unterschied: false });
    const { lektion, antwort, ...vorher } = bild('frage');
    if (vorher.frage.art === 'satz') vorher.frage.segmente = vorher.frage.segmente.filter((s) => s.art !== 'luecke');
    expect(JSON.stringify(vorher)).not.toContain('Verneinen, aber');
    expect(JSON.stringify(vorher)).not.toContain('食べません');
    expect(vorher.vorgabe).toEqual({ zeichen: [{ text: '食べる', lesung: null }], lang: 'ja', text: 'höflich' });
    expect(lektion!.titel).toContain('Verneinen, aber');
  });
  it('öffnet Anwenden erst, wenn das Thema sitzt, und nie bei reinen Erklärungen', () => {
    l.bewerte(tag(-1), 'ja:g-05', E, 4);
    expect(lerne(T, undefined, { minuten: 60 }).some((a) => a.faehigkeit === A)).toBe(false);
    l.bewerte(tag(0), 'ja:g-02', E, 4);
    expect(lerne(tag(1), undefined, { minuten: 60 }).filter((a) => a.eintrag.id === 'ja:g-02').map((a) => a.typ.id)).toEqual(['MC-LUECKE-GR', 'LUECKE-GR', 'LUECKE-GR', 'LUECKE-GR']);
  });
});

describe('Runden', () => {
  it.each([[[3, 3, 3], 3], [[3, 1, 3], 2], [[3, 2, 3], 2], [[1, 1, 3], 1], [[1, 2, 1], 1]] as const)('%j wird %i', (einzeln, soll) => expect(rundenwertung(einzeln)).toBe(soll));
  it('stellt drei Fragen und wertet sie als eine', () => {
    faellig('ja:g-02');
    const vorher = l.stand.karten.get(kartenId('ja:g-02', A))!.bewertungen;
    const fragen = lerne(T, (a) => a.runde?.nr !== 2).filter((a) => a.runde);
    expect(fragen.map((a) => a.runde)).toEqual([1, 2, 3].map((nr) => ({ nr, von: 3 })));
    expect(new Set(fragen.map((a) => a.kontext!.eintrag.id)).size).toBe(3);
    const k = l.stand.karten.get(kartenId('ja:g-02', A))!;
    expect(k).toMatchObject({ bewertungen: vorher + 1, letzter: T });
    expect(l.stand.tag(T).schritte.flatMap((s) => (s.typ === 'antwort' && s.daten.runde ? [s.daten.bewertung] : []))).toEqual([undefined, undefined, 2]);
    expect([...trefferquote(lage(T))].find(([f]) => f === A)![1]).toEqual({ richtig: 1, gesamt: 1 });
  });
  it('füllt eine Lücke mitten in der Runde und öffnet eine fertige nicht wieder', () => {
    const f = (nr: number, wertung?: 1 | 2 | 3) => ({ nr, von: 3, wertung });
    expect(rundenstand([])).toMatchObject({ naechste: 1 });
    expect(rundenstand([f(1, 3), f(3, 3)])).toEqual({ wertungen: [3, undefined, 3], naechste: 2 });
    expect(rundenstand([f(1, 3), f(2, 1), f(1, 1), f(3, 1)])).toEqual({ wertungen: [3, 1, 1], bewertung: 1 });
    faellig('ja:g-02');
    const gefragt: Lernaufgabe[] = [];
    for (let i = 0; i < 30 && gefragt.length < 2; i++) { const a = naechste(T)!; antworte(T, a); if (a.runde) gefragt.push(a); }
    // Ein anderes Gerät nimmt Frage 1 zurück, nachdem hier schon Frage 2 beantwortet ist
    const erste = l.protokoll.find((e) => e.typ === 'antwort' && e.daten.runde?.nr === 1)!;
    l.schreibe(T, 'rueckgaengig', { zu: erste.id });
    l.stand = new Lernstand(inhalt, l.protokoll);
    expect(lerne(T).filter((a) => a.runde).map((a) => a.runde!.nr)).toEqual([1, 3]);
    const karte = { ...l.stand.karten.get(kartenId('ja:g-02', A))! };
    expect(karte.letzter).toBe(T);
    // Dieselbe Frage kommt vom zweiten Gerät noch einmal an
    antworte(T, gefragt[0]!, false);
    expect(l.stand.karten.get(kartenId('ja:g-02', A))).toMatchObject({ s: karte.s, bewertungen: karte.bewertungen });
    expect(naechste(T)).toBeNull();
  });
  it('endet auch, wenn ein zweites Gerät die Auswahlfrage nachreicht', () => {
    faellig('ja:g-02');
    lerne(T);
    const frage = { art: 'lernen', zweck: 'uebung', eintrag: inhalt.eintrag('ja:g-02')!, faehigkeit: A, typ: inhalt.typ('MC-LUECKE-GR') } as Lernaufgabe, karte = { ...l.stand.karten.get(kartenId('ja:g-02', A))! };
    antworte(T, frage);
    expect(naechste(T)).toBeNull();
    expect(heute(lage(T)).aufgaben).toBe(0);
    expect(l.stand.karten.get(kartenId('ja:g-02', A))).toMatchObject({ s: karte.s, bewertungen: karte.bewertungen });
  });
  it('fragt die Runde zu Ende, statt die Nachfrage an ihrer Stelle zu werten', () => {
    faellig('ja:g-02');
    const vorher = { ...l.stand.karten.get(kartenId('ja:g-02', A))! };
    lerne(T, (a) => !a.runde);
    l.schreibe(T, 'rueckgaengig', { zu: l.protokoll.find((e) => e.typ === 'antwort' && e.daten.runde?.nr === 2)!.id });
    l.stand = new Lernstand(inhalt, l.protokoll);
    expect(l.stand.karten.get(kartenId('ja:g-02', A))).toMatchObject({ s: vorher.s, bewertungen: vorher.bewertungen });
    expect(lerne(T).filter((a) => a.runde).map((a) => a.runde!.nr)).toEqual([2]);
  });
  it('zählt in der Statistik jede Frage mit ihrer eigenen Wertung', () => {
    faellig('ja:g-02');
    lerne(T, (a) => a.runde?.nr !== 3);
    expect(aufgabentypen(lage(T)).find((x) => x.typ === 'LUECKE-GR')).toMatchObject({ richtig: 2, gesamt: 3 });
  });
  it('beginnt nach einem Abbruch am nächsten Tag von vorn und wertet nichts', () => {
    faellig('ja:g-02');
    const vorher = { ...l.stand.karten.get(kartenId('ja:g-02', A))! };
    for (let i = 0; i < 9 && l.stand.tag(T).schritte.filter((s) => s.typ === 'antwort' && s.daten.runde).length < 2; i++) antworte(T, naechste(T)!);
    expect(l.stand.karten.get(kartenId('ja:g-02', A))).toMatchObject({ s: vorher.s, bewertungen: vorher.bewertungen });
    const fragen = lerne(tag(1)).filter((a) => a.runde && a.eintrag.id === 'ja:g-02');
    expect(fragen.map((a) => a.runde!.nr)).toEqual([1, 2, 3]);
  });
  it('stellt eine Frage neu, die ohne Wertung blieb', () => {
    faellig('ja:g-02');
    const a = naechste(T)!;
    l.schreibe(T, 'antwort', antwortDaten('ja', a, { eingaben: ['x', 'x'], ergebnis: 'andere', dauerMs: 1 }));
    expect(faeden(inhalt, l.stand.tag(T).schritte).get(kartenId('ja:g-02', A))!.phase).toBe('runde');
    expect(lerne(T).filter((x) => x.runde).map((x) => x.runde!.nr)).toEqual([1, 2, 3]);
    expect(l.stand.karten.get(kartenId('ja:g-02', A))!.letzter).toBe(T);
  });
  it('rechnet eine Korrektur in die Runde ein', () => {
    faellig('ja:g-02');
    lerne(T, () => false);
    const nr1 = l.protokoll.find((e) => e.typ === 'antwort' && e.daten.runde?.nr === 1)!, nr2 = l.protokoll.find((e) => e.typ === 'antwort' && e.daten.runde?.nr === 2)!;
    for (const x of [nr1, nr2]) l.schreibe(T, 'korrektur', { zu: x.id, ergebnis: 'richtig' });
    l.stand = new Lernstand(inhalt, l.protokoll);
    const letzte = l.stand.tag(T).schritte.find((s) => s.typ === 'antwort' && s.daten.runde?.nr === 3)!;
    expect(letzte.typ === 'antwort' && letzte.daten.bewertung).toBe(2);
  });
  it('zählt alle drei Fragen in den Tagesplan', () => {
    faellig('ja:g-02');
    const n = heute(lage(T, { minuten: 60 })).aufgaben;
    antworte(T, naechste(T, { minuten: 60 })!);
    expect(heute(lage(T, { minuten: 60 })).aufgaben).toBe(n - 1);
    expect(heute(lage(T, { minuten: 60 })).je.karten.get(kartenId('ja:g-02', A))).toBe(2);
  });
});

describe('Formen üben', () => {
  it('nimmt Wörter aus der Tabelle, solange zu wenige sitzen, und wechselt die Gruppe', () => {
    faellig('ja:g-03');
    const fragen = lerne(T).filter((a) => a.runde), formen = fragen.filter((a) => a.form);
    expect(formen).toHaveLength(2);
    expect(new Set(formen.map((a) => a.form!.wort)).size).toBe(2);
    for (const a of formen) expect(['ja:w-61', 'ja:w-62', 'ja:w-63']).toContain(a.form!.wort);
    // Das geübte Wort behält seinen Stand
    expect([...l.stand.karten.keys()].filter((k) => k.startsWith('ja:w-'))).toEqual([]);
  });
  it('bringt eine falsche Gruppe zuerst wieder', () => {
    const form = modulFuer('ja')!.form!, e = inhalt.eintrag('ja:g-03')!, bisher = ['61', '62', '63', '61', '62'].map((nr) => ({ kontext: `ja:w-${nr}`, richtig: nr !== '61' }));
    for (let i = 0; i < 20; i++) expect(form(e, { inhalt, gekonnt: () => false, bisher }, Math.random)!.wort).toBe('ja:w-61');
    expect(form(e, { inhalt, gekonnt: () => false, bisher: bisher.map((b) => ({ ...b, richtig: true })) }, Math.random)!.wort).toBe('ja:w-63');
  });
  it('sagt bei höflichen Formen, welche gemeint ist', () => {
    expect(['masu', 'masen', 'mashita', 'masendeshita'].map((form) => vorgabeText({ id: 'x', art: 'grammatik', fachdaten: { formuebung: { wortart: 'verb', form, stil: 'höflich' } } }, inhalt))).toEqual(['höflich', 'höflich verneint', 'höflich, Vergangenheit', 'höflich verneint, Vergangenheit']);
  });
  it('nennt bei Adjektiven die lockere Form und sonst, was das Muster bedeutet', () => {
    const e = (titel: string, formuebung: object) => vorgabeText({ id: 'x', art: 'grammatik', titel, fachdaten: { formuebung } }, inhalt);
    expect(e('Adjektive', { wortart: 'adjektiv', form: 'nakatta', stil: 'verneint, Vergangenheit' })).toBe('locker verneint, Vergangenheit');
    expect(e('～ている: gerade dabei', { wortart: 'verb', form: 'te', anhang: 'います' })).toBe('höflich, gerade dabei');
    expect(e('～てもいい: dürfen', { wortart: 'verb', form: 'te', anhang: 'もいいですか' })).toBe('höflich fragen: dürfen');
  });
  it('fragt vor einem Nomen nach der Stellung und erklärt sie danach', () => {
    const p = mitGrammatik(), g = p.eintraege.find((e) => e.id === 'ja:g-02')!, w = p.eintraege.find((e) => e.id === 'ja:w-24')!;
    g.fachdaten = { ...g.fachdaten, formuebung: { wortart: 'adjektiv', form: 'vor_nomen', stil: 'vor dem Nomen' } };
    const bild = (beugung: string, phase: 'frage' | 'fertig') => {
      w.fachdaten = { ...w.fachdaten, beugung };
      const i = new Inhalt(p, modulFuer('ja'));
      return d.bild({ art: 'lernen', zweck: 'erste', eintrag: i.eintrag('ja:g-02')!, faehigkeit: A, typ: i.typ('FORM'), form: { wort: 'ja:w-24', loesungen: ['x'] } }, { lage: { ...lage(T), inhalt: i }, phase, hilfen: new Set(), unterschied: false });
    };
    expect(bild('i', 'frage')).toMatchObject({ label: 'Wie steht das Wort vor einem Nomen?', eingabe: { folgt: '＋ Nomen' }, vorgabe: { text: 'vor dem Nomen' } });
    expect(bild('i', 'frage').erlaeuterungen).toEqual([]);
    expect(bild('i', 'fertig').erlaeuterungen[0]!.text).toContain('unverändert');
    expect(bild('na', 'fertig').erlaeuterungen[0]!.text).toContain('brauchen な');
  });
  it('setzt die Lesung nur über die Kanji', () => {
    const z = (a: string, b?: string) => furigana(a, b).map((r) => r.text + (r.lesung ? `(${r.lesung})` : '')).join('');
    expect([z('飲んで', 'のんで'), z('お茶', 'おちゃ'), z('して', 'して'), z('食べられる', 'たべられる'), z('見')]).toEqual(['飲(の)んで', 'お茶(ちゃ)', 'して', '食(た)べられる', '見']);
  });
  it('wird ohne Tippen zum Aufdecken', () => {
    faellig('ja:g-03');
    expect(new Set(lerne(T, undefined, { schalter: { ohneTippen: true } }).filter((a) => a.runde).map((a) => a.typ.art))).toEqual(new Set(['aufdecken']));
  });
});

describe('Rund um die Grammatik', () => {
  it('übersteht im freien Üben ein Neuladen', () => {
    for (const g of ['02', '03']) { l.bewerte(tag(-9), `ja:g-${g}`, E, 4); l.bewerte(tag(-3), `ja:g-${g}`, A, 3); }
    const r = uebungsrunde(l.lage(T), { filter: { bereich: 'grammatik' }, mitHeute: true }, [inhalt.eintrag('ja:g-02')!, inhalt.eintrag('ja:g-03')!], 6, 'x');
    expect(r.length).toBeGreaterThan(3);
    for (const a of r) expect(entpacke(inhalt, JSON.parse(JSON.stringify(verpacke(a))))).toEqual(a);
  });
  it('bringt beim freien Üben eines Themas jeden Satz einmal, bevor Schluss ist', () => {
    faellig('ja:g-02');
    const fragen = uebungsrunde(lage(T), { filter: { bereich: 'grammatik' }, mitNeu: true }, [inhalt.eintrag('ja:g-02')!], 10, 'x');
    expect(fragen.length).toBeGreaterThan(3);
    const stoff = fragen.map((a) => `${a.faehigkeit}|${a.typ.id}|${a.form?.wort ?? a.kontext?.eintrag.id}`);
    expect(new Set(stoff).size).toBe(stoff.length);
  });
  it('steht in der Liste nach den Wörtern, nach Stufen geordnet', () => {
    const z = liste(inhalt, l.stand, T, {}).map((x) => x.e), i = z.findIndex((e) => e.art === 'grammatik');
    expect(z.slice(i).every((e) => e.art === 'grammatik')).toBe(true);
    expect(z.slice(i).map((e) => d.abschnitt!(e))).toEqual(['Stufe 1: Stufe 1', 'Stufe 1: Stufe 1', 'Stufe 1: Stufe 1', 'Stufe 2: Stufe 2', 'Stufe 2: Stufe 2', 'Stufe 2: Stufe 2']);
  });
  it('nimmt ihre Übungssätze nicht für Vokabeln', () => {
    expect(inhalt.kontexteVon('ja:w-02').filter((k) => k.art === 'uebung')).toEqual([]);
    expect(inhalt.kontexteVon('ja:g-02')).toHaveLength(3);
    expect(verstaendlich(inhalt, l.stand)[0]!.gesamt).toBe([...inhalt.eintraege.values()].filter((e) => e.art === 'satz' && !e.entfallen).length);
  });
  it('lässt sich nach Muster und Bedeutung suchen', () => {
    const t = (text: string) => liste(inhalt, l.stand, T, { text, art: 'grammatik' }).map((x) => x.e.id);
    expect([t('te-form'), t('wa'), t('verneinen')]).toEqual([['ja:g-03'], expect.arrayContaining([]), ['ja:g-02']]);
  });
  it.each([
    ['ja:g-02', (e: Eintrag) => { e.fachdaten!.kurzantwort = 'nur Text'; }, 'kurzantwort'],
    ['ja:g-02', (e: Eintrag) => { e.fachdaten!.beispiele = [{ text: 'x' }]; }, 'beispiele'],
    ['ja:g-03', (e: Eintrag) => { e.fachdaten!.formuebung = { wortart: 'verb' }; }, 'formuebung'],
    ['ja:g-03', (e: Eintrag) => { e.fachdaten!.formuebung = { wortart: 'verb', form: 'te', ausser: ['ja:w-99'] }; }, 'ausser'],
    ['ja:u-20', (e: Eintrag) => { e.fachdaten!.falscheLuecken = ['a']; }, 'falscheLuecken'],
    ['ja:u-20', (e: Eintrag) => { e.fachdaten!.falscheLuecken = ['a', 'b', '食べません']; }, 'richtige Antwort'],
    ['ja:u-20', (e: Eintrag) => { e.teile!.find((t) => t.haupt)!.fachdaten!.wort = 'ja:w-99'; }, 'wort'],
    ['ja:u-20', (e: Eintrag) => { e.fachdaten!.vorgabe = { grundform: '食べる' }; }, 'vorgabe'],
  ])('lehnt beim Einspielen Unbrauchbares ab: %s %#', (id, stoere, wort) => {
    const p = mitGrammatik();
    stoere(p.eintraege.find((e) => e.id === id)!);
    expect(pruefePaket(p, undefined, modulFuer('ja')).filter((x) => x.startsWith(id) && x.includes(wort)).length).toBeGreaterThan(0);
  });
  it('gehört ganz zum Bereich Grammatik und besteht die Prüfung beim Einspielen', () => {
    lerne(T);
    for (const s of l.stand.tag(T).schritte) expect(bereichDes(inhalt, s)).toBe('grammatik');
    expect(pruefePaket(mitGrammatik(), undefined, modulFuer('ja')).filter((f) => /g-|u-|grammatik/.test(f))).toEqual([]);
  });
});
