-- Mariachi Market, Etapa 2 (respaldo automático y feature flag):
-- dos piezas aditivas y sin ningún dato del Market todavía.
--
-- 1) El interruptor del Market: columna nueva en la fila única de
--    site_settings, con el patrón de las migraciones 0065–0067.
--    DEFAULT 0 = apagado: con el flag apagado el comportamiento y
--    los datos del restaurante quedan idénticos a hoy; el cliente
--    solo recibe el dato `marketEnabled` en getSiteContent y
--    ninguna interfaz pública lo pinta en esta etapa.
-- 2) El libro de respaldos (backup_runs): una fila por corrida del
--    respaldo automático (programada) o manual («Respaldar
--    ahora»), con su resultado. La tabla nace vacía; sin destino
--    configurado por variables de entorno el respaldo duerme y
--    esta tabla simplemente no recibe filas.
-- Migración ADITIVA: solo agrega una columna y una tabla; no
-- toca filas ni tablas existentes.
ALTER TABLE `site_settings` ADD COLUMN `market_enabled` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `backup_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`db_bytes` integer DEFAULT 0 NOT NULL,
	`blobs_bytes` integer DEFAULT 0 NOT NULL,
	`destination` text DEFAULT '' NOT NULL,
	`error` text DEFAULT '' NOT NULL
);
