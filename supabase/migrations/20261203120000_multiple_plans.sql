-- Several plans per member, one of them active.
--
-- No new table: workout_plans already allows many rows per member. The active plan is the one
-- activated last; a member who never switched keeps the plan they have (the oldest one), so nothing
-- changes for existing members and the previous version of the app keeps working.

alter table public.workout_plans
  add column created_at timestamptz not null default now(),
  -- When the member last switched to this plan. Null: never chosen explicitly.
  add column activated_at timestamptz;

-- A member tells their plans apart by name.
create unique index workout_plans_name_key on public.workout_plans (user_id, lower(name));

-- The caller's active plan: the one switched to last, otherwise the oldest.
create function public.active_plan_id() returns uuid
language sql stable security invoker set search_path = '' as $$
  select id from public.workout_plans
  where user_id = (select auth.uid())
  order by activated_at desc nulls last, created_at, id
  limit 1;
$$;

-- Copies the default A/B/C template into a plan. Callers have checked that the plan is the member's.
create function public.fill_plan_from_default(p_plan uuid, p_uid uuid) returns void
language sql security definer set search_path = '' as $$
  with days as (
    insert into public.workout_plan_days (plan_id, user_id, label, position)
    select p_plan, p_uid, d.day_label, d.day_position
    from (select distinct day_label, day_position from public.default_plan_exercises) d
    returning id, label
  )
  insert into public.workout_plan_exercises
    (day_id, user_id, exercise_id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key)
  select days.id, p_uid, e.exercise_id, e.position, e.sets, e.reps_min, e.reps_max,
         e.rir_min, e.rir_max, e.rest_seconds, e.superset_key
  from public.default_plan_exercises e
  join days on days.label = e.day_label;
$$;

-- Internal helper: never callable through the API.
revoke all on function public.fill_plan_from_default(uuid, uuid) from public, anon, authenticated;

-- save_plan and reset_plan now take the plan to work on; without it they work on the active one,
-- which is what the previous version of the app relies on.
drop function public.save_plan(jsonb);
drop function public.reset_plan();

-- Replaces one of the caller's plans with the given days, all or nothing. Runs with the caller's
-- rights: row level security keeps it to their own rows, table constraints validate the numbers.
-- Logged workouts are untouched: every set carries its own copy of the prescription.
create function public.save_plan(p_days jsonb, p_plan_id uuid default null) returns void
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
      (day_id, user_id, exercise_id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key)
    select v_day_id, v_uid, x ->> 'exercise_id', ord::int,
           (x ->> 'sets')::int, (x ->> 'reps_min')::int, (x ->> 'reps_max')::int,
           (x ->> 'rir_min')::int, (x ->> 'rir_max')::int, (x ->> 'rest_seconds')::int,
           nullif(btrim(x ->> 'superset_key'), '')
    from jsonb_array_elements(v_day -> 'exercises') with ordinality as t (x, ord);
  end loop;
end;
$$;

-- Back to the default days. The template is not readable by clients, hence SECURITY DEFINER;
-- it only ever touches a plan of the caller.
create function public.reset_plan(p_plan_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select id into v_plan from public.workout_plans
  where user_id = v_uid and id = coalesce(p_plan_id, public.active_plan_id())
  for update;
  if v_plan is null then
    if p_plan_id is not null then
      raise exception 'plan_not_found' using errcode = 'P0002';
    end if;
    insert into public.workout_plans (user_id, name) values (v_uid, 'Full Body Club A/B/C') returning id into v_plan;
  end if;

  delete from public.workout_plan_days where plan_id = v_plan;
  perform public.fill_plan_from_default(v_plan, v_uid);
end;
$$;

-- A new plan: empty, the default A/B/C, or a copy of another plan of the caller. It is not made
-- active; switching is a separate step. At most 10 plans per member.
create function public.create_plan(p_name text, p_source text default 'empty', p_copy_from uuid default null) returns uuid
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
      (day_id, user_id, exercise_id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key)
    select days.id, v_uid, e.exercise_id, e.position, e.sets, e.reps_min, e.reps_max,
           e.rir_min, e.rir_max, e.rest_seconds, e.superset_key
    from public.workout_plan_days d
    join public.workout_plan_exercises e on e.day_id = d.id
    join days on days.position = d.position
    where d.plan_id = v_from and d.user_id = v_uid;
  end if;

  return v_plan;
end;
$$;

create function public.rename_plan(p_plan_id uuid, p_name text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.workout_plans set name = btrim(coalesce(p_name, ''))
  where id = p_plan_id and user_id = (select auth.uid());
  if not found then
    raise exception 'plan_not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Switches to a plan. The rotation of its days starts over from this moment.
create function public.activate_plan(p_plan_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.workout_plans set activated_at = now()
  where id = p_plan_id and user_id = (select auth.uid());
  if not found then
    raise exception 'plan_not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- The last plan stays. Deleting the active one makes the next plan in line active from now.
create function public.delete_plan(p_plan_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_was_active boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  perform 1 from public.workout_plans where user_id = v_uid for update;
  if not exists (select 1 from public.workout_plans where id = p_plan_id and user_id = v_uid) then
    raise exception 'plan_not_found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.workout_plans where user_id = v_uid) <= 1 then
    raise exception 'last_plan' using errcode = '23514';
  end if;

  v_was_active := public.active_plan_id() = p_plan_id;
  delete from public.workout_plans where id = p_plan_id and user_id = v_uid;
  if v_was_active then
    update public.workout_plans set activated_at = now() where id = public.active_plan_id();
  end if;
end;
$$;

revoke all on function
  public.active_plan_id(), public.save_plan(jsonb, uuid), public.reset_plan(uuid),
  public.create_plan(text, text, uuid), public.rename_plan(uuid, text),
  public.activate_plan(uuid), public.delete_plan(uuid)
from public, anon;
grant execute on function
  public.active_plan_id(), public.save_plan(jsonb, uuid), public.reset_plan(uuid),
  public.create_plan(text, text, uuid), public.rename_plan(uuid, text),
  public.activate_plan(uuid), public.delete_plan(uuid)
to authenticated;
