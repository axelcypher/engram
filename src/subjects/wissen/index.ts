import type { Eigenform, Gebaut, Eigenfelder, Werte } from '../../core/eigen.ts';
import type { Linienregel } from '../../core/graph.ts';
import type { Fachmodul } from '../../core/modul.ts';
import type { Eintrag, Lernregeln, Manifest } from '../../core/types.ts';

export const WISSEN = 'wissen';

/**
 * Das Fach kommt ohne Kartensatz aus. Seine Einträge entstehen beim Lernen mit dem Tutor und gehören dem Konto:
 * `karte` wird wiederholt, `aussage` ist ein verstandener Schritt, `thema` fasst einen Lernweg zusammen.
 */
export const manifest: Manifest = {
  schema: 'engram', schemaVersion: 2, datenVersion: '1', dateien: {},
  fach: {
    id: WISSEN, name: 'Wissen', ausgangssprache: 'de',
    arten: [
      { art: 'karte', datei: 'karte', faehigkeiten: [{ id: 'beantworten', frageAus: ['titel'], antwortAus: ['bedeutungen'], antwortsprache: 'de', leitend: true }] },
      { art: 'aussage', datei: 'aussage', faehigkeiten: [], rolle: 'information' },
      { art: 'thema', datei: 'thema', faehigkeiten: [], rolle: 'gruppe' },
    ],
    beziehungsarten: [
      { art: 'baut_auf', name: 'baut auf', gerichtet: true, wirkung: null },
      { art: 'gehoert_zu', name: 'gehört zu', gerichtet: true, wirkung: null },
      { art: 'thema', name: 'Thema', gerichtet: true, wirkung: null },
    ],
  },
};

const regeln: Lernregeln = {
  typen: [{ id: 'ZEIGEN', art: 'einfuehrung', sekunden: 20 }, { id: 'FRAGE', art: 'aufdecken', sekunden: 20 }],
  faehigkeiten: [{ art: 'karte', faehigkeit: 'beantworten', oeffnet: 'einfuehrung', neu: { einfuehrung: 'ZEIGEN', uebung: ['FRAGE'], erste: 'FRAGE' }, stufen: [{ typen: ['FRAGE'] }] }],
  startwerte: {},
};

const linien: Linienregel[] = [
  { id: 'baut_auf', name: 'Baut auf', gruppe: 'Aufbau', erklaerung: 'Von der Grundlage zu dem, was daraus folgt', quelle: 'baut_auf', namen: ['Grundlage', 'Daraus folgt'], pfeil: 'zurueck', an: true, farbe: 1 },
  { id: 'gehoert_zu', name: 'Karte', gruppe: 'Aufbau', erklaerung: 'Welche Karte zu welchem Schritt gehört', quelle: 'gehoert_zu', namen: ['Gehört zu', 'Karte'], an: true, farbe: 2 },
  { id: 'thema', name: 'Thema', gruppe: 'Bedeutung', erklaerung: 'Zu welchem Thema es gehört', quelle: 'thema', namen: ['Thema', 'Gehört dazu'], an: false, farbe: 3, muster: 'punkt' },
  { id: 'verwechslung', name: 'Von dir verwechselt', gruppe: 'Verwechslung', quelle: 'verwechslung', an: true, farbe: 4, muster: 'strich' },
];

const leicht = (s = '') => s.normalize('NFKC').toLowerCase().trim();
const gebaut = (titel: string, text: string, fachdaten: Record<string, unknown> = {}): Eigenfelder => ({ titel, bedeutungen: text ? [{ nr: 1, texte: [text] }] : [], antworten: {}, ohne: [], fachdaten });
const pflicht = (w: Werte, ...felder: string[]): Record<string, string> => Object.fromEntries(felder.filter((f) => !w[f]?.trim()).map((f) => [f, 'Bitte ausfüllen.']));
const baue = (w: Werte, felder: string[], f: (z: (feld: string) => string) => Eigenfelder): Gebaut<Eigenfelder> => { const fehler = pflicht(w, ...felder); return Object.keys(fehler).length ? { fehler } : { wert: f((x) => w[x]?.trim() ?? '') }; };
const gleich = { schluessel: (e: Eintrag) => [leicht(e.titel)], doppelt: (a: Eintrag, b: Eintrag) => (leicht(a.titel) === leicht(b.titel) ? ('gleich' as const) : undefined) };

const formen: Eigenform[] = [
  {
    art: 'karte', name: 'Karte', ...gleich, vorbelegt: (frage) => ({ frage }),
    felder: [{ id: 'frage', name: 'Frage', pflicht: true }, { id: 'antwort', name: 'Antwort', pflicht: true }, { id: 'kernpunkt', name: 'Kernpunkt', hinweis: 'Teil der Antwort, der in deiner vorkommen muss' }],
    baue: (w) => { const k = w.kernpunkt?.trim(); return k && !w.antwort?.includes(k) ? { fehler: { kernpunkt: 'Das steht so nicht in der Antwort.' } } : baue(w, ['frage', 'antwort'], (z) => gebaut(z('frage'), z('antwort'), k ? { kernpunkt: k } : {})); },
  },
  {
    art: 'aussage', name: 'Schritt', intern: true, ...gleich,
    felder: [{ id: 'name', name: 'Name', pflicht: true }, { id: 'aussage', name: 'Aussage', pflicht: true }],
    baue: (w) => baue(w, ['name', 'aussage'], (z) => gebaut(z('name'), z('aussage'), { ...(z('geltung') === 'faustregel' && { geltung: 'faustregel' }), ...(z('entspricht') && { entspricht: z('entspricht') }) })),
  },
  { art: 'thema', name: 'Thema', intern: true, ...gleich, felder: [{ id: 'name', name: 'Name', pflicht: true }], baue: (w) => baue(w, ['name'], (z) => gebaut(z('name'), z('ziel') === z('name') ? '' : z('ziel'))) },
];

export const wissen: Fachmodul = { id: WISSEN, regeln, linien, eigenformen: formen, verstanden: ['aussage'] };
