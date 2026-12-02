-- Sesiones de clientes por dispositivo (2026-12-02): antes la sesión
-- vivía en dos columnas del renglón del cliente y entrar en un
-- segundo teléfono mataba la sesión del primero en silencio (su
-- historial de cuenta salía vacío). Cada entrada crea ahora su
-- propio renglón en esta tabla; las columnas viejas se conservan y
-- la búsqueda de sesión acepta ambos caminos, así que ninguna
-- sesión viva se pierde con esta migración.
CREATE TABLE `customer_sessions` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `customer_id` integer NOT NULL REFERENCES `customers`(`id`),
  `token_hash` text NOT NULL UNIQUE,
  `expires_at` integer NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `customer_sessions_customer_idx` ON `customer_sessions` (`customer_id`);
