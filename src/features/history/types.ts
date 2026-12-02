import type { TrackingType, WeightConvention } from '../plans/types';

export type TargetSnapshot = Record<string, string | number | boolean | null>;

export interface HistorySet {
  id: string;
  exerciseId: string;
  exerciseName: string;
  weightConvention: WeightConvention;
  primaryMuscle: string;
  exercisePosition: number;
  setNumber: number;
  weightKg: number | null;
  reps: number | null;
  /** How this set was measured when it was logged, and the seconds held when it was timed. */
  trackingType: TrackingType;
  durationSeconds: number | null;
  rir: number | null;
  rirUnknown: boolean;
  equipment: string | null;
  /** Entry in the shared machine list; null for no machine or one that was deleted since. */
  equipmentId: string | null;
  dropSet: boolean;
  completed: boolean;
  warmup: boolean;
  target: TargetSnapshot;
}

export interface HistorySession {
  id: string;
  dayLabel: string;
  startedAt: string;
  completedAt: string;
  bodyweightKg: number | null;
  /** Server revision this copy is based on (0 = never on the server). */
  revision: number;
  /** True while a save of this session is still waiting in the queue. */
  pending: boolean;
  sets: HistorySet[];
}
