import { describe, expect, it } from 'vitest';
import { formatBest, sessionHighlights } from './highlights';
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
      { exerciseName: 'Hack Squat', weightKg: 105, reps: 7, durationSeconds: null, sets: 3 },
      { exerciseName: 'RDL', weightKg: 80, reps: 8, durationSeconds: null, sets: 1 },
    ]);
  });

  it('handles assistance (negative load) and missing weights', () => {
    expect(sessionHighlights([set({ weightKg: -20, reps: 6 }), set({ weightKg: -10, reps: 5 }), set({ weightKg: null, reps: 12 })])[0]).toEqual({
      exerciseName: 'Hack Squat', weightKg: -10, reps: 5, durationSeconds: null, sets: 3,
    });
    expect(sessionHighlights([])).toEqual([]);
  });

  it('shows a hold by its seconds: the longer one at the same weight, otherwise the heavier', () => {
    const hold = (over: Partial<FeedSet>) => set({ exerciseName: 'Hold', weightKg: 0, reps: null, durationSeconds: 30, ...over });
    const unloaded = sessionHighlights([hold({}), hold({ durationSeconds: 45 }), hold({ durationSeconds: 40 })])[0]!;
    expect(unloaded).toMatchObject({ weightKg: 0, reps: null, durationSeconds: 45, sets: 3 });
    expect(formatBest(unloaded)).toBe('45 s');

    const loaded = sessionHighlights([hold({ durationSeconds: 60 }), hold({ weightKg: 10, durationSeconds: 30 })])[0]!;
    expect(formatBest(loaded)).toBe('10 kg × 30 s');
    expect(formatBest({ weightKg: 105, reps: 7, durationSeconds: null })).toBe('105 × 7');
    expect(formatBest({ weightKg: null, reps: null, durationSeconds: null })).toBe('– × –');
  });
});
