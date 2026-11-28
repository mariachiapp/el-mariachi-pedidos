CREATE TABLE IF NOT EXISTS `site_settings` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `hero_title` text DEFAULT '' NOT NULL,
  `hero_subtitle` text DEFAULT '' NOT NULL,
  `hero_item_key` text,
  `hero_image_blob_key` text,
  `logo_blob_key` text,
  `popular_keys_json` text DEFAULT '[]' NOT NULL,
  `offer_badge` text DEFAULT '' NOT NULL,
  `offer_title` text DEFAULT '' NOT NULL,
  `offer_text` text DEFAULT '' NOT NULL,
  `offer_item_key` text,
  `updated_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `promotions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `code` text NOT NULL,
  `kind` text NOT NULL,
  `percent` integer DEFAULT 0 NOT NULL,
  `item_key` text,
  `buy_qty` integer DEFAULT 2 NOT NULL,
  `get_qty` integer DEFAULT 1 NOT NULL,
  `min_subtotal` integer DEFAULT 0 NOT NULL,
  `active` integer DEFAULT 1 NOT NULL,
  `starts_at` integer,
  `ends_at` integer,
  `created_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `promotions_code` ON `promotions` (`code`);
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `discount` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `coupon_code` text;
