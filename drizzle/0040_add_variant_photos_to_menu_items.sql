-- Foto propia por PRESENTACIÓN de un platillo: mapa JSON
-- {etiqueta de la presentación: clave del archivo en el almacén de
-- blobs} que sube el dueño desde el Portal. Cada presentación de
-- «Tacos» («1 taco», «3 tacos + bebida», «6 tacos + bebida») se ve
-- como su propia tarjeta en el menú del cliente, y con esto cada
-- una puede llevar SU foto; la presentación sin foto propia sigue
-- mostrando la foto del platillo (photo_blob_key) o la de
-- referencia. '{}' = ninguna presentación tiene foto propia.
ALTER TABLE `menu_items` ADD COLUMN `variant_photos_json` text DEFAULT '{}' NOT NULL;
