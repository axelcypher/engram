import type { Beziehung, Eintrag, Manifest, Medium } from '../core/types.ts';
import type { Db } from './db.ts';

export interface Suche { fach: string; text?: string; arten?: string[]; verbundenMit?: string; entfallene?: boolean; ab?: number; grenze?: number }

/** Kontexte haben keinen Titel, ihr Text steht in den Teilen. */
const TEXT = "coalesce(e.daten->>'titel', (select string_agg(t->>'text', '' order by n) from jsonb_array_elements(case jsonb_typeof(e.daten->'teile') when 'array' then e.daten->'teile' end) with ordinality x(t, n)))";

export async function suche(db: Db, s: Suche) {
  const { rows } = await db.query<{ gesamt: number; id: string; art: string; text: string | null; bedeutungen: string | null; entfallen: boolean }>(
    `with gefunden as (
       select e.id, e.art, e.position, e.entfallen, ${TEXT} as text,
         (select string_agg(b->>'nr' || ': ' || (select string_agg(x, ', ') from jsonb_array_elements_text(b->'texte') x), '; ') from jsonb_array_elements(case jsonb_typeof(e.daten->'bedeutungen') when 'array' then e.daten->'bedeutungen' end) b) as bedeutungen, e.daten
       from eintrag e where e.fach = $1 and ($3::text[] is null or e.art = any($3)) and ($5 or not e.entfallen)
       and ($4::text is null or exists (select 1 from beziehung r where not coalesce((r.daten->>'entfallen')::boolean, false) and ((r.von = e.id and r.nach = $4) or (r.nach = e.id and r.von = $4))))
     )
     select count(*) over ()::int as gesamt, id, art, text, bedeutungen, entfallen from gefunden
     where $2::text is null or text ilike $2 or exists (select 1 from jsonb_path_query(daten, 'strict $.** ? (@.type() == "string")') w where w #>> '{}' ilike $2)
     order by (lower(id) = lower($8) or lower(text) = lower($8)) desc nulls last, (text ilike $2) desc nulls last, position nulls last, id limit $6 offset $7`,
    [s.fach, s.text ? `%${s.text.replace(/[\\%_]/g, '\\$&')}%` : null, s.arten?.length ? s.arten : null, s.verbundenMit ?? null, s.entfallene ?? false, s.grenze ?? 50, s.ab ?? 0, s.text ?? null],
  );
  return { gesamt: rows[0]?.gesamt ?? 0, treffer: rows.map(({ gesamt: _, entfallen, ...r }) => ({ ...r, ...(entfallen ? { entfallen } : {}) })) };
}

/** Vollständige Einträge mit allem, was an ihnen hängt. */
export async function lies(db: Db, ids: string[], kontexte: number) {
  const eintraege = (await db.query<{ id: string; daten: Eintrag; geaendert: boolean; streit: boolean | null; zip: Eintrag | null }>("select e.id, e.daten, b.id is not null as geaendert, b.streit, b.daten as zip from eintrag e left join basis b on b.satz = 'eintrag' and b.id = e.id where e.id = any($1)", [ids])).rows;
  const beziehungen = (await db.query<{ daten: Beziehung; von: string; nach: string; titel_von: string; titel_nach: string }>(
    `select r.daten, r.von, r.nach, (select ${TEXT} from eintrag e where e.id = r.von) as titel_von, (select ${TEXT} from eintrag e where e.id = r.nach) as titel_nach from beziehung r where r.von = any($1) or r.nach = any($1) order by r.id`, [ids])).rows;
  const medien = (await db.query<{ zu: string; daten: Medium }>('select zu, daten from medium where zu = any($1) order by id', [ids])).rows;
  const saetze = kontexte ? (await db.query<{ ziel: string; id: string; text: string; anzahl: number }>(
    `select * from (select z.ziel, e.id, ${TEXT} as text, count(*) over (partition by z.ziel)::int as anzahl, row_number() over (partition by z.ziel order by e.id) as n
     from unnest($1::text[]) z(ziel) join eintrag e on e.daten->'teile' @> jsonb_build_array(jsonb_build_object('eintrag', z.ziel)) where not e.entfallen) x where n <= $2`, [ids, kontexte])).rows : [];
  const da = new Map(eintraege.map((e) => [e.id, e]));
  // Beziehungen, Aufnahmen und Deklarationen, die seit dem ZIP hier geändert wurden, samt der Fassung des ZIPs
  const uebrige = (await db.query<{ satz: string; id: string; daten: unknown; zip: unknown; streit: boolean }>(
    `select b.satz, b.id, coalesce((select daten from beziehung x where b.satz = 'beziehung' and x.id = b.id), (select daten from medium x where b.satz = 'medium' and x.id = b.id), (select manifest->'fach' from fach x where b.satz = 'fach' and x.id = b.id)) as daten, b.daten as zip, b.streit
     from basis b where b.satz <> 'eintrag' and b.id = any($1) order by b.id`, [ids])).rows;
  return {
    eintraege: ids.filter((id) => da.has(id)).map((id) => ({
      daten: da.get(id)!.daten,
      ...(da.get(id)!.geaendert ? { seitZipGeaendert: true, zipFassung: da.get(id)!.zip, ...(da.get(id)!.streit ? { streit: true } : {}) } : {}),
      beziehungen: beziehungen.filter((b) => b.von === id || b.nach === id).map((b) => ({ ...b.daten, titel: b.von === id ? b.titel_nach : b.titel_von })),
      medien: medien.filter((m) => m.zu === id).map((m) => m.daten),
      kontexte: { anzahl: saetze.find((s) => s.ziel === id)?.anzahl ?? 0, beispiele: saetze.filter((s) => s.ziel === id).map(({ id: k, text }) => ({ id: k, text })) },
    })),
    ...(uebrige.length ? { geaendert: uebrige.map(({ zip, streit, ...x }) => ({ ...x, zipFassung: zip, ...(streit ? { streit } : {}) })) } : {}),
    unbekannt: ids.filter((id) => !da.has(id) && !uebrige.some((x) => x.id === id)),
  };
}

export async function faecher(db: Db) {
  const f = (await db.query<{ id: string; version: string; fassung: number; eingespielt: Date; manifest: Manifest; geaendert: number; strittig: string[] }>(
    'select f.id, f.version, f.fassung, f.eingespielt, f.manifest, (select count(*)::int from basis b where b.fach = f.id) as geaendert, array(select b.id from basis b where b.fach = f.id and b.streit order by b.id) as strittig from fach f order by f.angelegt, f.id')).rows;
  const zahlen = (await db.query<{ fach: string; satz: string; art: string; anzahl: number; entfallen: number; letzte: string }>(
    `select fach, satz, art, count(*)::int as anzahl, (count(*) filter (where weg))::int as entfallen, max(id collate "C") as letzte from (
       select fach, 'eintrag' as satz, art, id, entfallen as weg from eintrag
       union all select fach, 'beziehung', art, id, coalesce((daten->>'entfallen')::boolean, false) from beziehung
       union all select fach, 'medium', daten->>'art', id, coalesce((daten->>'entfallen')::boolean, false) from medium) x group by 1, 2, 3 order by 1, 2, 3`)).rows;
  return f.map(({ manifest, geaendert, ...x }) => ({
    ...x, seitZipGeaendert: geaendert, saetze: zahlen.filter((z) => z.fach === x.id).map(({ fach: _, ...z }) => z), deklaration: manifest.fach, quellen: manifest.quellen,
  }));
}

export const verlauf = async (db: Db, { fach, id, nach = 0, grenze = 50 }: { fach: string; id?: string; nach?: number; grenze?: number }) => {
  const { rows } = await db.query<{ nr: number; satz: string; id: string; zeit: Date; wer: string | null; grund: string; vorher: Record<string, unknown> | null; nachher: Record<string, unknown> }>(
    'select nr, satz, id, zeit, wer, grund, vorher, nachher from aenderung where fach = $1 and nr > $2 and ($3::text is null or id = $3) order by nr limit $4', [fach, nach, id ?? null, grenze + 1]);
  return { mehr: rows.length > grenze, aenderungen: rows.slice(0, grenze) };
};
