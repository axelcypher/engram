import { createHash } from 'node:crypto';
import { access, mkdir, open, rename } from 'node:fs/promises';
import { join } from 'node:path';

/** Tondateien liegen unter ihrer Prüfsumme, der Name aus der Lieferung spielt keine Rolle. */
export class Medienablage {
  readonly ordner: string;
  constructor(ordner: string) { this.ordner = ordner; }

  pfad = (sha: string): string => join(this.ordner, sha.slice(0, 2), sha);
  hat = (sha: string): Promise<boolean> => access(this.pfad(sha)).then(() => true, () => false);

  async lege(daten: Uint8Array): Promise<string> {
    const sha = createHash('sha256').update(daten).digest('hex');
    if (await this.hat(sha)) return sha;
    const ziel = this.pfad(sha), vorlaeufig = `${ziel}.${process.pid}.${Math.random().toString(36).slice(2)}`;
    await mkdir(join(this.ordner, sha.slice(0, 2)), { recursive: true });
    // Erst sicher auf der Platte, dann unter dem endgültigen Namen: Eine Datei ist ganz da oder gar nicht.
    const datei = await open(vorlaeufig, 'w');
    try { await datei.writeFile(daten); await datei.sync(); } finally { await datei.close(); }
    await rename(vorlaeufig, ziel);
    return sha;
  }

  async fehlende(sha: string[]): Promise<string[]> {
    const da = await Promise.all(sha.map(this.hat));
    return sha.filter((_, i) => !da[i]);
  }
}
