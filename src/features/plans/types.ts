export type WeightConvention = 'per_hand' | 'total' | 'machine' | 'added_load';

export interface PlanExercise {
  id: string;
  exerciseId: string;
  name: string;
  primaryMuscle: string;
  weightConvention: WeightConvention;
  position: number;
  sets: number;
  repsMin: number;
  repsMax: number;
  rirMin: number;
  rirMax: number;
  restSeconds: number;
  supersetKey: string | null;
  /** Machines this exercise is usually done on; the first one is the default. */
  equipmentOptions?: string[];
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
