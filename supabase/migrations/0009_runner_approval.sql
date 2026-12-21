-- Existing members keep access. New runners require approval.
alter table public.profiles add column access_status text not null default 'active'
  check (access_status in ('pending', 'active', 'disabled', 'rejected'));
alter table public.profiles add column access_updated_at timestamptz not null default now();
alter table public.profiles add column access_updated_by uuid references public.profiles(id) on delete set null;
alter table public.profiles add constraint profiles_staff_access_active
  check (role = 'runner' or access_status = 'active');
create index profiles_group_access_idx on public.profiles(group_id, access_status);

create or replace function public.is_active_member()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and access_status = 'active');
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_active_member() and coalesce(public.my_role() = 'admin', false); $$;

create or replace function public.is_coach()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_active_member() and coalesce(public.my_role() = 'coach', false); $$;

create or replace function public.runner_account_active(uid uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select uid is null or exists (
    select 1 from public.profiles where id = uid and access_status = 'active'
  );
$$;

create or replace function public.can_access_runner(rid uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_active_member() and (
    public.is_admin() or exists (
      select 1 from public.runners r where r.id = rid and (
        r.user_id = auth.uid() or public.can_manage_group(r.group_id)
        or (r.group_id = public.my_group_id() and public.runner_account_active(r.user_id))
      )
    )
  );
$$;

-- Restrictive policies also cover existing owner policies and direct API calls.
create policy "active profiles read" on public.profiles as restrictive
  for select to authenticated using (
    id = auth.uid() or (public.is_active_member() and (
      public.is_admin() or public.can_manage_group(group_id)
      or (group_id = public.my_group_id() and access_status = 'active')
    ))
  );
create policy "active profiles update" on public.profiles as restrictive
  for update to authenticated using (public.is_active_member()) with check (public.is_active_member());

-- Profile access status, roles and group assignments are changed through RPCs.
revoke update on public.profiles from public, anon, authenticated;
grant update (display_name, weekly_target_km) on public.profiles to authenticated;

create policy "active runners access" on public.runners as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());
create policy "active runner records read" on public.runners as restrictive
  for select to authenticated using (
    user_id = auth.uid() or public.can_manage_group(group_id) or public.runner_account_active(user_id)
  );
create policy "active weekly access" on public.weekly_mileage as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());
create policy "active daily access" on public.daily_mileage as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());
create policy "active trials access" on public.time_trials as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());
create policy "active workouts access" on public.workouts as restrictive
  for all to authenticated using (public.is_active_member()) with check (public.is_active_member());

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
  select case when exists (select 1 from public.profiles where role = 'admin')
    then 'runner' else 'admin' end into v_role;
  insert into public.profiles (id, display_name, role, group_id, access_status)
    values (new.id, v_name, v_role, v_group_id, case when v_role = 'admin' then 'active' else 'pending' end);
  insert into public.runners (name, user_id, group_id) values (v_name, new.id, v_group_id);
  return new;
end;
$$;

-- Only managers can see runner emails and approval records in their scope.
create or replace function public.list_runner_access()
returns table (
  user_id uuid, display_name text, email text, group_id uuid,
  group_name text, access_status text, access_updated_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select p.id, p.display_name, u.email::text, p.group_id, g.name, p.access_status, p.access_updated_at
  from public.profiles p
  join auth.users u on u.id = p.id
  join public.groups g on g.id = p.group_id
  where p.role = 'runner' and public.can_manage_group(p.group_id)
  order by p.display_name, p.id;
$$;

create or replace function public.set_runner_access(p_user_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  target public.profiles%rowtype;
begin
  select * into target from public.profiles where id = p_user_id for update;
  if not found or target.role <> 'runner' or not public.can_manage_group(target.group_id) then
    raise exception 'You cannot manage this runner';
  end if;
  if p_status is null or p_status not in ('active', 'disabled', 'rejected') then
    raise exception 'Invalid access status';
  end if;
  if p_status = 'rejected' and target.access_status <> 'pending' then
    raise exception 'Only pending requests can be rejected';
  end if;
  update public.profiles set access_status = p_status, access_updated_at = now(),
    access_updated_by = auth.uid() where id = p_user_id;
end;
$$;

revoke all on function public.list_runner_access(), public.set_runner_access(uuid, text) from public, anon;
grant execute on function public.list_runner_access(), public.set_runner_access(uuid, text) to authenticated;
revoke all on function public.is_active_member(), public.runner_account_active(uuid) from public, anon;
grant execute on function public.is_active_member(), public.runner_account_active(uuid) to authenticated;
