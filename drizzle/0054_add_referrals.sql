-- Programa «Invita a un amigo» (migración 0054): cada CUENTA tiene
-- un código de invitación propio y un enlace (?invita=<code>). El
-- amigo que se registra con ese código queda ligado a quien lo
-- invitó (`referred_by`, una sola vez e inmutable) y su descuento
-- del 30% de bienvenida se le presenta como el regalo de su amigo;
-- cuando la PRIMERA orden completada del amigo trae $15 o más de
-- productos, quien invitó gana $5.00 de Crédito Mariachi
-- (movimiento 'invitacion' en el libro), una sola vez: el pedido
-- que lo ganó y cuándo quedan marcados en la fila del amigo
-- (`referral_reward_order_id` / `referral_reward_at`), que es la
-- guarda de idempotencia del pago.
ALTER TABLE `customers` ADD COLUMN `referral_code` text;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `referred_by` integer REFERENCES `customers`(`id`);
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `referred_at` integer;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `referral_reward_order_id` integer REFERENCES `orders`(`id`);
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `referral_reward_at` integer;
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_referral_code_unique` ON `customers` (`referral_code`);
--> statement-breakpoint
CREATE INDEX `customers_referred_by` ON `customers` (`referred_by`);
