import { networkFirst, readCache, writeCache } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import type { MemberSettings } from './bodyweight';
import { applySteps, parseSteps, withoutDelivered, type StepChanges } from './weight-steps';

const CACHE_KEY = 'memberSettings';
/** Steps changed on this phone that the server does not have yet (changed in the gym, offline). */
const PENDING_STEPS_KEY = 'memberSettings:pendingSteps';
const EMPTY: MemberSettings = { bodyweightKg: null, weightSteps: {} };

const pendingSteps = async (userId: string): Promise<StepChanges> => (await readCache<StepChanges>(userId, PENDING_STEPS_KEY)) ?? {};

/**
 * From the server, remembered in the phone so a workout started offline still knows it. Steps
 * changed on this phone while offline are delivered on the way.
 */
export function getMemberSettings(userId: string): Promise<MemberSettings> {
  return networkFirst(userId, CACHE_KEY, async () => {
    const { data, error } = await supabase.from('member_settings').select('bodyweight_kg, weight_steps').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    let weightSteps = parseSteps(data?.weight_steps);
    const pending = await pendingSteps(userId);
    if (Object.keys(pending).length > 0) {
      weightSteps = applySteps(weightSteps, pending);
      const saved = await supabase
        .from('member_settings')
        .upsert({ user_id: userId, weight_steps: weightSteps, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      if (saved.error) throw saved.error;
      // One changed again while this was on its way stays for the next round.
      const left = withoutDelivered(await pendingSteps(userId), pending);
      await writeCache(userId, PENDING_STEPS_KEY, left);
      weightSteps = applySteps(weightSteps, left);
    }
    return { bodyweightKg: data?.bodyweight_kg ?? null, weightSteps };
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
  await writeCache(userId, CACHE_KEY, { ...(await rememberedMemberSettings(userId)), bodyweightKg } satisfies MemberSettings);
}

/**
 * The member's step of the weight for one exercise; null goes back to the default. Kept in the
 * phone at once, so it holds for this and the next workout without a connection, and delivered to
 * the server now or with the next load of the settings. Resolves to whether the server has it.
 */
export async function saveWeightStep(userId: string, exerciseId: string, stepKg: number | null): Promise<boolean> {
  const remembered = await rememberedMemberSettings(userId);
  await writeCache(userId, CACHE_KEY, { ...remembered, weightSteps: applySteps(parseSteps(remembered.weightSteps), { [exerciseId]: stepKg }) } satisfies MemberSettings);
  await writeCache(userId, PENDING_STEPS_KEY, { ...(await pendingSteps(userId)), [exerciseId]: stepKg });
  await getMemberSettings(userId);
  return !(exerciseId in (await pendingSteps(userId)));
}
