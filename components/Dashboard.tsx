'use client';

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { toCsv, downloadText } from '@/lib/csv';
import { fmtT, todayLocal } from '@/lib/format';
import { compute, resolveSel } from '@/lib/stats';
import type { DayMileage, Profile, Runner, RunningGroup, Sel, Trial, WeekRow } from '@/lib/types';
import { TipProvider } from './Tip';
import Tiles from './Tiles';
import MileageGrid from './MileageGrid';
import type { MileageView } from './MileageGrid';
import MileageChart from './MileageChart';
import TrialPanel from './TrialPanel';
import Roster from './Roster';
import AllMembersView from './AllMembersView';
import WorkoutsView from './WorkoutsView';
import AdminView from './AdminView';
import RunnerAccessView from './RunnerAccessView';
import GarminPanel from './GarminPanel';
import { GarminImportForm, MileageForm, RunnerForm, SettingsForm, TrialForm, type Done } from './Forms';

type Modal = null | 'runner' | 'mileage' | 'garmin-import' | 'trial' | 'heart-rate' | 'settings';
type Props = { profile: Profile; groups: RunningGroup[]; runners: Runner[]; weeks: WeekRow[]; daily: DayMileage[]; trials: Trial[]; today: string };

export default function Dashboard({ profile, groups, runners, weeks, daily, trials, today: serverToday }: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [today, setToday] = useState(serverToday);
  const [selectedGroupId, setSelectedGroupId] = useState(() => groups.find((group) => group.id === profile.group_id)?.id ?? groups[0]?.id ?? '');
  const [sel, setSel] = useState<Sel>(() => ({ runnerId: runners.find((r) => r.user_id === profile.id)?.id ?? runners[0]?.id ?? null, dist: 5, trialId: null }));
  const [modal, setModal] = useState<Modal>(null);
  const [editingTrialId, setEditingTrialId] = useState<string | null>(null);
  const [mileageDate, setMileageDate] = useState(serverToday);
  const [mileageKm, setMileageKm] = useState<number | undefined>();
  const [mileageView, setMileageView] = useState<MileageView>('week');
  const [mileageAnchor, setMileageAnchor] = useState(serverToday);
  const [dashboardView, setDashboardView] = useState<'runner' | 'all' | 'workouts' | 'admin' | 'access' | 'garmin'>('runner');
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  // The server renders with its own date; switch to the viewer's local date once mounted.
  useEffect(() => setToday(todayLocal()), []);
  useEffect(() => {
    let checking = false;
    async function checkAccess() {
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const { data } = await createClient().from('profiles').select('access_status').eq('id', profile.id).maybeSingle();
        if (data && data.access_status !== 'active') window.location.replace('/');
      } finally {
        checking = false;
      }
    }
    const timer = window.setInterval(() => void checkAccess(), 30000);
    const onFocus = () => void checkAccess();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [profile.id]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(null), 5000);
    return () => clearTimeout(t);
  }, [confirm]);

  const groupName = groups.find((group) => group.id === selectedGroupId)?.name ?? 'Your group';
  const groupRunners = useMemo(() => runners.filter((runner) => runner.group_id === selectedGroupId), [runners, selectedGroupId]);
  const groupRunnerIds = useMemo(() => new Set(groupRunners.map((runner) => runner.id)), [groupRunners]);
  const groupWeeks = useMemo(() => weeks.filter((week) => groupRunnerIds.has(week.runner_id)), [weeks, groupRunnerIds]);
  const groupDaily = useMemo(() => daily.filter((entry) => groupRunnerIds.has(entry.runner_id)), [daily, groupRunnerIds]);
  const groupTrials = useMemo(() => trials.filter((trial) => groupRunnerIds.has(trial.runner_id)), [trials, groupRunnerIds]);
  const c = useMemo(() => compute(groupRunners, groupWeeks, groupTrials, today, groupDaily), [groupRunners, groupWeeks, groupTrials, today, groupDaily]);
  const eff = useMemo(() => resolveSel(c, sel), [c, sel]);

  const isAdmin = profile.role === 'admin';
  const canManage = isAdmin || !!groups.find((group) => group.id === selectedGroupId)?.can_manage;
  const showGroupPicker = isAdmin || profile.role === 'coach';
  const sortedGroups = useMemo(() => [...groups].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })), [groups]);
  const sortedRunners = useMemo(() => [...groupRunners].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)), [groupRunners]);
  const selectedRunner = c.runners.find((r) => r.id === eff.runnerId);
  const canWrite = useCallback(
    (rid: string) => canManage || c.runners.find((r) => r.id === rid)?.user_id === profile.id,
    [canManage, c.runners, profile.id],
  );
  const writable = c.runners.filter((r) => canWrite(r.id));
  const selectedWritable = selectedRunner && canWrite(selectedRunner.id) ? selectedRunner : undefined;

  const refresh = () => startTransition(() => router.refresh());
  const closeModal = useCallback(() => setModal(null), []);
  const done: Done = (message, s) => {
    setModal(null);
    setEditingTrialId(null);
    setToast(message);
    if (s) setSel(s);
    refresh();
  };

  function selectRunner(id: string) {
    setSel({ runnerId: id, dist: eff.dist, trialId: null });
  }

  function selectGroup(id: string) {
    const available = runners.filter((runner) => runner.group_id === id)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
    setSelectedGroupId(id);
    setSel({ runnerId: available.find((runner) => runner.user_id === profile.id)?.id ?? available[0]?.id ?? null, dist: 5, trialId: null });
    if (dashboardView === 'access' && !groups.find((group) => group.id === id)?.can_manage && !isAdmin) setDashboardView('runner');
    if (dashboardView === 'garmin' && !available.some((runner) => runner.user_id === profile.id) && !groups.find((group) => group.id === id)?.can_manage && !isAdmin) setDashboardView('runner');
  }

  function openMileage(date = today, km?: number) {
    setMileageDate(date);
    setMileageKm(km);
    setModal('mileage');
  }

  async function remove(kind: 'trial' | 'runner', id: string) {
    const key = `${kind === 'trial' ? 't' : 'r'}:${id}`;
    if (confirm !== key) {
      setConfirm(key);
      return;
    }
    setConfirm(null);
    const { error } = await createClient()
      .from(kind === 'trial' ? 'time_trials' : 'runners')
      .delete()
      .eq('id', id);
    if (error) {
      setToast(`Could not remove: ${error.message}`);
      return;
    }
    setToast(kind === 'trial' ? 'Time trial removed' : 'Runner removed');
    refresh();
  }

  async function fetchAll<T>(table: string, columns: string, order: string): Promise<T[]> {
    const supabase = createClient();
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(table).select(columns).order(order).range(from, from + 999);
      if (error) throw error;
      out.push(...((data ?? []) as T[]));
      if (!data || data.length < 1000) break;
    }
    return out;
  }

  async function exportCsv(kind: 'weeks' | 'trials') {
    try {
      const name = (id: string) => c.runners.find((r) => r.id === id)?.name ?? '';
      if (kind === 'weeks') {
        const rows = await fetchAll<WeekRow>('weekly_mileage', 'runner_id, week_start, km', 'week_start');
        downloadText('weekly-mileage.csv', toCsv([['runner', 'week_start', 'km'], ...rows.filter((w) => groupRunnerIds.has(w.runner_id)).map((w) => [name(w.runner_id), w.week_start, Number(w.km)])]));
      } else {
        const rows = await fetchAll<Trial>('time_trials', 'id, runner_id, trial_date, distance_km, splits_sec, avg_heart_rate, max_heart_rate', 'trial_date');
        const head = ['runner', 'date', 'distance_km', 'total', 'avg_pace_per_km', 'avg_heart_rate_bpm', 'max_heart_rate_bpm', ...Array.from({ length: 10 }, (_, k) => `km${k + 1}`)];
        downloadText(
          'time-trials.csv',
          toCsv([
            head,
            ...rows.filter((t) => groupRunnerIds.has(t.runner_id)).map((t) => {
              const sp = t.splits_sec.map(Number);
              const total = sp.reduce((a, b) => a + b, 0);
              return [name(t.runner_id), t.trial_date, t.distance_km, fmtT(total), fmtT(total / t.distance_km), t.avg_heart_rate, t.max_heart_rate, ...Array.from({ length: 10 }, (_, k) => (sp[k] != null ? fmtT(sp[k]) : ''))];
            }),
          ]),
        );
      }
    } catch (e) {
      setToast(`Export failed: ${(e as { message?: string }).message ?? 'unknown error'}`);
    }
  }

  return (
    <TipProvider>
      <div className="page">
        <header className="top">
          <div>
            <h1>Running Tracker</h1>
            <p className="sub">Weekly mileage and 5K / 10K time-trial splits for every runner</p>
          </div>
          <div className="actions">
            {dashboardView === 'runner' && selectedWritable && (
              <>
                <button className="btn" onClick={() => openMileage()}>
                  Log mileage
                </button>
                <button className="btn ghost" onClick={() => setModal('garmin-import')}>
                  Import Garmin CSV
                </button>
                <button className="btn" onClick={() => setModal('trial')}>
                  Add time trial
                </button>
              </>
            )}
            {canManage && (dashboardView === 'runner' || dashboardView === 'all') && (
              <button className="btn ghost" onClick={() => setModal('runner')}>
                Add runner
              </button>
            )}
          </div>
        </header>

        <nav className="dashboard-tabs" aria-label="Dashboard view">
          {c.runners.length > 0 && <>
            <button type="button" className={`dashboard-tab${dashboardView === 'runner' ? ' active' : ''}`} aria-pressed={dashboardView === 'runner'} onClick={() => setDashboardView('runner')}>Runner detail</button>
            <button type="button" className={`dashboard-tab${dashboardView === 'all' ? ' active' : ''}`} aria-pressed={dashboardView === 'all'} onClick={() => setDashboardView('all')}>All members</button>
          </>}
          {selectedWritable && <button type="button" className={`dashboard-tab${dashboardView === 'garmin' ? ' active' : ''}`} aria-pressed={dashboardView === 'garmin'} onClick={() => setDashboardView('garmin')}>Garmin sync</button>}
          <button type="button" className={`dashboard-tab${dashboardView === 'workouts' ? ' active' : ''}`} aria-pressed={dashboardView === 'workouts'} onClick={() => setDashboardView('workouts')}>Workouts</button>
          {canManage && <button type="button" className={`dashboard-tab${dashboardView === 'access' ? ' active' : ''}`} aria-pressed={dashboardView === 'access'} onClick={() => setDashboardView('access')}>Runner access</button>}
          {isAdmin && <button type="button" className={`dashboard-tab${dashboardView === 'admin' ? ' active' : ''}`} aria-pressed={dashboardView === 'admin'} onClick={() => setDashboardView('admin')}>Admin</button>}
        </nav>

        {(showGroupPicker || (dashboardView === 'runner' && sortedRunners.length > 0)) && (
          <div className="dashboard-selectors">
            {showGroupPicker && <label>
              <span>Running group</span>
              <select value={selectedGroupId} onChange={(event) => selectGroup(event.target.value)}>
                {sortedGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </select>
            </label>}
            {dashboardView === 'runner' && sortedRunners.length > 0 && <label>
              <span>Runner</span>
              <select value={eff.runnerId ?? ''} onChange={(event) => selectRunner(event.target.value)}>
                {sortedRunners.map((runner) => <option key={runner.id} value={runner.id}>{runner.name}{runner.user_id === profile.id ? ' · You' : ''}</option>)}
              </select>
            </label>}
          </div>
        )}

        <div className="status">
          <span className="who">
            <b>{profile.display_name || 'You'}</b>
            <span className="pill">{profile.role.toUpperCase()}</span>
            <span className="pill lead">{groupName}</span>
          </span>
          <button className="lnk muted small" onClick={() => setModal('settings')}>
            Settings
          </button>
          <a className="lnk muted small" href="/privacy">Privacy</a>
          <a className="lnk muted small" href="/delete-account">Delete account</a>
          <form action="/auth/signout" method="post">
            <button className="lnk muted small" type="submit">
              Sign out
            </button>
          </form>
        </div>

        {c.runners.length === 0 && (
          <div className="banner">
            {canManage ? 'No runners yet. Use Add runner to start your team.' : 'No runners yet. Ask a coach to add you.'}
          </div>
        )}
        {c.runners.length > 0 && writable.length === 0 && (
          <div className="banner">You can view the team. Ask a coach if you need to log for a runner.</div>
        )}

        {dashboardView === 'access' && canManage ? (
          <RunnerAccessView />
        ) : dashboardView === 'admin' && isAdmin ? (
          <AdminView currentUserId={profile.id} />
        ) : dashboardView === 'garmin' && selectedWritable ? (
          <GarminPanel runner={selectedWritable} onReviewed={refresh} />
        ) : dashboardView === 'workouts' ? (
          <WorkoutsView canManage={canManage} groupId={selectedGroupId} groupName={groupName} />
        ) : dashboardView === 'all' && c.runners.length > 0 ? (
          <AllMembersView runners={c.runners} entries={groupDaily} legacyWeeks={groupWeeks} trials={c.trials} today={today} />
        ) : dashboardView === 'runner' && (
          <>
            <Tiles c={c} profile={profile} runner={selectedRunner} daily={groupDaily} today={today} />
            <MileageChart runner={selectedRunner} entries={groupDaily} view={mileageView} anchor={mileageAnchor} />
            <MileageGrid runner={selectedRunner} entries={groupDaily} legacyWeeks={groupWeeks} today={today} view={mileageView} setView={setMileageView} anchor={mileageAnchor} setAnchor={setMileageAnchor} canEdit={!!selectedWritable} onEdit={openMileage} />
            <TrialPanel
              c={c}
              sel={eff}
              setSel={setSel}
              canWrite={canWrite}
              confirm={confirm}
              onRemove={(id) => remove('trial', id)}
              onAdd={() => {
                setEditingTrialId(null);
                setModal('trial');
              }}
              onEditTrial={(trialId) => {
                setSel({ ...eff, trialId });
                setEditingTrialId(trialId);
                setModal('trial');
              }}
            />
            <Roster c={c} meId={profile.id} canManage={canManage} confirm={confirm} onSelect={selectRunner} onRemove={(id) => remove('runner', id)} />
          </>
        )}

        {dashboardView === 'runner' && c.runners.length > 0 && (
          <div className="foot">
            <span className="muted small">Export all data as CSV for spreadsheets.</span>
            <span className="actions">
              <button className="btn ghost" onClick={() => exportCsv('weeks')}>
                Weekly mileage CSV
              </button>
              <button className="btn ghost" onClick={() => exportCsv('trials')}>
                Time trials CSV
              </button>
            </span>
          </div>
        )}
      </div>

      {modal === 'runner' && <RunnerForm onDone={done} onClose={closeModal} />}
      {modal === 'mileage' && selectedWritable && (
        <MileageForm runner={selectedWritable} today={today} initialDate={mileageDate} initialKm={mileageKm} onDone={done} onClose={closeModal} />
      )}
      {modal === 'garmin-import' && selectedWritable && (
        <GarminImportForm runner={selectedWritable} onDone={done} onClose={closeModal} />
      )}
      {modal === 'trial' && selectedWritable && (
        <TrialForm runners={[selectedWritable]} defaultRunnerId={selectedWritable.id} defaultDist={eff.dist} today={today} initialTrial={editingTrialId ? c.trials.find((t) => t.id === editingTrialId) : undefined} onDone={done} onClose={closeModal} />
      )}
      {modal === 'settings' && <SettingsForm profile={profile} onDone={done} onClose={closeModal} />}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </TipProvider>
  );
}
