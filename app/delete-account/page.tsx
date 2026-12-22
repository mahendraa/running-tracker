'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export default function DeleteAccountPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? '');
      setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setEmail(session?.user.email ?? '');
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  async function deleteAccount() {
    if (!window.confirm('Permanently delete your account and the running data linked to your runner profile? This cannot be undone.')) return;
    setBusy(true);
    setMessage('');
    const supabase = createClient();
    const { error } = await supabase.rpc('delete_my_account');
    if (error) {
      setMessage(`Could not delete the account: ${error.message}`);
      setBusy(false);
      return;
    }
    await supabase.auth.signOut({ scope: 'local' });
    setEmail('');
    setMessage('Your account and linked runner profile, mileage, and time trials have been deleted.');
    setBusy(false);
  }

  return <main className="page" style={{ maxWidth: 720, margin: '0 auto', padding: 24 }}>
    <h1>Delete your Running Tracker account</h1>
    <p className="sub">You can request deletion here, outside the mobile app.</p>
    <section className="card" style={{ marginTop: 20 }}>
      {loading ? <p>Checking sign-in…</p> : email ? <>
        <p>Signed in as <strong>{email}</strong>.</p>
        <p>Deleting your account permanently removes your linked runner profile, mileage, and time trials from the team tracker.</p>
        <button className="btn danger" type="button" disabled={busy} onClick={() => void deleteAccount()}>{busy ? 'Deleting…' : 'Delete my account and data'}</button>
      </> : <>
        <p>Sign in to confirm your identity, then return to this page to request deletion.</p>
        <Link className="btn" href="/login">Sign in</Link>
      </>}
      {message ? <p role="status" style={{ marginTop: 14 }}>{message}</p> : null}
    </section>
    <p style={{ marginTop: 18 }}><Link href="/privacy">Privacy policy</Link></p>
  </main>;
}
