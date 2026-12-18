-- Aviso del dueño por push (2026-12-17): cada pedido nuevo de
-- cualquiera de las tres sucursales le suena en su teléfono,
-- aunque la pantalla esté bloqueada. Sin SMS: es el mismo Web
-- Push que ya usan Cocina y Repartidor.
--
-- La trampa que esta migración desarma: push_subscriptions tenía
-- el endpoint como único, y Cocina re-guarda su fila con la
-- última sucursal vista cada vez que su tablero se abre. Con una
-- sola fila por aparato, abrir Cocina en Frontenac le habría
-- movido al dueño su aviso a Frontenac y habría perdido las
-- otras dos. La unicidad pasa a (endpoint, role): la fila
-- «dueno» vive aparte, sin sucursal, y ninguna re-escritura de
-- cocina o repartidor la toca. Las filas existentes no cambian
-- (cada endpoint tenía una sola, así que el índice nuevo no
-- puede chocar con nada).
DROP INDEX IF EXISTS `push_subscriptions_endpoint`;
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_role` ON `push_subscriptions` (`endpoint`, `role`);
--> statement-breakpoint
-- Una sola notificación por pedido, aunque el pago se confirme
-- por varios caminos a la vez (la página y el webhook de Stripe,
-- por ejemplo: el webhook reclama el pago de forma atómica, pero
-- las confirmaciones de la página leen «procesando» y luego
-- actualizan sin condición). Mismo patrón de reclamo que
-- window_push_sent_at (0066): la marca se reclama con una
-- actualización condicionada antes de mandar el aviso de
-- llegada, y sin claves VAPID no se reclama nada. Null en los
-- pedidos anteriores.
ALTER TABLE `orders` ADD COLUMN `new_order_push_sent_at` integer;
