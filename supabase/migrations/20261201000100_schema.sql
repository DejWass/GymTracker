-- Full Body Club: schema, RLS and RPCs.
-- Based on the starter migration in docs/ (see docs/DECISIONS.md for what changed and why).

-- ---------------------------------------------------------------------------
-- Functions are callable by everyone by default (including anon). Lock that down
-- first; every RPC below is granted to `authenticated` explicitly.
-- ---------------------------------------------------------------------------
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  share_progress boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Failed redemptions only; used for rate limiting.
create table public.invite_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,
  attempted_at timestamptz not null default now()
);

create table public.exercises (
  id text primary key,
  name text not null,
  primary_muscle text not null,
  weight_convention text not null
    check (weight_convention in ('per_hand', 'total', 'machine', 'added_load'))
);

-- Template copied into every new user's own plan. Not readable by clients.
create table public.default_plan_exercises (
  day_label text not null,
  day_position int not null,
  position int not null,
  exercise_id text not null references public.exercises,
  sets int not null check (sets between 1 and 20),
  reps_min int not null check (reps_min > 0),
  reps_max int not null check (reps_max >= reps_min),
  rir_min int not null check (rir_min between 0 and 10),
  rir_max int not null check (rir_max between rir_min and 10),
  rest_seconds int not null check (rest_seconds between 0 and 900),
  superset_key text,
  primary key (day_label, position)
);

create table public.workout_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  unique (id, user_id)
);

create table public.workout_plan_days (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null,
  user_id uuid not null,
  label text not null check (char_length(label) between 1 and 40),
  position int not null,
  foreign key (plan_id, user_id) references public.workout_plans (id, user_id) on delete cascade,
  unique (id, user_id),
  unique (plan_id, position)
);

create table public.workout_plan_exercises (
  id uuid primary key default gen_random_uuid(),
  day_id uuid not null,
  user_id uuid not null,
  exercise_id text not null references public.exercises,
  position int not null,
  sets int not null check (sets between 1 and 20),
  reps_min int not null check (reps_min > 0),
  reps_max int not null check (reps_max >= reps_min),
  rir_min int not null check (rir_min between 0 and 10),
  rir_max int not null check (rir_max between rir_min and 10),
  rest_seconds int not null check (rest_seconds between 0 and 900),
  superset_key text,
  foreign key (day_id, user_id) references public.workout_plan_days (id, user_id) on delete cascade,
  unique (day_id, position)
);

-- Sessions and sets are written only through save_session / delete_session.
create table public.workout_sessions (
  id uuid primary key,
  user_id uuid not null references public.profiles on delete cascade,
  day_label text not null,
  started_at timestamptz not null,
  completed_at timestamptz,
  bodyweight_kg numeric(5, 2) check (bodyweight_kg between 20 and 400),
  revision bigint not null default 0,
  last_mutation_id uuid,
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (completed_at is null or completed_at >= started_at)
);

create table public.workout_sets (
  id uuid primary key,
  session_id uuid not null,
  user_id uuid not null,
  exercise_id text not null references public.exercises,
  exercise_name text not null,
  weight_convention text not null
    check (weight_convention in ('per_hand', 'total', 'machine', 'added_load')),
  primary_muscle text not null,
  exercise_position int not null,
  set_number int not null check (set_number > 0),
  weight_kg numeric(8, 2),
  reps int check (reps between 0 and 500),
  rir int check (rir between 0 and 10),
  completed boolean not null default false,
  warmup boolean not null default false,
  target_snapshot jsonb not null default '{}'::jsonb,
  foreign key (session_id, user_id) references public.workout_sessions (id, user_id) on delete cascade,
  unique (session_id, exercise_position, set_number)
);

-- Tombstones: a stale offline queue must never resurrect a deleted session.
create table public.deleted_sessions (
  id uuid primary key,
  user_id uuid not null references public.profiles on delete cascade,
  deleted_at timestamptz not null default now()
);

create index on public.groups (owner_id);
create index on public.group_members (user_id);
create index on public.group_invites (group_id);
create index on public.invite_attempts (user_id, attempted_at desc);
create index on public.workout_plans (user_id);
create index on public.workout_sessions (user_id, started_at desc);
create index on public.workout_sets (user_id, exercise_id);
create index on public.deleted_sessions (user_id);

-- ---------------------------------------------------------------------------
-- Visibility helpers. SECURITY DEFINER so membership policies do not recurse.
-- ---------------------------------------------------------------------------
create function public.is_member(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = (select auth.uid()))
      or exists (select 1 from public.groups where id = g and owner_id = (select auth.uid()));
$$;

create function public.can_see_profile(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select u = (select auth.uid())
      or exists (select 1 from public.group_members m where m.user_id = u and public.is_member(m.group_id))
      or exists (select 1 from public.groups g where g.owner_id = u and public.is_member(g.id));
$$;

create function public.can_see_progress(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select u = (select auth.uid())
      or (public.can_see_profile(u)
          and exists (select 1 from public.profiles where id = u and share_progress));
$$;

-- ---------------------------------------------------------------------------
-- New user: profile + own copy of the default plan. Runs exactly once per user,
-- so it can never overwrite a customised plan.
-- ---------------------------------------------------------------------------
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := nullif(btrim(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80)), '');
  v_plan uuid;
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(v_name, 'Sportovec'))
  on conflict (id) do nothing;
  if not found then
    return new;
  end if;

  insert into public.workout_plans (user_id, name)
  values (new.id, 'Full Body Club A/B/C')
  returning id into v_plan;

  with days as (
    insert into public.workout_plan_days (plan_id, user_id, label, position)
    select v_plan, new.id, d.day_label, d.day_position
    from (select distinct day_label, day_position from public.default_plan_exercises) d
    returning id, label
  )
  insert into public.workout_plan_exercises
    (day_id, user_id, exercise_id, position, sets, reps_min, reps_max, rir_min, rir_max, rest_seconds, superset_key)
  select days.id, new.id, e.exercise_id, e.position, e.sets, e.reps_min, e.reps_max,
         e.rir_min, e.rir_max, e.rest_seconds, e.superset_key
  from public.default_plan_exercises e
  join days on days.label = e.day_label;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Sessions: atomic, revision-checked, idempotent save and delete.
-- ---------------------------------------------------------------------------
-- p_session: { id, mutation_id, day_label, started_at, completed_at, bodyweight_kg, sets: [...] }
-- p_expected_revision: revision the client last saw (0 for a new session).
-- Returns the new revision. A retry with the same mutation_id is a no-op.
create function public.save_session(p_session jsonb, p_expected_revision bigint) returns bigint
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
     exercise_position, set_number, weight_kg, reps, rir, completed, warmup, target_snapshot)
  select s.id, v_id, v_uid, s.exercise_id, s.exercise_name, s.weight_convention, s.primary_muscle,
         s.exercise_position, s.set_number, s.weight_kg, s.reps, s.rir,
         coalesce(s.completed, false), coalesce(s.warmup, false), coalesce(s.target_snapshot, '{}'::jsonb)
  from jsonb_to_recordset(coalesce(p_session -> 'sets', '[]'::jsonb)) as s (
    id uuid, exercise_id text, exercise_name text, weight_convention text, primary_muscle text,
    exercise_position int, set_number int, weight_kg numeric, reps int, rir int,
    completed boolean, warmup boolean, target_snapshot jsonb
  );

  return v_revision;
end;
$$;

-- Deleting is idempotent. p_expected_revision null deletes unconditionally (the phone is not
-- sure whether its last save arrived). A mismatch means another device edited the session.
-- An unknown id still gets a tombstone, so a save that is late or replayed cannot create it.
create function public.delete_session(p_id uuid, p_expected_revision bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.workout_sessions%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_row from public.workout_sessions where id = p_id for update;
  if not found then
    insert into public.deleted_sessions (id, user_id) values (p_id, v_uid) on conflict (id) do nothing;
    return;
  end if;
  if v_row.user_id <> v_uid then
    return;
  end if;
  if p_expected_revision is not null and v_row.revision <> p_expected_revision then
    raise exception 'revision_conflict' using errcode = 'P0001', detail = v_row.revision::text;
  end if;
  insert into public.deleted_sessions (id, user_id) values (p_id, v_uid) on conflict (id) do nothing;
  delete from public.workout_sessions where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Group invites: random 128-bit bearer code, only its hash is stored.
-- ---------------------------------------------------------------------------
create function public.issue_invite(p_group uuid, p_ttl_hours int default 168) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  if p_ttl_hours is null or p_ttl_hours not between 1 and 720 then
    raise exception 'invalid_ttl' using errcode = '22023';
  end if;
  if not exists (select 1 from public.groups where id = p_group and owner_id = (select auth.uid())) then
    raise exception 'not_group_owner' using errcode = '42501';
  end if;
  insert into public.group_invites (group_id, code_hash, expires_at)
  values (p_group, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), now() + make_interval(hours => p_ttl_hours));
  return v_code;
end;
$$;

-- Returns the joined group id, or null for an invalid / expired code or when rate limited
-- (5 failed attempts per 15 minutes). Never raises for a bad code, so the failed attempt
-- is actually recorded.
create function public.redeem_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_group uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if (select count(*) from public.invite_attempts
      where user_id = v_uid and attempted_at > now() - interval '15 minutes') >= 5 then
    return null;
  end if;

  select group_id into v_group from public.group_invites
  where code_hash = encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex')
    and expires_at > now();

  if v_group is null then
    insert into public.invite_attempts (user_id) values (v_uid);
    return null;
  end if;

  if not exists (select 1 from public.groups where id = v_group and owner_id = v_uid) then
    insert into public.group_members (group_id, user_id) values (v_group, v_uid)
    on conflict do nothing;
  end if;
  return v_group;
end;
$$;

-- Account deletion without exposing admin credentials. Cascades to all user data.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  delete from auth.users where id = v_uid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;
alter table public.invite_attempts enable row level security;
alter table public.exercises enable row level security;
alter table public.default_plan_exercises enable row level security;
alter table public.workout_plans enable row level security;
alter table public.workout_plan_days enable row level security;
alter table public.workout_plan_exercises enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.workout_sets enable row level security;
alter table public.deleted_sessions enable row level security;

-- group_invites, invite_attempts, default_plan_exercises: no policies, RPC / trigger only.

create policy profile_read on public.profiles for select to authenticated
  using (public.can_see_profile(id));
create policy profile_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- owner_id is checked inline: is_member() is STABLE and cannot see a row inserted by the
-- same statement, which would break `insert ... returning`.
create policy group_read on public.groups for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_member(id));
create policy group_create on public.groups for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy group_update on public.groups for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy group_delete on public.groups for delete to authenticated
  using (owner_id = (select auth.uid()));

-- No insert policy: joining happens only through redeem_invite.
create policy members_read on public.group_members for select to authenticated
  using (public.is_member(group_id));
create policy members_delete on public.group_members for delete to authenticated
  using (user_id = (select auth.uid())
         or exists (select 1 from public.groups g where g.id = group_id and g.owner_id = (select auth.uid())));

create policy catalog_read on public.exercises for select to authenticated using (true);

create policy own_rows on public.workout_plans for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.workout_plan_days for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.workout_plan_exercises for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Read only: own rows, plus completed sessions of opted-in members of a common group.
create policy session_read on public.workout_sessions for select to authenticated
  using (user_id = (select auth.uid())
         or (completed_at is not null and public.can_see_progress(user_id)));
create policy set_read on public.workout_sets for select to authenticated
  using (user_id = (select auth.uid())
         or exists (select 1 from public.workout_sessions s
                    where s.id = session_id and s.user_id = workout_sets.user_id
                      and s.completed_at is not null and public.can_see_progress(s.user_id)));

create policy tombstone_read on public.deleted_sessions for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.is_member(uuid), public.can_see_profile(uuid), public.can_see_progress(uuid),
  public.save_session(jsonb, bigint), public.delete_session(uuid, bigint),
  public.issue_invite(uuid, int), public.redeem_invite(text), public.delete_my_account()
to authenticated;

-- anon never touches application data.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
