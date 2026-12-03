import { networkFirst, readCache, writeCache } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import type { MemberSettings } from './bodyweight';

const CACHE_KEY = 'memberSettings';
const EMPTY: MemberSettings = { bodyweightKg: null };

/** From the server, remembered in the phone so a workout started offline still knows it. */
export function getMemberSettings(userId: string): Promise<MemberSettings> {
  return networkFirst(userId, CACHE_KEY, async () => {
    const { data, error } = await supabase.from('member_settings').select('bodyweight_kg').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return { bodyweightKg: data?.bodyweight_kg ?? null };
  });
}

/** As this phone last saw them, without asking the server. */
export const rememberedMemberSettings = async (userId: string): Promise<MemberSettings> => (await readCache<MemberSettings>(userId, CACHE_KEY)) ?? EMPTY;

/** Null clears it. Needs a connection. */
export async function saveBodyweight(userId: string, bodyweightKg: number | null): Promise<void> {
  const { error } = await supabase
    .from('member_settings')
    .upsert({ user_id: userId, bodyweight_kg: bodyweightKg, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
  await writeCache(userId, CACHE_KEY, { bodyweightKg } satisfies MemberSettings);
}
