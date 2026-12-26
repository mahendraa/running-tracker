-- Review one Garmin run as imported or ignored. Importing and daily-mileage
-- recomputation happen in one transaction, under the signed-in user's RLS.

create or replace function public.review_garmin_activity(
  p_activity_id uuid,
  p_import_state text
)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_runner_id uuid;
  v_activity_date date;
begin
  if p_import_state is distinct from 'imported'
     and p_import_state is distinct from 'ignored' then
    raise exception 'Choose imported or ignored';
  end if;

  update public.activities
     set import_state = p_import_state
   where id = p_activity_id
     and import_state = 'new'
  returning runner_id, start_time_local::date into v_runner_id, v_activity_date;

  if not found then
    raise exception 'This Garmin run is no longer waiting for review';
  end if;

  if p_import_state = 'imported' then
    perform public.recompute_daily_mileage(v_runner_id, v_activity_date);
  end if;
end;
$$;

revoke all on function public.review_garmin_activity(uuid, text) from public, anon;
grant execute on function public.review_garmin_activity(uuid, text) to authenticated;
