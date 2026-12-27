import { describe, expect, it } from 'vitest';
import type { Eintrag } from '../src/core/types.ts';
import { balken, gesprochen } from '../src/core/welle.ts';
import { aussprache } from '../src/subjects/ja/darstellung.ts';

const RATE = 8000;
/** Stille, Ton, Stille; Zeiten in Sekunden. */
const ton = (vor: number, dauer: number, nach: number, staerke = 0.5) => Float32Array.from({ length: Math.round((vor + dauer + nach) * RATE) }, (_, i) => (i >= vor * RATE && i < (vor + dauer) * RATE ? staerke * Math.sin(i) : 0));

describe('Wellenbild', () => {
  it('findet den gesprochenen Teil und lässt die Stille davor und danach weg', () => {
    const g = gesprochen(ton(1, 0.6, 2), RATE)!;
    expect(g.von).toBeCloseTo(0.92, 1);
    expect(g.bis).toBeCloseTo(1.68, 1);
    expect(g.laut).toBeCloseTo(0.5, 1);
  });
  it('hält Rauschen und ein einzelnes Knacken nicht für Sprache', () => {
    expect(gesprochen(ton(0, 1, 0, 0.005), RATE)).toBeUndefined();
    expect(gesprochen(new Float32Array(0), RATE)).toBeUndefined();
    const knack = new Float32Array(RATE);
    knack[100] = 0.9;
    expect(gesprochen(knack, RATE)).toBeUndefined();
    const mit = ton(1, 0.5, 0.5);
    mit[100] = 0.5;
    expect(gesprochen(mit, RATE)!.von).toBeGreaterThan(0.8);
    const leise = ton(1, 0.5, 0.5, 0.07);
    leise[100] = 0.9;
    expect(gesprochen(leise, RATE)!.laut).toBeCloseTo(0.07, 2);
  });
  it('behält eine kurze Pause mitten im Wort', () => {
    const d = ton(0.5, 0.8, 0.5);
    d.fill(0, 0.8 * RATE, 0.95 * RATE);
    const g = gesprochen(d, RATE)!, b = balken(d, RATE, g, 40);
    expect(g.bis - g.von).toBeGreaterThan(0.8);
    expect(b.length).toBe(Math.ceil((g.bis - g.von) * 40 - 1e-6));
    expect(Math.max(...b)).toBe(1);
    expect(b.slice(5, -5).some((x) => x === 0)).toBe(true);
  });
});

describe('Hilfe zum Vergleich', () => {
  const zu = (titel: string, wortart = 'nomen') => aussprache({ id: 'x', art: 'wort', titel, fachdaten: { lesungen: [titel], wortart } } as Eintrag);
  it('nennt nur, was im Wort vorkommt', () => {
    expect(zu('いす')).toBe('Hör darauf, ob und wo die Stimme sinkt.');
    expect(zu('がっこう')).toBe('Hör auf den langen Vokal, auf die kleine Pause beim っ und darauf, ob und wo die Stimme sinkt.');
    expect(zu('コーヒー')).toContain('langen Vokal');
    expect(zu('おもう', 'verb')).not.toContain('langen Vokal');
  });
});
