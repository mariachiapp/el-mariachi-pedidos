-- Biblioteca central de grupos de modificadores (Etapa 2 del
-- administrador profesional de menús, 2026-12-10): hasta hoy cada
-- platillo guardaba SUS grupos de elección dentro de su propio
-- choices_json, así que «Salsas» existía copiado en cada platillo y
-- cambiarlo obligaba a editarlos uno por uno. Esta migración crea
-- la BIBLIOTECA: los grupos reutilizables viven como entidades con
-- identificador propio (nombre interno, título que ve el cliente,
-- descripción y la definición completa del grupo en su forma v3) y
-- cada platillo se VINCULA a los que usa, con su capa de ajustes
-- (overrides) por vínculo.
--
-- La migración NO toca choices_json ni ninguna fila existente: los
-- grupos actuales de cada platillo quedan como grupos PROPIOS (de
-- un solo uso) y todo platillo cotiza centavo a centavo igual que
-- antes. El servidor sigue materializando la definición vigente
-- (biblioteca + override del platillo) dentro de choices_json al
-- guardar, así que la cotización, la disponibilidad por opción y
-- las fotos — que se indexan por (platillo, nombre de grupo,
-- opción) — no cambian de camino.
CREATE TABLE `modifier_groups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`internal_name` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`def_json` text DEFAULT '[]' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `modifier_groups_internal_name` ON `modifier_groups` (`internal_name`);
--> statement-breakpoint
CREATE TABLE `menu_item_modifier_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL REFERENCES `menu_items`(`id`),
	`group_id` integer NOT NULL REFERENCES `modifier_groups`(`id`),
	`local_name` text NOT NULL,
	`overrides_json` text DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_item_modifier_links_item_group` ON `menu_item_modifier_links` (`item_id`, `group_id`);
--> statement-breakpoint
CREATE INDEX `menu_item_modifier_links_group` ON `menu_item_modifier_links` (`group_id`);
