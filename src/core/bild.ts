import type { Aufgabe, Lage } from './sitzung.ts';
import type { Eintrag } from './types.ts';

/**
 * Was eine Aufgabe zeigt. Das Fach füllt das Bild, die Oberfläche zeichnet es und weiß nichts vom Fach.
 */
export interface Zeichen {
  text: string;
  lesung?: string | null;
}

export interface Segment {
  art: 'text' | 'ziel' | 'luecke' | 'unbekannt';
  zeichen: Zeichen[];
  /** Erscheint beim Antippen eines unbekannten Worts. */
  hilfe?: string;
  /** Bedeutung, die von Anfang an klein unter dem Wort steht. */
  unter?: string;
}

/** Eine Erklärung zum Lesen: für die Einführung, zum Aufklappen nach der Antwort und auf der Seite des Eintrags. */
export interface Lektion {
  titel: string;
  lang?: string;
  frage?: Zeichen[];
  kurz: Zeichen[];
  erklaerung: Zeichen[];
  /** Je Zeile ein Muster. */
  aufbau: Zeichen[][];
  tabelle: { von: Zeichen[]; zu: Zeichen[]; heisst?: string }[];
  beispiele: { zeichen: Zeichen[]; text: string; ton?: string }[];
}

export interface Textstueck {
  text: string;
  lang?: string;
  /** Derselbe Text mit Lesungen darüber. */
  zeichen?: Zeichen[];
  /** Ausschnitt, der hervorgehoben wird. */
  kern?: string;
}

export type Frage =
  | { art: 'text'; zeichen: Zeichen[]; lang?: string; klein?: boolean }
  | { art: 'satz'; segmente: Segment[]; lang?: string }
  | { art: 'hoeren' };

export interface Verwandt {
  id: string;
  klasse: string;
  art: string;
  titel: string;
  lang?: string;
  text: string;
}

export interface Bild {
  /** Farbklasse der ganzen Aufgabe und des gefragten Eintrags. */
  klasse: string;
  zielklasse: string;
  label: string;
  frage: Frage;
  /** Zusätzliche Schreibung neben der Frage, zum Beispiel Kanji. */
  schild?: Textstueck;
  /** Woraus und in welcher Form die Antwort gebildet wird, steht neben der Lücke. */
  vorgabe?: { zeichen: Zeichen[]; lang?: string; text?: string };
  /** In der Einführung offen, nach einer Antwort zum Aufklappen. */
  lektion?: Lektion;
  /** Steht vor der Antwort unter der Frage. */
  vorher?: { label: string; text: string };
  /** Aufforderung in der Einführung, solange die Lösung verdeckt ist. */
  raten?: string;
  /** Hilfe, die sich vor der Antwort einblenden lässt. */
  hilfe?: { id: string; text: string; erschwert: boolean };
  /** `folgt` steht hinter dem Feld und zeigt, wovor die Antwort gehört. */
  eingabe?: { lang: string; name: string; vor: string; was: string; nach: string; folgt?: string };
  /** Ton, der bei der Frage läuft und wiederholt werden kann. */
  tonFrage?: string;
  /** Knöpfe nach der Antwort; der erste läuft von selbst. */
  ton: { zu: string; name: string }[];
  /** Lösung, steht immer im Bild. Die Oberfläche zeigt sie erst nach der Antwort. */
  antwort?: Textstueck;
  /** Nach der Antwort: abgesetzte Schreibung, Beispiele, Erläuterungen. */
  schildNachher?: Textstueck;
  beispiel?: { label: string; segmente: Segment[]; lang?: string; text?: string };
  erlaeuterungen: { label: string; text: string }[];
  /** Zeile über „Gewusst“ und „Nicht gewusst“. */
  selbst?: string;
  marken: string[];
  verwandt: Verwandt[];
}

export interface Optionstext extends Textstueck {
  /** Was die Antwort bedeutet, wenn sie falsch gewählt wurde. */
  heisst?: string;
}

export interface Bildlage {
  lage: Lage;
  phase: 'frage' | 'raten' | 'fertig';
  /** Eingeblendete Hilfen. */
  hilfen: ReadonlySet<string>;
  /** Nach „andere passende Antwort“: zeigen, was die beiden unterscheidet. */
  unterschied: boolean;
}

/** Wie das Fach Einträge zeigt, die in einer Schleife gelernt werden, siehe schleife.ts. */
export interface Schleifenbild {
  lang: string;
  /** Namen der Gruppen. */
  gruppen: Record<string, string>;
  /** Was ins Eingabefeld gehört. */
  eingabe: string;
  laut: (e: Eintrag) => string | undefined;
  /** Beziehungsart zum selben Eintrag in der anderen Gruppe. */
  gegenstueck?: string;
  /** Ein Wort, zerlegt in seine Einträge, jeder mit seinem Laut an dieser Stelle. */
  wort: (e: Eintrag, aus: Eintrag[]) => { silben: { id: string; text: string; laut: string }[]; neben?: string; text: string; klasse: string };
  /** Übliche Anordnung eines Abschnitts. Ohne Spalten stehen die Einträge einfach hintereinander. */
  tafel: (reihe: Eintrag[]) => { spalten?: string[]; zeilen: (Eintrag | undefined)[][] };
}

export interface Darstellung {
  schleife?: Schleifenbild;
  bild: (a: Extract<Aufgabe, { art: 'lernen' }>, l: Bildlage) => Bild;
  option: (eintragOderText: string, a: Extract<Aufgabe, { art: 'lernen' }>, l: Lage) => Optionstext;
  /** Wie das Fach seine Einträge zählt, zum Beispiel „Wort“ und „Wörter“. */
  einheit: [string, string];
  /** Arten, die nicht so zu zählen sind. */
  einheiten?: Record<string, [string, string]>;
  /** Knopf zum Anlegen, zum Beispiel „Eigenes Wort“. */
  eigenes?: string;
  /** Beschriftung im Tagesplan je Fähigkeit, die sich gerade geöffnet hat. */
  erstmals: Record<string, string>;
  /** Steht im Kopf hinter dem Namen des Moduls. */
  zusatz?: Textstueck;
  /** Kurzform für Listen, Tagesplan und Gegenüberstellung. */
  kurz: (id: string, l: Lage) => { klasse: string; titel: string; lang?: string; neben?: string; text: string; satz?: boolean; ton?: string };
  /** Namen der Fähigkeiten auf der Seite eines Eintrags. */
  faehigkeiten: Record<string, string>;
  /** Kürzere Namen für Spaltenköpfe. */
  faehigkeitenKurz?: Record<string, string>;
  /** Namen der Aufgabentypen in der Statistik. */
  typen: Record<string, string>;
  /** Überschrift der Auswertung, wie viele Beispiele man schon ganz versteht. Ohne Angabe gibt es sie nicht. */
  verstaendlich?: string;
  /** Worauf man beim Vergleich der eigenen Aussprache achten kann. */
  aussprache?(e: Eintrag): string;
  /** Mehrzahl der Arten, für den Filter im Graphen. */
  arten: Record<string, string>;
  /** Farbklassen aus `kurz`, nach denen „Heute“ den Bestand aufteilt, mit Namen. */
  klassen?: Record<string, string>;
  /** Angaben auf der Seite eines Eintrags. */
  /** Arten, die man auch nachschlägt, mit der Beschriftung des Links dorthin. */
  nachschlagen?: Record<string, string>;
  /** Überschrift, unter der ein Eintrag beim Nachschlagen steht. */
  abschnitt?: (e: Eintrag) => string | undefined;
  /** Gesuchte Antwort einer Frage ohne Satz, für den Rückblick. */
  gesucht?: (a: { eintrag: string; kontext?: string }, l: Lage) => string | undefined;
  angaben: (id: string, l: Lage) => { lektion?: Lektion; marken: string[]; erlaeuterungen: { label: string; text: string; lang?: string }[] };
  /** Ein Beispiel, in dem der Eintrag vorkommt. */
  kontext?: (kontext: Eintrag, zu: string, l: Lage) => { segmente: Segment[]; lang?: string; text?: string };
  /** Beispielsatz für die Gegenüberstellung. */
  beispiel?: (id: string, l: Lage) => { segmente: Segment[]; lang?: string; text?: string } | undefined;
}
