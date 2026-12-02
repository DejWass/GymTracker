import type { SessionPayload } from '../workout/types';

export type SaveFailure = 'conflict' | 'deleted' | 'offline' | 'unknown';

export type OutboxOp = { kind: 'save'; payload: SessionPayload } | { kind: 'delete' };

/** One queued write per session. A newer write for the same session simply replaces the older one. */
export interface OutboxEntry {
  sessionId: string;
  userId: string;
  /** Identifies this exact write: the server deduplicates saves by it, the queue detects replacement by it. */
  mutationId: string;
  op: OutboxOp;
  /** Server revision this write is based on. null = delete whatever is there. */
  expectedRevision: number | null;
  /** For messages about the entry. */
  dayLabel: string;
  startedAt: string;
  /** `failed` needs the user: it is never retried automatically and never dropped silently. */
  status: 'pending' | 'failed';
  failure: SaveFailure | null;
  attempts: number;
  nextAttemptAt: number;
  createdAt: number;
}
