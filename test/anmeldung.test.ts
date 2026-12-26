import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baueApp } from '../src/server/app.ts';
import { type Db, migriere, verbinde } from '../src/server/db.ts';
import { ladeKonfiguration } from '../src/server/konfiguration.ts';

const url = process.env.TEST_DATABASE_URL, adresse = 'https://engram.example';

/** Ein kleiner Anbieter: gibt für jeden Code ein Token des gerade angemeldeten Benutzers aus. */
class Anbieter {
  server!: Server;
  aussteller = '';
  benutzer = { sub: 'anna', name: 'Anna' };
  private codes = new Map<string, { nonce: string; challenge: string }>();
  private readonly paar = generateKeyPairSync('rsa', { modulusLength: 2048 });

  async starte(): Promise<void> {
    this.server = createServer((req, res) => {
      let text = '';
      req.on('data', (d: Buffer) => { text += d.toString(); });
      req.on('end', () => {
        const json = (o: unknown, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
        if (req.url === '/.well-known/openid-configuration')
          return json({
            issuer: this.aussteller, authorization_endpoint: `${this.aussteller}/authorize`, token_endpoint: `${this.aussteller}/token`, jwks_uri: `${this.aussteller}/jwks`,
            end_session_endpoint: `${this.aussteller}/ende`, response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
          });
        if (req.url === '/jwks') return json({ keys: [{ ...this.paar.publicKey.export({ format: 'jwk' }), kid: '1', use: 'sig', alg: 'RS256' }] });
        const p = new URLSearchParams(text), code = this.codes.get(p.get('code') ?? '');
        this.codes.delete(p.get('code') ?? '');
        if (!code || createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url') !== code.challenge) return json({ error: 'invalid_grant' }, 400);
        const jetzt = Math.floor(Date.now() / 1000), b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
        const kopf = `${b64({ alg: 'RS256', kid: '1' })}.${b64({ iss: this.aussteller, aud: 'engram', iat: jetzt, exp: jetzt + 60, nonce: code.nonce, ...this.benutzer })}`;
        return json({ access_token: 'x', token_type: 'Bearer', id_token: `${kopf}.${sign('sha256', Buffer.from(kopf), this.paar.privateKey).toString('base64url')}` });
      });
    });
    await new Promise<void>((r) => { this.server.listen(0, '127.0.0.1', r); });
    this.aussteller = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  /** Was der Browser nach der Anmeldung beim Anbieter aufruft. */
  rueckkehr(ziel: URL): string {
    const code = `code-${this.codes.size}-${Math.random()}`;
    this.codes.set(code, { nonce: ziel.searchParams.get('nonce')!, challenge: ziel.searchParams.get('code_challenge')! });
    return `/auth/callback?code=${encodeURIComponent(code)}&state=${ziel.searchParams.get('state')}`;
  }
}

describe.skipIf(!url)('Anmeldung über OpenID Connect', () => {
  const anbieter = new Anbieter();
  let db: Db, app: FastifyInstance;
  const setze = (r: { cookies: { name: string; value: string }[] }) => r.cookies.filter((c) => c.value).map((c) => `${c.name}=${encodeURIComponent(c.value)}`).join('; ');
  const beginne = async () => { const r = await app.inject('/auth/login'); return { r, ziel: new URL(r.headers.location as string), cookie: setze(r) }; };
  const melde = async () => { const { ziel, cookie } = await beginne(); return app.inject({ url: anbieter.rueckkehr(ziel), headers: { cookie } }); };
  const ich = async (cookie: string) => (await app.inject({ url: '/api/ich', headers: { cookie } })).json<{ id: string; name: string; verwaltet: boolean }>();

  beforeAll(async () => {
    await anbieter.starte();
    db = verbinde(url!);
    await db.query('drop schema public cascade; create schema public');
    await migriere(db, 'migrations');
    app = await baueApp(db, ladeKonfiguration({ DATABASE_URL: url, PUBLIC_URL: adresse, OIDC_DISCOVERY_URL: `${anbieter.aussteller}/.well-known/openid-configuration`, OIDC_CLIENT_ID: 'engram', OIDC_CLIENT_SECRET: 'geheim' }));
  });
  afterAll(async () => { await app?.close(); await db?.end(); anbieter.server?.close(); });

  it('leitet zum Anbieter und legt das Konto an', async () => {
    const { ziel } = await beginne();
    expect(ziel.searchParams.get('redirect_uri')).toBe(`${adresse}/auth/callback`);
    expect(ziel.searchParams.get('code_challenge_method')).toBe('S256');
    const r = await melde();
    expect(r.headers.location).toBe('/');
    expect(r.cookies.find((c) => c.name === 'engram')).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });
    expect(await ich(setze(r))).toMatchObject({ name: 'Anna', verwaltet: true });
  });
  it('erkennt ein Konto an der Kennung wieder, nicht am Namen', async () => {
    const vorher = await ich(setze(await melde()));
    anbieter.benutzer = { sub: 'anna', name: 'Anna Neu' };
    expect(await ich(setze(await melde()))).toMatchObject({ id: vorher.id, name: 'Anna Neu', verwaltet: true });
    anbieter.benutzer = { sub: 'ben', name: 'Anna Neu' };
    const ben = await ich(setze(await melde()));
    expect(ben.id).not.toBe(vorher.id);
    expect(ben.verwaltet).toBe(false);
  });
  it('lehnt einen fremden Zustand und einen benutzten Code ab', async () => {
    const { ziel, cookie } = await beginne(), pfad = anbieter.rueckkehr(ziel);
    expect((await app.inject({ url: pfad.replace(/state=.*/, 'state=fremd'), headers: { cookie } })).statusCode).toBe(400);
    expect((await app.inject({ url: pfad, headers: { cookie } })).statusCode).toBe(302);
    expect((await app.inject({ url: pfad, headers: { cookie } })).statusCode).toBe(400);
    expect((await app.inject(pfad)).headers.location).toBe('/auth/login');
  });
  it('meldet auch beim Anbieter ab', async () => {
    const cookie = setze(await melde());
    const r = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie, origin: adresse } }), ziel = new URL(r.json<{ ziel: string }>().ziel);
    expect(ziel.pathname).toBe('/ende');
    expect(ziel.searchParams.get('id_token_hint')).toBeTruthy();
    expect((await app.inject({ url: '/api/ich', headers: { cookie } })).statusCode).toBe(401);
  });
});
