'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type Status = 'pending' | 'active' | 'disabled' | 'rejected';
type Member = {
  user_id: string;
  display_name: string;
  email: string | null;
  email_verified: boolean;
  group_id: string;
  group_name: string;
  access_status: Status;
  access_updated_at: string;
};
const statuses: Status[] = ['pending', 'active', 'disabled', 'rejected'];
const labels: Record<Status, string> = {
  pending: 'Pending', active: 'Active', disabled: 'Disabled', rejected: 'Rejected',
};

export default function RunnerAccessView() {
  const supabase = useMemo(() => createClient(), []);
  const [members, setMembers] = useState<Member[]>([]);
  const [filter, setFilter] = useState<Status>('pending');
  const [confirmation, setConfirmation] = useState<{ member: Member; status: 'disabled' | 'rejected' } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: loadError } = await supabase.rpc('list_runner_access');
    if (loadError) setError(`Could not load runner access: ${loadError.message}. Apply migration 0010_verified_emails_and_member_deletion.sql in Supabase.`);
    else setMembers((data ?? []) as Member[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  async function changeAccess(member: Member, status: 'active' | 'disabled' | 'rejected') {
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    const { error: updateError } = await supabase.rpc('set_runner_access', {
      p_user_id: member.user_id, p_status: status,
    });
    setSaving(false);
    if (updateError) {
      setError(`Could not update runner access: ${updateError.message}`);
      return;
    }
    setConfirmation(null);
    setMembers((current) => current.map((item) => item.user_id === member.user_id ? { ...item, access_status: status } : item));
    setNotice(`${member.display_name} · ${labels[status]}`);
  }

  const visible = members.filter((member) => member.access_status === filter);
  return (
    <section className="access-view" aria-labelledby="access-title">
      <header className="admin-heading">
        <div><h2 id="access-title">Runner access</h2><p className="muted">Review join requests and manage club access.</p></div>
        <button type="button" className="btn ghost" disabled={loading || saving} onClick={() => { setError(''); setNotice(''); setConfirmation(null); void load(); }}>Refresh</button>
      </header>
      {error && <div className="banner err" role="alert">{error}</div>}
      {notice && <div className="banner admin-success" role="status">{notice}</div>}
      <div className="access-filters" role="group" aria-label="Filter runners by access">
        {statuses.map((status) => (
          <button key={status} type="button" className={filter === status ? 'active' : ''} aria-pressed={filter === status}
            onClick={() => { setFilter(status); setConfirmation(null); setNotice(''); }}>
            {labels[status]} <span>{members.filter((member) => member.access_status === status).length}</span>
          </button>
        ))}
      </div>
      {confirmation && <div className="card access-confirm" role="alert">
        <b>{confirmation.status === 'disabled' ? 'Disable' : 'Reject'} {confirmation.member.display_name}?</b>
        <p className="muted">{confirmation.status === 'disabled' ? 'This runner will lose club access. You can enable it again later.' : 'This join request will be marked as rejected.'}</p>
        <div className="actions">
          <button type="button" className="btn ghost" disabled={saving} onClick={() => setConfirmation(null)}>Cancel</button>
          <button type="button" className="btn workout-delete" disabled={saving} onClick={() => void changeAccess(confirmation.member, confirmation.status)}>{saving ? 'Saving…' : 'Confirm'}</button>
        </div>
      </div>}
      <div className="card access-list">
        {loading ? <p className="muted">Loading runners…</p> : visible.length === 0 ? <p className="muted">No {filter} runners.</p> : visible.map((member) => (
          <div className="access-row" key={member.user_id}>
            <div className="access-person">
              <div className="access-avatar" aria-hidden="true">{member.display_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div>
              <div><b>{member.display_name || 'Unnamed runner'}</b><p className="muted small">{member.email || 'No email'} · {member.group_name}</p></div>
            </div>
            <span className={`access-badge ${member.access_status}`}>{labels[member.access_status]}</span>
            {member.access_status === 'pending' && <span className={`access-badge ${member.email_verified ? 'active' : ''}`}>{member.email_verified ? 'Email verified' : 'Verify email first'}</span>}
            <div className="actions">
              {member.access_status === 'pending' && <>
                <button type="button" className="btn" disabled={saving || !member.email_verified} onClick={() => void changeAccess(member, 'active')}>Approve</button>
                <button type="button" className="btn ghost" disabled={saving} onClick={() => setConfirmation({ member, status: 'rejected' })}>Reject</button>
              </>}
              {member.access_status === 'active' && <button type="button" className="btn workout-delete" disabled={saving} onClick={() => setConfirmation({ member, status: 'disabled' })}>Disable</button>}
              {(member.access_status === 'disabled' || member.access_status === 'rejected') && <button type="button" className="btn" disabled={saving} onClick={() => void changeAccess(member, 'active')}>{member.access_status === 'disabled' ? 'Enable' : 'Approve'}</button>}
            </div>
          </div>
        ))}
      </div>
      <p className="hint">New runners can access club data after approval. Disabling access preserves their running history.</p>
    </section>
  );
}
