/**
 * Next day in the A/B/C rotation: the one after the last completed day.
 * Falls back to the first day when there is no history or the last day no longer exists in the plan.
 */
export function nextDayLabel(dayLabels: readonly string[], lastCompletedLabel: string | null): string | null {
  if (dayLabels.length === 0) return null;
  const index = lastCompletedLabel === null ? -1 : dayLabels.indexOf(lastCompletedLabel);
  return dayLabels[(index + 1) % dayLabels.length] ?? null;
}
