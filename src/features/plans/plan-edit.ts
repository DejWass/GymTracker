import { FREE_LABEL, isFreeLabel } from '../workout/labels';
import type { Plan, TrackingType } from './types';

// Pure functions over the plan being edited. Nothing here talks to the server; keys come from the caller.

export interface EditExercise {
  key: string;
  exerciseId: string;
  name: string;
  primaryMuscle: string;
  /** Timed: `repsMin`/`repsMax` are the target hold in seconds and RIR does not apply. */
  trackingType: TrackingType;
  sets: number;
  repsMin: number;
  repsMax: number;
  rirMin: number;
  rirMax: number;
  restSeconds: number;
  /** Superset with the exercise below: sets alternate and the rest comes after the second one. */
  linkNext: boolean;
  /** Machine the exercise starts on; null leaves it to what the app works out. */
  equipment: { id: string; name: string } | null;
}

export interface EditDay {
  key: string;
  label: string;
  exercises: EditExercise[];
}

/** What save_plan expects. */
export interface PlanPayloadDay {
  label: string;
  exercises: Array<{
    exercise_id: string;
    sets: number;
    reps_min: number;
    reps_max: number;
    rir_min: number;
    rir_max: number;
    rest_seconds: number;
    superset_key: string | null;
    equipment_id: string | null;
  }>;
}

export const MAX_DAYS = 14;
export const MAX_EXERCISES = 30;
export const REST_CHOICES = [0, 30, 60, 90, 120, 150, 180, 240, 300];
const DEFAULT_REST = 120;

type NewKey = () => string;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

export function fromPlan(plan: Plan | null, newKey: NewKey): EditDay[] {
  return (plan?.days ?? []).map((day) => ({
    key: newKey(),
    label: day.label,
    exercises: day.exercises.map((e, index) => ({
      key: newKey(),
      exerciseId: e.exerciseId,
      name: e.name,
      primaryMuscle: e.primaryMuscle,
      trackingType: e.trackingType ?? 'reps',
      sets: e.sets,
      repsMin: e.repsMin,
      repsMax: e.repsMax,
      rirMin: e.rirMin,
      rirMax: e.rirMax,
      restSeconds: e.restSeconds,
      linkNext: e.supersetKey !== null && day.exercises[index + 1]?.supersetKey === e.supersetKey,
      equipment: e.equipment ?? null,
    })),
  }));
}

/** Linked neighbours share a superset key; the first of a pair has no rest of its own. */
export function toPayload(days: readonly EditDay[]): PlanPayloadDay[] {
  return days.map((day) => {
    let run = 0;
    return {
      label: day.label.trim(),
      exercises: day.exercises.map((e, index) => {
        const linkedToNext = e.linkNext && index < day.exercises.length - 1;
        const linkedToPrevious = index > 0 && day.exercises[index - 1]!.linkNext;
        if (linkedToNext && !linkedToPrevious) run += 1;
        return {
          exercise_id: e.exerciseId,
          sets: e.sets,
          reps_min: e.repsMin,
          reps_max: e.repsMax,
          rir_min: e.rirMin,
          rir_max: e.rirMax,
          rest_seconds: linkedToNext ? 0 : e.restSeconds,
          superset_key: linkedToNext || linkedToPrevious ? `superset-${run}` : null,
          equipment_id: e.equipment?.id ?? null,
        };
      }),
    };
  });
}

/** Why the plan cannot be saved, in the user's words; null when it can. */
export function planProblem(days: readonly EditDay[]): string | null {
  if (days.length === 0) return 'Plán potřebuje aspoň jeden den.';
  const labels = days.map((d) => d.label.trim().toLowerCase());
  const emptyDay = days.find((d) => d.exercises.length === 0);
  if (labels.some((l) => l === '')) return 'Každý den potřebuje název.';
  if (new Set(labels).size !== labels.length) return 'Dva dny se jmenují stejně. Podle názvu se střídají, musí se lišit.';
  if (labels.some(isFreeLabel)) return `Název ${FREE_LABEL} je vyhrazený pro trénink mimo plán. Zvol jiný.`;
  if (emptyDay) return `Den ${emptyDay.label.trim()} nemá žádný cvik.`;
  return null;
}

const mapDay = (days: readonly EditDay[], dayKey: string, fn: (day: EditDay) => EditDay): EditDay[] =>
  days.map((d) => (d.key === dayKey ? fn(d) : d));

function swap<T>(items: readonly T[], index: number, direction: -1 | 1): T[] {
  const to = index + direction;
  if (index < 0 || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** The next free letter (A, B, C…), then "Den 27" and so on. */
function freeLabel(days: readonly EditDay[]): string {
  const taken = new Set(days.map((d) => d.label.trim().toLowerCase()));
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!taken.has(letter.toLowerCase())) return letter;
  let n = days.length + 1;
  while (taken.has(`den ${n}`)) n += 1;
  return `Den ${n}`;
}

export function addDay(days: readonly EditDay[], key: string): EditDay[] {
  return days.length >= MAX_DAYS ? [...days] : [...days, { key, label: freeLabel(days), exercises: [] }];
}

export const removeDay = (days: readonly EditDay[], dayKey: string): EditDay[] => days.filter((d) => d.key !== dayKey);

export const renameDay = (days: readonly EditDay[], dayKey: string, label: string): EditDay[] =>
  mapDay(days, dayKey, (d) => ({ ...d, label: label.slice(0, 40) }));

export const moveDay = (days: readonly EditDay[], dayKey: string, direction: -1 | 1): EditDay[] =>
  swap(days, days.findIndex((d) => d.key === dayKey), direction);

export function addExercise(
  days: readonly EditDay[],
  dayKey: string,
  exercise: { id: string; name: string; primaryMuscle: string; trackingType?: TrackingType },
  key: string,
): EditDay[] {
  return mapDay(days, dayKey, (d) =>
    d.exercises.length >= MAX_EXERCISES
      ? d
      : {
          ...d,
          exercises: [
            ...d.exercises,
            {
              key,
              exerciseId: exercise.id,
              name: exercise.name,
              primaryMuscle: exercise.primaryMuscle,
              trackingType: exercise.trackingType ?? 'reps',
              sets: 3,
              // A hold of half a minute to a minute, or the usual 8 to 12 repetitions.
              repsMin: exercise.trackingType === 'duration' ? 30 : 8,
              repsMax: exercise.trackingType === 'duration' ? 60 : 12,
              rirMin: 1,
              rirMax: 2,
              restSeconds: DEFAULT_REST,
              linkNext: false,
              equipment: null,
            },
          ],
        },
  );
}

export const removeExercise = (days: readonly EditDay[], dayKey: string, exerciseKey: string): EditDay[] =>
  mapDay(days, dayKey, (d) => ({ ...d, exercises: d.exercises.filter((e) => e.key !== exerciseKey) }));

export const moveExercise = (days: readonly EditDay[], dayKey: string, exerciseKey: string, direction: -1 | 1): EditDay[] =>
  mapDay(days, dayKey, (d) => ({ ...d, exercises: swap(d.exercises, d.exercises.findIndex((e) => e.key === exerciseKey), direction) }));

/** The machine the exercise starts on; null goes back to what the app works out by itself. */
export const setExerciseEquipment = (days: readonly EditDay[], dayKey: string, exerciseKey: string, equipment: { id: string; name: string } | null): EditDay[] =>
  mapDay(days, dayKey, (d) => ({ ...d, exercises: d.exercises.map((e) => (e.key === exerciseKey ? { ...e, equipment } : e)) }));

type Numbers = Pick<EditExercise, 'sets' | 'repsMin' | 'repsMax' | 'rirMin' | 'rirMax' | 'restSeconds'>;

/**
 * Changes the prescription and keeps it sane: values stay in the ranges the database accepts, and
 * moving one end of a range past the other drags the other along instead of refusing.
 */
export function patchExercise(days: readonly EditDay[], dayKey: string, exerciseKey: string, patch: Partial<Numbers>): EditDay[] {
  return mapDay(days, dayKey, (d) => ({
    ...d,
    exercises: d.exercises.map((e) => {
      if (e.key !== exerciseKey) return e;
      const next = { ...e, ...patch };
      next.sets = clamp(next.sets, 1, 20);
      // Seconds for a hold go further than repetitions do.
      const [low, high] = e.trackingType === 'duration' ? [5, 900] : [1, 100];
      next.repsMin = clamp(next.repsMin, low, high);
      next.repsMax = clamp(next.repsMax, low, high);
      if (next.repsMin > next.repsMax) {
        if (patch.repsMin !== undefined) next.repsMax = next.repsMin;
        else next.repsMin = next.repsMax;
      }
      next.rirMin = clamp(next.rirMin, 0, 10);
      next.rirMax = clamp(next.rirMax, 0, 10);
      if (next.rirMin > next.rirMax) {
        if (patch.rirMin !== undefined) next.rirMax = next.rirMin;
        else next.rirMin = next.rirMax;
      }
      next.restSeconds = clamp(next.restSeconds, 0, 900);
      return next;
    }),
  }));
}

/** Links or unlinks an exercise with the one below. Unlinking gives it a rest of its own again. */
export function toggleLink(days: readonly EditDay[], dayKey: string, exerciseKey: string): EditDay[] {
  return mapDay(days, dayKey, (d) => ({
    ...d,
    exercises: d.exercises.map((e) => {
      if (e.key !== exerciseKey) return e;
      const linkNext = !e.linkNext;
      return { ...e, linkNext, restSeconds: !linkNext && e.restSeconds === 0 ? DEFAULT_REST : e.restSeconds };
    }),
  }));
}
