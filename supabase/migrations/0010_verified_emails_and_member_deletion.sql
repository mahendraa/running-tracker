-- Require a verified Supabase Auth email before a runner can be approved.
drop function if exists public.list_runner_access();
create function public.list_runner_access()
returns table (
  user_id uuid, display_name text, email text, email_verified boolean,
  group_id uuid, group_name text, access_status text, access_updated_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select p.id, p.display_name, u.email::text, (u.email_confirmed_at is not null),
    p.group_id, g.name, p.access_status, p.access_updated_at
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
  target_email_verified boolean;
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
  if p_status = 'active' then
    select email_confirmed_at is not null into target_email_verified
      from auth.users where id = p_user_id;
    if not coalesce(target_email_verified, false) then
      raise exception 'Runner must verify their email before approval';
    end if;
  end if;
  update public.profiles set access_status = p_status, access_updated_at = now(),
    access_updated_by = auth.uid() where id = p_user_id;
end;
$$;

-- Admin-only permanent removal. The exact email must be supplied again to
-- prevent deleting a duplicate account by display name or an incorrect row.
create or replace function public.admin_delete_member(p_user_id uuid, p_expected_email text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  actual_email text;
  target_role text;
begin
  if not public.is_admin() then raise exception 'Only an Admin can permanently delete an account'; end if;
  select p.role, u.email into target_role, actual_email
  from public.profiles p join auth.users u on u.id = p.id
  where p.id = p_user_id for update of p;
  if not found then raise exception 'Account not found'; end if;
  if target_role = 'admin' then raise exception 'Admin accounts cannot be deleted here'; end if;
  if lower(btrim(coalesce(p_expected_email, ''))) <> lower(coalesce(actual_email, '')) then
    raise exception 'The email does not match this account';
  end if;
  delete from public.runners where user_id = p_user_id;
  delete from auth.users where id = p_user_id;
end;
$$;

create or replace function public.admin_member_emails()
returns table (user_id uuid, email text)
language sql stable security definer set search_path = public
as $$
  select p.id, u.email::text from public.profiles p
  join auth.users u on u.id = p.id
  where p.role <> 'admin' and public.is_admin()
  order by p.display_name, p.id;
$$;

revoke all on function public.admin_delete_member(uuid, text) from public, anon;
grant execute on function public.admin_delete_member(uuid, text) to authenticated;
revoke all on function public.admin_member_emails() from public, anon;
grant execute on function public.admin_member_emails() to authenticated;
