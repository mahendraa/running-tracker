'use client';

import { fmtDay, fmtKm, fmtT } from '@/lib/format';
import type { Computed } from '@/lib/stats';
import type { Dist } from '@/lib/types';

type Props = {
  c: Computed;
  meId: string;
  isCoach: boolean;
  confirm: string | null;
  onSelect: (runnerId: string) => void;
  onRemove: (runnerId: string) => void;
};

export default function Roster({ c, meId, isCoach, confirm, onSelect, onRemove }: Props) {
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
                <th>Runner</th>
                <th>5K best</th>
                <th>10K best</th>
                <th>4-wk avg</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {c.runners.map((r) => (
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
                    {isCoach && (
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
