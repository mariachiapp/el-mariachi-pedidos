-- Publicidad impresa (Portal → Promociones): lotes de códigos
-- ÚNICOS de un solo uso que el dueño imprime en volantes o tarjetas
-- y reparte en persona. A diferencia de las promociones genéricas
-- (tabla promotions, códigos reutilizables que se anuncian en
-- Inicio), estos códigos nunca se anuncian en público: el cliente
-- lo escribe en el carrito y solo sirve una vez.
CREATE TABLE `promo_batches` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `name` text NOT NULL DEFAULT '',
  `percent` integer NOT NULL DEFAULT 0,
  `min_subtotal` integer NOT NULL DEFAULT 0,
  `card_text` text NOT NULL DEFAULT '',
  `starts_at` integer,
  `ends_at` integer,
  `active` integer NOT NULL DEFAULT 1,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `promo_codes` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `batch_id` integer NOT NULL REFERENCES `promo_batches`(`id`),
  `code` text NOT NULL,
  `used_order_id` integer,
  `used_at` integer,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `promo_codes_code` ON `promo_codes` (`code`);
--> statement-breakpoint
CREATE INDEX `promo_codes_batch` ON `promo_codes` (`batch_id`);
