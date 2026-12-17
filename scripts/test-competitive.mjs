import assert from "node:assert/strict";
import { applyCompetitiveAction, createCompetitiveState } from "../lib/competitive/engine.ts";
const now = 1_800_000_000_000;
const finishRound = (input, championshipWinner = 0, challengeWinner = 0, timestamp = now) => {
  let state = input;
  const current = state.currentRound;
  assert.ok(current, "a round should be active");
  const finish = (matchId, winner, offset) => applyCompetitiveAction(state, {
    type: "finishMatch", matchId,
    scoreA: winner === 0 ? 11 : 8,
    scoreB: winner === 0 ? 8 : 11,
  }, timestamp + offset);
  state = finish(current.championshipMatchId, championshipWinner, 1);
  assert.equal(state.currentRound?.championshipMatchId, current.championshipMatchId, "the first court waits for the round barrier");
  state = finish(current.challengeMatchId, challengeWinner, 2);
  return state;
};

// The original team-based mode remains available and keeps its existing progression.
let legacy = createCompetitiveState("legacy", "Legacy test", now);
assert.equal(legacy.oneTrueKing, true, "One True King is the default");
legacy = applyCompetitiveAction(legacy, { type: "setOneTrueKing", enabled: false }, now + 1);
legacy = applyCompetitiveAction(legacy, { type: "addPlayers", names: Array.from({ length: 12 }, (_, i) => "Legacy " + (i + 1)) }, now + 2);
legacy = applyCompetitiveAction(legacy, { type: "start" }, now + 3);
assert.equal(legacy.phase, "active");
assert.equal(legacy.roundNumber, 1);
assert.equal(legacy.queue.length, 4);
assert.ok(legacy.players.filter((player) => legacy.queue.includes(player.id)).every((player) => player.waitingSince === now + 2),
  "newly checked-in players start their waiting clock immediately");
assert.ok(legacy.matches.filter((match) => match.status === "playing").every((match) => match.startedAt === now + 3),
  "each live court records its own match start time");
assert.ok(legacy.matches.filter((match) => match.status === "playing").flatMap((match) => match.teams.flat())
  .every((id) => legacy.players.find((player) => player.id === id).waitingSince === undefined),
  "players leave the waiting clock when they go on court");
const firstRoundLosers = legacy.matches.filter((match) => match.status === "playing").flatMap((match) => match.teams[1]);
legacy = finishRound(legacy, 0, 0, now + 4);
assert.equal(legacy.roundNumber, 2);
assert.equal(legacy.phase, "active");
assert.ok(firstRoundLosers.every((id) => legacy.players.find((player) => player.id === id).waitingSince === now + 6),
  "players returning from a completed round receive a fresh waiting start time");
assert.ok(legacy.players.filter((player) => player.status === "waiting" && !firstRoundLosers.includes(player.id))
  .every((player) => player.waitingSince === now + 2),
  "players who were already waiting keep their original waiting start time");
assert.equal(legacy.queue.length, 4);
legacy = finishRound(legacy, 1, 0, now + 7);
assert.equal(legacy.roundNumber, 3);
assert.ok(legacy.defendingPair);
assert.ok(legacy.challengerPair);

// Challenge Court can finish first: its winners wait visibly while its losers rejoin
// the queue; Championship progression remains blocked until the title match ends.
let staggered = createCompetitiveState("staggered", "Staggered court test", now);
staggered = applyCompetitiveAction(staggered, { type: "addPlayers", names: Array.from({ length: 12 }, (_, i) => "Staggered " + (i + 1)) }, now + 1);
staggered = applyCompetitiveAction(staggered, { type: "start" }, now + 2);
const staggeredRound = staggered.currentRound;
const staggeredChallenge = staggered.matches.find((match) => match.id === staggeredRound.challengeMatchId);
const staggeredChampionship = staggered.matches.find((match) => match.id === staggeredRound.championshipMatchId);
const readyChallengers = staggeredChallenge.teams[1];
const releasedPlayers = staggeredChallenge.teams[0];
staggered = applyCompetitiveAction(staggered, {
  type: "finishMatch", matchId: staggeredChallenge.id, scoreA: 8, scoreB: 11,
}, now + 3);
assert.equal(staggered.roundNumber, 1, "Challenge Court finishing alone does not advance the round");
assert.equal(staggered.currentRound.championshipMatchId, staggeredChampionship.id, "Championship Court remains active");
assert.equal(staggered.matches.find((match) => match.id === staggeredChallenge.id).status, "completed");
assert.ok(readyChallengers.every((id) => staggered.players.find((player) => player.id === id).status === "held"),
  "Challenge Court winners are held as the next challengers");
assert.ok(releasedPlayers.every((id) => staggered.queue.includes(id)),
  "Challenge Court losers return to the queue immediately");
assert.ok(staggeredChampionship.teams.flat().every((id) => staggered.players.find((player) => player.id === id).status === "playing"),
  "Championship Court players remain on court");
assert.ok(staggered.currentRound.challengeMatchId !== staggeredChallenge.id, "a fresh Challenge Court game starts immediately when four queue players are available");
const followupChallenge = staggered.matches.find((match) => match.id === staggered.currentRound.challengeMatchId);
assert.equal(followupChallenge.status, "playing");
assert.ok(staggered.pendingChallengeWinners.every((id) => staggered.players.find((player) => player.id === id).status === "held"));
staggered = applyCompetitiveAction(staggered, {
  type: "finishMatch", matchId: followupChallenge.id, scoreA: 11, scoreB: 7,
}, now + 4);
assert.ok(followupChallenge.teams.flat().every((id) => staggered.queue.includes(id)), "follow-up Challenge Court players return to queue");
assert.equal(staggered.pendingChallengeWinners.join(","), readyChallengers.join(","), "follow-up winners do not replace the waiting challengers");
assert.equal(staggered.currentRound.challengeMatchId, followupChallenge.id, "no further Challenge Court game starts before Championship Court advances");
staggered = applyCompetitiveAction(staggered, {
  type: "finishMatch", matchId: staggeredChampionship.id, scoreA: 11, scoreB: 8,
}, now + 5);
assert.equal(staggered.roundNumber, 2, "the next round starts after both results are in");
assert.ok(readyChallengers.every((id) => staggered.matches.find((m) => m.id === staggered.currentRound.championshipMatchId).teams.flat().includes(id)),
  "the waiting Challenge Court winners are promoted when Championship Court finishes");

// Championship Court advances with the waiting challengers even when Challenge Court has no players.
let independent = createCompetitiveState("independent-courts", "Independent court test", now);
independent = applyCompetitiveAction(independent, { type: "addPlayers", names: Array.from({ length: 8 }, (_, i) => "Independent " + (i + 1)) }, now + 1);
independent = applyCompetitiveAction(independent, { type: "start" }, now + 2);
const independentOpening = independent.currentRound;
const independentChampionship = independent.matches.find((match) => match.id === independentOpening.championshipMatchId);
const independentChallenge = independent.matches.find((match) => match.id === independentOpening.challengeMatchId);
independent = applyCompetitiveAction(independent, {
  type: "finishMatch", matchId: independentChallenge.id, scoreA: 11, scoreB: 8,
}, now + 3);
const promotedChallengers = [...independent.pendingChallengeWinners];
independent = applyCompetitiveAction(independent, {
  type: "finishMatch", matchId: independentChampionship.id, scoreA: 11, scoreB: 8,
}, now + 4);
assert.equal(independent.roundNumber, 2, "Championship Court advances without four players for Challenge Court");
assert.ok(independent.currentRound?.championshipMatchId, "the next Championship Court match starts");
assert.equal(independent.currentRound?.challengeMatchId, undefined, "Challenge Court remains idle when the queue is short");
assert.equal(independent.matches.find((match) => match.id === independent.currentRound.championshipMatchId)?.status, "playing");
const independentChampionshipMatch = independent.matches.find((match) => match.id === independent.currentRound.championshipMatchId);
assert.ok(promotedChallengers.every((id) => independentChampionshipMatch.teams.flat().includes(id)),
  "the waiting challengers are promoted immediately");
independent = applyCompetitiveAction(independent, { type: "addPlayers", names: ["Independent 9", "Independent 10", "Independent 11", "Independent 12"] }, now + 5);
assert.ok(independent.currentRound?.challengeMatchId, "Challenge Court starts when four eligible players later join the queue");
assert.equal(independent.matches.find((match) => match.id === independent.currentRound.challengeMatchId)?.status, "playing");
assert.equal(independent.matches.find((match) => match.id === independent.currentRound.championshipMatchId)?.status, "playing",
  "starting Challenge Court does not interrupt Championship Court");

// One True King: winners from both courts advance; both losing teams return to queue.
let state = createCompetitiveState("one-true-king", "One True King test", now);
state = applyCompetitiveAction(state, { type: "addPlayers", names: Array.from({ length: 24 }, (_, i) => "Player " + (i + 1)) }, now + 1);
state = applyCompetitiveAction(state, { type: "start" }, now + 2);
assert.equal(state.roundNumber, 1);
const opening = state.currentRound;
const openingChamp = state.matches.find((match) => match.id === opening.championshipMatchId);
const openingChallenge = state.matches.find((match) => match.id === opening.challengeMatchId);
const openingChampWinner = openingChamp.teams[0];
const openingChallengeWinner = openingChallenge.teams[1];
const openingChampLoser = openingChamp.teams[1];
const openingChallengeLoser = openingChallenge.teams[0];
state = finishRound(state, 0, 1, now + 3);
assert.equal(state.roundNumber, 2);
assert.equal(state.kingId, undefined, "no King is shown during Round 2");
assert.ok(openingChampWinner.every((id) => state.matches.find((m) => m.id === state.currentRound.championshipMatchId).teams.flat().includes(id)));
assert.ok(openingChallengeWinner.every((id) => state.matches.find((m) => m.id === state.currentRound.championshipMatchId).teams.flat().includes(id)),
  "Round 2 promotes Challenge Court winners into Championship Court");
assert.ok([...openingChampLoser, ...openingChallengeLoser].every((id) => state.queue.includes(id)), "both opening-round losing teams return to queue");

const round2 = state.currentRound;
const round2Champ = state.matches.find((match) => match.id === round2.championshipMatchId);
const round2Challenge = state.matches.find((match) => match.id === round2.challengeMatchId);
const round2ChampWinner = round2Champ.teams[1];
const round2ChallengeWinner = round2Challenge.teams[0];
const round2ChallengeLoser = round2Challenge.teams[1];
state = finishRound(state, 1, 0, now + 6);
assert.equal(state.roundNumber, 3);
assert.equal(state.kingId, undefined, "no King is crowned until the coronation match finishes");
const coKings = state.coKings;
assert.equal(coKings.length, 2);
const coronation = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
assert.ok(coKings.every((id) => coronation.teams.flat().includes(id)));
assert.ok(round2ChallengeWinner.every((id) => coronation.teams.flat().includes(id)),
  "Round 2 Challenge Court winners are promoted into the coronation match");
assert.ok(coronation.teams.every((team) => team.some((id) => coKings.includes(id)) && team.some((id) => round2ChallengeWinner.includes(id))),
  "co-kings split and each receive a promoted Challenge Court partner");
assert.ok(round2ChallengeLoser.every((id) => state.queue.includes(id)), "Challenge Court losers return to queue");

const coronationChallenge = state.matches.find((match) => match.id === state.currentRound.challengeMatchId);
const coronationChallengeWinner = coronationChallenge.teams[1];
const coronationChallengeLoser = coronationChallenge.teams[0];
state = finishRound(state, 0, 1, now + 9);
const firstKing = coKings.find((id) => coronation.teams[0].includes(id));
assert.equal(state.kingId, firstKing);
assert.equal(state.kingVictories, 1, "coronation is the King's first victory");
assert.equal(state.players.find((player) => player.id === firstKing).kingWins, 1, "coronation counts as the new King's first session win");
assert.equal(state.longestKingId, firstKing, "the first crowned King starts the session reign record");
assert.equal(state.longestKingVictories, 1);
assert.equal(state.roundNumber, 4);
assert.ok(state.kingPreviousPartnerId && coronation.teams[0].includes(state.kingPreviousPartnerId));
let titleMatch = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
assert.ok(titleMatch.teams[0].includes(state.kingId));
assert.ok(titleMatch.teams[1].includes(state.kingPreviousPartnerId));
assert.ok(coronationChallengeWinner.every((id) => titleMatch.teams.flat().includes(id)),
  "the next Challenge Court winners are promoted alongside the Championship winners");
assert.ok(coronationChallengeLoser.every((id) => state.queue.includes(id)), "Challenge Court losers return to queue");

const previousKingPartner = state.kingPreviousPartnerId;
const round4Challenge = state.matches.find((match) => match.id === state.currentRound.challengeMatchId);
const round4ChallengeWinner = round4Challenge.teams[0];
const round4ChallengeLoser = round4Challenge.teams[1];
state = finishRound(state, 0, 0, now + 12);
assert.equal(state.kingId, firstKing, "the King retains the crown after a successful defense");
assert.equal(state.kingVictories, 2);
assert.equal(state.players.find((player) => player.id === firstKing).kingWins, 2, "successful defenses add to cumulative King Wins");
assert.equal(state.longestKingId, firstKing, "a successful defense updates the session record holder");
assert.equal(state.longestKingVictories, 2);
assert.equal(state.kingPreviousPartnerId, titleMatch.teams[0].find((id) => id !== firstKing));
assert.notEqual(state.kingPreviousPartnerId, previousKingPartner, "the next opponent is the partner from the latest victory");
titleMatch = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
assert.ok(titleMatch.teams[0].includes(state.kingId));
assert.ok(titleMatch.teams[1].includes(state.kingPreviousPartnerId));
assert.ok(round4ChallengeWinner.every((id) => titleMatch.teams.flat().includes(id)), "Challenge Court winners continue advancing");
assert.ok(round4ChallengeLoser.every((id) => state.queue.includes(id)), "Challenge Court losers continue returning to queue");

const newKing = state.kingPreviousPartnerId;
const crownChangeMatch = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
state = finishRound(state, 1, 1, now + 15);
assert.equal(state.kingId, newKing, "the former partner takes the crown after winning");
assert.equal(state.kingVictories, 1, "a newly crowned King starts with their coronation victory");
assert.equal(state.players.find((player) => player.id === newKing).kingWins, 1, "a new King receives their first cumulative King Win");
assert.equal(state.players.find((player) => player.id === firstKing).kingWins, 2, "the former King keeps their accumulated wins");
assert.equal(state.longestKingId, firstKing, "a new King does not erase a longer prior reign");
assert.equal(state.longestKingVictories, 2);
assert.equal(state.kingPreviousPartnerId, crownChangeMatch.teams[1].find((id) => id !== newKing));

// Player links remain available in legacy team mode, but are disabled and cleared in One True King.
let linked = createCompetitiveState("linked", "Linked test", now);
linked = applyCompetitiveAction(linked, { type: "setOneTrueKing", enabled: false }, now + 1);
linked = applyCompetitiveAction(linked, { type: "addPlayers", names: ["A", "B", "C", "D", "E", "F", "G", "H"] }, now + 2);
const [a, b] = linked.players;
linked = applyCompetitiveAction(linked, { type: "linkPlayers", firstId: a.id, secondId: b.id }, now + 3);
assert.equal(linked.players[0].linkedPartnerId, linked.players[1].id);
assert.equal(linked.players[1].linkedPartnerId, linked.players[0].id);
linked = applyCompetitiveAction(linked, { type: "setOneTrueKing", enabled: true }, now + 4);
assert.equal(linked.players[0].linkedPartnerId, undefined, "enabling One True King clears existing links");
assert.equal(linked.players[1].linkedPartnerId, undefined, "both sides of an existing link are cleared");
assert.throws(() => applyCompetitiveAction(linked, { type: "linkPlayers", firstId: a.id, secondId: b.id }, now + 5), /disabled in One True King/);
linked = applyCompetitiveAction(linked, { type: "setOneTrueKing", enabled: false }, now + 6);
linked = applyCompetitiveAction(linked, { type: "linkPlayers", firstId: a.id, secondId: b.id }, now + 7);
linked = applyCompetitiveAction(linked, { type: "start" }, now + 8);
const linkedOpening = linked.matches.find((match) => match.court === "championship");
assert.ok(linkedOpening.teams.some((team) => team.includes(a.id) && team.includes(b.id)), "legacy linked players remain on the same team");
linked = applyCompetitiveAction(linked, { type: "unlinkPlayer", playerId: a.id }, now + 9);
assert.equal(linked.players[0].linkedPartnerId, undefined);
assert.equal(linked.players[1].linkedPartnerId, undefined);
assert.throws(() => applyCompetitiveAction(state, { type: "finishMatch", matchId: "missing", scoreA: 11, scoreB: 8 }, now + 20), /no longer active/);
console.log("Competitive engine checks passed.");
