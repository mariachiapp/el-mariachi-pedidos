-- Pantalla de pedido («Haciendo tu pedido…»): imagen de fondo y
-- muñeco de temporada editables desde Portal → Marketing →
-- «Pantalla de pedido». Dos claves de blob nuevas en la fila única
-- de site_settings, con el mismo patrón que la foto de portada
-- (hero_image_blob_key) y el logotipo (logo_blob_key): NULL = la
-- pantalla usa sus defectos (fondo crema y la mascota de siempre).
-- Migración ADITIVA: solo agrega columnas; no toca filas.
ALTER TABLE `site_settings` ADD COLUMN `order_screen_bg_blob_key` text;
--> statement-breakpoint
ALTER TABLE `site_settings` ADD COLUMN `order_screen_mascot_blob_key` text;
