import { describe, expect, it } from 'vitest';
import { ausschnitt, baueGraph, einstieg, ganzer, linienUm, suche, verwandtschaft, zustand } from '../src/core/graph.ts';
import { Inhalt } from '../src/core/inhalt.ts';
import { neueEintraege } from '../src/core/sitzung.ts';
import type { Beziehung } from '../src/core/types.ts';
import { darstellungFuer } from '../src/subjects/darstellungen.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01';
function bestand(fach = 'ja'): Inhalt {
  const p = japanisch(), b = (art: string, von: string, nach: string): Beziehung => ({ id: `ja:r-${art}-${von}-${nach}`, art, von, nach });
  p.manifest.fach.beziehungsarten.push({ art: 'baut_auf', name: 'baut darauf auf', gerichtet: true, wirkung: null }, { art: 'gegenteil', name: 'Gegenteil', gerichtet: false, wirkung: null });
  p.beziehungen.push(b('baut_auf', 'ja:w-27', 'ja:w-28'), b('gegenteil', 'ja:w-22', 'ja:w-23'), b('gegenteil', 'ja:w-23', 'ja:w-22'), b('nicht_als_falsche_antwort', 'ja:s-01', 'ja:w-32'));
  return new Inhalt(p, modulFuer(fach));
}
const inhalt = bestand(), leer = new Lerner(inhalt).stand, g = baueGraph(inhalt, leer);
const an = new Set(g.linien.filter((l) => l.an).map((l) => l.id)), jede = new Set(g.linien.map((l) => l.id));
const keine = new Map<string, never>();

describe('Verbindungen', () => {
  it('kommen nur aus dem Kartensatz und zählen in beide Richtungen einmal', () => {
    expect(g.kanten.filter((k) => k.art.quelle === 'gegenteil')).toHaveLength(1);
    expect(g.kanten.find((k) => k.art.quelle === 'baut_auf')).toMatchObject({ a: 'ja:w-27', b: 'ja:w-28', art: { pfeil: 'vor' } });
  });
  it('lassen entfallene Beziehungen weg', () => {
    const p = japanisch();
    p.beziehungen.push({ id: 'ja:r-x', art: 'verwechselbar', von: 'ja:w-01', nach: 'ja:w-02', entfallen: true });
    expect(verwandtschaft(baueGraph(new Inhalt(p, modulFuer('ja')), leer), 'ja:w-01').map((v) => v.linie.id)).toEqual(['thema']);
  });
  it('lassen weg, was nur in einem Beispiel gilt', () => {
    expect(g.kanten.some((k) => k.art.quelle === 'nicht_als_falsche_antwort' && [k.a, k.b].includes('ja:s-01'))).toBe(false);
  });
  it('nehmen selbst verwechselte Paare auf, solange sie geübt werden', () => {
    const l = new Lerner(inhalt);
    for (const id of ['ja:w-04', 'ja:w-05']) l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: id, wahl: 'weiter', dauerMs: 0 });
    for (const tag of [T, '2027-03-02', '2027-03-03']) l.schreibe(tag, 'antwort', l.daten({ eintrag: 'ja:w-04', faehigkeit: 'verstehen', bewertung: 1, ergebnis: 'falsch', verwechselt: 'ja:w-05' }));
    const aktiv = [...l.stand.paare.values()].filter((p) => p.aktivSeit && !p.beendet);
    expect(aktiv).toHaveLength(1);
    expect(baueGraph(inhalt, l.stand).kanten.filter((k) => k.art.quelle === 'verwechslung')).toHaveLength(1);
  });
  it('gibt es auch in einem Fach ohne eigenes Modul', () => {
    const ohne = baueGraph(bestand('unbekannt'), leer);
    expect(ohne.linien.filter((l) => l.an).map((l) => l.id)).toEqual(expect.arrayContaining(['baut_auf', 'gegenteil', 'verwechslung']));
    expect(ohne.linien.find((l) => l.id === 'thema')?.an).toBe(false);
    expect(ohne.linien.find((l) => l.id === 'baut_auf')?.pfeil).toBe('vor');
  });
  it('heißen je nach Richtung verschieden', () => {
    const von = (id: string) => verwandtschaft(g, id).find((v) => v.linie.quelle === 'baut_auf')!;
    expect(von('ja:w-27').ids).toEqual(['ja:w-28']);
    expect(von('ja:w-27').name).not.toBe(von('ja:w-28').name);
  });
});

describe('Ansicht', () => {
  it('zeigt anfangs nur verbundene Einträge und auf Wunsch alle', () => {
    const s = ganzer(g, inhalt, { linien: an }, keine);
    expect(new Set(s.knoten)).toEqual(new Set(['ja:w-22', 'ja:w-23', 'ja:w-27', 'ja:w-28']));
    expect(ganzer(g, inhalt, { linien: an, einzelne: true }, keine).knoten).toHaveLength(inhalt.reihe.length);
  });
  it('filtert nach Thema und Lernstand', () => {
    const thema = ganzer(g, inhalt, { linien: new Set(), gruppe: 'ja:t-1' }, keine).knoten;
    expect(thema).toContain('ja:w-02');
    expect(thema).not.toContain('ja:w-01');
    expect(ganzer(g, inhalt, { linien: an, zustand: 'arbeit' }, new Map([['ja:w-01', 'arbeit']])).knoten).toEqual(['ja:w-01']);
  });
  it('geht im Ausschnitt nicht über Themen hinaus', () => {
    const s = ausschnitt(g, inhalt, 'ja:w-22', jede);
    expect(s.knoten).toEqual(expect.arrayContaining(['ja:w-22', 'ja:w-23', 'ja:t-1']));
    expect(s.knoten).not.toContain('ja:w-02');
    expect(s.kanten.every((k) => s.knoten.includes(k.a) && s.knoten.includes(k.b))).toBe(true);
  });
  it('zeigt eine Umgebung auch dort, wo nur ausgeschaltete Linien hinführen', () => {
    const um = linienUm(g, 'ja:w-22', an), dazu = [...um].filter((x) => !an.has(x));
    expect(dazu.length).toBeGreaterThan(0);
    expect(dazu).not.toContain('beispiel');
    expect(linienUm(g, 'ja:w-22', an, new Set(g.linien.map((l) => l.id)))).toBe(an);
    expect(ausschnitt(g, inhalt, 'ja:t-1', linienUm(g, 'ja:t-1', an)).knoten.length).toBeGreaterThan(5);
  });
  it('beginnt beim Nächsten mit Verbindung, dann beim zuletzt Gelernten', () => {
    expect(einstieg(g, inhalt, leer, an)).toBe('ja:w-22');
    const l = new Lerner(inhalt);
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: 'ja:w-28', wahl: 'weiter', dauerMs: 0 });
    expect(einstieg(g, inhalt, l.stand, an)).toBe('ja:w-28');
  });
});

describe('Suche', () => {
  const ids = (s: string) => suche(inhalt, s).map((e) => e.id);
  it('findet Schreibung, Lesung, Bedeutung und Umschrift, Genaues zuerst', () => {
    expect(ids('本屋')[0]).toBe('ja:w-11');
    expect(ids('ほんや')[0]).toBe('ja:w-11');
    expect(ids('honya')[0]).toBe('ja:w-11');
    expect(ids('HAUS').slice(0, 2)).toEqual(['ja:w-31', 'ja:w-35']);
    expect(ids('Tokyo')[0]).toBe('ja:w-14');
    expect(ids('oeffnen')).toContain('ja:w-17');
    expect(ids(' ')).toEqual([]);
  });
});

describe('Lernstand im Graph', () => {
  it('geht von neu über in Arbeit zu ausgesetzt und zurück', () => {
    const l = new Lerner(inhalt), e = inhalt.eintrag('ja:w-01')!, z = () => zustand(inhalt, l.stand, e, T);
    expect(z()).toBe('neu');
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: e.id, wahl: 'weiter', dauerMs: 0 });
    expect(z()).toBe('arbeit');
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: e.id, feld: 'ausgesetzt', wert: true });
    expect(z()).toBe('ausgesetzt');
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: e.id, feld: 'ausgesetzt', wert: false });
    expect(z()).toBe('arbeit');
    expect(zustand(inhalt, l.stand, inhalt.eintrag('ja:t-1')!, T)).toBeUndefined();
  });
  it('setzt mit einem Thema alle seine Einträge aus', () => {
    const l = new Lerner(inhalt);
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: 'ja:t-1', feld: 'ausgesetzt', wert: true });
    expect(l.stand.ausgesetztesThema('ja:w-02', T)).toBe('ja:t-1');
    expect(zustand(inhalt, l.stand, inhalt.eintrag('ja:w-02')!, T)).toBe('ausgesetzt');
    const neu = neueEintraege(l.lage(T), 100, []).map((e) => e.id);
    expect(neu).toContain('ja:w-01');
    expect(neu).not.toContain('ja:w-02');
  });
});

describe.each(['ja', 'unbekannt'])('Seite eines Eintrags für %s', (fach) => {
  it('nennt Fähigkeiten, Angaben und Beispiele', () => {
    const d = darstellungFuer(fach), l = new Lerner(inhalt).lage(T);
    expect(d.faehigkeiten).toBeTypeOf('object');
    expect(Array.isArray(d.angaben('ja:w-01', l).marken)).toBe(true);
    if (d.kontext) expect(JSON.stringify(d.kontext(inhalt.eintrag('ja:s-01')!, 'ja:w-01', l))).toContain('食べます');
  });
});
