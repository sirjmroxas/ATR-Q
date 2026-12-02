CREATE TABLE `player_identity_mappings` (
  `id` text PRIMARY KEY NOT NULL,
  `session_id` text NOT NULL,
  `guest_player_id` text NOT NULL,
  `member_id` text NOT NULL,
  `created_at` integer NOT NULL,
  `created_by` text NOT NULL,
  `undone_at` integer,
  `undone_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `player_identity_mappings_active_unique`
ON `player_identity_mappings` (`session_id`, `guest_player_id`)
WHERE `undone_at` IS NULL;
--> statement-breakpoint
CREATE INDEX `player_identity_mappings_member_idx`
ON `player_identity_mappings` (`member_id`);
