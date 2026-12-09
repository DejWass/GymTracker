import type { HistorySession, HistorySet } from '../history/types';
import type { WeightConvention } from '../plans/types';

// All statistics use completed working sets only: warm-ups and unfinished or skipped sets never count.
const counts = (set: HistorySet) => set.completed && !set.warmup && set.dropSet !== true;
export const isWorkingSet = counts;

/**
 * One comparable line of numbers: an exercise under one weight convention on one machine (or without
 * one). Loads from another convention or another machine never share a series.
 */
export const seriesKey = (set: Pick<HistorySet, 'exerciseId' | 'weightConvention' | 'equipmentId'>) => {
  const base = `${set.exerciseId}|${set.weightConvention}`;
  return set.equipmentId ? `${base}|${set.equipmentId}` : base;
};

/** Epley estimate. Only meaningful for 1–10 reps; outside that range there is no estimate. */
export function epley(loadKg: number, reps: number): number | null {
  if (!(loadKg > 0) || !Number.isInteger(reps) || reps < 1 || reps > 10) return null;
  return reps === 1 ? loadKg : loadKg * (1 + reps / 30);
}

/**
 * The load actually moved. For pull-ups the logged value is added load (negative = assistance),
 * so the bodyweight is needed; without it there is no honest estimate.
 */
export function movedLoad(convention: WeightConvention, weightKg: number | null, bodyweightKg: number | null): number | null {
  if (weightKg === null) return null;
  // Assistance takes load off by an amount no simple model captures: no estimate rather than a wrong one.
  if (convention === 'assisted_load') return null;
  if (convention !== 'added_load') return weightKg;
  return bodyweightKg === null ? null : bodyweightKg + weightKg;
}

export interface TrendPoint {
  sessionId: string;
  completedAt: string;
  /** Logged weight of the top set, in the exercise's own convention. */
  weightKg: number | null;
  reps: number | null;
  /** Seconds held when the set was timed; `reps` is null then. */
  durationSeconds: number | null;
  e1rm: number | null;
}

export interface ExerciseStats {
  /** Same exercise under another weight convention is a different series: loads are not comparable. */
  key: string;
  exerciseId: string;
  name: string;
  primaryMuscle: string;
  weightConvention: WeightConvention;
  /** Loads on different machines are not comparable either, so each machine is its own series. Null: no machine. */
  equipmentId: string | null;
  equipment: string | null;
  /** Sets are holds measured in seconds. */
  timed: boolean;
  /** Oldest first. */
  trend: TrendPoint[];
  best: TrendPoint;
}

/**
 * The estimate decides only when both sets have one. Otherwise heavier wins, then more reps:
 * a 12-rep set has no estimate, but it still beats 10 reps with the same weight.
 */
const better = (a: TrendPoint, b: TrendPoint, lessIsBetter = false): TrendPoint => {
  if (a.e1rm !== null && b.e1rm !== null) return b.e1rm > a.e1rm ? b : a;
  // With assistance the lighter set is the better one.
  const missing = lessIsBetter ? Infinity : -Infinity;
  const [aw, bw] = [a.weightKg ?? missing, b.weightKg ?? missing];
  if (aw !== bw) return (lessIsBetter ? bw < aw : bw > aw) ? b : a;
  // Same load: more repetitions, or a longer hold, is the better set.
  return (b.durationSeconds ?? b.reps ?? 0) > (a.durationSeconds ?? a.reps ?? 0) ? b : a;
};

export function exerciseStats(sessions: readonly HistorySession[]): ExerciseStats[] {
  const stats = new Map<string, ExerciseStats>();
  const oldestFirst = [...sessions].sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));

  for (const session of oldestFirst) {
    const tops = new Map<string, { set: HistorySet; point: TrendPoint }>();
    for (const set of session.sets.filter(counts)) {
      const key = seriesKey(set);
      const load = movedLoad(set.weightConvention, set.weightKg, session.bodyweightKg);
      const point: TrendPoint = {
        sessionId: session.id,
        completedAt: session.completedAt,
        weightKg: set.weightKg,
        reps: set.reps,
        durationSeconds: set.durationSeconds ?? null,
        // A hold says nothing about a one-rep maximum.
        e1rm: load !== null && set.reps !== null && set.trackingType !== 'duration' ? epley(load, set.reps) : null,
      };
      const current = tops.get(key);
      tops.set(key, { set, point: current ? better(current.point, point, set.weightConvention === 'assisted_load') : point });
    }
    for (const [key, { set, point }] of tops) {
      const entry = stats.get(key);
      if (entry) {
        entry.trend.push(point);
        entry.best = better(entry.best, point, set.weightConvention === 'assisted_load');
        entry.name = set.exerciseName;
        entry.equipment = set.equipment;
      } else {
        stats.set(key, {
          key,
          exerciseId: set.exerciseId,
          name: set.exerciseName,
          primaryMuscle: set.primaryMuscle,
          weightConvention: set.weightConvention,
          equipmentId: set.equipmentId ?? null,
          equipment: set.equipment,
          timed: set.trackingType === 'duration',
          trend: [point],
          best: point,
        });
      }
    }
  }
  return [...stats.values()].sort(
    (a, b) => a.name.localeCompare(b.name, 'cs') || (a.equipment ?? '').localeCompare(b.equipment ?? '', 'cs'),
  );
}

/** Monday 00:00 local time of the week containing `date`. */
export function startOfWeek(date: Date): Date {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

export interface WeeklyVolume {
  /** Week starts, oldest first; the last one is the current week. */
  weeks: Date[];
  /** `sets`: direct sets per week. `indirect`: sets of exercises that work the muscle as a secondary one. */
  rows: Array<{ muscle: string; sets: number[]; indirect: number[] }>;
}

/** What a set is worth for a muscle the exercise works only as a secondary one. */
export const INDIRECT_SET_VALUE = 0.5;

/** Direct sets plus the indirect ones at their reduced value. */
export const weeklyTotal = (row: { sets: number[]; indirect: number[] }, week: number) =>
  (row.sets[week] ?? 0) + (row.indirect[week] ?? 0) * INDIRECT_SET_VALUE;

/**
 * A set counts in full for its exercise's primary muscle (as logged with the set). `secondary` maps
 * an exercise id to the muscles it also works, from the catalog as it is now: those are counted
 * separately as indirect sets. Without it the volume is direct only.
 */
export function weeklySetsByMuscle(
  sessions: readonly HistorySession[],
  now: Date,
  weekCount = 4,
  secondary: ReadonlyMap<string, readonly string[]> = new Map(),
): WeeklyVolume {
  const current = startOfWeek(now);
  const weeks = Array.from({ length: weekCount }, (_, i) => {
    const week = new Date(current);
    week.setDate(week.getDate() - 7 * (weekCount - 1 - i));
    return week;
  });
  const rows = new Map<string, { sets: number[]; indirect: number[] }>();
  const rowOf = (muscle: string) => {
    let row = rows.get(muscle);
    if (!row) rows.set(muscle, (row = { sets: Array<number>(weekCount).fill(0), indirect: Array<number>(weekCount).fill(0) }));
    return row;
  };
  for (const session of sessions) {
    const index = weeks.findIndex((week) => startOfWeek(new Date(session.completedAt)).getTime() === week.getTime());
    if (index === -1) continue;
    for (const set of session.sets.filter(counts)) {
      rowOf(set.primaryMuscle).sets[index]! += 1;
      for (const muscle of new Set(secondary.get(set.exerciseId) ?? [])) {
        // The primary muscle already has the whole set, whatever the catalog says now.
        if (muscle !== set.primaryMuscle) rowOf(muscle).indirect[index]! += 1;
      }
    }
  }
  const last = weekCount - 1;
  return {
    weeks,
    rows: [...rows.entries()]
      .map(([muscle, row]) => ({ muscle, ...row }))
      .sort((a, b) => weeklyTotal(b, last) - weeklyTotal(a, last) || a.muscle.localeCompare(b.muscle)),
  };
}

// --- Last time -------------------------------------------------------------

/**
 * What was done the last time this exercise was performed on this machine (null: without one).
 * Empty when the machine is new for the exercise: numbers from another machine are not a baseline.
 */
export function lastOnEquipment(
  sessions: readonly HistorySession[],
  exercise: { exerciseId: string; weightConvention: WeightConvention },
  equipmentId: string | null,
): { previous: Array<Pick<HistorySet, 'weightKg' | 'reps' | 'durationSeconds' | 'rir' | 'rirUnknown' | 'equipment' | 'equipmentId'>> } {
  const newestFirst = [...sessions].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  for (const session of newestFirst) {
    const sets = session.sets.filter(
      (s) => s.exerciseId === exercise.exerciseId && s.weightConvention === exercise.weightConvention && (s.equipmentId ?? null) === equipmentId,
    );
    const done = sets.filter(counts).sort((a, b) => a.setNumber - b.setNumber);
    if (done.length === 0) continue;
    return {
      previous: done.map((s) => ({ weightKg: s.weightKg, reps: s.reps, durationSeconds: s.durationSeconds ?? null, rir: s.rir, rirUnknown: s.rirUnknown, equipment: s.equipment, equipmentId: s.equipmentId })),
    };
  }
  return { previous: [] };
}

/**
 * Like `lastOnEquipment`, except that the machine the exercise starts on by default takes over the
 * numbers logged without a machine until it has some of its own: before machines were filled in
 * automatically, that is how the same work was written down.
 */
export function baselineOn(
  sessions: readonly HistorySession[],
  exercise: { exerciseId: string; weightConvention: WeightConvention },
  equipmentId: string | null,
  defaultEquipmentId: string | null,
): ReturnType<typeof lastOnEquipment> {
  const own = lastOnEquipment(sessions, exercise, equipmentId);
  if (own.previous.length > 0 || equipmentId === null || equipmentId !== defaultEquipmentId) return own;
  return lastOnEquipment(sessions, exercise, null);
}

/**
 * Completed working sets from the most recent session containing each exercise, keyed by
 * `exerciseId|weightConvention` (another convention is a different, non-comparable series).
 */
export function lastSetsByExercise(sessions: readonly HistorySession[]) {
  const newestFirst = [...sessions].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  const result = new Map<string, Array<{ weightKg: number | null; reps: number | null; durationSeconds: number | null; rir: number | null }>>();
  for (const session of newestFirst) {
    const inSession = new Map<string, HistorySet[]>();
    for (const set of session.sets.filter(counts)) {
      const key = `${set.exerciseId}|${set.weightConvention}`;
      inSession.set(key, [...(inSession.get(key) ?? []), set]);
    }
    for (const [key, sets] of inSession) {
      if (result.has(key)) continue;
      result.set(
        key,
        sets.sort((a, b) => a.setNumber - b.setNumber).map((s) => ({ weightKg: s.weightKg, reps: s.reps, durationSeconds: s.durationSeconds ?? null, rir: s.rir })),
      );
    }
  }
  return result;
}
