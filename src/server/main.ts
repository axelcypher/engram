import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baueApp } from './app.ts';
import { migriere, verbinde } from './db.ts';
import { ladeKonfiguration } from './konfiguration.ts';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '../..');
const k = ladeKonfiguration(), db = verbinde(k.datenbank);
db.on('error', (e) => console.error('Datenbank:', e.message));

// Die Datenbank startet im selben Verbund und darf etwas später bereit sein.
for (let versuch = 1; ; versuch++) {
  try { await migriere(db, join(wurzel, 'migrations')); break; } catch (e) {
    const grund = e as { code?: string; message: string };
    if (versuch >= 30 || !['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', '57P03'].includes(grund.code ?? '')) throw e;
    await new Promise((r) => setTimeout(r, 1000));
  }
}
const app = await baueApp(db, k, join(wurzel, 'dist/web'));
await app.listen({ port: k.port, host: k.host });
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => void app.close().then(() => db.end()).then(() => process.exit(0)));
