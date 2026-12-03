import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../lib/database.types';
import { pickActive } from './active';
import type { Plan, PlanRepository, PlanSet, SessionSummary, TrackingType, WeightConvention } from './types';

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

export function createSupabasePlanRepository(client: SupabaseClient<Database>): PlanRepository {
  return {
    async getPlans(userId): Promise<PlanSet> {
      const { data, error } = await client
        .from('workout_plans')
        .select(
          `id, name, created_at, activated_at,
           workout_plan_days (
             id, label, position,
             workout_plan_exercises (
               id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key,
               exercises ( id, name, primary_muscle, weight_convention, tracking_type ),
               equipment ( id, name )
             )
           )`,
        )
        .eq('user_id', userId)
        .order('created_at')
        .order('id');
      if (error) throw error;

      const active = pickActive(data);
      return {
        activeId: active?.id ?? null,
        activatedAt: active?.activated_at ?? null,
        plans: data.map((plan) => ({
          id: plan.id,
          name: plan.name,
          days: [...plan.workout_plan_days].sort(byPosition).map((day) => ({
            id: day.id,
            label: day.label,
            position: day.position,
            exercises: [...day.workout_plan_exercises].sort(byPosition).map((row) => ({
              id: row.id,
              exerciseId: row.exercises.id,
              name: row.exercises.name,
              primaryMuscle: row.exercises.primary_muscle,
              weightConvention: row.exercises.weight_convention as WeightConvention,
              trackingType: row.exercises.tracking_type as TrackingType,
              position: row.position,
              sets: row.sets,
              repsMin: row.reps_min,
              repsMax: row.reps_max,
              rirMin: row.rir_min,
              rirMax: row.rir_max,
              restSeconds: row.rest_seconds,
              supersetKey: row.superset_key,
              equipment: row.equipment ? { id: row.equipment.id, name: row.equipment.name } : null,
            })),
          })),
        })),
      };
    },

    async getPlan(userId): Promise<Plan | null> {
      const set = await this.getPlans(userId);
      return set.plans.find((p) => p.id === set.activeId) ?? null;
    },

    async getLastCompletedSession(userId): Promise<SessionSummary | null> {
      // user_id filter matters: RLS also returns sessions shared by group members.
      const { data, error } = await client
        .from('workout_sessions')
        .select('id, day_label, started_at, completed_at')
        .eq('user_id', userId)
        .not('completed_at', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return { id: data.id, dayLabel: data.day_label, startedAt: data.started_at, completedAt: data.completed_at };
    },
  };
}
