'use client';
import { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { HeadshotInput } from '../../components/headshot-input';

export default function Register() {
  const [name, setName] = useState('');
  const [display, setDisplay] = useState('');
  const [photo, setPhoto] = useState('');
  const [created, setCreated] = useState<{ id: string; pin: string } | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [similarNames, setSimilarNames] = useState<string[]>([]);
  const [checkingName, setCheckingName] = useState(false);

  useEffect(() => {
    setSimilarNames([]);
    setCheckingName(false);
    const candidate = name.trim();
    if (candidate.length < 3) {
      setSimilarNames([]);
      setCheckingName(false);
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      setCheckingName(true);
      try {
        const response = await fetch('/api/members', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'check-name', name: candidate }),
        });
        const data = await response.json();
        if (active && response.ok) setSimilarNames(data.matches || []);
      } catch {
        // Name checking is advisory; registration remains available if lookup fails.
      } finally {
        if (active) setCheckingName(false);
      }
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [name]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setToast('');
    try {
      const response = await fetch('/api/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'register', name, displayName: display, photo }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      setCreated({ id: data.member.id, pin: data.pin });
      setToast('Your member profile was created successfully.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <main className="checkin-page">
        <section className="surface checkin-card">
          <h1>Join the Atherton community</h1>
          {created ? (
            <>
              <h2>You're a member!</h2>
              <p>Save this profile link and PIN. You'll need both to edit your profile.</p>
              <label className="field">Profile link<input readOnly value={typeof window === 'undefined' ? '' : window.location.origin + '/member?id=' + created.id} /></label>
              <label className="field">PIN<input readOnly value={created.pin} /></label>
              <a className="btn primary full-width" href={'/member?id=' + created.id}>Open profile</a>
            </>
          ) : (
            <>
              <div className="registration-notice" role="note">
                <strong>You only need to register once.</strong>
                <p>Your profile stays in the club roster. To change your name or photo later, contact an organizer.</p>
              </div>
              <form onSubmit={submit}>
                <label className="field">Actual name<input value={name} onChange={e => setName(e.target.value)} maxLength={80} required /></label>
                {similarNames.length > 0 && (
                  <div className="name-match-warning" role="status">
                    <strong>Is this you already?</strong>
                    <p>We found similar names in the member roster:</p>
                    <ul>{similarNames.map(match => <li key={match}>{match}</li>)}</ul>
                    <p>If one of these is you, please contact an organizer instead of registering again. If not, you can continue.</p>
                  </div>
                )}
                {checkingName && <small className="name-checking" aria-live="polite">Checking for similar names…</small>}
                <label className="field">Queue / display name<input value={display} onChange={e => setDisplay(e.target.value)} maxLength={40} /><small>Optional. Defaults to actual name.</small></label>
                <HeadshotInput value={photo} onChange={setPhoto} />
                <button className="btn primary full-width" disabled={busy}>{busy ? 'Registering…' : 'Become a member'}</button>
                {error && <p className="error-message">{error}</p>}
              </form>
            </>
          )}
        </section>
      </main>
      {toast && <div className="toast" role="status"><CheckCircle2 size={18} />{toast}<button onClick={() => setToast('')} aria-label="Dismiss notification"><X size={16} /></button></div>}
    </>
  );
}
