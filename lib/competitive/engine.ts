import type { CompetitiveAction, CompetitiveMatch, CompetitivePlayer, CompetitiveState } from "./types";

export function createCompetitiveState(sessionId: string, title: string, now = Date.now()): CompetitiveState {
  return { sessionId, title, phase: "waiting", revision: 0, createdAt: now, updatedAt: now,
    players: [], queue: [], matches: [], roundNumber: 0 };
}
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const playerFor = (state: CompetitiveState, id: string) => state.players.find((player) => player.id === id);
const matchFor = (state: CompetitiveState, id: string) => state.matches.find((match) => match.id === id);

function takeFour(queue: string[], players: CompetitivePlayer[]): { ids: string[]; queue: string[] } | null {
  const byId = new Map(players.map((player) => [player.id, player]));
  const selected: string[] = [];
  for (const id of queue) {
    if (selected.includes(id)) continue;
    const player = byId.get(id);
    if (!player || player.status !== "waiting") continue;
    if (player.linkedPartnerId) {
      const partner = byId.get(player.linkedPartnerId);
      if (!partner || partner.status !== "waiting" || !queue.includes(partner.id)) continue;
      if (selected.length + 2 > 4) continue;
      selected.push(id, partner.id);
    } else {
      if (selected.length === 4) break;
      selected.push(id);
    }
    if (selected.length === 4) break;
  }
  if (selected.length !== 4) return null;
  const used = new Set(selected);
  return { ids: selected, queue: queue.filter((id) => !used.has(id)) };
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
function createMatch(state: CompetitiveState, court: CompetitiveMatch["court"], teams: [string[], string[]], now: number) {
  const match: CompetitiveMatch = { id: crypto.randomUUID(), round: state.roundNumber, court, teams, status: "playing", startedAt: now };
  state.matches.push(match);
  for (const id of teams.flat()) { const player = playerFor(state, id); if (player) player.status = "playing"; }
  return match;
}
function startNextRound(state: CompetitiveState, now: number) {
  if (!state.defendingPair || !state.challengerPair) { state.phase = "awaiting_players"; return; }
  const group = takeFour(state.queue, state.players);
  if (!group) { state.phase = "awaiting_players"; return; }
  state.queue = group.queue;
  state.roundNumber += 1;
  const championship = createMatch(state, "championship", [state.defendingPair, state.challengerPair], now);
  const challenge = createMatch(state, "challenge", makeTeams(group.ids, state.players), now);
  state.currentRound = { championshipMatchId: championship.id, challengeMatchId: challenge.id };
  state.phase = "active";
}
function resolveRound(state: CompetitiveState, now: number) {
  if (!state.currentRound) return;
  const championship = matchFor(state, state.currentRound.championshipMatchId);
  const challenge = matchFor(state, state.currentRound.challengeMatchId);
  if (!championship || !challenge || championship.status !== "completed" || challenge.status !== "completed" ||
      championship.winner === undefined || challenge.winner === undefined) return;
  const champWinner = championship.teams[championship.winner] as [string, string];
  const challengeWinner = challenge.teams[challenge.winner] as [string, string];
  const losers = [championship.teams[1 - championship.winner], challenge.teams[1 - challenge.winner]];
  for (const team of losers) for (const id of team) {
    const player = playerFor(state, id);
    if (player && player.status !== "checkedOut") { player.status = "waiting"; if (!state.queue.includes(id)) state.queue.push(id); }
  }
  for (const id of [...champWinner, ...challengeWinner]) { const player = playerFor(state, id); if (player) player.status = "held"; }
  state.defendingPair = [...champWinner];
  state.challengerPair = [...challengeWinner];
  delete state.currentRound;
  state.phase = "awaiting_players";
  startNextRound(state, now);
}

export function applyCompetitiveAction(input: CompetitiveState, action: CompetitiveAction, now = Date.now()): CompetitiveState {
  const state = clone(input);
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
          name, photo: action.photos?.[index] || undefined, status: "waiting", joinedAt: now };
        state.players.push(player); state.queue.push(player.id);
      });
      if (state.phase === "awaiting_players") startNextRound(state, now);
      break;
    }
    case "linkPlayers": {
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
      if (state.phase === "awaiting_players") startNextRound(state, now);
      break;
    }
    case "start": {
      if (state.phase !== "waiting") throw new Error("Competitive has already started.");
      const first = takeFour(state.queue, state.players);
      const second = first ? takeFour(first.queue, state.players) : null;
      if (!first || !second) throw new Error("Eight eligible players are needed to start both courts.");
      state.queue = second.queue; state.roundNumber = 1;
      const championship = createMatch(state, "championship", makeTeams(first.ids, state.players), now);
      const challenge = createMatch(state, "challenge", makeTeams(second.ids, state.players), now);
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
      resolveRound(state, now);
      break;
    }
    case "endSession": {
      if (state.phase === "ended") break;
      state.phase = "ended"; state.endedAt = now; delete state.currentRound;
      for (const player of state.players) if (player.status === "playing" || player.status === "held") player.status = "waiting";
      state.queue = state.players.filter((player) => player.status === "waiting").map((player) => player.id);
      break;
    }
  }
  state.revision += 1; state.updatedAt = now;
  return state;
}
