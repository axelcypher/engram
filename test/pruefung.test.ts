import { describe, expect, it } from 'vitest';
import { Inhalt } from '../src/core/inhalt.ts';
import { abschluss } from '../src/core/pruefung.ts';
import { modulFuer } from '../src/subjects/index.ts';
import { japanisch } from './daten/ja.ts';

const inhalt = new Inhalt(japanisch(), modulFuer('ja'));

function pruefe(nr: string, faehigkeit: string, eingabe: string, satz?: string, luecke = false) {
  const e = inhalt.eintrag(`ja:w-${nr}`)!, k = satz ? inhalt.eintrag(`ja:s-${satz}`)! : undefined;
  const soll = inhalt.soll(e, faehigkeit, () => 0, k && { eintrag: k, teil: k.teile!.find((t) => t.eintrag === e.id)!, luecke });
  return inhalt.pruefregel(e, faehigkeit).pruefe(eingabe, soll);
}
const kurz = (r: { ergebnis: string; anderer?: string }) => r.ergebnis + (r.anderer ? `:${r.anderer.slice(5)}` : '');

describe('Deutsch', () => {
  it.each([
    ['29', 'Kirche', 'falsch:30'], ['29', 'Kirshe', 'richtig'], ['29', 'die Kirsche', 'richtig'],
    ['01', 'zu essen', 'richtig'], ['01', 'Essen', 'richtig'], ['31', 'Maus', 'falsch'],
    ['17', 'sich öffnen', 'falsch:18'], ['18', 'öffnen', 'falsch:17'], ['18', 'sich oeffnen', 'richtig'],
    ['19', 'Strasse', 'richtig'], ['19', 'strase', 'richtig'], ['20', 'hier', 'falsch:21'], ['20', 'Das hier.', 'richtig'],
    ['22', 'leihen', 'fast'], ['22', 'ausleihen', 'fast'], ['22', 'sich leihen', 'richtig'], ['23', 'leihen', 'fast'],
    ['15', 'Essstäbchen', 'andere:16'], ['04', 'Oma', 'richtig'], ['01', '  ', 'leer'],
    ['24', 'teuer, hoch', 'richtig'], ['24', 'teuer, Haus', 'falsch:31'], ['24', 'teuer und hoch', 'richtig'], ['19', 'Strase, Straße', 'richtig'], ['24', 'teuer, Hausz', 'falsch'], ['31', 'Straße', 'andere:19'],
  ])('%s: „%s“ ist %s', (nr, eingabe, soll) => expect(kurz(pruefe(nr, 'verstehen', eingabe))).toBe(soll));

  it('unterscheidet im Satz die gemeinte Bedeutung', () => {
    expect(pruefe('24', 'verstehen', 'hoch', '03').ergebnis).toBe('richtig');
    expect(pruefe('24', 'verstehen', 'teuer', '03')).toMatchObject({ ergebnis: 'andere', hinweis: expect.stringContaining('etwas anderes gemeint') });
    expect(pruefe('24', 'verstehen', 'teuer').ergebnis).toBe('richtig');
  });
});

describe('Japanisch', () => {
  it.each([
    ['01', 'taberu', 'richtig'], ['01', 'タベル', 'richtig'], ['01', '食べる', 'richtig'], ['01', 'tabemasu', 'fast'],
    ['02', 'sinbun', 'richtig'], ['02', 'shinbun', 'richtig'], ['02', 'shimbun', 'richtig'], ['02', 'shinnbunn', 'richtig'],
    ['03', 'kite', 'falsch'], ['04', 'obasan', 'falsch:05'],
    ['06', 'こーひー', 'richtig'], ['06', 'こうひい', 'richtig'], ['06', 'koohii', 'richtig'], ['06', 'ko-hi-', 'richtig'],
    ['07', 'tomotachi', 'falsch'], ['07', 'tomadachi', 'fast'],
    ['08', 'konnichiwa', 'richtig'], ['08', 'konnnichiwa', 'richtig'], ['08', 'こんにちは', 'richtig'],
    ['09', 'konna', 'richtig'], ['09', 'konnna', 'richtig'], ['10', 'rennai', 'richtig'], ['10', "ren'ai", 'richtig'],
    ['11', 'honnya', 'richtig'], ['11', "hon'ya", 'richtig'], ['11', 'honya', 'fast'],
    ['12', 'hanaji', 'richtig'], ['12', 'hanadi', 'richtig'], ['13', 'tsuzuku', 'richtig'], ['13', 'tuduku', 'richtig'],
    ['14', 'toukyou', 'richtig'], ['14', 'tōkyō', 'richtig'], ['14', 'tokyo', 'falsch'], ['25', 'yuku', 'richtig'], ['01', '', 'leer'],
    ['33', 'paatii', 'richtig'], ['33', 'pātī', 'richtig'], ['33', 'pa-thi-', 'richtig'], ['34', 'Tシャツ', 'richtig'], ['34', 'tshatsu', 'richtig'], ['34', 'tiishatsu', 'richtig'], ['08', 'konichiwa', 'fast'],
  ])('%s: „%s“ ist %s', (nr, eingabe, soll) => expect(kurz(pruefe(nr, 'abrufen', eingabe))).toBe(soll));

  it('nennt den Fehler', () => {
    expect(pruefe('03', 'abrufen', 'kite').hinweis).toContain('っ fehlt: きって');
    expect(pruefe('07', 'abrufen', 'tomotachi').hinweis).toContain('Dakuten');
    expect(pruefe('14', 'abrufen', 'tokyo').hinweis).toContain('Länge des Vokals');
    expect(pruefe('12', 'abrufen', 'hanaji').hinweis).toContain('はなぢ');
  });

  it('verlangt in der Lücke die richtige Form', () => {
    expect(pruefe('01', 'abrufen', 'tabemasu', '01', true).ergebnis).toBe('richtig');
    expect(pruefe('01', 'abrufen', 'taberu', '01', true)).toMatchObject({ ergebnis: 'fast', hinweis: 'Richtiges Wort, andere Form.' });
  });

  it.each([
    ['18', 'ひらきます', '02', 'fast'], ['18', 'あきます', '02', 'richtig'], ['26', 'あす', undefined, 'richtig'],
    ['25', 'ゆく', '04', 'fast'], ['25', 'ゆきます', '04', 'fast'], ['27', 'うしろ', undefined, 'falsch:28'], ['35', 'いえ', undefined, 'falsch:31'], ['01', '食べる', undefined, 'fast'],
  ])('Lesung %s: „%s“ in Satz %s ist %s', (nr, eingabe, satz, soll) => expect(kurz(pruefe(nr, 'kanji_lesen', eingabe, satz))).toBe(soll));
});

describe('Bewertung', () => {
  const r = (ergebnis: 'richtig' | 'fast' | 'andere' | 'falsch' | 'leer') => ({ ergebnis });
  it.each([
    [['richtig'], 3], [['falsch'], 1], [['leer'], 1], [['fast'], null], [['andere'], null],
    [['fast', 'richtig'], 2], [['andere', 'richtig'], 3], [['fast', 'fast'], 1], [['andere', 'andere'], undefined],
  ] as const)('%j ergibt %s', (v, soll) => {
    const a = abschluss(v.map(r));
    expect(a === null ? null : a.bewertung).toBe(soll);
  });
  it('wertet eine erschwerende Hilfe als Hard', () => expect(abschluss([r('richtig')], true)?.bewertung).toBe(2));
});
