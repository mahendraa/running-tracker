-- Existing installations that already ran 0001 need these privileges too.
-- RLS policies remain responsible for restricting which rows users can access.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.runners,
  public.weekly_mileage, public.time_trials to authenticated;
grant execute on function public.my_role(), public.is_coach(), public.owns_runner(uuid)
  to authenticated;
