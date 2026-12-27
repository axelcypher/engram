import { createHash } from 'node:crypto';
import { Importfehler } from './bestand.ts';

const HOECHSTENS = 100 * 1024 * 1024, WEITERLEITUNGEN = 3, FRIST = 120_000;

/** Von hier holt der Server Pakete, wenn nichts anderes eingestellt ist: Dateien aus GitHub-Repos und -Releases. */
export const PAKETQUELLEN = ['raw.githubusercontent.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];

const nein = (text: string): never => { throw new Importfehler([text]); };
/** Die Adresse kann einen kurzlebigen Schlüssel enthalten und steht deshalb in keiner Meldung. */
function pruefeAdresse(adresse: string | URL, quellen: readonly string[], basis?: URL): URL {
  const u = URL.canParse(adresse, basis) ? new URL(adresse, basis) : nein('Das ist keine gültige Adresse.');
  if (u.protocol !== 'https:' || u.username || u.password || u.port) nein('Pakete kommen nur über https, ohne Anmeldung und Port in der Adresse.');
  if (!quellen.includes(u.hostname)) nein(`Von „${u.hostname}“ holt dieser Server nichts. Erlaubt: ${quellen.join(', ')}.`);
  return u;
}

let laeuft = false;
/** Ein Paket nach dem anderen, denn es liegt bis zum Ende des Einspielens ganz im Speicher. */
export async function einesNachDemAnderen<T>(arbeit: () => Promise<T>): Promise<T> {
  if (laeuft) return nein('Es wird gerade ein anderes Paket geholt. Bitte gleich noch einmal.');
  laeuft = true;
  try { return await arbeit(); } finally { laeuft = false; }
}

/** Holt ein ZIP von einer erlaubten Adresse. Angenommen wird es nur mit der genannten Prüfsumme. */
export async function holePaket(adresse: string, soll: string, quellen: readonly string[], hole: typeof fetch = fetch): Promise<Uint8Array> {
  let ziel = pruefeAdresse(adresse, quellen);
  const abbruch = AbortSignal.timeout(FRIST);
  try {
    for (let n = 0; ; n++) {
      const r = await hole(ziel, { redirect: 'manual', signal: abbruch, headers: { 'user-agent': 'engram', accept: '*/*' } });
      if (r.status >= 300 && r.status < 400) {
        await r.body?.cancel();
        if (n >= WEITERLEITUNGEN) nein('Die Adresse leitet zu oft weiter.');
        ziel = pruefeAdresse(r.headers.get('location') ?? '', quellen, ziel);
        continue;
      }
      if (!r.ok || !r.body) { await r.body?.cancel(); return nein(`Die Quelle antwortet mit ${r.status}. Signierte Adressen gelten nur kurz, vielleicht braucht es eine neue.`); }
      const teile: Uint8Array[] = [], h = createHash('sha256');
      let groesse = 0;
      for await (const t of r.body as unknown as AsyncIterable<Uint8Array>) {
        groesse += t.length;
        if (groesse > HOECHSTENS) nein(`Das Paket ist größer als ${HOECHSTENS / 1024 / 1024} MB.`);
        h.update(t);
        teile.push(t);
      }
      if (h.digest('hex') !== soll) nein('Die Prüfsumme passt nicht: Das ist eine andere Datei, oder sie kam nicht vollständig an.');
      return Buffer.concat(teile);
    }
  } catch (e) {
    if (e instanceof Importfehler) throw e;
    return nein(abbruch.aborted ? 'Die Quelle antwortet zu langsam.' : `Die Quelle „${ziel.hostname}“ ist von diesem Server aus nicht erreichbar.`);
  }
}
