import { env } from 'cloudflare:workers';

export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

const digest = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

const makePin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');

async function allowAttempt(key: string, limit: number) {
  const now = Date.now();
  await env.DB!.prepare(
    'INSERT INTO login_attempts (id,count,reset_at) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN reset_at<? THEN 1 ELSE count+1 END,reset_at=CASE WHEN reset_at<? THEN ? ELSE reset_at END'
  ).bind(key, now + 900000, now, now, now + 900000).run();
  const result = await env.DB!.prepare('SELECT count FROM login_attempts WHERE id=?').bind(key).first<{ count: number }>();
  return (result?.count || 0) <= limit;
}

async function isAdmin(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '') || '';
  return !!token && !!await env.DB?.prepare(
    'SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?'
  ).bind(await digest(token), Date.now()).first();
}

type M = {
  id: string;
  name: string;
  display_name: string | null;
  photo: string | null;
  show_on_checkin: number;
  pin: string;
  created_at: number;
};

const view = (member: M) => ({
  id: member.id,
  name: member.name,
  displayName: member.display_name || '',
  photo: member.photo,
  showOnCheckin: !!member.show_on_checkin,
  createdAt: member.created_at,
  pin: member.pin,
});

function normalizeName(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

function nameSimilarity(a: string, b: string) {
  const left = normalizeName(a);
  const right = normalizeName(b);
  if (!left || !right) return 0;
  if (left === right) return 1;

  const sortedLeft = left.split(' ').sort().join(' ');
  const sortedRight = right.split(' ').sort().join(' ');
  if (sortedLeft === sortedRight) return 1;

  const distance = editDistance(left, right);
  return 1 - distance / Math.max(left.length, right.length);
}

export async function GET(req: Request) {
  try {
    if (!env.DB) return json({ error: 'Roster unavailable.' }, 503);
    if (!await isAdmin(req)) return json({ error: 'Organizer access required.' }, 401);
    const url = new URL(req.url);
    const memberId = url.searchParams.get('id');
    if (memberId) {
      const member = await env.DB.prepare('SELECT * FROM members WHERE id=?').bind(memberId).first<M>();
      if (!member) return json({ error: 'Member not found.' }, 404);
      return json({ member: view(member) });
    }

    if (url.searchParams.get('checkin') === '1') {
      const result = await env.DB.prepare(
        'SELECT * FROM members WHERE show_on_checkin=1 ORDER BY name COLLATE NOCASE'
      ).all<M>();
      return json({ members: result.results.map(view) });
    }

    // The roster only displays names. Keep large base64 headshots out of this response.
    const result = await env.DB.prepare(
      'SELECT id,name,display_name,show_on_checkin,created_at FROM members ORDER BY name COLLATE NOCASE'
    ).all<Pick<M, 'id' | 'name' | 'display_name' | 'show_on_checkin' | 'created_at'>>();
    return json({
      members: result.results.map(member => ({
        id: member.id,
        name: member.name,
        displayName: member.display_name || '',
        showOnCheckin: !!member.show_on_checkin,
        createdAt: member.created_at,
      })),
    });
  } catch {
    return json({ error: 'Unable to load members.' }, 503);
  }
}

export async function POST(req: Request) {
  try {
    if (!env.DB) return json({ error: 'Roster unavailable.' }, 503);
    const body = await req.json() as Record<string, unknown>;
    const db = env.DB;
    const ip = req.headers.get('cf-connecting-ip') || 'local';

    if (body.type === 'check-name') {
      const name = String(body.name || '').trim();
      if (!name || name.length > 80) return json({ matches: [] });
      if (!await allowAttempt('member-name-check:' + await digest(ip), 90)) {
        return json({ error: 'Name lookup limit reached. You can still register.' }, 429);
      }

      const normalized = normalizeName(name);
      if (normalized.length < 3) return json({ matches: [] });

      const result = await db.prepare('SELECT name FROM members ORDER BY name COLLATE NOCASE').all<{ name: string }>();
      const matches = result.results
        .map(member => ({ name: member.name, score: nameSimilarity(name, member.name) }))
        .filter(match => {
          const length = Math.max(normalized.length, normalizeName(match.name).length);
          return match.score === 1 || (length >= 5 && match.score >= 0.82);
        })
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
        .slice(0, 5)
        .map(match => match.name);

      return json({ matches });
    }

    if (body.type === 'register' || body.type === 'create') {
      if (body.type === 'register' && !await allowAttempt('member-register:' + await digest(ip), 5)) {
        return json({ error: 'Too many registrations. Try again in 15 minutes.' }, 429);
      }
      if (body.type === 'create' && !await isAdmin(req)) return json({ error: 'Organizer access required.' }, 401);

      const name = String(body.name || '').trim();
      const display = String(body.displayName || '').trim();
      const photo = String(body.photo || '');
      if (!name || name.length > 80 || display.length > 40 || photo.length > 400000 ||
          (photo && !/^data:image\/(png|jpeg|webp);base64,/.test(photo))) {
        return json({ error: 'Check the name, display name, and photo.' }, 400);
      }

      const id = crypto.randomUUID();
      const pin = makePin();
      const show = body.type === 'create' && body.showOnCheckin === false ? 0 : 1;
      await db.prepare(
        'INSERT INTO members (id,name,display_name,photo,show_on_checkin,pin,created_at) VALUES (?,?,?,?,?,?,?)'
      ).bind(id, name, display || null, photo || null, show, pin, Date.now()).run();

      return json({ member: { id, name, displayName: display, photo, showOnCheckin: !!show }, pin });
    }

    if (body.type === 'profile') {
      const id = String(body.id || '');
      const pin = String(body.pin || '');
      const attemptKey = 'member-profile:' + await digest(id + ':' + ip);
      if (!await allowAttempt(attemptKey, 8)) {
        return json({ error: 'Too many PIN attempts. Try again in 15 minutes.' }, 429);
      }
      if (!/^\d{6}$/.test(pin)) return json({ error: 'Enter your six-digit PIN.' }, 400);

      const member = await db.prepare('SELECT * FROM members WHERE id=? AND pin=?').bind(id, pin).first<M>();
      if (!member) return json({ error: 'Member link or PIN is incorrect.' }, 401);
      await db.prepare('DELETE FROM login_attempts WHERE id=?').bind(attemptKey).run();

      if (body.update === true) {
        const display = String(body.displayName || '').trim();
        const photo = String(body.photo || '');
        if (display.length > 40 || photo.length > 400000 ||
            (photo && !/^data:image\/(png|jpeg|webp);base64,/.test(photo))) {
          return json({ error: 'Check the display name and photo.' }, 400);
        }
        await db.prepare('UPDATE members SET display_name=?,photo=? WHERE id=?')
          .bind(display || null, photo || null, id).run();
        member.display_name = display || null;
        member.photo = photo || null;
      }
      return json({ member: view(member) });
    }

    if (body.type === 'update') {
      if (!await isAdmin(req)) return json({ error: 'Organizer access required.' }, 401);
      const id = String(body.id || '');
      const current = await db.prepare('SELECT * FROM members WHERE id=?').bind(id).first<M>();
      if (!current) return json({ error: 'Member not found.' }, 404);

      const name = body.name === undefined ? current.name : String(body.name).trim();
      const display = body.displayName === undefined ? (current.display_name || '') : String(body.displayName).trim();
      const photo = body.photo === undefined ? (current.photo || '') : String(body.photo || '');
      if (!name || name.length > 80 || display.length > 40 || photo.length > 400000) {
        return json({ error: 'Check member details.' }, 400);
      }

      const show = body.showOnCheckin === undefined ? current.show_on_checkin : body.showOnCheckin === false ? 0 : 1;
      await db.prepare('UPDATE members SET name=?,display_name=?,photo=?,show_on_checkin=? WHERE id=?')
        .bind(name, display || null, photo || null, show, id).run();
      return json({ ok: true });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch {
    return json({ error: 'Unable to save member.' }, 400);
  }
}
