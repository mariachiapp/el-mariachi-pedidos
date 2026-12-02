-- Hora prometida por la cocina (Etapa 1 del tablero estilo Uber
-- Eats Orders): en los pedidos «lo antes posible» la fija la
-- cocina al aceptar — ahora + los minutos que elige (10/15/20/25/
-- 30) — y puede extenderla durante la preparación con +5/+10/+15;
-- el cliente ve la hora resultante en su seguimiento. En los
-- pedidos programados la promesa es la hora que eligió el cliente
-- (pickup_time) y esta columna queda en null, salvo que la cocina
-- la extienda: entonces guarda la hora programada más el extra.
-- Null en pedidos sin aceptar y en todos los anteriores.
ALTER TABLE `orders` ADD COLUMN `promised_at` integer;
