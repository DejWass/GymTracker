import { describe, expect, it } from 'vitest';
import type { HistorySession, HistorySet } from '../history/types';
import { goalForSet, goalNote, goalReason, isStalled, todaysGoal, toStep, type GoalInput } from './goal';
import type { PreviousSet } from './types';

const target = { sets: 3, repsMin: 8, repsMax: 10, rirMin: 1 };
const done = (weightKg: number | null, reps: number | null, rir: number | null = null): PreviousSet => ({ weightKg, reps, rir });
const goal = (previous: PreviousSet[], over: Partial<GoalInput> = {}) =>
  todaysGoal({ previous, target, weightConvention: 'machine', stepKg: 2.5, ...over });
const values = (previous: PreviousSet[], over: Partial<GoalInput> = {}) => goal(previous, over)?.sets.map((s) => [s.weightKg, s.reps ?? s.durationSeconds]);

describe('todaysGoal', () => {
  it('asks for one more repetition on every set that is not at the top yet', () => {
    const result = goal([done(60, 10), done(60, 9), done(60, 8)]);
    expect(result?.kind).toBe('addReps');
    expect(values([done(60, 10), done(60, 9), done(60, 8)])).toEqual([[60, 10], [60, 10], [60, 9]]);
    // Below the range it still climbs by one, and with back-off sets each set keeps its own weight.
    expect(values([done(70, 6), done(65, 7), done(60, 12)])).toEqual([[70, 7], [65, 8], [60, 12]]);
    expect(values([done(25, 8), done(27.5, 7), done(25, 7)])).toEqual([[25, 9], [27.5, 8], [25, 8]]);
  });

  it('after a climb during the workout, aims every set at the hardest load', () => {
    const narrow = { target: { sets: 3, repsMin: 6, repsMax: 8, rirMin: 1 } };
    // Built on the sets done with it; the first set takes the fewest repetitions reached there.
    const climbed = [done(25, 8), done(27.5, 8), done(27.5, 7)];
    expect(goal(climbed, narrow)?.kind).toBe('levelUp');
    expect(values(climbed, narrow)).toEqual([[27.5, 8], [27.5, 8], [27.5, 7]]);
    expect(goalNote(goal(climbed, narrow)!, narrow.target)).toBe('vše na těžší');
    expect(values([done(20, 8), done(22.5, 8), done(25, 6)], narrow)).toEqual([[25, 7], [25, 6], [25, 6]]);
    // All at the top on the hardest load is still not three sets there: the same, not the next step.
    expect(values([done(25, 8), done(27.5, 8), done(27.5, 8)], narrow)).toEqual([[27.5, 8], [27.5, 8], [27.5, 8]]);
    expect(goal([done(25, 8), done(27.5, 8), done(27.5, 8)], narrow)?.kind).toBe('levelUp');
    // Enough sets on the hardest load: the usual rules from there on.
    const four = [done(25, 8), done(27.5, 8), done(27.5, 8), done(27.5, 8)];
    expect(goal(four, narrow)?.kind).toBe('addWeight');
    expect(values(four, narrow)).toEqual([[30, 6], [30, 6], [30, 6]]);
    // Less assistance is the harder load.
    expect(values([done(30, 8), done(25, 8), done(25, 7)], { ...narrow, weightConvention: 'assisted_load' })).toEqual([[25, 8], [25, 8], [25, 7]]);
    expect(values([done(25, 8), done(30, 8), done(30, 7)], { ...narrow, weightConvention: 'assisted_load' })).toEqual([[25, 8], [30, 8], [30, 8]]);
    expect(values([done(-20, 8), done(-10, 8), done(-10, 7)], { ...narrow, weightConvention: 'added_load' })).toEqual([[-10, 8], [-10, 8], [-10, 7]]);
  });

  it('adds the step and goes back to the bottom of the range once every set is at the top', () => {
    const top = [done(60, 10), done(60, 11), done(60, 10)];
    expect(goal(top)).toMatchObject({ kind: 'addWeight', byKg: 2.5 });
    expect(values(top)).toEqual([[62.5, 8], [62.5, 8], [62.5, 8]]);
    expect(values(top, { stepKg: 1 })).toEqual([[61, 8], [61, 8], [61, 8]]);
    expect(values(top, { stepKg: 1.25 })![0]).toEqual([61.25, 8]);
  });

  it('judges by RIR only where it was logged', () => {
    // No RIR at all: repetitions decide.
    expect(goal([done(60, 10), done(60, 10), done(60, 10)])?.kind).toBe('addWeight');
    expect(goal([done(60, 10, 2), done(60, 10, null), done(60, 10, 1)])?.kind).toBe('addWeight');
    // At the top, but with nothing left: the same again, with the reserve.
    const spent = [done(60, 10, 2), done(60, 10, 1), done(60, 10, 0)];
    expect(goal(spent)?.kind).toBe('keepReserve');
    expect(values(spent)).toEqual([[60, 10], [60, 10], [60, 10]]);
    expect(goalReason(goal(spent)!, target)).toContain('RIR aspoň 1');
  });

  it('aims a set that was missing last time at what the last done one reached, and never adds weight then', () => {
    expect(goal([done(60, 10), done(60, 10)])?.kind).toBe('allSets');
    expect(values([done(60, 10), done(60, 10)])).toEqual([[60, 10], [60, 10], [60, 10]]);
    expect(goal([done(60, 10), done(60, 8)])?.kind).toBe('addReps');
    expect(values([done(60, 10), done(60, 8)])).toEqual([[60, 10], [60, 9], [60, 8]]);
    // More sets than prescribed: only the prescribed ones count.
    expect(values([done(60, 10), done(60, 10), done(60, 10), done(60, 4)])).toEqual([[62.5, 8], [62.5, 8], [62.5, 8]]);
  });

  it('takes about a tenth off when standing still, on the grid of the step', () => {
    const stuck = [done(60, 8), done(60, 7), done(60, 6)];
    expect(goal(stuck, { stalled: true })?.kind).toBe('deload');
    expect(values(stuck, { stalled: true })).toEqual([[55, 10], [55, 10], [55, 10]]);
    expect(values(stuck, { stalled: true, stepKg: 5 })![0]).toEqual([55, 10]);
    // Always lighter than before, and nothing when there is nothing lighter.
    expect(values([done(5, 8), done(5, 8), done(5, 8)], { stalled: true })![0]).toEqual([2.5, 10]);
    expect(goal([done(2.5, 8), done(2.5, 8), done(2.5, 8)], { stalled: true })?.kind).toBe('addReps');
    // Ready for more weight wins over the stall.
    expect(goal([done(60, 10), done(60, 10), done(60, 10)], { stalled: true })?.kind).toBe('addWeight');
  });

  it('takes assistance off instead of adding weight, until none is left', () => {
    const helped = (kg: number, reps = 10) => [done(kg, reps), done(kg, reps), done(kg, reps)];
    expect(goal(helped(30), { weightConvention: 'assisted_load' })).toMatchObject({ kind: 'lessAssistance', byKg: 2.5 });
    expect(values(helped(30), { weightConvention: 'assisted_load' })![0]).toEqual([27.5, 8]);
    expect(values(helped(2), { weightConvention: 'assisted_load' })![0]).toEqual([0, 8]);
    expect(goal(helped(0), { weightConvention: 'assisted_load' })).toBeNull();
    expect(values(helped(30, 9), { weightConvention: 'assisted_load' })![0]).toEqual([30, 10]);
    // Assistance logged as a negative added load keeps its sign.
    expect(goal(helped(-20), { weightConvention: 'added_load' })?.kind).toBe('lessAssistance');
    expect(values(helped(-20), { weightConvention: 'added_load' })![0]).toEqual([-17.5, 8]);
    // Standing still is not judged for assistance.
    expect(goal(helped(30, 6), { weightConvention: 'assisted_load', stalled: true })?.kind).toBe('addReps');
  });

  it('holds: longer by five seconds up to the top, then more load', () => {
    const hold = (weightKg: number | null, durationSeconds: number): PreviousSet => ({ weightKg, reps: null, durationSeconds, rir: null });
    const timed = { trackingType: 'duration' as const, weightConvention: 'added_load' as const, target: { sets: 3, repsMin: 30, repsMax: 60, rirMin: 1 } };
    expect(goal([hold(0, 40), hold(0, 58), hold(0, 60)], timed)?.kind).toBe('holdLonger');
    expect(values([hold(0, 40), hold(0, 58), hold(0, 60)], timed)).toEqual([[0, 45], [0, 60], [0, 60]]);
    expect(values([hold(0, 60), hold(0, 60), hold(0, 65)], timed)).toEqual([[2.5, 30], [2.5, 30], [2.5, 30]]);
    // A hold logged without any load has nothing to add.
    expect(goal([hold(null, 60), hold(null, 60), hold(null, 60)], timed)).toBeNull();
    expect(values([hold(null, 40), hold(null, 40), hold(null, 40)], timed)![0]).toEqual([null, 45]);
  });

  it('says nothing without numbers to build on', () => {
    expect(goal([])).toBeNull();
    expect(goal([done(60, null), done(60, 8), done(60, 8)])).toBeNull();
    expect(goal([done(null, 8), done(60, 8), done(60, 8)])).toBeNull();
  });

  it('gives each working set its goal, the last one for sets beyond the prescription', () => {
    const result = goal([done(60, 10), done(60, 9), done(60, 8)])!;
    expect(goalForSet(result, 1)).toMatchObject({ weightKg: 60, reps: 10 });
    expect(goalForSet(result, 5)).toMatchObject({ weightKg: 60, reps: 9 });
  });
});

describe('goalNote', () => {
  it('names what the marked numbers do not say by themselves', () => {
    expect(goalNote(goal([done(60, 10), done(60, 10), done(60, 10)])!, target)).toBe('+2,5 kg');
    expect(goalNote(goal([done(60, 10, 0), done(60, 10, 0), done(60, 10, 0)])!, target)).toBe('RIR ≥ 1');
    expect(goalNote(goal([done(60, 8), done(60, 7), done(60, 6)], { stalled: true })!, target)).toBe('bez posunu, uber');
    expect(goalNote(goal([done(60, 10), done(60, 10)])!, target)).toBe('všechny série');
    expect(goalNote(goal([done(60, 10), done(60, 9), done(60, 8)])!, target)).toBeNull();
  });
});

describe('isStalled', () => {
  let counter = 0;
  const set = (over: Partial<HistorySet>): HistorySet => ({
    id: `set-${++counter}`, exerciseId: 'hack_squat', exerciseName: 'Hack Squat', weightConvention: 'machine', primaryMuscle: 'quads',
    exercisePosition: 1, setNumber: 1, weightKg: 100, reps: 8, trackingType: 'reps', durationSeconds: null, rir: null, rirUnknown: false,
    equipment: null, equipmentId: null, dropSet: false, completed: true, warmup: false, target: {}, ...over,
  });
  const session = (day: number, sets: HistorySet[]): HistorySession => ({
    id: `s-${day}`, dayLabel: 'A', startedAt: `2026-11-${day}T09:00:00.000Z`, completedAt: `2026-11-${day}T10:00:00.000Z`, bodyweightKg: null, revision: 1, pending: false, sets,
  });
  const squat = { exerciseId: 'hack_squat', weightConvention: 'machine' as const };
  const workout = (day: number, reps: number[], over: Partial<HistorySet> = {}) => session(day, reps.map((r, i) => set({ setNumber: i + 1, reps: r, ...over })));

  it('needs three workouts on the same weight without more repetitions', () => {
    expect(isStalled([workout(10, [8, 7, 6]), workout(14, [8, 7, 6]), workout(18, [8, 6, 6])], squat, null)).toBe(true);
    expect(isStalled([workout(10, [8, 7, 6]), workout(14, [8, 7, 6])], squat, null)).toBe(false);
    // One more repetition in either later workout is progress.
    expect(isStalled([workout(10, [8, 7, 6]), workout(14, [8, 8, 6]), workout(18, [8, 7, 6])], squat, null)).toBe(false);
    expect(isStalled([workout(10, [8, 7, 6]), workout(14, [8, 7, 6]), workout(18, [8, 7, 7])], squat, null)).toBe(false);
    // A change of weight starts the count again.
    expect(isStalled([workout(10, [8, 7, 6], { weightKg: 97.5 }), workout(14, [8, 7, 6]), workout(18, [8, 7, 6])], squat, null)).toBe(false);
  });

  it('looks at the last three workouts of that exercise on that machine only', () => {
    const onHammer = { equipment: 'Hammer', equipmentId: 'eq-hammer' };
    const sessions = [
      workout(6, [10, 10, 10]),
      workout(10, [8, 7, 6], onHammer), workout(14, [8, 7, 6], onHammer), workout(18, [8, 7, 6], onHammer),
      workout(20, [9, 9, 9]),
      session(22, [set({ exerciseId: 'rdl', weightConvention: 'total' })]),
    ];
    expect(isStalled(sessions, squat, 'eq-hammer')).toBe(true);
    expect(isStalled(sessions, squat, null)).toBe(false);
    expect(isStalled(sessions, { exerciseId: 'hack_squat', weightConvention: 'per_hand' }, 'eq-hammer')).toBe(false);
  });

  it('ignores warm-ups, drop sets and unfinished sets, and leaves assistance and holds alone', () => {
    const noise = (day: number) => session(day, [set({ reps: 8 }), set({ warmup: true, reps: 20 }), set({ dropSet: true, reps: 15 }), set({ completed: false, reps: 12 })]);
    expect(isStalled([noise(10), noise(14), noise(18)], squat, null)).toBe(true);
    const helped = (day: number) => workout(day, [8, 7, 6], { weightKg: -20 });
    expect(isStalled([helped(10), helped(14), helped(18)], squat, null)).toBe(false);
    const hold = (day: number) => workout(day, [8], { trackingType: 'duration', reps: null, durationSeconds: 40 });
    expect(isStalled([hold(10), hold(14), hold(18)], squat, null)).toBe(false);
  });
});

describe('toStep', () => {
  it('accepts what plates and stacks come in', () => {
    expect(toStep(1.25)).toBe(1.25);
    expect(toStep(5)).toBe(5);
    for (const bad of [0, -1, 0.1, 30, Number.NaN, '2.5', null, undefined]) expect(toStep(bad), String(bad)).toBeNull();
  });
});
