import type { HistorySession, HistorySet } from '../history/types';
import type { WeightConvention } from '../plans/types';
import { isWorkingSet, movedLoad, seriesKey } from './stats';

/**
 * Strength behind a set, as an estimated one-rep maximum (Epley). For following a trend the estimate
 * covers every set, not only the 1–10 repetitions of the estimate shown elsewhere: less exact as an
 * absolute number, but a set never drops out of the trend for having gained repetitions. Those above
 * 20, the top of the usual prescription, add nothing more.
 */
export const STRENGTH_MAX_REPS = 20;
export function strength(loadKg: number | null, reps: number | null): number | null {
  if (loadKg === null || reps === null || !(loadKg > 0) || !Number.isInteger(reps) || reps < 1) return null;
  return reps === 1 ? loadKg : loadKg * (1 + Math.min(reps, STRENGTH_MAX_REPS) / 30);
}

export interface SeriesSession {
  sessionId: string;
  completedAt: string;
  /** Completed working sets, in the order done. */
  sets: HistorySet[];
  /** Completed drop sets, in the order done. They add to the volume and to nothing else. */
  drops: HistorySet[];
  /** Best strength estimate among the sets. */
  strength: number | null;
  /** Heaviest logged weight; with assistance the lightest, which is the better one. */
  weightKg: number | null;
  /** Load times repetitions over all sets, drop sets included. */
  volumeKg: number | null;
  /** The part of the volume done in drop sets; null without any. */
  dropVolumeKg: number | null;
  /** Longest hold. */
  durationSeconds: number | null;
}

export interface Series {
  key: string;
  exerciseId: string;
  name: string;
  primaryMuscle: string;
  weightConvention: WeightConvention;
  equipmentId: string | null;
  equipment: string | null;
  timed: boolean;
  /** Oldest first. */
  sessions: SeriesSession[];
}

const best = (values: Array<number | null>, pick: (...v: number[]) => number): number | null => {
  const known = values.filter((v): v is number => v !== null);
  return known.length === 0 ? null : pick(...known);
};

const isDrop = (set: HistorySet) => set.completed && !set.warmup && set.dropSet === true;
const inOrder = (a: HistorySet, b: HistorySet) => a.exercisePosition - b.exercisePosition || a.setNumber - b.setNumber;

/** Load times repetitions, summed; null when no set has both. */
function volumeOf(sets: readonly HistorySet[], bodyweightKg: number | null): number | null {
  const known = sets.flatMap((s) => {
    const load = s.trackingType === 'duration' ? null : movedLoad(s.weightConvention, s.weightKg, bodyweightKg);
    return load === null || s.reps === null ? [] : [load * s.reps];
  });
  return known.length === 0 ? null : known.reduce((sum, v) => sum + v, 0);
}

/** Working sets, each with the drop sets that followed it. */
export function setsWithDrops(session: Pick<SeriesSession, 'sets' | 'drops'>): Array<{ set: HistorySet; drops: HistorySet[] }> {
  const blocks = session.sets.map((set) => ({ set, drops: [] as HistorySet[] }));
  for (const drop of session.drops) {
    // A drop set always follows a working set; should that one be on another machine, the first here takes it.
    const owner = blocks.findLast((b) => inOrder(b.set, drop) < 0) ?? blocks[0];
    owner?.drops.push(drop);
  }
  return blocks;
}

/** Every exercise-on-a-machine series with what was done in each workout. */
export function buildSeries(sessions: readonly HistorySession[]): Series[] {
  const all = new Map<string, Series>();
  const oldestFirst = [...sessions].sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
  for (const session of oldestFirst) {
    const groups = new Map<string, HistorySet[]>();
    for (const set of session.sets.filter(isWorkingSet)) {
      const key = seriesKey(set);
      groups.set(key, [...(groups.get(key) ?? []), set]);
    }
    for (const [key, unsorted] of groups) {
      const sets = [...unsorted].sort(inOrder);
      const drops = session.sets.filter((s) => isDrop(s) && seriesKey(s) === key).sort(inOrder);
      const last = sets[sets.length - 1]!;
      const timed = last.trackingType === 'duration';
      const assisted = last.weightConvention === 'assisted_load';
      const loads = sets.map((s) => movedLoad(s.weightConvention, s.weightKg, session.bodyweightKg));
      const entry: SeriesSession = {
        sessionId: session.id,
        completedAt: session.completedAt,
        sets,
        drops,
        strength: timed ? null : best(sets.map((s, i) => strength(loads[i] ?? null, s.reps)), Math.max),
        weightKg: best(sets.map((s) => s.weightKg), assisted ? Math.min : Math.max),
        volumeKg: volumeOf([...sets, ...drops], session.bodyweightKg),
        dropVolumeKg: volumeOf(drops, session.bodyweightKg),
        durationSeconds: timed ? best(sets.map((s) => s.durationSeconds ?? null), Math.max) : null,
      };
      const series = all.get(key);
      if (series) {
        series.sessions.push(entry);
        series.name = last.exerciseName;
        series.equipment = last.equipment;
      } else {
        all.set(key, {
          key,
          exerciseId: last.exerciseId,
          name: last.exerciseName,
          primaryMuscle: last.primaryMuscle,
          weightConvention: last.weightConvention,
          equipmentId: last.equipmentId ?? null,
          equipment: last.equipment,
          timed,
          sessions: [entry],
        });
      }
    }
  }
  return [...all.values()];
}

export type Measure = 'strength' | 'weight' | 'volume' | 'duration';

const valueOf = (session: SeriesSession, measure: Measure): number | null =>
  measure === 'strength' ? session.strength : measure === 'weight' ? session.weightKg : measure === 'volume' ? session.volumeKg : session.durationSeconds;

export interface Point {
  /** Milliseconds since the epoch. */
  t: number;
  sessionId: string;
  value: number;
}

export function pointsOf(series: Series, measure: Measure): Point[] {
  return series.sessions.flatMap((s) => {
    const value = valueOf(s, measure);
    return value === null ? [] : [{ t: Date.parse(s.completedAt), sessionId: s.sessionId, value }];
  });
}

/** Measures that have at least one value in the series, the most telling first. */
export function measuresOf(series: Series): Measure[] {
  const order: Measure[] = series.timed ? ['duration', 'weight'] : series.weightConvention === 'assisted_load' ? ['weight'] : ['strength', 'weight', 'volume'];
  return order.filter((m) =>
    series.sessions.some((s) => {
      const value = valueOf(s, m);
      // Zero volume or a hold without load is no line worth drawing; zero assistance is a real value.
      return value !== null && (value !== 0 || (m === 'weight' && !series.timed));
    }),
  );
}

/** With assistance, less logged weight is progress. */
export const lowerIsBetter = (series: Series, measure: Measure) => series.weightConvention === 'assisted_load' && measure === 'weight';

export interface Change {
  first: Point;
  last: Point;
  diff: number;
  /** Relative change; null when the starting value is zero. */
  pct: number | null;
}

/** First against last value at or after `from` (null: since the beginning). Needs two workouts. */
export function change(points: readonly Point[], from: number | null): Change | null {
  const inside = from === null ? points : points.filter((p) => p.t >= from);
  if (inside.length < 2) return null;
  const first = inside[0]!;
  const last = inside[inside.length - 1]!;
  return { first, last, diff: last.value - first.value, pct: first.value > 0 ? last.value / first.value - 1 : null };
}

export function record(points: readonly Point[], lower = false): Point | null {
  // The earliest workout that reached the value holds the record.
  return points.reduce<Point | null>((top, p) => (top === null || (lower ? p.value < top.value : p.value > top.value) ? p : top), null);
}

export interface SeriesChange {
  series: Series;
  pct: number;
  points: Point[];
}

export interface MuscleImprovement {
  muscle: string;
  /** Mean of the relative changes of the muscle's series. */
  pct: number;
  changes: SeriesChange[];
  line: Array<{ t: number; pct: number }>;
}

export interface Improvement {
  /** Mean over every counted series, not over muscles. */
  overall: number | null;
  counted: number;
  /** Series seen in the period that have one workout only, so nothing to compare yet. */
  waiting: number;
  muscles: MuscleImprovement[];
  line: Array<{ t: number; pct: number }>;
}

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/**
 * Average change over time: at each workout, the mean over the series already started of where each
 * stands against its own first value (a series keeps its last value until its next workout). The
 * last point equals the mean of the series' changes.
 */
export function indexLine(changes: readonly SeriesChange[]): Array<{ t: number; pct: number }> {
  const times = [...new Set(changes.flatMap((c) => c.points.map((p) => p.t)))].sort((a, b) => a - b);
  return times.map((t) => ({
    t,
    pct: mean(
      changes.flatMap((c) => {
        const reached = c.points.filter((p) => p.t <= t);
        return reached.length === 0 ? [] : [reached[reached.length - 1]!.value / c.points[0]!.value - 1];
      }),
    ),
  }));
}

/**
 * Kilograms on different machines cannot be averaged, relative changes can. Each series is compared
 * with itself (strength estimate, first against last workout in the period) and counts for the
 * exercise's primary muscle. Holds and assisted exercises have no strength estimate and stay out.
 */
export function muscleImprovement(all: readonly Series[], from: number | null): Improvement {
  const changes: SeriesChange[] = [];
  let waiting = 0;
  for (const series of all) {
    const points = pointsOf(series, 'strength').filter((p) => from === null || p.t >= from);
    const result = change(points, null);
    if (result?.pct != null) changes.push({ series, pct: result.pct, points });
    else if (points.length === 1) waiting += 1;
  }
  const byMuscle = new Map<string, SeriesChange[]>();
  for (const c of changes) byMuscle.set(c.series.primaryMuscle, [...(byMuscle.get(c.series.primaryMuscle) ?? []), c]);
  return {
    overall: changes.length === 0 ? null : mean(changes.map((c) => c.pct)),
    counted: changes.length,
    waiting,
    line: indexLine(changes),
    muscles: [...byMuscle.entries()]
      .map(([muscle, list]) => ({
        muscle,
        pct: mean(list.map((c) => c.pct)),
        changes: [...list].sort((a, b) => b.pct - a.pct || a.series.name.localeCompare(b.series.name, 'cs')),
        line: indexLine(list),
      }))
      .sort((a, b) => b.pct - a.pct || a.muscle.localeCompare(b.muscle)),
  };
}

export type Period = '4w' | '3m' | 'all';
const DAY = 24 * 60 * 60 * 1000;
export const periodStart = (period: Period, now: Date): number | null =>
  period === 'all' ? null : now.getTime() - (period === '4w' ? 28 : 91) * DAY;

/** Address of the screen with one series. */
export const seriesPath = (key: string) => `/progres/rada/${encodeURIComponent(key)}`;
