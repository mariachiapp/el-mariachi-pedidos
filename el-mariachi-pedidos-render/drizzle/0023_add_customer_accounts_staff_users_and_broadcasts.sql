ALTER TABLE `customers` ADD COLUMN `password_hash` text;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `email_verified` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `verify_code_hash` text;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `verify_code_expires_at` integer;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `terms_accepted_at` integer;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `terms_version` text;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `marketing_consent` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `session_token_hash` text;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `session_expires_at` integer;
--> statement-breakpoint
CREATE TABLE `staff_users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_users_username` ON `staff_users` (`username`);
--> statement-breakpoint
CREATE TABLE `staff_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token_hash` text NOT NULL,
	`staff_user_id` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_sessions_token_hash` ON `staff_sessions` (`token_hash`);
--> statement-breakpoint
CREATE TABLE `broadcast_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`body` text NOT NULL,
	`audience` integer DEFAULT 0 NOT NULL,
	`sent` integer DEFAULT 0 NOT NULL,
	`failed` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
