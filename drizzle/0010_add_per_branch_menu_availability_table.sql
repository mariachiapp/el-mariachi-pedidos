CREATE TABLE `menu_item_availability` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_key` text NOT NULL,
	`branch` text NOT NULL,
	`available` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_item_availability_item_branch` ON `menu_item_availability` (`item_key`, `branch`);
