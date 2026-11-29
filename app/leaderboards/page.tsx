'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowLeft, Trophy, RefreshCw } from 'lucide-react';

type ClassicRow = { rank: number; memberId: string; name: string; games: number; wins: number; losses: number; winPercentage: number };
type ActivityRow = { rank: number; memberId: string; name: string; sessions: number; games: number };
type DuoRow = { rank: number; memberIds: [string, string]; names: [string, string]; games: number; wins: number; losses: number; winPercentage: number };
type BoardData = {
  classic: ClassicRow[];
  mostActiveBySessions: ActivityRow[];
  mostActiveByGames: ActivityRow[];
  dynamicDuos: DuoRow[];
};

type Board = 'classic' | 'active' | 'duos';
type ActivitySort = 'sessions' | 'games';

const buttonStyle = (active: boolean): CSSProperties => ({
  border: active ? '1px solid var(--primary)' : '1px solid var(--border, #d8deea)',
  background: active ? 'var(--primary)' : 'white',
  color: active ? 'white' : 'var(--text, #263449)',
  borderRadius: 999,
  padding: '9px 15px',
  fontWeight: 700,
  cursor: 'pointer',
  fontSize: 13,
});

const tableStyle: CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 14 };
const cellStyle: CSSProperties = { padding: '12px 10px', borderBottom: '1px solid var(--border, #e5e9f0)', textAlign: 'left' };
const numberStyle: CSSProperties = { ...cellStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

function Empty({ title, detail }: { title: string; detail: string }) {
  return <div style={{ textAlign: 'center', padding: '38px 18px' }}><strong style={{ display: 'block', marginBottom: 7 }}>{title}</strong><span style={{ color: 'var(--muted, #64748b)', fontSize: 14 }}>{detail}</span></div>;
}

export default function LeaderboardsPage() {
  const [data, setData] = useState<BoardData | null>(null);
  const [board, setBoard] = useState<Board>('classic');
  const [activitySort, setActivitySort] = useState<ActivitySort>('sessions');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/session?standings=leaderboards', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load leaderboards.');
      setData(result.leaderboards as BoardData);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load leaderboards.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  const activity = activitySort === 'sessions' ? data?.mostActiveBySessions ?? [] : data?.mostActiveByGames ?? [];
  const heading = board === 'classic' ? 'Classic' : board === 'active' ? 'Most Active' : 'Dynamic Duos';
  const description = board === 'classic'
    ? 'Ranked by win percentage, with games played as the tie-breaker. Minimum 5 completed games.'
    : board === 'active'
      ? 'A count of completed sessions attended or completed games played.'
      : 'Ranked by win percentage, with games together as the tie-breaker. Minimum 5 games together.';

  return (
    <div className="home-page" style={{ '--primary': '#0b2e63', '--accent': '#e8ff4d' } as CSSProperties}>
      <header className="home-header">
        <Link prefetch={false} className="home-brand" href="/">
          <img src="/atherton-footer-crest.png" alt="Atherton Pickleball Club" />
          <span><small>THE</small><strong>Atherton</strong><em>Pickleball Club</em></span>
        </Link>
        <span className="home-kicker">MEMBER AREA</span>
      </header>
      <main className="home-main">
        <div className="home-subhead">
          <Link prefetch={false} className="home-back" href="/for-members"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Back to members</Link>
          <span className="eyebrow">FOR MEMBERS</span>
          <h2><Trophy size={30} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 10 }} />Leaderboards</h2>
          <p style={{ color: 'var(--muted, #64748b)', marginTop: 8 }}>All-time club rankings · Completed sessions only</p>
        </div>

        <section className="surface" style={{ maxWidth: 900, padding: 'clamp(18px, 4vw, 30px)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 22 }}>
            <button type="button" style={buttonStyle(board === 'classic')} aria-pressed={board === 'classic'} onClick={() => setBoard('classic')}>Classic</button>
            <button type="button" style={buttonStyle(board === 'active')} aria-pressed={board === 'active'} onClick={() => setBoard('active')}>Most Active</button>
            <button type="button" style={buttonStyle(board === 'duos')} aria-pressed={board === 'duos'} onClick={() => setBoard('duos')}>Dynamic Duos</button>
            <span style={{ flex: 1 }} />
            <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh leaderboards" style={{ ...buttonStyle(false), display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>

          <div style={{ marginBottom: 18 }}>
            <h3 style={{ margin: 0, fontSize: 21 }}>{heading}</h3>
            <p style={{ color: 'var(--muted, #64748b)', fontSize: 13, margin: '6px 0 0' }}>{description}</p>
          </div>

          {loading ? <Empty title="Loading leaderboards…" detail="Gathering completed club sessions." /> :
            error ? <div role="alert" style={{ padding: 20, color: '#a12626' }}>{error}</div> :
            !data ? <Empty title="No leaderboard data" detail="Try refreshing the page." /> :
            board === 'classic' ? (
              data.classic.length ? <div style={{ overflowX: 'auto' }}>
                <table style={tableStyle}>
                  <thead><tr>{['Rank', 'Player', 'Win %', 'W', 'L', 'Games'].map((label, i) => <th key={label} style={{ ...cellStyle, ...(i > 1 ? { textAlign: 'right' } : {}), color: 'var(--muted, #64748b)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</th>)}</tr></thead>
                  <tbody>{data.classic.map(row => <tr key={row.memberId}>
                    <td style={cellStyle}><strong>#{row.rank}</strong></td><td style={cellStyle}><strong>{row.name}</strong></td>
                    <td style={numberStyle}>{(row.winPercentage * 100).toFixed(1)}%</td><td style={numberStyle}>{row.wins}</td><td style={numberStyle}>{row.losses}</td><td style={numberStyle}>{row.games}</td>
                  </tr>)}</tbody>
                </table>
              </div> : <Empty title="No qualified players yet" detail="A player needs at least 5 completed games with a recorded result to appear here." />
            ) : board === 'active' ? (
              <>
                <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                  <button type="button" style={buttonStyle(activitySort === 'sessions')} aria-pressed={activitySort === 'sessions'} onClick={() => setActivitySort('sessions')}>Sessions attended</button>
                  <button type="button" style={buttonStyle(activitySort === 'games')} aria-pressed={activitySort === 'games'} onClick={() => setActivitySort('games')}>Games played</button>
                </div>
                {activity.length ? <div style={{ overflowX: 'auto' }}>
                  <table style={tableStyle}>
                    <thead><tr><th style={cellStyle}>Rank</th><th style={cellStyle}>Player</th><th style={numberStyle}>{activitySort === 'sessions' ? 'Sessions' : 'Games'}</th><th style={numberStyle}>{activitySort === 'sessions' ? 'Games' : 'Sessions'}</th></tr></thead>
                    <tbody>{activity.map(row => <tr key={row.memberId}><td style={cellStyle}><strong>#{row.rank}</strong></td><td style={cellStyle}><strong>{row.name}</strong></td><td style={numberStyle}>{activitySort === 'sessions' ? row.sessions : row.games}</td><td style={numberStyle}>{activitySort === 'sessions' ? row.games : row.sessions}</td></tr>)}</tbody>
                  </table>
                </div> : <Empty title="No activity recorded yet" detail="Completed sessions will appear here." />}
              </>
            ) : (
              data.dynamicDuos.length ? <div style={{ overflowX: 'auto' }}>
                <table style={tableStyle}>
                  <thead><tr>{['Rank', 'Pair', 'Win %', 'W', 'L', 'Games'].map((label, i) => <th key={label} style={{ ...cellStyle, ...(i > 1 ? { textAlign: 'right' } : {}), color: 'var(--muted, #64748b)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</th>)}</tr></thead>
                  <tbody>{data.dynamicDuos.map(row => <tr key={row.memberIds.join(':')}>
                    <td style={cellStyle}><strong>#{row.rank}</strong></td><td style={cellStyle}><strong>{row.names[0]} + {row.names[1]}</strong></td>
                    <td style={numberStyle}>{(row.winPercentage * 100).toFixed(1)}%</td><td style={numberStyle}>{row.wins}</td><td style={numberStyle}>{row.losses}</td><td style={numberStyle}>{row.games}</td>
                  </tr>)}</tbody>
                </table>
              </div> : <Empty title="No qualified pairs yet" detail="A pair needs at least 5 games together with a recorded result to appear here." />
            )}
        </section>
      </main>
      <footer className="home-footer">Built with ❤️ by The Atherton Pickleball Club.</footer>
    </div>
  );
}
