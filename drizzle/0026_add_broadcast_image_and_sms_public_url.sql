ALTER TABLE `broadcast_log` ADD COLUMN `image_blob_key` text;
--> statement-breakpoint
ALTER TABLE `sms_settings` ADD COLUMN `public_url` text DEFAULT '' NOT NULL;
