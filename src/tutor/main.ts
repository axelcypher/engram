import { readFileSync } from 'node:fs';
import { VERBOTEN } from './befehle.ts';
import { baueDienst } from './dienst.ts';

const env = process.env, wert = (n: string) => (env[`${n}_FILE`] ? readFileSync(env[`${n}_FILE`]!, 'utf8') : (env[n] ?? '')).trim();
const verboten = VERBOTEN.filter((n) => env[n] !== undefined);
if (verboten.length) throw new Error(`Nicht erlaubt, sonst liefe es über ein API-Konto: ${verboten.join(', ')}`);
const schluessel = wert('TUTOR_KEY');
if (schluessel.length < 32) throw new Error('TUTOR_KEY braucht mindestens 32 Zeichen');
const bin = env.TUTOR_BIN ?? '/app/node_modules/.bin', port = Number(env.PORT ?? 8090);
const server = await baueDienst({ schluessel, programme: { claude: `${bin}/claude`, codex: `${bin}/codex` }, daten: env.TUTOR_DATA ?? '/daten', tmp: env.TUTOR_TMP ?? '/tmp/tutor', proxy: env.HTTPS_PROXY || undefined });
server.listen(port, () => console.log(JSON.stringify({ bereit: port })));
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => { server.close(); server.closeAllConnections(); setTimeout(() => process.exit(0), 3500).unref(); });
