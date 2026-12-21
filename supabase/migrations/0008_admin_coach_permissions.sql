-- Admins can use the same workout controls as coaches. Coaches remain limited
-- to the group assigned to them; admins can manage workouts in every group.

drop policy if exists "workouts coach insert" on public.workouts;
drop policy if exists "workouts coach update" on public.workouts;
drop policy if exists "workouts coach delete" on public.workouts;

create policy "workouts manager insert" on public.workouts
  for insert to authenticated
  with check (public.can_manage_group(group_id) and created_by = auth.uid());

create policy "workouts manager update" on public.workouts
  for update to authenticated
  using (public.can_manage_group(group_id))
  with check (public.can_manage_group(group_id));

create policy "workouts manager delete" on public.workouts
  for delete to authenticated
  using (public.can_manage_group(group_id));
