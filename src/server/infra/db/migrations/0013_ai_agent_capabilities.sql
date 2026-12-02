CREATE TABLE `site_ai_mcp_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`endpoint` text NOT NULL,
	`enabled` integer NOT NULL,
	`status` text DEFAULT 'needs_check' NOT NULL,
	`checked_at` text,
	`tools` text DEFAULT '[]' NOT NULL,
	`credential_ciphertext` text,
	`credential_iv` text,
	`credential_auth_tag` text,
	`credential_mask` text,
	`revision` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `site_ai_skills` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`instructions` text NOT NULL,
	`enabled` integer NOT NULL,
	`revision` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `site_ai_agent_configs` ADD `web_search_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `site_ai_agent_configs` ADD `mcp_connection_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `site_ai_agent_configs` ADD `skill_ids` text DEFAULT '[]' NOT NULL;