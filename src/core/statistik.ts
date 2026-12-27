import type { Inhalt } from './inhalt.ts';
import { gezaehlteDauer, istFrei, type Karte, kartenId, type Lernstand, type Paar } from './lernstand.ts';
import { faellige, inPause, inUebung, type Lage, mengen, neueEintraege, wartende, wirdWiederholt } from './sitzung.ts';
import { tagPlus, tageZwischen } from './tag.ts';
import { kartenminuten } from './tagesziel.ts';
import type { Eintrag } from './types.ts';

type Blick = Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>;

/** So weit schauen Trefferquote, Tempo und Aufgabentypen zurück, den heutigen Lerntag eingeschlossen. */
export const ZEITRAUM = 30;
/** Darunter gibt es statt einer Trefferquote einen Hinweis. */
export const MINDESTENS = 50;
/** Dasselbe für einen einzelnen Aufgabentyp. */
export const MINDESTENS_TYP = 20;
/** Unter dieser Quote hilft weniger Neues. */
const ZU_WENIG = 0.8;

// --- Vorschau ----------------------------------------------------------------

export interface Vorschau {
  /** Wiederholungen, die schon vor heute fällig waren. */
  rueckstand: number;
  /** Fällige Wiederholungen je Tag, beginnend mit heute. */
  tage: { tag: string; anzahl: number }[];
  /** Geschätzte Minuten am Tag für die nächsten sieben Tage samt Rückstand. */
  minuten: number;
}

export function vorschau({ inhalt, stand, lerntag }: Blick, tage = 14): Vorschau {
  const liste = Array.from({ length: tage }, (_, i) => ({ tag: tagPlus(lerntag, i), anzahl: 0 }));
  const ende = tagPlus(lerntag, tage);
  let rueckstand = 0, minuten = 0;
  for (const k of stand.karten.values()) {
    let am = k.faellig <= lerntag && stand.verschoben(k.eintrag, lerntag) ? tagPlus(lerntag, 1) : k.faellig;
    // Wer befristet ausgesetzt ist, kommt danach dran
    while (am < ende && !wirdWiederholt({ inhalt, stand }, k, am < lerntag ? lerntag : am)) am = tagPlus(am < lerntag ? lerntag : am, 1);
    if (am >= ende) continue;
    const n = tageZwischen(lerntag, am);
    if (n < 0) rueckstand++; else liste[n]!.anzahl++;
    if (n < 7) minuten += kartenminuten(inhalt, stand, k);
  }
  return { rueckstand, tage: liste, minuten: minuten / 7 };
}

// --- Bestand -----------------------------------------------------------------

export interface Bestand {
  /** Je Tag seit dem ersten Eintrag, der letzte ist heute. */
  verlauf: { tag: string; eingefuehrt: number; gekonnt: number; gefestigt: number }[];
  gesamt: number;
  /** Neue Einträge am Tag im Zeitraum, oder seit Beginn, wenn der kürzer her ist. */
  tempo: number;
  /** Tage seit Beginn, höchstens der Zeitraum. */
  tage: number;
  /** Lerntag, an dem bei diesem Tempo alles einmal eingeführt wäre. */
  durch?: string;
}

export function bestand({ inhalt, stand, lerntag }: Blick): Bestand {
  const lernbar = new Set(inhalt.reihe.map((e) => e.id)), je = new Map<string, [number, number, number]>();
  const zaehle = (tag: string, i: 0 | 1 | 2, n: number) => { const x = je.get(tag) ?? [0, 0, 0]; x[i] += n; je.set(tag, x); };
  const weitere = inhalt.reihe.filter((e) => inhalt.gezeigt(e) !== inhalt.leitend(e));
  const begonnen = (e: Eintrag) => (inhalt.gezeigt(e) === inhalt.leitend(e) ? stand.eingefuehrt.has(e.id) : stand.karten.has(kartenId(e.id, inhalt.gezeigt(e))));
  for (const e of weitere) {
    lernbar.delete(e.id);
    const w = stand.weitere.get(kartenId(e.id, inhalt.gezeigt(e)));
    if (!w) continue;
    zaehle(w.seit, 0, 1);
    if (w.gekonnt) zaehle(w.gekonnt, 1, 1);
    for (const f of w.fest) zaehle(f.tag, 2, f.fest ? 1 : -1);
  }
  for (const [id, tag] of stand.eingefuehrt) if (lernbar.has(id)) zaehle(tag, 0, 1);
  for (const [id, g] of stand.gekonnt) if (lernbar.has(id)) zaehle(g.tag, 1, 1);
  for (const f of stand.festVerlauf) if (lernbar.has(f.eintrag)) zaehle(f.tag, 2, f.fest ? 1 : -1);
  const beginn = [...je.keys()].sort()[0], verlauf: Bestand['verlauf'] = [], gesamt = inhalt.reihe.length;
  if (!beginn || beginn > lerntag) return { verlauf, gesamt, tempo: 0, tage: 0 };
  let [a, b, c] = [0, 0, 0];
  for (let tag = beginn; tag <= lerntag; tag = tagPlus(tag, 1)) {
    const x = je.get(tag);
    if (x) { a += x[0]; b += x[1]; c += x[2]; }
    verlauf.push({ tag, eingefuehrt: a, gekonnt: b, gefestigt: c });
  }
  const tage = Math.min(ZEITRAUM, verlauf.length), tempo = (a - (verlauf[verlauf.length - 1 - tage]?.eingefuehrt ?? 0)) / tage;
  const offen = inhalt.reihe.filter((e) => !begonnen(e) && !stand.ausgesetzt(e.id, undefined, lerntag)).length;
  return { verlauf, gesamt, tempo, tage, durch: tempo > 0 && offen ? tagPlus(lerntag, Math.ceil(offen / tempo)) : undefined };
}

// --- Trefferquote ------------------------------------------------------------

export interface Quote {
  richtig: number;
  gesamt: number;
}
export const anteil = (q: Quote): number => (q.gesamt ? q.richtig / q.gesamt : 0);

const imZeitraum = (tag: string, lerntag: string) => { const n = tageZwischen(tag, lerntag); return n >= 0 && n < ZEITRAUM; };

/**
 * Erste Antworten bei fälligen Wiederholungen je Fähigkeit. Die erste Bewertung einer neuen Fähigkeit
 * zählt nicht, ebenso wenig weitere Antworten am selben Tag.
 */
export function trefferquote({ inhalt, stand, lerntag }: Blick): Map<string, Quote> {
  const m = new Map<string, Quote>(), zuletzt = new Map<string, string>();
  const hier = new Set(inhalt.regeln.faehigkeiten.map((r) => r.faehigkeit));
  for (const f of inhalt.fach.arten.flatMap((a) => a.faehigkeiten)) if (!m.has(f.id) && hier.has(f.id)) m.set(f.id, { richtig: 0, gesamt: 0 });
  for (const tag of [...stand.tage.keys()].sort()) {
    for (const s of stand.tage.get(tag)!.schritte) {
      if (s.typ !== 'antwort' || !s.daten.bewertung) continue;
      const id = kartenId(s.daten.eintrag, s.daten.faehigkeit), vorher = zuletzt.get(id);
      zuletzt.set(id, tag);
      const q = m.get(s.daten.faehigkeit);
      if (!vorher || vorher === tag || !q || !imZeitraum(tag, lerntag)) continue;
      q.gesamt++;
      if (s.daten.bewertung > 1) q.richtig++;
    }
  }
  return m;
}

export const zusammen = (quoten: Iterable<Quote>): Quote => [...quoten].reduce((a, q) => ({ richtig: a.richtig + q.richtig, gesamt: a.gesamt + q.gesamt }), { richtig: 0, gesamt: 0 });

/** Was die Zahlen für die Menge an Neuem nahelegen. Die App ändert sie nie von selbst, und es gibt immer höchstens einen Rat. */
export interface Rat {
  was: 'weniger' | 'mehr';
  /** Fähigkeiten, die zu selten sitzen. Leer, wenn es an der Zeit liegt. */
  schwach: string[];
}

/**
 * `ziel`: eingestellte Minuten am Tag für dieses Fach. `pausiert`: Das Fach ruht, dann gibt es keinen Rat.
 */
export function rat(l: Lage, { ziel, pausiert = false }: { ziel: number; pausiert?: boolean }, v = vorschau(l), quoten = trefferquote(l), zeiten = lernzeit(l.stand)): Rat | undefined {
  const { start } = l.inhalt;
  const warten = wartende(l).length, neues = neueEintraege(l, 1, []).length, menge = mengen(l, warten);
  // Wo nichts Neues mehr kommt oder gerade keines kommen soll, ändert die Menge nichts.
  if (pausiert || ziel <= 0 || !(neues || warten) || inPause(l, faellige(l))) return undefined;
  const kommt = (neues && menge.eintraege) || (warten && menge.faehigkeiten);
  const schwach = [...quoten].filter(([, q]) => q.gesamt >= MINDESTENS && anteil(q) < ZU_WENIG).map(([f]) => f);
  if (schwach.length) return !kommt ? undefined : { was: 'weniger', schwach };
  if (v.minuten > ziel * start.neuesBis) return !kommt ? undefined : { was: 'weniger', schwach: [] };
  // Die Vorschau kennt nur, was schon gelernt ist. Zu mehr rät sie deshalb erst, wenn auch die gelernte Zeit weit unter dem Ziel blieb und alles sitzt.
  const alle = zusammen(quoten.values()), zuletzt = [...zeiten].filter(([t]) => { const n = tageZwischen(t, l.lerntag); return n > 0 && n <= 14; }).map(([, m]) => m);
  const luft = zuletzt.length >= 7 && zuletzt.reduce((a, m) => a + m, 0) / zuletzt.length < ziel * 0.6 && v.minuten < ziel * 0.4 && !v.rueckstand;
  const sitzt = alle.gesamt >= MINDESTENS && [...quoten.values()].every((q) => q.gesamt < MINDESTENS || anteil(q) >= start.erinnerung - 0.05);
  return luft && sitzt ? { was: 'mehr', schwach: [] } : undefined;
}

// --- Eine Ebene tiefer -------------------------------------------------------

/** Gilt die Fähigkeit als schwierig, oder galt sie es im Zeitraum? Eine einzelne richtige Antwort ändert daran nichts. */
export const warSchwierig = (k: Karte | undefined, lerntag: string): boolean => !!k?.schwierigAm && (k.schwierig || imZeitraum(k.schwierigAm, lerntag));

/** Einträge mit einer Fähigkeit, die im Zeitraum schwierig war, die mit den meisten Fehlern zuerst. */
export function schwierige({ inhalt, stand, lerntag }: Blick): { eintrag: Eintrag; faehigkeiten: string[]; fehler: number; antworten: number; zuletztRichtig: boolean }[] {
  return inhalt.reihe.flatMap((eintrag) => {
    if (stand.ausgesetzt(eintrag.id, undefined, lerntag)) return [];
    const k = inhalt.faehigkeiten(eintrag).flatMap((f) => { const x = stand.karten.get(kartenId(eintrag.id, f.id)); return x && warSchwierig(x, lerntag) && !stand.ausgesetzt(eintrag.id, f.id, lerntag) ? [x] : []; });
    const schlimmste = k.sort((a, b) => b.fehlerNachRichtig - a.fehlerNachRichtig)[0];
    return schlimmste ? [{ eintrag, faehigkeiten: k.map((x) => x.faehigkeit), fehler: schlimmste.fehlerNachRichtig, antworten: schlimmste.bewertungen, zuletztRichtig: k.every((x) => !x.schwierig) }] : [];
  }).sort((a, b) => Number(a.zuletztRichtig) - Number(b.zuletztRichtig) || b.fehler - a.fehler);
}

/** Paare, die gerade geübt werden, und solche, die im Zeitraum geschafft wurden. */
export function verwechslungen(l: Blick): { aktiv: Paar[]; geschafft: Paar[] } {
  const alle = [...l.stand.paare.values()], da = (p: Paar) => [p.a, p.b].every((id) => { const e = l.inhalt.eintrag(id); return e && !e.entfallen && !!l.inhalt.regel(e, l.inhalt.leitend(e)); });
  return {
    aktiv: alle.filter((p) => inUebung(l, p)).sort((a, b) => b.ereignisse.length - a.ereignisse.length),
    geschafft: alle.filter((p) => p.beendet && da(p) && imZeitraum(p.beendet, l.lerntag)).sort((a, b) => (a.beendet! < b.beendet! ? 1 : -1)),
  };
}

export interface Typwert extends Quote {
  typ: string;
  /** Median in Sekunden. */
  sekunden: number;
}

/** Trefferquote und Dauer je Aufgabentyp. Je Fähigkeit, Typ und Tag zählt die erste Antwort, Übung eingeschlossen. */
export function aufgabentypen({ stand, lerntag }: Blick): Typwert[] {
  const je = new Map<string, Quote & { dauern: number[] }>();
  for (const [tag, { schritte }] of stand.tage) {
    if (!imZeitraum(tag, lerntag)) continue;
    const da = new Set<string>();
    for (const s of schritte) {
      if (s.typ !== 'antwort' || s.daten.ergebnis === 'andere') continue;
      const a = s.daten, id = `${kartenId(a.eintrag, a.faehigkeit)}|${a.typ}|${a.runde?.nr ?? ''}`, bewertung = a.runde ? a.runde.wertung : a.bewertung;
      if (da.has(id)) continue;
      da.add(id);
      const t = je.get(a.typ) ?? { richtig: 0, gesamt: 0, dauern: [] };
      je.set(a.typ, t);
      t.gesamt++;
      if (istFrei(a.grundart) && bewertung ? bewertung > 1 : a.ergebnis === 'richtig') t.richtig++;
      t.dauern.push(gezaehlteDauer(s));
    }
  }
  const aus = [...je].map(([typ, { richtig, gesamt, dauern }]): Typwert => ({ typ, richtig, gesamt, sekunden: dauern.sort((a, b) => a - b)[Math.floor(dauern.length / 2)]! / 1000 }));
  const rang = (t: Typwert) => (t.gesamt < MINDESTENS_TYP ? 2 : anteil(t));
  return aus.sort((a, b) => rang(a) - rang(b) || b.gesamt - a.gesamt);
}

/** Einträge, die bei diesem Aufgabentyp im Zeitraum am häufigsten falsch waren. */
export function oftFalsch({ inhalt, stand, lerntag }: Blick, typ: string, hoechstens = 5): { id: string; fehler: number }[] {
  const je = new Map<string, number>();
  for (const [tag, { schritte }] of stand.tage) {
    if (!imZeitraum(tag, lerntag)) continue;
    for (const s of schritte) if (s.typ === 'antwort' && s.daten.typ === typ && (s.daten.ergebnis === 'falsch' || s.daten.ergebnis === 'leer') && !inhalt.eintrag(s.daten.eintrag)?.entfallen && inhalt.eintrag(s.daten.eintrag)) je.set(s.daten.eintrag, (je.get(s.daten.eintrag) ?? 0) + 1);
  }
  return [...je].map(([id, fehler]) => ({ id, fehler })).filter((x) => x.fehler > 1).sort((a, b) => b.fehler - a.fehler).slice(0, hoechstens);
}

/** Gelernte Minuten je Lerntag. Tage ohne Lernen fehlen. */
export function lernzeit(stand: Lernstand): Map<string, number> {
  return new Map([...stand.tage].map(([tag, t]): [string, number] => [tag, t.schritte.reduce((n, s) => n + gezaehlteDauer(s), 0) / 60_000]).filter(([, m]) => m > 0));
}

export interface Verstaendlich {
  /** Eintrag mit der Rolle „Gruppe“; ohne Angabe alle Beispiele. */
  gruppe?: Eintrag;
  gesamt: number;
  /** Beispiele ohne unbekanntes Inhaltswort. */
  ganz: number;
  /** Beispiele mit höchstens einem, die ganz verständlichen eingeschlossen. */
  fast: number;
}

/** Was in einem Beispiel noch unbekannt ist: Einträge, oder ein Platzhalter für Wörter ohne eigenen Eintrag. */
const unbekanntes = (k: Eintrag, stand: Lernstand): Set<string> => new Set((k.teile ?? []).flatMap((t, i) => (t.inhaltswort && !(t.eintrag && stand.gekonnt.has(t.eintrag)) ? [t.eintrag ?? `ohne:${i}`] : [])));

/** Einträge, die allein noch fehlen, um möglichst viele weitere Beispiele zu verstehen. */
export function schluessel(inhalt: Inhalt, stand: Lernstand, hoechstens = 6): { id: string; beispiele: number }[] {
  const je = new Map<string, number>();
  for (const k of inhalt.eintraege.values()) {
    if (k.entfallen || k.eigen || inhalt.rolle(k.id) !== 'kontext' || !k.teile || inhalt.regeln.nurFuerZiel?.includes(k.art)) continue;
    const [id, noch] = unbekanntes(k, stand);
    if (id && !noch && inhalt.eintrag(id) && !inhalt.eintrag(id)!.entfallen) je.set(id, (je.get(id) ?? 0) + 1);
  }
  return [...je].map(([id, beispiele]) => ({ id, beispiele })).sort((a, b) => b.beispiele - a.beispiele).slice(0, hoechstens);
}

/** Wie viele Beispiele man schon versteht, insgesamt und je Gruppe des Eintrags, zu dem sie gehören. */
export function verstaendlich(inhalt: Inhalt, stand: Lernstand): Verstaendlich[] {
  const alle: Verstaendlich = { gesamt: 0, ganz: 0, fast: 0 }, je = new Map<string, Verstaendlich>();
  for (const k of inhalt.eintraege.values()) {
    if (k.entfallen || k.eigen || inhalt.rolle(k.id) !== 'kontext' || !k.teile || inhalt.regeln.nurFuerZiel?.includes(k.art)) continue;
    const unbekannt = unbekanntes(k, stand).size;
    const gruppen = new Set(k.teile.filter((t) => t.haupt && t.eintrag).flatMap((t) => inhalt.beziehungenVon(t.eintrag!).filter((b) => b.von === t.eintrag && inhalt.rolle(b.nach) === 'gruppe').map((b) => b.nach)));
    const ziele = [alle];
    for (const g of gruppen) {
      const gruppe = inhalt.eintrag(g);
      if (!gruppe || gruppe.entfallen) continue;
      let z = je.get(g);
      if (!z) je.set(g, (z = { gruppe, gesamt: 0, ganz: 0, fast: 0 }));
      ziele.push(z);
    }
    for (const z of ziele) { z.gesamt++; if (!unbekannt) z.ganz++; if (unbekannt <= 1) z.fast++; }
  }
  const teil = (z: Verstaendlich, x: 'ganz' | 'fast') => z[x] / z.gesamt;
  return [alle, ...[...je.values()].sort((a, b) => teil(b, 'ganz') - teil(a, 'ganz') || teil(b, 'fast') - teil(a, 'fast'))];
}
