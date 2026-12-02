-- Members' own exercises, and which machines an exercise is done on.
--
-- The catalog stays one list for everybody. Built-in exercises (created_by is null) cannot be
-- changed from the app. An exercise a member adds can be renamed or deleted only by that member,
-- and deleted only while nothing refers to it: plans and logged sets keep pointing at exercises.

alter table public.exercises
  add column created_by uuid references public.profiles on delete set null,
  add column created_at timestamptz not null default now(),
  add constraint exercises_name_check check (name = btrim(name) and char_length(name) between 1 and 80),
  add constraint exercises_muscle_check check (primary_muscle in (
    'chest', 'upper_back', 'lats', 'front_delts', 'lateral_delts', 'rear_delts',
    'biceps', 'triceps', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'abs'
  )),
  -- Own exercises live in their own id space, so they can never collide with a built-in id.
  add constraint exercises_custom_id_check check (created_by is null or id like 'custom\_%' escape '\');

create unique index exercises_name_key on public.exercises (lower(name));

-- Name and muscle can be corrected. The weight convention cannot: logged loads would stop being comparable.
revoke insert, update, delete on public.exercises from authenticated;
grant insert (id, name, primary_muscle, weight_convention, created_by) on public.exercises to authenticated;
grant update (name, primary_muscle) on public.exercises to authenticated;
grant delete on public.exercises to authenticated;

create policy exercise_add on public.exercises for insert to authenticated
  with check (created_by = (select auth.uid()) and id like 'custom\_%' escape '\');
create policy exercise_edit on public.exercises for update to authenticated
  using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy exercise_remove on public.exercises for delete to authenticated
  using (created_by = (select auth.uid()));

-- Which machines an exercise is done on. Shared like the two lists it connects; the machine picker
-- offers these first. The data comes later; any member can add a link and remove their own.
create table public.exercise_equipment (
  exercise_id text not null references public.exercises on delete cascade,
  equipment_id uuid not null references public.equipment on delete cascade,
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  primary key (exercise_id, equipment_id)
);
create index exercise_equipment_equipment_idx on public.exercise_equipment (equipment_id);

alter table public.exercise_equipment enable row level security;
revoke all on public.exercise_equipment from anon;
revoke update on public.exercise_equipment from authenticated;

create policy link_read on public.exercise_equipment for select to authenticated using (true);
create policy link_add on public.exercise_equipment for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy link_remove on public.exercise_equipment for delete to authenticated
  using (created_by = (select auth.uid()));
