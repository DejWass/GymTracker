import { readCache, writeCache } from '../../lib/local-db';
import { listEquipment } from '../equipment/repository';
import type { Equipment } from '../equipment/types';
import { getHistory } from '../history/repository';
import type { HistorySession } from '../history/types';
import type { PlanDay, WeightConvention } from '../plans/types';
import { suggestionsFor } from '../progress/stats';
import { createDraft, type StartAdjustment } from './draft';
import { FREE_LABEL } from './labels';
import type { DraftStore } from './draft-store';
import { pickPrevious, previousFromServer, type PreviousSession } from './previous';
import type { SessionRepository } from './session-repository';
import { withDefaultEquipment, type Performed, type StartingPoint } from './starting-point';
import type { PreviousSet } from './types';

export const BODYWEIGHT_KEY = 'bodyweight';
export const previousCacheKey = (exerciseId: string) => `previous:${exerciseId}`;

/**
 * Previous values per exercise: the newer of what the server has and what this phone remembers
 * (a workout finished offline is on the phone first). Works without a connection.
 */
export async function loadPrevious(
  userId: string,
  repository: SessionRepository,
  exercises: ReadonlyArray<{ exerciseId: string; weightConvention: WeightConvention }>,
): Promise<Map<string, PreviousSet[]>> {
  let server = new Map<string, PreviousSession>();
  try {
    server = previousFromServer(await repository.getPreviousSets(exercises.map((e) => e.exerciseId)));
  } catch (error) {
    console.warn('Previous values from the server are unavailable, using the phone only', error);
  }

  const result = new Map<string, PreviousSet[]>();
  for (const exercise of exercises) {
    const fromServer = server.get(exercise.exerciseId);
    const local = await readCache<PreviousSession>(userId, previousCacheKey(exercise.exerciseId));
    const picked = pickPrevious(exercise.weightConvention, fromServer, local);
    if (!picked) continue;
    result.set(exercise.exerciseId, picked.sets);
    if (picked === fromServer) await writeCache(userId, previousCacheKey(exercise.exerciseId), picked);
  }
  return result;
}

/**
 * Everything needed to start the given exercises. Each source falls back to what the phone remembers,
 * and a missing one only costs its part (no hint, no machine filled in): starting never fails on it.
 */
export async function loadStartingPoint(userId: string, repository: SessionRepository, exercises: readonly Performed[]): Promise<StartingPoint> {
  const [previous, sessions, machines] = await Promise.all([
    loadPrevious(userId, repository, exercises),
    getHistory(userId).then(
      (history) => history.sessions,
      (error: unknown) => {
        console.warn('Progression hints unavailable', error);
        return [] as HistorySession[];
      },
    ),
    listEquipment(userId).catch((error: unknown) => {
      console.warn('The machine list is unavailable, no machine is filled in', error);
      return [] as Equipment[];
    }),
  ]);
  return withDefaultEquipment({ machines, sessions, exercises, previous, suggestions: suggestionsFor(sessions, exercises) });
}

export async function startWorkout(deps: {
  userId: string;
  day: PlanDay;
  adjustments?: ReadonlyMap<string, StartAdjustment>;
  repository: SessionRepository;
  store: DraftStore;
}): Promise<void> {
  // Previous values are needed for what will actually be done, i.e. after replacements.
  const performed = deps.day.exercises.map((e) => {
    const adjustment = deps.adjustments?.get(e.id);
    return adjustment?.kind === 'replace'
      ? { exerciseId: adjustment.exercise.id, weightConvention: adjustment.exercise.weightConvention }
      : { exerciseId: e.exerciseId, weightConvention: e.weightConvention };
  });
  const { previous, suggestions, defaultEquipment: machines } = await loadStartingPoint(deps.userId, deps.repository, performed);
  const draft = createDraft({
    suggestions,
    defaultEquipment: machines,
    bodyweightKg: await readCache<number>(deps.userId, BODYWEIGHT_KEY),
    id: crypto.randomUUID(),
    userId: deps.userId,
    day: deps.day,
    previous,
    adjustments: deps.adjustments,
    startedAt: new Date().toISOString(),
    newId: () => crypto.randomUUID(),
  });
  await deps.store.put(draft);
}

/**
 * A workout outside the plan starts empty; exercises are added while training. Needs nothing from
 * the server, so it starts at once and offline.
 */
export async function startFreeWorkout(deps: { userId: string; store: DraftStore }): Promise<void> {
  const draft = createDraft({
    id: crypto.randomUUID(),
    userId: deps.userId,
    day: { id: 'free', label: FREE_LABEL, position: 0, exercises: [] },
    previous: new Map(),
    bodyweightKg: await readCache<number>(deps.userId, BODYWEIGHT_KEY),
    startedAt: new Date().toISOString(),
    newId: () => crypto.randomUUID(),
  });
  await deps.store.put(draft);
}
