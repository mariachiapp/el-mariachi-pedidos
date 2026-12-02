-- Cierre mensual para la contadora (2026-12-02): el cierre se
-- genera desde TODOS los registros del período (no desde la
-- ventana de pedidos recientes de ninguna pantalla) y responde,
-- por razón social y sucursal: cuánto se vendió de comida y
-- cuánto se facturó de envío, cuánto se cobró y se devolvió,
-- cuánto costó entregar (Uber Direct y reparto propio), cuánto
-- llegó al banco y qué queda pendiente de revisión.
--
-- orders.is_test: marca manual del dueño («Marcar como prueba»
-- en el detalle del pedido del Portal). El cierre EXCLUYE los
-- pedidos de prueba de las ventas y los cuenta en «À réviser»
-- como excluidos por marca; nunca se borran.
ALTER TABLE `orders` ADD COLUMN `is_test` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- Marca manual «aussi enregistré dans Clover»: NO hay conexión
-- con Clover; el dueño marca a mano las ventas que también
-- registró en su sistema Clover y el cierre las cuenta UNA sola
-- vez (son la misma fila de pedido), dejándolas a la vista.
ALTER TABLE `orders` ADD COLUMN `also_in_clover` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- Razones sociales (empresas) configurables en el Portal: nombre
-- legal, NEQ y números de TPS/TVQ TAL COMO los configura el
-- dueño. Nacen vacíos: los documentos muestran «Non configuré»
-- y el cierre lo cuenta como pendiente. NUNCA se inventan.
CREATE TABLE `companies` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `legal_name` text NOT NULL,
  `neq` text NOT NULL DEFAULT '',
  `tps_number` text NOT NULL DEFAULT '',
  `tvq_number` text NOT NULL DEFAULT '',
  `address` text NOT NULL DEFAULT '',
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
-- Sucursales asignadas a cada razón social. Una sucursal
-- pertenece a UNA empresa en la configuración vigente; el cierre
-- guarda la foto de la configuración que aplicó.
CREATE TABLE `company_branches` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `company_id` integer NOT NULL REFERENCES `companies`(`id`),
  `branch` text NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `company_branches_branch_unique` ON `company_branches` (`branch`);
--> statement-breakpoint
-- Cierres mensuales EMITIDOS, por versión: cada generación guarda
-- una fila NUEVA (la anterior queda intacta y descargable) con la
-- foto de las cifras, el PDF y el Excel tal como se emitieron, la
-- foto de la empresa aplicada y el estado (brouillon = borrador
-- «Provisoire» con pendientes; approuve = aprobado por el dueño).
CREATE TABLE `monthly_closings` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `year` integer NOT NULL,
  `month` integer NOT NULL,
  `company_id` integer NOT NULL,
  `branch` text NOT NULL,
  `closing_number` text NOT NULL,
  `version` integer NOT NULL,
  `status` text NOT NULL DEFAULT 'brouillon',
  `provisional` integer NOT NULL DEFAULT 1,
  `company_snapshot_json` text NOT NULL DEFAULT '{}',
  `figures_json` text NOT NULL DEFAULT '{}',
  `pdf_blob_key` text NOT NULL DEFAULT '',
  `xlsx_blob_key` text NOT NULL DEFAULT '',
  `criterion` text NOT NULL DEFAULT 'date_commande',
  `generated_at` integer NOT NULL,
  `approved_at` integer,
  `approved_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `monthly_closings_scope_version_unique` ON `monthly_closings` (`year`, `month`, `company_id`, `branch`, `version`);
--> statement-breakpoint
-- Ajustes posteriores a un cierre: cuando llega una factura o
-- una corrección después de emitido (o aprobado) un cierre, la
-- nueva versión se genera con un ajuste fechado y con motivo
-- obligatorio; la versión anterior se conserva.
CREATE TABLE `closing_adjustments` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `closing_id` integer NOT NULL REFERENCES `monthly_closings`(`id`),
  `reason` text NOT NULL,
  `actor` text NOT NULL DEFAULT '',
  `created_at` integer NOT NULL
);
--> statement-breakpoint
-- Facturas de Uber Direct: la casa recibe UNA factura del socio
-- que puede cubrir varios pedidos. Se guarda su referencia, el
-- nombre legal del emisor (si no coincide con la razón social
-- configurada, la factura queda «à réviser»), el período, los
-- totales declarados y el archivo original adjunto.
CREATE TABLE `uber_invoices` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `reference` text NOT NULL,
  `issuer_name` text NOT NULL DEFAULT '',
  `company_id` integer,
  `period_start` text NOT NULL DEFAULT '',
  `period_end` text NOT NULL DEFAULT '',
  `total_cents` integer NOT NULL DEFAULT 0,
  `tax_cents` integer NOT NULL DEFAULT 0,
  `file_blob_key` text,
  `file_name` text,
  `source` text NOT NULL DEFAULT 'manuel',
  `status` text NOT NULL DEFAULT 'ok',
  `review_reason` text NOT NULL DEFAULT '',
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uber_invoices_reference_unique` ON `uber_invoices` (`reference`);
--> statement-breakpoint
-- Cargos de cada factura de Uber, uno por línea: entrega,
-- cancelación o ajuste, con su impuesto y su vínculo al pedido
-- (automático por el id de entrega de Uber, o manual cuando no
-- se puede identificar con certeza). La huella (fingerprint)
-- hace idempotente la importación: el mismo archivo dos veces
-- no duplica cargos.
CREATE TABLE `uber_invoice_charges` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `invoice_id` integer NOT NULL REFERENCES `uber_invoices`(`id`),
  `fingerprint` text NOT NULL,
  `uber_delivery_id` text,
  `description` text NOT NULL DEFAULT '',
  `charge_type` text NOT NULL DEFAULT 'livraison',
  `amount_cents` integer NOT NULL DEFAULT 0,
  `tax_cents` integer NOT NULL DEFAULT 0,
  `order_id` integer REFERENCES `orders`(`id`),
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uber_invoice_charges_invoice_fingerprint_unique` ON `uber_invoice_charges` (`invoice_id`, `fingerprint`);
--> statement-breakpoint
-- Gasto de reparto propio: los repartidores cobran por hora
-- ($17/h, nómina), así que el gasto se registra UNA vez por
-- período y sucursal, con su comprobante opcional. Una fila
-- puede además vincularse a UN pedido (pago por entrega con
-- comprobante); la distribución por pedido que se derive de la
-- nómina se etiqueta siempre «estimé» y nunca duplica el gasto.
CREATE TABLE `delivery_expenses` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `company_id` integer,
  `branch` text NOT NULL,
  `period_start` text NOT NULL,
  `period_end` text NOT NULL,
  `amount_cents` integer NOT NULL DEFAULT 0,
  `order_id` integer REFERENCES `orders`(`id`),
  `proof_blob_key` text,
  `proof_name` text,
  `note` text NOT NULL DEFAULT '',
  `created_by` text NOT NULL DEFAULT '',
  `created_at` integer NOT NULL
);
--> statement-breakpoint
-- Libro de movimientos de dinero (Stripe): cada cobro, reembolso,
-- comisión y transferencia queda vinculado a su pedido y a su
-- payout, con las fechas POR SEPARADO (venta, cobro, reembolso,
-- transferencia, depósito). «Transfert envoyé» (Stripe pagó) no
-- es «dépôt confirmé» (el banco lo recibió): la confirmación
-- bancaria la marca el dueño en el Portal y hasta entonces el
-- monto cuenta como pendiente.
CREATE TABLE `payment_ledger` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `order_id` integer REFERENCES `orders`(`id`),
  `kind` text NOT NULL,
  `stripe_payment_intent_id` text,
  `stripe_charge_id` text,
  `stripe_refund_id` text,
  `stripe_payout_id` text,
  `amount_cents` integer NOT NULL DEFAULT 0,
  `fee_cents` integer NOT NULL DEFAULT 0,
  `sale_at` integer,
  `collected_at` integer,
  `refund_at` integer,
  `transfer_at` integer,
  `deposit_at` integer,
  `bank_confirmed_at` integer,
  `bank_confirmed_by` text,
  `note` text NOT NULL DEFAULT '',
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
