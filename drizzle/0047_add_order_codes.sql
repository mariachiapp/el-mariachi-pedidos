-- Código público del pedido (migración 0047): 5 caracteres de un
-- alfabeto sin ambigüedades (sin 0/O ni 1/I) que el cliente, la
-- cocina y el dueño usan para referirse al pedido («Pedido C9D8E»)
-- en vez del número consecutivo. El número (id) sigue existiendo
-- como referencia interna y secundaria del Portal. La columna nace
-- NULL en los pedidos viejos: el servidor les asigna su código al
-- arrancar (relleno idempotente con reintento ante colisiones) y
-- cada pedido nuevo nace ya con el suyo. El índice único es la
-- garantía final de que dos pedidos nunca comparten código.
ALTER TABLE `orders` ADD COLUMN `code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `orders_code_unique` ON `orders` (`code`);
