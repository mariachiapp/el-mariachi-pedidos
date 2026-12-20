// Drizzle schema for this space.
//
// This file declares the typed shape of your tables — the runtime view
// your action handlers query against. The SQL files under drizzle/ are
// the operations that, applied in order at build time, land app.db at
// that shape. Migrations are not auto-generated from this file (rename
// vs drop-and-create is ambiguous, and we keep migration semantics
// explicit), so when you change the schema you also write the
// corresponding SQL in a new migration.

import {
index,
integer,
primaryKey,
real,
sqliteTable,
text,
uniqueIndex,
type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

// Un pedido para recoger. `linesJson` guarda las líneas ya cotizadas por
// el servidor ({label, count, cents}); los montos van en centavos CAD.
export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Código público del pedido (migración 0047): 5 caracteres sin
  // ambigüedades (sin 0/O ni 1/I) generados al crear el pedido, con
  // índice único en la base. Es el identificador que ven el cliente,
  // la cocina y el Portal («Pedido C9D8E»); el id consecutivo queda
  // como referencia interna/secundaria. Null solo en pedidos
  // anteriores a la función hasta que el relleno del arranque les
  // asigna el suyo.
  code: text("code"),
  // Clave generada por el cliente para que un reintento no duplique el pedido.
  orderKey: text("order_key").notNull().unique(),
  branch: text("branch").notNull(),
  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull(),
  linesJson: text("lines_json").notNull(),
  subtotal: integer("subtotal").notNull(),
  tps: integer("tps").notNull(),
  tvq: integer("tvq").notNull(),
  total: integer("total").notNull(),
  // Parte de Mariachi Market DENTRO de la misma orden (fusión
  // del carrito, migración 0072): subtotal e impuestos de SOLO
  // las líneas del Market. `subtotal`/`tps`/`tvq`/`total` de
  // arriba son los totales unificados (restaurante + Market);
  // la parte del restaurante es la resta. 0 en pedidos sin
  // productos del Market y en todos los anteriores a la fusión.
  marketSubtotal: integer("market_subtotal").notNull().default(0),
  marketTps: integer("market_tps").notNull().default(0),
  marketTvq: integer("market_tvq").notNull().default(0),
  // Beneficios unificados (migración 0073): porción del descuento,
  // del crédito sobre productos y del crédito ganado atribuida al
  // Market. Los totales de la orden siguen en discount/creditUsed/
  // creditEarned; estas columnas mantienen honesta la separación
  // interna de relevé y cierre. Pedidos anteriores: 0, correcto
  // porque entonces el Market estaba fuera de los beneficios.
  marketDiscount: integer("market_discount").notNull().default(0),
  marketCreditUsed: integer("market_credit_used").notNull().default(0),
  marketCreditEarned: integer("market_credit_earned").notNull().default(0),
  // Cuándo el personal confirmó el surtido (picking) de la parte
  // Market de la orden. Sin él, una orden con Market no puede
  // pasar a «Listo». Null en pedidos sin Market.
  marketPickedAt: integer("market_picked_at", { mode: "timestamp_ms" }),
  // 0 = Por preparar, 1 = En preparación, 2 = Listos,
  // 3 = cerrado: «Recogido» en recogida (lo marca la cocina al
  // entregar el pedido al cliente en el mostrador) o entregado en
  // entrega a domicilio (lo pone el repartidor al entregar).
  stage: integer("stage").notNull().default(0),
  // Momentos del flujo de cocina estilo tablet de pedidos: cuándo el
  // personal aceptó el pedido (pasa a En preparación), cuándo lo marcó
  // listo (o entregado, en entregas) y cuándo se imprimió la comanda
  // por última vez. Null mientras no ha pasado.
  acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
  readyAt: integer("ready_at", { mode: "timestamp_ms" }),
  printedAt: integer("printed_at", { mode: "timestamp_ms" }),
  // Cuándo el cliente recogió su pedido en tienda (solo recogida):
  // lo guarda la cocina al marcar «Recogido» (etapa 3). Null en
  // entregas a domicilio y mientras el pedido sigue esperando.
  pickedUpAt: integer("picked_up_at", { mode: "timestamp_ms" }),
  // Hora prometida por la cocina (migración 0042): en los pedidos
  // «lo antes posible» la fija la cocina al aceptar (ahora + los
  // minutos que elige) y puede extenderla en preparación con
  // +5/+10/+15. En los programados la promesa es la hora que
  // eligió el cliente (pickup_time) y esta columna queda en null,
  // salvo que la cocina la extienda (guarda la programada + extra).
  // Null en pedidos sin aceptar y en todos los anteriores.
  promisedAt: integer("promised_at", { mode: "timestamp_ms" }),
  // Propina en centavos CAD: porcentaje del subtotal elegido por el
  // cliente al pagar (0, 10, 15 o 20%). Sin impuestos.
  tip: integer("tip").notNull().default(0),
  // Descuento en centavos CAD aplicado por un cupón de Marketing
  // (promotions): lo calcula el servidor al crear el pedido y reduce
  // la base de impuestos (TPS/TVQ se cobran sobre subtotal −
  // descuento + envío). 0 en los pedidos sin cupón y en todos los
  // pedidos anteriores a esta función.
  discount: integer("discount").notNull().default(0),
  // Código del cupón que produjo el descuento, tal como lo creó el
  // dueño en Marketing. Null si el pedido no llevó cupón.
  couponCode: text("coupon_code"),
  // Origen del descuento cuando NO vino de un cupón: «welcome» = el
  // descuento de bienvenida del 30% en el primer pedido de un
  // cliente recién registrado (automático, sin código; el monto va
  // en discount). Null en los pedidos sin descuento y en los de
  // cupón o código impreso (esos se distinguen por coupon_code).
  discountSource: text("discount_source"),
  // Hora programada elegida por el cliente: "ASAP" (lo antes posible) o
  // "HH:MM" de hoy en hora de Montréal. En recogida es la hora a la que
  // pasa por su pedido; en entrega, la hora a la que quiere que llegue
  // a su domicilio. Los pedidos anteriores a esta función quedan en
  // null y se tratan como ASAP.
  pickupTime: text("pickup_time"),
  // "recoger" (en tienda) o "entrega" (a domicilio). Los pedidos
  // anteriores a esta función quedan en null y se leen como "recoger".
  fulfillment: text("fulfillment"),
  // Dirección de entrega tal como la escribió el cliente, con ciudad y
  // código postal (solo pedidos de entrega).
  deliveryAddress: text("delivery_address"),
  // Distancia por carretera en km desde la sucursal elegida hasta la
  // dirección, calculada por el servidor al cotizar el envío.
  deliveryKm: real("delivery_km"),
  // Costo de envío en centavos CAD: $1.49/km. Ya va incluido en `total`
  // (con su TPS/TVQ); se guarda aparte para mostrarlo en el recibo.
  deliveryFee: integer("delivery_fee").notNull().default(0),
  // Modo de la entrega a domicilio: "basico" = repartidores propios
  // (el costo de arriba, $1.49/km); "expres" = socio externo con
  // tarifa cotizada en vivo (el costo de arriba es la tarifa del
  // socio sin impuestos, y su TPS/TVQ se cobra igual que en básico,
  // dentro de los impuestos del pedido). Los pedidos anteriores a
  // esta función quedan en "basico".
  deliveryMode: text("delivery_mode").notNull().default("basico"),
  // Entrega exprés: la cotización del socio con la que se creó el
  // pedido (su id y el costo sin impuestos que cobra al negocio).
  // Al confirmarse el pago se crea la entrega y se guardan su id y
  // su enlace de seguimiento en vivo, que el cliente abre desde su
  // seguimiento. Todo null en entregas básicas y en recogida.
  uberQuoteId: text("uber_quote_id"),
  uberDeliveryId: text("uber_delivery_id"),
  uberTrackingUrl: text("uber_tracking_url"),
  uberFeeCents: integer("uber_fee_cents"),
  // Estado de la entrega exprés normalizado a las palabras de la
  // app («searching», «courier_coming», «picked_up», «delivered»,
  // «canceled»): lo actualiza la sincronización con el socio y la
  // cocina lo usa para sus avisos de voz. Null mientras la entrega
  // no se crea (y siempre en básico/recogida).
  expressStatus: text("express_status"),
  // Departamento / apartamento del cliente (solo pedidos de entrega).
  deliveryUnit: text("delivery_unit"),
  // Cómo recibe la entrega: "puerta" (dejar en la puerta) o "persona"
  // (entregar en persona). Null en recogida y en pedidos anteriores.
  deliveryHandoff: text("delivery_handoff"),
  // Clave de acceso del edificio, si el cliente la indicó.
  deliveryAccessCode: text("delivery_access_code"),
  // Instrucciones libres del cliente para el repartidor.
  deliveryNotes: text("delivery_notes"),
  // Idioma que el cliente eligió al pedir ("es" | "fr" | "en"): los
  // SMS de aviso y la página de pago de Stripe salen en ese idioma.
  // Los pedidos anteriores a esta función quedan en "es".
  lang: text("lang").notNull().default("es"),
  // "pendiente" = paga al recoger; "procesando" = Checkout de Stripe
  // creado y esperando el pago; "pagado" cuando Stripe confirma el cargo.
  paymentStatus: text("payment_status").notNull().default("pendiente"),
  // Sesión de Stripe Checkout asociada al pedido (solo pagos en línea).
  stripeSessionId: text("stripe_session_id"),
  stripeCheckoutUrl: text("stripe_checkout_url"),
  // Cliente del perfil/billetera (customers.id) cuando el pedido se
  // hizo con el perfil de este dispositivo. Null en los pedidos sin
  // perfil (todos los anteriores a la billetera).
  customerId: integer("customer_id"),
  // Crédito Mariachi reservado al crear el pedido y gastado al
  // completarse (centavos): mientras el pedido vive, ese monto está
  // apartado del saldo disponible del cliente; al completarse se
  // asienta como movimiento 'spend' del libro. 0 en invitados y en
  // pedidos sin crédito.
  creditUsed: integer("credit_used").notNull().default(0),
  // Crédito Mariachi ganado por este pedido al completarse
  // (centavos): 3% de la base elegible (subtotal de productos ya con
  // descuentos y con el crédito usado en este pedido). Lo escribe el
  // asentamiento al completarse; 0 mientras tanto.
  creditEarned: integer("credit_earned").notNull().default(0),
  // PaymentIntent de Stripe cuando el pedido se pagó (o se está
  // pagando) con una tarjeta guardada de la billetera, sin pasar por
  // la página de Checkout. Null en pagos con Checkout y al recoger.
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  // 1 si la sesión se creó en la cuenta real (livemode), 0 en la de prueba.
  stripeLivemode: integer("stripe_livemode"),
  // Comisión REAL de Stripe del cobro de este pedido (centavos, la
  // de la transacción de balance del cargo): la cachea el relevé
  // mensual (migración 0045) la primera vez que la necesita, para no
  // volver a preguntar a Stripe en cada regeneración y para que la
  // cifra del relevé emitido quede estable. Null = aún no
  // recuperada (pago al recoger, o Stripe no la devolvió).
  stripeFeeCents: integer("stripe_fee_cents"),
  // Repartidor asignado a la entrega (drivers.id). Null mientras
  // ninguna entrega tiene repartidor (y en todos los pedidos de
  // recogida). Lo toma el propio repartidor desde el portal del
  // repartidor (claimDelivery) sobre un pedido ya listo y pagado.
  courierId: integer("courier_id"),
  // Estado de la entrega con repartidor: 0 = sin repartidor,
  // 1 = asignado (el repartidor tomó la entrega, va al restaurante),
  // 2 = llegó al restaurante, 3 = recogió el pedido y va en camino,
  // 4 = entregado. Solo avanza el repartidor asignado.
  courierStatus: integer("courier_status").notNull().default(0),
  // Momentos del flujo del repartidor. Null mientras no ha pasado.
  courierAssignedAt: integer("courier_assigned_at", {
    mode: "timestamp_ms",
  }),
  courierArrivedAt: integer("courier_arrived_at", { mode: "timestamp_ms" }),
  courierPickedUpAt: integer("courier_picked_up_at", {
    mode: "timestamp_ms",
  }),
  deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
  // Última ubicación del teléfono del repartidor mientras va en
  // camino (courier_status = 3): latitud/longitud y cuándo se
  // reportó. El cliente la ve en su seguimiento; nunca se comparte
  // el teléfono del repartidor.
  courierLat: real("courier_lat"),
  courierLng: real("courier_lng"),
  courierLocationAt: integer("courier_location_at", {
    mode: "timestamp_ms",
  }),
  // Coordenadas del domicilio de entrega, geocodificadas por el
  // servidor cuando el repartidor toma la entrega (o en su primera
  // ubicación): son el pin de destino del mapa del cliente. Null si
  // la dirección no se pudo geocodificar.
  deliveryDestLat: real("delivery_dest_lat"),
  deliveryDestLng: real("delivery_dest_lng"),
  // Foto de confirmación de la entrega: el repartidor la toma al
  // llegar al domicilio (blob propio) y sin ella no puede marcar
  // «Entregado». Null mientras la entrega no tiene foto.
  deliveryPhotoBlobKey: text("delivery_photo_blob_key"),
  deliveryPhotoAt: integer("delivery_photo_at", { mode: "timestamp_ms" }),
  // Cuándo canceló el cliente su propio pedido desde el seguimiento
  // (botón «Cancelar pedido»). Null mientras el pedido sigue su
  // curso. El resultado del dinero se lee con `payment_status`:
  // «reembolsado» = devolución completa (recogida o entrega básica
  // cancelada dentro de los 5 minutos); «pagado» con esta fecha =
  // entrega exprés cobrada SIN reembolso (el socio cobra por
  // servicio y no se recupera); cualquier otro estado con esta
  // fecha = nunca se cobró nada (pago en línea sin completar o
  // pagar al recoger).
  cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
  // Anulación automática por no aceptación (migración 0058): el
  // sistema anula el pedido si la cocina no lo acepta en 2 horas
  // desde que vence (ver UNACCEPTED_ORDER_TTL_MINUTES en
  // actions.ts). Guarda el mismo instante que `cancelledAt` y
  // distingue la anulación automática de la cancelación del
  // cliente (en las del cliente queda null).
  autoCancelledAt: integer("auto_cancelled_at", {
    mode: "timestamp_ms",
  }),
  // Aviso push de ventana de preparación (migración 0066):
  // cuándo el barrido avisó a la cocina que un pedido
  // PROGRAMADO entró a su ventana de preparación (su hora
  // prometida menos 45 minutos). Null = aún no avisado. Es la
  // marca de «una sola vez»: el barrido lo reclama con una
  // actualización condicionada antes de mandar el aviso, así
  // ningún programado suena dos veces aunque el barrido corra
  // en cada sondeo del tablero. Los pedidos «lo antes posible»
  // nunca lo reciben: su aviso es el de llegada, como siempre.
  windowPushSentAt: integer("window_push_sent_at", {
    mode: "timestamp_ms",
  }),
  // Aviso push de pedido nuevo (migración 0074): cuándo salió el
  // aviso de llegada a la cocina de la sucursal y a los aparatos
  // del dueño. Es la marca de «una sola vez por pedido», con el
  // mismo patrón de reclamo de windowPushSentAt: sin ella, un
  // pago confirmado por dos caminos a la vez (la página y el
  // webhook de Stripe, p. ej.) podía hacer sonar dos veces el
  // mismo pedido. Null en los pedidos anteriores a la función.
  newOrderPushSentAt: integer("new_order_push_sent_at", {
    mode: "timestamp_ms",
  }),
  // Cuándo el pedido se volvió REAL para la cocina (migración
  // 0076, incidente del 2026-12-19): al nacer, si paga al recoger
  // o nace pagado; al confirmarse Stripe, si nació en
  // «procesando»; o al caer un intento rechazado/expirado de
  // recogida a «pendiente». Null mientras el pago con tarjeta
  // sigue sin confirmar. La alarma de Cocina mide su ventana de
  // 15 minutos desde aquí, no desde la creación: un pago que se
  // confirma 25 minutos después de abrir el intento igual suena
  // una vez al abrir o recargar el tablero.
  confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
  // Cuándo Stripe confirmó el COBRO (migración 0076): solo lo
  // llenan los caminos que ven el pago pasar (sondeo del cliente,
  // webhook, tarjeta guardada y su 3-D Secure). Null en pedidos
  // anteriores a la columna y en los que nunca se cobraron en
  // línea: el detalle de personal muestra «—», nunca una hora
  // inventada (por eso no se rellena con la creación, a
  // diferencia de confirmedAt). Viaja SOLO en la respuesta de
  // personal, junto al id de Stripe.
  paidAt: integer("paid_at", { mode: "timestamp_ms" }),
  // Marca manual de PRUEBA (migración 0048): el dueño la pone en
  // el detalle del pedido del Portal («Marcar como prueba») a los
  // pedidos que él o el personal hicieron para probar. El cierre
  // mensual los EXCLUYE de las ventas y los cuenta en «À réviser»
  // como excluidos por marca. Nunca se borran. 0 en todos los
  // pedidos reales y en los anteriores a la función.
  isTest: integer("is_test").notNull().default(0),
  // Marca manual «también registrado en Clover» (migración
  // 0048): no hay conexión con Clover; el dueño marca la venta
  // a mano y el cierre mensual la cuenta una sola vez.
  alsoInClover: integer("also_in_clover").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Repartidores propios del restaurante. Los crea el dueño en el
// Portal («Repartidores»): nombre y teléfono, sin cuentas ni
// contraseñas — en el portal del repartidor, cada quien elige su
// nombre de la lista para ver y tomar entregas. La tabla nace vacía:
// no se siembra ningún repartidor. `active` = 0 apaga al repartidor
// (ya no puede tomar entregas nuevas; conserva su historial).
export const drivers = sqliteTable("drivers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  // 1 = puede tomar entregas; 0 = desactivado en el portal.
  active: integer("active").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Menú editable del portal del restaurante. Cada fila es un platillo:
// el dueño cambia nombre, descripción, precios por presentación y foto,
// lo oculta o lo muestra, y agrega platillos nuevos. La tabla se siembra
// una sola vez desde el catálogo original (server/src/catalog.ts) la
// primera vez que se pide el menú; desde entonces esta tabla es el menú
// vigente y el servidor cotiza los pedidos con ella. `variants_json` y
// `choices_json` guardan los mapas del catálogo ({etiqueta: centavos} y
// {grupo: [opciones]}). `photo_blob_key` apunta a la foto propia que el
// dueño subió (blob); sin foto se usa la foto de referencia del catálogo.
// `variant_photos_json` (migración 0040) guarda el mapa {etiqueta de la
// presentación: clave del blob} con la foto propia de CADA presentación:
// las presentaciones de «Tacos» se ven como tarjetas separadas en el menú
// y cada una puede llevar su foto; la presentación sin foto propia usa
// la foto del platillo.
export const menuItems = sqliteTable("menu_items", {  id: integer("id").primaryKey({ autoIncrement: true }),
  // Clave estable del platillo (del nombre original); no cambia aunque
  // el dueño renombre el platillo.
  itemKey: text("item_key").notNull().unique(),
  category: text("category").notNull(),
  name: text("name").notNull(),
  // Tipo de preparación del catálogo (plain, tacos, pozole, ...). Los
  // platillos agregados en el portal son siempre "plain".
  kind: text("kind").notNull().default("plain"),
  variantsJson: text("variants_json").notNull(),
  // Mapa {presentación: clave del blob} con la foto propia de cada
  // presentación (migración 0040); '{}' = ninguna tiene foto propia.
  variantPhotosJson: text("variant_photos_json").notNull().default("{}"),
  // Mapa {grupo: {opción: clave del blob}} con la foto propia de
  // cada OPCIÓN de un grupo de elección (migración 0057); '{}' =
  // ninguna opción tiene foto propia.
  choicePhotosJson: text("choice_photos_json").notNull().default("{}"),
  choicesJson: text("choices_json").notNull().default("{}"),
  meat: text("meat"),
  description: text("description").notNull().default(""),
  // Traducciones del nombre y la descripción (Etapa 3, migración
  // 0060): mapas JSON {"es": "...", "en": "..."}; el principal
  // sigue en `name`/`description` y un idioma sin traducción cae
  // a él. '{}' = sin traducciones.
  nameI18nJson: text("name_i18n_json").notNull().default("{}"),
  descriptionI18nJson: text("description_i18n_json").notNull().default("{}"),
  // Precio por sucursal (migración 0060): {sucursal:
  // {presentación: centavos}}; manda sobre el base solo en esa
  // sucursal. '{}' = sin precios por sucursal.
  branchPricesJson: text("branch_prices_json").notNull().default("{}"),
  // Precio por modalidad (migración 0060): {"pickup": {...},
  // "delivery": {...}} con {presentación: centavos}; manda sobre
  // el base en esa modalidad. '{}' = sin precios por modalidad.
  fulfillmentPricesJson: text("fulfillment_prices_json")
    .notNull()
    .default("{}"),
  // Precio promocional con vigencia (migración 0060):
  // {"variants": {presentación: centavos}, "startsAt": ms,
  // "endsAt": ms}; dentro de la ventana manda sobre todo lo
  // demás. '{}' = sin promoción.
  promoPriceJson: text("promo_price_json").notNull().default("{}"),
  // Costo de producción en centavos (migración 0060). PRIVADO:
  // solo lo lee el Portal; nunca sale en el menú público.
  costCents: integer("cost_cents"),
  // Código interno del platillo (migración 0060), solo Portal.
  internalCode: text("internal_code"),
  // Límite de unidades de este platillo por pedido (migración
  // 0060); el servidor lo valida al ordenar. NULL = sin límite.
  orderLimit: integer("order_limit"),
  // Tiempo de preparación informativo en minutos (migración
  // 0060), solo Portal: no cambia las promesas al cliente.
  prepMinutes: integer("prep_minutes"),
  photoBlobKey: text("photo_blob_key"),
  // 1 = se ofrece a los clientes; 0 = oculto (no se puede pedir).
  available: integer("available").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Secciones del menú administrables desde el Portal (migración
// 0033): el dueño crea, renombra, reordena, oculta y borra las
// secciones que ven los clientes en Inicio (Tacos, Combos,
// Entradas…). Los platillos guardan sus secciones en la tabla de
// membresías `menu_item_categories` (migración 0055: un platillo
// puede estar en varias a la vez) y su categoría primaria en
// `menu_items.category`; esta tabla manda en el orden, la
// visibilidad y el catálogo oficial de nombres. Una sección oculta
// (visible = 0) desaparece de Inicio, y un platillo solo deja de
// ofrecerse cuando TODAS sus secciones están ocultas; un
// platillo cuya categoría NO esté en esta tabla se sigue mostrando
// (su sección va al final): ninguna comida desaparece por accidente.
export const menuCategories = sqliteTable("menu_categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Nombre de la sección, único: es el mismo texto que guardan los
  // platillos en menu_items.category.
  name: text("name").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
  // 1 = la sección se muestra en Inicio; 0 = oculta con sus platillos.
  visible: integer("visible").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Membresías de los platillos en las secciones (migración 0055):
// un platillo puede aparecer en VARIAS secciones a la vez («quiero
// repetir», Brian 2026-12-04), así que sus secciones viven en esta
// tabla y no solo en `menu_items.category`, que queda como la
// categoría PRIMARIA (la que usan los grupos de disponibilidad de
// cocina, los reportes y la predicción, que necesitan un solo
// valor). Invariantes: la primaria siempre es una de las membresías,
// todo platillo tiene al menos una membresía, y si se quita la
// membresía de la primaria otra membresía la reemplaza.
export const menuItemCategories = sqliteTable(
  "menu_item_categories",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => menuItems.id),
    // Nombre de la sección, el mismo texto que guarda menu_categories.
    category: text("category").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.category] }),
  ],
);

// Disponibilidad de cada platillo POR sucursal. El interruptor
// `available` de `menu_items` es global (oculta el platillo en las
// tres sucursales); esta tabla guarda la excepción por sucursal: una
// fila (item_key, branch, available = 0) significa «este platillo no
// se vende en esta sucursal, pero sí en las demás». Sin fila para un
// par platillo/sucursal, el platillo sigue al interruptor global. Así
// el dueño puede marcar «hoy no hay pozole en Frontenac» sin quitarlo
// de St-Michel ni de Bélanger.
export const menuItemAvailability = sqliteTable(
  "menu_item_availability",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Clave estable del platillo (menu_items.item_key).
    itemKey: text("item_key").notNull(),
    // Dirección de la sucursal, tal como aparece en BRANCHES.
    branch: text("branch").notNull(),
    // 1 = se vende en esta sucursal; 0 = no disponible solo aquí.
    available: integer("available").notNull().default(1),
    // Modo del apagado cuando lo marca la COCINA (migración 0038):
    // 'today' = agotado por hoy (se reactiva solo al empezar el día
    // siguiente en Toronto; el instante va en expiresAt) o 'until' =
    // agotado hasta reactivarlo. NULL en las filas del portal y en
    // las anteriores a la función: se lee como 'until'.
    mode: text("mode"),
    // Con mode = 'today', la medianoche de Toronto que reactiva el
    // platillo en esta sucursal. NULL en los demás casos.
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("menu_item_availability_item_branch").on(
      table.itemKey,
      table.branch,
    ),
  ],
);

// Disponibilidad de cada OPCIÓN de un platillo POR sucursal: una
// carne o una opción de un grupo de elección («Elige tu carne»,
// «Relleno», la presentación-carne de especialidades, flautas y
// quesabirrias) puede no estar disponible solo en una sucursal sin
// quitar el platillo completo. Una fila (item_key, branch,
// group_name, option_value, available = 0) significa «esta opción no
// se puede elegir en esta sucursal». Sin fila, la opción se puede
// elegir si el platillo se vende en la sucursal. `group_name` es el
// nombre del grupo tal como está en choices_json («Relleno»,
// «Elige tu carne», …) o «__variant__» cuando la opción es la
// presentación del platillo (la carne en Enchiladas, Chilaquiles,
// Enmoladas, flautas y quesabirrias, donde la carne ES la
// presentación).
export const menuItemOptionAvailability = sqliteTable(
  "menu_item_option_availability",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemKey: text("item_key").notNull(),
    branch: text("branch").notNull(),
    groupName: text("group_name").notNull(),
    optionValue: text("option_value").notNull(),
    // 1 = se puede elegir en esta sucursal; 0 = no disponible solo aquí.
    available: integer("available").notNull().default(1),
    // Modo del apagado de la cocina (migración 0038), igual que en
    // menu_item_availability: 'today' con su medianoche en
    // expiresAt, o 'until'. NULL = 'until'.
    mode: text("mode"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("menu_item_option_availability_item_branch_group_option").on(
      table.itemKey,
      table.branch,
      table.groupName,
      table.optionValue,
    ),
  ],
);

// Biblioteca central de grupos de modificadores (migración 0059,
// Etapa 2 del administrador profesional de menús): los grupos de
// elección reutilizables como entidades propias, para editarlos en
// UN solo lugar y vincularlos a muchos platillos sin duplicar la
// información. `internalName` es el nombre con el que el dueño lo
// busca en su biblioteca (único); `title` es el título que ve el
// cliente en la ficha; `defJson` guarda la definición completa del
// grupo en la MISMA forma v2/v3 de choices_json (una lista con un
// solo StoredChoiceGroup: required, multi, opciones con su recargo
// y los atributos del motor de modificadores). La definición
// vigente de cada platillo se sigue materializando en su
// choices_json al guardar (biblioteca + overrides del vínculo), así
// la cotización y la disponibilidad por opción no cambian de camino.
export const modifierGroups = sqliteTable(
  "modifier_groups",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Nombre interno del grupo en la biblioteca («Salsas de la
    // casa»): único, es como el dueño lo identifica; el cliente
    // nunca lo ve.
    internalName: text("internal_name").notNull(),
    // Título visible para el cliente en la ficha («Elige tu salsa»).
    title: text("title").notNull(),
    // Descripción interna del grupo (qué es, cuándo se usa); el
    // cliente no la ve.
    description: text("description").notNull().default(""),
    // La definición del grupo (forma v2/v3 de UN grupo, en JSON).
    defJson: text("def_json").notNull().default("[]"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("modifier_groups_internal_name").on(table.internalName),
  ],
);

// Vínculo platillo ↔ grupo de la biblioteca (migración 0059): un
// platillo puede vincular N grupos y un grupo puede estar vinculado
// a N platillos (un vínculo por pareja). `localName` es el nombre
// con el que el grupo quedó materializado en el choices_json de ESE
// platillo (el título de la biblioteca o el título del override):
// es la identidad que usan la disponibilidad por opción y las fotos
// de ese platillo, y la llave para re-materializar cuando el grupo
// compartido cambia. `overridesJson` guarda la capa de ajustes SOLO
// de este platillo (título visible, excepciones de precio por
// opción, opciones ocultas y reglas del grupo ajustadas) sin tocar
// el original para los demás.
export const menuItemModifierLinks = sqliteTable(
  "menu_item_modifier_links",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => menuItems.id),
    groupId: integer("group_id")
      .notNull()
      .references(() => modifierGroups.id),
    // Nombre del grupo tal como está en el choices_json del platillo.
    localName: text("local_name").notNull(),
    // Ajustes propios del platillo sobre el grupo vinculado, en JSON.
    overridesJson: text("overrides_json").notNull().default("{}"),
  },
  (table) => [
    uniqueIndex("menu_item_modifier_links_item_group").on(
      table.itemId,
      table.groupId,
    ),
    index("menu_item_modifier_links_group").on(table.groupId),
  ],
);

// Agotado por INGREDIENTE COMPARTIDO (migración 0063, Etapa 6 del
// administrador profesional de menús): la marca de agotado de UNA
// opción de un grupo de la BIBLIOTECA en una sucursal. Una fila
// (group_id, branch, option_value, available = 0) apaga esa opción
// en TODOS los platillos vinculados al grupo en esa sucursal, al
// momento — la identidad compartida es el grupo (decisión 3 del
// plan), no el nombre de la opción en cada platillo. Convive con
// la marca por platillo de menu_item_option_availability: la
// opción está apagada si CUALQUIERA de las dos está activa (la
// cocina apaga el ingrediente; el Portal, solo su platillo), y
// reactivar una no borra la otra. `mode` y `expires_at` son los
// mismos de la migración 0038 ('today', 'hour', 'close', 'until';
// NULL = 'until'). Sin fila, la opción compartida se puede elegir.
export const modifierGroupOptionAvailability = sqliteTable(
  "modifier_group_option_availability",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupId: integer("group_id")
      .notNull()
      .references(() => modifierGroups.id),
    branch: text("branch").notNull(),
    optionValue: text("option_value").notNull(),
    // 1 = se puede elegir en esta sucursal; 0 = agotada en todos
    // los platillos vinculados al grupo en esta sucursal.
    available: integer("available").notNull().default(1),
    mode: text("mode"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("modifier_group_option_availability_group_branch_option").on(
      table.groupId,
      table.branch,
      table.optionValue,
    ),
  ],
);

// EL borrador del menú completo (migración 0061, Etapa 4 del
// administrador profesional de menús): UNA sola fila con la foto
// completa del CONTENIDO del menú (platillos, secciones,
// membresías, biblioteca de grupos y vínculos) en `content_json`.
// El administrador trabaja sobre esa copia y NADA de eso se ve en
// el menú público ni afecta cotizaciones hasta que publica. La
// DISPONIBILIDAD (agotados por sucursal y por opción) no vive
// aquí: son las tablas menu_item_availability y
// menu_item_option_availability, que se siguen aplicando al
// momento sobre el menú en vivo, fuera del borrador.
export const menuDrafts = sqliteTable("menu_drafts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // La foto del contenido del menú en borrador (JSON).
  contentJson: text("content_json").notNull().default("{}"),
  // Número de la versión publicada de la que salió el borrador.
  baseVersion: integer("base_version").notNull().default(0),
  // Última vez que el borrador cambió y quién lo cambió.
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedBy: text("updated_by").notNull().default(""),
  // Publicación programada (instante UTC; el dueño la captura en
  // hora de Toronto). NULL = sin programar.
  scheduledAt: integer("scheduled_at", { mode: "timestamp_ms" }),
  // Quién programó la publicación: es el responsable que queda
  // registrado cuando el barrido la aplica solo.
  scheduledBy: text("scheduled_by").notNull().default(""),
});

// Historial de versiones del menú (migración 0061, Etapa 4): cada
// publicación guarda su foto completa del contenido publicado
// (`content_json`, la misma forma que el borrador), cuándo se
// publicó, quién la publicó y el resumen de qué cambió
// (`summary_json`). Una versión anterior se puede ver y se puede
// restaurar COMO BORRADOR, nunca directo al menú en vivo. La
// versión 1 es el menú que ya estaba en vivo cuando la capa de
// borradores se activó.
export const menuVersions = sqliteTable(
  "menu_versions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Número de versión correlativo (1, 2, 3…), único.
    versionNumber: integer("version_number").notNull(),
    publishedAt: integer("published_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    // Usuario del personal (administrador) que publicó.
    publishedBy: text("published_by").notNull().default(""),
    // Resumen de cambios de la publicación (JSON).
    summaryJson: text("summary_json").notNull().default("{}"),
    // La foto completa del contenido publicado (JSON).
    contentJson: text("content_json").notNull().default("{}"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("menu_versions_number").on(table.versionNumber),
  ],
);

// Menús programados con horario (migración 0062, Etapa 5 del
// administrador profesional de menús): además del MENÚ PRINCIPAL
// (el menú de siempre, activo siempre y sin horario — no es una
// fila de esta tabla), el dueño puede crear menús que COEXISTEN
// con él (decisión 1 del plan): durante la ventana de su horario,
// los platillos del menú programado se SUMAN a la oferta de sus
// sucursales; fuera de la ventana no se pueden pedir si no están
// también en el principal. Las definiciones de estos menús son
// configuración OPERATIVA: se editan en el Portal y se aplican EN
// VIVO (como los horarios de sucursal), NO viven en el borrador
// de la Etapa 4 ni una publicación las toca. La resolución de la
// ventana (bandas por día, cruce de medianoche, excepciones por
// fecha, America/Toronto con DST) vive en catalog.ts y la
// comparten cliente y servidor; la palabra final es la del
// servidor al cotizar.
export const menus = sqliteTable("menus", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Nombre del menú, el que ve el cliente como etiqueta en los
  // platillos del menú especial («Menú de noche»). Único sin
  // importar mayúsculas (se valida al guardar).
  name: text("name").notNull(),
  // 1 = el menú corre según su horario; 0 = apagado por completo
  // (nunca ofrece, esté en la hora que esté).
  active: integer("active").notNull().default(1),
  // Sucursales donde el menú aplica (JSON, direcciones de
  // BRANCHES). '[]' = las tres.
  branchesJson: text("branches_json").notNull().default("[]"),
  // Secciones completas que el menú incluye (JSON, nombres de
  // sección): todo platillo que pertenezca a una de estas
  // secciones es del menú (sin salir del principal por ello).
  categoriesJson: text("categories_json").notNull().default("[]"),
  // El horario del menú (JSON, la forma MenuSchedule de
  // catalog.ts): bandas por día de la semana y excepciones por
  // fecha, en hora de Montréal.
  scheduleJson: text("schedule_json")
    .notNull()
    .default('{"days":[[],[],[],[],[],[],[]],"exceptions":[]}'),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Libro de respaldos automáticos (Mariachi Market, Etapa 2;
// migración 0068): una fila por corrida del respaldo de la base de
// datos y del directorio de archivos hacia un destino externo
// S3-compatible (configurado SOLO por variables de entorno; ver
// server/src/backup.ts). `kind`: programado | manual. `status`:
// en_curso | ok | error. Sin destino configurado el respaldo
// duerme: no se crea ninguna fila y el restaurante ni se entera.
export const backupRuns = sqliteTable("backup_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  kind: text("kind").notNull().default("programado"),
  status: text("status").notNull().default("en_curso"),
  dbBytes: integer("db_bytes").notNull().default(0),
  blobsBytes: integer("blobs_bytes").notNull().default(0),
  // Etiqueta del destino («S3» o «archivo local»): jamás la
  // dirección ni las credenciales.
  destination: text("destination").notNull().default(""),
  error: text("error").notNull().default(""),
});

// =====================================================================
// Mariachi Market — Etapas 3 a 5 (migración 0069): el modelo de
// datos del supermercado. Todo nace con el prefijo `market_` y sin
// tocar ninguna tabla del restaurante (informe Etapa 1, §7.1).
// Con el flag `market_enabled` apagado ninguna de estas tablas se
// lee ni se escribe: las acciones market* pasan por el candado de
// server/src/market.ts antes de tocar nada.
// =====================================================================

// Categorías del supermercado en ÁRBOL: `parentId` null = raíz.
// `name` es un DATO (como las secciones del menú: se muestra tal
// cual, sin traducir). `visible` = 0 la oculta del catálogo
// público sin borrarla ni tocar sus productos.
export const marketCategories = sqliteTable("market_categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  parentId: integer("parent_id").references(
    (): AnySQLiteColumn => marketCategories.id,
  ),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  visible: integer("visible").notNull().default(1),
  icon: text("icon").notNull().default(""),
});

// El producto del Market (el SKU). `sku` es el código interno
// (único); `barcode` el código de barras del empaque (único
// cuando existe; varios productos pueden no tenerlo: NULL).
// `unit`: 'pieza' (se vende por unidad/empaque) o 'peso' (a
// granel: las cantidades de stock van en GRAMOS y el precio es
// por kilo). `taxClass`: 'gravada' (TPS + TVQ) o 'tasa_cero'
// (abarrotes básicos, tasa cero de TPS/TVQ en Canadá/Québec) —
// la clase es EDITABLE por producto y debe validarse con el
// contador antes de la primera VENTA (Etapa 8), no antes de
// catalogar. `costCents` es PRIVADO: jamás sale en respuestas
// públicas (precedente menu_items.cost_cents).
// `nameNormalized` (sin acentos, minúsculas) alimenta la
// búsqueda en servidor (§7.5).
export const marketProducts = sqliteTable(
  "market_products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sku: text("sku").notNull(),
    barcode: text("barcode"),
    brand: text("brand").notNull().default(""),
    name: text("name").notNull(),
    nameNormalized: text("name_normalized").notNull().default(""),
    // Presentación del empaque tal como la lee el cliente:
    // «500 g», «1 L», «12 pz»…
    presentation: text("presentation").notNull().default(""),
    unit: text("unit").notNull().default("pieza"),
    priceCents: integer("price_cents").notNull().default(0),
    featured: integer("featured").notNull().default(0),
    offerPriceCents: integer("offer_price_cents"),
    taxClass: text("tax_class").notNull().default("gravada"),
    costCents: integer("cost_cents"),
    photoBlobKey: text("photo_blob_key"),
    categoryId: integer("category_id").references(() => marketCategories.id),
    active: integer("active").notNull().default(1),
    // Límite de unidades por pedido (null = sin límite).
    orderLimit: integer("order_limit"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("market_products_sku").on(table.sku),
    uniqueIndex("market_products_barcode").on(table.barcode),
    index("market_products_category_active").on(table.categoryId, table.active),
    index("market_products_name_normalized").on(table.nameNormalized),
  ],
);

// Existencias por (producto, sucursal): PK compuesta. `branch`
// es el mismo texto de BRANCHES que usa todo el sistema.
// Bélanger es la bodega central: su fila es la de mayor volumen
// y el origen de las transferencias (Etapa 6). `qty` va en
// unidades para unit='pieza' y en gramos para unit='peso'.
// El saldo SOLO cambia dentro de la misma operación que asienta
// su movimiento en market_stock_movements (ver market.ts): el
// libro y el saldo nunca quedan en desacuerdo. `reserved`
// (migración 0070) es lo apartado por órdenes de transferencia
// PENDIENTES o EN TRÁNSITO en esa sucursal: lo disponible para
// vender o volver a apartar es siempre `qty - reserved`, y la
// reserva solo se mueve dentro de la transacción que crea,
// cancela o recibe la transferencia — nunca toca el libro de
// movimientos físicos.
export const marketStock = sqliteTable(
  "market_stock",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => marketProducts.id),
    branch: text("branch").notNull(),
    qty: integer("qty").notNull().default(0),
    reserved: integer("reserved").notNull().default(0),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.branch] }),
  ],
);

// El libro de movimientos de inventario, espejo del patrón de
// credit_movements. `kind`: recepcion | venta | reserva |
// liberacion | ajuste | merma | conteo | transferencia_salida |
// transferencia_entrada (en esta entrega solo se escriben
// recepcion, ajuste, merma y conteo; los demás quedan definidos
// para la Fase C y la Etapa 6). `qty` va CON SIGNO (la recepción
// suma, la merma resta; en 'conteo' guarda la DIFERENCIA contra
// el saldo anterior, para que el libro siempre cuadre sumando).
// `unitCostCents`: el costo unitario de la recepción (los demás
// tipos no lo llevan). El índice único (order_id, kind,
// product_id, branch) — migración 0072, antes era solo
// (order_id, kind) — hace idempotente cada movimiento de una
// orden por producto y sucursal (la «venta» al crearla y la
// «devolucion» al anularla): las filas con order_id NULL no
// chocan entre sí, como manda SQLite con los NULL en índices
// únicos.
export const marketStockMovements = sqliteTable(
  "market_stock_movements",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => marketProducts.id),
    branch: text("branch").notNull(),
    kind: text("kind").notNull(),
    qty: integer("qty").notNull(),
    unitCostCents: integer("unit_cost_cents"),
    orderId: integer("order_id").references(() => orders.id),
    // Usuario del personal que asentó el movimiento; null en los
    // automáticos del sistema (Fase C).
    staffUserId: integer("staff_user_id").references(() => staffUsers.id),
    note: text("note").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("market_stock_movements_order_kind_product").on(
      table.orderId,
      table.kind,
      table.productId,
      table.branch,
    ),
    index("market_stock_movements_product_branch").on(
      table.productId,
      table.branch,
    ),
  ],
);

// Agotado MANUAL por (producto, sucursal), espejo de
// menu_item_availability: manda sobre el número de stock
// (stock 10 pero agotado manual = no se vende), con los modos
// que el personal ya entiende de Cocina: 'today' (agotado por
// hoy, se reactiva solo a la medianoche de Toronto que guarda
// `expiresAt`) o 'until' (hasta reactivarlo a mano). Sin fila
// para un par, el producto sigue a su stock y a su interruptor
// `active`.
export const marketAvailability = sqliteTable(
  "market_availability",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => marketProducts.id),
    branch: text("branch").notNull(),
    // 1 = se vende en esta sucursal; 0 = agotado manual aquí.
    available: integer("available").notNull().default(1),
    mode: text("mode"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("market_availability_product_branch").on(
      table.productId,
      table.branch,
    ),
  ],
);

// Órdenes de transferencia entre sucursales (Etapa 6, migración
// 0070): la herramienta OPCIONAL de crecimiento para mover
// mercancía fuera de la bodega central. Bélanger es el único
// almacén físico del Market: las demás sucursales venden del
// stock central, así que transferir es la excepción deliberada,
// no la operación diaria. Ciclo de vida blindado:
// pendiente → en_transito → recibido, y cancelado SOLO desde
// pendiente (una orden en tránsito ya salió físicamente: se
// resuelve recibiéndola, con diferencias si falta mercancía).
// Al crearla (pendiente) cada línea APARTA su cantidad en el
// origen (market_stock.reserved); al recibirse, el origen libera
// la reserva y baja su saldo (salida + merma por la diferencia)
// y el destino sube el suyo (entrada), todo en una transacción
// con los movimientos enlazados por el folio. Cancelar desde
// pendiente solo libera reservas: no escribe movimientos.
// `folio` es único y secuencial («TR-0001», «TR-0002», …).
export const marketTransfers = sqliteTable(
  "market_transfers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    folio: text("folio").notNull(),
    fromBranch: text("from_branch").notNull(),
    toBranch: text("to_branch").notNull(),
    // pendiente | en_transito | recibido | cancelado
    status: text("status").notNull().default("pendiente"),
    note: text("note").notNull().default(""),
    createdBy: integer("created_by").references(() => staffUsers.id),
    sentBy: integer("sent_by").references(() => staffUsers.id),
    receivedBy: integer("received_by").references(() => staffUsers.id),
    cancelledBy: integer("cancelled_by").references(() => staffUsers.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
    receivedAt: integer("received_at", { mode: "timestamp_ms" }),
    cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("market_transfers_folio").on(table.folio),
    index("market_transfers_status").on(table.status),
  ],
);

// Láminas del carrusel de la portada del Market (Etapa 7,
// migración 0071): título, imagen (blob), enlace opcional a una
// categoría ('categoria') o a un producto ('producto') por su id,
// orden y si está activa. Solo las activas salen en la portada.
export const marketSlides = sqliteTable("market_slides", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull().default(""),
  imageBlobKey: text("image_blob_key"),
  linkType: text("link_type"),
  linkId: integer("link_id"),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Líneas de una orden de transferencia: un renglón por producto
// (índice único transfer+producto). `qty` es lo pedido/apartado;
// `received_qty` queda NULL hasta la recepción y guarda lo que
// el destino confirmó; la diferencia (qty - received_qty) es la
// pérdida, con su motivo obligatorio en `diff_reason`.
// `unit_cost_cents` es la FOTO del costo privado del producto al
// crear la orden: el valor económico de la transferencia se
// valúa a costo y no cambia si el costo se edita después. El
// costo jamás sale en vistas públicas (solo administración).
export const marketTransferLines = sqliteTable(
  "market_transfer_lines",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    transferId: integer("transfer_id")
      .notNull()
      .references(() => marketTransfers.id),
    productId: integer("product_id")
      .notNull()
      .references(() => marketProducts.id),
    qty: integer("qty").notNull(),
    receivedQty: integer("received_qty"),
    diffReason: text("diff_reason").notNull().default(""),
    unitCostCents: integer("unit_cost_cents"),
  },
  (table) => [
    uniqueIndex("market_transfer_lines_transfer_product").on(
      table.transferId,
      table.productId,
    ),
    index("market_transfer_lines_transfer").on(table.transferId),
  ],
);

// Platillos elegidos a mano dentro de un menú programado: la
// fila liga un menú con un platillo por su CLAVE estable
// (`item_key`, la misma que usan la disponibilidad y las fotos),
// así que renombrar el platillo o publicar un borrador no rompe
// el vínculo; si el platillo se elimina, la fila queda huérfana y
// las lecturas la ignoran. `exclusive` = 1 significa «solo en
// este menú»: el platillo SALE del menú principal y solo se
// puede pedir mientras alguno de sus menús esté en ventana en la
// sucursal. Con 0 (lo normal), el platillo sigue en el principal
// y el menú programado solo lo ETIQUETA cuando está en ventana.
export const menuScheduledItems = sqliteTable(
  "menu_scheduled_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    menuId: integer("menu_id")
      .notNull()
      .references(() => menus.id),
    // Clave estable del platillo (menu_items.item_key).
    itemKey: text("item_key").notNull(),
    // 1 = solo en este menú (fuera del principal); 0 = también en
    // el principal.
    exclusive: integer("exclusive").notNull().default(0),
  },
  (table) => [
    uniqueIndex("menu_scheduled_items_menu_item").on(
      table.menuId,
      table.itemKey,
    ),
  ],
);

// Opinión del cliente sobre un pedido ya recibido, estilo Uber Eats:
// cuando el pedido se entregó (o quedó listo para recoger), el cliente
// lo califica con estrellas (1–5) y puede marcar qué salió mal
// (`issues_json`: códigos de FEEDBACK_ISSUES en server/src/catalog.ts)
// y escribir un comentario. Una sola fila por pedido (índice único en
// `order_id`): si el cliente vuelve a enviar su opinión, se actualiza
// la misma fila. El dueño las lee en la sección «Opiniones» del Portal
// y marca `handled` = 1 cuando ya atendió el reporte (p. ej. llamó al
// cliente). La tabla nace vacía: solo se llena con opiniones reales de
// clientes.
export const orderFeedback = sqliteTable(
  "order_feedback",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Pedido calificado (orders.id).
    orderId: integer("order_id").notNull(),
    // Calificación con estrellas: 1 (muy mal) a 5 (excelente).
    rating: integer("rating").notNull(),
    // Códigos de problema marcados por el cliente, en JSON. "[]" cuando
    // todo llegó bien.
    issuesJson: text("issues_json").notNull().default("[]"),
    // Comentario libre del cliente (puede ir vacío).
    comment: text("comment").notNull().default(""),
    // 1 = el restaurante ya revisó/atendió esta opinión en el Portal.
    handled: integer("handled").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("order_feedback_order_id").on(table.orderId)],
);

// Queja del cliente sobre un pedido, enviada DESDE la propia app
// (tarjeta «¿Problemas con tu pedido?» de la pestaña «Pedidos»): qué
// pasó (`issue`: código de COMPLAINT_ISSUES en server/src/catalog.ts,
// "" si no marcó nada), qué pide para resolverlo (`wish`: código de
// COMPLAINT_WISHES — reembolso, crédito o que le envíen lo que
// faltó) y los detalles que escribió (`details`). Una sola fila por
// pedido (índice único en `order_id`): si el cliente vuelve a
// enviarla, se actualiza la misma fila y vuelve a quedar sin
// atender. El dueño las lee en la sección «Quejas» del Portal y
// marca `handled` = 1 cuando ya la atendió (p. ej. llamó al cliente
// al teléfono que el propio pedido guarda). La tabla nace vacía:
// solo se llena con quejas reales de clientes. Antes la queja salía
// por correo (Gmail/mailto:) y el dueño pidió que se enviara sin
// salir de la app, porque no hay cuentas de cliente: la queja se
// identifica con la clave de seguimiento del pedido, como la
// opinión.
export const orderComplaints = sqliteTable(
  "order_complaints",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Pedido del que se queja el cliente (orders.id).
    orderId: integer("order_id").notNull(),
    // Código de lo que pasó ("" = no marcó ninguna opción).
    issue: text("issue").notNull().default(""),
    // Código de lo que pide ("" = no marcó ninguna opción).
    wish: text("wish").notNull().default(""),
    // Detalles escritos por el cliente en la propia tarjeta.
    details: text("details").notNull().default(""),
    // 1 = el restaurante ya revisó/atendió esta queja en el Portal.
    handled: integer("handled").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("order_complaints_order_id").on(table.orderId)],
);

// Contenido de la portada de Inicio y de la marca, editable en la
// sección «Marketing» del Portal: el título y el subtítulo grandes
// del banner principal, su foto de fondo (blob propio; sin foto se
// usa la foto de tacos de siempre), el logotipo de la empresa (blob
// propio; sin logo subido se usa el logotipo que el dueño entregó,
// incluido en la app), los platillos destacados de «Los favoritos»
// (claves de menu_items, en orden) y el banner de oferta del final
// de Inicio (insignia, título, texto y platillo opcional al que lleva
// su botón). Una sola fila (id = 1) que se crea con los textos por
// defecto la primera vez que se lee; la tabla nace vacía.
export const siteSettings = sqliteTable("site_settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  heroTitle: text("hero_title").notNull().default(""),
  heroSubtitle: text("hero_subtitle").notNull().default(""),
  // Platillo al que lleva el botón del banner de portada (opcional):
  // null = el botón baja al menú.
  heroItemKey: text("hero_item_key"),
  heroImageBlobKey: text("hero_image_blob_key"),
  logoBlobKey: text("logo_blob_key"),
  // Pantalla de procesamiento del pedido («Haciendo tu pedido…»):
  // imagen de fondo y muñeco de temporada que el dueño pone en
  // Marketing para la temporada que quiera. NULL = los defectos de
  // la app (fondo crema y la mascota de siempre).
  orderScreenBgBlobKey: text("order_screen_bg_blob_key"),
  orderScreenMascotBlobKey: text("order_screen_mascot_blob_key"),
  // Mariachi Market (Etapa 2): el interruptor de la nueva unidad.
  // 1 = el Market está encendido; 0 (defecto) = apagado y el
  // restaurante queda idéntico a siempre. Lo cambia solo el
  // administrador desde Portal → Marketing (acción setMarketEnabled)
  // y TODAS las acciones market* lo verifican en el servidor: el
  // flag es el mecanismo de reversión primario del proyecto.
  marketEnabled: integer("market_enabled").notNull().default(0),
  // Claves de platillos destacados en Inicio, en JSON. "[]" = la app
  // elige los favoritos de siempre (tacos, quesabirrias, pozole…).
  popularKeysJson: text("popular_keys_json").notNull().default("[]"),
  // Banner de oferta de Inicio: si el título va vacío, no se muestra.
  offerBadge: text("offer_badge").notNull().default(""),
  offerTitle: text("offer_title").notNull().default(""),
  offerText: text("offer_text").notNull().default(""),
  offerItemKey: text("offer_item_key"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Portadas del carrusel de Inicio: varias fotos con título,
// subtítulo y platillo opcional, en el orden que el dueño deja en
// Marketing. `position` = 1, 2, 3… (sin huecos); `active` = 0 la
// oculta en Inicio sin borrarla. La foto vive en blobs
// (`image_blob_key`, p. ej. `site/hero-….png`); null = la portada se
// muestra sobre el degradado rojo de la marca. La portada única de
// `site_settings` (hero_*) quedó en desuso y no se borra.
export const heroSlides = sqliteTable("hero_slides", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  position: integer("position").notNull().default(0),
  imageBlobKey: text("image_blob_key"),
  title: text("title").notNull().default(""),
  subtitle: text("subtitle").notNull().default(""),
  // Título y subtítulo POR IDIOMA (migración 0065): el cliente
  // muestra el de su idioma con respaldo al francés y, si tampoco
  // hay, al texto heredado de arriba (title/subtitle). NULL o
  // vacío = sin texto en ese idioma.
  titleFr: text("title_fr"),
  titleEs: text("title_es"),
  titleEn: text("title_en"),
  subtitleFr: text("subtitle_fr"),
  subtitleEs: text("subtitle_es"),
  subtitleEn: text("subtitle_en"),
  // Clave del platillo que abre el botón de la portada
  // (menu_items.item_key); null = el botón baja al menú.
  itemKey: text("item_key"),
  active: integer("active").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Historias de promos de Inicio (Portal → Marketing → «Historias»):
// círculos con foto bajo el carrusel de portadas que abren un visor
// a pantalla completa. Mismo sistema que las portadas: la foto vive
// en blobs (`image_blob_key`, p. ej. `site/story-….png`); null = la
// historia usa la foto del platillo de `item_key` si lo tiene.
// `position` = 1, 2, 3… (sin huecos); `active` = 0 la oculta sin
// borrarla; `starts_at`/`ends_at` acotan su vigencia (null = sin
// límite en ese extremo). La tabla nace vacía: solo hay historias
// cuando el dueño las crea.
export const promoStories = sqliteTable("promo_stories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  position: integer("position").notNull().default(0),
  imageBlobKey: text("image_blob_key"),
  title: text("title").notNull().default(""),
  text: text("text").notNull().default(""),
  // Clave del platillo que abre el botón «Pedir ahora» del visor
  // (menu_items.item_key); null = la historia no lleva botón.
  itemKey: text("item_key"),
  active: integer("active").notNull().default(1),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Cupones de descuento de la sección «Marketing» del Portal. El
// cliente escribe el código en el carrito y el servidor lo valida y
// calcula el descuento al crear el pedido (el cliente nunca pone el
// monto): `kind` = "percent" (porcentaje sobre el subtotal, o solo
// sobre los platillos de `item_keys_json` cuando el dueño eligió en
// cuáles aplica) o "bogo"
// (en el platillo `item_key`, por cada `buy_qty` piezas el cliente se
// lleva `get_qty` gratis: el clásico 2×1 es buy_qty 1 y get_qty 1;
// «compra 2 y llévate 1» es buy_qty 2 y get_qty 1).
// `min_subtotal` es el subtotal mínimo en centavos para
// que el cupón aplique (0 = sin mínimo). `starts_at`/`ends_at`
// acotan la vigencia (null = sin límite en ese extremo). La tabla
// nace vacía: los cupones solo existen cuando el dueño los crea.
export const promotions = sqliteTable(
  "promotions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Código que escribe el cliente, en mayúsculas (único).
    code: text("code").notNull(),
    kind: text("kind").notNull().default("percent"),
    // Porcentaje de descuento (1–90) cuando kind = "percent".
    percent: integer("percent").notNull().default(0),
    // Platillos a los que aplica el porcentaje, en JSON (claves de
    // menu_items): "[]" = aplica a todo el pedido, como siempre; con
    // claves, el porcentaje solo descuenta las líneas de esos
    // platillos y su precio rebajado se anuncia en el menú.
    itemKeysJson: text("item_keys_json").notNull().default("[]"),
    // Platillo del 2×1 cuando kind = "bogo" (menu_items.item_key).
    itemKey: text("item_key"),
    buyQty: integer("buy_qty").notNull().default(2),
    getQty: integer("get_qty").notNull().default(1),
    minSubtotal: integer("min_subtotal").notNull().default(0),
    // 1 = el cupón se puede usar; 0 = apagado en el portal.
    active: integer("active").notNull().default(1),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("promotions_code").on(table.code)],
);

// Publicidad impresa (Portal → Promociones): un lote es una campaña
// de códigos ÚNICOS de un solo uso que el dueño imprime en volantes
// o tarjetas y reparte en persona. Cada código vive en promo_codes
// y se marca usado (used_order_id/used_at) cuando el pedido que lo
// trae queda confirmado. A diferencia de las promociones genéricas,
// estos códigos NUNCA se anuncian en Inicio ni en el carrito: solo
// funcionan si el cliente lo escribe. El porcentaje descuenta sobre
// TODO el pedido, antes de impuestos, como un cupón genérico de
// porcentaje sin platillos elegidos.
export const promoBatches = sqliteTable("promo_batches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Nombre de la campaña, solo para el dueño («Volantes de marzo»).
  name: text("name").notNull().default(""),
  // Porcentaje de descuento (1–90) de cada código del lote.
  percent: integer("percent").notNull().default(0),
  // Subtotal mínimo en centavos para que el código aplique (0 = sin mínimo).
  minSubtotal: integer("min_subtotal").notNull().default(0),
  // La frase impresa en la tarjeta («25% de descuento en tu pedido…»).
  cardText: text("card_text").notNull().default(""),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }),
  // 1 = los códigos del lote se pueden usar; 0 = lote apagado.
  active: integer("active").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const promoCodes = sqliteTable(
  "promo_codes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    batchId: integer("batch_id")
      .notNull()
      .references(() => promoBatches.id),
    // Código impreso, en mayúsculas (único en toda la tabla).
    code: text("code").notNull(),
    // Pedido que lo usó y cuándo; null mientras el código sigue libre.
    usedOrderId: integer("used_order_id"),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("promo_codes_code").on(table.code),
    index("promo_codes_batch").on(table.batchId),
  ],
);

// Estado y horario de cada sucursal, editable en el portal del
// restaurante (estilo Uber Eats): `active` = la sucursal recibe
// pedidos; `paused` = «cerrada por el momento» sin tocar el horario;
// `hours_json` guarda el horario de los 7 días de la semana
// ([{open, close, closed}], índice 0 = domingo … 6 = sábado, ver
// server/src/catalog.ts). La tabla se siembra una sola vez con las
// tres sucursales activas y el horario de siempre (11:00–22:00) la
// primera vez que se pide la configuración; desde entonces esta tabla
// manda: el servidor rechaza pedidos de sucursales desactivadas, en
// pausa o fuera de horario.
export const branchSettings = sqliteTable("branch_settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Dirección de la sucursal, tal como aparece en BRANCHES del catálogo.
  branch: text("branch").notNull().unique(),
  // 1 = la sucursal está activa y puede recibir pedidos.
  active: integer("active").notNull().default(1),
  // 1 = cerrada por el momento (pausa temporal del dueño).
  paused: integer("paused").notNull().default(0),
  // «Modo ocupado» de la sucursal (Etapa 2 de cocina, migración
  // 0043): mientras está activo, la cocina propone por defecto 30
  // minutos al aceptar un pedido (en vez de 15) y el tablero lo
  // anuncia. Lo enciende/apaga la cocina o el portal; no cambia
  // nada del lado del cliente.
  busy: integer("busy").notNull().default(0),
  // Número de WhatsApp de la sucursal para los avisos (solo dígitos,
  // con código de país): el cliente lo usa desde su seguimiento para
  // avisar al restaurante por WhatsApp con el resumen de su pedido ya
  // escrito (enlace wa.me). Null o vacío = la sucursal no tiene
  // WhatsApp configurado y ese botón no aparece. Lo pone el dueño en
  // el portal, en la misma tarjeta de estado y horarios.
  whatsappPhone: text("whatsapp_phone"),
  hoursJson: text("hours_json").notNull().default("[]"),
  // Horarios especiales por fecha (migración 0075):
  // [{date, closed, open, close}] con fechas de Montréal. Una fecha
  // con horario especial manda entera sobre su día de la semana
  // (ver branchHoursForDate en catalog.ts); el dueño los edita en la
  // misma tarjeta del Portal. La migración sembró las fiestas de
  // 2026-27 que Brian definió, con la apertura que cada sucursal ya
  // tenía guardada para ese día de la semana.
  specialHoursJson: text("special_hours_json").notNull().default("[]"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Perfil del cliente y su billetera. La app NO tiene cuentas de
// cliente: cada dispositivo guarda una clave de perfil opaca
// (`profile_key`, en su localStorage, como las claves de seguimiento
// de sus pedidos) y esta tabla guarda los datos que el cliente
// escribió en su Perfil (nombre, teléfono y correo, para llenar sus
// pedidos solos) y su cliente de Stripe (`stripe_customer_id`), al
// que cuelgan las tarjetas de su billetera. La fila nace cuando el
// cliente guarda su perfil o agrega su primera tarjeta; los datos de
// contacto se quedan aunque nunca pague en línea.
export const customers = sqliteTable(
  "customers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Clave opaca del dispositivo (única por teléfono/navegador).
    profileKey: text("profile_key").notNull(),
    name: text("name").notNull().default(""),
    phone: text("phone").notNull().default(""),
    email: text("email"),
    // ---- Cuenta registrada (correo + contraseña) ----
    // La fila del dispositivo se vuelve CUENTA cuando el cliente se
    // registra: guarda su contraseña con hash scrypt con sal (el
    // texto plano nunca toca la base), si ya verificó su cuenta con
    // el código de 6 dígitos que se le manda por SMS al teléfono de
    // la cuenta, cuándo aceptó los términos y la política de
    // privacidad vigentes, y si aceptó recibir promociones (ese
    // consentimiento es el que usa la base de datos de clientes del
    // Portal para los envíos masivos). Null / 0 en los perfiles de
    // dispositivo que nunca se registraron.
    passwordHash: text("password_hash"),
    // 1 = cuenta verificada con el código; 0 = registro pendiente.
    emailVerified: integer("email_verified").notNull().default(0),
    // Hash SHA-256 del código vigente (verificación de cuenta o
    // restablecer contraseña) y su vencimiento (15 minutos). El
    // código en sí solo viaja en el SMS; nunca se guarda en claro.
    verifyCodeHash: text("verify_code_hash"),
    verifyCodeExpiresAt: integer("verify_code_expires_at", {
      mode: "timestamp_ms",
    }),
    // Intentos fallidos contra el código vigente (migración 0056):
    // al quinto, el código se quema y hay que pedir otro. Sin este
    // contador, el código de 6 dígitos se podía adivinar por fuerza
    // bruta sin límite (verificar cuenta / restablecer contraseña).
    verifyCodeAttempts: integer("verify_code_attempts").notNull().default(0),
    // Cuándo aceptó los Términos y la Política de privacidad y qué
    // versión aceptó (LEGAL_VERSION en server/src/actions.ts).
    termsAcceptedAt: integer("terms_accepted_at", {
      mode: "timestamp_ms",
    }),
    termsVersion: text("terms_version"),
    // 1 = aceptó recibir promociones y recordatorios por SMS/correo.
    marketingConsent: integer("marketing_consent").notNull().default(0),
    // ---- Preferencias del Perfil → Configuración (migración 0052) ----
    // 1 = le llegan los SMS de estado de sus pedidos; 0 = los apagó
    // en su Perfil y notifyOrderSms no le manda ninguno (el
    // personal sigue recibiendo sus push igual).
    notifyOrdersSms: integer("notify_orders_sms").notNull().default(1),
    // Valores con los que un carrito NUEVO abre por defecto: su
    // sucursal favorita (un nombre de BRANCHES), su modo
    // («recoger»/«entrega») y su propina de siempre (0/10/15/20).
    // Null = sin preferencia: la app usa su lógica de siempre.
    prefBranch: text("pref_branch"),
    prefFulfillment: text("pref_fulfillment"),
    prefTipPercent: integer("pref_tip_percent"),
    // ---- Programa «Invita a un amigo» (migración 0054) ----
    // Código de invitación propio de la cuenta (único, del
    // alfabeto sin ambigüedades): su enlace es ?invita=<code>. Se
    // genera perezosamente la primera vez que la cuenta abre su
    // pantalla de invitar; null en los perfiles de dispositivo.
    referralCode: text("referral_code"),
    // Quién invitó a ESTA cuenta: se asienta una sola vez, al
    // crearla (por el enlace o por el código escrito a mano), y
    // nunca cambia. Null = nadie la invitó.
    referredBy: integer("referred_by").references(
      (): AnySQLiteColumn => customers.id,
    ),
    referredAt: integer("referred_at", { mode: "timestamp_ms" }),
    // El pago de la invitación: el pedido del amigo que lo ganó
    // (su primera orden completada de $15+ de productos) y cuándo
    // entró el movimiento 'invitacion' de $5 en el libro de quien
    // invitó. Null mientras no se ha ganado; su presencia es la
    // guarda de idempotencia (nunca se paga dos veces).
    referralRewardOrderId: integer("referral_reward_order_id").references(
      () => orders.id,
    ),
    referralRewardAt: integer("referral_reward_at", {
      mode: "timestamp_ms",
    }),
    // Sesión de la cuenta en este dispositivo: se guarda el hash
    // SHA-256 del token (el token en claro solo vive en el teléfono
    // del cliente) y su vencimiento (90 días). Null = sin sesión.
    sessionTokenHash: text("session_token_hash"),
    sessionExpiresAt: integer("session_expires_at", {
      mode: "timestamp_ms",
    }),
    // Foto de perfil del cliente registrado: clave del archivo en
    // el almacén de blobs (customer-photos/…), subida desde su
    // Perfil. Null mientras no suba una (y siempre en los perfiles
    // de dispositivo sin cuenta): la app muestra su inicial.
    photoKey: text("photo_key"),
    // Saldo de Crédito Mariachi (centavos): lo ganado menos lo
    // gastado, con sus devoluciones y retiros ya aplicados. Puede
    // quedar NEGATIVO como ajuste pendiente (un reembolso le quitó
    // crédito que ya había gastado): los próximos créditos que gane
    // lo cubren primero y nunca se cobra solo. Solo se mueve junto
    // con su movimiento en credit_movements, en la misma operación.
    creditBalance: integer("credit_balance").notNull().default(0),
    // Cliente de Stripe del dueño al que se guardan las tarjetas.
    // Null hasta que el cliente agrega una tarjeta o paga en línea
    // con su perfil.
    stripeCustomerId: text("stripe_customer_id"),
    // 1 si el cliente de Stripe vive en la cuenta real, 0 en la de
    // prueba. Un cliente de prueba no sirve en la cuenta real: si el
    // modo cambia, se crea otro cliente de Stripe.
    stripeLivemode: integer("stripe_livemode"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("customers_profile_key").on(table.profileKey),
    uniqueIndex("customers_referral_code_unique").on(table.referralCode),
    index("customers_referred_by").on(table.referredBy),
  ],
);

// Sesiones de las cuentas de clientes, UNA POR DISPOSITIVO (migración
// 0044). Antes la sesión vivía en dos columnas del renglón del
// cliente (session_token_hash / session_expires_at): entrar en un
// segundo teléfono SOBREESCRIBÍA el hash y la sesión del primero
// moría en silencio — su historial de cuenta salía vacío sin cerrar
// sesión. Ahora cada entrada crea su propio renglón aquí; las
// columnas viejas se siguen escribiendo por compatibilidad y la
// búsqueda acepta ambos caminos (las sesiones de antes de esta
// migración siguen vivas por la columna vieja).
export const customerSessions = sqliteTable(
  "customer_sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    // Hash SHA-256 del token (el token en claro solo vive en el
    // teléfono del cliente).
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("customer_sessions_customer_idx").on(table.customerId),
  ],
);

// Tarjetas guardadas en la billetera del cliente. La tarjeta REAL
// vive en Stripe (adjunta a su cliente de Stripe): aquí solo se
// guarda lo que se puede mostrar — marca, últimos 4 dígitos y
// vencimiento — y cuál es la predeterminada. El número completo, el
// CVC y el cargo viven siempre en Stripe; la app nunca los ve. La
// lista se sincroniza con Stripe cada vez que el cliente abre su
// billetera: lo que Stripe ya no tenga se borra de aquí, y lo nuevo
// entra solo. `is_default` manda en la app y en el cliente de Stripe
// (invoice_settings.default_payment_method).
export const walletCards = sqliteTable(
  "wallet_cards",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Cliente dueño de la tarjeta (customers.id).
    customerId: integer("customer_id").notNull(),
    // PaymentMethod de Stripe (pm_…) adjunto a su cliente.
    stripePaymentMethodId: text("stripe_payment_method_id").notNull(),
    // Marca tal como la devuelve Stripe (visa, mastercard, amex…).
    brand: text("brand").notNull().default("card"),
    last4: text("last4").notNull().default(""),
    expMonth: integer("exp_month").notNull().default(0),
    expYear: integer("exp_year").notNull().default(0),
    // 1 = la tarjeta con la que paga por defecto.
    isDefault: integer("is_default").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("wallet_cards_customer_pm").on(
      table.customerId,
      table.stripePaymentMethodId,
    ),
  ],
);

// Códigos de inicio de sesión por correo: cuando un cliente pide
// entrar con su correo, se genera un código de 6 dígitos y aquí se
// guarda SOLO su hash SHA-256 (el código en claro viaja únicamente
// en el correo que manda Brevo; ver server/src/email.ts). Vence a
// los 10 minutos, se usa una sola vez (`used_at`) y admite máximo 5
// intentos fallidos (`attempts`). Los renglones también sirven de
// registro para los límites de envío por correo: espera de 60
// segundos entre códigos y máximo 5 envíos por hora.
export const emailLoginCodes = sqliteTable(
  "email_login_codes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Correo normalizado (minúsculas) al que se mandó el código.
    email: text("email").notNull(),
    // Hash SHA-256 del código de 6 dígitos.
    codeHash: text("code_hash").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    // Intentos fallidos de verificación contra este código.
    attempts: integer("attempts").notNull().default(0),
    // Cuándo se usó el código (null = todavía no se usa).
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("email_login_codes_email_idx").on(table.email)],
);

// Avisos SMS automáticos al cliente con Twilio (como Uber Eats):
// cuando el pedido cambia de momento — recibido, en preparación,
// listo, en camino, el repartidor llegó al domicilio, entregado — el
// servidor manda solo un mensaje de texto al teléfono que el cliente
// dejó en su pedido. Una sola fila (id = 1) con la conexión del dueño:
// su Account SID de Twilio, su Auth Token (secreto: vive solo en el
// servidor, ninguna respuesta lo devuelve al cliente; el portal solo
// dice si ya hay uno guardado), el número de Twilio que envía (en
// formato internacional +1…) y qué avisos están encendidos. La fila
// nace la primera vez que se lee, con todo apagado y sin credenciales:
// sin la conexión del dueño ningún SMS sale. Twilio cobra centavos
// por mensaje al dueño de la cuenta.
export const smsSettings = sqliteTable("sms_settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // 1 = los avisos automáticos están encendidos (además hacen falta
  // las credenciales y el número de Twilio).
  enabled: integer("enabled").notNull().default(0),
  accountSid: text("account_sid").notNull().default(""),
  // Auth Token de Twilio. NUNCA sale del servidor.
  authToken: text("auth_token").notNull().default(""),
  // Número de Twilio que envía los SMS, en formato internacional.
  fromNumber: text("from_number").notNull().default(""),
  // Dirección pública de la app (ej. https://tudominio.com), tal como
  // la escribió el dueño en Portal → Avisos SMS: Twilio necesita una
  // dirección pública para descargar la imagen de un MMS, así que la
  // URL de la imagen promocional de un envío masivo se arma con esta
  // base + la ruta del blob. Vacía = sin dirección pública guardada
  // (los envíos con imagen no pueden salir).
  publicUrl: text("public_url").notNull().default(""),
  // Interruptores por momento del pedido (1 = se avisa).
  onReceived: integer("on_received").notNull().default(1),
  onPreparing: integer("on_preparing").notNull().default(1),
  onReady: integer("on_ready").notNull().default(1),
  onWay: integer("on_way").notNull().default(1),
  onArrived: integer("on_arrived").notNull().default(1),
  onDelivered: integer("on_delivered").notNull().default(1),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Conexión de WhatsApp oficial (plataforma de Meta, Cloud API) por
// coexistencia (migración 0050): el número del dueño sigue viviendo
// en su app WhatsApp Business (clientes, catálogo y chats intactos)
// y a la vez queda conectado a la plataforma para poder mandar los
// avisos de pedido por WhatsApp en el futuro. Una sola fila (id = 1)
// con el resultado del registro incrustado oficial de Meta
// (Embedded Signup en modo coexistencia) que el dueño corre desde
// Portal → Avisos SMS: qué app de Meta y qué configuración de
// registro se usan, la cuenta de WhatsApp Business (WABA) y el
// número conectados, y el token de acceso de la cuenta. El token es
// SECRETO: vive solo en el servidor, ninguna respuesta lo devuelve
// y nunca se escribe en los registros; el portal solo muestra el
// estado. La fila nace la primera vez que se lee, sin conectar.
export const whatsappSettings = sqliteTable("whatsapp_settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // App de Meta («Mariachi Delivery») que corre el registro; vacío
  // = la del entorno (META_APP_ID) o la app conocida de la casa.
  metaAppId: text("meta_app_id").notNull().default(""),
  // Configuración de «Facebook Login for Business» del registro
  // incrustado: la fila nace sembrada con la configuración de la
  // casa («Mariachi WhatsApp»); el entorno
  // (WHATSAPP_EMBEDDED_CONFIG_ID) puede imponer otra.
  embeddedConfigId: text("embedded_config_id").notNull().default(""),
  // Cuenta de WhatsApp Business (WABA) que quedó conectada.
  wabaId: text("waba_id").notNull().default(""),
  // Identificador del número de teléfono conectado en la plataforma.
  phoneNumberId: text("phone_number_id").notNull().default(""),
  // El número tal como lo muestra Meta (+1 514-979-5528).
  displayPhone: text("display_phone").notNull().default(""),
  // Token de acceso de la cuenta de WhatsApp. NUNCA sale del servidor.
  accessToken: text("access_token").notNull().default(""),
  // sin_conectar | pendiente_token | conectado
  status: text("status").notNull().default("sin_conectar"),
  // 1 = la app quedó suscrita a la cuenta (subscribed_apps de Meta).
  subscribedApps: integer("subscribed_apps").notNull().default(0),
  connectedAt: integer("connected_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Sonido de aviso de comanda nueva de la cocina (migración 0041):
// una sola fila (id = 1) con la elección del dueño, compartida por
// TODOS los aparatos de cocina (es un ajuste del servidor, no del
// aparato): la clave del sonido elegido — uno de los cinco timbres
// generados por la propia app («fuerte», «campana», «alarma»,
// «melodia», «timbre») o «propio» cuando suena el archivo que el
// dueño subió — y la clave de ese archivo en el almacén de blobs,
// con su tipo y el nombre con el que lo subió. La fila nace la
// primera vez que se lee, con «fuerte» (el timbre de siempre).
export const kitchenSoundSettings = sqliteTable("kitchen_sound_settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sound: text("sound").notNull().default("fuerte"),
  customBlobKey: text("custom_blob_key"),
  customMime: text("custom_mime").notNull().default(""),
  customName: text("custom_name").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ---------- Reservas históricas (migración 0051) ----------
//
// La función «Comer en sala» se retiró de la app. Esta tabla se
// conserva en el esquema porque la migración ya está aplicada y
// porque un pedido convertido antes del retiro puede seguir
// mostrando su etiqueta de sala (mesa, código y comensales) en
// Cocina y Portal: esa lectura usa converted_order_id.
export const reservations = sqliteTable(
  "reservations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    code: text("code").notNull(),
    accessKey: text("access_key").notNull(),
    branch: text("branch").notNull(),
    // Día de la reserva en hora de Montréal («2026-12-24»).
    date: text("date").notNull(),
    // Hora de la reserva («19:30»), franja de 30 minutos dentro
    // del horario de la sucursal ese día.
    time: text("time").notNull(),
    partySize: integer("party_size").notNull(),
    // Cumpleaños | Familia | Pareja | Negocios | Grupo; null = sin
    // ocasión (el cliente no eligió ninguna).
    occasion: text("occasion"),
    requests: text("requests").notNull().default(""),
    customerName: text("customer_name").notNull(),
    // Teléfono en dígitos, como en los pedidos.
    customerPhone: text("customer_phone").notNull(),
    // Cuenta registrada dueña de la reserva, si reservó con sesión;
    // null en invitados (la reserva es de este dispositivo).
    customerId: integer("customer_id"),
    // Clave del perfil de este dispositivo (la de su billetera).
    profileKey: text("profile_key"),
    // Idioma que el cliente veía al reservar: sus SMS salen en él.
    lang: text("lang").notNull().default("fr"),
    status: text("status").notNull().default("confirmada"),
    // Mesa asignada al marcar la llegada (texto libre del personal).
    tableNo: text("table_no"),
    // Pedido anticipado: las líneas ya cotizadas por el servidor
    // (la misma foto que guarda un pedido en lines_json). Null
    // mientras la reserva no lleva pedido anticipado.
    preorderJson: text("preorder_json"),
    // Pedido de cocina creado al convertir el pedido anticipado en
    // la llegada; null mientras no se convierte (y siempre en las
    // reservas sin pedido anticipado y en los no-show).
    convertedOrderId: integer("converted_order_id"),
    // Cuándo salió el SMS de recordatorio (una sola vez).
    remindedAt: integer("reminded_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("reservations_code_unique").on(table.code),
    uniqueIndex("reservations_access_key_unique").on(table.accessKey),
    index("reservations_branch_date").on(table.branch, table.date),
  ],
);


// Usuarios del personal con usuario y contraseña, para que cada
// área entre solo a lo suyo: la tablet de cocina (rol «cocina»), los
// repartidores (rol «repartidor») y el dueño (rol «admin»: entra a
// todas las áreas y es el único que abre el Portal cuando ya hay
// cuentas). Los crea y administra el dueño en Portal → Accesos del
// personal. La contraseña se guarda con hash scrypt con sal; el
// texto plano nunca toca la base. La tabla nace vacía: mientras no
// exista ninguna cuenta, las vistas quedan abiertas como antes y el
// Portal muestra el paso para crear las cuentas; en cuanto el dueño
// crea la cuenta de un área, esa vista pide su usuario y contraseña.
export const staffUsers = sqliteTable(
  "staff_users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Nombre de usuario, en minúsculas y único («cocina»,
    // «reparto»… lo elige el dueño).
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    // cocina | repartidor | admin
    role: text("role").notNull(),
    // Sucursal fija del trabajador (Etapa 2 de cocina, migración
    // 0043): NULL = puede trabajar en todas las sucursales (así
    // quedan todas las cuentas existentes). Con valor, sus acciones
    // de cocina solo operan sobre pedidos y disponibilidad de esa
    // sucursal. El admin nunca queda atado. Lo pone y lo quita el
    // portal (acción setStaffUserBranch).
    branch: text("branch"),
    // 1 = puede entrar; 0 = desactivado en el portal (no puede
    // entrar, pero su fila queda para el historial).
    active: integer("active").notNull().default(1),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("staff_users_username").on(table.username)],
);

// Sesiones del personal: al entrar con usuario y contraseña, el
// dispositivo recibe un token que vive en su localStorage; aquí
// solo se guarda su hash SHA-256 y el vencimiento (30 días). Al
// cerrar sesión o desactivar la cuenta, la fila se borra y el token
// deja de servir.
export const staffSessions = sqliteTable("staff_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  staffUserId: integer("staff_user_id").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Registro de los envíos masivos de promociones y recordatorios que
// el dueño manda desde Portal → Base de datos de clientes: el texto
// tal como lo escribió, a cuántos clientes de la audiencia
// (registrados, verificados y con consentimiento de promociones)
// salió, cuántos aceptó Twilio y cuántos fallaron. Cada SMS
// individual queda además en sms_log con el evento «promocion».
// Solo se llena con envíos reales del dueño; nace vacío.
export const broadcastLog = sqliteTable("broadcast_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  body: text("body").notNull(),
  // Imagen promocional del envío (blob propio), cuando el dueño la
  // adjuntó en el compositor: el mensaje salió como MMS (texto +
  // imagen). Null en los envíos de solo texto.
  imageBlobKey: text("image_blob_key"),
  // Segmento de la audiencia al que salió el envío (campañas SMS
  // inteligentes): «todos» (toda la audiencia), «dormidos» (último
  // pedido hace 21 días o más), «frecuentes» (3 pedidos o más) o
  // «nuevos» (cuenta de 3 días o más, sin pedidos). Los envíos
  // anteriores a esta función quedan en «todos».
  segment: text("segment").notNull().default("todos"),
  // Código del cupón de la campaña, tal como lo escribió el dueño
  // en el compositor (debe existir en Promociones): sirve para
  // medir cuántos pedidos llegaron con ese cupón desde el envío.
  // Null en los envíos sin cupón.
  couponCode: text("coupon_code"),
  audience: integer("audience").notNull().default(0),
  sent: integer("sent").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Registro de cada SMS que la app intentó mandar por Twilio: a qué
// teléfono, por qué momento del pedido, el texto exacto, si Twilio lo
// aceptó («enviado»), si Twilio lo rechazó («error», con el motivo en
// `detail`) o si no salió («omitido»: avisos apagados, ese momento
// apagado, falta la conexión o el teléfono del cliente no sirve). El
// dueño lo revisa en Portal → Avisos SMS para confirmar que los
// avisos salen y cuánto se está avisando. Solo se llena con intentos
// reales del sistema; nace vacío.
export const smsLog = sqliteTable("sms_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Pedido del aviso (null en el SMS de prueba del portal).
  orderId: integer("order_id"),
  // Teléfono destino en formato internacional (+1…).
  toPhone: text("to_phone").notNull(),
  // Momento: recibido | preparacion | listo | en-camino | llego |
  // entregado | prueba.
  event: text("event").notNull(),
  body: text("body").notNull(),
  // enviado | error | omitido
  status: text("status").notNull(),
  // Motivo cuando no salió o Twilio lo rechazó; el estado de Twilio
  // (queued/sent) cuando sí salió.
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Suscripciones de avisos push (Web Push) de los aparatos del
// personal: la tablet de cocina, el teléfono de cada repartidor
// y, desde la migración 0074, el teléfono del dueño. El sonido
// de la página no puede sonar con la pantalla bloqueada (el
// navegador congela la página), así que el aviso de pedido nuevo
// / entrega lista también sale como notificación push, que sí
// suena con la pantalla bloqueada.
//
// La unicidad es (endpoint, role), no el endpoint solo: Cocina
// re-guarda su fila con la última sucursal vista cada vez que su
// tablero se abre, y con una sola fila por aparato esa
// re-escritura se habría llevado por delante el aviso del dueño
// (un aparato de cocina nunca cubre las tres sucursales). La
// fila «dueno» es un registro separado, sin sucursal, que solo
// escriben las acciones del dueño; la de cocina/repartidor sigue
// siendo una sola y se actualiza al volver a suscribirse. Las
// suscripciones muertas (el servicio responde 404/410) se borran
// solas al intentar mandar, con todas las filas de su endpoint.
export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // URL del servicio de avisos de ese navegador (FCM, Apple,
    // Mozilla…), única por aparato/navegador.
    endpoint: text("endpoint").notNull(),
    // Claves de cifrado del aparato (RFC 8291): sin ellas el
    // servidor no puede mandar nada legible a ese aparato.
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    // cocina | repartidor | dueno (el aviso de cada pedido de
    // las tres sucursales; solo lo crea una sesión de admin)
    role: text("role").notNull(),
    // Sucursal que atiende el aparato de cocina; null en
    // repartidores, en el dueño (atiende todas por definición) y
    // en cocinas que atienden todas.
    branch: text("branch"),
    // Cuenta del personal dueña de la sesión con que se suscribió
    // (null en el arranque, cuando aún no hay cuentas).
    staffUserId: integer("staff_user_id"),
    // Repartidor elegido en ese aparato (drivers.id), para los
    // avisos de asignación directa; null si aún no elige nombre.
    driverId: integer("driver_id"),
    userAgent: text("user_agent").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("push_subscriptions_endpoint_role").on(
      table.endpoint,
      table.role,
    ),
  ],
);

// Libro del Crédito Mariachi: CADA movimiento del saldo de un
// cliente registrado queda aquí, con signo (positivo suma, negativo
// resta): 'earn' (+3% al completarse un pedido), 'spend' (−, al
// completarse el pedido que usó crédito), 'spend_return' (+,
// devolución de crédito de una cancelación o un reembolso parcial),
// 'earn_clawback' (−, retiro de lo ganado cuando un pedido ya
// completado se reembolsa) y 'manual' (±, ajuste del dueño desde el
// Portal: motivo obligatorio en `reason` y su usuario en `actor`).
// El saldo vive en customers.credit_balance y se actualiza en la
// misma operación que inserta el movimiento. Los índices únicos
// parciales de la migración 0039 (un 'earn' y un 'spend' por pedido)
// son el candado de idempotencia del asentamiento al completarse.
export const creditMovements = sqliteTable("credit_movements", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customers.id),
  // Pedido que originó el movimiento; null en los ajustes manuales.
  orderId: integer("order_id").references(() => orders.id),
  type: text("type").notNull(),
  // Monto con signo, en centavos.
  amount: integer("amount").notNull(),
  // Motivo: obligatorio en los ajustes manuales; en los demás, la
  // explicación corta que ve el cliente en su historial.
  reason: text("reason"),
  // Usuario del personal que hizo el ajuste manual; null en los
  // movimientos automáticos del sistema.
  actor: text("actor"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Tarjetas de regalo digitales (migración 0053): Crédito Mariachi
// que un cliente compra para otra persona. No son pedidos: viven
// en su propia tabla y solo tocan el libro de crédito al canjearse
// (movimiento 'gift'). Estados: 'pendiente' (sin pagar: jamás
// canjeable), 'activa' (pagada, sin caducidad), 'canjeada' (el
// monto ya es crédito de claimedBy) y 'anulada' (reembolsada por
// el encargado desde el Portal, solo si nadie la canjeó).
export const giftCards = sqliteTable("gift_cards", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Código único de un solo uso (8 caracteres sin ambigüedades):
  // es el acceso del enlace ?regalo=<code> y del canje manual.
  code: text("code").notNull(),
  // Monto de la tarjeta, en centavos.
  amount: integer("amount").notNull(),
  status: text("status").notNull().default("pendiente"),
  // Fila del comprador (su cuenta o el perfil de su dispositivo).
  buyerCustomerId: integer("buyer_customer_id").references(() => customers.id),
  buyerName: text("buyer_name").notNull().default(""),
  recipientName: text("recipient_name").notNull().default(""),
  // Teléfono del destinatario cuando la entrega es por SMS.
  recipientPhone: text("recipient_phone"),
  // Mensaje personal del comprador, opcional.
  message: text("message"),
  // 'sms' = el sistema le manda el enlace por SMS al destinatario;
  // 'compartir' = el comprador recibe el código/enlace y lo pasa él.
  delivery: text("delivery").notNull().default("compartir"),
  // Idioma elegido por el comprador: el SMS sale en ese idioma.
  lang: text("lang").notNull().default("fr"),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  stripeSessionId: text("stripe_session_id"),
  // Cuándo salió el SMS de entrega (o su último reenvío).
  smsSentAt: integer("sms_sent_at", { mode: "timestamp_ms" }),
  claimedBy: integer("claimed_by").references(() => customers.id),
  claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
  voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
  // Reembolso de Stripe de la anulación (re_…), si lo hubo.
  refundId: text("refund_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Relevés mensuales YA EMITIDOS (migración 0045): un documento por
// restaurante y mes (y uno «Consolidado» con la suma de las tres
// sucursales), estilo el relevé mensual de Uber Eats, para la
// declaración de impuestos de la contadora. `figures_json` es la
// FOTO de las cifras tal como se emitieron y el PDF vive en el
// almacén de blobs (`pdf_blob_key`): si después se edita un pedido
// o cambian los precios, el relevé emitido NO cambia. La generación
// automática (el día 1, con barrido de meses pasados que tengan
// pedidos) es idempotente por el índice único (year, month, branch).
// `email_status`: pending | sent | failed | skipped, con el detalle
// en `email_detail` (destinatarios o el motivo del fallo).
export const monthlyStatements = sqliteTable("monthly_statements", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  year: integer("year").notNull(),
  month: integer("month").notNull(),
  // Nombre de la sucursal (uno de BRANCHES) o «Consolidado».
  branch: text("branch").notNull(),
  // Número del relevé, determinista: RLV-<AAAA>-<MM>-<código>.
  statementNumber: text("statement_number").notNull(),
  // «YYYY-MM-DD» del primer y último día del mes (hora de Montréal).
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  figuresJson: text("figures_json").notNull(),
  pdfBlobKey: text("pdf_blob_key").notNull(),
  // Versión del formato del documento con que se emitió (migración
  // 0046): si es anterior a la vigente, el barrido lo reemite.
  formatVersion: integer("format_version").notNull().default(1),
  emailStatus: text("email_status").notNull().default("pending"),
  emailDetail: text("email_detail").notNull().default(""),
  generatedAt: integer("generated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Ajustes del relevé mensual (migración 0045): una sola fila
// (id = 1) con los correos que reciben los relevés automáticos de
// cada mes, separados por comas. Nace con el correo del restaurante;
// el dueño lo cambia en Portal → Reportes → Relevé mensual.
export const statementSettings = sqliteTable("statement_settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  recipients: text("recipients")
    .notNull()
    .default("pozoleriaelmariachi@gmail.com"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ---------- Cierre mensual (migración 0048) ----------
//
// El cierre mensual de la contadora: se genera desde TODOS los
// registros del período y responde por razón social y sucursal
// cuánto se vendió, cuánto se cobró y se devolvió, cuánto costó
// entregar (Uber Direct y reparto propio), cuánto llegó al banco
// y qué queda por revisar. Convive con el relevé mensual (0045):
// el relevé sigue como está y el cierre lo extiende.

// Razones sociales configurables en el Portal: nombre legal,
// NEQ y números de TPS/TVQ tal como los configura el dueño.
// Nacen vacíos («Non configuré» en los documentos): la app
// NUNCA inventa un número de impuestos.
export const companies = sqliteTable("companies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  legalName: text("legal_name").notNull(),
  neq: text("neq").notNull().default(""),
  tpsNumber: text("tps_number").notNull().default(""),
  tvqNumber: text("tvq_number").notNull().default(""),
  address: text("address").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Sucursales asignadas a cada razón social (una sucursal, una
// empresa en la configuración vigente). El cierre guarda la foto
// de la configuración que aplicó, porque los pedidos no guardan
// la empresa: se les asigna la de la configuración al cerrar.
export const companyBranches = sqliteTable("company_branches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  companyId: integer("company_id")
    .notNull()
    .references(() => companies.id),
  branch: text("branch").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Cierres EMITIDOS, por versión: cada generación crea una fila
// nueva (la anterior queda intacta y descargable) con la foto de
// las cifras, el PDF y el Excel tal como se emitieron, y la foto
// de la empresa aplicada. status: «brouillon» (borrador, con la
// marca Provisoire si tiene pendientes) o «approuve».
export const monthlyClosings = sqliteTable("monthly_closings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  year: integer("year").notNull(),
  month: integer("month").notNull(),
  companyId: integer("company_id").notNull(),
  // Nombre de la sucursal (uno de BRANCHES) o «Consolidado».
  branch: text("branch").notNull(),
  // Número del cierre: CLM-<AAAA>-<MM>-<código de sucursal>.
  closingNumber: text("closing_number").notNull(),
  version: integer("version").notNull(),
  status: text("status").notNull().default("brouillon"),
  // 1 = tiene pendientes (pagos sin confirmar, comisiones o
  // costos faltantes, configuración incompleta): el PDF sale
  // marcado «Provisoire» y el Excel lo declara en Résumé.
  provisional: integer("provisional").notNull().default(1),
  companySnapshotJson: text("company_snapshot_json").notNull().default("{}"),
  figuresJson: text("figures_json").notNull().default("{}"),
  pdfBlobKey: text("pdf_blob_key").notNull().default(""),
  xlsxBlobKey: text("xlsx_blob_key").notNull().default(""),
  // Criterio de reconocimiento de las ventas (constante con
  // nombre, a validar por la contadora): «date_commande».
  criterion: text("criterion").notNull().default("date_commande"),
  generatedAt: integer("generated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
  approvedBy: text("approved_by"),
});

// Ajustes posteriores a un cierre: si llega una factura o una
// corrección tras emitir (o aprobar) un cierre, la NUEVA versión
// se genera con un ajuste fechado y con motivo obligatorio; la
// versión anterior se conserva descargable.
export const closingAdjustments = sqliteTable("closing_adjustments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  closingId: integer("closing_id")
    .notNull()
    .references(() => monthlyClosings.id),
  reason: text("reason").notNull(),
  actor: text("actor").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Facturas de Uber Direct: una factura del socio puede cubrir
// varios pedidos. reference es única (la importación es
// idempotente). Si el nombre del emisor no coincide con la razón
// social configurada, o los cargos no suman el total declarado,
// la factura queda «a_reviser» con su motivo.
export const uberInvoices = sqliteTable("uber_invoices", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  reference: text("reference").notNull().unique(),
  issuerName: text("issuer_name").notNull().default(""),
  companyId: integer("company_id"),
  periodStart: text("period_start").notNull().default(""),
  periodEnd: text("period_end").notNull().default(""),
  totalCents: integer("total_cents").notNull().default(0),
  taxCents: integer("tax_cents").notNull().default(0),
  fileBlobKey: text("file_blob_key"),
  fileName: text("file_name"),
  // «manuel» (adjunta a mano) o «csv» (importada del archivo).
  source: text("source").notNull().default("manuel"),
  status: text("status").notNull().default("ok"),
  reviewReason: text("review_reason").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Cargos de una factura de Uber: entrega («livraison»),
// cancelación («annulation») o ajuste («ajustement»), cada uno
// con su impuesto y su vínculo al pedido: automático por el id
// de entrega de Uber cuando es seguro, manual en el Portal
// cuando no. fingerprint = huella de la línea: importar el
// mismo archivo dos veces no duplica cargos (índice único).
export const uberInvoiceCharges = sqliteTable("uber_invoice_charges", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  invoiceId: integer("invoice_id")
    .notNull()
    .references(() => uberInvoices.id),
  fingerprint: text("fingerprint").notNull(),
  uberDeliveryId: text("uber_delivery_id"),
  description: text("description").notNull().default(""),
  chargeType: text("charge_type").notNull().default("livraison"),
  amountCents: integer("amount_cents").notNull().default(0),
  taxCents: integer("tax_cents").notNull().default(0),
  orderId: integer("order_id").references(() => orders.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Seguimiento del repartidor del socio (Delivery Express) para
// la comanda de cocina: una fila por pedido exprés con la foto
// del viaje que comparte el socio — quién viene por la bolsa,
// en qué vehículo, dónde está y cuándo llega a la sucursal.
// La alimentan el sondeo del tablero (GET de la entrega) y el
// webhook oficial del socio cuando el dueño lo registre; si el
// socio cambia de repartidor o la entrega se recrea, la fila se
// reemplaza entera. SOLO cocina: estos datos jamás viajan en el
// pedido público del cliente.
export const expressCourierTracking = sqliteTable(
  "express_courier_tracking",
  {
    orderId: integer("order_id")
      .primaryKey()
      .references(() => orders.id),
    // Viaje al que pertenece esta foto: si no coincide con el
    // uber_delivery_id vigente del pedido, la foto es de un viaje
    // muerto y no se muestra.
    uberDeliveryId: text("uber_delivery_id"),
    courierName: text("courier_name"),
    // La nota llega como texto del socio («5.00»): se guarda tal
    // cual, sin reinterpretarla.
    courierRating: text("courier_rating"),
    courierImgHref: text("courier_img_href"),
    // bicycle | car | van | truck | scooter | motorcycle | walker
    vehicleType: text("vehicle_type"),
    vehicleMake: text("vehicle_make"),
    vehicleModel: text("vehicle_model"),
    vehicleColor: text("vehicle_color"),
    // Ya viene parcial del socio (p. ej. «**E54Q»).
    vehicleLicensePlate: text("vehicle_license_plate"),
    // Teléfono anonimizado que el restaurante SÍ puede llamar
    // (public_phone_info del socio); si ese no viene, el
    // enmascarado del repartidor. Null = sin medio de contacto.
    courierPhone: text("courier_phone"),
    // PIN que el sistema de voz del socio pide al llamar.
    courierPhonePin: text("courier_phone_pin"),
    // Código de recogida SOLO cuando el socio lo expone (la
    // verificación por PIN pedida al crear la entrega). Null en
    // los viajes sin esa verificación: el código que se ve en el
    // panel del socio no viaja por la API en ese caso.
    pickupCode: text("pickup_code"),
    lat: real("lat"),
    lng: real("lng"),
    // Cuándo el socio actualizó estos datos (su «updated» o la
    // hora del evento): la cocina muestra «hace X min» con esto.
    locationUpdatedAt: integer("location_updated_at", {
      mode: "timestamp_ms",
    }),
    // Hora estimada de llegada del repartidor A LA SUCURSAL.
    pickupEta: integer("pickup_eta", { mode: "timestamp_ms" }),
    dropoffEta: integer("dropoff_eta", { mode: "timestamp_ms" }),
    // El socio marca «inminente» cuando el repartidor está a
    // ~1 min / ~80 m del punto (recogida O entrega, según el
    // estado del viaje): imminent_leg dice de cuál tramo es.
    courierImminent: integer("courier_imminent").notNull().default(0),
    imminentLeg: text("imminent_leg"),
    // Cuándo el tramo de recogida se marcó inminente por primera
    // vez en este viaje: es la señal de «llegó» que usa cocina
    // (el socio no expone un estado «llegó» separado).
    arrivedAt: integer("arrived_at", { mode: "timestamp_ms" }),
    // Última sincronización que escribió la fila (sondeo o webhook).
    syncedAt: integer("synced_at", { mode: "timestamp_ms" }),
  },
);

// Gasto de reparto propio: los repartidores cobran por hora
// ($17/h), así que el gasto se registra UNA vez por período y
// sucursal, con comprobante opcional. order_id solo cuando el
// pago es por UNA entrega concreta (con su comprobante): el
// resto son filas de nómina del período. Cualquier reparto del
// gasto de nómina entre pedidos se etiqueta «estimé».
export const deliveryExpenses = sqliteTable("delivery_expenses", {  id: integer("id").primaryKey({ autoIncrement: true }),
  companyId: integer("company_id"),
  branch: text("branch").notNull(),
  // «YYYY-MM-DD» (hora de Montréal) del período que cubre.
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  amountCents: integer("amount_cents").notNull().default(0),
  orderId: integer("order_id").references(() => orders.id),
  proofBlobKey: text("proof_blob_key"),
  proofName: text("proof_name"),
  note: text("note").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Libro de movimientos de dinero (Stripe): cobros,
// reembolsos, comisiones y transferencias, cada uno vinculado
// a su pedido y a su payout, con las fechas POR SEPARADO
// (venta, cobro, reembolso, transferencia, depósito). Un
// reembolso de diciembre de una venta de noviembre vive aquí
// con su fecha de diciembre y su pedido de noviembre: el
// cierre de diciembre lo muestra como MOVIMIENTO, sin repetir
// la venta. «Transfert envoyé» (transfer_at, Stripe pagó) no
// es «dépôt confirmé» (bank_confirmed_at, lo marca el dueño).
export const paymentLedger = sqliteTable("payment_ledger", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id").references(() => orders.id),
  // paiement | remboursement | frais | transfert | ajustement
  kind: text("kind").notNull(),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  stripeChargeId: text("stripe_charge_id"),
  stripeRefundId: text("stripe_refund_id"),
  stripePayoutId: text("stripe_payout_id"),
  amountCents: integer("amount_cents").notNull().default(0),
  feeCents: integer("fee_cents").notNull().default(0),
  saleAt: integer("sale_at", { mode: "timestamp_ms" }),
  collectedAt: integer("collected_at", { mode: "timestamp_ms" }),
  refundAt: integer("refund_at", { mode: "timestamp_ms" }),
  transferAt: integer("transfer_at", { mode: "timestamp_ms" }),
  depositAt: integer("deposit_at", { mode: "timestamp_ms" }),
  bankConfirmedAt: integer("bank_confirmed_at", { mode: "timestamp_ms" }),
  bankConfirmedBy: text("bank_confirmed_by"),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

