import { createHash, randomBytes } from 'node:crypto';
import { Importfehler } from './bestand.ts';
import type { Db } from './db.ts';
import { type Bericht, liesZip, spieleEin } from './import.ts';
import type { Medienablage } from './medien.ts';

const sha256 = (d: Uint8Array): string => createHash('sha256').update(d).digest('hex');

/** Spielt ein ZIP ein, gleich auf welchem Weg es kam. Die Probe legt nichts ab, auch keinen Ton.
 * Immer nur eines, denn entpackt sind sie groß. */
export function nimmLieferung(db: Db, ablage: Medienablage, zip: Uint8Array, anlass: { wer: string | null; grund: string }, probe = false): Promise<{ ton: number; bericht?: Bericht }> {
  const r = zuletzt.then(() => packeAus(db, ablage, zip, anlass, probe));
  zuletzt = r.catch(() => {});
  return r;
}
let zuletzt: Promise<unknown> = Promise.resolve();

async function packeAus(db: Db, ablage: Medienablage, zip: Uint8Array, anlass: { wer: string | null; grund: string }, probe: boolean): Promise<{ ton: number; bericht?: Bericht }> {
  const l = liesZip(zip), ton = l.art === 'ton' ? l.dateien : l.ton;
  if (!probe) for (const d of ton) await ablage.lege(d);
  return l.art === 'ton' ? { ton: ton.length } : { ton: ton.length, bericht: await spieleEin(db, ablage, l.paket, { probe, anlass, ...(probe ? { ton: new Set(ton.map(sha256)) } : {}) }) };
}

export const TEIL_HOECHSTENS = 2 * 1024 * 1024;
const OFFEN_HOECHSTENS = 20 * 1024 * 1024, TEILE_GELTEN = 60 * 60_000, FREIGABE_GILT = 30 * 60_000;

/** Ein ZIP in kleinen Teilen, für Agenten ohne eigenen Weg zum Server. Bleibt nur im Speicher und verfällt von selbst. */
export class Teilannahme {
  private offen = new Map<string, { von: number; teile: Map<number, Uint8Array>; bis: number }>();

  private raeumeAuf(): void {
    for (const [sha, p] of this.offen) if (p.bis < Date.now()) this.offen.delete(sha);
  }

  nimm(zip: string, nr: number, von: number, daten: Uint8Array, soll: string): { da: number; von: number; fehlend: number[] } {
    this.raeumeAuf();
    if (nr > von) throw new Importfehler([`Teil ${nr} von ${von} gibt es nicht.`]);
    if (sha256(daten) !== soll) throw new Importfehler([`Die Prüfsumme von Teil ${nr} passt nicht, er kam nicht richtig an. Bitte noch einmal schicken.`]);
    let p = this.offen.get(zip);
    // Anders zerschnitten: von vorn
    if (p?.von !== von) p = { von, teile: new Map<number, Uint8Array>(), bis: 0 };
    const groesse = (x: { teile: Map<number, Uint8Array> }) => [...x.teile.values()].reduce((s, t) => s + t.length, 0), eigene = groesse(p) - (p.teile.get(nr)?.length ?? 0) + daten.length;
    if (eigene > OFFEN_HOECHSTENS) throw new Importfehler([`Mehr als ${OFFEN_HOECHSTENS / 1024 / 1024} MB gehen nicht in Teilen. Dafür gibt es „einspielfreigabe“.`]);
    p.teile.set(nr, daten);
    p.bis = Date.now() + TEILE_GELTEN;
    // Hinten anfügen: Reicht der Platz nicht, weicht, was am längsten liegt.
    this.offen.delete(zip);
    this.offen.set(zip, p);
    let belegt = [...this.offen.values()].reduce((s, x) => s + groesse(x), 0);
    for (const [k, x] of this.offen) if (belegt > OFFEN_HOECHSTENS && k !== zip) { belegt -= groesse(x); this.offen.delete(k); }
    return { da: p.teile.size, von, fehlend: this.fehlend(p) };
  }

  private fehlend = (p: { von: number; teile: Map<number, Uint8Array> }): number[] => Array.from({ length: p.von }, (_, i) => i + 1).filter((i) => !p.teile.has(i));

  /** Das zusammengesetzte ZIP. Es bleibt liegen, damit auf die Probe das Einspielen folgen kann. */
  ganz(zip: string): Uint8Array {
    this.raeumeAuf();
    const p = this.offen.get(zip);
    if (!p) throw new Importfehler(['Von diesem ZIP ist nichts da. Entweder ist es schon eingespielt, das zeigt „verlauf“, oder die Teile sind verfallen und müssen noch einmal kommen.']);
    const fehlend = this.fehlend(p);
    if (fehlend.length) throw new Importfehler([`Es fehlen noch die Teile ${fehlend.join(', ')}.`]);
    const d = Buffer.concat(Array.from({ length: p.von }, (_, i) => p.teile.get(i + 1)!));
    if (sha256(d) !== zip) { this.offen.delete(zip); throw new Importfehler(['Zusammengesetzt passt die Prüfsumme des ZIPs nicht. Die Teile sind verworfen, bitte von vorn schicken.']); }
    return d;
  }

  fertig(zip: string): void { this.offen.delete(zip); }
}

export interface Freigabe { wer: string; grund: string; probe: boolean; bis: number }

/** Kurz gültige Erlaubnis, genau ein ZIP einzuspielen, für große Pakete und Agenten, die den Server erreichen. */
export class Freigaben {
  private offen = new Map<string, Freigabe>();

  erteile(f: Omit<Freigabe, 'bis'>): { schluessel: string; bis: string } {
    for (const [k, x] of this.offen) if (x.bis < Date.now()) this.offen.delete(k);
    if (this.offen.size >= 20) throw new Importfehler(['Es sind schon 20 Freigaben offen. Sie verfallen nach 30 Minuten.']);
    const schluessel = randomBytes(32).toString('base64url'), bis = Date.now() + FREIGABE_GILT;
    this.offen.set(sha256(Buffer.from(schluessel)), { ...f, bis });
    return { schluessel, bis: new Date(bis).toISOString() };
  }

  private kennung = (kopf: string | undefined): string => sha256(Buffer.from((kopf ?? '').replace(/^Bearer /, '')));

  pruefe(kopf: string | undefined): Freigabe | undefined {
    const f = this.offen.get(this.kennung(kopf));
    return f && f.bis >= Date.now() ? f : undefined;
  }

  /** Nimmt die Freigabe an sich, damit sie auch bei einer abgerissenen Verbindung nur einmal gilt. */
  verbrauche(kopf: string | undefined): Freigabe | undefined {
    const f = this.pruefe(kopf);
    if (f && !f.probe) this.offen.delete(this.kennung(kopf));
    return f;
  }
  /** Nach einem Fehler gilt sie wieder. */
  gibZurueck(kopf: string | undefined, f: Freigabe): void { this.offen.set(this.kennung(kopf), f); }
}
