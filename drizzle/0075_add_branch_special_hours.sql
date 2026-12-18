-- Horarios especiales por fecha y sucursal (2026-12-18): el dueño
-- captura feriados desde el Portal (fecha, cerrada o apertura y
-- cierre de ese día) y esa fecha manda entera sobre el horario de
-- la semana, en el servidor y en el cliente. Antes solo existía el
-- horario por día de la semana, así que cerrar en Navidad habría
-- exigido tocar el viernes de TODAS las semanas y acordarse de
-- revertirlo.
ALTER TABLE `branch_settings` ADD COLUMN `special_hours_json` text NOT NULL DEFAULT '[]';
--> statement-breakpoint
-- Las fechas que Brian definió el 2026-12-18, para las tres
-- sucursales: 24 dic cierra 20:00, 25 dic cerrado, 31 dic hasta
-- 20:00 y 1 ene cerrado. La apertura del 24 y del 31 NO se inventa:
-- sale del jueves que cada sucursal ya tiene guardado en
-- hours_json (el 24 y el 31 de 2026 caen en jueves, índice 4), con
-- 11:00 solo si ese dato no tuviera forma de hora. El cierre
-- guardado de ese jueves se conserva en los días cerrados para que
-- reabrir una fecha en el Portal no parta de cero. Solo se siembra
-- donde la columna sigue vacía: re-aplicar no pisa ediciones.
UPDATE `branch_settings`
SET `special_hours_json` = json_array(
  json_object(
    'date', '2026-12-24', 'closed', json('false'),
    'open', CASE WHEN json_extract(`hours_json`, '$[4].open') GLOB '[0-2][0-9]:[0-5][0-9]'
      THEN json_extract(`hours_json`, '$[4].open') ELSE '11:00' END,
    'close', '20:00'
  ),
  json_object(
    'date', '2026-12-25', 'closed', json('true'),
    'open', CASE WHEN json_extract(`hours_json`, '$[5].open') GLOB '[0-2][0-9]:[0-5][0-9]'
      THEN json_extract(`hours_json`, '$[5].open') ELSE '11:00' END,
    'close', CASE WHEN json_extract(`hours_json`, '$[5].close') GLOB '[0-2][0-9]:[0-5][0-9]'
      THEN json_extract(`hours_json`, '$[5].close') ELSE '22:00' END
  ),
  json_object(
    'date', '2026-12-31', 'closed', json('false'),
    'open', CASE WHEN json_extract(`hours_json`, '$[4].open') GLOB '[0-2][0-9]:[0-5][0-9]'
      THEN json_extract(`hours_json`, '$[4].open') ELSE '11:00' END,
    'close', '20:00'
  ),
  json_object(
    'date', '2027-01-01', 'closed', json('true'),
    'open', CASE WHEN json_extract(`hours_json`, '$[5].open') GLOB '[0-2][0-9]:[0-5][0-9]'
      THEN json_extract(`hours_json`, '$[5].open') ELSE '11:00' END,
    'close', CASE WHEN json_extract(`hours_json`, '$[5].close') GLOB '[0-2][0-9]:[0-5][0-9]'
      THEN json_extract(`hours_json`, '$[5].close') ELSE '22:00' END
  )
)
WHERE `special_hours_json` = '[]';
