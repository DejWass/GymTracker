import Dexie, { type Table } from 'dexie';
import type { OutboxEntry } from '../features/sync/types';
import type { DraftSession } from '../features/workout/types';

interface CacheRow {
  userId: string;
  key: string;
  value: unknown;
}

/**
 * Everything the app keeps on the phone. Every row carries the owner's user id, so data can never
 * be shown to, or synced under, another identity on a shared device.
 */
class LocalDb extends Dexie {
  drafts!: Table<DraftSession, string>;
  outbox!: Table<OutboxEntry, string>;
  cache!: Table<CacheRow, [string, string]>;

  constructor() {
    // The storage keeps its original name: renaming it would leave everybody's phone data behind.
    super('full-body-club');
    this.version(1).stores({
      drafts: 'userId',
      outbox: 'sessionId, userId',
      cache: '[userId+key], userId',
    });
  }
}

export const localDb = new LocalDb();

export async function readCache<T>(userId: string, key: string): Promise<T | null> {
  const row = await localDb.cache.get([userId, key]);
  return row ? (row.value as T) : null;
}

export async function writeCache(userId: string, key: string, value: unknown): Promise<void> {
  await localDb.cache.put({ userId, key, value });
}

/** Tries the network, remembers the answer, and falls back to the remembered one when offline. */
export async function networkFirst<T>(userId: string, key: string, load: () => Promise<T>): Promise<T> {
  try {
    const fresh = await load();
    await writeCache(userId, key, fresh);
    return fresh;
  } catch (error) {
    const cached = await readCache<T>(userId, key);
    if (cached === null) throw error;
    return cached;
  }
}

export async function clearUserData(userId: string): Promise<void> {
  await localDb.transaction('rw', localDb.drafts, localDb.outbox, localDb.cache, async () => {
    await localDb.drafts.delete(userId);
    await localDb.outbox.where('userId').equals(userId).delete();
    await localDb.cache.where('userId').equals(userId).delete();
  });
}
