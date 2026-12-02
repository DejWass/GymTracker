import type { OutboxEntry, SaveFailure } from './types';

export const MAX_UNKNOWN_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 5 * 60_000;

/** 2 s, 4 s, 8 s … capped at five minutes. */
export const backoffMs = (attempts: number) => Math.min(MAX_BACKOFF_MS, 2_000 * 2 ** Math.max(0, attempts - 1));

/**
 * What a failed send does to a queued entry. Being offline is retried forever. A conflict or a
 * deleted session cannot fix itself, and an unexplained error gets a few tries; both then wait for
 * the user. Nothing is ever dropped here.
 */
export function afterFailure(entry: OutboxEntry, reason: SaveFailure, now: number): OutboxEntry {
  const attempts = entry.attempts + 1;
  const permanent = reason === 'conflict' || reason === 'deleted' || (reason === 'unknown' && attempts >= MAX_UNKNOWN_ATTEMPTS);
  return permanent
    ? { ...entry, attempts, status: 'failed', failure: reason }
    : { ...entry, attempts, status: 'pending', failure: reason, nextAttemptAt: now + backoffMs(attempts) };
}

export const retried = (entry: OutboxEntry): OutboxEntry => ({
  ...entry,
  status: 'pending',
  failure: null,
  attempts: 0,
  nextAttemptAt: 0,
});

export interface OutboxStore {
  list(userId: string): Promise<OutboxEntry[]>;
  /**
   * The write identified by `mutationId` reached the server. Removes the entry if it is still that
   * write. If the user queued a newer write meanwhile, that one is rebased onto `revision`.
   */
  acknowledge(sessionId: string, mutationId: string, revision: number | null): Promise<void>;
  /** Only acts while the entry still carries this mutation, so a change made meanwhile wins. */
  replaceIfUnchanged(sessionId: string, mutationId: string, next: OutboxEntry): Promise<void>;
}

export interface SyncDeps {
  store: OutboxStore;
  /** Resolves with the new revision (null after a delete) or rejects with `{ reason: SaveFailure }`. */
  send(entry: OutboxEntry): Promise<number | null>;
  /** The identity the network client would send as right now. */
  currentUserId(): Promise<string | null>;
  now(): number;
}

const reasonOf = (error: unknown): SaveFailure =>
  typeof error === 'object' && error !== null && 'reason' in error ? (error as { reason: SaveFailure }).reason : 'unknown';

export function createSyncEngine(deps: SyncDeps) {
  let running: Promise<void> | null = null;

  async function run(userId: string, force: boolean): Promise<void> {
    const entries = (await deps.store.list(userId))
      .filter((e) => e.status === 'pending' && (force || e.nextAttemptAt <= deps.now()))
      .sort((a, b) => a.createdAt - b.createdAt);

    for (const entry of entries) {
      // Never send one user's queue under another identity.
      if ((await deps.currentUserId()) !== userId) return;
      const { mutationId } = entry;
      try {
        const revision = await deps.send(entry);
        await deps.store.acknowledge(entry.sessionId, mutationId, revision);
      } catch (error) {
        const reason = reasonOf(error);
        await deps.store.replaceIfUnchanged(entry.sessionId, mutationId, afterFailure(entry, reason, deps.now()));
        // No connection: the rest of the queue would fail the same way.
        if (reason === 'offline') return;
      }
    }
  }

  let forcedRunWanted = false;

  return {
    /**
     * One run at a time; writes are sent strictly one after another. `force` ignores the backoff.
     * A forced request that arrives during a run is not lost: it runs right after.
     */
    flush(userId: string, options: { force?: boolean } = {}): Promise<void> {
      const force = options.force ?? false;
      if (running) {
        if (force) forcedRunWanted = true;
        return running;
      }
      running = (async () => {
        try {
          await run(userId, force);
          while (forcedRunWanted) {
            forcedRunWanted = false;
            await run(userId, true);
          }
        } finally {
          running = null;
        }
      })();
      return running;
    },
  };
}
