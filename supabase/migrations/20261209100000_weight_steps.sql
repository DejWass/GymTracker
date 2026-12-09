-- The member's own step of the weight per exercise, in kg: { "<exercise id>": 1.25 }. An exercise
-- without an entry moves by the default step. Read and written only by the member (the table's
-- own_rows policy and grants cover the new column); values are checked by the app when read.
alter table public.member_settings
  add column weight_steps jsonb not null default '{}'::jsonb
  constraint member_settings_weight_steps_object check (jsonb_typeof(weight_steps) = 'object');
