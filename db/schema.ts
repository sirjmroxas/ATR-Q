import { sqliteTable, text, integer, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  payload: text('payload').notNull(),
  revision: integer('revision').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  deletedAt: integer('deleted_at'),
});

export const tokens = sqliteTable('admin_tokens', {
  hash: text('hash').primaryKey(),
  sessionId: text('session_id'),
  expiresAt: integer('expires_at').notNull(),
});

export const attempts = sqliteTable('login_attempts', {
  id: text('id').primaryKey(),
  count: integer('count').notNull().default(0),
  resetAt: integer('reset_at').notNull(),
});

export const members = sqliteTable('members', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  displayName: text('display_name'),
  photo: text('photo'),
  showOnCheckin: integer('show_on_checkin').notNull().default(1),
  pin: text('pin').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const playerIdentityMappings = sqliteTable('player_identity_mappings', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  guestPlayerId: text('guest_player_id').notNull(),
  memberId: text('member_id').notNull(),
  createdAt: integer('created_at').notNull(),
  createdBy: text('created_by').notNull(),
  undoneAt: integer('undone_at'),
  undoneBy: text('undone_by'),
}, table => [
  uniqueIndex('player_identity_mappings_active_unique').on(table.sessionId, table.guestPlayerId).where(sql`${table.undoneAt} IS NULL`),
  index('player_identity_mappings_member_idx').on(table.memberId),
]);

export const triviaSnapshots = sqliteTable('trivia_snapshots', {
  id: text('id').primaryKey(),
  payload: text('payload').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const competitiveSessions = sqliteTable('competitive_sessions', {
  sessionId: text('session_id').primaryKey().references(() => sessions.id, { onDelete: 'cascade' }),
  payload: text('payload').notNull(),
  revision: integer('revision').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const leaderboardSeasons = sqliteTable('leaderboard_seasons', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  startsAt: integer('starts_at').notNull(),
  endsAt: integer('ends_at'),
  status: text('status').notNull().default('upcoming'),
  createdAt: integer('created_at').notNull(),
}, table => [
  uniqueIndex('leaderboard_seasons_name_unique').on(table.name),
  index('leaderboard_seasons_status_idx').on(table.status),
]);

export const leaderboardProcessing = sqliteTable('leaderboard_processing', {
  sessionKey: text('session_key').primaryKey(),
  sourceSessionId: text('source_session_id').notNull(),
  sourceVersion: text('source_version').notNull(),
  seasonId: text('season_id').references(() => leaderboardSeasons.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('pending'),
  processedAt: integer('processed_at'),
  processedBy: text('processed_by'),
  error: text('error'),
  updatedAt: integer('updated_at').notNull(),
}, table => [
  index('leaderboard_processing_status_idx').on(table.status),
  index('leaderboard_processing_source_idx').on(table.sourceSessionId),
]);

export const sessionLeaderboardContributions = sqliteTable('session_leaderboard_contributions', {
  sessionKey: text('session_key').primaryKey(),
  sourceSessionId: text('source_session_id').notNull(),
  seasonId: text('season_id').references(() => leaderboardSeasons.id, { onDelete: 'set null' }),
  completedAt: integer('completed_at').notNull(),
  contributionData: text('contribution_data').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, table => [
  index('session_leaderboard_contributions_season_idx').on(table.seasonId, table.completedAt),
  index('session_leaderboard_contributions_source_idx').on(table.sourceSessionId),
]);

export const leaderboardEntries = sqliteTable('leaderboard_entries', {
  id: text('id').primaryKey(),
  scopeType: text('scope_type').notNull(),
  seasonId: text('season_id').references(() => leaderboardSeasons.id, { onDelete: 'cascade' }),
  leaderboardType: text('leaderboard_type').notNull(),
  subjectKey: text('subject_key').notNull(),
  rank: integer('rank'),
  statsData: text('stats_data').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, table => [
  uniqueIndex('leaderboard_entries_scope_subject_unique').on(table.scopeType, sql`COALESCE(${table.seasonId}, '')`, table.leaderboardType, table.subjectKey),
  index('leaderboard_entries_scope_type_idx').on(table.scopeType, table.seasonId, table.leaderboardType, table.rank),
]);
