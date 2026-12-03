import type { Json } from '../../lib/database.types';
import { supabase } from '../../lib/supabase';
import type { PlanPayloadDay } from './plan-edit';

/** Why a change to the list of plans was refused; `failed` covers everything else, mostly no connection. */
export class PlanError extends Error {
  constructor(readonly reason: 'duplicate' | 'limit' | 'last' | 'name' | 'failed') {
    super(reason);
  }
}

function toPlanError(error: { code?: string; message?: string }): PlanError {
  if (error.code === '23505') return new PlanError('duplicate');
  if (error.message?.includes('too_many_plans')) return new PlanError('limit');
  if (error.message?.includes('last_plan')) return new PlanError('last');
  // The length check on the name.
  if (error.code === '23514') return new PlanError('name');
  return new PlanError('failed');
}

/** Replaces the whole plan in one call: either all of it is saved or none. Needs a connection. */
export async function savePlan(planId: string, days: PlanPayloadDay[]): Promise<void> {
  const { error } = await supabase.rpc('save_plan', { p_days: days as unknown as Json, p_plan_id: planId });
  if (error) throw error;
}

export async function resetPlan(planId: string): Promise<void> {
  const { error } = await supabase.rpc('reset_plan', { p_plan_id: planId });
  if (error) throw error;
}

export type PlanSource = 'copy' | 'default' | 'empty';

/** A new plan; it does not become the active one. Returns its id. */
export async function createPlan(name: string, source: PlanSource): Promise<string> {
  const { data, error } = await supabase.rpc('create_plan', { p_name: name, p_source: source });
  if (error) throw toPlanError(error);
  return data;
}

export async function renamePlan(planId: string, name: string): Promise<void> {
  const { error } = await supabase.rpc('rename_plan', { p_plan_id: planId, p_name: name });
  if (error) throw toPlanError(error);
}

/** Switches to the plan; the rotation of its days starts over. */
export async function activatePlan(planId: string): Promise<void> {
  const { error } = await supabase.rpc('activate_plan', { p_plan_id: planId });
  if (error) throw toPlanError(error);
}

export async function deletePlan(planId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_plan', { p_plan_id: planId });
  if (error) throw toPlanError(error);
}
