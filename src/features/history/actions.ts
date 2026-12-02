import { localDb, readCache } from '../../lib/local-db';
import type { OutboxEntry } from '../sync/types';
import { syncEngine } from '../sync/sync';
import { LAST_COMPLETED_KEY } from '../workout/finish-workout';
import { sessionToPayload } from './model';
import { HISTORY_CACHE_KEY } from './repository';
import type { HistorySession } from './types';

const queued = (userId: string, session: HistorySession, over: Pick<OutboxEntry, 'mutationId' | 'op' | 'expectedRevision'>): OutboxEntry => ({
  sessionId: session.id,
  userId,
  dayLabel: session.dayLabel,
  startedAt: session.startedAt,
  status: 'pending',
  failure: null,
  attempts: 0,
  nextAttemptAt: 0,
  createdAt: Date.now(),
  ...over,
});

/** Values remembered for the next workout may have come from the changed session: forget them. */
async function forgetPreviousValues(userId: string) {
  await localDb.cache.where('[userId+key]').between([userId, 'previous:'], [userId, 'previous:￿']).delete();
}

/** Queues an edit of a session that is already on the server. Local and immediate; the queue delivers it. */
export async function saveSessionEdit(userId: string, session: HistorySession): Promise<void> {
  const mutationId = crypto.randomUUID();
  const entry = queued(userId, session, {
    mutationId,
    op: { kind: 'save', payload: sessionToPayload(session, mutationId) },
    expectedRevision: session.revision,
  });
  await localDb.transaction('rw', localDb.outbox, localDb.cache, async () => {
    await localDb.outbox.put(entry);
    const cached = (await readCache<HistorySession[]>(userId, HISTORY_CACHE_KEY)) ?? [];
    await localDb.cache.put({ userId, key: HISTORY_CACHE_KEY, value: cached.map((s) => (s.id === session.id ? session : s)) });
    await forgetPreviousValues(userId);
  });
  void syncEngine.flush(userId, { force: true });
}

/**
 * Deletes a session. `remaining` is the history without it, newest first.
 * A session that never left the phone is simply dropped from the queue; otherwise a delete is
 * queued (unconditional when the phone is not sure which revision the server has).
 */
export async function deleteSession(userId: string, session: HistorySession, remaining: readonly HistorySession[]): Promise<void> {
  await localDb.transaction('rw', localDb.outbox, localDb.cache, async () => {
    const existing = await localDb.outbox.get(session.id);
    const neverSent = existing?.op.kind === 'save' && existing.expectedRevision === 0 && existing.attempts === 0;
    if (neverSent) {
      await localDb.outbox.delete(session.id);
    } else {
      await localDb.outbox.put(
        queued(userId, session, {
          mutationId: crypto.randomUUID(),
          op: { kind: 'delete' },
          expectedRevision: existing ? null : session.revision,
        }),
      );
    }
    const cached = (await readCache<HistorySession[]>(userId, HISTORY_CACHE_KEY)) ?? [];
    await localDb.cache.put({ userId, key: HISTORY_CACHE_KEY, value: cached.filter((s) => s.id !== session.id) });
    const last = remaining[0];
    if (last) {
      await localDb.cache.put({
        userId,
        key: LAST_COMPLETED_KEY,
        value: { id: last.id, dayLabel: last.dayLabel, startedAt: last.startedAt, completedAt: last.completedAt },
      });
    } else {
      await localDb.cache.delete([userId, LAST_COMPLETED_KEY]);
    }
    await forgetPreviousValues(userId);
  });
  void syncEngine.flush(userId, { force: true });
}
