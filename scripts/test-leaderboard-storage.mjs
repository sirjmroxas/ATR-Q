import assert from 'node:assert/strict';
import { createStoredContribution } from '../lib/leaderboard-storage.ts';

const completedAt = 1800000000000;
const createdAt = completedAt - 7200000;
const identityMappings = {
  'guest-alice': 'member-alice',
  'guest-carol': 'member-carol',
  'guest-dan': 'member-dan',
};

const contribution = createStoredContribution({
  sessionKey: `session-123:${createdAt}`,
  sessionId: 'session-123',
  completedAt,
  title: 'Saturday Open Play',
  players: [{
    id: 'guest-alice',
    name: 'Alice',
    skill: '3.0',
    status: 'checkedOut',
    games: 2,
    waitSince: createdAt,
    missed: 0,
    joinedAt: createdAt,
  }],
  history: [
    {
      id: 'game-1',
      court: 'Court 1',
      teams: [['guest-alice', 'guest-bob'], ['guest-carol', 'guest-dan']],
      names: [['Alice', 'Bob'], ['Carol', 'Dan']],
      memberIds: [['', 'member-bob'], ['', '']],
      endedAt: completedAt - 1000,
      duration: 700000,
      score: '11-7',
      reason: 'Game completed',
      winner: 0,
    },
    {
      id: 'game-2',
      court: 'Court 1',
      teams: [['guest-alice', 'guest-bob'], ['guest-carol', 'guest-dan']],
      names: [['Alice', 'Bob'], ['Carol', 'Dan']],
      memberIds: [['', 'member-bob'], ['', '']],
      endedAt: completedAt,
      duration: 600000,
      score: '8-6',
      reason: '13-minute cap',
      winner: 1,
    },
    {
      id: 'game-3',
      court: 'Court 1',
      teams: [['guest-alice', 'guest-bob'], ['guest-carol', 'guest-dan']],
      names: [['Alice', 'Bob'], ['Carol', 'Dan']],
      memberIds: [['', 'member-bob'], ['', '']],
      endedAt: completedAt,
      duration: 10000,
      score: '0-0',
      reason: 'Early rotation',
    },
  ],
}, identityMappings);

assert.equal(contribution.identitySessionId, 'session-123');
assert.equal(contribution.createdAt, createdAt);
assert.equal(contribution.completedAt, completedAt);
assert.equal(contribution.title, 'Saturday Open Play');
assert.equal(contribution.players[0].memberId, 'member-alice');
assert.equal(contribution.history.length, 2);
assert.deepEqual(contribution.history[0].memberIds, [
  ['member-alice', 'member-bob'],
  ['member-carol', 'member-dan'],
]);
assert.deepEqual(contribution.history[1].memberIds, [
  ['member-alice', 'member-bob'],
  ['member-carol', 'member-dan'],
]);

console.log('Leaderboard contribution extraction and identity mapping passed.');
