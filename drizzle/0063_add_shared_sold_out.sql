-- Agotado por INGREDIENTE COMPARTIDO (Etapa 6 del administrador
-- profesional de menús, 2026-12-10): hasta hoy, apagar una opción
-- era siempre por platillo (menu_item_option_availability), así
-- que si «Pastor» se acababa había que apagarlo platillo por
-- platillo aunque tacos y huaraches compartieran el MISMO grupo
-- de la biblioteca. Esta migración crea la marca COMPARTIDA: una
-- fila (group_id, branch, option_value, available = 0) significa
-- «esta opción del grupo compartido no se puede elegir en esta
-- sucursal en NINGÚN platillo que lo tenga vinculado».
--
-- La identidad es el grupo de la biblioteca (decisión 3 del
-- plan), no el nombre: la fila cuelga del id del grupo, así que
-- renombrar el grupo o el platillo no la pierde. La marca
-- compartida CONVIVE con la de siempre por platillo: la opción
-- queda apagada si CUALQUIERA de las dos marcas está activa (la
-- cocina apaga el ingrediente compartido; el Portal sigue
-- apagando la opción solo en su platillo). Los modos y el
-- vencimiento son los mismos de la migración 0038 ('today',
-- 'hour', 'close', 'until'; NULL = 'until').
--
-- La migración es ADITIVA: crea una tabla nueva y no toca
-- ninguna fila existente. Sin grupos vinculados (el menú real de
-- hoy casi no tiene), la tabla nace vacía y la disponibilidad
-- queda exactamente como estaba.
CREATE TABLE `modifier_group_option_availability` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`group_id` integer NOT NULL REFERENCES `modifier_groups`(`id`),
	`branch` text NOT NULL,
	`option_value` text NOT NULL,
	`available` integer DEFAULT 1 NOT NULL,
	`mode` text,
	`expires_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `modifier_group_option_availability_group_branch_option` ON `modifier_group_option_availability` (`group_id`, `branch`, `option_value`);
