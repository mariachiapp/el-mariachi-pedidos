CREATE TABLE `customers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`profile_key` text NOT NULL,
	`name` text NOT NULL DEFAULT '',
	`phone` text NOT NULL DEFAULT '',
	`email` text,
	`stripe_customer_id` text,
	`stripe_livemode` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_profile_key` ON `customers` (`profile_key`);
--> statement-breakpoint
CREATE TABLE `wallet_cards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`customer_id` integer NOT NULL,
	`stripe_payment_method_id` text NOT NULL,
	`brand` text NOT NULL DEFAULT 'card',
	`last4` text NOT NULL DEFAULT '',
	`exp_month` integer NOT NULL DEFAULT 0,
	`exp_year` integer NOT NULL DEFAULT 0,
	`is_default` integer NOT NULL DEFAULT 0,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_cards_customer_pm` ON `wallet_cards` (`customer_id`, `stripe_payment_method_id`);
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `customer_id` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `stripe_payment_intent_id` text;
