import type { Darstellung } from '../core/bild.ts';
import { darstellung as ja } from './ja/darstellung.ts';
import { darstellung as song } from './song/darstellung.ts';
import { standarddarstellung } from './standarddarstellung.ts';

const ALLE: Record<string, Darstellung> = { ja, song };
/** Fächer, für die es ein Modul gibt, auch wenn ihre Inhalte noch fehlen. */
export const MODULNAMEN: Record<string, string> = { ja: 'Kotonoha', song: 'Songwriting' };
export const darstellungFuer = (fach: string): Darstellung => ALLE[fach] ?? standarddarstellung;
