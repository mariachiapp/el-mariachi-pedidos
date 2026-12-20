-- Pedidos con tarjeta sin pagar (2026-12-19): cuándo el pedido se
-- volvió real para la cocina. Un intento de tarjeta nace en
-- «procesando» y ya no sale en Cocina hasta que Stripe confirma;
-- la alarma mide su ventana de 15 minutos desde esta marca, no
-- desde la creación, para que un pago confirmado tarde igual
-- suene una vez. Los pedidos que ya existían sin estar en
-- «procesando» quedan con su fecha de creación (el mismo
-- comportamiento de siempre); los «procesando» heredados quedan
-- en null hasta que se confirmen o caduquen.
ALTER TABLE `orders` ADD COLUMN `confirmed_at` integer;
--> statement-breakpoint
UPDATE `orders` SET `confirmed_at` = `created_at`
WHERE `payment_status` <> 'procesando';
--> statement-breakpoint
-- Trazabilidad del pago: la hora real en que Stripe confirmó el
-- cobro. Nace en null para todos: los pedidos viejos no tienen el
-- dato y no se inventa ninguno.
ALTER TABLE `orders` ADD COLUMN `paid_at` integer;
