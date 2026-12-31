import { describe, expect, it } from 'vitest';
import { withOlder } from '../history/model';
import type { HistorySession, HistorySet } from '../history/types';
import { buildSeries, change, indexLine, lowerIsBetter, measuresOf, muscleImprovement, periodStart, pointsOf, record, setsWithDrops, strength } from './improvement';

let counter = 0;
const set = (over: Partial<HistorySet> = {}): HistorySet => ({
  id: `set-${++counter}`, exerciseId: 'hack_squat', exerciseName: 'Hack Squat', weightConvention: 'machine',
  primaryMuscle: 'quadriceps', exercisePosition: 1, setNumber: 1, weightKg: 100, reps: 10, rir: 2, rirUnknown: false, equipment: null, equipmentId: null, trackingType: 'reps', durationSeconds: null, dropSet: false, completed: true, warmup: false,
  target: {}, ...over,
});
const session = (completedAt: string, sets: HistorySet[], over: Partial<HistorySession> = {}): HistorySession => ({
  id: `session-${completedAt}`, dayLabel: 'A', startedAt: completedAt, completedAt, bodyweightKg: null, revision: 1, pending: false, sets, ...over,
});
const at = (day: string) => Date.parse(`${day}T10:00:00Z`);
const press = { exerciseId: 'press', exerciseName: 'Press', primaryMuscle: 'chest' };
const fly = { exerciseId: 'fly', exerciseName: 'Fly', primaryMuscle: 'chest' };

describe('strength', () => {
  it('covers every set, with repetitions above 20 adding nothing more', () => {
    expect(strength(100, 1)).toBe(100);
    expect(strength(100, 12)).toBeCloseTo(140, 5);
    expect(strength(100, 13)).toBeCloseTo(100 * (1 + 13 / 30), 5);
    expect(strength(100, 20)).toBeCloseTo(100 * (1 + 20 / 30), 5);
    expect(strength(100, 35)).toBe(strength(100, 20));
    expect(strength(100, 0)).toBeNull();
    expect(strength(0, 8)).toBeNull();
    expect(strength(null, 8)).toBeNull();
    expect(strength(100, null)).toBeNull();
  });
});

describe('buildSeries', () => {
  it('keeps machines apart and sums up each workout from its working sets', () => {
    const series = buildSeries([
      session('2026-11-24T10:00:00Z', [set({ setNumber: 2, weightKg: 100, reps: 8 }), set({ setNumber: 1, weightKg: 100, reps: 11 }), set({ weightKg: 300, reps: 5, warmup: true }), set({ weightKg: 60, reps: 12, dropSet: true })]),
      session('2026-11-17T10:00:00Z', [set({ weightKg: 95, reps: 10 }), set({ weightKg: 80, reps: 10, equipmentId: 'm1', equipment: 'Hack' })]),
    ]);
    expect(series.map((s) => s.key)).toEqual(['hack_squat|machine', 'hack_squat|machine|m1']);
    const plain = series[0]!;
    expect(plain.sessions.map((s) => s.sets.map((x) => x.reps))).toEqual([[10], [11, 8]]);
    // The drop set (60 × 12) counts for the volume only.
    expect(plain.sessions[1]!).toMatchObject({ weightKg: 100, volumeKg: 2620, dropVolumeKg: 720 });
    expect(plain.sessions[0]!).toMatchObject({ volumeKg: 950, dropVolumeKg: null });
    expect(plain.sessions[1]!.strength).toBeCloseTo(100 * (1 + 11 / 30), 5);
    expect(measuresOf(plain)).toEqual(['strength', 'weight', 'volume']);
    expect(pointsOf(plain, 'weight').map((p) => p.value)).toEqual([95, 100]);
  });

  it('keeps drop sets with the set they followed', () => {
    const drop = (setNumber: number, weightKg: number, reps: number, over: Partial<HistorySet> = {}) => set({ setNumber, weightKg, reps, dropSet: true, ...over });
    const [series] = buildSeries([
      session('2026-12-30T10:00:00Z', [
        drop(5, 15, 3), set({ setNumber: 1, weightKg: 20, reps: 12 }), drop(2, 15, 6), set({ setNumber: 3, weightKg: 20, reps: 7 }), drop(4, 17.5, 4),
        drop(6, 10, 3, { completed: false }),
      ]),
    ]);
    const only = series!.sessions[0]!;
    expect(setsWithDrops(only).map((b) => [b.set.reps, b.drops.map((d) => d.reps)])).toEqual([[12, [6]], [7, [4, 3]]]);
    expect(only).toMatchObject({ volumeKg: 380 + 205, dropVolumeKg: 205, weightKg: 20 });
    expect(only.strength).toBeCloseTo(28, 5);
  });

  it('starts no series from drop sets alone', () => {
    expect(buildSeries([session('2026-12-30T10:00:00Z', [set({ dropSet: true })])])).toEqual([]);
  });

  it('gives added load a strength only with bodyweight', () => {
    const pull = { exerciseId: 'pull_up', exerciseName: 'Pull-Ups', weightConvention: 'added_load' as const, primaryMuscle: 'lats' };
    const [series] = buildSeries([
      session('2026-11-17T10:00:00Z', [set({ ...pull, weightKg: 10, reps: 6 })]),
      session('2026-11-24T10:00:00Z', [set({ ...pull, weightKg: 10, reps: 6 })], { bodyweightKg: 80 }),
    ]);
    expect(series!.sessions.map((s) => s.strength)).toEqual([null, 90 * 1.2]);
    expect(series!.sessions.map((s) => s.volumeKg)).toEqual([null, 540]);
  });

  it('takes the lightest set with assistance and offers nothing but the weight', () => {
    const dip = { exerciseId: 'dip', exerciseName: 'Assisted Dip', weightConvention: 'assisted_load' as const, primaryMuscle: 'chest' };
    const [series] = buildSeries([
      session('2026-11-17T10:00:00Z', [set({ ...dip, weightKg: 30, reps: 8 }), set({ ...dip, weightKg: 20, reps: 6 })]),
      session('2026-11-24T10:00:00Z', [set({ ...dip, weightKg: 0, reps: 6 })]),
    ]);
    expect(series!.sessions.map((s) => s.weightKg)).toEqual([20, 0]);
    expect(series!.sessions[0]!.strength).toBeNull();
    expect(measuresOf(series!)).toEqual(['weight']);
    expect(lowerIsBetter(series!, 'weight')).toBe(true);
    const points = pointsOf(series!, 'weight');
    expect(record(points, true)!.value).toBe(0);
    expect(change(points, null)).toMatchObject({ diff: -20, pct: -1 });
  });

  it('measures holds by time, and by weight only when they carry some', () => {
    const hold = { exerciseId: 'hold', exerciseName: 'Hold', trackingType: 'duration' as const, reps: null, primaryMuscle: 'lower_back' };
    const [plain] = buildSeries([session('2026-11-17T10:00:00Z', [set({ ...hold, weightKg: null, durationSeconds: 40 }), set({ ...hold, weightKg: null, durationSeconds: 55 })])]);
    expect(plain!.sessions[0]).toMatchObject({ durationSeconds: 55, strength: null, volumeKg: null });
    expect(measuresOf(plain!)).toEqual(['duration']);
    const [loaded] = buildSeries([session('2026-11-17T10:00:00Z', [set({ ...hold, weightKg: 10, durationSeconds: 40 })])]);
    expect(measuresOf(loaded!)).toEqual(['duration', 'weight']);
  });
});

describe('change and record', () => {
  const points = [
    { t: at('2026-10-01'), sessionId: 'a', value: 100 },
    { t: at('2026-11-10'), sessionId: 'b', value: 110 },
    { t: at('2026-11-24'), sessionId: 'c', value: 110 },
    { t: at('2026-12-01'), sessionId: 'd', value: 121 },
  ];

  it('compares the first with the last workout of the period', () => {
    expect(change(points, null)).toMatchObject({ diff: 21, pct: expect.closeTo(0.21, 10) });
    expect(change(points, at('2026-11-01'))).toMatchObject({ diff: 11, pct: expect.closeTo(0.1, 10) });
  });

  it('says nothing with fewer than two workouts in the period', () => {
    expect(change(points, at('2026-11-30'))).toBeNull();
    expect(change([], null)).toBeNull();
  });

  it('has no relative change from zero', () => {
    expect(change([{ t: 1, sessionId: 'a', value: 0 }, { t: 2, sessionId: 'b', value: 5 }], null)).toMatchObject({ diff: 5, pct: null });
  });

  it('credits the record to the first workout that reached it', () => {
    expect(record(points)!.sessionId).toBe('d');
    expect(record(points.slice(0, 3))!.sessionId).toBe('b');
    expect(record([])).toBeNull();
  });
});

describe('muscleImprovement', () => {
  const sessions = [
    session('2026-11-03T10:00:00Z', [set({ ...press, weightKg: 100, reps: 8 }), set({ weightKg: 100, reps: 10 })]),
    session('2026-11-10T10:00:00Z', [set({ ...press, weightKg: 110, reps: 8 }), set({ ...fly, weightKg: 20, reps: 10, equipmentId: 'm1', equipment: 'Pec Deck' })]),
    session('2026-11-17T10:00:00Z', [set({ ...fly, weightKg: 21, reps: 10, equipmentId: 'm1', equipment: 'Pec Deck' }), set({ weightKg: 100, reps: 10 })]),
    session('2026-11-24T10:00:00Z', [set({ ...fly, weightKg: 50, reps: 10, equipmentId: 'm2', equipment: 'Cable' })]),
  ];
  const all = buildSeries(sessions);

  it('averages relative changes of the series of a muscle, whatever their loads', () => {
    const result = muscleImprovement(all, null);
    const chest = result.muscles.find((m) => m.muscle === 'chest')!;
    // Press +10 %, fly on the pec deck +5 %; the cable fly has one workout and waits.
    expect(chest.pct).toBeCloseTo(0.075, 10);
    expect(chest.changes.map((c) => [c.series.name, c.series.equipment])).toEqual([['Press', null], ['Fly', 'Pec Deck']]);
    expect(result.waiting).toBe(1);
    expect(result.counted).toBe(3);
    // Squat did not move: it counts, with zero.
    expect(result.muscles.map((m) => m.muscle)).toEqual(['chest', 'quadriceps']);
    expect(result.muscles[1]!.pct).toBe(0);
    expect(result.overall).toBeCloseTo((0.1 + 0.05 + 0) / 3, 10);
  });

  it('draws a line that ends at the average and carries a series until its next workout', () => {
    const chest = muscleImprovement(all, null).muscles[0]!;
    expect(chest.line.map((p) => p.t)).toEqual([at('2026-11-03'), at('2026-11-10'), at('2026-11-17')]);
    expect(chest.line[0]!.pct).toBe(0);
    // Press at +10 %, the fly has just started.
    expect(chest.line[1]!.pct).toBeCloseTo(0.05, 10);
    expect(chest.line[2]!.pct).toBeCloseTo(chest.pct, 10);
    expect(indexLine([])).toEqual([]);
  });

  it('looks only at the chosen period', () => {
    const result = muscleImprovement(all, at('2026-11-09'));
    // The press has one workout left in the period, the squat too.
    expect(result.muscles.map((m) => [m.muscle, m.changes.length])).toEqual([['chest', 1]]);
    expect(result.muscles[0]!.pct).toBeCloseTo(0.05, 10);
    expect(result.waiting).toBe(3);
  });

  it('has nothing to say without two workouts of anything', () => {
    expect(muscleImprovement(buildSeries(sessions.slice(0, 1)), null)).toMatchObject({ overall: null, counted: 0, waiting: 2, muscles: [] });
  });

  it('sees progress when the best sets grow past 12 repetitions', () => {
    const sets = (...reps: number[]) => reps.map((r, i) => set({ ...fly, setNumber: i + 1, weightKg: 10, reps: r }));
    const result = muscleImprovement(buildSeries([session('2026-12-07T10:00:00Z', sets(10, 9, 6)), session('2026-12-30T10:00:00Z', sets(13, 13, 7))]), null);
    expect(result.overall).toBeCloseTo((1 + 13 / 30) / (1 + 10 / 30) - 1, 10);
  });

  it('leaves out holds and assisted exercises', () => {
    const hold = { exerciseId: 'hold', exerciseName: 'Hold', trackingType: 'duration' as const, reps: null, durationSeconds: 40 };
    const dip = { exerciseId: 'dip', exerciseName: 'Dip', weightConvention: 'assisted_load' as const };
    const result = muscleImprovement(
      buildSeries([session('2026-11-03T10:00:00Z', [set(hold), set(dip)]), session('2026-11-10T10:00:00Z', [set({ ...hold, durationSeconds: 60 }), set({ ...dip, weightKg: 50 })])]),
      null,
    );
    expect(result).toMatchObject({ overall: null, counted: 0, waiting: 0 });
  });
});

describe('periodStart', () => {
  it('goes back four weeks, thirteen weeks, or to the beginning', () => {
    const now = new Date('2026-12-06T12:00:00Z');
    expect(periodStart('4w', now)).toBe(Date.parse('2026-11-08T12:00:00Z'));
    expect(periodStart('3m', now)).toBe(Date.parse('2026-09-06T12:00:00Z'));
    expect(periodStart('all', now)).toBeNull();
  });
});

describe('withOlder', () => {
  const s = (id: string, day: string) => session(`${day}T10:00:00Z`, [], { id });

  it('adds only sessions older than the recent list covers', () => {
    const recent = [s('d', '2026-12-04'), s('c', '2026-12-02')];
    const full = [s('c', '2026-12-02'), s('deleted', '2026-12-03'), s('b', '2026-11-20'), s('a', '2026-11-10')];
    expect(withOlder(recent, full, 2).map((x) => x.id)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('trusts a recent list shorter than its limit to be everything', () => {
    expect(withOlder([s('d', '2026-12-04')], [s('deleted', '2026-11-01')], 60).map((x) => x.id)).toEqual(['d']);
  });

  it('falls back to the full list when there is no recent one', () => {
    expect(withOlder([], [s('a', '2026-11-10')], 60).map((x) => x.id)).toEqual(['a']);
  });
});
