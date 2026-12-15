'use client';

import { useMemo, useState } from 'react';
import { addDays, fmtDate, fmtKm, fmtT, isoOf, msOf, weekOf } from '@/lib/format';
import type { DayMileage, Runner, TrialX, WeekRow } from '@/lib/types';
import type { MileageView } from './MileageGrid';

const COLORS = ['#257de0', '#e07725', '#31946b', '#b34d8e', '#8264c5', '#b28a14', '#168c9c', '#d1534b'];
type Bucket = { key: string; label: string; start: string; end: string };

function monthStart(iso: string) {
  return isoOf(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, 1));
}

function addMonths(iso: string, count: number) {
  const d = new Date(msOf(monthStart(iso)));
  d.setUTCMonth(d.getUTCMonth() + count);
  return isoOf(d.getTime());
}

function periods(view: MileageView, anchor: string): Bucket[] {
  if (view === 'day') return [{ key: anchor, label: fmtDate(anchor), start: anchor, end: anchor }];
  if (view === 'week') {
    const current = weekOf(anchor);
    return Array.from({ length: 8 }, (_, i) => {
      const start = addDays(current, (i - 7) * 7);
      return { key: start, label: fmtDate(start).replace(` ${start.slice(0, 4)}`, ''), start, end: addDays(start, 6) };
    });
  }
  const current = monthStart(anchor);
  return Array.from({ length: 12 }, (_, i) => {
    const start = addMonths(current, i - 11);
    const next = addMonths(start, 1);
    return {
      key: start,
      label: new Date(msOf(start)).toLocaleString('en', { month: 'short', timeZone: 'UTC' }),
      start,
      end: addDays(next, -1),
    };
  });
}

function periodDescription(view: MileageView, anchor: string) {
  if (view === 'day') return fmtDate(anchor);
  if (view === 'week') {
    const start = weekOf(anchor);
    return `${fmtDate(start)} – ${fmtDate(addDays(start, 6))}`;
  }
  return new Date(msOf(monthStart(anchor))).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export default function AllMembersView({
  runners,
  entries,
  legacyWeeks,
  trials,
  today,
}: {
  runners: Runner[];
  entries: DayMileage[];
  legacyWeeks: WeekRow[];
  trials: TrialX[];
  today: string;
}) {
  const [view, setView] = useState<MileageView>('week');
  const [anchor, setAnchor] = useState(today);
  const [hoveredBar, setHoveredBar] = useState<string | null>(null);
  const buckets = useMemo(() => periods(view, anchor), [view, anchor]);
  const runnerColors = useMemo(() => new Map(runners.map((r, i) => [r.id, COLORS[i % COLORS.length]])), [runners]);
  const dailyByRunnerDate = useMemo(() => {
    const map = new Map<string, number>();
    entries.forEach((entry) => map.set(`${entry.runner_id}:${entry.mileage_date}`, Number(entry.km)));
    return map;
  }, [entries]);
  const weeklyByRunnerStart = useMemo(() => {
    const map = new Map<string, number>();
    legacyWeeks.forEach((entry) => map.set(`${entry.runner_id}:${entry.week_start}`, Number(entry.km)));
    return map;
  }, [legacyWeeks]);
  const values = useMemo(() => buckets.map((bucket) => runners.map((runner) => {
    if (view === 'day') return dailyByRunnerDate.get(`${runner.id}:${bucket.start}`) ?? 0;

    const dailyRows = entries.filter((entry) => entry.runner_id === runner.id && entry.mileage_date >= bucket.start && entry.mileage_date <= bucket.end);
    const loggedWeeks = new Set(dailyRows.map((entry) => weekOf(entry.mileage_date)));
    const dailyTotal = dailyRows.reduce((sum, entry) => sum + Number(entry.km), 0);
    if (view === 'week') {
      return dailyRows.length ? dailyTotal : weeklyByRunnerStart.get(`${runner.id}:${bucket.start}`) ?? 0;
    }

    // Older weekly totals have no daily breakdown; include them when their week has no day records.
    const legacyTotal = legacyWeeks
      .filter((entry) => entry.runner_id === runner.id && entry.week_start >= bucket.start && entry.week_start <= bucket.end && !loggedWeeks.has(entry.week_start))
      .reduce((sum, entry) => sum + Number(entry.km), 0);
    return dailyTotal + legacyTotal;
  })), [buckets, dailyByRunnerDate, entries, legacyWeeks, runners, view, weeklyByRunnerStart]);
  const maxValue = Math.max(0, ...values.flat());
  const yMax = maxValue > 0 ? Math.ceil(maxValue / 5) * 5 : 5;
  const left = 52;
  const right = 18;
  const top = 18;
  const bottom = 42;
  const height = 260;
  const groupWidth = view === 'day' ? Math.max(76, runners.length * 18 + 22) : view === 'month' ? 66 : 84;
  const width = Math.max(560, left + right + buckets.length * groupWidth);
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const band = plotWidth / buckets.length;
  const barWidth = Math.max(3, Math.min(view === 'month' ? 16 : 22, (band * 0.74) / Math.max(1, runners.length)));
  const latest = view === 'day' ? anchor >= today : view === 'week' ? weekOf(anchor) >= weekOf(today) : monthStart(anchor) >= monthStart(today);

  function move(direction: number) {
    if (view === 'day') setAnchor(addDays(anchor, direction));
    else if (view === 'week') setAnchor(addDays(anchor, direction * 7));
    else setAnchor(addMonths(anchor, direction));
  }

  const byRunner = useMemo(() => new Map(runners.map((runner) => {
    const runnerTrials = trials.filter((trial) => trial.runner_id === runner.id);
    const best = (distance: 5 | 10) => runnerTrials
      .filter((trial) => trial.distance_km === distance)
      .reduce<TrialX | null>((current, trial) => !current || trial.total < current.total ? trial : current, null);
    return [runner.id, { best5: best(5), best10: best(10), latest: runnerTrials[0] ?? null }] as const;
  })), [runners, trials]);

  return (
    <>
      <section className="card" aria-label="All members mileage comparison">
        <div className="card-h">
          <div>
            <h2>All members · {view === 'day' ? 'Daily' : view === 'week' ? 'Weekly' : 'Monthly'} mileage</h2>
            <p>Compare recorded kilometres across runners · {periodDescription(view, anchor)}</p>
          </div>
          <div className="ctrls">
            <div className="seg" role="group" aria-label="Mileage comparison period">
              {(['day', 'week', 'month'] as const).map((period) => (
                <button key={period} type="button" aria-pressed={view === period} onClick={() => setView(period)}>
                  {period[0].toUpperCase() + period.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mileage-nav team-chart-nav">
          <button type="button" className="btn ghost" aria-label="Previous period" onClick={() => move(-1)}>‹</button>
          <b>{view === 'day' ? periodDescription(view, anchor) : view === 'week' ? 'Recent 8 weeks' : 'Recent 12 months'}</b>
          <button type="button" className="btn ghost" aria-label="Next period" onClick={() => move(1)} disabled={latest}>›</button>
        </div>
        <div className="mileage-chart-scroll">
          <svg className="mileage-chart team-chart" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Mileage comparison for all members, ${view} view, ${periodDescription(view, anchor)}`}>
            {[0, 1, 2, 3, 4].map((tick) => {
              const y = top + plotHeight * (1 - tick / 4);
              return <g key={tick}>
                <line x1={left} x2={width - right} y1={y} y2={y} className="mileage-gridline" />
                <text x={left - 8} y={y + 4} textAnchor="end" className="mileage-axis-label">{fmtKm(yMax * tick / 4)}</text>
              </g>;
            })}
            {buckets.map((bucket, bucketIndex) => {
              const groupStart = left + bucketIndex * band + (band - runners.length * barWidth) / 2;
              return <g key={bucket.key}>
                {runners.map((runner, runnerIndex) => {
                  const km = values[bucketIndex]?.[runnerIndex] ?? 0;
                  const barHeight = (km / yMax) * plotHeight;
                  const x = groupStart + runnerIndex * barWidth;
                  const y = top + plotHeight - barHeight;
                  const barKey = `${bucket.key}:${runner.id}`;
                  const tooltipWidth = 76;
                  const tooltipX = Math.max(left, Math.min(width - right - tooltipWidth, x + barWidth / 2 - tooltipWidth / 2));
                  const tooltipY = Math.max(1, y - 28);
                  return <g key={runner.id}>
                    <title>{`${runner.name}, ${bucket.label}: ${fmtKm(km)} km`}</title>
                    <rect
                      x={x}
                      y={y}
                      width={Math.max(2, barWidth - 2)}
                      height={Math.max(2, barHeight)}
                      rx={3}
                      fill={runnerColors.get(runner.id)}
                      className={km === 0 ? 'team-bar zero' : 'team-bar'}
                      tabIndex={0}
                      role="img"
                      aria-label={`${runner.name}, ${bucket.label}: ${fmtKm(km)} kilometres`}
                      onMouseEnter={() => setHoveredBar(barKey)}
                      onMouseLeave={() => setHoveredBar(null)}
                      onFocus={() => setHoveredBar(barKey)}
                      onBlur={() => setHoveredBar(null)}
                    />
                    {hoveredBar === barKey && <g className="team-bar-tooltip" pointerEvents="none">
                      <rect x={tooltipX} y={tooltipY} width={tooltipWidth} height={22} rx={5} />
                      <text x={tooltipX + tooltipWidth / 2} y={tooltipY + 15} textAnchor="middle">{fmtKm(km)} km</text>
                    </g>}
                  </g>;
                })}
                <text x={left + bucketIndex * band + band / 2} y={height - 14} textAnchor="middle" className="mileage-axis-label">{bucket.label}</text>
              </g>;
            })}
          </svg>
        </div>
        <div className="team-legend">
          {runners.map((runner) => <span key={runner.id}><i style={{ backgroundColor: runnerColors.get(runner.id) }} />{runner.name}</span>)}
        </div>
        {maxValue === 0 && <p className="legacy-mileage">No mileage has been recorded in this period yet.</p>}
      </section>

      <section className="card" aria-label="Time trial comparison">
        <div className="card-h">
          <div>
            <h2>Time trial comparison</h2>
            <p>Personal bests and latest recorded trial for each runner.</p>
          </div>
        </div>
        <div className="scroll">
          <table className="team-trial-table">
            <thead><tr><th>Runner</th><th>5K best</th><th>10K best</th><th>Latest trial</th></tr></thead>
            <tbody>
              {runners.map((runner) => {
                const row = byRunner.get(runner.id);
                const latestTrial = row?.latest;
                return <tr key={runner.id}>
                  <td>{runner.name}</td>
                  <td>{row?.best5 ? <><b>{fmtT(row.best5.total)}</b><small>{fmtDate(row.best5.trial_date)}</small></> : '—'}</td>
                  <td>{row?.best10 ? <><b>{fmtT(row.best10.total)}</b><small>{fmtDate(row.best10.trial_date)}</small></> : '—'}</td>
                  <td>{latestTrial ? <>{latestTrial.distance_km}K · {fmtDate(latestTrial.trial_date)}<small>{fmtT(latestTrial.total)}</small></> : '—'}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
