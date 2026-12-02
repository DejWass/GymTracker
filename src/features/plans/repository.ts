import { localDb, networkFirst, readCache, writeCache } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import { LAST_COMPLETED_KEY } from '../workout/finish-workout';
import { createSupabasePlanRepository } from './supabase-repository';
import type { PlanRepository, SessionSummary } from './types';

const remote = createSupabasePlanRepository(supabase);

const completedTime = (s: SessionSummary | null) => (s?.completedAt ? Date.parse(s.completedAt) : 0);

/** Server data with the phone as a fallback, so the dashboard works without a connection. */
export const planRepository: PlanRepository = {
  getPlan: (userId) => networkFirst(userId, 'plan', () => remote.getPlan(userId)),

  // A workout finished on this phone may not have reached the server yet: the newer one wins.
  async getLastCompletedSession(userId) {
    const local = await readCache<SessionSummary>(userId, LAST_COMPLETED_KEY);
    let server: SessionSummary | null;
    try {
      server = await remote.getLastCompletedSession(userId);
    } catch (error) {
      console.warn('Last session from the server is unavailable, using the phone only', error);
      return local;
    }
    // A session deleted on this phone may still be on the server until the queue delivers the delete.
    if (server && (await localDb.outbox.get(server.id))?.op.kind === 'delete') return local;
    if (completedTime(server) > completedTime(local)) {
      await writeCache(userId, LAST_COMPLETED_KEY, server);
      return server;
    }
    return local ?? server;
  },
};
