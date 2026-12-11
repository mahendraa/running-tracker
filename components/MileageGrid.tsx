'use client';

import { useMemo, useState } from 'react';
import { addDays, fmtDate, fmtKm, isoOf, msOf, weekOf } from '@/lib/format';
import type { DayMileage, Runner, WeekRow } from '@/lib/types';

export type MileageView = 'day' | 'week' | 'month';

export default function MileageGrid({
  runner,
  entries,
  legacyWeeks,
  today,
  view,
  setView,
  anchor,
  setAnchor,
  canEdit,
  onEdit,
}: {
  runner: Runner | undefined;
  entries: DayMileage[];
  legacyWeeks: WeekRow[];
  today: string;
  view: MileageView;
  setView: (view: MileageView) => void;
  anchor: string;
  setAnchor: (date: string) => void;
  canEdit: boolean;
  onEdit: (date: string, km?: number) => void;
}) {
  const forRunner = useMemo(() => entries.filter((e) => e.runner_id === runner?.id), [entries, runner?.id]);
  const byDate = useMemo(() => Object.fromEntries(forRunner.map((e) => [e.mileage_date, Number(e.km)])), [forRunner]);
  const start = view === 'week' ? weekOf(anchor) : view === 'month'
    ? isoOf(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)) - 1, 1))
    : anchor;
  const days = view === 'day' ? [anchor] : view === 'week'
    ? Array.from({ length: 7 }, (_, i) => addDays(start, i))
    : (() => {
        const y = Number(start.slice(0, 4));
        const m = Number(start.slice(5, 7));
        const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
        return Array.from({ length: count }, (_, i) => addDays(start, i));
      })();
  const total = days.reduce((sum, d) => sum + (byDate[d] ?? 0), 0);
  const legacy = view === 'week' ? legacyWeeks.find((w) => w.runner_id === runner?.id && w.week_start === start) : undefined;
  const caption = view === 'day'
    ? fmtDate(anchor)
    : view === 'week'
      ? `${fmtDate(start)} – ${fmtDate(addDays(start, 6))}`
      : `${new Date(msOf(start)).toLocaleString('en', { month: 'long', timeZone: 'UTC' })} ${start.slice(0, 4)}`;
  const latest = view === 'day' ? anchor >= today : view === 'week' ? start >= weekOf(today) : start >= isoOf(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, 1));

  function move(direction: number) {
    if (view === 'day') setAnchor(addDays(anchor, direction));
    else if (view === 'week') setAnchor(addDays(anchor, direction * 7));
    else {
      const d = new Date(msOf(start));
      d.setUTCMonth(d.getUTCMonth() + direction);
      setAnchor(isoOf(d.getTime()));
    }
  }

  return (
    <section className="card" id="mileage">
      <div className="card-h">
        <div>
          <h2>{runner ? `${runner.name} · Mileage` : 'Mileage'}</h2>
          <p>Daily distance, with totals for the selected {view}.</p>
        </div>
        <div className="ctrls">
          <div className="seg" aria-label="Mileage view">
            {(['day', 'week', 'month'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
            ))}
          </div>
        </div>
      </div>
      {!runner ? <div className="empty-s">Select a runner to view mileage.</div> : (
        <>
          <div className="mileage-nav">
            <button type="button" className="btn ghost" aria-label="Previous period" onClick={() => move(-1)}>‹</button>
            <b>{caption}</b>
            <button type="button" className="btn ghost" aria-label="Next period" onClick={() => move(1)} disabled={latest}>›</button>
            <strong>{fmtKm(total)} km</strong>
          </div>
          <div className={`daily-list ${view === 'month' ? 'month-view' : ''}`}>
            {days.map((date) => {
              const value = byDate[date];
              const isFuture = date > today;
              return (
                <div className={`daily-row${value == null ? ' unlogged' : ''}${isFuture ? ' future' : ''}`} key={date}>
                  <span className="daily-date">{fmtDate(date)}{view === 'week' ? <small>{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(msOf(date)).getUTCDay()]}</small> : null}</span>
                  <b>{value == null ? '—' : `${fmtKm(value)} km`}</b>
                  {canEdit && !isFuture && <button type="button" className="lnk small" onClick={() => onEdit(date, value)}>{value == null ? 'Add' : 'Edit'}</button>}
                </div>
              );
            })}
          </div>
          {legacy && <p className="legacy-mileage">Previously logged weekly total: <b>{fmtKm(Number(legacy.km))} km</b>. It has no day-by-day breakdown.</p>}
          {!canEdit && <p className="legacy-mileage">Only this runner or a coach can edit these entries.</p>}
        </>
      )}
    </section>
  );
}
