'use client';

import { addDays, fmtDate, fmtKm, isoOf, msOf, weekOf } from '@/lib/format';
import type { DayMileage, Runner } from '@/lib/types';
import type { MileageView } from './MileageGrid';

export default function MileageChart({
  runner,
  entries,
  view,
  anchor,
}: {
  runner: Runner | undefined;
  entries: DayMileage[];
  view: MileageView;
  anchor: string;
}) {
  if (!runner) return null;
  const start = view === 'week' ? weekOf(anchor) : view === 'month'
    ? isoOf(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)) - 1, 1))
    : anchor;
  const dates = view === 'day' ? [anchor] : view === 'week'
    ? Array.from({ length: 7 }, (_, i) => addDays(start, i))
    : Array.from({ length: new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).getUTCDate() }, (_, i) => addDays(start, i));
  const byDate = new Map(entries.filter((e) => e.runner_id === runner.id).map((e) => [e.mileage_date, Number(e.km)]));
  const points = dates.map((date) => ({ date, km: byDate.get(date) ?? 0 }));
  const maxKm = Math.max(...points.map((p) => p.km));
  const yMax = maxKm > 0 ? Math.ceil(maxKm / 5) * 5 || 5 : 5;
  const height = 220;
  const left = 42;
  const right = 12;
  const top = 12;
  const bottom = 36;
  const width = Math.max(420, points.length * (view === 'month' ? 30 : 72) + left + right);
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const band = plotWidth / points.length;
  const barWidth = Math.min(view === 'month' ? 20 : 42, band * 0.62);
  const periodLabel = view === 'day' ? fmtDate(start) : view === 'week'
    ? `${fmtDate(start)} – ${fmtDate(addDays(start, 6))}`
    : `${new Date(msOf(start)).toLocaleString('en', { month: 'long', timeZone: 'UTC' })} ${start.slice(0, 4)}`;
  const ticks = [0, 1, 2, 3, 4];

  return (
    <section className="card mileage-chart-card" aria-label="Mileage bar chart">
      <div className="card-h">
        <div>
          <h2>{runner.name} · {view === 'day' ? 'Daily' : view === 'week' ? 'Weekly' : 'Monthly'} mileage</h2>
          <p>Kilometres per day · {periodLabel}</p>
        </div>
      </div>
      <div className="mileage-chart-scroll">
        <svg className="mileage-chart" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${runner.name} daily mileage, ${periodLabel}`}>
          {ticks.map((tick) => {
            const y = top + plotHeight * (1 - tick / 4);
            return (
              <g key={tick}>
                <line x1={left} x2={width - right} y1={y} y2={y} className="mileage-gridline" />
                <text x={left - 8} y={y + 4} textAnchor="end" className="mileage-axis-label">{fmtKm(yMax * tick / 4)}</text>
              </g>
            );
          })}
          {points.map(({ date, km }, i) => {
            const barHeight = (km / yMax) * plotHeight;
            const x = left + i * band + (band - barWidth) / 2;
            const y = top + plotHeight - barHeight;
            const label = view === 'week'
              ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(msOf(date)).getUTCDay()]
              : view === 'month' ? String(Number(date.slice(8, 10))) : fmtDate(date);
            return (
              <g key={date}>
                <title>{`${fmtDate(date)}: ${fmtKm(km)} km`}</title>
                <rect x={x} y={y} width={barWidth} height={Math.max(0, barHeight)} rx={4} className={`mileage-bar${km === 0 ? ' zero' : ''}`} />
                {view !== 'month' && km > 0 && <text x={x + barWidth / 2} y={Math.max(top + 10, y - 5)} textAnchor="middle" className="mileage-value">{fmtKm(km)}</text>}
                <text x={left + i * band + band / 2} y={height - 12} textAnchor="middle" className="mileage-axis-label">{label}</text>
              </g>
            );
          })}
        </svg>
      </div>
      {maxKm === 0 && <p className="legacy-mileage">No daily mileage recorded in this period yet.</p>}
    </section>
  );
}
