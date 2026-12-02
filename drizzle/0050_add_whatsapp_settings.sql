-- Conexión de WhatsApp oficial (plataforma de Meta, Cloud API) por
-- coexistencia: el número del dueño (+1 514-979-5528) sigue viviendo
-- en su app WhatsApp Business (clientes, catálogo y chats intactos)
-- y a la vez queda conectado a la plataforma para que la app pueda
-- mandar los avisos de pedido por WhatsApp en el futuro.
--
-- Una sola fila (id = 1) con el resultado del registro incrustado
-- oficial de Meta (Embedded Signup, modo coexistencia) que el dueño
-- corre desde Portal → Avisos SMS: la app de Meta que usa, la
-- configuración de registro elegida, la cuenta de WhatsApp Business
-- (WABA) y el número que quedaron conectados, y el token de acceso
-- de la cuenta. El token es SECRETO: vive solo en el servidor,
-- ninguna respuesta lo devuelve al cliente y nunca se registra en
-- los logs; el portal solo muestra el estado de la conexión.
CREATE TABLE `whatsapp_settings` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `meta_app_id` text DEFAULT '' NOT NULL,
  `embedded_config_id` text DEFAULT '' NOT NULL,
  `waba_id` text DEFAULT '' NOT NULL,
  `phone_number_id` text DEFAULT '' NOT NULL,
  `display_phone` text DEFAULT '' NOT NULL,
  `access_token` text DEFAULT '' NOT NULL,
  `status` text DEFAULT 'sin_conectar' NOT NULL,
  `subscribed_apps` integer DEFAULT 0 NOT NULL,
  `connected_at` integer,
  `updated_at` integer NOT NULL
);
