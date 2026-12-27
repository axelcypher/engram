import type { Bewertung, Ergebnis } from './types.ts';

/** Was eine Prüfregel über die Aufgabe wissen muss. */
export interface Soll {
  eintrag: string;
  /** Akzeptierte Antworten; die erste ist die, die angezeigt wird. */
  akzeptiert: string[];
  /** Davon selbst akzeptiert. Sie gehen jeder anderen Regel vor. */
  eigene: string[];
  /** Zu ungenaue Antworten: führen zu einem zweiten Versuch. */
  ungenau: string[];
  ungenauHinweis: string;
  /** Antworten eines anderen Sinns desselben Eintrags. */
  andererSinn: string[];
  /** Andere Formen des gesuchten Eintrags. */
  formen: string[];
  /** Einträge, zu denen ein Schlüssel der Prüfregel gehört, ohne den gesuchten. */
  finde: (schluessel: string) => Fund[];
  /** Passt dieser andere Eintrag genauso zur Frage? */
  passtAuch: (id: string, form?: string) => boolean;
  /** Verschiedene Treffer nach Wahrscheinlichkeit ordnen: eingeführte zuerst. */
  rang: (id: string) => number;
  /** Teilt dieser Eintrag eine Antwort mit dem gesuchten? Dann ist er keine Verwechslung. */
  gemeinsam: (id: string) => boolean;
  faehigkeit: string;
  /** Falsch, obwohl es sonst nur fast richtig wäre: Genau dieser Unterschied ist gefragt. */
  falsch?: string[];
  /** Andere passende Antworten, die kein Eintrag sind. */
  auchMoeglich?: string[];
}

export interface Fund {
  eintrag: string;
  /** Gesetzt, wenn der Treffer eine gebeugte Form ist. */
  form?: string;
}

export interface Pruefung {
  ergebnis: Ergebnis;
  hinweis?: string;
  /** Verwechselter Eintrag bei „falsch“, anderer passender bei „andere“. */
  anderer?: string;
}

export interface Pruefregel {
  /** Schlüssel, unter denen eine akzeptierte Antwort im Verzeichnis steht. */
  schluessel: (text: string) => string[];
  pruefe: (eingabe: string, soll: Soll) => Pruefung;
  /** Wandelt schon beim Tippen um, zum Beispiel Romaji in Kana. */
  beimTippen?: (eingabe: string) => string;
  /** Die fertige Eingabe, wie sie danach als eigene Antwort steht. */
  nachTippen?: (eingabe: string) => string;
}

export const waehleVerwechslung = (funde: Fund[], soll: Soll): string | undefined =>
  [...new Set(funde.map((f) => f.eintrag))].filter((id) => !soll.gemeinsam(id)).sort((a, b) => soll.rang(a) - soll.rang(b))[0];

/**
 * Ergebnis einer Aufgabe nach ihren Versuchen. `null` heißt: noch ein Versuch.
 * Ohne `bewertung` endet die Aufgabe unbewertet.
 */
export function abschluss(versuche: Pruefung[], erschwert = false): { ergebnis: Ergebnis; bewertung?: Bewertung } | null {
  const [erster, zweiter] = versuche;
  if (!erster) return null;
  if (!zweiter) {
    if (erster.ergebnis === 'fast' || erster.ergebnis === 'andere') return null;
    if (erster.ergebnis === 'richtig') return { ergebnis: 'richtig', bewertung: erschwert ? 2 : 3 };
    return { ergebnis: erster.ergebnis, bewertung: 1 };
  }
  if (zweiter.ergebnis === 'richtig') return { ergebnis: 'richtig', bewertung: erschwert || erster.ergebnis === 'fast' ? 2 : 3 };
  if (zweiter.ergebnis === 'andere') return { ergebnis: 'andere' };
  return { ergebnis: zweiter.ergebnis === 'leer' ? 'leer' : 'falsch', bewertung: 1 };
}

/** Eine beantwortete Frage einer Runde. Ohne Wertung wird sie noch einmal gestellt. */
export interface Rundenfrage { nr: number; von: number; wertung?: Bewertung }

/**
 * Stand der Runde eines Lerntags aus ihren Antworten in der Reihenfolge des Protokolls. Je Frage gilt die erste
 * Wertung, auch wenn zwei Geräte dieselbe gestellt haben. Nach „Rückgängig“ kann mittendrin eine fehlen.
 */
export function rundenstand(antworten: readonly Rundenfrage[]): { wertungen: (Bewertung | undefined)[]; naechste?: number; bewertung?: Bewertung } {
  const wertungen: (Bewertung | undefined)[] = Array.from({ length: antworten.at(-1)?.von ?? 1 }, () => undefined);
  for (const { nr, wertung } of antworten) if (nr <= wertungen.length) wertungen[nr - 1] ??= wertung;
  const offen = wertungen.findIndex((w) => !w);
  return offen >= 0 ? { wertungen, naechste: offen + 1 } : { wertungen, bewertung: rundenwertung(wertungen) };
}

/** Wertung einer Runde: Ein Ausrutscher ist schwer, zwei sind nicht gewusst. */
export function rundenwertung(einzeln: readonly (Bewertung | undefined)[]): Bewertung {
  const falsch = einzeln.filter((b) => b === 1).length;
  return falsch > 1 ? 1 : falsch || einzeln.includes(2) ? 2 : 3;
}
