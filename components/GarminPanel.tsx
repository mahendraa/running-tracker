'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtKm, fmtT } from '@/lib/format';
import type { Runner } from '@/lib/types';

type Connection = {
  status: 'active' | 'paused' | 'error';
  route: string;
  last_synced_at: string | null;
  last_error: string | null;
};

type Activity = {
  id: string;
  runner_id: string;
  activity_type: string;
  start_time_local: string;
  distance_m: number;
  duration_s: number;
  avg_hr: number | null;
  max_hr: number | null;
};

type Split = { activity_id: string; km_index: number; split_sec: number };
type SyncRequest = { id: string; status: 'pending' | 'running' | 'done' | 'error'; created_at: string; error: string | null };

function messageOf(error: unknown) {
  const message = (error as { message?: string } | null)?.message;
  return /row-level security|permission denied/i.test(message ?? '')
    ? 'You do not have permission to do that.'
    : message || 'Please try again.';
}

function splitDate(value: string) {
  return value.slice(0, 10);
}

export default function GarminPanel({ runner, onReviewed }: { runner: Runner; onReviewed: () => void }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [splits, setSplits] = useState<Split[]>([]);
  const [request, setRequest] = useState<SyncRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyActivity, setBusyActivity] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const supabase = createClient();
    const [connectionRes, activitiesRes, requestRes] = await Promise.all([
      supabase.from('garmin_connections').select('status, route, last_synced_at, last_error').eq('runner_id', runner.id).maybeSingle(),
      supabase.from('activities').select('id, runner_id, activity_type, start_time_local, distance_m, duration_s, avg_hr, max_hr')
        .eq('runner_id', runner.id).eq('import_state', 'new').order('start_time_local', { ascending: false }).limit(100),
      supabase.from('sync_requests').select('id, status, created_at, error').eq('runner_id', runner.id)
        .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    const failed = connectionRes.error || activitiesRes.error || requestRes.error;
    if (failed) throw failed;

    const rows = (activitiesRes.data ?? []) as Activity[];
    let splitRows: Split[] = [];
    if (rows.length) {
      const splitRes = await supabase.from('activity_splits').select('activity_id, km_index, split_sec')
        .in('activity_id', rows.map((activity) => activity.id)).order('km_index');
      if (splitRes.error) throw splitRes.error;
      splitRows = (splitRes.data ?? []) as Split[];
    }
    setConnection(connectionRes.data as Connection | null);
    setActivities(rows);
    setSplits(splitRows);
    setRequest(requestRes.data as SyncRequest | null);
    setError('');
  }, [runner.id]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setConnection(null);
    setActivities([]);
    setSplits([]);
    setRequest(null);
    setNotice('');
    setError('');
    void load().catch((cause) => { if (mounted) setError(messageOf(cause)); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [load]);

  useEffect(() => {
    if (request?.status !== 'pending' && request?.status !== 'running') return;
    const timer = window.setInterval(() => {
      void load().catch((cause) => setError(messageOf(cause)));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load, request?.status]);

  async function requestSync() {
    if (connection?.status === 'paused' || busy || loading) return;
    setBusy(true);
    setError('');
    setNotice(`Syncing runs for ${runner.name}…`);
    setRequest({ id: 'on-demand', status: 'running', created_at: new Date().toISOString(), error: null });
    try {
      const endpoint = process.env.NEXT_PUBLIC_GARMIN_SYNC_URL?.replace(/\/$/, '');
      if (!endpoint) throw new Error('Garmin sync service URL is not configured.');
      const supabase = createClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Please sign in again before syncing Garmin.');
      const response = await fetch(`${endpoint}/api/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ runnerId: runner.id }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || `Garmin sync failed (${response.status}).`);
      await load();
      setNotice(`Sync completed for ${runner.name}. Review any new runs below.`);
    } catch (cause) {
      await load().catch((loadCause) => setError(messageOf(loadCause)));
      setError(messageOf(cause));
      setNotice('');
    } finally {
      setBusy(false);
    }
  }

  async function review(activity: Activity, decision: 'imported' | 'ignored') {
    if (busyActivity) return;
    setBusyActivity(activity.id);
    setError('');
    setNotice('');
    const { error: reviewError } = await createClient().rpc('review_garmin_activity', {
      p_activity_id: activity.id,
      p_import_state: decision,
    });
    if (reviewError) {
      setBusyActivity(null);
      setError(messageOf(reviewError));
      return;
    }
    await load().catch((cause) => setError(messageOf(cause)));
    setBusyActivity(null);
    setNotice(decision === 'imported' ? 'Run added to your tracker.' : 'Run ignored. It will stay out of your tracker.');
    onReviewed();
  }

  const splitMap = new Map<string, Split[]>();
  for (const split of splits) splitMap.set(split.activity_id, [...(splitMap.get(split.activity_id) ?? []), split]);
  const requestLabel = request?.status === 'pending' ? 'Waiting to sync'
    : request?.status === 'running' ? 'Syncing now'
      : request?.status === 'done' ? 'Last sync completed'
        : request?.status === 'error' ? 'Last sync failed' : 'No sync request yet';

  return (
    <section className="garmin-view">
      <section className="card">
        <div className="garmin-heading">
          <div>
            <h2>Garmin sync</h2>
            <p>Sync runs for {runner.name}, then review them before they affect your tracker.</p>
          </div>
          <button className="btn" type="button" onClick={requestSync} disabled={loading || connection?.status === 'paused' || busy || request?.status === 'pending' || (request?.status === 'running' && !busy)}>
            {busy ? 'Syncing…' : request?.status === 'pending' || request?.status === 'running' ? 'Syncing now' : 'Sync now'}
          </button>
        </div>
        <div className="garmin-status-grid">
          <div><span>Connection</span><b>{connection ? connection.status : loading ? 'Checking…' : 'Not connected'}</b></div>
          <div><span>Last sync</span><b>{connection?.last_synced_at ? new Date(connection.last_synced_at).toLocaleString() : 'Not synced yet'}</b></div>
          <div><span>Request</span><b>{requestLabel}</b></div>
        </div>
        {!connection && !loading && <p className="garmin-note">This runner has not synced yet. The first sync will create the connection when their Garmin credentials are configured.</p>}
        {connection?.status === 'paused' && <p className="garmin-note">Garmin sync is paused for this runner.</p>}
        {connection?.status === 'error' && connection.last_error && <p className="garmin-error">{connection.last_error}</p>}
        {request?.status === 'error' && request.error && <p className="garmin-error">{request.error}</p>}
        {notice && <p className="garmin-note" role="status">{notice}</p>}
        {error && <p className="garmin-error" role="alert">{error}</p>}
      </section>

      <section className="card">
        <div className="card-h">
          <div>
            <h2>Review new runs</h2>
            <p>Only runs you add here update daily mileage. Ignored runs remain out of the tracker.</p>
          </div>
          <span className="pill">{activities.length}{activities.length === 100 ? '+' : ''} waiting</span>
        </div>
        <p className="garmin-caution">If you already logged mileage manually on a run’s date, importing Garmin runs recalculates that day from imported runs.</p>
        {loading ? <div className="empty-s">Loading Garmin data…</div>
          : activities.length === 0 ? <div className="empty-s">No new Garmin runs to review.</div>
            : <div className="garmin-list">
              {activities.map((activity) => {
                const distance = Number(activity.distance_m) / 1000;
                const duration = Number(activity.duration_s);
                const pace = distance > 0 ? duration / distance : null;
                const activitySplits = splitMap.get(activity.id) ?? [];
                return (
                  <article className="garmin-run" key={activity.id}>
                    <div className="garmin-run-top">
                      <div>
                        <h3>{fmtDate(splitDate(activity.start_time_local))} <span>· {activity.start_time_local.slice(11, 16)}</span></h3>
                        <p className="muted">{activity.activity_type.replace(/_/g, ' ')}</p>
                      </div>
                      <div className="actions">
                        <button className="btn ghost" type="button" disabled={busyActivity === activity.id} onClick={() => review(activity, 'ignored')}>Ignore</button>
                        <button className="btn" type="button" disabled={busyActivity === activity.id} onClick={() => review(activity, 'imported')}>
                          {busyActivity === activity.id ? 'Saving…' : 'Add to tracker'}
                        </button>
                      </div>
                    </div>
                    <div className="garmin-run-facts">
                      <div><span>Distance</span><b>{fmtKm(distance)} km</b></div>
                      <div><span>Time</span><b>{fmtT(duration)}</b></div>
                      <div><span>Average pace</span><b>{pace == null ? '–' : `${fmtT(pace)} / km`}</b></div>
                      <div><span>Heart rate</span><b>{activity.avg_hr == null ? '–' : `${activity.avg_hr} bpm`}</b></div>
                      <div><span>Maximum heart rate</span><b>{activity.max_hr == null ? '–' : `${activity.max_hr} bpm`}</b></div>
                    </div>
                    {activitySplits.length > 0 && <div className="garmin-splits"><span>Per-km splits</span>{activitySplits.map((split) => <span key={`${activity.id}-${split.km_index}`}>Km {split.km_index}: {fmtT(Number(split.split_sec))}</span>)}</div>}
                  </article>
                );
              })}
            </div>}
      </section>
    </section>
  );
}
