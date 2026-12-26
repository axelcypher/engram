import type { Fachmodul } from '../core/modul.ts';
import { ja } from './ja/index.ts';
import { song } from './song/index.ts';

const MODULE = new Map<string, Fachmodul>([ja, song].map((m) => [m.id, m]));

/** Fächer ohne Modul laufen mit den Standardregeln des Kerns. */
export const modulFuer = (fach: string): Fachmodul => MODULE.get(fach) ?? { id: fach };
