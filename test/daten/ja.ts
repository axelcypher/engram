import type { Beziehung, Eintrag, Medium, Paket, Teil } from '../../src/core/types.ts';

/** Kleiner, für die Tests ausgedachter Bestand. */
type W = [nr: string, titel: string, lesung: string, deutsch: string | string[][], mehr?: Partial<Eintrag> & { wortart?: string; formen?: [string, string, string][] }];

const WOERTER: W[] = [
  ['01', '食べる', 'たべる', 'essen', { wortart: 'verb', formen: [['masu', '食べます', 'たべます']] }],
  ['02', '新聞', 'しんぶん', 'Zeitung'],
  ['03', '切手', 'きって', 'Briefmarke'],
  ['04', 'おばあさん', 'おばあさん', 'Großmutter', { antworten: { verstehen: ['Oma'] } }],
  ['05', 'おばさん', 'おばさん', 'Tante'],
  ['06', 'コーヒー', 'コーヒー', 'Kaffee'],
  ['07', '友達', 'ともだち', 'Freund'],
  ['08', 'こんにちは', 'こんにちは', 'Guten Tag', { antworten: { abrufen: ['こんにちわ'] } }],
  ['09', 'こんな', 'こんな', 'so ein'],
  ['10', '恋愛', 'れんあい', 'Liebe'],
  ['11', '本屋', 'ほんや', 'Buchladen'],
  ['12', '鼻血', 'はなぢ', 'Nasenbluten'],
  ['13', '続く', 'つづく', 'weitergehen', { wortart: 'verb' }],
  ['14', '東京', 'とうきょう', 'Tokio'],
  ['15', '橋', 'はし', 'Brücke'],
  ['16', '箸', 'はし', 'Essstäbchen'],
  ['17', '開ける', 'あける', 'öffnen', { wortart: 'verb' }],
  ['18', '開く', 'あく', 'sich öffnen', { wortart: 'verb', formen: [['masu', '開きます', 'あきます']], ungenau: { kanji_lesen: ['ひらく', 'ひらきます'] } }],
  ['19', '通り', 'とおり', 'Straße'],
  ['20', 'これ', 'これ', 'das hier'],
  ['21', 'ここ', 'ここ', 'hier'],
  ['22', '借りる', 'かりる', [['sich ausleihen', 'sich leihen']], { wortart: 'verb', ungenau: { verstehen: ['leihen', 'ausleihen'] } }],
  ['23', '貸す', 'かす', 'verleihen', { wortart: 'verb', ungenau: { verstehen: ['leihen'] } }],
  ['24', '高い', 'たかい', [['teuer'], ['hoch']], { wortart: 'adjektiv' }],
  ['25', '行く', 'いく', 'gehen', { wortart: 'verb', formen: [['masu', '行きます', 'いきます']], antworten: { abrufen: ['ゆく'], kanji_lesen: ['ゆく'] }, ungenau: { kanji_lesen: ['ゆきます'] } }],
  ['26', '明日', 'あした', 'morgen', { antworten: { kanji_lesen: ['あす'], abrufen: ['あす'] } }],
  ['27', '後', 'あと', 'danach'],
  ['28', '後ろ', 'うしろ', 'hinten'],
  ['29', '桜んぼ', 'さくらんぼ', 'Kirsche'],
  ['30', '教会', 'きょうかい', 'Kirche'],
  ['31', '家', 'いえ', 'Haus'],
  ['32', '山', 'やま', 'Berg'],
  ['33', 'パーティー', 'パーティー', 'Feier'],
  ['34', 'Tシャツ', 'ティーシャツ', 'T-Shirt', { antworten: { abrufen: ['Tシャツ'] } }],
  ['35', '住まい', 'すまい', 'Haus'],
];

const KANJI = /\p{Script=Han}/u;

function wort([nr, titel, lesung, deutsch, mehr = {}]: W, position: number): Eintrag {
  const { wortart = 'nomen', formen = [], ...rest } = mehr;
  const sinne = typeof deutsch === 'string' ? [[deutsch]] : deutsch;
  return {
    id: `ja:w-${nr}`, art: 'wort', position, titel,
    bedeutungen: sinne.map((texte, i) => ({ nr: i + 1, texte })),
    ohne: KANJI.test(titel) ? [] : ['kanji_lesen'], antworten: {},
    fachdaten: { schreibungen: [titel], lesungen: [lesung], furigana: [{ text: titel, lesung: KANJI.test(titel) ? lesung : null }], wortart, formen: formen.map(([form, text, l]) => ({ form, text, lesung: l })) },
    ...rest,
  };
}

const t = (text: string, eintrag?: string, mehr: Partial<Teil> & { lesung?: string } = {}): Teil => {
  const { lesung, ...rest } = mehr;
  return { text, inhaltswort: !!eintrag, ...(eintrag ? { eintrag: `ja:w-${eintrag}`, form: 'grundform' } : {}), ...(lesung ? { fachdaten: { furigana: [{ text, lesung }] } } : {}), ...rest };
};
const satz = (nr: string, deutsch: string, teile: Teil[]): Eintrag => ({ id: `ja:s-${nr}`, art: 'satz', bedeutungen: [{ nr: 1, texte: [deutsch] }], teile });

export function japanisch(): Paket {
  const eintraege: Eintrag[] = [
    ...WOERTER.map(wort),
    { id: 'ja:p-01', art: 'phrase', position: 2, titel: 'これ、ください。', bedeutungen: [{ nr: 1, texte: ['Das nehme ich.'] }], situation: 'Einkaufen', teile: [t('これ', '20'), t('、'), t('ください'), t('。')], fachdaten: { lesungen: ['これ、ください。'] } },
    ...([['02', '水、ください。', 'みず、ください。', 'Ich hätte gern Wasser.'], ['03', '駅はどこですか。', 'えきはどこですか。', 'Wo ist der Bahnhof?'], ['04', 'ありがとう。', 'ありがとう。', 'Danke.']] as const).map(
      ([nr, titel, lesung, deutsch]): Eintrag => ({ id: `ja:p-${nr}`, art: 'phrase', position: 40, titel, bedeutungen: [{ nr: 1, texte: [deutsch] }], situation: 'Einkaufen', teile: [t(titel)], fachdaten: { lesungen: [lesung] } })),
    satz('01', 'Ich esse zu Hause.', [t('家', '31', { lesung: 'いえ' }), t('で'), t('食べます', '01', { form: 'masu', haupt: true, luecke: true, lesung: 'たべます' }), t('。')]),
    satz('02', 'Das Fenster öffnet sich.', [t('まどが'), t('開きます', '18', { form: 'masu', haupt: true, luecke: true, lesung: 'あきます' })]),
    satz('03', 'Der Berg ist hoch.', [t('山', '32', { lesung: 'やま' }), t('は'), t('高い', '24', { haupt: true, luecke: true, sinn: 2, lesung: 'たかい' }), t('です。')]),
    satz('04', 'Mein Freund geht morgen.', [t('友達', '07', { lesung: 'ともだち' }), t('は'), t('明日', '26', { lesung: 'あした' }), t('行きます', '25', { form: 'masu', haupt: true, luecke: true, lesung: 'いきます' })]),
    { id: 'ja:t-1', art: 'thema', titel: 'Alltag', position: 1 },
    { id: 'ja:t-2', art: 'thema', titel: 'Ort', position: 2 },
  ];
  const b = (art: string, von: string, nach: string, i: number): Beziehung => ({ id: `ja:r-${art}-${i}`, art, von, nach });
  const beziehungen = [
    ...WOERTER.map(([nr], i) => b('thema', `ja:w-${nr}`, i % 2 ? 'ja:t-1' : 'ja:t-2', i)),
    b('verwechselbar', 'ja:w-29', 'ja:w-30', 1),
    b('nicht_als_falsche_antwort', 'ja:w-31', 'ja:w-19', 1),
  ];
  const medien: Medium[] = WOERTER.map(([nr], i) => ({ id: `ja:a-${nr}`, art: 'ton', zu: `ja:w-${nr}`, datei: `audio/${nr}.mp3`, sha256: i.toString(16).padStart(64, '0') }));
  const alle = (datei: string) => ({ datei: `${datei}.json`, anzahl: 0 });
  return {
    eintraege, beziehungen, medien,
    manifest: {
      schema: 'lernapp/manifest', schemaVersion: 2, datenVersion: 'test', dateien: { woerter: alle('woerter') },
      fach: {
        id: 'ja', name: 'Japanisch', ausgangssprache: 'de', lueckenantwort: ['text', 'lesung'], kontextregel: { hoechstensUnbekannt: 1 },
        arten: [
          {
            art: 'wort', datei: 'woerter', falscheAntwortenNach: ['relation:thema', 'fachdaten.wortart'],
            faehigkeiten: [
              { id: 'verstehen', frageAus: ['fachdaten.lesungen', 'medien.ton'], antwortAus: ['bedeutungen'], antwortsprache: 'de', leitend: true },
              { id: 'abrufen', frageAus: ['bedeutungen'], antwortAus: ['fachdaten.lesungen', 'fachdaten.schreibungen'], antwortsprache: 'ja' },
              { id: 'kanji_lesen', frageAus: ['titel'], antwortAus: ['fachdaten.lesungen'], antwortsprache: 'ja' },
            ],
          },
          {
            art: 'phrase', datei: 'phrasen', falscheAntwortenNach: ['situation'],
            faehigkeiten: [
              { id: 'verstehen', frageAus: ['medien.ton', 'titel'], antwortAus: ['bedeutungen'], antwortsprache: 'de', leitend: true },
              { id: 'abrufen', frageAus: ['bedeutungen', 'situation'], antwortAus: ['fachdaten.lesungen', 'titel'], antwortsprache: 'ja' },
            ],
          },
          { art: 'satz', datei: 'saetze', faehigkeiten: [], rolle: 'kontext' },
          { art: 'thema', datei: 'themen', faehigkeiten: [], rolle: 'gruppe' },
        ],
        beziehungsarten: [
          { art: 'thema', name: 'gehört zum Thema', gerichtet: true, wirkung: null },
          { art: 'verwechselbar', name: 'leicht zu verwechseln', gerichtet: false, wirkung: 'bevorzugte_falsche_antwort' },
          { art: 'nicht_als_falsche_antwort', name: 'ähnliche Bedeutung', gerichtet: false, wirkung: 'sperrt_falsche_antwort' },
        ],
      },
    },
  };
}
