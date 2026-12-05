-- Foto propia por OPCIÓN de un grupo de elección de un platillo:
-- mapa JSON {grupo: {opción: clave del archivo en el almacén de
-- blobs}} que sube el dueño desde el Portal, con el mismo patrón
-- que las fotos por presentación (migración 0040). La primera en
-- usarlo: la salsa de las Enchiladas — al elegir «Rojas» o
-- «Verdes» en la ficha, el cliente ve la foto de ESA salsa.
-- '{}' = ninguna opción tiene foto propia (se ve la del platillo).
ALTER TABLE `menu_items` ADD COLUMN `choice_photos_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
-- Las Enchiladas ganan el grupo de elección «Salsa» (obligatorio,
-- una sola: Rojas o Verdes, sin diferencia de precio), AL FINAL de
-- sus grupos: las posiciones de Queso/Crema/Huevo no se mueven,
-- para que las líneas ya guardadas de pedidos anteriores sigan
-- significando lo mismo. En una base nueva el catálogo ya siembra
-- el grupo y esta sentencia no encuentra el renglón (la migración
-- corre antes de la siembra) o no hace nada si ya estuviera.
UPDATE `menu_items`
SET `choices_json` = json_set(`choices_json`, '$.Salsa', json('["Rojas", "Verdes"]'))
WHERE `item_key` = 'enchiladas'
  AND json_extract(`choices_json`, '$.Salsa') IS NULL;
