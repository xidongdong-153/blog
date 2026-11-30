ALTER TABLE `site_ai_image_assets` ADD `type` text DEFAULT 'image' NOT NULL;
--> statement-breakpoint
ALTER TABLE `site_ai_image_assets` ADD `deleted_at` text;
--> statement-breakpoint
UPDATE `site_ai_agent_configs`
SET `id` = 'article',
    `tool_ids` = json_insert(`tool_ids`, '$[#]', 'post-list', '$[#]', 'post-read', '$[#]', 'post-create', '$[#]', 'post-update'),
    `revision` = `revision` + 1,
    `updated_at` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE `id` = 'writer';