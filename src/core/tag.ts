/** Lerntage sind Kalendertage (YYYY-MM-DD) in der Ortszeit des Geräts, Wechsel um 04:00 Uhr. */

const zwei = (n: number) => String(n).padStart(2, '0');

export function lerntagVon(zeit: Date, wechselStunde = 4): string {
  const d = new Date(zeit);
  if (d.getHours() < wechselStunde) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

const nummer = (tag: string) => Math.round(Date.parse(`${tag}T00:00:00Z`) / 86_400_000);

/** Tage von a bis b, negativ wenn b davor liegt. */
export const tageZwischen = (a: string, b: string): number => nummer(b) - nummer(a);

export const tagPlus = (tag: string, n: number): string => new Date((nummer(tag) + n) * 86_400_000).toISOString().slice(0, 10);
