import { networkFirst, readCache, writeCache } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';

/** What only the member sees about themselves. Lives apart from the profile, which group members can read. */
export interface MemberSettings {
  bodyweightKg: number | null;
}

const CACHE_KEY = 'memberSettings';
const EMPTY: MemberSettings = { bodyweightKg: null };

export const BODYWEIGHT_MIN = 20;
export const BODYWEIGHT_MAX = 400;

/** One decimal place, as the scale shows it; null outside what a person can weigh. */
export function toBodyweight(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10) / 10;
  return rounded >= BODYWEIGHT_MIN && rounded <= BODYWEIGHT_MAX ? rounded : null;
}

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

/**
 * The bodyweight a workout starts with: the one kept with the account, otherwise the one last typed
 * in a workout on this phone. Either can be overwritten for the day in the workout itself.
 */
export const startingBodyweight = (settings: MemberSettings, lastTyped: number | null): number | null => settings.bodyweightKg ?? lastTyped;
