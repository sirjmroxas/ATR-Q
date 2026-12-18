'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, History, Trash2, Users } from 'lucide-react';

type PastSession = {
  id: string;
  title: string;
  club: string;
  createdAt: number;
  endedAt: number;
  matchCount: number;
  playerCount: number;
};
type ListResponse = { sessions?: PastSession[]; error?: string };

const dateTime = (timestamp: number) => new Date(timestamp).toLocaleString([], {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

export default function PastSessionsPage() {
  const [sessions, setSessions] = useState<PastSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const token = sessionStorage.getItem('atr-club-token') || '';
      if (!token) {
        if (!cancelled) {
          setError('Organizer access is missing or has expired. Return to the home page and unlock organizer access.');
          setLoading(false);
        }
        return;
      }
      try {
        const response = await fetch('/api/admin/past-sessions', {
          headers: { Authorization: 'Bearer ' + token },
          cache: 'no-store',
        });
        const data = await response.json() as ListResponse;
        if (!response.ok) throw new Error(data.error || 'Unable to load past sessions.');
        if (!cancelled) setSessions(data.sessions || []);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Unable to load past sessions.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, []);

  async function deleteSession(session: PastSession) {
    if (!window.confirm(`Delete “${session.title}”? It will disappear from the archive and all leaderboard calculations. Its data will remain in the database.`)) return;
    const token = sessionStorage.getItem('atr-club-token') || '';
    if (!token) { setError('Organizer access is missing or has expired. Unlock organizer access and try again.'); return; }
    setDeletingId(session.id);
    setDeleteError('');
    try {
      const response = await fetch('/api/admin/past-sessions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: session.id }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Unable to delete this session.');
      setSessions(current => current.filter(item => item.id !== session.id));
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Unable to delete this session.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="home-page" style={{ '--primary': '#0b2e63', '--accent': '#e8ff4d' } as CSSProperties}>
      <header className="home-header">
        <a className="home-brand" href="/">
          <img src="/atherton-footer-crest.png" alt="Atherton Pickleball Club" />
          <span><small>THE</small><strong>Atherton</strong><em>Pickleball Club</em></span>
        </a>
        <span className="home-kicker">ADMIN · SESSION ARCHIVE</span>
      </header>

      <main className="home-main" style={{ width: 'min(100%, 1080px)', justifyContent: 'flex-start' }}>
        <div className="home-subhead">
          <a className="home-back" href="/"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Organizer workspace</a>
          <a className="home-back" href="/admin/leaderboards">Leaderboard management →</a>
          <span className="eyebrow">HISTORICAL SESSIONS</span>
          <h2>Past sessions</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.7, marginTop: 9 }}>Choose an ended session to review its matches, participation, and player mix. Deleted sessions are excluded from the archive and club statistics, but their records remain in the database.</p>
        </div>

        {deleteError && <div role="alert" className="demo-notice" style={{ marginBottom: 16, background: '#fff1f0', borderColor: '#f0d2ce', color: '#91443c' }}>{deleteError}</div>}
        {loading ? <div className="home-empty">Loading past sessions…</div> : error ? (
          <div role="alert" className="demo-notice" style={{ background: '#fff1f0', borderColor: '#f0d2ce', color: '#91443c' }}>
            <p>{error}</p><a className="home-back" href="/">Return to organizer workspace</a>
          </div>
        ) : sessions.length ? (
          <div className="home-session-list">
            {sessions.map(session => (
              <div className="home-session-entry" key={session.id}>
                <a className="home-session-entry-link" href={'/admin/session-replay?session=' + encodeURIComponent(session.id)}>
                  <span>
                    <strong>{session.title}</strong>
                    <small>{session.club} · {dateTime(session.createdAt)}</small>
                    <small>Ended {dateTime(session.endedAt)}</small>
                    <small><History size={12} style={{ display: 'inline', verticalAlign: 'middle' }} /> {session.matchCount} matches <Users size={12} style={{ display: 'inline', verticalAlign: 'middle', marginLeft: 9 }} /> {session.playerCount} players</small>
                    <small className="session-id">{session.id}</small>
                  </span>
                  <b aria-hidden="true">→</b>
                </a>
                <button type="button" className="home-session-delete" disabled={deletingId !== null} onClick={() => void deleteSession(session)} aria-label={'Delete ' + session.title}>
                  <Trash2 size={15} /> {deletingId === session.id ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            ))}
          </div>
        ) : <div className="home-empty">No ended sessions found yet. Once a session is ended, it will appear here.</div>}
      </main>
      <footer className="home-footer">Atherton Pickleball Club · Historical session data is read-only.</footer>
    </div>
  );
}
