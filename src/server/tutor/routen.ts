import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { TutorCli } from '../../core/tutor.ts';
import type { Lauf } from '../../tutor/anmeldung.ts';
import { Eingabefehler } from '../abgleich.ts';
import type { Konto } from '../anmeldung.ts';
import { Dienstfehler } from './dienst.ts';
import { BEGINN, TAT, type Tutor } from './tutor.ts';

const lies = <T extends z.ZodType>(s: T, x: unknown): z.infer<T> => { const r = s.safeParse(x); if (!r.success) throw new Eingabefehler('Ungültige Eingabe.'); return r.data; };
const cliAus = (req: FastifyRequest): TutorCli => { const c = (req.params as { cli?: string }).cli; if (c !== 'claude' && c !== 'codex') throw new Eingabefehler('Ungültige Eingabe.'); return c; };

/** Alles hier ist nur für freigeschaltete Konten da, das prüft jede einzelne Anfrage. */
export function registriereTutor(app: FastifyInstance, tutor: Tutor): void {
  const nur = <T,>(f: (konto: Konto, req: FastifyRequest) => Promise<T>) => async (req: FastifyRequest, antwort: FastifyReply): Promise<T | FastifyReply> => {
    if (!req.konto || !tutor.erlaubt(req.konto)) return antwort.code(403).send({ fehler: ['Der KI-Tutor ist für dieses Konto nicht freigeschaltet.'] });
    try { return await f(req.konto, req); } catch (e) { if (e instanceof Dienstfehler) return antwort.code(502).send({ fehler: ['Der Tutor-Dienst ist nicht erreichbar.'] }); throw e; }
  };
  const id = (req: FastifyRequest) => (req.params as { id: string }).id;

  app.get('/api/tutor', nur(async (k) => ({ clis: tutor.clis, themen: await tutor.themen(k.id) })));
  app.get('/api/tutor/stand', nur(() => tutor.stand()));
  app.get('/api/tutor/messung', nur((k) => tutor.messung(k.id)));
  app.post('/api/tutor/themen', nur((k, req) => tutor.beginne(k.id, lies(BEGINN, req.body))));
  app.get('/api/tutor/themen/:id', nur((k, req) => tutor.zeige(k.id, id(req))));
  app.post('/api/tutor/themen/:id', nur((k, req) => tutor.tue(k.id, id(req), lies(TAT, req.body))));

  // Login-Konsole. Weitergereicht werden nur CLI und Knopf, dazu beim Login von Claude die eine Zeile. Nichts davon kommt ins Log.
  const lauf = (l: Lauf | null) => { if (l && !l.laeuft) tutor.vergissStand(); return { lauf: l }; };
  app.post('/api/tutor/anmeldung', nur(async (_k, req) => {
    const b = (req.body ?? {}) as { cli?: unknown; aktion?: unknown }, l = await tutor.dienst.starte(b.cli, b.aktion);
    if (!l) throw new Eingabefehler('Diese Aktion gibt es nicht.');
    return lauf(l);
  }));
  app.get('/api/tutor/anmeldung/:cli', nur(async (_k, req) => lauf(await tutor.dienst.zeige(cliAus(req)))));
  app.post('/api/tutor/anmeldung/:cli/eingabe', nur(async (_k, req) => {
    const l = await tutor.dienst.gibEin(cliAus(req), (req.body as { text?: unknown } | null)?.text);
    if (!l) throw new Eingabefehler('Gerade ist keine Eingabe möglich, oder sie ist ungültig.');
    return lauf(l);
  }));
  app.post('/api/tutor/anmeldung/:cli/abbrechen', nur(async (_k, req) => lauf(await tutor.dienst.brichAb(cliAus(req)))));
}
