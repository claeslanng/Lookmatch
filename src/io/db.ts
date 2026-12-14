import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Look } from '../engine/types';

interface LookmatchDB extends DBSchema {
  looks: { key: string; value: Look };
}

let dbp: Promise<IDBPDatabase<LookmatchDB>> | null = null;
function db() {
  dbp ??= openDB<LookmatchDB>('lookmatch', 1, {
    upgrade(d) {
      d.createObjectStore('looks', { keyPath: 'id' });
    },
    // iOS Safari closes the connection on its own (after the app was in the background, or under
    // storage pressure). Forget it, so the next call opens a fresh one.
    terminated() {
      dbp = null;
    },
  }).then((d) => {
    d.addEventListener('close', () => (dbp = null));
    d.addEventListener('versionchange', () => {
      d.close();
      dbp = null;
    });
    return d;
  });
  dbp.catch(() => (dbp = null));
  return dbp;
}

/** “The database connection is closing” and similar: the connection went away under us. */
const closedError = (e: unknown) =>
  e instanceof DOMException && (e.name === 'InvalidStateError' || e.name === 'TransactionInactiveError' || /clos/i.test(e.message));

/** Run a database call, reopening the connection and trying once more if Safari had closed it. */
async function withDb<T>(run: (d: IDBPDatabase<LookmatchDB>) => Promise<T>): Promise<T> {
  try {
    return await run(await db());
  } catch (e) {
    if (!closedError(e)) throw e;
    dbp = null;
    return run(await db());
  }
}

/** Saved Looks (thumbnail Blob, analysis and LUT typed arrays are stored as-is). */
export const looksDb = {
  async all(): Promise<Look[]> {
    const all = await withDb((d) => d.getAll('looks'));
    return all.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  },
  async put(look: Look) {
    await withDb((d) => d.put('looks', look));
  },
  async putMany(looks: Look[]) {
    await withDb(async (d) => {
      const tx = d.transaction('looks', 'readwrite');
      await Promise.all([...looks.map((l) => tx.store.put(l)), tx.done]);
    });
  },
  async delete(id: string) {
    await withDb((d) => d.delete('looks', id));
  },
};

/** Ask the browser not to evict saved looks (best effort; iOS may still clear after weeks unused). */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persisted && !(await navigator.storage.persisted())) await navigator.storage.persist?.();
  } catch {
    /* not supported */
  }
}
