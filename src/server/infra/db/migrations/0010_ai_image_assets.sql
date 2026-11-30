CREATE TABLE `site_ai_image_assets` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`asset_id` text NOT NULL,
	`media_type` text NOT NULL,
	`alt` text NOT NULL,
	`shared` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_ai_image_assets_asset_id_unique` ON `site_ai_image_assets` (`asset_id`);