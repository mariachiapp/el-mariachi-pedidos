-- Origen del descuento de un pedido cuando NO vino de un cupón:
-- «welcome» = el descuento de bienvenida del 30% en el primer
-- pedido de un cliente recién registrado (automático, sin código;
-- el monto va en la columna discount de siempre). Null en los
-- pedidos sin descuento y en los que trajeron cupón o código
-- impreso (esos se distinguen por su coupon_code).
ALTER TABLE `orders` ADD COLUMN `discount_source` text;
