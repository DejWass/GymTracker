import { networkFirst, readCache } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import type { Equipment } from './types';

/** `duplicate`: a machine of that name is already on the list. `denied`: it belongs to someone else. */
export class EquipmentError extends Error {
  constructor(readonly reason: 'duplicate' | 'denied' | 'failed') {
    super(reason);
  }
}

const COLUMNS = 'id, name, manufacturer, note, created_by';
const CACHE_KEY = 'equipment';
const UNIQUE_VIOLATION = '23505';

/** The shared list with the member's own favourites. Remembered in the phone, so picking works offline. */
export function listEquipment(userId: string): Promise<Equipment[]> {
  return networkFirst(userId, CACHE_KEY, async () => {
    const [machines, favorites, links] = await Promise.all([
      supabase.from('equipment').select(COLUMNS).order('name'),
      supabase.from('equipment_favorites').select('equipment_id').eq('user_id', userId),
      supabase.from('exercise_equipment').select('exercise_id, equipment_id, created_by'),
    ]);
    if (machines.error) throw machines.error;
    if (favorites.error) throw favorites.error;
    if (links.error) throw links.error;
    const starred = new Set(favorites.data.map((f) => f.equipment_id));
    return machines.data.map((m) => ({
      id: m.id,
      name: m.name,
      manufacturer: m.manufacturer,
      note: m.note,
      mine: m.created_by === userId,
      favorite: starred.has(m.id),
      links: links.data.filter((l) => l.equipment_id === m.id).map((l) => ({ exerciseId: l.exercise_id, mine: l.created_by === userId })),
    }));
  });
}

/** The list as this phone last saw it, without asking the server. Empty when it was never loaded. */
export const rememberedEquipment = async (userId: string): Promise<Equipment[]> => (await readCache<Equipment[]>(userId, CACHE_KEY)) ?? [];

export async function addEquipment(userId: string, name: string): Promise<Equipment> {
  const { data, error } = await supabase.from('equipment').insert({ name: name.trim(), created_by: userId }).select(COLUMNS).single();
  if (error) throw new EquipmentError(error.code === UNIQUE_VIOLATION ? 'duplicate' : 'failed');
  return { id: data.id, name: data.name, manufacturer: data.manufacturer, note: data.note, mine: true, favorite: false, links: [] };
}

export async function renameEquipment(id: string, name: string): Promise<void> {
  const { data, error } = await supabase.from('equipment').update({ name: name.trim() }).eq('id', id).select('id');
  if (error) throw new EquipmentError(error.code === UNIQUE_VIOLATION ? 'duplicate' : 'failed');
  // Row level security hides other members' machines from updates: nothing changed, nothing reported.
  if (data.length === 0) throw new EquipmentError('denied');
}

/** Logged sets keep the machine's name; only the link to the list goes. */
export async function removeEquipment(id: string): Promise<void> {
  const { data, error } = await supabase.from('equipment').delete().eq('id', id).select('id');
  if (error) throw new EquipmentError('failed');
  if (data.length === 0) throw new EquipmentError('denied');
}

export async function setFavorite(userId: string, id: string, favorite: boolean): Promise<void> {
  const { error } = favorite
    ? await supabase.from('equipment_favorites').upsert({ user_id: userId, equipment_id: id })
    : await supabase.from('equipment_favorites').delete().eq('user_id', userId).eq('equipment_id', id);
  if (error) throw new EquipmentError('failed');
}

/** Says the exercise is done on this machine. Linking twice is not an error. */
export async function linkEquipment(userId: string, exerciseId: string, equipmentId: string): Promise<void> {
  const { error } = await supabase
    .from('exercise_equipment')
    .upsert({ exercise_id: exerciseId, equipment_id: equipmentId, created_by: userId }, { onConflict: 'exercise_id,equipment_id', ignoreDuplicates: true });
  if (error) throw new EquipmentError('failed');
}

export async function unlinkEquipment(exerciseId: string, equipmentId: string): Promise<void> {
  const { data, error } = await supabase.from('exercise_equipment').delete().eq('exercise_id', exerciseId).eq('equipment_id', equipmentId).select('exercise_id');
  if (error) throw new EquipmentError('failed');
  if (data.length === 0) throw new EquipmentError('denied');
}
