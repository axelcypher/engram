import { describe, expect, it } from 'vitest';
import type { Graph, Linienregel } from '../src/core/graph.ts';
import { Inhalt } from '../src/core/inhalt.ts';
import { aufbau, festigkeit, imBaum, kranz } from '../src/core/kranz.ts';
import type { Karte } from '../src/core/lernstand.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01', inhalt = new Inhalt(japanisch(), modulFuer('ja')), { gekonntAbS, gefestigtAbS } = inhalt.start;

describe('Festigkeit', () => {
  it('steigt mit jeder Schwelle um eine Stufe', () => {
    const s = (s: number) => festigkeit(inhalt, { s } as Karte);
    expect(festigkeit(inhalt, undefined)).toBe(0);
    expect([0.1, gekonntAbS / 2, gekonntAbS, gefestigtAbS].map(s)).toEqual([1, 2, 3, 4]);
  });
});

describe('Kranz', () => {
  it('beginnt leer, nur die leitende Fähigkeit ist offen', () => {
    const l = new Lerner(inhalt), e = inhalt.eintrag('ja:w-04')!, k = kranz(inhalt, l.stand, e);
    expect(k.every((t) => t.stufe === 0)).toBe(true);
    expect(k.filter((t) => t.offen).map((t) => t.faehigkeit)).toEqual([inhalt.leitend(e)]);
  });
  it('füllt sich mit der ersten Antwort', () => {
    const l = new Lerner(inhalt), e = inhalt.eintrag('ja:w-04')!, leit = inhalt.leitend(e)!;
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: e.id, wahl: 'weiter', dauerMs: 0 });
    l.bewerte(T, e.id, leit, 3);
    expect(kranz(inhalt, l.stand, e).find((t) => t.faehigkeit === leit)!.stufe).toBeGreaterThan(0);
  });
});

describe('Aufbau', () => {
  const art = { id: 'auf', name: 'Baut auf', quelle: 'auf', pfeil: 'vor', an: true } as Linienregel;
  const netz = (...paare: [string, string][]): Graph => {
    const g: Graph = { linien: [art], kanten: [], je: new Map() };
    for (const [a, b] of paare) { const k = { art, a, b, vonA: true }; g.kanten.push(k); for (const x of [a, b]) g.je.set(x, [...(g.je.get(x) ?? []), k]); }
    return g;
  };
  it('beginnt beim Grundwort und zeigt auch die Geschwister', () => {
    expect(aufbau(netz(['a', 'b'], ['a', 'c'], ['b', 'd']), 'd')).toEqual({ id: 'a', mehr: 0, kinder: [{ id: 'b', mehr: 0, kinder: [{ id: 'd', mehr: 0, kinder: [] }] }, { id: 'c', mehr: 0, kinder: [] }] });
  });
  it('kürzt große Bäume, behält aber den Weg zum Eintrag', () => {
    const w = aufbau(netz(...[...'bcdefg'].map((x): [string, string] => ['a', x])), 'g', 4)!;
    expect(w.kinder.map((k) => k.id)).toContain('g');
    expect(w.kinder).toHaveLength(3);
    expect(w.mehr).toBe(3);
  });
  it('nimmt nur ein Grundwort und nur Pfeile nach vorn', () => {
    expect(imBaum(aufbau(netz(['a', 'c'], ['b', 'c']), 'c'))).toEqual(['a', 'c']);
    const g = netz(['a', 'b']);
    g.kanten[0]!.art = { ...art, pfeil: 'zurueck' };
    expect(aufbau(g, 'b')).toBeUndefined();
  });
  it('kommt mit einem Kreis zurecht und schweigt ohne Pfeile', () => {
    expect(aufbau(netz(['a', 'b'], ['b', 'a']), 'a')).toBeDefined();
    expect(aufbau(netz(['a', 'b']), 'x')).toBeUndefined();
  });
});
