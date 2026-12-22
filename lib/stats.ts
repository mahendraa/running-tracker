import { addDays, weekOf } from './format';
import type { DayMileage, Dist, Runner, Sel, Trial, TrialX, WeekRow } from './types';

export const NW = 10; // weeks shown in the mileage grid

const avgOf = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const byDateDesc = (a: Trial, b: Trial) =>
  a.trial_date < b.trial_date ? 1 : a.trial_date > b.trial_date ? -1 : 0;

export function compute(runnersIn: Runner[], weeks: WeekRow[], trialsIn: Trial[], today: string, dailyIn: DayMileage[] = []) {
  const runners = [...runnersIn].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name),
  );
  const ids = new Set(runners.map((r) => r.id));
  const cw = weekOf(today);
  const wks: string[] = [];
  for (let i = NW - 1; i >= 0; i--) wks.push(addDays(cw, -7 * i));

  const by: Record<string, Record<string, number>> = {};
  weeks.forEach((w) => {
    if (ids.has(w.runner_id)) (by[w.runner_id] = by[w.runner_id] || {})[w.week_start] = Number(w.km);
  });
  const dailyBy: Record<string, Record<string, number>> = {};
  dailyIn.forEach((d) => {
    if (!ids.has(d.runner_id)) return;
    const week = weekOf(d.mileage_date);
    const runnerWeeks = (dailyBy[d.runner_id] = dailyBy[d.runner_id] || {});
    runnerWeeks[week] = (runnerWeeks[week] ?? 0) + Number(d.km);
  });

  const team = wks.map((w) => {
    let s = 0;
    let c = 0;
    runners.forEach((r) => {
      const v = dailyBy[r.id]?.[w] ?? by[r.id]?.[w];
      if (v != null) {
        s += v;
        c++;
      }
    });
    return { s, c };
  });

  // Averages cover the four completed weeks before the current one; unlogged weeks are skipped.
  const avgW = wks.slice(NW - 5, NW - 1);
  const ravg: Record<string, number | null> = {};
  let allSum = 0;
  let allCnt = 0;
  runners.forEach((r) => {
    let s = 0;
    let c = 0;
    avgW.forEach((w) => {
      const v = dailyBy[r.id]?.[w] ?? by[r.id]?.[w];
      if (v != null) {
        s += v;
        c++;
      }
    });
    ravg[r.id] = c ? s / c : null;
    allSum += s;
    allCnt += c;
  });
  const tw = avgW.map((w) => team[wks.indexOf(w)]).filter((t) => t.c > 0);
  const teamAvgWk = tw.length ? avgOf(tw.map((t) => t.s)) : null;

  const trials: TrialX[] = trialsIn
    .filter(
      (t) =>
        ids.has(t.runner_id) &&
        (t.distance_km === 5 || t.distance_km === 10) &&
        Array.isArray(t.splits_sec) &&
        t.splits_sec.length === t.distance_km,
    )
    .map((t) => {
      const splits = t.splits_sec.map(Number);
      return { ...t, splits_sec: splits, total: splits.reduce((a, b) => a + b, 0) };
    })
    .sort(byDateDesc) as TrialX[];

  const pb: Record<string, TrialX> = {};
  let best5: TrialX | null = null;
  let best10: TrialX | null = null;
  trials.forEach((t) => {
    const k = `${t.runner_id}:${t.distance_km}`;
    if (!pb[k] || t.total < pb[k].total) pb[k] = t;
    if (t.distance_km === 5 && (!best5 || t.total < best5.total)) best5 = t;
    if (t.distance_km === 10 && (!best10 || t.total < best10.total)) best10 = t;
  });

  return {
    runners,
    wks,
    by,
    team,
    ravg,
    teamAvgWk,
    avgAll: allCnt ? allSum / allCnt : (null as number | null),
    trials,
    pb,
    best5: best5 as TrialX | null,
    best10: best10 as TrialX | null,
  };
}

export type Computed = ReturnType<typeof compute>;

export const trialsFor = (c: Computed, runnerId: string, dist: Dist) =>
  c.trials.filter((t) => t.runner_id === runnerId && t.distance_km === dist);

/** Keeps the selection valid: falls back to the runner with the latest trial. */
export function resolveSel(c: Computed, s: Sel): Sel {
  if (s.runnerId && c.runners.some((r) => r.id === s.runnerId)) return s;
  const last = c.trials[0];
  if (last) return { runnerId: last.runner_id, dist: last.distance_km, trialId: null };
  return { runnerId: c.runners[0]?.id ?? null, dist: s.dist, trialId: null };
}

/** Compares the second half of the splits with the first half. */
export function pattern(sp: number[]) {
  const n = sp.length;
  const h = Math.floor(n / 2);
  const d = avgOf(sp.slice(n - h)) - avgOf(sp.slice(0, h));
  return { d, label: d < -2 ? 'Negative split' : d > 2 ? 'Positive split' : 'Even split' };
}
