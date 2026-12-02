-- Building one's own plan in the app: the whole plan is saved in one call, a reset brings back the
-- default, and the catalog gets the common exercises to build from.

-- Rotation ("next in line") goes by the day's label, so two days must not share one.
create unique index workout_plan_days_label_key on public.workout_plan_days (plan_id, lower(label));

-- Replaces the caller's plan with the given days, all or nothing. Runs with the caller's rights:
-- row level security keeps it to their own rows, table constraints validate the numbers.
-- Logged workouts are untouched: every set carries its own copy of the prescription.
create function public.save_plan(p_days jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan uuid;
  v_day jsonb;
  v_day_id uuid;
  v_position int := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if jsonb_typeof(p_days) is distinct from 'array' or jsonb_array_length(p_days) not between 1 and 14 then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;

  select id into v_plan from public.workout_plans where user_id = v_uid order by id limit 1 for update;
  if v_plan is null then
    insert into public.workout_plans (user_id, name) values (v_uid, 'Můj plán') returning id into v_plan;
  end if;

  delete from public.workout_plan_days where plan_id = v_plan;

  for v_day in select d from jsonb_array_elements(p_days) as t (d) loop
    v_position := v_position + 1;
    if jsonb_typeof(v_day -> 'exercises') is distinct from 'array'
       or jsonb_array_length(v_day -> 'exercises') not between 1 and 30 then
      raise exception 'invalid_plan' using errcode = '22023';
    end if;

    insert into public.workout_plan_days (plan_id, user_id, label, position)
    values (v_plan, v_uid, btrim(coalesce(v_day ->> 'label', '')), v_position)
    returning id into v_day_id;

    insert into public.workout_plan_exercises
      (day_id, user_id, exercise_id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key)
    select v_day_id, v_uid, x ->> 'exercise_id', ord::int,
           (x ->> 'sets')::int, (x ->> 'reps_min')::int, (x ->> 'reps_max')::int,
           (x ->> 'rir_min')::int, (x ->> 'rir_max')::int, (x ->> 'rest_seconds')::int,
           nullif(btrim(x ->> 'superset_key'), '')
    from jsonb_array_elements(v_day -> 'exercises') with ordinality as t (x, ord);
  end loop;
end;
$$;

-- Back to the default plan. The template is not readable by clients, hence SECURITY DEFINER;
-- it only ever touches the caller's own plan.
create function public.reset_plan() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select id into v_plan from public.workout_plans where user_id = v_uid order by id limit 1 for update;
  if v_plan is null then
    insert into public.workout_plans (user_id, name) values (v_uid, 'Full Body Club A/B/C') returning id into v_plan;
  end if;

  delete from public.workout_plan_days where plan_id = v_plan;

  with days as (
    insert into public.workout_plan_days (plan_id, user_id, label, position)
    select v_plan, v_uid, d.day_label, d.day_position
    from (select distinct day_label, day_position from public.default_plan_exercises) d
    returning id, label
  )
  insert into public.workout_plan_exercises
    (day_id, user_id, exercise_id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key)
  select days.id, v_uid, e.exercise_id, e.position, e.sets, e.reps_min, e.reps_max,
         e.rir_min, e.rir_max, e.rest_seconds, e.superset_key
  from public.default_plan_exercises e
  join days on days.label = e.day_label;
end;
$$;

revoke all on function public.save_plan(jsonb), public.reset_plan() from public, anon;
grant execute on function public.save_plan(jsonb), public.reset_plan() to authenticated;

-- Common exercises to build a plan from. Ids are stable: history hangs on them.
insert into public.exercises (id, name, primary_muscle, weight_convention) values
  ('bench_press', 'Bench Press', 'chest', 'total'),
  ('db_bench_press', 'Dumbbell Bench Press', 'chest', 'per_hand'),
  ('incline_bench_press', 'Incline Bench Press', 'chest', 'total'),
  ('machine_chest_press', 'Machine Chest Press', 'chest', 'machine'),
  ('pec_deck', 'Pec Deck', 'chest', 'machine'),
  ('dip', 'Dips', 'chest', 'added_load'),
  ('barbell_row', 'Barbell Row', 'upper_back', 'total'),
  ('db_row', 'Dumbbell Row', 'upper_back', 'per_hand'),
  ('tbar_row', 'T-Bar Row', 'upper_back', 'total'),
  ('machine_row', 'Machine Row', 'upper_back', 'machine'),
  ('chin_up', 'Chin-Ups', 'lats', 'added_load'),
  ('straight_arm_pulldown', 'Straight-Arm Pulldown', 'lats', 'machine'),
  ('face_pull', 'Face Pull', 'rear_delts', 'machine'),
  ('reverse_pec_deck', 'Reverse Pec Deck', 'rear_delts', 'machine'),
  ('overhead_press', 'Overhead Press', 'front_delts', 'total'),
  ('db_shoulder_press', 'Dumbbell Shoulder Press', 'front_delts', 'per_hand'),
  ('machine_shoulder_press', 'Machine Shoulder Press', 'front_delts', 'machine'),
  ('db_lateral_raise', 'Dumbbell Lateral Raise', 'lateral_delts', 'per_hand'),
  ('cable_lateral_raise', 'Cable Lateral Raise', 'lateral_delts', 'machine'),
  ('back_squat', 'Back Squat', 'quadriceps', 'total'),
  ('leg_extension', 'Leg Extension', 'quadriceps', 'machine'),
  ('bulgarian_split_squat', 'Bulgarian Split Squat', 'quadriceps', 'per_hand'),
  ('lunge', 'Walking Lunge', 'quadriceps', 'per_hand'),
  ('leg_curl', 'Seated Leg Curl', 'hamstrings', 'machine'),
  ('lying_leg_curl', 'Lying Leg Curl', 'hamstrings', 'machine'),
  ('deadlift', 'Deadlift', 'hamstrings', 'total'),
  ('hip_thrust', 'Hip Thrust', 'glutes', 'total'),
  ('seated_calf', 'Seated Calf Raise', 'calves', 'machine'),
  ('barbell_curl', 'Barbell Curl', 'biceps', 'total'),
  ('db_curl', 'Dumbbell Curl', 'biceps', 'per_hand'),
  ('hammer_curl', 'Hammer Curl', 'biceps', 'per_hand'),
  ('cable_curl', 'Cable Curl', 'biceps', 'machine'),
  ('preacher_curl', 'Preacher Curl', 'biceps', 'machine'),
  ('skull_crusher', 'Skull Crusher', 'triceps', 'total'),
  ('db_overhead_extension', 'Dumbbell Overhead Triceps Extension', 'triceps', 'per_hand'),
  ('hanging_leg_raise', 'Hanging Leg Raise', 'abs', 'added_load'),
  ('machine_crunch', 'Machine Crunch', 'abs', 'machine');
