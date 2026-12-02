import type { FeedSet } from './repository';

export interface Highlight {
  exerciseName: string;
  weightKg: number | null;
  reps: number | null;
  sets: number;
}

/** Per exercise, in workout order: number of completed working sets and the heaviest one (then most reps). */
export function sessionHighlights(sets: readonly FeedSet[]): Highlight[] {
  const byExercise = new Map<number, Highlight>();
  for (const set of [...sets].sort((a, b) => a.exercisePosition - b.exercisePosition)) {
    if (!set.completed || set.warmup) continue;
    const current = byExercise.get(set.exercisePosition);
    if (!current) {
      byExercise.set(set.exercisePosition, { exerciseName: set.exerciseName, weightKg: set.weightKg, reps: set.reps, sets: 1 });
      continue;
    }
    current.sets += 1;
    const [cw, sw] = [current.weightKg ?? -Infinity, set.weightKg ?? -Infinity];
    if (sw > cw || (sw === cw && (set.reps ?? 0) > (current.reps ?? 0))) {
      current.weightKg = set.weightKg;
      current.reps = set.reps;
    }
  }
  return [...byExercise.values()];
}
