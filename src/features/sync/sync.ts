import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { localDb } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import { sessionRepository } from '../workout/session-repository';
import { createSyncEngine, retried, type OutboxStore } from './engine';
import type { OutboxEntry } from './types';

const store: OutboxStore = {
  list: (userId) => localDb.outbox.where('userId').equals(userId).toArray(),
  async acknowledge(sessionId, mutationId, revision) {
    await localDb.transaction('rw', localDb.outbox, async () => {
      const current = await localDb.outbox.get(sessionId);
      if (!current) return;
      if (current.mutationId === mutationId) await localDb.outbox.delete(sessionId);
      else if (current.expectedRevision !== null) await localDb.outbox.put({ ...current, expectedRevision: revision });
    });
  },
  async replaceIfUnchanged(sessionId, mutationId, next) {
    await localDb.transaction('rw', localDb.outbox, async () => {
      const current = await localDb.outbox.get(sessionId);
      if (current?.mutationId === mutationId) await localDb.outbox.put(next);
    });
  },
};

export const syncEngine = createSyncEngine({
  store,
  send: async (entry) => {
    if (entry.op.kind === 'save') return sessionRepository.saveSession(entry.op.payload, entry.expectedRevision ?? 0);
    await sessionRepository.deleteSession(entry.sessionId, entry.expectedRevision);
    return null;
  },
  currentUserId: async () => (await supabase.auth.getSession()).data.session?.user.id ?? null,
  now: () => Date.now(),
});

export const retryEntry = (entry: OutboxEntry) => localDb.outbox.put(retried(entry));
export const discardEntry = (entry: OutboxEntry) => localDb.outbox.delete(entry.sessionId);

/** Live view of the user's queue, oldest first. */
export function useOutbox(userId: string): OutboxEntry[] {
  const [entries, setEntries] = useState<OutboxEntry[]>([]);
  useEffect(() => {
    const subscription = liveQuery(() => localDb.outbox.where('userId').equals(userId).sortBy('createdAt')).subscribe({
      next: setEntries,
      error: (error: unknown) => console.error(error),
    });
    return () => subscription.unsubscribe();
  }, [userId]);
  return entries;
}

/** Keeps the queue moving while the user is signed in: on start, on reconnect, on return to the app, and on a timer. */
export function useSyncRunner(userId: string): void {
  useEffect(() => {
    const kick = () => void syncEngine.flush(userId, { force: true });
    const onVisible = () => document.visibilityState === 'visible' && kick();
    // Right after the radio comes back the first request can still fail; try again shortly
    // instead of waiting out a backoff that grew while offline.
    const timeouts: number[] = [];
    const onOnline = () => [0, 2_000, 6_000].forEach((delay) => timeouts.push(window.setTimeout(kick, delay)));
    kick();
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(() => void syncEngine.flush(userId), 5_000);
    return () => {
      timeouts.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(interval);
    };
  }, [userId]);
}
