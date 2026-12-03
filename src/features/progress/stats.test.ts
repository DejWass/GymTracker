import { describe, expect, it } from 'vitest';
import { applyOutbox, groupByExercise, sessionFromPayload, sessionToPayload } from '../history/model';
import type { HistorySession, HistorySet } from '../history/types';
import type { OutboxEntry } from '../sync/types';
import { baselineOn, epley, exerciseStats, lastOnEquipment, lastSetsByExercise, movedLoad, startOfWeek, suggestionsFor, suggestProgression, weeklySetsByMuscle, weeklyTotal } from './stats';

let counter = 0;
const set = (over: Partial<HistorySet> = {}): HistorySet => ({
  id: `set-${++counter}`, exerciseId: 'hack_squat', exerciseName: 'Hack Squat', weightConvention: 'machine',
  primaryMuscle: 'quadriceps', exercisePosition: 1, setNumber: 1, weightKg: 100, reps: 10, rir: 2, rirUnknown: false, equipment: null, equipmentId: null, trackingType: 'reps', durationSeconds: null, dropSet: false, completed: true, warmup: false,
  target: { sets: 3, reps_min: 8, reps_max: 12, rir_min: 2, rir_max: 3, rest_seconds: 180, skipped: false }, ...over,
});
const session = (completedAt: string, sets: HistorySet[], over: Partial<HistorySession> = {}): HistorySession => ({
  id: `session-${completedAt}`, dayLabel: 'A', startedAt: completedAt, completedAt, bodyweightKg: null, revision: 1, pending: false, sets, ...over,
});

describe('epley and moved load', () => {
  it('estimates only for 1–10 reps and positive loads', () => {
    expect(epley(100, 1)).toBe(100);
    expect(epley(100, 10)).toBeCloseTo(133.33, 2);
    expect(epley(100, 11)).toBeNull();
    expect(epley(100, 0)).toBeNull();
    expect(epley(0, 5)).toBeNull();
  });

  it('needs bodyweight for added load', () => {
    expect(movedLoad('machine', 80, null)).toBe(80);
    expect(movedLoad('added_load', 10, null)).toBeNull();
    expect(movedLoad('added_load', 10, 80)).toBe(90);
    expect(movedLoad('added_load', -20, 80)).toBe(60);
    expect(movedLoad('total', null, 80)).toBeNull();
  });
});

describe('exerciseStats', () => {
  it('tracks the top set per session and the best overall, ignoring warm-ups and unfinished sets', () => {
    const stats = exerciseStats([
      session('2026-11-24T10:00:00Z', [set({ weightKg: 105, reps: 8 }), set({ weightKg: 200, reps: 5, warmup: true }), set({ weightKg: 300, reps: 5, completed: false })]),
      session('2026-11-17T10:00:00Z', [set({ weightKg: 100, reps: 10 }), set({ weightKg: 100, reps: 9 })]),
    ]);
    expect(stats).toHaveLength(1);
    expect(stats[0]!.trend.map((p) => [p.weightKg, p.reps])).toEqual([[100, 10], [105, 8]]);
    expect(stats[0]!.best).toMatchObject({ weightKg: 100, reps: 10 });
    expect(stats[0]!.best.e1rm).toBeCloseTo(133.33, 2);
  });

  it('keeps weight conventions apart and gives pull-ups an estimate only with bodyweight', () => {
    const pullUp = { exerciseId: 'pull_up', exerciseName: 'Pull-Ups', weightConvention: 'added_load' as const, primaryMuscle: 'lats' };
    const stats = exerciseStats([
      session('2026-11-17T10:00:00Z', [set({ ...pullUp, weightKg: 10, reps: 6 }), set({ weightKg: 50, reps: 8, weightConvention: 'per_hand' })]),
      session('2026-11-24T10:00:00Z', [set({ ...pullUp, weightKg: 5, reps: 6 }), set({ weightKg: 100, reps: 8 })], { bodyweightKg: 80 }),
    ]);
    expect(stats.map((s) => s.key)).toEqual(['hack_squat|per_hand', 'hack_squat|machine', 'pull_up|added_load']);
    const pull = stats[2]!;
    expect(pull.trend.map((p) => p.e1rm === null)).toEqual([true, false]);
    expect(pull.trend[1]!.e1rm).toBeCloseTo(85 * 1.2, 5);
    // More added load at the same reps is the better set, even though it has no estimate.
    expect(pull.best).toMatchObject({ weightKg: 10, reps: 6, e1rm: null });
  });

  it('a set without an estimate still wins when it is plainly better', () => {
    const stats = exerciseStats([session('2026-11-17T10:00:00Z', [set({ reps: 12 }), set({ reps: 11 }), set({ reps: 10 })])]);
    expect(stats[0]!.best).toMatchObject({ weightKg: 100, reps: 12, e1rm: null });
  });

  it('falls back to the heaviest set when no estimate exists', () => {
    const stats = exerciseStats([session('2026-11-17T10:00:00Z', [set({ reps: 15, weightKg: 40 }), set({ reps: 20, weightKg: 45 }), set({ reps: 12, weightKg: 45 })])]);
    expect(stats[0]!.best).toMatchObject({ weightKg: 45, reps: 20, e1rm: null });
  });
});

describe('weekly volume', () => {
  it('starts weeks on Monday', () => {
    expect(startOfWeek(new Date(2026, 11, 6, 23, 0)).getDate()).toBe(30); // Sunday 6 Dec → Monday 30 Nov
    expect(startOfWeek(new Date(2026, 11, 7, 0, 5)).getDate()).toBe(7);
  });

  const local = (y: number, m: number, d: number) => new Date(y, m, d, 18).toISOString();

  it('counts completed working sets per primary muscle and week', () => {
    const volume = weeklySetsByMuscle(
      [
        session(local(2026, 11, 1), [set(), set(), set({ primaryMuscle: 'chest' }), set({ warmup: true }), set({ completed: false })]),
        session(local(2026, 10, 25), [set({ primaryMuscle: 'chest' })]),
        session(local(2026, 9, 1), [set()]),
      ],
      new Date(2026, 11, 2, 12),
      3,
    );
    expect(volume.weeks.map((w) => w.getDate())).toEqual([16, 23, 30]);
    expect(volume.rows).toEqual([
      { muscle: 'quadriceps', sets: [0, 0, 2], indirect: [0, 0, 0] },
      { muscle: 'chest', sets: [0, 1, 1], indirect: [0, 0, 0] },
    ]);
  });

  it('counts secondary muscles of the exercise as indirect sets, worth half', () => {
    const press = { exerciseId: 'incline_db_press', primaryMuscle: 'chest' };
    const volume = weeklySetsByMuscle(
      [
        session(local(2026, 11, 1), [set(press), set(press), set(press), set({ exerciseId: 'extension', primaryMuscle: 'triceps' }), set({ ...press, warmup: true }), set({ ...press, dropSet: true })]),
        session(local(2026, 10, 25), [set(press)]),
      ],
      new Date(2026, 11, 2, 12),
      2,
      // The catalog may list the primary muscle or repeat one: neither counts twice.
      new Map([['incline_db_press', ['triceps', 'front_delts', 'chest', 'triceps']], ['hack_squat', ['glutes']]]),
    );
    expect(volume.rows).toEqual([
      { muscle: 'chest', sets: [1, 3], indirect: [0, 0] },
      { muscle: 'triceps', sets: [0, 1], indirect: [1, 3] },
      { muscle: 'front_delts', sets: [0, 0], indirect: [1, 3] },
    ]);
    expect(volume.rows.map((row) => weeklyTotal(row, 1))).toEqual([3, 2.5, 1.5]);
  });
});

describe('progression', () => {
  const top = () => [1, 2, 3].map((n) => set({ setNumber: n, reps: 12, rir: 2 }));

  it('suggests the smallest step when every prescribed set hit the top with enough RIR', () => {
    expect(suggestProgression(top())).toEqual({ kind: 'increase', byKg: 2.5 });
    expect(suggestProgression([set({ warmup: true, reps: 5, rir: null }), ...top()])).toEqual({ kind: 'increase', byKg: 2.5 });
    expect(suggestProgression(top().map((s) => ({ ...s, weightConvention: 'per_hand' as const })))).toEqual({ kind: 'increase', byKg: 2.5 });
  });

  it('stays silent when anything is missing or short', () => {
    const cases: Array<[string, HistorySet[]]> = [
      ['a set below the top', [...top().slice(0, 2), set({ reps: 11, rir: 2 })]],
      ['RIR below the minimum', [...top().slice(0, 2), set({ reps: 12, rir: 1 })]],
      ['missing RIR', [...top().slice(0, 2), set({ reps: 12, rir: null })]],
      ['an unfinished set', [...top().slice(0, 2), set({ reps: 12, rir: 2, completed: false })]],
      ['fewer sets than prescribed', top().slice(0, 2)],
      ['a skipped exercise', top().map((s) => ({ ...s, completed: false, target: { ...s.target, skipped: true } }))],
      ['no targets', top().map((s) => ({ ...s, target: {} }))],
      ['only warm-ups', [set({ warmup: true })]],
    ];
    for (const [name, sets] of cases) expect(suggestProgression(sets), name).toBeNull();
  });

  it('suggests less assistance for assisted pull-ups', () => {
    const assisted = top().map((s) => ({ ...s, weightConvention: 'added_load' as const, weightKg: -20 }));
    expect(suggestProgression(assisted)).toEqual({ kind: 'reduceAssistance', byKg: 2.5 });
  });

  it('looks only at the most recent session with that exercise and convention', () => {
    const sessions = [
      session('2026-11-17T10:00:00Z', top()),
      session('2026-11-24T10:00:00Z', [set({ reps: 9 }), set({ reps: 9 }), set({ reps: 9 })]),
      session('2026-11-26T10:00:00Z', [set({ exerciseId: 'rdl', weightConvention: 'total', reps: 12 })]),
    ];
    expect(suggestionsFor(sessions, [{ exerciseId: 'hack_squat', weightConvention: 'machine' }]).size).toBe(0);
    expect(suggestionsFor(sessions.slice(0, 1), [{ exerciseId: 'hack_squat', weightConvention: 'machine' }]).get('hack_squat')).toEqual({ kind: 'increase', byKg: 2.5 });
    expect(suggestionsFor(sessions.slice(0, 1), [{ exerciseId: 'hack_squat', weightConvention: 'per_hand' }]).size).toBe(0);
  });
});

describe('history model', () => {
  const base = session('2026-11-24T10:00:00.000Z', [set({ setNumber: 2 }), set({ exercisePosition: 2, exerciseName: 'RDL' }), set({ setNumber: 1 })]);
  const entry = (over: Partial<OutboxEntry>): OutboxEntry => ({
    sessionId: base.id, userId: 'u', mutationId: 'm', op: { kind: 'delete' }, expectedRevision: 1, dayLabel: 'A', startedAt: '',
    status: 'pending', failure: null, attempts: 0, nextAttemptAt: 0, createdAt: 0, ...over,
  });

  it('round-trips through the server payload', () => {
    const payload = sessionToPayload(base, 'mutation');
    expect(payload.mutation_id).toBe('mutation');
    expect(sessionFromPayload(payload, 1, false)).toEqual(base);
    expect(sessionFromPayload({ ...payload, completed_at: null }, 1, false)).toBeNull();
  });

  it('applies queued deletes, edits and new sessions on top of the server list', () => {
    const older = session('2026-11-17T10:00:00.000Z', [set()]);
    expect(applyOutbox([base, older], [entry({})])).toEqual([older]);

    const edited = { ...base, sets: [set({ reps: 11 })] };
    const afterEdit = applyOutbox([older, base], [entry({ op: { kind: 'save', payload: sessionToPayload(edited, 'm2') } })]);
    expect(afterEdit.map((s) => s.id)).toEqual([base.id, older.id]);
    expect(afterEdit[0]).toMatchObject({ pending: true, revision: 1 });
    expect(afterEdit[0]!.sets[0]!.reps).toBe(11);

    const fresh = session('2026-12-01T10:00:00.000Z', [set()], { id: 'new' });
    const withNew = applyOutbox([base], [entry({ sessionId: 'new', expectedRevision: 0, op: { kind: 'save', payload: sessionToPayload(fresh, 'm3') } })]);
    expect(withNew.map((s) => [s.id, s.pending, s.revision])).toEqual([['new', true, 0], [base.id, false, 1]]);
  });

  it('groups sets per exercise in order', () => {
    expect(groupByExercise(base).map((g) => g.map((s) => s.setNumber))).toEqual([[1, 2], [1]]);
  });
});

describe('lastSetsByExercise', () => {
  it('takes completed working sets from the newest session with that exercise', () => {
    const last = lastSetsByExercise([
      session('2026-11-17T10:00:00Z', [set({ weightKg: 90, reps: 12 }), set({ exerciseId: 'rdl', weightConvention: 'total', weightKg: 70, reps: 8 })]),
      session('2026-11-24T10:00:00Z', [set({ setNumber: 2, weightKg: 100, reps: 9 }), set({ setNumber: 1, weightKg: 100, reps: 10 }), set({ warmup: true, weightKg: 50 }), set({ completed: false })]),
    ]);
    expect(last.get('hack_squat|machine')).toEqual([{ weightKg: 100, reps: 10, durationSeconds: null, rir: 2 }, { weightKg: 100, reps: 9, durationSeconds: null, rir: 2 }]);
    expect(last.get('rdl|total')).toEqual([{ weightKg: 70, reps: 8, durationSeconds: null, rir: 2 }]);
    expect(last.has('hack_squat|per_hand')).toBe(false);
  });
});

describe('per machine', () => {
  const hammer = { equipment: 'Hammer Strength', equipmentId: 'eq-hammer' };
  const smith = { equipment: 'Smith', equipmentId: 'eq-smith' };
  const top = (over: Partial<HistorySet>) => [1, 2, 3].map((n) => set({ setNumber: n, reps: 12, rir: 2, ...over }));
  const sessions = [
    session('2026-11-20T10:00:00.000Z', top({ ...hammer, weightKg: 120 })),
    session('2026-11-24T10:00:00.000Z', [set({ ...smith, weightKg: 80, reps: 9 }), set({ ...smith, setNumber: 2, weightKg: 80, reps: 8, completed: false })]),
    session('2026-11-27T10:00:00.000Z', [set({ weightKg: 60, reps: 10 })]),
  ];
  const squat = { exerciseId: 'hack_squat', weightConvention: 'machine' as const };

  it('finds the last workout on that machine, not the last workout with the exercise', () => {
    const onHammer = lastOnEquipment(sessions, squat, 'eq-hammer');
    expect(onHammer.previous.map((s) => [s.weightKg, s.reps])).toEqual([[120, 12], [120, 12], [120, 12]]);
    expect(onHammer.previous[0]).toMatchObject(hammer);
    expect(onHammer.suggestion).toEqual({ kind: 'increase', byKg: 2.5 });

    // Only completed sets come back, and an unfinished workout gives no hint.
    const onSmith = lastOnEquipment(sessions, squat, 'eq-smith');
    expect(onSmith.previous.map((s) => [s.weightKg, s.reps])).toEqual([[80, 9]]);
    expect(onSmith.suggestion).toBeNull();

    expect(lastOnEquipment(sessions, squat, null).previous.map((s) => s.weightKg)).toEqual([60]);
  });

  it('a machine never used for the exercise has no baseline', () => {
    expect(lastOnEquipment(sessions, squat, 'eq-new')).toEqual({ previous: [], suggestion: null });
    expect(lastOnEquipment(sessions, { exerciseId: 'rdl', weightConvention: 'total' }, 'eq-hammer')).toEqual({ previous: [], suggestion: null });
  });

  it('the default machine takes over numbers logged without a machine until it has its own', () => {
    // Never used: starts from the workout logged without a machine.
    expect(baselineOn(sessions, squat, 'eq-new', 'eq-new').previous.map((s) => s.weightKg)).toEqual([60]);
    // Its own history wins, even when the workout without a machine is newer.
    expect(baselineOn(sessions, squat, 'eq-hammer', 'eq-hammer').previous.map((s) => s.weightKg)).toEqual([120, 120, 120]);
    // Any other machine still starts from scratch, and "no machine" is just itself.
    expect(baselineOn(sessions, squat, 'eq-new', 'eq-hammer')).toEqual({ previous: [], suggestion: null });
    expect(baselineOn(sessions, squat, 'eq-new', null)).toEqual({ previous: [], suggestion: null });
    expect(baselineOn(sessions, squat, null, null).previous.map((s) => s.weightKg)).toEqual([60]);
  });

  it('progress keeps one series per machine', () => {
    const stats = exerciseStats(sessions);
    expect(stats.map((s) => [s.name, s.equipment, s.best.weightKg])).toEqual([
      ['Hack Squat', null, 60],
      ['Hack Squat', 'Hammer Strength', 120],
      ['Hack Squat', 'Smith', 80],
    ]);
    expect(new Set(stats.map((s) => s.key)).size).toBe(3);
  });
});

describe('assisted exercises', () => {
  const assisted = (over: Partial<HistorySet>) =>
    set({ exerciseId: 'assisted_pull_up', exerciseName: 'Assisted Pull-Ups', weightConvention: 'assisted_load', primaryMuscle: 'lats', target: { sets: 3, reps_min: 5, reps_max: 8, rir_min: 1, rir_max: 2 }, ...over });
  const top = (weightKg: number) => [1, 2, 3].map((n) => assisted({ setNumber: n, weightKg, reps: 8, rir: 1 }));

  it('have no strength estimate, with or without bodyweight', () => {
    expect(movedLoad('assisted_load', 30, 80)).toBeNull();
    expect(movedLoad('assisted_load', 0, null)).toBeNull();
  });

  it('less assistance is the better set and the trend follows the assistance', () => {
    const stats = exerciseStats([
      session('2026-11-20T10:00:00.000Z', [assisted({ weightKg: 40, reps: 8 }), assisted({ setNumber: 2, weightKg: 30, reps: 6 })]),
      session('2026-11-24T10:00:00.000Z', [assisted({ weightKg: 25, reps: 6 }), assisted({ setNumber: 2, weightKg: 25, reps: 8 })]),
      session('2026-11-27T10:00:00.000Z', [assisted({ weightKg: 35, reps: 10 })]),
    ]);
    expect(stats).toHaveLength(1);
    expect(stats[0]!.trend.map((p) => [p.weightKg, p.reps, p.e1rm])).toEqual([[30, 6, null], [25, 8, null], [35, 10, null]]);
    expect(stats[0]!.best).toMatchObject({ weightKg: 25, reps: 8 });
  });

  it('suggest taking assistance off, until there is none left', () => {
    expect(suggestProgression(top(30))).toEqual({ kind: 'reduceAssistance', byKg: 2.5 });
    expect(suggestProgression(top(0))).toBeNull();
    expect(suggestProgression(top(30).map((s, i) => (i === 2 ? { ...s, reps: 6 } : s)))).toBeNull();
  });
});

describe('timed sets', () => {
  const hold = (over: Partial<HistorySet>) =>
    set({
      exerciseId: 'back_extension_hold', exerciseName: 'Isometric Back Extension Hold', weightConvention: 'added_load', primaryMuscle: 'lower_back',
      trackingType: 'duration', reps: null, rir: null, weightKg: 0, durationSeconds: 45,
      target: { sets: 3, reps_min: 30, reps_max: 60, rir_min: 1, rir_max: 2, tracking_type: 'duration' }, ...over,
    });
  const sessions = [
    session('2026-11-20T10:00:00.000Z', [hold({ durationSeconds: 40 }), hold({ setNumber: 2, durationSeconds: 50 })], { bodyweightKg: 80 }),
    session('2026-11-24T10:00:00.000Z', [hold({ durationSeconds: 60 }), hold({ setNumber: 2, weightKg: 10, durationSeconds: 30 })], { bodyweightKg: 80 }),
  ];

  it('count as sets, never get a strength estimate, and the same load is compared by time', () => {
    const [stats] = exerciseStats(sessions);
    expect(stats).toMatchObject({ timed: true });
    // Same load: the longer hold. A heavier hold beats a longer lighter one.
    expect(stats!.trend.map((p) => [p.weightKg, p.durationSeconds, p.reps, p.e1rm])).toEqual([[0, 50, null, null], [10, 30, null, null]]);
    expect(stats!.best).toMatchObject({ weightKg: 10, durationSeconds: 30 });
    expect(weeklySetsByMuscle(sessions, new Date('2026-11-25T12:00:00')).rows).toEqual([{ muscle: 'lower_back', sets: [0, 0, 2, 2], indirect: [0, 0, 0, 0] }]);
  });

  it('carry their seconds into last time\'s values', () => {
    expect(lastSetsByExercise(sessions).get('back_extension_hold|added_load')).toEqual([
      { weightKg: 0, reps: null, durationSeconds: 60, rir: null },
      { weightKg: 10, reps: null, durationSeconds: 30, rir: null },
    ]);
    expect(lastOnEquipment(sessions, { exerciseId: 'back_extension_hold', weightConvention: 'added_load' }, null).previous.map((s) => s.durationSeconds)).toEqual([60, 30]);
  });

  it('suggest more load once every hold reaches the upper target, without asking for RIR', () => {
    const top = [1, 2, 3].map((n) => hold({ setNumber: n, durationSeconds: 60 }));
    expect(suggestProgression(top)).toEqual({ kind: 'increase', byKg: 2.5 });
    expect(suggestProgression(top.map((s, i) => (i === 0 ? { ...s, durationSeconds: 55 } : s)))).toBeNull();
  });

  it('round-trip through the payload with seconds and no repetitions', () => {
    const payload = sessionToPayload(sessions[0]!, 'm');
    expect(payload.sets[0]).toMatchObject({ tracking_type: 'duration', duration_seconds: 40, reps: null });
    expect(sessionFromPayload(payload, 1, false)!.sets[0]).toMatchObject({ trackingType: 'duration', durationSeconds: 40, reps: null });
  });
});
