export type CompetitivePlayer = {
  id: string; memberId?: string; name: string; photo?: string;
  status: "waiting" | "playing" | "held" | "checkedOut";
  kingWins?: number;
  linkedPartnerId?: string; lastPartnerId?: string; joinedAt: number; waitingSince?: number;
};
export type CompetitiveMatch = {
  id: string; round: number; court: "championship" | "challenge";
  teams: [string[], string[]]; status: "playing" | "completed";
  startedAt: number; endedAt?: number; scoreA?: number; scoreB?: number; winner?: 0 | 1;
};
export type CompetitivePhase = "waiting" | "active" | "awaiting_players" | "ended";
export type CompetitiveState = {
  sessionId: string; title: string; phase: CompetitivePhase; revision: number;
  createdAt: number; updatedAt: number; endedAt?: number;
  players: CompetitivePlayer[]; queue: string[]; matches: CompetitiveMatch[];
  roundNumber: number; currentRound?: { championshipMatchId: string; challengeMatchId?: string };
  pendingChallengeWinners?: [string, string];
  defendingPair?: [string, string]; challengerPair?: [string, string];
  oneTrueKing?: boolean;
  titleContenders?: [string, string, string, string];
  coKings?: [string, string];
  kingId?: string;
  kingPreviousPartnerId?: string;
  kingVictories?: number;
  longestKingId?: string;
  longestKingVictories?: number;
};
export type CompetitiveAction =
  | { type: "addPlayers"; names: string[]; memberIds?: string[]; photos?: string[] }
  | { type: "linkPlayers"; firstId: string; secondId: string }
  | { type: "unlinkPlayer"; playerId: string }
  | { type: "setOneTrueKing"; enabled: boolean }
  | { type: "start" }
  | { type: "finishMatch"; matchId: string; scoreA: number; scoreB: number }
  | { type: "endSession" };
