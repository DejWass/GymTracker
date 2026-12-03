import { formatNumber } from '../../lib/numbers';
import type { FeedSet } from './repository';

export interface Highlight {
  exerciseName: string;
  weightKg: number | null;
  reps: number | null;
  /** Seconds held, when the best set was a timed one. */
  durationSeconds: number | null;
  sets: number;
}

/** What breaks a tie on weight: seconds for a hold, repetitions otherwise. */
const amount = (s: { reps: number | null; durationSeconds?: number | null }) => s.durationSeconds ?? s.reps ?? 0;

/**
 * Per exercise, in workout order: number of completed working sets and the heaviest one; at the
 * same weight the one with more repetitions, or the longer hold.
 */
export function sessionHighlights(sets: readonly FeedSet[]): Highlight[] {
  const byExercise = new Map<number, Highlight>();
  for (const set of [...sets].sort((a, b) => a.exercisePosition - b.exercisePosition)) {
    if (!set.completed || set.warmup) continue;
    const current = byExercise.get(set.exercisePosition);
    if (!current) {
      byExercise.set(set.exercisePosition, { exerciseName: set.exerciseName, weightKg: set.weightKg, reps: set.reps, durationSeconds: set.durationSeconds ?? null, sets: 1 });
      continue;
    }
    current.sets += 1;
    const [cw, sw] = [current.weightKg ?? -Infinity, set.weightKg ?? -Infinity];
    if (sw > cw || (sw === cw && amount(set) > amount(current))) {
      current.weightKg = set.weightKg;
      current.reps = set.reps;
      current.durationSeconds = set.durationSeconds ?? null;
    }
  }
  return [...byExercise.values()];
}

/** "105 × 7" for repetitions; "45 s" for a hold, "10 kg × 30 s" when it carried a load. */
export function formatBest(h: Pick<Highlight, 'weightKg' | 'reps' | 'durationSeconds'>): string {
  if (h.durationSeconds !== null) return h.weightKg ? `${formatNumber(h.weightKg)} kg × ${h.durationSeconds} s` : `${h.durationSeconds} s`;
  return `${h.weightKg === null ? '–' : formatNumber(h.weightKg)} × ${h.reps ?? '–'}`;
}
