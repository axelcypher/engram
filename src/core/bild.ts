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
}

export interface Textstueck {
  text: string;
  lang?: string;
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
  /** Steht vor der Antwort unter der Frage. */
  vorher?: { label: string; text: string };
  /** Aufforderung in der Einführung, solange die Lösung verdeckt ist. */
  raten?: string;
  /** Hilfe, die sich vor der Antwort einblenden lässt. */
  hilfe?: { id: string; text: string; erschwert: boolean };
  eingabe?: { lang: string; name: string; vor: string; was: string; nach: string };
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

export interface Darstellung {
  bild: (a: Extract<Aufgabe, { art: 'lernen' }>, l: Bildlage) => Bild;
  option: (eintragOderText: string, a: Extract<Aufgabe, { art: 'lernen' }>, l: Lage) => Optionstext;
  /** Wie das Fach seine Einträge zählt, zum Beispiel „Wort“ und „Wörter“. */
  einheit: [string, string];
  /** Knopf zum Anlegen, zum Beispiel „Eigenes Wort“. */
  eigenes?: string;
  /** Beschriftung im Tagesplan je Fähigkeit, die sich gerade geöffnet hat. */
  erstmals: Record<string, string>;
  /** Steht im Kopf hinter dem Namen des Moduls. */
  zusatz?: Textstueck;
  /** Kurzform für Listen, Tagesplan und Gegenüberstellung. */
  kurz: (id: string, l: Lage) => { klasse: string; titel: string; lang?: string; neben?: string; text: string; ton?: string };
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
  angaben: (id: string, l: Lage) => { marken: string[]; erlaeuterungen: { label: string; text: string; lang?: string }[] };
  /** Ein Beispiel, in dem der Eintrag vorkommt. */
  kontext?: (kontext: Eintrag, zu: string, l: Lage) => { segmente: Segment[]; lang?: string; text?: string };
  /** Beispielsatz für die Gegenüberstellung. */
  beispiel?: (id: string, l: Lage) => { segmente: Segment[]; lang?: string; text?: string } | undefined;
}
