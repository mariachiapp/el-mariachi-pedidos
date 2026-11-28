-- Carrusel de portadas de Inicio (hero_slides): varias fotos con
-- título, subtítulo y platillo opcional, en el orden que el dueño
-- deja en Marketing. La portada única de site_settings (hero_*)
-- queda en desuso y no se borra.
CREATE TABLE `hero_slides` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `position` integer NOT NULL DEFAULT 0,
  `image_blob_key` text,
  `title` text NOT NULL DEFAULT '',
  `subtitle` text NOT NULL DEFAULT '',
  `item_key` text,
  `active` integer NOT NULL DEFAULT 1,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
-- Portada 1: la portada actual del dueño, copiada de site_settings
-- (o los textos de siempre si Marketing aún no tiene fila). Solo se
-- siembra si la tabla nace vacía.
INSERT INTO `hero_slides` (`position`, `image_blob_key`, `title`, `subtitle`, `item_key`, `active`, `created_at`, `updated_at`)
SELECT
  1,
  NULLIF((SELECT `hero_image_blob_key` FROM `site_settings` LIMIT 1), ''),
  COALESCE(NULLIF((SELECT `hero_title` FROM `site_settings` LIMIT 1), ''), 'Combo de 6 tacos + boisson'),
  COALESCE(NULLIF((SELECT `hero_subtitle` FROM `site_settings` LIMIT 1), ''), 'Arma tu combo con tus carnes favoritas. El sabor de México en Montréal.'),
  (SELECT `hero_item_key` FROM `site_settings` LIMIT 1),
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `hero_slides`);
--> statement-breakpoint
-- Portada 2: el Gran Combo El Mariachi ($99), con la foto de tacos
-- del menú (el combo no tiene foto propia).
INSERT INTO `hero_slides` (`position`, `image_blob_key`, `title`, `subtitle`, `item_key`, `active`, `created_at`, `updated_at`)
SELECT
  2,
  'menu-photos/tacos-mwz5slu1.jpg',
  'Gran Combo El Mariachi',
  '6 tacos, 6 quesabirrias, huarache gigante, pozole y horchata para compartir.',
  'gran-combo-el-mariachi',
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `hero_slides` WHERE `position` = 2);
--> statement-breakpoint
-- Portada 3: frase de la casa con la foto del pozole; sin platillo,
-- su botón baja al menú.
INSERT INTO `hero_slides` (`position`, `image_blob_key`, `title`, `subtitle`, `item_key`, `active`, `created_at`, `updated_at`)
SELECT
  3,
  'menu-photos/pozole-de-mixto-mwydie08.jpg',
  'El sabor de México en Montréal',
  'Pozole, tacos y quesabirrias hechos al momento.',
  NULL,
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM `hero_slides` WHERE `position` = 3);
