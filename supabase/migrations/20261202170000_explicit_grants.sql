-- Table access for signed-in members, stated explicitly.
--
-- Earlier migrations relied on the platform granting the `authenticated` role access to new tables
-- by default. A hosted project can be created without that default ("Grant API access to new tables
-- automatically" unchecked), and then every query fails with "permission denied". This migration
-- makes the result the same either way. Safe to run again.
--
-- The grant is deliberately broad: what a member may actually read or change is decided by row
-- level security, which is enabled on every table. Tables without policies stay unreachable.

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Narrower rules from earlier migrations, restated so the broad grant above cannot widen them.

-- Machines: only the descriptive columns can be changed.
revoke update on public.equipment from authenticated;
grant update (name, manufacturer, note) on public.equipment to authenticated;

-- Exercises: own ones can be added, renamed and deleted; ids, authorship, the weight convention
-- and the tracking type are fixed once written.
revoke insert, update, delete on public.exercises from authenticated;
grant insert (id, name, primary_muscle, weight_convention, tracking_type, created_by) on public.exercises to authenticated;
grant update (name, primary_muscle) on public.exercises to authenticated;
grant delete on public.exercises to authenticated;

-- Links between exercises and machines are added and removed, never edited.
revoke update on public.exercise_equipment from authenticated;

-- Nobody who is not signed in touches application data.
revoke all on all tables in schema public from anon;
