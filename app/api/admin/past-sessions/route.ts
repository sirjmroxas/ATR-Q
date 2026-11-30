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
      'SELECT id,payload,created_at FROM sessions ORDER BY created_at DESC LIMIT 200'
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
