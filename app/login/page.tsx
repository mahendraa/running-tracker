'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [groupId, setGroupId] = useState('');
  const [loadingGroups, setLoadingGroups] = useState(false);

  useEffect(() => {
    if (mode !== 'up') return;
    let active = true;
    setLoadingGroups(true);
    createClient().from('groups').select('id, name').order('name').then(({ data, error }) => {
      if (!active) return;
      if (error) setErr(`Could not load groups: ${error.message}. Apply the admin and groups migration first.`);
      const available = data ?? [];
      setGroups(available);
      setGroupId((current) => current || available.find((group) => group.name === 'SSA')?.id || available[0]?.id || '');
      setLoadingGroups(false);
    });
    return () => { active = false; };
  }, [mode]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setNote('');
    setBusy(true);
    const supabase = createClient();
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) return setErr(error.message);
      router.replace('/');
      router.refresh();
      return;
    }
    if (!groupId) {
      setBusy(false);
      return setErr('Choose the group you belong to before creating your account.');
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: name.trim(), group_id: groupId },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setBusy(false);
    if (error) return setErr(error.message);
    if (data.session) {
      router.replace('/');
      router.refresh();
    } else {
      setNote('Account created. Check your email and open the confirmation link, then sign in.');
      setMode('in');
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth" onSubmit={submit}>
        <h1>Running Tracker</h1>
        <p className="muted" style={{ marginTop: 2 }}>
          {mode === 'in' ? 'Sign in to see your team.' : 'Create your account.'}
        </p>
        {mode === 'up' && (
          <>
            <label htmlFor="name">Name</label>
            <input id="name" type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            <label htmlFor="group">Running group</label>
            <select id="group" value={groupId} onChange={(e) => setGroupId(e.target.value)} disabled={loadingGroups || groups.length === 0} required>
              {groups.length === 0 && <option value="">{loadingGroups ? 'Loading groups…' : 'No groups available'}</option>}
              {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
            <p className="hint">Confirm your email from the message we send. A Coach or Admin can approve your runner access after confirmation.</p>
          </>
        )}
        <label htmlFor="email">Email</label>
        <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
          minLength={8}
          required
        />
        <p className="err" role="alert">{err}</p>
        {note && <p className="ok" role="status">{note}</p>}
        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}
        </button>
        <p className="switch">
          {mode === 'in' ? 'New here? ' : 'Already have an account? '}
          <button
            type="button"
            className="lnk"
            style={{ textDecoration: 'underline' }}
            onClick={() => {
              setMode(mode === 'in' ? 'up' : 'in');
              setErr('');
              setNote('');
            }}
          >
            {mode === 'in' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
      </form>
    </div>
  );
}
