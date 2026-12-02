-- Sonido de aviso de comanda nueva de la cocina: una sola fila con
-- la elección del dueño, compartida por todos los aparatos de
-- cocina. `sound` es la clave del timbre elegido (fuerte, campana,
-- alarma, melodia, timbre o propio); cuando es «propio», suena el
-- archivo que el dueño subió, guardado en el almacén de blobs con
-- la clave de `custom_blob_key`. La fila nace al leerse por primera
-- vez, con «fuerte» (el timbre de siempre).
CREATE TABLE `kitchen_sound_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sound` text DEFAULT 'fuerte' NOT NULL,
	`custom_blob_key` text,
	`custom_mime` text DEFAULT '' NOT NULL,
	`custom_name` text DEFAULT '' NOT NULL,
	`updated_at` integer NOT NULL
);
