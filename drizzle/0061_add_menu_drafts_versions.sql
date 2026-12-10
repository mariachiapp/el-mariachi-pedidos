-- Borrador, publicación e historial del menú (Etapa 4 del
-- administrador profesional de menús). Migración ADITIVA: solo
-- crea dos tablas NUEVAS; el menú publicado sigue viviendo en
-- las tablas de siempre y es la única verdad para el cliente
-- hasta que el dueño publica.
--
-- `menu_drafts`: EL borrador del menú completo (una sola fila):
-- una foto completa del CONTENIDO del menú (platillos,
-- secciones, membresías, biblioteca de grupos y vínculos) en
-- `content_json`, sobre la que el administrador trabaja sin que
-- nada se vea en el menú público. La DISPONIBILIDAD (agotados de
-- cocina y del portal, por sucursal y por opción) NO vive aquí:
-- sigue aplicándose al momento sobre el menú en vivo.
-- `scheduled_at` guarda la publicación programada (instante UTC;
-- el dueño la captura en hora de Toronto) y `base_version` el
-- número de la versión publicada de la que salió el borrador.
CREATE TABLE `menu_drafts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `content_json` text DEFAULT '{}' NOT NULL,
  `base_version` integer DEFAULT 0 NOT NULL,
  `updated_at` integer NOT NULL,
  `updated_by` text DEFAULT '' NOT NULL,
  `scheduled_at` integer,
  `scheduled_by` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
-- `menu_versions`: el historial de publicaciones. Cada
-- publicación guarda su foto completa del contenido publicado
-- (`content_json`, la misma forma que el borrador), cuándo se
-- publicó (hora de Toronto al mostrarse), quién la publicó y el
-- resumen de cambios (`summary_json`: platillos y grupos
-- agregados, modificados y eliminados, y si las secciones
-- cambiaron). Una versión anterior se puede VER y se puede
-- restaurar COMO BORRADOR (nunca directo al menú en vivo).
CREATE TABLE `menu_versions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `version_number` integer NOT NULL,
  `published_at` integer NOT NULL,
  `published_by` text DEFAULT '' NOT NULL,
  `summary_json` text DEFAULT '{}' NOT NULL,
  `content_json` text DEFAULT '{}' NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_versions_number` ON `menu_versions` (`version_number`);
