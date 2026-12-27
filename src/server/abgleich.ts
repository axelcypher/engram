import type { Ereignis } from '../core/types.ts';
import { EREIGNISTYPEN } from '../core/types.ts';
import { type Db, transaktion } from './db.ts';

export class Eingabefehler extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HOECHSTENS = 2000, SEITE = 10_000, DATEN_HOECHSTENS = 64 * 1024;

/** NUL und halbe Ersatzzeichen kann Postgres in jsonb nicht ablegen. */
const UNABLEGBAR = /(?<!\\)(?:\\\\)*\\u(?:0000|d[89a-f][0-9a-f]{2})/i;
const istTag = (s: unknown): boolean => typeof s === 'string' && /^2\d{3}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const istZeit = (s: unknown): boolean => typeof s === 'string' && /^[\d-]{10}T\d\d:\d\d:\d\d\.\d{3}Z$/.test(s) && istTag(s.slice(0, 10)) && !Number.isNaN(Date.parse(s));

/**
 * Trennt, was nicht nach einem Ereignis aussieht. Die Bedeutung prüft der Kern beim Berechnen.
 * Abgelehnt wird einzeln, damit ein kaputtes Ereignis die übrigen nicht aufhält.
 */
export function pruefeEreignisse(liste: unknown): { gut: Ereignis[]; abgelehnt: string[] } {
  if (!Array.isArray(liste) || liste.length > HOECHSTENS) throw new Eingabefehler(`Erwartet wird eine Liste mit höchstens ${HOECHSTENS} Ereignissen.`);
  const gut: Ereignis[] = [], abgelehnt: string[] = [];
  for (const e of liste as Partial<Ereignis>[]) {
    const passt = e && typeof e === 'object' && typeof e.id === 'string' && UUID.test(e.id) && typeof e.geraet === 'string' && e.geraet.length > 0 && e.geraet.length <= 64
      && Number.isInteger(e.nr) && e.nr! >= 0 && e.nr! < 2 ** 31 && istZeit(e.zeit) && istTag(e.lerntag)
      && EREIGNISTYPEN.includes(e.typ!) && e.daten && typeof e.daten === 'object' && !Array.isArray(e.daten) && JSON.stringify(e.daten).length <= DATEN_HOECHSTENS && !UNABLEGBAR.test(JSON.stringify(e));
    if (passt) gut.push(e as Ereignis);
    else if (typeof e?.id === 'string') abgelehnt.push(e.id);
    else throw new Eingabefehler('Ungültiges Ereignis.');
  }
  return { gut, abgelehnt };
}

/** Auf einem anderen Gerät ging es weiter, während hier gerechnet wurde. */
export class Zwischendurch extends Error {}

export interface Abgleich {
  ereignisse: Ereignis[];
  /** Bis hierhin kennt das Gerät das Protokoll. */
  stand: number;
  /** Ereignis an dieser Stelle. Daran fällt auf, wenn der Server auf eine Sicherung zurückgesetzt wurde. */
  marke: string | null;
  mehr: boolean;
}

/**
 * Hängt neue Ereignisse an und liefert alles seit `seit`. Dieselbe ID zählt einmal.
 * Zeitpunkte nach dem Empfang gelten als Empfangszeit; `nr` hält die Reihenfolge des Geräts. Der Lerntag geht
 * um dieselben Tage zurück, sonst würde eine falsch gestellte Uhr Karten bis in die Zukunft sperren.
 * Mit `nurAktuell` gilt `neu` nur, wenn seit `seit` nichts dazukam.
 * `null`: Das Gerät kennt ein anderes Protokoll und muss von vorn abgleichen.
 */
export async function gleicheAb(db: Db, konto: string, seit: number, marke: string | null, neu: Ereignis[], nurAktuell = false): Promise<Abgleich | null> {
  return transaktion(db, async (v) => {
    // Je Konto nacheinander, sonst könnte ein Gerät eine Laufnummer überspringen.
    await v.query('select 1 from konto where id = $1 for update', [konto]);
    if (seit > 0) {
      const r = await v.query<{ id: string }>('select id from ereignis where konto = $1 and lauf = $2', [konto, seit]);
      if (r.rows[0]?.id !== marke) return null;
    }
    if (nurAktuell && (await v.query('select 1 from ereignis where konto = $1 and lauf > $2 limit 1', [konto, seit])).rowCount) throw new Zwischendurch();
    if (neu.length) {
      await v.query(
        `insert into ereignis (konto, id, lauf, geraet, nr, zeit, lerntag, typ, daten)
         select $1, (d->>'id')::uuid, (select coalesce(max(lauf), 0) from ereignis where konto = $1) + row_number() over (order by o),
                d->>'geraet', (d->>'nr')::int, least((d->>'zeit')::timestamptz, now()),
                least((d->>'lerntag')::date - greatest(0, floor(extract(epoch from (d->>'zeit')::timestamptz - now()) / 86400))::int, (now() + interval '1 day')::date), d->>'typ', d->'daten'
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
      marke: seite.at(-1)?.id ?? marke,
      mehr: zeilen.length > SEITE,
    };
  });
}
