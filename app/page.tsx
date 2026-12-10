import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { addDays, isoOf, weekOf } from '@/lib/format';
import { NW } from '@/lib/stats';
import type { Profile, Runner, Trial, WeekRow } from '@/lib/types';
import Dashboard from '@/components/Dashboard';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const today = isoOf(Date.now());
  // Fetch a little more than the grid shows so week boundaries across time zones are covered.
  const since = addDays(weekOf(today), -7 * (NW + 1));

  const [profileRes, runnersRes, weeksRes, trialsRes] = await Promise.all([
    supabase.from('profiles').select('id, display_name, role, weekly_target_km').eq('id', user.id).maybeSingle(),
    supabase.from('runners').select('id, name, user_id, created_at').order('created_at'),
    supabase.from('weekly_mileage').select('runner_id, week_start, km').gte('week_start', since),
    supabase
      .from('time_trials')
      .select('id, runner_id, trial_date, distance_km, splits_sec, avg_heart_rate, max_heart_rate')
      .order('trial_date', { ascending: false })
      .limit(2000),
  ]);

  const failed = [profileRes, runnersRes, weeksRes, trialsRes].find((r) => r.error);
  if (failed?.error) {
    return (
      <div className="page">
        <div className="banner err" role="alert">
          Could not load data: {failed.error.message}. Check that supabase/migrations/0001_running_tracker.sql has been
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
    : { id: user.id, display_name: user.email ?? 'You', role: 'runner', weekly_target_km: null };

  return (
    <Dashboard
      profile={profile}
      runners={(runnersRes.data ?? []) as Runner[]}
      weeks={(weeksRes.data ?? []) as WeekRow[]}
      trials={(trialsRes.data ?? []) as Trial[]}
      today={today}
    />
  );
}
