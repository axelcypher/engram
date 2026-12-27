import { describe, expect, it } from 'vitest';
import { Inhalt } from '../src/core/inhalt.ts';
import { anteil, aufgabentypen, bestand, lernzeit, oftFalsch, rat, schluessel, schwierige, trefferquote, verstaendlich, verwechslungen, vorschau, zusammen } from '../src/core/statistik.ts';
import { zustand } from '../src/core/graph.ts';
import { faellige } from '../src/core/sitzung.ts';
import { tagPlus } from '../src/core/tag.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01', inhalt = new Inhalt(japanisch(), modulFuer('ja'));
const setze = (l: Lerner, tag: string, id: string, feld: string, wert: unknown) => l.schreibe(tag, 'setze', { bereich: 'eintrag', id, feld, wert });

describe('Vorschau', () => {
  it('trennt den Rückstand von heute und zählt nichts Ausgesetztes', () => {
    const l = new Lerner(inhalt);
    for (const id of ['ja:w-01', 'ja:w-02', 'ja:w-03']) l.bewerte(T, id, 'verstehen', 3);
    const am = l.stand.karten.get('ja:w-01|verstehen')!.faellig;
    expect(vorschau(l.lage(am)).tage[0]).toEqual({ tag: am, anzahl: 3 });
    expect(vorschau(l.lage(am)).rueckstand).toBe(0);
    const spaeter = l.lage(tagPlus(am, 1));
    expect(vorschau(spaeter).rueckstand).toBe(3);
    expect(vorschau(spaeter).rueckstand).toBe(faellige(spaeter).length);
    expect(vorschau(spaeter).minuten).toBeGreaterThan(0);
    setze(l, am, 'ja:w-01', 'ausgesetzt', true);
    // Verschobenes kommt morgen, eine befristete Pause zählt ab ihrem Ende
    setze(l, am, 'ja:w-02', 'verschoben', am);
    const v = vorschau(l.lage(am));
    expect([v.rueckstand, v.tage[0]!.anzahl, v.tage[1]!.anzahl]).toEqual([0, 1, 1]);
    expect(v.tage).toHaveLength(14);
  });
  it('zählt einen befristet ausgesetzten Eintrag erst danach', () => {
    const l = new Lerner(inhalt);
    l.bewerte(T, 'ja:w-01', 'verstehen', 3);
    const am = l.stand.karten.get('ja:w-01|verstehen')!.faellig;
    setze(l, T, 'ja:w-01', 'ausgesetzt', am);
    expect(vorschau(l.lage(T)).tage.find((t) => t.tag === am)!.anzahl).toBe(1);
    setze(l, T, 'ja:w-01', 'ausgesetzt', tagPlus(T, 30));
    expect(vorschau(l.lage(T)).tage.reduce((n, t) => n + t.anzahl, 0)).toBe(0);
    const ende = tagPlus(am, 2);
    setze(l, T, 'ja:w-01', 'ausgesetzt', ende);
    expect(vorschau(l.lage(T)).tage.filter((t) => t.anzahl).map((t) => t.tag)).toEqual([ende]);
  });
});

describe('Bestand', () => {
  it('ist leer, bevor etwas gelernt ist', () => {
    expect(bestand(new Lerner(inhalt).lage(T))).toMatchObject({ verlauf: [], tempo: 0 });
  });
  it('endet bei den Zahlen von heute und sagt voraus, wann alles eingeführt ist', () => {
    const l = new Lerner(inhalt);
    for (let i = 0; i < 40; i++) l.lerne(tagPlus(T, i));
    const heute = tagPlus(T, 39), b = bestand(l.lage(heute)), letzter = b.verlauf.at(-1)!;
    expect(b.verlauf[0]!.tag).toBe(T);
    expect(b.verlauf).toHaveLength(40);
    expect(letzter).toMatchObject({ tag: heute, eingefuehrt: l.stand.eingefuehrt.size, gekonnt: l.stand.gekonnt.size });
    expect(letzter.gefestigt).toBe(inhalt.reihe.filter((e) => zustand(inhalt, l.stand, e, heute) === 'gefestigt').length);
    expect(letzter.gefestigt).toBeGreaterThan(0);
    expect(b.verlauf.every((x) => x.eingefuehrt >= x.gekonnt && x.gekonnt >= x.gefestigt)).toBe(true);
    const anfang = new Lerner(inhalt);
    for (const [i, id] of ['ja:w-01', 'ja:w-02', 'ja:w-03', 'ja:w-04'].entries()) anfang.schreibe(tagPlus(T, i >> 1), 'einfuehrung', { fach: 'ja', eintrag: id, wahl: 'weiter', dauerMs: 0 });
    const x = bestand(anfang.lage(tagPlus(T, 1)));
    expect([x.tempo, x.tage, x.durch]).toEqual([2, 2, tagPlus(T, 1 + Math.ceil((inhalt.reihe.length - 4) / 2))]);
  });
  it('nimmt Gefestigtes nach einem Fehler wieder heraus', () => {
    const l = new Lerner(inhalt);
    let tag = T;
    while ((l.stand.karten.get('ja:w-01|verstehen')?.s ?? 0) < 21) { l.bewerte(tag, 'ja:w-01', 'verstehen', 3); tag = l.stand.karten.get('ja:w-01|verstehen')!.faellig; }
    expect(bestand(l.lage(tag)).verlauf.at(-1)!.gefestigt).toBe(1);
    l.bewerte(tag, 'ja:w-01', 'verstehen', 1);
    expect(bestand(l.lage(tag)).verlauf.at(-1)!).toMatchObject({ gefestigt: 0, gekonnt: 1 });
    expect(bestand(l.lage(tag)).verlauf.at(-2)!.gefestigt).toBe(1);
  });
});

describe('Trefferquote', () => {
  it('zählt nur die erste Antwort fälliger Wiederholungen der letzten 30 Tage', () => {
    const l = new Lerner(inhalt), q = (tag: string) => trefferquote(l.lage(tag)).get('verstehen')!;
    l.bewerte(T, 'ja:w-01', 'verstehen', 1);
    expect(q(T).gesamt).toBe(0);
    const t2 = tagPlus(T, 2);
    l.bewerte(t2, 'ja:w-01', 'verstehen', 1);
    l.bewerte(t2, 'ja:w-01', 'verstehen', 3);
    l.bewerte(tagPlus(T, 4), 'ja:w-01', 'verstehen', 2);
    expect(q(tagPlus(T, 4))).toEqual({ richtig: 1, gesamt: 2 });
    expect(q(tagPlus(T, 33)).gesamt).toBe(1);
    expect(anteil({ richtig: 0, gesamt: 0 })).toBe(0);
  });
  it('gibt höchstens einen Rat und schweigt, wenn er nichts ändern würde', () => {
    const l = new Lerner(inhalt), lage = l.lage(T), v = { rueckstand: 0, tage: [], minuten: 2 }, ziel = { ziel: 20 };
    const q = (richtig: number, gesamt = 100) => new Map([['verstehen', { richtig, gesamt }]]), zeiten = (n: number, m = 5) => new Map(Array.from({ length: n }, (_, i): [string, number] => [tagPlus(T, -1 - i), m]));
    expect(rat(lage, ziel, v, q(49, 49), zeiten(10))).toBeUndefined();
    expect(rat(lage, ziel, v, q(90), zeiten(10))).toEqual({ was: 'mehr', schwach: [] });
    // Wer die Zeit schon ausschöpft, erst kurz lernt oder Rückstand hat, bekommt keinen Rat zu mehr
    expect(rat(lage, ziel, v, q(90), zeiten(10, 18))).toBeUndefined();
    expect(rat(lage, ziel, v, q(90), zeiten(3))).toBeUndefined();
    expect(rat(lage, ziel, { ...v, rueckstand: 1 }, q(90), zeiten(10))).toBeUndefined();
    expect(rat(lage, ziel, { ...v, minuten: 18 }, q(95), zeiten(10))).toEqual({ was: 'weniger', schwach: [] });
    // Eine schwache Fähigkeit fällt auch auf, wenn die anderen gut sind
    expect(rat(lage, ziel, v, new Map([...q(95), ['abrufen', { richtig: 30, gesamt: 60 }]]), zeiten(10))).toEqual({ was: 'weniger', schwach: ['abrufen'] });
    expect(rat(lage, { ziel: 20, pausiert: true }, v, q(50), zeiten(10))).toBeUndefined();
    // Weniger als nichts gibt es nicht
    for (const feld of ['neueEintraege', 'neueFaehigkeiten']) l.schreibe(T, 'setze', { bereich: 'fach', id: 'ja', feld, wert: 0 });
    expect(rat(l.lage(T), ziel, v, q(50), zeiten(10))).toBeUndefined();
    for (const e of inhalt.reihe) l.bewerte(T, e.id, inhalt.leitend(e)!, 3);
    expect(rat(l.lage(T), ziel, v, q(50), zeiten(10))).toBeUndefined();
    expect(zusammen([{ richtig: 1, gesamt: 2 }, { richtig: 3, gesamt: 4 }])).toEqual({ richtig: 4, gesamt: 6 });
  });
});

describe('Genauer', () => {
  it('behält schwierige Einträge 30 Tage, auch wenn eine Antwort stimmt', () => {
    const l = new Lerner(inhalt);
    let tag = T;
    l.bewerte(tag, 'ja:w-01', 'verstehen', 3);
    for (let i = 0; i < 6; i++) l.bewerte((tag = tagPlus(tag, 3)), 'ja:w-01', 'verstehen', 1);
    expect(schwierige(l.lage(tag)).map((x) => [x.eintrag.id, x.fehler, x.faehigkeiten])).toEqual([['ja:w-01', 6, ['verstehen']]]);
    l.bewerte((tag = tagPlus(tag, 1)), 'ja:w-01', 'verstehen', 3);
    expect(schwierige(l.lage(tag)).map((x) => x.zuletztRichtig)).toEqual([true]);
    expect(schwierige(l.lage(tagPlus(tag, 29)))).toEqual([]);
  });
  it('zeigt Paare in Übung', () => {
    const l = new Lerner(inhalt);
    l.schreibe(T, 'verwechslung', { fach: 'ja', a: 'ja:w-02', b: 'ja:w-01' });
    // Erst wenn eines von beiden eingeführt ist, wird geübt
    expect(verwechslungen(l.lage(T)).aktiv).toEqual([]);
    l.bewerte(T, 'ja:w-01', 'verstehen', 3);
    expect(verwechslungen(l.lage(T)).aktiv.map((p) => p.schluessel)).toEqual(['ja:w-01~ja:w-02']);
    expect(verwechslungen(l.lage(T)).geschafft).toEqual([]);
  });
  it('misst Aufgabentypen an der ersten Antwort des Tages', () => {
    const l = new Lerner(inhalt);
    l.bewerte(T, 'ja:w-01', 'verstehen', 1);
    l.bewerte(T, 'ja:w-01', 'verstehen', 3);
    l.schreibe(T, 'antwort', l.daten({ eintrag: 'ja:w-02', faehigkeit: 'verstehen', typ: 'MC-HOER', grundart: 'auswahl', dauerMs: 4000 }));
    const t = new Map(aufgabentypen(l.lage(T)).map((x) => [x.typ, x]));
    expect(t.get('TIPP-DE')).toMatchObject({ richtig: 0, gesamt: 1, sekunden: 8 });
    expect(t.get('MC-HOER')).toMatchObject({ richtig: 1, gesamt: 1, sekunden: 4 });
    expect(aufgabentypen(l.lage(tagPlus(T, 30)))).toEqual([]);
    expect(oftFalsch(l.lage(T), 'TIPP-DE')).toEqual([]);
    l.bewerte(T, 'ja:w-01', 'verstehen', 1);
    expect(oftFalsch(l.lage(T), 'TIPP-DE')).toEqual([{ id: 'ja:w-01', fehler: 2 }]);
  });
  it('zählt die Lernzeit je Lerntag', () => {
    const l = new Lerner(inhalt);
    l.bewerte(T, 'ja:w-01', 'verstehen', 3);
    l.schreibe(T, 'antwort', l.daten({ eintrag: 'ja:w-02', faehigkeit: 'verstehen', dauerMs: 600_000 }));
    l.schreibe(tagPlus(T, 1), 'mehr', { fach: 'ja' });
    expect([...lernzeit(l.stand)]).toEqual([[T, 68 / 60]]);
  });
  it('zählt verständliche Beispiele', () => {
    const l = new Lerner(inhalt), [alle] = verstaendlich(inhalt, l.stand), saetze = [...inhalt.eintraege.values()].filter((e) => inhalt.rolle(e.id) === 'kontext' && !e.entfallen);
    expect(alle!.gesamt).toBe(saetze.length);
    expect(alle!.fast).toBeGreaterThanOrEqual(alle!.ganz);
    // Wer einen Schlüssel lernt, versteht genau so viele Beispiele mehr
    const [erster] = schluessel(inhalt, l.stand);
    if (erster) {
      const k = new Lerner(inhalt);
      k.bewerte(T, erster.id, inhalt.leitend(inhalt.eintrag(erster.id)!), 4);
      expect(verstaendlich(inhalt, k.stand)[0]!.ganz).toBe(alle!.ganz + erster.beispiele);
    }
    expect(erster).toBeDefined();
    for (const e of inhalt.reihe) l.bewerte(T, e.id, inhalt.leitend(e), 4);
    const danach = verstaendlich(inhalt, l.stand);
    expect(danach[0]!.ganz).toBeGreaterThan(alle!.ganz);
    expect(danach.slice(1).every((x) => x.gruppe && x.ganz <= x.fast && x.fast <= x.gesamt)).toBe(true);
  });
});
