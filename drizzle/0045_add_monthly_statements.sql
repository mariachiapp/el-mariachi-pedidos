-- Relevé mensual para la contadora (2026-12-02): el dueño pidió un
-- estado de cuenta mensual por restaurante, estilo el relevé de
-- Uber Eats, generado por la app el día 1 de cada mes con las cifras
-- del mes anterior y descargable en PDF desde Portal → Reportes.
--
-- 1) orders.stripe_fee_cents: la comisión REAL de Stripe del cobro
--    del pedido (la de su transacción de balance), cacheada en el
--    pedido la primera vez que un relevé la necesita, para que
--    regenerar el documento no vuelva a preguntar a Stripe y la
--    cifra quede estable. Null = aún no recuperada (pago al recoger
--    o comisión no recuperable: el relevé lo dice, nunca la estima).
ALTER TABLE `orders` ADD COLUMN `stripe_fee_cents` integer;
--> statement-breakpoint
-- 2) Relevés ya emitidos: la FOTO de las cifras (figures_json) y el
--    PDF viven guardados tal como se emitieron; si después se edita
--    un pedido, el relevé emitido NO cambia. `branch` guarda el
--    nombre de la sucursal o «Consolidado» (la suma de las tres).
--    Único por (año, mes, sucursal): la generación automática es
--    idempotente y nunca duplica un relevé.
CREATE TABLE `monthly_statements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`year` integer NOT NULL,
	`month` integer NOT NULL,
	`branch` text NOT NULL,
	`statement_number` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`figures_json` text NOT NULL,
	`pdf_blob_key` text NOT NULL,
	`email_status` text DEFAULT 'pending' NOT NULL,
	`email_detail` text DEFAULT '' NOT NULL,
	`generated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `monthly_statements_period_branch_idx` ON `monthly_statements` (`year`, `month`, `branch`);
--> statement-breakpoint
CREATE UNIQUE INDEX `monthly_statements_number_idx` ON `monthly_statements` (`statement_number`);
--> statement-breakpoint
-- 3) Ajustes del relevé: una sola fila (id = 1) con los correos que
--    reciben los relevés automáticos cada mes (separados por comas).
--    Nace con el correo del restaurante; el dueño lo cambia en
--    Portal → Reportes → Relevé mensual (p. ej. el de su contadora).
CREATE TABLE `statement_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`recipients` text DEFAULT 'pozoleriaelmariachi@gmail.com' NOT NULL,
	`updated_at` integer NOT NULL
);
