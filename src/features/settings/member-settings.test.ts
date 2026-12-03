import { describe, expect, it } from 'vitest';
import { startingBodyweight, toBodyweight } from './member-settings';

describe('bodyweight', () => {
  it('keeps one decimal place and refuses what a person cannot weigh', () => {
    expect(toBodyweight(82.44)).toBe(82.4);
    expect(toBodyweight(82.45)).toBe(82.5);
    expect(toBodyweight(20)).toBe(20);
    expect(toBodyweight(19.9)).toBeNull();
    expect(toBodyweight(400.1)).toBeNull();
    expect(toBodyweight(null)).toBeNull();
    expect(toBodyweight(Number.NaN)).toBeNull();
  });

  it('a workout starts with the one kept with the account, otherwise the one last typed', () => {
    expect(startingBodyweight({ bodyweightKg: 82.5 }, 80)).toBe(82.5);
    expect(startingBodyweight({ bodyweightKg: null }, 80)).toBe(80);
    expect(startingBodyweight({ bodyweightKg: null }, null)).toBeNull();
  });
});
