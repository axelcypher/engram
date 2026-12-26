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
  { id: 'baut_auf', name: 'Baut auf', quelle: 'baut_auf', namen: ['Baut darauf auf', 'Grundlage'], pfeil: 'vor', an: true, farbe: 1 },
  { id: 'verwandt', name: 'Verwandt', quelle: 'verwandt', an: true, farbe: 2 },
  { id: 'gegenteil', name: 'Gegenstück', quelle: 'gegenteil', an: true, farbe: 2, muster: 'strich' },
  { id: 'verwechslung', name: 'Von dir verwechselt', quelle: 'verwechslung', an: true, farbe: 4, muster: 'strich' },
  { id: 'thema', name: 'Thema', quelle: 'thema', namen: ['Thema', 'Gehört dazu'], an: false, farbe: 3, muster: 'punkt' },
  { id: 'wendet_an', name: 'Wendet an', quelle: 'wendet_an', namen: ['Wendet an', 'Angewendet in'], pfeil: 'zurueck', an: false, farbe: 1, muster: 'strich' },
  { id: 'verwechselbar', name: 'Leicht zu verwechseln', quelle: 'verwechselbar', an: false, farbe: 4, muster: 'punkt' },
  { id: 'ueberschneidet', name: 'Überschneidet sich', quelle: 'nicht_als_falsche_antwort', an: false, farbe: 1, muster: 'punkt' },
  { id: 'beispiel', name: 'Beispiel', quelle: 'kontext', an: false, farbe: 3, muster: 'punkt' },
];

export const song: Fachmodul = { id: 'song', regeln, linien };
