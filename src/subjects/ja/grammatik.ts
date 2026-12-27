import type { Inhalt } from '../../core/inhalt.ts';
import type { Fachmodul } from '../../core/modul.ts';
import type { Pruefung, Soll } from '../../core/pruefung.ts';
import type { Aufgabentyp, Eintrag, Faehigkeitsregel, Paket } from '../../core/types.ts';
import { mische } from '../../core/zufall.ts';
import type { Ruby } from './index.ts';
import { angleichen, gleicherKlang, langeVokale, lesarten, ohneDakuten } from './kana.ts';

/** Welche Form gelernter Wörter ein Thema übt. */
export interface Formuebung {
  wortart: string;
  form: string;
  /** Steht hinter der Form, zum Beispiel ください. */
  anhang?: string;
  /** Hinweis neben der Frage, zum Beispiel „höflich“. */
  stil?: string;
  nurMitForm?: string;
  ausser?: string[];
}

export interface Tabellenzeile { grundform: Ruby[]; ergebnis: Ruby[]; bedeutung?: string }

export const themendaten = (e: Eintrag) => (e.fachdaten ?? {}) as {
  frage?: Ruby[]; kurzantwort?: Ruby[]; erklaerung?: Ruby[]; aufbau?: Ruby[][]; tabelle?: Tabellenzeile[]; beispiele?: { furigana: Ruby[]; bedeutung: string }[];
  muster?: string[]; stufe?: number; stufenname?: string; formuebung?: Formuebung;
};
export const uebungsdaten = (e: Eintrag) => (e.fachdaten ?? {}) as { vorgabe?: { grundform?: Ruby[]; text?: string }; falscheLuecken?: string[]; auchMoeglich?: string[] };
export const wortdaten = (e: Eintrag) => (e.fachdaten ?? {}) as { lesungen?: string[]; wortart?: string; beugung?: string; formen?: { form: string; text: string; lesung: string }[] };

export const typen: Aufgabentyp[] = [
  { id: 'EINF-GR', art: 'einfuehrung', sekunden: 45 },
  { id: 'MC-GR', art: 'auswahl', sekunden: 10, braucht: ['kontext', 'falscheTexte'], falscheAus: 'falscheBedeutungen', ersatz: 'SATZ-GR' },
  { id: 'SATZ-GR', art: 'aufdecken', sekunden: 12, braucht: ['kontext'], ersatz: 'THEMA-GR' },
  { id: 'MC-LUECKE-GR', art: 'auswahl', sekunden: 10, luecke: true, braucht: ['kontext', 'falscheTexte'], falscheAus: 'falscheLuecken', ersatz: 'LUECKE-GR' },
  { id: 'LUECKE-GR', art: 'luecke', sekunden: 16, braucht: ['kontext'], ersatz: 'THEMA-GR', ohneTippen: 'LUECKE-GR-AUF' },
  { id: 'LUECKE-GR-AUF', art: 'aufdecken', sekunden: 10, luecke: true, braucht: ['kontext'], ersatz: 'THEMA-GR' },
  { id: 'FORM', art: 'tippen', sekunden: 12, braucht: ['form'], ersatz: 'LUECKE-GR', ohneTippen: 'FORM-AUF' },
  { id: 'FORM-AUF', art: 'aufdecken', sekunden: 8, braucht: ['form'], ersatz: 'LUECKE-GR-AUF' },
  { id: 'THEMA-GR', art: 'aufdecken', sekunden: 12 },
];

export const faehigkeiten: Faehigkeitsregel[] = [
  { art: 'grammatik', faehigkeit: 'erkennen', oeffnet: 'einfuehrung', neu: { einfuehrung: 'EINF-GR', uebung: ['MC-GR'], erste: 'SATZ-GR' }, stufen: [{ typen: ['SATZ-GR'] }] },
  {
    art: 'grammatik', faehigkeit: 'anwenden', oeffnet: 'gekonnt', runde: 3,
    neu: { uebung: ['MC-LUECKE-GR'], erste: 'LUECKE-GR' },
    // Themen ohne Formübung nehmen für FORM weitere Lücken
    stufen: [{ unterS: 7, typen: ['FORM', 'FORM', 'LUECKE-GR'] }, { typen: ['FORM', 'LUECKE-GR', 'LUECKE-GR'] }],
  },
];

/** Lesung über den Kanji, die Kana davor und danach stehen für sich. */
export function furigana(geschrieben: string, gelesen?: string): Ruby[] {
  if (!gelesen || geschrieben === gelesen) return [{ text: geschrieben, lesung: null }];
  const a = [...geschrieben], b = [...gelesen];
  let vor = 0, nach = 0;
  while (vor < Math.min(a.length, b.length) - 1 && a[vor] === b[vor]) vor++;
  while (nach < Math.min(a.length, b.length) - vor - 1 && a.at(-1 - nach) === b.at(-1 - nach)) nach++;
  const ohne = (t: string[]): Ruby[] => (t.length ? [{ text: t.join(''), lesung: null }] : []);
  return [...ohne(a.slice(0, vor)), { text: a.slice(vor, a.length - nach).join(''), lesung: b.slice(vor, b.length - nach).join('') }, ...ohne(a.slice(a.length - nach))];
}

const text = (r: Ruby[] = []) => r.map((x) => x.text).join('');

/** „höflich“ oder „verneint“ allein ließe offen, welche der Formen gemeint ist. */
const HOEFLICH: Record<string, string> = { masen: 'höflich verneint', mashita: 'höflich, Vergangenheit', masendeshita: 'höflich verneint, Vergangenheit' };
const LOCKER: Record<string, string> = { nai: 'locker verneint', ta: 'locker, Vergangenheit', nakatta: 'locker verneint, Vergangenheit' };
const STIL = /höflich|locker/;
const genau = (u: Formuebung): string | undefined => (u.anhang ? undefined : u.stil === 'höflich' ? HOEFLICH[u.form] : u.stil && !STIL.test(u.stil) ? LOCKER[u.form] : undefined) ?? u.stil;
/** Was neben der Grundform steht. Ohne eigene Angabe sagt es der deutsche Teil des Titels, denn das Muster wäre schon die Lösung. */
export const vorgabeText = (e: Eintrag, inhalt: Inhalt): string => {
  const u = themendaten(e).formuebung!, sinn = u.anhang && e.titel?.split(': ')[1];
  return genau(u) ?? (sinn ? `${/か$/.test(u.anhang!) ? 'höflich fragen: ' : /(ます|です|ください)$/.test(u.anhang!) ? 'höflich, ' : ''}${sinn}` : (inhalt.fach.formen?.find((f) => f.form === u.form)?.name ?? u.form));
};

const formVon = (w: Eintrag, f: string) => wortdaten(w).formen?.find((x) => x.form === f);
/** Die verlangte Form dieses Worts, geschrieben und gelesen. */
export const formen = (u: Formuebung, w: Eintrag): string[] => { const f = formVon(w, u.form); return f ? [f.text, f.lesung].map((t) => t + (u.anhang ?? '')) : []; };

/** Wörter, die gleich gebeugt werden. 行く fällt bei て und た aus der Reihe. */
const gruppe = (e: Eintrag): string => { const d = wortdaten(e), l = d.lesungen?.[0] ?? ''; return e.titel === '行く' ? 'iku' : d.beugung === 'godan' ? `godan-${l.slice(-1)}` : (d.beugung ?? ''); };

/** Ab so vielen gekonnten Wörtern reichen die eigenen, sonst kommen die aus der Tabelle der Lektion dazu. */
const GENUG_WOERTER = 5;

export const form: NonNullable<Fachmodul['form']> = (e, { inhalt, gekonnt, bisher }, rnd) => {
  const u = themendaten(e).formuebung;
  if (!u) return null;
  const passt = (w: Eintrag) => w.art === 'wort' && !w.entfallen && !w.eigen && wortdaten(w).wortart === u.wortart && !!formVon(w, u.form) && !u.ausser?.includes(w.id) && (!u.nurMitForm || !!formVon(w, u.nurMitForm));
  const alle = [...inhalt.eintraege.values()].filter(passt);
  let auswahl = alle.filter((w) => gekonnt(w.id));
  if (auswahl.length < GENUG_WOERTER) { const lektion = new Set(themendaten(e).tabelle?.map((z) => text(z.grundform))); auswahl = [...new Set([...auswahl, ...alle.filter((w) => lektion.has(w.titel ?? ''))])]; }
  if (!auswahl.length) return null;
  // Zuerst eine Gruppe, die zuletzt falsch war, dann die am längsten nicht geübte
  const zuletzt = new Map<string, { nr: number; richtig: boolean }>(), benutzt = new Map<string, number>();
  bisher.forEach((b, nr) => { const w = inhalt.eintrag(b.kontext); if (w?.art === 'wort') { zuletzt.set(gruppe(w), { nr, richtig: b.richtig }); benutzt.set(w.id, nr); } });
  const rang = (w: Eintrag) => { const z = zuletzt.get(gruppe(w)); return !z ? -1 : z.richtig ? z.nr : z.nr - 1000; };
  const letztes = bisher.at(-1)?.kontext;
  // Dasselbe Wort nicht zweimal hintereinander; je Gruppe nur eines, sonst gewänne die größte
  const eins = new Map<string, Eintrag>();
  for (const w of mische(auswahl, rnd).sort((a, b) => Number(a.id === letztes) - Number(b.id === letztes) || (benutzt.get(a.id) ?? -1) - (benutzt.get(b.id) ?? -1))) if (!eins.has(gruppe(w))) eins.set(gruppe(w), w);
  const w = [...eins.values()].sort((a, b) => Number(a.id === letztes) - Number(b.id === letztes) || rang(a) - rang(b))[0]!;
  return { wort: w.id, loesungen: formen(u, w) };
};

/** Falsche Formen stehen ohne Lesung im Kartensatz. Gelesen werden sie wie die Form des Worts, sonst wie ihre Kanji im Satz und in der Vorgabe. */
function mitLesung(texte: string[] = [], wort: Eintrag | undefined, ...ruby: Ruby[][]): string[] {
  const bekannt = new Map((wort && wortdaten(wort).formen)?.map((f) => [f.text, f.lesung]));
  return texte.flatMap((t) => [t, bekannt.get(t) ?? t, ...ruby.map((zeile) => zeile.reduce((s, r) => (r.lesung ? s.replaceAll(r.text, r.lesung) : s), t))]);
}

export const soll: NonNullable<Fachmodul['soll']> = (s, { inhalt, eintrag, kontext, teil, form: frage }) => {
  if (eintrag.art !== 'grammatik' || (!teil && !frage)) return s;
  const wort = inhalt.eintrag(frage?.wort ?? (teil?.fachdaten?.wort as string | undefined) ?? ''), d = kontext && uebungsdaten(kontext), ruby = [(teil?.fachdaten?.furigana as Ruby[] | undefined) ?? [], d?.vorgabe?.grundform ?? []];
  const loesungen = frage?.loesungen ?? inhalt.modul.teilAntworten!(teil!, ['text', 'lesung']);
  // Selbst Akzeptiertes gilt nur für diesen Satz oder dieses Wort, nicht für das ganze Thema
  const eigene = [...(inhalt.ueber.akzeptiert.get(`${eintrag.id}|${s.faehigkeit}`)?.values() ?? [])].filter((x) => x.kontext === (frage?.wort ?? kontext?.id)).map((x) => x.text);
  return {
    ...s, eigene, akzeptiert: [...new Set([...loesungen, ...eigene])], ungenau: [], andererSinn: [],
    formen: wort ? [wort.titel ?? '', ...(wortdaten(wort).lesungen ?? []), ...(wortdaten(wort).formen ?? []).flatMap((f) => [f.text, f.lesung])] : [],
    falsch: mitLesung(d?.falscheLuecken, wort, ...ruby), auchMoeglich: mitLesung(d?.auchMoeglich, wort, ...ruby),
    // Ein Fehler zählt für das Thema, nie für ein Wort
    finde: () => [], passtAuch: () => false,
  };
};

const GESPROCHEN: Record<string, string> = { は: 'わ', へ: 'え', を: 'お' };
const gesprochen = (s: string) => s.replace(/[はへを]$/, (c) => GESPROCHEN[c]!);
/** じゃ und では sind gleichwertig. */
const einheitlich = (s: string) => angleichen(s).replace(/では(?=.)/g, 'じゃ');
/** Angehängte Verben und ihre lockeren Formen: Grundform, verneint, Vergangenheit. */
const HILFSVERBEN: [RegExp, string, string, string][] = [
  [/([てで])い$/, 'いる', 'いない', 'いた'], [/(が|も|て)あり$/, 'ある', 'ない', 'あった'], [/()でき$/, 'できる', 'できない', 'できた'], [/([てで])み$/, 'みる', 'みない', 'みた'], [/([てで])おき$/, 'おく', 'おかない', 'おいた'],
  [/([てで])くれ$/, 'くれる', 'くれない', 'くれた'], [/([てで])あげ$/, 'あげる', 'あげない', 'あげた'], [/([てで])もらい$/, 'もらう', 'もらわない', 'もらった'], [/([てで])しまい$/, 'しまう', 'しまわない', 'しまった'],
  [/()なり$/, 'なる', 'ならない', 'なった'], [/()いけ$/, 'いける', 'いけない', 'いけた'], [/()しれ$/, 'しれる', 'しれない', 'しれた'],
  [/(と)思い$/, '思う', '思わない', '思った'], [/(と)おもい$/, 'おもう', 'おもわない', 'おもった'], [/([とて])言い$/, '言う', '言わない', '言った'], [/([とて])いい$/, 'いう', 'いわない', 'いった'],
  // のんでます, verkürzt aus のんでいます
  [/(.[てで])$/, 'いる', 'いない', 'いた'],
];
function ohneMasu(s: string): string {
  const m = /^(.+?)(ませんでした|ました|ません|ます)$/.exec(s), h = m && HILFSVERBEN.find(([r]) => r.test(m[1]!));
  if (!h) return s;
  const [r, ist, nicht, war] = h;
  return m[1]!.replace(r, '$1') + { ます: ist, ません: nicht, ました: war, ませんでした: nicht.replace(/い$/, 'かった') }[m[2] as 'ます'];
}
/** Höfliche Endungen in lockere: Wer nur die Höflichkeit verfehlt, hat die Form verstanden. */
const locker = (s: string) => ohneMasu(s).replace(/([てで])ください$/, '$1').replace(/でしょう$/, 'だろう').replace(/(く|じゃ)ありませんでした$/, '$1なかった').replace(/(く|じゃ)ありません$/, '$1ない').replace(/でした$/, 'だった').replace(/(い|かった)ですか?$/, '$1');

/** Prüft Lücken und Formen der Grammatik: Hier kommt es genau auf die Form an, die sonst nur ein Hinweis wäre. */
export function pruefeGrammatik(eingabe: string, soll: Soll): Pruefung {
  const arten = [...new Set(lesarten(eingabe).map(einheitlich))], x = arten[0];
  if (!x) return { ergebnis: 'leer' };
  const richtig = soll.akzeptiert.map(einheitlich), ist = (liste: string[] = []) => { const l = liste.map(einheitlich); return arten.some((a) => l.includes(a)); };
  const lang = (s: string) => langeVokale(s), passt = (f: (a: string) => boolean) => richtig.some(f);
  if (ist(soll.akzeptiert) || arten.some((y) => passt((a) => /ー/.test(a) && lang(a) === lang(y)))) return { ergebnis: 'richtig' };
  if (arten.some((y) => richtig.includes(`${y}よ`))) return { ergebnis: 'richtig', hinweis: 'Hier steht am Ende noch よ, das betont nur.' };
  const ohneRa = soll.akzeptiert.find((a) => a.includes('られ') && arten.includes(einheitlich(a.replace('られ', 'れ'))));
  if (ohneRa) return { ergebnis: 'andere', hinweis: `Umgangssprache, gemeint ist die volle Form ${soll.akzeptiert[0]}.` };
  if (ist(soll.auchMoeglich)) return { ergebnis: 'andere', hinweis: 'Das passt auch, gesucht ist eine andere Form.' };
  if (ist(soll.falsch)) return { ergebnis: 'falsch' };
  const partikel = soll.akzeptiert.find((a) => /[はへを]$/.test(a) && arten.some((y) => y === gesprochen(einheitlich(a))));
  if (partikel) { const p = partikel.slice(-1); return { ergebnis: 'fast', hinweis: `Gesprochen ${{ は: 'wa', へ: 'e', を: 'o' }[p]}, geschrieben ${p}.` }; }
  const klang = soll.akzeptiert.find((a) => arten.some((y) => gleicherKlang(y) === gleicherKlang(einheitlich(a))));
  if (klang) return { ergebnis: 'richtig', hinweis: `Geschrieben wird es ${klang}.` };
  if (arten.some((y) => passt((a) => locker(a) === locker(y)))) return { ergebnis: 'fast', hinweis: 'Achte auf höflich oder locker.' };
  if (arten.some((y) => /でわ./.test(y) && [...richtig, ...(soll.auchMoeglich ?? []).map(einheitlich)].includes(y.replace(/でわ(?=.)/g, 'じゃ')))) return { ergebnis: 'fast', hinweis: 'Gesprochen dewa, geschrieben では.' };
  if (ist(soll.formen)) return { ergebnis: 'fast', hinweis: 'Richtiges Wort, andere Form.' };
  const ohneTsu = (s: string) => s.replace(/っ/g, '');
  if (passt((a) => ohneTsu(a) === ohneTsu(x))) return { ergebnis: 'falsch', hinweis: 'Achte auf das kleine っ.' };
  if (passt((a) => ohneDakuten(a) === ohneDakuten(x))) return { ergebnis: 'falsch', hinweis: 'Achte auf die Striche am Kana (Dakuten).' };
  return { ergebnis: 'falsch' };
}

/** Sätze, die in der Lektion schon stehen. */
export const inEinfuehrung: NonNullable<Fachmodul['inEinfuehrung']> = (e, inhalt) => {
  const da = new Set(themendaten(e).beispiele?.map((b) => text(b.furigana)));
  return new Set(inhalt.kontexteVon(e.id).filter((k) => da.has((k.teile ?? []).map((t) => t.text).join(''))).map((k) => k.id));
};

/** Danach lässt sich ein Thema finden: nach dem Muster, auch in Rōmaji, und nach dem, was es bedeutet. */
export const suchtexte = (e: Eintrag): string[] => {
  const d = themendaten(e), titel = e.titel ?? '';
  return [
    ...(d.muster ?? []), ...titel.split(/[:、，,\s…]+/).flatMap((x) => { const t = x.replace(/[～〜？（）]/g, ''); return [t, t.replace(/^[てで](?=..)/, '')]; }), titel.replaceAll('て-', 'te-').replaceAll('た-', 'ta-').replaceAll('ない-', 'nai-').replaceAll('ます-', 'masu-'),
    text(d.kurzantwort), typeof e.bereich === 'string' ? e.bereich : '', (d.formuebung && genau(d.formuebung)) ?? '',
  ].filter(Boolean);
};

const objekt = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const istRuby = (x: unknown): boolean => Array.isArray(x) && x.every((r) => objekt(r) && typeof r.text === 'string' && (r.lesung === undefined || r.lesung === null || typeof r.lesung === 'string'));
const istText = (x: unknown): boolean => typeof x === 'string' && x.trim() !== '';

/** Prüft beim Einspielen, was Themen und Übungssätze brauchen, um angezeigt und abgefragt zu werden. */
export function pruefeDaten(p: Paket): string[] {
  const f: string[] = [], eintraege = new Map(p.eintraege.map((e) => [e.id, e])), formen = new Set(p.manifest.fach.formen?.map((x) => x.form)), geuebt = new Map<string, number>();
  const themen = p.eintraege.filter((e) => e.art === 'grammatik' && !e.entfallen);
  for (const e of p.eintraege) {
    if (e.entfallen) continue;
    for (const t of e.teile ?? []) if (t.fachdaten?.furigana !== undefined && !istRuby(t.fachdaten.furigana)) f.push(`${e.id}: „furigana“ ist bei „${t.text}“ keine Liste aus Text und Lesung.`);
    if (e.art === 'wort') {
      const { formen: fo, lesungen: le } = (e.fachdaten ?? {}) as Record<string, unknown>;
      if ((le ?? null) !== null && !(Array.isArray(le) && le.every(istText))) f.push(`${e.id}: „lesungen“ ist keine Textliste.`);
      if ((fo ?? null) !== null && !(Array.isArray(fo) && fo.every((x) => objekt(x) && istText(x.form) && istText(x.text) && istText(x.lesung)))) f.push(`${e.id}: In „formen“ fehlt einer Form Name, Text oder Lesung.`);
      continue;
    }
    if (e.art !== 'uebung') continue;
    const d = (e.fachdaten ?? {}) as Record<string, unknown>, ziele = (e.teile ?? []).filter((t) => t.haupt), ziel = ziele[0], thema = eintraege.get(ziel?.eintrag ?? '');
    if (ziele.length !== 1 || thema?.art !== 'grammatik') { f.push(`${e.id}: Genau ein Teil muss das Ziel sein („haupt“) und zu einem Thema gehören.`); continue; }
    if (!e.bedeutungen?.length) f.push(`${e.id}: Die Übersetzung fehlt.`);
    if (ziel!.luecke) geuebt.set(thema.id, (geuebt.get(thema.id) ?? 0) + 1);
    const wort = ziel!.fachdaten?.wort;
    if (wort !== undefined && eintraege.get(wort as string)?.art !== 'wort') f.push(`${e.id}: „wort“ nennt kein Wort im Kartensatz.`);
    for (const [feld, loesung] of [['falscheLuecken', ziel!.text], ['falscheBedeutungen', e.bedeutungen?.[0]?.texte[0]]] as const) {
      const v = d[feld];
      // Zur Übersetzung darf die Auswahl fehlen, dann wird der Satz gleich ohne sie gefragt
      if ((feld === 'falscheBedeutungen' || !ziel!.luecke) && (v === undefined || (Array.isArray(v) && !v.length))) continue;
      if (!Array.isArray(v) || !v.every(istText) || v.length < 3 || new Set(v).size < v.length) f.push(`${e.id}: „${feld}“ braucht mindestens drei Texte, alle verschieden.`);
      else if (v.includes(loesung)) f.push(`${e.id}: „${feld}“ enthält die richtige Antwort.`);
    }
    if (d.auchMoeglich !== undefined && !(Array.isArray(d.auchMoeglich) && d.auchMoeglich.every(istText))) f.push(`${e.id}: „auchMoeglich“ ist keine Textliste.`);
    const v = d.vorgabe;
    if ((v ?? null) !== null && !(objekt(v) && istRuby(v.grundform ?? []))) f.push(`${e.id}: „vorgabe.grundform“ ist keine Liste aus Text und Lesung.`);
    if (objekt(v) && (v.text ?? null) !== null && !istText(v.text)) f.push(`${e.id}: „vorgabe.text“ ist kein Text.`);
  }
  for (const e of themen) {
    const d = (e.fachdaten ?? {}) as Record<string, unknown>;
    if (!Array.isArray(d.kurzantwort) || !d.kurzantwort.length) f.push(`${e.id}: „kurzantwort“ fehlt in „fachdaten“.`);
    for (const feld of ['frage', 'kurzantwort', 'erklaerung']) if (d[feld] !== undefined && !istRuby(d[feld])) f.push(`${e.id}: „${feld}“ ist keine Liste aus Text und Lesung.`);
    if (d.aufbau !== undefined && !(Array.isArray(d.aufbau) && d.aufbau.every(istRuby))) f.push(`${e.id}: „aufbau“ ist keine Liste von Zeilen aus Text und Lesung.`);
    if (d.tabelle !== undefined && !(Array.isArray(d.tabelle) && d.tabelle.every((z) => objekt(z) && istRuby(z.grundform) && istRuby(z.ergebnis)))) f.push(`${e.id}: In „tabelle“ fehlt einer Zeile „grundform“ oder „ergebnis“ aus Text und Lesung.`);
    if (d.beispiele !== undefined && !(Array.isArray(d.beispiele) && d.beispiele.every((z) => objekt(z) && istRuby(z.furigana) && istText(z.bedeutung)))) f.push(`${e.id}: In „beispiele“ fehlt einem Satz „furigana“ oder „bedeutung“.`);
    if (d.muster !== undefined && !(Array.isArray(d.muster) && d.muster.every(istText))) f.push(`${e.id}: „muster“ ist keine Textliste.`);
    if (!e.ohne?.includes('anwenden') && !geuebt.get(e.id)) f.push(`${e.id}: Zum Anwenden fehlt ein Übungssatz mit Lücke.`);
    const u = d.formuebung;
    if (u === undefined || u === null) continue;
    if (!objekt(u) || !istText(u.wortart) || !istText(u.form)) { f.push(`${e.id}: „formuebung“ nennt keine Wortart oder keine Form.`); continue; }
    for (const feld of ['form', 'nurMitForm']) if (u[feld] !== undefined && formen.size && !formen.has(u[feld] as string)) f.push(`${e.id}: „formuebung.${feld}“ nennt die unbekannte Form „${String(u[feld])}“.`);
    for (const feld of ['stil', 'anhang']) if (u[feld] !== undefined && !istText(u[feld])) f.push(`${e.id}: „formuebung.${feld}“ ist kein Text.`);
    if (u.ausser !== undefined && !(Array.isArray(u.ausser) && u.ausser.every((id) => eintraege.has(id as string)))) f.push(`${e.id}: „formuebung.ausser“ nennt einen unbekannten Eintrag.`);
  }
  return f;
}
