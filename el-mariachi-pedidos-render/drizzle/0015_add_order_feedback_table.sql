CREATE TABLE `order_feedback` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`rating` integer NOT NULL,
	`issues_json` text DEFAULT '[]' NOT NULL,
	`comment` text DEFAULT '' NOT NULL,
	`handled` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `order_feedback_order_id` ON `order_feedback` (`order_id`);
