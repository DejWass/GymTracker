import { describe, expect, it } from 'vitest';
import { formatNumber, parseDecimal, parseInteger } from './numbers';

describe('number input parsing', () => {
  it('accepts decimal comma and dot', () => {
    expect(parseDecimal('62,5')).toBe(62.5);
    expect(parseDecimal(' 62.25 ')).toBe(62.25);
    expect(parseDecimal('62,')).toBe(62);
    expect(parseDecimal('0')).toBe(0);
  });

  it('rejects junk, negatives and too many decimals', () => {
    for (const bad of ['', 'abc', '-5', '1,234', '1e3', '12345', '1,2,3']) expect(parseDecimal(bad), bad).toBeNull();
  });

  it('parses integers within range', () => {
    expect(parseInteger('10', 10)).toBe(10);
    expect(parseInteger('11', 10)).toBeNull();
    expect(parseInteger('8,5', 500)).toBeNull();
    expect(parseInteger('', 500)).toBeNull();
  });

  it('formats with a decimal comma', () => {
    expect(formatNumber(62.5)).toBe('62,5');
    expect(formatNumber(null)).toBe('');
  });
});
