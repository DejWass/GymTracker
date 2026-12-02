import { describe, expect, it } from 'vitest';
import { nextDayLabel } from './next-day';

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
