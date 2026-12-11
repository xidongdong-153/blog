CREATE TABLE `site_link_previews` (
	`url` text PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`status` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`fetched_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`error_code` text
);
