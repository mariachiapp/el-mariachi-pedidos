-- Mariachi Market, Etapas 3 a 5 (modelo de datos, catálogo e
-- inventario capturable): las cinco tablas del supermercado del
-- informe de la Etapa 1 (§7.1), todas con el prefijo `market_`.
--
-- Migración ADITIVA: solo crea tablas e índices nuevos y siembra
-- las categorías raíz; no toca ninguna tabla ni fila del
-- restaurante. Con el flag `market_enabled` apagado (migración
-- 0068) ninguna acción market* responde y estas tablas ni se
-- leen: el restaurante queda idéntico a hoy.
--
-- Las categorías raíz se siembran con INSERT OR IGNORE e ids
-- fijos (1–9) para que la siembra sea idempotente y el árbol
-- nazca siempre igual; el dueño las renombra, reordena, oculta
-- o les cuelga subcategorías desde Portal → Market · Catálogo.
CREATE TABLE `market_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer REFERENCES `market_categories`(`id`),
	`name` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`visible` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `market_products` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sku` text NOT NULL,
	`barcode` text,
	`brand` text DEFAULT '' NOT NULL,
	`name` text NOT NULL,
	`name_normalized` text DEFAULT '' NOT NULL,
	`presentation` text DEFAULT '' NOT NULL,
	`unit` text DEFAULT 'pieza' NOT NULL,
	`price_cents` integer DEFAULT 0 NOT NULL,
	`tax_class` text DEFAULT 'gravada' NOT NULL,
	`cost_cents` integer,
	`photo_blob_key` text,
	`category_id` integer REFERENCES `market_categories`(`id`),
	`active` integer DEFAULT 1 NOT NULL,
	`order_limit` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_products_sku` ON `market_products` (`sku`);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_products_barcode` ON `market_products` (`barcode`);
--> statement-breakpoint
CREATE INDEX `market_products_category_active` ON `market_products` (`category_id`,`active`);
--> statement-breakpoint
CREATE INDEX `market_products_name_normalized` ON `market_products` (`name_normalized`);
--> statement-breakpoint
CREATE TABLE `market_stock` (
	`product_id` integer NOT NULL REFERENCES `market_products`(`id`),
	`branch` text NOT NULL,
	`qty` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`product_id`, `branch`)
);
--> statement-breakpoint
CREATE TABLE `market_stock_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` integer NOT NULL REFERENCES `market_products`(`id`),
	`branch` text NOT NULL,
	`kind` text NOT NULL,
	`qty` integer NOT NULL,
	`unit_cost_cents` integer,
	`order_id` integer REFERENCES `orders`(`id`),
	`staff_user_id` integer REFERENCES `staff_users`(`id`),
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_stock_movements_order_kind` ON `market_stock_movements` (`order_id`,`kind`);
--> statement-breakpoint
CREATE INDEX `market_stock_movements_product_branch` ON `market_stock_movements` (`product_id`,`branch`);
--> statement-breakpoint
CREATE TABLE `market_availability` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` integer NOT NULL REFERENCES `market_products`(`id`),
	`branch` text NOT NULL,
	`available` integer DEFAULT 1 NOT NULL,
	`mode` text,
	`expires_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_availability_product_branch` ON `market_availability` (`product_id`,`branch`);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (1, NULL, 'Despensa', 10, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (2, NULL, 'Salsas', 20, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (3, NULL, 'Bebidas', 30, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (4, NULL, 'Botanas y dulces', 40, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (5, NULL, 'Lácteos y huevos', 50, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (6, NULL, 'Frutas y verduras', 60, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (7, NULL, 'Congelados', 70, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (8, NULL, 'Limpieza', 80, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `market_categories` (`id`, `parent_id`, `name`, `sort_order`, `visible`) VALUES (9, NULL, 'Cuidado personal', 90, 1);
