-- Artículo profesional y precios avanzados (Etapa 3 del
-- administrador profesional de menús). Migración ADITIVA: solo
-- agrega columnas nuevas a `menu_items`; con todas vacías, cada
-- platillo cuesta y se comporta EXACTAMENTE como hoy.
--
-- Nombre y descripción por idioma: mapas JSON {"es": "...",
-- "en": "..."} con la traducción del nombre/descripción del
-- platillo. El texto principal sigue en `name`/`description`
-- (los platillos del dueño están en francés); un idioma sin
-- traducción cae al principal al mostrarse.
ALTER TABLE `menu_items` ADD COLUMN `name_i18n_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE `menu_items` ADD COLUMN `description_i18n_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
-- Precio por sucursal: mapa JSON {sucursal: {presentación:
-- centavos}}. Manda sobre el precio base SOLO en esa sucursal;
-- '{}' o una presentación ausente = precio base.
ALTER TABLE `menu_items` ADD COLUMN `branch_prices_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
-- Precio por modalidad: mapa JSON {"pickup": {presentación:
-- centavos}, "delivery": {presentación: centavos}}. Manda sobre
-- el base en esa modalidad; vacío = base.
ALTER TABLE `menu_items` ADD COLUMN `fulfillment_prices_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
-- Precio promocional del artículo con vigencia: objeto JSON
-- {"variants": {presentación: centavos}, "startsAt": ms,
-- "endsAt": ms} (instantes UTC; el dueño los captura en hora de
-- Toronto). Dentro de la ventana manda sobre todos los demás
-- precios; fuera, como si no existiera. '{}' = sin promoción.
ALTER TABLE `menu_items` ADD COLUMN `promo_price_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
-- Costo de producción del platillo, en centavos. PRIVADO: solo
-- lo lee el Portal (acción de administrador); jamás sale en la
-- respuesta pública del menú. NULL = sin costo capturado.
ALTER TABLE `menu_items` ADD COLUMN `cost_cents` integer;
--> statement-breakpoint
-- Código interno del platillo (texto libre, solo Portal). NULL o
-- vacío = sin código. Tampoco sale jamás al cliente.
ALTER TABLE `menu_items` ADD COLUMN `internal_code` text;
--> statement-breakpoint
-- Límite de unidades de este platillo por pedido (el servidor lo
-- valida al ordenar). NULL = sin límite.
ALTER TABLE `menu_items` ADD COLUMN `order_limit` integer;
--> statement-breakpoint
-- Tiempo de preparación informativo, en minutos. Solo lo ve el
-- Portal; NO alimenta las promesas de tiempo al cliente.
ALTER TABLE `menu_items` ADD COLUMN `prep_minutes` integer;
