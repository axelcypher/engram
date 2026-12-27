import type { Darstellung } from '../core/bild.ts';
import type { Inhalt } from '../core/inhalt.ts';
import { darstellung as ja } from './ja/darstellung.ts';
import { darstellung as song } from './song/darstellung.ts';
import { standarddarstellung } from './standarddarstellung.ts';

const ALLE: Record<string, Darstellung> = { ja, song };
/** Fächer, für die es ein Modul gibt, auch wenn ihre Inhalte noch fehlen. */
export const MODULNAMEN: Record<string, string> = { ja: 'Kotonoha', song: 'Songwriting' };
export const darstellungFuer = (fach: string): Darstellung => ALLE[fach] ?? standarddarstellung;

/** Wie die Einträge heißen: im Bereich wie dort, bei einer Art mit eigenem Namen so, im Gemisch „Einträge“. */
export function einheitVon(inhalt: Inhalt, art?: string): [string, string] {
  const d = darstellungFuer(inhalt.fach.id), arten = new Set(art ? [art] : inhalt.reihe.map((e) => e.art)), eigene = [...arten].flatMap((a) => (d.einheiten?.[a] ? [d.einheiten[a]] : []));
  return inhalt.bereich?.einheit ?? (!eigene.length ? d.einheit : arten.size === 1 ? eigene[0]! : ['Eintrag', 'Einträge']);
}
