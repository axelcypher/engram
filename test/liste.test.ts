import { describe, expect, it } from 'vitest';
import { Inhalt } from '../src/core/inhalt.ts';
import { ueberlagerungAus } from '../src/core/lernstand.ts';
import { liste } from '../src/core/liste.ts';
import { heuteDran, paarbar, plane } from '../src/core/sitzung.ts';
import { tagPlus } from '../src/core/tag.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';
import { Lerner } from './daten/lerner.ts';

const T = '2027-03-01', inhalt = new Inhalt(japanisch(), modulFuer('ja'));
const ids = (l: Lerner, f: Parameters<typeof liste>[3], tag = T, g?: Set<string>) => liste(l.inhalt, l.stand, tag, f, g).map((z) => z.e.id);

describe('Liste', () => {
  it('zeigt ohne Auswahl alles Lernbare in Lernreihenfolge', () => {
    expect(ids(new Lerner(inhalt), {})).toEqual(inhalt.reihe.map((e) => e.id));
  });
  it('sucht nur in lernbaren Einträgen und wählt nach Thema und Lernstand', () => {
    const l = new Lerner(inhalt), alle = ids(l, {});
    expect(ids(l, { text: 'honya' })[0]).toBe('ja:w-11');
    expect(ids(l, { text: '本' }).every((id) => alle.includes(id))).toBe(true);
    const thema = ids(l, { gruppe: 'ja:t-1' });
    expect(thema).toContain('ja:w-02');
    expect(thema.length).toBeLessThan(alle.length);
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: 'ja:w-02', wahl: 'weiter', dauerMs: 0 });
    expect(ids(l, { zustand: 'arbeit' })).toEqual(['ja:w-02']);
    expect(ids(l, { text: 'gibt es nicht' })).toEqual([]);
  });
  it('stellt nach vorn, was bald dran ist, und Neues ans Ende', () => {
    const l = new Lerner(inhalt);
    l.bewerte(T, 'ja:w-02', 'verstehen', 4);
    l.bewerte(T, 'ja:w-03', 'verstehen', 1);
    const wann = (id: string, tag = T) => liste(inhalt, l.stand, tag, {}).find((z) => z.e.id === id)!.faellig!;
    expect(wann('ja:w-03') < wann('ja:w-02')).toBe(true);
    expect(ids(l, { nach: 'termin' }).slice(0, 2)).toEqual(['ja:w-03', 'ja:w-02']);
    // Ausgesetztes hat keinen Termin, Angefangenes ist heute dran
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: 'ja:w-03', feld: 'ausgesetzt', wert: true });
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: 'ja:w-04', wahl: 'weiter', dauerMs: 0 });
    expect(ids(l, { nach: 'termin' }).slice(0, 2)).toEqual(['ja:w-04', 'ja:w-02']);
    expect(wann('ja:w-04', tagPlus(T, 1))).toBe(tagPlus(T, 1));
  });
  it('findet Gemeldetes und Einträge mit eigener Notiz oder Antwort', () => {
    const l = new Lerner(inhalt);
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: 'ja:w-01', feld: 'notiz', wert: 'Eselsbrücke' });
    l.schreibe(T, 'akzeptiert', { eintrag: 'ja:w-02', faehigkeit: 'verstehen', text: 'eigenes' });
    l.schreibe(T, 'akzeptiert', { eintrag: 'ja:w-03', faehigkeit: 'verstehen', text: 'weg' });
    l.schreibe(T, 'akzeptiert', { eintrag: 'ja:w-03', faehigkeit: 'verstehen', text: 'weg', weg: true });
    const eigen = new Lerner(new Inhalt(japanisch(), modulFuer('ja'), ueberlagerungAus(l.protokoll, 'ja')));
    expect(ids(eigen, { besonders: 'geaendert' }).sort()).toEqual(['ja:w-01', 'ja:w-02']);
    expect(ids(l, { besonders: 'gemeldet' }, T, new Set(['ja:w-05']))).toEqual(['ja:w-05']);
  });
  it('verschiebt auf morgen, ohne auszusetzen', () => {
    const l = new Lerner(inhalt), morgen = tagPlus(T, 1), zeile = (tag: string) => liste(inhalt, l.stand, tag, {}).find((z) => z.e.id === 'ja:w-02')!;
    l.schreibe(tagPlus(T, -1), 'einfuehrung', { fach: 'ja', eintrag: 'ja:w-02', wahl: 'weiter', dauerMs: 0 });
    expect(heuteDran(l.lage(T)).has('ja:w-02')).toBe(true);
    l.schreibe(T, 'setze', { bereich: 'eintrag', id: 'ja:w-02', feld: 'verschoben', wert: T });
    expect(heuteDran(l.lage(T)).has('ja:w-02')).toBe(false);
    expect(plane(l.lage(T)).nachholen).toEqual([]);
    expect(zeile(T).zustand).toBe('arbeit');
    expect(plane(l.lage(morgen)).nachholen.map((x) => x.eintrag.id)).toEqual(['ja:w-02']);
  });
  it('findet Bedeutungen aus mehreren Wörtern', () => {
    const e = inhalt.reihe.find((x) => (x.bedeutungen ?? []).flatMap((b) => b.texte).length > 1)!, [a, b] = e.bedeutungen!.flatMap((x) => x.texte);
    expect(ids(new Lerner(inhalt), { text: `${b} ${a}` })).toContain(e.id);
  });
});

describe('Verwechslungspaare von Hand', () => {
  const e = (id: string) => inhalt.eintrag(id)!;
  it('nur, wo sich beide unterscheiden lassen', () => {
    const gesperrt = inhalt.reihe.flatMap((x) => inhalt.reihe.filter((y) => inhalt.sperrt(x.id, y.id)).map((y) => [x, y] as const))[0]!;
    expect(paarbar(inhalt, ...gesperrt)).toBe(false);
    expect(paarbar(inhalt, e('ja:w-02'), e('ja:w-02'))).toBe(false);
    expect(paarbar(inhalt, e('ja:w-02'), e('ja:w-03'))).toBe(true);
  });
  it('fragen bei gleicher Bedeutung nur, was sich unterscheidet', () => {
    const l = new Lerner(inhalt);
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: 'ja:w-31', wahl: 'weiter', dauerMs: 0 });
    l.schreibe(T, 'verwechslung', { fach: 'ja', a: 'ja:w-31', b: 'ja:w-35' });
    const fragen = l.lerne(T).filter((a) => a.art === 'lernen' && a.zweck === 'paar' && a.typ.art === 'auswahl');
    expect(fragen.length).toBe(4);
    expect(new Set(fragen.map((a) => a.art === 'lernen' && a.faehigkeit))).toEqual(new Set(['kanji_lesen']));
  });
  it('blockieren das Lernen nicht, wenn sie sich nicht üben lassen', () => {
    const l = new Lerner(inhalt), [a, b] = inhalt.reihe.flatMap((x) => inhalt.reihe.filter((y) => inhalt.sperrt(x.id, y.id)).map((y) => [x.id, y.id] as const))[0]!;
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: a, wahl: 'weiter', dauerMs: 0 });
    l.schreibe(T, 'verwechslung', { fach: 'ja', a, b });
    expect(plane(l.lage(T)).paare).toEqual([]);
    expect(() => l.lerne(T)).not.toThrow();
  });
  it('warten, bis eines der beiden eingeführt ist', () => {
    const l = new Lerner(inhalt);
    l.schreibe(T, 'verwechslung', { fach: 'ja', a: 'ja:w-02', b: 'ja:w-03' });
    expect(plane(l.lage(T)).paare).toEqual([]);
    l.schreibe(T, 'einfuehrung', { fach: 'ja', eintrag: 'ja:w-02', wahl: 'weiter', dauerMs: 0 });
    expect(plane(l.lage(T)).paare.length).toBe(1);
  });
});
