import { describe, expect, it } from 'vitest';
import { afterFailure, backoffMs, createSyncEngine, MAX_UNKNOWN_ATTEMPTS, retried, type OutboxStore } from './engine';
import type { OutboxEntry, SaveFailure } from './types';

const entry = (over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  sessionId: 's1', userId: 'alice', mutationId: 'm1', expectedRevision: 0, status: 'pending', failure: null, attempts: 0,
  nextAttemptAt: 0, createdAt: 1, dayLabel: 'A', startedAt: '',
  op: { kind: 'save', payload: { id: 's1', mutation_id: 'm1', day_label: 'A', started_at: '', completed_at: '', bodyweight_kg: null, sets: [] } },
  ...over,
});

function memoryStore(initial: OutboxEntry[]): OutboxStore & { rows: Map<string, OutboxEntry> } {
  const rows = new Map(initial.map((e) => [e.sessionId, e]));
  return {
    rows,
    list: async (userId) => [...rows.values()].filter((e) => e.userId === userId),
    acknowledge: async (id, mutation, revision) => {
      const current = rows.get(id);
      if (!current) return;
      if (current.mutationId === mutation) rows.delete(id);
      else if (current.expectedRevision !== null) rows.set(id, { ...current, expectedRevision: revision });
    },
    replaceIfUnchanged: async (id, mutation, next) => {
      if (rows.get(id)?.mutationId === mutation) rows.set(id, next);
    },
  };
}

const fail = (reason: SaveFailure) => Promise.reject(Object.assign(new Error(reason), { reason }));

describe('backoff and failure handling', () => {
  it('doubles from 2 s and caps at 5 minutes', () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([2_000, 4_000, 8_000, 16_000]);
    expect(backoffMs(30)).toBe(300_000);
  });

  it('retries offline forever, parks conflicts, gives unknown errors a few tries', () => {
    expect(afterFailure(entry({ attempts: 40 }), 'offline', 1_000)).toMatchObject({ status: 'pending', attempts: 41, nextAttemptAt: 301_000 });
    expect(afterFailure(entry(), 'conflict', 0)).toMatchObject({ status: 'failed', failure: 'conflict' });
    expect(afterFailure(entry(), 'deleted', 0)).toMatchObject({ status: 'failed', failure: 'deleted' });
    expect(afterFailure(entry(), 'unknown', 0).status).toBe('pending');
    expect(afterFailure(entry({ attempts: MAX_UNKNOWN_ATTEMPTS - 1 }), 'unknown', 0).status).toBe('failed');
    expect(retried(afterFailure(entry(), 'conflict', 0))).toMatchObject({ status: 'pending', failure: null, attempts: 0, nextAttemptAt: 0 });
  });
});

describe('sync engine', () => {
  it('sends pending entries oldest first, one at a time, and removes acknowledged ones', async () => {
    const store = memoryStore([entry({ sessionId: 's2', createdAt: 2, mutationId: 'm2' }), entry()]);
    const sent: string[] = [];
    let inFlight = 0;
    const engine = createSyncEngine({
      store, now: () => 10, currentUserId: async () => 'alice',
      send: async (sending) => {
        expect(++inFlight).toBe(1);
        await Promise.resolve();
        sent.push(sending.sessionId);
        inFlight--;
        return 1;
      },
    });
    await Promise.all([engine.flush('alice'), engine.flush('alice')]);
    expect(sent).toEqual(['s1', 's2']);
    expect(store.rows.size).toBe(0);
  });

  it('keeps the entry and stops the run when offline, then respects the backoff', async () => {
    const store = memoryStore([entry(), entry({ sessionId: 's2', createdAt: 2 })]);
    let calls = 0;
    let now = 1_000;
    const engine = createSyncEngine({ store, now: () => now, currentUserId: async () => 'alice', send: () => (calls++, fail('offline')) });
    await engine.flush('alice');
    expect(calls).toBe(1);
    expect(store.rows.get('s1')).toMatchObject({ status: 'pending', attempts: 1, failure: 'offline', nextAttemptAt: 3_000 });
    expect(store.rows.get('s2')!.attempts).toBe(0);

    now = 2_000;
    await engine.flush('alice');
    expect(store.rows.get('s1')!.attempts).toBe(1);
    await engine.flush('alice', { force: true });
    expect(store.rows.get('s1')!.attempts).toBe(2);
  });

  it('parks a conflict for the user and carries on with the rest', async () => {
    const store = memoryStore([entry(), entry({ sessionId: 's2', createdAt: 2, mutationId: 'm2' })]);
    const engine = createSyncEngine({
      store, now: () => 0, currentUserId: async () => 'alice',
      send: (sending) => (sending.sessionId === 's1' ? fail('conflict') : Promise.resolve(1)),
    });
    await engine.flush('alice');
    expect([...store.rows.keys()]).toEqual(['s1']);
    expect(store.rows.get('s1')).toMatchObject({ status: 'failed', failure: 'conflict' });
    await engine.flush('alice', { force: true });
    expect(store.rows.get('s1')!.attempts).toBe(1);
  });

  it('a forced request during a run is not lost', async () => {
    const store = memoryStore([entry({ nextAttemptAt: 99_999 })]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    const engine = createSyncEngine({
      store, now: () => 0,
      currentUserId: async () => (await gate, 'alice'),
      send: async () => (calls++, 1),
    });
    // The background run finds nothing due; the user's "send now" arrives while it is still running.
    const background = engine.flush('alice');
    const forced = engine.flush('alice', { force: true });
    release();
    await Promise.all([background, forced]);
    expect(calls).toBe(1);
    expect(store.rows.size).toBe(0);
  });

  it('never sends a queue under another identity', async () => {
    const store = memoryStore([entry()]);
    let calls = 0;
    const engine = createSyncEngine({ store, now: () => 0, currentUserId: async () => 'bob', send: async () => (calls++, 1) });
    await engine.flush('alice');
    expect(calls).toBe(0);
    expect(store.rows.size).toBe(1);

    const signedOut = createSyncEngine({ store, now: () => 0, currentUserId: async () => null, send: async () => (calls++, 1) });
    await signedOut.flush('alice');
    expect(calls).toBe(0);
  });

  it('does not touch an entry the user discarded, and rebases one the user replaced while it was in flight', async () => {
    const store = memoryStore([entry()]);
    const engine = createSyncEngine({
      store, now: () => 0, currentUserId: async () => 'alice',
      send: async () => {
        store.rows.delete('s1');
        return fail('offline');
      },
    });
    await engine.flush('alice');
    expect(store.rows.size).toBe(0);

    // The first save lands as revision 1 while an edit (m2) is already queued on top of revision 0.
    const replaced = memoryStore([entry()]);
    const sent: Array<[string, number | null]> = [];
    const engine2 = createSyncEngine({
      store: replaced, now: () => 0, currentUserId: async () => 'alice',
      send: async (sending) => {
        sent.push([sending.mutationId, sending.expectedRevision]);
        if (sending.mutationId === 'm1') replaced.rows.set('s1', entry({ mutationId: 'm2' }));
        return (sending.expectedRevision ?? 0) + 1;
      },
    });
    await engine2.flush('alice');
    expect(replaced.rows.get('s1')).toMatchObject({ mutationId: 'm2', expectedRevision: 1 });
    await engine2.flush('alice');
    expect(sent).toEqual([['m1', 0], ['m2', 1]]);
    expect(replaced.rows.size).toBe(0);
  });

  it('sends deletes and keeps an unconditional delete unconditional', async () => {
    const store = memoryStore([entry({ op: { kind: 'delete' }, expectedRevision: null })]);
    const kinds: string[] = [];
    const engine = createSyncEngine({
      store, now: () => 0, currentUserId: async () => 'alice',
      send: async (sending) => (kinds.push(sending.op.kind), null),
    });
    await engine.flush('alice');
    expect(kinds).toEqual(['delete']);
    expect(store.rows.size).toBe(0);
  });
});
