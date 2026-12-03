import { localDb, networkFirst, readCache, writeCache } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import { LAST_COMPLETED_KEY } from '../workout/finish-workout';
import { createSupabasePlanRepository } from './supabase-repository';
import type { Plan, PlanRepository, PlanSet, SessionSummary } from './types';

const remote = createSupabasePlanRepository(supabase);

const completedTime = (s: SessionSummary | null) => (s?.completedAt ? Date.parse(s.completedAt) : 0);

/** What a phone that last ran the version with a single plan remembers. */
const LEGACY_PLAN_KEY = 'plan';

async function getPlans(userId: string): Promise<PlanSet> {
  try {
    return await networkFirst(userId, 'plans', () => remote.getPlans(userId));
  } catch (error) {
    // Offline right after the update: the single plan remembered by the previous version still serves.
    const legacy = await readCache<Plan>(userId, LEGACY_PLAN_KEY);
    if (!legacy) throw error;
    return { plans: [legacy], activeId: legacy.id, activatedAt: null };
  }
}

/** Server data with the phone as a fallback, so the dashboard works without a connection. */
export const planRepository: PlanRepository = {
  getPlans,
  async getPlan(userId) {
    const set = await getPlans(userId);
    return set.plans.find((p) => p.id === set.activeId) ?? null;
  },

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
