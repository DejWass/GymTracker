-- Two additions asked for on 2026-12-03: a machine chosen in the plan, and the member's bodyweight
-- kept with the account instead of typed in at every workout.

-- The machine an exercise of the plan starts on. Optional; deleting the machine just clears it.
alter table public.workout_plan_exercises
  add column equipment_id uuid references public.equipment (id) on delete set null;

-- save_plan and create_plan as before, now carrying the machine. Same signatures, so the grants stay.
create or replace function public.save_plan(p_days jsonb, p_plan_id uuid default null) returns void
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

  select id into v_plan from public.workout_plans
  where user_id = v_uid and id = coalesce(p_plan_id, public.active_plan_id())
  for update;
  if v_plan is null then
    if p_plan_id is not null then
      raise exception 'plan_not_found' using errcode = 'P0002';
    end if;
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
      (day_id, user_id, exercise_id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key, equipment_id)
    select v_day_id, v_uid, x ->> 'exercise_id', ord::int,
           (x ->> 'sets')::int, (x ->> 'reps_min')::int, (x ->> 'reps_max')::int,
           (x ->> 'rir_min')::int, (x ->> 'rir_max')::int, (x ->> 'rest_seconds')::int,
           nullif(btrim(x ->> 'superset_key'), ''),
           -- A machine deleted in the meantime is dropped instead of failing the whole save.
           (select q.id from public.equipment q where q.id = nullif(btrim(x ->> 'equipment_id'), '')::uuid)
    from jsonb_array_elements(v_day -> 'exercises') with ordinality as t (x, ord);
  end loop;
end;
$$;

create or replace function public.create_plan(p_name text, p_source text default 'empty', p_copy_from uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan uuid;
  v_from uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_source is null or p_source not in ('empty', 'default', 'copy') then
    raise exception 'invalid_plan' using errcode = '22023';
  end if;

  -- One at a time per member, so the limit cannot be passed by two calls at once.
  perform 1 from public.profiles where id = v_uid for update;
  if (select count(*) from public.workout_plans where user_id = v_uid) >= 10 then
    raise exception 'too_many_plans' using errcode = '54000';
  end if;

  if p_source = 'copy' then
    select id into v_from from public.workout_plans
    where user_id = v_uid and id = coalesce(p_copy_from, public.active_plan_id());
    if v_from is null then
      raise exception 'plan_not_found' using errcode = 'P0002';
    end if;
  end if;

  insert into public.workout_plans (user_id, name) values (v_uid, btrim(coalesce(p_name, ''))) returning id into v_plan;

  if p_source = 'default' then
    perform public.fill_plan_from_default(v_plan, v_uid);
  elsif p_source = 'copy' then
    with days as (
      insert into public.workout_plan_days (plan_id, user_id, label, position)
      select v_plan, v_uid, d.label, d.position
      from public.workout_plan_days d where d.plan_id = v_from and d.user_id = v_uid
      returning id, position
    )
    insert into public.workout_plan_exercises
      (day_id, user_id, exercise_id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key, equipment_id)
    select days.id, v_uid, e.exercise_id, e.position, e.sets, e.reps_min, e.reps_max,
           e.rir_min, e.rir_max, e.rest_seconds, e.superset_key, e.equipment_id
    from public.workout_plan_days d
    join public.workout_plan_exercises e on e.day_id = d.id
    join days on days.position = d.position
    where d.plan_id = v_from and d.user_id = v_uid;
  end if;

  return v_plan;
end;
$$;

-- What only the member needs to know about themselves. Kept apart from profiles, which the members
-- of a shared group can read.
create table public.member_settings (
  user_id uuid primary key references public.profiles on delete cascade,
  bodyweight_kg numeric(5, 1) check (bodyweight_kg between 20 and 400),
  updated_at timestamptz not null default now()
);

alter table public.member_settings enable row level security;

create policy own_rows on public.member_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Stated explicitly: a hosted project may not grant API access to new tables by default.
revoke all on public.member_settings from anon;
grant select, insert, update, delete on public.member_settings to authenticated;
