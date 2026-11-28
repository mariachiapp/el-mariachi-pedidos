-- Campañas SMS inteligentes: cada envío masivo del Portal guarda
-- a qué segmento de la audiencia salió («todos», «dormidos»,
-- «frecuentes» o «nuevos») y el código de cupón de la campaña
-- cuando el dueño lo escribió, para que el historial pueda contar
-- cuántos pedidos llegaron con ese cupón. Los envíos anteriores
-- quedan en «todos» y sin cupón, como siempre fueron.
ALTER TABLE `broadcast_log` ADD COLUMN `segment` text NOT NULL DEFAULT 'todos';
--> statement-breakpoint
ALTER TABLE `broadcast_log` ADD COLUMN `coupon_code` text;
