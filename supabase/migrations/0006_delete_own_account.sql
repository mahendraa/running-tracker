-- Allow a signed-in person to delete their account and all data attached to
-- their own runner profile in one database transaction.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'You must be signed in to delete your account.';
  end if;

  -- The runner foreign keys cascade to daily mileage, weekly mileage, and trials.
  delete from public.runners where user_id = current_user_id;
  delete from auth.users where id = current_user_id;

  if not found then
    raise exception 'The signed-in account could not be found.';
  end if;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
