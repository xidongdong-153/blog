CREATE TABLE `site_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`date` text NOT NULL,
	`status` text DEFAULT 'in-progress' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`draft` integer DEFAULT true NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_notes_slug_unique` ON `site_notes` (`slug`);--> statement-breakpoint
CREATE INDEX `notes_date_idx` ON `site_notes` (`date`);--> statement-breakpoint
CREATE INDEX `notes_draft_date_idx` ON `site_notes` (`draft`,`date`);--> statement-breakpoint
CREATE INDEX `notes_updated_at_idx` ON `site_notes` (`updated_at`);--> statement-breakpoint
CREATE TABLE `site_projects` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`href` text,
	`github` text,
	`period` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`visible` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `projects_visible_sort_idx` ON `site_projects` (`visible`,`sort_order`);--> statement-breakpoint
CREATE INDEX `projects_updated_at_idx` ON `site_projects` (`updated_at`);--> statement-breakpoint
CREATE TABLE `site_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `system_health_checks` ADD `message` text;--> statement-breakpoint
CREATE INDEX `health_checks_checked_at_idx` ON `system_health_checks` (`checked_at`);--> statement-breakpoint
CREATE INDEX `visitor_records_first_seen_at_idx` ON `site_visitor_records` (`first_seen_at`);