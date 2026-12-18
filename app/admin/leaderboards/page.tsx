'use client';

import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowLeft, CalendarDays, RefreshCw, UploadCloud } from 'lucide-react';

type PendingSession = {
  sessionKey: string;
  sourceSessionId: string;
  title: string;
  completedAt: number;
  sourceVersion: string;
  seasonId: string | null;
  status: string;
  error: string | null;
};
type Season = { id: string; name: string; starts_at: number; ends_at: number | null; status: string };
type ManagementResponse = {
  pending?: PendingSession[];
  processed?: { sessionKey: string; title: string; completedAt: number; seasonId: string | null }[];
  seasons?: Season[];
  processedCount?: number;
  totalCount?: number;
  lastPublishedAt?: number | null;
  error?: string;
};

const dateTime = (timestamp: number) => new Date(timestamp).toLocaleString([], {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

export default function LeaderboardManagementPage() {
  const [pending, setPending] = useState<PendingSession[]>([]);
  const [processedSessions, setProcessedSessions] = useState<{ sessionKey: string; title: string; completedAt: number; seasonId: string | null }[]>([]);
  const [processedAssignments, setProcessedAssignments] = useState<Record<string, string>>({});
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [processedCount, setProcessedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [lastPublishedAt, setLastPublishedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [seasonName, setSeasonName] = useState('');
  const [seasonStart, setSeasonStart] = useState('');

  const load = useCallback(async () => {
    const token = sessionStorage.getItem('atr-club-token') || '';
    if (!token) throw new Error('Organizer access is missing or has expired. Return to the home page and unlock organizer access.');
    const response = await fetch('/api/admin/leaderboards', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
    });
    const data = await response.json() as ManagementResponse;
    if (!response.ok) throw new Error(data.error || 'Unable to load leaderboard management.');
    const rows = data.pending || [];
    setPending(rows);
    const processed = data.processed || [];
    setProcessedSessions(processed);
    setProcessedAssignments(Object.fromEntries(processed.map(row => [row.sessionKey, row.seasonId || ''])));
    setSeasons(data.seasons || []);
    setSelected(rows.map(row => row.sessionKey));
    setAssignments(Object.fromEntries(rows.map(row => [row.sessionKey, row.seasonId || ''])));
    setProcessedCount(data.processedCount || 0);
    setTotalCount(data.totalCount || 0);
    setLastPublishedAt(data.lastPublishedAt ?? null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try { await load(); }
      catch (cause) { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Unable to load leaderboard management.'); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [load]);

  async function post(body: Record<string, unknown>) {
    const token = sessionStorage.getItem('atr-club-token') || '';
    if (!token) throw new Error('Organizer access is missing or has expired. Unlock organizer access and try again.');
    const response = await fetch('/api/admin/leaderboards', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json() as { error?: string; processed?: number; removed?: number; entries?: number; scopes?: number; failures?: { sessionKey: string; error: string }[] };
    if (!response.ok) throw new Error(data.error || 'The leaderboard operation failed.');
    return data;
  }

  async function processSelected(rebuild = false) {
    if (processing) return;
    if (!rebuild && !selected.length) return;
    if (rebuild && !window.confirm('Rebuild every leaderboard contribution from the original session history? This replaces the stored projections.')) return;
    setProcessing(true);
    setError('');
    setNotice('');
    try {
      const result = await post({
        action: rebuild ? 'rebuild' : 'process',
        sessionKeys: selected,
        seasonAssignments: Object.fromEntries(
          Object.entries(assignments).map(([sessionKey, seasonId]) => [sessionKey, seasonId || null]),
        ),
      });
      const failures = result.failures || [];
      setNotice(`${result.processed || 0} sessions processed, ${result.removed || 0} removed contributions cleared. ${result.entries || 0} leaderboard entries published across ${result.scopes || 0} scopes.${failures.length ? ` ${failures.length} failed and remain available for retry.` : ''}`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The leaderboard operation failed.');
    } finally {
      setProcessing(false);
    }
  }

  async function assignSeason(sessionKey: string) {
    setError('');
    setNotice('');
    try {
      await post({ action: 'assignSeason', sessionKey, seasonId: processedAssignments[sessionKey] || null });
      setNotice('Season assignment updated and leaderboards republished.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the season assignment.');
    }
  }

  async function createSeason(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      const startsAt = new Date(seasonStart + 'T00:00:00').getTime();
      await post({ action: 'createSeason', name: seasonName, startsAt });
      setSeasonName('');
      setSeasonStart('');
      setNotice('Season created.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create season.');
    }
  }

  const toggle = (key: string, checked: boolean) =>
    setSelected(current => checked ? [...new Set([...current, key])] : current.filter(item => item !== key));

  return (
    <div className="home-page" style={{ '--primary': '#0b2e63', '--accent': '#e8ff4d' } as CSSProperties}>
      <header className="home-header">
        <a className="home-brand" href="/">
          <img src="/atherton-footer-crest.png" alt="Atherton Pickleball Club" />
          <span><small>THE</small><strong>Atherton</strong><em>Pickleball Club</em></span>
        </a>
        <span className="home-kicker">ADMIN · LEADERBOARDS</span>
      </header>

      <main className="home-main" style={{ width: 'min(100%, 1080px)', justifyContent: 'flex-start' }}>
        <div className="home-subhead">
          <a className="home-back" href="/"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Organizer workspace</a>
          <span className="eyebrow">CLUB STATISTICS</span>
          <h2>Leaderboard management</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.7, marginTop: 9 }}>
            Completed sessions are processed only when an organizer publishes an update. Session history remains the source of truth.
          </p>
        </div>

        {error && <div role="alert" className="demo-notice" style={{ marginBottom: 16, background: '#fff1f0', borderColor: '#f0d2ce', color: '#91443c' }}>{error}</div>}
        {notice && <div role="status" className="demo-notice" style={{ marginBottom: 16 }}>{notice}</div>}

        <section className="home-panel" style={{ marginBottom: 18 }}>
          <div className="home-panel-heading">
            <div><span className="eyebrow">PUBLISH STATUS</span><h3>Leaderboard snapshot</h3></div>
            <button type="button" className="secondary-button" disabled={loading || processing} onClick={() => void load()}><RefreshCw size={14} /> Refresh</button>
          </div>
          <div className="home-stats-grid">
            <div><strong>{processedCount}</strong><span>Processed sessions</span></div>
            <div><strong>{pending.length}</strong><span>Pending updates</span></div>
            <div><strong>{totalCount}</strong><span>Eligible sessions</span></div>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 12 }}>
            {lastPublishedAt ? 'Last published ' + dateTime(lastPublishedAt) : 'No leaderboard snapshot has been published yet.'}
          </p>
        </section>

        <section className="home-panel" style={{ marginBottom: 18 }}>
          <div className="home-panel-heading">
            <div><span className="eyebrow">INCREMENTAL UPDATE</span><h3>Pending sessions</h3></div>
            <span className="home-kicker">{selected.length} selected</span>
          </div>
          {loading ? <div className="home-empty">Loading sessions…</div> : pending.length ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
                <button type="button" className="home-back" onClick={() => setSelected(pending.map(row => row.sessionKey))}>Select all</button>
                <button type="button" className="home-back" onClick={() => setSelected([])}>Clear selection</button>
              </div>
              <div className="home-session-list">
                {pending.map(row => (
                  <div className="home-session-entry" key={row.sessionKey} style={{ alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flex: 1, minWidth: 0, padding: '12px 14px' }}>
                      <input type="checkbox" checked={selected.includes(row.sessionKey)} onChange={event => toggle(row.sessionKey, event.target.checked)} aria-label={'Select ' + row.title} />
                      <span style={{ minWidth: 0, display: 'grid', gap: 4 }}>
                        <strong>{row.title}</strong>
                        <small>{dateTime(row.completedAt)}</small>
                        <small className="session-id">{row.sessionKey}</small>
                        {row.error && <small style={{ color: '#a33' }}>{row.error}</small>}
                      </span>
                    </div>
                    <div style={{ padding: '10px 14px' }}>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11, color: 'var(--muted)' }}>
                        Season
                        <select value={assignments[row.sessionKey] || ''} onChange={event => setAssignments(current => ({ ...current, [row.sessionKey]: event.target.value }))}>
                          <option value="">All-time only</option>
                          {seasons.map(season => <option key={season.id} value={season.id}>{season.name}</option>)}
                        </select>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
              <button type="button" className="primary-button" disabled={processing || !selected.length} onClick={() => void processSelected(false)}>
                <UploadCloud size={15} /> {processing ? 'Publishing…' : 'Process selected sessions'}
              </button>
            </>
          ) : <div className="home-empty">Everything is up to date. No completed sessions are waiting to be processed.</div>}
        </section>

        <section className="home-panel" style={{ marginBottom: 18 }}>
          <div className="home-panel-heading">
            <div><span className="eyebrow">PUBLISHED DATA</span><h3>Processed sessions</h3></div>
            <span className="home-kicker">{processedSessions.length} sessions</span>
          </div>
          {processedSessions.length ? <div className="home-session-list">
            {processedSessions.map(row => (
              <div className="home-session-entry" key={row.sessionKey} style={{ alignItems: 'center' }}>
                <span style={{ padding: '12px 14px', minWidth: 0, flex: 1 }}>
                  <strong>{row.title}</strong><small>{dateTime(row.completedAt)}</small>
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px' }}>
                  <select value={processedAssignments[row.sessionKey] || ''} onChange={event => setProcessedAssignments(current => ({ ...current, [row.sessionKey]: event.target.value }))}>
                    <option value="">All-time only</option>
                    {seasons.map(season => <option key={season.id} value={season.id}>{season.name}</option>)}
                  </select>
                  <button type="button" className="secondary-button" disabled={processing || (processedAssignments[row.sessionKey] || '') === (row.seasonId || '')} onClick={() => void assignSeason(row.sessionKey)}>Save</button>
                </div>
              </div>
            ))}
          </div> : <div className="home-empty">No sessions have been published yet.</div>}
        </section>

        <section className="home-panel" style={{ marginBottom: 18 }}>
          <div className="home-panel-heading">
            <div><span className="eyebrow">SEASON SETUP</span><h3>Leaderboard seasons</h3></div>
            <CalendarDays size={18} />
          </div>
          {seasons.length ? <div className="home-session-list" style={{ marginBottom: 16 }}>
            {seasons.map(season => <div className="home-session-entry" key={season.id}>
              <span style={{ padding: '12px 14px' }}><strong>{season.name}</strong><small>{new Date(season.starts_at).toLocaleDateString()} {season.ends_at ? '– ' + new Date(season.ends_at).toLocaleDateString() : '– ongoing'}</small></span>
              <small style={{ padding: '12px 14px', textTransform: 'capitalize' }}>{season.status}</small>
            </div>)}
          </div> : <p style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 16 }}>No seasons created yet. Sessions can still contribute to all-time leaderboards.</p>}
          <form onSubmit={createSeason} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Season name
              <input required maxLength={80} value={seasonName} onChange={event => setSeasonName(event.target.value)} placeholder="e.g. 2027 Season 1" />
            </label>
            <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Start date
              <input required type="date" value={seasonStart} onChange={event => setSeasonStart(event.target.value)} />
            </label>
            <button type="submit" className="secondary-button" disabled={processing || !seasonName.trim() || !seasonStart}>Create season</button>
          </form>
        </section>

        <section className="home-panel">
          <div className="home-panel-heading">
            <div><span className="eyebrow">RECOVERY</span><h3>Full rebuild</h3></div>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.7, marginBottom: 14 }}>
            Re-read all eligible historical sessions, replace their stored contributions, and republish every all-time and seasonal leaderboard. Use this after changing leaderboard calculation logic or repairing data.
          </p>
          <button type="button" className="secondary-button" disabled={processing || loading || totalCount === 0} onClick={() => void processSelected(true)}>
            <RefreshCw size={15} /> {processing ? 'Rebuilding…' : 'Rebuild all leaderboards'}
          </button>
        </section>
      </main>
      <footer className="home-footer">Atherton Pickleball Club · Leaderboard data is published by an organizer.</footer>
    </div>
  );
}
