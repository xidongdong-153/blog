ALTER TABLE `site_ai_summary_config` ADD `name` text DEFAULT '默认模型' NOT NULL;
--> statement-breakpoint
ALTER TABLE `site_ai_summary_config` ADD `is_default` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE `site_ai_summary_config` SET `is_default` = 1 WHERE `id` = 'default';
--> statement-breakpoint
CREATE UNIQUE INDEX `site_ai_summary_config_default_idx` ON `site_ai_summary_config` (`is_default`) WHERE `is_default` = 1;
--> statement-breakpoint
CREATE TABLE `__new_site_ai_agent_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`is_built_in` integer DEFAULT false NOT NULL,
	`model_config_id` text,
	`temperature` real,
	`system_prompt` text NOT NULL,
	`tool_ids` text NOT NULL,
	`revision` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`model_config_id`) REFERENCES `site_ai_summary_config`(`id`) ON UPDATE NO ACTION ON DELETE RESTRICT
);
--> statement-breakpoint
-- The legacy 'default' value followed the singleton and could exist without a model row.
INSERT INTO `__new_site_ai_agent_configs` (
	`id`, `name`, `description`, `is_built_in`, `system_prompt`, `tool_ids`, `revision`, `created_at`, `updated_at`
)
SELECT
	`id`,
	CASE WHEN `id` = 'article' THEN '文章 Agent' ELSE `id` END,
	CASE WHEN `id` = 'article' THEN '查找和编辑文章工作稿，生成摘要、封面与正文插图' ELSE '' END,
	CASE WHEN `id` = 'article' THEN 1 ELSE 0 END,
	`system_prompt`, `tool_ids`, `revision`, `created_at`, `updated_at`
FROM `site_ai_agent_configs`;
--> statement-breakpoint
DROP TABLE `site_ai_agent_configs`;
--> statement-breakpoint
ALTER TABLE `__new_site_ai_agent_configs` RENAME TO `site_ai_agent_configs`;
--> statement-breakpoint
CREATE INDEX `site_ai_agent_configs_model_config_id_idx` ON `site_ai_agent_configs` (`model_config_id`);
--> statement-breakpoint
CREATE TABLE `__new_site_ai_image_config` (
	`id` text PRIMARY KEY NOT NULL,
	`base_url` text NOT NULL,
	`model_id` text NOT NULL,
	`credential_ciphertext` text,
	`credential_iv` text,
	`credential_auth_tag` text,
	`credential_mask` text,
	`status` text DEFAULT 'needs_check' NOT NULL,
	`checked_at` text,
	`revision` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_site_ai_image_config` (
	`id`, `base_url`, `model_id`, `credential_ciphertext`, `credential_iv`, `credential_auth_tag`, `credential_mask`,
	`revision`, `created_at`, `updated_at`
)
SELECT
	`id`, `base_url`, `model_id`, `credential_ciphertext`, `credential_iv`, `credential_auth_tag`, `credential_mask`,
	`revision`, `created_at`, `updated_at`
FROM `site_ai_image_config`;
--> statement-breakpoint
DROP TABLE `site_ai_image_config`;
--> statement-breakpoint
ALTER TABLE `__new_site_ai_image_config` RENAME TO `site_ai_image_config`;
