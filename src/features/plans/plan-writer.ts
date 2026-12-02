import type { Json } from '../../lib/database.types';
import { supabase } from '../../lib/supabase';
import type { PlanPayloadDay } from './plan-edit';

/** Replaces the whole plan in one call: either all of it is saved or none. Needs a connection. */
export async function savePlan(days: PlanPayloadDay[]): Promise<void> {
  const { error } = await supabase.rpc('save_plan', { p_days: days as unknown as Json });
  if (error) throw error;
}

export async function resetPlan(): Promise<void> {
  const { error } = await supabase.rpc('reset_plan');
  if (error) throw error;
}
