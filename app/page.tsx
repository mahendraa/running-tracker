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

  const profileRes = await supabase.from('profiles')
    .select('id, display_name, role, group_id, weekly_target_km, access_status')
    .eq('id', user.id).maybeSingle();
  if (profileRes.error || !profileRes.data) {
    return <div className="page"><div className="banner err" role="alert">Could not load your account. Please try again.</div></div>;
  }
  if (profileRes.data.access_status !== 'active') {
    const status = profileRes.data.access_status;
    return (
      <div className="auth-wrap">
        <section className="auth">
          <h1>{status === 'pending' ? 'Approval pending' : status === 'disabled' ? 'Account disabled' : 'Request declined'}</h1>
          <p className="muted">{status === 'pending' ? 'Your SSA club request is waiting for a Coach or Admin to approve it.' : 'Contact your Coach or Admin if you need access to the club.'}</p>
          <a className="btn ghost" href="/">Refresh status</a>
          <form action="/auth/signout" method="post"><button className="btn" type="submit">Sign out</button></form>
        </section>
      </div>
    );
  }

  const today = isoOf(Date.now());
  const since = addDays(today, -370);

  const [runnersRes, activeProfilesRes, weeksRes, dailyRes, trialsRes] = await Promise.all([
    supabase.from('runners').select('id, name, user_id, created_at').order('created_at'),
    supabase.from('profiles').select('id').eq('access_status', 'active'),
    supabase.from('weekly_mileage').select('runner_id, week_start, km').gte('week_start', since),
    loadDailyMileage(supabase),
    supabase
      .from('time_trials')
      .select('id, runner_id, trial_date, distance_km, splits_sec, avg_heart_rate, max_heart_rate')
      .order('trial_date', { ascending: false })
      .limit(2000),
  ]);

  const failed = [runnersRes, activeProfilesRes, weeksRes, trialsRes, dailyRes].find((r) => r.error);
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

  const profile: Profile = {
    ...profileRes.data,
    weekly_target_km: profileRes.data.weekly_target_km == null ? null : Number(profileRes.data.weekly_target_km),
  };
  const activeIds = new Set((activeProfilesRes.data ?? []).map((p) => p.id));

  const groupRes = profile.group_id
    ? await supabase.from('groups').select('name').eq('id', profile.group_id).maybeSingle()
    : { data: null, error: null };

  return (
    <Dashboard
      profile={profile}
      groupName={groupRes.data?.name ?? 'Your group'}
      runners={((runnersRes.data ?? []) as Runner[]).filter((r) => !r.user_id || activeIds.has(r.user_id))}
      weeks={(weeksRes.data ?? []) as WeekRow[]}
      daily={(dailyRes.data ?? []) as DayMileage[]}
      trials={(trialsRes.data ?? []) as Trial[]}
      today={today}
    />
  );
}
