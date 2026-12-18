import type { Session } from './engine';
import { globalLeaderboards, type GlobalLeaderboards, type LeaderboardSessionSource } from './leaderboards';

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

function sessionKeyParts(sessionKey: string, fallbackId: string, completedAt: number) {
  const separator = sessionKey.lastIndexOf(':');
  if (separator < 1) return { id: fallbackId, createdAt: completedAt };
  const createdAt = Number(sessionKey.slice(separator + 1));
  return {
    id: sessionKey.slice(0, separator) || fallbackId,
    createdAt: Number.isFinite(createdAt) ? createdAt : completedAt,
  };
}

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
      (game.reason === 'Game completed' || /^\\d+-minute cap$/.test(game.reason)) &&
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
    createdAt: sessionKeyParts(snapshot.sessionKey, snapshot.sessionId, snapshot.completedAt).createdAt,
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

export async function publishLeaderboardProjections(db: D1Database) {
  const [contributionRows, memberRows] = await Promise.all([
    db.prepare('SELECT season_id, contribution_data FROM session_leaderboard_contributions ORDER BY completed_at, session_key')
      .all<{ season_id: string | null; contribution_data: string }>(),
    db.prepare('SELECT id, COALESCE(display_name,name) AS name FROM members')
      .all<{ id: string; name: string }>(),
  ]);

  const currentNames = Object.fromEntries(memberRows.results.map(row => [row.id, row.name]));
  const allContributions = contributionRows.results.map(row => ({
    seasonId: row.season_id,
    payload: JSON.parse(row.contribution_data) as StoredLeaderboardContribution,
  }));
  const scopes: { scopeType: 'all_time' | 'season'; seasonId: string | null; contributions: typeof allContributions }[] = [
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

  const statements = [db.prepare('DELETE FROM leaderboard_entries')];
  for (const row of entries) {
    statements.push(db.prepare(
      'INSERT INTO leaderboard_entries (id,scope_type,season_id,leaderboard_type,subject_key,rank,stats_data,updated_at) VALUES (?,?,?,?,?,?,?,?)'
    ).bind(row.id, row.scope_type, row.season_id, row.leaderboard_type, row.subject_key, row.rank, row.stats_data, row.updated_at));
  }
  await db.batch(statements);

  const allTimeTrivia = boardsByScope[0]?.trivia ?? [];
  await db.prepare(
    'INSERT INTO trivia_snapshots (id,payload,updated_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at'
  ).bind('club', JSON.stringify(allTimeTrivia), updatedAt).run();

  return { entries: entries.length, scopes: scopes.length, updatedAt };
}

export async function readLeaderboardEntries(db: D1Database, seasonId: string | null = null) {
  const rows = await db.prepare(
    "SELECT leaderboard_type,stats_data FROM leaderboard_entries WHERE scope_type=? AND season_id IS ? ORDER BY rank IS NULL, rank, subject_key"
  ).bind(seasonId ? 'season' : 'all_time', seasonId).all<{ leaderboard_type: string; stats_data: string }>();
  const grouped: Record<string, unknown[]> = {};
  for (const row of rows.results) {
    (grouped[row.leaderboard_type] ??= []).push(JSON.parse(row.stats_data));
  }
  const [members,] = await Promise.all([
    db.prepare('SELECT id,photo FROM members').all<{ id: string; photo: string | null }>(),
  ]);
  const photos = Object.fromEntries(members.results.map(row => [row.id, row.photo]));
  const withPhoto = <T extends { memberId: string }>(items: unknown[]) =>
    (items as T[]).map(row => ({ ...row, photo: photos[row.memberId] ?? null }));
  const duos = (grouped.dynamicDuos ?? []) as Array<{ memberIds: [string, string] }>;
  return {
    classic: withPhoto(grouped.classic ?? []),
    winPercentage: withPhoto(grouped.winPercentage ?? []),
    mostActiveBySessions: withPhoto(grouped.mostActiveBySessions ?? []),
    mostActiveByGames: withPhoto(grouped.mostActiveByGames ?? []),
    dynamicDuos: duos.map(row => ({
      ...row,
      photos: [photos[row.memberIds[0]] ?? null, photos[row.memberIds[1]] ?? null] as [string | null, string | null],
    })),
    trivia: grouped.trivia ?? [],
  };
}
