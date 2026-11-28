CREATE TABLE `menu_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_key` text NOT NULL,
	`category` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'plain' NOT NULL,
	`variants_json` text NOT NULL,
	`choices_json` text DEFAULT '{}' NOT NULL,
	`meat` text,
	`description` text DEFAULT '' NOT NULL,
	`photo_blob_key` text,
	`available` integer DEFAULT 1 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_items_item_key_unique` ON `menu_items` (`item_key`);
