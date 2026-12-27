import type { Eintrag, Paket } from '../../src/core/types.ts';
import { japanisch } from './ja.ts';

const rb = (text: string, lesung: string | null = null) => ({ text, lesung });
type Form = [form: string, text: string, lesung: string];
const verb = (nr: string, titel: string, lesung: string, deutsch: string, beugung: string, f: Form[]): Eintrag => ({
  id: `ja:w-${nr}`, art: 'wort', position: 900 + Number(nr), titel, bedeutungen: [{ nr: 1, texte: [deutsch] }], ohne: [], antworten: {},
  fachdaten: { schreibungen: [titel], lesungen: [lesung], furigana: [rb(titel, lesung)], wortart: 'verb', beugung, formen: f.map(([form, text, l]) => ({ form, text, lesung: l })) },
});
const VERBEN: Eintrag[] = [
  verb('61', '飲む', 'のむ', 'trinken', 'godan', [['te', '飲んで', 'のんで'], ['koennen', '飲める', 'のめる'], ['masen', '飲みません', 'のみません']]),
  verb('62', '見る', 'みる', 'sehen', 'ichidan', [['te', '見て', 'みて'], ['koennen', '見られる', 'みられる'], ['masen', '見ません', 'みません']]),
  verb('63', '書く', 'かく', 'schreiben', 'godan', [['te', '書いて', 'かいて'], ['koennen', '書ける', 'かける'], ['masen', '書きません', 'かきません']]),
  verb('64', 'する', 'する', 'tun', 'suru', [['te', 'して', 'して'], ['koennen', 'できる', 'できる'], ['masen', 'しません', 'しません']]),
];
/** Die Verben, deren Formen in den Übungssätzen gefragt sind. */
const FORMEN: Record<string, Form[]> = {
  'ja:w-01': [['masu', '食べます', 'たべます'], ['masen', '食べません', 'たべません'], ['nai', '食べない', 'たべない'], ['te', '食べて', 'たべて'], ['koennen', '食べられる', 'たべられる']],
  'ja:w-24': [['nai', '高くない', 'たかくない'], ['ta', '高かった', 'たかかった']],
};

const thema = (nr: string, titel: string, stufe: number, mehr: Partial<Eintrag> & { formuebung?: unknown; tabelle?: [string, string, string][] } = {}): Eintrag => {
  const { formuebung, tabelle = [], ...rest } = mehr;
  return {
    id: `ja:g-${nr}`, art: 'grammatik', position: Number(nr), titel, kurzantwort: `Kurz ${nr}`, ohne: [],
    fachdaten: {
      muster: [titel], frage: [rb('Wie geht das?')], kurzantwort: [rb(`Kurz ${nr}`)], erklaerung: [rb('Eine Erklärung.')], aufbau: [[rb('飲', 'の'), rb('む')]],
      tabelle: tabelle.map(([a, l, z]) => ({ grundform: [rb(a, l)], ergebnis: [rb(z)], bedeutung: 'x' })), beispiele: [{ furigana: [rb('これ')], bedeutung: 'Das.' }],
      stufe, stufenname: `Stufe ${stufe}`, ...(formuebung ? { formuebung } : {}),
    },
    ...rest,
  };
};
interface U { vor?: string; nach?: string; ziel: string; lesung?: string; wort?: string; grundform?: string; hinweis?: string; falsch: string[]; auch?: string[]; dazu?: string }
const uebung = (nr: string, g: string, deutsch: string, u: U): Eintrag => ({
  id: `ja:u-${nr}`, art: 'uebung', bedeutungen: [{ nr: 1, texte: [deutsch] }],
  teile: [
    ...(u.dazu ? [{ text: 'Xワード', inhaltswort: true, eintrag: u.dazu, form: 'grundform' }] : []), ...(u.vor ? [{ text: u.vor, inhaltswort: false }] : []),
    { text: u.ziel, inhaltswort: false, eintrag: `ja:g-${g}`, haupt: true, luecke: true, fachdaten: { ...(u.lesung ? { furigana: u.lesung[0] === u.ziel[0] ? [rb(u.ziel)] : [rb(u.ziel[0]!, u.lesung.slice(0, u.lesung.length - u.ziel.length + 1)), rb(u.ziel.slice(1))] } : {}), ...(u.wort ? { wort: u.wort } : {}) } },
    { text: u.nach ?? '。', inhaltswort: false },
  ],
  fachdaten: { satzstufe: 1, vorgabe: { ...(u.grundform ? { grundform: [rb(u.grundform)] } : {}), ...(u.hinweis ? { text: u.hinweis } : {}) }, falscheLuecken: u.falsch, falscheBedeutungen: [`Nicht: ${deutsch}`, 'Etwas anderes.', 'Noch etwas anderes.'], ...(u.auch ? { auchMoeglich: u.auch } : {}) },
});
const dreimal = (ab: number, g: string, u: U): Eintrag[] => [0, 1, 2].map((i) => uebung(String(ab + i), g, `Satz ${ab + i}.`, { ...u, dazu: i ? 'ja:w-02' : undefined }));

/** Der ausgedachte Bestand mit einem Lernbereich Grammatik. */
export function mitGrammatik(): Paket {
  const p = japanisch();
  for (const e of p.eintraege) if (FORMEN[e.id]) e.fachdaten!.formen = FORMEN[e.id]!.map(([form, text, lesung]) => ({ form, text, lesung }));
  p.eintraege.push(
    ...VERBEN,
    thema('01', '～は: Thema des Satzes', 1), thema('02', 'Verneinen, aber höflich', 1),
    thema('03', 'て-Form', 1, { formuebung: { wortart: 'verb', form: 'te', stil: 'て-Form' }, tabelle: [['飲む', 'のむ', '飲んで'], ['見る', 'みる', '見て'], ['書く', 'かく', '書いて']] }),
    thema('04', 'können', 2, { formuebung: { wortart: 'verb', form: 'koennen', stil: 'können' }, tabelle: [['見る', 'みる', '見られる']] }),
    thema('05', 'Nur zum Lesen', 2, { ohne: ['anwenden'] }), thema('06', 'Adjektive', 2),
    ...dreimal(10, '01', { vor: '赤い猫', ziel: 'は', nach: '机の下です。', falsch: ['が', 'を', 'に'] }),
    ...dreimal(20, '02', { vor: '紙の魚は', ziel: '食べません', lesung: 'たべません', wort: 'ja:w-01', grundform: '食べる', hinweis: 'höflich', falsch: ['食べます', '食べるません', '食べませんでした'], auch: ['食べないです'] }),
    ...dreimal(30, '03', { ziel: '飲んで', lesung: 'のんで', wort: 'ja:w-61', grundform: '飲む', falsch: ['飲みて', '飲って', '飲むて'], nach: 'ください。' }),
    ...dreimal(40, '04', { vor: '丸い石が', ziel: '食べられません', lesung: 'たべられません', wort: 'ja:w-01', grundform: '食べる', falsch: ['食べません', '食べります', '食べられる'] }),
    ...dreimal(50, '05', { vor: 'あ、', ziel: 'だ', falsch: ['a', 'b', 'c'] }),
    ...dreimal(60, '06', { vor: '映画は', ziel: '高かったです', lesung: 'たかかったです', wort: 'ja:w-24', grundform: '高い', hinweis: 'höflich', falsch: ['高いでした', '高くです', '高かっです'] }),
  );
  p.beziehungen.push({ id: 'ja:r-g-1', art: 'verwechselbar', von: 'ja:g-01', nach: 'ja:g-02' });
  const f = p.manifest.fach;
  f.arten.push(
    { art: 'grammatik', datei: 'grammatik', faehigkeiten: [{ id: 'erkennen', frageAus: ['titel'], antwortAus: ['kurzantwort'], antwortsprache: 'de', leitend: true }, { id: 'anwenden', frageAus: ['kurzantwort'], antwortAus: ['fachdaten.muster'], antwortsprache: 'ja' }] },
    { art: 'uebung', datei: 'uebungen', faehigkeiten: [], rolle: 'kontext' },
  );
  f.bereiche = [
    { id: 'vokabeln', name: 'Vokabeln', haupt: true, umfasst: [{ art: 'wort', faehigkeiten: ['verstehen', 'abrufen', 'kanji_lesen'] }, { art: 'phrase', faehigkeiten: ['verstehen', 'abrufen'] }] },
    { id: 'grammatik', name: 'Grammatik', umfasst: [{ art: 'grammatik', faehigkeiten: ['erkennen', 'anwenden'] }], minuten: 4, neueEintraege: 1, neueFaehigkeiten: 1 },
  ];
  return p;
}
