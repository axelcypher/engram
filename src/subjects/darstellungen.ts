import type { Darstellung } from '../core/bild.ts';
import { darstellung as ja } from './ja/darstellung.ts';
import { darstellung as song } from './song/darstellung.ts';
import { standarddarstellung } from './standarddarstellung.ts';

const ALLE: Record<string, Darstellung> = { ja, song };
export const darstellungFuer = (fach: string): Darstellung => ALLE[fach] ?? standarddarstellung;
