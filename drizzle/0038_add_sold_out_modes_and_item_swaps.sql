-- Agotado con modo y vencimiento (cocina) y cambios de artículo.
--
-- Las dos tablas de disponibilidad por sucursal ganan el MODO del
-- apagado que marca la cocina desde su pestaña «Disponibilidad del
-- menú»: `mode` = 'today' (agotado por hoy: se reactiva solo al
-- empezar el día siguiente en hora de Toronto, guardado en
-- `expires_at` como el instante UTC de esa medianoche) o 'until'
-- (agotado hasta reactivarlo a mano). Las filas que ya existían
-- quedan con mode NULL y se leen como 'until', que es como el
-- portal siempre funcionó. El portal, al encender o apagar, limpia
-- modo y vencimiento (su apagado es el de siempre, sin fecha).
--
-- El cambio de artículo en un pedido ya pagado («Ofrecer cambio»)
-- NO crea tabla: vive en el JSON de la línea dentro de
-- orders.lines_json, junto a la foto de la línea que el servidor ya
-- guarda (platillo, presentación y opciones elegidas). Ahí quedan el
-- estado del cambio, las alternativas ofrecidas, la opción elegida,
-- cuándo se ofreció, si ya salió el recordatorio y cómo se resolvió
-- (incluido el reembolso parcial del artículo, con su id de Stripe).
ALTER TABLE `menu_item_availability` ADD COLUMN `mode` text;
--> statement-breakpoint
ALTER TABLE `menu_item_availability` ADD COLUMN `expires_at` integer;
--> statement-breakpoint
ALTER TABLE `menu_item_option_availability` ADD COLUMN `mode` text;
--> statement-breakpoint
ALTER TABLE `menu_item_option_availability` ADD COLUMN `expires_at` integer;
