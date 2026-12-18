'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { HeadshotInput } from '../../components/headshot-input';

type Member = {
  id: string;
  name: string;
  displayName: string;
  photo: string | null;
  showOnCheckin: boolean;
  pin: string;
};

type MemberSummary = Omit<Member, 'photo' | 'pin'>;

type Modal = 'create' | 'edit' | 'share' | null;
type SharedProfile = { id: string; pin: string };

const PAGE_SIZE = 24;

export default function Members() {
  const [token, setToken] = useState('');
  const [members, setMembers] = useState<MemberSummary[]>([]);
  const [modal, setModal] = useState<Modal>(null);
  const [editing, setEditing] = useState<Member | null>(null);
  const [shared, setShared] = useState<SharedProfile | null>(null);
  const [page, setPage] = useState(1);
  const [name, setName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [photo, setPhoto] = useState('');
  const [showOnCheckin, setShowOnCheckin] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const savedToken = sessionStorage.getItem('atr-club-token') || '';
    setToken(savedToken);
    if (savedToken) void load(savedToken);
  }, []);

  async function load(authToken = token) {
    try {
      const response = await fetch('/api/members', {
        headers: { Authorization: 'Bearer ' + authToken },
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Unable to load members.');
      setMembers(data.members || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load members.');
    }
  }

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [members],
  );
  const pageCount = Math.max(1, Math.ceil(sortedMembers.length / PAGE_SIZE));
  const visibleMembers = sortedMembers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function openCreate() {
    setName('');
    setDisplayName('');
    setPhoto('');
    setShowOnCheckin(true);
    setError('');
    setModal('create');
  }

  async function openEdit(member: MemberSummary) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/members?id=' + encodeURIComponent(member.id), {
        headers: { Authorization: 'Bearer ' + token },
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Unable to load member details.');
      const details = data.member as Member;
      setEditing(details);
      setName(details.name);
      setDisplayName(details.displayName);
      setPhoto(details.photo || '');
      setShowOnCheckin(details.showOnCheckin);
      setModal('edit');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load member details.');
    } finally {
      setBusy(false);
    }
  }

  function closeModal() {
    if (busy) return;
    setModal(null);
    setEditing(null);
    setError('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const creating = modal === 'create';
      const response = await fetch('/api/members', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify(creating
          ? { type: 'create', name, displayName, photo: photo || null, showOnCheckin }
          : { type: 'update', id: editing?.id, name, displayName, photo: photo || null, showOnCheckin }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || (creating ? 'Unable to create member.' : 'Unable to save member.'));
      if (creating) {
        setShared({ id: data.member.id, pin: data.pin });
        setModal('share');
        setPage(1);
      } else {
        setModal(null);
        setEditing(null);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save member.');
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <main className="checkin-page">
        <section className="surface checkin-card">
          <h1>Member roster</h1>
          <p>Unlock organizer access on the homepage first.</p>
          <a className="btn primary" href="/">Home</a>
        </section>
      </main>
    );
  }

  const profileUrl = shared && typeof window !== 'undefined'
    ? window.location.origin + '/member?id=' + shared.id
    : '';

  return (
    <main className="checkin-page">
      <section className="surface checkin-card" style={{ maxWidth: 1040 }}>
        <div style={{ marginBottom: 20 }}>
          <a className="btn outline" href="/">← Back to organizer home</a>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 28 }}>
          <div>
            <h1>Member roster</h1>
            <p>{members.length} {members.length === 1 ? 'member' : 'members'}</p>
          </div>
          <button className="btn primary" onClick={openCreate}>+ Add new member</button>
        </div>

        {error && !modal && <p className="error-message" role="alert">{error}</p>}

        {visibleMembers.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))', gap: 12 }}>
            {visibleMembers.map(member => (
              <article key={member.id} className="surface" style={{ padding: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minWidth: 0 }}>
                <strong style={{ overflowWrap: 'anywhere' }}>{member.name}</strong>
                <button className="btn outline" onClick={() => openEdit(member)}>Edit</button>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty" style={{ padding: '36px 16px', textAlign: 'center' }}>
            <h3>No members yet</h3>
            <p>Add the first member to start building the roster.</p>
          </div>
        )}

        {sortedMembers.length > PAGE_SIZE && (
          <nav aria-label="Member pages" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, marginTop: 24 }}>
            <button className="btn outline" disabled={page === 1} onClick={() => setPage(current => Math.max(1, current - 1))}>Previous</button>
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>Page {page} of {pageCount}</span>
            <button className="btn outline" disabled={page === pageCount} onClick={() => setPage(current => Math.min(pageCount, current + 1))}>Next</button>
          </nav>
        )}
      </section>

      {modal && (
        <div className="modal-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget) closeModal();
        }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="member-modal-title">
            <button className="modal-close" aria-label="Close" onClick={closeModal}>×</button>
            {modal === 'share' ? (
              <>
                <span className="eyebrow">MEMBER CREATED</span>
                <h2 id="member-modal-title">Share their profile</h2>
                <p>Send the member their profile link and PIN so they can manage their display name and photo.</p>
                <label className="field">Profile link<input readOnly value={profileUrl} /></label>
                <label className="field">Member PIN<input readOnly value={shared?.pin || ''} /></label>
                <button className="btn primary full-width" onClick={() => { setModal(null); setShared(null); }}>Done</button>
              </>
            ) : (
              <>
                <span className="eyebrow">{modal === 'create' ? 'NEW MEMBER' : 'MEMBER DETAILS'}</span>
                <h2 id="member-modal-title">{modal === 'create' ? 'Add new member' : 'Edit member'}</h2>
                <form onSubmit={submit}>
                  <label className="field">Actual name
                    <input value={name} onChange={event => setName(event.target.value)} required maxLength={80} />
                  </label>
                  <label className="field">Queue / display name
                    <input value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={40} />
                  </label>
                  <HeadshotInput value={photo} onChange={setPhoto} />
                  <label className="checkbox-label">
                    <input type="checkbox" checked={showOnCheckin} onChange={event => setShowOnCheckin(event.target.checked)} />
                    Show on check-in
                  </label>
                  {modal === 'edit' && editing && (
                    <>
                      <label className="field">Profile link
                        <input readOnly value={window.location.origin + '/member?id=' + editing.id} />
                      </label>
                      <label className="field">Member PIN
                        <input readOnly value={editing.pin} />
                      </label>
                    </>
                  )}
                  {error && <p className="error-message" role="alert">{error}</p>}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 24 }}>
                    <button type="button" className="btn outline" onClick={closeModal} disabled={busy}>Cancel</button>
                    <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : modal === 'create' ? 'Create member' : 'Save changes'}</button>
                  </div>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
