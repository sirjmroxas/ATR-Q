import Link from 'next/link';
import type { CSSProperties } from 'react';
import { ArrowLeft, Trophy } from 'lucide-react';

export default function LeaderboardsPage() {
  return (
    <div className="home-page" style={{ '--primary': '#0b2e63', '--accent': '#e8ff4d' } as CSSProperties}>
      <header className="home-header">
        <Link className="home-brand" href="/">
          <img src="/atherton-footer-crest.png" alt="Atherton Pickleball Club" />
          <span><small>THE</small><strong>Atherton</strong><em>Pickleball Club</em></span>
        </Link>
        <span className="home-kicker">MEMBER AREA</span>
      </header>
      <main className="home-main">
        <div className="home-subhead">
          <Link className="home-back" href="/for-members"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Back to members</Link>
          <span className="eyebrow">FOR MEMBERS</span>
          <h2><Trophy size={30} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 10 }} />Leaderboards</h2>
        </div>
        <section className="surface" style={{ maxWidth: 680, padding: 28 }}>
          <h3>Coming soon</h3>
          <p>The club leaderboards are being set up. Check back soon.</p>
        </section>
      </main>
      <footer className="home-footer">Built with ❤️ by The Atherton Pickleball Club.</footer>
    </div>
  );
}
