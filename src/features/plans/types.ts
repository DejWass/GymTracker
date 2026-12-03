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
  /** Machine chosen in the plan: the exercise starts on it whatever was used last time. */
  equipment?: { id: string; name: string } | null;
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

/** All plans of a member, oldest first, and which of them is the active one. */
export interface PlanSet {
  plans: Plan[];
  activeId: string | null;
  /** When the member switched to the active plan; null when they never switched. The rotation of days counts from here. */
  activatedAt: string | null;
}

export interface SessionSummary {
  id: string;
  dayLabel: string;
  startedAt: string;
  completedAt: string | null;
}

/** UI talks to this, never to Supabase or IndexedDB directly. */
export interface PlanRepository {
  /** The active plan. */
  getPlan(userId: string): Promise<Plan | null>;
  getPlans(userId: string): Promise<PlanSet>;
  getLastCompletedSession(userId: string): Promise<SessionSummary | null>;
}
