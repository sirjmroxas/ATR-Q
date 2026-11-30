'use client';

import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Clock3, History, ShieldCheck, Users } from 'lucide-react';
import type { Session } from '../../../lib/engine';
import { pairKey } from '../../../lib/engine';

type ReplayResponse = { session?: Session; error?: string };

const initials = (name: string) => name.split(' ').map(part => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
const formatDuration = (milliseconds: number) => {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes ? minutes + 'm ' + String(seconds % 60).padStart(2, '0') + 's' : seconds + 's';
};
const formatTime = (timestamp: number) => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });

export default function SessionReplayPage() {
  const [sessionId, setSessionId] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [token, setToken] = useState('');
  const [matrixType, setMatrixType] = useState<'partners' | 'opponents'>('partners');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const id = (params.get('session') || '').trim();
    const savedToken = sessionStorage.getItem('atr-club-token') || '';

    setSessionId(id);
    setToken(savedToken);

    if (!id) return;

    if (!savedToken) {
      setError('Unlock organizer access from the home page, then return here.');
      return;
    }

    async function loadFromArchive() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/api/admin/session-replay?id=' + encodeURIComponent(id), {
          headers: { Authorization: 'Bearer ' + savedToken },
          cache: 'no-store',
        });
        const data = await response.json() as ReplayResponse;
        if (!response.ok || !data.session) throw new Error(data.error || 'Unable to load this session.');
        if (!cancelled) setSession(data.session);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Unable to load this session.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadFromArchive();
    return () => { cancelled = true; };
  }, []);

  const metrics = useMemo(() => {
    const games = session?.history ?? [];
    if (!games.length) return { count: 0, average: 0, longest: null as (typeof games)[number] | null, shortest: null as (typeof games)[number] | null };
    const total = games.reduce((sum, game) => sum + Math.max(0, game.duration || 0), 0);
    return {
      count: games.length,
      average: total / games.length,
      longest: games.reduce((best, game) => game.duration > best.duration ? game : best, games[0]),
      shortest: games.reduce((best, game) => game.duration < best.duration ? game : best, games[0]),
    };
  }, [session]);

  async function loadSession(event?: FormEvent) {
    event?.preventDefault();
    const id = sessionId.trim();
    if (!id) { setError('Enter a session ID.'); return; }
    const savedToken = token || sessionStorage.getItem('atr-club-token') || '';
    if (!savedToken) { setError('Unlock organizer access from the home page, then return here.'); return; }
    setLoading(true);
    setError('');
    setSession(null);
    try {
      const response = await fetch('/api/admin/session-replay?id=' + encodeURIComponent(id), {
        headers: { Authorization: 'Bearer ' + savedToken },
        cache: 'no-store',
      });
      const data = await response.json() as ReplayResponse;
      if (!response.ok || !data.session) throw new Error(data.error || 'Unable to load this session.');
      setSession(data.session);
      setSessionId(id);
      window.history.replaceState(null, '', '/admin/session-replay?session=' + encodeURIComponent(id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load this session.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="home-page" style={{ '--primary': '#0b2e63', '--accent': '#e8ff4d' } as CSSProperties}>
      <header className="home-header">
        <Link className="home-brand" href="/">
          <img src="/atherton-footer-crest.png" alt="Atherton Pickleball Club" />
          <span><small>THE</small><strong>Atherton</strong><em>Pickleball Club</em></span>
        </Link>
        <span className="home-kicker">ADMIN · SESSION REPLAY</span>
      </header>

      <main className="home-main" style={{ width: 'min(100%, 1320px)', justifyContent: 'flex-start' }}>
        <div className="home-subhead">
          <Link className="home-back" href="/"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Organizer workspace</Link>
          <span className="eyebrow">READ-ONLY SESSION AUDIT</span>
          <h2>View past session</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.7, marginTop: 9 }}>Enter a session ID to inspect its match history and social-mix heatmap.</p>
        </div>

        <form onSubmit={loadSession} className="surface" style={{ padding: 20, display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', marginBottom: 26 }}>
          <label className="field" style={{ flex: '1 1 360px', margin: 0 }}>
            Session ID
            <input value={sessionId} onChange={event => setSessionId(event.target.value)} placeholder="Paste the session ID" autoComplete="off" />
          </label>
          <button className="btn primary" type="submit" disabled={loading}>{loading ? 'Loading…' : 'Load session'}</button>
        </form>

        {error && <div role="alert" className="demo-notice" style={{ marginBottom: 22, background: '#fff1f0', borderColor: '#f0d2ce', color: '#91443c' }}>{error}</div>}

        {session && <>
          <div className="page-heading" style={{ alignItems: 'flex-end' }}>
            <div>
              <span className="eyebrow"><i /> HISTORICAL SESSION</span>
              <h1>{session.title || 'Open play session'}</h1>
              <p>{session.club} · {formatDate(session.createdAt)}{session.endedAt ? ' · Ended ' + formatTime(session.endedAt) : ' · Not marked as ended'}</p>
            </div>
            <span className="badge"><ShieldCheck size={13} /> Read only</span>
          </div>

          <div className="stats-grid">
            <div className="stat"><div className="stat-icon"><History /></div><div><span>Total matches</span><strong>{metrics.count}</strong></div></div>
            <div className="stat"><div className="stat-icon"><Clock3 /></div><div><span>Average match time</span><strong>{metrics.count ? formatDuration(metrics.average) : '—'}</strong></div></div>
            <div className="stat"><div className="stat-icon"><Clock3 /></div><div><span>Longest match</span><strong>{metrics.longest ? formatDuration(metrics.longest.duration) : '—'}</strong><small>{metrics.longest ? 'Ended ' + formatTime(metrics.longest.endedAt) + ' · ' + metrics.longest.court : 'No matches recorded'}</small></div></div>
            <div className="stat"><div className="stat-icon"><Clock3 /></div><div><span>Shortest match</span><strong>{metrics.shortest ? formatDuration(metrics.shortest.duration) : '—'}</strong><small>{metrics.shortest ? 'Ended ' + formatTime(metrics.shortest.endedAt) + ' · ' + metrics.shortest.court : 'No matches recorded'}</small></div></div>
          </div>

          <section className="surface matrix-panel" style={{ marginBottom: 28 }}>
            <div className="section-heading" style={{ padding: '23px 23px 0' }}>
              <div><h2>The social mix</h2><p>How often each pair shared a court during this session.</p></div>
              <div className="segmented">
                <button type="button" className={matrixType === 'partners' ? 'selected' : ''} onClick={() => setMatrixType('partners')}>Partners</button>
                <button type="button" className={matrixType === 'opponents' ? 'selected' : ''} onClick={() => setMatrixType('opponents')}>Opponents</button>
              </div>
            </div>
            {session.players.length ? <div className="matrix-scroll">
              <table className="matrix">
                <thead><tr><th>Player</th>{session.players.map(player => <th key={player.id} title={player.name}>{initials(player.name)}</th>)}</tr></thead>
                <tbody>{session.players.map((player, index) => <tr key={player.id}>
                  <th><span>{index + 1}</span>{player.name}</th>
                  {session.players.map(other => {
                    const count = (matrixType === 'partners' ? session.partners : session.opponents)?.[pairKey(player.id, other.id)] || 0;
                    return <td key={other.id} title={player.id === other.id ? player.name : player.name + ' & ' + other.name + ': ' + count + ' ' + matrixType} className={player.id === other.id ? 'self' : count ? 'heat-' + Math.min(3, count) : ''}>{player.id === other.id ? '—' : count || '·'}</td>;
                  })}
                </tr>)}</tbody>
              </table>
            </div> : <div className="empty"><Users size={30} /><p>No player records were saved for this session.</p></div>}
            <div className="matrix-legend"><span><i />No games</span><span><i className="heat-1" />1</span><span><i className="heat-2" />2</span><span><i className="heat-3" />3+</span></div>
          </section>

          <section style={{ marginBottom: 28 }}>
            <div className="section-heading"><div><h2>Match history</h2><p>{metrics.count} recorded matches, newest first.</p></div></div>
            <div className="surface">
              {session.history.length ? session.history.map(game => <div className="history-row" key={game.id}>
                <span className="history-icon"><History size={18} /></span>
                <div><strong>{game.court}</strong><small>{formatTime(game.endedAt)} · {formatDuration(game.duration)}</small></div>
                <div className="history-teams"><strong>{game.names?.[0]?.join(' & ') || game.teams?.[0]?.join(' & ') || 'Team A'}</strong><small>vs</small><strong>{game.names?.[1]?.join(' & ') || game.teams?.[1]?.join(' & ') || 'Team B'}</strong></div>
                <div className="history-score"><strong>{game.score}</strong><span className="badge">{game.reason}</span></div>
              </div>) : <div className="empty"><History size={34} /><h3>No matches recorded</h3><p>This session does not have any completed match records yet.</p></div>}
            </div>
          </section>

          <section style={{ marginBottom: 30 }}>
            <div className="section-heading"><div><h2>Players in this session</h2><p>Historical player list and recorded game counts.</p></div></div>
            <div className="surface">
              {session.players.map(player => <div className="player-row" key={player.id} style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
                <div className="player-name"><span className={'avatar tone-' + (player.name.charCodeAt(0) % 4)}>{player.photo ? <img src={player.photo} alt="" /> : initials(player.name)}</span><div><strong>{player.name}</strong><small>{player.status === 'checkedOut' ? 'Checked out' : player.status === 'paused' ? 'On break' : player.status === 'playing' ? 'On court' : 'Waiting'}</small></div></div>
                <strong className="gp">{player.games} games</strong>
              </div>)}
            </div>
          </section>
        </>}
      </main>
      <footer className="home-footer">Atherton Pickleball Club · Historical session data is read-only.</footer>
    </div>
  );
}
