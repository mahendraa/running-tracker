-- Garmin sync: connections, synced activities, per-km splits, sync request queue.
-- Run after 0001-0011. Adds new objects only; nothing existing is altered.
--
-- Who writes what:
--   * The sync worker connects as the limited garmin_sync role (see 0013),
--     which writes activities, splits and request status through explicit grants.
--   * service_role also has table grants for trusted server-side operations;
--     it is not the worker credential and must never be placed in the worker environment.
--   * A runner reads their own rows. Coaches read rows of runners in groups they
--     manage and admins read all (same rule as editing mileage: can_manage_runner).
--     Runners in the same group do NOT see each other's activities.
--   * Pending, disabled or rejected accounts see nothing (restrictive policies).
--   * No Garmin key or token is stored in any of these tables.

do $$
begin
  if to_regprocedure('public.can_manage_runner(uuid)') is null
     or to_regprocedure('public.owns_runner(uuid)') is null
     or to_regprocedure('public.is_active_member()') is null
     or to_regclass('public.daily_mileage') is null then
    raise exception 'Run migrations 0001-0011 first (needs can_manage_runner, owns_runner, is_active_member, daily_mileage).';
  end if;
end;
$$;

-- ---------------------------------------------------------------- tables

create table public.garmin_connections (
  runner_id      uuid primary key references public.runners (id) on delete cascade,
  route          text not null default 'personal_api'
                 check (route in ('personal_api', 'oauth', 'unofficial', 'file_import')),
  status         text not null default 'active'
                 check (status in ('active', 'paused', 'error')),
  last_synced_at timestamptz,
  sync_cursor    timestamptz,            -- start time of the newest activity already pulled
  last_error     text,
  created_at     timestamptz not null default now()
);

create table public.activities (
  id                 uuid primary key default gen_random_uuid(),
  runner_id          uuid not null references public.runners (id) on delete cascade,
  garmin_activity_id bigint not null,
  activity_type      text not null default 'unknown',
  start_time_local   timestamp not null,  -- watch's local clock time, decides the date
  distance_m         numeric(10,1) not null check (distance_m >= 0),
  duration_s         numeric(10,1) not null check (duration_s >= 0),
  avg_hr             smallint check (avg_hr is null or avg_hr between 30 and 240),
  max_hr             smallint check (max_hr is null or max_hr between 30 and 240),
  raw                jsonb not null default '{}'::jsonb,   -- Garmin summary JSON, no GPS track
  import_state       text not null default 'new' check (import_state in ('new', 'imported', 'ignored')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (runner_id, garmin_activity_id)
);

create index activities_runner_start_idx on public.activities (runner_id, start_time_local desc);

create table public.activity_splits (
  activity_id uuid not null references public.activities (id) on delete cascade,
  km_index    smallint not null check (km_index >= 1),
  split_sec   numeric(6,1) not null check (split_sec > 0),
  source      text not null check (source in ('fit_records', 'laps')),
  primary key (activity_id, km_index)
);

create table public.sync_requests (
  id           uuid primary key default gen_random_uuid(),
  runner_id    uuid not null references public.runners (id) on delete cascade,
  requested_by uuid default auth.uid() references auth.users (id) on delete set null,
  source       text not null default 'app' check (source in ('app', 'schedule', 'mcp')),
  status       text not null default 'pending' check (status in ('pending', 'running', 'done', 'error')),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz,
  error        text
);

-- At most one waiting request per runner, so a loop or a chatty client cannot flood the worker.
create unique index sync_requests_one_pending_idx on public.sync_requests (runner_id) where status = 'pending';
create index sync_requests_runner_idx on public.sync_requests (runner_id, created_at desc);

create function public.touch_activity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger activities_touch
  before update on public.activities
  for each row execute function public.touch_activity();

-- ---------------------------------------------------------------- daily mileage
-- Sets one runner's daily_mileage for date `d` to the sum of their activities marked
-- 'imported' that day (running types only). It is a sum, not an increment, so running
-- it twice changes nothing. Notes:
--   * It overwrites a manually typed value for that date.
--   * It writes only dates that have at least one imported run; it never deletes a row.
--   * A day above 100 km is capped at 100 because daily_mileage allows no more.
-- Runs as the caller, so the daily_mileage policies still decide who may write.

create function public.recompute_daily_mileage(rid uuid, d date)
returns void
language sql
set search_path = public
as $$
  insert into public.daily_mileage (runner_id, mileage_date, km, updated_at)
  select rid, d, least(round(sum(distance_m) / 1000.0, 1), 100), now()
  from public.activities
  where runner_id = rid
    and import_state = 'imported'
    and activity_type like '%running%'
    and start_time_local >= d::timestamp
    and start_time_local <  d::timestamp + interval '1 day'
  having count(*) > 0
  on conflict (runner_id, mileage_date)
  do update set km = excluded.km, updated_at = now();
$$;

revoke all on function public.recompute_daily_mileage(uuid, date), public.touch_activity() from public, anon;
grant execute on function public.recompute_daily_mileage(uuid, date) to authenticated;

-- ---------------------------------------------------------------- grants
-- Table privileges first (Supabase no longer adds them), then row level security below.
-- Users get only the columns they need to change; everything else is written by the worker.

grant select on public.garmin_connections, public.activities,
                public.activity_splits, public.sync_requests to authenticated;
grant insert (runner_id, route), update (status), delete on public.garmin_connections to authenticated;
grant update (import_state) on public.activities to authenticated;
grant insert (runner_id, source) on public.sync_requests to authenticated;

grant usage on schema public to service_role;
grant select, insert, update, delete
  on public.garmin_connections, public.activities, public.activity_splits, public.sync_requests
  to service_role;

-- ---------------------------------------------------------------- row level security

alter table public.garmin_connections enable row level security;
alter table public.activities         enable row level security;
alter table public.activity_splits    enable row level security;
alter table public.sync_requests      enable row level security;

-- Same pattern as 0009: only active members get through, whatever the other policies say.
create policy "active garmin connections" on public.garmin_connections as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());
create policy "active activities" on public.activities as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());
create policy "active activity splits" on public.activity_splits as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());
create policy "active sync requests" on public.sync_requests as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());

create policy "connections read" on public.garmin_connections
  for select to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "connections insert" on public.garmin_connections
  for insert to authenticated with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "connections update" on public.garmin_connections
  for update to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id))
  with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "connections delete" on public.garmin_connections
  for delete to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));

create policy "activities read" on public.activities
  for select to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "activities update" on public.activities
  for update to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id))
  with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));

-- The subquery on activities is filtered by that table's own policies.
create policy "splits read" on public.activity_splits
  for select to authenticated
  using (exists (select 1 from public.activities a where a.id = activity_id));

create policy "sync read" on public.sync_requests
  for select to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "sync insert" on public.sync_requests
  for insert to authenticated
  with check ((public.owns_runner(runner_id) or public.can_manage_runner(runner_id)) and status = 'pending');
