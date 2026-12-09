import { describe, expect, it } from 'vitest';
import { applySteps, parseSteps, withoutDelivered } from './weight-steps';

describe('weight steps', () => {
  it('keeps only usable steps from whatever is stored', () => {
    expect(parseSteps({ hack_squat: 5, lateral_raise: 1, broken: 'x', zero: 0, huge: 100 })).toEqual({ hack_squat: 5, lateral_raise: 1 });
    for (const bad of [null, undefined, 'x', 3, [1, 2]]) expect(parseSteps(bad)).toEqual({});
  });

  it('applies changes: a number sets the step, null takes it away', () => {
    const steps = { hack_squat: 5, lateral_raise: 1 };
    expect(applySteps(steps, { hack_squat: null, rdl: 1.25 })).toEqual({ lateral_raise: 1, rdl: 1.25 });
    expect(steps).toEqual({ hack_squat: 5, lateral_raise: 1 });
  });

  it('forgets delivered changes, except one changed again in the meantime', () => {
    expect(withoutDelivered({ a: 1, b: null, c: 5 }, { a: 1, b: null, c: 2.5 })).toEqual({ c: 5 });
    expect(withoutDelivered({ a: 1 }, {})).toEqual({ a: 1 });
  });
});
