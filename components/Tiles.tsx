import type { ReactNode } from 'react';
import { fmtDay, fmtKm, fmtT } from '@/lib/format';
import { NW, type Computed } from '@/lib/stats';
import type { Profile, Runner, TrialX } from '@/lib/types';

function Tile({ label, value, sub, children }: { label: string; value: ReactNode; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="tile">
      <div className="t-label">{label}</div>
      <div className="t-val">{value}</div>
      <div className="t-sub">{sub}</div>
      {children}
    </div>
  );
}

export default function Tiles({ c, profile, mine }: { c: Computed; profile: Profile; mine: Runner | undefined }) {
  const has = c.runners.length > 0;
  const now = c.team[NW - 1];
  const prev = c.team[NW - 2];
  const runnerName = (t: TrialX) => c.runners.find((r) => r.id === t.runner_id)?.name ?? 'Runner';
  const pbSub = (b: TrialX | null, d: number) =>
    b ? `${runnerName(b)} · ${fmtDay(b.trial_date)} · ${fmtT(b.total / d)} /km` : `No ${d}K time trial yet`;

  const target = profile.weekly_target_km;
  const myKm = mine ? c.by[mine.id]?.[c.wks[NW - 1]] ?? 0 : 0;

  return (
    <section className="tiles" aria-label="Summary">
      {mine && target != null && target > 0 && (
        <Tile
          label="Your week"
          value={
            <>
              {fmtKm(myKm)}
              <span className="u">/ {fmtKm(target)} km</span>
            </>
          }
          sub={myKm >= target ? 'Target reached' : `${fmtKm(target - myKm)} km to your weekly target`}
        >
          <div className="meter" aria-hidden="true">
            <i style={{ width: `${Math.min(100, (myKm / target) * 100)}%` }} />
          </div>
        </Tile>
      )}
      <Tile
        label="Team, this week"
        value={
          has ? (
            <>
              {fmtKm(now.s)}
              <span className="u">km</span>
            </>
          ) : (
            '–'
          )
        }
        sub={has ? (prev.c ? `Last week ${fmtKm(prev.s)} km` : 'Nothing logged last week') : 'Add a runner to begin'}
      />
      <Tile
        label="Average per runner"
        value={
          c.avgAll != null ? (
            <>
              {fmtKm(c.avgAll)}
              <span className="u">km / week</span>
            </>
          ) : (
            '–'
          )
        }
        sub="Last 4 completed weeks, logged entries only"
      />
      <Tile label="Fastest 5K" value={c.best5 ? fmtT(c.best5.total) : '–'} sub={pbSub(c.best5, 5)} />
      <Tile label="Fastest 10K" value={c.best10 ? fmtT(c.best10.total) : '–'} sub={pbSub(c.best10, 10)} />
    </section>
  );
}
