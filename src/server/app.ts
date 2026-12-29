import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import cookie from '@fastify/cookie';
import statisch from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { Eingabefehler, gleicheAb, pruefeEreignisse } from './abgleich.ts';
import { Anmeldung, type Konto } from './anmeldung.ts';
import type { Db } from './db.ts';
import { Importfehler } from './bestand.ts';
import { Freigaben, nimmLieferung } from './lieferung.ts';
import { istMcp, registriereMcp } from './mcp.ts';
import { meldungen } from './meldungen.ts';
import type { Konfiguration } from './konfiguration.ts';
import { Medienablage } from './medien.ts';
import { registriereTutor } from './tutor/routen.ts';
import { Tutor } from './tutor/tutor.ts';

const packe = promisify(gzip);
const ZIP_HOECHSTENS = 100 * 1024 * 1024, MIT_FREIGABE = '/einspielen';

declare module 'fastify' {
  interface FastifyRequest { konto?: Konto | null }
}

export async function baueApp(db: Db, k: Konfiguration, web?: string): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV === 'test' ? false : {
    // Ohne Abfrageteil: Bei der Rückkehr von der Anmeldung steht dort der Code.
    serializers: { req: (r: FastifyRequest) => ({ method: r.method, url: r.url.split('?')[0], remoteAddress: r.ip }) },
  }, trustProxy: k.proxy, bodyLimit: 4 * 1024 * 1024 });
  const ablage = new Medienablage(k.medien), anmeldung = new Anmeldung(db, k), tutor = k.tutor && new Tutor(db, k.tutor);
  await tutor?.richteEin();
  await app.register(cookie);
  app.decorateRequest('konto', undefined);

  app.addHook('onRequest', async (req, antwort) => {
    antwort.headers({
      'content-security-policy': "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'permissions-policy': 'microphone=(self), camera=(), geolocation=()',
    });
    // Agenten weisen sich mit einem Schlüssel aus, nicht mit dem Cookie; das prüft der Anschluss selbst.
    if (k.mcp && (istMcp(req) || req.routeOptions.url === MIT_FREIGABE)) return;
    // Schreibende Anfragen nur von der eigenen Seite
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== new URL(k.adresse).origin) return antwort.code(403).send({ fehler: ['Fremde Herkunft.'] });
    // Vor dem Einlesen des Inhalts, damit Unbekannte keinen Speicher belegen
    if (req.routeOptions.url?.startsWith('/api/') && !(req.konto = await anmeldung.konto(req))) return antwort.code(401).send({ fehler: ['Nicht angemeldet.'] });
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, req, antwort) => {
    if (e instanceof Importfehler) return antwort.code(422).send({ fehler: e.fehler.slice(0, 50), anzahl: e.fehler.length });
    if (e instanceof Eingabefehler) return antwort.code(400).send({ fehler: [e.message] });
    const code = e.statusCode && e.statusCode < 500 ? e.statusCode : 500;
    if (code === 500) req.log.error(e);
    return antwort.code(code).send({ fehler: [code === 500 ? 'Interner Fehler.' : e.message] });
  });

  app.get('/health', async (_req, antwort) => {
    try { await db.query('select 1'); return { ok: true }; } catch { return antwort.code(503).send({ ok: false }); }
  });
  anmeldung.registriere(app);

  const mitKonto = <T,>(f: (konto: Konto, req: FastifyRequest, antwort: FastifyReply) => Promise<T>) => async (req: FastifyRequest, antwort: FastifyReply) => {
    const konto = req.konto;
    if (!konto) return antwort.code(401).send({ fehler: ['Nicht angemeldet.'] });
    return f(konto, req, antwort);
  };
  const nurVerwaltung = <T,>(f: (konto: Konto, req: FastifyRequest, antwort: FastifyReply) => Promise<T>) =>
    mitKonto<T | FastifyReply>(async (konto, req, antwort) => (konto.verwaltet ? f(konto, req, antwort) : antwort.code(403).send({ fehler: ['Dafür fehlt die Berechtigung.'] })));

  app.get('/api/ich', mitKonto(async (konto) => ({ id: konto.id, name: konto.name, verwaltet: konto.verwaltet, ...(tutor?.erlaubt(konto) && { tutor: true }) })));
  if (tutor) registriereTutor(app, tutor);

  app.get('/api/faecher', mitKonto(async (konto) =>
    // „Wissen“ füllt sich nur mit dem Tutor. Wer ihn nicht hat, sieht das Fach nur, wenn schon etwas von ihm darin steht.
    (await db.query("select id, version, fassung, manifest->'fach'->>'name' as name, manifest->'fach'->>'modulname' as modulname, eingespielt, (select count(*)::int from basis b where b.fach = fach.id) as geaendert from fach where id <> 'wissen' or $2 or exists (select 1 from ereignis where konto = $1 and typ = 'setze' and daten->>'bereich' = 'eigen' and daten->>'feld' = 'fach' and daten->>'wert' = 'wissen') order by angelegt, id", [konto.id, tutor?.erlaubt(konto) ?? false])).rows));

  // Alle Inhalte eines Fachs in einem Stück; ändert sich nur mit einem neuen Kartensatz.
  const buendel = new Map<string, { marke: string; daten: Promise<Buffer> }>();
  app.get<{ Params: { fach: string } }>('/api/inhalt/:fach', mitKonto(async (_konto, req, antwort) => {
    const id = (req.params as { fach: string }).fach;
    const f = (await db.query<{ fassung: string }>("select fassung || '-' || floor(extract(epoch from eingespielt) * 1000)::text as fassung from fach where id = $1", [id])).rows[0];
    if (!f) return antwort.code(404).send({ fehler: ['Unbekanntes Fach.'] });
    const marke = `"${id}-${f.fassung}"`;
    antwort.headers({ etag: marke, 'cache-control': 'private, no-cache' });
    if (req.headers['if-none-match'] === marke) return antwort.code(304).send();
    let b = buendel.get(id);
    if (b?.marke !== marke) {
      const daten = db.query<{ d: string }>(
        `select json_build_object('manifest', manifest,
           'eintraege', (select coalesce(json_agg(daten), '[]') from eintrag where fach = f.id),
           'beziehungen', (select coalesce(json_agg(daten), '[]') from beziehung where fach = f.id),
           'medien', (select coalesce(json_agg(daten), '[]') from medium where fach = f.id))::text as d from fach f where id = $1`, [id],
      ).then((r) => packe(r.rows[0]!.d));
      daten.catch(() => buendel.delete(id));
      buendel.set(id, (b = { marke, daten }));
    }
    return antwort.type('application/json; charset=utf-8').header('content-encoding', 'gzip').send(await b.daten);
  }));

  app.get<{ Params: { sha: string } }>('/api/medien/:sha', mitKonto(async (_konto, req, antwort) => {
    const { sha } = req.params as { sha: string };
    const m = /^[0-9a-f]{64}$/.test(sha) ? (await db.query<{ datei: string }>("select daten->>'datei' as datei from medium where sha256 = $1 limit 1", [sha])).rows[0] : undefined;
    if (!m || !(await ablage.hat(sha))) return antwort.code(404).send({ fehler: ['Unbekannte Aufnahme.'] });
    const art = { mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav' }[m.datei.split('.').at(-1)!.toLowerCase()] ?? 'application/octet-stream';
    return antwort.type(art).header('cache-control', 'private, max-age=31536000, immutable').send(createReadStream(ablage.pfad(sha)));
  }));

  app.post('/api/abgleich', mitKonto(async (konto, req) => {
    const b = (req.body ?? {}) as { konto?: unknown; seit?: unknown; marke?: unknown; ereignisse?: unknown };
    // Antworten eines anderen Kontos auf demselben Gerät nie hier ablegen.
    if (b.konto !== konto.id) throw new Eingabefehler('Die Antworten gehören zu einem anderen Konto.');
    if (!Number.isSafeInteger(b.seit) || (b.seit as number) < 0) throw new Eingabefehler('Ungültiger Stand.');
    const { gut, abgelehnt } = pruefeEreignisse(b.ereignisse ?? []);
    if (abgelehnt.length) req.log.warn({ anzahl: abgelehnt.length }, 'Ereignisse abgelehnt');
    const a = await gleicheAb(db, konto.id, b.seit as number, typeof b.marke === 'string' ? b.marke : null, gut);
    return a ? { ...a, abgelehnt } : { vonVorn: true };
  }));

  // Eigener Bereich: Nur hier sind große ZIPs erlaubt, nur für die Verwaltung und eins nach dem anderen.
  let zuletzt: Promise<void> = Promise.resolve();
  const freigaben = new Freigaben();
  await app.register(async (b) => {
    b.addContentTypeParser('application/zip', { parseAs: 'buffer', bodyLimit: ZIP_HOECHSTENS }, (_r, d, fertig) => fertig(null, d));
    b.addHook('onRequest', async (req, antwort) => {
      if (req.routeOptions.url === MIT_FREIGABE) {
        if (!freigaben.pruefe(req.headers.authorization)) return antwort.code(401).send({ fehler: ['Die Freigabe fehlt, ist verbraucht oder abgelaufen.'] });
      } else if (!req.konto?.verwaltet) return antwort.code(403).send({ fehler: ['Dafür fehlt die Berechtigung.'] });
      const davor = zuletzt;
      zuletzt = new Promise((r) => { if (antwort.raw.destroyed || req.raw.destroyed) r(); else antwort.raw.once('close', r).once('finish', r); });
      await davor;
    });
    b.post('/api/einspielen', { bodyLimit: ZIP_HOECHSTENS }, nurVerwaltung(async (_konto, req) => {
      if (!Buffer.isBuffer(req.body)) throw new Eingabefehler('Erwartet wird ein ZIP.');
      return nimmLieferung(db, ablage, req.body, { wer: null, grund: 'In der App eingespielt' });
    }));
    if (k.mcp) b.post(MIT_FREIGABE, { bodyLimit: ZIP_HOECHSTENS }, async (req, antwort) => {
      // Noch einmal prüfen: Während des Wartens kann eine andere Übertragung sie verbraucht haben.
      const f = freigaben.verbrauche(req.headers.authorization);
      if (!f) return antwort.code(401).send({ fehler: ['Die Freigabe fehlt, ist verbraucht oder abgelaufen.'] });
      try {
        if (!Buffer.isBuffer(req.body)) throw new Eingabefehler('Erwartet wird ein ZIP.');
        const r = await nimmLieferung(db, ablage, req.body, f, f.probe);
        req.log.info({ wer: f.wer, grund: f.grund, probe: f.probe, ...r }, 'ZIP eingespielt');
        return { probe: f.probe, ...r };
      } catch (e) { freigaben.gibZurueck(req.headers.authorization, f); throw e; }
    });
  });

  app.get('/api/meldungen', nurVerwaltung(async () => meldungen(db)));
  if (k.mcp) registriereMcp(app, db, ablage, k.mcp, tutor, { freigaben, adresse: new URL(MIT_FREIGABE, k.adresse).href });

  if (web && existsSync(web)) {
    await app.register(statisch, { root: web, setHeaders: (r, pfad) => { r.header('cache-control', pfad.includes(`${join(web, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache'); } });
    app.setNotFoundHandler((req, antwort) => (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/auth/') && req.url.split('?')[0] !== '/mcp' ? antwort.sendFile('index.html') : antwort.code(404).send({ fehler: ['Nicht gefunden.'] })));
  }
  return app;
}
