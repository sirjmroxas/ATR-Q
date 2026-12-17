import type { CompetitiveAction, CompetitiveMatch, CompetitivePlayer, CompetitiveState } from "./types";

export function createCompetitiveState(sessionId: string, title: string, now = Date.now()): CompetitiveState {
  return { sessionId, title, phase: "waiting", revision: 0, createdAt: now, updatedAt: now,
    players: [], queue: [], matches: [], roundNumber: 0, oneTrueKing: true };
}
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const playerFor = (state: CompetitiveState, id: string) => state.players.find((player) => player.id === id);
const matchFor = (state: CompetitiveState, id: string) => state.matches.find((match) => match.id === id);

function takePlayers(queue: string[], players: CompetitivePlayer[], count: number): { ids: string[]; queue: string[] } | null {
  const byId = new Map(players.map((player) => [player.id, player]));
  const selected: string[] = [];
  for (const id of queue) {
    if (selected.includes(id)) continue;
    const player = byId.get(id);
    if (!player || player.status !== "waiting") continue;
    if (player.linkedPartnerId) {
      const partner = byId.get(player.linkedPartnerId);
      if (!partner || partner.status !== "waiting" || !queue.includes(partner.id)) continue;
      if (selected.length + 2 > count) continue;
      selected.push(id, partner.id);
    } else {
      if (selected.length === count) break;
      selected.push(id);
    }
    if (selected.length === count) break;
  }
  if (selected.length !== count) return null;
  const used = new Set(selected);
  return { ids: selected, queue: queue.filter((id) => !used.has(id)) };
}
function takeFour(queue: string[], players: CompetitivePlayer[]) {
  return takePlayers(queue, players, 4);
}
function takeKingPartners(queue: string[], players: CompetitivePlayer[], kingId: string, previousPartnerId: string) {
  const king = players.find((player) => player.id === kingId);
  const previousPartner = players.find((player) => player.id === previousPartnerId);
  if (!king || !previousPartner) return null;
  const candidates = queue.filter((id) => players.some((player) => player.id === id && player.status === "waiting"));
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const first = candidates[i], second = candidates[j];
      const firstCanJoinKing = first !== king.lastPartnerId;
      const secondCanJoinPrevious = second !== previousPartner.lastPartnerId;
      const secondCanJoinKing = second !== king.lastPartnerId;
      const firstCanJoinPrevious = first !== previousPartner.lastPartnerId;
      let kingFresh: string | undefined, challengerFresh: string | undefined;
      if (firstCanJoinKing && secondCanJoinPrevious) { kingFresh = first; challengerFresh = second; }
      else if (secondCanJoinKing && firstCanJoinPrevious) { kingFresh = second; challengerFresh = first; }
      if (!kingFresh || !challengerFresh) continue;
      const used = new Set([kingFresh, challengerFresh]);
      return { kingFresh, challengerFresh, queue: queue.filter((id) => !used.has(id)) };
    }
  }
  return null;
}
function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function makeTeams(ids: string[], players: CompetitivePlayer[]): [string[], string[]] {
  const byId = new Map(players.map((player) => [player.id, player]));
  const linked: string[][] = [];
  const singles: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    const partnerId = byId.get(id)?.linkedPartnerId;
    if (partnerId && ids.includes(partnerId)) {
      linked.push([id, partnerId]); seen.add(id); seen.add(partnerId);
    } else { singles.push(id); seen.add(id); }
  }
  if (linked.length === 2) return [linked[0], linked[1]];
  if (linked.length === 1) return [linked[0], singles];
  const random = shuffle(ids);
  return [random.slice(0, 2), random.slice(2, 4)];
}
function makeFreshTeams(ids: string[], players: CompetitivePlayer[]): [string[], string[]] {
  const [a, b, c, d] = shuffle(ids);
  const options: [string[], string[]][] = [
    [[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]],
  ];
  const byId = new Map(players.map((player) => [player.id, player]));
  const fresh = options.filter((teams) => teams.every((team) => {
    const [first, second] = team;
    return byId.get(first)?.lastPartnerId !== second && byId.get(second)?.lastPartnerId !== first;
  }));
  return (fresh.length ? shuffle(fresh)[0] : options[0]);
}
function makeCrossedTeams(first: [string, string], second: [string, string]): [string[], string[]] {
  return Math.random() < 0.5 ? [[first[0], second[0]], [first[1], second[1]]] :
    [[first[0], second[1]], [first[1], second[0]]];
}
function addWaiting(state: CompetitiveState, ids: string[], now: number) {
  for (const id of ids) {
    const player = playerFor(state, id);
    if (player && player.status !== "checkedOut") {
      if (player.status !== "waiting" || !state.queue.includes(id)) player.waitingSince = now;
      player.status = "waiting";
      if (!state.queue.includes(id)) state.queue.push(id);
    }
  }
}
function holdPlayers(state: CompetitiveState, ids: string[]) {
  const held = new Set(ids);
  state.queue = state.queue.filter((id) => !held.has(id));
  for (const id of ids) {
    const player = playerFor(state, id);
    if (player) { player.status = "held"; delete player.waitingSince; }
  }
}
function returnChallengePlayers(state: CompetitiveState, match: CompetitiveMatch, now: number) {
  addWaiting(state, match.teams.flat(), now);
}
function initializeKingWinCounts(state: CompetitiveState) {
  if (state.oneTrueKing !== true) return;
  for (const player of state.players) if (player.kingWins === undefined) player.kingWins = 0;
  const currentKing = state.kingId ? playerFor(state, state.kingId) : undefined;
  if (currentKing) currentKing.kingWins = Math.max(currentKing.kingWins || 0, state.kingVictories || 1);
  const longestKing = state.longestKingId ? playerFor(state, state.longestKingId) : undefined;
  if (longestKing) longestKing.kingWins = Math.max(longestKing.kingWins || 0, state.longestKingVictories || 1);
}
function createMatch(state: CompetitiveState, court: CompetitiveMatch["court"], teams: [string[], string[]], now: number) {
  const match: CompetitiveMatch = { id: crypto.randomUUID(), round: state.roundNumber, court, teams, status: "playing", startedAt: now };
  state.matches.push(match);
  for (const team of teams) {
    for (const id of team) {
      const player = playerFor(state, id);
      if (player) {
        player.status = "playing";
        delete player.waitingSince;
        player.lastPartnerId = team.find((partnerId) => partnerId !== id);
      }
    }
  }
  return match;
}
function startNextOneTrueKingRound(state: CompetitiveState, now: number, ongoingChallengeMatchId?: string) {
  const contenders = state.titleContenders;
  if (!contenders) { state.phase = "awaiting_players"; return; }

  let championshipTeams: [string[], string[]];
  if (state.roundNumber === 1) {
    championshipTeams = makeCrossedTeams([contenders[0], contenders[1]], [contenders[2], contenders[3]]);
  } else if (state.roundNumber === 2) {
    const coKings = state.coKings;
    if (!coKings) { state.phase = "awaiting_players"; return; }
    championshipTeams = makeCrossedTeams(coKings, [contenders[2], contenders[3]]);
  } else {
    const kingId = state.kingId;
    const previousPartnerId = state.kingPreviousPartnerId;
    if (!kingId || !previousPartnerId) { state.phase = "awaiting_players"; return; }
    championshipTeams = makeCrossedTeams([kingId, previousPartnerId], [contenders[2], contenders[3]]);
  }

  state.roundNumber += 1;
  const championship = createMatch(state, "championship", championshipTeams, now);
  let challengeMatchId = ongoingChallengeMatchId;
  if (!challengeMatchId) {
    const group = takeFour(state.queue, state.players);
    if (group) {
      state.queue = group.queue;
      const challenge = createMatch(state, "challenge", makeFreshTeams(group.ids, state.players), now);
      challengeMatchId = challenge.id;
    }
  }
  state.currentRound = { championshipMatchId: championship.id, ...(challengeMatchId ? { challengeMatchId } : {}) };
  state.phase = "active";
}

function startNextLegacyRound(state: CompetitiveState, now: number, ongoingChallengeMatchId?: string) {
  if (!state.defendingPair || !state.challengerPair) { state.phase = "awaiting_players"; return; }
  state.roundNumber += 1;
  const championship = createMatch(state, "championship", [state.defendingPair, state.challengerPair], now);
  let challengeMatchId = ongoingChallengeMatchId;
  if (!challengeMatchId) {
    const group = takeFour(state.queue, state.players);
    if (group) {
      state.queue = group.queue;
      const challenge = createMatch(state, "challenge", makeTeams(group.ids, state.players), now);
      challengeMatchId = challenge.id;
    }
  }
  state.currentRound = { championshipMatchId: championship.id, ...(challengeMatchId ? { challengeMatchId } : {}) };
  state.phase = "active";
}

function startNextRound(state: CompetitiveState, now: number, ongoingChallengeMatchId?: string) {
  if (state.oneTrueKing === true) startNextOneTrueKingRound(state, now, ongoingChallengeMatchId);
  else startNextLegacyRound(state, now, ongoingChallengeMatchId);
}
function startWaitingChallengeCourt(state: CompetitiveState, now: number) {
  if (!state.currentRound || state.currentRound.challengeMatchId) return;
  const group = takeFour(state.queue, state.players);
  if (!group) return;
  state.queue = group.queue;
  const challenge = createMatch(state, "challenge", state.oneTrueKing === true
    ? makeFreshTeams(group.ids, state.players) : makeTeams(group.ids, state.players), now);
  state.currentRound.challengeMatchId = challenge.id;
}
function resolveLegacyRound(state: CompetitiveState, championship: CompetitiveMatch, now: number) {
  const champWinner = championship.teams[championship.winner!] as [string, string];
  const challengeWinner = state.pendingChallengeWinners;
  if (!challengeWinner) throw new Error("The next challengers are missing.");
  addWaiting(state, championship.teams[1 - championship.winner!], now);
  holdPlayers(state, [...champWinner, ...challengeWinner]);
  state.defendingPair = [...champWinner];
  state.challengerPair = [...challengeWinner];
  delete state.pendingChallengeWinners;
  const activeChallenge = state.currentRound?.challengeMatchId
    ? matchFor(state, state.currentRound.challengeMatchId) : undefined;
  const ongoingChallengeMatchId = activeChallenge?.status === "playing" ? activeChallenge.id : undefined;
  delete state.currentRound;
  state.phase = "awaiting_players";
  startNextLegacyRound(state, now, ongoingChallengeMatchId);
}
function resolveOneTrueKingRound(state: CompetitiveState, championship: CompetitiveMatch, now: number) {
  const champWinner = championship.teams[championship.winner!] as [string, string];
  const champLoser = championship.teams[1 - championship.winner!] as [string, string];
  const challengeWinner = state.pendingChallengeWinners;
  if (!challengeWinner) throw new Error("The next challengers are missing.");

  // The first Challenge Court winners remain the next challengers. A follow-up game
  // may run while Championship Court is active, but its players return to the queue.
  addWaiting(state, champLoser, now);

  if (championship.round === 1) {
    holdPlayers(state, [...champWinner, ...challengeWinner]);
    state.titleContenders = [...champWinner, ...challengeWinner] as [string, string, string, string];
  } else if (championship.round === 2) {
    holdPlayers(state, [...champWinner, ...challengeWinner]);
    state.coKings = [...champWinner];
    state.titleContenders = [...champWinner, ...challengeWinner] as [string, string, string, string];
  } else if (championship.round === 3) {
    const coKings = state.coKings;
    const king = champWinner.find((id) => coKings?.includes(id));
    const defeatedCoKing = champLoser.find((id) => coKings?.includes(id));
    if (!king || !defeatedCoKing) throw new Error("The coronation match must include both co-kings.");
    const kingPartner = champWinner.find((id) => id !== king)!;
    holdPlayers(state, [...champWinner, ...challengeWinner]);
    const crownedPlayer = playerFor(state, king);
    if (crownedPlayer) crownedPlayer.kingWins = (crownedPlayer.kingWins || 0) + 1;
    state.kingId = king;
    state.kingPreviousPartnerId = kingPartner;
    state.kingVictories = 1;
    if ((state.longestKingVictories || 0) < 1) {
      state.longestKingId = king;
      state.longestKingVictories = 1;
    }
    state.titleContenders = [...champWinner, ...challengeWinner] as [string, string, string, string];
    delete state.coKings;
  } else {
    const kingId = state.kingId;
    const previousPartnerId = state.kingPreviousPartnerId;
    if (!kingId || !previousPartnerId) throw new Error("The current King or previous partner is missing.");
    const winnerHasKing = champWinner.includes(kingId);
    const winnerHasPreviousPartner = champWinner.includes(previousPartnerId);
    if (!winnerHasKing && !winnerHasPreviousPartner) throw new Error("The winning team must include the King or their previous partner.");
    const newKingId = winnerHasKing ? kingId : previousPartnerId;
    const newPreviousPartnerId = champWinner.find((id) => id !== newKingId)!;
    holdPlayers(state, [...champWinner, ...challengeWinner]);
    if (winnerHasKing) {
      state.kingVictories = (state.kingVictories || 1) + 1;
      const defendingKing = playerFor(state, kingId);
      if (defendingKing) defendingKing.kingWins = (defendingKing.kingWins || 0) + 1;
    } else {
      state.kingVictories = 1;
      const newlyCrownedKing = playerFor(state, previousPartnerId);
      if (newlyCrownedKing) newlyCrownedKing.kingWins = (newlyCrownedKing.kingWins || 0) + 1;
    }
    if (state.kingVictories > (state.longestKingVictories || 0)) {
      state.longestKingId = newKingId;
      state.longestKingVictories = state.kingVictories;
    }
    state.kingId = newKingId;
    state.kingPreviousPartnerId = newPreviousPartnerId;
    state.titleContenders = [...champWinner, ...challengeWinner] as [string, string, string, string];
  }
  const activeChallenge = state.currentRound?.challengeMatchId
    ? matchFor(state, state.currentRound.challengeMatchId) : undefined;
  const ongoingChallengeMatchId = activeChallenge?.status === "playing" ? activeChallenge.id : undefined;
  delete state.currentRound;
  delete state.pendingChallengeWinners;
  state.phase = "awaiting_players";
  startNextOneTrueKingRound(state, now, ongoingChallengeMatchId);
}
function resolveRound(state: CompetitiveState, now: number) {
  if (!state.currentRound) return;
  const championship = matchFor(state, state.currentRound.championshipMatchId);
  if (!championship || championship.status !== "completed" || championship.winner === undefined ||
      !state.pendingChallengeWinners) return;
  if (state.oneTrueKing === true) resolveOneTrueKingRound(state, championship, now);
  else resolveLegacyRound(state, championship, now);
}

export function applyCompetitiveAction(input: CompetitiveState, action: CompetitiveAction, now = Date.now()): CompetitiveState {
  const state = clone(input);
  initializeKingWinCounts(state);
  const requirePlayer = (id: string) => { const player = playerFor(state, id); if (!player) throw new Error("Player not found."); return player; };
  switch (action.type) {
    case "addPlayers": {
      if (state.phase === "ended") throw new Error("This Competitive session has ended.");
      const names = action.names.map((name) => name.trim()).filter(Boolean);
      if (!names.length) throw new Error("Add at least one player name.");
      if (state.players.length + names.length > 100) throw new Error("A session can hold up to 100 checked-in players.");
      names.forEach((name, index) => {
        if (name.length > 60) throw new Error("Player names must be 60 characters or fewer.");
        const player: CompetitivePlayer = { id: crypto.randomUUID(), memberId: action.memberIds?.[index] || undefined,
          name, photo: action.photos?.[index] || undefined, status: "waiting", kingWins: 0, joinedAt: now, waitingSince: now };
        state.players.push(player); state.queue.push(player.id);
      });
      if (state.currentRound && !state.currentRound.challengeMatchId) startWaitingChallengeCourt(state, now);
      else if (state.phase === "awaiting_players") startNextRound(state, now);
      break;
    }
    case "linkPlayers": {
      if (state.oneTrueKing === true) throw new Error("Player links are disabled in One True King mode.");
      const first = requirePlayer(action.firstId), second = requirePlayer(action.secondId);
      if (first.id === second.id) throw new Error("Choose two different players.");
      if (first.status !== "waiting" || second.status !== "waiting" || !state.queue.includes(first.id) || !state.queue.includes(second.id))
        throw new Error("Both players must be in the waiting queue.");
      if (first.linkedPartnerId || second.linkedPartnerId) throw new Error("Unlink an existing partnership first.");
      first.linkedPartnerId = second.id; second.linkedPartnerId = first.id;
      break;
    }
    case "unlinkPlayer": {
      const player = requirePlayer(action.playerId);
      if (!player.linkedPartnerId) throw new Error("This player has no linked partner.");
      const partner = requirePlayer(player.linkedPartnerId);
      delete player.linkedPartnerId; delete partner.linkedPartnerId;
      if (state.currentRound && !state.currentRound.challengeMatchId) startWaitingChallengeCourt(state, now);
      else if (state.phase === "awaiting_players") startNextRound(state, now);
      break;
    }
    case "setOneTrueKing": {
      if (state.phase !== "waiting") throw new Error("One True King can only be changed before the session starts.");
      state.oneTrueKing = action.enabled;
      if (action.enabled) for (const player of state.players) delete player.linkedPartnerId;
      break;
    }
    case "start": {
      if (state.phase !== "waiting") throw new Error("Competitive has already started.");
      const first = takeFour(state.queue, state.players);
      const second = first ? takeFour(first.queue, state.players) : null;
      if (!first || !second) throw new Error("Eight eligible players are needed to start both courts.");
      state.queue = second.queue; state.roundNumber = 1;
      const championshipTeams = state.oneTrueKing === true ? makeFreshTeams(first.ids, state.players) : makeTeams(first.ids, state.players);
      const challengeTeams = state.oneTrueKing === true ? makeFreshTeams(second.ids, state.players) : makeTeams(second.ids, state.players);
      const championship = createMatch(state, "championship", championshipTeams, now);
      const challenge = createMatch(state, "challenge", challengeTeams, now);
      state.currentRound = { championshipMatchId: championship.id, challengeMatchId: challenge.id };
      state.phase = "active";
      break;
    }
    case "finishMatch": {
      const match = matchFor(state, action.matchId);
      if (!match || match.status !== "playing") throw new Error("This match is no longer active.");
      if (!state.currentRound || ![state.currentRound.championshipMatchId, state.currentRound.challengeMatchId].includes(match.id))
        throw new Error("This match is not part of the current round.");
      const { scoreA, scoreB } = action;
      if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0 || scoreA > 99 || scoreB > 99 || scoreA === scoreB)
        throw new Error("Enter two different whole-number scores between 0 and 99.");
      match.scoreA = scoreA; match.scoreB = scoreB; match.winner = scoreA > scoreB ? 0 : 1;
      match.status = "completed"; match.endedAt = now;
      // Release Challenge Court losers immediately and hold its winners as the
      // next challengers while the Championship Court finishes its match.
      if (match.court === "challenge") {
        if (!state.pendingChallengeWinners) {
          const challengeWinner = match.teams[match.winner!] as [string, string];
          const challengeLoser = match.teams[1 - match.winner!];
          state.pendingChallengeWinners = [...challengeWinner];
          addWaiting(state, challengeLoser, now);
          holdPlayers(state, challengeWinner);

          // Start one fresh Challenge Court game from the queue. Its result cannot
          // replace the challengers already waiting for Championship Court.
          const championship = matchFor(state, state.currentRound.championshipMatchId);
          const nextGroup = championship?.status === "playing" ? takeFour(state.queue, state.players) : null;
          if (nextGroup) {
            state.queue = nextGroup.queue;
            const nextChallenge = createMatch(state, "challenge", state.oneTrueKing === true
              ? makeFreshTeams(nextGroup.ids, state.players) : makeTeams(nextGroup.ids, state.players), now);
            state.currentRound.challengeMatchId = nextChallenge.id;
          } else {
            delete state.currentRound.challengeMatchId;
          }
        } else {
          // Do not accumulate another set of waiting challengers or start another game.
          returnChallengePlayers(state, match, now);
        }
      }
      resolveRound(state, now);
      break;
    }
    case "endSession": {
      if (state.phase === "ended") break;
      state.phase = "ended"; state.endedAt = now; delete state.currentRound;
      for (const player of state.players) if (player.status === "playing" || player.status === "held") {
        player.status = "waiting";
        player.waitingSince = now;
      }
      state.queue = state.players.filter((player) => player.status === "waiting").map((player) => player.id);
      break;
    }
  }
  state.revision += 1; state.updatedAt = now;
  return state;
}
