-- «Comer en sala» (migración 0051): reservas de mesa con pedido
-- anticipado opcional. Es un mundo APARTE de los pedidos: su
-- propia tabla, sus propios códigos y su propio estado; el flujo
-- de recogida/entrega no se toca. La reserva solo se convierte en
-- pedido de cocina cuando el personal marca la llegada y la
-- reserva trae pedido anticipado: ese pedido nace con
-- fulfillment «sala» y pago «pendiente» (pagar en sala), y esta
-- tabla guarda su id en converted_order_id.
--
-- `code` es el código público de 5 caracteres (el mismo alfabeto
-- sin ambigüedades de los pedidos: sin 0/O ni 1/I) y `access_key`
-- la clave larga y opaca que abre la reserva desde el enlace del
-- SMS y la ata a este dispositivo, como la clave de seguimiento
-- de los pedidos. `date`/`time` son el día y la hora de Montréal
-- (YYYY-MM-DD y HH:MM): la capacidad se cuenta por sucursal, día
-- y hora exactos.
CREATE TABLE `reservations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`access_key` text NOT NULL,
	`branch` text NOT NULL,
	`date` text NOT NULL,
	`time` text NOT NULL,
	`party_size` integer NOT NULL,
	`occasion` text,
	`requests` text DEFAULT '' NOT NULL,
	`customer_name` text NOT NULL,
	`customer_phone` text NOT NULL,
	`customer_id` integer,
	`profile_key` text,
	`lang` text DEFAULT 'fr' NOT NULL,
	`status` text DEFAULT 'confirmada' NOT NULL,
	`table_no` text,
	`preorder_json` text,
	`converted_order_id` integer,
	`reminded_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `reservations_code_unique` ON `reservations` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `reservations_access_key_unique` ON `reservations` (`access_key`);--> statement-breakpoint
CREATE INDEX `reservations_branch_date` ON `reservations` (`branch`, `date`);--> statement-breakpoint
-- Capacidad de reservas por sucursal: cuántos comensales caben
-- por franja de 30 minutos, con cuántos días de anticipación se
-- puede reservar y cuántos minutos de anticipación mínima pide
-- el mismo día. Una fila por sucursal, sembrada al primer uso
-- con los valores de fábrica (20 / 30 / 30).
CREATE TABLE `reservation_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`branch` text NOT NULL,
	`covers_per_slot` integer DEFAULT 20 NOT NULL,
	`days_ahead` integer DEFAULT 30 NOT NULL,
	`min_lead_minutes` integer DEFAULT 30 NOT NULL,
	`updated_at` integer NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `reservation_settings_branch_unique` ON `reservation_settings` (`branch`);
