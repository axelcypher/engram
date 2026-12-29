import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as oidc from 'openid-client';
import type { Db } from './db.ts';
import type { Konfiguration } from './konfiguration.ts';

export interface Konto {
  id: string;
  name: string;
  verwaltet: boolean;
  /** Kennung beim Anbieter der Anmeldung. */
  subjekt: string;
}

const TAGE = 60, COOKIE = 'engram', FLUSS = 'engram_anmeldung';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

export class Anmeldung {
  private anbieter?: Promise<oidc.Configuration>;
  private readonly db: Db;
  private readonly k: Konfiguration;

  constructor(db: Db, k: Konfiguration) {
    this.db = db;
    this.k = k;
  }

  private get cookie() {
    return { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: this.k.adresse.startsWith('https:') };
  }

  /** Erst bei Bedarf laden, damit die App auch startet, wenn der Anbieter gerade nicht antwortet. */
  private lade(): Promise<oidc.Configuration> {
    const { discovery, clientId, clientSecret } = this.k.oidc!;
    const url = new URL(discovery), lokal = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    this.anbieter ??= oidc.discovery(url, clientId, clientSecret, undefined, lokal ? { execute: [oidc.allowInsecureRequests] } : undefined).catch((e) => { this.anbieter = undefined; throw e; });
    return this.anbieter;
  }

  async konto(req: FastifyRequest): Promise<Konto | null> {
    const wert = req.cookies[COOKIE];
    if (!wert) return null;
    const r = await this.db.query<Konto>('select k.id, k.name, k.verwaltet, k.subjekt from anmeldung a join konto k on k.id = a.konto where a.schluessel = $1 and a.ablauf > now()', [hash(wert)]);
    const x = r.rows[0], liste = this.k.verwaltung;
    // Mit fester Liste gilt sie sofort, nicht erst ab der nächsten Anmeldung.
    return x ? { id: x.id, name: x.name, subjekt: x.subjekt, verwaltet: liste.length ? liste.includes(x.subjekt) : x.verwaltet } : null;
  }

  private async beginne(antwort: FastifyReply, aussteller: string, subjekt: string, name: string, idToken?: string): Promise<void> {
    const liste = this.k.verwaltung;
    const r = await this.db.query<{ id: string }>(
      `insert into konto (aussteller, subjekt, name, verwaltet) values ($1, $2, $3, $4 or ($5 and not exists (select 1 from konto)))
       on conflict (aussteller, subjekt) do update set name = excluded.name, verwaltet = case when $5 then konto.verwaltet else $4 end returning id`,
      [aussteller, subjekt, name, liste.includes(subjekt), liste.length === 0],
    );
    const wert = randomBytes(32).toString('base64url');
    await this.db.query('delete from anmeldung where ablauf < now()');
    await this.db.query(`insert into anmeldung (schluessel, konto, id_token, ablauf) values ($1, $2, $3, now() + make_interval(days => $4))`, [hash(wert), r.rows[0]!.id, idToken ?? null, TAGE]);
    antwort.setCookie(COOKIE, wert, { ...this.cookie, maxAge: TAGE * 86_400 });
  }

  registriere(app: FastifyInstance): void {
    app.get('/auth/login', async (_req, antwort) => {
      if (this.k.testanmeldung) {
        await this.beginne(antwort, 'test', 'test', 'Testkonto');
        return antwort.redirect('/');
      }
      const c = await this.lade(), verifier = oidc.randomPKCECodeVerifier(), state = oidc.randomState(), nonce = oidc.randomNonce();
      const ziel = oidc.buildAuthorizationUrl(c, {
        redirect_uri: `${this.k.adresse}/auth/callback`, scope: this.k.oidc!.scopes, state, nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256',
      });
      antwort.setCookie(FLUSS, JSON.stringify({ verifier, state, nonce }), { ...this.cookie, path: '/auth', maxAge: 600 });
      return antwort.redirect(ziel.href);
    });

    app.get('/auth/callback', async (req, antwort) => {
      if (!this.k.oidc) return antwort.code(404).send();
      let fluss: { verifier: string; state: string; nonce: string };
      try { fluss = JSON.parse(req.cookies[FLUSS] ?? '') as typeof fluss; } catch { return antwort.redirect('/auth/login'); }
      antwort.clearCookie(FLUSS, { ...this.cookie, path: '/auth' });
      try {
        const t = await oidc.authorizationCodeGrant(await this.lade(), new URL(req.url, this.k.adresse), { pkceCodeVerifier: fluss.verifier, expectedState: fluss.state, expectedNonce: fluss.nonce, idTokenExpected: true });
        const c = t.claims()!, name = [c.name, c.preferred_username, c.email].find((x): x is string => typeof x === 'string' && x !== '') ?? 'Konto';
        await this.beginne(antwort, c.iss, c.sub, name, t.id_token);
      } catch (e) {
        req.log.warn({ fehler: (e as Error).message }, 'Anmeldung fehlgeschlagen');
        return antwort.code(400).type('text/html; charset=utf-8').send('<!doctype html><html lang="de"><title>Anmeldung</title><p>Die Anmeldung hat nicht geklappt. <a href="/auth/login">Noch einmal versuchen</a></p></html>');
      }
      return antwort.redirect('/');
    });

    app.post('/auth/logout', async (req, antwort) => {
      const wert = req.cookies[COOKIE];
      let ziel = '/';
      if (wert) {
        const r = await this.db.query<{ id_token: string | null }>('delete from anmeldung where schluessel = $1 returning id_token', [hash(wert)]);
        const idToken = r.rows[0]?.id_token;
        if (this.k.oidc && idToken) {
          const c = await this.lade().catch(() => null);
          if (c?.serverMetadata().end_session_endpoint) ziel = oidc.buildEndSessionUrl(c, { id_token_hint: idToken, post_logout_redirect_uri: `${this.k.adresse}/` }).href;
        }
      }
      antwort.clearCookie(COOKIE, this.cookie);
      return { ziel };
    });
  }
}
