ALTER TABLE orders ADD COLUMN stripe_session_id TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN stripe_checkout_url TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN stripe_livemode INTEGER;
