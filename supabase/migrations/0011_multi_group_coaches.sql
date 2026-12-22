-- Add Top Gear MIG and allow one coach account to manage multiple groups.
insert into public.groups (name) values ('Top Gear MIG') on conflict (name) do nothing;

create or replace function public.can_manage_group(gid uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_admin() or (
    public.is_coach() and exists (
      select 1 from public.groups g where g.id = gid and g.is_active and g.coach_user_id = auth.uid()
    )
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

-- Coaches are assigned per group. Keeping the profile's home group untouched
-- when assigning a coach lets the same account coach more than one group.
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

  if p_role = 'coach' then
    select coach_user_id into v_existing_coach from public.groups where id = p_group_id for update;
    if v_existing_coach is not null and v_existing_coach <> p_user_id then
      update public.groups set coach_user_id = null where id = p_group_id;
      if not exists (select 1 from public.groups where coach_user_id = v_existing_coach) then
        update public.profiles set role = 'runner' where id = v_existing_coach and role = 'coach';
      end if;
    end if;
    update public.groups set coach_user_id = p_user_id where id = p_group_id;
    update public.profiles set role = 'coach' where id = p_user_id;
  else
    update public.groups set coach_user_id = null where coach_user_id = p_user_id;
    update public.profiles set group_id = p_group_id, role = 'runner' where id = p_user_id;
    update public.runners set group_id = p_group_id where user_id = p_user_id;
  end if;
end;
$$;

create or replace function public.my_accessible_groups()
returns table (id uuid, name text, can_manage boolean)
language sql stable security definer set search_path = public
as $$
  select g.id, g.name, public.can_manage_group(g.id)
  from public.groups g
  where g.is_active and public.is_active_member()
    and (public.is_admin() or g.id = public.my_group_id() or public.can_manage_group(g.id))
  order by g.name;
$$;

revoke all on function public.my_accessible_groups() from public, anon;
grant execute on function public.my_accessible_groups() to authenticated;

drop policy if exists "profiles group read" on public.profiles;
create policy "profiles group read" on public.profiles for select to authenticated
  using (id = auth.uid() or group_id = public.my_group_id() or public.can_manage_group(group_id) or public.is_admin());

drop policy if exists "runners group read" on public.runners;
create policy "runners group read" on public.runners for select to authenticated
  using (group_id = public.my_group_id() or public.can_manage_group(group_id) or user_id = auth.uid() or public.is_admin());

drop policy if exists "workouts group read" on public.workouts;
create policy "workouts group read" on public.workouts for select to authenticated
  using (group_id = public.my_group_id() or public.can_manage_group(group_id) or public.is_admin());
