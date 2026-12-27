import type { Linienregel } from '../../core/graph.ts';
import type { Fachmodul } from '../../core/modul.ts';
import type { Lernregeln } from '../../core/types.ts';

export const regeln: Lernregeln = {
  typen: [
    { id: 'EINF', art: 'einfuehrung', sekunden: 25 },
    { id: 'EINF-ANW', art: 'einfuehrung', sekunden: 20 },
    { id: 'MC-BEGRIFF', art: 'auswahl', sekunden: 10 },
    { id: 'MC-ERKL', art: 'auswahl', sekunden: 12 },
    { id: 'MC-ANW', art: 'auswahl', sekunden: 12, braucht: ['falscheTexte'], ersatz: 'ANW' },
    { id: 'TIPP-BEGRIFF', art: 'tippen', sekunden: 12, ohneTippen: 'ERKL' },
    { id: 'BEISPIEL', art: 'tippen', sekunden: 15, braucht: ['kontext'], ersatz: 'TIPP-BEGRIFF', ohneTippen: 'ERKL' },
    { id: 'ERKL', art: 'aufdecken', sekunden: 12 },
    { id: 'ANW', art: 'aufdecken', sekunden: 14 },
  ],
  faehigkeiten: [
    {
      art: 'begriff', faehigkeit: 'benennen', oeffnet: 'einfuehrung',
      neu: { einfuehrung: 'EINF', uebung: ['MC-BEGRIFF'], erste: 'TIPP-BEGRIFF' },
      stufen: [{ unterS: 3, typen: ['TIPP-BEGRIFF'] }, { unterS: 7, typen: ['BEISPIEL', 'TIPP-BEGRIFF'] }, { typen: ['BEISPIEL', 'BEISPIEL', 'TIPP-BEGRIFF'] }],
    },
    { art: 'begriff', faehigkeit: 'erklaeren', oeffnet: 'gekonnt', neu: { uebung: ['MC-ERKL'], erste: 'ERKL' }, stufen: [{ typen: ['ERKL'] }] },
    {
      art: 'anwendung', faehigkeit: 'anwenden', oeffnet: 'einfuehrung',
      neu: { einfuehrung: 'EINF-ANW', uebung: ['MC-ANW'], erste: 'ANW' },
      stufen: [{ typen: ['ANW'] }],
    },
  ],
  startwerte: { neueEintraege: 3, neueFaehigkeiten: 3, minutenNebenfach: 6 },
  unbekanntVorGekonnt: 0,
};

const linien: Linienregel[] = [
  { id: 'baut_auf', name: 'Baut auf', gruppe: 'Aufbau', erklaerung: 'Von der Grundlage zu dem, was darauf aufbaut', quelle: 'baut_auf', namen: ['Baut darauf auf', 'Grundlage'], pfeil: 'vor', an: true, farbe: 1 },
  { id: 'verwandt', name: 'Verwandt', gruppe: 'Bedeutung', erklaerung: 'Gehört inhaltlich zusammen', quelle: 'verwandt', an: true, farbe: 2 },
  { id: 'gegenteil', name: 'Gegenstück', gruppe: 'Bedeutung', erklaerung: 'Ist das Gegenstück dazu', quelle: 'gegenteil', an: true, farbe: 2, muster: 'strich' },
  { id: 'verwechslung', name: 'Von dir verwechselt', gruppe: 'Verwechslung', erklaerung: 'Hast du beim Lernen schon verwechselt', quelle: 'verwechslung', an: true, farbe: 4, muster: 'strich' },
  { id: 'thema', name: 'Thema', gruppe: 'Bedeutung', erklaerung: 'Zu welchem Thema es gehört', quelle: 'thema', namen: ['Thema', 'Gehört dazu'], an: false, farbe: 3, muster: 'punkt' },
  { id: 'wendet_an', name: 'Wendet an', gruppe: 'Aufbau', erklaerung: 'Hier wird das Gelernte benutzt', quelle: 'wendet_an', namen: ['Wendet an', 'Angewendet in'], pfeil: 'zurueck', an: false, farbe: 1, muster: 'strich' },
  { id: 'verwechselbar', name: 'Leicht zu verwechseln', gruppe: 'Verwechslung', erklaerung: 'Wird leicht miteinander verwechselt', quelle: 'verwechselbar', an: false, farbe: 4, muster: 'punkt' },
  { id: 'ueberschneidet', name: 'Überschneidet sich', gruppe: 'Bedeutung', erklaerung: 'Meint zum Teil dasselbe', quelle: 'nicht_als_falsche_antwort', an: false, farbe: 1, muster: 'punkt' },
  { id: 'beispiel', name: 'Beispiel', gruppe: 'Aufbau', erklaerung: 'In welchen Beispielen es vorkommt', quelle: 'kontext', an: false, farbe: 3, muster: 'punkt' },
];

export const song: Fachmodul = { id: 'song', regeln, linien };
