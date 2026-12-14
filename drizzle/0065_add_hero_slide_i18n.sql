-- Portadas del carrusel por idioma (2026-12-14, DIS-2): título y
-- subtítulo propios para francés, español e inglés en hero_slides.
-- El cliente muestra el texto de su idioma con respaldo al
-- francés y, si tampoco hay, al texto heredado (title/subtitle),
-- que NO se toca: ninguna portada existente pierde su texto ni
-- queda en blanco.
--
-- Relleno inicial, SOLO donde ya hay texto aprobado por el dueño:
-- la portada del Gran Combo lleva hoy el subtítulo en español
-- «6 tacos, 6 quesabirrias, huarache gigante, pozole y horchata
-- para compartir.»; se guarda ese mismo texto como su subtítulo
-- en español y su traducción francesa ya entregada y aprobada
-- («6 tacos, 6 quesabirrias, huarache géant, pozole et horchata à
-- partager.»). Ninguna otra portada recibe texto inventado: sus
-- campos por idioma quedan NULL y se sigue viendo su texto
-- heredado en todos los idiomas, como hasta hoy.
ALTER TABLE `hero_slides` ADD COLUMN `title_fr` text;
--> statement-breakpoint
ALTER TABLE `hero_slides` ADD COLUMN `title_es` text;
--> statement-breakpoint
ALTER TABLE `hero_slides` ADD COLUMN `title_en` text;
--> statement-breakpoint
ALTER TABLE `hero_slides` ADD COLUMN `subtitle_fr` text;
--> statement-breakpoint
ALTER TABLE `hero_slides` ADD COLUMN `subtitle_es` text;
--> statement-breakpoint
ALTER TABLE `hero_slides` ADD COLUMN `subtitle_en` text;
--> statement-breakpoint
UPDATE `hero_slides`
SET `subtitle_es` = `subtitle`,
    `subtitle_fr` = '6 tacos, 6 quesabirrias, huarache géant, pozole et horchata à partager.'
WHERE `subtitle` = '6 tacos, 6 quesabirrias, huarache gigante, pozole y horchata para compartir.';
