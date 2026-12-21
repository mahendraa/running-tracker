'use client';

import { useMemo, useState } from 'react';
import { fmtDay, fmtKm, fmtT } from '@/lib/format';
import type { Computed } from '@/lib/stats';
import type { Dist } from '@/lib/types';

type Props = {
  c: Computed;
  meId: string;
  canManage: boolean;
  confirm: string | null;
  onSelect: (runnerId: string) => void;
  onRemove: (runnerId: string) => void;
};

type SortKey = 'name' | '5k' | '10k' | 'average';
type SortState = { key: SortKey; direction: 'asc' | 'desc' };

export default function Roster({ c, meId, canManage, confirm, onSelect, onRemove }: Props) {
  const [sort, setSort] = useState<SortState>({ key: 'name', direction: 'asc' });
  const runners = useMemo(() => [...c.runners].sort((a, b) => {
    let result = 0;
    if (sort.key === 'name') {
      result = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    } else {
      const av = sort.key === 'average' ? c.ravg[a.id] : c.pb[`${a.id}:${sort.key === '5k' ? 5 : 10}`]?.total;
      const bv = sort.key === 'average' ? c.ravg[b.id] : c.pb[`${b.id}:${sort.key === '5k' ? 5 : 10}`]?.total;
      if (av == null || bv == null) {
        if (av == null && bv != null) return 1;
        if (av != null && bv == null) return -1;
      } else {
        result = av - bv;
      }
    }
    if (result === 0) result = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    return sort.direction === 'asc' ? result : -result;
  }), [c.runners, c.ravg, c.pb, sort]);

  function sortBy(key: SortKey) {
    setSort((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }));
  }

  const sortHeader = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="sort-btn" onClick={() => sortBy(key)}>
        {label}{sort.key === key && <span aria-hidden="true">{sort.direction === 'asc' ? ' ↑' : ' ↓'}</span>}
      </button>
    </th>
  );

  const pbCell = (rid: string, d: Dist) => {
    const t = c.pb[`${rid}:${d}`];
    return t ? (
      <>
        {fmtT(t.total)}
        <small>{fmtDay(t.trial_date)}</small>
      </>
    ) : (
      '–'
    );
  };

  return (
    <section className="card" id="roster">
      <div className="card-h">
        <div>
          <h2>Runners</h2>
          <p>Personal bests and recent training load.</p>
        </div>
      </div>
      {c.runners.length === 0 ? (
        <div className="empty-s">No runners yet.</div>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {sortHeader('name', 'Runner')}
                {sortHeader('5k', '5K best')}
                {sortHeader('10k', '10K best')}
                {sortHeader('average', '4-wk avg')}
                <th />
              </tr>
            </thead>
            <tbody>
              {runners.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button className="lnk" onClick={() => onSelect(r.id)}>
                      {r.name}
                    </button>
                    {r.user_id === meId && <span className="pill lead">YOU</span>}
                  </td>
                  <td>{pbCell(r.id, 5)}</td>
                  <td>{pbCell(r.id, 10)}</td>
                  <td>{c.ravg[r.id] != null ? `${fmtKm(c.ravg[r.id] as number)} km` : '–'}</td>
                  <td>
                    {canManage && (
                      <button className="lnk crit" onClick={() => onRemove(r.id)}>
                        {confirm === `r:${r.id}` ? 'Confirm: removes their logs' : 'Remove'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
