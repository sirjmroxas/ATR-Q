import type { Session } from './engine';

type Game = Session['history'][number];

export type CompletedLeaderboardSession = {
  sessionKey: string;
  sessionId: string;
  completedAt: number;
  history: Game[];
};

export type LeaderboardArchive = {
  sessionKey?: string;
  completedAt?: number;
  history: Game[];
};

export type LeaderboardSessionSource = {
  id: string;
  createdAt: number;
  endedAt?: number;
  history: Game[];
  globalArchives?: LeaderboardArchive[];
};

export type ClassicLeaderboardRow = {
  rank: number;
  memberId: string;
  name: string;
  games: number;
  wins: number;
  losses: number;
  winPercentage: number;
  netWins: number;
};

export type WinPercentageLeaderboardRow = Omit<ClassicLeaderboardRow, 'netWins'>;

export type ActivityLeaderboardRow = {
  rank: number;
  memberId: string;
  name: string;
  sessions: number;
  games: number;
};

export type DuoLeaderboardRow = {
  rank: number;
  memberIds: [string, string];
  names: [string, string];
  games: number;
  wins: number;
  losses: number;
  winPercentage: number;
};

export type AllTimeTriviaFact = {
  id: 'sessions' | 'teammates' | 'besties' | 'quartet';
  title: string;
  detail: string;
};

export type GlobalLeaderboards = {
  classic: ClassicLeaderboardRow[];
  winPercentage: WinPercentageLeaderboardRow[];
  mostActiveBySessions: ActivityLeaderboardRow[];
  mostActiveByGames: ActivityLeaderboardRow[];
  dynamicDuos: DuoLeaderboardRow[];
  trivia: AllTimeTriviaFact[];
};

type MemberTotals = {
  memberId: string;
  name: string;
  latestNameAt: number;
  games: number;
  sessions: Set<string>;
  wins: number;
  losses: number;
};

type DuoTotals = {
  memberIds: [string, string];
  names: [string, string];
  games: number;
  wins: number;
  losses: number;
};

type TeammatePairTotals = {
  memberIds: [string, string];
  names: [string, string];
  games: number;
};

type QuartetTotals = {
  memberIds: [string, string, string, string];
  names: [string, string, string, string];
  games: number;
};

const CLASSIC_MIN_GAMES = 10;
const WIN_PERCENTAGE_MIN_GAMES = 10;
const DUO_MIN_GAMES = 3;
const pairKey = (a: string, b: string) => [a, b].sort().join('|');

function isCompletedGame(game: Game) {
  return game.reason === 'Game completed' || /^\d+-minute cap$/.test(game.reason);
}

function recordedWinner(game: Game): 0 | 1 | undefined {
  if (game.winner === 0 || game.winner === 1) return game.winner;
  if (game.reason === 'Early rotation') return undefined;
  const score = /^(\d+)\s*[–-]\s*(\d+)$/.exec(game.score);
  if (!score || Number(score[1]) === Number(score[2])) return undefined;
  return Number(score[1]) > Number(score[2]) ? 0 : 1;
}

export function completedLeaderboardSessions(sources: LeaderboardSessionSource[]): CompletedLeaderboardSession[] {
  const snapshots = new Map<string, CompletedLeaderboardSession>();
  for (const source of sources) {
    for (const archive of source.globalArchives ?? []) {
      if (typeof archive.completedAt !== 'number' || !Number.isFinite(archive.completedAt)) continue;
      const sessionKey = archive.sessionKey;
      if (!sessionKey) continue;
      snapshots.set(sessionKey, { sessionKey, sessionId: sessionKey.split(':')[0], completedAt: archive.completedAt, history: archive.history });
    }
    if (typeof source.endedAt === 'number' && Number.isFinite(source.endedAt)) {
      const sessionKey = source.id + ':' + source.createdAt;
      snapshots.set(sessionKey, { sessionKey, sessionId: source.id, completedAt: source.endedAt, history: source.history });
    }
  }
  return [...snapshots.values()].sort((a, b) => a.completedAt - b.completedAt);
}

export function globalLeaderboards(
  sources: LeaderboardSessionSource[],
  currentNames: Record<string, string> = {},
  identityMappings: Record<string, Record<string, string>> = {},
): GlobalLeaderboards {
  const members = new Map<string, MemberTotals>();
  const duos = new Map<string, DuoTotals>();
  const teammates = new Map<string, Set<string>>();
  const teammatePairs = new Map<string, TeammatePairTotals>();
  const quartets = new Map<string, QuartetTotals>();

  const memberFor = (memberId: string, name: string, at: number) => {
    let row = members.get(memberId);
    if (!row) {
      row = { memberId, name: name || memberId, latestNameAt: at, games: 0, sessions: new Set(), wins: 0, losses: 0 };
      members.set(memberId, row);
    } else if (name && at >= row.latestNameAt) {
      row.name = name;
      row.latestNameAt = at;
    }
    return row;
  };

  for (const session of completedLeaderboardSessions(sources)) {
    const attended = new Set<string>();
    for (const game of session.history) {
      if (!isCompletedGame(game)) continue;
      if (!Array.isArray(game.teams) || game.teams.length !== 2 ||
          game.teams.some(team => !Array.isArray(team) || team.length !== 2) ||
          !Array.isArray(game.memberIds) || game.memberIds.length !== 2 ||
          game.memberIds.some(team => !Array.isArray(team) || team.length !== 2)) continue;

      const ids = game.memberIds.map((team, teamIndex) => team.map((id, playerIndex) => {
        const memberId = typeof id === 'string' ? id.trim() : '';
        if (memberId) return memberId;
        const playerId = game.teams[teamIndex]?.[playerIndex];
        return playerId ? identityMappings[session.sessionId]?.[playerId] || '' : '';
      }));
      const names = game.names.map(team => team.map(name => typeof name === 'string' ? name.trim() : ''));

      // Count distinct teammates by stable member identity, independently of wins/losses.
      for (const [teamIndex, team] of ids.entries()) {
        const teamMembers = [...new Set(team.filter(Boolean))];
        for (const memberId of teamMembers) {
          const partners = teammates.get(memberId) ?? new Set<string>();
          for (const partnerId of teamMembers) if (partnerId !== memberId) partners.add(partnerId);
          teammates.set(memberId, partners);
        }
        if (teamMembers.length === 2) {
          const sortedIds = [...teamMembers].sort((a, b) => a.localeCompare(b)) as unknown as [string, string];
          const key = pairKey(sortedIds[0], sortedIds[1]);
          let pair = teammatePairs.get(key);
          if (!pair) {
            const nameById = new Map<string, string>();
            team.forEach((memberId, playerIndex) => nameById.set(memberId, names[teamIndex]?.[playerIndex] || memberId));
            pair = {
              memberIds: sortedIds,
              names: sortedIds.map(memberId => nameById.get(memberId) || memberId) as unknown as [string, string],
              games: 0,
            };
            teammatePairs.set(key, pair);
          }
          pair.games++;
        }
      }

      // A foursome is the same four members appearing in one completed doubles game,
      // regardless of which side they played on or how the teams were arranged.
      const gameMemberIds = ids.flat();
      if (gameMemberIds.length === 4 && gameMemberIds.every(Boolean) && new Set(gameMemberIds).size === 4) {
        const playerNames = new Map<string, string>();
        ids.forEach((team, teamIndex) => team.forEach((memberId, playerIndex) => {
          if (memberId) playerNames.set(memberId, names[teamIndex]?.[playerIndex] || memberId);
        }));
        const memberIds = [...gameMemberIds].sort((a, b) => a.localeCompare(b)) as unknown as QuartetTotals['memberIds'];
        const key = memberIds.join('|');
        let quartet = quartets.get(key);
        if (!quartet) {
          quartet = {
            memberIds,
            names: memberIds.map(memberId => playerNames.get(memberId) || memberId) as unknown as QuartetTotals['names'],
            games: 0,
          };
          quartets.set(key, quartet);
        }
        quartet.games++;
      }

      const seen = new Set<string>();
      ids.forEach((team, teamIndex) => team.forEach((memberId, playerIndex) => {
        if (!memberId || seen.has(memberId)) return;
        seen.add(memberId);
        const row = memberFor(memberId, names[teamIndex]?.[playerIndex] || memberId, game.endedAt);
        row.games++;
        attended.add(memberId);
      }));

      const registeredIds = ids.flat().filter(Boolean);
      const uniqueGame = new Set(registeredIds).size === registeredIds.length;
      const winner = uniqueGame ? recordedWinner(game) : undefined;
      if (winner !== undefined) {
        ids.forEach((team, teamIndex) => team.forEach(memberId => {
          if (!memberId) return;
          const row = members.get(memberId);
          if (!row) return;
          if (teamIndex === winner) row.wins++;
          else row.losses++;
        }));
      }

      if (!uniqueGame) continue;
      ids.forEach((team, teamIndex) => {
        const [first, second] = team;
        if (!first || !second || first === second) return;
        const key = pairKey(first, second);
        let duo = duos.get(key);
        if (!duo) {
          const firstIndex = first.localeCompare(second) <= 0 ? 0 : 1;
          duo = {
            memberIds: firstIndex === 0 ? [first, second] : [second, first],
            names: firstIndex === 0
              ? [names[teamIndex]?.[0] || first, names[teamIndex]?.[1] || second]
              : [names[teamIndex]?.[1] || second, names[teamIndex]?.[0] || first],
            games: 0,
            wins: 0,
            losses: 0,
          };
          duos.set(key, duo);
        }
        duo.games++;
        if (winner !== undefined) {
          if (winner === teamIndex) duo.wins++;
          else duo.losses++;
        }
      });
    }
    for (const memberId of attended) members.get(memberId)?.sessions.add(session.sessionKey);
  }

  const nameFor = (id: string, fallback: string) => currentNames[id]?.trim() || fallback;
  const eligibleMembers = [...members.values()]
    .filter(row => row.wins + row.losses > 0)
    .map(row => ({
      memberId: row.memberId,
      name: nameFor(row.memberId, row.name),
      games: row.games,
      wins: row.wins,
      losses: row.losses,
      winPercentage: row.wins / (row.wins + row.losses),
      netWins: row.wins - row.losses,
    }));

  const classicCandidates = eligibleMembers
    .filter(row => row.games >= CLASSIC_MIN_GAMES && row.netWins > 0)
    .sort((a, b) => b.netWins - a.netWins || b.games - a.games ||
      b.winPercentage - a.winPercentage || a.name.localeCompare(b.name));
  let classicRank = 0;
  let previousClassic: string | undefined;
  const classic = classicCandidates.map((row, index) => {
    const score = row.netWins + ':' + row.games + ':' + row.winPercentage;
    if (score !== previousClassic) classicRank = index + 1;
    previousClassic = score;
    return { rank: classicRank, ...row };
  });

  const winPercentageCandidates = eligibleMembers
    .filter(row => row.games >= WIN_PERCENTAGE_MIN_GAMES)
    .sort((a, b) => b.winPercentage - a.winPercentage || b.games - a.games || a.name.localeCompare(b.name));
  let winPercentageRank = 0;
  let previousWinPercentage: string | undefined;
  const winPercentage = winPercentageCandidates.map((row, index) => {
    const score = row.winPercentage + ':' + row.games;
    if (score !== previousWinPercentage) winPercentageRank = index + 1;
    previousWinPercentage = score;
    const { netWins: _netWins, ...winPercentageRow } = row;
    return { rank: winPercentageRank, ...winPercentageRow };
  });
  const activity = [...members.values()].map(row => ({
    memberId: row.memberId,
    name: nameFor(row.memberId, row.name),
    sessions: row.sessions.size,
    games: row.games,
  }));
  const bySessions = [...activity].sort((a, b) => b.sessions - a.sessions || b.games - a.games || a.name.localeCompare(b.name));
  const byGames = [...activity].sort((a, b) => b.games - a.games || b.sessions - a.sessions || a.name.localeCompare(b.name));

  const mostActiveBySessions = bySessions.map((row, index) => ({ rank: index + 1, ...row }));
  const mostActiveByGames = byGames.map((row, index) => ({ rank: index + 1, ...row }));

  const duoCandidates = [...duos.values()]
    .filter(row => row.games >= DUO_MIN_GAMES && row.wins + row.losses > 0)
    .map(row => ({
      memberIds: row.memberIds,
      names: [
        nameFor(row.memberIds[0], row.names[0]),
        nameFor(row.memberIds[1], row.names[1]),
      ] as [string, string],
      games: row.games,
      wins: row.wins,
      losses: row.losses,
      winPercentage: row.wins / (row.wins + row.losses),
    }))
    .sort((a, b) => b.winPercentage - a.winPercentage || b.games - a.games ||
      a.names[0].localeCompare(b.names[0]) || a.names[1].localeCompare(b.names[1]));
  let duoRank = 0;
  let previousDuo: string | undefined;
  const dynamicDuos = duoCandidates.map((row, index) => {
    const score = row.winPercentage + ':' + row.games;
    if (score !== previousDuo) duoRank = index + 1;
    previousDuo = score;
    return { rank: duoRank, ...row };
  });

  const trivia: AllTimeTriviaFact[] = [];
  const mostSessions = bySessions[0];
  if (mostSessions?.sessions) {
    trivia.push({
      id: 'sessions',
      title: 'Sabi mo rest day?',
      detail: `${mostSessions.name} has joined ${mostSessions.sessions} completed sessions.`,
    });
  }

  const socialButterfly = [...teammates.entries()]
    .map(([memberId, partners]) => ({ memberId, count: partners.size }))
    .sort((a, b) => b.count - a.count || nameFor(a.memberId, a.memberId).localeCompare(nameFor(b.memberId, b.memberId)))[0];
  if (socialButterfly?.count) {
    trivia.push({
      id: 'teammates',
      title: 'The Social Butterfly',
      detail: `${nameFor(socialButterfly.memberId, socialButterfly.memberId)} has partnered with ${socialButterfly.count} different players.`,
    });
  }

  const besties = [...teammatePairs.values()]
    .filter(row => row.games >= DUO_MIN_GAMES)
    .sort((a, b) => b.games - a.games ||
      nameFor(a.memberIds[0], a.names[0]).localeCompare(nameFor(b.memberIds[0], b.names[0])) ||
      nameFor(a.memberIds[1], a.names[1]).localeCompare(nameFor(b.memberIds[1], b.names[1])))[0];
  if (besties) {
    trivia.push({
      id: 'besties',
      title: 'Besties yarn?',
      detail: `${nameFor(besties.memberIds[0], besties.names[0])} and ${nameFor(besties.memberIds[1], besties.names[1])} have played ${besties.games} games together.`,
    });
  }

  const repeatedQuartet = [...quartets.values()]
    .filter(row => row.games >= 2)
    .sort((a, b) => b.games - a.games ||
      a.memberIds.join('|').localeCompare(b.memberIds.join('|')))[0];
  if (repeatedQuartet) {
    const names = repeatedQuartet.memberIds.map((memberId, index) =>
      nameFor(memberId, repeatedQuartet.names[index]));
    trivia.push({
      id: 'quartet',
      title: 'Kayo nanaman?',
      detail: `${names.join(', ')} have crossed paths in ${repeatedQuartet.games} games.`,
    });
  }

  return { classic, winPercentage, mostActiveBySessions, mostActiveByGames, dynamicDuos, trivia };
}
