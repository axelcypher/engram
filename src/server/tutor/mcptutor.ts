import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Tat } from '../../core/tutor.ts';
import { Eingabefehler } from '../abgleich.ts';
import { Importfehler } from '../bestand.ts';
import type { Db } from '../db.ts';
import { BEGINN, TAT, type Tutor } from './tutor.ts';

const LESEN = { readOnlyHint: true, openWorldHint: false }, SCHREIBEN = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
type Antworte = (arbeit: () => Promise<unknown>, vorweg?: string) => Promise<{ isError?: boolean; content: { type: 'text'; text: string }[] }>;

export function registriereTutorwerkzeuge(server: McpServer, antworte: Antworte, db: Db, tutor: Tutor): void {
  const konto = z.uuid().describe('ID aus „konten“'), thema = z.uuid();
  const mit = (id: string, arbeit: () => Promise<unknown>) => async () => {
    const k = (await db.query<{ subjekt: string; verwaltet: boolean }>('select subjekt, verwaltet from konto where id = $1', [id])).rows[0];
    if (!k || !tutor.erlaubt(k)) throw new Importfehler(['Der KI-Tutor ist für dieses Konto nicht freigeschaltet.']);
    try { return await arbeit(); } catch (e) { throw e instanceof Eingabefehler ? new Importfehler([e.message]) : e; }
  };

  server.registerTool('tutor_lies', {
    description: 'Zeigt die Themen eines Kontos mit dem KI-Tutor, mit „thema“ eines davon ganz: Lernweg, Erklärungen, Fragen, Karten. Unter „messung“ stehen Dauer, Tokens und Fehler der letzten Aufrufe. Die Lösung einer offenen Frage steht nicht darin. Steht „wartet“ ohne „fehler“ da, arbeitet die KI noch: nach einigen Sekunden wieder lesen.', annotations: LESEN,
    inputSchema: z.strictObject({ konto, thema: thema.optional(), messung: z.boolean().default(false) }),
  }, (s) => antworte(mit(s.konto, async () => ({ ...(s.thema ? await tutor.zeige(s.konto, s.thema) : { clis: tutor.clis, themen: await tutor.themen(s.konto) }), ...(s.messung && { messung: await tutor.messung(s.konto) }) })), ''));

  server.registerTool('tutor_tu', {
    description: 'Geht mit dem KI-Tutor weiter, wie in der App: mit „beginn“ ein neues Thema, sonst „thema“ und „tat“. Gib nur Antworten des Menschen weiter, nie eigene. Jeder Aufruf der KI zählt gegen das Abo dieses Menschen. Die CLIs an- oder abmelden geht nur in der App.', annotations: SCHREIBEN,
    inputSchema: z.strictObject({ konto, beginn: BEGINN.optional(), thema: thema.optional(), tat: TAT.optional() }),
  }, (s) => antworte(mit(s.konto, async () => {
    if (s.beginn && !s.thema && !s.tat) return tutor.beginne(s.konto, s.beginn);
    if (s.thema && s.tat && !s.beginn) return tutor.tue(s.konto, s.thema, s.tat as Tat);
    throw new Importfehler(['Entweder „beginn“ oder „thema“ und „tat“ angeben.']);
  })));
}
