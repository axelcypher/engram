import type { Ereignis } from '../core/types.ts';
import { EREIGNISTYPEN } from '../core/types.ts';
import { type Db, transaktion } from './db.ts';

export class Eingabefehler extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HOECHSTENS = 2000, SEITE = 10_000, DATEN_HOECHSTENS = 64 * 1024;

/** Ablehnen, was nicht nach einem Ereignis aussieht. Die Bedeutung prüft der Kern beim Berechnen. */
export function pruefeEreignisse(liste: unknown): Ereignis[] {
  if (!Array.isArray(liste) || liste.length > HOECHSTENS) throw new Eingabefehler(`Erwartet wird eine Liste mit höchstens ${HOECHSTENS} Ereignissen.`);
  for (const e of liste as Partial<Ereignis>[]) {
    const gut = e && typeof e === 'object' && typeof e.id === 'string' && UUID.test(e.id) && typeof e.geraet === 'string' && e.geraet.length > 0 && e.geraet.length <= 64
      && Number.isInteger(e.nr) && e.nr! >= 0 && e.nr! < 2 ** 31 && typeof e.zeit === 'string' && !Number.isNaN(Date.parse(e.zeit))
      && typeof e.lerntag === 'string' && /^\d{4}-\d\d-\d\d$/.test(e.lerntag) && !Number.isNaN(Date.parse(e.lerntag))
      && EREIGNISTYPEN.includes(e.typ!) && e.daten && typeof e.daten === 'object' && !Array.isArray(e.daten) && JSON.stringify(e.daten).length <= DATEN_HOECHSTENS;
    if (!gut) throw new Eingabefehler('Ungültiges Ereignis.');
  }
  return liste as Ereignis[];
}

export interface Abgleich {
  ereignisse: Ereignis[];
  /** Bis hierhin kennt das Gerät das Protokoll. */
  stand: number;
  mehr: boolean;
}

/**
 * Hängt neue Ereignisse an und liefert alles seit `seit`. Dieselbe ID zählt einmal.
 * Zeitpunkte nach dem Empfang gelten als Empfangszeit; `nr` hält die Reihenfolge des Geräts.
 */
export async function gleicheAb(db: Db, konto: string, seit: number, neu: Ereignis[]): Promise<Abgleich> {
  return transaktion(db, async (v) => {
    // Je Konto nacheinander, sonst könnte ein Gerät eine Laufnummer überspringen.
    await v.query('select 1 from konto where id = $1 for update', [konto]);
    if (neu.length) {
      await v.query(
        `insert into ereignis (konto, id, lauf, geraet, nr, zeit, lerntag, typ, daten)
         select $1, (d->>'id')::uuid, (select coalesce(max(lauf), 0) from ereignis where konto = $1) + row_number() over (order by o),
                d->>'geraet', (d->>'nr')::int, least((d->>'zeit')::timestamptz, now()), (d->>'lerntag')::date, d->>'typ', d->'daten'
         from (select distinct on (d->>'id') d, o from jsonb_array_elements($2::jsonb) with ordinality x(d, o) order by d->>'id', o) e
         where not exists (select 1 from ereignis where konto = $1 and id = (d->>'id')::uuid)`,
        [konto, JSON.stringify(neu)],
      );
    }
    const zeilen = (await v.query<{ lauf: number; id: string; geraet: string; nr: number; zeit: Date; lerntag: string; typ: string; daten: unknown }>(
      'select lauf, id, geraet, nr, zeit, lerntag, typ, daten from ereignis where konto = $1 and lauf > $2 order by lauf limit $3', [konto, seit, SEITE + 1],
    )).rows;
    const seite = zeilen.slice(0, SEITE);
    return {
      ereignisse: seite.map(({ lauf: _, zeit, ...e }) => ({ ...e, zeit: zeit.toISOString() }) as Ereignis),
      stand: seite.at(-1)?.lauf ?? seit,
      mehr: zeilen.length > SEITE,
    };
  });
}
