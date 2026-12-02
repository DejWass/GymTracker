import { describe, expect, it } from 'vitest';
import { formatPreviousSets } from './format';

describe('formatPreviousSets', () => {
  it('collapses equal weights into one line', () => {
    expect(formatPreviousSets([{ weightKg: 30, reps: 8, rir: 2 }, { weightKg: 30, reps: 7, rir: 1 }, { weightKg: 30, reps: 6, rir: 1 }])).toBe('30 kg × 8 / 7 / 6');
    expect(formatPreviousSets([{ weightKg: 22.5, reps: 8, rir: null }])).toBe('22,5 kg × 8');
  });

  it('lists sets separately when weights differ', () => {
    expect(formatPreviousSets([{ weightKg: 30, reps: 8, rir: 2 }, { weightKg: 32.5, reps: 6, rir: 1 }])).toBe('30 kg × 8 · 32,5 kg × 6');
  });

  it('labels assistance, tolerates gaps and empty input', () => {
    expect(formatPreviousSets([{ weightKg: -20, reps: 6, rir: 1 }, { weightKg: -20, reps: 5, rir: 1 }])).toBe('20 kg dopomoc × 6 / 5');
    expect(formatPreviousSets([{ weightKg: null, reps: null, rir: null }])).toBe('– kg × –');
    expect(formatPreviousSets([])).toBe('');
  });
});
