-- Muscles an exercise also works, besides its primary one. Used only to show indirect weekly
-- volume (half a set each); logged sets, previous values and progression do not depend on it.
--
-- Starts empty for every exercise: the data comes later as its own migration, generated from a
-- sheet (npm run db:muscles-sql). No new table and no change to what members may write: the column
-- is not in the insert or update grants, so the app reads it and only migrations fill it.

alter table public.exercises
  add column secondary_muscles text[] not null default '{}';

alter table public.exercises add constraint exercises_secondary_muscles_check check (
  secondary_muscles <@ array[
    'chest', 'upper_back', 'lower_back', 'lats', 'front_delts', 'lateral_delts', 'rear_delts',
    'biceps', 'triceps', 'quadriceps', 'hamstrings', 'glutes', 'adductors', 'calves', 'abs'
  ]
  -- The primary muscle already gets the whole set.
  and not (primary_muscle = any (secondary_muscles))
);
