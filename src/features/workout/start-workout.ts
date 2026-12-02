import { readCache, writeCache } from '../../lib/local-db';
import { getHistory } from '../history/repository';
import type { PlanDay, WeightConvention } from '../plans/types';
import { suggestionsFor, type Suggestion } from '../progress/stats';
import { createDraft, type StartAdjustment } from './draft';
import type { DraftStore } from './draft-store';
import { pickPrevious, previousFromServer, type PreviousSession } from './previous';
import type { SessionRepository } from './session-repository';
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
  const previous = await loadPrevious(deps.userId, deps.repository, performed);
  let suggestions = new Map<string, Suggestion>();
  try {
    suggestions = suggestionsFor((await getHistory(deps.userId)).sessions, performed);
  } catch (error) {
    console.warn('Progression hints unavailable', error);
  }
  const draft = createDraft({
    suggestions,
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
