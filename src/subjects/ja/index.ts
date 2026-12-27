import type { Linienregel } from '../../core/graph.ts';
import type { Fachmodul } from '../../core/modul.ts';
import { abstand } from '../../core/text.ts';
import type { Eintrag, Lernregeln, Teil } from '../../core/types.ts';
import { mische } from '../../core/zufall.ts';
import { wort } from './eigen.ts';
import * as grammatik from './grammatik.ts';
import { angleichen, langeVokale, mitFehlendemN, nurKana, romajiZuKana } from './kana.ts';
import { japanisch } from './pruefung.ts';
import * as schrift from './schrift.ts';

export interface Ruby {
  text: string;
  lesung: string | null;
}

interface Fachdaten {
  lesungen?: string[];
  schreibungen?: string[];
  furigana?: Ruby[];
  romaji?: string;
  formen?: { form: string; text: string; lesung: string }[];
}

const daten = (x: { fachdaten?: Record<string, unknown> }) => (x.fachdaten ?? {}) as Fachdaten;

/** Lesung eines Satzteils. Ohne Furigana ist der Text die Lesung. */
export const teilLesung = (t: Teil): string => daten(t).furigana?.map((r) => r.lesung ?? r.text).join('') ?? t.text;

export const regeln: Lernregeln = {
  typen: [
    { id: 'EINF', art: 'einfuehrung', sekunden: 20 },
    { id: 'MC-HOER', art: 'auswahl', sekunden: 8 },
    { id: 'MC-JP', art: 'auswahl', sekunden: 8 },
    { id: 'MC-LES', art: 'auswahl', sekunden: 8, braucht: ['kontext'], ersatz: 'MC-LES-WORT' },
    { id: 'MC-LES-WORT', art: 'auswahl', sekunden: 8 },
    { id: 'KACHELN', art: 'kacheln', sekunden: 12, braucht: ['kacheln'], ersatz: 'MC-JP' },
    { id: 'TIPP-DE', art: 'tippen', sekunden: 9, ohneTippen: 'AUFDECKEN' },
    { id: 'HOER-DE', art: 'tippen', sekunden: 9, braucht: ['ton'], ersatz: 'TIPP-DE', ohneTippen: 'AUFDECKEN' },
    { id: 'SATZ-DE', art: 'tippen', sekunden: 12, braucht: ['kontext'], ersatz: 'TIPP-DE', ohneTippen: 'AUFDECKEN' },
    { id: 'LUECKE', art: 'luecke', sekunden: 16, braucht: ['kontext'], ersatz: 'TIPP-JP', ohneTippen: 'AUFDECKEN', hinweisUnterS: 7 },
    { id: 'TIPP-JP', art: 'tippen', sekunden: 14, ohneTippen: 'AUFDECKEN' },
    { id: 'TIPP-LES', art: 'tippen', sekunden: 10, ohneTippen: 'AUFDECKEN' },
    { id: 'TIPP-LES-SATZ', art: 'tippen', sekunden: 10, braucht: ['kontext'], ersatz: 'TIPP-LES', ohneTippen: 'AUFDECKEN' },
    { id: 'AUFDECKEN', art: 'aufdecken', sekunden: 8 },
    ...grammatik.typen,
    ...schrift.typen,
  ],
  faehigkeiten: [
    {
      art: 'wort', faehigkeit: 'verstehen', oeffnet: 'einfuehrung',
      neu: { einfuehrung: 'EINF', uebung: ['MC-HOER'], erste: 'TIPP-DE' },
      stufen: [{ unterS: 3, typen: ['TIPP-DE'] }, { unterS: 7, typen: ['TIPP-DE', 'SATZ-DE'] }, { typen: ['HOER-DE', 'SATZ-DE', 'TIPP-DE'] }],
    },
    {
      art: 'wort', faehigkeit: 'abrufen', oeffnet: 'gekonnt',
      neu: { uebung: ['MC-JP', 'KACHELN'], erste: 'TIPP-JP' },
      stufen: [{ unterS: 7, typen: ['LUECKE'] }, { typen: ['TIPP-JP', 'LUECKE'] }],
    },
    {
      art: 'wort', faehigkeit: 'kanji_lesen', oeffnet: 'gekonnt',
      neu: { uebung: ['MC-LES'], erste: 'TIPP-LES' },
      stufen: [{ unterS: 7, typen: ['TIPP-LES-SATZ'] }, { typen: ['TIPP-LES-SATZ', 'TIPP-LES'] }],
    },
    {
      art: 'phrase', faehigkeit: 'verstehen', oeffnet: 'einfuehrung',
      neu: { einfuehrung: 'EINF', uebung: ['MC-HOER'], erste: 'AUFDECKEN' },
      stufen: [{ typen: ['AUFDECKEN'] }],
    },
    {
      art: 'phrase', faehigkeit: 'abrufen', oeffnet: 'gekonnt',
      neu: { uebung: ['KACHELN'], erste: 'TIPP-JP' },
      stufen: [{ typen: ['TIPP-JP'] }],
    },
    ...grammatik.faehigkeiten,
    ...schrift.faehigkeiten,
  ],
  startwerte: {},
  hoechstensNeu: { phrase: 1 },
  unbekanntVorGekonnt: 0,
  ohneKontextgrenze: ['grammatik'],
  // Vokabeln und Grammatik werden getrennt gelernt
  nurFuerZiel: ['uebung'],
  schleife: schrift.schleife,
};

const KLEIN = /[ぁぃぅぇぉゃゅょゎァィゥェォャュョー]/;
const moren = (s: string): string[] => [...s].reduce<string[]>((a, c) => { if (KLEIN.test(c) && a.length) a[a.length - 1] += c; else a.push(c); return a; }, []);
const FREMDE_KANA = [...'あいうかきくけこさしすせたちつてとなにのはまみもよらりるれわんがごじだでばぶ'];
const FREMDE_TEILE = ['は', 'が', 'を', 'に', 'で', 'も', 'の', 'と'];
const KATAKANA = /^[ァ-ヶー]+$/;

function kacheln(e: Eintrag, _faehigkeit: string, rnd: () => number): { loesung: string[]; angebot: string[] } | null {
  let loesung: string[], fremd: string[];
  if (e.teile?.length) {
    loesung = e.teile.map((t) => t.text.replace(/[。、？！?!〜～\s]/g, '')).filter(Boolean);
    fremd = FREMDE_TEILE;
  } else {
    const l = daten(e).lesungen?.[0]?.replace(/[〜～]/g, '') ?? '';
    loesung = moren(l);
    fremd = KATAKANA.test(l) ? FREMDE_KANA.map((c) => String.fromCharCode(c.charCodeAt(0) + 0x60)) : FREMDE_KANA;
  }
  if (loesung.length < 2 || loesung.length > 12) return null;
  const dazu = mische(fremd.filter((k) => !loesung.includes(k)), rnd).slice(0, 2);
  return { loesung, angebot: mische([...loesung, ...dazu], rnd) };
}

const kanjiIn = (s: string) => [...s].filter((c) => /\p{Script=Han}/u.test(c));
const lesung = (e: Eintrag) => angleichen(daten(e).lesungen?.[0] ?? '');

/** Tokyo statt Tōkyō: Viele tippen lange Vokale kurz. */
const ohneLaengen = (kana: string) => langeVokale(kana).replace(/ー/g, '');

const linien: Linienregel[] = [
  { id: 'baut_auf', name: 'Baut auf', gruppe: 'Aufbau', erklaerung: 'Vom Grundwort zu dem Wort, das daraus gebildet ist', quelle: 'baut_auf', namen: ['Baut darauf auf', 'Grundwort'], pfeil: 'vor', an: true, farbe: 1 },
  { id: 'verwandt', name: 'Verwandt', gruppe: 'Bedeutung', erklaerung: 'Gehört vom Sinn oder vom Wortstamm her zusammen', quelle: 'verwandt', an: true, farbe: 2 },
  { id: 'gegenteil', name: 'Gegenteil', gruppe: 'Bedeutung', erklaerung: 'Bedeutet das Gegenteil', quelle: 'gegenteil', an: true, farbe: 2, muster: 'strich' },
  { id: 'verbpaar', name: 'Verbpaar', gruppe: 'Aufbau', erklaerung: 'Dasselbe Geschehen, einmal von selbst und einmal von jemandem getan', quelle: 'verbpaar', an: true, farbe: 1, muster: 'strich' },
  { id: 'gleichklang', name: 'Gleichklang', gruppe: 'Verwechslung', erklaerung: 'Klingt gleich, heißt aber etwas anderes', quelle: 'gleichklang', an: true, farbe: 2, muster: 'punkt' },
  { id: 'verwechslung', name: 'Von dir verwechselt', gruppe: 'Verwechslung', erklaerung: 'Hast du beim Lernen schon verwechselt', quelle: 'verwechslung', an: true, farbe: 4, muster: 'strich' },
  { id: 'verwechselbar', name: 'Leicht zu verwechseln', gruppe: 'Verwechslung', erklaerung: 'Sieht ähnlich aus oder klingt ähnlich', quelle: 'verwechselbar', an: false, farbe: 4, muster: 'punkt' },
  { id: 'aehnlich', name: 'Ähnliche Bedeutung', gruppe: 'Bedeutung', erklaerung: 'Bedeutet fast dasselbe', quelle: 'nicht_als_falsche_antwort', an: false, farbe: 1, muster: 'punkt' },
  { id: 'kanji', name: 'Kanji', gruppe: 'Aufbau', erklaerung: 'Mit welchen Kanji das Wort geschrieben wird', quelle: 'enthaelt', vonArt: 'wort', namen: ['Kanji', 'Wörter damit'], an: false, farbe: 3 },
  { id: 'bestandteile', name: 'Bestandteile', gruppe: 'Aufbau', erklaerung: 'Aus welchen Teilen ein Kanji besteht', quelle: 'enthaelt', vonArt: 'kanji', namen: ['Bestandteile', 'Steckt in'], an: false, mit: 'kanji', farbe: 3, muster: 'strich' },
  { id: 'thema', name: 'Thema', gruppe: 'Bedeutung', erklaerung: 'Zu welchem Thema das Wort gehört', quelle: 'thema', namen: ['Thema', 'Wörter'], an: false, farbe: 3, muster: 'punkt' },
  { id: 'satz', name: 'Beispielsatz', gruppe: 'Bedeutung', erklaerung: 'In welchen Beispielsätzen das Wort vorkommt', quelle: 'kontext', an: false, farbe: 3, muster: 'punkt' },
];

export const ja: Fachmodul = {
  id: 'ja',
  regeln,
  linien,
  pruefregeln: { ja: japanisch, romaji: schrift.romaji },
  schleife: schrift.wortregeln,
  teilAntworten: (t, was) => [...new Set(was.map((w) => (w === 'lesung' ? teilLesung(t) : t.text)))],
  formen: (e) => (daten(e).formen ?? []).map((f) => ({ form: f.form, texte: [f.text, f.lesung] })),
  kacheln,
  form: grammatik.form,
  soll: (s, a) => (a.eintrag.art === 'zeichen' ? schrift.soll : grammatik.soll)(s, a),
  inEinfuehrung: grammatik.inEinfuehrung,
  pruefe: (p) => [...grammatik.pruefeDaten(p), ...schrift.pruefeDaten(p)],
  eigenformen: [wort],
  ungenauHinweis: { kanji_lesen: 'Diese Lesung gibt es auch, hier ist eine andere gemeint.' },
  aehnlichkeit: (a, b) => {
    const x = lesung(a), y = lesung(b), l = Math.max(x.length, y.length);
    return l ? 1 - abstand(x, y) / l : 0;
  },
  rangfolge: {
    // Lesungen ähnlicher Länge, bevorzugt von Wörtern mit gemeinsamem Kanji
    kanji_lesen: (a, b) => {
      const k = kanjiIn(b.titel ?? '');
      if (!k.length || lesung(a) === lesung(b)) return -1;
      const gemeinsam = kanjiIn(a.titel ?? '').some((c) => k.includes(c));
      return (gemeinsam ? 1 : 0) + 1 / (1 + Math.abs(lesung(a).length - lesung(b).length));
    },
  },
  suchtexte: (e) => { if (e.art === 'grammatik') return grammatik.suchtexte(e); const d = daten(e); return [...(d.lesungen ?? []), ...(d.lesungen ?? []).flatMap((x) => { const k = angleichen(x); return [k, ohneLaengen(k)]; }), ...(d.schreibungen ?? []), d.romaji ?? '']; },
  suchfrage: (text) => [angleichen(romajiZuKana(text.toLowerCase())), mitFehlendemN(text)].filter(nurKana).flatMap((k) => [k, ohneLaengen(k)]),
};
