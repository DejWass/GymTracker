import { describe, expect, it } from 'vitest';
import { FREE_LABEL, dayBadge, isFreeLabel, workoutName, workoutTitle } from './labels';
import { lastPlannedLabel, nextDayLabel } from './next-day';

describe('nextDayLabel', () => {
  const days = ['A', 'B', 'C'];

  it('starts with the first day when there is no history', () => {
    expect(nextDayLabel(days, null)).toBe('A');
  });

  it('rotates A → B → C → A', () => {
    expect(nextDayLabel(days, 'A')).toBe('B');
    expect(nextDayLabel(days, 'B')).toBe('C');
    expect(nextDayLabel(days, 'C')).toBe('A');
  });

  it('falls back to the first day when the last day was removed from the plan', () => {
    expect(nextDayLabel(days, 'D')).toBe('A');
  });

  it('handles a single-day and an empty plan', () => {
    expect(nextDayLabel(['A'], 'A')).toBe('A');
    expect(nextDayLabel([], 'A')).toBeNull();
  });
});

describe('lastPlannedLabel', () => {
  const days = ['A', 'B', 'C'];
  const done = (dayLabel: string, day: number) => ({ dayLabel, completedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z` });

  it('a workout outside the plan does not move the rotation', () => {
    const last = lastPlannedLabel(days, [done('A', 1), done(FREE_LABEL, 3)]);
    expect(last).toBe('A');
    expect(nextDayLabel(days, last)).toBe('B');
  });

  it('takes the newest workout of a day still in the plan, wherever it comes from', () => {
    // The last one known to the phone may be newer than the loaded history, or missing.
    expect(lastPlannedLabel(days, [done('A', 1), done('B', 2), done('Starý den', 4), null])).toBe('B');
    expect(lastPlannedLabel(days, [done('A', 1), done('C', 5), undefined])).toBe('C');
    expect(lastPlannedLabel(days, [{ dayLabel: 'B', completedAt: null }])).toBeNull();
    expect(lastPlannedLabel(days, [])).toBeNull();
  });
});

describe('lastPlannedLabel after switching plans', () => {
  const days = ['A', 'B', 'C'];
  const done = (dayLabel: string, day: number) => ({ dayLabel, completedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z` });

  it('starts the new plan from its first day, whatever was done under the old one', () => {
    const history = [done('A', 1), done('B', 2)];
    const switched = '2026-12-03T08:00:00.000Z';
    expect(lastPlannedLabel(days, history, switched)).toBeNull();
    expect(nextDayLabel(days, lastPlannedLabel(days, history, switched))).toBe('A');
    // Workouts since the switch move it on.
    expect(nextDayLabel(days, lastPlannedLabel(days, [...history, done('A', 4)], switched))).toBe('B');
    // A member who never switched keeps the rotation they had.
    expect(nextDayLabel(days, lastPlannedLabel(days, history, null))).toBe('C');
  });
});

describe('labels', () => {
  it('names a workout outside the plan differently from a plan day', () => {
    expect(workoutTitle('A')).toBe('Trénink A');
    expect(workoutTitle(FREE_LABEL)).toBe('Volný trénink');
    expect(workoutName('B')).toBe('trénink B');
    expect(workoutName(FREE_LABEL)).toBe('volný trénink');
    expect(dayBadge('A')).toBe('A');
    expect(dayBadge(FREE_LABEL)).toBe('V');
    expect(isFreeLabel(' volný ')).toBe(true);
    expect(isFreeLabel('Volný den')).toBe(false);
  });
});
