-- Admin-managed groups and group-scoped access.
-- Existing accounts and records are assigned to the initial SSA group.

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 60),
  coach_user_id uuid references public.profiles(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.groups (name) values ('SSA') on conflict (name) do nothing;

alter table public.profiles add column group_id uuid references public.groups(id);
alter table public.runners add column group_id uuid references public.groups(id);

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'coach', 'runner'));

update public.profiles
set role = 'admin'
where role = 'coach'
  and id = (select id from public.profiles where role = 'coach' order by created_at, id limit 1);

update public.profiles
set group_id = (select id from public.groups where name = 'SSA')
where group_id is null;

update public.runners r
set group_id = coalesce(p.group_id, (select id from public.groups where name = 'SSA'))
from public.profiles p
where r.user_id = p.id and r.group_id is null;

update public.runners
set group_id = (select id from public.groups where name = 'SSA')
where group_id is null;

alter table public.profiles alter column group_id set not null;
alter table public.runners alter column group_id set not null;
create index profiles_group_idx on public.profiles(group_id, role);
create index runners_group_idx on public.runners(group_id);

create or replace function public.my_role()
returns text language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid(); $$;

create or replace function public.my_group_id()
returns uuid language sql stable security definer set search_path = public
as $$ select group_id from public.profiles where id = auth.uid(); $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.my_role() = 'admin', false); $$;

create or replace function public.is_coach()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.my_role() = 'coach', false); $$;

create or replace function public.owns_runner(rid uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.runners where id = rid and user_id = auth.uid()); $$;

create or replace function public.can_manage_group(gid uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.groups g
    where g.id = gid and g.coach_user_id = auth.uid()
      and public.is_coach() and public.my_group_id() = gid
  );
$$;

create or replace function public.can_access_runner(rid uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.runners r
    where r.id = rid and (r.group_id = public.my_group_id() or r.user_id = auth.uid())
  );
$$;

create or replace function public.can_manage_runner(rid uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.runners r where r.id = rid and public.can_manage_group(r.group_id));
$$;

-- Group assignment and role changes run atomically, and only an admin can call this.
create or replace function public.admin_assign_member(p_user_id uuid, p_group_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_old_role text;
  v_existing_coach uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can manage group membership'; end if;
  if p_role not in ('runner', 'coach') then raise exception 'Role must be runner or coach'; end if;
  if not exists (select 1 from public.groups where id = p_group_id and is_active) then raise exception 'Choose an active group'; end if;
  select role into v_old_role from public.profiles where id = p_user_id for update;
  if not found then raise exception 'Member not found'; end if;
  if v_old_role = 'admin' then raise exception 'Admin accounts cannot be reassigned as runners or coaches'; end if;

  update public.groups set coach_user_id = null where coach_user_id = p_user_id;
  if p_role = 'coach' then
    select coach_user_id into v_existing_coach from public.groups where id = p_group_id for update;
    if v_existing_coach is not null and v_existing_coach <> p_user_id then
      update public.profiles set role = 'runner' where id = v_existing_coach and role = 'coach';
    end if;
    update public.groups set coach_user_id = p_user_id where id = p_group_id;
  end if;

  update public.profiles set group_id = p_group_id, role = p_role where id = p_user_id;
  update public.runners set group_id = p_group_id where user_id = p_user_id;
end;
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_group_id uuid;
  v_role text;
begin
  perform pg_advisory_xact_lock(7301);
  v_name := left(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Runner'
  ), 60);
  select id into v_group_id from public.groups
  where id::text = new.raw_user_meta_data ->> 'group_id' and is_active;
  if v_group_id is null then
    select id into v_group_id from public.groups where name = 'SSA' and is_active limit 1;
  end if;
  select case when exists (select 1 from public.profiles where role = 'admin') then 'runner' else 'admin' end into v_role;
  insert into public.profiles (id, display_name, role, group_id) values (new.id, v_name, v_role, v_group_id);
  insert into public.runners (name, user_id, group_id) values (v_name, new.id, v_group_id);
  return new;
end;
$$;

create or replace function public.assign_runner_group()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.group_id is null then
    select group_id into new.group_id from public.profiles where id = auth.uid();
  end if;
  if new.group_id is null then raise exception 'Runner must belong to a group'; end if;
  return new;
end;
$$;
create trigger runners_assign_group before insert on public.runners
for each row execute function public.assign_runner_group();

alter table public.workouts add column group_id uuid references public.groups(id);
update public.workouts set group_id = (select id from public.groups where name = 'SSA') where group_id is null;
alter table public.workouts alter column group_id set not null;
alter table public.workouts alter column group_id set default public.my_group_id();
create index workouts_group_date_idx on public.workouts(group_id, workout_date desc);

do $$
declare p record;
begin
  for p in select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles', 'runners', 'weekly_mileage', 'daily_mileage', 'time_trials', 'workouts')
  loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end;
$$;

alter table public.groups enable row level security;
grant usage on schema public to anon, authenticated;
grant select on public.groups to anon, authenticated;
grant insert, update, delete on public.groups to authenticated;
grant execute on function public.my_role(), public.my_group_id(), public.is_admin(), public.is_coach(),
  public.owns_runner(uuid), public.can_manage_group(uuid), public.can_access_runner(uuid),
  public.can_manage_runner(uuid), public.admin_assign_member(uuid, uuid, text)
  to authenticated;
revoke all on function public.admin_assign_member(uuid, uuid, text) from public, anon;
grant execute on function public.admin_assign_member(uuid, uuid, text) to authenticated;

create policy "groups public signup list" on public.groups
  for select to anon using (is_active);
create policy "groups authenticated list" on public.groups
  for select to authenticated using (is_active or public.is_admin());
create policy "groups admin create" on public.groups
  for insert to authenticated with check (public.is_admin());
create policy "groups admin update" on public.groups
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "groups admin delete" on public.groups
  for delete to authenticated using (public.is_admin());

create policy "profiles group read" on public.profiles
  for select to authenticated using (id = auth.uid() or group_id = public.my_group_id() or public.is_admin());
create policy "profiles own update" on public.profiles
  for update to authenticated using (id = auth.uid())
  with check (id = auth.uid() and role = public.my_role() and group_id = public.my_group_id());
create policy "profiles admin update" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "runners group read" on public.runners
  for select to authenticated using (group_id = public.my_group_id() or user_id = auth.uid() or public.is_admin());
create policy "runners group insert" on public.runners
  for insert to authenticated with check (public.can_manage_group(group_id));
create policy "runners update own or manager" on public.runners
  for update to authenticated using (user_id = auth.uid() or public.can_manage_group(group_id))
  with check ((user_id = auth.uid() and group_id = public.my_group_id()) or public.can_manage_group(group_id));
create policy "runners manager delete" on public.runners
  for delete to authenticated using (public.can_manage_group(group_id));

create policy "weekly mileage group read" on public.weekly_mileage
  for select to authenticated using (public.can_access_runner(runner_id));
create policy "weekly mileage insert" on public.weekly_mileage
  for insert to authenticated with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "weekly mileage update" on public.weekly_mileage
  for update to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id))
  with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "weekly mileage delete" on public.weekly_mileage
  for delete to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));

create policy "daily mileage group read" on public.daily_mileage
  for select to authenticated using (public.can_access_runner(runner_id));
create policy "daily mileage insert" on public.daily_mileage
  for insert to authenticated with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "daily mileage update" on public.daily_mileage
  for update to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id))
  with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "daily mileage delete" on public.daily_mileage
  for delete to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));

create policy "time trials group read" on public.time_trials
  for select to authenticated using (public.can_access_runner(runner_id));
create policy "time trials insert" on public.time_trials
  for insert to authenticated with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "time trials update" on public.time_trials
  for update to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id))
  with check (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));
create policy "time trials delete" on public.time_trials
  for delete to authenticated using (public.owns_runner(runner_id) or public.can_manage_runner(runner_id));

create policy "workouts group read" on public.workouts
  for select to authenticated using (group_id = public.my_group_id() or public.is_admin());
create policy "workouts coach insert" on public.workouts
  for insert to authenticated with check (public.is_coach() and public.can_manage_group(group_id) and created_by = auth.uid());
create policy "workouts coach update" on public.workouts
  for update to authenticated using (public.is_coach() and public.can_manage_group(group_id))
  with check (public.is_coach() and public.can_manage_group(group_id));
create policy "workouts coach delete" on public.workouts
  for delete to authenticated using (public.is_coach() and public.can_manage_group(group_id));

-- Existing installations promote their first coach above. On a clean deployment,
-- the first signup becomes admin; subsequent signups join as runners.
