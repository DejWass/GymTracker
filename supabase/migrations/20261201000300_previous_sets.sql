-- Sets of the caller's most recent completed session for each requested exercise.
-- Completed working sets only (warm-ups excluded). SECURITY INVOKER: RLS still applies,
-- the explicit auth.uid() filter keeps shared sessions of other members out.
create function public.previous_sets(p_exercise_ids text[])
returns table (
  exercise_id text,
  weight_convention text,
  set_number int,
  weight_kg numeric,
  reps int,
  rir int,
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
      and not ws.warmup
      and ws.exercise_id = any (p_exercise_ids)
    order by ws.exercise_id, s.completed_at desc
  )
  select ws.exercise_id, ws.weight_convention, ws.set_number, ws.weight_kg, ws.reps, ws.rir, l.completed_at
  from latest l
  join public.workout_sets ws on ws.session_id = l.session_id and ws.exercise_id = l.exercise_id
  where ws.completed and not ws.warmup
  order by ws.exercise_id, ws.exercise_position, ws.set_number;
$$;

grant execute on function public.previous_sets(text[]) to authenticated;
