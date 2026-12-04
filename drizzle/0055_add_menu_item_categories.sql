-- Membresías de los platillos en las secciones del menú: hasta hoy
-- un
-- platillo guardaba UNA sola sección en menu_items.category, así que
-- «agregarlo» a otra sección lo quitaba de la suya. Brian corrigió el
-- diseño el 2026-12-04: quiere REPETIR platillos, que el mismo
-- platillo aparezca en varias secciones a la vez. Esta tabla guarda
-- las membresías (un platillo puede estar en N secciones);
-- menu_items.category queda como la categoría PRIMARIA del platillo
-- (la que usan los grupos de cocina, los reportes y la predicción,
-- que necesitan un solo valor). Invariantes que mantiene el servidor:
-- la primaria siempre es una de las membresías y todo platillo tiene
-- al menos una membresía; si se quita la membresía de la primaria,
-- otra membresía pasa a ser la primaria.
CREATE TABLE `menu_item_categories` (
	`item_id` integer NOT NULL REFERENCES `menu_items`(`id`),
	`category` text NOT NULL,
	PRIMARY KEY (`item_id`, `category`)
);
--> statement-breakpoint
-- Siembra: cada platillo nace miembro de exactamente su categoría
-- actual, para que el menú de los clientes no cambie con la migración.
INSERT INTO `menu_item_categories` (`item_id`, `category`)
SELECT `id`, `category` FROM `menu_items`;
