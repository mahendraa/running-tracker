-- A limited database role for the Garmin sync worker, so the worker never needs the
-- Supabase service_role key (which bypasses row level security on every table).
-- Run after 0012. Safe to run more than once.
--
-- The role can touch only the four Garmin tables, and only the columns the worker needs.
-- It has no access to profiles, runners, daily_mileage, weekly_mileage, time_trials,
-- workouts or auth.users, and it cannot change a run's import_state (that is the user's choice).
--
-- AFTER running this, set a password once (do not put it in a migration or in git):
--   alter role garmin_sync with password '<a long random password>';
-- The worker then connects to the database as garmin_sync. On Supabase this is normally the
-- pooler connection string with the user written as garmin_sync.<your-project-ref>.

do $$
begin
  if to_regclass('public.activities') is null or to_regclass('public.sync_requests') is null then
    raise exception 'Run 0012_garmin_sync.sql first.';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'garmin_sync') then
    create role garmin_sync login nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
end;
$$;

grant usage on schema public to garmin_sync;

revoke insert on public.activities from garmin_sync;
grant select on public.activities to garmin_sync;
grant insert (runner_id, garmin_activity_id, activity_type, start_time_local,
              distance_m, duration_s, avg_hr, max_hr, raw)
  on public.activities to garmin_sync;
grant update (activity_type, start_time_local, distance_m, duration_s, avg_hr, max_hr, raw)
  on public.activities to garmin_sync;
grant select, insert, update, delete on public.activity_splits to garmin_sync;

revoke insert on public.sync_requests from garmin_sync;
grant select on public.sync_requests to garmin_sync;
grant insert (runner_id, source) on public.sync_requests to garmin_sync;
grant update (status, started_at, finished_at, error) on public.sync_requests to garmin_sync;

grant select on public.garmin_connections to garmin_sync;
grant update (status, last_synced_at, sync_cursor, last_error) on public.garmin_connections to garmin_sync;

drop policy if exists "worker all" on public.garmin_connections;
create policy "worker all" on public.garmin_connections for all to garmin_sync using (true) with check (true);
drop policy if exists "worker all" on public.activities;
create policy "worker all" on public.activities for all to garmin_sync using (true) with check (true);
drop policy if exists "worker all" on public.activity_splits;
create policy "worker all" on public.activity_splits for all to garmin_sync using (true) with check (true);
drop policy if exists "worker all" on public.sync_requests;
create policy "worker all" on public.sync_requests for all to garmin_sync using (true) with check (true);
