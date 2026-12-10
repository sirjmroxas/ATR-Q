'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, Sparkles } from 'lucide-react';

type TriviaFact = { id: string; title: string; detail: string };
type PreviewResponse = { trivia?: TriviaFact[]; updatedAt?: number | null; unavailable?: boolean; error?: string };

const dateTime = (timestamp: number) => new Date(timestamp).toLocaleString([], {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

export default function TriviaPreviewPage() {
  const [trivia, setTrivia] = useState<TriviaFact[]>([]);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);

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
        const response = await fetch('/api/admin/trivia-preview', {
          headers: { Authorization: 'Bearer ' + token },
          cache: 'no-store',
        });
        const data = await response.json() as PreviewResponse;
        if (!response.ok) throw new Error(data.error || 'Unable to load trivia preview.');
        if (!cancelled) {
          setTrivia(data.trivia || []);
          setUpdatedAt(data.updatedAt ?? null);
          setUnavailable(!!data.unavailable);
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Unable to load trivia preview.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="home-page" style={{ '--primary': '#0b2e63', '--accent': '#e8ff4d' } as CSSProperties}>
      <header className="home-header">
        <a className="home-brand" href="/">
          <img src="/atherton-footer-crest.png" alt="Atherton Pickleball Club" />
          <span><small>THE</small><strong>Atherton</strong><em>Pickleball Club</em></span>
        </a>
        <span className="home-kicker">ADMIN · COURTSIDE TRIVIA</span>
      </header>

      <main className="home-main" style={{ width: 'min(100%, 900px)', justifyContent: 'flex-start' }}>
        <div className="home-subhead">
          <a className="home-back" href="/"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Organizer workspace</a>
          <span className="eyebrow">CURRENT TRIVIA ROTATION</span>
          <h2><Sparkles size={30} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 10 }} />Courtside Trivia</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.7, marginTop: 9 }}>
            These are the all-time trivia cards currently saved for the player board. Opening this preview does not refresh the pool or reroll the random award.
          </p>
          {updatedAt && <p style={{ color: 'var(--muted)', fontSize: 11, marginTop: 7 }}>Last generated {dateTime(updatedAt)}</p>}
        </div>

        {loading ? <div className="home-empty">Loading trivia…</div> : error ? (
          <div role="alert" className="demo-notice" style={{ background: '#fff1f0', borderColor: '#f0d2ce', color: '#91443c' }}>
            <p>{error}</p><a className="home-back" href="/">Return to organizer workspace</a>
          </div>
        ) : unavailable ? (
          <div className="home-empty">The trivia snapshot is not available yet. The trivia storage migration may not have been applied.</div>
        ) : trivia.length ? (
          <div style={{ display: 'grid', gap: 12 }}>
            {trivia.map((item, index) => (
              <article key={item.id} className="surface" style={{ padding: '20px 22px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                  <span style={{ color: 'var(--muted)', fontSize: 11, fontWeight: 800, letterSpacing: '.08em' }}>{String(index + 1).padStart(2, '0')}</span>
                  <h3 style={{ margin: 0, color: 'var(--primary)', fontSize: 18 }}>{item.title}</h3>
                </div>
                <p style={{ margin: 0, color: 'var(--text, #263449)', fontSize: 14, lineHeight: 1.65 }}>{item.detail}</p>
              </article>
            ))}
          </div>
        ) : (
          <div className="home-empty">No trivia has been generated yet. Open the member Leaderboards once to generate the current trivia pool.</div>
        )}
      </main>
      <footer className="home-footer">Atherton Pickleball Club · Read-only trivia preview.</footer>
    </div>
  );
}
