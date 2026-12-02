import { describe, expect, it } from 'vitest';
import { restLabel, targetLabel, workingSets } from './format';
import type { PlanExercise } from './types';

const exercise = (over: Partial<PlanExercise> = {}): PlanExercise => ({
  id: '1', exerciseId: 'hack_squat', name: 'Hack Squat', primaryMuscle: 'quadriceps', weightConvention: 'machine',
  position: 1, sets: 3, repsMin: 8, repsMax: 12, rirMin: 2, rirMax: 3, restSeconds: 180, supersetKey: null, ...over,
});

describe('plan formatting', () => {
  it('formats targets and rest', () => {
    expect(targetLabel(exercise())).toBe('3 × 8–12, RIR 2–3');
    expect(restLabel(180)).toBe('pauza 3 min');
    expect(restLabel(90)).toBe('pauza 90 s');
    expect(restLabel(0)).toBe('bez pauzy');
  });

  it('sums working sets of a day', () => {
    expect(workingSets({ id: 'd', label: 'A', position: 1, exercises: [exercise(), exercise({ sets: 2 })] })).toBe(5);
  });
});
