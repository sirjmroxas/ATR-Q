import { sqliteTable, text, integer, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
export const sessions=sqliteTable('sessions',{id:text('id').primaryKey(),owner:text('owner').notNull(),payload:text('payload').notNull(),revision:integer('revision').notNull().default(0),createdAt:integer('created_at').notNull(),deletedAt:integer('deleted_at')});
export const tokens=sqliteTable('admin_tokens',{hash:text('hash').primaryKey(),sessionId:text('session_id'),expiresAt:integer('expires_at').notNull()});
export const attempts=sqliteTable('login_attempts',{id:text('id').primaryKey(),count:integer('count').notNull().default(0),resetAt:integer('reset_at').notNull()});
export const members=sqliteTable('members',{id:text('id').primaryKey(),name:text('name').notNull(),displayName:text('display_name'),photo:text('photo'),showOnCheckin:integer('show_on_checkin').notNull().default(1),pin:text('pin').notNull(),createdAt:integer('created_at').notNull()});
export const playerIdentityMappings=sqliteTable('player_identity_mappings',{
 id:text('id').primaryKey(),
 sessionId:text('session_id').notNull(),
 guestPlayerId:text('guest_player_id').notNull(),
 memberId:text('member_id').notNull(),
 createdAt:integer('created_at').notNull(),
 createdBy:text('created_by').notNull(),
 undoneAt:integer('undone_at'),
 undoneBy:text('undone_by'),
},table=>[
 uniqueIndex('player_identity_mappings_active_unique').on(table.sessionId,table.guestPlayerId).where(sql`${table.undoneAt} IS NULL`),
 index('player_identity_mappings_member_idx').on(table.memberId),
]);
export const triviaSnapshots=sqliteTable('trivia_snapshots',{
 id:text('id').primaryKey(),
 payload:text('payload').notNull(),
 updatedAt:integer('updated_at').notNull(),
});

export const competitiveSessions=sqliteTable('competitive_sessions',{
 sessionId:text('session_id').primaryKey().references(()=>sessions.id,{onDelete:'cascade'}),
 payload:text('payload').notNull(),
 revision:integer('revision').notNull().default(0),
 updatedAt:integer('updated_at').notNull(),
});
