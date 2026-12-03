/**
 * Next day in the A/B/C rotation: the one after the last completed day.
 * Falls back to the first day when there is no such day.
 */
export function nextDayLabel(dayLabels: readonly string[], lastCompletedLabel: string | null): string | null {
  if (dayLabels.length === 0) return null;
  const index = lastCompletedLabel === null ? -1 : dayLabels.indexOf(lastCompletedLabel);
  return dayLabels[(index + 1) % dayLabels.length] ?? null;
}

/**
 * The day the rotation continues from: the most recent completed workout whose day is still in the
 * plan. A workout outside the plan, or one of a day since renamed or removed, does not move it.
 */
export function lastPlannedLabel(
  dayLabels: readonly string[],
  completed: ReadonlyArray<{ dayLabel: string; completedAt: string | null } | null | undefined>,
  /** When the member switched to this plan: workouts before that belonged to another plan. */
  since: string | null = null,
): string | null {
  const from = since === null ? -Infinity : Date.parse(since);
  let newest: { dayLabel: string; at: number } | null = null;
  for (const session of completed) {
    if (!session?.completedAt || !dayLabels.includes(session.dayLabel)) continue;
    const at = Date.parse(session.completedAt);
    if (at < from) continue;
    if (!newest || at > newest.at) newest = { dayLabel: session.dayLabel, at };
  }
  return newest?.dayLabel ?? null;
}
