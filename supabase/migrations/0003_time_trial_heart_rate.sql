alter table public.time_trials
  add column avg_heart_rate smallint check (avg_heart_rate is null or avg_heart_rate between 30 and 240),
  add column max_heart_rate smallint check (max_heart_rate is null or max_heart_rate between 30 and 240);
