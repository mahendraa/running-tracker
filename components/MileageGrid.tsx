'use client';

import { Fragment, type CSSProperties } from 'react';
import { addDays, fmtDay, fmtKm } from '@/lib/format';
import { NW, type Computed } from '@/lib/stats';
import { useTip } from './Tip';

export default function MileageGrid({ c, onSelect }: { c: Computed; onSelect: (runnerId: string) => void }) {
  const tip = useTip();
  const { runners, wks, by, team } = c;

  let peak = 0;
  team.forEach((t, i) => {
    if (t.s > team[peak].s) peak = i;
  });
  const maxTeam = Math.max(1, team[peak]?.s ?? 0);
  let maxCell = 1;
  runners.forEach((r) =>
    wks.forEach((w) => {
      const v = by[r.id]?.[w];
      if (v != null && v > maxCell) maxCell = v;
    }),
  );
  const range = (w: string) => `${fmtDay(w)} – ${fmtDay(addDays(w, 6))}`;

  const hover = (content: React.ReactNode) => ({
    onPointerEnter: (e: React.PointerEvent) => tip.show(content, e.clientX, e.clientY),
    onPointerMove: (e: React.PointerEvent) => tip.show(content, e.clientX, e.clientY),
    onPointerLeave: () => tip.hide(),
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      tip.show(content, r.left + r.width / 2, r.top);
    },
    onBlur: () => tip.hide(),
  });

  return (
    <section className="card" id="mileage">
      <div className="card-h">
        <div>
          <h2>Weekly mileage</h2>
          <p>Kilometres per runner, Monday to Sunday, last {NW} weeks. Team total on top.</p>
        </div>
      </div>
      {runners.length === 0 ? (
        <div className="empty-s">No runners yet. Add a runner, then log their first week.</div>
      ) : (
        <>
          <div className="scroll">
            <div className="mx" role="table" aria-label="Weekly kilometres by runner">
              <div className="hd l" />
              {wks.map((w, i) => (
                <div key={w} className={`hd${i === NW - 1 ? ' now' : ''}`}>
                  {i === NW - 1 ? 'This wk' : fmtDay(w)}
                </div>
              ))}
              <div className="hd">4-wk avg</div>

              <div className="teamlab">
                Team total<span>km per week</span>
              </div>
              {team.map((t, i) => (
                <div
                  key={wks[i]}
                  className="bc"
                  tabIndex={0}
                  aria-label={`Team ${fmtKm(t.s)} km, week of ${fmtDay(wks[i])}`}
                  {...hover(
                    <>
                      <b>Week of {range(wks[i])}</b>
                      <br />
                      Team: {fmtKm(t.s)} km
                      <br />
                      <span className="m">
                        {t.c} of {runners.length} runners logged
                      </span>
                    </>,
                  )}
                >
                  {(i === NW - 1 || i === peak) && t.s > 0 && <span className="bv">{fmtKm(t.s)}</span>}
                  <i className={`bar${t.s > 0 ? '' : ' z'}`} style={{ '--h': (t.s / maxTeam).toFixed(3) } as CSSProperties} />
                </div>
              ))}
              <div className="teamavg">{c.teamAvgWk != null ? fmtKm(c.teamAvgWk) : '–'}</div>

              {runners.map((r) => (
                <Fragment key={r.id}>
                  <div className="nm">
                    <button className="lnk" onClick={() => onSelect(r.id)} title="Show time trials">
                      {r.name}
                    </button>
                  </div>
                  {wks.map((w) => {
                    const v = by[r.id]?.[w];
                    if (v == null) {
                      return (
                        <div
                          key={w}
                          className="cell empty"
                          tabIndex={0}
                          {...hover(
                            <>
                              <b>{r.name}</b>
                              <br />
                              Week of {range(w)}
                              <br />
                              <span className="m">Not logged</span>
                            </>,
                          )}
                        >
                          {'\u2013'}
                        </div>
                      );
                    }
                    const t = v / maxCell;
                    return (
                      <div
                        key={w}
                        className="cell"
                        tabIndex={0}
                        style={{
                          background: `color-mix(in oklab, var(--heat-hi) ${Math.round(t * 100)}%, var(--heat-lo))`,
                          color: `var(--${t > 0.62 ? 'heat-t-hi' : 'heat-t-lo'})`,
                        }}
                        {...hover(
                          <>
                            <b>{r.name}</b>
                            <br />
                            Week of {range(w)}
                            <br />
                            {fmtKm(v)} km
                          </>,
                        )}
                      >
                        {fmtKm(v)}
                      </div>
                    );
                  })}
                  <div className="avg">{c.ravg[r.id] != null ? fmtKm(c.ravg[r.id] as number) : '\u2013'}</div>
                </Fragment>
              ))}
            </div>
          </div>
          <div className="ramp">
            <span>0 km</span>
            <i />
            <span>{fmtKm(maxCell)} km in a week</span>
          </div>
        </>
      )}
    </section>
  );
}
