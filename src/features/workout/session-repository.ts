import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../../lib/database.types';
import { networkFirst } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import type { TrackingType, WeightConvention } from '../plans/types';
import type { SaveFailure } from '../sync/types';
import type { PreviousRow } from './previous';
import type { CatalogExercise, SessionPayload } from './types';

export class SaveSessionError extends Error {
  constructor(readonly reason: SaveFailure) {
    super(reason);
  }
}

export interface SessionRepository {
  /** Atomic and idempotent per `mutation_id`. Returns the new server revision. */
  saveSession(payload: SessionPayload, expectedRevision: number): Promise<number>;
  /** Idempotent. `expectedRevision` null deletes unconditionally. */
  deleteSession(sessionId: string, expectedRevision: number | null): Promise<void>;
  getPreviousSets(exerciseIds: string[]): Promise<PreviousRow[]>;
  getCatalog(): Promise<CatalogExercise[]>;
}

export function createSupabaseSessionRepository(client: SupabaseClient<Database>): SessionRepository {
  return {
    async saveSession(payload, expectedRevision) {
      const { data, error } = await client.rpc('save_session', {
        p_session: payload as unknown as Json,
        p_expected_revision: expectedRevision,
      });
      if (!error) return data;
      if (error.message === 'revision_conflict') throw new SaveSessionError('conflict');
      if (error.message === 'session_deleted') throw new SaveSessionError('deleted');
      // PostgREST errors carry a code; a failed fetch does not.
      throw new SaveSessionError(error.code ? 'unknown' : 'offline');
    },

    async deleteSession(sessionId, expectedRevision) {
      const { error } = await client.rpc('delete_session', {
        p_id: sessionId,
        // The generated type does not know the argument is nullable.
        p_expected_revision: expectedRevision as number,
      });
      if (!error) return;
      if (error.message === 'revision_conflict') throw new SaveSessionError('conflict');
      throw new SaveSessionError(error.code ? 'unknown' : 'offline');
    },

    async getPreviousSets(exerciseIds) {
      if (exerciseIds.length === 0) return [];
      const { data, error } = await client.rpc('previous_sets', { p_exercise_ids: exerciseIds });
      if (error) throw error;
      return data.map((row) => ({
        exerciseId: row.exercise_id,
        weightConvention: row.weight_convention,
        setNumber: row.set_number,
        weightKg: row.weight_kg,
        reps: row.reps,
        rir: row.rir,
        rirUnknown: row.rir_unknown,
        equipment: row.equipment,
        equipmentId: row.equipment_id,
        durationSeconds: row.duration_seconds,
        completedAt: row.completed_at,
      }));
    },

    async getCatalog() {
      const { data, error } = await client.from('exercises').select('id, name, primary_muscle, weight_convention, tracking_type, secondary_muscles, created_by').order('name');
      if (error) throw error;
      return data.map((row) => ({
        id: row.id,
        name: row.name,
        primaryMuscle: row.primary_muscle,
        weightConvention: row.weight_convention as WeightConvention,
        trackingType: row.tracking_type as TrackingType,
        secondaryMuscles: row.secondary_muscles,
        createdBy: row.created_by,
      }));
    },
  };
}

const remote = createSupabaseSessionRepository(supabase);

/** Catalog is the same for everyone but cached per user, so sign-out clears it with the rest. */
export const sessionRepository: SessionRepository = {
  ...remote,
  async getCatalog() {
    const userId = (await supabase.auth.getSession()).data.session?.user.id;
    return userId ? networkFirst(userId, 'catalog', () => remote.getCatalog()) : remote.getCatalog();
  },
};
