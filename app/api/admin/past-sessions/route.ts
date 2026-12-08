import { env } from 'cloudflare:workers';
import type { Session } from '../../../../lib/engine';

export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

const digest = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(byte => byte.toString(16).padStart(2, '0')).join('');

type Row = { id: string; payload: string; created_at: number };

export async function GET(request: Request) {
  try {
    if (!env.DB) return json({ error: 'Past sessions are temporarily unavailable.' }, 503);

    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
    if (!token) return json({ error: 'Organizer access is required.' }, 401);

    const auth = await env.DB.prepare(
      'SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?'
    ).bind(await digest(token), Date.now()).first();
    if (!auth) return json({ error: 'Organizer access has expired. Unlock organizer access and try again.' }, 401);

    const rows = await env.DB.prepare(
      'SELECT id,payload,created_at FROM sessions WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 200'
    ).all<Row>();

    const sessions = rows.results.flatMap(row => {
      try {
        const session = JSON.parse(row.payload) as Session;
        if (!session.endedAt) return [];
        return [{
          id: row.id,
          title: session.title || 'Open play session',
          club: session.club || 'Atherton Pickleball Club',
          createdAt: session.createdAt || row.created_at,
          endedAt: session.endedAt,
          matchCount: session.history?.length || 0,
          playerCount: session.players?.length || 0,
        }];
      } catch {
        return [];
      }
    });

    return json({ sessions });
  } catch {
    return json({ error: 'Unable to load past sessions.' }, 503);
  }
}

export async function POST(request: Request) {
  try {
    if (!env.DB) return json({ error: 'Past sessions are temporarily unavailable.' }, 503);
    if (new URL(request.url).origin !== new URL(request.headers.get('origin') || request.url).origin) {
      return json({ error: 'Request origin is not allowed.' }, 403);
    }

    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
    if (!token) return json({ error: 'Organizer access is required.' }, 401);
    const auth = await env.DB.prepare(
      'SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?'
    ).bind(await digest(token), Date.now()).first();
    if (!auth) return json({ error: 'Organizer access has expired. Unlock organizer access and try again.' }, 401);

    const raw = await request.text();
    if (raw.length > 5000) return json({ error: 'Request is too large.' }, 413);
    const body = JSON.parse(raw) as { sessionId?: string };
    const sessionId = String(body.sessionId || '');
    if (!/^[a-f0-9-]{36}$/i.test(sessionId)) return json({ error: 'Choose a valid session.' }, 400);

    const result = await env.DB.prepare(
      "UPDATE sessions SET deleted_at=? WHERE id=? AND deleted_at IS NULL AND json_extract(payload,'$.endedAt') IS NOT NULL"
    ).bind(Date.now(), sessionId).run();
    if (!result.meta.changes) {
      const existing = await env.DB.prepare('SELECT id,deleted_at FROM sessions WHERE id=?').bind(sessionId)
        .first<{ id: string; deleted_at: number | null }>();
      if (!existing) return json({ error: 'Session not found.' }, 404);
      if (existing.deleted_at !== null) return json({ error: 'This session has already been deleted.' }, 409);
      return json({ error: 'Only ended sessions can be deleted.' }, 409);
    }
    try { await env.DB.prepare("DELETE FROM trivia_snapshots WHERE id='club'").run(); } catch { /* Trivia cache is optional and will be rebuilt on the next leaderboard load. */ }
    return json({ ok: true, sessionId });
  } catch {
    return json({ error: 'Unable to delete this session.' }, 503);
  }
}
