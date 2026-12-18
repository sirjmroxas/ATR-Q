'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowLeft, Trophy, RefreshCw, Crown } from 'lucide-react';

type ClassicRow = { rank: number; memberId: string; name: string; photo: string | null; games: number; wins: number; losses: number; winPercentage: number; netWins: number };
type WinPercentageRow = Omit<ClassicRow, 'netWins'>;
type ActivityRow = { rank: number; memberId: string; name: string; photo: string | null; sessions: number; games: number };
type DuoRow = { rank: number; memberIds: [string, string]; names: [string, string]; photos: [string | null, string | null]; games: number; wins: number; losses: number; winPercentage: number };
type BoardData = {
  classic: ClassicRow[];
  winPercentage: WinPercentageRow[];
  mostActiveBySessions: ActivityRow[];
  mostActiveByGames: ActivityRow[];
  dynamicDuos: DuoRow[];
  publishedAt: number | null;
};

type Season = { id: string; name: string; starts_at: number; ends_at: number | null; status: string };
type Board = 'classic' | 'winPercentage' | 'active' | 'duos';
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

function PlayerName({ name, photo }: { name: string; photo?: string | null }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, minWidth: 0, flex: '0 0 auto' }}><span style={{ width: 34, height: 34, flex: '0 0 34px', borderRadius: '50%', overflow: 'hidden', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#e8edf5', color: '#0b2e63', fontSize: 11, fontWeight: 800, border: '2px solid #d8deea' }}>{photo ? <img src={photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials}</span><strong style={{ whiteSpace: 'nowrap', overflowWrap: 'normal' }}>{name}</strong></span>;
} 

function Rank({ rank }: { rank: number }) {
  const colors = rank === 1 ? { background: '#fff4cf', color: '#9a6b00', border: '#e5bd4c' } : rank === 2 ? { background: '#f0f2f5', color: '#687384', border: '#c5ccd5' } : rank === 3 ? { background: '#f8e7dc', color: '#98603d', border: '#d9a27e' } : null;
  return <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4, minWidth: 34, padding: '5px 7px', borderRadius: 999, border: `1px solid ${colors?.border || 'transparent'}`, background: colors?.background || 'transparent', color: colors?.color || 'inherit', fontWeight: 800, whiteSpace: 'nowrap' }}>{rank === 1 && <Crown size={13} fill="currentColor" />}#{rank}</span>;
} 

function Empty({ title, detail }: { title: string; detail: string }) {
  return <div style={{ textAlign: 'center', padding: '38px 18px' }}><strong style={{ display: 'block', marginBottom: 7 }}>{title}</strong><span style={{ color: 'var(--muted, #64748b)', fontSize: 14 }}>{detail}</span></div>;
}

export default function LeaderboardsPage() {
  const [data, setData] = useState<BoardData | null>(null);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [seasonId, setSeasonId] = useState('');
  const [board, setBoard] = useState<Board>('classic');
  const [activitySort, setActivitySort] = useState<ActivitySort>('sessions');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async (selectedSeason: string) => {
    setLoading(true);
    setError('');
    try {
      const [response, seasonsResponse] = await Promise.all([
        fetch('/api/session?standings=leaderboards' + (selectedSeason ? '&season=' + encodeURIComponent(selectedSeason) : ''), { cache: 'no-store' }),
        fetch('/api/session?standings=leaderboards&seasons=1', { cache: 'no-store' }),
      ]);
      const [result, seasonResult] = await Promise.all([response.json(), seasonsResponse.json()]);
      if (!response.ok) throw new Error(result.error || 'Unable to load leaderboards.');
      if (!seasonsResponse.ok) throw new Error(seasonResult.error || 'Unable to load seasons.');
      setData(result.leaderboards as BoardData);
      setSeasons(seasonResult.seasons || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load leaderboards.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(seasonId); }, [load, seasonId]);

  const activity = activitySort === 'sessions' ? data?.mostActiveBySessions ?? [] : data?.mostActiveByGames ?? [];
  const heading = board === 'classic' ? 'Classic · Net Wins' : board === 'winPercentage' ? 'Win%' : board === 'active' ? 'Most Active' : 'Dynamic Duos';
  const visibleRows = <T,>(rows: T[]) => expanded ? rows : rows.slice(0, 10);
  const toggleBoard = (next: Board) => { setBoard(next); setExpanded(false); };
  const toggleActivitySort = (next: ActivitySort) => { setActivitySort(next); setExpanded(false); };
  const description = board === 'classic'
    ? 'Net wins = wins minus losses. Players need at least 10 completed games and a positive net-win total to qualify.'
    : board === 'winPercentage'
      ? 'Ranked by win percentage, with games played as the tie-breaker. Minimum 10 completed games.'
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
          <a className="home-back" href="/for-members"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Back to members</a>
          <span className="eyebrow">FOR MEMBERS</span>
          <h2><Trophy size={30} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 10 }} />Leaderboards</h2>
          <p style={{ color: 'var(--muted, #64748b)', marginTop: 8 }}>{seasonId ? 'Season rankings · Completed sessions only' : 'All-time club rankings · Completed sessions only'}</p>
          {data?.publishedAt && <p style={{ color: 'var(--muted, #64748b)', marginTop: 4, fontSize: 12 }}>Last published {new Date(data.publishedAt).toLocaleString()}</p>}
        </div>

        <section className="surface" style={{ maxWidth: 900, padding: 'clamp(18px, 4vw, 30px)' }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13, fontWeight: 700 }}>
              Ranking period
              <select value={seasonId} onChange={event => setSeasonId(event.target.value)} style={{ border: '1px solid var(--border, #d8deea)', borderRadius: 9, padding: '9px 12px', background: 'white', color: 'var(--text, #263449)' }}>
                <option value="">All-time</option>
                {seasons.map(season => <option key={season.id} value={season.id}>{season.name}</option>)}
              </select>
            </label>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 22 }}>
            <button type="button" style={buttonStyle(board === 'classic')} aria-pressed={board === 'classic'} onClick={() => toggleBoard('classic')}>Classic</button>
            <button type="button" style={buttonStyle(board === 'winPercentage')} aria-pressed={board === 'winPercentage'} onClick={() => toggleBoard('winPercentage')}>Win%</button>
            <button type="button" style={buttonStyle(board === 'active')} aria-pressed={board === 'active'} onClick={() => toggleBoard('active')}>Most Active</button>
            <button type="button" style={buttonStyle(board === 'duos')} aria-pressed={board === 'duos'} onClick={() => toggleBoard('duos')}>Dynamic Duos</button>
            <span style={{ flex: 1 }} />
            <button type="button" onClick={() => void load(seasonId)} disabled={loading} aria-label="Refresh leaderboards" style={{ ...buttonStyle(false), display: 'inline-flex', alignItems: 'center', gap: 7 }}>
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
            !data.publishedAt ? <Empty title="Leaderboards have not been published yet" detail="An organizer needs to run the initial historical rebuild from Leaderboard Management." /> :
            board === 'classic' ? (
              data.classic.length ? <div style={{ overflowX: 'auto' }}>
                <table style={tableStyle}>
                  <thead><tr>{['Rank', 'Player', 'Net Wins', 'W', 'L', 'Games'].map((label, i) => <th key={label} style={{ ...cellStyle, ...(i > 1 ? { textAlign: 'right' } : {}), color: 'var(--muted, #64748b)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</th>)}</tr></thead>
                  <tbody>{visibleRows(data.classic).map(row => <tr key={row.memberId}>
                    <td style={cellStyle}><Rank rank={row.rank} /></td><td style={cellStyle}><PlayerName name={row.name} photo={row.photo} /></td>
                    <td style={numberStyle}>{row.netWins > 0 ? `+${row.netWins}` : row.netWins}</td><td style={numberStyle}>{row.wins}</td><td style={numberStyle}>{row.losses}</td><td style={numberStyle}>{row.games}</td>
                  </tr>)}</tbody>
                </table>
              </div> : <Empty title="No qualified players yet" detail="A player needs at least 10 completed games and more wins than losses to appear here." />
            ) : board === 'winPercentage' ? (
              data.winPercentage.length ? <div style={{ overflowX: 'auto' }}>
                <table style={tableStyle}>
                  <thead><tr>{['Rank', 'Player', 'Win %', 'W', 'L', 'Games'].map((label, i) => <th key={label} style={{ ...cellStyle, ...(i > 1 ? { textAlign: 'right' } : {}), color: 'var(--muted, #64748b)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</th>)}</tr></thead>
                  <tbody>{visibleRows(data.winPercentage).map(row => <tr key={row.memberId}>
                    <td style={cellStyle}><Rank rank={row.rank} /></td><td style={cellStyle}><PlayerName name={row.name} photo={row.photo} /></td>
                    <td style={numberStyle}>{(row.winPercentage * 100).toFixed(1)}%</td><td style={numberStyle}>{row.wins}</td><td style={numberStyle}>{row.losses}</td><td style={numberStyle}>{row.games}</td>
                  </tr>)}</tbody>
                </table>
              </div> : <Empty title="No qualified players yet" detail="A player needs at least 10 completed games with a recorded result to appear here." />
            ) : board === 'active' ? (
              <>
                <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                  <button type="button" style={buttonStyle(activitySort === 'sessions')} aria-pressed={activitySort === 'sessions'} onClick={() => toggleActivitySort('sessions')}>Sessions attended</button>
                  <button type="button" style={buttonStyle(activitySort === 'games')} aria-pressed={activitySort === 'games'} onClick={() => toggleActivitySort('games')}>Games played</button>
                </div>
                {activity.length ? <div style={{ overflowX: 'auto' }}>
                  <table style={tableStyle}>
                    <thead><tr><th style={cellStyle}>Rank</th><th style={cellStyle}>Player</th><th style={numberStyle}>{activitySort === 'sessions' ? 'Sessions' : 'Games'}</th><th style={numberStyle}>{activitySort === 'sessions' ? 'Games' : 'Sessions'}</th></tr></thead>
                    <tbody>{visibleRows(activity).map(row => <tr key={row.memberId}><td style={cellStyle}><Rank rank={row.rank} /></td><td style={cellStyle}><PlayerName name={row.name} photo={row.photo} /></td><td style={numberStyle}>{activitySort === 'sessions' ? row.sessions : row.games}</td><td style={numberStyle}>{activitySort === 'sessions' ? row.games : row.sessions}</td></tr>)}</tbody>
                  </table>
                </div> : <Empty title="No activity recorded yet" detail="Completed sessions will appear here." />}
              </>
            ) : (
              data.dynamicDuos.length ? <div style={{ overflowX: 'auto' }}>
                <table style={tableStyle}>
                  <thead><tr>{['Rank', 'Pair', 'Win %', 'W', 'L', 'Games'].map((label, i) => <th key={label} style={{ ...cellStyle, ...(i > 1 ? { textAlign: 'right' } : {}), color: 'var(--muted, #64748b)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</th>)}</tr></thead>
                  <tbody>{visibleRows(data.dynamicDuos).map(row => <tr key={row.memberIds.join(':')}>
                    <td style={cellStyle}><Rank rank={row.rank} /></td><td style={cellStyle}><div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 190, width: 'max-content' }}><PlayerName name={row.names[0]} photo={row.photos?.[0]} /><span style={{ color: 'var(--muted)', flex: '0 0 auto' }}>+</span><PlayerName name={row.names[1]} photo={row.photos?.[1]} /></div></td>
                    <td style={numberStyle}>{(row.winPercentage * 100).toFixed(1)}%</td><td style={numberStyle}>{row.wins}</td><td style={numberStyle}>{row.losses}</td><td style={numberStyle}>{row.games}</td>
                  </tr>)}</tbody>
                </table>
              </div> : <Empty title="No qualified pairs yet" detail="A pair needs at least 5 games together with a recorded result to appear here." />
            )}

          {((board === 'classic' ? data?.classic.length : board === 'winPercentage' ? data?.winPercentage.length : board === 'active' ? activity.length : data?.dynamicDuos.length) ?? 0) > 10 && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 16 }}>
              <button type="button" style={buttonStyle(false)} onClick={() => setExpanded(value => !value)}>
                {expanded ? 'Show less' : `Show all ${board === 'duos' ? data?.dynamicDuos.length + ' pairs' : (board === 'classic' ? data?.classic.length : board === 'winPercentage' ? data?.winPercentage.length : activity.length) + ' players'}`}
              </button>
            </div>
          )}
        </section>
      </main>
      <footer className="home-footer">Built with ❤️ by The Atherton Pickleball Club.</footer>
    </div>
  );
}
