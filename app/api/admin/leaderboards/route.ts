import { env } from 'cloudflare:workers';
import type { Session } from '../../../../lib/engine';
import { createStoredContribution, publishLeaderboardProjections } from '../../../../lib/leaderboard-storage';

export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

const digest = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(byte => byte.toString(16).padStart(2, '0')).join('');

type SessionRow = { id: string; payload: string; revision: number; created_at: number };
type Snapshot = {
  sessionKey: string;
  sessionId: string;
  sourceSessionId: string;
  sourceVersion: string;
  completedAt: number;
  title?: string;
  players?: Session['players'];
  history: Session['history'];
};

async function authorize(request: Request, db: D1Database) {
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
  if (!token) return false;
  const auth = await db.prepare(
    'SELECT hash FROM admin_tokens WHERE hash=? AND session_id IS NULL AND expires_at>?'
  ).bind(await digest(token), Date.now()).first();
  return !!auth;
}

async function readSnapshots(db: D1Database) {
  const [sessionRows, mappingRows, ledgerRows] = await Promise.all([
    db.prepare("SELECT id,payload,revision,created_at FROM sessions WHERE deleted_at IS NULL AND COALESCE(json_extract(payload,'$.sessionType'),'socialMix')!='competitive' AND (json_extract(payload,'$.endedAt') IS NOT NULL OR COALESCE(json_array_length(json_extract(payload,'$.globalArchives')),0)>0)")
      .all<SessionRow>(),
    db.prepare('SELECT session_id,guest_player_id,member_id,created_at FROM player_identity_mappings WHERE undone_at IS NULL')
      .all<{ session_id: string; guest_player_id: string; member_id: string; created_at: number }>(),
    db.prepare('SELECT session_key,source_version,season_id,status,processed_at,error FROM leaderboard_processing')
      .all<{ session_key: string; source_version: string; season_id: string | null; status: string; processed_at: number | null; error: string | null }>(),
  ]);

  const latestMappingAt: Record<string, number> = {};
  const mappings: Record<string, Record<string, string>> = {};
  for (const mapping of mappingRows.results) {
    latestMappingAt[mapping.session_id] = Math.max(latestMappingAt[mapping.session_id] ?? 0, mapping.created_at);
    (mappings[mapping.session_id] ??= {})[mapping.guest_player_id] = mapping.member_id;
  }

  const snapshots: Snapshot[] = [];
  for (const row of sessionRows.results) {
    let state: Session & { sessionType?: string };
    try { state = JSON.parse(row.payload) as Session & { sessionType?: string }; } catch { continue; }
    const sourceVersionFor = (identitySessionId: string) =>
      `${row.revision}:${latestMappingAt[identitySessionId] ?? 0}`;

    for (const archive of state.globalArchives ?? []) {
      if (!archive.sessionKey || typeof archive.completedAt !== 'number' || !Array.isArray(archive.history)) continue;
      const separator = archive.sessionKey.lastIndexOf(':');
      const sessionId = separator > 0 ? archive.sessionKey.slice(0, separator) : row.id;
      snapshots.push({
        sessionKey: archive.sessionKey,
        sessionId,
        sourceSessionId: row.id,
        sourceVersion: sourceVersionFor(sessionId),
        completedAt: archive.completedAt,
        history: archive.history as Session['history'],
      });
    }

    if (typeof state.endedAt === 'number' && Number.isFinite(state.endedAt)) {
      const createdAt = state.createdAt || row.created_at;
      snapshots.push({
        sessionKey: row.id + ':' + createdAt,
        sessionId: row.id,
        sourceSessionId: row.id,
        sourceVersion: sourceVersionFor(row.id),
        completedAt: state.endedAt,
        title: state.title,
        players: state.players,
        history: state.history ?? [],
      });
    }
  }

  const latestByKey = new Map<string, Snapshot>();
  for (const snapshot of snapshots) latestByKey.set(snapshot.sessionKey, snapshot);
  return {
    snapshots: [...latestByKey.values()].sort((a, b) => a.completedAt - b.completedAt),
    mappings,
    ledger: new Map(ledgerRows.results.map(row => [row.session_key, row])),
  };
}

export async function GET(request: Request) {
  try {
    if (!env.DB) return json({ error: 'Leaderboard management is temporarily unavailable.' }, 503);
    if (!await authorize(request, env.DB)) return json({ error: 'Organizer access is required.' }, 401);

    const [snapshotData, seasons] = await Promise.all([
      readSnapshots(env.DB),
      env.DB.prepare('SELECT id,name,starts_at,ends_at,status FROM leaderboard_seasons ORDER BY starts_at DESC')
        .all<{ id: string; name: string; starts_at: number; ends_at: number | null; status: string }>(),
    ]);

    const pending = snapshotData.snapshots.flatMap(snapshot => {
      const processed = snapshotData.ledger.get(snapshot.sessionKey);
      const isProcessed = processed?.status === 'processed' && processed.source_version === snapshot.sourceVersion;
      return isProcessed ? [] : [{
        sessionKey: snapshot.sessionKey,
        sourceSessionId: snapshot.sourceSessionId,
        title: snapshot.title || 'Archived session',
        completedAt: snapshot.completedAt,
        sourceVersion: snapshot.sourceVersion,
        seasonId: processed?.season_id ?? null,
        status: processed?.status ?? 'pending',
        error: processed?.error ?? null,
      }];
    }).sort((a, b) => b.completedAt - a.completedAt);

    const processedCount = snapshotData.snapshots.length - pending.length;
    return json({
      pending,
      seasons: seasons.results,
      processedCount,
      totalCount: snapshotData.snapshots.length,
      lastPublishedAt: (await env.DB.prepare('SELECT MAX(updated_at) AS updated_at FROM leaderboard_entries').first<{ updated_at: number | null }>())?.updated_at ?? null,
    });
  } catch {
    return json({ error: 'Unable to load leaderboard management.' }, 503);
  }
}

export async function POST(request: Request) {
  try {
    if (!env.DB) return json({ error: 'Leaderboard management is temporarily unavailable.' }, 503);
    if (new URL(request.url).origin !== new URL(request.headers.get('origin') || request.url).origin) {
      return json({ error: 'Request origin is not allowed.' }, 403);
    }
    const db = env.DB;
    if (!await authorize(request, db)) return json({ error: 'Organizer access is required.' }, 401);

    const raw = await request.text();
    if (raw.length > 30000) return json({ error: 'Request is too large.' }, 413);
    const body = JSON.parse(raw) as {
      action?: string;
      sessionKeys?: string[];
      seasonAssignments?: Record<string, string | null>;
      name?: string;
      startsAt?: number;
      endsAt?: number | null;
    };

    if (body.action === 'createSeason') {
      const name = String(body.name || '').trim().slice(0, 80);
      if (!name || !Number.isFinite(body.startsAt)) return json({ error: 'Enter a season name and start date.' }, 400);
      const id = crypto.randomUUID();
      await db.prepare('INSERT INTO leaderboard_seasons (id,name,starts_at,ends_at,status,created_at) VALUES (?,?,?,?,?,?)')
        .bind(id, name, body.startsAt, body.endsAt ?? null, 'upcoming', Date.now()).run();
      return json({ ok: true, season: { id, name, starts_at: body.startsAt, ends_at: body.endsAt ?? null, status: 'upcoming' } });
    }

    if (body.action !== 'process' && body.action !== 'rebuild') return json({ error: 'Unknown leaderboard action.' }, 400);

    const snapshotData = await readSnapshots(db);
    const selectedKeys = body.action === 'rebuild'
      ? snapshotData.snapshots.map(snapshot => snapshot.sessionKey)
      : [...new Set((body.sessionKeys ?? []).filter(key => typeof key === 'string'))];
    if (!selectedKeys.length) return json({ ok: true, processed: 0, entries: 0, scopes: 0, message: 'There are no sessions to process.' });

    const byKey = new Map(snapshotData.snapshots.map(snapshot => [snapshot.sessionKey, snapshot]));
    const seasonIds = new Set((await db.prepare('SELECT id FROM leaderboard_seasons').all<{ id: string }>()).results.map(row => row.id));
    const now = Date.now();
    let processed = 0;
    const failures: { sessionKey: string; error: string }[] = [];

    if (body.action === 'rebuild') {
      const activeKeys = snapshotData.snapshots.map(snapshot => snapshot.sessionKey);
      if (activeKeys.length) {
        const placeholders = activeKeys.map(() => '?').join(',');
        await db.prepare(`DELETE FROM session_leaderboard_contributions WHERE session_key NOT IN (${placeholders})`).bind(...activeKeys).run();
        await db.prepare(`DELETE FROM leaderboard_processing WHERE session_key NOT IN (${placeholders})`).bind(...activeKeys).run();
      } else {
        await db.batch([
          db.prepare('DELETE FROM session_leaderboard_contributions'),
          db.prepare('DELETE FROM leaderboard_processing'),
        ]);
      }
    }

    for (const sessionKey of selectedKeys) {
      const snapshot = byKey.get(sessionKey);
      if (!snapshot) {
        failures.push({ sessionKey, error: 'The source session is no longer available.' });
        continue;
      }
      const previous = snapshotData.ledger.get(sessionKey);
      const requestedSeason = body.seasonAssignments?.[sessionKey];
      const seasonId = requestedSeason !== undefined ? requestedSeason : previous?.season_id ?? null;
      if (seasonId && !seasonIds.has(seasonId)) {
        failures.push({ sessionKey, error: 'The selected season does not exist.' });
        continue;
      }
      try {
        const contribution = createStoredContribution(snapshot, snapshotData.mappings[snapshot.sessionId] ?? {});
        await db.batch([
          db.prepare(`INSERT INTO session_leaderboard_contributions (session_key,source_session_id,season_id,completed_at,contribution_data,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?)
            ON CONFLICT(session_key) DO UPDATE SET source_session_id=excluded.source_session_id,season_id=excluded.season_id,completed_at=excluded.completed_at,contribution_data=excluded.contribution_data,updated_at=excluded.updated_at`)
            .bind(sessionKey, snapshot.sourceSessionId, seasonId, snapshot.completedAt, JSON.stringify(contribution), now, now),
          db.prepare(`INSERT INTO leaderboard_processing (session_key,source_session_id,source_version,season_id,status,processed_at,processed_by,error,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?)
            ON CONFLICT(session_key) DO UPDATE SET source_session_id=excluded.source_session_id,source_version=excluded.source_version,season_id=excluded.season_id,status=excluded.status,processed_at=excluded.processed_at,processed_by=excluded.processed_by,error=NULL,updated_at=excluded.updated_at`)
            .bind(sessionKey, snapshot.sourceSessionId, snapshot.sourceVersion, seasonId, 'processed', now, 'admin', null, now),
        ]);
        processed++;
      } catch (cause) {
        const message = cause instanceof Error ? cause.message.slice(0, 500) : 'Unable to process this session.';
        failures.push({ sessionKey, error: message });
        await db.prepare(`INSERT INTO leaderboard_processing (session_key,source_session_id,source_version,status,error,updated_at)
          VALUES (?,?,?,?,?,?)
          ON CONFLICT(session_key) DO UPDATE SET source_version=excluded.source_version,status='failed',error=excluded.error,updated_at=excluded.updated_at`)
          .bind(sessionKey, snapshot.sourceSessionId, snapshot.sourceVersion, 'failed', message, now).run();
      }
    }

    const published = await publishLeaderboardProjections(db);
    return json({ ok: true, processed, failures, ...published });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Unable to process leaderboard updates.';
    return json({ error: message }, 503);
  }
}
