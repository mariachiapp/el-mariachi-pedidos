-- Mariachi Market, Etapa 7 (interfaz pública / storefront):
-- productos destacados y precio de oferta, icono por categoría
-- y las láminas (slides) del carrusel administrable de la
-- portada del Market.
--
-- Migración ADITIVA: solo agrega columnas con defecto seguro,
-- crea la tabla nueva `market_slides` y actualiza los iconos
-- semilla de las 9 categorías raíz (ids fijos de la 0069). No
-- toca ninguna otra tabla ni fila del restaurante ni del
-- Market. Con el flag `market_enabled` apagado ninguna acción
-- nueva responde.
ALTER TABLE `market_products` ADD COLUMN `featured` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `market_products` ADD COLUMN `offer_price_cents` integer;
--> statement-breakpoint
ALTER TABLE `market_categories` ADD COLUMN `icon` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE TABLE `market_slides` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`image_blob_key` text,
	`link_type` text,
	`link_id` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'despensa' WHERE `id` = 1;
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'salsas' WHERE `id` = 2;
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'bebidas' WHERE `id` = 3;
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'botanas' WHERE `id` = 4;
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'lacteos' WHERE `id` = 5;
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'frutas' WHERE `id` = 6;
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'congelados' WHERE `id` = 7;
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'limpieza' WHERE `id` = 8;
--> statement-breakpoint
UPDATE `market_categories` SET `icon` = 'personal' WHERE `id` = 9;
