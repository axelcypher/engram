import type { Eigenform } from './eigen.ts';
import type { Linienregel } from './graph.ts';
import type { Inhalt } from './inhalt.ts';
import type { Pruefregel, Pruefung, Soll } from './pruefung.ts';
import type { Eintrag, Lernregeln, Paket, Teil } from './types.ts';

/** Was ein Fach an Code mitbringt. Alles ist freiwillig, der Kern hat für jeden Punkt einen Standard. */
/** Eine Form, die aus einem anderen Eintrag gebildet wird, zum Beispiel die て-Form eines Verbs. */
export interface Formfrage {
  /** Der Eintrag, dessen Form gefragt ist. Er behält seinen Termin. */
  wort: string;
  loesungen: string[];
}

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
  /** Frage für einen Typ, der `form` braucht. `bisher`: womit dieselbe Fähigkeit schon geübt wurde, Neuestes zuletzt. */
  form?: (eintrag: Eintrag, l: { inhalt: Inhalt; gekonnt: (id: string) => boolean; bisher: readonly { kontext: string; richtig: boolean }[] }, rnd: () => number) => Formfrage | null;
  /** Ergänzt die Prüfvorgabe des Kerns. */
  soll?: (soll: Soll, a: { inhalt: Inhalt; eintrag: Eintrag; kontext?: Eintrag; teil?: Teil; form?: Formfrage }) => Soll;
  /** Hinweistext zu `ungenau` je Fähigkeit. */
  ungenauHinweis?: Record<string, string>;
  /** Ähnlichkeit zweier Antworten von 0 bis 1, für falsche Antworten. */
  aehnlichkeit?: (a: Eintrag, b: Eintrag, faehigkeit: string) => number;
  /** Eigene Rangfolge falscher Antworten je Fähigkeit statt der Merkmale aus der Deklaration. Unter 0: ungeeignet. */
  rangfolge?: Record<string, (ziel: Eintrag, anderer: Eintrag) => number>;
  /** Kontexte, die in der Einführung schon zu lesen sind. */
  inEinfuehrung?: (eintrag: Eintrag, inhalt: Inhalt) => ReadonlySet<string>;
  /** Prüft beim Einspielen, was nur das Fach kennt. Der Aufbau des Pakets stimmt da schon. */
  pruefe?: (paket: Paket) => string[];
  /** Zusätzliche Texte für die Suche. */
  suchtexte?: (eintrag: Eintrag) => string[];
  /** Dieselbe Suche in anderer Schrift, zum Beispiel Rōmaji als Kana. Trifft nur Wortanfänge. */
  suchfrage?: (text: string) => string[];
  /** Arten ohne Fähigkeiten, die im Graphen trotzdem für sich stehen, weil sie verstanden sind, sobald es sie gibt. */
  verstanden?: string[];
  /** Verbindungen im Graphen, in der Reihenfolge der Anzeige. */
  linien?: Linienregel[];
  /** Was die Schleife über ganze Wörter wissen muss, siehe schleife.ts. */
  schleife?: {
    /** Die Einträge, aus denen ein Wort besteht, der Reihe nach. `null`, wenn etwas übrig bleibt. */
    zerlege: (wort: Eintrag, nachTitel: ReadonlyMap<string, Eintrag>) => string[] | null;
    /** Prüft die Lesung eines Worts. `abweichend`: die Einträge, an denen es lag, soweit sich das sagen lässt. `stellen`: wo sie im Wort stehen. */
    pruefeWort: (eingabe: string, wort: Eintrag, nachTitel: ReadonlyMap<string, Eintrag>) => Pruefung & { abweichend: string[]; stellen?: number[] };
  };
  /** Welche Arten man selbst anlegen kann. Ohne Angabe Titel und Bedeutung für jede lernbare Art. */
  eigenformen?: Eigenform[];
}
