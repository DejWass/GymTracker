import { supabase } from '../../lib/supabase';
import type { TrackingType, WeightConvention } from '../plans/types';
import type { CatalogExercise } from '../workout/types';

/**
 * `duplicate`: an exercise of that name already exists. `used`: a plan or a logged workout still
 * refers to it. `denied`: it is built in or belongs to someone else.
 */
export class ExerciseError extends Error {
  constructor(readonly reason: 'duplicate' | 'used' | 'denied' | 'failed') {
    super(reason);
  }
}

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';

export async function addExercise(
  userId: string,
  input: { name: string; primaryMuscle: string; weightConvention: WeightConvention; trackingType: TrackingType },
): Promise<CatalogExercise> {
  // Own exercises get an id of their own kind; built-in ids stay as they are, history hangs on them.
  const id = `custom_${crypto.randomUUID()}`;
  const { error } = await supabase
    .from('exercises')
    .insert({ id, name: input.name.trim(), primary_muscle: input.primaryMuscle, weight_convention: input.weightConvention, tracking_type: input.trackingType, created_by: userId });
  if (error) throw new ExerciseError(error.code === UNIQUE_VIOLATION ? 'duplicate' : 'failed');
  return { id, name: input.name.trim(), primaryMuscle: input.primaryMuscle, weightConvention: input.weightConvention, trackingType: input.trackingType, createdBy: userId };
}

export async function updateExercise(id: string, input: { name: string; primaryMuscle: string }): Promise<void> {
  const { data, error } = await supabase.from('exercises').update({ name: input.name.trim(), primary_muscle: input.primaryMuscle }).eq('id', id).select('id');
  if (error) throw new ExerciseError(error.code === UNIQUE_VIOLATION ? 'duplicate' : 'failed');
  if (data.length === 0) throw new ExerciseError('denied');
}

export async function removeExercise(id: string): Promise<void> {
  const { data, error } = await supabase.from('exercises').delete().eq('id', id).select('id');
  if (error) throw new ExerciseError(error.code === FOREIGN_KEY_VIOLATION ? 'used' : 'failed');
  if (data.length === 0) throw new ExerciseError('denied');
}
