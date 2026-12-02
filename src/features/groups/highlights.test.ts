import { describe, expect, it } from 'vitest';
import { sessionHighlights } from './highlights';
import type { FeedSet } from './repository';

const set = (over: Partial<FeedSet>): FeedSet => ({
  exerciseName: 'Hack Squat', weightConvention: 'machine', exercisePosition: 1, weightKg: 100, reps: 10, completed: true, warmup: false, ...over,
});

describe('sessionHighlights', () => {
  it('summarises completed working sets per exercise in workout order', () => {
    const highlights = sessionHighlights([
      set({ exercisePosition: 2, exerciseName: 'RDL', weightKg: 80, reps: 8 }),
      set({ reps: 9 }),
      set({ weightKg: 105, reps: 6 }),
      set({ weightKg: 105, reps: 7 }),
      set({ weightKg: 200, warmup: true }),
      set({ weightKg: 300, completed: false }),
      set({ exercisePosition: 3, exerciseName: 'Skipped', completed: false }),
    ]);
    expect(highlights).toEqual([
      { exerciseName: 'Hack Squat', weightKg: 105, reps: 7, sets: 3 },
      { exerciseName: 'RDL', weightKg: 80, reps: 8, sets: 1 },
    ]);
  });

  it('handles assistance (negative load) and missing weights', () => {
    expect(sessionHighlights([set({ weightKg: -20, reps: 6 }), set({ weightKg: -10, reps: 5 }), set({ weightKg: null, reps: 12 })])[0]).toEqual({
      exerciseName: 'Hack Squat', weightKg: -10, reps: 5, sets: 3,
    });
    expect(sessionHighlights([])).toEqual([]);
  });
});
