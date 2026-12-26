import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';

// Kalendertage bleiben Text, sonst verschiebt die Zeitzone den Lerntag.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export type Db = pg.Pool;
export type Verbindung = pg.PoolClient;

export const verbinde = (url: string): Db => new pg.Pool({ connectionString: url, max: 10 });

export async function transaktion<T>(db: Db, arbeit: (v: Verbindung) => Promise<T>): Promise<T> {
  const v = await db.connect();
  try {
    await v.query('begin');
    const r = await arbeit(v);
    await v.query('commit');
    return r;
  } catch (e) {
    await v.query('rollback').catch(() => {});
    throw e;
  } finally {
    v.release();
  }
}

/** Spielt fehlende Migrationen der Reihe nach ein. */
export async function migriere(db: Db, ordner: string): Promise<string[]> {
  return transaktion(db, async (v) => {
    await v.query('select pg_advisory_xact_lock(727274)');
    await v.query('create table if not exists migration (name text primary key, zeit timestamptz not null default now())');
    const fertig = new Set((await v.query<{ name: string }>('select name from migration')).rows.map((r) => r.name));
    const neu = (await readdir(ordner)).filter((n) => n.endsWith('.sql') && !fertig.has(n)).sort();
    for (const n of neu) {
      await v.query(await readFile(join(ordner, n), 'utf8'));
      await v.query('insert into migration (name) values ($1)', [n]);
    }
    return neu;
  });
}
