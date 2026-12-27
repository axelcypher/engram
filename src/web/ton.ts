const ABLAGE = 'engram-ton', GLEICHZEITIG = 4;
const pfad = (sha: string) => `/api/medien/${sha}`;
const ablage = () => (typeof caches === 'undefined' ? null : caches.open(ABLAGE).catch(() => null));

async function hole(sha: string): Promise<Response | null> {
  const a = await ablage(), da = await a?.match(pfad(sha));
  if (da) return da;
  const r = await fetch(pfad(sha)).catch(() => null);
  if (!r?.ok) return null;
  await a?.put(pfad(sha), r.clone()).catch(() => {});
  return r;
}

// Ein einziges Element: Nach dem ersten Antippen darf es auf dem Handy auch von selbst spielen.
let spieler: HTMLAudioElement | undefined, url = '', lauf = 0;

/** Wer sonst gerade Ton benutzt: Er hört auf, oder er meldet, dass jetzt nichts anderes spielen darf. */
export const stoere = new Set<() => boolean>();

export async function spiele(sha: string | undefined): Promise<void> {
  if (!sha) return;
  if ([...stoere].some((f) => f())) return;
  const n = ++lauf;
  spieler ??= new Audio();
  spieler.pause();
  const r = await hole(sha), b = await r?.blob();
  if (!b || n !== lauf) return;
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(b);
  spieler.src = url;
  await spieler.play().catch(() => {});
}

/** Ton als Daten, zum Vergleichen mit der eigenen Aufnahme. */
export const tonDaten = async (sha: string): Promise<ArrayBuffer | undefined> => (await hole(sha))?.arrayBuffer();

export function halt(): void { lauf++; spieler?.pause(); }

/** Lädt Ton im Hintergrund. Meldet Fortschritt, bricht ohne Verbindung ab. */
export async function lade(liste: string[], fortschritt?: (da: number, von: number) => void, weiter: () => boolean = () => true): Promise<boolean> {
  const a = await ablage();
  if (!a) return false;
  const da = new Set((await a.keys()).map((r) => new URL(r.url).pathname)), fehlt = liste.filter((s) => !da.has(pfad(s)));
  let fertig = liste.length - fehlt.length, gut = true;
  fortschritt?.(fertig, liste.length);
  await Promise.all(Array.from({ length: GLEICHZEITIG }, async () => {
    for (let s = fehlt.shift(); s && gut && weiter(); s = fehlt.shift()) {
      if (await hole(s)) fortschritt?.(++fertig, liste.length); else gut = false;
    }
  }));
  return gut;
}

export const leereTon = async (): Promise<void> => { if (typeof caches !== 'undefined') await caches.delete(ABLAGE).catch(() => false); };
