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
  });
  return dbp;
}

/** Saved Looks (thumbnail Blob, analysis and LUT typed arrays are stored as-is). */
export const looksDb = {
  async all(): Promise<Look[]> {
    const all = await (await db()).getAll('looks');
    return all.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  },
  async put(look: Look) {
    await (await db()).put('looks', look);
  },
  async putMany(looks: Look[]) {
    const tx = (await db()).transaction('looks', 'readwrite');
    await Promise.all([...looks.map((l) => tx.store.put(l)), tx.done]);
  },
  async delete(id: string) {
    await (await db()).delete('looks', id);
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
