-- Catalog update from David's sheet: two more muscles, a weight convention for assisted exercises,
-- nine exercises. Existing rows, ids and the default plan are untouched; safe to run again.

alter table public.exercises drop constraint exercises_muscle_check;
alter table public.exercises add constraint exercises_muscle_check check (primary_muscle in (
  'chest', 'upper_back', 'lower_back', 'lats', 'front_delts', 'lateral_delts', 'rear_delts',
  'biceps', 'triceps', 'quadriceps', 'hamstrings', 'glutes', 'adductors', 'calves', 'abs'
));

-- assisted_load: the logged weight is assistance in kg, never negative; less is harder.
-- added_load keeps its meaning (extra load, negative for assistance logged the old way), so
-- nothing already logged is reinterpreted.
alter table public.exercises drop constraint exercises_weight_convention_check;
alter table public.exercises add constraint exercises_weight_convention_check
  check (weight_convention in ('per_hand', 'total', 'machine', 'added_load', 'assisted_load'));

alter table public.workout_sets drop constraint workout_sets_weight_convention_check;
alter table public.workout_sets add constraint workout_sets_weight_convention_check
  check (weight_convention in ('per_hand', 'total', 'machine', 'added_load', 'assisted_load'));
alter table public.workout_sets add constraint workout_sets_assistance_check
  check (weight_convention <> 'assisted_load' or weight_kg is null or weight_kg >= 0);

insert into public.exercises (id, name, primary_muscle, weight_convention) values
  ('back_extension', 'Back Extension', 'lower_back', 'added_load'),
  ('back_extension_hold', 'Isometric Back Extension Hold', 'lower_back', 'added_load'),
  ('prone_row', 'Prone Row (Lying T-Bar Row)', 'upper_back', 'machine'),
  ('assisted_pull_up', 'Assisted Pull-Ups', 'lats', 'assisted_load'),
  ('assisted_chin_up', 'Assisted Chin-Ups', 'lats', 'assisted_load'),
  ('assisted_dip', 'Assisted Dips', 'chest', 'assisted_load'),
  ('hip_abduction', 'Hip Abduction', 'glutes', 'machine'),
  ('hip_adduction', 'Hip Adduction', 'adductors', 'machine'),
  ('belt_squat', 'Belt Squat', 'quadriceps', 'machine')
on conflict (id) do nothing;
