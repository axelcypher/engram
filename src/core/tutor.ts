/** Der Ablauf eines Themas mit dem KI-Tutor. Hier gelten die Regeln; die KI liefert nur Inhalte dafür. */

export type TutorCli = 'claude' | 'codex';
export const CLINAMEN: Record<TutorCli, string> = { claude: 'Claude', codex: 'GPT' };
export type Aufrufart = 'vorwissen' | 'weg' | 'schritt' | 'anders' | 'zwischenfrage' | 'abschluss';
export const MAX_VORFRAGEN = 4, MAX_VERSUCHE = 3, MAX_SCHRITTE = 12, MAX_FRUEHER = 3, WEISS_NICHT = 'Weiß ich nicht';

export interface Moeglichkeit { text: string; denkfehler: string | null }
export interface Zeilen { art: 'zeilen'; titel: string | null; zeilen: { text: string; marke: string | null }[] }
export interface Vorfrage { text: string; prueft: string; moeglichkeiten: Moeglichkeit[]; richtig: number | null }
export interface Frage { art: 'wahl' | 'frei'; text: string; moeglichkeiten: Moeglichkeit[]; richtig: number | null; erwartet: string | null; bestaetigung: string }
export interface Einschaetzung { ziel: string; gedanken: { name: string; traegt: string; endet: string; offen: string | null }[] }
export interface Karte { schritt: string; frage: string; antwort: string; kernpunkt: string }

export type Schrittstand = 'offen' | 'sitzt' | 'kannte';
export interface Schritt {
  id: string; name: string; aussage: string; baut_auf: string[];
  /** Kennung eines Eintrags in Engram, der genau das schon sagt. */
  eintrag: string | null;
  /** `null` nur bei Grundlagen, die vor 0.16.0 eingeschoben wurden. */
  geltung: 'fest' | 'faustregel' | null;
  stand: Schrittstand;
  /** Eintrag, zu dem der Schritt wird, sobald er sitzt. */
  knoten: string;
  nichtSofort?: boolean;
}
/**
 * `wahl` ist die Stelle in der Antwort der KI, nicht die gezeigte. `null` heißt „Weiß ich nicht“.
 * `grund` ist die Begründung zur Auswahl. Sie fehlt nur in Ständen vor 0.16.0.
 */
export type Antwort = { wahl: number; grund?: string } | { text: string } | null;
export interface Runde {
  erklaerung: string; anschauung: Zeilen | null; frage: Frage;
  /** Gemischte Reihenfolge der Möglichkeiten. */
  folge: number[];
  antwort?: Antwort; richtig?: boolean; rueckmeldung?: string;
  /** Neuer Schritt, der vorher drankommt. */
  fehlt?: string;
}
/** Eine Runde, mit der ein Schritt noch nicht saß, so wie die KI sie bekommt. */
export interface Frueher { erklaerung: string; frage: string; antwort: string; begruendung: string | null }
export interface Zwischenfrage { frage: string; schritt: string | null; antwort?: string; verraet?: boolean; fehler?: string }
export interface Tutorstand {
  ziel: string; titel: string | null; cli: TutorCli; thema: string;
  phase: 'vorwissen' | 'weg' | 'lernen' | 'abschluss' | 'fertig';
  vorfragen: (Vorfrage & { folge: number[]; antwort?: number | null; grund?: string })[];
  einschaetzung: Einschaetzung | null;
  weg: Schritt[];
  /** Der Schritt auf dem Bildschirm. */
  jetzt: string | null;
  runden: Record<string, Runde[]>;
  /** Gescheiterte Runden je Schritt aus der Zeit vor einem Neubeginn. Fehlt in Ständen vor 0.16.0. */
  frueher?: Record<string, Frueher[]>;
  zwischen: Zwischenfrage[];
  abschluss: { zusammenhang: string[]; karten: Karte[] } | null;
  /** Angenommene Karten mit ihrem Eintrag. */
  behalten: { karte: number; id: string }[];
  /** Worauf gerade gewartet wird, oder was dabei schiefging. */
  wartet: { art: Exclude<Aufrufart, 'zwischenfrage'>; fehler?: string } | null;
}

/** Zufall und neue Kennungen kommen von außen. */
export interface Quelle { rnd: () => number; id: () => string }
export class Tutorfehler extends Error {}
const nein = (t: string): never => { throw new Tutorfehler(t); };

export const neuerStand = (ziel: string, cli: TutorCli, q: Quelle): Tutorstand => ({
  ziel, titel: null, cli, thema: q.id(), phase: 'vorwissen', vorfragen: [], einschaetzung: null, weg: [], jetzt: null, runden: {}, zwischen: [], abschluss: null, behalten: [], wartet: { art: 'vorwissen' },
});

export function mische(n: number, rnd: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

const schritt = (s: Tutorstand, id = s.jetzt): Schritt => s.weg.find((x) => x.id === id) ?? nein('Diesen Schritt gibt es nicht.');
const runde = (s: Tutorstand): Runde | undefined => (s.jetzt ? s.runden[s.jetzt]?.at(-1) : undefined);
/** Fehlversuche beim Schritt auf dem Bildschirm. */
export const versuche = (s: Tutorstand): number => (s.jetzt ? (s.runden[s.jetzt] ?? []) : []).filter((r) => r.antwort !== undefined && !r.richtig).length;

// --- Was die Person tut -----------------------------------------------------

/** `schritt`, `frage` und `runde` nennen, was sie vor sich hatte. Ein altes Fenster ändert so nichts. */
export type Tat =
  | { art: 'vorwissen'; frage: number; wahl: number | null; grund?: string }
  | { art: 'kenne'; schritt: string; ja: boolean }
  | { art: 'beginne' }
  | { art: 'antworte'; schritt: string; runde: number; wahl?: number; grund?: string; text?: string }
  | { art: 'weiter'; schritt: string }
  | { art: 'zwischenfrage'; text: string }
  | { art: 'nochmal'; cli?: TutorCli }
  | { art: 'karten'; nummern: number[] };
export type Auftrag = { art: Exclude<Aufrufart, 'zwischenfrage'> } | { art: 'zwischenfrage'; nummer: number };
export interface Folge { stand: Tutorstand; auftrag?: Auftrag }

const OHNE_GRUND = 'Schreib dazu, warum. Sonst zählt auch Geratenes.';
const UEBERHOLT = 'Hier ging es inzwischen weiter, vielleicht auf einem anderen Gerät.';

/** Die letzten Runden, mit denen der Schritt nicht saß, auch von vor einem Neubeginn. */
const gescheitert = (s: Tutorstand, id: string, runden = s.runden[id] ?? []): Frueher[] =>
  [...(s.frueher?.[id] ?? []), ...runden.flatMap((r) => (r.antwort === undefined || r.richtig ? [] : [{ erklaerung: r.erklaerung, frage: r.frage.text, antwort: antworttext(r.frage, r.antwort), begruendung: begruendung(r.antwort) }]))].slice(-MAX_FRUEHER);

function naechster(s: Tutorstand): Auftrag {
  const n = s.weg.find((x) => x.stand === 'offen');
  if (!n) { s.phase = 'abschluss'; s.jetzt = null; s.wartet = { art: 'abschluss' }; return { art: 'abschluss' }; }
  const bisher = gescheitert(s, n.id);
  if (bisher.length) s.frueher = { ...s.frueher, [n.id]: bisher };
  // Die Fehlversuche zählen danach neu, gescheiterte Erklärungen bleiben der KI bekannt.
  s.phase = 'lernen'; s.jetzt = n.id; s.runden[n.id] = []; s.wartet = { art: 'schritt' };
  return { art: 'schritt' };
}

export function tue(alt: Tutorstand, t: Tat, q: Quelle): Folge {
  const s = structuredClone(alt), laeuft = s.wartet && !s.wartet.fehler;
  if (t.art === 'zwischenfrage') {
    const text = t.text.trim();
    if (!text) nein('Schreib deine Frage dazu.');
    if (s.phase !== 'lernen' && s.phase !== 'weg') nein('Zwischenfragen gehen, sobald der Weg steht.');
    if (s.zwischen.some((z) => z.antwort === undefined && !z.fehler)) nein('Die letzte Zwischenfrage wird noch beantwortet.');
    s.zwischen.push({ frage: text, schritt: s.jetzt });
    return { stand: s, auftrag: { art: 'zwischenfrage', nummer: s.zwischen.length - 1 } };
  }
  if (t.art === 'nochmal') {
    if (!s.wartet?.fehler) nein(UEBERHOLT);
    if (t.cli) s.cli = t.cli;
    s.wartet = { art: s.wartet!.art };
    return { stand: s, auftrag: { art: s.wartet.art } };
  }
  if (t.art === 'kenne') {
    const x = schritt(s, t.schritt);
    if (s.phase !== 'weg' && s.phase !== 'lernen') nein(UEBERHOLT);
    if (x.stand === 'sitzt') nein('Dieser Schritt sitzt schon.');
    if (x.id === s.jetzt && laeuft) nein('Einen Moment, der Schritt wird gerade vorbereitet.');
    x.stand = t.ja ? 'kannte' : 'offen';
    if (x.id !== s.jetzt || !t.ja) return { stand: s };
    s.wartet = null;
    return { stand: s, auftrag: naechster(s) };
  }
  if (laeuft) nein(UEBERHOLT);
  switch (t.art) {
    case 'vorwissen': {
      const f = s.vorfragen[t.frage];
      if (s.phase !== 'vorwissen' || !f || f.antwort !== undefined || t.frage !== s.vorfragen.length - 1) return nein(UEBERHOLT);
      f.antwort = t.wahl === null ? null : (f.folge[t.wahl] ?? nein('Diese Antwort gibt es nicht.'));
      // Klärt die Frage nur das Ziel, gibt es nichts zu begründen.
      if (f.antwort !== null && f.richtig !== null) f.grund = t.grund?.trim() || nein(OHNE_GRUND);
      s.wartet = { art: 'vorwissen' };
      return { stand: s, auftrag: { art: 'vorwissen' } };
    }
    case 'beginne':
      if (s.phase !== 'weg' || !s.weg.length) nein(UEBERHOLT);
      return { stand: s, auftrag: naechster(s) };
    case 'antworte': {
      const r = runde(s);
      if (s.phase !== 'lernen' || !r || t.schritt !== s.jetzt || t.runde !== s.runden[t.schritt]!.length - 1 || r.antwort !== undefined) return nein(UEBERHOLT);
      const x = schritt(s), frei = r.frage.art === 'frei', text = t.text?.trim(), grund = t.grund?.trim();
      r.antwort = t.wahl === undefined && !text ? null : frei ? { text: text || nein('Hier ist eine eigene Antwort gefragt.') } : { wahl: r.folge[t.wahl ?? -1] ?? nein('Diese Antwort gibt es nicht.'), grund: grund || nein(OHNE_GRUND) };
      // Eine freie Antwort und die Begründung zur richtigen Auswahl beurteilt erst die KI. Geraten sitzt nicht.
      if (!r.antwort || ('wahl' in r.antwort && !trifft(r))) { r.richtig = false; x.nichtSofort = true; }
      s.wartet = { art: 'anders' };
      return { stand: s, auftrag: { art: 'anders' } };
    }
    case 'weiter': {
      const r = runde(s);
      if (s.phase !== 'lernen' || t.schritt !== s.jetzt || !(r?.richtig || r?.fehlt)) nein(UEBERHOLT);
      return { stand: s, auftrag: naechster(s) };
    }
    case 'karten': {
      const a = s.abschluss, nummern = [...new Set(t.nummern)];
      if (s.phase !== 'abschluss' || !a) return nein(UEBERHOLT);
      if (nummern.some((n) => !a.karten[n])) nein('Diese Karte gibt es nicht.');
      s.behalten = nummern.map((karte) => ({ karte, id: q.id() }));
      s.phase = 'fertig';
      return { stand: s };
    }
  }
}

// --- Was die KI bekommt -----------------------------------------------------

export interface Bekannt { name: string; stand: string }
export interface Fundstelle { id: string; name: string; text: string }

const wegdaten = (s: Tutorstand) => s.weg.map(({ id, name, aussage, baut_auf, geltung }) => ({ id, name, aussage, baut_auf, geltung }));
const sitzt = (s: Tutorstand) => s.weg.filter((x) => x.stand !== 'offen').map((x) => x.id);
const begruendung = (a: Antwort): string | null => (a && 'wahl' in a ? (a.grund ?? null) : null);
/** Die Auswahl stimmt. Ob der Schritt sitzt, hängt noch an der Begründung. */
const trifft = (r: Runde): boolean => !!r.antwort && 'wahl' in r.antwort && r.antwort.wahl === r.frage.richtig;
const antworttext = (f: { moeglichkeiten: Moeglichkeit[] }, a: Antwort): string => (a === null ? WEISS_NICHT : 'text' in a ? a.text : f.moeglichkeiten[a.wahl]!.text);

/** Die Angaben eines Aufrufs, genau nach dem Auftrag je Schritt. */
export function angaben(s: Tutorstand, a: Auftrag, mit: { bekannt: Bekannt[]; eintraege: Fundstelle[] }): object {
  const ziel = s.einschaetzung?.ziel ?? s.ziel;
  switch (a.art) {
    case 'vorwissen': return {
      ziel: s.ziel, bekannt: mit.bekannt, fragen_uebrig: MAX_VORFRAGEN - s.vorfragen.length,
      verlauf: s.vorfragen.map((f) => ({ frage: f.text, prueft: f.prueft, antwort: antworttext(f, f.antwort === null || f.antwort === undefined ? null : { wahl: f.antwort }), begruendung: f.grund ?? null, richtig: f.richtig === null ? null : f.antwort === f.richtig })),
    };
    case 'weg': return { ziel, einschaetzung: s.einschaetzung, eintraege: mit.eintraege };
    case 'schritt': return { ziel, einschaetzung: s.einschaetzung, weg: wegdaten(s), sitzt: sitzt(s), jetzt: s.jetzt, frueher: gescheitert(s, s.jetzt!) };
    case 'anders': { const r = runde(s)!; return { ziel, weg: wegdaten(s), sitzt: sitzt(s), jetzt: s.jetzt, erklaerung: r.erklaerung, frage: r.frage, antwort: antworttext(r.frage, r.antwort ?? null), auswahl_richtig: r.frage.art === 'frei' ? null : trifft(r), begruendung: begruendung(r.antwort ?? null), versuch: versuche(s), frueher: gescheitert(s, s.jetzt!, s.runden[s.jetzt!]!.slice(0, -1)) }; }
    case 'zwischenfrage': { const z = s.zwischen[a.nummer]!, r = z.schritt ? s.runden[z.schritt]?.at(-1) : undefined; return { ziel, weg: wegdaten(s), jetzt: z.schritt, offene_frage: r && r.antwort === undefined ? r.frage : null, frage: z.frage }; }
    case 'abschluss': return { ziel, weg: wegdaten(s), nicht_sofort: s.weg.filter((x) => x.nichtSofort).map((x) => x.id), eintraege: mit.eintraege };
  }
}

// --- Was die KI liefert -----------------------------------------------------

/** Das Format stimmt schon, wenn das hier geprüft wird. Der Text sagt, was am Inhalt nicht passt. */
export class Formatfehler extends Error {}
const falsch = (t: string): never => { throw new Formatfehler(t); };
const voll = (...t: (string | null)[]) => t.every((x) => x !== null && x.trim().length > 0);

/**
 * Stelle der richtigen Möglichkeit. Richtig ist die ohne Denkfehler, und `richtig` muss dazu passen,
 * ab 0 oder ab 1 gezählt. Was sich widerspricht, wird nicht geraten.
 */
export function richtigeStelle(m: Moeglichkeit[], richtig: number | null): number {
  const ohne = m.flatMap((x, i) => (x.denkfehler?.trim() ? [] : [i]));
  if (ohne.length !== 1 || richtig === null) return falsch('Die richtige Möglichkeit ist nicht eindeutig.');
  return richtig === ohne[0] || richtig === ohne[0]! + 1 ? ohne[0]! : falsch('„richtig“ und „denkfehler“ widersprechen sich.');
}
function pruefeMoeglichkeiten(m: Moeglichkeit[]): void {
  if (m.length < 2 || m.length > 5 || !m.every((x) => voll(x.text)) || new Set(m.map((x) => x.text.trim())).size !== m.length) falsch('Die Möglichkeiten passen nicht.');
}
function neueRunde(a: { erklaerung: string; anschauung: Zeilen | null; frage: Frage }, q: Quelle): Runde {
  const f = a.frage;
  if (!voll(a.erklaerung, f.text, f.bestaetigung)) falsch('Erklärung oder Frage ist leer.');
  if (f.art === 'frei') {
    if (!voll(f.erwartet)) falsch('Bei einer freien Frage fehlt, was erwartet wird.');
    return { ...a, frage: { ...f, moeglichkeiten: [], richtig: null }, folge: [] };
  }
  pruefeMoeglichkeiten(f.moeglichkeiten);
  return { ...a, frage: { ...f, richtig: richtigeStelle(f.moeglichkeiten, f.richtig) }, folge: mische(f.moeglichkeiten.length, q.rnd) };
}

export interface Lieferungen {
  vorwissen: { frage: Vorfrage | null; einschaetzung: Einschaetzung | null };
  weg: { titel: string; schritte: { id: string; name: string; aussage: string; baut_auf: string[]; bekannt: boolean; eintrag: string | null; geltung: 'fest' | 'faustregel' }[] };
  schritt: { erklaerung: string; anschauung: Zeilen | null; frage: Frage };
  anders: { richtig: boolean; rueckmeldung: string; vorstellung: string | null; erklaerung: string | null; anschauung: Zeilen | null; frage: Frage | null; fehlt: { name: string; aussage: string; geltung: 'fest' | 'faustregel' } | null };
  zwischenfrage: { antwort: string; verraet: boolean };
  abschluss: { zusammenhang: string[]; karten: Karte[] };
}

/** Übernimmt eine Antwort der KI. Wirft {@link Formatfehler}, wenn sie den Regeln nicht folgt. */
export function nimmAn(alt: Tutorstand, a: Auftrag, antwort: unknown, q: Quelle, eintraege: readonly Fundstelle[] = []): Folge {
  const s = structuredClone(alt);
  if (a.art === 'zwischenfrage') {
    const l = antwort as Lieferungen['zwischenfrage'], z = s.zwischen[a.nummer]!;
    if (!voll(l.antwort)) falsch('Die Antwort ist leer.');
    z.antwort = l.antwort; z.verraet = l.verraet;
    return { stand: s };
  }
  if (a.art !== s.wartet?.art) return { stand: s };
  s.wartet = null;
  switch (a.art) {
    case 'vorwissen': {
      const { frage: f, einschaetzung: e } = antwort as Lieferungen['vorwissen'];
      if (e && (!f || s.vorfragen.length >= MAX_VORFRAGEN)) {
        if (!voll(e.ziel) || !e.gedanken.length) falsch('Die Einschätzung ist leer.');
        s.einschaetzung = e; s.phase = 'weg'; s.wartet = { art: 'weg' };
        return { stand: s, auftrag: { art: 'weg' } };
      }
      if (!f || e || s.vorfragen.length >= MAX_VORFRAGEN) return falsch('Hier ist genau eins von beiden gefragt: eine Frage oder die Einschätzung.');
      if (!voll(f.text)) falsch('Die Frage ist leer.');
      pruefeMoeglichkeiten(f.moeglichkeiten);
      s.vorfragen.push({ ...f, richtig: f.richtig === null ? null : richtigeStelle(f.moeglichkeiten, f.richtig), folge: mische(f.moeglichkeiten.length, q.rnd) });
      return { stand: s };
    }
    case 'weg': {
      const l = antwort as Lieferungen['weg'], ids = new Map(l.schritte.map((x, i) => [x.id, `s${i + 1}`]));
      if (l.schritte.length < 3 || l.schritte.length > 7) falsch('Der Weg braucht drei bis sieben Schritte.');
      if (ids.size !== l.schritte.length) falsch('Kennungen kommen doppelt vor.');
      const da = new Set<string>();
      for (const x of l.schritte) {
        if (!voll(x.id, x.name, x.aussage)) falsch('Ein Schritt ist leer.');
        if (x.baut_auf.some((b) => !da.has(b))) falsch('Ein Schritt baut auf einem auf, der nicht davor kommt.');
        da.add(x.id);
      }
      s.titel = l.titel.trim() || s.ziel;
      s.weg = l.schritte.map((x) => ({
        id: ids.get(x.id)!, name: x.name, aussage: x.aussage, baut_auf: [...new Set(x.baut_auf.map((b) => ids.get(b)!))], eintrag: x.eintrag && eintraege.some((e) => e.id === x.eintrag) ? x.eintrag : null, geltung: x.geltung,
        stand: x.bekannt ? 'kannte' : 'offen', knoten: q.id(),
      }));
      return { stand: s };
    }
    case 'schritt':
      s.runden[s.jetzt!] = [neueRunde(antwort as Lieferungen['schritt'], q)];
      return { stand: s };
    case 'anders': {
      const l = antwort as Lieferungen['anders'], r = runde(s)!, x = schritt(s), n = versuche(s);
      if (!voll(l.rueckmeldung)) falsch('Die Rückmeldung fehlt.');
      if (l.richtig) {
        if (!r.antwort || ('wahl' in r.antwort && !trifft(r))) falsch('Diese Antwort hat Engram schon geprüft, sie ist nicht richtig.');
        r.richtig = true; r.rueckmeldung = l.rueckmeldung; x.stand = 'sitzt';
        return { stand: s };
      }
      r.richtig = false; r.rueckmeldung = l.rueckmeldung; x.nichtSofort = true;
      if (l.fehlt && (n >= MAX_VERSUCHE || !l.frage)) {
        if (!voll(l.fehlt.name, l.fehlt.aussage)) falsch('Die fehlende Grundlage ist leer.');
        // Irgendwann führt noch eine Stufe tiefer nicht weiter. Dann beginnt derselbe Schritt neu.
        if (s.weg.length >= MAX_SCHRITTE) { r.fehlt = x.id; return { stand: s }; }
        const id = `f${s.weg.filter((y) => y.id.startsWith('f')).length + 1}`;
        s.weg.splice(s.weg.indexOf(x), 0, { id, name: l.fehlt.name, aussage: l.fehlt.aussage, baut_auf: [], eintrag: null, geltung: l.fehlt.geltung, stand: 'offen', knoten: q.id() });
        x.baut_auf.push(id);
        r.fehlt = id;
        return { stand: s };
      }
      if (n >= MAX_VERSUCHE) falsch('Nach dem dritten Versuch muss die fehlende Grundlage genannt sein.');
      if (!l.erklaerung || !l.frage) return falsch('Es fehlt eine neue Erklärung oder Frage.');
      s.runden[s.jetzt!]!.push(neueRunde({ erklaerung: l.erklaerung, anschauung: l.anschauung, frage: l.frage }, q));
      return { stand: s };
    }
    case 'abschluss': {
      const l = antwort as Lieferungen['abschluss'];
      if (!l.zusammenhang.length || !voll(...l.zusammenhang) || l.karten.length > 5) falsch('Der Abschluss passt nicht.');
      if (l.karten.some((k) => !voll(k.frage, k.antwort) || !s.weg.some((x) => x.id === k.schritt))) falsch('Eine Karte passt zu keinem Schritt.');
      s.abschluss = { zusammenhang: l.zusammenhang, karten: l.karten.map((k) => ({ ...k, kernpunkt: k.antwort.includes(k.kernpunkt) ? k.kernpunkt : '' })) };
      return { stand: s };
    }
  }
}

export function scheitere(alt: Tutorstand, a: Auftrag, fehler: string): Tutorstand {
  const s = structuredClone(alt);
  if (a.art === 'zwischenfrage') { const z = s.zwischen[a.nummer]; if (z && z.antwort === undefined) z.fehler = fehler; }
  else if (s.wartet?.art === a.art) s.wartet = { art: a.art, fehler };
  return s;
}

/** Offene Aufrufe, etwa nach einem Neustart des Servers. */
export const offene = (s: Tutorstand): Auftrag[] => [...(s.wartet && !s.wartet.fehler ? [{ art: s.wartet.art }] : []), ...s.zwischen.flatMap((z, nummer) => (z.antwort === undefined && !z.fehler ? [{ art: 'zwischenfrage' as const, nummer }] : []))];

// --- Was der Browser sieht --------------------------------------------------

export interface Rundensicht {
  erklaerung: string; anschauung: Zeilen | null;
  frage: { art: 'wahl' | 'frei'; text: string; moeglichkeiten: string[] };
  /** Erst nach der Antwort. `richtig` und `wahl` sind gezeigte Stellen. */
  antwort?: { weissNicht: boolean; wahl?: number; grund?: string; text?: string };
  urteil?: { richtig: boolean; rueckmeldung?: string; loesung?: number; bestaetigung?: string; denkfehler?: string; auswahlStimmt?: boolean };
  fehlt?: { id: string; name: string };
}
export interface Tutorsicht {
  ziel: string; titel: string; cli: TutorCli; thema: string; phase: Tutorstand['phase'];
  vorfrage?: { nummer: number; text: string; moeglichkeiten: string[]; hoechstens: number; begruenden: boolean };
  weg: { id: string; name: string; aussage: string; faustregel: boolean; stand: Schrittstand; baut_auf: string[]; nichtSofort: boolean; eintrag: string | null }[];
  jetzt: string | null;
  runden: Record<string, Rundensicht[]>;
  zwischen: Zwischenfrage[];
  abschluss: { zusammenhang: string[]; karten: Karte[] } | null;
  behalten: number[];
  wartet: Tutorstand['wartet'];
}

function rundensicht(s: Tutorstand, r: Runde): Rundensicht {
  const zeige = (i: number) => r.folge.indexOf(i), f = r.frage, fertig = r.antwort !== undefined && r.richtig !== undefined;
  return {
    erklaerung: r.erklaerung, anschauung: r.anschauung, frage: { art: f.art, text: f.text, moeglichkeiten: r.folge.map((i) => f.moeglichkeiten[i]!.text) },
    ...(r.antwort !== undefined && { antwort: r.antwort === null ? { weissNicht: true } : 'text' in r.antwort ? { weissNicht: false, text: r.antwort.text } : { weissNicht: false, wahl: zeige(r.antwort.wahl), grund: r.antwort.grund } }),
    ...(fertig && {
      urteil: {
        richtig: r.richtig!, rueckmeldung: r.rueckmeldung, bestaetigung: f.bestaetigung,
        ...(f.richtig !== null && { loesung: zeige(f.richtig) }),
        ...(r.antwort && 'wahl' in r.antwort && !r.richtig && { denkfehler: f.moeglichkeiten[r.antwort.wahl]!.denkfehler ?? undefined, auswahlStimmt: trifft(r) }),
      },
    }),
    ...(r.fehlt && { fehlt: { id: r.fehlt, name: s.weg.find((x) => x.id === r.fehlt)?.name ?? '' } }),
  };
}

/** Lösungen, Denkfehler und Erwartetes stehen erst nach der Antwort darin, beim Vorwissen nie. */
export function sicht(s: Tutorstand): Tutorsicht {
  const i = s.vorfragen.length - 1, v = s.vorfragen[i];
  return {
    ziel: s.ziel, titel: s.titel ?? s.ziel, cli: s.cli, thema: s.thema, phase: s.phase,
    ...(s.phase === 'vorwissen' && v && v.antwort === undefined && { vorfrage: { nummer: i, text: v.text, moeglichkeiten: v.folge.map((n) => v.moeglichkeiten[n]!.text), hoechstens: MAX_VORFRAGEN, begruenden: v.richtig !== null } }),
    weg: s.weg.map((x) => ({ id: x.id, name: x.name, aussage: x.aussage, faustregel: x.geltung === 'faustregel', stand: x.stand, baut_auf: x.baut_auf, nichtSofort: !!x.nichtSofort, eintrag: x.eintrag })),
    jetzt: s.jetzt, runden: Object.fromEntries(Object.entries(s.runden).map(([id, r]) => [id, r.map((x) => rundensicht(s, x))])), zwischen: s.zwischen, abschluss: s.abschluss, behalten: s.behalten.map((b) => b.karte), wartet: s.wartet,
  };
}
