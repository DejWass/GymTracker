/**
 * The active plan, by the same rule as `active_plan_id()` in the database: the one switched to
 * last, otherwise the oldest. `plans` are expected oldest first.
 */
export function pickActive<T extends { id: string; activated_at: string | null }>(plans: readonly T[]): T | null {
  let active: T | null = null;
  for (const plan of plans) {
    if (!active) active = plan;
    else if (plan.activated_at !== null && (active.activated_at === null || Date.parse(plan.activated_at) > Date.parse(active.activated_at))) active = plan;
  }
  return active;
}
