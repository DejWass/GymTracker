import type { PlanDay, PlanExercise, TrackingType } from '../plans/types';
import type { Suggestion } from '../progress/stats';
import type {
  CatalogExercise,
  DraftExercise,
  DraftSession,
  DraftSet,
  PreviousSet,
  RestTimer,
  SessionPayload,
  SetTarget,
} from './types';

// Pure functions over an immutable draft. IDs and time come from the caller.

export type NewId = () => string;

const emptySet = (id: string, warmup = false): DraftSet => ({
  id,
  weightKg: null,
  reps: null,
  rir: null,
  completed: false,
  warmup,
});

/** A machine from the shared list, as the draft remembers it. */
export interface ChosenEquipment {
  id: string;
  name: string;
}

/**
 * The machine to start on. The one from last time wins: previous values are only comparable on the
 * same one. Without it, the machine the exercise is known to be done on (`fallback`) is filled in.
 */
function startingEquipment(previous: PreviousSet[], fallback?: ChosenEquipment | null): { equipment: string | null; equipmentId: string | null } {
  const used = previous.find((p) => p.equipment || p.equipmentId);
  if (used) return { equipment: used.equipment ?? null, equipmentId: used.equipmentId ?? null };
  return { equipment: fallback?.name ?? null, equipmentId: fallback?.id ?? null };
}

/** Counts towards the prescribed sets: neither a warm-up nor a drop. */
export const isWorkingSet = (s: DraftSet) => !s.warmup && s.dropSet !== true;

/** Target range for an exercise swapped in for one tracked differently: seconds and repetitions do not convert. */
const defaultRange = (trackingType: TrackingType) => (trackingType === 'duration' ? { repsMin: 30, repsMax: 60 } : { repsMin: 8, repsMax: 12 });

const isAssisted = (previous: PreviousSet[]) => previous.some((p) => p.weightKg !== null && p.weightKg < 0);

/** Only bodyweight work counted in repetitions can be assisted; a hold has no such switch. */
const canBeAssisted = (e: { weightConvention: string; trackingType?: TrackingType }) => e.weightConvention === 'added_load' && e.trackingType !== 'duration';

/** Decided before the workout starts, e.g. sore legs: leave an exercise out or do another one instead. */
export type StartAdjustment = { kind: 'skip' } | { kind: 'replace'; exercise: CatalogExercise };

export function createDraft(input: {
  id: string;
  userId: string;
  day: PlanDay;
  /** Keyed by the id of the exercise actually performed (after replacement). */
  previous: ReadonlyMap<string, PreviousSet[]>;
  /** Keyed by the plan exercise row id. */
  adjustments?: ReadonlyMap<string, StartAdjustment>;
  /** Keyed like `previous`. */
  suggestions?: ReadonlyMap<string, Suggestion>;
  /** Keyed like `previous`: the machine to start on when last time gives none. */
  defaultEquipment?: ReadonlyMap<string, ChosenEquipment>;
  /** Keyed like `previous`: the machine set in the plan, used whatever last time says. */
  plannedEquipment?: ReadonlyMap<string, ChosenEquipment>;
  bodyweightKg?: number | null;
  startedAt: string;
  newId: NewId;
}): DraftSession {
  return {
    id: input.id,
    userId: input.userId,
    dayLabel: input.day.label,
    startedAt: input.startedAt,
    bodyweightKg: input.bodyweightKg ?? null,
    timer: null,
    exercises: input.day.exercises.map((e) => {
      const adjustment = input.adjustments?.get(e.id);
      const performed =
        adjustment?.kind === 'replace' && adjustment.exercise.id !== e.exerciseId
          ? adjustment.exercise
          : { id: e.exerciseId, name: e.name, primaryMuscle: e.primaryMuscle, weightConvention: e.weightConvention, trackingType: e.trackingType };
      const trackingType = performed.trackingType ?? 'reps';
      const range = trackingType === (e.trackingType ?? 'reps') ? { repsMin: e.repsMin, repsMax: e.repsMax } : defaultRange(trackingType);
      const previous = input.previous.get(performed.id) ?? [];
      const planned = input.plannedEquipment?.get(performed.id);
      return {
        key: input.newId(),
        exerciseId: performed.id,
        name: performed.name,
        primaryMuscle: performed.primaryMuscle,
        weightConvention: performed.weightConvention,
        trackingType,
        target: {
          sets: e.sets,
          ...range,
          rirMin: e.rirMin,
          rirMax: e.rirMax,
          restSeconds: e.restSeconds,
        },
        supersetKey: e.supersetKey,
        skipped: adjustment?.kind === 'skip',
        assisted: canBeAssisted(performed) && isAssisted(previous),
        substitutedFrom: performed.id === e.exerciseId ? null : e.exerciseId,
        ...(planned ? { equipment: planned.name, equipmentId: planned.id } : startingEquipment(previous, input.defaultEquipment?.get(performed.id))),
        previous,
        suggestion: input.suggestions?.get(performed.id) ?? null,
        sets: Array.from({ length: e.sets }, () => emptySet(input.newId())),
      };
    }),
  };
}

/** No more exercises than a plan day may hold. */
export const MAX_EXERCISES = 30;

const DEFAULT_REST_SECONDS = 120;

/**
 * Prescription for an exercise added during a workout: the one from the plan when the exercise is in
 * it (first occurrence), otherwise the same default the plan editor starts with.
 */
export function targetFor(days: readonly PlanDay[], exercise: Pick<CatalogExercise, 'id' | 'trackingType'>): SetTarget {
  const trackingType = exercise.trackingType ?? 'reps';
  let planned: PlanExercise | undefined;
  for (const day of days) {
    planned = day.exercises.find((e) => e.exerciseId === exercise.id && (e.trackingType ?? 'reps') === trackingType);
    if (planned) break;
  }
  if (!planned) return { sets: 3, ...defaultRange(trackingType), rirMin: 1, rirMax: 2, restSeconds: DEFAULT_REST_SECONDS };
  return {
    sets: planned.sets,
    repsMin: planned.repsMin,
    repsMax: planned.repsMax,
    rirMin: planned.rirMin,
    rirMax: planned.rirMax,
    // The first half of a superset has no rest of its own; on its own the exercise needs one.
    restSeconds: planned.restSeconds > 0 ? planned.restSeconds : DEFAULT_REST_SECONDS,
  };
}

/** Adds an exercise at the end, for this workout only. The plan is not touched. */
export function addExercise(
  draft: DraftSession,
  input: {
    key: string;
    exercise: CatalogExercise;
    target: SetTarget;
    previous: PreviousSet[];
    suggestion?: Suggestion | null;
    defaultEquipment?: ChosenEquipment | null;
    newId: NewId;
  },
): DraftSession {
  if (draft.exercises.length >= MAX_EXERCISES) return draft;
  const { exercise, previous } = input;
  const trackingType = exercise.trackingType ?? 'reps';
  const added: DraftExercise = {
    key: input.key,
    exerciseId: exercise.id,
    name: exercise.name,
    primaryMuscle: exercise.primaryMuscle,
    weightConvention: exercise.weightConvention,
    trackingType,
    target: input.target,
    supersetKey: null,
    skipped: false,
    assisted: canBeAssisted({ weightConvention: exercise.weightConvention, trackingType }) && isAssisted(previous),
    substitutedFrom: null,
    ...startingEquipment(previous, input.defaultEquipment),
    previous,
    suggestion: input.suggestion ?? null,
    sets: Array.from({ length: input.target.sets }, () => emptySet(input.newId())),
  };
  return { ...draft, exercises: [...draft.exercises, added] };
}

function mapExercise(draft: DraftSession, key: string, fn: (e: DraftExercise) => DraftExercise): DraftSession {
  return { ...draft, exercises: draft.exercises.map((e) => (e.key === key ? fn(e) : e)) };
}

/** Previous value for a set: same working-set index, falling back to the last previous set. */
export function previousFor(exercise: DraftExercise, setId: string): PreviousSet | null {
  const set = exercise.sets.find((s) => s.id === setId);
  if (!set || !isWorkingSet(set) || exercise.previous.length === 0) return null;
  const index = exercise.sets.filter(isWorkingSet).findIndex((s) => s.id === setId);
  const previous = exercise.previous[index] ?? exercise.previous[exercise.previous.length - 1]!;
  return { ...previous, weightKg: previous.weightKg === null ? null : Math.abs(previous.weightKg) };
}

/** Values a set would be completed with: typed values, otherwise the previous ones. */
function resolved(exercise: DraftExercise, set: DraftSet): Required<Pick<DraftSet, 'weightKg' | 'reps' | 'durationSeconds'>> {
  const previous = previousFor(exercise, set.id);
  return {
    weightKg: set.weightKg ?? previous?.weightKg ?? null,
    reps: set.reps ?? previous?.reps ?? null,
    durationSeconds: set.durationSeconds ?? previous?.durationSeconds ?? null,
  };
}

export const isTimed = (exercise: Pick<DraftExercise, 'trackingType'>) => exercise.trackingType === 'duration';

/**
 * A set needs reps, and a weight unless it is bodyweight work (added load of zero).
 * Assistance has to be stated, zero included: it is what the set is compared by.
 */
export function canComplete(exercise: DraftExercise, set: DraftSet): boolean {
  const values = resolved(exercise, set);
  // A hold needs its seconds; a load is optional whatever the convention.
  if (isTimed(exercise)) return values.durationSeconds !== null && values.durationSeconds > 0;
  return values.reps !== null && (values.weightKg !== null || exercise.weightConvention === 'added_load');
}

export function updateSet(
  draft: DraftSession,
  exerciseKey: string,
  setId: string,
  patch: Partial<Pick<DraftSet, 'weightKg' | 'reps' | 'durationSeconds' | 'rir' | 'rirUnknown'>>,
): DraftSession {
  return mapExercise(draft, exerciseKey, (e) => ({
    ...e,
    sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)),
  }));
}

/**
 * Toggles completion. Completing adopts the previous values for empty fields and starts the rest
 * timer (none when the exercise has no rest, i.e. the first half of a superset).
 */
export function toggleSetCompleted(draft: DraftSession, exerciseKey: string, setId: string, now: number): DraftSession {
  const exercise = draft.exercises.find((e) => e.key === exerciseKey);
  const set = exercise?.sets.find((s) => s.id === setId);
  if (!exercise || !set) return draft;

  if (set.completed) {
    return mapExercise(draft, exerciseKey, (e) => ({
      ...e,
      sets: e.sets.map((s) => (s.id === setId ? { ...s, completed: false } : s)),
    }));
  }
  if (!canComplete(exercise, set)) return draft;

  const values = resolved(exercise, set);
  const weightKg = values.weightKg ?? 0;
  const next = mapExercise(draft, exerciseKey, (e) => ({
    ...e,
    sets: e.sets.map((s) =>
      s.id === setId
        ? { ...s, weightKg, reps: isTimed(e) ? null : values.reps, durationSeconds: isTimed(e) ? values.durationSeconds : null, completed: true }
        : s,
    ),
  }));
  // No rest before a drop: the next row is done straight away.
  const following = exercise.sets[exercise.sets.findIndex((s) => s.id === setId) + 1];
  const seconds = following?.dropSet === true && !following.completed ? 0 : exercise.target.restSeconds;
  return { ...next, timer: seconds > 0 ? { endsAt: now + seconds * 1000, seconds } : null };
}

/** Warm-up sets go before the working sets, working sets at the end. */
export function addSet(draft: DraftSession, exerciseKey: string, id: string, warmup = false): DraftSession {
  return mapExercise(draft, exerciseKey, (e) => {
    if (!warmup) return { ...e, sets: [...e.sets, emptySet(id)] };
    const firstWorking = e.sets.findIndex((s) => !s.warmup);
    const at = firstWorking === -1 ? e.sets.length : firstWorking;
    return { ...e, sets: [...e.sets.slice(0, at), emptySet(id, true), ...e.sets.slice(at)] };
  });
}

/** A drop goes right after the last set, continuing it with less weight. */
export function addDropSet(draft: DraftSession, exerciseKey: string, id: string): DraftSession {
  return mapExercise(draft, exerciseKey, (e) =>
    e.sets.some(isWorkingSet) ? { ...e, sets: [...e.sets, { ...emptySet(id), dropSet: true }] } : e,
  );
}

/** Turns a set into a drop of the set above it, or back. Needs a working set above. */
export function toggleDropSet(draft: DraftSession, exerciseKey: string, setId: string): DraftSession {
  return mapExercise(draft, exerciseKey, (e) => {
    const index = e.sets.findIndex((s) => s.id === setId);
    const set = e.sets[index];
    if (!set || set.warmup) return e;
    if (set.dropSet !== true && !e.sets.slice(0, index).some(isWorkingSet)) return e;
    return { ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, dropSet: s.dropSet !== true } : s)) };
  });
}

/** The last remaining set cannot be removed; skip the exercise instead. */
export function removeSet(draft: DraftSession, exerciseKey: string, setId: string): DraftSession {
  return mapExercise(draft, exerciseKey, (e) =>
    e.sets.length <= 1 ? e : { ...e, sets: e.sets.filter((s) => s.id !== setId) },
  );
}

export function toggleSkipped(draft: DraftSession, exerciseKey: string): DraftSession {
  return mapExercise(draft, exerciseKey, (e) => ({ ...e, skipped: !e.skipped }));
}

/**
 * Ends an exercise early: open sets are dropped and the card folds. With nothing done it counts
 * as skipped. Reopening lets the lifter add sets again.
 */
export function finishExercise(draft: DraftSession, exerciseKey: string): DraftSession {
  return mapExercise(draft, exerciseKey, (e) => {
    if (e.skipped) return { ...e, closed: true };
    const done = e.sets.filter((s) => s.completed);
    return done.length === 0 ? { ...e, skipped: true, closed: true } : { ...e, sets: done, closed: true };
  });
}

export const reopenExercise = (draft: DraftSession, exerciseKey: string): DraftSession =>
  mapExercise(draft, exerciseKey, (e) => ({ ...e, closed: false }));

/** Neighbouring exercises of one superset form a block; everything else is a block of one. */
export function exerciseBlocks(exercises: readonly DraftExercise[]): DraftExercise[][] {
  const blocks: DraftExercise[][] = [];
  for (const exercise of exercises) {
    const last = blocks[blocks.length - 1];
    if (last && exercise.supersetKey !== null && last[0]!.supersetKey === exercise.supersetKey) last.push(exercise);
    else blocks.push([exercise]);
  }
  return blocks;
}

/** Moves an exercise one place up (-1) or down (1). A superset moves as a whole. */
export function moveExercise(draft: DraftSession, exerciseKey: string, direction: -1 | 1): DraftSession {
  const blocks = exerciseBlocks(draft.exercises);
  const from = blocks.findIndex((block) => block.some((e) => e.key === exerciseKey));
  const to = from + direction;
  if (from === -1 || to < 0 || to >= blocks.length) return draft;
  const moved = blocks[from]!;
  blocks[from] = blocks[to]!;
  blocks[to] = moved;
  return { ...draft, exercises: blocks.flat() };
}

/**
 * Moves an exercise to the end of the workout (machine taken, come back later).
 * A superset moves as a whole, so its exercises stay next to each other.
 */
export function postponeExercise(draft: DraftSession, exerciseKey: string): DraftSession {
  const exercise = draft.exercises.find((e) => e.key === exerciseKey);
  if (!exercise) return draft;
  const moves = (e: DraftExercise) =>
    e.key === exerciseKey || (exercise.supersetKey !== null && e.supersetKey === exercise.supersetKey);
  return { ...draft, exercises: [...draft.exercises.filter((e) => !moves(e)), ...draft.exercises.filter(moves)] };
}

/** False when the exercise (or its superset) is already at the end. */
export function canPostpone(draft: DraftSession, exerciseKey: string): boolean {
  return postponeExercise(draft, exerciseKey).exercises.some((e, i) => e.key !== draft.exercises[i]!.key);
}

/**
 * Switches the machine (null = none). What was known from last time belonged to the other machine,
 * so previous values and the hint are cleared until `setPrevious` supplies the ones for this machine.
 */
export function setEquipment(draft: DraftSession, exerciseKey: string, equipment: ChosenEquipment | null): DraftSession {
  const equipmentId = equipment?.id ?? null;
  const current = draft.exercises.find((e) => e.key === exerciseKey);
  if (!current) return draft;
  if ((current.equipmentId ?? null) === equipmentId && (current.equipment ?? null) === (equipment?.name ?? null)) return draft;
  return mapExercise(draft, exerciseKey, (e) => {
    const sameMachine = (e.equipmentId ?? null) === equipmentId;
    return {
      ...e,
      equipment: equipment?.name ?? null,
      equipmentId,
      previous: sameMachine ? e.previous : [],
      suggestion: sameMachine ? e.suggestion : null,
      // Remembered so the card can say why nothing is offered; a brand new exercise has nothing to explain.
      switchedFromHistory: e.switchedFromHistory === true || (!sameMachine && e.previous.length > 0),
    };
  });
}

/** What the lifter did last time on the machine now chosen. Typed values are never touched. */
export function setPrevious(draft: DraftSession, exerciseKey: string, previous: PreviousSet[], suggestion: Suggestion | null): DraftSession {
  return mapExercise(draft, exerciseKey, (e) => ({
    ...e,
    previous,
    suggestion,
    assisted: canBeAssisted(e) && e.sets.every((s) => s.weightKg === null) ? isAssisted(previous) : e.assisted,
  }));
}

export function setAssisted(draft: DraftSession, exerciseKey: string, assisted: boolean): DraftSession {
  return mapExercise(draft, exerciseKey, (e) =>
    canBeAssisted(e) ? { ...e, assisted } : e,
  );
}

/** Swaps the exercise but keeps the plan targets. Logged values are cleared: they belonged to the old exercise. */
export function substituteExercise(
  draft: DraftSession,
  exerciseKey: string,
  replacement: CatalogExercise,
  previous: PreviousSet[],
  defaultEquipment?: ChosenEquipment | null,
): DraftSession {
  return mapExercise(draft, exerciseKey, (e) => {
    if (e.exerciseId === replacement.id) return e;
    const original = e.substitutedFrom ?? e.exerciseId;
    return {
      ...e,
      exerciseId: replacement.id,
      name: replacement.name,
      primaryMuscle: replacement.primaryMuscle,
      weightConvention: replacement.weightConvention,
      trackingType: replacement.trackingType ?? 'reps',
      target: (replacement.trackingType ?? 'reps') === (e.trackingType ?? 'reps') ? e.target : { ...e.target, ...defaultRange(replacement.trackingType ?? 'reps') },
      substitutedFrom: replacement.id === original ? null : original,
      assisted: canBeAssisted(replacement) && isAssisted(previous),
      skipped: false,
      ...startingEquipment(previous, defaultEquipment),
      previous,
      suggestion: null,
      switchedFromHistory: false,
      closed: false,
      sets: e.sets.map((s) => ({ ...emptySet(s.id, s.warmup), dropSet: s.dropSet })),
    };
  });
}

export const setBodyweight = (draft: DraftSession, bodyweightKg: number | null): DraftSession => ({ ...draft, bodyweightKg });

export const completedSetCount = (draft: DraftSession) =>
  draft.exercises.reduce((sum, e) => sum + (e.skipped ? 0 : e.sets.filter((s) => s.completed).length), 0);

/** Sets of non-skipped exercises that are still open. */
export const remainingSetCount = (draft: DraftSession) =>
  draft.exercises.reduce((sum, e) => sum + (e.skipped ? 0 : e.sets.filter((s) => !s.completed).length), 0);

// --- Rest timer -------------------------------------------------------------

/** Never more than the timer's length: the caller's clock sample may be slightly older than the start. */
export const remainingSeconds = (timer: RestTimer | null, now: number): number =>
  timer ? Math.min(timer.seconds, Math.max(0, Math.ceil((timer.endsAt - now) / 1000))) : 0;

export function extendTimer(draft: DraftSession, seconds: number, now: number): DraftSession {
  if (!draft.timer) return draft;
  const base = Math.max(draft.timer.endsAt, now);
  return { ...draft, timer: { endsAt: base + seconds * 1000, seconds: draft.timer.seconds + seconds } };
}

export const clearTimer = (draft: DraftSession): DraftSession => ({ ...draft, timer: null });

// --- Server payload ---------------------------------------------------------

/**
 * Snapshot for save_session. Exercise names, conventions and targets are copied into every set so
 * history survives later plan edits. Sets of a skipped exercise are sent as not completed.
 */
export function toSessionPayload(draft: DraftSession, completedAt: string | null, mutationId: string): SessionPayload {
  return {
    id: draft.id,
    mutation_id: mutationId,
    day_label: draft.dayLabel,
    started_at: draft.startedAt,
    completed_at: completedAt,
    bodyweight_kg: draft.bodyweightKg ?? null,
    sets: draft.exercises.flatMap((e, exerciseIndex) =>
      e.sets.map((s, setIndex) => {
        const done = s.completed && !e.skipped;
        const weight = s.weightKg === null ? null : e.assisted ? -Math.abs(s.weightKg) : s.weightKg;
        return {
          id: s.id,
          exercise_id: e.exerciseId,
          exercise_name: e.name,
          weight_convention: e.weightConvention,
          primary_muscle: e.primaryMuscle,
          exercise_position: exerciseIndex + 1,
          set_number: setIndex + 1,
          weight_kg: weight,
          reps: isTimed(e) ? null : s.reps,
          tracking_type: e.trackingType ?? 'reps',
          duration_seconds: isTimed(e) ? (s.durationSeconds ?? null) : null,
          rir: s.rir,
          rir_unknown: s.rirUnknown === true && s.rir === null,
          equipment: e.equipment ?? null,
          equipment_id: e.equipmentId ?? null,
          drop_set: s.dropSet === true && !s.warmup,
          completed: done,
          warmup: s.warmup,
          target_snapshot: {
            sets: e.target.sets,
            tracking_type: e.trackingType ?? 'reps',
            reps_min: e.target.repsMin,
            reps_max: e.target.repsMax,
            rir_min: e.target.rirMin,
            rir_max: e.target.rirMax,
            rest_seconds: e.target.restSeconds,
            superset_key: e.supersetKey,
            skipped: e.skipped,
            substituted_from: e.substitutedFrom,
          },
        };
      }),
    ),
  };
}
