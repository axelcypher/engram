import { describe, expect, it } from 'vitest';
import { antwortDaten } from '../src/core/antwort.ts';
import { Inhalt } from '../src/core/inhalt.ts';
import { naechsteAufgabe } from '../src/core/sitzung.ts';
import { tagPlus } from '../src/core/tag.ts';
import { plane } from '../src/core/sitzung.ts';
import { entpacke, nochmal, uebungsart, uebungsarten, uebungsrunde, uebungsstoff, type Uebungswahl, verpacke } from '../src/core/ueben.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01', M = tagPlus(T, 1), inhalt = new Inhalt(japanisch(), modulFuer('ja'));
/** Drei Wörter gestern eingeführt und beantwortet, eines davon heute fällig. */
const lerner = () => {
  const l = new Lerner(inhalt);
  for (const id of ['ja:w-01', 'ja:w-02', 'ja:w-03']) l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: id, wahl: 'weiter', dauerMs: 0 });
  l.bewerte(T, 'ja:w-01', 'verstehen', 4);
  l.bewerte(T, 'ja:w-02', 'verstehen', 4);
  l.bewerte(T, 'ja:w-03', 'verstehen', 1);
  return l;
};
const alles: Uebungswahl = { filter: {} };
const runde = (l: Lerner, w: Uebungswahl, n = 20, saat = 'a') => uebungsrunde(l.lage(M), w, uebungsstoff(l.lage(M), w).eintraege, n, saat);

describe('Freies Üben', () => {
  it('lässt weg, was heute noch dran oder neu ist, und nimmt es auf Wunsch dazu', () => {
    const l = lerner(), s = uebungsstoff(l.lage(M), alles);
    expect(s.eintraege.map((e) => e.id)).toEqual(['ja:w-01', 'ja:w-02']);
    // Neu ist auch, wovon noch eine Richtung fehlt
    expect([s.basis, s.heute, s.neu]).toEqual([2, 1, inhalt.reihe.length]);
    expect(uebungsstoff(l.lage(M), { ...alles, mitHeute: true }).eintraege).toHaveLength(3);
    expect(uebungsstoff(l.lage(M), { ...alles, mitHeute: true, mitNeu: true }).eintraege).toHaveLength(inhalt.reihe.length);
  });
  it('lässt Ausgesetztes weg, außer es ist danach gefragt', () => {
    const l = lerner();
    l.schreibe(M, 'setze', { bereich: 'eintrag', id: 'ja:w-01', feld: 'ausgesetzt', wert: true });
    expect(uebungsstoff(l.lage(M), alles).eintraege.map((e) => e.id)).toEqual(['ja:w-02']);
    expect(runde(l, { filter: { zustand: 'ausgesetzt' } }).every((a) => a.eintrag.id === 'ja:w-01')).toBe(true);
    expect(runde(l, { filter: { zustand: 'ausgesetzt' } }).length).toBeGreaterThan(0);
  });
  it('ändert nichts am Lernplan, auch nicht nach vielen falschen Antworten', () => {
    const l = lerner(), w = { ...alles, mitHeute: true, mitNeu: true };
    const bild = () => JSON.stringify([[...l.stand.karten], [...l.stand.eingefuehrt], [...l.stand.gekonnt], [...l.stand.paare], [...l.stand.kontexte], [...l.stand.tage], [...l.stand.dauern], naechsteAufgabe(l.lage(M))]);
    const vorher = bild(), aufgaben = runde(l, w, 40);
    expect(aufgaben.length).toBeGreaterThan(20);
    for (const a of aufgaben) {
      const d = antwortDaten('ja', a, { eingaben: ['x'], ergebnis: 'falsch', bewertung: 1, anderer: 'ja:w-02', dauerMs: 6000 });
      expect([d.modus, d.bewertung, d.verwechselt]).toEqual(['frei', undefined, undefined]);
      l.schreibe(M, 'antwort', d);
    }
    expect(bild()).toBe(vorher);
    expect(l.stand.freiMs.get(M)).toBe(aufgaben.length * 6000);
    l.rechneNeu();
    expect(bild()).toBe(vorher);
    const letzte = l.protokoll.at(-1)!;
    l.schreibe(M, 'rueckgaengig', { zu: letzte.id });
    l.rechneNeu();
    expect(l.stand.freiMs.get(M)).toBe((aufgaben.length - 1) * 6000);
  });
  it('hält sich an die gewählten Aufgabentypen', () => {
    const l = lerner(), w: Uebungswahl = { filter: {}, mitHeute: true, mitNeu: true };
    for (const { faehigkeit, typen } of uebungsarten(inhalt)) for (const t of typen) {
      const aus = runde(l, { ...w, typen: new Set([uebungsart(faehigkeit, t)]) }, 40);
      for (const a of aus) {
        expect(a.faehigkeit).toBe(faehigkeit);
        // MC-LES-WORT steht nie zur Wahl, sondern vertritt die Auswahl im Satz
        expect([t, ...(t === 'MC-LES' ? ['MC-LES-WORT'] : [])]).toContain(a.typ.id);
      }
    }
    expect(runde(l, { ...w, typen: new Set() })).toEqual([]);
    const ohne = uebungsrunde(l.lage(M, { schalter: { ohneTippen: true } }), alles, uebungsstoff(l.lage(M), alles).eintraege, 40, 'a');
    expect(ohne.length).toBeGreaterThan(0);
    expect(ohne.every((a) => a.typ.art !== 'tippen' && a.typ.art !== 'luecke')).toBe(true);
  });
  it('öffnet keine Richtung, die noch nicht dran war', () => {
    const l = new Lerner(inhalt);
    for (const [id, note] of [['ja:w-01', 3], ['ja:w-02', 4]] as const) { l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: id, wahl: 'weiter', dauerMs: 0 }); l.bewerte(T, id, 'verstehen', note); }
    expect([...l.stand.gekonnt.keys()]).toEqual(['ja:w-02']);
    // w-02 ist gekonnt, seine neuen Richtungen sind heute im Plan und dürfen nicht vorweg drankommen
    expect(plane(l.lage(M)).neueFaehigkeiten.map((x) => x.eintrag.id)).toContain('ja:w-02');
    expect(new Set(runde(l, alles, 40).map((a) => a.faehigkeit))).toEqual(new Set(['verstehen']));
    expect(new Set(runde(l, { ...alles, mitNeu: true }, 40).map((a) => a.faehigkeit)).size).toBeGreaterThan(1);
  });
  it('fragt erst alle einmal, nie zweimal dasselbe, und ist bei gleicher Saat gleich', () => {
    const l = lerner(), w = { ...alles, mitHeute: true }, aus = runde(l, w, 40);
    expect(new Set(aus.slice(0, 3).map((a) => a.eintrag.id)).size).toBe(3);
    expect(new Set(aus.map((a) => `${a.eintrag.id}|${a.faehigkeit}|${a.typ.id}`)).size).toBe(aus.length);
    expect(runde(l, w, 40)).toEqual(aus);
    expect(runde(l, w, 2)).toHaveLength(2);
    expect(Math.max(...['ja:w-01', 'ja:w-02', 'ja:w-03'].map((id) => aus.filter((a) => a.eintrag.id === id).length))).toBeLessThanOrEqual(3);
    const noch = nochmal(l.lage(M), aus, 'b'), k = (x: typeof aus) => x.map((a) => `${a.eintrag.id}|${a.faehigkeit}|${a.typ.id}`).sort();
    expect(k(noch)).toEqual(k(aus));
    expect(noch.every((a) => a.zweck === 'frei')).toBe(true);
  });
  it('lässt sich ablegen und wiederherstellen, auch nach einem neuen Kartensatz', () => {
    const l = lerner(), aus = uebungsarten(inhalt).flatMap((x) => x.typen.flatMap((t) => runde(l, { ...alles, mitHeute: true, mitNeu: true, typen: new Set([uebungsart(x.faehigkeit, t)]) }, 40))), ablage = JSON.parse(JSON.stringify(aus.map(verpacke))) as ReturnType<typeof verpacke>[];
    expect(aus.some((a) => a.kontext)).toBe(true);
    expect(ablage.map((m) => entpacke(inhalt, m))).toEqual(aus);
    // Der gefragte Teil muss derselbe sein wie im Satz, daran erkennt ihn die Darstellung
    for (const m of ablage) { const k = entpacke(inhalt, m)!.kontext; if (k) expect(k.eintrag.teile).toContain(k.teil); }
    const p = japanisch();
    p.eintraege.find((e) => e.id === 'ja:w-01')!.entfallen = true;
    const neu = new Inhalt(p, modulFuer('ja'));
    for (const m of ablage) if (m.eintrag === 'ja:w-01' || m.angebot?.includes('ja:w-01')) expect(entpacke(neu, m)).toBeUndefined();
    expect(ablage.some((m) => entpacke(neu, m))).toBe(true);
  });
});
