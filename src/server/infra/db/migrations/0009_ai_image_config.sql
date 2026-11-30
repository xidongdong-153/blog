CREATE TABLE `site_ai_image_config` (
	`id` text PRIMARY KEY NOT NULL,
	`base_url` text NOT NULL,
	`model_id` text NOT NULL,
	`credential_ciphertext` text NOT NULL,
	`credential_iv` text NOT NULL,
	`credential_auth_tag` text NOT NULL,
	`credential_mask` text NOT NULL,
	`revision` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
