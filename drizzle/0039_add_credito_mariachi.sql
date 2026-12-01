-- Crédito Mariachi: el programa de recompensas de los clientes
-- registrados (gana 3% del subtotal de productos ya con descuentos
-- y con el crédito usado en ese mismo pedido, al completarse el
-- pedido; el crédito se usa como un descuento sobre los productos
-- al pagar).
--
-- `customers.credit_balance`: el saldo del cliente en centavos
-- (puede quedar NEGATIVO como ajuste pendiente cuando un reembolso
-- le quita crédito que ya gastó; nunca se cobra solo). Se mueve
-- SIEMPRE en la misma operación que su movimiento del libro.
--
-- `orders.credit_used`: el crédito reservado/gastado por el pedido
-- (centavos). `orders.credit_earned`: el crédito ganado al
-- completarse (centavos), para recibos y reportes.
--
-- `credit_movements`: el libro completo — cada renglón es un
-- movimiento con signo: 'earn' (+, al completarse un pedido),
-- 'spend' (−, al completarse el pedido que lo usó), 'spend_return'
-- (+, devolución de crédito por cancelación/reembolso parcial),
-- 'earn_clawback' (−, retiro de lo ganado por un reembolso) y
-- 'manual' (±, ajuste del dueño desde el Portal, con motivo y
-- actor obligatorios). Los índices únicos parciales hacen
-- idempotentes el 'earn' y el 'spend' de cada pedido: ni un webhook
-- repetido ni una sincronización de entrega repetida pueden
-- duplicarlos.
ALTER TABLE `customers` ADD COLUMN `credit_balance` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `credit_used` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `credit_earned` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `credit_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`customer_id` integer NOT NULL REFERENCES `customers`(`id`),
	`order_id` integer REFERENCES `orders`(`id`),
	`type` text NOT NULL,
	`amount` integer NOT NULL,
	`reason` text,
	`actor` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `credit_movements_earn_unique` ON `credit_movements` (`order_id`) WHERE "type" = 'earn';
--> statement-breakpoint
CREATE UNIQUE INDEX `credit_movements_spend_unique` ON `credit_movements` (`order_id`) WHERE "type" = 'spend';
