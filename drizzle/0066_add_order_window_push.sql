-- Aviso push al entrar un programado a su ventana de
-- preparación (2026-12-14): la sección «Programados» de Cocina
-- (PR #85) dejó un hueco — al entrar la ventana, el pedido pasa
-- solo al tablero activo pero la cocina no se entera si la
-- tablet está bloqueada (el timbre de la página no puede
-- sonar). Esta columna guarda cuándo el barrido mandó el aviso
-- push de ventana; es la marca de «una sola vez por pedido».
-- Null en todos los pedidos existentes y en los «lo antes
-- posible», que conservan solo su aviso de llegada.
ALTER TABLE `orders` ADD COLUMN `window_push_sent_at` integer;
