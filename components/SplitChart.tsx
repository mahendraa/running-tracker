'use client';

import { useEffect, useRef, useState } from 'react';
import { fmtD, fmtDate, fmtT } from '@/lib/format';
import type { TrialX } from '@/lib/types';
import { useTip } from './Tip';

const H = 250;
const M = { l: 46, r: 14, t: 20, b: 30 };

export default function SplitChart({ tr, cmp }: { tr: TrialX; cmp: TrialX | null }) {
  const host = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  const tip = useTip();

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => setW(Math.max(260, Math.floor(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const sp = tr.splits_sec;
  const n = sp.length;
  const avg = tr.total / n;
  const all = [...sp, ...(cmp ? cmp.splits_sec : []), avg];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  const step = [5, 10, 15, 20, 30, 60, 120].find((x) => (hi - lo + 6) / x <= 5) ?? 120;
  lo = Math.floor((lo - 3) / step) * step;
  hi = Math.ceil((hi + 3) / step) * step;

  const pw = W - M.l - M.r;
  const ph = H - M.t - M.b;
  const cw = pw / n;
  const X = (i: number) => M.l + (i + 0.5) * cw;
  const Y = (v: number) => M.t + ((v - lo) / (hi - lo)) * ph;
  const path = (a: number[]) => a.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ');

  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);

  const fi = sp.indexOf(Math.min(...sp));
  const si = sp.indexOf(Math.max(...sp));
  const label = (i: number, up: boolean) => {
    const y = Y(sp[i]);
    const yy = up || y + 17 > H - M.b - 2 ? y - 10 : y + 17;
    return (
      <text key={`l${i}`} x={X(i)} y={yy} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--ink)">
        {fmtT(sp[i])}
      </text>
    );
  };

  function move(e: React.PointerEvent<SVGRectElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - r.left) / (r.width / n))));
    setHover(i);
    const x = sp[i];
    tip.show(
      <>
        <b>
          Km {i + 1} {'·'} {fmtT(x)}
        </b>
        <br />
        <span className="m">Vs average</span> {fmtD(x - avg)}
        {cmp && (
          <>
            <br />
            <span className="m">Previous</span> {fmtT(cmp.splits_sec[i])} ({fmtD(x - cmp.splits_sec[i])})
          </>
        )}
      </>,
      e.clientX,
      e.clientY,
    );
  }

  return (
    <div className="chart" ref={host}>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Per-kilometre splits for the ${n}K time trial on ${fmtDate(tr.trial_date)}. See the split table for every value.`}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={Y(v)} y2={Y(v)} stroke={v === lo ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
            <text x={M.l - 8} y={Y(v) + 4} textAnchor="end" fontSize={11} fill="var(--ink-2)">
              {fmtT(v)}
            </text>
          </g>
        ))}
        {sp.map((_, i) => (
          <text key={i} x={X(i)} y={H - 9} textAnchor="middle" fontSize={11} fill="var(--ink-2)">
            {i + 1}
          </text>
        ))}
        <line x1={M.l} x2={W - M.r} y1={Y(avg)} y2={Y(avg)} stroke="var(--ink-2)" strokeOpacity={0.6} strokeWidth={1} />
        <text x={W - M.r - 2} y={Y(avg) - 5} textAnchor="end" fontSize={11} fill="var(--ink-2)">
          avg {fmtT(avg)}
        </text>

        {cmp && (
          <>
            <path d={path(cmp.splits_sec)} fill="none" stroke="var(--cmp)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {cmp.splits_sec.map((v, i) => (
              <circle key={i} cx={X(i)} cy={Y(v)} r={4} fill="var(--cmp)" stroke="var(--surface)" strokeWidth={2} />
            ))}
          </>
        )}
        <path d={path(sp)} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {sp.map((v, i) => (
          <circle key={i} cx={X(i)} cy={Y(v)} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
        ))}
        {label(fi, true)}
        {si !== fi && label(si, false)}

        {hover != null && (
          <g>
            <line x1={X(hover)} x2={X(hover)} y1={M.t} y2={H - M.b} stroke="var(--axis)" strokeWidth={1} />
            {cmp && <circle cx={X(hover)} cy={Y(cmp.splits_sec[hover])} r={5} fill="var(--cmp)" stroke="var(--surface)" strokeWidth={2} />}
            <circle cx={X(hover)} cy={Y(sp[hover])} r={5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
        <rect
          className="hit"
          x={M.l}
          y={M.t}
          width={pw}
          height={ph}
          fill="transparent"
          onPointerMove={move}
          onPointerDown={move}
          onPointerLeave={() => {
            setHover(null);
            tip.hide();
          }}
        />
      </svg>
    </div>
  );
}
