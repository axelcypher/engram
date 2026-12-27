import type { Startwerte } from './types.ts';

export const STARTWERTE: Startwerte = {
  erinnerung: 0.9,
  gekonntAbS: 7,
  gefestigtAbS: 21,
  neueEintraege: 6,
  neueFaehigkeiten: 6,
  langeWarteliste: { ab: 100, neueEintraege: 4, neueFaehigkeiten: 8 },
  minutenTag: 20,
  minutenNebenfach: 6,
  minutenBereich: 4,
  hauptfachMindestens: 0.5,
  fragenTag: 100,
  neuesBis: 0.75,
  pauseAbTagen: 7,
  pauseWiederholungen: 60,
  kontextRuheTage: 14,
  verwechslungAb: { ereignisse: 2, tage: 30 },
  verwechslungGeschaffteTage: 3,
  paareTag: 3,
  schwierigAb: 6,
  schwierigDanach: 3,
  vorratTage: 7,
  tageswechselStunde: 4,
  mehrEintraege: 3,
};

/** Kleinster und größter Wert, der sich einstellen lässt. */
export const GRENZEN = { minutenTag: [5, 180], neues: [0, 50], minuten: [1, 120] } as const;
/** Womit sich ein Fehler im Kartensatz melden lässt. */
export const MELDEGRUENDE = ['Ton', 'Übersetzung', 'Satz', 'Antwort', 'Beziehung'];
