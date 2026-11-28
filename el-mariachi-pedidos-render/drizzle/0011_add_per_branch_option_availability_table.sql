CREATE TABLE `menu_item_option_availability` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_key` text NOT NULL,
	`branch` text NOT NULL,
	`group_name` text NOT NULL,
	`option_value` text NOT NULL,
	`available` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_item_option_availability_item_branch_group_option` ON `menu_item_option_availability` (`item_key`, `branch`, `group_name`, `option_value`);
