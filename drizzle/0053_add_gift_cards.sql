-- Tarjetas de regalo digitales (migración 0053): un cliente compra
-- Crédito Mariachi para OTRA persona. La compra es dinero real por
-- Stripe (formulario incrustado o la página de Stripe), pero NO es
-- un pedido: no crea filas en `orders`, no pasa por cocina y no
-- entra en reportes de ventas, relevé ni cierre mensual — su rastro
-- vive solo en esta tabla y, al canjearse, en el libro de crédito
-- del destinatario (movimiento 'gift').
--
-- `code` es el código único de un solo uso (8 caracteres del mismo
-- alfabeto sin ambigüedades de los pedidos: sin 0/O ni 1/I; el
-- enlace de reclamo es ?regalo=<code> y el código ES el acceso,
-- como la clave privada de un pedido).
--
-- Estados (`status`):
--   · 'pendiente': creada, esperando que Stripe confirme el pago.
--     NUNCA se puede canjear en este estado: un pago fallido o
--     abandonado deja la tarjeta aquí para siempre, inofensiva.
--   · 'activa': pagada y lista para canjear. Sin caducidad (la ley
--     de Québec prohíbe que una tarjeta de regalo pagada caduque).
--   · 'canjeada': el monto ya entró como crédito de una cuenta
--     (claimed_by / claimed_at); no se puede volver a canjear.
--   · 'anulada': el encargado la anuló desde el Portal con
--     reembolso completo a la tarjeta del comprador (solo si aún
--     no se canjeaba); refund_id guarda el reembolso de Stripe.
--
-- `buyer_customer_id` es la fila del comprador (su cuenta si entró
-- con sesión; si no, el perfil de su dispositivo). El pago de
-- Stripe se referencia por `stripe_payment_intent_id` (pago
-- incrustado o sesión cobrada) y `stripe_session_id` (la sesión de
-- Checkout cuando el camino fue la página de Stripe).
CREATE TABLE `gift_cards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`amount` integer NOT NULL,
	`status` text DEFAULT 'pendiente' NOT NULL,
	`buyer_customer_id` integer REFERENCES `customers`(`id`),
	`buyer_name` text DEFAULT '' NOT NULL,
	`recipient_name` text DEFAULT '' NOT NULL,
	`recipient_phone` text,
	`message` text,
	`delivery` text DEFAULT 'compartir' NOT NULL,
	`lang` text DEFAULT 'fr' NOT NULL,
	`stripe_payment_intent_id` text,
	`stripe_session_id` text,
	`sms_sent_at` integer,
	`claimed_by` integer REFERENCES `customers`(`id`),
	`claimed_at` integer,
	`voided_at` integer,
	`refund_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gift_cards_code_unique` ON `gift_cards` (`code`);
--> statement-breakpoint
CREATE INDEX `gift_cards_buyer` ON `gift_cards` (`buyer_customer_id`);
