import Link from 'next/link';
import type { CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, Trophy, UserRound } from 'lucide-react';

export default function ForMembersPage() {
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
          <Link prefetch={false} className="home-back" href="/"><ArrowLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Back home</Link>
          <span className="eyebrow">FOR MEMBERS</span>
          <h2>Welcome to the club.</h2>
        </div>
        <div className="home-choices" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))' }}>
          <Link prefetch={false} className="home-choice" href="/register" style={{ textDecoration: 'none' }}>
            <span className="home-choice-icon"><UserRound /></span>
            <strong>Member Profile</strong>
            <small>Register, update your details, and manage your member profile.</small>
            <span className="home-choice-arrow"><ArrowRight /></span>
          </Link>
          <Link prefetch={false} className="home-choice" href="/leaderboards" style={{ textDecoration: 'none' }}>
            <span className="home-choice-icon"><Trophy /></span>
            <strong>Leaderboards</strong>
            <small>See how club players are doing across the leaderboards.</small>
            <span className="home-choice-arrow"><ArrowRight /></span>
          </Link>
        </div>
      </main>
      <footer className="home-footer">Built with ❤️ by The Atherton Pickleball Club.</footer>
    </div>
  );
}
