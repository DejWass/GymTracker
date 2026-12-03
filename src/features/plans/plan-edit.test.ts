import { describe, expect, it } from 'vitest';
import {
  addDay, addExercise, fromPlan, MAX_DAYS, moveDay, moveExercise, patchExercise, planProblem, removeDay, removeExercise, renameDay, setExerciseEquipment, toggleLink, toPayload,
} from './plan-edit';
import type { Plan, PlanExercise } from './types';

const planExercise = (over: Partial<PlanExercise>): PlanExercise => ({
  id: `row-${over.exerciseId}`, exerciseId: 'hack_squat', name: 'Hack Squat', primaryMuscle: 'quadriceps', weightConvention: 'machine',
  position: 1, sets: 3, repsMin: 8, repsMax: 12, rirMin: 2, rirMax: 3, restSeconds: 180, supersetKey: null, ...over,
});

const plan: Plan = {
  id: 'p', name: 'Plan',
  days: [
    {
      id: 'd1', label: 'A', position: 1,
      exercises: [
        planExercise({}),
        planExercise({ exerciseId: 'lateral_raise', name: 'Lateral Raise', restSeconds: 0, supersetKey: 'shoulders' }),
        planExercise({ exerciseId: 'rear_fly', name: 'Rear Fly', restSeconds: 120, supersetKey: 'shoulders' }),
      ],
    },
    { id: 'd2', label: 'B', position: 2, exercises: [planExercise({ exerciseId: 'rdl', name: 'RDL' })] },
  ],
};

const keys = () => {
  let n = 0;
  return () => `k${++n}`;
};
const edit = () => fromPlan(plan, keys());

describe('plan editing', () => {
  it('round-trips a plan, supersets included', () => {
    const days = edit();
    expect(days[0]!.exercises.map((e) => e.linkNext)).toEqual([false, true, false]);
    const payload = toPayload(days);
    expect(payload.map((d) => d.label)).toEqual(['A', 'B']);
    expect(payload[0]!.exercises.map((e) => [e.exercise_id, e.rest_seconds, e.superset_key])).toEqual([
      ['hack_squat', 180, null],
      ['lateral_raise', 0, 'superset-1'],
      ['rear_fly', 120, 'superset-1'],
    ]);
  });

  it('linking gives neighbours one key and takes the rest from the first; unlinking restores a rest', () => {
    let days = edit();
    const [squat, raise, fly] = days[0]!.exercises;
    days = toggleLink(days, days[0]!.key, squat!.key);
    // Three in a row are one superset.
    expect(toPayload(days)[0]!.exercises.map((e) => [e.rest_seconds, e.superset_key])).toEqual([[0, 'superset-1'], [0, 'superset-1'], [120, 'superset-1']]);

    days = toggleLink(days, days[0]!.key, raise!.key);
    expect(toPayload(days)[0]!.exercises.map((e) => [e.rest_seconds, e.superset_key])).toEqual([[0, 'superset-1'], [120, 'superset-1'], [120, null]]);

    // A link on the last exercise has nothing to link to.
    days = toggleLink(days, days[0]!.key, fly!.key);
    expect(toPayload(days)[0]!.exercises[2]).toMatchObject({ rest_seconds: 120, superset_key: null });
  });

  it('adds, removes and reorders days and exercises', () => {
    let days = edit();
    days = addDay(days, 'new');
    expect(days.map((d) => d.label)).toEqual(['A', 'B', 'C']);
    days = renameDay(days, 'new', 'Nohy');
    days = addExercise(days, 'new', { id: 'leg_press', name: 'Leg Press', primaryMuscle: 'quadriceps' }, 'e1');
    expect(days[2]!.exercises[0]).toMatchObject({ exerciseId: 'leg_press', sets: 3, repsMin: 8, repsMax: 12, rirMin: 1, rirMax: 2, restSeconds: 120 });
    days = moveDay(days, 'new', -1);
    expect(days.map((d) => d.label)).toEqual(['A', 'Nohy', 'B']);
    expect(moveDay(days, days[0]!.key, -1).map((d) => d.label)).toEqual(['A', 'Nohy', 'B']);

    const first = days[0]!;
    days = moveExercise(days, first.key, first.exercises[0]!.key, 1);
    expect(days[0]!.exercises.map((e) => e.exerciseId)).toEqual(['lateral_raise', 'hack_squat', 'rear_fly']);
    days = removeExercise(days, first.key, first.exercises[0]!.key);
    expect(days[0]!.exercises.map((e) => e.exerciseId)).toEqual(['lateral_raise', 'rear_fly']);
    days = removeDay(days, 'new');
    expect(days.map((d) => d.label)).toEqual(['A', 'B']);

    let many = edit();
    for (let i = 0; i < 20; i++) many = addDay(many, `d${i}`);
    expect(many).toHaveLength(MAX_DAYS);
    expect(new Set(many.map((d) => d.label)).size).toBe(MAX_DAYS);
  });

  it('keeps the prescription within what the database accepts', () => {
    const days = edit();
    const day = days[0]!;
    const key = day.exercises[0]!.key;
    const patched = (patch: Parameters<typeof patchExercise>[3]) => patchExercise(days, day.key, key, patch)[0]!.exercises[0]!;
    expect(patched({ sets: 0 }).sets).toBe(1);
    expect(patched({ sets: 99 }).sets).toBe(20);
    // Pushing one end of a range past the other drags the other along.
    expect(patched({ repsMin: 15 })).toMatchObject({ repsMin: 15, repsMax: 15 });
    expect(patched({ repsMax: 5 })).toMatchObject({ repsMin: 5, repsMax: 5 });
    expect(patched({ rirMin: 5 })).toMatchObject({ rirMin: 5, rirMax: 5 });
    expect(patched({ rirMax: 0 })).toMatchObject({ rirMin: 0, rirMax: 0 });
    expect(patched({ rirMax: 99 }).rirMax).toBe(10);
    expect(patched({ restSeconds: 5000 }).restSeconds).toBe(900);
    expect(patched({ repsMax: 500 }).repsMax).toBe(100);
  });

  it('a timed exercise gets a target in seconds', () => {
    let days = addExercise(edit(), edit()[0]!.key, { id: 'x', name: 'x', primaryMuscle: 'abs' }, 'never');
    days = edit();
    const day = days[0]!;
    days = addExercise(days, day.key, { id: 'back_extension_hold', name: 'Hold', primaryMuscle: 'lower_back', trackingType: 'duration' }, 'hold');
    const hold = () => days[0]!.exercises.at(-1)!;
    expect(hold()).toMatchObject({ trackingType: 'duration', repsMin: 30, repsMax: 60 });
    days = patchExercise(days, day.key, 'hold', { repsMax: 120 });
    expect(hold().repsMax).toBe(120);
    days = patchExercise(days, day.key, 'hold', { repsMin: 0 });
    expect(hold().repsMin).toBe(5);
    expect(toPayload(days)[0]!.exercises.at(-1)).toMatchObject({ exercise_id: 'back_extension_hold', reps_min: 5, reps_max: 120 });
  });

  it('carries the machine chosen for an exercise into the payload', () => {
    let days = edit();
    const day = days[0]!;
    const first = day.exercises[0]!;
    expect(toPayload(days)[0]!.exercises[0]!.equipment_id).toBeNull();
    days = setExerciseEquipment(days, day.key, first.key, { id: 'eq-1', name: 'Hack Squat' });
    expect(days[0]!.exercises[0]!.equipment).toEqual({ id: 'eq-1', name: 'Hack Squat' });
    expect(toPayload(days)[0]!.exercises.map((e) => e.equipment_id)).toEqual(['eq-1', ...day.exercises.slice(1).map(() => null)]);
    days = setExerciseEquipment(days, day.key, first.key, null);
    expect(toPayload(days)[0]!.exercises[0]!.equipment_id).toBeNull();
  });

  it('says why a plan cannot be saved', () => {
    const days = edit();
    expect(planProblem(days)).toBeNull();
    expect(planProblem([])).toMatch(/aspoň jeden den/);
    expect(planProblem(renameDay(days, days[1]!.key, ' a '))).toMatch(/jmenují stejně/);
    expect(planProblem(renameDay(days, days[1]!.key, '  '))).toMatch(/název/);
    // The name of a workout outside the plan cannot be a plan day.
    expect(planProblem(renameDay(days, days[1]!.key, ' volný '))).toMatch(/vyhrazený/);
    expect(planProblem(addDay(days, 'x'))).toBe('Den C nemá žádný cvik.');
  });
});
