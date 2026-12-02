-- Drop sets: a row that continues the set above it with less weight and no rest.
-- It is logged, but it is not a working set: previous values and progression ignore it.
alter table public.workout_sets
  add column drop_set boolean not null default false,
  add constraint workout_sets_drop_set_check check (not (drop_set and warmup));

create or replace function public.save_session(p_session jsonb, p_expected_revision bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid := (p_session ->> 'id')::uuid;
  v_mutation uuid := (p_session ->> 'mutation_id')::uuid;
  v_row public.workout_sessions%rowtype;
  v_revision bigint;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if v_id is null or v_mutation is null then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_session -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_session -> 'sets', '[]'::jsonb)) > 300 then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;
  if exists (select 1 from public.deleted_sessions where id = v_id) then
    raise exception 'session_deleted' using errcode = 'P0001';
  end if;

  select * into v_row from public.workout_sessions where id = v_id for update;

  if found then
    if v_row.user_id <> v_uid then
      -- Same message as a deleted session: do not reveal that the id exists.
      raise exception 'session_deleted' using errcode = 'P0001';
    end if;
    if v_row.last_mutation_id = v_mutation then
      return v_row.revision;
    end if;
    if v_row.revision <> p_expected_revision then
      raise exception 'revision_conflict' using errcode = 'P0001', detail = v_row.revision::text;
    end if;
    update public.workout_sessions set
      day_label = p_session ->> 'day_label',
      started_at = (p_session ->> 'started_at')::timestamptz,
      completed_at = (p_session ->> 'completed_at')::timestamptz,
      bodyweight_kg = (p_session ->> 'bodyweight_kg')::numeric,
      revision = v_row.revision + 1,
      last_mutation_id = v_mutation,
      updated_at = now()
    where id = v_id
    returning revision into v_revision;
  else
    if p_expected_revision <> 0 then
      raise exception 'revision_conflict' using errcode = 'P0001', detail = '0';
    end if;
    insert into public.workout_sessions
      (id, user_id, day_label, started_at, completed_at, bodyweight_kg, revision, last_mutation_id)
    values
      (v_id, v_uid, p_session ->> 'day_label', (p_session ->> 'started_at')::timestamptz,
       (p_session ->> 'completed_at')::timestamptz, (p_session ->> 'bodyweight_kg')::numeric, 1, v_mutation)
    returning revision into v_revision;
  end if;

  delete from public.workout_sets where session_id = v_id;

  insert into public.workout_sets
    (id, session_id, user_id, exercise_id, exercise_name, weight_convention, primary_muscle,
     exercise_position, set_number, weight_kg, reps, rir, rir_unknown, equipment, drop_set, completed, warmup, target_snapshot)
  select s.id, v_id, v_uid, s.exercise_id, s.exercise_name, s.weight_convention, s.primary_muscle,
         s.exercise_position, s.set_number, s.weight_kg, s.reps, s.rir,
         coalesce(s.rir_unknown, false), nullif(btrim(s.equipment), ''), coalesce(s.drop_set, false),
         coalesce(s.completed, false), coalesce(s.warmup, false), coalesce(s.target_snapshot, '{}'::jsonb)
  from jsonb_to_recordset(coalesce(p_session -> 'sets', '[]'::jsonb)) as s (
    id uuid, exercise_id text, exercise_name text, weight_convention text, primary_muscle text,
    exercise_position int, set_number int, weight_kg numeric, reps int, rir int,
    rir_unknown boolean, equipment text, drop_set boolean,
    completed boolean, warmup boolean, target_snapshot jsonb
  );

  return v_revision;
end;
$$;

create or replace function public.previous_sets(p_exercise_ids text[])
returns table (
  exercise_id text,
  weight_convention text,
  set_number int,
  weight_kg numeric,
  reps int,
  rir int,
  rir_unknown boolean,
  equipment text,
  completed_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  with latest as (
    select distinct on (ws.exercise_id) ws.exercise_id, ws.session_id, s.completed_at
    from public.workout_sets ws
    join public.workout_sessions s on s.id = ws.session_id
    where ws.user_id = (select auth.uid())
      and s.user_id = (select auth.uid())
      and s.completed_at is not null
      and ws.completed
      and not ws.warmup and not ws.drop_set
      and ws.exercise_id = any (p_exercise_ids)
    order by ws.exercise_id, s.completed_at desc
  )
  select ws.exercise_id, ws.weight_convention, ws.set_number, ws.weight_kg, ws.reps, ws.rir, ws.rir_unknown, ws.equipment, l.completed_at
  from latest l
  join public.workout_sets ws on ws.session_id = l.session_id and ws.exercise_id = l.exercise_id
  where ws.completed and not ws.warmup and not ws.drop_set
  order by ws.exercise_id, ws.exercise_position, ws.set_number;
$$;
