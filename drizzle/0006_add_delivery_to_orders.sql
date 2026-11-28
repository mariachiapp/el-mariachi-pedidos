ALTER TABLE orders ADD COLUMN fulfillment TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN delivery_address TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN delivery_km REAL;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN delivery_fee INTEGER NOT NULL DEFAULT 0;
