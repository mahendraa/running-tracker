import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { addDays, isoOf } from '@/lib/format';
import type { DayMileage, Profile, Runner, Trial, WeekRow } from '@/lib/types';
import Dashboard from '@/components/Dashboard';

export const dynamic = 'force-dynamic';

async function loadDailyMileage(supabase: Awaited<ReturnType<typeof createClient>>) {
  const rows: DayMileage[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('daily_mileage')
      .select('runner_id, mileage_date, km, updated_at')
      .order('mileage_date')
      .range(from, from + 999);
    if (error) return { data: null, error };
    const page = (data ?? []) as DayMileage[];
    rows.push(...page);
    if (page.length < 1000) return { data: rows, error: null };
  }
}

export default async function Page() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const today = isoOf(Date.now());
  const since = addDays(today, -370);

  const [profileRes, runnersRes, weeksRes, dailyRes, trialsRes] = await Promise.all([
    supabase.from('profiles').select('id, display_name, role, group_id, weekly_target_km').eq('id', user.id).maybeSingle(),
    supabase.from('runners').select('id, name, user_id, created_at').order('created_at'),
    supabase.from('weekly_mileage').select('runner_id, week_start, km').gte('week_start', since),
    loadDailyMileage(supabase),
    supabase
      .from('time_trials')
      .select('id, runner_id, trial_date, distance_km, splits_sec, avg_heart_rate, max_heart_rate')
      .order('trial_date', { ascending: false })
      .limit(2000),
  ]);

  const failed = [profileRes, runnersRes, weeksRes, trialsRes, dailyRes].find((r) => r.error);
  if (failed?.error) {
    return (
      <div className="page">
        <div className="banner err" role="alert">
          Could not load data: {failed.error.message}. Check that all SQL migrations in supabase/migrations have been
          run on this Supabase project.
        </div>
      </div>
    );
  }

  const profile: Profile = profileRes.data
    ? {
        ...profileRes.data,
        weekly_target_km: profileRes.data.weekly_target_km == null ? null : Number(profileRes.data.weekly_target_km),
      }
    : { id: user.id, display_name: user.email ?? 'You', role: 'runner', group_id: '', weekly_target_km: null };

  const groupRes = profile.group_id
    ? await supabase.from('groups').select('name').eq('id', profile.group_id).maybeSingle()
    : { data: null, error: null };

  return (
    <Dashboard
      profile={profile}
      groupName={groupRes.data?.name ?? 'Your group'}
      runners={(runnersRes.data ?? []) as Runner[]}
      weeks={(weeksRes.data ?? []) as WeekRow[]}
      daily={(dailyRes.data ?? []) as DayMileage[]}
      trials={(trialsRes.data ?? []) as Trial[]}
      today={today}
    />
  );
}
