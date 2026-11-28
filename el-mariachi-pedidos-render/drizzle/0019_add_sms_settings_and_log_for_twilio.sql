CREATE TABLE `sms_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`account_sid` text DEFAULT '' NOT NULL,
	`auth_token` text DEFAULT '' NOT NULL,
	`from_number` text DEFAULT '' NOT NULL,
	`on_received` integer DEFAULT 1 NOT NULL,
	`on_preparing` integer DEFAULT 1 NOT NULL,
	`on_ready` integer DEFAULT 1 NOT NULL,
	`on_way` integer DEFAULT 1 NOT NULL,
	`on_arrived` integer DEFAULT 1 NOT NULL,
	`on_delivered` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sms_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer,
	`to_phone` text NOT NULL,
	`event` text NOT NULL,
	`body` text NOT NULL,
	`status` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
