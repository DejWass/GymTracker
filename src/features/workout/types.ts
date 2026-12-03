import type { TrackingType, WeightConvention } from '../plans/types';
import type { Suggestion } from '../progress/stats';

export interface SetTarget {
  sets: number;
  repsMin: number;
  repsMax: number;
  rirMin: number;
  rirMax: number;
  restSeconds: number;
}

/** A completed working set from the last finished session with the same exercise. */
export interface PreviousSet {
  weightKg: number | null;
  reps: number | null;
  rir: number | null;
  rirUnknown?: boolean;
  /** Seconds held, for a timed set; `reps` is null then. */
  durationSeconds?: number | null;
  /** Machine the exercise was done on last time: its name on the day and its entry in the shared list. */
  equipment?: string | null;
  equipmentId?: string | null;
}

export interface DraftSet {
  id: string;
  /** Always the absolute value; `DraftExercise.assisted` decides the sign. */
  weightKg: number | null;
  reps: number | null;
  /** Seconds held, for a timed exercise; `reps` stays null then. */
  durationSeconds?: number | null;
  rir: number | null;
  /** The lifter cannot tell how many reps were left; `rir` stays null. */
  rirUnknown?: boolean;
  /** Continues the set above it with less weight and no rest; not a working set. */
  dropSet?: boolean;
  completed: boolean;
  warmup: boolean;
}

export interface DraftExercise {
  key: string;
  exerciseId: string;
  name: string;
  primaryMuscle: string;
  weightConvention: WeightConvention;
  /** Missing means repetitions. Timed: sets are logged in seconds and the target range is in seconds. */
  trackingType?: TrackingType;
  target: SetTarget;
  supersetKey: string | null;
  skipped: boolean;
  /** Only for added_load: the weight is assistance, stored as a negative load. */
  assisted: boolean;
  /** Exercise id from the plan when this one is a substitution. */
  substitutedFrom: string | null;
  /** Machine used today; starts as the one from last time, else the one linked to the exercise. Previous values and the hint belong to it. */
  equipment?: string | null;
  equipmentId?: string | null;
  /** The lifter switched away from a machine (or from none) that had numbers for this exercise. */
  switchedFromHistory?: boolean;
  /** Ended by the lifter: the card is folded and open sets were dropped. */
  closed?: boolean;
  previous: PreviousSet[];
  /** Hint from the last session; never changes logged values by itself. */
  suggestion: Suggestion | null;
  sets: DraftSet[];
}

export interface RestTimer {
  /** Absolute epoch milliseconds, so the timer survives reloads and backgrounding. */
  endsAt: number;
  seconds: number;
}

export interface DraftSession {
  id: string;
  userId: string;
  dayLabel: string;
  startedAt: string;
  /** Optional; needed to estimate pull-up strength. */
  bodyweightKg: number | null;
  exercises: DraftExercise[];
  timer: RestTimer | null;
}

export interface CatalogExercise {
  id: string;
  name: string;
  primaryMuscle: string;
  weightConvention: WeightConvention;
  trackingType?: TrackingType;
  /** Muscles the exercise also works; each gets half a set in the weekly volume. */
  secondaryMuscles?: string[];
  /** Member who added it; null or missing for a built-in exercise. */
  createdBy?: string | null;
}

export interface SessionSetPayload {
  id: string;
  exercise_id: string;
  exercise_name: string;
  weight_convention: WeightConvention;
  primary_muscle: string;
  exercise_position: number;
  set_number: number;
  weight_kg: number | null;
  reps: number | null;
  rir: number | null;
  rir_unknown?: boolean;
  equipment?: string | null;
  equipment_id?: string | null;
  tracking_type?: TrackingType;
  duration_seconds?: number | null;
  drop_set?: boolean;
  completed: boolean;
  warmup: boolean;
  target_snapshot: Record<string, string | number | boolean | null>;
}

export interface SessionPayload {
  id: string;
  mutation_id: string;
  day_label: string;
  started_at: string;
  completed_at: string | null;
  bodyweight_kg: number | null;
  sets: SessionSetPayload[];
}
