-- Preferencias del cliente (migración 0052): las que manda su
-- Perfil → Configuración. Viven en la fila del cliente (la cuenta
-- registrada o el perfil del dispositivo): así le siguen a
-- cualquier teléfono donde entre con su cuenta y el servidor las
-- puede honrar al mandar avisos.
--
-- `notify_orders_sms`: 1 = le llegan los SMS de estado de sus
-- pedidos (recibido, en preparación, listo…); 0 = el cliente los
-- apagó en su Perfil y notifyOrderSms no le manda NINGUNO (el
-- personal sigue recibiendo sus push igual). El consentimiento de
-- promociones ya existía (`marketing_consent`): no se duplica.
--
-- `pref_branch` / `pref_fulfillment` / `pref_tip_percent`: los
-- valores con los que un carrito NUEVO abre por defecto (su
-- sucursal favorita, recoger o entrega y su propina de siempre).
-- NULL = sin preferencia guardada: la app usa su lógica de
-- siempre. Lo que el cliente cambie a mano en la sesión manda
-- sobre estos valores; son solo el punto de partida.
ALTER TABLE `customers` ADD COLUMN `notify_orders_sms` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `pref_branch` text;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `pref_fulfillment` text;
--> statement-breakpoint
ALTER TABLE `customers` ADD COLUMN `pref_tip_percent` integer;
