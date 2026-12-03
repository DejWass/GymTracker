import { describe, expect, it } from 'vitest';
import type { PlanDay, PlanExercise } from '../plans/types';
import {
  addDropSet, addExercise, addSet, MAX_EXERCISES, targetFor, canComplete, exerciseBlocks, finishExercise, moveExercise, reopenExercise, toggleDropSet, canPostpone, clearTimer, completedSetCount, createDraft, extendTimer, previousFor, remainingSeconds,
  postponeExercise, remainingSetCount, removeSet, setAssisted, setEquipment, setPrevious, substituteExercise, toggleSetCompleted, toggleSkipped, toSessionPayload,
  updateSet,
} from './draft';
import { formatPreviousSets } from './format';
import { pickPrevious, previousFromPayload, previousFromServer } from './previous';
import type { DraftSession, PreviousSet } from './types';

const planExercise = (over: Partial<PlanExercise>): PlanExercise => ({
  id: `plan-${over.exerciseId ?? 'hack_squat'}`, exerciseId: 'hack_squat', name: 'Hack Squat', primaryMuscle: 'quadriceps', weightConvention: 'machine',
  position: 1, sets: 3, repsMin: 8, repsMax: 12, rirMin: 2, rirMax: 3, restSeconds: 180, supersetKey: null, ...over,
});

const day: PlanDay = {
  id: 'd', label: 'A', position: 1,
  exercises: [
    planExercise({}),
    planExercise({ exerciseId: 'pull_up', name: 'Pull-Ups', primaryMuscle: 'lats', weightConvention: 'added_load', position: 2 }),
    planExercise({ exerciseId: 'lateral_raise', name: 'Incline Lateral Raise', weightConvention: 'per_hand', restSeconds: 0, supersetKey: 'shoulders', position: 3 }),
    planExercise({ exerciseId: 'rear_fly', name: 'Rear Fly', weightConvention: 'per_hand', restSeconds: 120, supersetKey: 'shoulders', position: 4 }),
  ],
};

function build(previous: Record<string, PreviousSet[]> = {}): DraftSession {
  let n = 0;
  return createDraft({
    id: 'session', userId: 'user', day, startedAt: '2026-12-01T10:00:00.000Z',
    previous: new Map(Object.entries(previous)), newId: () => `id-${++n}`,
  });
}

const NOW = 1_800_000_000_000;

describe('createDraft', () => {
  it('copies the plan day into empty sets', () => {
    const draft = build();
    expect(draft.exercises.map((e) => e.sets.length)).toEqual([3, 3, 3, 3]);
    expect(draft.exercises[0]!.sets.every((s) => !s.completed && s.weightKg === null)).toBe(true);
    expect(new Set(draft.exercises.flatMap((e) => [e.key, ...e.sets.map((s) => s.id)])).size).toBe(16);
    expect(remainingSetCount(draft)).toBe(12);
  });

  it('detects assisted pull-ups from a negative previous load', () => {
    const draft = build({ pull_up: [{ weightKg: -20, reps: 6, rir: 1 }] });
    const pullUps = draft.exercises[1]!;
    expect(pullUps.assisted).toBe(true);
    expect(previousFor(pullUps, pullUps.sets[0]!.id)?.weightKg).toBe(20);
  });
});

describe('completing sets', () => {
  it('needs reps and weight when there is nothing to adopt', () => {
    const draft = build();
    const [squat, pullUps] = draft.exercises as [DraftSession['exercises'][0], DraftSession['exercises'][0]];
    const set = squat.sets[0]!;
    expect(canComplete(squat, set)).toBe(false);
    expect(toggleSetCompleted(draft, squat.key, set.id, NOW)).toBe(draft);

    const withReps = updateSet(draft, squat.key, set.id, { reps: 10 });
    expect(canComplete(withReps.exercises[0]!, withReps.exercises[0]!.sets[0]!)).toBe(false);

    // Bodyweight pull-ups: reps are enough, the added load becomes 0.
    const bodyweight = toggleSetCompleted(updateSet(draft, pullUps.key, pullUps.sets[0]!.id, { reps: 6 }), pullUps.key, pullUps.sets[0]!.id, NOW);
    expect(bodyweight.exercises[1]!.sets[0]).toMatchObject({ completed: true, weightKg: 0, reps: 6 });
  });

  it('adopts previous values for empty fields and starts the rest timer', () => {
    const draft = build({ hack_squat: [{ weightKg: 100, reps: 10, rir: 2 }, { weightKg: 100, reps: 9, rir: 1 }] });
    const squat = draft.exercises[0]!;
    const typed = updateSet(draft, squat.key, squat.sets[0]!.id, { weightKg: 102.5 });
    const done = toggleSetCompleted(typed, squat.key, squat.sets[0]!.id, NOW);
    expect(done.exercises[0]!.sets[0]).toMatchObject({ completed: true, weightKg: 102.5, reps: 10, rir: null });
    expect(done.timer).toEqual({ endsAt: NOW + 180_000, seconds: 180 });

    // Third set has no matching previous set: falls back to the last one.
    expect(previousFor(squat, squat.sets[2]!.id)).toEqual({ weightKg: 100, reps: 9, rir: 1 });

    const undone = toggleSetCompleted(done, squat.key, squat.sets[0]!.id, NOW);
    expect(undone.exercises[0]!.sets[0]).toMatchObject({ completed: false, weightKg: 102.5, reps: 10 });
  });

  it('superset: no rest after the first exercise, rest after the second', () => {
    const draft = build({ lateral_raise: [{ weightKg: 8, reps: 15, rir: 1 }], rear_fly: [{ weightKg: 6, reps: 15, rir: 1 }] });
    const [, , raise, fly] = draft.exercises;
    const running = { ...draft, timer: { endsAt: NOW + 5_000, seconds: 180 } };
    const afterRaise = toggleSetCompleted(running, raise!.key, raise!.sets[0]!.id, NOW);
    expect(afterRaise.timer).toBeNull();
    const afterFly = toggleSetCompleted(afterRaise, fly!.key, fly!.sets[0]!.id, NOW);
    expect(afterFly.timer).toEqual({ endsAt: NOW + 120_000, seconds: 120 });
  });
});

describe('editing the workout', () => {
  it('adds working sets at the end and warm-ups at the start', () => {
    const draft = build();
    const key = draft.exercises[0]!.key;
    const next = addSet(addSet(draft, key, 'extra'), key, 'warm', true);
    expect(next.exercises[0]!.sets.map((s) => s.id)).toEqual(['warm', 'id-2', 'id-3', 'id-4', 'extra']);
    expect(next.exercises[0]!.sets[0]!.warmup).toBe(true);
    expect(previousFor(next.exercises[0]!, 'warm')).toBeNull();
  });

  it('removes sets but never the last one', () => {
    let draft = build();
    const key = draft.exercises[0]!.key;
    for (const set of draft.exercises[0]!.sets) draft = removeSet(draft, key, set.id);
    expect(draft.exercises[0]!.sets).toHaveLength(1);
  });

  it('skipped exercises do not count as remaining or completed', () => {
    const draft = build({ hack_squat: [{ weightKg: 100, reps: 10, rir: 2 }] });
    const squat = draft.exercises[0]!;
    const done = toggleSetCompleted(draft, squat.key, squat.sets[0]!.id, NOW);
    expect(completedSetCount(done)).toBe(1);
    const skipped = toggleSkipped(done, squat.key);
    expect(completedSetCount(skipped)).toBe(0);
    expect(remainingSetCount(skipped)).toBe(9);
  });

  it('substitution keeps targets, clears values and remembers the original', () => {
    const draft = build({ hack_squat: [{ weightKg: 100, reps: 10, rir: 2 }] });
    const squat = draft.exercises[0]!;
    const done = toggleSetCompleted(draft, squat.key, squat.sets[0]!.id, NOW);
    const legPress = { id: 'leg_press', name: 'Leg Press', primaryMuscle: 'quadriceps', weightConvention: 'machine' as const };
    const swapped = substituteExercise(done, squat.key, legPress, [{ weightKg: 180, reps: 12, rir: 2 }]);
    expect(swapped.exercises[0]).toMatchObject({ exerciseId: 'leg_press', name: 'Leg Press', substitutedFrom: 'hack_squat', target: squat.target });
    expect(swapped.exercises[0]!.sets.every((s) => !s.completed && s.weightKg === null)).toBe(true);
    expect(swapped.exercises[0]!.sets.map((s) => s.id)).toEqual(squat.sets.map((s) => s.id));

    const back = substituteExercise(swapped, squat.key, { ...legPress, id: 'hack_squat', name: 'Hack Squat' }, []);
    expect(back.exercises[0]!.substitutedFrom).toBeNull();
  });
});

describe('adjusting before the start', () => {
  it('skips or replaces exercises and loads previous values of the replacement', () => {
    let n = 0;
    const draft = createDraft({
      id: 's', userId: 'u', day, startedAt: '2026-12-01T10:00:00.000Z', newId: () => `id-${++n}`,
      previous: new Map([['cable_crunch', [{ weightKg: 40, reps: 15, rir: 1 }]], ['hack_squat', [{ weightKg: 100, reps: 10, rir: 2 }]]]),
      adjustments: new Map([
        ['plan-hack_squat', { kind: 'replace', exercise: { id: 'cable_crunch', name: 'Cable Crunch', primaryMuscle: 'abs', weightConvention: 'machine' } }],
        ['plan-pull_up', { kind: 'skip' }],
      ]),
    });
    expect(draft.exercises[0]).toMatchObject({
      exerciseId: 'cable_crunch', name: 'Cable Crunch', primaryMuscle: 'abs', substitutedFrom: 'hack_squat', skipped: false,
      previous: [{ weightKg: 40, reps: 15, rir: 1 }], target: { sets: 3, repsMin: 8, repsMax: 12 },
    });
    expect(draft.exercises[1]).toMatchObject({ exerciseId: 'pull_up', skipped: true, substitutedFrom: null });
    expect(remainingSetCount(draft)).toBe(9);
    // A skip chosen up front can still be undone during the workout.
    expect(remainingSetCount(toggleSkipped(draft, draft.exercises[1]!.key))).toBe(12);
  });
});

describe('postponing', () => {
  const order = (d: DraftSession) => d.exercises.map((e) => e.exerciseId);

  it('moves an exercise to the end and keeps logged values', () => {
    const draft = build({ hack_squat: [{ weightKg: 100, reps: 10, rir: 2 }] });
    const squat = draft.exercises[0]!;
    const done = toggleSetCompleted(draft, squat.key, squat.sets[0]!.id, NOW);
    const moved = postponeExercise(done, squat.key);
    expect(order(moved)).toEqual(['pull_up', 'lateral_raise', 'rear_fly', 'hack_squat']);
    expect(moved.exercises[3]!.sets[0]!.completed).toBe(true);
    expect(toSessionPayload(moved, null, 'm').sets.find((s) => s.exercise_id === 'hack_squat')!.exercise_position).toBe(4);
  });

  it('moves a superset as a whole and knows when there is nowhere to move', () => {
    const draft = build();
    const [squat, , raise, fly] = draft.exercises;
    expect(canPostpone(draft, raise!.key)).toBe(false);
    expect(canPostpone(draft, fly!.key)).toBe(false);
    expect(canPostpone(draft, squat!.key)).toBe(true);
    const moved = postponeExercise(postponeExercise(draft, raise!.key), squat!.key);
    expect(order(moved)).toEqual(['pull_up', 'lateral_raise', 'rear_fly', 'hack_squat']);
    const supersetFirst = postponeExercise(postponeExercise(moved, moved.exercises[1]!.key), moved.exercises[0]!.key);
    expect(order(supersetFirst)).toEqual(['hack_squat', 'lateral_raise', 'rear_fly', 'pull_up']);
    expect(postponeExercise(draft, 'missing')).toBe(draft);
  });
});

describe('rest timer', () => {
  it('counts down from an absolute end time', () => {
    const timer = { endsAt: NOW + 90_000, seconds: 90 };
    expect(remainingSeconds(timer, NOW)).toBe(90);
    expect(remainingSeconds(timer, NOW - 400)).toBe(90);
    expect(remainingSeconds(timer, NOW + 89_500)).toBe(1);
    expect(remainingSeconds(timer, NOW + 10 * 60_000)).toBe(0);
    expect(remainingSeconds(null, NOW)).toBe(0);
  });

  it('extends a running or an expired timer and clears', () => {
    const draft = { ...build(), timer: { endsAt: NOW + 10_000, seconds: 90 } };
    expect(extendTimer(draft, 30, NOW).timer).toEqual({ endsAt: NOW + 40_000, seconds: 120 });
    expect(extendTimer(draft, 30, NOW + 60_000).timer!.endsAt).toBe(NOW + 90_000);
    expect(clearTimer(draft).timer).toBeNull();
    expect(extendTimer(build(), 30, NOW).timer).toBeNull();
  });
});

describe('drop sets, ending and moving exercises', () => {
  it('a drop is not a working set and gets no rest before it', () => {
    let draft = build({ hack_squat: [{ weightKg: 100, reps: 10, rir: 2 }, { weightKg: 100, reps: 9, rir: 1 }] });
    const squat = draft.exercises[0]!;
    const [first, second, third] = squat.sets;
    expect(toggleDropSet(draft, squat.key, first!.id)).toEqual(draft);
    draft = toggleDropSet(draft, squat.key, second!.id);
    const now = draft.exercises[0]!;
    expect(previousFor(now, second!.id)).toBeNull();
    expect(previousFor(now, third!.id)).toMatchObject({ reps: 9 });
    expect(canComplete(now, now.sets[1]!)).toBe(false);

    draft = toggleSetCompleted(draft, squat.key, first!.id, NOW);
    expect(draft.timer).toBeNull();
    draft = updateSet(draft, squat.key, second!.id, { weightKg: 70, reps: 6 });
    draft = toggleSetCompleted(draft, squat.key, second!.id, NOW);
    expect(draft.timer).not.toBeNull();

    draft = addDropSet(draft, squat.key, 'drop');
    expect(draft.exercises[0]!.sets.at(-1)).toMatchObject({ id: 'drop', dropSet: true, warmup: false });
    const payload = toSessionPayload(draft, '2026-12-01T11:00:00.000Z', 'm');
    expect(payload.sets.filter((s) => s.exercise_position === 1).map((s) => s.drop_set)).toEqual([false, true, false, true]);
    expect(previousFromPayload(payload).get('hack_squat')!.sets).toHaveLength(1);
    expect(toggleDropSet(draft, squat.key, second!.id).exercises[0]!.sets[1]!.dropSet).toBe(false);
  });

  it('ending an exercise keeps what was done, or skips it', () => {
    let draft = build({ hack_squat: [{ weightKg: 100, reps: 10, rir: 2 }] });
    const [squat, pullUps] = draft.exercises;
    draft = toggleSetCompleted(draft, squat!.key, squat!.sets[0]!.id, NOW);
    draft = finishExercise(draft, squat!.key);
    expect(draft.exercises[0]).toMatchObject({ closed: true, skipped: false });
    expect(draft.exercises[0]!.sets).toHaveLength(1);
    draft = finishExercise(draft, pullUps!.key);
    expect(draft.exercises[1]).toMatchObject({ closed: true, skipped: true });
    expect(draft.exercises[1]!.sets).toHaveLength(3);
    expect(reopenExercise(draft, squat!.key).exercises[0]!.closed).toBe(false);
  });

  it('moves one place at a time and keeps a superset together', () => {
    const draft = build();
    const names = (d: DraftSession) => d.exercises.map((e) => e.exerciseId);
    expect(exerciseBlocks(draft.exercises).map((b) => b.length)).toEqual([1, 1, 2]);
    const raise = draft.exercises[2]!;
    expect(names(moveExercise(draft, raise.key, -1))).toEqual(['hack_squat', 'lateral_raise', 'rear_fly', 'pull_up']);
    expect(names(moveExercise(draft, draft.exercises[3]!.key, -1))).toEqual(['hack_squat', 'lateral_raise', 'rear_fly', 'pull_up']);
    expect(names(moveExercise(draft, draft.exercises[0]!.key, 1))).toEqual(['pull_up', 'hack_squat', 'lateral_raise', 'rear_fly']);
    expect(moveExercise(draft, raise.key, 1)).toBe(draft);
    expect(moveExercise(draft, draft.exercises[0]!.key, -1)).toBe(draft);
  });
});

describe('RIR unknown and equipment', () => {
  const single: PlanDay = { ...day, exercises: [planExercise({})] };
  const start = (previous: PreviousSet[] = []) =>
    createDraft({ id: 's', userId: 'u', day: single, startedAt: '2026-12-01T10:00:00.000Z', previous: new Map([['hack_squat', previous]]), newId: () => crypto.randomUUID() });
  const smith = { id: 'eq-smith', name: 'Smith' };
  const hammer = { id: 'eq-hammer', name: 'Hammer Strength' };

  it('starts on the machine used last time, or on none', () => {
    expect(start().exercises[0]).toMatchObject({ equipment: null, equipmentId: null });
    expect(start([{ weightKg: 100, reps: 10, rir: 2, equipment: 'Hammer Strength', equipmentId: 'eq-hammer' }]).exercises[0])
      .toMatchObject({ equipment: 'Hammer Strength', equipmentId: 'eq-hammer' });
  });

  it('without a machine from last time it starts on the default one and keeps last time\'s numbers', () => {
    const defaults = new Map([['hack_squat', smith]]);
    const withDefault = (previous: PreviousSet[]) =>
      createDraft({ id: 's', userId: 'u', day: single, startedAt: '2026-12-01T10:00:00.000Z', previous: new Map([['hack_squat', previous]]), defaultEquipment: defaults, newId: () => crypto.randomUUID() });

    expect(withDefault([]).exercises[0]).toMatchObject({ equipment: 'Smith', equipmentId: 'eq-smith', previous: [] });
    const unassigned = withDefault([{ weightKg: 100, reps: 10, rir: 2, equipment: null, equipmentId: null }]);
    expect(unassigned.exercises[0]).toMatchObject({ equipment: 'Smith', equipmentId: 'eq-smith' });
    expect(previousFor(unassigned.exercises[0]!, unassigned.exercises[0]!.sets[0]!.id)).toMatchObject({ weightKg: 100, reps: 10 });
    // The machine from last time has priority over the default.
    expect(withDefault([{ weightKg: 100, reps: 10, rir: 2, equipment: 'Hammer Strength', equipmentId: 'eq-hammer' }]).exercises[0])
      .toMatchObject({ equipment: 'Hammer Strength', equipmentId: 'eq-hammer' });
    expect(toSessionPayload(unassigned, null, 'm').sets[0]).toMatchObject({ equipment: 'Smith', equipment_id: 'eq-smith' });
  });

  it('the machine set in the plan is used whatever last time says', () => {
    const planned = new Map([['hack_squat', smith]]);
    const draft = createDraft({
      id: 's', userId: 'u', day: single, startedAt: '2026-12-01T10:00:00.000Z', newId: () => crypto.randomUUID(), plannedEquipment: planned,
      previous: new Map([['hack_squat', [{ weightKg: 100, reps: 10, rir: 2, equipment: 'Hammer Strength', equipmentId: 'eq-hammer' }]]]),
    });
    expect(draft.exercises[0]).toMatchObject({ equipment: 'Smith', equipmentId: 'eq-smith' });
    expect(toSessionPayload(draft, null, 'm').sets[0]).toMatchObject({ equipment: 'Smith', equipment_id: 'eq-smith' });
  });

  it('a replacement exercise follows the same rule', () => {
    const draft = start();
    const key = draft.exercises[0]!.key;
    const legPress = { id: 'leg_press', name: 'Leg Press', primaryMuscle: 'quadriceps', weightConvention: 'machine' as const };
    expect(substituteExercise(draft, key, legPress, [], hammer).exercises[0]).toMatchObject({ equipment: 'Hammer Strength', equipmentId: 'eq-hammer' });
    expect(substituteExercise(draft, key, legPress, []).exercises[0]).toMatchObject({ equipment: null, equipmentId: null });
    expect(substituteExercise(draft, key, legPress, [{ weightKg: 150, reps: 10, rir: 2, equipment: 'Smith', equipmentId: 'eq-smith' }], hammer).exercises[0])
      .toMatchObject({ equipment: 'Smith', equipmentId: 'eq-smith' });
  });

  it('saves the chosen machine and "I do not know" on every set', () => {
    let draft = start();
    const squat = draft.exercises[0]!;
    draft = setEquipment(draft, squat.key, smith);
    draft = updateSet(draft, squat.key, squat.sets[0]!.id, { weightKg: 100, reps: 10, rir: null, rirUnknown: true });
    draft = updateSet(draft, squat.key, squat.sets[1]!.id, { rir: 2, rirUnknown: false });
    const payload = toSessionPayload(draft, null, 'm');
    expect(payload.sets[0]).toMatchObject({ rir: null, rir_unknown: true, equipment: 'Smith', equipment_id: 'eq-smith' });
    expect(payload.sets[1]).toMatchObject({ rir: 2, rir_unknown: false, equipment: 'Smith', equipment_id: 'eq-smith' });
    expect(toSessionPayload(setEquipment(draft, squat.key, null), null, 'm').sets[0]).toMatchObject({ equipment: null, equipment_id: null });
    expect(previousFromPayload(toSessionPayload(toggleSetCompleted(draft, squat.key, squat.sets[0]!.id, NOW), '2026-12-01T11:00:00.000Z', 'm')).get('hack_squat')!.sets[0])
      .toMatchObject({ rirUnknown: true, equipment: 'Smith', equipmentId: 'eq-smith' });
  });

  it('switching the machine drops the other machine\'s numbers until its own arrive', () => {
    const previous: PreviousSet[] = [{ weightKg: 100, reps: 10, rir: 2, equipment: 'Hammer Strength', equipmentId: 'eq-hammer' }];
    let draft = start(previous);
    const squat = draft.exercises[0]!;
    draft = { ...draft, exercises: [{ ...squat, suggestion: { kind: 'increase', byKg: 2.5 } }] };
    draft = updateSet(draft, squat.key, squat.sets[0]!.id, { weightKg: 60, reps: 12 });

    // Choosing the same machine again changes nothing.
    expect(setEquipment(draft, squat.key, hammer)).toBe(draft);

    const switched = setEquipment(draft, squat.key, smith);
    expect(switched.exercises[0]).toMatchObject({ equipment: 'Smith', equipmentId: 'eq-smith', previous: [], suggestion: null, switchedFromHistory: true });
    // Nothing was left behind when the exercise had no numbers at all.
    const fresh = start();
    expect(setEquipment(fresh, fresh.exercises[0]!.key, smith).exercises[0]).toMatchObject({ equipmentId: 'eq-smith', switchedFromHistory: false });
    expect(previousFor(switched.exercises[0]!, squat.sets[1]!.id)).toBeNull();
    // What was already typed stays.
    expect(switched.exercises[0]!.sets[0]).toMatchObject({ weightKg: 60, reps: 12 });

    const onSmith: PreviousSet[] = [{ weightKg: 80, reps: 9, rir: 2, equipment: 'Smith', equipmentId: 'eq-smith' }];
    const loaded = setPrevious(switched, squat.key, onSmith, null);
    expect(previousFor(loaded.exercises[0]!, squat.sets[1]!.id)).toMatchObject({ weightKg: 80, reps: 9 });
    expect(loaded.exercises[0]!.sets[0]).toMatchObject({ weightKg: 60, reps: 12 });
  });
});

describe('toSessionPayload', () => {
  it('numbers sets, snapshots targets and applies assistance and skips', () => {
    let draft = build({ pull_up: [{ weightKg: -20, reps: 6, rir: 1 }], hack_squat: [{ weightKg: 100, reps: 10, rir: 2 }] });
    const [squat, pullUps, raise] = draft.exercises;
    draft = toggleSetCompleted(draft, squat!.key, squat!.sets[0]!.id, NOW);
    draft = toggleSkipped(draft, squat!.key);
    draft = updateSet(draft, pullUps!.key, pullUps!.sets[0]!.id, { rir: 1 });
    draft = toggleSetCompleted(draft, pullUps!.key, pullUps!.sets[0]!.id, NOW);
    draft = addSet(draft, raise!.key, 'warm', true);

    const payload = toSessionPayload(draft, '2026-12-01T11:00:00.000Z', 'mutation');
    expect(payload).toMatchObject({ id: 'session', mutation_id: 'mutation', day_label: 'A', completed_at: '2026-12-01T11:00:00.000Z' });
    expect(payload.sets).toHaveLength(13);
    expect(new Set(payload.sets.map((s) => `${s.exercise_position}/${s.set_number}`)).size).toBe(13);

    const squatSet = payload.sets.find((s) => s.exercise_position === 1 && s.set_number === 1)!;
    expect(squatSet).toMatchObject({ completed: false, weight_kg: 100 });
    expect(squatSet.target_snapshot).toMatchObject({ skipped: true, reps_min: 8, reps_max: 12, rest_seconds: 180 });

    const pullUpSet = payload.sets.find((s) => s.exercise_position === 2 && s.set_number === 1)!;
    expect(pullUpSet).toMatchObject({ completed: true, weight_kg: -20, reps: 6, rir: 1, weight_convention: 'added_load', exercise_name: 'Pull-Ups' });

    expect(payload.sets.find((s) => s.exercise_position === 3 && s.set_number === 1)).toMatchObject({ id: 'warm', warmup: true });
  });

  it('turns assistance off explicitly', () => {
    const draft = build({ pull_up: [{ weightKg: -20, reps: 6, rir: 1 }] });
    const pullUps = draft.exercises[1]!;
    const loaded = toggleSetCompleted(setAssisted(draft, pullUps.key, false), pullUps.key, pullUps.sets[0]!.id, NOW);
    expect(toSessionPayload(loaded, null, 'm').sets.find((s) => s.exercise_position === 2)!.weight_kg).toBe(20);
    expect(setAssisted(draft, draft.exercises[0]!.key, true).exercises[0]!.assisted).toBe(false);
  });
});

describe('previous values', () => {
  const row = (over: object) => ({
    exerciseId: 'hack_squat', weightConvention: 'machine', setNumber: 1, weightKg: 100, reps: 10, rir: 2,
    completedAt: '2026-11-20T10:00:00.000Z', ...over,
  });

  it('groups server rows by exercise in set order', () => {
    const grouped = previousFromServer([row({ setNumber: 2, reps: 9 }), row({}), row({ exerciseId: 'rdl', weightConvention: 'total' })]);
    expect(grouped.get('hack_squat')!.sets.map((s) => s.reps)).toEqual([10, 9]);
    expect(grouped.get('rdl')!.weightConvention).toBe('total');
  });

  it('takes completed working sets from a finished payload only', () => {
    let draft = build({ hack_squat: [{ weightKg: 100, reps: 10, rir: 2 }] });
    const squat = draft.exercises[0]!;
    draft = toggleSetCompleted(draft, squat.key, squat.sets[0]!.id, NOW);
    draft = addSet(draft, squat.key, 'warm', true);
    expect(previousFromPayload(toSessionPayload(draft, null, 'm')).size).toBe(0);
    const previous = previousFromPayload(toSessionPayload(draft, '2026-12-01T11:00:00.000Z', 'm'));
    expect([...previous.keys()]).toEqual(['hack_squat']);
    expect(previous.get('hack_squat')).toEqual({
      weightConvention: 'machine', completedAt: '2026-12-01T11:00:00.000Z', sets: [{ weightKg: 100, reps: 10, rir: null, rirUnknown: false, equipment: null, equipmentId: null, durationSeconds: null }],
    });
  });

  it('prefers the newer source and ignores other weight conventions', () => {
    const server = { weightConvention: 'machine', completedAt: '2026-11-20T10:00:00.000Z', sets: [] };
    const local = { weightConvention: 'machine', completedAt: '2026-12-01T11:00:00.000Z', sets: [] };
    expect(pickPrevious('machine', server, local)).toBe(local);
    expect(pickPrevious('machine', { ...local, completedAt: '2026-12-02T00:00:00.000Z' }, local)).not.toBe(local);
    expect(pickPrevious('machine', server, null)).toBe(server);
    expect(pickPrevious('total', server, local)).toBeNull();
    expect(pickPrevious('machine', { ...server, weightConvention: 'total' }, local)).toBe(local);
    expect(pickPrevious('machine', undefined, undefined)).toBeNull();
  });
});

describe('timed exercises', () => {
  const holdDay: PlanDay = {
    ...day,
    exercises: [planExercise({ exerciseId: 'back_extension_hold', name: 'Hold', weightConvention: 'added_load', trackingType: 'duration', repsMin: 30, repsMax: 60 })],
  };
  const start = (previous: PreviousSet[] = []) =>
    createDraft({ id: 's', userId: 'u', day: holdDay, startedAt: '2026-12-01T10:00:00.000Z', previous: new Map([['back_extension_hold', previous]]), newId: () => crypto.randomUUID() });

  it('need seconds, not repetitions, and a load is optional', () => {
    let draft = start();
    const hold = draft.exercises[0]!;
    const first = hold.sets[0]!;
    expect(hold).toMatchObject({ trackingType: 'duration', target: { repsMin: 30, repsMax: 60 } });
    expect(canComplete(hold, first)).toBe(false);
    draft = updateSet(draft, hold.key, first.id, { reps: 10 });
    expect(canComplete(draft.exercises[0]!, draft.exercises[0]!.sets[0]!)).toBe(false);
    draft = updateSet(draft, hold.key, first.id, { reps: null, durationSeconds: 45 });
    expect(canComplete(draft.exercises[0]!, draft.exercises[0]!.sets[0]!)).toBe(true);

    draft = toggleSetCompleted(draft, hold.key, first.id, NOW);
    expect(draft.exercises[0]!.sets[0]).toMatchObject({ completed: true, durationSeconds: 45, reps: null, weightKg: 0 });
    expect(draft.timer).not.toBeNull();
    const payload = toSessionPayload(draft, '2026-12-01T11:00:00.000Z', 'm');
    expect(payload.sets[0]).toMatchObject({ tracking_type: 'duration', duration_seconds: 45, reps: null, weight_kg: 0, target_snapshot: { tracking_type: 'duration', reps_min: 30, reps_max: 60 } });
    expect(previousFromPayload(payload).get('back_extension_hold')!.sets[0]).toMatchObject({ durationSeconds: 45, reps: null });
  });

  it('adopt last time\'s seconds on a single tap and show them as seconds', () => {
    const previous: PreviousSet[] = [{ weightKg: 10, reps: null, rir: null, durationSeconds: 50 }, { weightKg: 10, reps: null, rir: null, durationSeconds: 40 }];
    const draft = start(previous);
    const hold = draft.exercises[0]!;
    expect(canComplete(hold, hold.sets[0]!)).toBe(true);
    const done = toggleSetCompleted(draft, hold.key, hold.sets[1]!.id, NOW);
    expect(done.exercises[0]!.sets[1]).toMatchObject({ weightKg: 10, durationSeconds: 40, completed: true });
    expect(formatPreviousSets(previous)).toBe('10 kg × 50 s / 40 s');
    expect(formatPreviousSets([{ weightKg: 0, reps: null, rir: null, durationSeconds: 60 }, { weightKg: null, reps: null, rir: null, durationSeconds: 45 }])).toBe('60 s / 45 s');
  });

  it('normal exercises ignore seconds, and swapping between the two kinds resets the target range', () => {
    let draft = build();
    const squat = draft.exercises[0]!;
    draft = updateSet(draft, squat.key, squat.sets[0]!.id, { weightKg: 100, reps: 10, durationSeconds: 30 });
    draft = toggleSetCompleted(draft, squat.key, squat.sets[0]!.id, NOW);
    expect(toSessionPayload(draft, null, 'm').sets[0]).toMatchObject({ tracking_type: 'reps', reps: 10, duration_seconds: null });

    const swapped = substituteExercise(draft, squat.key, { id: 'back_extension_hold', name: 'Hold', primaryMuscle: 'lower_back', weightConvention: 'added_load', trackingType: 'duration' }, []);
    expect(swapped.exercises[0]).toMatchObject({ trackingType: 'duration', target: { sets: 3, repsMin: 30, repsMax: 60 } });
    const back = substituteExercise(swapped, squat.key, { id: 'leg_press', name: 'Leg Press', primaryMuscle: 'quadriceps', weightConvention: 'machine' }, []);
    expect(back.exercises[0]).toMatchObject({ trackingType: 'reps', target: { repsMin: 8, repsMax: 12 } });
  });
});

describe('holds', () => {
  const hold = planExercise({ exerciseId: 'back_extension_hold', name: 'Hold', weightConvention: 'added_load', trackingType: 'duration', repsMin: 30, repsMax: 60 });
  const start = (previous: PreviousSet[]) =>
    createDraft({ id: 's', userId: 'u', day: { ...day, exercises: [hold] }, startedAt: '2026-12-01T10:00:00.000Z', previous: new Map([['back_extension_hold', previous]]), newId: () => crypto.randomUUID() });

  it('are never assisted: the switch is not offered for them', () => {
    const negative: PreviousSet[] = [{ weightKg: -10, reps: null, rir: null, durationSeconds: 30 }];
    const draft = start(negative);
    const key = draft.exercises[0]!.key;
    expect(draft.exercises[0]!.assisted).toBe(false);
    expect(setAssisted(draft, key, true).exercises[0]!.assisted).toBe(false);
    expect(setPrevious(draft, key, negative, null).exercises[0]!.assisted).toBe(false);
  });
});

describe('adding an exercise during the workout', () => {
  const legPress = { id: 'leg_press', name: 'Leg Press', primaryMuscle: 'quadriceps', weightConvention: 'machine' as const };
  const hold = { id: 'back_extension_hold', name: 'Hold', primaryMuscle: 'lower_back', weightConvention: 'added_load' as const, trackingType: 'duration' as const };
  let n = 0;
  const newId = () => `added-${++n}`;

  it('takes the prescription from the plan, otherwise the default', () => {
    expect(targetFor([day], { id: 'hack_squat' })).toEqual({ sets: 3, repsMin: 8, repsMax: 12, rirMin: 2, rirMax: 3, restSeconds: 180 });
    // The first half of a superset has no rest in the plan; alone it gets one.
    expect(targetFor([day], { id: 'lateral_raise' }).restSeconds).toBe(120);
    expect(targetFor([day], legPress)).toEqual({ sets: 3, repsMin: 8, repsMax: 12, rirMin: 1, rirMax: 2, restSeconds: 120 });
    expect(targetFor([], hold)).toMatchObject({ sets: 3, repsMin: 30, repsMax: 60 });
  });

  it('appends it with empty sets, last time\'s numbers and the machine, for this workout only', () => {
    const empty = createDraft({ id: 's', userId: 'u', day: { id: 'free', label: 'Volný', position: 0, exercises: [] }, startedAt: '2026-12-01T10:00:00.000Z', previous: new Map(), newId });
    expect(empty.exercises).toEqual([]);
    expect(remainingSetCount(empty)).toBe(0);

    const previous: PreviousSet[] = [{ weightKg: 150, reps: 10, rir: 2 }];
    let draft = addExercise(empty, { key: 'k1', exercise: legPress, target: targetFor([], legPress), previous, suggestion: { kind: 'increase', byKg: 2.5 }, defaultEquipment: { id: 'eq-press', name: 'Leg Press 45' }, newId });
    draft = addExercise(draft, { key: 'k2', exercise: hold, target: targetFor([], hold), previous: [], newId });
    expect(draft.exercises.map((e) => [e.key, e.name, e.sets.length, e.supersetKey, e.substitutedFrom])).toEqual([['k1', 'Leg Press', 3, null, null], ['k2', 'Hold', 3, null, null]]);
    expect(draft.exercises[0]).toMatchObject({ equipment: 'Leg Press 45', equipmentId: 'eq-press', suggestion: { kind: 'increase', byKg: 2.5 }, skipped: false });
    expect(previousFor(draft.exercises[0]!, draft.exercises[0]!.sets[0]!.id)).toMatchObject({ weightKg: 150, reps: 10 });
    expect(draft.exercises[1]).toMatchObject({ trackingType: 'duration', assisted: false, suggestion: null });

    // Logged and saved like any planned exercise.
    draft = toggleSetCompleted(draft, 'k1', draft.exercises[0]!.sets[0]!.id, NOW);
    const payload = toSessionPayload(draft, '2026-12-01T11:00:00.000Z', 'm');
    expect(payload.day_label).toBe('Volný');
    expect(payload.sets[0]).toMatchObject({ exercise_id: 'leg_press', exercise_position: 1, weight_kg: 150, reps: 10, completed: true, equipment_id: 'eq-press' });
    expect(payload.sets[3]).toMatchObject({ exercise_id: 'back_extension_hold', exercise_position: 2, tracking_type: 'duration' });
  });

  it('stops at the limit of exercises', () => {
    let draft = build();
    for (let i = 0; i < MAX_EXERCISES + 5; i++) draft = addExercise(draft, { key: `x${i}`, exercise: legPress, target: targetFor([], legPress), previous: [], newId });
    expect(draft.exercises.length).toBe(MAX_EXERCISES);
  });
});

