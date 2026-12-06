import type { OutboxEntry } from '../sync/types';
import type { SessionPayload } from '../workout/types';
import type { HistorySession } from './types';

export function sessionFromPayload(payload: SessionPayload, revision: number, pending: boolean): HistorySession | null {
  if (!payload.completed_at) return null;
  return {
    id: payload.id,
    dayLabel: payload.day_label,
    startedAt: payload.started_at,
    completedAt: payload.completed_at,
    bodyweightKg: payload.bodyweight_kg,
    revision,
    pending,
    sets: payload.sets.map((s) => ({
      id: s.id,
      exerciseId: s.exercise_id,
      exerciseName: s.exercise_name,
      weightConvention: s.weight_convention,
      primaryMuscle: s.primary_muscle,
      exercisePosition: s.exercise_position,
      setNumber: s.set_number,
      weightKg: s.weight_kg,
      reps: s.reps,
      rir: s.rir,
      rirUnknown: s.rir_unknown ?? false,
      equipment: s.equipment ?? null,
      equipmentId: s.equipment_id ?? null,
      trackingType: s.tracking_type ?? 'reps',
      durationSeconds: s.duration_seconds ?? null,
      dropSet: s.drop_set ?? false,
      completed: s.completed,
      warmup: s.warmup,
      target: s.target_snapshot,
    })),
  };
}

export function sessionToPayload(session: HistorySession, mutationId: string): SessionPayload {
  return {
    id: session.id,
    mutation_id: mutationId,
    day_label: session.dayLabel,
    started_at: session.startedAt,
    completed_at: session.completedAt,
    bodyweight_kg: session.bodyweightKg,
    sets: session.sets.map((s) => ({
      id: s.id,
      exercise_id: s.exerciseId,
      exercise_name: s.exerciseName,
      weight_convention: s.weightConvention,
      primary_muscle: s.primaryMuscle,
      exercise_position: s.exercisePosition,
      set_number: s.setNumber,
      weight_kg: s.weightKg,
      reps: s.trackingType === 'duration' ? null : s.reps,
      rir: s.rir,
      rir_unknown: s.rirUnknown === true && s.rir === null,
      equipment: s.equipment ?? null,
      equipment_id: s.equipmentId ?? null,
      tracking_type: s.trackingType ?? 'reps',
      duration_seconds: s.trackingType === 'duration' ? (s.durationSeconds ?? null) : null,
      drop_set: s.dropSet === true,
      completed: s.completed,
      warmup: s.warmup,
      target_snapshot: s.target,
    })),
  };
}

/**
 * What the user should see: the server's list with everything still queued on this phone applied
 * on top. Queued deletes hide a session, queued saves replace or add it. Newest first.
 */
export function applyOutbox(server: readonly HistorySession[], entries: readonly OutboxEntry[]): HistorySession[] {
  const byId = new Map(server.map((s) => [s.id, s]));
  for (const entry of entries) {
    if (entry.op.kind === 'delete') {
      byId.delete(entry.sessionId);
      continue;
    }
    const queued = sessionFromPayload(entry.op.payload, entry.expectedRevision ?? 0, true);
    if (queued) byId.set(queued.id, queued);
  }
  return [...byId.values()].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
}

/** Sets grouped per exercise in the order they were done. */
export function groupByExercise(session: HistorySession) {
  const groups = new Map<number, HistorySession['sets']>();
  for (const set of [...session.sets].sort((a, b) => a.exercisePosition - b.exercisePosition || a.setNumber - b.setNumber)) {
    groups.set(set.exercisePosition, [...(groups.get(set.exercisePosition) ?? []), set]);
  }
  return [...groups.values()];
}

/**
 * The recent list is the fresher of the two copies kept on the phone, so it wins for the time it
 * covers; the full list only adds what is older. A recent list shorter than its limit is the whole
 * history, and anything else in the full list was deleted since.
 */
export function withOlder(recent: readonly HistorySession[], full: readonly HistorySession[], limit: number): HistorySession[] {
  if (recent.length < limit) return recent.length === 0 ? [...full] : [...recent];
  const oldest = Math.min(...recent.map((s) => Date.parse(s.completedAt)));
  const known = new Set(recent.map((s) => s.id));
  return [...recent, ...full.filter((s) => !known.has(s.id) && Date.parse(s.completedAt) < oldest)];
}
