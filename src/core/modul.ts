import type { Eigenform } from './eigen.ts';
import type { Linienregel } from './graph.ts';
import type { Pruefregel } from './pruefung.ts';
import type { Eintrag, Lernregeln, Teil } from './types.ts';

/** Was ein Fach an Code mitbringt. Alles ist freiwillig, der Kern hat für jeden Punkt einen Standard. */
export interface Fachmodul {
  id: string;
  regeln?: Lernregeln;
  /** Prüfregeln je Antwortsprache. Deutsch bringt der Kern mit. */
  pruefregeln?: Record<string, Pruefregel>;
  /** Akzeptierte Fassungen eines Kontextteils, zum Beispiel Text und Lesung. */
  teilAntworten?: (teil: Teil, was: string[]) => string[];
  /** Gebeugte Formen eines Eintrags. */
  formen?: (eintrag: Eintrag) => { form: string; texte: string[] }[];
  /** Teile für die Kacheln-Aufgabe; null, wenn sie nicht geht. */
  kacheln?: (eintrag: Eintrag, faehigkeit: string, rnd: () => number) => { loesung: string[]; angebot: string[] } | null;
  /** Hinweistext zu `ungenau` je Fähigkeit. */
  ungenauHinweis?: Record<string, string>;
  /** Ähnlichkeit zweier Antworten von 0 bis 1, für falsche Antworten. */
  aehnlichkeit?: (a: Eintrag, b: Eintrag, faehigkeit: string) => number;
  /** Eigene Rangfolge falscher Antworten je Fähigkeit statt der Merkmale aus der Deklaration. Unter 0: ungeeignet. */
  rangfolge?: Record<string, (ziel: Eintrag, anderer: Eintrag) => number>;
  /** Zusätzliche Texte für die Suche. */
  suchtexte?: (eintrag: Eintrag) => string[];
  /** Dieselbe Suche in anderer Schrift, zum Beispiel Rōmaji als Kana. Trifft nur Wortanfänge. */
  suchfrage?: (text: string) => string[];
  /** Verbindungen im Graphen, in der Reihenfolge der Anzeige. */
  linien?: Linienregel[];
  /** Welche Arten man selbst anlegen kann. Ohne Angabe Titel und Bedeutung für jede lernbare Art. */
  eigenformen?: Eigenform[];
}
