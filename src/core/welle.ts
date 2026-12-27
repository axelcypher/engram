/** Lautstärke einer Aufnahme als Bild, und wo darin etwas zu hören ist. Bewertet wird nichts. */

const FENSTER_S = 0.02, RAND_S = 0.08;
/** Leiser als das ist nur Rauschen. */
const STILLE = 0.012;

/** Größter Ausschlag je Fenster. */
function spitzen(daten: Float32Array, breite: number): number[] {
  const aus: number[] = [];
  for (let i = 0; i < daten.length; i += breite) {
    let m = 0;
    for (let k = i; k < Math.min(i + breite, daten.length); k++) m = Math.max(m, Math.abs(daten[k]!));
    aus.push(m);
  }
  return aus;
}

/** Der Teil, in dem gesprochen wird, in Sekunden, mit etwas Rand. Nichts, wenn alles still ist. */
export function gesprochen(daten: Float32Array, rate: number): { von: number; bis: number; laut: number } | undefined {
  const breite = Math.max(1, Math.round(rate * FENSTER_S)), s = spitzen(daten, breite), laut = Math.max(0, ...s.map((x, i) => Math.min(x, s[i + 1] ?? 0, s[i + 2] ?? 0)));
  // Ein einzelnes Knacken, etwa vom Tippen auf den Knopf, zählt nicht als Sprache und auch nicht für die Lautstärke
  if (laut < STILLE) return undefined;
  const da = s.map((x) => x > Math.max(STILLE, laut * 0.08)), fest = da.map((x, i) => x && (da[i - 1] || da[i + 1]) && (da[i - 2] || da[i + 2]));
  const erster = fest.indexOf(true), letzter = fest.lastIndexOf(true);
  if (erster < 0) return undefined;
  return { von: Math.max(0, erster * FENSTER_S - RAND_S), bis: Math.min(daten.length / rate, (letzter + 1) * FENSTER_S + RAND_S), laut };
}

/** Balken für das Bild, der lauteste ist 1. */
export function balken(daten: Float32Array, rate: number, { von, bis, laut }: { von: number; bis: number; laut: number }, jeSekunde: number): number[] {
  const teil = daten.subarray(Math.round(von * rate), Math.round(bis * rate));
  return spitzen(teil, Math.max(1, Math.round(rate / jeSekunde))).map((x) => Math.min(1, x / laut));
}
