import type { Schleifenbild } from '../../core/bild.ts';
import type { Fachmodul } from '../../core/modul.ts';
import type { Pruefregel, Soll } from '../../core/pruefung.ts';
import type { Aufgabentyp, Eintrag, Faehigkeitsregel, Paket, Schleifenregel } from '../../core/types.ts';
import { angleichen, gleicherKlang, langeVokale, lesarten, nurKana } from './kana.ts';
import { pruefeLesung } from './pruefung.ts';

/** Schriftzeichen lesen: Kana in Lektionen, gelernt in einer Schleife. */
export const typen: Aufgabentyp[] = [
  { id: 'EINF-KANA', art: 'einfuehrung', sekunden: 6 },
  { id: 'HOER-KANA', art: 'auswahl', sekunden: 4, braucht: ['ton'], ersatz: 'TIPP-KANA' },
  { id: 'TIPP-KANA', art: 'tippen', sekunden: 3, ohneTippen: 'KANA-AUF' },
  { id: 'WORT-KANA', art: 'tippen', sekunden: 7, ohneTippen: 'KANA-AUF' },
  { id: 'KANA-AUF', art: 'aufdecken', sekunden: 3 },
];
export const faehigkeiten: Faehigkeitsregel[] = [
  { art: 'zeichen', faehigkeit: 'lesen', oeffnet: 'einfuehrung', neu: { einfuehrung: 'EINF-KANA', uebung: ['HOER-KANA'], erste: 'TIPP-KANA' }, stufen: [{ typen: ['TIPP-KANA'] }] },
];
export const schleife: Schleifenregel = {
  art: 'zeichen', faehigkeit: 'lesen', lektionsart: 'kanalektion', mitglieder: 'zeichen', woerter: 'woerter', gruppe: 'schrift', abschnitt: 'gruppe', grundlage: 'Grundzeichen', nurImWort: 'nurImWort',
  typen: { zeigen: 'EINF-KANA', hoeren: 'HOER-KANA', tippen: 'TIPP-KANA', wort: 'WORT-KANA' },
  sitztAb: 3, neuAufEinmal: 5, auswahl: 5, wortNach: 3, abseits: ['zeichen', 'kanalektion', 'lesewort'],
};

interface Zeichendaten { schrift?: string; lektion?: string; lesungen?: string[]; nurImWort?: boolean; romaji?: string }
const fd = (e: Eintrag) => (e.fachdaten ?? {}) as Zeichendaten;
const umschrift = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '').replace(/’/g, "'");
const katakana = (s: string) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

/** Bei ein bis drei Buchstaben ist jeder die Antwort: kein zweiter Versuch und keine Nachsicht bei Tippfehlern. */
export const romaji: Pruefregel = {
  schluessel: (t) => [umschrift(t)],
  pruefe: (eingabe, soll) => {
    const x = umschrift(eingabe);
    if (!x) return { ergebnis: 'leer' };
    if ([...soll.akzeptiert, ...soll.eigene].some((a) => umschrift(a) === x)) return { ergebnis: 'richtig' };
    const anderer = soll.finde(x)[0]?.eintrag;
    return anderer ? { ergebnis: 'falsch', anderer } : { ergebnis: 'falsch' };
  },
};

/** Auch das Kana selbst ist eine Antwort, und verwechselt wird nur innerhalb der Schrift und nie mit gleichem Laut. */
export const soll: NonNullable<Fachmodul['soll']> = (s, { inhalt, eintrag }): Soll => {
  const laut = fd(eintrag).lesungen?.[0], titel = eintrag.titel ?? '';
  const passt = (id: string) => { const o = inhalt.eintrag(id); return !!o && !o.entfallen && o.id !== eintrag.id && fd(o).schrift === fd(eintrag).schrift && !fd(o).nurImWort && fd(o).lesungen?.[0] !== laut; };
  return {
    ...s, akzeptiert: [...s.akzeptiert, titel, angleichen(titel), katakana(titel)],
    finde: (x) => {
      const funde = s.finde(x).filter((f) => passt(f.eintrag));
      // „chi“ gehört zuerst zu dem Zeichen, das so umschrieben wird, nicht zu einem mit derselben Tastenfolge
      funde.sort((a, b) => Number(fd(inhalt.eintrag(b.eintrag)!).lesungen?.[0] === x) - Number(fd(inhalt.eintrag(a.eintrag)!).lesungen?.[0] === x));
      if (funde.length || !nurKana(angleichen(x))) return funde;
      return inhalt.schleifenreihe.filter((o) => passt(o.id) && angleichen(o.titel ?? '') === angleichen(x)).map((o) => ({ eintrag: o.id }));
    },
    passtAuch: () => false,
  };
};

const lesung = (e: Eintrag) => (fd(e).lesungen?.[0] ?? '').replace(/[〜～\s・]/g, '');

/** Zerlegt eine Lesung in Zeichen; Verbindungen wie きゃ gehen vor. */
function teile(text: string, nachTitel: ReadonlyMap<string, Eintrag>): Eintrag[] | null {
  const aus: Eintrag[] = [];
  for (let i = 0; i < text.length;) {
    const e = nachTitel.get(text.slice(i, i + 2)) ?? nachTitel.get(text[i]!);
    if (!e) return null;
    aus.push(e);
    i += e.titel!.length;
  }
  return aus;
}

const TSU = /[っッ]/g;
/** Am Ende eines Grußes ist は die Partikel. */
const GRUSS = /(にち|ばん|で)は$/;

export const wortregeln: NonNullable<Fachmodul['schleife']> = {
  zerlege: (wort, nachTitel) => teile(lesung(wort), nachTitel)?.map((e) => e.id) ?? null,
  pruefeWort: (eingabe, wort, nachTitel) => {
    const l = lesung(wort), p = pruefeLesung(eingabe, l);
    if (p.ergebnis === 'richtig' || p.ergebnis === 'leer') return { ...p, abweichend: [] };
    // Zeichen für Zeichen gelesen: を auch als o, ぢ und づ wie じ und ず
    const klang = (s: string) => gleicherKlang(angleichen(s)).replace(/を/g, 'お'), arten = lesarten(eingabe);
    if (arten.some((x) => klang(x) === klang(l))) return { ergebnis: 'richtig', abweichend: [] };
    if (GRUSS.test(l) && arten.some((x) => x === angleichen(l).replace(/は$/, 'わ'))) return { ergebnis: 'richtig', hinweis: 'Als Partikel spricht man は wie wa.', abweichend: [] };
    if (p.ergebnis === 'fast') return { ...p, abweichend: [] };
    return { ergebnis: 'falsch', hinweis: p.hinweis, ...abweichend(arten, l, nachTitel) };
  },
};

/** An welchen Zeichen es lag. Nur bei gleich vielen Silben lässt sich das sagen, sonst höchstens bei っ und ー. */
function abweichend(arten: string[], l: string, nachTitel: ReadonlyMap<string, Eintrag>): { abweichend: string[]; stellen?: number[] } {
  const kata = /[ァ-ヶ]/.test(l), soll = teile(l, nachTitel) ?? [];
  const einzeln = (z: string) => soll.filter((e) => e.titel === z).map((e) => e.id);
  let beste: number[] | undefined;
  for (const x of arten) {
    const ist = teile(kata ? katakana(x) : x, nachTitel);
    if (!ist || ist.length !== soll.length) continue;
    const lang = (i: number) => soll[i]!.titel === 'ー' && i > 0 && langeVokale(angleichen(soll[i - 1]!.titel! + ist[i]!.titel!)).endsWith('ー');
    const ab = soll.flatMap((e, i) => (fd(ist[i]!).lesungen?.[0] !== fd(e).lesungen?.[0] && !lang(i) ? [i] : []));
    if (!beste || ab.length < beste.length) beste = ab;
  }
  if (beste) return { abweichend: [...new Set(beste.map((i) => soll[i]!.id))], stellen: beste };
  const ohneTsu = (s: string) => angleichen(s).replace(TSU, ''), kurz = (s: string) => langeVokale(angleichen(s)).replace(/ー/g, '');
  if (arten.some((x) => ohneTsu(x) === ohneTsu(l))) return { abweichend: [...new Set([...einzeln('っ'), ...einzeln('ッ')])] };
  return { abweichend: arten.some((x) => kurz(x) === kurz(l)) ? [...new Set(einzeln('ー'))] : [] };
}

const istText = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '';
const textliste = (x: unknown): boolean => Array.isArray(x) && x.length > 0 && x.every(istText);

/** Prüft Zeichen und Lektionen beim Einspielen. */
export function pruefeDaten(p: Paket): string[] {
  const f: string[] = [], da = new Map(p.eintraege.map((e) => [e.id, e])), zeichen = p.eintraege.filter((e) => e.art === 'zeichen' && !e.entfallen), genannt = new Map<string, string>(), titel = new Set<string>();
  if (!zeichen.length) return f;
  if (!p.manifest.fach.bereiche?.some((b) => !b.haupt && b.umfasst?.length && b.umfasst.every((u) => u.art === 'zeichen'))) f.push('Zeichen brauchen einen eigenen Lernbereich, der nur sie umfasst und nicht der Hauptbereich ist.');
  for (const e of p.eintraege) {
    if (e.art === 'lesewort' && !e.entfallen && (!istText(e.titel) || !textliste(fd(e).lesungen))) f.push(`${e.id}: Titel oder „lesungen“ fehlt.`);
    if (e.art !== 'kanalektion' || e.entfallen) continue;
    const d = (e.fachdaten ?? {}) as Record<string, unknown>;
    for (const k of ['schrift', 'gruppe', 'erklaerung']) if (!istText(d[k])) f.push(`${e.id}: „${k}“ fehlt.`);
    if (!istText(e.titel)) f.push(`${e.id}: Titel fehlt.`);
    for (const [k, arten] of [['zeichen', ['zeichen']], ['woerter', ['wort', 'lesewort']]] as const) {
      const ids = d[k];
      if (!Array.isArray(ids) || (k === 'zeichen' && !ids.length)) { f.push(`${e.id}: „${k}“ ist keine Liste von IDs.`); continue; }
      for (const id of ids as unknown[]) {
        const z = da.get(id as string);
        if (!z || !(arten as readonly string[]).includes(z.art)) { f.push(`${e.id}: „${k}“ nennt ${String(id)}, das passt nicht.`); continue; }
        if (k !== 'zeichen' || z.entfallen) continue;
        if (genannt.has(z.id)) f.push(`${z.id}: steht in zwei Lektionen, ${genannt.get(z.id)} und ${e.id}.`);
        genannt.set(z.id, e.id);
        if (fd(z).schrift !== d.schrift) f.push(`${z.id}: hat eine andere Schrift als seine Lektion ${e.id}.`);
      }
    }
  }
  for (const e of zeichen) {
    const d = fd(e), t = `${d.schrift}|${e.titel}`;
    if (!istText(e.titel) || e.titel.length > 2) f.push(`${e.id}: Titel ist kein einzelnes Zeichen.`);
    if (titel.has(t)) f.push(`${e.id}: Das Zeichen gibt es in dieser Schrift schon.`);
    titel.add(t);
    if (!Object.hasOwn(schleifenbild.gruppen, String(d.schrift))) f.push(`${e.id}: „schrift“ ist weder ${Object.keys(schleifenbild.gruppen).join(' noch ')}.`);
    if (!textliste(d.lesungen)) f.push(`${e.id}: „lesungen“ ist keine Textliste.`);
    if (d.nurImWort !== undefined && typeof d.nurImWort !== 'boolean') f.push(`${e.id}: „nurImWort“ ist weder true noch false.`);
    if (!genannt.has(e.id)) f.push(`${e.id}: steht in keiner Lektion.`);
  }
  return f;
}

const SPALTEN = [...'aiueo'];

/** Aufbau und Beschriftung für die Oberfläche. */
export const schleifenbild: Schleifenbild = {
  lang: 'ja',
  gruppen: { hiragana: 'Hiragana', katakana: 'Katakana' },
  eingabe: 'Lesung in Rōmaji',
  gegenstueck: 'andere_schrift',
  laut: (e) => (fd(e).nurImWort ? undefined : fd(e).lesungen?.[0]),
  wort: (wort, aus) => {
    const laut = (i: number): string => {
      const e = aus[i], l = e && fd(e).lesungen?.[0];
      if (!e || !l) return '';
      if (/[っッ]/.test(e.titel!)) return /^ch/.test(laut(i + 1)) ? 't' : laut(i + 1).charAt(0);
      if (e.titel === 'ー') return laut(i - 1).slice(-1);
      return l === 'n' && /^[aiueoy]/.test(laut(i + 1)) ? "n'" : l;
    };
    const schreibung = wort.titel?.replace(/[〜～\s]/g, '');
    return {
      silben: aus.map((e, i) => ({ id: e.id, text: e.titel!, laut: laut(i) })), neben: schreibung !== aus.map((e) => e.titel).join('') ? schreibung : undefined,
      text: (wort.bedeutungen ?? []).map((b) => b.texte.join(', ')).join('; '), klasse: { verb: 'a-verb', adjektiv: 'a-adj' }[String(wort.fachdaten?.wortart ?? '')] ?? (wort.art === 'phrase' ? 'a-phrase' : 'a-wort'),
    };
  },
  tafel: (reihe) => {
    const spalte = reihe.map((e) => (fd(e).nurImWort ? -1 : SPALTEN.indexOf(fd(e).lesungen?.[0]?.slice(-1) ?? ''))), zeilen: (Eintrag | undefined)[][] = [];
    let vorher = 9;
    reihe.forEach((e, i) => {
      const s = spalte[i]!;
      if (s <= vorher) zeilen.push([]);
      zeilen.at(-1)![Math.max(0, s)] = e;
      vorher = s < 0 ? 9 : s;
    });
    // Lauter halb leere Zeilen sind keine Tafel
    if (zeilen.length * 2 > reihe.length) return { zeilen: [reihe] };
    const breit = Math.max(...zeilen.map((z) => z.length)), spalten = SPALTEN.map((_, i) => i).filter((i) => i < breit && zeilen.some((z) => z[i]));
    return { spalten: spalten.map((i) => SPALTEN[i]!), zeilen: zeilen.map((z) => spalten.map((i) => z[i])) };
  },
};
