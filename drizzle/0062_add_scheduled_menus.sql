-- Múltiples menús con horarios (Etapa 5 del administrador
-- profesional de menús). Migración ADITIVA: solo crea dos tablas
-- NUEVAS. El menú de siempre pasa a ser el «Menú principal»
-- (siempre activo, sin horario) sin tocar ni una fila: con las
-- tablas nuevas vacías, la oferta y los precios son exactamente
-- los de hoy.
--
-- `menus`: cada menú programado que el dueño cree (nombre,
-- interruptor, sucursales donde aplica, secciones completas que
-- incluye y su horario en JSON: bandas por día de la semana —
-- varias por día y con cruce de medianoche — y excepciones por
-- fecha, todo en America/Toronto). Las definiciones de menús son
-- configuración operativa: se editan y aplican EN VIVO desde el
-- Portal, NO viven en el borrador de la Etapa 4.
-- `menu_scheduled_items`: los platillos elegidos a mano en cada
-- menú, ligados por la clave estable del platillo (`item_key`);
-- `exclusive` = 1 saca el platillo del menú principal: solo se
-- puede pedir mientras alguno de sus menús esté en ventana.
CREATE TABLE `menus` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text NOT NULL,
  `active` integer DEFAULT 1 NOT NULL,
  `branches_json` text DEFAULT '[]' NOT NULL,
  `categories_json` text DEFAULT '[]' NOT NULL,
  `schedule_json` text DEFAULT '{"days":[[],[],[],[],[],[],[]],"exceptions":[]}' NOT NULL,
  `sort_order` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `menu_scheduled_items` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `menu_id` integer NOT NULL REFERENCES `menus`(`id`),
  `item_key` text NOT NULL,
  `exclusive` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_scheduled_items_menu_item` ON `menu_scheduled_items` (`menu_id`, `item_key`);
