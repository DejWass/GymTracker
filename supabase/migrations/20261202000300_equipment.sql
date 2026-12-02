-- Shared list of machines, personal favourites, and a link from every set to the machine it was done on.
--
-- One list for everybody who uses the app: anyone signed in may add a machine, only the member who
-- added it may rename or delete it. Deliberately small. Details such as model codes, starting
-- resistance, gyms or manufacturers as their own table can be added later as columns or tables
-- hanging off equipment.id without touching logged sets.

create table public.equipment (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  manufacturer text check (manufacturer = btrim(manufacturer) and char_length(manufacturer) between 1 and 80),
  note text check (char_length(note) between 1 and 500),
  -- Null once the member who added it has deleted their account; the machine stays for the others.
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

-- "Hammer Strength" and "hammer strength" are the same machine.
create unique index equipment_name_key on public.equipment (lower(name));

create table public.equipment_favorites (
  user_id uuid not null references public.profiles on delete cascade,
  equipment_id uuid not null references public.equipment on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, equipment_id)
);
create index equipment_favorites_equipment_idx on public.equipment_favorites (equipment_id);

alter table public.equipment enable row level security;
alter table public.equipment_favorites enable row level security;
revoke all on public.equipment, public.equipment_favorites from anon;

-- Only the descriptive columns can be changed, never who added the machine or its id.
revoke update on public.equipment from authenticated;
grant update (name, manufacturer, note) on public.equipment to authenticated;

create policy equipment_read on public.equipment for select to authenticated using (true);
create policy equipment_add on public.equipment for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy equipment_rename on public.equipment for update to authenticated
  using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy equipment_remove on public.equipment for delete to authenticated
  using (created_by = (select auth.uid()));

create policy own_rows on public.equipment_favorites for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- The set keeps the machine's name as text (how it was called on the day) and a link to the list.
-- Deleting a machine keeps the history: the link goes, the name stays.
alter table public.workout_sets
  add column equipment_id uuid references public.equipment on delete set null;
create index workout_sets_equipment_idx on public.workout_sets (equipment_id) where equipment_id is not null;

-- Machines already logged as free text become entries of the shared list.
insert into public.equipment (name, created_by)
select distinct on (lower(btrim(ws.equipment))) btrim(ws.equipment), ws.user_id
from public.workout_sets ws
where ws.equipment is not null and btrim(ws.equipment) <> ''
order by lower(btrim(ws.equipment)), ws.id
on conflict do nothing;

update public.workout_sets ws set equipment_id = e.id
from public.equipment e
where ws.equipment is not null and lower(btrim(ws.equipment)) = lower(e.name);

-- The per-exercise guesses are replaced by the shared list.
alter table public.exercises drop column equipment_options;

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

  -- A machine deleted while the workout waited in the phone's queue must not block the save:
  -- an unknown id is stored as "no link", the name still says what it was.
  insert into public.workout_sets
    (id, session_id, user_id, exercise_id, exercise_name, weight_convention, primary_muscle,
     exercise_position, set_number, weight_kg, reps, rir, rir_unknown, equipment, equipment_id, drop_set, completed, warmup, target_snapshot)
  select s.id, v_id, v_uid, s.exercise_id, s.exercise_name, s.weight_convention, s.primary_muscle,
         s.exercise_position, s.set_number, s.weight_kg, s.reps, s.rir,
         coalesce(s.rir_unknown, false), nullif(btrim(s.equipment), ''),
         (select e.id from public.equipment e where e.id = s.equipment_id),
         coalesce(s.drop_set, false),
         coalesce(s.completed, false), coalesce(s.warmup, false), coalesce(s.target_snapshot, '{}'::jsonb)
  from jsonb_to_recordset(coalesce(p_session -> 'sets', '[]'::jsonb)) as s (
    id uuid, exercise_id text, exercise_name text, weight_convention text, primary_muscle text,
    exercise_position int, set_number int, weight_kg numeric, reps int, rir int,
    rir_unknown boolean, equipment text, equipment_id uuid, drop_set boolean,
    completed boolean, warmup boolean, target_snapshot jsonb
  );

  return v_revision;
end;
$$;

-- The return type changes, so the function is recreated rather than replaced.
drop function public.previous_sets(text[]);
create function public.previous_sets(p_exercise_ids text[])
returns table (
  exercise_id text,
  weight_convention text,
  set_number int,
  weight_kg numeric,
  reps int,
  rir int,
  rir_unknown boolean,
  equipment text,
  equipment_id uuid,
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
  select ws.exercise_id, ws.weight_convention, ws.set_number, ws.weight_kg, ws.reps, ws.rir, ws.rir_unknown,
         ws.equipment, ws.equipment_id, l.completed_at
  from latest l
  join public.workout_sets ws on ws.session_id = l.session_id and ws.exercise_id = l.exercise_id
  where ws.completed and not ws.warmup and not ws.drop_set
  order by ws.exercise_id, ws.exercise_position, ws.set_number;
$$;

revoke all on function public.previous_sets(text[]) from public, anon;
grant execute on function public.previous_sets(text[]) to authenticated;
