CREATE TABLE `leaderboard_seasons` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `starts_at` integer NOT NULL,
  `ends_at` integer,
  `status` text NOT NULL DEFAULT 'upcoming',
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leaderboard_seasons_name_unique` ON `leaderboard_seasons` (`name`);
--> statement-breakpoint
CREATE INDEX `leaderboard_seasons_status_idx` ON `leaderboard_seasons` (`status`);
--> statement-breakpoint
CREATE TABLE `leaderboard_processing` (
  `session_key` text PRIMARY KEY NOT NULL,
  `source_session_id` text NOT NULL,
  `source_version` text NOT NULL,
  `season_id` text REFERENCES `leaderboard_seasons`(`id`) ON DELETE SET NULL,
  `status` text NOT NULL DEFAULT 'pending',
  `processed_at` integer,
  `processed_by` text,
  `error` text,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `leaderboard_processing_status_idx` ON `leaderboard_processing` (`status`);
--> statement-breakpoint
CREATE INDEX `leaderboard_processing_source_idx` ON `leaderboard_processing` (`source_session_id`);
--> statement-breakpoint
CREATE TABLE `session_leaderboard_contributions` (
  `session_key` text PRIMARY KEY NOT NULL,
  `source_session_id` text NOT NULL,
  `season_id` text REFERENCES `leaderboard_seasons`(`id`) ON DELETE SET NULL,
  `completed_at` integer NOT NULL,
  `contribution_data` text NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `session_leaderboard_contributions_season_idx` ON `session_leaderboard_contributions` (`season_id`, `completed_at`);
--> statement-breakpoint
CREATE INDEX `session_leaderboard_contributions_source_idx` ON `session_leaderboard_contributions` (`source_session_id`);
--> statement-breakpoint
CREATE TABLE `leaderboard_entries` (
  `id` text PRIMARY KEY NOT NULL,
  `scope_type` text NOT NULL,
  `season_id` text REFERENCES `leaderboard_seasons`(`id`) ON DELETE CASCADE,
  `leaderboard_type` text NOT NULL,
  `subject_key` text NOT NULL,
  `rank` integer,
  `stats_data` text NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leaderboard_entries_scope_subject_unique` ON `leaderboard_entries` (`scope_type`, COALESCE(`season_id`, ''), `leaderboard_type`, `subject_key`);
--> statement-breakpoint
CREATE INDEX `leaderboard_entries_scope_type_idx` ON `leaderboard_entries` (`scope_type`, `season_id`, `leaderboard_type`, `rank`);

--> statement-breakpoint
DELETE FROM `trivia_snapshots` WHERE `id` = 'club';
