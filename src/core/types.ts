/** Austauschformat der Inhalte (Schema 2) und Ereignisprotokoll. Begriffe: siehe GLOSSARY.md. */

export interface Bedeutung {
  nr: number;
  texte: string[];
  hinweis?: string | null;
}

export interface Teil {
  text: string;
  inhaltswort: boolean;
  eintrag?: string;
  form?: string;
  sinn?: number;
  haupt?: boolean;
  luecke?: boolean;
  fachdaten?: Record<string, unknown>;
}

export interface Eintrag {
  id: string;
  art: string;
  entfallen?: boolean;
  position?: number;
  titel?: string;
  bedeutungen?: Bedeutung[];
  antworten?: Record<string, string[]>;
  ungenau?: Record<string, string[]>;
  ohne?: string[];
  merkhilfe?: string | null;
  /** Eigene Notiz eines Kontos, nie aus dem Kartensatz. */
  notiz?: string | null;
  situation?: string;
  teile?: Teil[];
  fachdaten?: Record<string, unknown>;
  /** Nur bei selbst angelegten Einträgen. */
  eigen?: boolean;
  [feld: string]: unknown;
}

/** Vorsilbe der IDs eigener Einträge. Der Kartensatz benutzt sie nie. */
export const EIGEN = 'eigen:';
/** Am Beispiel: `zuordnung.<Text>` nennt den eigenen Eintrag für einen Teil, der im Kartensatz keinen hat. */
export const ZUORDNUNG = 'zuordnung.';
/** Form eines Teils, die nicht die Grundform ist und im Kartensatz keinen Namen hat. */
export const EIGENE_FORM = 'andere';

export interface Beziehung {
  id: string;
  art: string;
  von: string;
  nach: string;
  reihenfolge?: number;
  entfallen?: boolean;
}

export interface Medium {
  id: string;
  art: string;
  zu: string;
  datei: string;
  sha256: string;
  dauerMs?: number;
  bevorzugt?: boolean;
  nennung?: string | null;
  quelle?: string;
  lizenz?: string;
  nurPrivat?: boolean;
  entfallen?: boolean;
}

export interface FaehigkeitDeklaration {
  id: string;
  frageAus: string[];
  antwortAus: string[];
  antwortsprache: string;
  leitend?: boolean;
}

export interface ArtDeklaration {
  art: string;
  datei: string;
  faehigkeiten: FaehigkeitDeklaration[];
  rolle?: 'kontext' | 'information' | 'gruppe';
  falscheAntwortenNach?: string[];
}

export interface BeziehungsartDeklaration {
  art: string;
  name: string;
  gerichtet: boolean;
  wirkung: 'sperrt_falsche_antwort' | 'bevorzugte_falsche_antwort' | null;
  lesart?: string | null;
}

/**
 * Getrennt gelernter Teil eines Fachs mit eigenem Einstieg. Jedes Paar aus Art und Fähigkeit gehört zu genau einem.
 * Zeiten und Mengen sind Startwerte, eigene Einstellungen gehen vor.
 */
export interface BereichDeklaration {
  id: string;
  name: string;
  /** Genau einer: Er bekommt die Zeit, die die anderen übrig lassen. */
  haupt?: boolean;
  umfasst: { art: string; faehigkeiten: string[] }[];
  /** Wie die Einträge hier heißen, einer und mehrere. */
  einheit?: [string, string];
  /** Zeitziel am Tag, nicht beim Hauptbereich. */
  minuten?: number;
  neueEintraege?: number;
  neueFaehigkeiten?: number;
  langeWarteliste?: { ab: number; neueEintraege?: number; neueFaehigkeiten?: number };
  /** Was „mehr lernen“ dazugibt. */
  mehr?: number;
}

export interface FachDeklaration {
  id: string;
  name: string;
  modulname?: string;
  ausgangssprache: string;
  arten: ArtDeklaration[];
  beziehungsarten: BeziehungsartDeklaration[];
  bereiche?: BereichDeklaration[];
  formen?: { form: string; name: string }[];
  kontextregel?: { hoechstensUnbekannt: number };
  lueckenantwort?: string[];
  /** Überschreibt die Regeln, die das Fachmodul mitbringt. */
  lernregeln?: Partial<Lernregeln>;
}

export interface Manifest {
  schema: string;
  schemaVersion: number;
  datenVersion: string;
  fach: FachDeklaration;
  dateien: Record<string, { datei: string; anzahl: number }>;
  medien?: { archiv?: string; ordner?: string; format?: string } | null;
  quellen?: { was: string; woher: string; lizenz?: string; nennung?: string; link?: string }[];
}

export interface Paket {
  manifest: Manifest;
  eintraege: Eintrag[];
  beziehungen: Beziehung[];
  medien: Medium[];
}

// --- Lernregeln eines Fachs -------------------------------------------------

export type Grundart = 'einfuehrung' | 'auswahl' | 'kacheln' | 'tippen' | 'luecke' | 'aufdecken';
export type Bedarf = 'ton' | 'kontext' | 'kacheln' | 'falscheTexte' | 'form';

export interface Aufgabentyp {
  id: string;
  art: Grundart;
  /** Was der Typ braucht. Fehlt es, kommt der Ersatztyp. */
  braucht?: Bedarf[];
  ersatz?: string;
  /** Der Kontext steht mit Lücke da. Bei der Grundart `luecke` immer. */
  luecke?: boolean;
  /** Mitgelieferte falsche Antworten: Feld unter `fachdaten` des Kontexts statt `falscheAntworten` am Eintrag. */
  falscheAus?: string;
  /** Typ für „Ohne Tippen“. */
  ohneTippen?: string;
  /** Startwert für die geschätzte Dauer in Sekunden. */
  sekunden: number;
  /** Gilt nur, solange S der Fähigkeit darunter liegt; steuert Hilfen in der Darstellung. */
  hinweisUnterS?: number;
}

export interface Faehigkeitsregel {
  art: string;
  faehigkeit: string;
  /** Wann sich die Fähigkeit öffnet. */
  oeffnet: 'einfuehrung' | 'gekonnt';
  neu: { einfuehrung?: string; uebung: string[]; erste: string };
  /** Typen je Stufe. Mehrfach genannte Typen kommen entsprechend öfter. */
  stufen: { unterS?: number; typen: string[] }[];
  /** So viele Fragen gehören zu einer Bewertung. Die Typen der Stufe sind dann die Mischung einer Runde. */
  runde?: number;
}

export interface Startwerte {
  erinnerung: number;
  gekonntAbS: number;
  gefestigtAbS: number;
  neueEintraege: number;
  neueFaehigkeiten: number;
  langeWarteliste: { ab: number; neueEintraege: number; neueFaehigkeiten: number };
  /** Zeitziel als Hauptfach; als Nebenfach gilt minutenNebenfach. */
  minutenTag: number;
  minutenNebenfach: number;
  /** Zeitziel eines Lernbereichs, der keines nennt. */
  minutenBereich: number;
  hauptfachMindestens: number;
  fragenTag: number;
  neuesBis: number;
  pauseAbTagen: number;
  pauseWiederholungen: number;
  kontextRuheTage: number;
  verwechslungAb: { ereignisse: number; tage: number };
  verwechslungGeschaffteTage: number;
  paareTag: number;
  schwierigAb: number;
  schwierigDanach: number;
  vorratTage: number;
  tageswechselStunde: number;
  mehrEintraege: number;
}

export interface Lernregeln {
  typen: Aufgabentyp[];
  faehigkeiten: Faehigkeitsregel[];
  startwerte: Partial<Startwerte>;
  /** Höchstzahl neuer Einträge je Art und Tag. */
  hoechstensNeu?: Record<string, number>;
  /** Höchstzahl unbekannter Inhaltswörter, wenn das Ziel selbst noch nicht gekonnt ist. */
  unbekanntVorGekonnt?: number;
  /** Arten, deren Kontexte beliebig viele unbekannte Wörter haben dürfen. Weniger geht vor, und erklärt wird jedes. */
  ohneKontextgrenze?: string[];
  /** Arten von Kontexten, die nur den Eintrag üben, der darin das Ziel ist. Für die anderen Wörter darin zählen sie nicht. */
  nurFuerZiel?: string[];
  /** Eine Art, die nicht nach Tagesplan gelernt wird, sondern in einer Schleife ohne Ende, siehe schleife.ts. */
  schleife?: Schleifenregel;
}

/**
 * Viele kleine Einträge schnell hintereinander, in Lektionen: Gefragt wird, was am wenigsten sitzt. Der Lernbereich der Art
 * lernt so; Feldnamen meinen Felder unter `fachdaten`.
 */
export interface Schleifenregel {
  art: string;
  faehigkeit: string;
  /** Art der Lektionen und ihre Felder mit den IDs ihrer Einträge und der Wörter, die damit lesbar werden. */
  lektionsart: string;
  mitglieder: string;
  woerter: string;
  /** Feld, das Einträge und Lektionen in getrennt gelernte Gruppen teilt. */
  gruppe: string;
  /** Feld an der Lektion mit ihrer Überschrift und die Überschrift der Lektionen, mit denen man anfängt. */
  abschnitt: string;
  grundlage: string;
  /** Feld: Der Eintrag lässt sich nur in Wörtern fragen. */
  nurImWort: string;
  /** Aufgabentypen: Zeichen zeigen, nach Gehör auswählen, Antwort tippen, ganzes Wort. */
  typen: { zeigen: string; hoeren: string; tippen: string; wort: string };
  /** Richtige Antworten in Folge, ab denen ein Eintrag sitzt. */
  sitztAb: number;
  neuAufEinmal: number;
  auswahl: number;
  /** Nach so vielen Fragen kommt ein Wort. */
  wortNach: number;
  /** Arten, die nur hier vorkommen: nicht im Graphen, nicht in Suche, Listen und Zahlen. */
  abseits: string[];
}

// --- Ereignisprotokoll ------------------------------------------------------

export type Ergebnis = 'richtig' | 'fast' | 'andere' | 'falsch' | 'leer';
/** 1 Again, 2 Hard, 3 Good, 4 Easy */
export type Bewertung = 1 | 2 | 3 | 4;

export interface AntwortDaten {
  fach: string;
  eintrag: string;
  faehigkeit: string;
  typ: string;
  grundart: Grundart;
  kontext?: string;
  /** Angebotene Antworten in gezeigter Reihenfolge: Eintrag-IDs oder mitgelieferte Texte. */
  angebot?: string[];
  eingaben: string[];
  ergebnis: Ergebnis;
  /** Fehlt bei Übung, freiem Üben und Aufgaben ohne Bewertung. */
  bewertung?: Bewertung;
  modus: 'lernen' | 'pruefung' | 'paar' | 'frei' | 'schleife';
  /** Schleife, ganzes Wort: was es über einzelne Einträge darin sagt. Bei „falsch“ nur die, an denen es lag. */
  einzeln?: { eintrag: string; richtig: boolean }[];
  paar?: string;
  /** Zahl der Fragen, die zu dieser Paarübung gehören. */
  paarVon?: number;
  hilfe?: string;
  /** Frage einer Runde mit ihrer eigenen Wertung. `bewertung` für die ganze Runde trägt nur die letzte. */
  runde?: { nr: number; von: number; wertung?: Bewertung };
  dauerMs: number;
  /** Eintrag, mit dem verwechselt wurde. */
  verwechselt?: string;
}

interface Kopf {
  id: string;
  geraet: string;
  /** Laufende Nummer auf dem Gerät, ordnet gleiche Zeitpunkte. */
  nr: number;
  zeit: string;
  lerntag: string;
}

export type Ereignis = Kopf &
  (
    | { typ: 'einfuehrung'; daten: { fach: string; eintrag: string; wahl: 'weiter' | 'kenne'; kontext?: string; dauerMs: number } }
    | { typ: 'antwort'; daten: AntwortDaten }
    | { typ: 'paarschau'; daten: { fach: string; paar: string; dauerMs: number } }
    | { typ: 'korrektur'; daten: { zu: string; ergebnis: 'richtig' | 'falsch'; akzeptiert?: string } }
    | { typ: 'verwechslung'; daten: { fach: string; a: string; b: string; zu?: string } }
    | { typ: 'rueckgaengig'; daten: { zu: string } }
    | { typ: 'akzeptiert'; daten: { eintrag: string; faehigkeit: string; text: string; weg?: boolean } }
    | { typ: 'setze'; daten: { bereich: 'eintrag' | 'eigen' | 'fach' | 'konto'; id: string; feld: string; wert: unknown } }
    | { typ: 'mehr'; daten: { fach: string; bereich?: string } }
    | { typ: 'meldung'; daten: { eintrag: string; grund: string; text?: string } }
  );

export type Ereignistyp = Ereignis['typ'];
export const EREIGNISTYPEN: Ereignistyp[] = [
  'einfuehrung', 'antwort', 'paarschau', 'korrektur', 'verwechslung', 'rueckgaengig', 'akzeptiert', 'setze', 'mehr', 'meldung',
];
