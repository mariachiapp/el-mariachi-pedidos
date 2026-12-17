-- Beneficios unificados restaurante + Mariachi Market.
-- Columnas aditivas de atribución; los pedidos anteriores quedan
-- en 0 porque el Market no participaba en beneficios.
ALTER TABLE `orders` ADD COLUMN `market_discount` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `market_credit_used` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `market_credit_earned` integer DEFAULT 0 NOT NULL;
