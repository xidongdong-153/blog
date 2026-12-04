CREATE TABLE `system_log_events` (
	`id` text PRIMARY KEY NOT NULL,
	`occurred_at` text NOT NULL,
	`level` text NOT NULL,
	`source` text NOT NULL,
	`code` text NOT NULL,
	`summary` text NOT NULL,
	`outcome` text NOT NULL,
	`reason` text,
	`method` text,
	`application_id` integer,
	`counts` text
);
--> statement-breakpoint
CREATE INDEX `system_log_events_time_idx` ON `system_log_events` (`occurred_at`,`id`);