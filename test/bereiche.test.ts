import { beforeEach, describe, expect, it } from 'vitest';
import { bereichDes, bereichsfeld, sicht } from '../src/core/bereiche.ts';
import { zustand } from '../src/core/graph.ts';
import { pruefePaket } from '../src/core/importpruefung.ts';
import { Inhalt } from '../src/core/inhalt.ts';
import { kartenId, Lernstand } from '../src/core/lernstand.ts';
import { type Aufgabe, faellige, type Lage, mehrNeues, mengen, naechsteAufgabe, paarbar, plane, wartende } from '../src/core/sitzung.ts';
import { bestand } from '../src/core/statistik.ts';
import { tagPlus } from '../src/core/tag.ts';
import { heute, teileBereiche } from '../src/core/tagesziel.ts';
import type { BereichDeklaration, Paket } from '../src/core/types.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01', tag = (n: number) => tagPlus(T, n), W = 'ja:w-01', V = 'verstehen', K = 'kanji_lesen';
const BEREICHE: BereichDeklaration[] = [
  { id: 'vokabeln', name: 'Vokabeln', haupt: true, umfasst: [{ art: 'wort', faehigkeiten: [V, 'abrufen'] }] },
  { id: 'kanji', name: 'Kanji', umfasst: [{ art: 'wort', faehigkeiten: [K] }], minuten: 4, neueEintraege: 0, neueFaehigkeiten: 4, langeWarteliste: { ab: 40, neueFaehigkeiten: 6 } },
  { id: 'phrasen', name: 'Phrasen', umfasst: [{ art: 'phrase', faehigkeiten: [V, 'abrufen'] }], minuten: 2, neueEintraege: 1, neueFaehigkeiten: 1 },
];
const paket = (bereiche: unknown = BEREICHE): Paket => { const p = japanisch(); p.manifest.fach.bereiche = bereiche as BereichDeklaration[]; return p; };
const mit = new Inhalt(paket(), modulFuer('ja')), ohne = new Inhalt(japanisch(), modulFuer('ja'));

let l: Lerner;
beforeEach(() => { l = new Lerner(mit); });
const lage = (id: string, am: string, mehr: Partial<Lage> = {}) => sicht(l.lage(am, mehr), id);
const paar = (a: Aufgabe) => (a.art === 'lernen' ? mit.bereichVon(a.eintrag, a.faehigkeit) : mit.bereichVon(mit.eintrag(a.paar.a)!, V));
/** Lernt nur in einem Bereich, bis dort nichts mehr ansteht. */
function lerne(id: string, am: string, mehr: Partial<Lage> = {}): Aufgabe[] {
  const aus: Aufgabe[] = [];
  for (let i = 0; i < 400; i++) { const a = naechsteAufgabe(lage(id, am, mehr)); if (!a) return aus; aus.push(a); l.antworte(am, a, true); }
  throw new Error('Die Sitzung endet nicht.');
}

describe('Lernbereiche', () => {
  it('stellt in einer Sitzung nie eine Aufgabe eines anderen Bereichs und lässt dessen Termine stehen', () => {
    for (let i = 0; i < 25; i++) {
      for (const b of i % 2 ? ['kanji', 'vokabeln', 'phrasen'] : ['phrasen', 'vokabeln', 'kanji']) {
        const vorher = BEREICHE.filter((x) => x.id !== b).map((x) => faellige(lage(x.id, tag(i))).map((k) => [k.eintrag, k.faehigkeit, k.faellig]));
        for (const a of lerne(b, tag(i))) expect(paar(a)).toBe(b);
        expect(BEREICHE.filter((x) => x.id !== b).map((x) => faellige(lage(x.id, tag(i))).map((k) => [k.eintrag, k.faehigkeit, k.faellig]))).toEqual(vorher);
      }
    }
    expect(new Set([...l.stand.karten.values()].map((k) => mit.bereichVon(mit.eintrag(k.eintrag)!, k.faehigkeit)))).toEqual(new Set(['vokabeln', 'kanji', 'phrasen']));
  });
  it('öffnet das Lesen eines gekonnten Worts nur im Bereich Kanji', () => {
    expect(wartende(lage('kanji', T))).toEqual([]);
    expect(naechsteAufgabe(lage('kanji', T))).toBeNull();
    l.bewerte(tag(-1), W, V, 4);
    expect(wartende(lage('kanji', T)).map((x) => x.faehigkeit)).toEqual([K]);
    expect(wartende(lage('vokabeln', T)).map((x) => x.faehigkeit)).toEqual(['abrufen']);
    expect(naechsteAufgabe(lage('kanji', T))).toMatchObject({ faehigkeit: K, eintrag: { id: W } });
  });
  it('zählt neue Fähigkeiten je Bereich und führt in Kanji nichts ein', () => {
    for (const e of mit.reihe.filter((x) => x.art === 'wort' && mit.faehigkeiten(x).some((f) => f.id === K)).slice(0, 8)) l.bewerte(tag(-1), e.id, V, 4);
    expect(plane(lage('kanji', T, { minuten: 60 })).neu).toEqual([]);
    const neu = new Set(lerne('kanji', T, { minuten: 60 }).map((a) => a.art === 'lernen' && a.eintrag.id));
    expect(neu.size).toBe(4);
    expect(plane(lage('vokabeln', T, { minuten: 60 })).mischung).toMatchObject({ eintraege: 0, faehigkeiten: 0 });
  });
  it('gibt mit „mehr lernen“ nur dem eigenen Bereich dazu, ohne Angabe dem Hauptbereich', () => {
    for (const e of mit.reihe.filter((x) => mit.faehigkeiten(x).some((f) => f.id === K)).slice(0, 8)) l.bewerte(tag(-1), e.id, V, 4);
    const menge = (id: string) => mengen(lage(id, T), wartende(lage(id, T)).length);
    expect([menge('vokabeln'), menge('kanji'), menge('phrasen')]).toEqual([{ eintraege: 6, faehigkeiten: 6 }, { eintraege: 0, faehigkeiten: 4 }, { eintraege: 1, faehigkeiten: 1 }]);
    l.schreibe(T, 'mehr', { fach: 'ja', bereich: 'kanji' });
    l.schreibe(T, 'mehr', { fach: 'ja' });
    expect([menge('vokabeln'), menge('kanji'), menge('phrasen')]).toEqual([{ eintraege: 9, faehigkeiten: 6 }, { eintraege: 0, faehigkeiten: 7 }, { eintraege: 1, faehigkeiten: 1 }]);
  });
  it('misst Zeit und „mehr lernen“ an den eigenen Schritten', () => {
    lerne('vokabeln', T);
    expect(lage('phrasen', T).stand.tag(T).schritte).toEqual([]);
    expect(plane(lage('phrasen', T, { minuten: 2 })).neu).toHaveLength(1);
    l.schreibe(T, 'mehr', { fach: 'ja', bereich: 'phrasen' });
    expect(lage('phrasen', T).stand.tag(T)).toMatchObject({ mehr: 1, mehrNach: [0] });
    expect(lage('vokabeln', T).stand.tag(T)).toMatchObject({ mehr: 0, mehrNach: [] });
  });
  it('ändert keinen Termin und kein S, wenn ein Kartensatz Bereiche einführt', () => {
    const x = new Lerner(ohne);
    for (let i = 0; i < 12; i++) x.lerne(tag(i));
    const neu = new Lernstand(mit, x.protokoll);
    expect([...neu.karten]).toEqual([...x.stand.karten]);
    expect([...neu.gekonnt]).toEqual([...x.stand.gekonnt]);
    const je = x.protokoll.flatMap((e) => (e.typ === 'antwort' || e.typ === 'einfuehrung' || e.typ === 'paarschau' ? [bereichDes(mit, e)] : []));
    expect(je.every((b) => BEREICHE.some((y) => y.id === b))).toBe(true);
  });
  it('hält eigene Einstellungen je Bereich auseinander', () => {
    const setze = (feld: string, wert: number) => l.schreibe(T, 'setze', { bereich: 'fach', id: 'ja', feld, wert });
    setze('neueEintraege', 2);
    setze(bereichsfeld(BEREICHE[2]!, 'neueEintraege'), 5);
    expect(['vokabeln', 'kanji', 'phrasen'].map((b) => mengen(lage(b, T), 0).eintraege)).toEqual([2, 0, 5]);
  });
  it('übt Verwechslungen nur innerhalb eines Bereichs', () => {
    const wort = mit.eintrag(W)!, phrase = mit.reihe.find((e) => e.art === 'phrase')!;
    expect(paarbar(mit, wort, phrase)).toBe(false);
    expect(paarbar(mit, wort, mit.eintrag('ja:w-02')!)).toBe(true);
    l.bewerte(tag(-1), W, V, 4);
    l.schreibe(tag(-1), 'verwechslung', { fach: 'ja', a: W, b: 'ja:w-02' });
    expect(['vokabeln', 'kanji', 'phrasen'].map((b) => plane(lage(b, T)).paare.length)).toEqual([1, 0, 0]);
  });
  it('zeigt im Bereich Kanji den Lernstand des Lesens, nicht den des Worts', () => {
    l.bewerte(tag(-20), W, V, 4);
    const k = () => lage('kanji', T), z = () => zustand(k().inhalt, k().stand, mit.eintrag(W)!, T);
    expect(z()).toBe('neu');
    l.bewerte(tag(-10), W, K, 3);
    expect(z()).toBe('arbeit');
    l.bewerte(tag(-7), W, K, 3);
    expect(z()).toBe('gekonnt');
    expect(bestand(k()).verlauf.at(-1)).toMatchObject({ eingefuehrt: 1, gekonnt: 1 });
    expect(bestand(k()).gesamt).toBe(k().inhalt.reihe.length);
    expect(l.stand.karten.has(kartenId(W, K))).toBe(true);
  });
  it('nimmt eine Antwort auch dann mit, wenn die Sicht schon einmal gelesen war', () => {
    const v = lage('vokabeln', T), vorher = heute(v).aufgaben;
    l.antworte(T, naechsteAufgabe(v)!, true);
    expect(v.stand.tag(T).schritte).toHaveLength(1);
    expect(heute(v).aufgaben).toBeLessThan(vorher);
  });
});

describe('Zeit der Lernbereiche', () => {
  const b = (geschaetzt: number, x: object = {}) => [{ bereich: 'v', haupt: true, ziel: 0, geschaetzt: 0 }, ...[4, 4, 2].map((ziel, i) => ({ bereich: `n${i}`, ziel, geschaetzt })) , ].map((y) => ({ ...y, ...(y.bereich === 'n0' ? x : {}) }));
  const m = (t: Map<string, { minuten: number }>) => Object.fromEntries([...t].map(([k, v]) => [k, Number(v.minuten.toFixed(2))]));
  it('gibt dem Hauptbereich den Rest und kürzt die kleinen anteilig', () => {
    expect(m(teileBereiche(20, 100, b(9)))).toEqual({ n0: 4, n1: 4, n2: 2, v: 10 });
    expect(m(teileBereiche(14, 70, b(9)))).toEqual({ n0: 2.8, n1: 2.8, n2: 1.4, v: 7 });
    expect(m(teileBereiche(14, 70, b(1)))).toEqual({ n0: 4, n1: 4, n2: 2, v: 11 });
  });
  it('lässt Fälliges nicht liegen, nur weil die Schätzung klein war', () => {
    l.bewerte(tag(-9), W, V, 4);
    l.bewerte(tag(-8), W, K, 3);
    const { minuten, fragen } = teileBereiche(20, 100, b(0.05)).get('n0')!;
    expect(naechsteAufgabe(lage('kanji', T, { minuten, fragen }))).toMatchObject({ faehigkeit: K });
  });
  it('führt in einem Bereich mit nur einer Art so viel ein wie eingestellt und bietet „mehr lernen“ nur an, wenn etwas kommt', () => {
    const alle = mit.reihe.filter((e) => e.art === 'phrase').length;
    l.schreibe(T, 'setze', { bereich: 'fach', id: 'ja', feld: 'phrasen.neueEintraege', wert: 50 });
    expect(plane(lage('phrasen', T)).neu).toHaveLength(alle);
    expect(mehrNeues(lage('phrasen', T))).toBe(true);
    lerne('phrasen', T, { minuten: 60 });
    expect(mehrNeues(lage('phrasen', T))).toBe(false);
  });
  it('lässt pausierte aus und teilt die Fragen wie die Zeit', () => {
    expect(m(teileBereiche(20, 100, b(9, { pausiert: true })))).toEqual({ n1: 4, n2: 2, v: 14 });
    expect(teileBereiche(20, 100, b(9)).get('n0')!.fragen).toBe(20);
    expect(teileBereiche(0, 0, b(9)).get('v')).toEqual({ minuten: 0, fragen: 0 });
  });
});

describe('Prüfung der Lernbereiche', () => {
  const fehler = (x: unknown) => pruefePaket(paket(x)).filter((f) => f.startsWith('Lernbereiche'));
  it('nimmt vollständige an und nichts anderes', () => {
    expect(fehler(BEREICHE)).toEqual([]);
    expect(fehler([])).toEqual([]);
    expect(fehler({})).toHaveLength(1);
    expect(fehler([null])).not.toEqual([]);
    expect(fehler(BEREICHE.slice(0, 2)).join()).toContain('phrase/verstehen steht in keinem Bereich');
    expect(fehler([...BEREICHE, { ...BEREICHE[2]!, id: 'x' }]).join()).toContain('mehrmals');
    expect(fehler(BEREICHE.map((b) => ({ ...b, haupt: true }))).join()).toContain('Genau einer');
    expect(fehler(BEREICHE.map((b, i) => (i ? { ...b, umfasst: [...b.umfasst, { art: 'wort', faehigkeiten: ['fliegen'] }] } : b))).join()).toContain('wort/fliegen');
    expect(fehler(BEREICHE.map((b, i) => (i ? { ...b, minuten: 'viel' } : b))).join()).toContain('„minuten“');
    expect(fehler(BEREICHE.map((b, i) => (i ? { ...b, id: 'mit.punkt' } : b)))).not.toEqual([]);
  });
});
