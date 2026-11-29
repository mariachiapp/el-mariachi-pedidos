-- Cancelación de pedidos por el cliente (seguimiento del pedido):
-- cuándo canceló el cliente su propio pedido desde la app. Null
-- mientras el pedido sigue su curso normal. El resultado del dinero
-- se lee junto con payment_status: «reembolsado» = se le devolvió
-- todo (recogida o entrega básica dentro de los 5 minutos);
-- «pagado» con cancelled_at = entrega exprés cobrada sin reembolso
-- (el socio cobra por servicio y no se recupera); cualquier otro
-- estado con cancelled_at = nunca se cobró nada.
ALTER TABLE `orders` ADD COLUMN `cancelled_at` integer;
