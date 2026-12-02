-- Etapa 2 de cocina (2026-12-02): dos datos nuevos, sin tocar lo
-- existente.
--
-- 1) `branch_settings.busy`: el «Modo ocupado» de la sucursal. Lo
--    enciende y apaga la cocina (acción setKitchenBusy) o el portal;
--    mientras está activo, la cocina propone por defecto 30 minutos
--    al aceptar un pedido (en vez de 15) y el tablero lo anuncia.
--    No cambia nada del lado del cliente: el tiempo prometido que ve
--    en el seguimiento es el mismo `promised_at` de siempre.
ALTER TABLE `branch_settings` ADD COLUMN `busy` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
-- 2) `staff_users.branch`: sucursal fija del trabajador. NULL = puede
--    trabajar en todas (todas las cuentas existentes quedan así, sin
--    cambios). Cuando trae una sucursal, las acciones de cocina de
--    ese trabajador solo operan sobre pedidos y disponibilidad de ESA
--    sucursal; el admin nunca queda atado. Lo pone y lo quita el
--    portal (acción setStaffUserBranch).
ALTER TABLE `staff_users` ADD COLUMN `branch` text;
