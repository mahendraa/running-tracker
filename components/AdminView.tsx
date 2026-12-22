'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Profile, Role } from '@/lib/types';

type Group = { id: string; name: string; coach_user_id: string | null; is_active: boolean };
type AdminProfile = Pick<Profile, 'id' | 'display_name' | 'role' | 'group_id'> & { access_status: 'pending' | 'active' | 'disabled' | 'rejected'; email: string | null };
type Props = { currentUserId: string };

export default function AdminView({ currentUserId }: Props) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [members, setMembers] = useState<AdminProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminProfile | null>(null);
  const [deleteEmail, setDeleteEmail] = useState('');
  const supabase = useMemo(() => createClient(), []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [groupRes, memberRes, emailRes] = await Promise.all([
      supabase.from('groups').select('id, name, coach_user_id, is_active').order('name'),
      supabase.from('profiles').select('id, display_name, role, group_id, access_status').order('display_name'),
      supabase.rpc('admin_member_emails'),
    ]);
    if (groupRes.error || memberRes.error || emailRes.error) {
      setError(`Could not load admin data: ${(groupRes.error ?? memberRes.error ?? emailRes.error)?.message ?? 'Unknown error'}. Apply the latest Supabase migrations first.`);
    } else {
      setGroups((groupRes.data ?? []) as Group[]);
      const emailRows = (emailRes.data ?? []) as { user_id: string; email: string }[];
      const emails = new Map(emailRows.map((entry) => [entry.user_id, entry.email]));
      setMembers(((memberRes.data ?? []) as Omit<AdminProfile, 'email'>[]).map((member) => ({ ...member, email: emails.get(member.id) ?? null })));
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  const memberById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const currentGroup = groups.find((group) => group.is_active) ?? groups[0];

  async function assign(userId: string, groupId: string, role: 'coach' | 'runner') {
    setError('');
    setNotice('');
    setSaving(true);
    const { error: assignError } = await supabase.rpc('admin_assign_member', {
      p_user_id: userId,
      p_group_id: groupId,
      p_role: role,
    });
    setSaving(false);
    if (assignError) {
      setError(`Could not update member: ${assignError.message}`);
      return;
    }
    setNotice('Member assignment saved.');
    await load();
  }

  async function createGroup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newGroupName.trim();
    if (!name) return;
    setSaving(true);
    setError('');
    const { error: createError } = await supabase.from('groups').insert({ name }).select('id').single();
    setSaving(false);
    if (createError) {
      setError(`Could not create group: ${createError.message}`);
      return;
    }
    setNewGroupName('');
    setShowGroupForm(false);
    setNotice(`${name} group created.`);
    await load();
  }

  async function selectCoach(groupId: string, userId: string) {
    if (!userId) {
      setError('Choose a coach from this group. To remove the coach, change their role to Runner in the member list.');
      return;
    }
    const member = memberById.get(userId);
    if (!member) return;
    await assign(userId, groupId, 'coach');
  }

  async function deleteMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deleteTarget || saving) return;
    setSaving(true);
    setError('');
    const { error: deleteError } = await supabase.rpc('admin_delete_member', {
      p_user_id: deleteTarget.id,
      p_expected_email: deleteEmail.trim(),
    });
    setSaving(false);
    if (deleteError) {
      setError(`Could not delete account: ${deleteError.message}`);
      return;
    }
    const deletedName = deleteTarget.display_name;
    setDeleteTarget(null);
    setDeleteEmail('');
    setNotice(`${deletedName}'s account and linked running data were deleted.`);
    await load();
  }

  const coachOptions = (groupId: string) => members.filter((member) => member.group_id === groupId && member.role !== 'admin' && member.access_status === 'active');

  return (
    <section className="admin-view" aria-labelledby="admin-title">
      <header className="admin-heading">
        <div>
          <h2 id="admin-title">Admin</h2>
          <p className="muted">Manage groups, coaches, and runner access.</p>
        </div>
        <button className="btn ghost" type="button" onClick={() => setShowGroupForm((open) => !open)}>＋ Create group</button>
      </header>

      {error && <div className="banner err" role="alert">{error}</div>}
      {notice && <div className="banner admin-success" role="status">{notice}</div>}

      <div className="admin-summary" aria-label="Team summary">
        <div className="tile"><div className="t-label">Groups</div><div className="t-val">{groups.length}</div><div className="t-sub">Active team groups</div></div>
        <div className="tile"><div className="t-label">Members</div><div className="t-val">{members.length}</div><div className="t-sub">Across all groups</div></div>
        <div className="tile"><div className="t-label">Coaches</div><div className="t-val">{groups.filter((group) => group.coach_user_id).length}</div><div className="t-sub">Assigned to a group</div></div>
      </div>

      {showGroupForm && (
        <form className="card admin-create-group" onSubmit={createGroup}>
          <label htmlFor="admin-group-name">New group name</label>
          <input id="admin-group-name" value={newGroupName} maxLength={60} onChange={(event) => setNewGroupName(event.target.value)} placeholder="For example, Beginners" required />
          <button className="btn" type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create group'}</button>
          <button className="btn ghost" type="button" onClick={() => setShowGroupForm(false)}>Cancel</button>
        </form>
      )}

      {loading ? <div className="card">Loading group and member access…</div> : groups.length === 0 ? (
        <div className="card">No groups found. Apply the admin and groups migration, then reload.</div>
      ) : (
        <>
          <section className="card admin-group-list" aria-labelledby="admin-groups-title">
            <div className="card-h"><div><h3 id="admin-groups-title">Group setup</h3><p>Choose a coach for each group. Members of a group can see that group’s running data.</p></div></div>
            {groups.map((group) => {
              const coach = group.coach_user_id ? memberById.get(group.coach_user_id) : undefined;
              const candidates = coachOptions(group.id);
              return (
                <div className="admin-group-row" key={group.id}>
                  <div className="admin-group-name"><b>{group.name}</b><span className="muted small">{members.filter((member) => member.group_id === group.id).length} members</span></div>
                  <label className="admin-coach-field"><span className="muted small">Assigned coach</span>
                    <select aria-label={`Coach for ${group.name}`} value={coach?.id ?? ''} disabled={saving} onChange={(event) => void selectCoach(group.id, event.target.value)}>
                      <option value="">Choose a coach</option>
                      {candidates.map((member) => <option key={member.id} value={member.id}>{member.display_name || 'Unnamed member'}{member.id === currentUserId ? ' · You' : ''}</option>)}
                    </select>
                  </label>
                  <span className="group-access"><span aria-hidden="true">●</span> Group data shared</span>
                </div>
              );
            })}
          </section>

          <section className="card admin-members" aria-labelledby="admin-members-title">
            <div className="card-h"><div><h3 id="admin-members-title">Team members</h3><p>Current accounts have been placed in SSA. Assign new members when they join.</p></div></div>
            {members.length === 0 ? <p className="muted">No members yet.</p> : (
              <div className="scroll">
                <table className="admin-table">
                  <thead><tr><th scope="col">Member</th><th scope="col">Group</th><th scope="col">Role</th><th scope="col">Access</th><th scope="col">Account</th></tr></thead>
                  <tbody>{members.map((member) => {
                    const group = groups.find((item) => item.id === member.group_id);
                    const isSelf = member.id === currentUserId;
                    return (
                      <tr key={member.id}>
                        <td><b>{member.display_name || 'Unnamed member'}</b><span className="muted small" style={{ display: 'block' }}>{member.email || 'Email unavailable'}{isSelf ? ' · You' : ''}</span></td>
                        <td><select aria-label={`Group for ${member.display_name}`} value={member.group_id} disabled={saving || member.role === 'admin'} onChange={(event) => void assign(member.id, event.target.value, member.role === 'coach' ? 'coach' : 'runner')}>
                          {groups.filter((item) => item.is_active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select></td>
                        <td>{member.role === 'admin' ? <span className="admin-role">Administrator</span> : <select aria-label={`Role for ${member.display_name}`} value={member.role as Exclude<Role, 'admin'>} disabled={saving} onChange={(event) => void assign(member.id, group?.id ?? currentGroup?.id ?? '', event.target.value as 'coach' | 'runner')}>
                          <option value="runner">Runner</option><option value="coach" disabled={member.access_status !== 'active'}>Coach</option>
                        </select>}</td>
                        <td><span className={`access-badge ${member.access_status}`}>{member.access_status}</span></td>
                        <td>{member.role !== 'admin' && <button className="lnk crit" type="button" onClick={() => { setDeleteTarget(member); setDeleteEmail(''); }}>Delete account</button>}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <div className="banner admin-access-note"><span><b>Access model:</b> Admins manage groups and assign coaches. Coaches manage their assigned group and publish workouts. Runners can manage their own running data. Members can view other runners’ activity in their group. New members choose a group during sign-up.</span></div>
      {deleteTarget && <div className="overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteTarget(null); }}>
        <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="delete-member-title" onSubmit={(event) => void deleteMember(event)}>
          <h2 id="delete-member-title">Delete account</h2>
          <p>This permanently deletes <b>{deleteTarget.display_name}</b>, the account <b>{deleteTarget.email}</b>, and its linked running records.</p>
          <label htmlFor="delete-member-email">Enter the account email to confirm</label>
          <input id="delete-member-email" type="email" value={deleteEmail} onChange={(event) => setDeleteEmail(event.target.value)} autoComplete="off" required />
          <div className="row"><button className="btn ghost" type="button" disabled={saving} onClick={() => setDeleteTarget(null)}>Cancel</button><button className="btn workout-delete" type="submit" disabled={saving || deleteEmail.trim().toLowerCase() !== (deleteTarget.email ?? '').toLowerCase()}>{saving ? 'Deleting…' : 'Permanently delete account'}</button></div>
        </form>
      </div>}
    </section>
  );
}
