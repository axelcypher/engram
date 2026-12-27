import type { Graph, Zustand } from './graph.ts';
import type { Inhalt } from './inhalt.ts';
import { type Karte, kartenId, type Lernstand } from './lernstand.ts';
import type { Eintrag } from './types.ts';

/** So viele Punkte hat jede Fähigkeit im Kranz. */
export const PUNKTE = 4;

/** Wie fest eine Fähigkeit sitzt: 0 noch nie beantwortet, dann eine Stufe je überschrittener Schwelle. */
export function festigkeit(inhalt: Inhalt, k: Karte | undefined): number {
  if (!k) return 0;
  const { gekonntAbS, gefestigtAbS } = inhalt.start;
  return 1 + [gekonntAbS / 2, gekonntAbS, gefestigtAbS].filter((s) => k.s >= s).length;
}

export interface Kranzteil {
  faehigkeit: string;
  stufe: number;
  /** Eine geschlossene Fähigkeit kommt erst dran, wenn der Eintrag gekonnt ist. */
  offen: boolean;
  karte?: Karte;
}

/** Je Fähigkeit des Eintrags, wie fest sie sitzt, in der Reihenfolge der Deklaration. */
export const kranz = (inhalt: Inhalt, stand: Lernstand, e: Eintrag): Kranzteil[] => {
  const leit = inhalt.leitend(e);
  return inhalt.faehigkeiten(e).filter((f) => inhalt.regel(e, f.id)).map((f) => {
    const karte = stand.karten.get(kartenId(e.id, f.id));
    return { faehigkeit: f.id, stufe: festigkeit(inhalt, karte), offen: f.id === leit || stand.offen(e.id, f.id), karte };
  });
};

export interface Ast { id: string; kinder: Ast[]; mehr: number }

/** Alle Einträge eines Baums. */
export const imBaum = (a: Ast | undefined): string[] => (a ? [a.id, ...a.kinder.flatMap(imBaum)] : []);

/**
 * Was aufeinander aufbaut, als Baum: vom Grundwort des Eintrags hinab. Jeder Eintrag steht nur einmal darin.
 * Nur Pfeile nach vorn zählen; „wendet an“ und Ähnliches ist keine Reihenfolge.
 * `hoechstens` begrenzt die Größe; der Weg zum Eintrag selbst ist immer dabei.
 */
export function aufbau(g: Graph, id: string, hoechstens = 14): Ast | undefined {
  const reihe = (x: string) => (g.je.get(x) ?? []).filter((k) => k.art.pfeil === 'vor'), ueber = (x: string) => reihe(x).find((k) => k.b === x)?.a;
  const weg = [id];
  for (let x = ueber(id); x && !weg.includes(x); x = ueber(x)) weg.unshift(x);
  const da = new Set(weg);
  let zahl = weg.length;
  const wurzel: Ast = { id: weg[0]!, kinder: [], mehr: 0 }, schlange = [wurzel];
  for (const a of schlange) {
    const pflicht = weg[weg.indexOf(a.id) + 1], unter = [...new Set(reihe(a.id).filter((k) => k.a === a.id).map((k) => k.b))];
    for (const k of unter) {
      if (da.has(k) && k !== pflicht) continue;
      if (k !== pflicht) { if (zahl >= hoechstens) { a.mehr++; continue; } zahl++; da.add(k); }
      const kind: Ast = { id: k, kinder: [], mehr: 0 };
      a.kinder.push(kind);
      schlange.push(kind);
    }
  }
  return wurzel.kinder.length ? wurzel : undefined;
}

/** Der Eintrag gilt als gekonnt, aber eine schon geübte Richtung ist noch nicht so weit. */
export const nurTeils = (z: Zustand | undefined, teile: Kranzteil[]): boolean => (z === 'gekonnt' || z === 'gefestigt') && teile.some((t) => t.karte && t.stufe < 3);
