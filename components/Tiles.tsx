import type { ReactNode } from 'react';
import { addDays, fmtDay, fmtKm, fmtT, weekOf } from '@/lib/format';
import type { Computed } from '@/lib/stats';
import type { DayMileage, Profile, Runner } from '@/lib/types';

function Tile({ label, value, sub, children }: { label: string; value: ReactNode; sub: ReactNode; children?: ReactNode }) {
  return <div className="tile"><div className="t-label">{label}</div><div className="t-val">{value}</div><div className="t-sub">{sub}</div>{children}</div>;
}

export default function Tiles({ c, profile, runner, daily, today }: { c: Computed; profile: Profile; runner: Runner | undefined; daily: DayMileage[]; today: string }) {
  const currentWeek = weekOf(today);
  const sumDays = (rid: string) => daily.filter((d) => d.runner_id === rid && d.mileage_date >= currentWeek && d.mileage_date <= today).reduce((s, d) => s + Number(d.km), 0);
  const thisWeek = runner ? (daily.some((d) => d.runner_id === runner.id && d.mileage_date >= currentWeek && d.mileage_date <= today)
    ? sumDays(runner.id)
    : c.by[runner.id]?.[currentWeek] ?? 0) : 0;
  const target = runner?.user_id === profile.id ? profile.weekly_target_km : null;
  const maxRunner = c.runners.map((r) => ({ runner: r, km: daily.some((d) => d.runner_id === r.id && d.mileage_date >= currentWeek && d.mileage_date <= today)
    ? sumDays(r.id)
    : c.by[r.id]?.[currentWeek] ?? 0 })).sort((a, b) => b.km - a.km)[0];
  const avgValues = runner ? Array.from({ length: 4 }, (_, i) => {
    const week = addWeek(currentWeek, -(i + 1));
    const end = addDays(week, 6);
    const dated = daily.filter((d) => d.runner_id === runner.id && d.mileage_date >= week && d.mileage_date <= end);
    return dated.length ? dated.reduce((s, d) => s + Number(d.km), 0) : c.by[runner.id]?.[week];
  }).filter((v): v is number => v != null) : [];
  const avg = avgValues.length ? avgValues.reduce((s, v) => s + v, 0) / avgValues.length : null;
  const best5 = runner ? c.pb[`${runner.id}:5`] : undefined;
  const best10 = runner ? c.pb[`${runner.id}:10`] : undefined;

  return (
    <section className="tiles" aria-label="Summary">
      <Tile label="Your week" value={<>{fmtKm(thisWeek)}<span className="u">km</span></>} sub={target != null && target > 0 ? (thisWeek >= target ? 'Target reached' : `${fmtKm(target - thisWeek)} km to weekly target`) : `This week for ${runner?.name ?? 'selected runner'}`}>
        {target != null && target > 0 && <div className="meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (thisWeek / target) * 100)}%` }} /></div>}
      </Tile>
      <Tile label="Average per runner" value={avg != null ? <>{fmtKm(avg)}<span className="u">km / week</span></> : '–'} sub={`${runner?.name ?? 'Selected runner'} · last 4 completed weeks`} />
      <Tile label="Highest mileage this week" value={maxRunner && maxRunner.km > 0 ? <>{fmtKm(maxRunner.km)}<span className="u">km</span></> : '–'} sub={maxRunner && maxRunner.km > 0 ? maxRunner.runner.name : 'No mileage logged this week'} />
      <Tile label="Fastest 5K" value={best5 ? fmtT(best5.total) : '–'} sub={best5 ? `${fmtDay(best5.trial_date)} · ${fmtT(best5.total / 5)} /km` : `No 5K time trial for ${runner?.name ?? 'selected runner'}`} />
      <Tile label="Fastest 10K" value={best10 ? fmtT(best10.total) : '–'} sub={best10 ? `${fmtDay(best10.trial_date)} · ${fmtT(best10.total / 10)} /km` : `No 10K time trial for ${runner?.name ?? 'selected runner'}`} />
    </section>
  );
}

function addWeek(week: string, amount: number) {
  return addDays(week, amount * 7);
}
