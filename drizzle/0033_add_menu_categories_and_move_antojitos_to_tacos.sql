-- Secciones del menú administrables desde el Portal: hasta ahora el
-- orden y la existencia de las secciones (Tacos, Combos, Entradas…)
-- vivían fijos en el código; con esta tabla el dueño las crea,
-- renombra, reordena, oculta y borra desde Portal → Menú → «Secciones
-- del menú». Los platillos siguen guardando su sección por NOMBRE en
-- menu_items.category: renombrar una sección actualiza sus platillos
-- en la misma operación (acción renameMenuCategory).
CREATE TABLE `menu_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`visible` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_categories_name_unique` ON `menu_categories` (`name`);
--> statement-breakpoint
-- Siembra con el orden de Inicio vigente hasta hoy. Solo siembra si
-- la tabla nace vacía, para no duplicar en una BD que ya las tenga.
INSERT INTO `menu_categories` (`name`, `sort_order`, `visible`, `created_at`)
SELECT 'Tacos', 0, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `menu_categories`);
--> statement-breakpoint
INSERT INTO `menu_categories` (`name`, `sort_order`, `visible`, `created_at`)
SELECT 'Combos', 1, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `menu_categories` WHERE `name` = 'Combos');
--> statement-breakpoint
INSERT INTO `menu_categories` (`name`, `sort_order`, `visible`, `created_at`)
SELECT 'Entradas', 2, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `menu_categories` WHERE `name` = 'Entradas');
--> statement-breakpoint
INSERT INTO `menu_categories` (`name`, `sort_order`, `visible`, `created_at`)
SELECT 'Pozole', 3, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `menu_categories` WHERE `name` = 'Pozole');
--> statement-breakpoint
INSERT INTO `menu_categories` (`name`, `sort_order`, `visible`, `created_at`)
SELECT 'Antojitos', 4, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `menu_categories` WHERE `name` = 'Antojitos');
--> statement-breakpoint
INSERT INTO `menu_categories` (`name`, `sort_order`, `visible`, `created_at`)
SELECT 'Especialidades', 5, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `menu_categories` WHERE `name` = 'Especialidades');
--> statement-breakpoint
INSERT INTO `menu_categories` (`name`, `sort_order`, `visible`, `created_at`)
SELECT 'Bebidas', 6, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `menu_categories` WHERE `name` = 'Bebidas');
--> statement-breakpoint
INSERT INTO `menu_categories` (`name`, `sort_order`, `visible`, `created_at`)
SELECT 'Postres', 7, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `menu_categories` WHERE `name` = 'Postres');
--> statement-breakpoint
-- Las quesabirrias y las flautas se mudan de «Antojitos» a «Tacos»,
-- como lo pidió el dueño: la sección de Tacos pasa a reunir tacos,
-- quesabirrias y flautas. «Antojitos» conserva huarache, empanadas
-- y sopes.
UPDATE `menu_items` SET `category` = 'Tacos'
WHERE `item_key` IN ('5-quesabirrias-bebida', '5-flautas-bebida');
