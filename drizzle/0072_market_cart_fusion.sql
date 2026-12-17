-- Fusión del carrito de Mariachi Market (orden directa del
-- dueño, 2026-12-17): los productos del Market entran a la
-- MISMA orden que los platillos del restaurante. La orden guarda
-- el subtotal y los impuestos de la parte Market por separado
-- (market_subtotal / market_tps / market_tvq) para que el
-- relevé, el cierre y el Crédito Mariachi sigan separando
-- restaurante y Market; `subtotal`, `tps`, `tvq` y `total` de la
-- orden siguen siendo los TOTALES unificados que el cliente paga.
-- `market_picked_at`: cuándo el personal confirmó el surtido
-- (picking) de la parte Market; la orden no puede pasar a
-- «Listo» sin él cuando trae productos del Market.
--
-- El índice único (order_id, kind) de market_stock_movements
-- solo permitía UN movimiento por tipo y orden: una orden con
-- varios productos necesita un movimiento «venta» por producto
-- y sucursal, así que el índice pasa a
-- (order_id, kind, product_id, branch).
--
-- Migración ADITIVA: columnas nuevas con defecto 0 en `orders`
-- (las órdenes anteriores quedan con la parte Market en 0 y se
-- comportan exactamente como hoy) y el reemplazo del índice.
ALTER TABLE `orders` ADD COLUMN `market_subtotal` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `market_tps` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `market_tvq` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `market_picked_at` integer;
--> statement-breakpoint
DROP INDEX `market_stock_movements_order_kind`;
--> statement-breakpoint
CREATE UNIQUE INDEX `market_stock_movements_order_kind_product` ON `market_stock_movements` (`order_id`,`kind`,`product_id`,`branch`);
