CREATE TABLE `drivers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `courier_id` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `courier_status` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `courier_assigned_at` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `courier_arrived_at` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `courier_picked_up_at` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivered_at` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `courier_lat` real;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `courier_lng` real;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `courier_location_at` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_dest_lat` real;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_dest_lng` real;
--> statement-breakpoint
UPDATE `orders` SET `stage` = 3, `courier_status` = 4, `delivered_at` = COALESCE(`ready_at`, `created_at`) WHERE `fulfillment` = 'entrega' AND `stage` = 2;
