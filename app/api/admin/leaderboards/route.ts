import { env } from 'cloudflare:workers';
import type { Session } from '../../../../lib/engine';
import {
  createStoredContribution,
  publishLeaderboardProjections,
  type ContributionUpdate,
  type ProcessingUpdate,
} from '../../../../lib/leaderboard-storage';

export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

const digest = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(byte => byte.toString(16).padStart(2, '0')).join('');

type SessionRow = { id: string; payload: string; revision: number; created_at: number };
type ProcessingRow = {
  session_key: string;
  source_session_id: string;
  source_version: string;
  season_id: string | null;
  status: string;
  processed_at: number | null;
  error: string | null;
};
type ContributionRow = {
  session_key: string;
  source_session_id: string;
  season_id: string | null;
  completed_at: number;
  contribution_data: string;
  created_at: number;
  updated_at: number;
};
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
  const [sessionRows, mappingRows, ledgerRows, contributionRows] = await Promise.all([
    db.prepare("SELECT id,payload,revision,created_at FROM sessions WHERE deleted_at IS NULL AND COALESCE(json_extract(payload,'$.sessionType'),'socialMix')!='competitive' AND (json_extract(payload,'$.endedAt') IS NOT NULL OR COALESCE(json_array_length(json_extract(payload,'$.globalArchives')),0)>0)")
      .all<SessionRow>(),
    db.prepare('SELECT session_id,guest_player_id,member_id FROM player_identity_mappings WHERE undone_at IS NULL')
      .all<{ session_id: string; guest_player_id: string; member_id: string }>(),
    db.prepare('SELECT session_key,source_session_id,source_version,season_id,status,processed_at,error FROM leaderboard_processing')
      .all<ProcessingRow>(),
    db.prepare('SELECT session_key,source_session_id,season_id,completed_at,contribution_data,created_at,updated_at FROM session_leaderboard_contributions')
      .all<ContributionRow>(),
  ]);

  const mappings: Record<string, Record<string, string>> = {};
  for (const mapping of mappingRows.results) {
    (mappings[mapping.session_id] ??= {})[mapping.guest_player_id] = mapping.member_id;
  }

  const snapshots: Snapshot[] = [];
  for (const row of sessionRows.results) {
    let state: Session & { sessionType?: string };
    try {
      state = JSON.parse(row.payload) as Session & { sessionType?: string };
    } catch {
      continue;
    }

    const sourceVersionFor = async (identitySessionId: string, facts: unknown) => {
      const mappingSignature = Object.entries(mappings[identitySessionId] ?? {})
        .sort(([first], [second]) => first.localeCompare(second));
      return digest(JSON.stringify({ facts, mappingSignature }));
    };

    for (const archive of state.globalArchives ?? []) {
      if (!archive.sessionKey || typeof archive.completedAt !== 'number' || !Array.isArray(archive.history)) continue;
      const separator = archive.sessionKey.lastIndexOf(':');
      const sessionId = separator > 0 ? archive.sessionKey.slice(0, separator) : row.id;
      snapshots.push({
        sessionKey: archive.sessionKey,
        sessionId,
        sourceSessionId: row.id,
        sourceVersion: await sourceVersionFor(sessionId, archive),
        completedAt: archive.completedAt,
        history: archive.history,
      });
    }

    if (typeof state.endedAt === 'number' && Number.isFinite(state.endedAt)) {
      const createdAt = state.createdAt || row.created_at;
      const facts = {
        id: row.id,
        title: state.title,
        createdAt,
        endedAt: state.endedAt,
        players: state.players,
        history: state.history ?? [],
      };
      snapshots.push({
        sessionKey: row.id + ':' + createdAt,
        sessionId: row.id,
        sourceSessionId: row.id,
        sourceVersion: await sourceVersionFor(row.id, facts),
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
    snapshots: [...latestByKey.values()].sort((a, b) => a.completedAt - b.completedAt || a.sessionKey.localeCompare(b.sessionKey)),
    mappings,
    ledger: new Map(ledgerRows.results.map(row => [row.session_key, row])),
    contributions: new Map(contributionRows.results.map(row => [row.session_key, row])),
  };
}

export async function GET(request: Request) {
  try {
    if (!env.DB) return json({ error: 'Leaderboard management is temporarily unavailable.' }, 503);
    if (!await authorize(request, env.DB)) return json({ error: 'Organizer access is required.' }, 401);

    const [snapshotData, seasons, lastPublished, triviaSnapshot] = await Promise.all([
      readSnapshots(env.DB),
      env.DB.prepare("SELECT id,name,starts_at,ends_at,CASE WHEN ends_at IS NOT NULL AND ends_at<? THEN 'completed' WHEN starts_at<=? THEN 'active' ELSE 'upcoming' END AS status FROM leaderboard_seasons ORDER BY starts_at DESC")
        .bind(Date.now(), Date.now()).all<{ id: string; name: string; starts_at: number; ends_at: number | null; status: string }>(),
      env.DB.prepare('SELECT MAX(updated_at) AS updated_at FROM leaderboard_entries')
        .first<{ updated_at: number | null }>(),
      env.DB.prepare("SELECT updated_at FROM trivia_snapshots WHERE id='club'")
        .first<{ updated_at: number }>(),
    ]);

    const activeKeys = new Set(snapshotData.snapshots.map(snapshot => snapshot.sessionKey));
    const pending = snapshotData.snapshots.flatMap(snapshot => {
      const processed = snapshotData.ledger.get(snapshot.sessionKey);
      const isProcessed = processed?.status === 'processed' && processed.source_version === snapshot.sourceVersion && snapshotData.contributions.has(snapshot.sessionKey);
      return isProcessed ? [] : [{
        sessionKey: snapshot.sessionKey,
        sourceSessionId: snapshot.sourceSessionId,
        title: snapshot.title || 'Archived session · ' + new Date(snapshot.completedAt).toLocaleDateString(),
        completedAt: snapshot.completedAt,
        sourceVersion: snapshot.sourceVersion,
        seasonId: processed?.season_id ?? snapshotData.contributions.get(snapshot.sessionKey)?.season_id ?? null,
        status: processed?.status ?? 'pending',
        error: processed?.error ?? null,
      }];
    }).concat([...snapshotData.contributions.values()].flatMap(contribution =>
      activeKeys.has(contribution.session_key) ? [] : [{
        sessionKey: contribution.session_key,
        sourceSessionId: contribution.source_session_id,
        title: 'Removed session (awaiting leaderboard cleanup)',
        completedAt: contribution.completed_at,
        sourceVersion: '',
        seasonId: contribution.season_id,
        status: 'removed',
        error: null,
      }]
    )).sort((a, b) => b.completedAt - a.completedAt);

    const processed = snapshotData.snapshots.flatMap(snapshot => {
      const ledger = snapshotData.ledger.get(snapshot.sessionKey);
      return ledger?.status === 'processed' && ledger.source_version === snapshot.sourceVersion && snapshotData.contributions.has(snapshot.sessionKey) ? [{
        sessionKey: snapshot.sessionKey,
        title: snapshot.title || 'Archived session · ' + new Date(snapshot.completedAt).toLocaleDateString(),
        completedAt: snapshot.completedAt,
        seasonId: ledger.season_id,
      }] : [];
    });

    return json({
      pending,
      processed,
      seasons: seasons.results,
      processedCount: processed.length,
      totalCount: snapshotData.snapshots.length,
      lastPublishedAt: triviaSnapshot?.updated_at ?? lastPublished?.updated_at ?? null,
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : '';
    if (message.includes('no such table')) {
      return json({ error: 'Leaderboard database migrations have not been applied. Apply the D1 migrations, then refresh this page.' }, 503);
    }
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
      sessionKey?: string;
      seasonId?: string | null;
    };

    if (body.action === 'createSeason') {
      const name = String(body.name || '').trim().slice(0, 80);
      if (!name || !Number.isFinite(body.startsAt)) return json({ error: 'Enter a season name and start date.' }, 400);
      if (body.endsAt !== undefined && body.endsAt !== null &&
          (!Number.isFinite(body.endsAt) || body.endsAt <= (body.startsAt as number))) {
        return json({ error: 'The season end date must be after its start date.' }, 400);
      }
      const id = crypto.randomUUID();
      const now = Date.now();
      const status = body.endsAt && body.endsAt < now ? 'completed' : (body.startsAt as number) <= now ? 'active' : 'upcoming';
      await db.prepare('INSERT INTO leaderboard_seasons (id,name,starts_at,ends_at,status,created_at) VALUES (?,?,?,?,?,?)')
        .bind(id, name, body.startsAt, body.endsAt ?? null, status, now).run();
      return json({ ok: true, season: { id, name, starts_at: body.startsAt, ends_at: body.endsAt ?? null, status } });
    }

    const snapshotData = await readSnapshots(db);
    const seasonIds = new Set((await db.prepare('SELECT id FROM leaderboard_seasons').all<{ id: string }>()).results.map(row => row.id));
    const now = Date.now();

    if (body.action === 'assignSeason') {
      const sessionKey = String(body.sessionKey || '');
      const seasonId = body.seasonId ?? null;
      if (!sessionKey) return json({ error: 'Choose a session.' }, 400);
      if (seasonId && !seasonIds.has(seasonId)) return json({ error: 'The selected season does not exist.' }, 400);

      const snapshot = snapshotData.snapshots.find(item => item.sessionKey === sessionKey);
      const processed = snapshotData.ledger.get(sessionKey);
      const contribution = snapshotData.contributions.get(sessionKey);
      if (!snapshot || !processed || processed.status !== 'processed' ||
          processed.source_version !== snapshot.sourceVersion || !contribution) {
        return json({ error: 'This session has changed or is not published yet. Process it before changing its season.' }, 409);
      }

      const result = await publishLeaderboardProjections(db, {
        upserts: [{
          sessionKey,
          sourceSessionId: contribution.source_session_id,
          seasonId,
          completedAt: contribution.completed_at,
          contributionData: JSON.parse(contribution.contribution_data),
          createdAt: contribution.created_at,
          updatedAt: now,
        }],
        processing: [{
          sessionKey,
          sourceSessionId: contribution.source_session_id,
          sourceVersion: snapshot.sourceVersion,
          seasonId,
          status: 'processed',
          processedAt: now,
          processedBy: 'admin',
          error: null,
          updatedAt: now,
        }],
      });
      return json({ ok: true, ...result });
    }

    if (body.action !== 'process' && body.action !== 'rebuild') {
      return json({ error: 'Unknown leaderboard action.' }, 400);
    }

    const selectedKeys = body.action === 'rebuild'
      ? snapshotData.snapshots.map(snapshot => snapshot.sessionKey)
      : [...new Set((body.sessionKeys ?? []).filter(key => typeof key === 'string'))];
    if (selectedKeys.length > 500) return json({ error: 'Process no more than 500 sessions at a time.' }, 413);

    const byKey = new Map(snapshotData.snapshots.map(snapshot => [snapshot.sessionKey, snapshot]));
    const upserts: ContributionUpdate[] = [];
    const removals: string[] = [];
    const processing: ProcessingUpdate[] = [];
    const failures: { sessionKey: string; error: string }[] = [];
    let processed = 0;

    for (const sessionKey of selectedKeys) {
      const snapshot = byKey.get(sessionKey);
      const previous = snapshotData.ledger.get(sessionKey);
      const existingContribution = snapshotData.contributions.get(sessionKey);

      if (!snapshot) {
        if (existingContribution || previous) {
          if (existingContribution) removals.push(sessionKey);
          processing.push({
            sessionKey,
            sourceSessionId: existingContribution?.source_session_id ?? previous!.source_session_id,
            sourceVersion: previous?.source_version ?? '',
            seasonId: null,
            status: 'removed',
            processedAt: now,
            processedBy: 'admin',
            error: null,
            updatedAt: now,
          });
        } else {
          failures.push({ sessionKey, error: 'The source session is no longer available.' });
        }
        continue;
      }

      const requestedSeason = body.seasonAssignments?.[sessionKey];
      const seasonId = requestedSeason !== undefined
        ? requestedSeason
        : previous?.season_id ?? existingContribution?.season_id ?? null;
      if (seasonId && !seasonIds.has(seasonId)) {
        const message = 'The selected season does not exist.';
        failures.push({ sessionKey, error: message });
        processing.push({
          sessionKey,
          sourceSessionId: snapshot.sourceSessionId,
          sourceVersion: snapshot.sourceVersion,
          seasonId: previous?.season_id ?? existingContribution?.season_id ?? null,
          status: 'failed',
          processedAt: previous?.processed_at ?? null,
          processedBy: 'admin',
          error: message,
          updatedAt: now,
        });
        continue;
      }

      try {
        const contribution = createStoredContribution(snapshot, snapshotData.mappings[snapshot.sessionId] ?? {});
        upserts.push({
          sessionKey,
          sourceSessionId: snapshot.sourceSessionId,
          seasonId,
          completedAt: snapshot.completedAt,
          contributionData: contribution,
          createdAt: existingContribution?.created_at ?? now,
          updatedAt: now,
        });
        processing.push({
          sessionKey,
          sourceSessionId: snapshot.sourceSessionId,
          sourceVersion: snapshot.sourceVersion,
          seasonId,
          status: 'processed',
          processedAt: now,
          processedBy: 'admin',
          error: null,
          updatedAt: now,
        });
        processed++;
      } catch (cause) {
        const message = cause instanceof Error ? cause.message.slice(0, 500) : 'Unable to process this session.';
        failures.push({ sessionKey, error: message });
        processing.push({
          sessionKey,
          sourceSessionId: snapshot.sourceSessionId,
          sourceVersion: snapshot.sourceVersion,
          seasonId: previous?.season_id ?? existingContribution?.season_id ?? null,
          status: 'failed',
          processedAt: previous?.processed_at ?? null,
          processedBy: 'admin',
          error: message,
          updatedAt: now,
        });
      }
    }

    if (body.action === 'rebuild') {
      const activeKeys = new Set(snapshotData.snapshots.map(snapshot => snapshot.sessionKey));
      for (const contribution of snapshotData.contributions.values()) {
        if (!activeKeys.has(contribution.session_key)) {
          removals.push(contribution.session_key);
          if (!processing.some(row => row.sessionKey === contribution.session_key)) {
            processing.push({
              sessionKey: contribution.session_key,
              sourceSessionId: contribution.source_session_id,
              sourceVersion: '',
              seasonId: null,
              status: 'removed',
              processedAt: now,
              processedBy: 'admin',
              error: null,
              updatedAt: now,
            });
          }
        }
      }
    }

    if (!upserts.length && !removals.length && !processing.length) {
      return json({ ok: true, processed: 0, removed: 0, entries: 0, scopes: 0, failures, message: 'There are no selected sessions to process.' });
    }

    const published = await publishLeaderboardProjections(db, { upserts, removals, processing });
    return json({
      ok: true,
      processed,
      removed: removals.length,
      failures,
      ...published,
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Unable to process leaderboard updates.';
    if (message.includes('UNIQUE constraint failed: leaderboard_seasons.name')) {
      return json({ error: 'A season with that name already exists.' }, 409);
    }
    if (message.includes('no such table')) {
      return json({ error: 'Leaderboard database migrations have not been applied. Apply the D1 migrations, then try again.' }, 503);
    }
    return json({ error: 'Unable to process leaderboard updates.' }, 503);
  }
}
