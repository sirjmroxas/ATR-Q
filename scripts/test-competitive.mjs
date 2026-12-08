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
legacy = finishRound(legacy, 0, 0, now + 4);
assert.equal(legacy.roundNumber, 2);
assert.equal(legacy.phase, "active");
assert.equal(legacy.queue.length, 4);
legacy = finishRound(legacy, 1, 0, now + 7);
assert.equal(legacy.roundNumber, 3);
assert.ok(legacy.defendingPair);
assert.ok(legacy.challengerPair);

// One True King: opening winners qualify, Round 2 establishes co-kings,
// Round 3 crowns one of them, and subsequent wins rotate the former partner.
let state = createCompetitiveState("one-true-king", "One True King test", now);
state = applyCompetitiveAction(state, { type: "addPlayers", names: Array.from({ length: 24 }, (_, i) => "Player " + (i + 1)) }, now + 1);
state = applyCompetitiveAction(state, { type: "start" }, now + 2);
assert.equal(state.roundNumber, 1);
const opening = state.currentRound;
const openingChamp = state.matches.find((match) => match.id === opening.championshipMatchId);
const openingChallenge = state.matches.find((match) => match.id === opening.challengeMatchId);
const openingChampWinner = openingChamp.teams[0];
const openingChallengeWinner = openingChallenge.teams[1];
state = finishRound(state, 0, 1, now + 3);
assert.equal(state.roundNumber, 2);
assert.equal(state.kingId, undefined, "no King is shown during Round 2");
const qualification = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
assert.ok(qualification.teams.every((team) => team.some((id) => openingChampWinner.includes(id)) && team.some((id) => openingChallengeWinner.includes(id))),
  "Round 2 crosses the two opening-court winning pairs");
state = finishRound(state, 1, 0, now + 6);
assert.equal(state.roundNumber, 3);
const coKings = state.coKings;
assert.equal(coKings.length, 2);
const coronation = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
assert.ok(coronation.teams[0].some((id) => coKings.includes(id)));
assert.ok(coronation.teams[1].some((id) => coKings.includes(id)));
assert.notEqual(coronation.teams[0].find((id) => coKings.includes(id)), coronation.teams[1].find((id) => coKings.includes(id)));
state = finishRound(state, 0, 1, now + 9);
const firstKing = coKings[0];
assert.equal(state.kingId, firstKing);
assert.equal(state.kingPreviousPartnerId, coKings[1]);
assert.equal(state.kingVictories, 1, "coronation is the King's first victory");
assert.equal(state.roundNumber, 4);
let titleMatch = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
assert.ok(titleMatch.teams[0].includes(state.kingId));
assert.ok(titleMatch.teams[1].includes(state.kingPreviousPartnerId));
const previousKingPartner = state.kingPreviousPartnerId;
state = finishRound(state, 0, 0, now + 12);
assert.equal(state.kingId, firstKing, "the King retains the crown after a successful defense");
assert.equal(state.kingVictories, 2);
assert.equal(state.kingPreviousPartnerId, titleMatch.teams[0].find((id) => id !== firstKing));
assert.notEqual(state.kingPreviousPartnerId, previousKingPartner, "the next opponent is the partner from the latest victory");
titleMatch = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
assert.ok(titleMatch.teams[0].includes(state.kingId));
assert.ok(titleMatch.teams[1].includes(state.kingPreviousPartnerId));
const newKing = state.kingPreviousPartnerId;
const crownChangeMatch = state.matches.find((match) => match.id === state.currentRound.championshipMatchId);
state = finishRound(state, 1, 1, now + 15);
assert.equal(state.kingId, newKing, "the former partner takes the crown after winning");
assert.equal(state.kingVictories, 1, "a newly crowned King starts with their coronation victory");
assert.equal(state.kingPreviousPartnerId, crownChangeMatch.teams[1].find((id) => id !== newKing));

// Linked players still enter the queue together, but One True King rotates partners on court.
let linked = createCompetitiveState("linked", "Linked test", now);
linked = applyCompetitiveAction(linked, { type: "setOneTrueKing", enabled: false }, now + 1);
linked = applyCompetitiveAction(linked, { type: "addPlayers", names: ["A", "B", "C", "D", "E", "F", "G", "H"] }, now + 2);
const [a, b] = linked.players;
linked = applyCompetitiveAction(linked, { type: "linkPlayers", firstId: a.id, secondId: b.id }, now + 3);
assert.equal(linked.players[0].linkedPartnerId, linked.players[1].id);
assert.equal(linked.players[1].linkedPartnerId, linked.players[0].id);
linked = applyCompetitiveAction(linked, { type: "start" }, now + 4);
const linkedOpening = linked.matches.find((match) => match.court === "championship");
assert.ok(linkedOpening.teams.some((team) => team.includes(a.id) && team.includes(b.id)), "legacy linked players remain on the same team");
linked = applyCompetitiveAction(linked, { type: "unlinkPlayer", playerId: a.id }, now + 5);
assert.equal(linked.players[0].linkedPartnerId, undefined);
assert.equal(linked.players[1].linkedPartnerId, undefined);
assert.throws(() => applyCompetitiveAction(state, { type: "finishMatch", matchId: "missing", scoreA: 11, scoreB: 8 }, now + 20), /no longer active/);
console.log("Competitive engine checks passed.");
