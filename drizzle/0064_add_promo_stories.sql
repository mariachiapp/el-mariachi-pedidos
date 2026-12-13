-- Historias de promos de Inicio (2026-12-13): círculos con foto
-- bajo el carrusel de portadas que el cliente toca para abrir un
-- visor a pantalla completa. El dueño las manda desde Portal →
-- Marketing → «Historias», con el mismo patrón que las portadas
-- (hero_slides): foto en blobs (`image_blob_key`), platillo
-- opcional al que lleva el botón «Pedir ahora» (`item_key`), orden
-- sin huecos (`position`), encendido (`active`) y ventana de
-- vigencia opcional (`starts_at`/`ends_at`, NULL = sin límite).
--
-- La migración es ADITIVA: crea una tabla nueva y no toca ninguna
-- fila existente. La tabla nace VACÍA — sin historias creadas por
-- el dueño, la fila de historias no se pinta en Inicio y la
-- pantalla queda exactamente como estaba.
CREATE TABLE `promo_stories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`image_blob_key` text,
	`title` text DEFAULT '' NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`item_key` text,
	`active` integer DEFAULT 1 NOT NULL,
	`starts_at` integer,
	`ends_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
