/**
 * How the logged weight is to be read. `added_load` is extra load on top of bodyweight (negative
 * for assistance logged the old way); `assisted_load` is assistance in kg, never negative, where
 * less means harder.
 */
export type WeightConvention = 'per_hand' | 'total' | 'machine' | 'added_load' | 'assisted_load';

/** What a set of the exercise is measured by: repetitions, or seconds held. */
export type TrackingType = 'reps' | 'duration';

export interface PlanExercise {
  id: string;
  exerciseId: string;
  name: string;
  primaryMuscle: string;
  weightConvention: WeightConvention;
  /** Missing means repetitions. For a timed exercise `repsMin`/`repsMax` are the target in seconds. */
  trackingType?: TrackingType;
  position: number;
  sets: number;
  repsMin: number;
  repsMax: number;
  rirMin: number;
  rirMax: number;
  restSeconds: number;
  supersetKey: string | null;
}

export interface PlanDay {
  id: string;
  label: string;
  position: number;
  exercises: PlanExercise[];
}

export interface Plan {
  id: string;
  name: string;
  days: PlanDay[];
}

export interface SessionSummary {
  id: string;
  dayLabel: string;
  startedAt: string;
  completedAt: string | null;
}

/** UI talks to this, never to Supabase or IndexedDB directly. */
export interface PlanRepository {
  getPlan(userId: string): Promise<Plan | null>;
  getLastCompletedSession(userId: string): Promise<SessionSummary | null>;
}
