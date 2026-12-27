import type { Aufgabe } from './sitzung.ts';
import { istFrei } from './lernstand.ts';
import type { AntwortDaten, Bewertung, Ergebnis } from './types.ts';

export interface Ausgang {
  eingaben: string[];
  ergebnis: Ergebnis;
  /** Bewertung nach den Versuchen, siehe `abschluss`. */
  bewertung?: Bewertung;
  /** Eintrag, zu dem die falsche Antwort gehört. */
  anderer?: string;
  hilfe?: string;
  dauerMs: number;
}

/** Protokolleintrag zu einer beantworteten Aufgabe. */
export function antwortDaten(fach: string, a: Extract<Aufgabe, { art: 'lernen' }>, r: Ausgang): AntwortDaten {
  const modus = a.paar ? 'paar' : a.zweck === 'pruefung' ? 'pruefung' : a.zweck === 'frei' ? 'frei' : a.zweck === 'schleife' ? 'schleife' : 'lernen';
  let bewertung = istFrei(a.typ.art) && (modus === 'lernen' || modus === 'pruefung') ? r.bewertung : undefined;
  const runde = a.runde && { ...a.runde, ...(bewertung && { wertung: bewertung }) };
  if (runde) bewertung = undefined;
  // „Kenne ich schon“: richtig ist leicht, falsch führt zur normalen Einführung.
  if (modus === 'pruefung' && bewertung) bewertung = bewertung === 1 ? undefined : bewertung === 3 ? 4 : bewertung;
  const daten: AntwortDaten = {
    fach, eintrag: a.eintrag.id, faehigkeit: a.faehigkeit, typ: a.typ.id, grundart: a.typ.art, kontext: a.kontext?.eintrag.id ?? a.form?.wort, runde, angebot: a.angebot,
    eingaben: r.eingaben, ergebnis: r.ergebnis, bewertung, modus, paar: a.paar?.schluessel, paarVon: a.paarVon, hilfe: r.hilfe, dauerMs: Math.round(r.dauerMs),
    verwechselt: r.ergebnis === 'falsch' && modus !== 'frei' ? r.anderer : undefined,
  };
  // Leere Felder weglassen: So sieht ein Ereignis vor und nach der Übertragung gleich aus.
  return Object.fromEntries(Object.entries(daten).filter(([, v]) => v !== undefined)) as unknown as AntwortDaten;
}
