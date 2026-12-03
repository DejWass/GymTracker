import { describe, expect, it } from 'vitest';
import { pickActive } from './active';

const plan = (id: string, activated_at: string | null = null) => ({ id, activated_at });

describe('pickActive', () => {
  it('is the oldest plan while the member never switched', () => {
    expect(pickActive([plan('first'), plan('second'), plan('third')])?.id).toBe('first');
    expect(pickActive([])).toBeNull();
  });

  it('is the plan switched to last', () => {
    const plans = [plan('first', '2026-12-01T10:00:00.000Z'), plan('second'), plan('third', '2026-12-03T10:00:00.000Z')];
    expect(pickActive(plans)?.id).toBe('third');
    expect(pickActive([plan('first'), plan('second', '2026-12-02T10:00:00.000Z')])?.id).toBe('second');
  });
});
