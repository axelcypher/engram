import type { Lernaufgabe } from '../core/sitzung.ts';
import type { Darstellung, Schleifenbild } from '../core/bild.ts';
import type { Inhalt } from '../core/inhalt.ts';
import { aufbauMit } from '../core/schleife.ts';
import type { Eintrag } from '../core/types.ts';
import { darstellung as ja } from './ja/darstellung.ts';
import { darstellung as song } from './song/darstellung.ts';
import { standarddarstellung } from './standarddarstellung.ts';
import { darstellung as wissen } from './wissen/darstellung.ts';

const ALLE: Record<string, Darstellung> = { ja, song, wissen };
/** Fächer, für die es ein Modul gibt, auch wenn ihre Inhalte noch fehlen. */
export const MODULNAMEN: Record<string, string> = { ja: 'Kotonoha', song: 'Songwriting' };
export const darstellungFuer = (fach: string): Darstellung => ALLE[fach] ?? standarddarstellung;

/** Ein Wort der Schleife, zerlegt in seine Einträge. */
export function wortbild(inhalt: Inhalt, wort: Eintrag): ReturnType<Schleifenbild['wort']> {
  return darstellungFuer(inhalt.fach.id).schleife!.wort(wort, (inhalt.modul.schleife!.zerlege(wort, aufbauMit(inhalt, wort).nachTitel) ?? []).flatMap((id) => inhalt.eintrag(id) ?? []));
}

/** Wie die Einträge heißen: im Bereich wie dort, bei einer Art mit eigenem Namen so, im Gemisch „Einträge“. */
export function einheitVon(inhalt: Inhalt, art?: string): [string, string] {
  const d = darstellungFuer(inhalt.fach.id), arten = new Set(art ? [art] : inhalt.reihe.map((e) => e.art)), eigene = [...arten].flatMap((a) => (d.einheiten?.[a] ? [d.einheiten[a]] : []));
  return inhalt.bereich?.einheit ?? (!eigene.length ? d.einheit : arten.size === 1 ? eigene[0]! : ['Eintrag', 'Einträge']);
}

/** Warum eine Frage außer der Reihe kommt. */
export const NOCHMAL: Partial<Record<Lernaufgabe['zweck'], string>> = { nachfehler: 'Noch einmal', pruefung: 'Kurze Prüfung', paar: 'Leicht zu verwechseln' };
