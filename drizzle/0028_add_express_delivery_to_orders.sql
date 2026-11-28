-- Entrega exprés (socio externo) como modo de entrega a domicilio:
-- el cliente elige en el carrito entre «Delivery básico» (los
-- repartidores propios, $1.49/km de siempre) y «Exprés» (tarifa
-- cotizada en vivo por el socio). El modo se guarda en el pedido;
-- en exprés se guarda además la cotización (id y costo sin
-- impuestos que el socio cobra al negocio) y, cuando el pago se
-- confirma y la entrega se crea, su id y su enlace de seguimiento.
-- Los pedidos anteriores quedan en «basico», como siempre fueron.
ALTER TABLE `orders` ADD COLUMN `delivery_mode` text NOT NULL DEFAULT 'basico';
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `uber_quote_id` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `uber_delivery_id` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `uber_tracking_url` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `uber_fee_cents` integer;
