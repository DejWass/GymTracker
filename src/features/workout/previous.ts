import type { PreviousSet, SessionPayload } from './types';

export interface PreviousRow {
  exerciseId: string;
  weightConvention: string;
  setNumber: number;
  weightKg: number | null;
  reps: number | null;
  rir: number | null;
  rirUnknown?: boolean;
  equipment?: string | null;
  equipmentId?: string | null;
  durationSeconds?: number | null;
  completedAt: string;
}

/** Completed working sets of one exercise from one finished session. */
export interface PreviousSession {
  weightConvention: string;
  completedAt: string;
  sets: PreviousSet[];
}

/** Groups rows from the previous_sets RPC by exercise, in set order. */
export function previousFromServer(rows: readonly PreviousRow[]): Map<string, PreviousSession> {
  const result = new Map<string, PreviousSession>();
  for (const row of [...rows].sort((a, b) => a.setNumber - b.setNumber)) {
    const entry = result.get(row.exerciseId) ?? { weightConvention: row.weightConvention, completedAt: row.completedAt, sets: [] };
    entry.sets.push({ weightKg: row.weightKg, reps: row.reps, rir: row.rir, rirUnknown: row.rirUnknown, equipment: row.equipment, equipmentId: row.equipmentId, durationSeconds: row.durationSeconds });
    result.set(row.exerciseId, entry);
  }
  return result;
}

/** Same shape, taken from a session finished on this phone (possibly not synced yet). */
export function previousFromPayload(payload: SessionPayload): Map<string, PreviousSession> {
  const result = new Map<string, PreviousSession>();
  if (!payload.completed_at) return result;
  for (const set of payload.sets) {
    if (!set.completed || set.warmup || set.drop_set === true) continue;
    const entry = result.get(set.exercise_id) ?? { weightConvention: set.weight_convention, completedAt: payload.completed_at, sets: [] };
    entry.sets.push({ weightKg: set.weight_kg, reps: set.reps, rir: set.rir, rirUnknown: set.rir_unknown, equipment: set.equipment, equipmentId: set.equipment_id, durationSeconds: set.duration_seconds });
    result.set(set.exercise_id, entry);
  }
  return result;
}

/**
 * The newer of the server's and the phone's knowledge. A session logged under a different weight
 * convention is not comparable and is ignored.
 */
export function pickPrevious(
  weightConvention: string,
  server: PreviousSession | null | undefined,
  local: PreviousSession | null | undefined,
): PreviousSession | null {
  const usable = [server, local].filter((p): p is PreviousSession => !!p && p.weightConvention === weightConvention);
  if (usable.length === 0) return null;
  return usable.reduce((a, b) => (Date.parse(b.completedAt) > Date.parse(a.completedAt) ? b : a));
}
