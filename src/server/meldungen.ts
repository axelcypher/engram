import type { Db } from './db.ts';

export interface Meldung { id: string; eintrag: string; grund: string; text: string | null; zeit: Date; titel: string | null; erledigt: Date | null; vermerk: string | null }

/** Gemeldete Fehler ohne Angabe, von wem sie kommen. */
export const meldungen = async (db: Db, { fach, erledigte = false, grenze = 1000 }: { fach?: string; erledigte?: boolean; grenze?: number } = {}): Promise<Meldung[]> =>
  (await db.query<Meldung>(
    `select e.id, e.daten->>'eintrag' as eintrag, e.daten->>'grund' as grund, e.daten->>'text' as text, e.zeit, i.daten->>'titel' as titel, m.zeit as erledigt, m.vermerk
     from ereignis e left join eintrag i on i.id = e.daten->>'eintrag' left join meldung_erledigt m on m.konto = e.konto and m.id = e.id
     where e.typ = 'meldung' and ($1::text is null or i.fach = $1) and ($2 or m.id is null)
     -- Eigene Einträge gehen nur das Konto etwas an.
     and e.daten->>'eintrag' not like 'eigen:%'
     and not exists (select 1 from ereignis r where r.konto = e.konto and r.typ = 'rueckgaengig' and r.daten->>'zu' = e.id::text) order by e.zeit desc limit $3`,
    [fach ?? null, erledigte, grenze])).rows;

/** Das Protokoll bleibt, wie es ist; der Vermerk steht daneben. */
export const erledige = async (db: Db, ids: string[], vermerk: string | null): Promise<number> =>
  (await db.query(
    `insert into meldung_erledigt (konto, id, vermerk) select konto, id, $2 from ereignis where typ = 'meldung' and id = any($1::uuid[]) and daten->>'eintrag' not like 'eigen:%'
     on conflict (konto, id) do update set zeit = now(), vermerk = excluded.vermerk`, [ids, vermerk])).rowCount ?? 0;
