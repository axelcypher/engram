import { readFileSync } from 'node:fs';
import type { TutorCli } from '../core/tutor.ts';

/** Liest NAME oder den Inhalt der Datei aus NAME_FILE. */
function wert(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const datei = env[`${name}_FILE`];
  return (datei ? readFileSync(datei, 'utf8').trim() : env[name]) || undefined;
}

export interface Konfiguration {
  port: number;
  host: string;
  datenbank: string;
  /** Adresse, unter der die App im Browser erreichbar ist, ohne Schrägstrich am Ende. */
  adresse: string;
  medien: string;
  oidc?: { discovery: string; clientId: string; clientSecret?: string; scopes: string };
  /** Kennungen (sub), die Kartensätze einspielen dürfen. Ohne Angabe: das erste Konto. */
  verwaltung: string[];
  /** Nur für Entwicklung und Tests: Anmeldung ohne Anbieter. */
  testanmeldung: boolean;
  /** Vertrauenswürdige Proxys, die X-Forwarded-* setzen. */
  proxy: boolean;
  /** Zugang für Agenten unter `/mcp`. Ohne Schlüssel gibt es ihn nicht. */
  mcp?: { schluessel: string; hinweise?: string; /** Rechner, von denen „hole_paket“ laden darf. */ quellen?: string[] };
  /** KI-Tutor. Ohne Adresse gibt es ihn nicht. */
  tutor?: Tutorkonfiguration;
}

export interface Tutorkonfiguration {
  url: string;
  schluessel: string;
  /** Kennungen (sub), die ihn benutzen dürfen. Ohne Angabe: wer Kartensätze einspielen darf. */
  konten: string[];
  /** Modell je CLI. Eine CLI ohne Modell steht nicht zur Wahl. */
  modelle: Partial<Record<TutorCli, string>>;
}

export function ladeKonfiguration(env: NodeJS.ProcessEnv = process.env): Konfiguration {
  const w = (n: string) => wert(env, n), liste = (n: string) => (w(n) ?? '').split(',').map((s) => s.trim()).filter(Boolean), port = Number(w('PORT') ?? 8080);
  const datenbank = w('DATABASE_URL') ?? (w('DB_HOST')
    ? `postgres://${encodeURIComponent(w('DB_USER') ?? 'engram')}:${encodeURIComponent(w('DB_PASSWORD') ?? '')}@${w('DB_HOST')}:${w('DB_PORT') ?? 5432}/${w('DB_NAME') ?? 'engram'}`
    : undefined);
  if (!datenbank) throw new Error('DATABASE_URL oder DB_HOST fehlt.');
  const discovery = w('OIDC_DISCOVERY_URL'), clientId = w('OIDC_CLIENT_ID'), testanmeldung = w('TEST_LOGIN') === 'true';
  if (!testanmeldung && !(discovery && clientId)) throw new Error('OIDC_DISCOVERY_URL und OIDC_CLIENT_ID fehlen.');
  const adresse = (w('PUBLIC_URL') ?? `http://localhost:${port}`).replace(/\/+$/, '');
  if (testanmeldung && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(adresse)) throw new Error('TEST_LOGIN ist nur mit einer PUBLIC_URL auf localhost erlaubt.');
  const schluessel = w('MCP_API_KEY');
  if (schluessel && schluessel.length < 32) throw new Error('MCP_API_KEY braucht mindestens 32 Zeichen.');
  const quellen = w('MCP_PACKAGE_HOSTS')?.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const tutorUrl = w('TUTOR_URL'), tutorKey = w('TUTOR_KEY') ?? '';
  if (tutorUrl && tutorKey.length < 32) throw new Error('TUTOR_KEY braucht mindestens 32 Zeichen.');
  return {
    tutor: tutorUrl ? { url: tutorUrl.replace(/\/+$/, ''), schluessel: tutorKey, konten: liste('TUTOR_SUBJECTS'), modelle: { claude: w('TUTOR_CLAUDE_MODEL') ?? 'claude-sonnet-5-6', ...(w('TUTOR_GPT_MODEL') && { codex: w('TUTOR_GPT_MODEL') }) } } : undefined,
    mcp: schluessel ? { schluessel, hinweise: w('MCP_INSTRUCTIONS'), quellen } : undefined,
    port, host: w('HOST') ?? '0.0.0.0', datenbank, adresse, medien: w('MEDIA_DIR') ?? 'daten/medien', testanmeldung, proxy: w('TRUST_PROXY') === 'true',
    oidc: discovery && clientId ? { discovery, clientId, clientSecret: w('OIDC_CLIENT_SECRET'), scopes: w('OIDC_SCOPES') ?? 'openid profile email' } : undefined,
    verwaltung: liste('ADMIN_SUBJECTS'),
  };
}
