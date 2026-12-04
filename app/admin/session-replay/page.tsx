'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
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
  const [session, setSession] = useState<Session | null>(null);
  const [matrixType, setMatrixType] = useState<'partners' | 'opponents'>('partners');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const id = (params.get('session') || '').trim();
    const savedToken = sessionStorage.getItem('atr-club-token') || '';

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

  const participation = useMemo(() => {
    if (!session) return [];
    return session.players.map(player => {
      // A checkout during a match closes that match with an exact timestamp.
      // waitSince is updated by finish() at that moment; older checkout records
      // are ignored after a player has returned to the session.
      const checkoutMatch = player.status === 'checkedOut'
        ? session.history.find(game =>
            game.reason === 'Player checked out' &&
            game.teams.flat().includes(player.id) &&
            game.endedAt >= player.waitSince
          )
        : undefined;
      const checkoutAt = player.status === 'checkedOut'
        ? checkoutMatch?.endedAt
        : session.endedAt;
      const elapsedMs = Number.isFinite(player.joinedAt) && Number.isFinite(checkoutAt)
        ? Math.max(0, (checkoutAt as number) - player.joinedAt)
        : null;
      const games = Number.isFinite(player.games) ? player.games : 0;
      const gamesPerHour = elapsedMs && elapsedMs > 0 ? games / (elapsedMs / 3_600_000) : null;
      return { player, checkoutAt, elapsedMs, games, gamesPerHour };
    }).sort((a, b) =>
      (Number.isFinite(a.player.joinedAt) ? a.player.joinedAt : Number.POSITIVE_INFINITY) -
      (Number.isFinite(b.player.joinedAt) ? b.player.joinedAt : Number.POSITIVE_INFINITY) ||
      a.player.name.localeCompare(b.player.name)
    );
  }, [session]);

  const socialMix = useMemo(() => {
    if (!session) return [];
    return session.players.map(player => {
      const uniquePartners = Object.entries(session.partners || {}).filter(([key, count]) =>
        count > 0 && key.split('|').includes(player.id)
      ).length;
      const uniqueOpponents = Object.entries(session.opponents || {}).filter(([key, count]) =>
        count > 0 && key.split('|').includes(player.id)
      ).length;
      return { player, uniquePartners, uniqueOpponents };
    }).sort((a, b) => a.player.name.localeCompare(b.player.name));
  }, [session]);

  const medianGamesPerHour = useMemo(() => {
    const rates = participation.map(item => item.gamesPerHour).filter((rate): rate is number => rate !== null).sort((a, b) => a - b);
    if (!rates.length) return null;
    const middle = Math.floor(rates.length / 2);
    return rates.length % 2 ? rates[middle] : (rates[middle - 1] + rates[middle]) / 2;
  }, [participation]);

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

  return (
    <div className="home-page" style={{ '--primary': '#0b2e63', '--accent': '#e8ff4d' } as CSSProperties}>
      <header className="home-header">
        <a className="home-brand" href="/">
          <img src="/atherton-footer-crest.png" alt="Atherton Pickleball Club" />
          <span><small>THE</small><strong>Atherton</strong><em>Pickleball Club</em></span>
        </a>
        <span className="home-kicker">ADMIN · SESSION REPLAY</span>
      </header>

      <main className="home-main" style={{ width: 'min(100%, 1320px)', justifyContent: 'flex-start' }}>
        <div className="home-subhead">
          <a className="home-back" href="/"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Organizer workspace</a>
          <span className="eyebrow">READ-ONLY SESSION AUDIT</span>
          <h2>View past session</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.7, marginTop: 9 }}>Review its match history, participation, and player mix.</p>
        </div>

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
              <div><h2>The social mix</h2><p>How many different people each player partnered with and faced.</p></div>
              <div className="segmented">
                <button type="button" className={matrixType === 'partners' ? 'selected' : ''} onClick={() => setMatrixType('partners')}>Partners</button>
                <button type="button" className={matrixType === 'opponents' ? 'selected' : ''} onClick={() => setMatrixType('opponents')}>Opponents</button>
              </div>
            </div>
            <div style={{ padding: '16px 23px 20px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginBottom: 16 }}>
                <div style={{ background: '#f7f9fc', border: '1px solid #e8edf4', borderRadius: 8, padding: 14 }}>
                  <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>Average unique partners</small>
                  <strong style={{ display: 'block', fontSize: 25, marginTop: 3 }}>{socialMix.length ? (socialMix.reduce((sum, item) => sum + item.uniquePartners, 0) / socialMix.length).toFixed(1) : '—'}</strong>
                  <small style={{ color: 'var(--muted)', fontSize: 10 }}>Different teammates per player</small>
                </div>
                <div style={{ background: '#f7f9fc', border: '1px solid #e8edf4', borderRadius: 8, padding: 14 }}>
                  <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>Average unique opponents</small>
                  <strong style={{ display: 'block', fontSize: 25, marginTop: 3 }}>{socialMix.length ? (socialMix.reduce((sum, item) => sum + item.uniqueOpponents, 0) / socialMix.length).toFixed(1) : '—'}</strong>
                  <small style={{ color: 'var(--muted)', fontSize: 10 }}>Different opponents per player</small>
                </div>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', minWidth: 480, borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead><tr style={{ color: 'var(--muted)', textAlign: 'left', borderBottom: '1px solid var(--line)' }}>
                    <th style={{ padding: '10px 8px', fontWeight: 550 }}>Player</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 550 }}>Unique partners</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 550 }}>Unique opponents</th>
                  </tr></thead>
                  <tbody>{socialMix.map(item => <tr key={item.player.id} style={{ borderBottom: '1px solid #edf1f5' }}>
                    <td style={{ padding: '11px 8px', fontWeight: 550 }}>{item.player.name}</td>
                    <td style={{ padding: '11px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{item.uniquePartners}</td>
                    <td style={{ padding: '11px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{item.uniqueOpponents}</td>
                  </tr>)}</tbody>
                </table>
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
            <div className="section-heading">
              <div><h2>Player participation efficiency</h2><p>Sorted by earliest check-in. Games per hour helps compare players with different session lengths.</p></div>
            </div>
            <div className="surface">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, padding: 18, borderBottom: '1px solid var(--line)' }}>
                <div><small style={{ display: 'block', color: 'var(--muted)', fontSize: 10 }}>Median games per hour</small><strong style={{ display: 'block', fontSize: 23, marginTop: 3 }}>{medianGamesPerHour === null ? '—' : medianGamesPerHour.toFixed(2)}</strong></div>
                <div><small style={{ display: 'block', color: 'var(--muted)', fontSize: 10 }}>Players with measurable time</small><strong style={{ display: 'block', fontSize: 23, marginTop: 3 }}>{participation.filter(item => item.gamesPerHour !== null).length}<small style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 400 }}> / {participation.length}</small></strong></div>
                <div><small style={{ display: 'block', color: 'var(--muted)', fontSize: 10 }}>Total recorded players</small><strong style={{ display: 'block', fontSize: 23, marginTop: 3 }}>{participation.length}</strong></div>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', minWidth: 850, borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead><tr style={{ background: '#f8fafc', color: 'var(--muted)', textAlign: 'left', borderBottom: '1px solid var(--line)' }}>
                    <th style={{ padding: '12px 14px', fontWeight: 550 }}>Player · earliest check-in first</th>
                    <th style={{ padding: '12px 10px', fontWeight: 550 }}>Check-in</th>
                    <th style={{ padding: '12px 10px', fontWeight: 550 }}>Check-out</th>
                    <th style={{ padding: '12px 10px', textAlign: 'right', fontWeight: 550 }}>Time spent</th>
                    <th style={{ padding: '12px 10px', textAlign: 'right', fontWeight: 550 }}>Games</th>
                    <th style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 550 }}>Games / hr</th>
                  </tr></thead>
                  <tbody>{participation.map(({ player, checkoutAt, elapsedMs, games, gamesPerHour }, index) => <tr key={player.id} style={{ borderBottom: '1px solid #edf1f5' }}>
                    <td style={{ padding: '12px 14px' }}>
                      <div className="player-name">
                        <span className={'avatar tone-' + (player.name.charCodeAt(0) % 4)}>{player.photo ? <img src={player.photo} alt="" /> : initials(player.name)}</span>
                        <div><strong>{index + 1}. {player.name}</strong><small>{player.status === 'checkedOut' ? 'Checked out' : player.status === 'paused' ? 'On break at session end' : player.status === 'playing' ? 'On court at session end' : 'Present at session end'}</small></div>
                      </div>
                    </td>
                    <td style={{ padding: '12px 10px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{Number.isFinite(player.joinedAt) ? formatTime(player.joinedAt) : '—'}</td>
                    <td style={{ padding: '12px 10px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{checkoutAt ? formatTime(checkoutAt) + (player.status === 'checkedOut' ? '' : ' · session end') : 'Not recorded'}</td>
                    <td style={{ padding: '12px 10px', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{elapsedMs === null ? '—' : formatDuration(elapsedMs)}</td>
                    <td style={{ padding: '12px 10px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{games}</td>
                    <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}>{gamesPerHour === null ? '—' : gamesPerHour.toFixed(2)}</td>
                  </tr>)}</tbody>
                </table>
              </div>
              <div className="panel-foot">Check-out time is only available when a player left during a recorded match. Players still waiting at session end are treated as present until the session ended. Break time cannot be separated from time present with the current records.</div>
              {!session.players.length && <div className="empty"><Users size={30} /><p>No player check-in records were saved for this session.</p></div>}
            </div>
          </section>
        </>}
      </main>
      <footer className="home-footer">Atherton Pickleball Club · Historical session data is read-only.</footer>
    </div>
  );
}
