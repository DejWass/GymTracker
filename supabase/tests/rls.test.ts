import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { anonClient, createUser, sessionPayload, withDb, type TestUser } from './helpers';

// alice owns a group, bob joins through an invite, carol is an outsider.
let alice: TestUser;
let bob: TestUser;
let carol: TestUser;
let groupId: string;

beforeAll(async () => {
  [alice, bob, carol] = await Promise.all([createUser('Alice'), createUser('Bob'), createUser(null)]);
  const { data, error } = await alice.client.from('groups').insert({ owner_id: alice.id, name: 'Club' }).select().single();
  if (error) throw error;
  groupId = data.id;
});

describe('new user', () => {
  it('gets a profile and an own copy of the default plan', async () => {
    const { data: profile } = await alice.client.from('profiles').select('*').eq('id', alice.id).single();
    expect(profile).toMatchObject({ display_name: 'Alice', share_progress: false });

    const { data: fallback } = await carol.client.from('profiles').select('display_name').eq('id', carol.id).single();
    expect(fallback?.display_name).toBe('Sportovec');

    const { data: plans } = await alice.client
      .from('workout_plans')
      .select('name, workout_plan_days(label, position, workout_plan_exercises(exercise_id, sets, position))');
    expect(plans).toHaveLength(1);
    const days = [...plans![0]!.workout_plan_days].sort((a, b) => a.position - b.position);
    expect(days.map((d) => d.label)).toEqual(['A', 'B', 'C']);
    const workingSets = days.map((d) => d.workout_plan_exercises.reduce((sum, e) => sum + e.sets, 0));
    expect(workingSets).toEqual([30, 27, 30]);
    const dayA = [...days[0]!.workout_plan_exercises].sort((a, b) => a.position - b.position);
    expect(dayA[0]!.exercise_id).toBe('incline_db_press');
    expect(dayA.at(-1)!.exercise_id).toBe('extension');
  });

  it('plans are independent per user', async () => {
    const { data: mine } = await alice.client.from('workout_plans').select('id, user_id');
    expect(mine!.every((p) => p.user_id === alice.id)).toBe(true);
    const { data: bobs } = await bob.client.from('workout_plans').select('id');
    expect(bobs).toHaveLength(1);
    expect(bobs![0]!.id).not.toBe(mine![0]!.id);
  });
});

describe('anonymous access', () => {
  it('cannot read tables or call RPCs', async () => {
    const anon = anonClient();
    for (const table of ['profiles', 'exercises', 'workout_sessions', 'groups', 'group_invites', 'equipment', 'equipment_favorites', 'exercise_equipment']) {
      const { data } = await anon.from(table).select('*').limit(1);
      expect(Array.isArray(data) && data.length > 0, table).toBe(false);
    }
    expect((await anon.rpc('is_member', { g: groupId })).error).not.toBeNull();
    expect((await anon.rpc('redeem_invite', { p_code: 'x' })).error).not.toBeNull();
    expect((await anon.rpc('save_session', { p_session: sessionPayload(), p_expected_revision: 0 })).error).not.toBeNull();
  });
});

describe('plans', () => {
  it('cannot be written for, or attached to, another user', async () => {
    const forgedOwner = await bob.client.from('workout_plans').insert({ user_id: alice.id, name: 'x' });
    expect(forgedOwner.error).not.toBeNull();

    // Forged foreign key: bob's own row pointing at alice's plan.
    const { data: alicePlan } = await alice.client.from('workout_plans').select('id').single();
    const forgedFk = await bob.client
      .from('workout_plan_days')
      .insert({ plan_id: alicePlan!.id, user_id: bob.id, label: 'X', position: 99 });
    expect(forgedFk.error).not.toBeNull();

    const { data: seen } = await bob.client.from('workout_plans').select('id').eq('id', alicePlan!.id);
    expect(seen).toEqual([]);
    const upd = await bob.client.from('workout_plans').update({ name: 'hacked' }).eq('id', alicePlan!.id).select();
    expect(upd.data ?? []).toEqual([]);
    const { data: still } = await alice.client.from('workout_plans').select('name').single();
    expect(still!.name).toBe('Full Body Club A/B/C');
  });

  it('exercise catalog is read-only', async () => {
    // Built-in ids only: a member's own exercise outlives their account with no author left.
    const { data } = await alice.client.from('exercises').select('id').not('id', 'like', 'custom\\_%');
    expect(data!.length).toBe(63);
    expect((await alice.client.from('exercises').insert({ id: 'x', name: 'x', primary_muscle: 'x', weight_convention: 'machine' })).error).not.toBeNull();
    const upd = await alice.client.from('exercises').update({ name: 'x' }).eq('id', 'rdl').select();
    expect(upd.data ?? []).toEqual([]);
  });
});

describe('own exercises and their machines', () => {
  const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;
  const custom = (owner: TestUser, over: Record<string, unknown> = {}) => ({
    id: `custom_${randomUUID()}`, name: unique('Landmine Press'), primary_muscle: 'chest', weight_convention: 'total', created_by: owner.id, ...over,
  });

  it('a member adds an exercise for everybody; only they can rename or delete it, built-ins stay fixed', async () => {
    const mine = custom(alice);
    expect((await alice.client.from('exercises').insert(mine)).error).toBeNull();
    expect((await carol.client.from('exercises').select('name, created_by').eq('id', mine.id)).data).toEqual([{ name: mine.name, created_by: alice.id }]);

    // Not in someone else's name, not into the built-in id space, not under a taken name, not with nonsense.
    expect((await bob.client.from('exercises').insert(custom(alice))).error).not.toBeNull();
    expect((await bob.client.from('exercises').insert(custom(bob, { id: 'my_squat' }))).error).not.toBeNull();
    expect((await bob.client.from('exercises').insert(custom(bob, { name: mine.name.toUpperCase() }))).error?.code).toBe('23505');
    expect((await bob.client.from('exercises').insert(custom(bob, { primary_muscle: 'ears' }))).error).not.toBeNull();
    expect((await bob.client.from('exercises').insert(custom(bob, { weight_convention: 'guess' }))).error).not.toBeNull();

    // Others cannot touch it; the author can fix the name and the muscle but not how the weight counts.
    expect((await bob.client.from('exercises').update({ name: unique('Stolen') }).eq('id', mine.id).select()).data ?? []).toEqual([]);
    expect((await bob.client.from('exercises').delete().eq('id', mine.id).select()).data ?? []).toEqual([]);
    expect((await alice.client.from('exercises').update({ weight_convention: 'machine' }).eq('id', mine.id)).error).not.toBeNull();
    expect((await alice.client.from('exercises').update({ created_by: bob.id }).eq('id', mine.id)).error).not.toBeNull();
    const renamed = unique('Landmine Press Kneeling');
    expect((await alice.client.from('exercises').update({ name: renamed, primary_muscle: 'front_delts' }).eq('id', mine.id).select()).data).toHaveLength(1);
    expect((await alice.client.from('exercises').delete().eq('id', 'rdl').select()).data ?? []).toEqual([]);
  });

  it('an exercise in use cannot be deleted; an unused one can', async () => {
    const hana = await createUser('Hana');
    const used = custom(hana);
    const unused = custom(hana);
    expect((await hana.client.from('exercises').insert([used, unused])).error).toBeNull();
    const plan = [{ label: 'A', exercises: [{ exercise_id: used.id, sets: 3, reps_min: 8, reps_max: 12, rir_min: 1, rir_max: 2, rest_seconds: 120, superset_key: null }] }];
    expect((await hana.client.rpc('save_plan', { p_days: plan })).error).toBeNull();

    expect((await hana.client.from('exercises').delete().eq('id', used.id)).error?.code).toBe('23503');
    expect((await hana.client.from('exercises').delete().eq('id', unused.id).select()).data).toHaveLength(1);
    // The account can go while the exercise stays for whoever else uses it.
    expect((await hana.client.rpc('delete_my_account')).error).toBeNull();
    expect((await alice.client.from('exercises').select('created_by').eq('id', used.id)).data).toEqual([{ created_by: null }]);
  });

  it('links between exercises and machines are shared; a member removes only their own', async () => {
    const machine = await alice.client.from('equipment').insert({ name: unique('Leg Press 45'), created_by: alice.id }).select().single();
    const id = machine.data!.id as string;
    const link = { exercise_id: 'leg_press', equipment_id: id };
    expect((await bob.client.from('exercise_equipment').insert({ ...link, created_by: alice.id })).error).not.toBeNull();
    expect((await bob.client.from('exercise_equipment').insert({ ...link, created_by: bob.id })).error).toBeNull();
    expect((await carol.client.from('exercise_equipment').select('exercise_id').eq('equipment_id', id)).data).toEqual([{ exercise_id: 'leg_press' }]);
    expect((await alice.client.from('exercise_equipment').delete().match(link).select()).data ?? []).toEqual([]);
    expect((await bob.client.from('exercise_equipment').update({ exercise_id: 'rdl' }).match(link)).error).not.toBeNull();

    // Deleting the machine takes its links along.
    expect((await alice.client.from('equipment').delete().eq('id', id).select()).data).toHaveLength(1);
    expect((await bob.client.from('exercise_equipment').select('exercise_id').eq('equipment_id', id)).data).toEqual([]);
  });
});

describe('assisted exercises', () => {
  it('store assistance as a non-negative weight; the old way of logging it keeps working', async () => {
    const ivo = await createUser('Ivo');
    const withWeight = (exercise: string, convention: string, weight: number) => {
      const payload = sessionPayload({ completed_at: new Date().toISOString() });
      payload.sets.forEach((s) => Object.assign(s, { exercise_id: exercise, exercise_name: exercise, weight_convention: convention, weight_kg: weight }));
      return payload;
    };
    expect((await ivo.client.rpc('save_session', { p_session: withWeight('assisted_pull_up', 'assisted_load', 30), p_expected_revision: 0 })).error).toBeNull();
    expect((await ivo.client.rpc('save_session', { p_session: withWeight('assisted_pull_up', 'assisted_load', 0), p_expected_revision: 0 })).error).toBeNull();
    expect((await ivo.client.rpc('save_session', { p_session: withWeight('assisted_pull_up', 'assisted_load', -5), p_expected_revision: 0 })).error).not.toBeNull();
    // Pull-ups logged with negative added load are untouched by the new convention.
    expect((await ivo.client.rpc('save_session', { p_session: withWeight('pull_up', 'added_load', -20), p_expected_revision: 0 })).error).toBeNull();
    expect((await ivo.client.rpc('save_session', { p_session: withWeight('pull_up', 'nonsense', 10), p_expected_revision: 0 })).error).not.toBeNull();
  });
});

describe('timed sets', () => {
  it('store seconds instead of repetitions and come back as last time\'s values', async () => {
    const jana = await createUser('Jana');
    const hold = (over: Record<string, unknown>) => {
      const payload = sessionPayload({ completed_at: new Date().toISOString() });
      payload.sets.forEach((s) =>
        Object.assign(s, { exercise_id: 'back_extension_hold', exercise_name: 'Isometric Back Extension Hold', weight_convention: 'added_load', weight_kg: 0, reps: null, rir: null, tracking_type: 'duration', duration_seconds: 45, ...over }),
      );
      return payload;
    };
    const good = hold({});
    expect((await jana.client.rpc('save_session', { p_session: good, p_expected_revision: 0 })).error).toBeNull();
    const stored = await jana.client.from('workout_sets').select('tracking_type, duration_seconds, reps').eq('session_id', good.id).limit(1);
    expect(stored.data).toEqual([{ tracking_type: 'duration', duration_seconds: 45, reps: null }]);
    const previous = await jana.client.rpc('previous_sets', { p_exercise_ids: ['back_extension_hold'] });
    expect(previous.data![0]).toMatchObject({ duration_seconds: 45, reps: null });

    // Seconds and repetitions never mix, and nonsense is refused.
    expect((await jana.client.rpc('save_session', { p_session: hold({ reps: 10 }), p_expected_revision: 0 })).error).not.toBeNull();
    expect((await jana.client.rpc('save_session', { p_session: hold({ duration_seconds: 0 }), p_expected_revision: 0 })).error).not.toBeNull();
    expect((await jana.client.rpc('save_session', { p_session: hold({ tracking_type: 'laps' }), p_expected_revision: 0 })).error).not.toBeNull();
    const repsWithSeconds = sessionPayload();
    Object.assign(repsWithSeconds.sets[0]!, { duration_seconds: 30 });
    expect((await jana.client.rpc('save_session', { p_session: repsWithSeconds, p_expected_revision: 0 })).error).not.toBeNull();
    // A payload from before timed sets existed is a normal workout.
    const old = sessionPayload();
    expect((await jana.client.rpc('save_session', { p_session: old, p_expected_revision: 0 })).error).toBeNull();
    expect((await jana.client.from('workout_sets').select('tracking_type').eq('session_id', old.id).limit(1)).data).toEqual([{ tracking_type: 'reps' }]);
  });

  it('how an exercise is tracked is set when it is added and cannot be changed', async () => {
    const { data } = await alice.client.from('exercises').select('id, tracking_type').in('id', ['back_extension', 'back_extension_hold']).order('id');
    expect(data).toEqual([{ id: 'back_extension', tracking_type: 'reps' }, { id: 'back_extension_hold', tracking_type: 'duration' }]);
    const plank = { id: `custom_${randomUUID()}`, name: `Plank ${randomUUID().slice(0, 8)}`, primary_muscle: 'abs', weight_convention: 'added_load', tracking_type: 'duration', created_by: alice.id };
    expect((await alice.client.from('exercises').insert(plank)).error).toBeNull();
    expect((await alice.client.from('exercises').update({ tracking_type: 'reps' }).eq('id', plank.id)).error).not.toBeNull();
    expect((await alice.client.from('exercises').insert({ ...plank, id: `custom_${randomUUID()}`, name: `${plank.name} 2`, tracking_type: 'forever' })).error).not.toBeNull();
  });
});

describe('secondary muscles', () => {
  it('are readable by members and written only by migrations', async () => {
    const read = await alice.client.from('exercises').select('id, secondary_muscles').eq('id', 'hack_squat').single();
    expect(read.error).toBeNull();
    expect(Array.isArray(read.data!.secondary_muscles)).toBe(true);

    // Not in the insert or update grants, even for an own exercise.
    const own = { id: `custom_${randomUUID()}`, name: `Press ${randomUUID().slice(0, 8)}`, primary_muscle: 'chest', weight_convention: 'per_hand', created_by: alice.id };
    expect((await alice.client.from('exercises').insert({ ...own, secondary_muscles: ['triceps'] })).error).not.toBeNull();
    expect((await alice.client.from('exercises').insert(own)).error).toBeNull();
    expect((await alice.client.from('exercises').update({ secondary_muscles: ['triceps'] }).eq('id', own.id)).error).not.toBeNull();
    expect((await alice.client.from('exercises').select('secondary_muscles').eq('id', own.id).single()).data).toEqual({ secondary_muscles: [] });
    expect((await anonClient().from('exercises').select('secondary_muscles').limit(1)).data ?? []).toEqual([]);

    // The table refuses an unknown muscle and the exercise's own primary one.
    await withDb(async (db) => {
      await expect(db.query("update public.exercises set secondary_muscles = array['knees'] where id = $1", [own.id])).rejects.toThrow(/exercises_secondary_muscles_check/);
      await expect(db.query("update public.exercises set secondary_muscles = array['chest'] where id = $1", [own.id])).rejects.toThrow(/exercises_secondary_muscles_check/);
      await db.query("update public.exercises set secondary_muscles = array['triceps', 'front_delts'] where id = $1", [own.id]);
    });
    expect((await bob.client.from('exercises').select('secondary_muscles').eq('id', own.id).single()).data).toEqual({ secondary_muscles: ['triceps', 'front_delts'] });
    // A member can still not move the primary muscle onto a secondary one.
    expect((await alice.client.from('exercises').update({ primary_muscle: 'triceps' }).eq('id', own.id)).error).not.toBeNull();
  });
});

describe('plan editing', () => {
  const exercise = (id: string, over: Record<string, unknown> = {}) => ({
    exercise_id: id, sets: 3, reps_min: 8, reps_max: 12, rir_min: 1, rir_max: 2, rest_seconds: 120, superset_key: null, ...over,
  });
  const planOf = async (user: TestUser) => {
    const { data } = await user.client
      .from('workout_plans')
      .select('user_id, workout_plan_days(label, position, user_id, workout_plan_exercises(exercise_id, position, sets, rest_seconds, superset_key, user_id))');
    expect(data).toHaveLength(1);
    return [...data![0]!.workout_plan_days]
      .sort((a, b) => a.position - b.position)
      .map((d) => ({ label: d.label, owner: d.user_id, exercises: [...d.workout_plan_exercises].sort((a, b) => a.position - b.position) }));
  };

  it('replaces the caller\'s own plan in one go and leaves everybody else\'s alone', async () => {
    const dana = await createUser('Dana');
    const before = await planOf(bob);
    const { error } = await dana.client.rpc('save_plan', {
      p_days: [
        { label: ' Push ', exercises: [exercise('bench_press', { sets: 4 }), exercise('db_lateral_raise', { rest_seconds: 0, superset_key: 's1' }), exercise('face_pull', { superset_key: 's1' })] },
        { label: 'Nohy', exercises: [exercise('back_squat')] },
      ],
    });
    expect(error).toBeNull();

    const saved = await planOf(dana);
    expect(saved.map((d) => d.label)).toEqual(['Push', 'Nohy']);
    expect(saved.every((d) => d.owner === dana.id && d.exercises.every((e) => e.user_id === dana.id))).toBe(true);
    expect(saved[0]!.exercises.map((e) => [e.exercise_id, e.position, e.sets, e.rest_seconds, e.superset_key])).toEqual([
      ['bench_press', 1, 4, 120, null],
      ['db_lateral_raise', 2, 3, 0, 's1'],
      ['face_pull', 3, 3, 120, 's1'],
    ]);
    expect(await planOf(bob)).toEqual(before);
  });

  it('rejects a broken plan as a whole: the old one stays', async () => {
    const eva = await createUser('Eva');
    const before = await planOf(eva);
    const broken = [
      [],
      [{ label: 'A', exercises: [] }],
      [{ label: '', exercises: [exercise('rdl')] }],
      [{ label: 'A', exercises: [exercise('rdl')] }, { label: 'a', exercises: [exercise('rdl')] }],
      [{ label: 'A', exercises: [exercise('no_such_exercise')] }],
      [{ label: 'A', exercises: [exercise('rdl', { sets: 0 })] }],
      [{ label: 'A', exercises: [exercise('rdl', { reps_min: 12, reps_max: 8 })] }],
      [{ label: 'A', exercises: [exercise('rdl')] }, { label: 'B', exercises: [exercise('rdl', { rest_seconds: 5000 })] }],
    ];
    for (const days of broken) {
      expect((await eva.client.rpc('save_plan', { p_days: days })).error, JSON.stringify(days)).not.toBeNull();
    }
    expect(await planOf(eva)).toEqual(before);
    expect((await anonClient().rpc('save_plan', { p_days: [{ label: 'A', exercises: [exercise('rdl')] }] })).error).not.toBeNull();
    expect((await anonClient().rpc('reset_plan')).error).not.toBeNull();
  });

  it('reset brings back the default plan and logged workouts keep their own prescription', async () => {
    const filip = await createUser('Filip');
    const fresh = await planOf(filip);
    const done = sessionPayload({ completed_at: new Date().toISOString() });
    expect((await filip.client.rpc('save_session', { p_session: done, p_expected_revision: 0 })).error).toBeNull();

    expect((await filip.client.rpc('save_plan', { p_days: [{ label: 'Jen jedno', exercises: [exercise('deadlift')] }] })).error).toBeNull();
    expect((await planOf(filip)).map((d) => d.label)).toEqual(['Jen jedno']);
    const sets = await filip.client.from('workout_sets').select('exercise_id, target_snapshot').eq('session_id', done.id);
    expect(sets.data).toHaveLength(3);
    expect(sets.data![0]).toMatchObject({ exercise_id: 'hack_squat', target_snapshot: { reps_min: 8, reps_max: 12 } });

    expect((await filip.client.rpc('reset_plan')).error).toBeNull();
    const strip = (plan: Awaited<ReturnType<typeof planOf>>) => plan.map((d) => ({ label: d.label, exercises: d.exercises.map((e) => [e.exercise_id, e.sets, e.rest_seconds, e.superset_key]) }));
    expect(strip(await planOf(filip))).toEqual(strip(fresh));
  });
});

describe('several plans', () => {
  const exercise = (id: string) => ({ exercise_id: id, sets: 3, reps_min: 8, reps_max: 12, rir_min: 1, rir_max: 2, rest_seconds: 120, superset_key: null });
  const plans = async (user: TestUser) => {
    const { data, error } = await user.client
      .from('workout_plans')
      .select('id, name, activated_at, workout_plan_days(label, position, workout_plan_exercises(exercise_id, position, user_id))')
      .order('created_at');
    expect(error).toBeNull();
    return data!.map((p) => ({
      id: p.id as string,
      name: p.name as string,
      activatedAt: p.activated_at as string | null,
      days: [...p.workout_plan_days].sort((a, b) => a.position - b.position).map((d) => `${d.label}:${[...d.workout_plan_exercises].sort((a, b) => a.position - b.position).map((e) => e.exercise_id).join(',')}`),
    }));
  };
  const active = async (user: TestUser) => (await user.client.rpc('active_plan_id')).data as string;

  it('a member who never switched keeps the plan they have as the active one', async () => {
    const gita = await createUser('Gita');
    const [original] = await plans(gita);
    expect(original!.activatedAt).toBeNull();
    expect(await active(gita)).toBe(original!.id);

    // New plans do not take over by themselves.
    const empty = await gita.client.rpc('create_plan', { p_name: '  Prázdný ' });
    expect(empty.error).toBeNull();
    const standard = await gita.client.rpc('create_plan', { p_name: 'Výchozí znovu', p_source: 'default' });
    const copy = await gita.client.rpc('create_plan', { p_name: 'Kopie', p_source: 'copy' });
    expect(standard.error ?? copy.error).toBeNull();
    expect(await active(gita)).toBe(original!.id);

    const all = await plans(gita);
    expect(all.map((p) => p.name)).toEqual([original!.name, 'Prázdný', 'Výchozí znovu', 'Kopie']);
    expect(all[1]!.days).toEqual([]);
    expect(all[2]!.days).toEqual(original!.days);
    expect(all[3]!.days).toEqual(original!.days);
    expect(original!.days.length).toBeGreaterThan(0);

    // Saving without a plan id goes to the active plan, with one to that plan only.
    expect((await gita.client.rpc('save_plan', { p_days: [{ label: 'Jen jedno', exercises: [exercise('deadlift')] }] })).error).toBeNull();
    expect((await gita.client.rpc('save_plan', { p_days: [{ label: 'Nohy', exercises: [exercise('back_squat')] }], p_plan_id: empty.data })).error).toBeNull();
    expect((await gita.client.rpc('reset_plan', { p_plan_id: copy.data })).error).toBeNull();
    const after = await plans(gita);
    expect(after.map((p) => p.days)).toEqual([['Jen jedno:deadlift'], ['Nohy:back_squat'], original!.days, original!.days]);
  });

  it('switching, renaming and deleting', async () => {
    const hugo = await createUser('Hugo');
    const [first] = await plans(hugo);
    const second = (await hugo.client.rpc('create_plan', { p_name: 'Druhý', p_source: 'default' })).data as string;
    const third = (await hugo.client.rpc('create_plan', { p_name: 'Třetí' })).data as string;

    expect((await hugo.client.rpc('activate_plan', { p_plan_id: second })).error).toBeNull();
    expect(await active(hugo)).toBe(second);
    expect((await plans(hugo)).find((p) => p.id === second)!.activatedAt).not.toBeNull();

    expect((await hugo.client.rpc('rename_plan', { p_plan_id: second, p_name: ' Síla ' })).error).toBeNull();
    // Names are unique per member, whatever the case; and not empty.
    expect((await hugo.client.rpc('rename_plan', { p_plan_id: third, p_name: 'síla' })).error?.code).toBe('23505');
    expect((await hugo.client.rpc('create_plan', { p_name: 'SÍLA' })).error?.code).toBe('23505');
    expect((await hugo.client.rpc('rename_plan', { p_plan_id: third, p_name: '   ' })).error).not.toBeNull();
    expect((await hugo.client.rpc('create_plan', { p_name: 'X', p_source: 'whatever' })).error).not.toBeNull();

    // Deleting the active plan hands over to the next in line, from now.
    expect((await hugo.client.rpc('delete_plan', { p_plan_id: second })).error).toBeNull();
    expect(await active(hugo)).toBe(first!.id);
    expect((await plans(hugo)).find((p) => p.id === first!.id)!.activatedAt).not.toBeNull();
    expect((await hugo.client.rpc('delete_plan', { p_plan_id: third })).error).toBeNull();
    // The last plan stays.
    expect((await hugo.client.rpc('delete_plan', { p_plan_id: first!.id })).error?.message).toContain('last_plan');
    expect((await plans(hugo)).map((p) => p.name)).toEqual([first!.name]);
  });

  it('at most ten plans per member', async () => {
    const ivo = await createUser('Ivo');
    for (let i = 2; i <= 10; i++) expect((await ivo.client.rpc('create_plan', { p_name: `Plán ${i}` })).error, `plan ${i}`).toBeNull();
    expect((await ivo.client.rpc('create_plan', { p_name: 'Plán 11' })).error?.message).toContain('too_many_plans');
    expect(await plans(ivo)).toHaveLength(10);
  });

  it('nobody reaches another member\'s plans, and nothing works signed out', async () => {
    const jana = await createUser('Jana');
    const karel = await createUser('Karel');
    const [hers] = await plans(jana);
    const before = await plans(jana);

    for (const call of [
      karel.client.rpc('activate_plan', { p_plan_id: hers!.id }),
      karel.client.rpc('rename_plan', { p_plan_id: hers!.id, p_name: 'Ukradený' }),
      karel.client.rpc('delete_plan', { p_plan_id: hers!.id }),
      karel.client.rpc('reset_plan', { p_plan_id: hers!.id }),
      karel.client.rpc('save_plan', { p_days: [{ label: 'A', exercises: [exercise('rdl')] }], p_plan_id: hers!.id }),
      karel.client.rpc('create_plan', { p_name: 'Opsaný', p_source: 'copy', p_copy_from: hers!.id }),
    ]) {
      expect((await call).error?.message).toContain('plan_not_found');
    }
    expect(await plans(jana)).toEqual(before);
    expect((await plans(karel)).map((p) => p.name)).not.toContain('Opsaný');
    expect((await karel.client.from('workout_plans').select('id').eq('id', hers!.id)).data).toEqual([]);
    expect((await karel.client.from('workout_plans').update({ activated_at: new Date().toISOString() }).eq('id', hers!.id).select()).data).toEqual([]);

    const anon = anonClient();
    for (const call of [
      anon.rpc('active_plan_id'),
      anon.rpc('create_plan', { p_name: 'X' }),
      anon.rpc('activate_plan', { p_plan_id: hers!.id }),
      anon.rpc('rename_plan', { p_plan_id: hers!.id, p_name: 'X' }),
      anon.rpc('delete_plan', { p_plan_id: hers!.id }),
      anon.rpc('reset_plan', { p_plan_id: hers!.id }),
      anon.rpc('fill_plan_from_default', { p_plan: hers!.id, p_uid: jana.id }),
    ]) {
      expect((await call).error).not.toBeNull();
    }
    // The helper that copies the template is not callable by members either.
    expect((await karel.client.rpc('fill_plan_from_default', { p_plan: hers!.id, p_uid: jana.id })).error).not.toBeNull();
    expect(await plans(jana)).toEqual(before);
  });
});

describe('plan machine and member settings', () => {
  const exercise = (id: string, equipment_id: string | null) => ({ exercise_id: id, sets: 3, reps_min: 8, reps_max: 12, rir_min: 1, rir_max: 2, rest_seconds: 120, superset_key: null, equipment_id });
  const machinesOf = async (user: TestUser) => {
    const { data, error } = await user.client.from('workout_plans').select('name, workout_plan_days(workout_plan_exercises(exercise_id, equipment_id))').order('created_at');
    expect(error).toBeNull();
    return data!.map((p) => [p.name, ...p.workout_plan_days.flatMap((d) => d.workout_plan_exercises.map((e) => `${e.exercise_id}:${e.equipment_id ?? '-'}`)).sort()]);
  };

  it('a plan keeps the machine chosen for an exercise; a copy carries it, a deleted machine clears it', async () => {
    const lada = await createUser('Lada');
    const machine = (await lada.client.from('equipment').insert({ name: `Smith ${randomUUID().slice(0, 8)}`, created_by: lada.id }).select('id').single()).data!.id as string;
    const days = [{ label: 'A', exercises: [exercise('back_squat', machine), exercise('rdl', null), exercise('deadlift', randomUUID())] }];
    expect((await lada.client.rpc('save_plan', { p_days: days })).error).toBeNull();
    // A machine that does not exist is dropped, the rest of the plan is saved.
    const [[name, ...saved]] = (await machinesOf(lada)) as [string[]];
    expect(saved).toEqual([`back_squat:${machine}`, 'deadlift:-', 'rdl:-']);

    expect((await lada.client.rpc('create_plan', { p_name: 'Kopie', p_source: 'copy' })).error).toBeNull();
    expect(await machinesOf(lada)).toEqual([[name, ...saved], ['Kopie', ...saved]]);

    // The previous version of the app sends no machine: saving then clears it.
    expect((await lada.client.rpc('delete_plan', { p_plan_id: (await lada.client.from('workout_plans').select('id').eq('name', 'Kopie').single()).data!.id })).error).toBeNull();
    expect((await lada.client.from('equipment').delete().eq('id', machine).select()).data).toHaveLength(1);
    expect((await machinesOf(lada))[0]!.slice(1)).toEqual(['back_squat:-', 'deadlift:-', 'rdl:-']);
    expect((await lada.client.rpc('save_plan', { p_days: [{ label: 'A', exercises: [exercise('rdl', 'not-a-uuid')] }] })).error).not.toBeNull();
  });

  it('bodyweight is kept privately: only its owner reads or writes it', async () => {
    const mila = await createUser('Mila');
    const nora = await createUser('Nora');
    expect((await mila.client.from('member_settings').select('bodyweight_kg').eq('user_id', mila.id).maybeSingle()).data).toBeNull();
    expect((await mila.client.from('member_settings').upsert({ user_id: mila.id, bodyweight_kg: 82.5 }, { onConflict: 'user_id' })).error).toBeNull();
    expect((await mila.client.from('member_settings').upsert({ user_id: mila.id, bodyweight_kg: 83 }, { onConflict: 'user_id' })).error).toBeNull();
    expect((await mila.client.from('member_settings').select('bodyweight_kg').eq('user_id', mila.id).single()).data).toEqual({ bodyweight_kg: 83 });

    // The steps of the weight live in the same private row and leave the bodyweight alone; only an object is taken.
    expect((await mila.client.from('member_settings').upsert({ user_id: mila.id, weight_steps: { hack_squat: 5 } }, { onConflict: 'user_id' })).error).toBeNull();
    expect((await mila.client.from('member_settings').select('bodyweight_kg, weight_steps').eq('user_id', mila.id).single()).data).toEqual({ bodyweight_kg: 83, weight_steps: { hack_squat: 5 } });
    expect((await mila.client.from('member_settings').update({ weight_steps: [5] }).eq('user_id', mila.id)).error).not.toBeNull();

    // Out of range, somebody else's row, and no row at all for an outsider or a visitor.
    expect((await mila.client.from('member_settings').update({ bodyweight_kg: 5 }).eq('user_id', mila.id)).error).not.toBeNull();
    expect((await nora.client.from('member_settings').insert({ user_id: mila.id, bodyweight_kg: 60 })).error).not.toBeNull();
    expect((await nora.client.from('member_settings').update({ bodyweight_kg: 60 }).eq('user_id', mila.id).select()).data).toEqual([]);
    expect((await nora.client.from('member_settings').delete().eq('user_id', mila.id).select()).data).toEqual([]);
    expect((await nora.client.from('member_settings').select('*')).data).toEqual([]);
    expect((await anonClient().from('member_settings').select('*')).data ?? []).toEqual([]);
    expect((await mila.client.from('member_settings').select('bodyweight_kg').eq('user_id', mila.id).single()).data).toEqual({ bodyweight_kg: 83 });

    // Goes with the account.
    expect((await mila.client.rpc('delete_my_account')).error).toBeNull();
    await withDb(async (db) => expect((await db.query('select 1 from public.member_settings where user_id = $1', [mila.id])).rowCount).toBe(0));
  });
});

describe('session save', () => {
  it('rejects direct table writes', async () => {
    const p = sessionPayload();
    const ins = await alice.client
      .from('workout_sessions')
      .insert({ id: p.id, user_id: alice.id, day_label: 'A', started_at: p.started_at });
    expect(ins.error).not.toBeNull();
  });

  it('is atomic, idempotent and revision checked', async () => {
    const p = sessionPayload();
    const first = await alice.client.rpc('save_session', { p_session: p, p_expected_revision: 0 });
    expect(first.error).toBeNull();
    expect(first.data).toBe(1);

    // Lost acknowledgement: same mutation replayed must not duplicate or conflict.
    const replay = await alice.client.rpc('save_session', { p_session: p, p_expected_revision: 0 });
    expect(replay.error).toBeNull();
    expect(replay.data).toBe(1);
    const { data: sets } = await alice.client.from('workout_sets').select('id').eq('session_id', p.id);
    expect(sets).toHaveLength(3);

    // Edit: drop a set, renumber, complete.
    const edited = { ...p, mutation_id: randomUUID(), completed_at: new Date().toISOString(), sets: p.sets.slice(1).map((s, i) => ({ ...s, set_number: i + 1 })) };
    const second = await alice.client.rpc('save_session', { p_session: edited, p_expected_revision: 1 });
    expect(second.error).toBeNull();
    expect(second.data).toBe(2);
    const { data: after } = await alice.client.from('workout_sets').select('set_number').eq('session_id', p.id).order('set_number');
    expect(after!.map((s) => s.set_number)).toEqual([1, 2]);

    // Stale device.
    const stale = await alice.client.rpc('save_session', { p_session: { ...p, mutation_id: randomUUID() }, p_expected_revision: 1 });
    expect(stale.error?.message).toBe('revision_conflict');

    // A failing set must roll back the whole save.
    const broken = { ...edited, mutation_id: randomUUID(), day_label: 'B', sets: [{ ...edited.sets[0], rir: 99 }] };
    const failed = await alice.client.rpc('save_session', { p_session: broken, p_expected_revision: 2 });
    expect(failed.error).not.toBeNull();
    const { data: intact } = await alice.client.from('workout_sessions').select('day_label, revision, workout_sets(id)').eq('id', p.id).single();
    expect(intact).toMatchObject({ day_label: 'A', revision: 2 });
    expect(intact!.workout_sets).toHaveLength(2);
  });

  it('cannot overwrite or delete another user\'s session', async () => {
    const p = sessionPayload();
    await alice.client.rpc('save_session', { p_session: p, p_expected_revision: 0 });
    const hijack = await bob.client.rpc('save_session', { p_session: { ...p, mutation_id: randomUUID() }, p_expected_revision: 1 });
    expect(hijack.error).not.toBeNull();
    await bob.client.rpc('delete_session', { p_id: p.id, p_expected_revision: 1 });
    const { data } = await alice.client.from('workout_sessions').select('user_id, revision').eq('id', p.id).single();
    expect(data).toEqual({ user_id: alice.id, revision: 1 });
  });

  it('a deleted session cannot be replayed from a stale queue', async () => {
    const p = sessionPayload();
    await alice.client.rpc('save_session', { p_session: p, p_expected_revision: 0 });
    expect((await alice.client.rpc('delete_session', { p_id: p.id, p_expected_revision: 1 })).error).toBeNull();
    expect((await alice.client.rpc('delete_session', { p_id: p.id, p_expected_revision: 1 })).error).toBeNull();
    const replay = await alice.client.rpc('save_session', { p_session: { ...p, mutation_id: randomUUID() }, p_expected_revision: 0 });
    expect(replay.error?.message).toBe('session_deleted');
    const { data } = await alice.client.from('workout_sessions').select('id').eq('id', p.id);
    expect(data).toEqual([]);
  });
});

describe('session delete', () => {
  it('checks the revision unless told not to, and tombstones ids it has never seen', async () => {
    const p = sessionPayload();
    await alice.client.rpc('save_session', { p_session: p, p_expected_revision: 0 });
    const stale = await alice.client.rpc('delete_session', { p_id: p.id, p_expected_revision: 7 });
    expect(stale.error?.message).toBe('revision_conflict');
    expect((await alice.client.rpc('delete_session', { p_id: p.id, p_expected_revision: null as unknown as number })).error).toBeNull();
    expect((await alice.client.from('workout_sessions').select('id').eq('id', p.id)).data).toEqual([]);

    // Deleted before the save ever arrived: the late save must not create the session.
    const late = sessionPayload();
    expect((await alice.client.rpc('delete_session', { p_id: late.id, p_expected_revision: null as unknown as number })).error).toBeNull();
    const arrival = await alice.client.rpc('save_session', { p_session: late, p_expected_revision: 0 });
    expect(arrival.error?.message).toBe('session_deleted');

    // Nobody can delete, or learn about, someone else's session this way.
    const mine = sessionPayload();
    await alice.client.rpc('save_session', { p_session: mine, p_expected_revision: 0 });
    await bob.client.rpc('delete_session', { p_id: mine.id, p_expected_revision: null as unknown as number });
    expect((await alice.client.from('workout_sessions').select('id').eq('id', mine.id)).data).toHaveLength(1);
    expect((await bob.client.from('deleted_sessions').select('id')).data).toEqual([]);
  });
});

describe('equipment', () => {
  const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;

  it('is one list for everybody; only the member who added a machine can change or delete it', async () => {
    const name = unique('Hammer Incline');
    const added = await alice.client.from('equipment').insert({ name, created_by: alice.id }).select().single();
    expect(added.error).toBeNull();
    const id = added.data!.id as string;

    // Readable by any signed-in member, including one outside every group.
    const seen = await carol.client.from('equipment').select('name').eq('id', id);
    expect(seen.data).toEqual([{ name }]);

    // Nobody can add in someone else's name, and names are unique whatever the case.
    expect((await bob.client.from('equipment').insert({ name: unique('Fake'), created_by: alice.id })).error).not.toBeNull();
    expect((await bob.client.from('equipment').insert({ name: name.toUpperCase(), created_by: bob.id })).error?.code).toBe('23505');
    expect((await bob.client.from('equipment').insert({ name: ' padded ', created_by: bob.id })).error).not.toBeNull();

    // Others cannot rename or delete it; the author cannot hand it over.
    expect((await bob.client.from('equipment').update({ name: unique('Stolen') }).eq('id', id).select()).data ?? []).toEqual([]);
    expect((await bob.client.from('equipment').delete().eq('id', id).select()).data ?? []).toEqual([]);
    expect((await alice.client.from('equipment').update({ created_by: bob.id }).eq('id', id)).error).not.toBeNull();
    const renamed = unique('Hammer Incline Press');
    expect((await alice.client.from('equipment').update({ name: renamed, manufacturer: 'Hammer Strength' }).eq('id', id).select()).data).toHaveLength(1);
    expect((await carol.client.from('equipment').select('name, manufacturer').eq('id', id)).data).toEqual([{ name: renamed, manufacturer: 'Hammer Strength' }]);
  });

  it('favourites are personal', async () => {
    const machine = await alice.client.from('equipment').insert({ name: unique('Smith'), created_by: alice.id }).select().single();
    const id = machine.data!.id as string;
    expect((await bob.client.from('equipment_favorites').insert({ user_id: bob.id, equipment_id: id })).error).toBeNull();
    expect((await bob.client.from('equipment_favorites').insert({ user_id: alice.id, equipment_id: id })).error).not.toBeNull();
    expect((await alice.client.from('equipment_favorites').select('equipment_id').eq('equipment_id', id)).data).toEqual([]);
    expect((await bob.client.from('equipment_favorites').select('equipment_id').eq('equipment_id', id)).data).toHaveLength(1);
    // Deleting the machine takes the stars with it.
    expect((await alice.client.from('equipment').delete().eq('id', id).select()).data).toHaveLength(1);
    expect((await bob.client.from('equipment_favorites').select('equipment_id').eq('equipment_id', id)).data).toEqual([]);
  });

  it('sets link to the machine, survive its deletion and tolerate an id that no longer exists', async () => {
    const gina = await createUser('Gina');
    const name = unique('Hack');
    const machine = await gina.client.from('equipment').insert({ name, created_by: gina.id }).select().single();
    const id = machine.data!.id as string;

    const done = sessionPayload({ completed_at: new Date().toISOString() });
    done.sets.forEach((s) => Object.assign(s, { equipment: name, equipment_id: id }));
    // A machine deleted while the workout waited in the phone's queue.
    Object.assign(done.sets[2]!, { equipment: 'Gone', equipment_id: randomUUID() });
    const saved = await gina.client.rpc('save_session', { p_session: done, p_expected_revision: 0 });
    expect(saved.error).toBeNull();

    const sets = () => gina.client.from('workout_sets').select('set_number, equipment, equipment_id').eq('session_id', done.id).order('set_number');
    expect((await sets()).data).toEqual([
      { set_number: 1, equipment: name, equipment_id: id },
      { set_number: 2, equipment: name, equipment_id: id },
      { set_number: 3, equipment: 'Gone', equipment_id: null },
    ]);
    const previous = await gina.client.rpc('previous_sets', { p_exercise_ids: ['hack_squat'] });
    expect(previous.data![0]).toMatchObject({ equipment: name, equipment_id: id });

    // History keeps the name; only the link goes.
    expect((await gina.client.from('equipment').delete().eq('id', id).select()).data).toHaveLength(1);
    expect((await sets()).data![0]).toEqual({ set_number: 1, equipment: name, equipment_id: null });

    // The account can still be deleted while its machines stay for the others.
    const kept = await gina.client.from('equipment').insert({ name: unique('Stays'), created_by: gina.id }).select().single();
    expect((await gina.client.rpc('delete_my_account')).error).toBeNull();
    const after = await alice.client.from('equipment').select('created_by').eq('id', kept.data!.id);
    expect(after.data).toEqual([{ created_by: null }]);
  });
});

describe('previous sets', () => {
  it('returns own latest completed working sets per exercise, never another member\'s', async () => {
    const frank = await createUser('Frank');
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
    const older = sessionPayload({ started_at: at(300), completed_at: at(240) });
    older.sets.forEach((s) => (s.weight_kg = 90));
    const newer = sessionPayload({ started_at: at(120), completed_at: at(60) });
    newer.sets[0]!.warmup = true;
    newer.sets[1]!.completed = false;
    newer.sets[2]!.weight_kg = 105;
    Object.assign(newer.sets[2]!, { rir: null, rir_unknown: true, equipment: ' Hammer Strength ' });
    newer.sets.push({ ...newer.sets[2]!, id: randomUUID(), set_number: 4, weight_kg: 70, drop_set: true } as (typeof newer.sets)[number]);
    const draft = sessionPayload({ started_at: at(30) });
    draft.sets.forEach((s) => (s.weight_kg = 999));
    for (const p of [older, newer, draft]) {
      const { error } = await frank.client.rpc('save_session', { p_session: p, p_expected_revision: 0 });
      if (error) throw error;
    }

    const { data, error } = await frank.client.rpc('previous_sets', { p_exercise_ids: ['hack_squat', 'rdl'] });
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data![0]).toMatchObject({ exercise_id: 'hack_squat', set_number: 3, weight_kg: 105, reps: 10, rir: null, rir_unknown: true, equipment: 'Hammer Strength' });

    // A number and "unknown" at once is rejected.
    const warmDrop = sessionPayload({ started_at: at(25) });
    Object.assign(warmDrop.sets[0]!, { warmup: true, drop_set: true });
    expect((await frank.client.rpc('save_session', { p_session: warmDrop, p_expected_revision: 0 })).error).not.toBeNull();
    const both = sessionPayload({ started_at: at(20) });
    Object.assign(both.sets[0]!, { rir: 2, rir_unknown: true });
    expect((await frank.client.rpc('save_session', { p_session: both, p_expected_revision: 0 })).error).not.toBeNull();

    const other = await carol.client.rpc('previous_sets', { p_exercise_ids: ['hack_squat'] });
    expect(other.data).toEqual([]);
    expect((await anonClient().rpc('previous_sets', { p_exercise_ids: ['hack_squat'] })).error).not.toBeNull();
  });
});

describe('groups and invites', () => {
  let code: string;

  it('invites are not readable and only the owner issues them', async () => {
    const issued = await alice.client.rpc('issue_invite', { p_group: groupId });
    expect(issued.error).toBeNull();
    code = issued.data as string;
    expect(code).toMatch(/^[0-9a-f]{32}$/);

    for (const user of [alice, bob, carol]) {
      const { data } = await user.client.from('group_invites').select('*');
      expect(data ?? []).toEqual([]);
    }
    expect((await bob.client.rpc('issue_invite', { p_group: groupId })).error).not.toBeNull();
    const stored = await withDb((db) => db.query('select code_hash from public.group_invites where group_id = $1', [groupId]));
    expect(stored.rows.every((r) => r.code_hash !== code)).toBe(true);
  });

  it('outsider cannot see the group or join without a valid code', async () => {
    expect((await carol.client.from('groups').select('id')).data).toEqual([]);
    const direct = await carol.client.from('group_members').insert({ group_id: groupId, user_id: carol.id });
    expect(direct.error).not.toBeNull();
    const wrong = await carol.client.rpc('redeem_invite', { p_code: 'f'.repeat(32) });
    expect(wrong.error).toBeNull();
    expect(wrong.data).toBeNull();
    expect((await carol.client.from('groups').select('id')).data).toEqual([]);
  });

  it('expired invite is rejected, valid invite joins', async () => {
    const expired = (await alice.client.rpc('issue_invite', { p_group: groupId })).data as string;
    await withDb((db) =>
      db.query(
        `update public.group_invites set expires_at = now() - interval '1 minute'
         where code_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`,
        [expired],
      ),
    );
    expect((await bob.client.rpc('redeem_invite', { p_code: expired })).data).toBeNull();
    expect((await bob.client.from('groups').select('id')).data).toEqual([]);

    const joined = await bob.client.rpc('redeem_invite', { p_code: code });
    expect(joined.data).toBe(groupId);
    expect((await bob.client.rpc('redeem_invite', { p_code: code })).data).toBe(groupId);
    const { data: members } = await alice.client.from('group_members').select('user_id').eq('group_id', groupId);
    expect(members).toEqual([{ user_id: bob.id }]);
  });

  it('members see each other\'s profiles, outsiders do not', async () => {
    const { data: bobSees } = await bob.client.from('profiles').select('id');
    expect(bobSees!.map((p) => p.id).sort()).toEqual([alice.id, bob.id].sort());
    const { data: carolSees } = await carol.client.from('profiles').select('id');
    expect(carolSees).toEqual([{ id: carol.id }]);
    const upd = await bob.client.from('profiles').update({ display_name: 'hacked' }).eq('id', alice.id).select();
    expect(upd.data ?? []).toEqual([]);
  });

  it('rate limits failed redemptions', async () => {
    const dave = await createUser('Dave');
    for (let i = 0; i < 5; i++) {
      expect((await dave.client.rpc('redeem_invite', { p_code: `bad-${i}` })).data).toBeNull();
    }
    // Even the valid code is refused while limited.
    expect((await dave.client.rpc('redeem_invite', { p_code: code })).data).toBeNull();
    expect((await dave.client.from('groups').select('id')).data).toEqual([]);
  });
});

describe('progress sharing', () => {
  const completed = sessionPayload({ completed_at: new Date().toISOString() });
  const draft = sessionPayload();

  beforeAll(async () => {
    for (const p of [completed, draft]) {
      const { error } = await alice.client.rpc('save_session', { p_session: p, p_expected_revision: 0 });
      if (error) throw error;
    }
  });

  const visibleTo = async (user: TestUser) => {
    const { data: sessions } = await user.client.from('workout_sessions').select('id').in('id', [completed.id, draft.id]);
    const { data: sets } = await user.client.from('workout_sets').select('id').in('session_id', [completed.id, draft.id]);
    return { sessions: sessions!.map((s) => s.id), sets: sets!.length };
  };

  it('is off by default', async () => {
    expect(await visibleTo(bob)).toEqual({ sessions: [], sets: 0 });
    expect(await visibleTo(carol)).toEqual({ sessions: [], sets: 0 });
  });

  it('opt-in shares completed sessions with group members only', async () => {
    await alice.client.from('profiles').update({ share_progress: true }).eq('id', alice.id);
    expect(await visibleTo(bob)).toEqual({ sessions: [completed.id], sets: 3 });
    expect(await visibleTo(carol)).toEqual({ sessions: [], sets: 0 });
  });

  it('revoking the toggle or the membership removes access immediately', async () => {
    await alice.client.from('profiles').update({ share_progress: false }).eq('id', alice.id);
    expect(await visibleTo(bob)).toEqual({ sessions: [], sets: 0 });

    await alice.client.from('profiles').update({ share_progress: true }).eq('id', alice.id);
    expect((await visibleTo(bob)).sessions).toEqual([completed.id]);
    // Owner removes bob.
    await alice.client.from('group_members').delete().eq('group_id', groupId).eq('user_id', bob.id);
    expect(await visibleTo(bob)).toEqual({ sessions: [], sets: 0 });
    expect((await bob.client.from('profiles').select('id')).data).toEqual([{ id: bob.id }]);
  });
});

describe('account deletion', () => {
  it('removes the user and all of their data', async () => {
    const erin = await createUser('Erin');
    const p = sessionPayload();
    await erin.client.rpc('save_session', { p_session: p, p_expected_revision: 0 });
    expect((await erin.client.rpc('delete_my_account')).error).toBeNull();
    const left = await withDb((db) =>
      db.query(
        `select (select count(*) from auth.users where id = $1)
              + (select count(*) from public.profiles where id = $1)
              + (select count(*) from public.workout_plans where user_id = $1)
              + (select count(*) from public.workout_sessions where user_id = $1)
              + (select count(*) from public.workout_sets where user_id = $1) as n`,
        [erin.id],
      ),
    );
    expect(Number(left.rows[0].n)).toBe(0);
  });
});
