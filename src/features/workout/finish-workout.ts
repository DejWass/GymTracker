import { localDb } from '../../lib/local-db';
import type { SessionSummary } from '../plans/types';
import type { OutboxEntry } from '../sync/types';
import { toSessionPayload } from './draft';
import { previousFromPayload } from './previous';
import { BODYWEIGHT_KEY, previousCacheKey } from './start-workout';
import type { DraftSession } from './types';

export const LAST_COMPLETED_KEY = 'lastCompleted';

/**
 * Finishing is a local, atomic step: the draft becomes a queued save in one IndexedDB transaction,
 * so the workout is either still a draft or safely in the outbox. Sending happens afterwards.
 */
export async function finishWorkout(draft: DraftSession, now: Date): Promise<OutboxEntry> {
  const completedAt = now.toISOString();
  const payload = toSessionPayload({ ...draft, timer: null }, completedAt, crypto.randomUUID());
  const entry: OutboxEntry = {
    sessionId: draft.id,
    userId: draft.userId,
    mutationId: payload.mutation_id,
    op: { kind: 'save', payload },
    expectedRevision: 0,
    dayLabel: draft.dayLabel,
    startedAt: draft.startedAt,
    status: 'pending',
    failure: null,
    attempts: 0,
    nextAttemptAt: 0,
    createdAt: now.getTime(),
  };
  const summary: SessionSummary = { id: draft.id, dayLabel: draft.dayLabel, startedAt: draft.startedAt, completedAt };

  await localDb.transaction('rw', localDb.drafts, localDb.outbox, localDb.cache, async () => {
    await localDb.outbox.put(entry);
    await localDb.drafts.delete(draft.userId);
    // The dashboard and the next workout must reflect this session even before it reaches the server.
    await localDb.cache.put({ userId: draft.userId, key: LAST_COMPLETED_KEY, value: summary });
    if (draft.bodyweightKg != null) {
      await localDb.cache.put({ userId: draft.userId, key: BODYWEIGHT_KEY, value: draft.bodyweightKg });
    }
    for (const [exerciseId, previous] of previousFromPayload(payload)) {
      await localDb.cache.put({ userId: draft.userId, key: previousCacheKey(exerciseId), value: previous });
    }
  });
  return entry;
}
