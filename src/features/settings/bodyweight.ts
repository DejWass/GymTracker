// Pure rules about bodyweight, apart from the code that talks to the server, so they can be tested
// (and imported) without a Supabase client.

/** What only the member sees about themselves. Lives apart from the profile, which group members can read. */
export interface MemberSettings {
  bodyweightKg: number | null;
  /** The member's own step of the weight per exercise id; see `weight-steps.ts`. Missing in what an older version remembered. */
  weightSteps?: Record<string, number>;
}

export const BODYWEIGHT_MIN = 20;
export const BODYWEIGHT_MAX = 400;

/** One decimal place, as the scale shows it; null outside what a person can weigh. */
export function toBodyweight(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10) / 10;
  return rounded >= BODYWEIGHT_MIN && rounded <= BODYWEIGHT_MAX ? rounded : null;
}

/**
 * The bodyweight a workout starts with: the one kept with the account, otherwise the one last typed
 * in a workout on this phone. Either can be overwritten for the day in the workout itself.
 */
export const startingBodyweight = (settings: MemberSettings, lastTyped: number | null): number | null => settings.bodyweightKg ?? lastTyped;
