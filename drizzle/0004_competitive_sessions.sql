CREATE TABLE `competitive_sessions` (
  `session_id` text PRIMARY KEY NOT NULL REFERENCES `sessions`(`id`) ON DELETE CASCADE,
  `payload` text NOT NULL,
  `revision` integer NOT NULL DEFAULT 0,
  `updated_at` integer NOT NULL
);
