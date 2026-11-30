-- Foto de perfil del cliente registrado: clave del archivo en el
-- almacén de blobs (customer-photos/…) que sube desde su Perfil.
-- Null en los perfiles de dispositivo (invitados) y en las cuentas
-- que todavía no suben su foto; la app muestra entonces su inicial.
ALTER TABLE `customers` ADD COLUMN `photo_key` text;
