import type { Inhalt } from './inhalt.ts';
import { type Bedeutung, type Eintrag, type Ereignis, EIGENE_FORM, type FachDeklaration, type Teil, ZUORDNUNG } from './types.ts';

/** Im Protokoll steht jedes Formularfeld einzeln als `wert.<Feld>`, damit zwei Geräte verschiedene Felder ändern können. */
export const WERT = 'wert.';
/** Verbindungen eigener Einträge stehen als `bezug.<Beziehungsart>`, eine Liste von IDs. */
export const BEZUG = 'bezug.';
/** Platzhalter für ein leeres Pflichtfeld, solange nur nach Doppelten gesucht wird. */
export const LEER = '〜';

/** Ein Feld im Formular für eigene Einträge. Alle Werte sind Text, das Fach macht daraus den Eintrag. */
export interface Eigenfeld {
  id: string;
  name: string;
  hinweis?: string;
  lang?: string;
  pflicht?: boolean;
  /** Feste Auswahl aus Wert und Name. */
  werte?: [string, string][];
}
export type Werte = Record<string, string>;
export type Eigenfelder = Pick<Eintrag, 'titel' | 'bedeutungen' | 'antworten' | 'ohne' | 'fachdaten'>;
export type Gebaut<T> = { fehler: Record<string, string>; wert?: undefined } | { fehler?: undefined; wert: T };

/** Wie ein Fach eine Art von Eintrag selbst anlegen lässt. */
export interface Eigenform {
  art: string;
  name: string;
  /** Legt nur die App an. Im Formular steht diese Art nicht zur Wahl. */
  intern?: boolean;
  felder: Eigenfeld[];
  baue: (w: Werte) => Gebaut<Eigenfelder>;
  /** Felder aus dem, wonach gesucht wurde. */
  vorbelegt?: (text: string) => Werte;
  /** Gleiche Einträge haben mindestens einen Schlüssel gemeinsam. */
  schluessel: (e: Eintrag) => string[];
  /** Was aus einer Eingabe wird, zum Beispiel Kana aus Rōmaji. */
  vorschau?: (feld: string, w: Werte) => string | undefined;
  /** `gleich`: derselbe Eintrag. `aehnlich`: beim Anlegen zeigen. */
  doppelt: (a: Eintrag, b: Eintrag) => 'gleich' | 'aehnlich' | undefined;
  /** Eigene Beispiele gibt es, wenn das Fach hier sagt, wie die Erklärung dazu heißt, zum Beispiel „Übersetzung“. */
  beispiel?: string;
  /** Der Eintrag, wie er in einem Text steht, auch gebeugt. */
  findeIn?: (e: Eintrag, text: string) => string | undefined;
  /** Angaben des Fachs zum markierten Teil. Ein Text ist ein Fehler, dann fragt das Formular nach der Lesung. */
  teil?: (e: Eintrag, text: string, lesung?: string) => Partial<Teil> | string;
}

const leicht = (s: string) => s.normalize('NFKC').toLowerCase().trim();
/** Trennt außerhalb von Klammern. */
const trenne = (s: string, zeichen: string): string[] => {
  const aus = [''];
  let tief = 0;
  for (const c of s) {
    if (c === '(' || c === '（') tief++;
    if ((c === ')' || c === '）') && tief) tief--;
    if (!tief && zeichen.includes(c)) aus.push(''); else aus[aus.length - 1] += c;
  }
  return aus.map((x) => x.trim()).filter(Boolean);
};
export const alsListe = (s = ''): string[] => [...new Set(trenne(s, ',、\n'))];
/** Kommas trennen Synonyme, Strichpunkte verschiedene Bedeutungen. */
export const alsBedeutungen = (s = ''): Bedeutung[] => trenne(s, ';；').map((x) => alsListe(x)).filter((x) => x.length).map((texte, i) => ({ nr: i + 1, texte }));
export const ausBedeutungen = (e: Eintrag): string => (e.bedeutungen ?? []).map((b) => b.texte.join(', ')).join('; ');

const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Für Fächer ohne eigene Formulare: Titel und Erklärung. */
function standardform(art: string): Eigenform {
  return {
    art,
    name: gross(art),
    felder: [{ id: 'titel', name: gross(art), pflicht: true }, { id: 'bedeutung', name: 'Bedeutung', pflicht: true }],
    baue: (w) => {
      const titel = w.titel?.trim() ?? '', text = w.bedeutung?.trim() ?? '', fehler: Record<string, string> = {};
      if (!titel) fehler.titel = 'Bitte ausfüllen.';
      if (!text) fehler.bedeutung = 'Bitte ausfüllen.';
      return Object.keys(fehler).length ? { fehler } : { wert: { titel, bedeutungen: [{ nr: 1, texte: [text] }], antworten: {}, ohne: [], fachdaten: {} } };
    },
    vorbelegt: (titel) => ({ titel }),
    schluessel: (e) => [leicht(e.titel ?? '')],
    doppelt: (a, b) => (leicht(a.titel ?? '') === leicht(b.titel ?? '') ? 'gleich' : leicht(ausBedeutungen(a)) === leicht(ausBedeutungen(b)) ? 'aehnlich' : undefined),
  };
}

export function eigenformen(inhalt: Inhalt): Eigenform[] {
  return inhalt.modul.eigenformen ?? inhalt.fach.arten.filter((a) => a.faehigkeiten.length).map((a) => standardform(a.art));
}
/** Was man selbst neu anlegen kann. */
export const waehlbareFormen = (inhalt: Inhalt): Eigenform[] => eigenformen(inhalt).filter((f) => !f.intern);
export const formFuer = (inhalt: Inhalt, art: string): Eigenform | undefined => eigenformen(inhalt).find((f) => f.art === art);

/** Einträge, die es schon gibt: gleiche zuerst. `e.id` zählt nicht mit. */
export function doppelte(inhalt: Inhalt, form: Eigenform, e: Eintrag): { e: Eintrag; gleich: boolean }[] {
  const aus = inhalt.reihe.flatMap((x) => {
    const d = x.id !== e.id && x.art === e.art ? form.doppelt(e, x) : undefined;
    return d ? [{ e: x, gleich: d === 'gleich' }] : [];
  });
  return aus.sort((a, b) => Number(b.gleich) - Number(a.gleich));
}

const gemerkt = new WeakMap<Inhalt, { eigen: Eintrag; ziel: Eintrag }[]>();
/** Eigene Einträge, die inzwischen auch im Kartensatz stehen. */
export function zusammenfuehrbar(inhalt: Inhalt): { eigen: Eintrag; ziel: Eintrag }[] {
  let aus = gemerkt.get(inhalt);
  if (aus) return aus;
  aus = [];
  for (const form of inhalt.eigene.length ? eigenformen(inhalt) : []) {
    const je = new Map<string, Eintrag[]>();
    for (const e of inhalt.reihe) if (!e.eigen && e.art === form.art) for (const s of form.schluessel(e)) { const l = je.get(s); if (l) l.push(e); else je.set(s, [e]); }
    for (const eigen of inhalt.eigene) {
      const ziel = eigen.art === form.art ? form.schluessel(eigen).flatMap((s) => je.get(s) ?? []).find((x) => form.doppelt(eigen, x) === 'gleich') : undefined;
      if (ziel) aus.push({ eigen, ziel });
    }
  }
  gemerkt.set(inhalt, aus);
  return aus;
}

export const themenart = (inhalt: Inhalt): string | undefined => {
  const b = inhalt.paket.beziehungen.find((x) => !x.entfallen && inhalt.rolle(x.nach) === 'gruppe' && !inhalt.rolle(x.von));
  return b?.art ?? inhalt.fach.beziehungsarten.find((x) => x.art === 'thema')?.art;
};
export const kontextart = (fach: FachDeklaration): string | undefined => fach.arten.find((a) => a.rolle === 'kontext')?.art;

/** Eigenes Beispiel mit markiertem Ziel. Die übrigen Teile sind nicht verknüpft. */
export function baueBeispiel(form: Eigenform | undefined, e: Eintrag, w: Werte, gespeichert = false): Gebaut<Pick<Eintrag, 'teile' | 'bedeutungen'>> {
  const text = w.text?.trim() ?? '', ziel = w.ziel?.trim() ?? '', deutsch = w.uebersetzung?.trim() ?? '', fehler: Record<string, string> = {};
  if (!text) fehler.text = 'Bitte ausfüllen.';
  if (!deutsch) fehler.uebersetzung = 'Bitte ausfüllen.';
  const i = ziel ? text.indexOf(ziel) : -1;
  if (text && !ziel) fehler.ziel = `Schreib hier, wie „${e.titel}“ im Beispiel steht.`;
  else if (text && i < 0) fehler.ziel = 'Das steht so nicht im Beispiel.';
  let mehr = i >= 0 ? (form?.teil?.(e, ziel, w.lesung?.trim() || undefined) ?? {}) : {};
  // Wurde das Wort später geändert, bleibt das Beispiel zum Lesen, nur nicht als Lücke
  if (typeof mehr === 'string' && gespeichert) mehr = { form: EIGENE_FORM, luecke: false };
  if (typeof mehr === 'string') fehler.lesung = mehr;
  if (Object.keys(fehler).length || typeof mehr === 'string') return { fehler };
  const rand = (t: string): Teil[] => (t ? [{ text: t, inhaltswort: false }] : []);
  return {
    wert: {
      teile: [...rand(text.slice(0, i)), { text: ziel, inhaltswort: true, eintrag: e.id, form: EIGENE_FORM, haupt: true, luecke: !ziel.includes('\n'), ...mehr }, ...rand(text.slice(i + ziel.length))],
      bedeutungen: [{ nr: 1, texte: [deutsch] }],
    },
  };
}

/** Stellen im Kartensatz, an denen der Eintrag steht, aber keiner zugeordnet ist. */
export function stellenOhneEintrag(inhalt: Inhalt, form: Eigenform | undefined, e: Eintrag): { kontext: Eintrag; text: string }[] {
  if (!form?.findeIn) return [];
  return inhalt.paket.eintraege.flatMap((k) => (k.entfallen || inhalt.rolle(k.id) !== 'kontext' ? [] : (inhalt.eintrag(k.id)?.teile ?? [])
    .filter((t) => t.inhaltswort && !t.eintrag && form.findeIn!(e, t.text) === t.text).map((t) => ({ kontext: k, text: t.text }))));
}

export type Neu = { [T in Ereignis['typ']]: { typ: T; daten: Extract<Ereignis, { typ: T }>['daten'] } }[Ereignis['typ']];

/** Der Kartensatz-Eintrag bleibt, die eigene ID verweist auf ihn. Was nur der eigene kannte, kommt beim Berechnen dazu. */
export function fuehreEigenenZusammen(eigen: Eintrag, ziel: Eintrag): Neu[] {
  const aus: Neu[] = [{ typ: 'setze', daten: { bereich: 'eigen', id: eigen.id, feld: 'verweis', wert: ziel.id } }];
  // Ab jetzt steht die Notiz am Ziel, sonst käme sie nach jedem Ändern wieder dazu
  if (eigen.notiz) for (const [id, wert] of [[ziel.id, [...new Set([ziel.notiz, eigen.notiz])].filter(Boolean).join('\n')], [eigen.id, null]] as const) aus.push({ typ: 'setze', daten: { bereich: 'eintrag', id, feld: 'notiz', wert } });
  return aus;
}

/** Felder eines eigenen Beispiels. */
export const BEISPIELFELDER = ['text', 'ziel', 'lesung', 'uebersetzung'];
/** Änderungen an einem eigenen Eintrag oder Beispiel, Feld für Feld. */
export const setzeEigen = (id: string, felder: object): Neu[] => Object.entries(felder).map(([feld, wert]) => ({ typ: 'setze', daten: { bereich: 'eigen', id, feld, wert } }));
/** Nur was seit dem Öffnen geändert wurde, damit ein anderes Gerät inzwischen andere Felder ändern konnte. */
const geaendert = (start: Werte, w: Werte, felder: string[]) => Object.fromEntries(felder.filter((k) => (w[k] ?? '').trim() !== (start[k] ?? '')).map((k) => [WERT + k, (w[k] ?? '').trim()]));
/** Die Eingaben eines eigenen Eintrags oder Beispiels, wie sie im Protokoll stehen. */
export const eigeneWerte = (inhalt: Inhalt, id: string): Werte => { const roh = inhalt.ueber.eigene.find((x) => x.id === id); return roh ? { ...roh.werte, thema: roh.thema ?? '' } : {}; };
export const gruppenVon = (inhalt: Inhalt): Eintrag[] => [...inhalt.eintraege.values()].filter((e) => !e.entfallen && inhalt.rolle(e.id) === 'gruppe').sort((a, b) => (a.titel ?? '').localeCompare(b.titel ?? '', 'de'));

/** Was zu speichern ist, wenn jemand einen eigenen Eintrag anlegt oder ändert. `thema` und `notiz` stehen mit in den Werten. */
export function speichereEigenen(inhalt: Inhalt, form: Eigenform, a: { id: string; neu: boolean; start: Werte; w: Werte; beispiel?: { id: string; w: Werte }; stellen?: { kontext: Eintrag; text: string }[] }): Gebaut<Neu[]> & { beispielfehler?: Record<string, string> } {
  const { id, w, start, beispiel } = a, g = form.baue(w), fach = inhalt.fach.id;
  const beispielfehler = beispiel && g.wert ? baueBeispiel(form, { ...g.wert, id, art: form.art }, beispiel.w).fehler : undefined;
  if (!g.wert || beispielfehler) return { fehler: g.fehler ?? {}, beispielfehler };
  const neu = setzeEigen(id, { ...(a.neu && { fach, art: form.art }), ...geaendert(start, w, form.felder.map((f) => f.id)), ...((w.thema ?? '') !== (start.thema ?? '') && { thema: w.thema }) });
  if (a.neu && w.notiz?.trim()) neu.push({ typ: 'setze', daten: { bereich: 'eintrag', id, feld: 'notiz', wert: w.notiz.trim() } });
  if (beispiel) neu.push(...setzeEigen(beispiel.id, { fach, art: kontextart(inhalt.fach), zu: id, ...geaendert({}, beispiel.w, BEISPIELFELDER) }));
  for (const s of a.stellen ?? []) neu.push({ typ: 'setze', daten: { bereich: 'eintrag', id: s.kontext.id, feld: ZUORDNUNG + s.text, wert: id } });
  return { wert: neu };
}

/** Dasselbe für ein eigenes Beispiel zu einem Eintrag. */
export function speichereBeispiel(inhalt: Inhalt, e: Eintrag, a: { id: string; neu: boolean; start: Werte; w: Werte }): Gebaut<Neu[]> {
  const { fehler } = baueBeispiel(formFuer(inhalt, e.art), e, a.w);
  if (fehler) return { fehler };
  return { wert: setzeEigen(a.id, { ...(a.neu && { fach: inhalt.fach.id, art: kontextart(inhalt.fach), zu: e.id }), ...geaendert(a.start, a.w, BEISPIELFELDER) }) };
}
/** Löscht einen eigenen Eintrag samt seinen eigenen Beispielen. */
export const loescheEigenen = (inhalt: Inhalt, e: Eintrag): Neu[] => [e, ...inhalt.kontexteVon(e.id).filter((k) => k.eigen)].flatMap((x) => setzeEigen(x.id, { geloescht: true }));
