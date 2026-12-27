import type { Beziehung, Eintrag, Paket } from '../../src/core/types.ts';
import { japanisch } from './ja.ts';

/** Bei den Zeichen alle Lesungen, die gelten, die übliche zuerst. */
type Lektion = [titel: string, gruppe: string, zeichen: [string, string][], woerter: string[]];
const LEKTIONEN: Record<string, Lektion[]> = {
  hiragana: [
    ['Vokale', 'Grundzeichen', [['あ', 'a'], ['い', 'i'], ['う', 'u'], ['え', 'e'], ['お', 'o']], ['w-31', 'y-1', 'y-2']],
    ['K-Reihe', 'Grundzeichen', [['か', 'ka'], ['き', 'ki'], ['く', 'ku'], ['け', 'ke'], ['こ', 'ko']], ['w-21', 'w-18', 'w-25', 'y-3']],
    ['T-Reihe', 'Weitere Zeichen', [['ち', 'chi ti'], ['て', 'te'], ['と', 'to'], ['ぢ', 'ji di'], ['じ', 'ji zi'], ['っ', '-']], ['w-03']],
    ['Rest', 'Weitere Zeichen', [['に', 'ni'], ['は', 'ha'], ['を', 'o wo'], ['ん', "n nn n'"], ['きゃ', 'kya']], ['w-08', 'y-4', 'y-5']],
  ],
  katakana: [
    ['Erste', 'Grundzeichen', [['ア', 'a'], ['コ', 'ko'], ['ヒ', 'hi'], ['ー', '-']], ['w-06']],
    ['Ähnliche', 'Weitere Zeichen', [['シ', 'shi si'], ['ツ', 'tsu tu'], ['チ', 'chi ti'], ['ティ', 'ti']], []],
  ],
};
const LESEWOERTER = [['1', 'あおい', 'blau'], ['2', 'いう', 'sagen'], ['3', 'いけ', 'Teich'], ['4', 'きをつける', 'aufpassen'], ['5', 'きゃく', 'Gast']];
const VERWECHSELBAR = [['あ', 'お'], ['い', 'こ'], ['き', 'ち'], ['シ', 'ツ']];

/** Der Bestand aus ja.ts mit einem Bereich für Schriftzeichen. Eselsbrücken und Erklärungen sind ausgedacht. */
export function mitSchrift(): Paket {
  const p = japanisch(), zeichen: Eintrag[] = [], lektionen: Eintrag[] = [], id = (titel: string) => zeichen.find((z) => z.titel === titel)!.id;
  for (const [schrift, liste] of Object.entries(LEKTIONEN)) {
    for (const [titel, gruppe, inhalt, woerter] of liste) {
      const nr = `ja:l-${lektionen.length + 1}`, ids = inhalt.map(([z, laut]) => {
        const e: Eintrag = { id: `ja:z-${String(zeichen.length + 1).padStart(2, '0')}`, art: 'zeichen', position: zeichen.length + 1, titel: z, bedeutungen: [], antworten: {}, merkhilfe: `Eselsbrücke ${zeichen.length + 1}.`, fachdaten: { schrift, lektion: nr, lesungen: laut.split(' '), nurImWort: laut === '-' } };
        zeichen.push(e);
        return e.id;
      });
      lektionen.push({ id: nr, art: 'kanalektion', position: lektionen.length + 1, titel, bedeutungen: [], antworten: {}, fachdaten: { schrift, gruppe, erklaerung: `Erklärung zu ${titel}.`, zeichen: ids, woerter: woerter.map((w) => `ja:${w}`) } });
    }
  }
  p.eintraege.push(...zeichen, ...lektionen, ...LESEWOERTER.map(([nr, titel, deutsch], i): Eintrag => ({ id: `ja:y-${nr}`, art: 'lesewort', position: i + 1, titel, bedeutungen: [{ nr: 1, texte: [deutsch!] }], antworten: {}, fachdaten: { schreibungen: [titel], lesungen: [titel] } })));
  p.beziehungen.push(
    ...VERWECHSELBAR.map(([a, b], i): Beziehung => ({ id: `ja:zr-${i + 1}`, art: 'verwechselbar', von: id(a!), nach: id(b!) })),
    { id: 'ja:zs-1', art: 'andere_schrift', von: id('あ'), nach: id('ア') },
  );
  p.medien.push(...zeichen.filter((z) => !z.fachdaten!.nurImWort).map((z, i) => ({ id: `ja:za-${i + 1}`, art: 'ton' as const, zu: z.id, datei: `audio/z-${i + 1}.mp3`, sha256: (5000 + i).toString(16).padStart(64, '0') })));
  const f = p.manifest.fach;
  f.arten.push(
    { art: 'zeichen', datei: 'zeichen', falscheAntwortenNach: ['fachdaten.schrift'], faehigkeiten: [{ id: 'lesen', leitend: true, frageAus: ['titel'], antwortAus: ['fachdaten.lesungen'], antwortsprache: 'romaji' }] },
    { art: 'kanalektion', datei: 'kanalektionen', faehigkeiten: [], rolle: 'information' },
    { art: 'lesewort', datei: 'lesewoerter', faehigkeiten: [], rolle: 'information' },
  );
  f.beziehungsarten.push({ art: 'andere_schrift', name: 'in der anderen Schrift', gerichtet: false, wirkung: null });
  f.bereiche = [
    { id: 'vokabeln', name: 'Vokabeln', haupt: true, umfasst: [{ art: 'wort', faehigkeiten: ['verstehen', 'abrufen', 'kanji_lesen'] }, { art: 'phrase', faehigkeiten: ['verstehen', 'abrufen'] }] },
    { id: 'schrift', name: 'Schrift', einheit: ['Zeichen', 'Zeichen'], minuten: 3, umfasst: [{ art: 'zeichen', faehigkeiten: ['lesen'] }] },
  ];
  return p;
}
