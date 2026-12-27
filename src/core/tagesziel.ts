import { inSchleife } from './bereiche.ts';
import { eintragZuerst, faellige, type Lage, mengen, type Plan, plane, rahmen, wartende } from './sitzung.ts';
import type { Inhalt } from './inhalt.ts';
import type { Karte, Lernstand } from './lernstand.ts';
import { gezaehlteDauer, kartenId, PAARFRAGEN } from './lernstand.ts';
import { rundenstand } from './pruefung.ts';
import { STARTWERTE } from './startwerte.ts';
import type { Eintrag } from './types.ts';

/** Median der eigenen Dauer je Aufgabentyp, sonst der Startwert. In Sekunden. */
export function dauer(inhalt: Inhalt, stand: Lernstand, typ: string): number {
  const d = stand.dauern.get(typ);
  if (!d || d.length < 5) return inhalt.typ(typ).sekunden;
  return [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)]! / 1000;
}

/** Geschätzte Minuten für die nächste Wiederholung einer Fähigkeit. */
export function kartenminuten(inhalt: Inhalt, stand: Lernstand, k: Karte): number {
  const stufen = inhalt.regel(inhalt.eintrag(k.eintrag)!, k.faehigkeit)!.stufen, typen = (stufen.find((x) => x.unterS === undefined || k.s < x.unterS) ?? stufen.at(-1)!).typen;
  return (typen.reduce((n, t) => n + dauer(inhalt, stand, t), 0) / Math.max(1, typen.length) / 60) * fragenJe(inhalt, k.eintrag, k.faehigkeit);
}

/** Zahl der Fragen, die zu einer Bewertung gehören. */
const fragenJe = (inhalt: Inhalt, eintrag: string, faehigkeit: string): number => inhalt.regel(inhalt.eintrag(eintrag)!, faehigkeit)?.runde ?? 1;

export interface Rest extends Plan {
  aufgaben: number;
  /** Dieselben Aufgaben einzeln: je Karte und zusammen für die Verwechslungspaare. */
  je: { karten: Map<string, number>; paare: number };
  minuten: number;
  /** Fällige Wiederholungen, für die heute keine Zeit mehr ist. Sie bleiben fällig. */
  bleiben: number;
  /** Neues, das heute an der Reihe wäre, aber nicht mehr passt. */
  neuesBleibt: number;
  /** Woran der Tag endet, wenn etwas übrig bleibt. */
  grenze: 'zeit' | 'fragen' | 'pause';
}

/** Obergrenze der Fragen: Sie wächst mit, wenn jemand mehr Zeit einplant, und schrumpft bei weniger nicht. */
export const fragenFuer = (minuten: number): number => Math.max(STARTWERTE.fragenTag, Math.round((STARTWERTE.fragenTag * minuten) / STARTWERTE.minutenTag));

/** In einer Schleife zählt nur Fälliges zum Tag, bis zur eigenen Zeit des Bereichs. Neues ist freiwillig. */
function heuteInSchleife(l: Lage): Rest {
  const { inhalt, stand, lerntag } = l, alle = faellige(l), je: Rest['je'] = { karten: new Map(), paare: 0 };
  let minuten = 0, uhr = stand.tag(lerntag).schritte.reduce((n, s) => n + (s.typ === 'antwort' && s.daten.bewertung ? gezaehlteDauer(s) : 0), 0) / 60_000;
  const faellig = alle.filter((k) => {
    if (uhr >= l.minuten) return false;
    const m = kartenminuten(inhalt, stand, k);
    uhr += m; minuten += m;
    je.karten.set(kartenId(k.eintrag, k.faehigkeit), 1);
    return true;
  });
  return {
    faellig, alleFaelligen: alle.length, nachholen: [], neu: [], neueFaehigkeiten: [], mischung: { eintraege: 0, faehigkeiten: 0, menge: { eintraege: 0, faehigkeiten: 0 } }, paare: [], paareBleiben: 0, neuesBleibt: 0, faeden: [], pause: false, zeitVorbei: false,
    aufgaben: faellig.length, je, minuten, bleiben: alle.length - faellig.length, grenze: 'zeit',
  };
}

/** Was heute noch kommt, wenn alles auf Anhieb stimmt: der Plan, soweit er in die Zeit passt. */
export function heute(l: Lage): Rest {
  if (inSchleife(l.inhalt)) return heuteInSchleife(l);
  const p = plane(l), { inhalt, stand, lerntag } = l, r = rahmen(l), tag = stand.tag(lerntag), d = (t: string) => dauer(inhalt, stand, t) / 60;
  const kosten = (e: Eintrag, f: string) => { const n = inhalt.regel(e, f)!.neu, r = fragenJe(inhalt, e.id, f); return { zeigen: n.einfuehrung ? d(n.einfuehrung) : 0, uebung: d(n.uebung[0] ?? n.erste), erste: d(n.erste) * r, r }; };
  let minuten = 0, aufgaben = 0;
  const je: Rest['je'] = { karten: new Map(), paare: 0 };
  const nimm = (m: number, n: number, eintrag?: string, faehigkeit?: string) => {
    minuten += m;
    aufgaben += n;
    if (eintrag && faehigkeit) { const id = kartenId(eintrag, faehigkeit); je.karten.set(id, (je.karten.get(id) ?? 0) + n); } else je.paare += n;
  };

  // Angefangenes wird immer zu Ende gebracht.
  for (const f of p.faeden) {
    if (stand.ausgesetzt(f.eintrag, f.faehigkeit, lerntag) || stand.verschoben(f.eintrag, lerntag)) continue;
    const k = kosten(inhalt.eintrag(f.eintrag)!, f.faehigkeit);
    if (f.phase === 'einfuehrung') nimm(k.zeigen + k.uebung + k.erste, 2 + k.r, f.eintrag, f.faehigkeit);
    else if (f.phase === 'uebung') nimm(k.uebung + k.erste, 1 + k.r, f.eintrag, f.faehigkeit);
    // Nach einem Fehler folgt eine einzelne Frage, auch wo sonst eine Runde kommt.
    else if (f.phase === 'nachfehler') nimm(k.uebung + k.erste / k.r, 2, f.eintrag, f.faehigkeit);
    else { const n = f.phase === 'erste' ? k.r : f.phase === 'runde' ? rundenstand(f.runde!).wertungen.filter((w) => !w).length : 1; nimm((k.erste / k.r) * n, n, f.eintrag, f.faehigkeit); }
  }
  for (const w of p.nachholen) { const k = kosten(w.eintrag, w.faehigkeit); nimm(k.erste, k.r, w.eintrag.id, w.faehigkeit); }

  // Fälliges, bis die Zeit um ist
  let uhr = r.minuten, fragen = r.fragen;
  const passt = () => uhr < r.bis && fragen < r.fragenBis;
  const faellig = p.faellig.filter((k) => {
    if (!passt()) return false;
    const m = kartenminuten(inhalt, stand, k), n = fragenJe(inhalt, k.eintrag, k.faehigkeit);
    uhr += m; fragen += n;
    nimm(m, n, k.eintrag, k.faehigkeit);
    return true;
  });
  // Neues gemischt, solange noch genug Zeit bleibt. Seine späteren Fragen zählen zum Angefangenen.
  const neuPasst = () => passt() && (tag.mehr > 0 || uhr <= l.minuten * inhalt.start.neuesBis);
  const neu: Eintrag[] = [], neueFaehigkeiten: Plan['neueFaehigkeiten'] = [];
  const m = { ...p.mischung };
  while (neuPasst()) {
    const e = p.neu[neu.length], w = p.neueFaehigkeiten[neueFaehigkeiten.length];
    if (e && (!w || eintragZuerst(m))) { const k = kosten(e, inhalt.leitend(e)); uhr += k.zeigen; m.eintraege++; neu.push(e); nimm(k.zeigen + k.uebung + k.erste, 2 + k.r, e.id, inhalt.leitend(e)); }
    else if (w) { const k = kosten(w.eintrag, w.faehigkeit); uhr += k.uebung; fragen++; m.faehigkeiten++; neueFaehigkeiten.push(w); nimm(k.uebung + k.erste, 1 + k.r, w.eintrag.id, w.faehigkeit); }
    else break;
  }
  const paare = p.paare.filter((x) => {
    const gestellt = stand.paarfragen(x.schluessel, lerntag), gezeigt = tag.schritte.some((s) => s.typ === 'paarschau' && s.daten.paar === x.schluessel);
    if (!gezeigt && !gestellt.length && !passt()) return false;
    const n = (gestellt[0]?.paarVon ?? PAARFRAGEN) - gestellt.length + (gezeigt ? 0 : 1);
    uhr += (n * 8) / 60; fragen += n;
    nimm((n * 8) / 60, n);
    return true;
  });
  return {
    ...p, faellig, neu, neueFaehigkeiten, paare, aufgaben, je, minuten,
    paareBleiben: p.paareBleiben + p.paare.length - paare.length,
    bleiben: Math.max(0, p.alleFaelligen - faellig.length),
    neuesBleibt: p.neuesBleibt + p.neu.length - neu.length + p.neueFaehigkeiten.length - neueFaehigkeiten.length,
    grenze: p.pause && !p.zeitVorbei && faellig.length === p.faellig.length ? 'pause' : uhr < r.bis && fragen >= r.fragenBis ? 'fragen' : 'zeit',
  };
}
export const restminuten = (l: Lage): number => heute(l).minuten;
export const restaufgaben = (l: Lage): number => heute(l).aufgaben;

export interface Fachziel {
  fach: string;
  /** Schätzung vom Beginn des Lerntags; bleibt den Tag über stehen. */
  geschaetzt: number;
  /** Eigenes Zeitziel als Nebenfach. */
  ziel: number;
  pausiert?: boolean;
}

/**
 * Teilt das Tagesziel auf: Nebenfächer dürfen bis zu ihrem Ziel gehen, das Hauptfach bekommt den Rest, mindestens die
 * Hälfte. Die Schätzung sagt nur, was übrig bleibt: Nach Fehlern dauert es länger, und Fälliges soll nicht wegfallen.
 */
export function teileAuf(tagesziel: number, fragen: number, hauptfach: string, faecher: Fachziel[], hauptMindestens = 0.5): Map<string, { minuten: number; fragen: number }> {
  const aktiv = faecher.filter((f) => !f.pausiert), aus = new Map<string, number>();
  let neben = 0;
  for (const f of aktiv) if (f.fach !== hauptfach) { aus.set(f.fach, f.ziel); neben += Math.min(f.ziel, f.geschaetzt); }
  if (aktiv.some((f) => f.fach === hauptfach)) aus.set(hauptfach, Math.max(tagesziel - neben, tagesziel * hauptMindestens));
  return new Map([...aus].map(([f, m]) => [f, { minuten: m, fragen: Math.round((fragen * m) / (tagesziel || 1)) }]));
}

export interface Bereichsziel extends Omit<Fachziel, 'fach'> { bereich: string; haupt?: boolean }

/**
 * Teilt die Zeit eines Fachs auf seine Lernbereiche: Die kleinen dürfen bis zu ihrem Ziel gehen, zusammen höchstens die
 * Hälfte. Der Hauptbereich bekommt, was nach der Schätzung für die kleinen übrig bleibt.
 */
export function teileBereiche(minuten: number, fragen: number, bereiche: Bereichsziel[], hauptMindestens = 0.5): Map<string, { minuten: number; fragen: number }> {
  const aktiv = bereiche.filter((b) => !b.pausiert), klein = aktiv.filter((b) => !b.haupt);
  const summe = klein.reduce((n, b) => n + Math.min(b.ziel, b.geschaetzt), 0), platz = minuten * (1 - hauptMindestens), kuerze = summe > platz ? platz / summe : 1;
  const gebraucht = klein.reduce((n, b) => n + Math.min(b.ziel * kuerze, b.geschaetzt), 0);
  const teile = [...klein.map((b): [string, number] => [b.bereich, b.ziel * kuerze]), ...aktiv.filter((b) => b.haupt).map((b): [string, number] => [b.bereich, Math.max(minuten - gebraucht, minuten * hauptMindestens)])];
  return new Map(teile.map(([id, m]) => [id, { minuten: m, fragen: minuten ? Math.round((fragen * m) / minuten) : 0 }]));
}

/** Wartende Fähigkeiten, für Anzeige und Umschaltung der Mengen. */
export const warteliste = (l: Lage): number => wartende(l).length;
export { kartenId, mengen };
