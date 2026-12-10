'use client';

import { fmtD, fmtDate, fmtDay, fmtT } from '@/lib/format';
import { pattern, trialsFor, type Computed } from '@/lib/stats';
import type { Dist, Sel } from '@/lib/types';
import SplitChart from './SplitChart';

type Props = {
  c: Computed;
  sel: Sel;
  setSel: (s: Sel) => void;
  canWrite: (runnerId: string) => boolean;
  confirm: string | null;
  onRemove: (id: string) => void;
  onAdd: () => void;
  onEditHeartRate: (trialId: string) => void;
};

export default function TrialPanel({ c, sel, setSel, canWrite, confirm, onRemove, onAdd, onEditHeartRate }: Props) {
  const runner = c.runners.find((r) => r.id === sel.runnerId);

  const header = (
    <div className="card-h">
      <div>
        <h2>Time trials</h2>
        <p>Split for every kilometre. Higher on the chart is faster.</p>
      </div>
      {runner && (
        <div className="ctrls">
          <select
            aria-label="Runner"
            value={runner.id}
            onChange={(e) => setSel({ runnerId: e.target.value, dist: sel.dist, trialId: null })}
          >
            {c.runners.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <div className="seg" role="group" aria-label="Distance">
            {([5, 10] as Dist[]).map((d) => (
              <button key={d} aria-pressed={sel.dist === d} onClick={() => setSel({ ...sel, dist: d, trialId: null })}>
                {d}K
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  if (!runner) {
    return (
      <section className="card" id="trial">
        {header}
        <div className="empty-s">Add a runner to record time trials.</div>
      </section>
    );
  }

  const list = trialsFor(c, runner.id, sel.dist);
  if (list.length === 0) {
    return (
      <section className="card" id="trial">
        {header}
        <div className="empty-s">
          <span>
            {runner.name} has no {sel.dist}K time trial yet.
          </span>
          {canWrite(runner.id) && (
            <button className="btn" onClick={onAdd}>
              Add time trial
            </button>
          )}
        </div>
      </section>
    );
  }

  const tr = list.find((t) => t.id === sel.trialId) ?? list[0];
  const i = list.indexOf(tr);
  const cmp = list[i + 1] ?? null;
  const sp = tr.splits_sec;
  const n = sp.length;
  const pat = pattern(sp);
  const fi = sp.indexOf(Math.min(...sp));
  const si = sp.indexOf(Math.max(...sp));
  const dTot = cmp ? tr.total - cmp.total : null;
  const pbT = c.pb[`${runner.id}:${sel.dist}`];
  const writable = canWrite(runner.id);

  return (
    <section className="card" id="trial">
      {header}
      <div className="stats">
        <div className="st">
          <span>Time</span>
          <b>{fmtT(tr.total)}</b>
          <small>{fmtDate(tr.trial_date)}</small>
        </div>
        <div className="st">
          <span>Average pace</span>
          <b>{fmtT(tr.total / n)}</b>
          <small>per km</small>
        </div>
        <div className="st">
          <span>Fastest km</span>
          <b>{fmtT(sp[fi])}</b>
          <small>km {fi + 1}</small>
        </div>
        <div className="st">
          <span>Slowest km</span>
          <b>{fmtT(sp[si])}</b>
          <small>km {si + 1}</small>
        </div>
        <div className="st">
          <span>Pattern</span>
          <b>{pat.label.split(' ')[0]}</b>
          <small>{pat.label.startsWith('Even') ? 'within 2 s/km' : `${fmtD(pat.d)}/km, second half`}</small>
        </div>
        <div className="st">
          <span>Vs previous</span>
          <b className={dTot != null && dTot < 0 ? 'good' : ''}>
            {dTot != null ? `${dTot < 0 ? '▼ ' : dTot > 0 ? '▲ ' : ''}${fmtD(dTot)}` : '–'}
          </b>
          <small>
            {cmp ? `${dTot! < 0 ? 'faster than ' : dTot! > 0 ? 'slower than ' : 'same as '}${fmtDay(cmp.trial_date)}` : 'first trial'}
          </small>
        </div>
        <div className="st">
          <span>Average heart rate</span>
          <b>{tr.avg_heart_rate != null ? `${tr.avg_heart_rate} bpm` : '–'}</b>
          <small>during this trial</small>
        </div>
        <div className="st">
          <span>Maximum heart rate</span>
          <b>{tr.max_heart_rate != null ? `${tr.max_heart_rate} bpm` : '–'}</b>
          <small>during this trial</small>
        </div>
      </div>
      {writable && (
        <div className="actions" style={{ marginBottom: 12 }}>
          <button className="btn ghost" onClick={() => onEditHeartRate(tr.id)}>Edit heart rate</button>
        </div>
      )}

      <div className="legend">
        <span>
          <i />
          {fmtDate(tr.trial_date)} {'·'} {n}K
        </span>
        {cmp && (
          <span>
            <i className="c" />
            Previous, {fmtDate(cmp.trial_date)}
          </span>
        )}
        <span>Grey rule: this trial{'’'}s average pace</span>
      </div>

      <SplitChart tr={tr} cmp={cmp} />

      <details>
        <summary>Split table</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Km</th>
                <th>Split</th>
                <th>Vs average</th>
                {cmp && <th>Vs previous</th>}
              </tr>
            </thead>
            <tbody>
              {sp.map((x, k) => (
                <tr key={k}>
                  <td>{k + 1}</td>
                  <td>{fmtT(x)}</td>
                  <td>{fmtD(x - tr.total / n)}</td>
                  {cmp && <td>{fmtD(x - cmp.splits_sec[k])}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <div className="hist scroll">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Time</th>
              <th>Pace</th>
              <th>Vs previous</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((t, k) => {
              const p = list[k + 1];
              return (
                <tr key={t.id} className={t.id === tr.id ? 'on' : ''}>
                  <td>
                    <button className="lnk" onClick={() => setSel({ ...sel, trialId: t.id })}>
                      {fmtDate(t.trial_date)}
                    </button>
                  </td>
                  <td>
                    {fmtT(t.total)}
                    {pbT && pbT.id === t.id && <span className="pill lead">PB</span>}
                  </td>
                  <td>{fmtT(t.total / t.distance_km)} /km</td>
                  <td>{p ? fmtD(t.total - p.total) : '–'}</td>
                  <td>
                    {writable && (
                      <button className="lnk crit" onClick={() => onRemove(t.id)}>
                        {confirm === `t:${t.id}` ? 'Confirm remove' : 'Remove'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
