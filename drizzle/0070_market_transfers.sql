-- Mariachi Market, Etapa 6 (órdenes de transferencia entre
-- sucursales con ciclo de vida completo): reserva de existencias
-- en el origen y las dos tablas de la orden.
--
-- Migración ADITIVA: agrega la columna `reserved` a
-- market_stock (con 0 por defecto: nada queda apartado al
-- aplicarla) y crea market_transfers / market_transfer_lines.
-- No toca ninguna otra tabla ni fila del restaurante ni del
-- Market. Con el flag `market_enabled` apagado ninguna acción
-- market* responde y estas tablas ni se leen.
--
-- `reserved` es lo apartado por transferencias pendientes o en
-- tránsito en esa sucursal: lo disponible es qty - reserved.
CREATE TABLE `market_transfers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`folio` text NOT NULL,
	`from_branch` text NOT NULL,
	`to_branch` text NOT NULL,
	`status` text DEFAULT 'pendiente' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_by` integer REFERENCES `staff_users`(`id`),
	`sent_by` integer REFERENCES `staff_users`(`id`),
	`received_by` integer REFERENCES `staff_users`(`id`),
	`cancelled_by` integer REFERENCES `staff_users`(`id`),
	`created_at` integer NOT NULL,
	`sent_at` integer,
	`received_at` integer,
	`cancelled_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_transfers_folio` ON `market_transfers` (`folio`);
--> statement-breakpoint
CREATE INDEX `market_transfers_status` ON `market_transfers` (`status`);
--> statement-breakpoint
CREATE TABLE `market_transfer_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transfer_id` integer NOT NULL REFERENCES `market_transfers`(`id`),
	`product_id` integer NOT NULL REFERENCES `market_products`(`id`),
	`qty` integer NOT NULL,
	`received_qty` integer,
	`diff_reason` text DEFAULT '' NOT NULL,
	`unit_cost_cents` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_transfer_lines_transfer_product` ON `market_transfer_lines` (`transfer_id`,`product_id`);
--> statement-breakpoint
CREATE INDEX `market_transfer_lines_transfer` ON `market_transfer_lines` (`transfer_id`);
--> statement-breakpoint
ALTER TABLE `market_stock` ADD COLUMN `reserved` integer DEFAULT 0 NOT NULL;
