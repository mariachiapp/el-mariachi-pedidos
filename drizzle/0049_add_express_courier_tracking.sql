-- Seguimiento del repartidor del socio (Delivery Express) dentro
-- de la comanda de cocina: una fila por pedido exprés con la foto
-- del viaje que comparte el socio — repartidor (nombre, nota, foto,
-- vehículo, placa parcial, teléfono anonimizado), su última
-- ubicación y cuándo se recibió, la hora estimada de llegada a la
-- sucursal (pickup_eta), si el socio ya lo marca «inminente» en el
-- tramo de recogida y cuándo sonó ese aviso en cocina.
--
-- La fila la alimentan DOS caminos con los mismos datos: el sondeo
-- del tablero (GET de la entrega) y el webhook oficial del socio
-- (event.courier_update / event.delivery_status) cuando el dueño lo
-- registre en su panel. Si el socio cambia de repartidor o la app
-- recrea la entrega, la fila se REEMPLAZA entera: nunca se mezclan
-- datos de dos repartidores ni de dos viajes.
--
-- Estos datos son SOLO de cocina: jamás viajan en el pedido
-- público que ve el cliente (su seguimiento sigue abriendo el
-- enlace del socio, como hasta hoy).
CREATE TABLE `express_courier_tracking` (
  `order_id` integer PRIMARY KEY NOT NULL REFERENCES `orders`(`id`),
  `uber_delivery_id` text,
  `courier_name` text,
  `courier_rating` text,
  `courier_img_href` text,
  `vehicle_type` text,
  `vehicle_make` text,
  `vehicle_model` text,
  `vehicle_color` text,
  `vehicle_license_plate` text,
  `courier_phone` text,
  `courier_phone_pin` text,
  `pickup_code` text,
  `lat` real,
  `lng` real,
  `location_updated_at` integer,
  `pickup_eta` integer,
  `dropoff_eta` integer,
  `courier_imminent` integer DEFAULT 0 NOT NULL,
  `imminent_leg` text,
  `arrived_at` integer,
  `synced_at` integer
);
