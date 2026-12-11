-- Date-level mileage entries. Existing weekly totals remain available as legacy
-- summaries because their original day-by-day breakdown cannot be recovered.

create table public.daily_mileage (
  runner_id    uuid not null references public.runners (id) on delete cascade,
  mileage_date date not null,
  km           numeric(5,1) not null check (km >= 0 and km <= 100),
  updated_at   timestamptz not null default now(),
  primary key (runner_id, mileage_date)
);

create index daily_mileage_date_idx on public.daily_mileage (mileage_date);

alter table public.daily_mileage enable row level security;
grant select, insert, update, delete on public.daily_mileage to authenticated;

create policy "daily mileage read" on public.daily_mileage
  for select to authenticated using (true);
create policy "daily mileage insert" on public.daily_mileage
  for insert to authenticated with check (public.is_coach() or public.owns_runner(runner_id));
create policy "daily mileage update" on public.daily_mileage
  for update to authenticated
  using (public.is_coach() or public.owns_runner(runner_id))
  with check (public.is_coach() or public.owns_runner(runner_id));
create policy "daily mileage delete" on public.daily_mileage
  for delete to authenticated using (public.is_coach() or public.owns_runner(runner_id));
