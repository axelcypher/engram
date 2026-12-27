import { alsBedeutungen, alsListe, LEER, type Eigenform, type Werte } from '../../core/eigen.ts';
import { EIGENE_FORM, type Eintrag } from '../../core/types.ts';
import { angleichen, langeVokale, romajiZuKana } from './kana.ts';

interface Ruby { text: string; lesung: string | null }
const KANJI = /\p{Script=Han}|[々〆ヶ]/u, KANA = /^[ぁ-ゖァ-ヺー・〜～ 　]+$/;
const d = (e: Eintrag) => (e.fachdaten ?? {}) as { lesungen?: string[]; schreibungen?: string[]; furigana?: Ruby[]; wortart?: string };

/** Rōmaji wird Kana, Kana bleibt, wie es ist. */
const alsKana = (s = ''): string => { const t = s.normalize('NFKC').replace(/~/g, '〜').trim(); return /[a-zāīūēōâîûêô]/i.test(t) ? romajiZuKana(t.toLowerCase()) : t; };

/** Lesung nur über den Kanji: Kana am Anfang und am Ende, die in beiden stehen, bleiben ohne. */
export function furigana(text: string, lesung: string): Ruby[] {
  if (!KANJI.test(text)) return [{ text, lesung: null }];
  const t = [...text], l = [...lesung];
  let a = 0, z = 0;
  while (a < t.length && a < l.length && !KANJI.test(t[a]!) && angleichen(t[a]!) === angleichen(l[a]!)) a++;
  while (z < t.length - a && z < l.length - a && !KANJI.test(t.at(-1 - z)!) && angleichen(t.at(-1 - z)!) === angleichen(l.at(-1 - z)!)) z++;
  const mitte = l.slice(a, l.length - z).join('');
  if (!mitte) return [{ text, lesung }];
  const ohne = (x: string[]): Ruby[] => (x.length ? [{ text: x.join(''), lesung: null }] : []);
  return [...ohne(t.slice(0, a)), { text: t.slice(a, t.length - z).join(''), lesung: mitte }, ...ohne(t.slice(t.length - z))];
}

const WORTARTEN: [string, string][] = [
  ['nomen', 'Nomen'], ['verb', 'Verb'], ['adjektiv', 'Adjektiv'], ['adverb', 'Adverb'], ['ausdruck', 'Ausdruck'], ['pronomen', 'Pronomen'], ['fragewort', 'Fragewort'], ['zahl', 'Zahl'],
  ['zaehlwort', 'Zählwort'], ['konjunktion', 'Konjunktion'], ['partikel', 'Partikel'], ['nachsilbe', 'Nachsilbe'], ['vor_nomen', 'vor Nomen'], ['sonstiges', 'Sonstiges'],
];
const BEUGT = new Set(['verb', 'adjektiv']);

/** Wie das Wort anfängt und was auf den Anfang folgen darf. */
function stamm(e: Eintrag, s: string): { anfang: string; weiter: RegExp } | undefined {
  if (!BEUGT.has(d(e).wortart ?? '') || !/[ぁ-ゖ]$/.test(s)) return undefined;
  const suru = d(e).wortart === 'verb' && s.endsWith('する'), anfang = s.slice(0, suru ? -2 : -1);
  // Ein einzelnes Kana ist zu wenig, um ein Wort zu erkennen
  return KANJI.test(anfang) || anfang.length > 1 ? { anfang, weiter: suru ? /^[しすさせ][ぁ-ゖ]*/ : /^[ぁ-ゖ]*/ } : undefined;
}
const schreibweisen = (e: Eintrag) => [...new Set([e.titel ?? '', ...(d(e).schreibungen ?? []), ...(d(e).lesungen ?? [])])].filter((s) => s && s !== LEER);
const klang = (s: string) => langeVokale(angleichen(s));
const ueberschneidet = (a: string[] = [], b: string[] = []) => { const x = new Set(a.map(klang).filter(Boolean)); return b.some((s) => x.has(klang(s))); };

export const wort: Eigenform = {
  art: 'wort',
  name: 'Wort',
  beispiel: 'Übersetzung',
  felder: [
    { id: 'lesung', name: 'Lesung', hinweis: 'In Kana oder Rōmaji. Rōmaji wird zu Hiragana, Katakana bitte direkt schreiben.', lang: 'ja', pflicht: true },
    { id: 'bedeutung', name: 'Bedeutung', hinweis: 'Kommas trennen Synonyme, Strichpunkte verschiedene Bedeutungen.', pflicht: true },
    { id: 'schreibung', name: 'Schreibung mit Kanji', hinweis: 'Nur, wenn es eine gibt.', lang: 'ja' },
    { id: 'wortart', name: 'Wortart', werte: WORTARTEN },
    { id: 'auch', name: 'Auch richtig', hinweis: 'Weitere deutsche Antworten, mit Kommas getrennt.' },
  ],
  vorschau: (feld, w) => { const k = feld === 'lesung' ? alsKana(w.lesung) : ''; return k && k !== w.lesung?.trim() && KANA.test(k) ? k : undefined; },
  baue: (w: Werte) => {
    const lesung = alsKana(w.lesung), titel = w.schreibung?.normalize('NFKC').trim() || lesung, bedeutungen = alsBedeutungen(w.bedeutung), fehler: Record<string, string> = {};
    if (!lesung) fehler.lesung = 'Bitte ausfüllen.';
    else if (!KANA.test(lesung)) fehler.lesung = 'Hier geht nur Kana oder Rōmaji.';
    if (!bedeutungen.length) fehler.bedeutung = 'Bitte ausfüllen.';
    if (Object.keys(fehler).length) return { fehler };
    const auch = alsListe(w.auch), antworten: Record<string, string[]> = auch.length ? { verstehen: auch } : {};
    return {
      wert: {
        titel, bedeutungen, antworten, ohne: KANJI.test(titel) ? [] : ['kanji_lesen'],
        fachdaten: { schreibungen: [titel], lesungen: [lesung], furigana: furigana(titel, lesung), wortart: w.wortart || 'sonstiges', formen: [] },
      },
    };
  },
  vorbelegt: (text) => ({ [KANJI.test(text) ? 'schreibung' : /[ぁ-ヺ]/.test(text) ? 'lesung' : 'bedeutung']: text }),
  schluessel: (e) => (d(e).lesungen ?? []).map(klang),
  doppelt: (a, b) => {
    const s = ueberschneidet([a.titel ?? '', ...(d(a).schreibungen ?? [])], [b.titel ?? '', ...(d(b).schreibungen ?? [])]), l = ueberschneidet(d(a).lesungen, d(b).lesungen);
    return s && l ? 'gleich' : s || l ? 'aehnlich' : undefined;
  },
  findeIn: (e, text) => {
    for (const s of schreibweisen(e)) if (text.includes(s)) return s;
    for (const s of schreibweisen(e)) {
      const st = stamm(e, s), i = st ? text.indexOf(st.anfang) : -1, rest = st && i >= 0 && st.weiter.exec(text.slice(i + st.anfang.length))?.[0];
      if (typeof rest === 'string') return st!.anfang + rest;
    }
    return undefined;
  },
  teil: (e, text, lesung) => {
    const l = d(e).lesungen?.[0] ?? '', titel = e.titel ?? '';
    if (text === titel || schreibweisen(e).includes(text)) return { form: 'grundform', fachdaten: { furigana: text === titel ? (d(e).furigana ?? furigana(titel, l)) : KANJI.test(text) ? furigana(text, l) : [{ text, lesung: null }] } };
    if (!KANJI.test(text)) return { form: EIGENE_FORM };
    if (lesung) {
      const k = alsKana(lesung), ende = /[ぁ-ヺー]*$/.exec(text)![0];
      if (!KANA.test(k)) return 'Hier geht nur Kana oder Rōmaji.';
      return angleichen(k).endsWith(angleichen(ende)) && k.length > ende.length ? { form: EIGENE_FORM, fachdaten: { furigana: furigana(text, k) } } : `Das passt nicht zu „${text}“.`;
    }
    return `Wie liest man „${text}“ hier?`;
  },
};
