import { env } from 'cloudflare:workers';

export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

const digest = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(byte => byte.toString(16).padStart(2, '0')).join('');

export async function GET(request: Request) {
  try {
    if (!env.DB) return json({ error: 'Trivia preview is temporarily unavailable.' }, 503);

    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
    if (!token) return json({ error: 'Organizer access is required.' }, 401);

    const auth = await env.DB.prepare(
      'SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?'
    ).bind(await digest(token), Date.now()).first();
    if (!auth) return json({ error: 'Organizer access has expired. Unlock organizer access and try again.' }, 401);

    try {
      const snapshot = await env.DB.prepare(
        "SELECT payload,updated_at FROM trivia_snapshots WHERE id='club'"
      ).first<{ payload: string; updated_at: number }>();
      if (!snapshot) return json({ trivia: [], updatedAt: null });
      const trivia = JSON.parse(snapshot.payload);
      return json({
        trivia: Array.isArray(trivia) ? trivia : [],
        updatedAt: snapshot.updated_at,
      });
    } catch {
      return json({ trivia: [], updatedAt: null, unavailable: true });
    }
  } catch {
    return json({ error: 'Unable to load the trivia preview.' }, 503);
  }
}
