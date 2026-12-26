import { describe, expect, it } from 'vitest';
import { antwortDaten } from '../src/core/antwort.ts';
import { Inhalt } from '../src/core/inhalt.ts';
import { type Aufgabe, naechsteAufgabe } from '../src/core/sitzung.ts';
import { restaufgaben } from '../src/core/tagesziel.ts';
import { darstellungFuer } from '../src/subjects/darstellungen.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01', inhalt = new Inhalt(japanisch(), modulFuer('ja'));
type Lernaufgabe = Extract<Aufgabe, { art: 'lernen' }>;
const erste = (l: Lerner, passt: (a: Lernaufgabe) => boolean): Lernaufgabe => {
  for (let i = 0; i < 100; i++) {
    const a = naechsteAufgabe(l.lage(T));
    if (!a) break;
    if (a.art === 'lernen' && passt(a)) return a;
    l.antworte(T, a, true);
  }
  throw new Error('Aufgabe kommt nicht vor');
};

describe('Protokolleintrag', () => {
  const a = erste(new Lerner(inhalt), (x) => x.typ.art === 'tippen');
  it('nimmt Bewertung und Verwechslung auf und lässt leere Felder weg', () => {
    const d = antwortDaten('ja', a, { eingaben: ['x'], ergebnis: 'falsch', bewertung: 1, anderer: 'ja:w-02', dauerMs: 1234.6 });
    expect(d).toMatchObject({ eintrag: a.eintrag.id, typ: a.typ.id, modus: 'lernen', bewertung: 1, verwechselt: 'ja:w-02', dauerMs: 1235 });
    expect(Object.values(d)).not.toContain(undefined);
  });
  it('wertet „Kenne ich schon“ als leicht und ein Scheitern gar nicht', () => {
    const p = { ...a, zweck: 'pruefung' as const };
    expect(antwortDaten('ja', p, { eingaben: ['x'], ergebnis: 'richtig', bewertung: 3, dauerMs: 1 })).toMatchObject({ modus: 'pruefung', bewertung: 4 });
    expect(antwortDaten('ja', p, { eingaben: ['x'], ergebnis: 'falsch', bewertung: 1, dauerMs: 1 }).bewertung).toBeUndefined();
  });
  it('bewertet eine Auswahl nicht', () => {
    const w = erste(new Lerner(inhalt), (x) => x.typ.art === 'auswahl');
    expect(antwortDaten('ja', w, { eingaben: ['x'], ergebnis: 'richtig', bewertung: 3, dauerMs: 1 }).bewertung).toBeUndefined();
  });
});

describe('Restaufgaben', () => {
  it('zählen bis null herunter', () => {
    const l = new Lerner(inhalt);
    expect(restaufgaben(l.lage(T))).toBeGreaterThan(0);
    l.lerne(T);
    expect(restaufgaben(l.lage(T))).toBe(0);
  });
});

describe.each(['ja', 'unbekannt'])('Darstellung für %s', (fach) => {
  it('zeigt die Lösung einer Tippaufgabe erst nach der Antwort', () => {
    const l = new Lerner(inhalt), a = erste(l, (x) => x.typ.art === 'tippen'), d = darstellungFuer(fach);
    const bild = (phase: 'frage' | 'fertig') => d.bild(a, { lage: l.lage(T), phase, hilfen: new Set(), unterschied: false });
    const loesung = inhalt.loesung(a.eintrag, a.faehigkeit)[0]!;
    // `antwort` zeichnet die Oberfläche erst nach der Antwort. Sonst darf die Lösung nirgends stehen.
    expect(JSON.stringify({ ...bild('frage'), antwort: undefined })).not.toContain(loesung);
    expect(bild('fertig').antwort?.text).toContain(loesung);
  });
  it('hat für jeden Eintrag eine Kurzform', () => {
    const l = new Lerner(inhalt).lage(T);
    for (const id of ['ja:w-01', 'ja:w-02']) expect(darstellungFuer(fach).kurz(id, l)).toMatchObject({ titel: expect.any(String), text: expect.any(String) });
  });
});
