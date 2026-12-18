import type { Session } from './engine';
import { globalLeaderboards, type GlobalLeaderboards, type LeaderboardSessionSource } from './leaderboards.ts';

type PlayerFact = Pick<Session['players'][number], 'id' | 'name' | 'status' | 'joinedAt'> & {
  memberId?: string;
  realName?: string;
};
type GameFact = Pick<Session['history'][number], 'id' | 'teams' | 'names' | 'endedAt' | 'score' | 'reason' | 'winner'> & {
  memberIds: string[][];
};

export type StoredLeaderboardContribution = {
  identitySessionId: string;
  createdAt: number;
  completedAt: number;
  title?: string;
  players: PlayerFact[];
  history: GameFact[];
};

export type ContributionUpdate = {
  sessionKey: string;
  sourceSessionId: string;
  seasonId: string | null;
  completedAt: number;
  contributionData: StoredLeaderboardContribution;
  createdAt: number;
  updatedAt: number;
};

export type ProcessingUpdate = {
  sessionKey: string;
  sourceSessionId: string;
  sourceVersion: string;
  seasonId: string | null;
  status: 'processed' | 'failed' | 'removed';
  processedAt: number | null;
  processedBy: string | null;
  error: string | null;
  updatedAt: number;
};

export type LeaderboardEntryRow = {
  id: string;
  scope_type: 'all_time' | 'season';
  season_id: string | null;
  leaderboard_type: string;
  subject_key: string;
  rank: number | null;
  stats_data: string;
  updated_at: number;
};

export function createStoredContribution(
  snapshot: {
    sessionKey: string;
    sessionId: string;
    completedAt: number;
    title?: string;
    players?: Session['players'];
    history: Session['history'];
  },
  identityMappings: Record<string, string>,
): StoredLeaderboardContribution {
  const players: PlayerFact[] = (snapshot.players ?? []).map(player => ({
    id: player.id,
    memberId: player.memberId?.trim() || identityMappings[player.id] || '',
    name: player.name,
    realName: player.realName,
    status: player.status,
    joinedAt: player.joinedAt,
  }));

  const history: GameFact[] = snapshot.history
    .filter(game =>
      (game.reason === 'Game completed' || /^\d+-minute cap$/.test(game.reason)) &&
      Array.isArray(game.teams) && game.teams.length === 2 &&
      game.teams.every(team => Array.isArray(team) && team.length === 2) &&
      Array.isArray(game.memberIds) && game.memberIds.length === 2 &&
      game.memberIds.every(team => Array.isArray(team) && team.length === 2) &&
      Array.isArray(game.names)
    )
    .map(game => ({
      id: game.id,
      teams: game.teams,
      names: game.names,
      memberIds: game.memberIds!.map((team, teamIndex) =>
        team.map((memberId, playerIndex) =>
          memberId?.trim() || identityMappings[game.teams[teamIndex][playerIndex]] || ''
        )
      ),
      endedAt: game.endedAt,
      score: game.score,
      reason: game.reason,
      winner: game.winner,
    }));

  return {
    identitySessionId: snapshot.sessionId,
    createdAt: Number(snapshot.sessionKey.slice(snapshot.sessionKey.lastIndexOf(':') + 1)) || snapshot.completedAt,
    completedAt: snapshot.completedAt,
    title: snapshot.title,
    players,
    history,
  };
}

function contributionSource(payload: StoredLeaderboardContribution): LeaderboardSessionSource {
  return {
    id: payload.identitySessionId,
    createdAt: payload.createdAt,
    endedAt: payload.completedAt,
    title: payload.title,
    players: payload.players as Session['players'],
    history: payload.history as Session['history'],
  };
}

function entriesForBoards(
  boards: GlobalLeaderboards,
  scopeType: 'all_time' | 'season',
  seasonId: string | null,
  updatedAt: number,
): LeaderboardEntryRow[] {
  const rows: LeaderboardEntryRow[] = [];
  const add = (type: string, subject: string, value: unknown, rank: number | null) => {
    rows.push({
      id: crypto.randomUUID(),
      scope_type: scopeType,
      season_id: seasonId,
      leaderboard_type: type,
      subject_key: subject,
      rank,
      stats_data: JSON.stringify(value),
      updated_at: updatedAt,
    });
  };

  for (const row of boards.classic) add('classic', row.memberId, row, row.rank);
  for (const row of boards.winPercentage) add('winPercentage', row.memberId, row, row.rank);
  for (const row of boards.mostActiveBySessions) add('mostActiveBySessions', row.memberId, row, row.rank);
  for (const row of boards.mostActiveByGames) add('mostActiveByGames', row.memberId, row, row.rank);
  for (const row of boards.dynamicDuos) add('dynamicDuos', row.memberIds.join('|'), row, row.rank);
  for (const row of boards.trivia) add('trivia', row.id, row, null);
  return rows;
}

/**
 * Rebuild the small read model from the already-processed session contributions.
 * Contribution writes, processing-ledger writes, and projection replacement are
 * committed together so a failed publish cannot mark source sessions processed.
 */
export async function publishLeaderboardProjections(
  db: D1Database,
  options: {
    upserts?: ContributionUpdate[];
    removals?: string[];
    processing?: ProcessingUpdate[];
  } = {},
) {
  const [contributionRows, memberRows] = await Promise.all([
    db.prepare('SELECT session_key,source_session_id,season_id,completed_at,contribution_data,created_at,updated_at FROM session_leaderboard_contributions ORDER BY completed_at,session_key')
      .all<{
        session_key: string;
        source_session_id: string;
        season_id: string | null;
        completed_at: number;
        contribution_data: string;
        created_at: number;
        updated_at: number;
      }>(),
    db.prepare('SELECT id, COALESCE(display_name,name) AS name FROM members')
      .all<{ id: string; name: string }>(),
  ]);

  const contributions = new Map(contributionRows.results.map(row => [row.session_key, {
    sessionKey: row.session_key,
    seasonId: row.season_id,
    completedAt: row.completed_at,
    payload: JSON.parse(row.contribution_data) as StoredLeaderboardContribution,
  }]));
  for (const key of options.removals ?? []) contributions.delete(key);
  for (const update of options.upserts ?? []) {
    contributions.set(update.sessionKey, {
      sessionKey: update.sessionKey,
      seasonId: update.seasonId,
      completedAt: update.completedAt,
      payload: update.contributionData,
    });
  }

  const currentNames = Object.fromEntries(memberRows.results.map(row => [row.id, row.name]));
  const allContributions = [...contributions.values()];
  const scopes: {
    scopeType: 'all_time' | 'season';
    seasonId: string | null;
    contributions: typeof allContributions;
  }[] = [
    { scopeType: 'all_time', seasonId: null, contributions: allContributions },
  ];

  const seasonIds = [...new Set(allContributions.map(row => row.seasonId).filter((id): id is string => !!id))];
  for (const seasonId of seasonIds) {
    scopes.push({
      scopeType: 'season',
      seasonId,
      contributions: allContributions.filter(row => row.seasonId === seasonId),
    });
  }

  const updatedAt = Date.now();
  const boardsByScope = scopes.map(scope =>
    globalLeaderboards(scope.contributions.map(row => contributionSource(row.payload)), currentNames)
  );
  const entries = scopes.flatMap((scope, index) =>
    entriesForBoards(boardsByScope[index], scope.scopeType, scope.seasonId, updatedAt)
  );

  const statements = [];
  const updateChunks = options.upserts ?? [];
  for (let offset = 0; offset < updateChunks.length; offset += 40) {
    const chunk = updateChunks.slice(offset, offset + 40);
    const values = chunk.map(() => '(?,?,?,?,?,?,?)').join(',');
    const bindings = chunk.flatMap(update => [
      update.sessionKey,
      update.sourceSessionId,
      update.seasonId,
      update.completedAt,
      JSON.stringify(update.contributionData),
      update.createdAt,
      update.updatedAt,
    ]);
    statements.push(db.prepare(`INSERT INTO session_leaderboard_contributions
      (session_key,source_session_id,season_id,completed_at,contribution_data,created_at,updated_at)
      VALUES ${values}
      ON CONFLICT(session_key) DO UPDATE SET
        source_session_id=excluded.source_session_id,
        season_id=excluded.season_id,
        completed_at=excluded.completed_at,
        contribution_data=excluded.contribution_data,
        updated_at=excluded.updated_at`).bind(...bindings));
  }

  const removals = [...new Set(options.removals ?? [])];
  for (let offset = 0; offset < removals.length; offset += 500) {
    const chunk = removals.slice(offset, offset + 500);
    statements.push(db.prepare(
      `DELETE FROM session_leaderboard_contributions WHERE session_key IN (${chunk.map(() => '?').join(',')})`
    ).bind(...chunk));
  }

  statements.push(db.prepare('DELETE FROM leaderboard_entries'));
  for (let offset = 0; offset < entries.length; offset += 50) {
    const chunk = entries.slice(offset, offset + 50);
    const values = chunk.map(() => '(?,?,?,?,?,?,?,?)').join(',');
    const bindings = chunk.flatMap(row => [
      row.id,
      row.scope_type,
      row.season_id,
      row.leaderboard_type,
      row.subject_key,
      row.rank,
      row.stats_data,
      row.updated_at,
    ]);
    statements.push(db.prepare(
      `INSERT INTO leaderboard_entries (id,scope_type,season_id,leaderboard_type,subject_key,rank,stats_data,updated_at) VALUES ${values}`
    ).bind(...bindings));
  }

  const allTimeTrivia = boardsByScope[0]?.trivia ?? [];
  statements.push(db.prepare(
    'INSERT INTO trivia_snapshots (id,payload,updated_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at'
  ).bind('club', JSON.stringify(allTimeTrivia), updatedAt));

  const processingUpdates = options.processing ?? [];
  for (let offset = 0; offset < processingUpdates.length; offset += 40) {
    const chunk = processingUpdates.slice(offset, offset + 40);
    const values = chunk.map(() => '(?,?,?,?,?,?,?,?,?)').join(',');
    const bindings = chunk.flatMap(update => [
      update.sessionKey,
      update.sourceSessionId,
      update.sourceVersion,
      update.seasonId,
      update.status,
      update.processedAt,
      update.processedBy,
      update.error,
      update.updatedAt,
    ]);
    statements.push(db.prepare(`INSERT INTO leaderboard_processing
      (session_key,source_session_id,source_version,season_id,status,processed_at,processed_by,error,updated_at)
      VALUES ${values}
      ON CONFLICT(session_key) DO UPDATE SET
        source_session_id=excluded.source_session_id,
        source_version=excluded.source_version,
        season_id=excluded.season_id,
        status=excluded.status,
        processed_at=excluded.processed_at,
        processed_by=excluded.processed_by,
        error=excluded.error,
        updated_at=excluded.updated_at`).bind(...bindings));
  }

  await db.batch(statements);
  return { entries: entries.length, scopes: scopes.length, updatedAt };
}

export async function readLeaderboardEntries(db: D1Database, seasonId: string | null = null) {
  const [rows, members, triviaSnapshot] = await Promise.all([
    db.prepare(
      "SELECT leaderboard_type,stats_data FROM leaderboard_entries WHERE scope_type=? AND season_id IS ? ORDER BY rank IS NULL, rank, subject_key"
    ).bind(seasonId ? 'season' : 'all_time', seasonId).all<{ leaderboard_type: string; stats_data: string }>(),
    db.prepare('SELECT id,COALESCE(display_name,name) AS name,photo FROM members')
      .all<{ id: string; name: string; photo: string | null }>(),
    db.prepare("SELECT updated_at FROM trivia_snapshots WHERE id='club'")
      .first<{ updated_at: number }>(),
  ]);

  const grouped: Record<string, unknown[]> = {};
  for (const row of rows.results) {
    (grouped[row.leaderboard_type] ??= []).push(JSON.parse(row.stats_data));
  }
  const memberById = new Map(members.results.map(row => [row.id, row]));
  const withPhoto = <T extends { memberId: string; name: string }>(items: unknown[]) =>
    (items as T[]).map(row => ({
      ...row,
      name: memberById.get(row.memberId)?.name || row.name,
      photo: memberById.get(row.memberId)?.photo ?? null,
    }));
  const duos = (grouped.dynamicDuos ?? []) as Array<{
    memberIds: [string, string];
    names: [string, string];
  }>;

  return {
    classic: withPhoto(grouped.classic ?? []),
    winPercentage: withPhoto(grouped.winPercentage ?? []),
    mostActiveBySessions: withPhoto(grouped.mostActiveBySessions ?? []),
    mostActiveByGames: withPhoto(grouped.mostActiveByGames ?? []),
    dynamicDuos: duos.map(row => ({
      ...row,
      names: row.memberIds.map((id, index) => memberById.get(id)?.name || row.names[index]) as [string, string],
      photos: [memberById.get(row.memberIds[0])?.photo ?? null, memberById.get(row.memberIds[1])?.photo ?? null] as [string | null, string | null],
    })),
    trivia: grouped.trivia ?? [],
    publishedAt: triviaSnapshot?.updated_at ?? null,
  };
}
