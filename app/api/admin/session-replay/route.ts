import { env } from 'cloudflare:workers';
import type { Session } from '../../../../lib/engine';

export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) =>
  Response.json(JSON.parse(JSON.stringify(data, (key, value) => key === 'checkInKey' ? undefined : value)), {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });

const digest = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(byte => byte.toString(16).padStart(2, '0')).join('');

type Row = { id: string; payload: string };

export async function GET(request: Request) {
  try {
    if (!env.DB) return json({ error: 'Past sessions are temporarily unavailable.' }, 503);

    const url = new URL(request.url);
    const id = url.searchParams.get('id') || '';
    if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: 'Enter a valid session ID.' }, 400);

    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
    if (!token) return json({ error: 'Organizer access is required.' }, 401);

    const auth = await env.DB.prepare(
      'SELECT hash FROM admin_tokens WHERE hash=? AND (session_id=? OR session_id IS NULL) AND expires_at>?'
    ).bind(await digest(token), id, Date.now()).first();
    if (!auth) return json({ error: 'Organizer access has expired. Unlock organizer access and try again.' }, 401);

    const row = await env.DB.prepare('SELECT id,payload FROM sessions WHERE id=? AND deleted_at IS NULL').bind(id).first<Row>();
    if (!row) return json({ error: 'This session could not be found.' }, 404);

    const session = JSON.parse(row.payload) as Session;
    return json({ session });
  } catch {
    return json({ error: 'Unable to load this past session.' }, 503);
  }
}
