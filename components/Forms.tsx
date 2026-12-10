'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { addDays, fmtDay, fmtKm, fmtT, isIso, parseTime, weekOf } from '@/lib/format';
import type { Dist, Profile, Runner, Sel, TrialX } from '@/lib/types';

export type Done = (message: string, sel?: Sel) => void;

const friendly = (msg: string) =>
  /row-level security|permission denied/i.test(msg) ? 'You do not have permission to do that.' : msg;

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" ref={ref}>
        <h2 id="sheet-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function Buttons({ ok, busy, onClose }: { ok: string; busy: boolean; onClose: () => void }) {
  return (
    <div className="row">
      <button type="button" className="btn ghost" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="btn" disabled={busy}>
        {busy ? 'Saving…' : ok}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ runner */

export function RunnerForm({ onDone, onClose }: { onDone: Done; onClose: () => void }) {
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setErr('Enter a name.');
    setBusy(true);
    const { data, error } = await createClient().from('runners').insert({ name: n }).select('id').single();
    setBusy(false);
    if (error) return setErr(friendly(error.message));
    onDone(`${n} added`, { runnerId: data.id as string, dist: 5, trialId: null });
  }

  return (
    <Modal title="Add runner" onClose={onClose}>
      <form onSubmit={submit}>
        <label htmlFor="runner-name">Name</label>
        <input id="runner-name" type="text" maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} required />
        <p className="hint">Runners without an account are logged by a coach. Anyone who signs up gets their own runner automatically.</p>
        <p className="err" role="alert">{err}</p>
        <Buttons ok="Add runner" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ----------------------------------------------------------------- mileage */

export function MileageForm({
  runners,
  defaultRunnerId,
  today,
  onDone,
  onClose,
}: {
  runners: Runner[];
  defaultRunnerId: string;
  today: string;
  onDone: Done;
  onClose: () => void;
}) {
  const [rid, setRid] = useState(defaultRunnerId);
  const [date, setDate] = useState(today);
  const [km, setKm] = useState('');
  const [add, setAdd] = useState(true);
  const [existing, setExisting] = useState<number | null | undefined>(undefined); // undefined = loading
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const ws = isIso(date) ? weekOf(date) : null;

  useEffect(() => {
    if (!ws) {
      setExisting(null);
      return;
    }
    let cancelled = false;
    setExisting(undefined);
    createClient()
      .from('weekly_mileage')
      .select('km')
      .eq('runner_id', rid)
      .eq('week_start', ws)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setExisting(data ? Number(data.km) : null);
      });
    return () => {
      cancelled = true;
    };
  }, [rid, ws]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = parseFloat(km);
    if (!ws) return setErr('Pick a date in the week.');
    if (!(v >= 0 && v <= 400)) return setErr('Enter kilometres between 0 and 400.');
    if (existing === undefined) return setErr('Checking the week’s existing total. Try again in a moment.');
    const total = Math.round((existing != null && add ? existing + v : v) * 10) / 10;
    if (total > 400) return setErr('A week cannot total more than 400 km.');
    setBusy(true);
    const { error } = await createClient()
      .from('weekly_mileage')
      .upsert({ runner_id: rid, week_start: ws, km: total, updated_at: new Date().toISOString() }, { onConflict: 'runner_id,week_start' });
    setBusy(false);
    if (error) return setErr(friendly(error.message));
    const name = runners.find((r) => r.id === rid)?.name ?? 'Runner';
    onDone(`${fmtKm(total)} km saved for ${name}, week of ${fmtDay(ws)}`, { runnerId: rid, dist: 5, trialId: null });
  }

  return (
    <Modal title="Log weekly mileage" onClose={onClose}>
      <form onSubmit={submit}>
        <label htmlFor="wk-runner">Runner</label>
        <select id="wk-runner" value={rid} onChange={(e) => setRid(e.target.value)}>
          {runners.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <label htmlFor="wk-week">Any date in the week</label>
        <input id="wk-week" type="date" value={date} max={addDays(weekOf(today), 6)} onChange={(e) => setDate(e.target.value)} />
        <p className="hint">
          {ws
            ? `Week of ${fmtDay(ws)} – ${fmtDay(addDays(ws, 6))} · ${
                existing === undefined ? 'checking…' : existing != null ? `${fmtKm(existing)} km logged so far` : 'nothing logged yet'
              }`
            : 'Pick a date.'}
        </p>
        <label htmlFor="wk-km">Kilometres</label>
        <input id="wk-km" type="number" min={0} max={400} step={0.1} inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} required />
        {existing != null && (
          <label className="chk" htmlFor="wk-add">
            <input id="wk-add" type="checkbox" checked={add} onChange={(e) => setAdd(e.target.checked)} />
            Add to the km already logged for this week
          </label>
        )}
        <p className="err" role="alert">{err}</p>
        <Buttons ok="Save mileage" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------- time trials */

export function TrialForm({
  runners,
  defaultRunnerId,
  defaultDist,
  today,
  onDone,
  onClose,
}: {
  runners: Runner[];
  defaultRunnerId: string;
  defaultDist: Dist;
  today: string;
  onDone: Done;
  onClose: () => void;
}) {
  const [rid, setRid] = useState(defaultRunnerId);
  const [date, setDate] = useState(today);
  const [dist, setDist] = useState<Dist>(defaultDist);
  const [avgHeartRate, setAvgHeartRate] = useState('');
  const [maxHeartRate, setMaxHeartRate] = useState('');
  const [vals, setVals] = useState<string[]>(Array(10).fill(''));
  const [paste, setPaste] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const parsed = vals.slice(0, dist).map(parseTime);
  const ok = parsed.filter((x) => isFinite(x));
  const sum = ok.reduce((a, b) => a + b, 0);

  function setVal(k: number, v: string) {
    setVals((p) => p.map((x, i) => (i === k ? v : x)));
  }
  function onPaste(text: string) {
    setPaste(text);
    const parts = text.split(/[\s,;]+/).filter(Boolean).slice(0, 10);
    setVals((p) => p.map((x, i) => (i < parts.length ? parts[i] : x)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!isIso(date)) return setErr('Pick the date of the time trial.');
    for (let k = 0; k < dist; k++) {
      if (!(parsed[k] >= 120 && parsed[k] <= 900)) return setErr(`Km ${k + 1}: use m:ss between 2:00 and 15:00, like 4:05.`);
    }
    for (const [label, value] of [['Average heart rate', avgHeartRate], ['Maximum heart rate', maxHeartRate]]) {
      if (value && !(Number(value) >= 30 && Number(value) <= 240 && Number.isInteger(Number(value)))) {
        return setErr(`${label} must be a whole number between 30 and 240 bpm.`);
      }
    }
    const splits = parsed.map((x) => Math.round(x * 10) / 10);
    const total = splits.reduce((a, b) => a + b, 0);
    setBusy(true);
    const { data, error } = await createClient()
      .from('time_trials')
      .insert({
        runner_id: rid,
        trial_date: date,
        distance_km: dist,
        splits_sec: splits,
        avg_heart_rate: avgHeartRate ? Number(avgHeartRate) : null,
        max_heart_rate: maxHeartRate ? Number(maxHeartRate) : null,
      })
      .select('id')
      .single();
    setBusy(false);
    if (error) return setErr(friendly(error.message));
    const name = runners.find((r) => r.id === rid)?.name ?? 'Runner';
    onDone(`${dist}K saved for ${name}: ${fmtT(total)}`, { runnerId: rid, dist, trialId: data.id as string });
  }

  return (
    <Modal title="Add time trial" onClose={onClose}>
      <form onSubmit={submit}>
        <label htmlFor="tr-runner">Runner</label>
        <select id="tr-runner" value={rid} onChange={(e) => setRid(e.target.value)}>
          {runners.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <label htmlFor="tr-date">Date</label>
        <input id="tr-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        <span className="lb">Distance</span>
        <div className="seg" role="group" aria-label="Distance">
          {([5, 10] as Dist[]).map((d) => (
            <button key={d} type="button" aria-pressed={dist === d} onClick={() => setDist(d)}>
              {d}K
            </button>
          ))}
        </div>
        <span className="lb">Split for each kilometre (m:ss)</span>
        <div className="sp-grid">
          {Array.from({ length: dist }, (_, k) => (
            <label key={k}>
              Km {k + 1}
              <input
                type="text"
                inputMode="numeric"
                placeholder="4:05"
                maxLength={8}
                autoComplete="off"
                value={vals[k]}
                onChange={(e) => setVal(k, e.target.value)}
              />
            </label>
          ))}
        </div>
        <div className="sp-grid">
          <label>
            Average heart rate (bpm)
            <input type="number" min={30} max={240} step={1} inputMode="numeric" placeholder="Optional" value={avgHeartRate} onChange={(e) => setAvgHeartRate(e.target.value)} />
          </label>
          <label>
            Maximum heart rate (bpm)
            <input type="number" min={30} max={240} step={1} inputMode="numeric" placeholder="Optional" value={maxHeartRate} onChange={(e) => setMaxHeartRate(e.target.value)} />
          </label>
        </div>
        <label htmlFor="tr-paste">Or paste splits</label>
        <textarea id="tr-paste" rows={2} placeholder="4:05, 4:10, 4:08, 4:12, 3:58" value={paste} onChange={(e) => onPaste(e.target.value)} />
        <p className="hint">
          {ok.length
            ? `${ok.length === dist ? 'Total ' : 'Total so far '}${fmtT(sum)}${ok.length === dist ? ` · average ${fmtT(sum / dist)} /km` : ''}`
            : ' '}
        </p>
        <p className="err" role="alert">{err}</p>
        <Buttons ok="Save time trial" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  );
}

export function HeartRateForm({ trial, onDone, onClose }: { trial: TrialX; onDone: Done; onClose: () => void }) {
  const [avg, setAvg] = useState(trial.avg_heart_rate == null ? '' : String(trial.avg_heart_rate));
  const [max, setMax] = useState(trial.max_heart_rate == null ? '' : String(trial.max_heart_rate));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    for (const [label, value] of [['Average heart rate', avg], ['Maximum heart rate', max]]) {
      if (value && !(Number(value) >= 30 && Number(value) <= 240 && Number.isInteger(Number(value)))) {
        return setErr(`${label} must be a whole number between 30 and 240 bpm.`);
      }
    }
    setBusy(true);
    const { error } = await createClient()
      .from('time_trials')
      .update({ avg_heart_rate: avg ? Number(avg) : null, max_heart_rate: max ? Number(max) : null })
      .eq('id', trial.id);
    setBusy(false);
    if (error) return setErr(friendly(error.message));
    onDone('Heart-rate data updated', { runnerId: trial.runner_id, dist: trial.distance_km, trialId: trial.id });
  }

  return (
    <Modal title="Edit trial heart rate" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="hint">{trial.distance_km}K time trial · {trial.trial_date}</p>
        <label htmlFor="edit-avg-hr">Average heart rate (bpm)</label>
        <input id="edit-avg-hr" type="number" min={30} max={240} step={1} inputMode="numeric" placeholder="Optional" value={avg} onChange={(e) => setAvg(e.target.value)} />
        <label htmlFor="edit-max-hr">Maximum heart rate (bpm)</label>
        <input id="edit-max-hr" type="number" min={30} max={240} step={1} inputMode="numeric" placeholder="Optional" value={max} onChange={(e) => setMax(e.target.value)} />
        <p className="err" role="alert">{err}</p>
        <Buttons ok="Save heart rate" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------- settings */

export function SettingsForm({ profile, onDone, onClose }: { profile: Profile; onDone: Done; onClose: () => void }) {
  const [name, setName] = useState(profile.display_name);
  const [target, setTarget] = useState(profile.weekly_target_km == null ? '' : String(profile.weekly_target_km));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setErr('Enter a name.');
    let t: number | null = null;
    if (target.trim() !== '') {
      t = parseFloat(target);
      if (!(t >= 0 && t <= 400)) return setErr('Weekly target must be between 0 and 400 km.');
    }
    setBusy(true);
    const { error } = await createClient().from('profiles').update({ display_name: n, weekly_target_km: t }).eq('id', profile.id);
    setBusy(false);
    if (error) return setErr(friendly(error.message));
    onDone('Settings saved');
  }

  return (
    <Modal title="Your settings" onClose={onClose}>
      <form onSubmit={submit}>
        <label htmlFor="set-name">Display name</label>
        <input id="set-name" type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} required />
        <label htmlFor="set-target">Weekly target (km)</label>
        <input id="set-target" type="number" min={0} max={400} step={0.5} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        <p className="hint">Shown as a progress tile for your own runner. Leave empty for no target.</p>
        <p className="err" role="alert">{err}</p>
        <Buttons ok="Save" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  );
}
