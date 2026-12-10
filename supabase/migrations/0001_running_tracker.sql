-- Running Tracker schema: profiles, runners, weekly mileage, time trials.
-- Run once in the Supabase SQL editor (or `supabase db push`).
--
-- Use a dedicated Supabase project. If this project already has a `profiles`
-- table from another app, this script stops with an error instead of changing it.
--
-- Access model
--   * Every signed-in user can read all team data.
--   * Coaches can add or remove runners and edit anyone's mileage and trials.
--   * Runners can edit only the runner record linked to their own account.
--   * The first account to sign up becomes the coach; later accounts are runners.

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  display_name     text not null default '' check (char_length(display_name) <= 60),
  role             text not null default 'runner' check (role in ('coach', 'runner')),
  weekly_target_km numeric(5,1) check (weekly_target_km is null or (weekly_target_km >= 0 and weekly_target_km <= 400)),
  created_at       timestamptz not null default now()
);

create table public.runners (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  user_id    uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.weekly_mileage (
  runner_id  uuid not null references public.runners (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1), -- Monday
  km         numeric(5,1) not null check (km >= 0 and km <= 400),
  updated_at timestamptz not null default now(),
  primary key (runner_id, week_start)
);

create function public.splits_valid(s numeric[])
returns boolean
language sql
immutable
as $$
  select coalesce(bool_and(x between 120 and 900), false) from unnest(s) as x;
$$;

create table public.time_trials (
  id          uuid primary key default gen_random_uuid(),
  runner_id   uuid not null references public.runners (id) on delete cascade,
  trial_date  date not null,
  distance_km smallint not null check (distance_km in (5, 10)),
  splits_sec  numeric(6,1)[] not null,
  avg_heart_rate smallint check (avg_heart_rate is null or avg_heart_rate between 30 and 240),
  max_heart_rate smallint check (max_heart_rate is null or max_heart_rate between 30 and 240),
  created_at  timestamptz not null default now(),
  -- one split per kilometre, each between 2:00 and 15:00
  check (cardinality(splits_sec) = distance_km and public.splits_valid(splits_sec))
);

create index time_trials_runner_idx on public.time_trials (runner_id, distance_km, trial_date desc);
create index weekly_mileage_week_idx on public.weekly_mileage (week_start);

-- ---------------------------------------------------------------- helpers

create function public.my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

create function public.is_coach()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.my_role() = 'coach', false);
$$;

create function public.owns_runner(rid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.runners where id = rid and user_id = auth.uid());
$$;

-- New account: create a profile (first one is the coach) and a linked runner.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_role text;
begin
  perform pg_advisory_xact_lock(7301);
  v_name := left(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Runner'
  ), 60);
  select case when exists (select 1 from public.profiles) then 'runner' else 'coach' end into v_role;
  insert into public.profiles (id, display_name, role) values (new.id, v_name, v_role);
  insert into public.runners (name, user_id) values (v_name, new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Accounts that already exist when this migration runs.
with missing as (
  select u.id,
         left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
                       nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Runner'), 60) as name,
         row_number() over (order by u.created_at) as rn
  from auth.users u
  where not exists (select 1 from public.profiles p where p.id = u.id)
), ins as (
  insert into public.profiles (id, display_name, role)
  select id, name, case when rn = 1 then 'coach' else 'runner' end from missing
  returning id, display_name
)
insert into public.runners (name, user_id) select display_name, id from ins;

-- ---------------------------------------------------------------- row level security

alter table public.profiles       enable row level security;
alter table public.runners        enable row level security;
alter table public.weekly_mileage enable row level security;
alter table public.time_trials    enable row level security;

-- RLS policies filter rows, but PostgreSQL privileges still control which
-- operations the Supabase `authenticated` role may attempt. Grant the table
-- operations used by the app; the policies below enforce row-level access.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.runners,
  public.weekly_mileage, public.time_trials to authenticated;
grant execute on function public.my_role(), public.is_coach(), public.owns_runner(uuid)
  to authenticated;

-- profiles: everyone reads; you edit your own (never your own role); coaches edit anyone.
create policy "profiles read" on public.profiles
  for select to authenticated using (true);
create policy "profiles update own" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and role = public.my_role());
create policy "profiles coach update" on public.profiles
  for update to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- runners
create policy "runners read" on public.runners
  for select to authenticated using (true);
create policy "runners coach insert" on public.runners
  for insert to authenticated with check (public.is_coach());
create policy "runners update" on public.runners
  for update to authenticated
  using (public.is_coach() or user_id = auth.uid())
  with check (public.is_coach() or user_id = auth.uid());
create policy "runners coach delete" on public.runners
  for delete to authenticated using (public.is_coach());

-- weekly mileage
create policy "mileage read" on public.weekly_mileage
  for select to authenticated using (true);
create policy "mileage insert" on public.weekly_mileage
  for insert to authenticated with check (public.is_coach() or public.owns_runner(runner_id));
create policy "mileage update" on public.weekly_mileage
  for update to authenticated
  using (public.is_coach() or public.owns_runner(runner_id))
  with check (public.is_coach() or public.owns_runner(runner_id));
create policy "mileage delete" on public.weekly_mileage
  for delete to authenticated using (public.is_coach() or public.owns_runner(runner_id));

-- time trials
create policy "trials read" on public.time_trials
  for select to authenticated using (true);
create policy "trials insert" on public.time_trials
  for insert to authenticated with check (public.is_coach() or public.owns_runner(runner_id));
create policy "trials update" on public.time_trials
  for update to authenticated
  using (public.is_coach() or public.owns_runner(runner_id))
  with check (public.is_coach() or public.owns_runner(runner_id));
create policy "trials delete" on public.time_trials
  for delete to authenticated using (public.is_coach() or public.owns_runner(runner_id));
