CREATE TABLE `order_complaints` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`issue` text DEFAULT '' NOT NULL,
	`wish` text DEFAULT '' NOT NULL,
	`details` text DEFAULT '' NOT NULL,
	`handled` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `order_complaints_order_id` ON `order_complaints` (`order_id`);
