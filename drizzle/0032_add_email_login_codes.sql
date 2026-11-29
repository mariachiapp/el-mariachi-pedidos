-- Inicio de sesión de clientes con código por correo: cada vez que
-- un cliente pide entrar, se genera un código de 6 dígitos, se
-- guarda SOLO su hash SHA-256 en esta tabla (el código en claro
-- viaja únicamente en el correo que manda Brevo) y vence a los 10
-- minutos. `attempts` cuenta los intentos fallidos contra ese
-- código (máximo 5) y `used_at` marca cuándo se usó: un código
-- usado o vencido nunca vuelve a servir. Los renglones también son
-- el registro para los límites de envío: espera de 60 segundos
-- entre códigos y máximo 5 envíos por correo por hora.
CREATE TABLE `email_login_codes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`code_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`used_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `email_login_codes_email_idx` ON `email_login_codes` (`email`);
