import { strToU8, zipSync } from 'fflate';
import type { Paket } from '../../src/core/types.ts';

/** Ein Kartensatz als ZIP, wie er geliefert wird. */
export function zip(p: Paket): Buffer {
  const datei = (art: string) => p.manifest.fach.arten.find((a) => a.art === art)!.datei, dateien: Record<string, unknown[]> = { beziehungen: p.beziehungen, medien: p.medien };
  for (const a of p.manifest.fach.arten) dateien[a.datei] = [];
  for (const e of p.eintraege) dateien[datei(e.art)]!.push(e);
  const manifest = { ...p.manifest, dateien: Object.fromEntries(Object.entries(dateien).map(([n, l]) => [n, { datei: `${n}.json`, anzahl: l.length }])) };
  return Buffer.from(zipSync({ 'x/manifest.json': strToU8(JSON.stringify(manifest)), ...Object.fromEntries(Object.entries(dateien).map(([n, l]) => [`x/${n}.json`, strToU8(JSON.stringify({ eintraege: l }))])) }));
}
