-- Suscripciones de avisos push (Web Push) de los aparatos del
-- personal: la tablet de cocina de cada sucursal y el teléfono de
-- cada repartidor. Cuando entra un pedido nuevo o una entrega
-- queda lista, el servidor manda el aviso a estas suscripciones y
-- el aparato suena AUNQUE la pantalla esté bloqueada (el sonido de
-- la página no puede sonar con la pantalla bloqueada: el navegador
-- congela la página). El endpoint es único por aparato/navegador:
-- al volver a suscribirse se actualiza la misma fila. Las
-- suscripciones que el servicio de avisos rechaza como muertas
-- (404/410) se borran solas al intentar mandar.
CREATE TABLE `push_subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`role` text NOT NULL,
	`branch` text,
	`staff_user_id` integer,
	`driver_id` integer,
	`user_agent` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint` ON `push_subscriptions` (`endpoint`);
