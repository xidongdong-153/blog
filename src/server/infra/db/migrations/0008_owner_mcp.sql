CREATE TABLE `site_mcp_jwks` (
	`id` text PRIMARY KEY NOT NULL,
	`public_key` text NOT NULL,
	`private_key` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text,
	`alg` text,
	`crv` text
);
--> statement-breakpoint
CREATE TABLE `site_mcp_grants` (
	`user_id` text NOT NULL,
	`client_id` text NOT NULL,
	`generation` text NOT NULL,
	`revoked_at` text,
	PRIMARY KEY(`user_id`, `client_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`client_id`) REFERENCES `site_mcp_oauth_clients`(`client_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `site_mcp_oauth_access_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`client_id` text NOT NULL,
	`session_id` text,
	`user_id` text,
	`reference_id` text,
	`authorization_code_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`refresh_id` text,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	`revoked` text,
	`confirmation` text,
	`scopes` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `site_mcp_oauth_clients`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`refresh_id`) REFERENCES `site_mcp_oauth_refresh_tokens`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_mcp_oauth_access_tokens_token_unique` ON `site_mcp_oauth_access_tokens` (`token`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_access_tokens_client_user_idx` ON `site_mcp_oauth_access_tokens` (`client_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_access_tokens_user_id_idx` ON `site_mcp_oauth_access_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_access_tokens_session_id_idx` ON `site_mcp_oauth_access_tokens` (`session_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_access_tokens_code_id_idx` ON `site_mcp_oauth_access_tokens` (`authorization_code_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_access_tokens_refresh_id_idx` ON `site_mcp_oauth_access_tokens` (`refresh_id`);--> statement-breakpoint
CREATE TABLE `site_mcp_oauth_clients` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`client_secret` text,
	`client_discovery_id` text,
	`disabled` integer DEFAULT false,
	`skip_consent` integer,
	`enable_end_session` integer,
	`subject_type` text,
	`scopes` text,
	`client_credentials_scopes` text DEFAULT '[]',
	`user_id` text,
	`created_at` text,
	`updated_at` text,
	`name` text,
	`uri` text,
	`icon` text,
	`contacts` text,
	`tos` text,
	`policy` text,
	`software_id` text,
	`software_version` text,
	`software_statement` text,
	`redirect_uris` text NOT NULL,
	`post_logout_redirect_uris` text,
	`backchannel_logout_uri` text,
	`backchannel_logout_session_required` integer,
	`token_endpoint_auth_method` text,
	`application_type` text,
	`jwks` text,
	`jwks_uri` text,
	`grant_types` text,
	`response_types` text,
	`require_pkce` integer,
	`dpop_bound_access_tokens` integer DEFAULT false,
	`reference_id` text,
	`metadata` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_mcp_oauth_clients_client_id_unique` ON `site_mcp_oauth_clients` (`client_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_clients_user_id_idx` ON `site_mcp_oauth_clients` (`user_id`);--> statement-breakpoint
CREATE TABLE `site_mcp_oauth_client_assertions` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `site_mcp_oauth_client_resources` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`metadata` text,
	`created_at` text,
	FOREIGN KEY (`client_id`) REFERENCES `site_mcp_oauth_clients`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resource_id`) REFERENCES `site_mcp_oauth_resources`(`identifier`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_oauth_client_resources_pair_idx` ON `site_mcp_oauth_client_resources` (`client_id`,`resource_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_client_resources_resource_id_idx` ON `site_mcp_oauth_client_resources` (`resource_id`);--> statement-breakpoint
CREATE TABLE `site_mcp_oauth_consents` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`user_id` text,
	`reference_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`scopes` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `site_mcp_oauth_clients`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_oauth_consents_grant_idx` ON `site_mcp_oauth_consents` (`client_id`,`user_id`,`reference_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_consents_user_id_idx` ON `site_mcp_oauth_consents` (`user_id`);--> statement-breakpoint
CREATE TABLE `site_mcp_oauth_refresh_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`client_id` text NOT NULL,
	`session_id` text,
	`user_id` text NOT NULL,
	`reference_id` text,
	`authorization_code_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	`revoked` text,
	`rotated_at` text,
	`rotation_replay_response` text,
	`rotation_replay_expires_at` text,
	`auth_time` text,
	`confirmation` text,
	`scopes` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `site_mcp_oauth_clients`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_mcp_oauth_refresh_tokens_token_unique` ON `site_mcp_oauth_refresh_tokens` (`token`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_refresh_tokens_client_user_idx` ON `site_mcp_oauth_refresh_tokens` (`client_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_refresh_tokens_user_id_idx` ON `site_mcp_oauth_refresh_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_refresh_tokens_session_id_idx` ON `site_mcp_oauth_refresh_tokens` (`session_id`);--> statement-breakpoint
CREATE INDEX `mcp_oauth_refresh_tokens_code_id_idx` ON `site_mcp_oauth_refresh_tokens` (`authorization_code_id`);--> statement-breakpoint
CREATE TABLE `site_mcp_oauth_resources` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`name` text NOT NULL,
	`access_token_ttl` integer,
	`refresh_token_ttl` integer,
	`signing_algorithm` text,
	`signing_key_id` text,
	`allowed_scopes` text,
	`custom_claims` text,
	`dpop_bound_access_tokens_required` integer DEFAULT false,
	`disabled` integer DEFAULT false,
	`created_at` text,
	`updated_at` text,
	`policy_version` integer DEFAULT 1,
	`metadata` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_mcp_oauth_resources_identifier_unique` ON `site_mcp_oauth_resources` (`identifier`);--> statement-breakpoint
CREATE TABLE `site_mcp_post_requests` (
	`owner_id` text NOT NULL,
	`client_id` text NOT NULL,
	`request_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`receipts` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `client_id`, `request_id`)
);
