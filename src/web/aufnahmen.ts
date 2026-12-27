import { deleteDB, openDB } from 'idb';

/**
 * Die letzte eigene Aufnahme je Eintrag. Sie verlässt das Gerät nie und liegt in einer eigenen Datenbank,
 * damit ein noch offenes älteres Fenster seine Antworten weiter speichern kann.
 */
const name = (konto: string) => `engram-aufnahmen-${konto}`;
const oeffne = (konto: string) => openDB<{ aufnahme: { key: string; value: Blob } }>(name(konto), 1, {
  upgrade(db) { db.createObjectStore('aufnahme'); },
  blocking: (_alt, _neu, e) => (e.target as IDBDatabase).close(),
});
async function mit<T>(konto: string, tu: (db: Awaited<ReturnType<typeof oeffne>>) => Promise<T>): Promise<T | undefined> {
  try { const db = await oeffne(konto); try { return await tu(db); } finally { db.close(); } } catch { return undefined; }
}

export const liesAufnahme = (konto: string, eintrag: string): Promise<Blob | undefined> => mit(konto, (db) => db.get('aufnahme', eintrag));
export const merkeAufnahme = (konto: string, eintrag: string, b: Blob): Promise<unknown> => mit(konto, (db) => db.put('aufnahme', b, eintrag));
export const loescheAufnahme = (konto: string, eintrag: string): Promise<unknown> => mit(konto, (db) => db.delete('aufnahme', eintrag));
export const loescheAufnahmen = (konto: string): Promise<void> => deleteDB(name(konto)).catch(() => {});
