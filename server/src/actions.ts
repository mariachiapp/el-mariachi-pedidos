// Actions for El Mariachi Pedidos.
//
// El catálogo y las reglas de precios viven en ./catalog (compartido con
// el cliente solo para mostrar; el servidor siempre recalcula). Los
// pedidos se guardan en la tabla `orders` y la cocina avanza su etapa.

import { randomBytes, randomInt } from "node:crypto";
import { defineAction, z, type ActionsModule, type Ctx } from "./sdk";
import { privileged } from "./privileged";
import { appUrl, appUrlOrEmpty } from "./stripe";
import { customerPhotoUrl, warmDisplayVersion } from "./images";
import {
  createUberDelivery,
  cancelUberDelivery,
  getUberDelivery,
  parseUberDelivery,
  quoteUberDelivery,
  uberConfigFromEnv,
  type UberDeliveryDetail,
} from "./uber";
import {
  brevoConfigFromEnv,
  sendBrevoEmailWithAttachments,
  sendLoginCodeEmail,
} from "./email";
import {
  notifyCouriersDeliveryPush,
  notifyKitchenNewOrderPush,
  notifyKitchenSwapPush,
  vapidPublicKey,
} from "./push";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, like, lt, lte, ne, or, sql } from "drizzle-orm";
import * as schema from "./schema";
import {
MONTH_NAMES_I18N,
dishNamesTextI18n,
isLang,
localeFor,
longDate,
menuText,
promotionDescription,
giftCardSmsBody,
smsBodyForLang,
testSmsBody,
translate,
translateLabelText,
type Lang,
type SmsEvent,
} from "./i18n";
import {
BRANCHES,
BRANCH_COORDS,
COMPLAINT_ISSUE_CODES,
COMPLAINT_WISH_CODES,
COURIER_STATUS,
DELIVERY_FINAL_STAGE,
FEEDBACK_ISSUE_CODES,
FULFILLMENT_DELIVERY,
FULFILLMENT_DINE_IN,
FULFILLMENT_PICKUP,
HANDOFF_DOOR,
HANDOFF_OPTIONS,
MENU,
PICKUP_ASAP,
PICKUP_TIMEZONE,
PROMO_KIND_BOGO,
PROMO_KIND_PERCENT,
TIP_PERCENTS,
VARIANT_OPTION_GROUP,
branchStatusAt,
defaultWeekHours,
deliveryFeeCents,
deliveryTaxPassThroughCents,
describeDish,
hhmmToMinutes,
isMeatVariantKind,
choiceDefsFromMap,
choiceDefsExtended,
choiceMapFromDefs,
flattenPicks,
menuKey,
maxUsefulCreditCents,
optionGroupsFor,
orderTotals,
priceLine,
priceModeForFulfillment,
promoDiscountCents,
resolveEntryPrices,
selectionsForLine,
tipCentsFor,
torontoDayIndex,
validatePickupTimeFor,
type ChoiceGroupDef,
type ChoiceOptionDef,
type DayHours,
type LineInput,
type LineSwap,
type MenuEntry,
type PricedLine,
type PromoPriceDef,
type UnavailableOption,
type WeekHours,
} from "./catalog";

const customSchema = z.object({
  salsa: z.array(z.string().min(1).max(60)).max(8).default([]),
  toppings: z.array(z.string().min(1).max(60)).max(10).default([]),
  extras: z.array(z.string().min(1).max(60)).max(10).default([]),
  drink: z.string().min(1).max(60).optional(),
  cheese: z.string().min(1).max(60).optional(),
});

const lineInputSchema = z.object({
  // Índice del platillo en el menú vigente (tabla menu_items): el
  // servidor lo valida contra ese menú al cotizar, no contra un máximo
  // fijo, porque el dueño puede agregar platillos desde el portal.
  product: z.number().int().min(0).max(500),
  variant: z.string().min(1).max(60),
  // El tope de opciones subió con el modelo extendido (2026-12-10):
  // un platillo con grupos de VARIAS elecciones viaja con todas sus
  // marcas aplanadas aquí (y su estructura por grupo en `picks`);
  // priceLine sigue exigiendo la forma exacta de cada platillo, así
  // que el tope es solo un límite de cordura, no una validación.
  options: z.array(z.string().min(1).max(60)).max(40).default([]),
  count: z.number().int().min(1).max(99),
  custom: customSchema.optional(),
  // Elecciones por grupo de un platillo con grupos EXTENDIDOS
  // (opcional / varias / costo extra): {grupo: [opciones]}. El
  // servidor las valida contra la definición vigente del platillo
  // y recalcula el precio desde ahí; en los platillos de siempre
  // este campo no viaja y nada cambia.
  picks: z
    .record(
      z.string().min(1).max(40),
      z.array(z.string().min(1).max(60)).max(30),
    )
    .optional(),
});

// El cambio de artículo de una línea, tal como viaja al cliente y a
// la cocina (la foto completa vive en lines_json; esto es la vista).
const lineSwapSchema = z.object({
  state: z.enum(["offered", "accepted", "rejected", "refunded", "prepared"]),
  group: z.string(),
  fromOption: z.string(),
  offeredOptions: z.array(z.string()),
  chosenOption: z.string().nullable(),
  offeredAt: z.number(),
  // Tras «seguir esperando», la comanda no vuelve a mostrar el
  // aviso de los 10 minutos hasta este instante (ms). Null si la
  // cocina aún no pospone.
  snoozedUntil: z.number().nullable(),
  resolution: z.string().nullable(),
  refundCents: z.number().nullable(),
  removedCents: z.number().nullable(),
  // Liquidación por diferencia de precio de un cambio aceptado:
  // devuelta por Stripe (pagado, alternativa más barata),
  // descontada de lo por cobrar (sin pagar, más barata) o absorbida
  // por la casa (alternativa más cara). Null si no hubo diferencia.
  diffRefundCents: z.number().nullable(),
  diffRemovedCents: z.number().nullable(),
  diffAbsorbedCents: z.number().nullable(),
});

const orderLineSchema = z.object({
  label: z.string(),
  count: z.number(),
  cents: z.number(),
  // Clave del platillo de la línea (para que la cocina sepa qué
  // opciones puede ofrecer de cambio). Vacía en pedidos viejos.
  itemKey: z.string(),
  // Las opciones elegidas, con su grupo: la cocina toca una para
  // ofrecer el cambio, y el cliente ve qué se le cambió.
  selections: z.array(
    z.object({
      index: z.number(),
      group: z.string(),
      option: z.string(),
    }),
  ),
  swap: lineSwapSchema.nullable(),
});

// Foto del repartidor exprés para la COCINA (bloque aparte del
// pedido público a propósito): quién viene por la bolsa, en qué
// vehículo, dónde está y cuándo llega a la sucursal. Viaja SOLO
// en la respuesta de listKitchenOrders — el pedido público que
// ve el cliente no lleva NINGÚN dato personal del repartidor.
const expressTrackingEntrySchema = z.object({
  orderId: z.number(),
  // Id del viaje del socio: la cocina lo usa solo como llave
  // (el aviso de llegada suena una vez por viaje, no por sondeo).
  deliveryId: z.string().nullable(),
  courierName: z.string().nullable(),
  courierRating: z.string().nullable(),
  courierImgHref: z.string().nullable(),
  vehicleType: z.string().nullable(),
  vehicleMake: z.string().nullable(),
  vehicleModel: z.string().nullable(),
  vehicleColor: z.string().nullable(),
  vehicleLicensePlate: z.string().nullable(),
  courierPhone: z.string().nullable(),
  courierPhonePin: z.string().nullable(),
  pickupCode: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  locationUpdatedAt: z.string().nullable(),
  pickupEta: z.string().nullable(),
  courierImminent: z.boolean(),
  imminentLeg: z.string().nullable(),
  arrivedAt: z.string().nullable(),
});

const orderSchema = z.object({
  id: z.number(),
  // Código público del pedido («C9D8E»): el identificador que ven
  // cliente, cocina y Portal. Null solo mientras el relleno del
  // arranque no le ha asignado el suyo a un pedido viejo.
  code: z.string().nullable(),
  // Marca manual de prueba (migración 0048): el dueño la pone
  // desde este mismo detalle («Marcar como prueba») y el cierre
  // mensual excluye el pedido de las ventas, contándolo en
  // «À réviser». Falso en los pedidos reales.
  isTest: z.boolean(),
  // Marca manual «también registrado en Clover» (sin conexión
  // con Clover): el cierre mensual cuenta la venta una sola vez.
  alsoInClover: z.boolean(),
  branch: z.string(),
  name: z.string(),
  phone: z.string(),
  lines: z.array(orderLineSchema),
  subtotal: z.number(),
  // Descuento de cupón aplicado (centavos) y el código que lo
  // produjo; el recibo lo muestra y los impuestos ya se calcularon
  // sobre el subtotal con el descuento restado.
  discount: z.number(),
  couponCode: z.string().nullable(),
  // Origen del descuento cuando no vino de un cupón: "welcome" = el
  // 30% de bienvenida del primer pedido de un cliente registrado.
  // Null con cupón o sin descuento: el recibo lo distingue del cupón.
  discountSource: z.string().nullable(),
  tps: z.number(),
  tvq: z.number(),
  tip: z.number(),
  total: z.number(),
  // Crédito Mariachi del pedido: lo que el cliente pagó con su
  // crédito (centavos; el total de arriba ya lo trae restado) y lo
  // que ganó al completarse el pedido. 0 en invitados y en pedidos
  // sin crédito; el recibo muestra ambas líneas cuando aplican.
  creditUsed: z.number(),
  creditEarned: z.number(),
  // Retiros del cobro en tienda por artículos no disponibles en
  // pedidos SIN pago en línea (suma de los removedCents de las
  // líneas reembolsadas a mano) y lo que el cliente todavía debe
  // pagar en persona: 0 si el pedido ya se pagó en línea (ahí los
  // reembolsos de artículos vuelven por Stripe, no por aquí); si
  // no, el total menos los retiros.
  itemRemovals: z.number(),
  amountDue: z.number(),
  stage: z.number(),
  acceptedAt: z.string().nullable(),
  readyAt: z.string().nullable(),
  printedAt: z.string().nullable(),
  // Cuándo el cliente recogió el pedido en tienda (solo recogida,
  // etapa 3 «Recogido»). Null mientras espera o si es entrega.
  pickedUpAt: z.string().nullable(),
  // Hora prometida de la cocina (ISO): en pedidos «lo antes
  // posible», la que la cocina fijó al aceptar (y pudo extender);
  // en programados, la hora que el cliente eligió hoy. Null
  // mientras un pedido ASAP no se acepta. El seguimiento del
  // cliente y la cuenta regresiva de la comanda la leen de aquí.
  promisedAt: z.string().nullable(),
  pickupTime: z.string(),
  fulfillment: z.string(),
  // «Comer en sala» (migración 0051): cuando el pedido es el
  // convertido de una reserva (fulfillment «sala»), la etiqueta
  // de su comanda — mesa, código de la reserva y comensales —;
  // null en todos los demás pedidos. Lo resuelve toOrdersPublic
  // desde la tabla de reservas: el pedido no guarda esos datos.
  dineIn: z
    .object({
      tableNo: z.string().nullable(),
      reservationCode: z.string(),
      partySize: z.number(),
    })
    .nullable(),
  deliveryAddress: z.string().nullable(),
  deliveryKm: z.number().nullable(),
  deliveryFee: z.number(),
  // Modo de entrega: "basico" (repartidor propio) o "expres"
  // (socio externo). En exprés, el enlace de seguimiento en vivo
  // del socio: null hasta que el pago se confirma y la entrega
  // se crea; el cliente lo abre desde su seguimiento.
  deliveryMode: z.string(),
  expressTrackingUrl: z.string().nullable(),
  // Si la entrega exprés ya se creó con el socio (tiene id de
  // entrega). Falso en un pedido exprés PAGADO = la creación falló
  // y la app está reintentando: la cocina lo usa para avisar.
  expressDeliveryCreated: z.boolean(),
  // Estado de la entrega exprés en palabras de la app:
  // "searching" | "courier_coming" | "picked_up" | "delivered" |
  // "canceled"; null mientras no se crea (y en básico/recogida).
  // La cocina lo usa para sus avisos de voz al cambiar.
  expressStatus: z.string().nullable(),
  deliveryUnit: z.string().nullable(),
  deliveryHandoff: z.string().nullable(),
  deliveryAccessCode: z.string().nullable(),
  deliveryNotes: z.string().nullable(),
  paymentStatus: z.string(),
  // Cancelación hecha por el propio cliente desde su seguimiento:
  // cuándo canceló (null = no cancelado) y cómo quedó el dinero —
  // "full" = reembolso completo en camino, "none" = se cobró sin
  // reembolso (entrega exprés), "not-paid" = nunca se cobró nada.
  cancelledAt: z.string().nullable(),
  cancellationRefund: z.enum(["full", "none", "not-paid"]).nullable(),
  // Anulación automática por no aceptación (null = no anulado
  // así): el sistema lo anuló solo porque la cocina no lo
  // aceptó en 2 horas. cancelledAt trae el mismo instante.
  autoCancelledAt: z.string().nullable(),
  // Idioma en que el cliente pidió ("es" | "fr" | "en").
  lang: z.string(),
  checkoutUrl: z.string().nullable(),
  // Seguimiento del repartidor (solo pedidos de entrega): quién lo
  // lleva, en qué paso va, cuándo lo recogió y lo entregó, su última
  // ubicación mientras va en camino y el pin de destino del mapa.
  // El teléfono del repartidor NUNCA viaja en el pedido.
  courierId: z.number().nullable(),
  courierName: z.string().nullable(),
  courierStatus: z.number(),
  courierAssignedAt: z.string().nullable(),
  courierArrivedAt: z.string().nullable(),
  courierPickedUpAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  courierLat: z.number().nullable(),
  courierLng: z.number().nullable(),
  courierLocationAt: z.string().nullable(),
  deliveryDestLat: z.number().nullable(),
  deliveryDestLng: z.number().nullable(),
  // Foto de confirmación de la entrega (URL del blob propio) y cuándo
  // la tomó el repartidor. Null mientras no hay foto.
  deliveryPhotoUrl: z.string().nullable(),
  deliveryPhotoAt: z.string().nullable(),
  createdAt: z.string(),
});

type OrderRow = typeof schema.orders.$inferSelect;

// Cómo quedó el dinero de un pedido cancelado por el cliente, leído
// de su estado de pago: «reembolsado» = devolución completa ("full");
// «pagado» = se cobró y no se devuelve ("none", la entrega exprés);
// cualquier otro = nunca se cobró ("not-paid"). Null si el pedido
// no está cancelado.
export function cancellationRefundOf(
  row: OrderRow,
): "full" | "none" | "not-paid" | null {
  if (!row.cancelledAt) return null;
  if (row.paymentStatus === "reembolsado") return "full";
  if (row.paymentStatus === "pagado") return "none";
  return "not-paid";
}

// Lee las líneas guardadas de un pedido (la foto completa, con los
// datos del cambio de artículo). Lista vacía si el JSON no parsea.
function parseOrderLines(row: OrderRow): PricedLine[] {
  try {
    const parsed: unknown = JSON.parse(row.linesJson);
    if (Array.isArray(parsed)) return parsed as PricedLine[];
  } catch {
    // Líneas ilegibles: se tratan como ninguna.
  }
  return [];
}

// Guarda las líneas de un pedido (al ofrecer/aceptar/reembolsar un
// cambio de artículo la foto cambia y hay que persistirla).
async function saveOrderLines(
  ctx: Ctx,
  orderId: number,
  lines: PricedLine[],
): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.orders)
    .set({ linesJson: JSON.stringify(lines) })
    .where(eq(schema.orders.id, orderId));
}

// Total reembolsado por artículos no disponibles en un pedido
// (centavos): la suma de los reembolsos parciales guardados en las
// líneas con cambio resuelto como reembolso. Lo usa el reporte de
// ventas del Portal para mostrar «Reembolso por artículo no
// disponible» sin tocar los totales de la venta.
function orderItemRefundsCents(row: OrderRow): number {
  return parseOrderLines(row).reduce(
    (sum, line) =>
      line.swap?.state === "refunded"
        ? sum + (line.swap.refundCents ?? 0)
        : sum,
    0,
  );
}

// El dinero que UNA línea ya movió por sus cambios de artículo, en
// tres bolsas: devuelto por Stripe (refunded), dejado de cobrar en
// tienda (removed) y absorbido por la casa (absorbed). Incluye lo
// plegado de cambios anteriores de la misma línea (settled*) más lo
// del cambio vigente: reembolsos de artículo de las líneas
// «refunded» y liquidaciones por diferencia de las aceptadas o
// preparadas. Es la base de los topes (nunca devolver más de lo
// cobrado) y de las cifras del reporte de ventas.
function lineSwapMoney(line: PricedLine): {
  refunded: number;
  removed: number;
  absorbed: number;
  creditReturned: number;
  productReturned: number;
} {
  const swap = line.swap;
  if (!swap)
    return {
      refunded: 0,
      removed: 0,
      absorbed: 0,
      creditReturned: 0,
      productReturned: 0,
    };
  let refunded = swap.settledRefundCents ?? 0;
  let removed = swap.settledRemovedCents ?? 0;
  let absorbed = swap.settledAbsorbedCents ?? 0;
  let creditReturned = swap.settledCreditReturnCents ?? 0;
  let productReturned = swap.settledProductReturnedCents ?? 0;
  if (swap.state === "refunded") {
    refunded += swap.refundCents ?? 0;
    removed += swap.removedCents ?? 0;
    creditReturned += swap.creditReturnCents ?? 0;
    productReturned += swap.productReturnedCents ?? 0;
  } else if (swap.state === "accepted" || swap.state === "prepared") {
    refunded += swap.diffRefundCents ?? 0;
    removed += swap.diffRemovedCents ?? 0;
    absorbed += swap.diffAbsorbedCents ?? 0;
    creditReturned += swap.creditReturnCents ?? 0;
    productReturned += swap.productReturnedCents ?? 0;
  }
  return { refunded, removed, absorbed, creditReturned, productReturned };
}

// Total que el pedido ya devolvió o dejó de cobrar por cambios de
// artículo (reembolsos de artículo + diferencias + la parte de
// Crédito Mariachi de esas devoluciones): el tope de cualquier
// devolución nueva es el VALOR del pedido (total + crédito usado)
// menos esto.
function orderMoneyReturnedCents(row: OrderRow): number {
  return parseOrderLines(row).reduce((sum, line) => {
    const money = lineSwapMoney(line);
    return sum + money.refunded + money.removed + money.creditReturned;
  }, 0);
}

// Total devuelto por DIFERENCIAS de precio de cambios aceptados
// (centavos): dinero que volvió al cliente por Stripe tras la venta
// porque eligió una alternativa más barata. Lo muestra el reporte
// de ventas aparte de los reembolsos por artículo.
function orderSwapDiffRefundsCents(row: OrderRow): number {
  return parseOrderLines(row).reduce(
    (sum, line) =>
      sum +
      (line.swap?.settledRefundCents ?? 0) +
      (line.swap?.state === "accepted" || line.swap?.state === "prepared"
        ? (line.swap?.diffRefundCents ?? 0)
        : 0),
    0,
  );
}

// Total de diferencias ABSORBIDAS por la casa (centavos): el cliente
// eligió una alternativa más cara y no pagó ni un centavo más; la
// casa asume la diferencia (con su parte de impuestos). Solo es
// registro para el reporte de ventas.
function orderSwapAbsorbedCents(row: OrderRow): number {
  return parseOrderLines(row).reduce(
    (sum, line) => sum + lineSwapMoney(line).absorbed,
    0,
  );
}

// Total retirado del cobro en tienda por artículos no disponibles
// en un pedido SIN pago en línea (centavos): los removedCents de las
// líneas reembolsadas a mano MÁS las diferencias descontadas al
// aceptar una alternativa más barata sin pagar (diffRemovedCents,
// con lo plegado de cambios anteriores de la misma línea). Es el
// espejo de orderItemRefundsCents para el camino manual: ahí el
// dinero no vuelve por Stripe, simplemente se deja de cobrar, y
// la comanda y el resumen del cliente muestran el por cobrar ya
// corregido (total - retiros).
function orderItemRemovalsCents(row: OrderRow): number {
  return parseOrderLines(row).reduce(
    (sum, line) => sum + lineSwapMoney(line).removed,
    0,
  );
}

// ---------- Cambio de artículo: cocina ↔ cliente (migración 0038) ----------
//
// La cocina descubre a media preparación que una opción elegida se
// acabó en su sucursal. En vez de sustituir en silencio, le ofrece
// al cliente un cambio entre las alternativas del MISMO grupo
// disponibles en la sucursal, de cualquier precio: el cliente
// responde desde el seguimiento de su pedido (con cuenta o con su
// enlace privado) y la cocina se entera con el timbre fuerte y un
// aviso push. La diferencia de precio se liquida al aceptar: si la
// alternativa es más barata, la diferencia (con su parte
// proporcional de impuestos) vuelve al cliente — por Stripe si
// pagó en línea, o se descuenta de lo por cobrar si paga en
// tienda —; si es más cara, la casa la absorbe y el cliente nunca
// paga más. Si el cliente no quiere ninguna, la cocina puede
// reembolsar SOLO ese artículo (su línea y su parte proporcional
// de impuestos) al método de pago original.
//
// Regla de tiempos aprobada (nada se decide solo): a los 5 minutos
// sin respuesta sale UN SMS recordatorio; a los 10, la comanda le
// muestra a la cocina tres salidas (seguir esperando, preparar con
// la primera alternativa ofrecida o reembolsar el artículo). Como la
// app no tiene un reloj interno (el mismo espíritu que la
// auto-reparación de Exprés), los tiempos se evalúan cada vez que el
// pedido se lee — el seguimiento del cliente y la comanda consultan
// el pedido cada pocos segundos, así que en la práctica el
// recordatorio sale en la primera lectura tras cumplirse los 5
// minutos.

const SWAP_REMINDER_MS = 5 * 60 * 1000;
const SWAP_DECISION_MS = 10 * 60 * 1000;

// Entradas del menú de UNA sucursal sin filtrar por disponibilidad
// del platillo (para re-cotizar una línea ya pedida y para calcular
// las alternativas de un cambio): cada entrada trae las opciones no
// disponibles en esa sucursal, tal como las respeta priceLine.
async function branchEntriesAll(
  ctx: Ctx,
  branch: string,
): Promise<MenuEntry[]> {
  const rows = await loadMenuRows(ctx);
  const unavailableOptions = await loadUnavailableOptions(ctx);
  return rows.map((row) => {
    const entry = rowToEntry(row);
    entry.unavailableOptions = (unavailableOptions.get(row.itemKey) ?? [])
      .filter((option) => option.branch === branch)
      .map(({ group, option }) => ({ group, option }));
    return entry;
  });
}

function entryOptionUnavailable(
  entry: MenuEntry,
  group: string,
  option: string,
): boolean {
  return (entry.unavailableOptions ?? []).some(
    (unavailable) =>
      unavailable.group === group && unavailable.option === option,
  );
}

// Las opciones de un grupo para efectos de cambio: la presentación
// (grupo __variant__) son las variantes del platillo; los demás
// grupos salen de sus grupos de elección.
function swapGroupOptions(entry: MenuEntry, group: string): string[] {
  if (group === VARIANT_OPTION_GROUP) return Object.keys(entry.variants);
  return optionGroupsFor(entry)[group] ?? entry.choices[group] ?? [];
}

// Alternativas ofrecibles de un cambio: las demás opciones del
// MISMO grupo que sigan disponibles en la sucursal, de CUALQUIER
// precio (regla aprobada: ya no solo igual precio — las carnes de
// las quesabirrias cuestan distinto y eran inofrecibles). La
// diferencia de precio se liquida cuando el cliente acepta.
function swapAlternatives(
  entry: MenuEntry,
  group: string,
  fromOption: string,
): string[] {
  return swapGroupOptions(entry, group).filter(
    (option) =>
      option !== fromOption && !entryOptionUnavailable(entry, group, option),
  );
}

// Aplica la opción elegida a la línea: re-cotiza contra el platillo
// (aunque el platillo mismo ya no se venda en la sucursal: el pedido
// ya existe). El precio PUEDE cambiar: la diferencia se liquida por
// separado (settleSwapAcceptance). Devuelve la línea nueva con su
// etiqueta y sus selecciones ya actualizadas.
function applySwapChoiceToLine(
  entry: MenuEntry,
  line: PricedLine,
  chosenOption: string,
): PricedLine {
  const swap = line.swap;
  if (!swap || !line.input) {
    throw new Error("Esa línea no tiene un cambio en curso.");
  }
  const input: LineInput = {
    ...line.input,
    options: [...line.input.options],
    product: 0,
    ...(line.input.picks
      ? {
          picks: Object.fromEntries(
            Object.entries(line.input.picks).map(([group, chosen]) => [
              group,
              [...chosen],
            ]),
          ),
        }
      : {}),
  };
  if (swap.index === -1) input.variant = chosenOption;
  else if (input.picks) {
    // Línea de un platillo EXTENDIDO: el cambio se aplica dentro de
    // las elecciones de SU grupo y la lista aplanada se reconstruye
    // desde picks, igual que al crear el pedido.
    const groupPicks = [...(input.picks[swap.group] ?? [])];
    const at = groupPicks.indexOf(swap.fromOption);
    if (at >= 0) groupPicks[at] = chosenOption;
    input.picks = { ...input.picks, [swap.group]: groupPicks };
    if (entry.choiceDefs) {
      input.options = flattenPicks(entry.choiceDefs, input.picks);
    }
  } else input.options[swap.index] = chosenOption;
  const priced = priceLine(input, [entry]);
  const restoredInput: LineInput = { ...input, product: line.input.product };
  return {
    ...line,
    label: priced.label,
    cents: priced.cents,
    input: restoredInput,
    selections: selectionsForLine(entry, restoredInput),
  };
}

// La parte del crédito usado que cayó sobre los PRODUCTOS (el
// resto, si el crédito superó los productos, pagó envío, impuestos
// o propina sin tocar ya ningún impuesto): es lo que salió de la
// base gravable al cotizar el pedido.
function creditOnProductsCents(row: OrderRow): number {
  const discount = Math.min(Math.max(row.discount ?? 0, 0), row.subtotal);
  return Math.min(row.creditUsed ?? 0, Math.max(0, row.subtotal - discount));
}

// El valor de UNA línea con el descuento del pedido repartido (su
// parte de la base de productos ya con descuentos).
function proratedLineValueCents(row: OrderRow, line: PricedLine): number {
  const lineTotal = line.cents * line.count;
  if (lineTotal <= 0 || row.subtotal <= 0) return 0;
  const discount = Math.min(Math.max(row.discount ?? 0, 0), row.subtotal);
  return Math.round((lineTotal * (row.subtotal - discount)) / row.subtotal);
}

// La parte de los impuestos del pedido (TPS+TVQ) que corresponde a
// un monto de PRODUCTOS ya repartido con el descuento. El impuesto
// se cobró sobre la base gravable (productos con descuento MENOS el
// crédito que cayó en productos, MÁS el envío): el crédito redujo
// la base antes de calcular el impuesto, así que la porción de un
// monto de productos dentro de esa base se reduce en la misma
// proporción (productos gravables / productos con descuento). Sin
// esa reducción, al usar crédito el reparto cobraba el impuesto a
// la tasa inflada de la base chica contra líneas de la base grande
// y la devolución salía mayor que lo que el cliente pagó de
// impuesto por esa línea (hallazgo de la auditoría 2026-12-04).
//
// La base de UN pedido exprés depende de su época: desde el cambio
// de 2026-12-10 su tarifa NO lleva impuestos dentro de tps/tvq (su
// impuesto es traspaso del socio y va fuera), así que su base es
// solo la de productos; en los exprés anteriores la tarifa SÍ quedó
// gravada dentro de tps/tvq. Se reconoce la base comparando los
// impuestos guardados con los que saldrían de la base sin tarifa
// (mismo redondeo de orderTotals): si coinciden, el pedido ya es
// del estilo nuevo. Así ningún pedido ya creado cambia ni un
// centavo de prorrateo.
function lineTaxShareCents(row: OrderRow, proratedAmount: number): number {
  if (proratedAmount <= 0) return 0;
  const discount = Math.min(Math.max(row.discount ?? 0, 0), row.subtotal);
  const productsBase = row.subtotal - discount;
  if (productsBase <= 0) return 0;
  const productsTaxable = productsBase - creditOnProductsCents(row);
  let taxableBase = productsTaxable + row.deliveryFee;
  if (row.deliveryMode === DELIVERY_MODE_EXPRESS && row.deliveryFee > 0) {
    const taxOnProducts =
      Math.round(productsTaxable / 20) +
      Math.round((productsTaxable * 399) / 4000);
    if (taxOnProducts === (row.tps ?? 0) + (row.tvq ?? 0)) {
      taxableBase = productsTaxable;
    }
  }
  if (taxableBase <= 0) return 0;
  const baseShare = (proratedAmount * productsTaxable) / productsBase;
  return Math.round(((row.tps + row.tvq) * baseShare) / taxableBase);
}

// Cuánto se devuelve por UN artículo no disponible, SIN tope: su
// línea (precio × cantidad) con el descuento del pedido repartido,
// más su parte proporcional de los impuestos del pedido (TPS+TVQ se
// calcularon sobre subtotal - descuento - crédito en productos +
// envío, por eso esa es la base del reparto).
function itemRefundGrossCents(row: OrderRow, line: PricedLine): number {
  const lineTotal = line.cents * line.count;
  if (lineTotal <= 0 || row.subtotal <= 0) return 0;
  const effectiveLine = proratedLineValueCents(row, line);
  return effectiveLine + lineTaxShareCents(row, effectiveLine);
}

// Cuánto se devuelve por UN artículo no disponible: el bruto de
// arriba, sin pasar nunca de lo que falta por devolver del VALOR
// del pedido (su total a pagar más el crédito usado: el crédito
// también es dinero del cliente que puede volver).
function itemRefundCents(row: OrderRow, line: PricedLine): number {
  const cap = Math.max(
    0,
    row.total + (row.creditUsed ?? 0) - orderMoneyReturnedCents(row),
  );
  return Math.min(itemRefundGrossCents(row, line), cap);
}

// La diferencia de precio de un cambio aceptado, CON SIGNO: la
// línea vieja menos la nueva, cada una con el descuento del pedido
// repartido, más la parte proporcional de impuestos de esa
// diferencia (la misma fórmula proporcional de itemRefundCents).
// Positivo = la alternativa salió más barata (ese monto vuelve al
// cliente); negativo = salió más cara (la casa absorbe el valor
// absoluto); 0 = mismo precio, no se mueve dinero.
function swapDifferenceCents(
  row: OrderRow,
  oldLine: PricedLine,
  newLine: PricedLine,
): number {
  if (row.subtotal <= 0) return 0;
  const discount = Math.min(Math.max(row.discount ?? 0, 0), row.subtotal);
  const prorate = (lineTotal: number) =>
    Math.round((lineTotal * (row.subtotal - discount)) / row.subtotal);
  const diff =
    prorate(oldLine.cents * oldLine.count) -
    prorate(newLine.cents * newLine.count);
  if (diff === 0) return 0;
  // La misma regla del reembolso por artículo: la diferencia es un
  // monto de productos y su impuesto se reparte con la reducción
  // del crédito en productos ya aplicada (lineTaxShareCents).
  const taxShare = lineTaxShareCents(row, Math.abs(diff));
  return diff > 0 ? diff + taxShare : -(Math.abs(diff) + taxShare);
}

// ---------- Crédito Mariachi (migración 0039) ----------
//
// Programa de recompensas de los clientes REGISTRADOS (con cuenta
// verificada o con contraseña: la misma fila «cuenta» que resuelve
// findOrderAccount). Los invitados no ganan, no gastan y no ven
// nada de crédito. Diseño tal como lo aprobó el dueño:
//
// - GANAR: 3% de la base elegible = subtotal de productos YA con
//   todos los descuentos (cupón o bienvenida 30%) y YA con el
//   crédito usado en ese mismo pedido restado de los productos.
//   Sin impuestos, sin propina, sin envío. Se abona SOLO cuando el
//   pedido se completa: recogida al marcarse recogido (pickedUpAt),
//   entrega al marcarse entregado (deliveredAt, también por la
//   sincronización de la entrega exprés).
// - GASTAR: al pagar, el cliente elige cuánto usar (0..disponible,
//   topado a lo útil del pedido). El crédito es un descuento sobre
//   los PRODUCTOS para los impuestos (orderTotals): la base
//   gravable de productos es max(0, productos - crédito); si el
//   crédito supera los productos, el excedente paga envío,
//   impuestos y propina sin cambiar ya ningún impuesto. Si el monto
//   a pagar queda en $0, el pedido nace «pagado» SIN tocar Stripe.
// - RESERVA: el crédito elegido queda apartado al crear el pedido
//   (orders.credit_used): disponible = saldo - reservas vivas de
//   los pedidos activos del cliente. La comprobación y la creación
//   van dentro de un candado por cliente (withCustomerCreditLock),
//   así dos pedidos simultáneos no gastan el mismo saldo dos veces.
//   Cancelar el pedido (o que nunca se complete) libera la reserva
//   sola, porque la reserva se DERIVA de los pedidos vivos: no hay
//   movimiento de «reserva» en el libro. Al completarse, la reserva
//   se asienta como movimiento 'spend'.
// - DEVOLUCIONES: cancelar devuelve el crédito (la reserva se
//   libera; si el pedido ya se había completado no se puede
//   cancelar). Un reembolso tras completarse retira lo ganado
//   ('earn_clawback': reembolso total → retiro total; el reembolso
//   parcial de un artículo → 3% de la parte de producto devuelta).
//   El dinero que vuelve por una devolución se reparte entre
//   tarjeta y crédito en la misma proporción en que se pagó: a
//   Stripe SOLO vuelve lo que la tarjeta pagó. Si el retiro cae
//   sobre crédito ya gastado, el saldo queda NEGATIVO como ajuste
//   pendiente: lo próximo que gane lo cubre primero, no puede
//   gastar mientras el disponible sea ≤ 0 y NUNCA se cobra solo.
// - LIBRO: credit_movements guarda cada movimiento con signo y el
//   saldo de customers.credit_balance se actualiza en la misma
//   operación. Los índices únicos parciales (un 'earn' y un 'spend'
//   por pedido) hacen el asentamiento idempotente ante webhooks
//   repetidos y sincronizaciones de entrega repetidas; además, las
//   lecturas del pedido reintentan el asentamiento de un pedido ya
//   completado que no se hubiera asentado (la misma auto-reparación
//   que la entrega exprés, porque la app no tiene reloj interno).
//
// «Pagado con crédito» se reconoce así: payment_status = 'pagado',
// credit_used > 0 y sin stripe_payment_intent_id ni
// stripe_session_id (nunca hubo cargo). orders.total es SIEMPRE el
// monto a pagar DESPUÉS del crédito (lo que cobra Stripe o se paga
// en tienda); el valor completo del pedido es total + credit_used.

type CreditMovementRow = typeof schema.creditMovements.$inferSelect;

// Candado en memoria por cliente para la pareja comprobar-crear al
// gastar crédito (y para los asientos del libro): la app corre en
// un solo proceso, así que una cadena de promesas por cliente
// basta para que dos pedidos simultáneos no gasten el mismo saldo.
const creditLocks = new Map<number, Promise<unknown>>();
function withCustomerCreditLock<T>(
  customerId: number,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = creditLocks.get(customerId) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  creditLocks.set(
    customerId,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

async function creditMovementOf(
  ctx: Ctx,
  orderId: number,
  type: string,
): Promise<CreditMovementRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.creditMovements)
    .where(
      and(
        eq(schema.creditMovements.orderId, orderId),
        eq(schema.creditMovements.type, type),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

// Inserta UN movimiento del libro y mueve el saldo del cliente en
// la misma operación. Para 'earn' y 'spend' (los del asentamiento)
// la guarda de idempotencia es doble: si ya existe el movimiento de
// ese tipo para ese pedido, no hace nada y devuelve false (además
// del índice único de la base, que convertiría un duplicado en
// error: también se captura y se lee como «ya estaba»).
async function insertCreditMovement(
  ctx: Ctx,
  input: {
    customerId: number;
    orderId: number | null;
    type: "earn" | "spend" | "spend_return" | "earn_clawback" | "manual" | "gift" | "invitacion";
    amount: number;
    reason?: string | null;
    actor?: string | null;
  },
): Promise<boolean> {
  if (input.amount === 0) return false;
  const db = ctx.db<typeof schema>();
  if (
    (input.type === "earn" || input.type === "spend") &&
    input.orderId != null &&
    (await creditMovementOf(ctx, input.orderId, input.type))
  ) {
    return false;
  }
  try {
    // El asiento y el saldo se escriben en UNA transacción: antes
    // eran dos escrituras separadas y un corte entre ambas dejaba
    // el libro y el saldo en desacuerdo para siempre (los tipos
    // sin índice único — gift, invitacion, spend_return — no
    // tenían camino de recuperación). El saldo se suma con una
    // expresión SQL atómica, sin leer-escribir (auditoría
    // 2026-12-04).
    db.transaction((tx) => {
      tx.insert(schema.creditMovements)
        .values({
          customerId: input.customerId,
          orderId: input.orderId,
          type: input.type,
          amount: input.amount,
          reason: input.reason ?? null,
          actor: input.actor ?? null,
        })
        .run();
      tx.update(schema.customers)
        .set({
          creditBalance: sql`coalesce(${schema.customers.creditBalance}, 0) + ${input.amount}`,
          updatedAt: new Date(),
        })
        .where(eq(schema.customers.id, input.customerId))
        .run();
    });
  } catch {
    // El índice único por (pedido, tipo) frenó un duplicado
    // simultáneo: el movimiento ya quedó asentado por el otro (y
    // la transacción deshizo cualquier escritura a medias).
    if (input.type === "earn" || input.type === "spend") return false;
    throw new Error("No se pudo registrar el movimiento de crédito.");
  }
  ctx.invalidateQueries();
  return true;
}

// Crédito de ESTE pedido que sigue apartado (reservado y aún no
// devuelto por reembolsos de artículos o diferencias): lo reservado
// al crearlo menos lo que las devoluciones ya regresaron al saldo.
function orderCreditHeldCents(row: OrderRow): number {
  const used = row.creditUsed ?? 0;
  if (used <= 0) return 0;
  const returned = parseOrderLines(row).reduce(
    (sum, line) => sum + lineSwapMoney(line).creditReturned,
    0,
  );
  return Math.max(0, used - returned);
}

// Saldo disponible para gastar: el saldo del libro menos las
// reservas vivas (pedidos del cliente no cancelados, con crédito,
// cuyo 'spend' aún no se asienta al completarse).
async function customerCreditAvailable(
  ctx: Ctx,
  customerId: number,
): Promise<{ balance: number; available: number }> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.customers)
    .where(eq(schema.customers.id, customerId))
    .limit(1);
  const balance = rows[0]?.creditBalance ?? 0;
  const orders = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.customerId, customerId));
  let held = 0;
  for (const order of orders) {
    if (order.cancelledAt || (order.creditUsed ?? 0) <= 0) continue;
    if (await creditMovementOf(ctx, order.id, "spend")) continue;
    held += orderCreditHeldCents(order);
  }
  return { balance, available: balance - held };
}

// ---------- Tarjetas de regalo digitales ----------
//
// Crédito Mariachi que un cliente compra para OTRA persona. La
// compra es dinero real por Stripe, pero NO es un pedido: no crea
// filas en `orders`, no pasa por cocina y no entra en los reportes
// de ventas, el relevé ni el cierre (las suites lo comprueban
// comparando el reporte antes y después de una compra). La tarjeta
// nace 'pendiente' y SOLO se vuelve 'activa' cuando el servidor
// confirma con Stripe que el cargo pasó por el monto exacto — el
// mismo patrón de confirmación de los pedidos (la acción de
// confirmación, las lecturas del comprador y el webhook de Stripe
// son tres caminos al mismo asentamiento, todos idempotentes).
// Una tarjeta 'pendiente' jamás se puede canjear: un pago fallido
// o abandonado la deja inofensiva para siempre.
//
// El canje exige cuenta (el crédito vive en cuentas) y asienta el
// monto en el libro como movimiento 'gift', una sola vez: el paso
// a 'canjeada' es una actualización condicionada al estado
// 'activa', así que dos canjes simultáneos no pueden duplicarlo.
// Sin caducidad: la ley de Québec prohíbe que una tarjeta de
// regalo pagada caduque, y la interfaz lo dice («Sin caducidad»).

type GiftCardRow = typeof schema.giftCards.$inferSelect;

const GIFT_CARD_MIN_CENTS = 1000;
const GIFT_CARD_MAX_CENTS = 25000;
// 8 caracteres del alfabeto sin ambigüedades de los códigos de
// pedido: ~10^12 combinaciones, porque el código ES el acceso al
// dinero (el enlace ?regalo=<code> y el canje manual lo usan).
const GIFT_CODE_LENGTH = 8;

function randomGiftCode(): string {
  let code = "";
  for (let i = 0; i < GIFT_CODE_LENGTH; i += 1) {
    code += ORDER_CODE_ALPHABET[randomInt(ORDER_CODE_ALPHABET.length)];
  }
  return code;
}

async function generateGiftCode(ctx: Ctx): Promise<string> {
  const db = ctx.db<typeof schema>();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = randomGiftCode();
    const clash = await db
      .select({ id: schema.giftCards.id })
      .from(schema.giftCards)
      .where(eq(schema.giftCards.code, candidate))
      .limit(1);
    if (!clash[0]) return candidate;
  }
  throw new Error("No se pudo generar un código de tarjeta único.");
}

// El código tal como lo escribe el cliente: mayúsculas, sin
// espacios ni guiones (la tarjeta se puede dictar por teléfono).
function normalizeGiftCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, "");
}

async function findGiftCardByCode(
  ctx: Ctx,
  code: string,
): Promise<GiftCardRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.giftCards)
    .where(eq(schema.giftCards.code, normalizeGiftCode(code)))
    .limit(1);
  return rows[0] ?? null;
}

// Quién compra: su cuenta si trae sesión vigente; si no, el perfil
// de este dispositivo (la fila se crea si hace falta, como en la
// billetera).
async function resolveGiftBuyer(
  ctx: Ctx,
  args: { token?: string; profileKey: string },
): Promise<CustomerRow> {
  if (args.token) {
    const account = await findCustomerBySession(ctx, args.token);
    if (account) return account;
  }
  return ensureCustomerRow(ctx, args.profileKey);
}

const giftCardViewSchema = z.object({
  id: z.number(),
  code: z.string(),
  amount: z.number(),
  status: z.enum(["pendiente", "activa", "canjeada", "anulada"]),
  buyerName: z.string(),
  recipientName: z.string(),
  delivery: z.enum(["sms", "compartir"]),
  message: z.string().nullable(),
  smsSent: z.boolean(),
  claimedAt: z.string().nullable(),
  createdAt: z.string(),
});
type GiftCardView = z.infer<typeof giftCardViewSchema>;

function toGiftCardView(row: GiftCardRow): GiftCardView {
  return {
    id: row.id,
    code: row.code,
    amount: row.amount,
    status: row.status as GiftCardView["status"],
    buyerName: row.buyerName ?? "",
    recipientName: row.recipientName ?? "",
    delivery: row.delivery === "sms" ? "sms" : "compartir",
    message: row.message ?? null,
    smsSent: !!row.smsSentAt,
    claimedAt: row.claimedAt ? row.claimedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

// El enlace de reclamo de la tarjeta: abre la app con
// ?regalo=<code> (la app lo consume y lo retira de la barra de
// direcciones, como los demás enlaces privados).
function giftClaimLink(card: GiftCardRow): string {
  return appUrl() + "/?regalo=" + card.code;
}

// Manda (o reenvía) el SMS de entrega al destinatario por el mismo
// camino de Twilio de los pedidos, con su renglón en sms_log
// (evento «regalo»). Nunca lanza: si los avisos están apagados o el
// número no sirve, el intento queda «omitido» con su motivo y la
// compra sigue su curso (el comprador siempre puede compartir el
// enlace a mano). Devuelve si el SMS salió.
async function sendGiftCardSms(
  ctx: Ctx,
  card: GiftCardRow,
): Promise<boolean> {
  const lang: Lang = isLang(card.lang) ? card.lang : "fr";
  const body = giftCardSmsBody(lang, {
    buyerName: card.buyerName || "El Mariachi",
    recipientName: card.recipientName || "",
    amount: moneyText(card.amount),
    message: card.message ?? null,
    link: giftClaimLink(card),
  });
  const to = card.recipientPhone ? smsToE164(card.recipientPhone) : null;
  const db = ctx.db<typeof schema>();
  const skip = async (detail: string) => {
    try {
      await db.insert(schema.smsLog).values({
        orderId: null,
        toPhone: to ?? card.recipientPhone ?? "",
        event: "regalo",
        body,
        status: "omitido",
        detail,
      });
    } catch {
      // El registro nunca bloquea.
    }
    return false;
  };
  try {
    const settings = await loadSmsSettings(ctx);
    if (settings.enabled !== 1) {
      return skip("Los avisos por SMS están apagados en el Portal.");
    }
    if (!to) {
      return skip("El teléfono del destinatario no es válido para SMS.");
    }
    const result = await attemptSms(ctx, {
      settings,
      orderId: null,
      to,
      event: "regalo",
      body,
    });
    if (result.sent) {
      await db
        .update(schema.giftCards)
        .set({ smsSentAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.giftCards.id, card.id));
      ctx.invalidateQueries();
    }
    return result.sent;
  } catch {
    return false;
  }
}

// El paso a 'activa': actualización condicionada a seguir
// 'pendiente' (si el webhook o una lectura ya la activaron, esta
// no hace nada) y, salvo que se pida silencio (la anulación del
// Portal asienta sin avisar), el SMS de entrega si la entrega es
// por SMS y aún no ha salido.
async function activateGiftCard(
  ctx: Ctx,
  card: GiftCardRow,
  paymentIntentId: string | null,
  options: { silent?: boolean } = {},
): Promise<GiftCardRow> {
  const db = ctx.db<typeof schema>();
  const updated = await db
    .update(schema.giftCards)
    .set({
      status: "activa",
      stripePaymentIntentId: paymentIntentId ?? card.stripePaymentIntentId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.giftCards.id, card.id),
        eq(schema.giftCards.status, "pendiente"),
      ),
    )
    .returning();
  const active = updated[0];
  if (!active) {
    const fresh = await findGiftCardByCode(ctx, card.code);
    return fresh ?? card;
  }
  ctx.invalidateQueries();
  if (
    !options.silent &&
    active.delivery === "sms" &&
    !active.smsSentAt &&
    active.recipientPhone
  ) {
    await sendGiftCardSms(ctx, active);
    const fresh = await findGiftCardByCode(ctx, active.code);
    if (fresh) return fresh;
  }
  return active;
}

// Confirma con Stripe el pago de una tarjeta 'pendiente' y la
// activa si el cargo pasó por el monto EXACTO. Si Stripe no
// responde, la tarjeta queda como está y el siguiente intento
// (confirmación, lectura o webhook) lo vuelve a probar.
async function settleGiftCard(
  ctx: Ctx,
  card: GiftCardRow,
  options: { silent?: boolean } = {},
): Promise<GiftCardRow> {
  if (card.status === "anulada") {
    // Pago tardío: si el cargo de una tarjeta anulada SÍ pasó por
    // el monto exacto, se devuelve solo (idempotente; el webhook
    // hace lo mismo por su camino). Sin cargo confirmado, nada.
    if (!card.refundId) {
      try {
        let paidIntentId: string | null = null;
        if (card.stripePaymentIntentId) {
          const intent = await ctx.executePrivileged(
            privileged.stripeGetPaymentIntent,
            { paymentIntentId: card.stripePaymentIntentId },
          );
          if (
            intent.status === "succeeded" &&
            intent.amountReceived === card.amount
          ) {
            paidIntentId = card.stripePaymentIntentId;
          }
        } else if (card.stripeSessionId) {
          const session = await ctx.executePrivileged(
            privileged.stripeGetCheckout,
            { sessionId: card.stripeSessionId },
          );
          if (
            session.paymentStatus === "paid" &&
            session.amountTotal === card.amount &&
            session.paymentIntentId
          ) {
            paidIntentId = session.paymentIntentId;
          }
        }
        if (paidIntentId) {
          await refundLateGiftPayment(ctx, card, paidIntentId);
          const fresh = await findGiftCardByCode(ctx, card.code);
          if (fresh) return fresh;
        }
      } catch {
        // La detección del pago tardío nunca rompe una lectura.
      }
    }
    return card;
  }
  if (card.status !== "pendiente") return card;
  let paid = false;
  let paymentIntentId = card.stripePaymentIntentId ?? null;
  try {
    if (card.stripePaymentIntentId) {
      const intent = await ctx.executePrivileged(
        privileged.stripeGetPaymentIntent,
        { paymentIntentId: card.stripePaymentIntentId },
      );
      paid =
        intent.status === "succeeded" &&
        intent.amountReceived === card.amount;
    } else if (card.stripeSessionId) {
      const session = await ctx.executePrivileged(
        privileged.stripeGetCheckout,
        { sessionId: card.stripeSessionId },
      );
      paid =
        session.paymentStatus === "paid" &&
        session.amountTotal === card.amount;
      if (paid && session.paymentIntentId) {
        paymentIntentId = session.paymentIntentId;
      }
    }
  } catch {
    return card;
  }
  if (!paid) return card;
  return activateGiftCard(ctx, card, paymentIntentId, options);
}

// Una tarjeta ANULADA cuyo pago llega DESPUÉS (el comprador
// completó el formulario que seguía abierto al anularse): el
// dinero no puede quedarse en la casa con la tarjeta muerta — se
// devuelve solo, con clave de idempotencia para que webhook,
// confirmación y lecturas no lo devuelvan dos veces, y queda
// registrado en voz alta en el log (antes este caso era silencio
// total: auditoría 2026-12-04). Nunca lanza.
async function refundLateGiftPayment(
  ctx: Ctx,
  card: GiftCardRow,
  paymentIntentId: string | null,
): Promise<void> {
  if (!paymentIntentId) {
    console.error(
      "[regalos] La tarjeta anulada " +
        card.code +
        " recibió un pago confirmado pero sin PaymentIntent localizable: hay que devolver $" +
        (card.amount / 100).toFixed(2) +
        " a mano desde Stripe.",
    );
    return;
  }
  try {
    const refund = await ctx.executePrivileged(
      privileged.stripeRefundPayment,
      {
        paymentIntentId,
        idempotencyKey: "gift-latepay-" + card.id,
      },
    );
    const db = ctx.db<typeof schema>();
    await db
      .update(schema.giftCards)
      .set({ refundId: refund.refundId, updatedAt: new Date() })
      .where(
        and(
          eq(schema.giftCards.id, card.id),
          eq(schema.giftCards.status, "anulada"),
        ),
      );
    console.error(
      "[regalos] La tarjeta anulada " +
        card.code +
        " recibió su pago tarde: se devolvió automáticamente (reembolso " +
        refund.refundId +
        ").",
    );
  } catch (error) {
    console.error(
      "[regalos] No se pudo devolver el pago tardío de la tarjeta anulada " +
        card.code +
        ": hay que devolverlo a mano desde Stripe.",
      error,
    );
  }
}

// El camino del webhook de Stripe (server.ts): el evento ya viene
// con la firma verificada y su monto; si coincide con el de la
// tarjeta, se activa sin volver a preguntar. Nunca lanza.
export async function settleGiftCardByCode(
  ctx: Ctx,
  code: string,
  paidAmountCents: number,
  paymentIntentId: string | null,
): Promise<void> {
  try {
    const card = await findGiftCardByCode(ctx, code);
    if (!card) return;
    if (card.status === "anulada") {
      // Pago tardío sobre una tarjeta anulada: se devuelve solo.
      if (paidAmountCents === card.amount) {
        await refundLateGiftPayment(ctx, card, paymentIntentId);
      } else if (paidAmountCents > 0) {
        console.error(
          "[regalos] La tarjeta anulada " +
            card.code +
            " recibió un pago de " +
            paidAmountCents +
            " centavos que no coincide con su monto " +
            card.amount +
            ": hay que revisarlo a mano.",
        );
      }
      return;
    }
    if (card.status !== "pendiente") return;
    if (paidAmountCents !== card.amount) {
      console.error(
        "[regalos] El webhook confirmó " +
          paidAmountCents +
          " centavos para la tarjeta " +
          card.code +
          ", pero su monto es " +
          card.amount +
          ": NO se activa; hay que revisarla a mano.",
      );
      return;
    }
    await activateGiftCard(ctx, card, paymentIntentId);
  } catch (error) {
    console.error("[regalos] El asentamiento por webhook falló:", error);
  }
}

// El canje: paso a 'canjeada' condicionado a estar 'activa' (dos
// canjes a la vez no pueden ganar los dos) y el asiento en el
// libro del reclamante como movimiento 'gift', dentro del candado
// de su crédito. Devuelve la tarjeta ya canjeada.
async function claimGiftCardFor(
  ctx: Ctx,
  card: GiftCardRow,
  account: CustomerRow,
): Promise<GiftCardRow> {
  const db = ctx.db<typeof schema>();
  const now = new Date();
  const updated = await db
    .update(schema.giftCards)
    .set({
      status: "canjeada",
      claimedBy: account.id,
      claimedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(schema.giftCards.id, card.id),
        eq(schema.giftCards.status, "activa"),
      ),
    )
    .returning();
  const claimed = updated[0];
  if (!claimed) {
    const fresh = await findGiftCardByCode(ctx, card.code);
    if (fresh?.status === "canjeada") {
      throw new Error("Esa tarjeta ya fue canjeada.");
    }
    if (fresh?.status === "anulada") {
      throw new Error("Esa tarjeta fue anulada.");
    }
    throw new Error("Esa tarjeta todavía no está activa: su pago no se ha confirmado.");
  }
  try {
    await withCustomerCreditLock(account.id, async () => {
      await insertCreditMovement(ctx, {
        customerId: account.id,
        orderId: null,
        type: "gift",
        amount: claimed.amount,
        reason: claimed.buyerName
          ? "Tarjeta de regalo de " + claimed.buyerName
          : "Tarjeta de regalo",
        actor: null,
      });
    });
  } catch (error) {
    // El crédito no se asentó: la tarjeta vuelve a 'activa' para
    // que el canje se pueda reintentar (antes quedaba 'canjeada'
    // sin crédito y el dinero se perdía: auditoría 2026-12-04).
    await db
      .update(schema.giftCards)
      .set({
        status: "activa",
        claimedBy: null,
        claimedAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.giftCards.id, card.id),
          eq(schema.giftCards.status, "canjeada"),
          eq(schema.giftCards.claimedBy, account.id),
        ),
      );
    throw error;
  }
  ctx.invalidateQueries();
  return claimed;
}

// El crédito que un pedido puede usar de verdad: lo que el cliente
// pidió, topado a su disponible y a lo útil del pedido (nadie gasta
// más crédito del que deja el total en $0). Sin cuenta o sin saldo
// disponible, 0. Se llama DENTRO del candado del cliente, junto con
// la creación del pedido, para que la pareja comprobar-crear sea
// atómica.
async function resolveOrderCreditCents(
  ctx: Ctx,
  accountId: number | null,
  requestedCents: number | undefined,
  priced: { subtotal: number; tip: number; deliveryFee: number; discount: number },
  expressDelivery = false,
): Promise<number> {
  if (!accountId || !requestedCents || requestedCents <= 0) return 0;
  const { available } = await customerCreditAvailable(ctx, accountId);
  if (available <= 0) return 0;
  const useful = maxUsefulCreditCents(
    priced.subtotal,
    priced.tip,
    priced.deliveryFee,
    priced.discount,
    expressDelivery,
  );
  return Math.max(0, Math.min(requestedCents, available, useful));
}

// La base elegible del crédito ganado por un pedido, con las líneas
// TAL COMO ESTÁN ahora: subtotal de productos con el descuento
// repartido, menos la parte de producto ya devuelta (las líneas
// reembolsadas del todo no cuentan; las de un cambio aceptado
// cuentan sin la diferencia devuelta), menos el crédito que cayó
// sobre los productos en este mismo pedido.
function creditEligibleBaseCents(row: OrderRow, lines: PricedLine[]): number {
  const discount = Math.min(Math.max(row.discount ?? 0, 0), row.subtotal);
  const productBase = row.subtotal - discount;
  if (productBase <= 0 || row.subtotal <= 0) return 0;
  let surviving = 0;
  for (const line of lines) {
    if (line.swap?.state === "refunded") continue;
    const prorated = proratedLineValueCents(row, line);
    surviving += Math.max(
      0,
      prorated - lineSwapMoney(line).productReturned,
    );
  }
  return Math.max(0, surviving - creditOnProductsCents(row));
}

// El 3% que un pedido gana al completarse, sobre su base elegible.
function creditEarnCentsFor(row: OrderRow, lines: PricedLine[]): number {
  return Math.round((creditEligibleBaseCents(row, lines) * 3) / 100);
}

// ---------- Programa «Invita a un amigo» ----------
//
// Cada cuenta tiene un código de invitación propio (7 caracteres
// del alfabeto sin ambigüedades) y su enlace ?invita=<code>. El
// amigo que se REGISTRA con ese código queda ligado a quien lo
// invitó (customers.referred_by, una sola vez e inmutable) y su
// 30% de bienvenida — el mecanismo de siempre, sin tocar su
// matemática — se le presenta como el regalo de su amigo. Cuando
// la PRIMERA orden completada del amigo trae $15 o más de
// PRODUCTOS (subtotal antes de descuentos), quien invitó gana
// $5.00 de Crédito Mariachi (movimiento 'invitacion'), una sola
// vez. Si esa primera orden completada trae menos de $15, la
// recompensa no se paga NUNCA (ni con pedidos posteriores): la
// regla es estricta a propósito, para que el programa no se
// vuelva una granja de pedidos chiquitos. Una orden cancelada no
// es «completada»: la siguiente completada es la que cuenta.
//
// Anti-abuso: la ligadura solo nace al CREAR la cuenta (por el
// enlace guardado en el dispositivo o por el código escrito en el
// registro); una cuenta que ya existía jamás se liga. Y si el
// dispositivo ya era de OTRA cuenta (su fila ya es una cuenta
// distinta), la cuenta nueva que nazca ahí no se liga ni paga:
// invitarse a uno mismo con otro correo en el mismo teléfono no
// funciona. Además hay un cruce por teléfono: si el teléfono de
// la cuenta nueva ya es de OTRA cuenta, no se liga (decisión de
// Brian, 2026-12-04) — cierra la rotación de la clave de perfil
// (borrar los datos del navegador y registrarse otra vez con el
// mismo número), al costo aceptado de que los familiares que
// comparten número no pueden ligar una invitación con él.

const REFERRAL_REWARD_CENTS = 500;
const REFERRAL_MIN_PRODUCTS_CENTS = 1500;
const REFERRAL_CODE_LENGTH = 7;

function randomReferralCode(): string {
  let code = "";
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i += 1) {
    code += ORDER_CODE_ALPHABET[randomInt(ORDER_CODE_ALPHABET.length)];
  }
  return code;
}

// El código tal como lo escribe el amigo: mayúsculas, sin espacios
// ni guiones (se puede dictar por teléfono).
function normalizeReferralCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, "");
}

async function findCustomerByReferralCode(
  ctx: Ctx,
  code: string,
): Promise<CustomerRow | null> {
  const normalized = normalizeReferralCode(code);
  if (!normalized) return null;
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.customers)
    .where(eq(schema.customers.referralCode, normalized))
    .limit(1);
  return rows[0] ?? null;
}

// El código de invitación de una cuenta: nace la primera vez que
// se pide (al abrir su pantalla de invitar) y ya no cambia. La
// colisión se reintenta; el índice único es la garantía final.
async function ensureReferralCode(
  ctx: Ctx,
  row: CustomerRow,
): Promise<string> {
  if (row.referralCode) return row.referralCode;
  const db = ctx.db<typeof schema>();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = randomReferralCode();
    try {
      const updated = await db
        .update(schema.customers)
        .set({ referralCode: candidate, updatedAt: new Date() })
        .where(
          and(
            eq(schema.customers.id, row.id),
            isNull(schema.customers.referralCode),
          ),
        )
        .returning();
      if (updated[0]?.referralCode) return updated[0].referralCode;
      const fresh = await findCustomerByKey(ctx, row.profileKey);
      if (fresh?.referralCode) return fresh.referralCode;
    } catch {
      // Choque con el índice único: otro código y se reintenta.
    }
  }
  throw new Error("No se pudo generar tu código de invitación.");
}

// El primer nombre de una persona, para las frases de cercanía
// («Fuiste invitado por Brian»); la cuenta sin nombre se presenta
// como «un amigo».
function firstNameOf(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return first || "Un amigo";
}

// Clave canónica para COMPARAR teléfonos ya guardados: solo
// dígitos y sin el «1» inicial de Canadá/EE. UU., porque el mismo
// número puede estar guardado de 10 dígitos o con su código de
// país, y para el cruce de referidos es el mismo teléfono.
function canonicalPhoneKey(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/[^0-9]/g, "");
  return digits.length === 11 && digits.startsWith("1")
    ? digits.slice(1)
    : digits;
}

// Liga la cuenta RECIÉN creada con quien la invitó. Nunca lanza:
// un problema de invitación jamás debe tumbar un registro. Solo
// liga si la cuenta aún no tiene invitador, el código es de una
// CUENTA real y distinta, el dispositivo del registro no era ya
// de otra cuenta (anti-abuso) y el teléfono de la cuenta nueva
// no es ya de otra cuenta (cruce por teléfono). Devuelve si ligó.
async function bindReferral(
  ctx: Ctx,
  input: {
    newAccount: CustomerRow;
    code: string | undefined;
    deviceProfileKey: string | undefined;
  },
): Promise<boolean> {
  try {
    const code = input.code ? normalizeReferralCode(input.code) : "";
    if (!code) return false;
    const account = input.newAccount;
    if (account.referredBy) return false;
    const inviter = await findCustomerByReferralCode(ctx, code);
    if (!inviter || !isAccountRow(inviter)) return false;
    if (inviter.id === account.id) return false;
    if (input.deviceProfileKey) {
      const deviceRow = await findCustomerByKey(ctx, input.deviceProfileKey);
      if (
        deviceRow &&
        deviceRow.id !== account.id &&
        isAccountRow(deviceRow)
      ) {
        return false;
      }
    }
    const db = ctx.db<typeof schema>();
    // Cruce por teléfono (auditoría de seguridad 2026-12-04;
    // ACTIVADO por decisión de Brian esa misma noche): si el
    // teléfono de la cuenta nueva ya es de OTRA cuenta, no liga.
    // La fila se relee porque algún camino de registro llama con
    // la fila de antes de guardar el teléfono. Sin teléfono no
    // hay nada que cruzar y la liga sigue su curso.
    const freshRows = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, account.id))
      .limit(1);
    const ownPhone = canonicalPhoneKey(
      freshRows[0]?.phone ?? account.phone,
    );
    if (ownPhone) {
      const others = await db
        .select()
        .from(schema.customers)
        .where(
          and(
            ne(schema.customers.id, account.id),
            ne(schema.customers.phone, ""),
          ),
        );
      const clash = others.some(
        (row) =>
          isAccountRow(row) && canonicalPhoneKey(row.phone) === ownPhone,
      );
      if (clash) return false;
    }
    const updated = await db
      .update(schema.customers)
      .set({
        referredBy: inviter.id,
        referredAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.customers.id, account.id),
          isNull(schema.customers.referredBy),
        ),
      )
      .returning();
    if (!updated[0]) return false;
    ctx.invalidateQueries();
    return true;
  } catch (error) {
    console.error("No se pudo ligar la invitación de una cuenta nueva:", error);
    return false;
  }
}

// El primer pedido completado de un cliente (recogido o entregado,
// sin cancelar y sin ser de prueba): el que decide la recompensa
// de su invitación. Null si todavía no completa ninguno.
async function firstCompletedOrderOf(
  ctx: Ctx,
  customerId: number,
): Promise<OrderRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.customerId, customerId),
        isNull(schema.orders.cancelledAt),
        eq(schema.orders.isTest, 0),
        or(
          isNotNull(schema.orders.pickedUpAt),
          isNotNull(schema.orders.deliveredAt),
        ),
      ),
    )
    .orderBy(asc(schema.orders.id))
    .limit(1);
  return rows[0] ?? null;
}

// La recompensa del que invitó, al asentarse un pedido completado
// del amigo: solo si ESTE pedido es su primer completado, no es de
// prueba y trae $15+ de productos (subtotal antes de descuentos).
// El reclamo es atómico sobre la fila del amigo (marcar
// referral_reward_order_id donde aún es null): dos asentamientos
// simultáneos no pagan dos veces, y los reintentos de lectura son
// inofensivos. Nunca lanza: el asentamiento del crédito del propio
// pedido no depende de esto.
async function maybePayReferralReward(
  ctx: Ctx,
  friend: CustomerRow,
  row: OrderRow,
): Promise<void> {
  try {
    if (!friend.referredBy || friend.referralRewardOrderId) return;
    if (row.isTest === 1) return;
    const inviterId = friend.referredBy;
    if (inviterId === friend.id) return;
    const first = await firstCompletedOrderOf(ctx, friend.id);
    if (!first || first.id !== row.id) return;
    if ((row.subtotal ?? 0) < REFERRAL_MIN_PRODUCTS_CENTS) return;
    const db = ctx.db<typeof schema>();
    const inviterRows = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, inviterId))
      .limit(1);
    const inviter = inviterRows[0];
    if (!inviter || !isAccountRow(inviter)) return;
    const claimed = await db
      .update(schema.customers)
      .set({
        referralRewardOrderId: row.id,
        referralRewardAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.customers.id, friend.id),
          isNull(schema.customers.referralRewardOrderId),
        ),
      )
      .returning();
    if (!claimed[0]) return;
    try {
      await withCustomerCreditLock(inviterId, async () => {
        await insertCreditMovement(ctx, {
          customerId: inviterId,
          orderId: row.id,
          type: "invitacion",
          amount: REFERRAL_REWARD_CENTS,
          reason:
            "Crédito por invitar a " + (friend.name.trim() || "un amigo"),
        });
      });
    } catch (error) {
      // El asiento falló DESPUÉS de reclamar: se suelta la
      // reclamación para que el próximo asentamiento reintente el
      // pago (antes el error se tragaba con la reclamación puesta
      // y los $5 se perdían sin rastro: auditoría 2026-12-04).
      await db
        .update(schema.customers)
        .set({
          referralRewardOrderId: null,
          referralRewardAt: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.customers.id, friend.id),
            eq(schema.customers.referralRewardOrderId, row.id),
          ),
        );
      throw error;
    }
    ctx.invalidateQueries();
  } catch (error) {
    console.error(
      "No se pudo pagar la recompensa de invitación del pedido #" +
        row.id +
        ":",
      error,
    );
  }
}

// Asienta el crédito de un pedido YA completado: la reserva se
// vuelve 'spend' y lo ganado entra como 'earn', cada uno una sola
// vez (guardas de creditMovementOf + índices únicos). Nunca lanza:
// un fallo se anota y la siguiente lectura del pedido lo reintenta
// (maybeSettleCredit), igual que la auto-reparación de Exprés.
async function settleCreditOnCompletion(
  ctx: Ctx,
  row: OrderRow,
): Promise<void> {
  try {
    if (!row.customerId || row.cancelledAt) return;
    if (!row.pickedUpAt && !row.deliveredAt) return;
    const customerId = row.customerId;
    // Solo las CUENTAS ganan: el pedido puede venir ligado a la
    // fila del PERFIL de un invitado (su billetera crea la fila y
    // el pedido la referencia), pero un invitado no gana crédito —
    // la misma puerta de findOrderAccount con la que al crear no
    // se le aparta nada. Si ese pedido se ligó a una cuenta
    // después (la oferta tras comprar como invitado), al
    // completarse la fila ya es cuenta y sí gana.
    const customerRows = await ctx
      .db<typeof schema>()
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, customerId))
      .limit(1);
    if (!customerRows[0] || !isAccountRow(customerRows[0])) return;
    // La recompensa de «Invita a un amigo» viaja en el mismo
    // asentamiento: si este cliente fue invitado y este es su
    // primer pedido completado de $15+ de productos, su invitador
    // gana sus $5 aquí mismo (con su propia guarda atómica).
    await maybePayReferralReward(ctx, customerRows[0], row);
    await withCustomerCreditLock(customerId, async () => {
      const held = orderCreditHeldCents(row);
      if (held > 0) {
        await insertCreditMovement(ctx, {
          customerId,
          orderId: row.id,
          type: "spend",
          amount: -held,
        });
      }
      const earnMovement = await creditMovementOf(ctx, row.id, "earn");
      if (earnMovement) {
        if ((row.creditEarned ?? 0) !== earnMovement.amount) {
          const db = ctx.db<typeof schema>();
          await db
            .update(schema.orders)
            .set({ creditEarned: earnMovement.amount })
            .where(eq(schema.orders.id, row.id));
          ctx.invalidateQueries();
        }
        return;
      }
      const earn = creditEarnCentsFor(row, parseOrderLines(row));
      if (earn > 0) {
        const inserted = await insertCreditMovement(ctx, {
          customerId,
          orderId: row.id,
          type: "earn",
          amount: earn,
        });
        if (inserted) {
          const db = ctx.db<typeof schema>();
          await db
            .update(schema.orders)
            .set({ creditEarned: earn })
            .where(eq(schema.orders.id, row.id));
          ctx.invalidateQueries();
        }
      }
    });
  } catch (error) {
    console.error(
      "No se pudo asentar el Crédito Mariachi del pedido #" + row.id + ":",
      error,
    );
  }
}

// Reintento del asentamiento en las lecturas del pedido: si el
// pedido ya se completó y trae cuenta, se asienta lo que falte (la
// operación es idempotente y barata cuando ya está todo asentado:
// dos consultas por los movimientos).
async function maybeSettleCredit(ctx: Ctx, row: OrderRow): Promise<void> {
  if (!row.customerId || row.cancelledAt) return;
  if (!row.pickedUpAt && !row.deliveredAt) return;
  await settleCreditOnCompletion(ctx, row);
}

// ---------- Anulación automática por no aceptación ----------
//
// La regla del dueño (2026-12-07): un pedido que la cocina no
// acepta en UNACCEPTED_ORDER_TTL_MINUTES desde que VENCE se
// anula solo: sale del tablero activo de Cocina, queda en el
// Historial marcado «Anulado automático» y avisa al cliente por
// SMS. «Vence» = cuando el pedido empieza a correr: su creación
// si es «lo antes posible»; si es programado, su hora elegida
// (la misma lectura de promisedAtOf: la «HH:MM» del día de
// Montréal en que se creó) — un programado para más tarde jamás
// se anula antes de su hora ni por su antigüedad al crearlo. Un
// pedido YA aceptado (acceptedAt o etapa > 0) no se toca nunca.
//
// El dinero sigue EXACTAMENTE la maquinaria de la cancelación
// del cliente (cancelOrder), sin su ventana de 5 minutos ni sus
// errores al cliente — la anulación es de la casa, no suya:
//  - Sin pagar (al recoger o pago en línea sin completar): se
//    expira la sesión de Stripe si quedó abierta (mejor
//    esfuerzo) y se libera su código impreso de un solo uso.
//  - Pagado con tarjeta (recogida o entrega básica): reembolso
//    COMPLETO por stripeRefundPayment con la MISMA llave de
//    idempotencia de la cancelación («cancel-refund-<id>»), así
//    ningún camino puede devolver el mismo cobro dos veces. Si
//    el reembolso falla, la anulación se deshace y se reintenta
//    en el siguiente barrido (sin reembolso no hay anulación,
//    como en cancelOrder).
//  - Pagado solo con Crédito Mariachi (sin cargo a tarjeta):
//    no hay nada que reembolsar en Stripe; queda «reembolsado».
//  - Pagado con entrega exprés: TAMBIÉN se reembolsa completo
//    (decisión del dueño, 2026-12-07 — solo en la anulación
//    automática; la cancelación exprés DEL CLIENTE sigue sin
//    reembolso, como siempre). Si la entrega ya se creó con el
//    socio, se intenta cancelarla (mejor esfuerzo) DESPUÉS de
//    asegurado el reembolso: que el socio se quede su tarifa
//    es costo de la casa y nunca bloquea la devolución.
// En todos los casos, el Crédito Mariachi apartado vuelve solo
// al saldo disponible: su reserva se deriva de los pedidos
// vivos (customerCreditAvailable salta los cancelados).
//
// Exactamente una vez: la anulación se RECLAMA con una
// actualización condicionada (solo si el pedido sigue sin
// cancelar, sin aceptar y en etapa 0, con .returning() como en
// acceptOrder); quien pierde la carrera no hace nada más. El
// SMS sale una sola vez, tras reclamar y resolver el dinero.
function orderDueAt(row: OrderRow): Date {
  const pickupTime = row.pickupTime ?? PICKUP_ASAP;
  if (pickupTime !== PICKUP_ASAP) {
    return promisedAtOf(row) ?? row.createdAt;
  }
  return row.createdAt;
}

async function maybeAutoAnnulOrder(
  ctx: Ctx,
  row: OrderRow,
): Promise<OrderRow> {
  if (row.cancelledAt || row.autoCancelledAt) return row;
  if (row.stage !== 0 || row.acceptedAt) return row;
  if (row.pickedUpAt || row.deliveredAt) return row;
  const now = new Date();
  if (
    now.getTime() - orderDueAt(row).getTime() <=
    UNACCEPTED_ORDER_TTL_MS
  ) {
    return row;
  }
  const db = ctx.db<typeof schema>();
  const claim = async (
    extra: { paymentStatus?: string } = {},
  ): Promise<boolean> => {
    const updated = await db
      .update(schema.orders)
      .set({ cancelledAt: now, autoCancelledAt: now, ...extra })
      .where(
        and(
          eq(schema.orders.id, row.id),
          isNull(schema.orders.cancelledAt),
          isNull(schema.orders.acceptedAt),
          eq(schema.orders.stage, 0),
        ),
      )
      .returning();
    return updated.length > 0;
  };
  const unclaim = async (): Promise<void> => {
    await db
      .update(schema.orders)
      .set({ cancelledAt: null, autoCancelledAt: null })
      .where(
        and(
          eq(schema.orders.id, row.id),
          eq(schema.orders.autoCancelledAt, now),
        ),
      );
  };
  const isExpress =
    row.fulfillment === FULFILLMENT_DELIVERY &&
    row.deliveryMode === DELIVERY_MODE_EXPRESS;

  // Cancelar con el socio la entrega exprés ya creada (mejor
  // esfuerzo). Solo se llama con el dinero del cliente ya
  // asegurado (el reembolso salió, o el pedido era solo
  // crédito): un fallo aquí jamás deshace la anulación ni
  // bloquea el reembolso — se anota en voz alta para
  // cancelarla a mano en el panel del socio. La tarifa que
  // el socio retenga es costo de la casa (decisión del
  // dueño, 2026-12-07).
  const cancelPartnerDelivery = async (): Promise<void> => {
    if (!isExpress || !row.uberDeliveryId) return;
    const config = uberConfigFromEnv();
    if (!config) {
      console.error(
        "El pedido #" +
          row.id +
          " se anuló automáticamente con entrega exprés creada, pero el servidor no tiene las credenciales del socio para cancelarla: hay que cancelarla a mano en el panel del socio.",
      );
      return;
    }
    try {
      await cancelUberDelivery(config, row.uberDeliveryId);
    } catch (error) {
      console.error(
        "No se pudo cancelar la entrega exprés del pedido #" +
          row.id +
          " al anularlo automáticamente:",
        error,
      );
    }
  };

  // --- Pagado (recogida, entrega básica O exprés): reembolso
  // completo por la vía de la cancelación, con su misma llave
  // de idempotencia. La exprés entra aquí desde la decisión
  // del dueño de 2026-12-07: anulada por el sistema, también
  // se devuelve completa.
  if (row.paymentStatus === "pagado") {
    // Pagado SOLO con Crédito Mariachi (sin intento ni sesión
    // de Stripe): no hay cargo que devolver; el crédito vuelve
    // solo al saldo porque su reserva se deriva de los pedidos
    // vivos y este deja de estarlo.
    if (
      !row.stripePaymentIntentId &&
      !row.stripeSessionId &&
      (row.creditUsed ?? 0) > 0
    ) {
      if (!(await claim({ paymentStatus: "reembolsado" }))) return row;
      await cancelPartnerDelivery();
      ctx.invalidateQueries();
      await releaseUniquePromoCode(ctx, row);
      const updated: OrderRow = {
        ...row,
        cancelledAt: now,
        autoCancelledAt: now,
        paymentStatus: "reembolsado",
      };
      await notifyOrderSms(ctx, updated, "anulado", null, "refunded");
      return updated;
    }
    // El cargo a reembolsar: con tarjeta guardada el
    // PaymentIntent quedó en el pedido; con Checkout se lee de
    // la sesión (el pedido solo guarda el id de la sesión) —
    // igual que en cancelOrder.
    let paymentIntentId = row.stripePaymentIntentId ?? null;
    if (!paymentIntentId && row.stripeSessionId) {
      try {
        const session = await ctx.executePrivileged(
          privileged.stripeGetCheckout,
          { sessionId: row.stripeSessionId },
        );
        paymentIntentId = session.paymentIntentId;
      } catch {
        paymentIntentId = null;
      }
    }
    if (!paymentIntentId) {
      // Sin cargo localizable NO se anula: queda en el tablero
      // (visible) y el barrido lo reintenta; anotado en voz
      // alta para revisión, como hace confirmCardPayment.
      console.error(
        "[anulacion] El pedido pagado #" +
          row.id +
          " venció sin aceptarse pero no se encontró su cargo de Stripe: NO se anuló; hay que revisarlo a mano.",
      );
      return row;
    }
    if (!(await claim())) return row;
    try {
      await ctx.executePrivileged(privileged.stripeRefundPayment, {
        paymentIntentId,
        idempotencyKey: "cancel-refund-" + row.id,
      });
    } catch (error) {
      // Sin reembolso NO hay anulación: se suelta el reclamo y
      // el siguiente barrido lo reintenta.
      console.error(
        "No se pudo reembolsar el pedido #" +
          row.id +
          " al anularlo automáticamente; la anulación se deshizo y se reintentará:",
        error,
      );
      await unclaim();
      return row;
    }
    await db
      .update(schema.orders)
      .set({ paymentStatus: "reembolsado" })
      .where(eq(schema.orders.id, row.id));
    // El reembolso ya salió: ahora sí, cancelar la entrega
    // exprés con el socio si se había creado (mejor esfuerzo;
    // su tarifa la absorbe la casa, nunca el cliente).
    await cancelPartnerDelivery();
    ctx.invalidateQueries();
    await releaseUniquePromoCode(ctx, row);
    const updated: OrderRow = {
      ...row,
      cancelledAt: now,
      autoCancelledAt: now,
      paymentStatus: "reembolsado",
    };
    await notifyOrderSms(ctx, updated, "anulado", null, "refunded");
    return updated;
  }

  // --- Sin pagar (pago en línea sin completar o pagar al
  // recoger/recibir): anular es gratis, como en cancelOrder.
  // (Un pedido ya «reembolsado» por otra vía cae aquí también:
  // su dinero ya volvió, no hay nada más que devolver.)
  if (row.stripeSessionId) {
    try {
      await ctx.executePrivileged(privileged.stripeExpireCheckout, {
        sessionId: row.stripeSessionId,
      });
    } catch (error) {
      // Mejor esfuerzo: la sesión pudo ya expirar sola o
      // haberse completado en el último segundo (ese cargo lo
      // revisa el restaurante, como en la cancelación del
      // cliente); la anulación sigue.
      console.error(
        "No se pudo expirar la sesión de Stripe del pedido #" +
          row.id +
          " al anularlo automáticamente:",
        error,
      );
    }
  }
  if (!(await claim())) return row;
  ctx.invalidateQueries();
  await releaseUniquePromoCode(ctx, row);
  const updated: OrderRow = {
    ...row,
    cancelledAt: now,
    autoCancelledAt: now,
  };
  await notifyOrderSms(
    ctx,
    updated,
    "anulado",
    null,
    row.paymentStatus === "reembolsado" ? "refunded" : "not-charged",
  );
  return updated;
}

// Barrido de anulaciones automáticas: busca los pedidos sin
// aceptar cuyo plazo ya venció y los anula de uno en uno (cada
// uno con su reclamo atómico, así correr el barrido de más — o
// desde dos caminos a la vez — no duplica nada). Nunca lanza:
// un pedido problemático se anota y el barrido sigue. Lo
// disparan el barrido por horas del servidor y la apertura del
// tablero de cocina (listKitchenOrders), el mismo patrón
// perezoso de evaluateSwapTimers y healExpressDeliveryIfStuck.
// Devuelve cuántos pedidos anuló.
export async function runAutoAnnulSweep(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  const cutoff = new Date(Date.now() - UNACCEPTED_ORDER_TTL_MS);
  const candidates = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.stage, 0),
        isNull(schema.orders.cancelledAt),
        isNull(schema.orders.acceptedAt),
        // Filtro previo amplio: el vencimiento exacto (con la
        // hora programada) lo decide maybeAutoAnnulOrder; como
        // la hora programada nunca es anterior a la creación,
        // ningún anulable queda fuera por este corte.
        lte(schema.orders.createdAt, cutoff),
      ),
    )
    .orderBy(asc(schema.orders.id))
    .limit(200);
  let annulled = 0;
  for (const row of candidates) {
    try {
      const after = await maybeAutoAnnulOrder(ctx, row);
      if (after.autoCancelledAt) annulled += 1;
    } catch (error) {
      console.error(
        "[anulacion] No se pudo evaluar el pedido #" +
          row.id +
          " en el barrido de anulaciones:",
        error,
      );
    }
  }
  return annulled;
}

// Reparte una devolución de dinero de UN pedido entre tarjeta y
// crédito, en la misma proporción en que el pedido se pagó: a
// Stripe (o a lo por cobrar) solo vuelve lo que la tarjeta puso; el
// resto vuelve al saldo como crédito. Barrido final: si la
// devolución agota lo que queda del valor del pedido, TODO el
// crédito apartado que quede vuelve al saldo (sin dejar centavos
// huérfanos por el redondeo de la proporción).
function splitMoneyReturnCents(
  row: OrderRow,
  lines: PricedLine[],
  amountCents: number,
): { cardCents: number; creditCents: number } {
  const creditUsed = row.creditUsed ?? 0;
  if (amountCents <= 0 || creditUsed <= 0) {
    return { cardCents: Math.max(0, amountCents), creditCents: 0 };
  }
  const held = lines.reduce(
    (sum, line) => sum + lineSwapMoney(line).creditReturned,
    0,
  );
  const creditHeld = Math.max(0, creditUsed - held);
  if (creditHeld <= 0) return { cardCents: amountCents, creditCents: 0 };
  const orderValue = row.total + creditUsed;
  const alreadyReturned = lines.reduce((sum, line) => {
    const money = lineSwapMoney(line);
    return sum + money.refunded + money.removed + money.creditReturned;
  }, 0);
  const remainingValue = Math.max(0, orderValue - alreadyReturned);
  let creditCents: number;
  if (amountCents >= remainingValue) {
    creditCents = creditHeld;
  } else {
    creditCents = Math.min(
      creditHeld,
      Math.round((amountCents * creditUsed) / Math.max(1, orderValue)),
    );
  }
  return { cardCents: amountCents - creditCents, creditCents };
}

// Tras una devolución de dinero YA ejecutada sobre un pedido que ya
// se había completado (su 'earn' ya entró), retira la parte del
// crédito ganado que corresponde a la parte de producto devuelta
// ('earn_clawback'), una sola vez por línea (la línea guarda cuánto
// se le retiró ya). Si el pedido aún no se completa, no hay nada que
// retirar: la base elegible al completarse ya excluye lo devuelto.
// Nunca lanza por el lado del libro: si el movimiento no se puede
// escribir, se anota en consola y la devolución ya hecha manda.
async function applyEarnClawbackForReturn(
  ctx: Ctx,
  row: OrderRow,
  linesBefore: PricedLine[],
  lineIndex: number,
  productReturnedCents: number,
): Promise<void> {
  try {
    if (!row.customerId || productReturnedCents <= 0) return;
    const line = linesBefore[lineIndex];
    if (!line || (line.swap?.creditClawbackCents ?? 0) > 0) return;
    const earnMovement = await creditMovementOf(ctx, row.id, "earn");
    if (!earnMovement || earnMovement.amount <= 0) return;
    const db = ctx.db<typeof schema>();
    const priorClawbacks = await db
      .select()
      .from(schema.creditMovements)
      .where(
        and(
          eq(schema.creditMovements.orderId, row.id),
          eq(schema.creditMovements.type, "earn_clawback"),
        ),
      );
    const alreadyClawed = priorClawbacks.reduce(
      (sum, movement) => sum + Math.abs(movement.amount),
      0,
    );
    const remainingEarn = Math.max(0, earnMovement.amount - alreadyClawed);
    if (remainingEarn <= 0) return;
    const baseBefore = creditEligibleBaseCents(row, linesBefore);
    const claw =
      baseBefore > 0
        ? Math.min(
            remainingEarn,
            Math.round(
              (earnMovement.amount * productReturnedCents) / baseBefore,
            ),
          )
        : remainingEarn;
    if (claw <= 0) return;
    const inserted = await insertCreditMovement(ctx, {
      customerId: row.customerId,
      orderId: row.id,
      type: "earn_clawback",
      amount: -claw,
    });
    if (inserted) {
      // La línea anota su retiro para no repetirlo si la devolución
      // se reintentara (la guarda vive en la foto de la línea).
      const lines = parseOrderLines(row);
      const current = lines[lineIndex];
      if (current?.swap) {
        current.swap = {
          ...current.swap,
          creditClawbackCents:
            (current.swap.creditClawbackCents ?? 0) + claw,
        };
        await saveOrderLines(ctx, row.id, lines);
      }
    }
  } catch (error) {
    console.error(
      "No se pudo retirar el crédito ganado del pedido #" + row.id + ":",
      error,
    );
  }
}

// SMS del cambio por el canal de siempre (Twilio de Avisos SMS), en
// el idioma del pedido y con el enlace privado de seguimiento: el
// cliente responde desde ahí con un toque.
async function notifySwapSms(
  ctx: Ctx,
  row: OrderRow,
  kind: "cambio" | "cambio-recordatorio",
): Promise<void> {
  try {
    const settings = await loadSmsSettings(ctx);
    const lang: Lang = isLang(row.lang) ? row.lang : "fr";
    const link = appUrl() + "/?pedido=" + row.orderKey;
    const dishName =
      parseOrderLines(row).find((line) => line.swap?.state === "offered")
        ?.label.split(" · ")[0] ?? "";
    const body =
      kind === "cambio"
        ? translate(
            lang,
            "El Mariachi: nos falta un ingrediente de tu pedido {code} ({dish}). Te ofrecemos un cambio sin costo: elige tu alternativa aquí: {link}",
            { code: row.code ?? "#" + row.id, dish: dishName, link },
          )
        : translate(
            lang,
            "El Mariachi: seguimos esperando tu elección para el cambio de tu pedido {code}. Elige tu alternativa aquí: {link}",
            { code: row.code ?? "#" + row.id, link },
          );
    if (!settings.enabled) {
      // Antes este regreso era silencioso y el SMS de cambio no
      // dejaba rastro en el historial: ahora queda «omitido» con
      // su motivo, como los demás avisos.
      try {
        const db = ctx.db<typeof schema>();
        await db.insert(schema.smsLog).values({
          orderId: row.id,
          toPhone: smsToE164(row.phone) ?? row.phone,
          event: kind,
          body,
          status: "omitido",
          detail:
            "Los avisos SMS están desactivados en Portal → Avisos SMS.",
        });
      } catch {
        // El registro nunca bloquea.
      }
      return;
    }
    await attemptSms(ctx, {
      settings,
      orderId: row.id,
      to: smsToE164(row.phone) ?? row.phone,
      event: kind,
      body,
    });
  } catch (error) {
    console.error("[sms] aviso de cambio de artículo falló:", error);
  }
}

// Candado en memoria contra el doble toque simultáneo del botón
// «Reembolsar artículo»: la app corre en un solo proceso, así que un
// conjunto de claves pedido:línea con reembolso en curso basta; el
// estado guardado en la línea hace el resto (un segundo toque con la
// línea ya «refunded» devuelve el mismo monto sin llamar a Stripe).
const itemRefundsInFlight = new Set<string>();

// Ejecuta el reembolso de UN artículo no disponible (lo usan el
// botón «Reembolsar artículo» y la salida «reembolsar» de la regla
// de los 10 minutos). Idempotente: si la línea ya está «refunded»,
// devuelve su monto sin tocar Stripe. El estado se marca ANTES de
// llamar a Stripe y se revierte si Stripe falla, para que un toque
// repetido nunca duplique el reembolso. Sin pago en línea (pagar al
// recoger o al recibir) no hay Stripe: refundCents queda en 0 y el
// monto calculado (línea + su parte de impuestos) se guarda como
// removedCents, que se descuenta de lo que el cliente todavía debe
// pagar en tienda (ver amountDue en toOrder).
async function executeItemRefund(
  ctx: Ctx,
  row: OrderRow,
  lineIndex: number,
): Promise<{ refundCents: number }> {
  const lines = parseOrderLines(row);
  const line = lines[lineIndex];
  if (!line || !line.swap) {
    throw new Error("Esa línea no tiene un cambio de artículo.");
  }
  if (line.swap.state === "refunded") {
    return { refundCents: line.swap.refundCents ?? 0 };
  }
  if (line.swap.state !== "rejected" && line.swap.state !== "offered") {
    throw new Error("Esa línea no está esperando un reembolso.");
  }
  const flightKey = row.id + ":" + lineIndex;
  if (itemRefundsInFlight.has(flightKey)) {
    throw new Error("Ese reembolso ya se está procesando.");
  }
  itemRefundsInFlight.add(flightKey);
  try {
    const refundCents = itemRefundCents(row, line);
    const previousSwap = line.swap;
    // Crédito Mariachi: la devolución se reparte entre tarjeta y
    // crédito en la proporción en que se pagó el pedido. A Stripe
    // (o a lo por cobrar en tienda) solo vuelve la parte de tarjeta;
    // la parte de crédito vuelve al saldo (si el pedido ya se
    // completó, con un movimiento 'spend_return'; si no, la reserva
    // se encoge sola porque la línea ya anota lo devuelto).
    const split = splitMoneyReturnCents(row, lines, refundCents);
    const gross = itemRefundGrossCents(row, line);
    const productPart =
      gross > 0
        ? Math.round(
            (refundCents * proratedLineValueCents(row, line)) / gross,
          )
        : 0;
    const paidOnline = row.paymentStatus === "pagado" && refundCents > 0;
    const cardCents = split.cardCents;
    line.swap = {
      ...previousSwap,
      state: "refunded",
      resolution: paidOnline ? "reembolso" : "manual",
      refundCents: paidOnline ? cardCents : 0,
      removedCents: paidOnline ? 0 : cardCents,
      ...(split.creditCents > 0
        ? {
            creditReturnCents:
              (previousSwap.creditReturnCents ?? 0) + split.creditCents,
          }
        : {}),
      ...(productPart > 0
        ? {
            productReturnedCents:
              (previousSwap.productReturnedCents ?? 0) + productPart,
          }
        : {}),
      decidedAt: Date.now(),
    };
    await saveOrderLines(ctx, row.id, lines);
    if (paidOnline && cardCents > 0) {
      try {
        let paymentIntentId = row.stripePaymentIntentId ?? null;
        if (!paymentIntentId && row.stripeSessionId) {
          const checkout = await ctx.executePrivileged(
            privileged.stripeGetCheckout,
            { sessionId: row.stripeSessionId },
          );
          paymentIntentId = checkout.paymentIntentId;
        }
        if (!paymentIntentId) {
          throw new Error(
            "No se encontró el cobro de este pedido en Stripe.",
          );
        }
        const refund = await ctx.executePrivileged(
          privileged.stripeRefundPayment,
          {
            paymentIntentId,
            amountCents: cardCents,
            // Un reintento de ESTE reembolso (respuesta perdida)
            // devuelve el mismo reembolso de Stripe, no otro.
            idempotencyKey:
              "item-refund-" + row.id + "-" + lineIndex + "-" + cardCents,
          },
        );
        line.swap = { ...line.swap, refundId: refund.refundId };
        await saveOrderLines(ctx, row.id, lines);
      } catch (error) {
        // Stripe no devolvió el dinero: se revierte el estado para
        // que la cocina pueda intentarlo de nuevo.
        line.swap = previousSwap;
        await saveOrderLines(ctx, row.id, lines);
        throw error;
      }
    }
    // La devolución ya quedó hecha: si el pedido ya se había
    // completado, la parte de crédito vuelve al saldo con su
    // movimiento y lo ganado por la parte devuelta se retira.
    if (split.creditCents > 0 && row.customerId) {
      const settled = await creditMovementOf(ctx, row.id, "spend");
      if (settled) {
        await insertCreditMovement(ctx, {
          customerId: row.customerId,
          orderId: row.id,
          type: "spend_return",
          amount: split.creditCents,
        });
      }
    }
    if (row.customerId && productPart > 0) {
      const linesBefore = parseOrderLines(row).map((l, i) =>
        i === lineIndex ? { ...l, swap: previousSwap } : l,
      );
      await applyEarnClawbackForReturn(
        ctx,
        row,
        linesBefore,
        lineIndex,
        productPart,
      );
    }
    ctx.invalidateQueries();
    return { refundCents: paidOnline ? cardCents : 0 };
  } finally {
    itemRefundsInFlight.delete(flightKey);
  }
}

// Candado en memoria contra la doble respuesta simultánea del
// cliente (o el reintento de la cocina a los 10 minutos) cuando la
// liquidación de la diferencia pasa por Stripe: mismo patrón que
// itemRefundsInFlight.
const swapSettlementsInFlight = new Set<string>();

// Aplica la alternativa elegida a una línea con cambio «ofrecido»
// y liquida la diferencia de precio (la usan la respuesta del
// cliente y la salida «preparar con la primera alternativa» de la
// regla de los 10 minutos, con la misma liquidación):
// - Alternativa más barata: la diferencia (con su parte
//   proporcional de impuestos) vuelve al cliente — por Stripe si
//   pagó en línea (diffRefundCents), o se descuenta de lo por
//   cobrar si paga en tienda (diffRemovedCents) —, sin pasar nunca
//   de lo que falta por devolver del total del pedido.
// - Alternativa más cara: la casa absorbe la diferencia
//   (diffAbsorbedCents, solo registro); el cliente nunca paga más.
// - Mismo precio: no se mueve dinero.
// Idempotencia con el patrón de executeItemRefund: el estado nuevo
// se guarda ANTES de llamar a Stripe y se revierte si Stripe
// falla; con el candado en memoria y el estado ya «aceptado» /
// «preparado», una doble respuesta o un reintento jamás devuelven
// la diferencia dos veces. Devuelve la línea ya actualizada.
async function settleSwapAcceptance(
  ctx: Ctx,
  row: OrderRow,
  lines: PricedLine[],
  lineIndex: number,
  entry: MenuEntry,
  chosenOption: string,
  resolution: "aceptado" | "preparar-primera",
): Promise<PricedLine> {
  const line = lines[lineIndex];
  const swap = line?.swap;
  if (!line || !swap || swap.state !== "offered") {
    throw new Error("Ese cambio ya no está esperando respuesta.");
  }
  const flightKey = row.id + ":" + lineIndex;
  if (swapSettlementsInFlight.has(flightKey)) {
    throw new Error("Ese cambio ya se está procesando.");
  }
  swapSettlementsInFlight.add(flightKey);
  try {
    // El cambio se cotiza con el precio vigente del platillo en
    // la sucursal y la modalidad DEL PEDIDO (Etapa 3), igual que
    // al ordenar; la diferencia contra la foto de la línea sigue
    // la regla de siempre (reembolso o lo absorbe la casa).
    const updated = applySwapChoiceToLine(
      resolveEntryPrices(entry, {
        branch: row.branch,
        mode: priceModeForFulfillment(row.fulfillment),
      }),
      line,
      chosenOption,
    );
    const signed = swapDifferenceCents(row, line, updated);
    const paidOnline = row.paymentStatus === "pagado";
    const newSwap: LineSwap = {
      ...swap,
      state: resolution === "aceptado" ? "accepted" : "prepared",
      chosenOption,
      resolution,
      decidedAt: Date.now(),
    };
    let stripeAmount = 0;
    // La parte de PRODUCTO de la diferencia (sin impuestos): la
    // que sale de la base elegible del Crédito Mariachi.
    let diffProductPart = 0;
    // La parte de Crédito Mariachi de la diferencia devuelta.
    let diffCreditCents = 0;
    if (signed > 0) {
      const remaining = Math.max(
        0,
        row.total + (row.creditUsed ?? 0) - orderMoneyReturnedCents(row),
      );
      const amount = Math.min(signed, remaining);
      if (amount > 0) {
        // Crédito Mariachi: la diferencia se reparte entre tarjeta
        // y crédito en la proporción en que se pagó el pedido.
        const split = splitMoneyReturnCents(row, lines, amount);
        const discount = Math.min(
          Math.max(row.discount ?? 0, 0),
          row.subtotal,
        );
        const prorate = (lineTotal: number) =>
          row.subtotal > 0
            ? Math.round((lineTotal * (row.subtotal - discount)) / row.subtotal)
            : 0;
        diffProductPart = Math.max(
          0,
          prorate(line.cents * line.count) -
            prorate(updated.cents * updated.count),
        );
        if (paidOnline) {
          newSwap.diffRefundCents = split.cardCents;
          stripeAmount = split.cardCents;
        } else {
          newSwap.diffRemovedCents = split.cardCents;
        }
        if (split.creditCents > 0) {
          diffCreditCents = split.creditCents;
          newSwap.creditReturnCents =
            (swap.creditReturnCents ?? 0) + split.creditCents;
        }
        if (diffProductPart > 0) {
          newSwap.productReturnedCents =
            (swap.productReturnedCents ?? 0) + diffProductPart;
        }
      }
    } else if (signed < 0) {
      newSwap.diffAbsorbedCents = -signed;
    }
    updated.swap = newSwap;
    lines[lineIndex] = updated;
    await saveOrderLines(ctx, row.id, lines);
    if (stripeAmount > 0) {
      try {
        let paymentIntentId = row.stripePaymentIntentId ?? null;
        if (!paymentIntentId && row.stripeSessionId) {
          const checkout = await ctx.executePrivileged(
            privileged.stripeGetCheckout,
            { sessionId: row.stripeSessionId },
          );
          paymentIntentId = checkout.paymentIntentId;
        }
        if (!paymentIntentId) {
          throw new Error(
            "No se encontró el cobro de este pedido en Stripe.",
          );
        }
        const refund = await ctx.executePrivileged(
          privileged.stripeRefundPayment,
          {
            paymentIntentId,
            amountCents: stripeAmount,
            // La oferta (offeredAt) identifica ESTA liquidación: un
            // reintento devuelve el mismo reembolso, y un cambio
            // nuevo sobre la misma línea lleva otra clave.
            idempotencyKey:
              "swap-diff-" +
              row.id +
              "-" +
              lineIndex +
              "-" +
              (line.swap?.offeredAt ?? 0) +
              "-" +
              stripeAmount,
          },
        );
        updated.swap = { ...newSwap, diffRefundId: refund.refundId };
        lines[lineIndex] = updated;
        await saveOrderLines(ctx, row.id, lines);
      } catch (error) {
        // Stripe no devolvió la diferencia: la línea vuelve a su
        // estado «ofrecido» para que el cliente pueda responder de
        // nuevo o la cocina decida otra salida.
        lines[lineIndex] = line;
        await saveOrderLines(ctx, row.id, lines);
        throw error;
      }
    }
    // La diferencia ya quedó liquidada: si el pedido ya se había
    // completado, la parte de crédito vuelve al saldo con su
    // movimiento y lo ganado por la parte de producto devuelta se
    // retira (antes de completarse, la reserva se encoge sola y la
    // base elegible al completar ya la excluye).
    if (diffCreditCents > 0 && row.customerId) {
      const settled = await creditMovementOf(ctx, row.id, "spend");
      if (settled) {
        await insertCreditMovement(ctx, {
          customerId: row.customerId,
          orderId: row.id,
          type: "spend_return",
          amount: diffCreditCents,
        });
      }
    }
    if (row.customerId && diffProductPart > 0) {
      await applyEarnClawbackForReturn(
        ctx,
        row,
        lines.map((l, i) => (i === lineIndex ? line : l)),
        lineIndex,
        diffProductPart,
      );
    }
    ctx.invalidateQueries();
    return updated;
  } finally {
    swapSettlementsInFlight.delete(flightKey);
  }
}

// Evalúa los tiempos de los cambios en espera de un pedido: si ya
// pasaron 5 minutos de una oferta sin respuesta y el recordatorio
// aún no salió, manda el SMS recordatorio (una sola vez) y lo deja
// marcado. Se llama en cada lectura del pedido (seguimiento del
// cliente y comanda de cocina, que consultan cada pocos segundos).
// El aviso de los 10 minutos no manda nada: lo calcula la comanda
// desde offeredAt y le muestra las tres salidas a la cocina.
async function evaluateSwapTimers(ctx: Ctx, row: OrderRow): Promise<void> {
  const lines = parseOrderLines(row);
  let changed = false;
  let reminded = false;
  const now = Date.now();
  for (const line of lines) {
    const swap = line.swap;
    if (!swap || swap.state !== "offered" || swap.reminderSent) continue;
    if (now - swap.offeredAt >= SWAP_REMINDER_MS) {
      swap.reminderSent = true;
      changed = true;
      reminded = true;
    }
  }
  if (!changed) return;
  await saveOrderLines(ctx, row.id, lines);
  if (reminded) await notifySwapSms(ctx, row, "cambio-recordatorio");
}

// La hora prometida de un pedido, como un solo instante: la que
// la cocina guardó (la fijó al aceptar un pedido «lo antes
// posible» o la extendió en preparación), o — en un pedido
// programado sin hora guardada — la hora «HH:MM» que el cliente
// eligió para hoy, el día de Montréal en que creó el pedido.
// Null en pedidos ASAP que la cocina aún no acepta.
function promisedAtOf(row: OrderRow): Date | null {
  if (row.promisedAt) return row.promisedAt;
  const pickupTime = row.pickupTime ?? PICKUP_ASAP;
  if (pickupTime === PICKUP_ASAP) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(pickupTime);
  if (!match) return null;
  const dayStart = torontoDayStartUtc(torontoDateString(row.createdAt));
  return new Date(
    dayStart.getTime() +
      (Number(match[1]) * 60 + Number(match[2])) * 60_000,
  );
}

function toOrder(
  row: OrderRow,
  courierName: string | null = null,
  deliveryPhotoUrl: string | null = null,
  dineIn: {
    tableNo: string | null;
    reservationCode: string;
    partySize: number;
  } | null = null,
): z.infer<typeof orderSchema> {
  let lines: PricedLine[] = [];
  try {
    const parsed: unknown = JSON.parse(row.linesJson);
    if (Array.isArray(parsed)) lines = parsed as PricedLine[];
  } catch {
    lines = [];
  }
  // Retiros del cobro en tienda (artículos no disponibles en un
  // pedido sin pago en línea): el por cobrar del cliente baja en
  // esta misma cantidad, calculada aquí en el servidor.
  const itemRemovals = orderItemRemovalsCents(row);
  return {
    id: row.id,
    code: row.code ?? null,
    isTest: row.isTest === 1,
    alsoInClover: row.alsoInClover === 1,
    branch: row.branch,
    name: row.customerName,
    phone: row.phone,
    lines: lines.map((line) => ({
      label: String(line.label),
      count: Number(line.count),
      cents: Number(line.cents),
      itemKey: line.itemKey ?? "",
      selections: (line.selections ?? []).map((selection) => ({
        index: selection.index,
        group: selection.group,
        option: selection.option,
      })),
      swap: line.swap
        ? {
            state: line.swap.state,
            group: line.swap.group,
            fromOption: line.swap.fromOption,
            offeredOptions: line.swap.offeredOptions,
            chosenOption: line.swap.chosenOption ?? null,
            offeredAt: line.swap.offeredAt,
            snoozedUntil: line.swap.snoozedUntil ?? null,
            resolution: line.swap.resolution ?? null,
            refundCents: line.swap.refundCents ?? null,
            removedCents: line.swap.removedCents ?? null,
            diffRefundCents: line.swap.diffRefundCents ?? null,
            diffRemovedCents: line.swap.diffRemovedCents ?? null,
            diffAbsorbedCents: line.swap.diffAbsorbedCents ?? null,
          }
        : null,
    })),
    subtotal: row.subtotal,
    discount: row.discount ?? 0,
    couponCode: row.couponCode ?? null,
    discountSource: row.discountSource ?? null,
    tps: row.tps,
    tvq: row.tvq,
    tip: row.tip,
    total: row.total,
    creditUsed: row.creditUsed ?? 0,
    creditEarned: row.creditEarned ?? 0,
    itemRemovals,
    amountDue:
      row.paymentStatus === "pagado"
        ? 0
        : Math.max(0, row.total - itemRemovals),
    stage: row.stage,
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    readyAt: row.readyAt ? row.readyAt.toISOString() : null,
    printedAt: row.printedAt ? row.printedAt.toISOString() : null,
    pickedUpAt: row.pickedUpAt ? row.pickedUpAt.toISOString() : null,
    promisedAt: promisedAtOf(row)?.toISOString() ?? null,
    pickupTime: row.pickupTime ?? PICKUP_ASAP,
    fulfillment: row.fulfillment ?? FULFILLMENT_PICKUP,
    dineIn,
    deliveryAddress: row.deliveryAddress ?? null,
    deliveryKm: row.deliveryKm ?? null,
    deliveryFee: row.deliveryFee,
    deliveryMode: row.deliveryMode ?? "basico",
    expressTrackingUrl: row.uberTrackingUrl ?? null,
    expressDeliveryCreated: row.uberDeliveryId != null,
    expressStatus: row.expressStatus ?? null,
    deliveryUnit: row.deliveryUnit ?? null,
    deliveryHandoff: row.deliveryHandoff ?? null,
    deliveryAccessCode: row.deliveryAccessCode ?? null,
    deliveryNotes: row.deliveryNotes ?? null,
    paymentStatus: row.paymentStatus,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancellationRefund: cancellationRefundOf(row),
    autoCancelledAt: row.autoCancelledAt
      ? row.autoCancelledAt.toISOString()
      : null,
    lang: isLang(row.lang) ? row.lang : "fr",
    checkoutUrl: row.stripeCheckoutUrl ?? null,
    courierId: row.courierId ?? null,
    courierName,
    courierStatus: row.courierStatus ?? 0,
    courierAssignedAt: row.courierAssignedAt
      ? row.courierAssignedAt.toISOString()
      : null,
    courierArrivedAt: row.courierArrivedAt
      ? row.courierArrivedAt.toISOString()
      : null,
    courierPickedUpAt: row.courierPickedUpAt
      ? row.courierPickedUpAt.toISOString()
      : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    courierLat: row.courierLat ?? null,
    courierLng: row.courierLng ?? null,
    courierLocationAt: row.courierLocationAt
      ? row.courierLocationAt.toISOString()
      : null,
    deliveryDestLat: row.deliveryDestLat ?? null,
    deliveryDestLng: row.deliveryDestLng ?? null,
    deliveryPhotoUrl,
    deliveryPhotoAt: row.deliveryPhotoAt
      ? row.deliveryPhotoAt.toISOString()
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

// Convierte filas de pedidos a su forma pública resolviendo el
// nombre del repartidor asignado (una sola lectura de la tabla de
// repartidores; son pocos). El teléfono del repartidor no se expone.
async function toOrdersPublic(
  ctx: Ctx,
  rows: OrderRow[],
): Promise<z.infer<typeof orderSchema>[]> {
  const needsNames = rows.some((row) => row.courierId != null);
  const names = new Map<number, string>();
  if (needsNames) {
    const db = ctx.db<typeof schema>();
    const driverRows = await db.select().from(schema.drivers);
    for (const driver of driverRows) names.set(driver.id, driver.name);
  }
  const photoUrls = new Map<number, string | null>();
  for (const row of rows) {
    if (row.deliveryPhotoBlobKey) {
      photoUrls.set(
        row.id,
        await ctx.blobs.getUrl(row.deliveryPhotoBlobKey),
      );
    }
  }
  // Etiqueta «Comer en sala» de los pedidos convertidos de una
  // reserva: una sola lectura de la tabla de reservas por los ids
  // convertidos (normalmente ninguno o muy pocos por tanda).
  const dineInByOrder = new Map<
    number,
    { tableNo: string | null; reservationCode: string; partySize: number }
  >();
  const dineInRows = rows.filter(
    (row) => (row.fulfillment ?? "") === FULFILLMENT_DINE_IN,
  );
  if (dineInRows.length > 0) {
    const db = ctx.db<typeof schema>();
    const reservationRows = await db
      .select()
      .from(schema.reservations)
      .where(
        inArray(
          schema.reservations.convertedOrderId,
          dineInRows.map((row) => row.id),
        ),
      );
    for (const reservation of reservationRows) {
      if (reservation.convertedOrderId == null) continue;
      dineInByOrder.set(reservation.convertedOrderId, {
        tableNo: reservation.tableNo ?? null,
        reservationCode: reservation.code,
        partySize: reservation.partySize,
      });
    }
  }
  return rows.map((row) =>
    toOrder(
      row,
      row.courierId != null ? (names.get(row.courierId) ?? null) : null,
      photoUrls.get(row.id) ?? null,
      dineInByOrder.get(row.id) ?? null,
    ),
  );
}

async function toOrderPublic(
  ctx: Ctx,
  row: OrderRow,
): Promise<z.infer<typeof orderSchema>> {
  const [order] = await toOrdersPublic(ctx, [row]);
  return order ?? toOrder(row);
}

// Coordenadas del destino para el mapa del seguimiento del cliente:
// el pedido guarda la dirección, pero el pin solo se geocodifica
// cuando un repartidor propio toma la entrega — demasiado tarde para
// el mapa que el cliente mira desde que pide (y nunca, en exprés).
// Aquí se geocodifica la primera vez que el seguimiento lo necesita,
// con el mismo Nominatim de la cotización (la operación privilegiada
// que ya usan la toma y la asignación de entregas), y queda guardado
// en el pedido. Mejor esfuerzo: si la dirección no se encuentra, el
// seguimiento muestra la dirección sin mapa, como hasta ahora. Los
// intentos fallidos se espacian en memoria para no martillar el
// geocodificador en cada sondeo del seguimiento.
const destGeocodeAttempts = new Map<number, number>();
const DEST_GEOCODE_RETRY_MS = 5 * 60 * 1000;

async function ensureDeliveryDestCoords(
  ctx: Ctx,
  row: OrderRow,
): Promise<OrderRow> {
  if (
    row.fulfillment !== FULFILLMENT_DELIVERY ||
    row.cancelledAt != null ||
    row.deliveryDestLat != null ||
    !row.deliveryAddress
  ) {
    return row;
  }
  const lastAttempt = destGeocodeAttempts.get(row.id) ?? 0;
  if (Date.now() - lastAttempt < DEST_GEOCODE_RETRY_MS) return row;
  destGeocodeAttempts.set(row.id, Date.now());
  try {
    const point = await ctx.executePrivileged(privileged.geocodeAddress, {
      address: row.deliveryAddress + ", Canada",
    });
    if (point.lat == null || point.lng == null) return row;
    const db = ctx.db<typeof schema>();
    await db
      .update(schema.orders)
      .set({ deliveryDestLat: point.lat, deliveryDestLng: point.lng })
      .where(eq(schema.orders.id, row.id));
    return { ...row, deliveryDestLat: point.lat, deliveryDestLng: point.lng };
  } catch {
    return row;
  }
}

// ---------- Repartidores (portal del repartidor) ----------

const driverSchema = z.object({
  id: z.number(),
  name: z.string(),
  phone: z.string(),
  active: z.boolean(),
  createdAt: z.string(),
});

type DriverRow = typeof schema.drivers.$inferSelect;

function toDriver(row: DriverRow): z.infer<typeof driverSchema> {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    active: row.active === 1,
    createdAt: row.createdAt.toISOString(),
  };
}

async function findDriver(
  ctx: Ctx,
  id: number,
): Promise<DriverRow | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.drivers)
    .where(eq(schema.drivers.id, id))
    .limit(1);
  return rows[0];
}

// Fecha «YYYY-MM-DD» de un instante en hora de Montréal: sirve para
// decidir qué entregas ya hechas son «de hoy» en el portal del
// repartidor.
function torontoDateString(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PICKUP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

const createOrderResponse = z.object({ order: orderSchema });

// ---------- Opiniones y reportes del cliente ----------
//
// Cuando el cliente ya recibió su pedido, la vista de seguimiento le
// ofrece calificarlo con estrellas y reportar qué salió mal (estilo
// Uber Eats): la opinión se guarda en `order_feedback`, una por
// pedido, y el dueño la lee en la sección «Opiniones» del Portal.
// «Recibido» significa: en entrega, que el repartidor ya lo entregó
// (etapa final o delivered_at); en recogida, que la cocina ya lo dejó
// «Listo para recoger» (etapa 2), que es cuando el cliente lo recoge.

const feedbackSchema = z.object({
  id: z.number(),
  orderId: z.number(),
  rating: z.number(),
  issues: z.array(z.string()),
  comment: z.string(),
  handled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type FeedbackRow = typeof schema.orderFeedback.$inferSelect;

function toFeedback(row: FeedbackRow): z.infer<typeof feedbackSchema> {
  let issues: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.issuesJson);
    if (Array.isArray(parsed)) {
      issues = parsed
        .map((code) => String(code))
        .filter((code) => FEEDBACK_ISSUE_CODES.includes(code));
    }
  } catch {
    issues = [];
  }
  return {
    id: row.id,
    orderId: row.orderId,
    rating: row.rating,
    issues,
    comment: row.comment,
    handled: row.handled === 1,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function orderWasReceived(row: OrderRow): boolean {
  if ((row.fulfillment ?? FULFILLMENT_PICKUP) === FULFILLMENT_DELIVERY) {
    return (
      row.stage >= DELIVERY_FINAL_STAGE ||
      row.courierStatus === COURIER_STATUS.DELIVERED ||
      row.deliveredAt != null
    );
  }
  return row.stage >= 2;
}

async function findFeedbackForOrder(
  ctx: Ctx,
  orderId: number,
): Promise<FeedbackRow | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.orderFeedback)
    .where(eq(schema.orderFeedback.orderId, orderId))
    .limit(1);
  return rows[0];
}

// Una opinión del Portal: la opinión misma más los datos del pedido
// que el dueño necesita para atenderla (sucursal, cliente y su
// teléfono para poder llamarlo, tipo de pedido y total).
const feedbackEntrySchema = feedbackSchema.extend({
  branch: z.string(),
  customerName: z.string(),
  phone: z.string(),
  fulfillment: z.string(),
  orderTotal: z.number(),
  orderCreatedAt: z.string(),
  // Código público del pedido: el Portal lo muestra en vez del
  // número consecutivo.
  orderCode: z.string().nullable(),
});

const feedbackSummarySchema = z.object({
  count: z.number(),
  average: z.number(),
  withIssues: z.number(),
  pending: z.number(),
});

const listFeedbackResponse = z.object({
  summary: feedbackSummarySchema,
  entries: z.array(feedbackEntrySchema),
});

type FeedbackListResult = z.infer<typeof listFeedbackResponse>;

// ---------- Quejas del cliente (ayuda con un pedido) ----------
//
// La queja de la tarjeta «¿Problemas con tu pedido?» se envía DESDE
// la propia app y se guarda en `order_complaints`, una por pedido:
// qué pasó (código de COMPLAINT_ISSUES), qué pide el cliente
// (código de COMPLAINT_WISHES: reembolso, crédito o que le envíen lo
// que faltó) y los detalles que escribió. El dueño las atiende en
// la sección «Quejas» del Portal, con el teléfono del cliente (el
// del propio pedido) para poder contactarlo. No hace falta que el
// pedido ya se haya entregado: un problema también puede surgir
// mientras el pedido va en curso.

const complaintSchema = z.object({
  id: z.number(),
  orderId: z.number(),
  issue: z.string(),
  wish: z.string(),
  details: z.string(),
  handled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type ComplaintRow = typeof schema.orderComplaints.$inferSelect;

function toComplaint(row: ComplaintRow): z.infer<typeof complaintSchema> {
  return {
    id: row.id,
    orderId: row.orderId,
    issue: COMPLAINT_ISSUE_CODES.includes(row.issue) ? row.issue : "",
    wish: COMPLAINT_WISH_CODES.includes(row.wish) ? row.wish : "",
    details: row.details,
    handled: row.handled === 1,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findComplaintForOrder(
  ctx: Ctx,
  orderId: number,
): Promise<ComplaintRow | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.orderComplaints)
    .where(eq(schema.orderComplaints.orderId, orderId))
    .limit(1);
  return rows[0];
}

// Una queja del Portal: la queja misma más los datos del pedido que
// el dueño necesita para atenderla (sucursal, cliente y su teléfono
// para poder llamarlo, tipo de pedido y total).
const complaintEntrySchema = complaintSchema.extend({
  branch: z.string(),
  customerName: z.string(),
  phone: z.string(),
  fulfillment: z.string(),
  orderTotal: z.number(),
  orderCreatedAt: z.string(),
  // Código público del pedido: el Portal lo muestra en vez del
  // número consecutivo.
  orderCode: z.string().nullable(),
});

const listComplaintsResponse = z.object({
  summary: z.object({
    count: z.number(),
    pending: z.number(),
  }),
  entries: z.array(complaintEntrySchema),
});

type ComplaintListResult = z.infer<typeof listComplaintsResponse>;

// ---------- Reportes de ventas (para la contadora) ----------
//
// El reporte suma los pedidos YA GUARDADOS en la tabla `orders` de un
// periodo en hora de Montréal (America/Toronto): un día, la semana
// (lunes a domingo) o el mes completo. Los montos son los que el
// servidor cobró en cada pedido (subtotal, envío, TPS, TVQ, propina y
// total, en centavos) sumados tal cual quedaron guardados: el TPS y la
// TVQ de cada pedido ya vienen redondeados por pedido, así que el
// reporte NO recalcula impuestos sobre el total del periodo. Se
// excluyen los pedidos con el pago en línea aún sin confirmar
// (payment_status = «procesando»: el cliente abrió la página de
// Stripe y nunca completó el pago, así que no son ventas). En la app
// no se registran reembolsos ni cancelaciones: si un día existen,
// este reporte tendrá que restarlos.

const REPORT_PERIODS = ["dia", "semana", "mes"] as const;
type ReportPeriod = (typeof REPORT_PERIODS)[number];

// «YYYY-MM-DD» de una fecha real → sus partes; null si no es válida.
function parseReportDate(
  value: string,
): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== m - 1 ||
    probe.getUTCDate() !== d
  ) {
    return null;
  }
  return { y, m, d };
}

function reportDateString(y: number, m: number, d: number): string {
  return (
    String(y).padStart(4, "0") +
    "-" +
    String(m).padStart(2, "0") +
    "-" +
    String(d).padStart(2, "0")
  );
}

// Suma días a una fecha «YYYY-MM-DD» (aritmética de calendario pura).
function addDaysToReportDate(dateStr: string, days: number): string {
  const parsed = parseReportDate(dateStr);
  if (!parsed) return dateStr;
  const shifted = new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d + days));
  return reportDateString(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
}

// Día de la semana (0 = domingo … 6 = sábado) de una fecha «YYYY-MM-DD».
function reportDateWeekday(dateStr: string): number {
  const parsed = parseReportDate(dateStr);
  if (!parsed) return 0;
  return new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d)).getUTCDay();
}

// Desfase de Montréal respecto a UTC en un instante, en milisegundos.
function torontoOffsetMs(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: PICKUP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

// Instante UTC en que empieza (00:00) un día de Montréal «YYYY-MM-DD».
function torontoDayStartUtc(dateStr: string): Date {
  const parsed = parseReportDate(dateStr);
  if (!parsed) throw new Error("Fecha inválida para el reporte.");
  const guess = Date.UTC(parsed.y, parsed.m - 1, parsed.d, 0, 0, 0);
  const firstPass = guess - torontoOffsetMs(new Date(guess));
  // Segunda pasada: el desfase puede cambiar entre la estimación y el
  // inicio real en los días de cambio de horario de verano.
  return new Date(guess - torontoOffsetMs(new Date(firstPass)));
}

// Hora «HH:MM» de un instante en hora de Montréal.
function torontoTimeString(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PICKUP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "00";
  return get("hour") + ":" + get("minute");
}

// Rango del periodo anclado en una fecha de Montréal: el día mismo,
// la semana de lunes a domingo que lo contiene, o su mes completo.
// La etiqueta sale en el idioma que pidió el portal (es/fr/en).
function reportPeriodRange(
  period: ReportPeriod,
  anchor: string,
  lang: Lang = "fr",
): { startDate: string; endDate: string; label: string } {
  const parsed = parseReportDate(anchor);
  if (!parsed) {
    throw new Error("Elige una fecha válida para el reporte.");
  }
  const monthNames = MONTH_NAMES_I18N[lang];
  if (period === "dia") {
    return { startDate: anchor, endDate: anchor, label: longDate(lang, anchor) };
  }
  if (period === "semana") {
    const sinceMonday = (reportDateWeekday(anchor) + 6) % 7;
    const startDate = addDaysToReportDate(anchor, -sinceMonday);
    const endDate = addDaysToReportDate(startDate, 6);
    const start = parseReportDate(startDate);
    const end = parseReportDate(endDate);
    let label = "Semana del " + startDate + " al " + endDate;
    if (start && end) {
      const startMonth = monthNames[start.m - 1] ?? "";
      const endMonth = monthNames[end.m - 1] ?? "";
      if (lang === "fr") {
        if (start.y === end.y && start.m === end.m) {
          label = `Semaine du ${start.d} au ${end.d} ${startMonth} ${start.y}`;
        } else if (start.y === end.y) {
          label = `Semaine du ${start.d} ${startMonth} au ${end.d} ${endMonth} ${start.y}`;
        } else {
          label = `Semaine du ${start.d} ${startMonth} ${start.y} au ${end.d} ${endMonth} ${end.y}`;
        }
      } else if (lang === "en") {
        const cap = (name: string) =>
          name.charAt(0).toUpperCase() + name.slice(1);
        if (start.y === end.y && start.m === end.m) {
          label = `Week of ${cap(startMonth)} ${start.d}–${end.d}, ${start.y}`;
        } else if (start.y === end.y) {
          label = `Week of ${cap(startMonth)} ${start.d} to ${cap(endMonth)} ${end.d}, ${start.y}`;
        } else {
          label = `Week of ${cap(startMonth)} ${start.d}, ${start.y} to ${cap(endMonth)} ${end.d}, ${end.y}`;
        }
      } else if (start.y === end.y && start.m === end.m) {
        label =
          "Semana del " +
          start.d +
          " al " +
          end.d +
          " de " +
          startMonth +
          " de " +
          start.y;
      } else if (start.y === end.y) {
        label =
          "Semana del " +
          start.d +
          " de " +
          startMonth +
          " al " +
          end.d +
          " de " +
          endMonth +
          " de " +
          start.y;
      } else {
        label =
          "Semana del " +
          start.d +
          " de " +
          startMonth +
          " de " +
          start.y +
          " al " +
          end.d +
          " de " +
          endMonth +
          " de " +
          end.y;
      }
    }
    return { startDate, endDate, label };
  }
  const startDate = reportDateString(parsed.y, parsed.m, 1);
  const lastDay = new Date(Date.UTC(parsed.y, parsed.m, 0)).getUTCDate();
  const endDate = reportDateString(parsed.y, parsed.m, lastDay);
  const monthName = monthNames[parsed.m - 1] ?? "";
  const capped = monthName.charAt(0).toUpperCase() + monthName.slice(1);
  return {
    startDate,
    endDate,
    label:
      lang === "es" ? capped + " de " + parsed.y : capped + " " + parsed.y,
  };
}

const reportTotalsSchema = z.object({
  orderCount: z.number(),
  subtotal: z.number(),
  // Descuentos de cupones de Marketing: el subtotal de arriba es el
  // bruto (antes del descuento) y la base de impuestos de cada
  // pedido fue (subtotal - descuento + envío).
  discounts: z.number(),
  deliveryFees: z.number(),
  tps: z.number(),
  tvq: z.number(),
  tips: z.number(),
  total: z.number(),
  // Crédito Mariachi del periodo (centavos): lo que los clientes
  // pagaron CON su crédito (el «total» de arriba ya lo trae restado:
  // es lo cobrado en dinero) y lo que ganaron al completarse sus
  // pedidos. Cifras propias, como los reembolsos de artículos.
  creditUsed: z.number(),
  creditEarned: z.number(),
});

// La fila de UN pedido en las listas de historial (la del reporte
// de ventas del Portal y la del historial de Cocina): las dos
// superficies pintan la MISMA fila compacta, así que el esquema y
// el armado viven una sola vez aquí.
const reportOrderRowSchema = z.object({
  id: z.number(),
  // Código público del pedido y nombre del cliente: la lista
  // del Portal los muestra como identificación principal de la
  // fila (el id queda como referencia interna).
  code: z.string().nullable(),
  name: z.string(),
  date: z.string(),
  time: z.string(),
  branch: z.string(),
  fulfillment: z.string(),
  paymentStatus: z.string(),
  // Cancelado por el cliente con el cobro en firme (entrega
  // exprés): la venta SÍ cuenta (el dinero se quedó) y la fila
  // lo marca para que se distinga en el Portal y en el PDF.
  cancelled: z.boolean(),
  // Anulado automáticamente por el sistema (la cocina no lo
  // aceptó en 2 horas): la fila lo marca «Anulado automático»
  // en vez de la etiqueta de cancelación del cliente.
  autoAnnulled: z.boolean(),
  subtotal: z.number(),
  discount: z.number(),
  // "welcome" si el descuento fue el de bienvenida del primer
  // pedido (para distinguirlo de los cupones en el Portal).
  discountSource: z.string().nullable(),
  deliveryFee: z.number(),
  tps: z.number(),
  tvq: z.number(),
  tip: z.number(),
  total: z.number(),
  // Reembolsos parciales por artículo no disponible (centavos):
  // dinero DEVUELTO al cliente tras la venta; el total de la
  // fila sigue siendo el cobrado y esta columna lo aclara.
  itemRefunds: z.number(),
  // Devuelto por DIFERENCIAS de precio de cambios aceptados
  // (centavos): el cliente eligió una alternativa más barata y
  // la diferencia le volvió tras la venta. Aparte de
  // itemRefunds, misma lógica de columna aclaratoria.
  swapDiffRefunds: z.number(),
  // Diferencias ABSORBIDAS por la casa (centavos): el cliente
  // eligió una alternativa más cara y no pagó más; la casa
  // asumió la diferencia. No es dinero devuelto: es costo
  // asumido, y va en su propia cifra.
  swapAbsorbed: z.number(),
  // Crédito Mariachi de este pedido (centavos): lo que pagó
  // con su crédito (el total de la fila ya lo trae restado) y
  // lo que ganó al completarse.
  creditUsed: z.number(),
  creditEarned: z.number(),
});

type ReportOrderRow = z.infer<typeof reportOrderRowSchema>;

// Arma la fila de historial de un pedido guardado (fecha y hora
// en hora de Montréal).
function toReportOrderRow(row: OrderRow): ReportOrderRow {
  const fulfillment = row.fulfillment ?? FULFILLMENT_PICKUP;
  return {
    id: row.id,
    code: row.code ?? null,
    name: row.customerName,
    date: torontoDateString(row.createdAt),
    time: torontoTimeString(row.createdAt),
    branch: row.branch,
    fulfillment,
    paymentStatus: row.paymentStatus,
    cancelled: row.cancelledAt != null,
    autoAnnulled: row.autoCancelledAt != null,
    subtotal: row.subtotal,
    discount: row.discount ?? 0,
    discountSource: row.discountSource ?? null,
    deliveryFee: row.deliveryFee,
    tps: row.tps,
    tvq: row.tvq,
    tip: row.tip,
    total: row.total,
    itemRefunds: orderItemRefundsCents(row),
    swapDiffRefunds: orderSwapDiffRefundsCents(row),
    swapAbsorbed: orderSwapAbsorbedCents(row),
    creditUsed: row.creditUsed ?? 0,
    creditEarned: row.creditEarned ?? 0,
  };
}

const salesReportSchema = z.object({
  period: z.enum(REPORT_PERIODS),
  startDate: z.string(),
  endDate: z.string(),
  label: z.string(),
  totals: reportTotalsSchema,
  paidOnlineCount: z.number(),
  paidOnlineTotal: z.number(),
  payAtPickupCount: z.number(),
  payAtPickupTotal: z.number(),
  pickupCount: z.number(),
  deliveryCount: z.number(),
  // Los pedidos «Comer aquí» (sala) se cuentan APARTE: antes
  // caían dentro de «para recoger» en todos los desgloses aunque
  // el dinero sí sumaba bien (auditoría 2026-12-04).
  salaCount: z.number(),
  days: z.array(reportTotalsSchema.extend({ date: z.string(), label: z.string() })),
  branches: z.array(reportTotalsSchema.extend({ branch: z.string() })),
  orders: z.array(reportOrderRowSchema),
});

type SalesReport = z.infer<typeof salesReportSchema>;
type ReportTotals = z.infer<typeof reportTotalsSchema>;

function emptyReportTotals(): ReportTotals {
  return {
    orderCount: 0,
    subtotal: 0,
    discounts: 0,
    deliveryFees: 0,
    tps: 0,
    tvq: 0,
    tips: 0,
    total: 0,
    creditUsed: 0,
    creditEarned: 0,
  };
}

function accumulateReportTotals(bucket: ReportTotals, row: OrderRow): void {
  bucket.orderCount += 1;
  bucket.subtotal += row.subtotal;
  bucket.discounts += row.discount ?? 0;
  bucket.deliveryFees += row.deliveryFee;
  bucket.tps += row.tps;
  bucket.tvq += row.tvq;
  bucket.tips += row.tip;
  bucket.total += row.total;
  bucket.creditUsed += row.creditUsed ?? 0;
  bucket.creditEarned += row.creditEarned ?? 0;
}

// Arma el reporte de un periodo desde los pedidos guardados: totales
// del periodo, el desglose día por día (todos los días del rango,
// también los de cero ventas), el desglose por sucursal (las tres) y
// la lista de pedidos en orden cronológico.
async function buildSalesReport(
  ctx: Ctx,
  period: ReportPeriod,
  anchor: string,
  lang: Lang = "fr",
  options: { excludeTest?: boolean } = {},
): Promise<SalesReport> {
  const range = reportPeriodRange(period, anchor, lang);
  const startUtc = torontoDayStartUtc(range.startDate);
  const endUtc = torontoDayStartUtc(addDaysToReportDate(range.endDate, 1));
  const db = ctx.db<typeof schema>();
  const fetched = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        gte(schema.orders.createdAt, startUtc),
        lt(schema.orders.createdAt, endUtc),
        // Cancelados: los reembolsados y los que nunca se cobraron
        // NO son venta y quedan fuera. Los de entrega exprés
        // cancelados conservan «pagado» (el dinero se quedó) y SÍ
        // cuentan, marcados como cancelados en la lista.
        ne(schema.orders.paymentStatus, "reembolsado"),
        or(
          isNull(schema.orders.cancelledAt),
          eq(schema.orders.paymentStatus, "pagado"),
        ),
      ),
    )
    .orderBy(asc(schema.orders.createdAt), asc(schema.orders.id));
  // Los «procesando» (pago en línea sin confirmar en la app) se
  // filtran aquí y no en SQL: normalmente son pagos abandonados a
  // mitad y NO son venta, pero si la cocina los completó (recogido
  // o entregado) la venta SÍ ocurrió y entran al reporte con su
  // estado a la vista. Antes, esos pedidos completados
  // desaparecían del reporte y de los totales por sucursal.
  const rows = fetched.filter(
    (row) =>
      (row.paymentStatus !== "procesando" ||
        row.pickedUpAt != null ||
        row.deliveredAt != null ||
        row.stage >= DELIVERY_FINAL_STAGE) &&
      // El relevé mensual (documento de la contadora) excluye los
      // pedidos de prueba, igual que el cierre mensual: antes el
      // relevé los incluía y los dos documentos no cuadraban
      // (auditoría 2026-12-04). El reporte operativo del Portal
      // los sigue mostrando como hasta hoy.
      (!options.excludeTest || row.isTest !== 1),
  );

  const totals = emptyReportTotals();
  let paidOnlineCount = 0;
  let paidOnlineTotal = 0;
  let payAtPickupCount = 0;
  let payAtPickupTotal = 0;
  let pickupCount = 0;
  let deliveryCount = 0;
  let salaCount = 0;

  const dates: string[] = [];
  const dayMap = new Map<string, ReportTotals>();
  for (
    let date = range.startDate;
    ;
    date = addDaysToReportDate(date, 1)
  ) {
    dates.push(date);
    dayMap.set(date, emptyReportTotals());
    if (date === range.endDate) break;
  }
  const branchMap = new Map<string, ReportTotals>();
  for (const branch of BRANCHES) branchMap.set(branch, emptyReportTotals());

  const reportOrders: SalesReport["orders"] = [];
  for (const row of rows) {
    accumulateReportTotals(totals, row);
    const dayTotals = dayMap.get(torontoDateString(row.createdAt));
    if (dayTotals) accumulateReportTotals(dayTotals, row);
    const branchTotals = branchMap.get(row.branch);
    if (branchTotals) accumulateReportTotals(branchTotals, row);
    if (row.paymentStatus === "pagado") {
      paidOnlineCount += 1;
      paidOnlineTotal += row.total;
    } else {
      payAtPickupCount += 1;
      payAtPickupTotal += row.total;
    }
    const fulfillment = row.fulfillment ?? FULFILLMENT_PICKUP;
    if (fulfillment === FULFILLMENT_DELIVERY) deliveryCount += 1;
    else if (fulfillment === FULFILLMENT_DINE_IN) salaCount += 1;
    else pickupCount += 1;
    reportOrders.push(toReportOrderRow(row));
  }

  return {
    period,
    startDate: range.startDate,
    endDate: range.endDate,
    label: range.label,
    totals,
    paidOnlineCount,
    paidOnlineTotal,
    payAtPickupCount,
    payAtPickupTotal,
    pickupCount,
    deliveryCount,
    salaCount,
    days: dates.map((date) => ({
      date,
      label: longDate(lang, date),
      ...(dayMap.get(date) ?? emptyReportTotals()),
    })),
    branches: BRANCHES.map((branch) => ({
      branch,
      ...(branchMap.get(branch) ?? emptyReportTotals()),
    })),
    orders: reportOrders,
  };
}

// ---------- Predicción de demanda para la cocina («Predicción de hoy») ----------
//
// Qué espera la cocina hoy, calculado solo con el historial propio
// del restaurante: los pedidos de las últimas 8 semanas (sin contar
// hoy, que aún va a medias, y sin los pagos en línea que nunca se
// confirmaron). Si el día de la semana de hoy junta al menos 4 días
// de muestra con pedidos, la predicción promedia esos días; si no,
// promedia todos los días con pedidos de la ventana. Sin aprendizaje
// automático ni números inventados: es el promedio simple por hora y
// por platillo, y la respuesta siempre dice con cuántos pedidos y
// días se calculó, para que se lea como la guía aproximada que es.

interface DemandForecast {
  basis: "weekday" | "all-days";
  sampleDays: number;
  sampleOrders: number;
  totalExpected: number;
  peakHour: number | null;
  hourly: { hour: number; expected: number }[];
  topDishes: { key: string; name: string; expectedQty: number }[];
}

const demandForecastSchema = z.object({
  basis: z.enum(["weekday", "all-days"]),
  sampleDays: z.number(),
  sampleOrders: z.number(),
  totalExpected: z.number(),
  peakHour: z.number().nullable(),
  hourly: z.array(z.object({ hour: z.number(), expected: z.number() })),
  topDishes: z.array(
    z.object({ key: z.string(), name: z.string(), expectedQty: z.number() }),
  ),
});

// Hora del día (0–23) de un instante en hora de Montréal.
function torontoHourOfDay(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PICKUP_TIMEZONE,
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Number(parts.find((part) => part.type === "hour")?.value ?? "0") % 24;
}

// Un decimal, sin prometer más precisión de la que el promedio tiene.
function roundForecast1(value: number): number {
  return Math.round(value * 10) / 10;
}

async function buildDemandForecast(
  ctx: Ctx,
  branch?: string,
): Promise<DemandForecast> {
  const now = new Date();
  const todayStr = torontoDateString(now);
  const todayWeekday = reportDateWeekday(todayStr);
  // Ventana: las 8 semanas completas antes de hoy (hoy no cuenta: su
  // día aún va a medias y bajaría todos los promedios).
  const windowStart = torontoDayStartUtc(addDaysToReportDate(todayStr, -56));
  const windowEnd = torontoDayStartUtc(todayStr);
  const db = ctx.db<typeof schema>();
  const base = and(
    gte(schema.orders.createdAt, windowStart),
    lt(schema.orders.createdAt, windowEnd),
    ne(schema.orders.paymentStatus, "procesando"),
    // Ningún pedido cancelado cuenta para predecir demanda: esa
    // comida no se preparó ni se va a preparar.
    isNull(schema.orders.cancelledAt),
  );
  const rows = await db
    .select()
    .from(schema.orders)
    .where(
      branch ? and(base, eq(schema.orders.branch, branch)) : base,
    )
    .orderBy(asc(schema.orders.createdAt), asc(schema.orders.id));

  // Días de muestra: las fechas de Montréal con al menos un pedido.
  // Con 4 o más del mismo día de la semana que hoy, la muestra es
  // solo de esos días; si no alcanza, la muestra es toda la ventana.
  const dateOf = (row: (typeof rows)[number]) =>
    torontoDateString(row.createdAt);
  const weekdayRows = rows.filter(
    (row) => reportDateWeekday(dateOf(row)) === todayWeekday,
  );
  const weekdayDays = new Set(weekdayRows.map(dateOf)).size;
  const useWeekday = weekdayDays >= 4;
  const sample = useWeekday ? weekdayRows : rows;
  const sampleDays = new Set(sample.map(dateOf)).size;

  // Horas a mostrar: las de apertura de hoy de la sucursal elegida
  // cuando su horario se conoce; si no, el horario de siempre
  // (11:00–22:00). Una sucursal cerrada hoy cae al rango por defecto:
  // la guía sigue sirviendo para preparar.
  let startHour = 11;
  let endHour = 22;
  if (branch) {
    const settings = await loadBranchSettings(ctx, branch);
    const today = settings.hours[todayWeekday];
    if (today && !today.closed) {
      if (today.allDay) {
        startHour = 0;
        endHour = 23;
      } else {
        const open = Math.floor(hhmmToMinutes(today.open) / 60);
        const close = Math.floor(hhmmToMinutes(today.close) / 60);
        if (Number.isFinite(open) && Number.isFinite(close) && close > open) {
          startHour = open;
          endHour = close;
        }
      }
    }
  }

  const perHour = new Array<number>(24).fill(0);
  for (const row of sample) {
    const hour = torontoHourOfDay(row.createdAt);
    perHour[hour] = (perHour[hour] ?? 0) + 1;
  }
  const hourly: DemandForecast["hourly"] = [];
  for (let hour = startHour; hour <= endHour; hour += 1) {
    hourly.push({
      hour,
      expected:
        sampleDays > 0
          ? roundForecast1((perHour[hour] ?? 0) / sampleDays)
          : 0,
    });
  }
  const totalExpected = roundForecast1(
    hourly.reduce((sum, entry) => sum + entry.expected, 0),
  );
  let peakHour: number | null = null;
  let peakValue = 0;
  for (const entry of hourly) {
    if (entry.expected > peakValue) {
      peakValue = entry.expected;
      peakHour = entry.hour;
    }
  }

  // Platillos a preparar: las líneas de la misma muestra, atribuidas
  // a su platillo por la etiqueta guardada (la misma atribución de
  // las sugerencias del carrito), promediadas por día de muestra.
  const topDishes: DemandForecast["topDishes"] = [];
  if (sampleDays > 0 && sample.length > 0) {
    const entries = (await loadMenuRows(ctx)).map((row) => rowToEntry(row));
    const nameByKey = new Map(entries.map((entry) => [entry.key, entry.name]));
    const totals = new Map<string, number>();
    for (const row of sample) {
      let lines: PricedLine[] = [];
      try {
        const parsed: unknown = JSON.parse(row.linesJson);
        if (Array.isArray(parsed)) lines = parsed as PricedLine[];
      } catch {
        continue;
      }
      for (const line of lines) {
        const key = itemKeyForOrderLabel(String(line.label ?? ""), entries);
        if (!key) continue;
        const n = Number(line.count);
        totals.set(
          key,
          (totals.get(key) ?? 0) + (Number.isFinite(n) && n > 0 ? n : 1),
        );
      }
    }
    const ranked = [...totals.entries()]
      .map(([key, total]) => ({
        key,
        name: nameByKey.get(key) ?? key,
        total,
        expectedQty: roundForecast1(total / sampleDays),
      }))
      .filter((dish) => dish.expectedQty > 0)
      .sort(
        (a, b) =>
          b.expectedQty - a.expectedQty ||
          b.total - a.total ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 5);
    for (const dish of ranked) {
      topDishes.push({
        key: dish.key,
        name: dish.name,
        expectedQty: dish.expectedQty,
      });
    }
  }

  return {
    basis: useWeekday ? "weekday" : "all-days",
    sampleDays,
    sampleOrders: sample.length,
    totalExpected,
    peakHour,
    hourly,
    topDishes,
  };
}

// Nombre del archivo PDF según el periodo: el día, el lunes de la
// semana o el mes (AAAA-MM).
function salesReportFileName(
  period: ReportPeriod,
  report: SalesReport,
): string {
  if (period === "dia") return "reporte-ventas-" + report.startDate + ".pdf";
  if (period === "semana") {
    return "reporte-ventas-semana-" + report.startDate + ".pdf";
  }
  return "reporte-ventas-" + report.startDate.slice(0, 7) + ".pdf";
}

// ---------- Relevé mensual por restaurante (migración 0045) ----------
//
// El dueño pidió el equivalente del relevé mensual de Uber Eats
// para SU app: un estado de cuenta por restaurante y mes, en
// francés (es para su contadora de Québec), con las ventas brutas,
// las ventas, TPS y TVQ POR SEPARADO, propinas, remises (cupones,
// bienvenida 30 %, Crédito Mariachi), reembolsos y el total neto,
// más la tabla día por día.
//
// Definiciones (las mismas del reporte de ventas, ni una nueva):
// - El conjunto de pedidos es EXACTAMENTE el de buildSalesReport
//   para el mes: completados cuentan (incluido el «procesando»
//   completado, el de «Pago en línea sin confirmar»), cancelados
//   reembolsados y nunca cobrados quedan fuera, y el exprés
//   cancelado pero cobrado SÍ cuenta (regla del dueño).
// - Ventes brutes = Σ total de esos pedidos (lo facturado al
//   cliente: productos tras remises + TPS + TVQ + propinas +
//   livraison facturée - Crédito Mariachi utilizado).
// - Ventes = Σ (subtotal - descuento): productos tras remises,
//   antes de impuestos y sin el crédito (que va en su línea).
// - Total net = ventes brutes - reembolsos de artículos -
//   reembolsos de diferencias. NADA más se deduce (formato v2,
//   corrección del dueño del 2026-12-02). Los reembolsos COMPLETOS
//   no se restan: sus pedidos nunca entraron a las ventas brutas
//   (están excluidos) y su línea es de rapprochement para la
//   contadora.
// - La comisión de Stripe NO aparece en el documento (formato
//   v2): ni línea, ni deducción, ni nota. (La columna
//   orders.stripe_fee_cents y el handler stripeGetChargeFee
//   quedan en el código, sin uso por el relevé.)
// - La entrega Exprés la paga el CLIENTE y Uber Direct le expide
//   su propia factura al restaurante: su costo NO es un gasto del
//   relevé ni se deduce. Lo cobrado a los clientes por entrega
//   Exprés ya vive dentro de «Livraison facturée aux clients» y,
//   además, se muestra como línea INFORMATIVA de traspaso
//   (livraisonExpresFacturee: Σ delivery_fee de los pedidos exprés
//   contados, la tarifa del socio sin impuestos que el cliente
//   pagó) para que la contadora lo cruce con la factura de Uber
//   Direct. La entrega básica es propia: su tarifa también es
//   ingreso dentro de la misma línea de livraison facturée.

// Versión vigente del FORMATO del relevé (migración 0046): cada
// relevé emitido guarda la suya y el barrido REEMITE los de una
// versión anterior (reemplaza cifras y PDF y reenvía el correo).
// v1 = el formato original (con comisión de Stripe y costo Exprés
// deducidos); v2 = la corrección del dueño del 2026-12-02.
const STATEMENT_FORMAT_VERSION = 2;

const STATEMENT_CONSOLIDATED_BRANCH = "Consolidado";

const monthlyStatementFiguresSchema = z.object({
  orderCount: z.number(),
  ventesBrutes: z.number(),
  ventes: z.number(),
  tps: z.number(),
  tvq: z.number(),
  pourboires: z.number(),
  livraisonFacturee: z.number(),
  remisesCoupons: z.number(),
  remisesBienvenue: z.number(),
  remisesAutres: z.number(),
  creditUtilise: z.number(),
  creditGagne: z.number(),
  remboursementsArticles: z.number(),
  remboursementsDifferences: z.number(),
  remboursementsComplets: z.number(),
  remboursementsCompletsCount: z.number(),
  differencesAbsorbees: z.number(),
  livraisonExpresFacturee: z.number(),
  livraisonExpresCommandes: z.number(),
  formatVersion: z.number(),
  totalNet: z.number(),
  days: z.array(
    z.object({
      date: z.string(),
      commandes: z.number(),
      brutes: z.number(),
      net: z.number(),
    }),
  ),
});

type MonthlyStatementFigures = z.infer<
  typeof monthlyStatementFiguresSchema
>;

type MonthlyStatementRow = typeof schema.monthlyStatements.$inferSelect;

function emptyStatementFigures(): MonthlyStatementFigures {
  return {
    orderCount: 0,
    ventesBrutes: 0,
    ventes: 0,
    tps: 0,
    tvq: 0,
    pourboires: 0,
    livraisonFacturee: 0,
    remisesCoupons: 0,
    remisesBienvenue: 0,
    remisesAutres: 0,
    creditUtilise: 0,
    creditGagne: 0,
    remboursementsArticles: 0,
    remboursementsDifferences: 0,
    remboursementsComplets: 0,
    remboursementsCompletsCount: 0,
    differencesAbsorbees: 0,
    livraisonExpresFacturee: 0,
    livraisonExpresCommandes: 0,
    formatVersion: STATEMENT_FORMAT_VERSION,
    totalNet: 0,
    days: [],
  };
}

// Código corto y estable de cada documento para el número de
// relevé y el nombre del archivo: STM / FRO / BEL / CONSO.
function statementBranchCode(branch: string): string {
  if (branch === STATEMENT_CONSOLIDATED_BRANCH) return "CONSO";
  if (branch.includes("Michel")) return "STM";
  if (branch.includes("Frontenac")) return "FRO";
  if (branch.includes("Bélanger") || branch.includes("Belanger")) {
    return "BEL";
  }
  const initials = branch
    .replace(/[^A-Za-zÀ-ÿ ]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0] ?? "")
    .join("")
    .slice(0, 4)
    .toUpperCase();
  return initials || "SUC";
}

function statementNumberFor(
  year: number,
  month: number,
  branch: string,
): string {
  return (
    "RLV-" +
    year +
    "-" +
    String(month).padStart(2, "0") +
    "-" +
    statementBranchCode(branch)
  );
}

// Nombre corto de la sucursal para el encabezado («St Michel»),
// la misma regla del PDF del reporte de ventas.
function statementShortBranchName(branch: string): string {
  return branch.replace(/^\d+\s+(boulevard|rue|avenue|chemin)\s+/i, "");
}

// Arma las cifras del relevé de un mes y una sucursal (o el
// consolidado) desde el reporte de ventas del mes: el conjunto de
// pedidos ES el del reporte (se filtra por sucursal sobre sus
// filas) y los datos que el reporte no expone (cupón, modo de
// entrega) se leen de los mismos pedidos por id.
async function buildMonthlyStatementFigures(
  ctx: Ctx,
  year: number,
  month: number,
  branch: string,
): Promise<MonthlyStatementFigures> {
  const anchor = reportDateString(year, month, 1);
  const report = await buildSalesReport(ctx, "mes", anchor, "fr", {
    excludeTest: true,
  });
  const orders =
    branch === STATEMENT_CONSOLIDATED_BRANCH
      ? report.orders
      : report.orders.filter((order) => order.branch === branch);
  const db = ctx.db<typeof schema>();

  interface StatementOrderExtra {
    couponCode: string | null;
    deliveryMode: string;
  }
  const extras = new Map<number, StatementOrderExtra>();
  if (orders.length > 0) {
    const rows = await db
      .select({
        id: schema.orders.id,
        couponCode: schema.orders.couponCode,
        deliveryMode: schema.orders.deliveryMode,
      })
      .from(schema.orders)
      .where(
        inArray(
          schema.orders.id,
          orders.map((order) => order.id),
        ),
      );
    for (const row of rows) extras.set(row.id, row);
  }

  // Reembolsos completos del mes: pedidos cancelados cuyo cobro se
  // devolvió entero (payment_status «reembolsado»). Están FUERA de
  // las ventas por definición del reporte; aquí solo se suman como
  // línea de rapprochement, con su conteo.
  const startUtc = torontoDayStartUtc(report.startDate);
  const endUtc = torontoDayStartUtc(addDaysToReportDate(report.endDate, 1));
  const refundConditions = [
    gte(schema.orders.createdAt, startUtc),
    lt(schema.orders.createdAt, endUtc),
    eq(schema.orders.paymentStatus, "reembolsado"),
    isNotNull(schema.orders.cancelledAt),
  ];
  if (branch !== STATEMENT_CONSOLIDATED_BRANCH) {
    refundConditions.push(eq(schema.orders.branch, branch));
  }
  const refundRows = await db
    .select({ total: schema.orders.total })
    .from(schema.orders)
    .where(and(...refundConditions));

  const figures = emptyStatementFigures();
  figures.remboursementsComplets = refundRows.reduce(
    (sum, row) => sum + row.total,
    0,
  );
  figures.remboursementsCompletsCount = refundRows.length;

  const dayMap = new Map<
    string,
    { commandes: number; brutes: number; net: number }
  >();
  for (const day of report.days) {
    dayMap.set(day.date, { commandes: 0, brutes: 0, net: 0 });
  }

  for (const order of orders) {
    const extra = extras.get(order.id);
    figures.orderCount += 1;
    figures.ventesBrutes += order.total;
    figures.ventes += order.subtotal - order.discount;
    figures.tps += order.tps;
    figures.tvq += order.tvq;
    figures.pourboires += order.tip;
    figures.livraisonFacturee += order.deliveryFee;
    if (extra?.couponCode) {
      figures.remisesCoupons += order.discount;
    } else if (order.discountSource === "welcome") {
      figures.remisesBienvenue += order.discount;
    } else {
      figures.remisesAutres += order.discount;
    }
    figures.creditUtilise += order.creditUsed;
    figures.creditGagne += order.creditEarned;
    figures.remboursementsArticles += order.itemRefunds;
    figures.remboursementsDifferences += order.swapDiffRefunds;
    figures.differencesAbsorbees += order.swapAbsorbed;
    // Traspaso Exprés (informatif, jamais déduit) : ce que les
    // clients ont payé de livraison Exprés — la tarifa del socio
    // sin impuestos, que ya vive dentro de livraisonFacturee — para
    // cruzarlo con la factura que Uber Direct le expide a la casa.
    if (extra?.deliveryMode === "expres") {
      figures.livraisonExpresFacturee += order.deliveryFee;
      figures.livraisonExpresCommandes += 1;
    }
    const day = dayMap.get(order.date);
    if (day) {
      day.commandes += 1;
      day.brutes += order.total;
      day.net +=
        order.total - order.itemRefunds - order.swapDiffRefunds;
    }
  }

  figures.totalNet =
    figures.ventesBrutes -
    figures.remboursementsArticles -
    figures.remboursementsDifferences;
  figures.days = report.days.map((day) => ({
    date: day.date,
    ...(dayMap.get(day.date) ?? { commandes: 0, brutes: 0, net: 0 }),
  }));
  return figures;
}

// Las notas de definición del documento, en francés (el relevé es
// para la contadora): qué cuenta, qué no, y el aviso del traspaso
// Exprés que se cruza con la factura de Uber Direct.
function monthlyStatementNotes(figures: MonthlyStatementFigures): string[] {
  const notes = [
    "Définitions : les ventes brutes sont le total facturé aux clients pour les commandes comptées du mois (produits après remises, plus TPS, TVQ, pourboires et livraison facturée, moins le Crédit Mariachi utilisé). Le total net = ventes brutes - remboursements d'articles - remboursements de différences.",
    "Sont comptées les commandes du mois selon les mêmes règles que le rapport de ventes : les commandes terminées comptent même si la confirmation du paiement en ligne n'est jamais arrivée dans l'application ; les commandes annulées et remboursées sont exclues des ventes et leurs remboursements complets figurent ci-dessus à titre de rapprochement ; une commande Exprés annulée mais facturée compte comme vente, selon la politique de la maison.",
    "Le total net peut changer légèrement en raison d'événements survenant après la date de génération de ce relevé, comme des remboursements ou des litiges.",
  ];
  if (figures.livraisonExpresFacturee > 0) {
    notes.push(
      "Livraison Exprés : les clients ont payé " +
        (figures.livraisonExpresFacturee / 100).toFixed(2).replace(".", ",") +
        " $ de livraison Exprés ce mois-ci (" +
        figures.livraisonExpresCommandes +
        " commandes). Ce montant, déjà inclus dans la livraison facturée aux clients, est refacturé par Uber Direct, qui émet sa propre facture au restaurant (facture distincte) ; il n'est pas déduit du total net.",
    );
  }
  return notes;
}

// Dibuja el PDF del relevé con las cifras ya armadas y devuelve el
// base64. Lo usan la descarga en vivo del Portal y la generación
// automática (que guarda exactamente estos bytes como emitido).
async function renderMonthlyStatementPdfBase64(
  ctx: Ctx,
  year: number,
  month: number,
  branch: string,
  figures: MonthlyStatementFigures,
): Promise<string> {
  const monthFr = MONTH_NAMES_I18N.fr[month - 1] ?? "";
  const endDate = reportDateString(
    year,
    month,
    new Date(Date.UTC(year, month, 0)).getUTCDate(),
  );
  const endParts = parseReportDate(endDate);
  const periodLabel =
    "Du 1er au " +
    (endParts?.d ?? 31) +
    " " +
    monthFr +
    " " +
    year +
    " · Heure de Montréal";
  const now = new Date();
  const generatedLabel =
    longDate("fr", torontoDateString(now)) +
    " à " +
    torontoTimeString(now);
  const isConsolidated = branch === STATEMENT_CONSOLIDATED_BRANCH;
  const pdf = await ctx.executePrivileged(
    privileged.renderMonthlyStatementPdf,
    {
      restaurantName: "Pozoleria El Mariachi",
      branchTitle: isConsolidated
        ? "Pozoleria El Mariachi — Toutes les succursales"
        : "Pozoleria El Mariachi — " + statementShortBranchName(branch),
      branchAddressLine: isConsolidated
        ? "8390 boulevard St Michel · 2021 rue Frontenac · 4565 rue Bélanger, Montréal, Québec"
        : branch + ", Montréal, Québec, Canada",
      statementNumber: statementNumberFor(year, month, branch),
      periodLabel,
      generatedLabel,
      figures: {
        orderCount: figures.orderCount,
        ventesBrutes: figures.ventesBrutes,
        ventes: figures.ventes,
        tps: figures.tps,
        tvq: figures.tvq,
        pourboires: figures.pourboires,
        livraisonFacturee: figures.livraisonFacturee,
        remisesCoupons: figures.remisesCoupons,
        remisesBienvenue: figures.remisesBienvenue,
        remisesAutres: figures.remisesAutres,
        creditUtilise: figures.creditUtilise,
        creditGagne: figures.creditGagne,
        remboursementsArticles: figures.remboursementsArticles,
        remboursementsDifferences: figures.remboursementsDifferences,
        remboursementsComplets: figures.remboursementsComplets,
        remboursementsCompletsCount: figures.remboursementsCompletsCount,
        differencesAbsorbees: figures.differencesAbsorbees,
        livraisonExpresFacturee: figures.livraisonExpresFacturee,
        livraisonExpresCommandes: figures.livraisonExpresCommandes,
        totalNet: figures.totalNet,
      },
      days: figures.days.map((day) => ({
        date: day.date,
        label: longDate("fr", day.date),
        commandes: day.commandes,
        brutes: day.brutes,
        net: day.net,
      })),
      notes: monthlyStatementNotes(figures),
    },
  );
  return pdf.base64;
}

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

// La fila de ajustes del relevé (nace con el correo del restaurante
// la primera vez que se lee).
async function loadStatementSettings(
  ctx: Ctx,
): Promise<typeof schema.statementSettings.$inferSelect> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.statementSettings)
    .limit(1);
  if (rows[0]) return rows[0];
  const inserted = await db
    .insert(schema.statementSettings)
    .values({ recipients: "pozoleriaelmariachi@gmail.com" })
    .returning();
  return inserted[0]!;
}

async function loadStatementRecipients(ctx: Ctx): Promise<string[]> {
  const settings = await loadStatementSettings(ctx);
  return settings.recipients
    .split(/[,;\n]/)
    .map((email) => email.trim())
    .filter((email) => email.length > 0);
}

// Genera y GUARDA el relevé emitido de un mes y una sucursal: la
// foto de las cifras y el PDF quedan tal como se emitieron, aunque
// después se editen pedidos. Si ya existe CON LA VERSIÓN VIGENTE
// del formato, lo devuelve sin tocarlo (idempotente: la generación
// automática nunca duplica). Si existe con una versión ANTERIOR
// del formato (p. ej. los de noviembre 2026, emitidos en v1 antes
// de la corrección del dueño), lo REEMITE: recalcula las cifras,
// redibuja el PDF (mismo almacén y misma clave), actualiza la fila
// con la versión vigente y lo deja «pending» de correo para que la
// corrida lo reenvíe junto con los nuevos.
async function generateMonthlyStatement(
  ctx: Ctx,
  year: number,
  month: number,
  branch: string,
): Promise<{ row: MonthlyStatementRow; created: boolean; reissued: boolean }> {
  const db = ctx.db<typeof schema>();
  const existing = await db
    .select()
    .from(schema.monthlyStatements)
    .where(
      and(
        eq(schema.monthlyStatements.year, year),
        eq(schema.monthlyStatements.month, month),
        eq(schema.monthlyStatements.branch, branch),
      ),
    )
    .limit(1);
  const prior = existing[0];
  if (prior && prior.formatVersion >= STATEMENT_FORMAT_VERSION) {
    return { row: prior, created: false, reissued: false };
  }

  const figures = await buildMonthlyStatementFigures(
    ctx,
    year,
    month,
    branch,
  );
  const base64 = await renderMonthlyStatementPdfBase64(
    ctx,
    year,
    month,
    branch,
    figures,
  );
  const bytes = base64ToBytes(base64);
  if (!bytes || bytes.length === 0) {
    throw new Error("No se pudo generar el PDF del relevé mensual.");
  }
  const statementNumber = statementNumberFor(year, month, branch);
  const blobKey =
    "releves/" +
    year +
    "-" +
    String(month).padStart(2, "0") +
    "/" +
    statementNumber +
    ".pdf";
  await ctx.blobs.put(blobKey, bytes, {
    contentType: "application/pdf",
  });
  const periodStart = reportDateString(year, month, 1);
  const periodEnd = reportDateString(
    year,
    month,
    new Date(Date.UTC(year, month, 0)).getUTCDate(),
  );
  if (prior) {
    // Reemisión por cambio de formato: se reemplaza la foto y el
    // PDF del relevé guardado; el correo se reenvía en esta corrida.
    const updated = await db
      .update(schema.monthlyStatements)
      .set({
        figuresJson: JSON.stringify(figures),
        pdfBlobKey: blobKey,
        formatVersion: STATEMENT_FORMAT_VERSION,
        emailStatus: "pending",
        emailDetail: "",
        generatedAt: new Date(),
      })
      .where(eq(schema.monthlyStatements.id, prior.id))
      .returning();
    return { row: updated[0]!, created: false, reissued: true };
  }
  try {
    const inserted = await db
      .insert(schema.monthlyStatements)
      .values({
        year,
        month,
        branch,
        statementNumber,
        periodStart,
        periodEnd,
        figuresJson: JSON.stringify(figures),
        pdfBlobKey: blobKey,
        formatVersion: STATEMENT_FORMAT_VERSION,
        emailStatus: "pending",
        emailDetail: "",
      })
      .returning();
    return { row: inserted[0]!, created: true, reissued: false };
  } catch {
    // Otro proceso emitió el mismo relevé al mismo tiempo: manda
    // el que quedó guardado.
    const again = await db
      .select()
      .from(schema.monthlyStatements)
      .where(
        and(
          eq(schema.monthlyStatements.year, year),
          eq(schema.monthlyStatements.month, month),
          eq(schema.monthlyStatements.branch, branch),
        ),
      )
      .limit(1);
    if (again[0]) return { row: again[0], created: false, reissued: false };
    throw new Error("No se pudo guardar el relevé mensual.");
  }
}

// Manda por correo (Brevo) los relevés recién emitidos de un mes,
// en UN solo correo con todos los PDF adjuntos, a los destinatarios
// de los ajustes. El estado queda anotado en cada relevé. Un fallo
// de correo nunca bloquea la generación: los relevés viven en el
// Portal y el estado dice qué pasó.
async function emailMonthlyStatements(
  ctx: Ctx,
  year: number,
  month: number,
  rows: MonthlyStatementRow[],
): Promise<void> {
  if (rows.length === 0) return;
  const db = ctx.db<typeof schema>();
  const mark = async (status: string, detail: string) => {
    for (const row of rows) {
      await db
        .update(schema.monthlyStatements)
        .set({ emailStatus: status, emailDetail: detail })
        .where(eq(schema.monthlyStatements.id, row.id));
    }
  };
  const config = brevoConfigFromEnv();
  if (!config) {
    await mark("skipped", "Brevo no está configurado en el servidor.");
    return;
  }
  const recipients = await loadStatementRecipients(ctx);
  if (recipients.length === 0) {
    await mark("skipped", "No hay destinatarios configurados.");
    return;
  }
  const attachments: { name: string; contentBase64: string }[] = [];
  for (const row of rows) {
    const stored = await ctx.blobs.read(row.pdfBlobKey);
    if (stored) {
      attachments.push({
        name: row.statementNumber + ".pdf",
        contentBase64: Buffer.from(stored.bytes).toString("base64"),
      });
    }
  }
  if (attachments.length === 0) {
    await mark("failed", "Los PDF no se encontraron en el almacén.");
    return;
  }
  const monthFr = MONTH_NAMES_I18N.fr[month - 1] ?? "";
  const ok = await sendBrevoEmailWithAttachments({
    config,
    to: recipients,
    subject:
      "Relevés mensuels — " +
      monthFr +
      " " +
      year +
      " · Pozoleria El Mariachi",
    textContent:
      "Bonjour,\n\n" +
      "Voici les relevés mensuels de " +
      monthFr +
      " " +
      year +
      " de Pozoleria El Mariachi : un relevé par restaurant (St Michel, Frontenac, Bélanger) et le consolidé, en pièces jointes. " +
      "Ils sont aussi disponibles dans le Portal → Reportes → Relevé mensual.\n\n" +
      "— El Mariachi Pedidos\n\n" +
      "Hola: adjuntos van los relevés mensuales de " +
      monthFr +
      " " +
      year +
      " (uno por restaurante y el consolidado), listos para la contadora.",
    attachments,
  });
  await mark(
    ok ? "sent" : "failed",
    ok
      ? recipients.join(", ")
      : "Brevo rechazó el envío; los relevés están en el Portal.",
  );
}

// Emite los cuatro documentos de un mes (las tres sucursales y el
// consolidado) y manda el correo con los recién creados Y con los
// reemitidos por cambio de formato en esta corrida. Devuelve los
// números de los relevés creados o reemitidos en esta corrida.
async function generateStatementsForMonth(
  ctx: Ctx,
  year: number,
  month: number,
): Promise<string[]> {
  const fresh: MonthlyStatementRow[] = [];
  for (const branch of [
    ...BRANCHES,
    STATEMENT_CONSOLIDATED_BRANCH,
  ]) {
    const result = await generateMonthlyStatement(ctx, year, month, branch);
    if (result.created || result.reissued) fresh.push(result.row);
  }
  if (fresh.length > 0) {
    await emailMonthlyStatements(ctx, year, month, fresh);
  }
  return fresh.map((row) => row.statementNumber);
}

// Barrido automático de relevés: emite los de TODOS los meses ya
// terminados que tengan pedidos y aún no tengan relevé, y REEMITE
// los emitidos con una versión anterior del formato (los de
// noviembre 2026 salieron en v1 y se reemplazan solos por la v2 en
// la primera pasada tras el despliegue). Corre al arrancar (con
// retraso) y cada hora desde server.ts: el día 1 el mes anterior
// aparece solo, y la primera vez rellena los meses pasados con
// pedidos (hoy, solo noviembre 2026, del 28 al 30: la muestra de
// formato para la contadora). Nunca lanza: un fallo se anota en
// el registro y se reintenta en la siguiente pasada.
// Devuelve los números de relevé creados o reemitidos en esta pasada.
export async function runMonthlyStatementsAutomation(
  ctx: Ctx,
): Promise<string[]> {
  const createdNumbers: string[] = [];
  try {
    const db = ctx.db<typeof schema>();
    const first = await db
      .select({ createdAt: schema.orders.createdAt })
      .from(schema.orders)
      .orderBy(asc(schema.orders.createdAt))
      .limit(1);
    if (!first[0]) return createdNumbers;
    const nowParts = parseReportDate(torontoDateString(new Date()));
    if (!nowParts) return createdNumbers;
    const firstParts = parseReportDate(
      torontoDateString(first[0].createdAt),
    );
    if (!firstParts) return createdNumbers;
    let y = firstParts.y;
    let m = firstParts.m;
    // Solo meses ya terminados: el mes en curso aún va a medias.
    while (y < nowParts.y || (y === nowParts.y && m < nowParts.m)) {
      const startUtc = torontoDayStartUtc(reportDateString(y, m, 1));
      const nextY = m === 12 ? y + 1 : y;
      const nextM = m === 12 ? 1 : m + 1;
      const endUtc = torontoDayStartUtc(
        reportDateString(nextY, nextM, 1),
      );
      const found = await db
        .select({ id: schema.orders.id })
        .from(schema.orders)
        .where(
          and(
            gte(schema.orders.createdAt, startUtc),
            lt(schema.orders.createdAt, endUtc),
          ),
        )
        .limit(1);
      if (found[0]) {
        const numbers = await generateStatementsForMonth(ctx, y, m);
        createdNumbers.push(...numbers);
      }
      y = nextY;
      m = nextM;
    }
  } catch (error) {
    console.error(
      "[releve] La generación automática de relevés falló:",
      error,
    );
  }
  return createdNumbers;
}

// ---------- Cierre mensual (migración 0048) ----------
//
// El cierre mensual de la contadora, construido SOBRE el relevé
// (0045/0046): el relevé sigue como está y el cierre lo extiende
// para responder, por razón social y sucursal, las cinco
// preguntas de la contadora: (1) cuánto se vendió de comida y
// cuánto se facturó por envío; (2) cuánto se cobró de verdad y
// cuánto se devolvió; (3) cuánto costó entregar con Uber Direct
// y con repartidores propios; (4) cuánto llegó al banco y cuánto
// sigue pendiente; (5) qué pedidos, pagos o gastos necesitan
// revisión.
//
// Reglas de fondo (spec del dueño, 2026-12-02):
// - El cierre se genera desde TODOS los registros del período en
//   la base, no desde la ventana de pedidos recientes de ninguna
//   pantalla. Cada pedido conserva su código y su número, y la
//   sucursal que lo atendió; la razón social NO la guarda el
//   pedido: se le asigna la de la configuración vigente al
//   cerrar, y el cierre guarda la foto de esa configuración.
// - Estado del pedido, del pago y de la entrega van SIEMPRE por
//   separado. Un pedido completado con pago sin verificar sale
//   como «paiement en attente de confirmation» (el mismo
//   conjunto «procesando completado» del reporte de ventas).
// - Los pedidos marcados como prueba (orders.is_test) se
//   EXCLUYEN de las ventas y se cuentan en «À réviser»; nunca
//   se borran. Los datos dudosos se marcan, no se corrigen por
//   suposición.
// - El gran total se llama «Total facturé aux clients» (comida
//   + envío + impuestos + propinas, tal como se facturó). El
//   rótulo ambiguo TOTAL NET no existe en este documento.
// - Criterio de reconocimiento de las ventas: la fecha del
//   pedido (constante con nombre, a validar por la contadora).
//   Los MOVIMIENTOS (reembolsos emitidos, transferencias,
//   depósitos confirmados) se reconocen en el mes en que
//   ocurren, vinculados al pedido original sin repetir la venta.

const CLOSING_CRITERION = "date_commande";
const CLOSING_CRITERION_LABEL_FR =
  "Critère : date de la commande (à valider par la comptable)";
const CLOSING_CONSOLIDATED_BRANCH = STATEMENT_CONSOLIDATED_BRANCH;

type CompanyRow = typeof schema.companies.$inferSelect;
type UberInvoiceRow = typeof schema.uberInvoices.$inferSelect;
type UberChargeRow = typeof schema.uberInvoiceCharges.$inferSelect;

interface ClosingCompanySnapshot {
  companyId: number;
  legalName: string;
  neq: string;
  tpsNumber: string;
  tvqNumber: string;
  address: string;
  branches: string[];
  scopeBranches: string[];
  // Hoy siempre true: los pedidos no guardan la empresa y el
  // cierre la asigna desde la configuración vigente, dejándolo
  // dicho en el documento.
  assignedByConfig: boolean;
}

const closingReviewItemSchema = z.object({
  kind: z.string(),
  ref: z.string(),
  orderId: z.number().nullable(),
  detail: z.string(),
  needed: z.string(),
  amountCents: z.number().nullable(),
});
type ClosingReviewItem = z.infer<typeof closingReviewItemSchema>;

const closingFiguresSchema = z.object({
  orderCount: z.number(),
  totalFacture: z.number(),
  nourriture: z.object({
    avantRemises: z.number(),
    remises: z.number(),
    remisesCoupons: z.number(),
    remisesBienvenue: z.number(),
    remisesAutres: z.number(),
    remboursementsProduits: z.number(),
    remboursementsProduitsHorsTaxes: z.number(),
    nettesAvantTaxes: z.number(),
  }),
  livraison: z.object({
    facturee: z.number(),
    fraisService: z.number(),
  }),
  taxes: z.object({
    tpsFacturee: z.number(),
    tpsRetournee: z.number(),
    tpsNette: z.number(),
    tvqFacturee: z.number(),
    tvqRetournee: z.number(),
    tvqNette: z.number(),
  }),
  pourboires: z.number(),
  creditUtilise: z.number(),
  credits: z.object({
    soldeInitial: z.number(),
    accordes: z.number(),
    utilises: z.number(),
    renverses: z.number(),
    ajustementsManuels: z.number(),
    soldeFinal: z.number(),
  }),
  encaissements: z.object({
    carteEnLigne: z.number(),
    carteEnLigneCommandes: z.number(),
    cueilletteEncaisse: z.number(),
    cueilletteAEncaisser: z.number(),
    cueilletteCommandes: z.number(),
    enAttenteConfirmation: z.number(),
    enAttenteCommandes: z.number(),
    creditMariachi: z.number(),
    remboursementsEmis: z.number(),
    remboursementsArticles: z.number(),
    remboursementsDifferences: z.number(),
    remboursementsComplets: z.number(),
    encaissementNet: z.number(),
  }),
  fraisLivraison: z.object({
    uber: z.object({
      livraisons: z.number(),
      facturee: z.number(),
      coutConfirme: z.number(),
      factureeAvecCout: z.number(),
      difference: z.number(),
      coutsEnAttente: z.number(),
      annulations: z.number(),
      fraisAnnulation: z.number(),
    }),
    propre: z.object({
      livraisons: z.number(),
      facturee: z.number(),
      coutConfirme: z.number(),
      difference: z.number(),
      paieEnregistree: z.boolean(),
    }),
  }),
  stripeBanque: z.object({
    disponible: z.boolean(),
    commissionsVerifiees: z.number(),
    commissionsEnAttente: z.number(),
    commissionsEnAttenteCommandes: z.number(),
    ajustements: z.number(),
    transfertsEnvoyes: z.number(),
    depotsConfirmes: z.number(),
    soldeEnAttente: z.number(),
    transfertsNonConfirmes: z.number(),
    encaisseNonTransfere: z.number(),
  }),
  pendings: z.object({
    paiementsNonConfirmes: z.number(),
    commissionsManquantes: z.number(),
    coutsManquants: z.number(),
    facturesAReviser: z.number(),
    chargesNonLiees: z.number(),
    transfertsNonConfirmes: z.number(),
    testsExclus: z.number(),
    configIncomplete: z.boolean(),
    paieManquante: z.boolean(),
  }),
  provisoire: z.boolean(),
  days: z.array(
    z.object({
      date: z.string(),
      commandes: z.number(),
      facture: z.number(),
      remboursements: z.number(),
      net: z.number(),
    }),
  ),
});
type ClosingFigures = z.infer<typeof closingFiguresSchema>;

// La empresa por defecto: nace la primera vez que se lee la
// configuración, con las tres sucursales de siempre y los
// números de impuestos VACÍOS (el dueño los escribe en el
// Portal; la app nunca inventa un NEQ ni un número de TPS/TVQ).
async function ensureClosingCompanies(
  ctx: Ctx,
): Promise<{ companies: CompanyRow[]; branchesByCompany: Map<number, string[]> }> {
  const db = ctx.db<typeof schema>();
  let companies = await db.select().from(schema.companies);
  if (companies.length === 0) {
    const inserted = await db
      .insert(schema.companies)
      .values({ legalName: "Pozoleria El Mariachi" })
      .returning();
    const company = inserted[0]!;
    for (const branch of BRANCHES) {
      await db
        .insert(schema.companyBranches)
        .values({ companyId: company.id, branch });
    }
    companies = [company];
  }
  const links = await db.select().from(schema.companyBranches);
  const branchesByCompany = new Map<number, string[]>();
  for (const company of companies) branchesByCompany.set(company.id, []);
  for (const link of links) {
    const list = branchesByCompany.get(link.companyId);
    if (list) list.push(link.branch);
  }
  // Orden estable: el de BRANCHES primero, luego las futuras.
  for (const [id, list] of branchesByCompany) {
    branchesByCompany.set(
      id,
      [...list].sort((a, b) => {
        const ia = (BRANCHES as readonly string[]).indexOf(a);
        const ib = (BRANCHES as readonly string[]).indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
      }),
    );
  }
  return { companies, branchesByCompany };
}

// Clase de un pedido para el cierre, con EXACTAMENTE el mismo
// criterio de venta del reporte de ventas (y del relevé): el
// cancelado reembolsado no es venta (es un reembolso completo);
// el cancelado sin cobrar y el pago en línea abandonado quedan
// fuera; el exprés cancelado pero cobrado SÍ es venta; el
// «procesando» completado es venta con pago por confirmar.
function closingOrderClass(
  row: OrderRow,
): "vente" | "remboursement_complet" | "exclue" {
  if (row.paymentStatus === "reembolsado") {
    return "remboursement_complet";
  }
  if (row.cancelledAt != null && row.paymentStatus !== "pagado") {
    return "exclue";
  }
  if (
    row.paymentStatus === "procesando" &&
    row.pickedUpAt == null &&
    row.deliveredAt == null &&
    row.stage < DELIVERY_FINAL_STAGE
  ) {
    return "exclue";
  }
  return "vente";
}

// Parte de impuestos de un reembolso de productos, al prorata
// de los impuestos facturados en el propio pedido (el mismo
// prorata con el que la app construyó el reembolso): sirve para
// las líneas «taxes retournées» y para las ventas netas antes
// de impuestos, sin descontar dos veces.
function refundTaxShare(
  row: OrderRow,
  refundCents: number,
): { total: number; tps: number; tvq: number } {
  const taxes = (row.tps ?? 0) + (row.tvq ?? 0);
  const denom = row.total - (row.tip ?? 0);
  if (refundCents <= 0 || taxes <= 0 || denom <= 0) {
    return { total: 0, tps: 0, tvq: 0 };
  }
  const total = Math.round((refundCents * taxes) / denom);
  const tps =
    taxes > 0 ? Math.round((total * (row.tps ?? 0)) / taxes) : 0;
  return { total, tps, tvq: total - tps };
}

// Huella corta y estable (FNV-1a) para la idempotencia de la
// importación de cargos de Uber y de los ajustes de Stripe.
function closingFingerprint(parts: (string | number)[]): string {
  const text = parts.join("|");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function closingNumberFor(
  year: number,
  month: number,
  branch: string,
): string {
  return (
    "CLM-" +
    year +
    "-" +
    String(month).padStart(2, "0") +
    "-" +
    statementBranchCode(branch)
  );
}

function normalizeLegalName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

interface ClosingData {
  figures: ClosingFigures;
  reviewItems: ClosingReviewItem[];
  snapshot: ClosingCompanySnapshot;
  sheets: {
    resume: (string | number | null)[][];
    commandes: (string | number | null)[][];
    livraisons: (string | number | null)[][];
    remboursements: (string | number | null)[][];
    encaissements: (string | number | null)[][];
    credits: (string | number | null)[][];
    aReviser: (string | number | null)[][];
  };
  periodStart: string;
  periodEnd: string;
}

const dollars = (cents: number): number => Math.round(cents) / 100;

// Arma el cierre completo de un mes para una empresa y un
// alcance (una sucursal o el consolidado de la empresa) SOLO
// leyendo la base: todos los pedidos del período en las
// sucursales del alcance, los cargos de Uber vinculados, la
// nómina de reparto propio, el libro de movimientos de Stripe
// y los movimientos de Crédito Mariachi. La sincronización con
// Stripe (comisiones y transferencias) corre ANTES, en las
// acciones que generan o descargan, y deja su rastro en la
// base; esta función nunca llama a Stripe.
async function buildClosingData(
  ctx: Ctx,
  args: {
    year: number;
    month: number;
    company: CompanyRow;
    companyBranches: string[];
    branch: string; // sucursal o «Consolidado»
    stripeAvailable: boolean;
  },
): Promise<ClosingData> {
  const { year, month, company } = args;
  const scopeBranches =
    args.branch === CLOSING_CONSOLIDATED_BRANCH
      ? args.companyBranches
      : [args.branch];
  const snapshot: ClosingCompanySnapshot = {
    companyId: company.id,
    legalName: company.legalName,
    neq: company.neq,
    tpsNumber: company.tpsNumber,
    tvqNumber: company.tvqNumber,
    address: company.address,
    branches: args.companyBranches,
    scopeBranches,
    assignedByConfig: true,
  };
  const periodStart = reportDateString(year, month, 1);
  const periodEnd = reportDateString(
    year,
    month,
    new Date(Date.UTC(year, month, 0)).getUTCDate(),
  );
  const startUtc = torontoDayStartUtc(periodStart);
  const nextY = month === 12 ? year + 1 : year;
  const nextM = month === 12 ? 1 : month + 1;
  const endUtc = torontoDayStartUtc(reportDateString(nextY, nextM, 1));
  const db = ctx.db<typeof schema>();

  // TODOS los pedidos del período en el alcance (sin ventana de
  // recientes): ventas, reembolsos completos, excluidos y tests.
  const periodOrders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        gte(schema.orders.createdAt, startUtc),
        lt(schema.orders.createdAt, endUtc),
        inArray(schema.orders.branch, scopeBranches),
      ),
    )
    .orderBy(asc(schema.orders.createdAt), asc(schema.orders.id));
  const orderById = new Map(periodOrders.map((row) => [row.id, row]));

  // Nombres de repartidores propios para la hoja de entregas.
  const driverRows = await db.select().from(schema.drivers);
  const driverName = new Map(driverRows.map((d) => [d.id, d.name]));

  // Cargos de Uber: los vinculados a pedidos del alcance (de
  // cualquier factura) y los NO vinculados de facturas cuyo
  // período toca el mes (para listarlos en «À réviser»).
  const allInvoices = await db.select().from(schema.uberInvoices);
  const invoiceById = new Map(allInvoices.map((inv) => [inv.id, inv]));
  const invoiceTouchesPeriod = (inv: UberInvoiceRow): boolean => {
    if (inv.periodStart && inv.periodEnd) {
      return inv.periodStart <= periodEnd && inv.periodEnd >= periodStart;
    }
    const created = torontoDateString(inv.createdAt);
    return created >= periodStart && created <= periodEnd;
  };
  const chargeRows = await db.select().from(schema.uberInvoiceCharges);
  const chargesByOrder = new Map<number, UberChargeRow[]>();
  const unlinkedCharges: UberChargeRow[] = [];
  for (const charge of chargeRows) {
    if (charge.orderId != null && orderById.has(charge.orderId)) {
      const list = chargesByOrder.get(charge.orderId) ?? [];
      list.push(charge);
      chargesByOrder.set(charge.orderId, list);
    } else if (charge.orderId == null) {
      const inv = invoiceById.get(charge.invoiceId);
      if (inv && invoiceTouchesPeriod(inv)) unlinkedCharges.push(charge);
    }
  }

  // Nómina y pagos por entrega del reparto propio que tocan el
  // período (su período se cruza con el mes) en el alcance.
  const expenseRows = await db
    .select()
    .from(schema.deliveryExpenses)
    .where(inArray(schema.deliveryExpenses.branch, scopeBranches));
  const periodExpenses = expenseRows.filter(
    (entry) =>
      entry.periodStart <= periodEnd && entry.periodEnd >= periodStart,
  );
  const payrollByBranch = new Map<string, number>();
  const perOrderExpenses = new Map<number, typeof periodExpenses>();
  let payrollTotal = 0;
  for (const entry of periodExpenses) {
    if (entry.orderId != null && orderById.has(entry.orderId)) {
      const list = perOrderExpenses.get(entry.orderId) ?? [];
      list.push(entry);
      perOrderExpenses.set(entry.orderId, list);
    } else if (entry.orderId == null) {
      payrollByBranch.set(
        entry.branch,
        (payrollByBranch.get(entry.branch) ?? 0) + entry.amountCents,
      );
      payrollTotal += entry.amountCents;
    }
  }

  // Libro de movimientos de Stripe completo (la tabla es chica):
  // los reembolsos se filtran por SU fecha, vengan del mes que
  // vengan, y las transferencias por la suya.
  const ledgerRows = await db.select().from(schema.paymentLedger);
  // Pedidos de otros meses con reembolsos en este período: se
  // cargan para atribuir el movimiento a su sucursal sin
  // repetir la venta.
  const crossMonthOrderIds = new Set<number>();
  for (const row of ledgerRows) {
    if (row.orderId == null || orderById.has(row.orderId)) continue;
    if (
      row.kind === "remboursement" &&
      row.refundAt &&
      row.refundAt >= startUtc &&
      row.refundAt < endUtc
    ) {
      crossMonthOrderIds.add(row.orderId);
    }
  }
  const crossMonthOrders = new Map<number, OrderRow>();
  if (crossMonthOrderIds.size > 0) {
    const rows = await db
      .select()
      .from(schema.orders)
      .where(inArray(schema.orders.id, [...crossMonthOrderIds]));
    for (const row of rows) {
      if (scopeBranches.includes(row.branch)) {
        crossMonthOrders.set(row.id, row);
      }
    }
  }
  const ledgerRefundsPeriod = ledgerRows.filter((row) => {
    if (row.kind !== "remboursement" || !row.refundAt) return false;
    if (row.refundAt < startUtc || row.refundAt >= endUtc) return false;
    if (row.orderId == null) return true;
    return orderById.has(row.orderId) || crossMonthOrders.has(row.orderId);
  });
  const ledgerRefundedOrderIds = new Set(
    ledgerRefundsPeriod
      .map((row) => row.orderId)
      .filter((id): id is number => id != null),
  );

  // Créditos Mariachi: movimientos hasta el fin del período,
  // atribuidos por la sucursal del pedido que los originó; los
  // ajustes manuales (sin pedido) solo cuentan a nivel empresa
  // (alcance consolidado).
  const allMovements = await db
    .select()
    .from(schema.creditMovements)
    .where(lt(schema.creditMovements.createdAt, endUtc))
    .orderBy(
      asc(schema.creditMovements.createdAt),
      asc(schema.creditMovements.id),
    );
  const movementOrderIds = [
    ...new Set(
      allMovements
        .map((m) => m.orderId)
        .filter((id): id is number => id != null && !orderById.has(id)),
    ),
  ];
  const movementOrders = new Map<number, OrderRow>();
  if (movementOrderIds.length > 0) {
    const rows = await db
      .select()
      .from(schema.orders)
      .where(inArray(schema.orders.id, movementOrderIds));
    for (const row of rows) movementOrders.set(row.id, row);
  }
  const customerRows = await db
    .select({
      id: schema.customers.id,
      name: schema.customers.name,
      email: schema.customers.email,
    })
    .from(schema.customers);
  const customerLabel = new Map(
    customerRows.map((c) => [c.id, c.name || c.email || "Cliente " + c.id]),
  );
  const isConsolidated = args.branch === CLOSING_CONSOLIDATED_BRANCH;
  const attributedMovements = allMovements.filter((m) => {
    if (m.orderId != null) {
      const order =
        orderById.get(m.orderId) ?? movementOrders.get(m.orderId);
      return order != null && scopeBranches.includes(order.branch);
    }
    return isConsolidated;
  });

  // ---------- Clasificación y sumas por pedido ----------
  interface OrderCalc {
    row: OrderRow;
    cls: "vente" | "remboursement_complet" | "exclue" | "test";
    itemRefunds: number;
    swapDiffRefunds: number;
    absorbed: number;
    refundsTotal: number;
    refundTax: { total: number; tps: number; tvq: number };
    identityOk: boolean;
  }
  const calcs: OrderCalc[] = periodOrders.map((row) => {
    const itemRefunds = orderItemRefundsCents(row);
    const swapDiffRefunds = orderSwapDiffRefundsCents(row);
    const absorbed = orderSwapAbsorbedCents(row);
    const refundsTotal = itemRefunds + swapDiffRefunds;
    const expected =
      row.subtotal -
      (row.discount ?? 0) +
      row.tps +
      row.tvq +
      row.tip +
      row.deliveryFee -
      (row.creditUsed ?? 0);
    return {
      row,
      cls: row.isTest === 1 ? "test" : closingOrderClass(row),
      itemRefunds,
      swapDiffRefunds,
      absorbed,
      refundsTotal,
      refundTax: refundTaxShare(row, refundsTotal),
      identityOk: expected === row.total,
    };
  });
  const sales = calcs.filter((c) => c.cls === "vente");
  const fullRefunds = calcs.filter((c) => c.cls === "remboursement_complet");
  const tests = calcs.filter((c) => c.cls === "test");

  const sum = (list: OrderCalc[], pick: (c: OrderCalc) => number) =>
    list.reduce((acc, c) => acc + pick(c), 0);

  // Ventas de comida e impuestos.
  const avantRemises = sum(sales, (c) => c.row.subtotal);
  let remisesCoupons = 0;
  let remisesBienvenue = 0;
  let remisesAutres = 0;
  for (const c of sales) {
    const discount = c.row.discount ?? 0;
    if (c.row.couponCode) remisesCoupons += discount;
    else if (c.row.discountSource === "welcome") remisesBienvenue += discount;
    else remisesAutres += discount;
  }
  const remises = remisesCoupons + remisesBienvenue + remisesAutres;
  const remboursementsProduits = sum(sales, (c) => c.refundsTotal);
  const refundTaxTotal = sum(sales, (c) => c.refundTax.total);
  const refundTps = sum(sales, (c) => c.refundTax.tps);
  const refundTvq = sum(sales, (c) => c.refundTax.tvq);
  const remboursementsProduitsHorsTaxes =
    remboursementsProduits - refundTaxTotal;
  const tpsFacturee = sum(sales, (c) => c.row.tps);
  const tvqFacturee = sum(sales, (c) => c.row.tvq);
  const livraisonFacturee = sum(sales, (c) => c.row.deliveryFee);
  const pourboires = sum(sales, (c) => c.row.tip);
  const creditUtilise = sum(sales, (c) => c.row.creditUsed ?? 0);
  const totalFacture = sum(sales, (c) => c.row.total);

  // Créditos del período y saldos en los bordes del mes.
  const credit = {
    soldeInitial: 0,
    accordes: 0,
    utilises: 0,
    renverses: 0,
    ajustementsManuels: 0,
    soldeFinal: 0,
  };
  const periodMovements: typeof attributedMovements = [];
  for (const m of attributedMovements) {
    if (m.createdAt < startUtc) {
      credit.soldeInitial += m.amount;
    } else {
      periodMovements.push(m);
      if (m.type === "earn") credit.accordes += m.amount;
      else if (m.type === "spend") credit.utilises += -m.amount;
      else if (m.type === "spend_return" || m.type === "earn_clawback") {
        credit.renverses += m.amount;
      } else if (m.type === "manual") credit.ajustementsManuels += m.amount;
    }
  }
  credit.soldeFinal =
    credit.soldeInitial +
    periodMovements.reduce((acc, m) => acc + m.amount, 0);

  // Entregas: facturado contra costo, antes de impuestos.
  const deliveryCalcs = calcs.filter(
    (c) =>
      (c.row.fulfillment ?? FULFILLMENT_PICKUP) === FULFILLMENT_DELIVERY &&
      c.cls !== "test",
  );
  const expresSales = deliveryCalcs.filter(
    (c) => c.cls === "vente" && c.row.deliveryMode === "expres",
  );
  const expresWithActivity = deliveryCalcs.filter(
    (c) =>
      c.row.deliveryMode === "expres" &&
      (c.cls === "vente" ||
        (chargesByOrder.get(c.row.id) ?? []).length > 0 ||
        c.row.uberDeliveryId != null),
  );
  let uberCoutConfirme = 0;
  let uberFactureeAvecCout = 0;
  let uberCoutsEnAttente = 0;
  let uberAnnulations = 0;
  let uberFraisAnnulation = 0;
  const uberCostByOrder = new Map<number, number>();
  for (const c of expresWithActivity) {
    const charges = chargesByOrder.get(c.row.id) ?? [];
    const livraisonCharges = charges.filter(
      (ch) => ch.chargeType === "livraison",
    );
    const cost = livraisonCharges.reduce((acc, ch) => acc + ch.amountCents, 0);
    uberCostByOrder.set(c.row.id, cost);
    for (const ch of charges) {
      if (ch.chargeType === "annulation") {
        uberAnnulations += 1;
        uberFraisAnnulation += ch.amountCents;
      }
    }
    const hasAnnulation = charges.some(
      (ch) => ch.chargeType === "annulation",
    );
    if (livraisonCharges.length > 0) {
      uberCoutConfirme += cost;
      if (c.cls === "vente") uberFactureeAvecCout += c.row.deliveryFee;
    } else if (
      (c.row.uberDeliveryId != null || c.cls === "vente") &&
      // Una entrega cancelada cuya factura trae su cargo de
      // anulación no tiene «costo de entrega» pendiente: su
      // costo ES el cargo de anulación, contado aparte.
      !(c.row.cancelledAt != null && hasAnnulation)
    ) {
      uberCoutsEnAttente += 1;
    }
  }
  const uberFacturee = sum(expresSales, (c) => c.row.deliveryFee);
  const propreSales = deliveryCalcs.filter(
    (c) => c.cls === "vente" && c.row.deliveryMode !== "expres",
  );
  const propreFacturee = sum(propreSales, (c) => c.row.deliveryFee);
  const perOrderExpenseTotal = [...perOrderExpenses.values()]
    .flat()
    .reduce((acc, entry) => acc + entry.amountCents, 0);
  const propreCout = payrollTotal + perOrderExpenseTotal;

  // Cobros por método y reembolsos EMITIDOS en el período.
  let carteEnLigne = 0;
  let carteEnLigneCommandes = 0;
  let cueilletteEncaisse = 0;
  let cueilletteAEncaisser = 0;
  let cueilletteCommandes = 0;
  let enAttenteConfirmation = 0;
  let enAttenteCommandes = 0;
  for (const c of sales) {
    if (c.row.paymentStatus === "pagado") {
      carteEnLigne += c.row.total;
      carteEnLigneCommandes += 1;
    } else if (c.row.paymentStatus === "procesando") {
      enAttenteConfirmation += c.row.total;
      enAttenteCommandes += 1;
    } else {
      cueilletteCommandes += 1;
      if (
        c.row.pickedUpAt != null ||
        c.row.deliveredAt != null ||
        c.row.stage >= DELIVERY_FINAL_STAGE
      ) {
        cueilletteEncaisse += c.row.total;
      } else {
        cueilletteAEncaisser += c.row.total;
      }
    }
  }
  // Reembolsos del período: los del libro (con su fecha real,
  // vengan del mes que vengan) y los que no están en el libro
  // (artículos/diferencias de pedidos del mes y reembolsos
  // completos del mes), sin contar dos veces un mismo pedido.
  let rembArticles = 0;
  let rembDifferences = 0;
  let rembComplets = 0;
  const refundSheetRows: (string | number | null)[][] = [];
  for (const row of ledgerRefundsPeriod) {
    const order =
      row.orderId != null
        ? (orderById.get(row.orderId) ?? crossMonthOrders.get(row.orderId))
        : undefined;
    const amount = Math.abs(row.amountCents);
    if (order && order.paymentStatus === "reembolsado") {
      rembComplets += amount;
    } else {
      rembArticles += amount;
    }
    refundSheetRows.push([
      row.refundAt ? torontoDateString(row.refundAt) : "",
      order ? (order.code ?? "#" + order.id) : "—",
      order && order.paymentStatus === "reembolsado"
        ? "Remboursement complet"
        : "Remboursement (Stripe)",
      dollars(amount),
      null,
      "Carte en ligne",
      row.stripeRefundId ?? "",
      order && torontoDateString(order.createdAt) < periodStart
        ? "Vente de " + torontoDateString(order.createdAt).slice(0, 7)
        : "",
    ]);
  }
  for (const c of sales) {
    if (ledgerRefundedOrderIds.has(c.row.id)) continue;
    if (c.itemRefunds > 0) {
      rembArticles += c.itemRefunds;
      refundSheetRows.push([
        torontoDateString(c.row.createdAt),
        c.row.code ?? "#" + c.row.id,
        "Article non disponible",
        dollars(c.itemRefunds),
        dollars(c.refundTax.total),
        c.row.paymentStatus === "pagado" ? "Carte en ligne" : "À la cueillette",
        "",
        "Date de la commande (pas de registre Stripe)",
      ]);
    }
    if (c.swapDiffRefunds > 0) {
      rembDifferences += c.swapDiffRefunds;
      refundSheetRows.push([
        torontoDateString(c.row.createdAt),
        c.row.code ?? "#" + c.row.id,
        "Différence de changement",
        dollars(c.swapDiffRefunds),
        null,
        c.row.paymentStatus === "pagado" ? "Carte en ligne" : "À la cueillette",
        "",
        "Date de la commande (pas de registre Stripe)",
      ]);
    }
  }
  for (const c of fullRefunds) {
    if (ledgerRefundedOrderIds.has(c.row.id)) continue;
    rembComplets += c.row.total;
    refundSheetRows.push([
      c.row.cancelledAt
        ? torontoDateString(c.row.cancelledAt)
        : torontoDateString(c.row.createdAt),
      c.row.code ?? "#" + c.row.id,
      "Remboursement complet",
      dollars(c.row.total),
      dollars((c.row.tps ?? 0) + (c.row.tvq ?? 0)),
      "Carte en ligne",
      "",
      "Commande annulée et remboursée",
    ]);
  }
  const remboursementsEmis = rembArticles + rembDifferences + rembComplets;
  const encaissementNet =
    carteEnLigne + cueilletteEncaisse + creditUtilise - remboursementsEmis;

  // Stripe y banco, desde el libro.
  const paidOnlineSales = sales.filter(
    (c) => c.row.paymentStatus === "pagado",
  );
  const commissionsVerifiees = paidOnlineSales.reduce(
    (acc, c) => acc + (c.row.stripeFeeCents ?? 0),
    0,
  );
  const missingFeeOrders = paidOnlineSales.filter(
    (c) => c.row.stripeFeeCents == null,
  );
  const transferts = ledgerRows.filter((row) => row.kind === "transfert");
  const transfertsPeriode = transferts.filter(
    (row) =>
      row.transferAt != null &&
      row.transferAt >= startUtc &&
      row.transferAt < endUtc,
  );
  const transfertsEnvoyes = transfertsPeriode.reduce(
    (acc, row) => acc + row.amountCents,
    0,
  );
  const depotsConfirmes = transfertsPeriode
    .filter((row) => row.bankConfirmedAt != null)
    .reduce((acc, row) => acc + row.amountCents, 0);
  const ajustementsStripe = ledgerRows
    .filter(
      (row) =>
        row.kind === "ajustement" &&
        row.collectedAt != null &&
        row.collectedAt >= startUtc &&
        row.collectedAt < endUtc,
    )
    .reduce((acc, row) => acc + row.amountCents, 0);
  const encaisseNonTransfere = ledgerRows
    .filter(
      (row) =>
        row.kind === "paiement" &&
        row.stripePayoutId == null &&
        row.orderId != null &&
        orderById.has(row.orderId),
    )
    .reduce((acc, row) => acc + row.amountCents - row.feeCents, 0);

  // Días del mes (vista de ventas, como el relevé).
  const days: ClosingFigures["days"] = [];
  const dayMap = new Map<
    string,
    { commandes: number; facture: number; remboursements: number }
  >();
  for (let date = periodStart; ; date = addDaysToReportDate(date, 1)) {
    dayMap.set(date, { commandes: 0, facture: 0, remboursements: 0 });
    if (date === periodEnd) break;
  }
  for (const c of sales) {
    const day = dayMap.get(torontoDateString(c.row.createdAt));
    if (day) {
      day.commandes += 1;
      day.facture += c.row.total;
      day.remboursements += c.refundsTotal;
    }
  }
  for (const [date, day] of dayMap) {
    days.push({
      date,
      commandes: day.commandes,
      facture: day.facture,
      remboursements: day.remboursements,
      net: day.facture - day.remboursements,
    });
  }

  // ---------- «À réviser»: cada pendiente con su motivo ----------
  const reviewItems: ClosingReviewItem[] = [];
  const pushReview = (item: ClosingReviewItem) => reviewItems.push(item);
  for (const c of sales) {
    if (c.row.paymentStatus === "procesando") {
      pushReview({
        kind: "paiement_non_confirme",
        ref: c.row.code ?? "#" + c.row.id,
        orderId: c.row.id,
        detail:
          "Commande terminée dont le paiement en ligne n'a jamais été confirmé dans l'application (paiement en attente de confirmation).",
        needed:
          "Vérifier le paiement dans Stripe et confirmer s'il a été encaissé.",
        amountCents: c.row.total,
      });
    }
    if (!c.identityOk) {
      pushReview({
        kind: "donnees_a_verifier",
        ref: c.row.code ?? "#" + c.row.id,
        orderId: c.row.id,
        detail:
          "Le total enregistré ne correspond pas à la somme de ses lignes (sous-total - remises + TPS + TVQ + pourboires + livraison - crédit).",
        needed: "Vérifier la commande dans le système avant de l'approuver.",
        amountCents: c.row.total,
      });
    }
  }
  for (const c of missingFeeOrders) {
    pushReview({
      kind: "commission_manquante",
      ref: c.row.code ?? "#" + c.row.id,
      orderId: c.row.id,
      detail:
        "Commission Stripe non vérifiée : le frais réel du paiement n'a pas pu être récupéré.",
      needed:
        "Récupérer la commission depuis Stripe (connexion requise) ou la saisir depuis le relevé Stripe.",
      amountCents: c.row.total,
    });
  }
  for (const c of expresWithActivity) {
    const charges = chargesByOrder.get(c.row.id) ?? [];
    const hasCost = charges.some((ch) => ch.chargeType === "livraison");
    const hasAnnulation = charges.some(
      (ch) => ch.chargeType === "annulation",
    );
    if (!hasCost && !(c.row.cancelledAt != null && hasAnnulation)) {
      pushReview({
        kind: "cout_expres_manquant",
        ref: c.row.code ?? "#" + c.row.id,
        orderId: c.row.id,
        detail:
          "Livraison Exprés sans coût final : seule la cotisation est connue (" +
          (c.row.uberFeeCents != null
            ? (c.row.uberFeeCents / 100).toFixed(2) + " $"
            : "inconnue") +
          ") ; la facture Uber Direct n'a pas encore été liée.",
        needed: "Importer ou lier la facture Uber Direct de la période.",
        amountCents: c.row.uberFeeCents ?? null,
      });
    } else {
      const cost = uberCostByOrder.get(c.row.id) ?? 0;
      if (c.row.uberFeeCents != null && cost !== c.row.uberFeeCents) {
        pushReview({
          kind: "cout_expres_different",
          ref: c.row.code ?? "#" + c.row.id,
          orderId: c.row.id,
          detail:
            "Le coût final Uber (" +
            (cost / 100).toFixed(2) +
            " $) diffère de la cotisation (" +
            (c.row.uberFeeCents / 100).toFixed(2) +
            " $) ; le coût final est celui qui compte.",
          needed: "Aucune action : écart constaté et documenté.",
          amountCents: cost - c.row.uberFeeCents,
        });
      }
    }
  }
  // Facturas de Uber con problema que tocan el alcance: cargos
  // que no suman el total declarado, o factura dirigida a otra
  // razón social que la configurada para este cierre.
  const flaggedInvoices = new Map<number, string>();
  for (const inv of allInvoices) {
    const charges = chargeRows.filter((ch) => ch.invoiceId === inv.id);
    const touchesScope =
      charges.some(
        (ch) => ch.orderId != null && orderById.has(ch.orderId),
      ) ||
      (inv.companyId === company.id && invoiceTouchesPeriod(inv)) ||
      (inv.companyId == null && invoiceTouchesPeriod(inv));
    if (!touchesScope) continue;
    const reasons: string[] = [];
    if (inv.status === "a_reviser" && inv.reviewReason) {
      reasons.push(inv.reviewReason);
    }
    const chargeSum = charges.reduce(
      (acc, ch) => acc + ch.amountCents + ch.taxCents,
      0,
    );
    if (
      charges.length > 0 &&
      inv.totalCents > 0 &&
      chargeSum !== inv.totalCents
    ) {
      reasons.push(
        "Les charges totalisent " +
          (chargeSum / 100).toFixed(2) +
          " $ mais la facture déclare " +
          (inv.totalCents / 100).toFixed(2) +
          " $.",
      );
    }
    if (
      inv.issuerName &&
      (inv.companyId == null || inv.companyId === company.id) &&
      normalizeLegalName(inv.issuerName) !== normalizeLegalName(company.legalName)
    ) {
      reasons.push(
        "Facture adressée à un autre nom («" +
          inv.issuerName +
          "») que la raison sociale configurée («" +
          company.legalName +
          "»).",
      );
    }
    // Una misma factura con cargos de pedidos de varias
    // empresas no se puede cerrar por empresa: queda marcada.
    const linkedBranches = new Set<string>();
    for (const ch of charges) {
      if (ch.orderId == null) continue;
      const order =
        orderById.get(ch.orderId) ?? crossMonthOrders.get(ch.orderId);
      if (order) linkedBranches.add(order.branch);
    }
    if (
      linkedBranches.size > 0 &&
      [...linkedBranches].some((b) => !args.companyBranches.includes(b))
    ) {
      reasons.push(
        "La facture couvre aussi des livraisons d'une autre entreprise.",
      );
    }
    if (reasons.length > 0) {
      flaggedInvoices.set(inv.id, reasons.join(" "));
      pushReview({
        kind: "facture_a_reviser",
        ref: inv.reference,
        orderId: null,
        detail: "Facture Uber Direct à réviser : " + reasons.join(" "),
        needed:
          "Vérifier la facture originale et corriger le lien ou le total.",
        amountCents: inv.totalCents,
      });
    }
  }
  for (const charge of unlinkedCharges) {
    const inv = invoiceById.get(charge.invoiceId);
    pushReview({
      kind: "charge_non_liee",
      ref: inv ? inv.reference : "Facture " + charge.invoiceId,
      orderId: null,
      detail:
        "Charge Uber sans commande liée (" +
        charge.chargeType +
        ", " +
        (charge.amountCents / 100).toFixed(2) +
        " $) : " +
        (charge.description || "sans description") +
        ".",
      needed:
        "Lier la charge à sa commande dans le Portal, ou la laisser hors clôture en le sachant.",
      amountCents: charge.amountCents,
    });
  }
  const unconfirmedTransfers = transfertsPeriode.filter(
    (row) => row.bankConfirmedAt == null,
  );
  for (const row of unconfirmedTransfers) {
    pushReview({
      kind: "transfert_non_confirme",
      ref: row.stripePayoutId ?? "Transfert " + row.id,
      orderId: null,
      detail:
        "Transfert Stripe envoyé le " +
        (row.transferAt ? torontoDateString(row.transferAt) : "?") +
        " sans confirmation bancaire : «transfert envoyé» n'est pas «dépôt confirmé».",
      needed:
        "Confirmer le dépôt dans le Portal quand il apparaît au compte bancaire.",
      amountCents: row.amountCents,
    });
  }
  const configIncomplete =
    !company.neq.trim() ||
    !company.tpsNumber.trim() ||
    !company.tvqNumber.trim();
  if (configIncomplete) {
    pushReview({
      kind: "configuration",
      ref: company.legalName,
      orderId: null,
      detail:
        "Numéros d'entreprise incomplets dans la configuration (NEQ, TPS ou TVQ «Non configuré») : le document les montre tels quels, sans inventer de numéro.",
      needed:
        "Saisir les numéros officiels dans Portal → Reportes → Cierre mensual.",
      amountCents: null,
    });
  }
  const paieManquante = propreSales.length > 0 && propreCout <= 0;
  if (paieManquante) {
    pushReview({
      kind: "paie_manquante",
      ref: args.branch,
      orderId: null,
      detail:
        "Livraisons par les livreurs propres sans paie enregistrée pour le période : le coût du reparto propio est «En attente».",
      needed: "Enregistrer la paie des livreurs du période dans le Portal.",
      amountCents: null,
    });
  }
  if (tests.length > 0) {
    pushReview({
      kind: "commandes_test",
      ref: tests.length + " commandes",
      orderId: null,
      detail:
        "Commandes marquées comme test et EXCLUES des ventes : " +
        tests
          .slice(0, 12)
          .map((c) => c.row.code ?? "#" + c.row.id)
          .join(", ") +
        (tests.length > 12 ? "…" : "") +
        ". Elles ne sont ni comptées ni supprimées.",
      needed: "Aucune action : exclusion volontaire, documentée.",
      amountCents: sum(tests, (c) => c.row.total),
    });
  }

  const pendings: ClosingFigures["pendings"] = {
    paiementsNonConfirmes: enAttenteCommandes,
    commissionsManquantes: missingFeeOrders.length,
    coutsManquants: uberCoutsEnAttente,
    facturesAReviser: flaggedInvoices.size,
    chargesNonLiees: unlinkedCharges.length,
    transfertsNonConfirmes: unconfirmedTransfers.length,
    testsExclus: tests.length,
    configIncomplete,
    paieManquante,
  };
  const provisoire =
    pendings.paiementsNonConfirmes > 0 ||
    pendings.commissionsManquantes > 0 ||
    pendings.coutsManquants > 0 ||
    pendings.facturesAReviser > 0 ||
    pendings.chargesNonLiees > 0 ||
    pendings.transfertsNonConfirmes > 0 ||
    pendings.configIncomplete ||
    pendings.paieManquante;

  const figures: ClosingFigures = {
    orderCount: sales.length,
    totalFacture,
    nourriture: {
      avantRemises,
      remises,
      remisesCoupons,
      remisesBienvenue,
      remisesAutres,
      remboursementsProduits,
      remboursementsProduitsHorsTaxes,
      nettesAvantTaxes:
        avantRemises - remises - remboursementsProduitsHorsTaxes,
    },
    livraison: { facturee: livraisonFacturee, fraisService: 0 },
    taxes: {
      tpsFacturee,
      tpsRetournee: refundTps,
      tpsNette: tpsFacturee - refundTps,
      tvqFacturee,
      tvqRetournee: refundTvq,
      tvqNette: tvqFacturee - refundTvq,
    },
    pourboires,
    creditUtilise,
    credits: credit,
    encaissements: {
      carteEnLigne,
      carteEnLigneCommandes,
      cueilletteEncaisse,
      cueilletteAEncaisser,
      cueilletteCommandes,
      enAttenteConfirmation,
      enAttenteCommandes,
      creditMariachi: creditUtilise,
      remboursementsEmis,
      remboursementsArticles: rembArticles,
      remboursementsDifferences: rembDifferences,
      remboursementsComplets: rembComplets,
      encaissementNet,
    },
    fraisLivraison: {
      uber: {
        livraisons: expresWithActivity.length,
        facturee: uberFacturee,
        coutConfirme: uberCoutConfirme,
        factureeAvecCout: uberFactureeAvecCout,
        difference: uberFactureeAvecCout - uberCoutConfirme,
        coutsEnAttente: uberCoutsEnAttente,
        annulations: uberAnnulations,
        fraisAnnulation: uberFraisAnnulation,
      },
      propre: {
        livraisons: propreSales.length,
        facturee: propreFacturee,
        coutConfirme: propreCout,
        difference: propreFacturee - propreCout,
        paieEnregistree: propreCout > 0,
      },
    },
    stripeBanque: {
      disponible: args.stripeAvailable,
      commissionsVerifiees,
      commissionsEnAttente: missingFeeOrders.reduce(
        (acc, c) => acc + c.row.total,
        0,
      ),
      commissionsEnAttenteCommandes: missingFeeOrders.length,
      ajustements: ajustementsStripe,
      transfertsEnvoyes,
      depotsConfirmes,
      soldeEnAttente: transfertsEnvoyes - depotsConfirmes,
      transfertsNonConfirmes: unconfirmedTransfers.length,
      encaisseNonTransfere,
    },
    pendings,
    provisoire,
    days,
  };

  // ---------- Hojas del Excel ----------
  const etatCommande = (c: OrderCalc): string =>
    c.row.cancelledAt != null
      ? "Annulée"
      : c.row.stage >= DELIVERY_FINAL_STAGE
        ? "Terminée"
        : c.row.stage === 2
          ? "Prête"
          : c.row.stage === 1
            ? "En préparation"
            : "Reçue";
  const etatLivraison = (c: OrderCalc): string => {
    if (
      (c.row.fulfillment ?? FULFILLMENT_PICKUP) === FULFILLMENT_DINE_IN
    ) {
      // «Comer aquí» no es «Cueillette»: se sirve en el local.
      return c.row.pickedUpAt != null ? "Servie (sur place)" : "Sur place";
    }
    if ((c.row.fulfillment ?? FULFILLMENT_PICKUP) !== FULFILLMENT_DELIVERY) {
      return c.row.pickedUpAt != null ? "Récupérée" : "Cueillette";
    }
    if (c.row.deliveredAt != null) return "Livrée";
    if (c.row.expressStatus === "canceled") return "Annulée (Uber)";
    return "En cours";
  };
  const commandesSheet: (string | number | null)[][] = [
    [
      "Code", "Numéro", "Date", "Heure", "Succursale", "Client",
      "Mode", "Service", "État de la commande", "État du paiement",
      "État de la livraison", "Sous-total", "Remises", "Livraison",
      "TPS", "TVQ", "Pourboires", "Crédit utilisé", "Total facturé",
      "Incluse aux ventes", "Motif", "Test", "Aussi dans Clover",
    ],
  ];
  for (const c of calcs) {
    const isDelivery =
      (c.row.fulfillment ?? FULFILLMENT_PICKUP) === FULFILLMENT_DELIVERY;
    const isSala =
      (c.row.fulfillment ?? FULFILLMENT_PICKUP) === FULFILLMENT_DINE_IN;
    commandesSheet.push([
      c.row.code ?? "",
      c.row.id,
      torontoDateString(c.row.createdAt),
      torontoTimeString(c.row.createdAt),
      statementShortBranchName(c.row.branch),
      c.row.customerName,
      isDelivery ? "Livraison" : isSala ? "Sur place" : "Cueillette",
      isDelivery
        ? c.row.deliveryMode === "expres"
          ? "Uber Direct"
          : "Livreurs propres"
        : "—",
      etatCommande(c),
      c.row.paymentStatus === "pagado"
        ? "Payé"
        : c.row.paymentStatus === "procesando"
          ? c.cls === "vente"
            ? "Paiement en attente de confirmation"
            : "Non confirmé (abandonné)"
          : c.row.paymentStatus === "reembolsado"
            ? "Remboursé"
            : "À la cueillette",
      etatLivraison(c),
      dollars(c.row.subtotal),
      dollars(c.row.discount ?? 0),
      dollars(c.row.deliveryFee),
      dollars(c.row.tps),
      dollars(c.row.tvq),
      dollars(c.row.tip),
      dollars(c.row.creditUsed ?? 0),
      dollars(c.row.total),
      c.cls === "vente" ? "Oui" : "Non",
      c.cls === "test"
        ? "Commande de test (marquée)"
        : c.cls === "remboursement_complet"
          ? "Annulée et remboursée"
          : c.cls === "exclue"
            ? "Annulée sans encaissement ou paiement abandonné"
            : "",
      c.row.isTest === 1 ? "Oui" : "Non",
      c.row.alsoInClover === 1 ? "Oui" : "Non",
    ]);
  }

  const livraisonsSheet: (string | number | null)[][] = [
    [
      "Code", "Succursale", "Service", "Livreur", "Facturé au client",
      "Cotisation Uber", "Coût confirmé", "Coût estimé (répartition)",
      "Écart confirmé", "Preuve",
    ],
  ];
  const propreShare =
    propreSales.length > 0 && payrollTotal > 0
      ? Math.round(payrollTotal / propreSales.length)
      : 0;
  for (const c of deliveryCalcs) {
    if (
      c.cls === "exclue" &&
      (chargesByOrder.get(c.row.id) ?? []).length === 0
    ) {
      continue;
    }
    const charges = chargesByOrder.get(c.row.id) ?? [];
    if (c.row.deliveryMode === "expres") {
      const cost = uberCostByOrder.get(c.row.id) ?? 0;
      const hasCost = charges.some((ch) => ch.chargeType === "livraison");
      const invoiceRefs = [
        ...new Set(
          charges
            .map((ch) => invoiceById.get(ch.invoiceId)?.reference)
            .filter((ref): ref is string => !!ref),
        ),
      ];
      livraisonsSheet.push([
        c.row.code ?? "",
        statementShortBranchName(c.row.branch),
        "Uber Direct",
        "Uber Direct",
        dollars(c.row.deliveryFee),
        c.row.uberFeeCents != null ? dollars(c.row.uberFeeCents) : null,
        hasCost ? dollars(cost) : "En attente",
        null,
        hasCost ? dollars(c.row.deliveryFee - cost) : null,
        invoiceRefs.length > 0
          ? "Facture " + invoiceRefs.join(", ")
          : "Sans facture liée",
      ]);
    } else {
      const own = perOrderExpenses.get(c.row.id) ?? [];
      const ownTotal = own.reduce((acc, e) => acc + e.amountCents, 0);
      livraisonsSheet.push([
        c.row.code ?? "",
        statementShortBranchName(c.row.branch),
        "Livreurs propres",
        c.row.courierId != null
          ? (driverName.get(c.row.courierId) ?? "Livreur " + c.row.courierId)
          : "—",
        dollars(c.row.deliveryFee),
        null,
        own.length > 0 ? dollars(ownTotal) : null,
        payrollTotal > 0 ? dollars(propreShare) + " (estimé)" : null,
        null,
        own.length > 0
          ? "Paiement par livraison #" + own.map((e) => e.id).join(", ")
          : payrollTotal > 0
            ? "Paie du période (voir Résumé)"
            : "En attente",
      ]);
    }
  }

  refundSheetRows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const remboursementsSheet: (string | number | null)[][] = [
    [
      "Date", "Code", "Type", "Montant", "Dont taxes (part)",
      "Méthode", "Référence Stripe", "Note",
    ],
    ...refundSheetRows,
  ];

  const encaissementsSheet: (string | number | null)[][] = [
    [
      "Type", "Code / Payout", "Méthode", "Montant", "Commission",
      "Date de la vente", "Date d'encaissement", "Date du transfert",
      "Date de dépôt (arrivée)", "Confirmation bancaire", "Statut",
    ],
  ];
  for (const row of transfertsPeriode) {
    encaissementsSheet.push([
      "Transfert",
      row.stripePayoutId ?? "Transfert " + row.id,
      "Stripe",
      dollars(row.amountCents),
      null,
      "",
      "",
      row.transferAt ? torontoDateString(row.transferAt) : "",
      row.depositAt ? torontoDateString(row.depositAt) : "",
      row.bankConfirmedAt
        ? torontoDateString(row.bankConfirmedAt) +
          (row.bankConfirmedBy ? " par " + row.bankConfirmedBy : "")
        : "Non confirmée",
      row.bankConfirmedAt ? "Dépôt confirmé" : "Transfert envoyé",
    ]);
  }
  const paiementRows = ledgerRows
    .filter(
      (row) =>
        row.kind === "paiement" &&
        row.orderId != null &&
        orderById.has(row.orderId),
    )
    .sort((a, b) => a.id - b.id);
  for (const row of paiementRows) {
    const order = orderById.get(row.orderId!)!;
    encaissementsSheet.push([
      "Paiement",
      order.code ?? "#" + order.id,
      "Carte en ligne",
      dollars(row.amountCents),
      dollars(row.feeCents),
      torontoDateString(order.createdAt),
      row.collectedAt ? torontoDateString(row.collectedAt) : "",
      row.transferAt ? torontoDateString(row.transferAt) : "",
      row.depositAt ? torontoDateString(row.depositAt) : "",
      row.bankConfirmedAt ? torontoDateString(row.bankConfirmedAt) : "",
      row.stripePayoutId
        ? "Dans le transfert " + row.stripePayoutId
        : "Encaissé, non transféré",
    ]);
  }

  const creditsSheet: (string | number | null)[][] = [
    ["Date", "Client", "Type", "Montant", "Commande", "Solde après"],
    [
      periodStart,
      "—",
      "Solde initial",
      dollars(credit.soldeInitial),
      "",
      dollars(credit.soldeInitial),
    ],
  ];
  let running = credit.soldeInitial;
  for (const m of periodMovements) {
    running += m.amount;
    const order =
      m.orderId != null
        ? (orderById.get(m.orderId) ?? movementOrders.get(m.orderId))
        : undefined;
    creditsSheet.push([
      torontoDateString(m.createdAt),
      customerLabel.get(m.customerId) ?? "Cliente " + m.customerId,
      m.type,
      dollars(m.amount),
      order ? (order.code ?? "#" + order.id) : "",
      dollars(running),
    ]);
  }
  creditsSheet.push([
    periodEnd,
    "—",
    "Solde final",
    dollars(credit.soldeFinal),
    "",
    dollars(credit.soldeFinal),
  ]);

  const aReviserSheet: (string | number | null)[][] = [
    ["Type", "Référence", "Détail", "Ce qu'il faut pour résoudre", "Montant"],
    ...reviewItems.map((item) => [
      item.kind,
      item.ref,
      item.detail,
      item.needed,
      item.amountCents != null ? dollars(item.amountCents) : null,
    ]),
  ];

  const resumeSheet: (string | number | null)[][] = [
    ["Clôture mensuelle", closingNumberFor(year, month, args.branch)],
    ["Entreprise (raison sociale)", company.legalName],
    ["NEQ", company.neq || "Non configuré"],
    ["Numéro TPS", company.tpsNumber || "Non configuré"],
    ["Numéro TVQ", company.tvqNumber || "Non configuré"],
    ["Succursale", args.branch],
    ["Période", periodStart + " au " + periodEnd],
    ["Critère", CLOSING_CRITERION_LABEL_FR],
    ["Statut", provisoire ? "Provisoire (éléments en attente)" : "Complet"],
    ["Commandes comptées", sales.length],
    ["Total facturé aux clients", dollars(totalFacture)],
    ["Ventes de nourriture avant remises", dollars(avantRemises)],
    ["Remises", dollars(-remises)],
    [
      "Remboursements de produits (taxes incluses)",
      dollars(-remboursementsProduits),
    ],
    [
      "Ventes nettes avant taxes",
      dollars(avantRemises - remises - remboursementsProduitsHorsTaxes),
    ],
    ["Livraison facturée aux clients", dollars(livraisonFacturee)],
    ["TPS facturée", dollars(tpsFacturee)],
    ["TPS retournée", dollars(-refundTps)],
    ["TPS nette", dollars(tpsFacturee - refundTps)],
    ["TVQ facturée", dollars(tvqFacturee)],
    ["TVQ retournée", dollars(-refundTvq)],
    ["TVQ nette", dollars(tvqFacturee - refundTvq)],
    ["Pourboires", dollars(pourboires)],
    ["Crédit Mariachi utilisé (paiement)", dollars(-creditUtilise)],
    ["Crédits — solde initial", dollars(credit.soldeInitial)],
    ["Crédits — accordés", dollars(credit.accordes)],
    ["Crédits — utilisés", dollars(-credit.utilises)],
    ["Crédits — renversés (net)", dollars(credit.renverses)],
    ["Crédits — ajustements manuels", dollars(credit.ajustementsManuels)],
    ["Crédits — solde final", dollars(credit.soldeFinal)],
    ["Encaissements — carte en ligne confirmée", dollars(carteEnLigne)],
    ["Encaissements — cueillette encaissée", dollars(cueilletteEncaisse)],
    ["Encaissements — remboursements émis", dollars(-remboursementsEmis)],
    ["Encaissement net", dollars(encaissementNet)],
    [
      "Frais de livraison Uber Direct (coût confirmé)",
      dollars(-uberCoutConfirme),
    ],
    ["Frais d'annulation Uber", dollars(-uberFraisAnnulation)],
    ["Frais de livraison propres (paie confirmée)", dollars(-propreCout)],
    ["Commissions Stripe vérifiées", dollars(-commissionsVerifiees)],
    ["Transferts envoyés", dollars(transfertsEnvoyes)],
    ["Dépôts confirmés", dollars(depotsConfirmes)],
    [
      "Solde en attente (banque)",
      dollars(transfertsEnvoyes - depotsConfirmes),
    ],
    ["Paiements en attente de confirmation", pendings.paiementsNonConfirmes],
    ["Commissions manquantes", pendings.commissionsManquantes],
    ["Coûts de livraison en attente", pendings.coutsManquants],
    ["Commandes de test exclues", pendings.testsExclus],
  ];

  return {
    figures,
    reviewItems,
    snapshot,
    sheets: {
      resume: resumeSheet,
      commandes: commandesSheet,
      livraisons: livraisonsSheet,
      remboursements: remboursementsSheet,
      encaissements: encaissementsSheet,
      credits: creditsSheet,
      aReviser: aReviserSheet,
    },
    periodStart,
    periodEnd,
  };
}

// Puentes a los handlers privilegiados del cierre (mismo
// patrón que el relevé: ctx.executePrivileged; la respuesta
// {base64} se normaliza a {dataBase64} para los llamadores).
interface ClosingPdfRow {
  label: string;
  cents: number | null;
  text: string | null;
  bold: boolean;
  dim: boolean;
  indent: boolean;
}
interface ClosingPdfArgs {
  companyName: string;
  branchTitle: string;
  branchAddressLine: string;
  taxLines: string[];
  closingNumber: string;
  versionLabel: string;
  statusLabel: string;
  periodLabel: string;
  generatedLabel: string;
  criterionLabel: string;
  provisional: boolean;
  pendingLines: string[];
  sections: { title: string; rows: ClosingPdfRow[] }[];
  totalFactureCents: number;
  days: {
    label: string;
    commandes: number;
    facture: number;
    remboursements: number;
    net: number;
  }[];
  notes: string[];
}

async function stripeGetChargeSettlement(
  ctx: Ctx,
  args: { paymentIntentId: string | null; sessionId: string | null },
): Promise<{
  feeCents: number | null;
  chargeId: string | null;
  chargeCreatedTs: number | null;
}> {
  return ctx.executePrivileged(privileged.stripeGetChargeSettlement, args);
}

async function stripeListPayouts(
  ctx: Ctx,
  args: { startTs: number; endTs: number },
): Promise<{
  available: boolean;
  payouts: {
    id: string;
    amountCents: number;
    status: string;
    createdTs: number;
    arrivalTs: number;
    transactions: {
      id: string;
      type: string;
      sourceId: string | null;
      chargeId: string | null;
      amountCents: number;
      feeCents: number;
      netCents: number;
      createdTs: number;
    }[];
  }[];
}> {
  return ctx.executePrivileged(privileged.stripeListPayouts, args);
}

async function renderClosingPdf(
  ctx: Ctx,
  args: ClosingPdfArgs,
): Promise<{ dataBase64: string }> {
  const res = await ctx.executePrivileged(privileged.renderClosingPdf, args);
  return { dataBase64: res.base64 };
}

async function renderClosingWorkbook(
  ctx: Ctx,
  args: { sheets: { name: string; rows: (string | number | null)[][] }[] },
): Promise<{ dataBase64: string }> {
  const res = await ctx.executePrivileged(
    privileged.renderClosingWorkbook,
    args,
  );
  return { dataBase64: res.base64 };
}

// Recalcula el estado «à réviser» de una factura de Uber a
// partir de sus cargos: suma distinta del total declarado o
// nombre de destinatario distinto del de su empresa.
async function refreshUberInvoiceStatus(
  ctx: Ctx,
  invoiceId: number,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const invoice = await db
    .select()
    .from(schema.uberInvoices)
    .where(eq(schema.uberInvoices.id, invoiceId))
    .get();
  if (!invoice) return;
  const charges = await db
    .select()
    .from(schema.uberInvoiceCharges)
    .where(eq(schema.uberInvoiceCharges.invoiceId, invoiceId));
  const reasons: string[] = [];
  const chargeSum = charges.reduce(
    (acc, ch) => acc + ch.amountCents + ch.taxCents,
    0,
  );
  if (
    charges.length > 0 &&
    invoice.totalCents > 0 &&
    chargeSum !== invoice.totalCents
  ) {
    reasons.push(
      "Les charges totalisent " +
        (chargeSum / 100).toFixed(2) +
        " $ mais la facture déclare " +
        (invoice.totalCents / 100).toFixed(2) +
        " $.",
    );
  }
  if (invoice.issuerName && invoice.companyId != null) {
    const companyRow = await db
      .select()
      .from(schema.companies)
      .where(eq(schema.companies.id, invoice.companyId))
      .get();
    if (
      companyRow &&
      normalizeLegalName(invoice.issuerName) !==
        normalizeLegalName(companyRow.legalName)
    ) {
      reasons.push(
        "Facture adressée à «" +
          invoice.issuerName +
          "» plutôt qu'à «" +
          companyRow.legalName +
          "».",
      );
    }
  }
  await db
    .update(schema.uberInvoices)
    .set({
      status: reasons.length > 0 ? "a_reviser" : "ok",
      reviewReason: reasons.join(" "),
    })
    .where(eq(schema.uberInvoices.id, invoiceId));
}

// Sincroniza con Stripe lo que el cierre necesita ANTES de
// armarlo: (1) la comisión real de los pedidos pagados del
// alcance que aún no la tienen (tope por corrida para no
// tardar), guardada en la orden y en el libro como «paiement»;
// (2) las transferencias (payouts) que tocan la ventana del
// período, con sus movimientos, para saber qué cargo pertenece
// a qué transferencia y crear los reembolsos con su fecha real.
// Sin conexión a Stripe no inventa nada: devuelve disponible
// false y el cierre marca «Non disponible» + pendiente.
async function syncClosingStripeData(
  ctx: Ctx,
  args: { year: number; month: number; branches: string[] },
): Promise<{ available: boolean; feesUpdated: number; payoutsSeen: number }> {
  const db = ctx.db<typeof schema>();
  const periodStart = reportDateString(args.year, args.month, 1);
  const startUtc = torontoDayStartUtc(periodStart);
  const nextY = args.month === 12 ? args.year + 1 : args.year;
  const nextM = args.month === 12 ? 1 : args.month + 1;
  const endUtc = torontoDayStartUtc(reportDateString(nextY, nextM, 1));
  const missingFee = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.paymentStatus, "pagado"),
        isNull(schema.orders.stripeFeeCents),
        inArray(schema.orders.branch, args.branches),
        gte(schema.orders.createdAt, startUtc),
        lt(schema.orders.createdAt, endUtc),
      ),
    )
    .limit(60);
  let available = false;
  let feesUpdated = 0;
  for (const order of missingFee) {
    if (!order.stripeSessionId && !order.stripePaymentIntentId) continue;
    const settlement = await stripeGetChargeSettlement(ctx, {
      paymentIntentId: order.stripePaymentIntentId ?? null,
      sessionId: order.stripeSessionId ?? null,
    });
    if (settlement.feeCents != null || settlement.chargeId != null) {
      available = true;
    }
    if (settlement.feeCents == null) continue;
    await db
      .update(schema.orders)
      .set({ stripeFeeCents: settlement.feeCents })
      .where(eq(schema.orders.id, order.id));
    feesUpdated += 1;
    const existing = await db
      .select()
      .from(schema.paymentLedger)
      .where(
        and(
          eq(schema.paymentLedger.orderId, order.id),
          eq(schema.paymentLedger.kind, "paiement"),
        ),
      )
      .get();
    const values = {
      orderId: order.id,
      kind: "paiement",
      stripePaymentIntentId: order.stripePaymentIntentId ?? null,
      stripeChargeId: settlement.chargeId,
      stripeRefundId: null,
      stripePayoutId: existing?.stripePayoutId ?? null,
      amountCents: order.total,
      feeCents: settlement.feeCents,
      saleAt: order.createdAt,
      collectedAt: settlement.chargeCreatedTs
        ? new Date(settlement.chargeCreatedTs * 1000)
        : order.createdAt,
      refundAt: null,
      transferAt: existing?.transferAt ?? null,
      depositAt: existing?.depositAt ?? null,
      bankConfirmedAt: existing?.bankConfirmedAt ?? null,
      bankConfirmedBy: existing?.bankConfirmedBy ?? null,
      note: "",
    };
    if (existing) {
      await db
        .update(schema.paymentLedger)
        .set(values)
        .where(eq(schema.paymentLedger.id, existing.id));
    } else {
      await db.insert(schema.paymentLedger).values(values);
    }
  }

  // Transferencias: ventana amplia (los depósitos caen días
  // después de la venta y un reembolso puede llegar al mes
  // siguiente).
  const windowStart = Math.floor((startUtc.getTime() - 45 * 86400000) / 1000);
  const windowEnd = Math.floor((endUtc.getTime() + 40 * 86400000) / 1000);
  const payoutsResult = await stripeListPayouts(ctx, {
    startTs: windowStart,
    endTs: windowEnd,
  });
  let payoutsSeen = 0;
  if (payoutsResult.available) {
    available = true;
    for (const payout of payoutsResult.payouts) {
      payoutsSeen += 1;
      const existingTransfer = await db
        .select()
        .from(schema.paymentLedger)
        .where(
          and(
            eq(schema.paymentLedger.kind, "transfert"),
            eq(schema.paymentLedger.stripePayoutId, payout.id),
          ),
        )
        .get();
      const transferValues = {
        orderId: null,
        kind: "transfert",
        stripePaymentIntentId: null,
        stripeChargeId: null,
        stripeRefundId: null,
        stripePayoutId: payout.id,
        amountCents: payout.amountCents,
        feeCents: 0,
        saleAt: null,
        collectedAt: null,
        refundAt: null,
        transferAt: new Date(payout.createdTs * 1000),
        depositAt: payout.arrivalTs
          ? new Date(payout.arrivalTs * 1000)
          : null,
        bankConfirmedAt: existingTransfer?.bankConfirmedAt ?? null,
        bankConfirmedBy: existingTransfer?.bankConfirmedBy ?? null,
        note: "Payout Stripe " + payout.status,
      };
      if (existingTransfer) {
        await db
          .update(schema.paymentLedger)
          .set(transferValues)
          .where(eq(schema.paymentLedger.id, existingTransfer.id));
      } else {
        await db.insert(schema.paymentLedger).values(transferValues);
      }
      for (const tx of payout.transactions) {
        if ((tx.type === "charge" || tx.type === "payment") && tx.chargeId) {
          const paiement = await db
            .select()
            .from(schema.paymentLedger)
            .where(
              and(
                eq(schema.paymentLedger.kind, "paiement"),
                eq(schema.paymentLedger.stripeChargeId, tx.chargeId),
              ),
            )
            .get();
          if (paiement) {
            await db
              .update(schema.paymentLedger)
              .set({
                stripePayoutId: payout.id,
                transferAt: new Date(payout.createdTs * 1000),
                depositAt: payout.arrivalTs
                  ? new Date(payout.arrivalTs * 1000)
                  : null,
              })
              .where(eq(schema.paymentLedger.id, paiement.id));
          }
        } else if (tx.type === "refund" && tx.sourceId) {
          const already = await db
            .select()
            .from(schema.paymentLedger)
            .where(
              and(
                eq(schema.paymentLedger.kind, "remboursement"),
                eq(schema.paymentLedger.stripeRefundId, tx.sourceId),
              ),
            )
            .get();
          if (!already) {
            let orderId: number | null = null;
            if (tx.chargeId) {
              const paiement = await db
                .select()
                .from(schema.paymentLedger)
                .where(
                  and(
                    eq(schema.paymentLedger.kind, "paiement"),
                    eq(schema.paymentLedger.stripeChargeId, tx.chargeId),
                  ),
                )
                .get();
              orderId = paiement?.orderId ?? null;
            }
            await db.insert(schema.paymentLedger).values({
              orderId,
              kind: "remboursement",
              stripePaymentIntentId: null,
              stripeChargeId: tx.chargeId,
              stripeRefundId: tx.sourceId,
              stripePayoutId: payout.id,
              amountCents: -Math.abs(tx.amountCents),
              feeCents: 0,
              saleAt: null,
              collectedAt: null,
              refundAt: new Date(tx.createdTs * 1000),
              transferAt: new Date(payout.createdTs * 1000),
              depositAt: payout.arrivalTs
                ? new Date(payout.arrivalTs * 1000)
                : null,
              bankConfirmedAt: null,
              bankConfirmedBy: null,
              note: "Remboursement Stripe",
            });
          }
        } else if (
          tx.type === "adjustment" ||
          tx.type === "stripe_fee" ||
          tx.type === "payout_failure"
        ) {
          const fingerprint = closingFingerprint([
            payout.id,
            tx.id,
            tx.type,
            String(tx.amountCents),
          ]);
          const already = await db
            .select()
            .from(schema.paymentLedger)
            .where(
              and(
                eq(schema.paymentLedger.kind, "ajustement"),
                eq(schema.paymentLedger.note, "Stripe:" + fingerprint),
              ),
            )
            .get();
          if (!already) {
            await db.insert(schema.paymentLedger).values({
              orderId: null,
              kind: "ajustement",
              stripePaymentIntentId: null,
              stripeChargeId: null,
              stripeRefundId: null,
              stripePayoutId: payout.id,
              amountCents: tx.amountCents,
              feeCents: 0,
              saleAt: null,
              collectedAt: new Date(tx.createdTs * 1000),
              refundAt: null,
              transferAt: new Date(payout.createdTs * 1000),
              depositAt: null,
              bankConfirmedAt: null,
              bankConfirmedBy: null,
              note: "Stripe:" + fingerprint,
            });
          }
        }
      }
    }
  }
  return { available, feesUpdated, payoutsSeen };
}

// Traduce las cifras del cierre a los argumentos del PDF
// genérico (privileged.renderClosingPdf): mismas definiciones
// que el Excel, en francés, sin «TOTAL NET».
function closingPdfArgs(
  data: ClosingData,
  meta: {
    closingNumber: string;
    version: number;
    statusLabel: string;
    generatedAt: number;
    company: CompanyRow;
    branch: string;
  },
): ClosingPdfArgs {
  const f = data.figures;
  const row = (
    label: string,
    cents: number | null,
    opts: { bold?: boolean; text?: string; dim?: boolean } = {},
  ): ClosingPdfRow => ({
    label,
    cents,
    text: opts.text ?? null,
    bold: opts.bold ?? false,
    dim: opts.dim ?? false,
    indent: false,
  });
  const pendingLines: string[] = [];
  if (f.pendings.paiementsNonConfirmes > 0) {
    pendingLines.push(
      f.pendings.paiementsNonConfirmes +
        " paiement(s) en attente de confirmation",
    );
  }
  if (f.pendings.commissionsManquantes > 0) {
    pendingLines.push(
      f.pendings.commissionsManquantes + " commission(s) Stripe manquante(s)",
    );
  }
  if (f.pendings.coutsManquants > 0) {
    pendingLines.push(
      f.pendings.coutsManquants + " coût(s) de livraison Exprés en attente",
    );
  }
  if (f.pendings.facturesAReviser > 0) {
    pendingLines.push(f.pendings.facturesAReviser + " facture(s) à réviser");
  }
  if (f.pendings.chargesNonLiees > 0) {
    pendingLines.push(
      f.pendings.chargesNonLiees + " charge(s) Uber sans commande liée",
    );
  }
  if (f.pendings.transfertsNonConfirmes > 0) {
    pendingLines.push(
      f.pendings.transfertsNonConfirmes +
        " transfert(s) sans confirmation bancaire",
    );
  }
  if (f.pendings.configIncomplete) {
    pendingLines.push("Numéros d'entreprise incomplets (Non configuré)");
  }
  if (f.pendings.paieManquante) {
    pendingLines.push("Paie des livreurs propres non enregistrée");
  }
  const sections: ClosingPdfArgs["sections"] = [
    {
      title: "Ventes de nourriture",
      rows: [
        row("Ventes avant remises", f.nourriture.avantRemises),
        row("Remises — coupons", -f.nourriture.remisesCoupons),
        row("Remises — bienvenue 30 %", -f.nourriture.remisesBienvenue),
        row("Remises — autres", -f.nourriture.remisesAutres),
        row(
          "Retours de produits (taxes incluses)",
          -f.nourriture.remboursementsProduits,
        ),
        row("Ventes nettes avant taxes", f.nourriture.nettesAvantTaxes, {
          bold: true,
        }),
      ],
    },
    {
      title: "Livraison et autres frais",
      rows: [
        row("Livraison facturée aux clients", f.livraison.facturee),
        row("Frais de service", f.livraison.fraisService),
      ],
    },
    {
      title: "Taxes",
      rows: [
        row("TPS facturée", f.taxes.tpsFacturee),
        row("TPS retournée", -f.taxes.tpsRetournee),
        row("TPS nette", f.taxes.tpsNette, { bold: true }),
        row("TVQ facturée", f.taxes.tvqFacturee),
        row("TVQ retournée", -f.taxes.tvqRetournee),
        row("TVQ nette", f.taxes.tvqNette, { bold: true }),
      ],
    },
    {
      title: "Pourboires",
      rows: [row("Pourboires reçus", f.pourboires)],
    },
    {
      title: "Crédits Mariachi 3 %",
      rows: [
        row("Solde initial", f.credits.soldeInitial),
        row("Crédits accordés", f.credits.accordes),
        row("Crédits utilisés", -f.credits.utilises),
        row("Crédits renversés (retours et reprises)", f.credits.renverses),
        row("Ajustements manuels", f.credits.ajustementsManuels),
        row("Solde final", f.credits.soldeFinal, { bold: true }),
      ],
    },
    {
      title: "Encaissements",
      rows: [
        row(
          "Carte en ligne confirmée (" +
            f.encaissements.carteEnLigneCommandes +
            " commandes)",
          f.encaissements.carteEnLigne,
        ),
        row(
          "Cueillette encaissée (espèces/carte au comptoir)",
          f.encaissements.cueilletteEncaisse,
        ),
        row(
          "Cueillette à encaisser (" +
            f.encaissements.cueilletteCommandes +
            " commandes)",
          f.encaissements.cueilletteAEncaisser,
        ),
        row(
          "Paiement en attente de confirmation (" +
            f.encaissements.enAttenteCommandes +
            " commandes)",
          f.encaissements.enAttenteConfirmation,
        ),
        row("Payé avec le Crédit Mariachi", f.encaissements.creditMariachi),
        row(
          "Remboursements — articles",
          -f.encaissements.remboursementsArticles,
        ),
        row(
          "Remboursements — différences de changement",
          -f.encaissements.remboursementsDifferences,
        ),
        row(
          "Remboursements — complets",
          -f.encaissements.remboursementsComplets,
        ),
        row("Encaissement net", f.encaissements.encaissementNet, {
          bold: true,
        }),
      ],
    },
    {
      title: "Frais de livraison",
      rows: [
        row(
          "Uber Direct — livraisons (" + f.fraisLivraison.uber.livraisons + ")",
          null,
        ),
        row("Uber Direct — facturé aux clients", f.fraisLivraison.uber.facturee),
        row("Uber Direct — coût confirmé", -f.fraisLivraison.uber.coutConfirme),
        row(
          "Uber Direct — différence (livraisons avec coût confirmé seulement)",
          f.fraisLivraison.uber.difference,
          { bold: true },
        ),
        row(
          "Uber Direct — coûts en attente (" +
            f.fraisLivraison.uber.coutsEnAttente +
            ")",
          null,
          { text: "En attente" },
        ),
        row(
          "Uber Direct — frais d'annulation (" +
            f.fraisLivraison.uber.annulations +
            ")",
          -f.fraisLivraison.uber.fraisAnnulation,
        ),
        row(
          "Reparto propio — livraisons (" +
            f.fraisLivraison.propre.livraisons +
            ")",
          null,
        ),
        row(
          "Reparto propio — facturé aux clients",
          f.fraisLivraison.propre.facturee,
        ),
        f.fraisLivraison.propre.paieEnregistree
          ? row(
              "Reparto propio — paie enregistrée",
              -f.fraisLivraison.propre.coutConfirme,
            )
          : row("Reparto propio — paie", null, { text: "En attente" }),
        row(
          "Reparto propio — différence",
          f.fraisLivraison.propre.paieEnregistree
            ? f.fraisLivraison.propre.difference
            : null,
          { bold: true },
        ),
      ],
    },
    {
      title: "Stripe et banque",
      rows: f.stripeBanque.disponible
        ? [
            row("Commissions vérifiées", -f.stripeBanque.commissionsVerifiees),
            row(
              "Commissions en attente (" +
                f.stripeBanque.commissionsEnAttenteCommandes +
                " commandes)",
              null,
              { text: "En attente" },
            ),
            row("Ajustements Stripe", f.stripeBanque.ajustements),
            row("Transferts envoyés (payouts)", f.stripeBanque.transfertsEnvoyes),
            row("Dépôts confirmés (banque)", f.stripeBanque.depotsConfirmes),
            row("Solde en attente de dépôt", f.stripeBanque.soldeEnAttente, {
              bold: true,
            }),
            row(
              "Encaissé non encore transféré",
              f.stripeBanque.encaisseNonTransfere,
            ),
          ]
        : [
            row(
              "Données Stripe (connexion requise au moment de la génération)",
              null,
              { text: "Non disponible" },
            ),
            row(
              "Commissions déjà connues : voir le détail Excel",
              -f.stripeBanque.commissionsVerifiees,
            ),
          ],
    },
  ];
  const year = Number(data.periodStart.slice(0, 4));
  const month = Number(data.periodStart.slice(5, 7));
  const isConsolidated = meta.branch === CLOSING_CONSOLIDATED_BRANCH;
  return {
    companyName: meta.company.legalName,
    branchTitle: isConsolidated
      ? "Toutes les succursales"
      : statementShortBranchName(meta.branch),
    branchAddressLine:
      meta.company.address ||
      (isConsolidated
        ? data.snapshot.scopeBranches.join(" · ")
        : meta.branch + ", Montréal, Québec, Canada"),
    taxLines: [
      "NEQ : " + (meta.company.neq || "Non configuré"),
      "TPS : " + (meta.company.tpsNumber || "Non configuré"),
      "TVQ : " + (meta.company.tvqNumber || "Non configuré"),
    ],
    closingNumber: meta.closingNumber,
    versionLabel: "Version " + meta.version,
    statusLabel: meta.statusLabel,
    periodLabel:
      (MONTH_NAMES_I18N.fr[month - 1] ?? "") +
      " " +
      year +
      " (" +
      data.periodStart +
      " au " +
      data.periodEnd +
      ")",
    generatedLabel:
      torontoDateString(new Date(meta.generatedAt)) +
      " à " +
      torontoTimeString(new Date(meta.generatedAt)),
    criterionLabel: CLOSING_CRITERION_LABEL_FR,
    provisional: data.figures.provisoire,
    pendingLines,
    sections,
    totalFactureCents: data.figures.totalFacture,
    days: data.figures.days.map((day) => ({
      label: day.date,
      commandes: day.commandes,
      facture: day.facture,
      remboursements: day.remboursements,
      net: day.net,
    })),
    notes: [
      "Les commandes ne conservent pas la raison sociale : celle-ci est assignée par la configuration en vigueur au moment de la clôture (Portal, section Reportes, Cierre mensual).",
      "Aucune connexion Clover : une vente marquée «aussi dans Clover» est comptée une seule fois, ici.",
      "«Transfert envoyé» (Stripe) ne veut pas dire «dépôt confirmé» (banque) : seuls les transferts confirmés manuellement comptent comme dépôts.",
      "Les remboursements et dépôts d'autres mois liés à des commandes de ce période apparaissent comme mouvements du mois où ils ont lieu, sans répéter la vente.",
    ],
  };
}


// Genera y guarda una versión NUEVA e inmutable del cierre de
// un alcance (sucursal o consolidado): foto de cifras, PDF y
// Excel quedan guardados como blobs; ninguna versión se
// sobrescribe. Si ya existe una versión APROBADA para el
// alcance, la regeneración exige un motivo y queda registrada
// en el diario de ajustes de la versión aprobada.
async function generateClosingVersion(
  ctx: Ctx,
  args: {
    year: number;
    month: number;
    companyId: number;
    branch: string;
    actor: string;
    reason?: string;
  },
): Promise<{
  closingId: number;
  version: number;
  provisoire: boolean;
  closingNumber: string;
}> {
  const db = ctx.db<typeof schema>();
  const { companies, branchesByCompany } = await ensureClosingCompanies(ctx);
  const company = companies.find((c) => c.id === args.companyId);
  if (!company) throw new Error("Empresa no encontrada.");
  const companyBranches = branchesByCompany.get(company.id) ?? [];
  const scopeBranches =
    args.branch === CLOSING_CONSOLIDATED_BRANCH
      ? companyBranches
      : [args.branch];
  if (
    args.branch !== CLOSING_CONSOLIDATED_BRANCH &&
    !companyBranches.includes(args.branch)
  ) {
    throw new Error("Esa sucursal no pertenece a la empresa elegida.");
  }
  const existing = await db
    .select()
    .from(schema.monthlyClosings)
    .where(
      and(
        eq(schema.monthlyClosings.year, args.year),
        eq(schema.monthlyClosings.month, args.month),
        eq(schema.monthlyClosings.companyId, company.id),
        eq(schema.monthlyClosings.branch, args.branch),
      ),
    );
  const approved = existing.find((row) => row.status === "approuve");
  const reason = (args.reason ?? "").trim();
  if (approved && !reason) {
    throw new Error(
      "Ya existe una versión aprobada de este cierre: indica el motivo del ajuste para generar una nueva versión.",
    );
  }
  const version = existing.reduce((max, row) => Math.max(max, row.version), 0) + 1;
  const sync = await syncClosingStripeData(ctx, {
    year: args.year,
    month: args.month,
    branches: scopeBranches,
  });
  const data = await buildClosingData(ctx, {
    year: args.year,
    month: args.month,
    company,
    companyBranches,
    branch: args.branch,
    stripeAvailable: sync.available,
  });
  const closingNumber = closingNumberFor(args.year, args.month, args.branch);
  const now = Date.now();
  const pdfArgs = closingPdfArgs(data, {
    closingNumber,
    version,
    statusLabel: "Brouillon",
    generatedAt: now,
    company,
    branch: args.branch,
  });
  const pdf = await renderClosingPdf(ctx, pdfArgs);
  const workbook = await renderClosingWorkbook(ctx, {
    sheets: [
      { name: "Résumé", rows: data.sheets.resume },
      { name: "Commandes", rows: data.sheets.commandes },
      { name: "Livraisons", rows: data.sheets.livraisons },
      {
        name: "Remboursements et ajustements",
        rows: data.sheets.remboursements,
      },
      { name: "Encaissements et dépôts", rows: data.sheets.encaissements },
      { name: "Crédits Mariachi", rows: data.sheets.credits },
      { name: "À réviser", rows: data.sheets.aReviser },
    ],
  });
  const suffix =
    args.branch === CLOSING_CONSOLIDATED_BRANCH
      ? "conso"
      : statementBranchCode(args.branch).toLowerCase();
  const pdfKey =
    "closings/" + closingNumber + "-" + suffix + "-v" + version + ".pdf";
  await ctx.blobs.put(pdfKey, Buffer.from(pdf.dataBase64, "base64"), {
    contentType: "application/pdf",
  });
  const xlsxKey =
    "closings/" + closingNumber + "-" + suffix + "-v" + version + ".xlsx";
  await ctx.blobs.put(xlsxKey, Buffer.from(workbook.dataBase64, "base64"), {
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const inserted = await db
    .insert(schema.monthlyClosings)
    .values({
      year: args.year,
      month: args.month,
      companyId: company.id,
      branch: args.branch,
      version,
      status: "brouillon",
      provisional: data.figures.provisoire ? 1 : 0,
      closingNumber,
      criterion: CLOSING_CRITERION,
      companySnapshotJson: JSON.stringify(data.snapshot),
      figuresJson: JSON.stringify(data.figures),
      pdfBlobKey: pdfKey,
      xlsxBlobKey: xlsxKey,
      generatedAt: new Date(now),
      approvedAt: null,
      approvedBy: null,
    })
    .returning({ id: schema.monthlyClosings.id });
  const closingId = inserted[0]?.id;
  if (closingId == null) throw new Error("No se pudo guardar el cierre.");
  if (approved && reason) {
    await db.insert(schema.closingAdjustments).values({
      closingId: approved.id,
      reason,
      actor: args.actor,
      createdAt: new Date(now),
    });
  }
  return {
    closingId,
    version,
    provisoire: data.figures.provisoire,
    closingNumber,
  };
}

// Automatización mensual: para cada mes terminado con pedidos,
// genera el borrador del cierre (v1) de cada empresa y alcance
// que aún no tenga NINGUNA versión, junto al relevé (que sigue
// igual). Nunca regenera ni aprueba sola.
export async function runMonthlyClosingsAutomation(ctx: Ctx): Promise<void> {
  try {
    const db = ctx.db<typeof schema>();
    const nowParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const nowYear = Number(
      nowParts.find((part) => part.type === "year")?.value ?? "0",
    );
    const nowMonth = Number(
      nowParts.find((part) => part.type === "month")?.value ?? "0",
    );
    const earliestRow = await db
      .select({ createdAt: schema.orders.createdAt })
      .from(schema.orders)
      .orderBy(asc(schema.orders.createdAt))
      .limit(1)
      .get();
    if (!earliestRow) return;
    const firstParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date(earliestRow.createdAt));
    let year = Number(
      firstParts.find((part) => part.type === "year")?.value ?? "0",
    );
    let month = Number(
      firstParts.find((part) => part.type === "month")?.value ?? "0",
    );
    const { companies, branchesByCompany } = await ensureClosingCompanies(ctx);
    while (year < nowYear || (year === nowYear && month < nowMonth)) {
      const monthOrders = await db
        .select({ id: schema.orders.id })
        .from(schema.orders)
        .where(
          and(
            gte(
              schema.orders.createdAt,
              torontoDayStartUtc(reportDateString(year, month, 1)),
            ),
            lt(
              schema.orders.createdAt,
              torontoDayStartUtc(
                reportDateString(
                  month === 12 ? year + 1 : year,
                  month === 12 ? 1 : month + 1,
                  1,
                ),
              ),
            ),
          ),
        )
        .limit(1);
      if (monthOrders.length > 0) {
        for (const company of companies) {
          const companyBranches = branchesByCompany.get(company.id) ?? [];
          for (const branch of [
            ...companyBranches,
            CLOSING_CONSOLIDATED_BRANCH,
          ]) {
            const existing = await db
              .select({ id: schema.monthlyClosings.id })
              .from(schema.monthlyClosings)
              .where(
                and(
                  eq(schema.monthlyClosings.year, year),
                  eq(schema.monthlyClosings.month, month),
                  eq(schema.monthlyClosings.companyId, company.id),
                  eq(schema.monthlyClosings.branch, branch),
                ),
              )
              .limit(1);
            if (existing.length === 0) {
              await generateClosingVersion(ctx, {
                year,
                month,
                companyId: company.id,
                branch,
                actor: "automatique",
              });
            }
          }
        }
      }
      if (month === 12) {
        month = 1;
        year += 1;
      } else {
        month += 1;
      }
    }
  } catch (error) {
    console.error("[closings] automation failed", error);
  }
}

// ---------- Importación CSV de Uber Direct ----------
// Parser tolerante: comillas, separador coma/punto y coma/
// tabulador, saltos CRLF. Las columnas se detectan por el
// encabezado en tiempo de corrida (delivery id, monto, taxes,
// tipo, descripción); lo que no se puede ligar con certeza
// queda sin pedido y cae en la lista de enlace manual.
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, "");
  // El separador se decide por la primera línea fuera de comillas.
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes(";")
    ? ";"
    : firstLine.includes("\t")
      ? "\t"
      : ",";
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

function parseCsvAmountCents(raw: string): number | null {
  let value = raw.trim().replace(/[$\s]/g, "");
  if (!value) return null;
  let negative = false;
  if (value.startsWith("(") && value.endsWith(")")) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (value.startsWith("-")) {
    negative = true;
    value = value.slice(1);
  }
  // «1 234,56» (fr) o «1,234.56» (en): si hay coma y punto, el
  // último es el decimal; si solo hay coma, es el decimal.
  if (value.includes(",") && value.includes(".")) {
    if (value.lastIndexOf(",") > value.lastIndexOf(".")) {
      value = value.replace(/\./g, "").replace(",", ".");
    } else {
      value = value.replace(/,/g, "");
    }
  } else if (value.includes(",")) {
    value = value.replace(",", ".");
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100) * (negative ? -1 : 1);
}

interface ParsedUberCharge {
  deliveryId: string;
  description: string;
  amountCents: number;
  taxCents: number;
  chargeType: "livraison" | "annulation" | "ajustement";
  fingerprint: string;
}

function parseUberCsvCharges(csvText: string): ParsedUberCharge[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];
  const header = rows[0]!.map((cell) => cell.trim().toLowerCase());
  const findCol = (needles: string[]): number =>
    header.findIndex((cell) =>
      needles.some((needle) => cell.includes(needle)),
    );
  const deliveryCol = findCol(["delivery id", "delivery_id", "deliveryid", "id de livraison", "uuid"]);
  const amountCol = findCol(["amount", "fee", "cost", "montant", "coût", "cout", "total"]);
  const taxCol = findCol(["tax", "tps", "tvq", "taxe"]);
  const typeCol = findCol(["type", "category", "catégorie"]);
  const descCol = findCol(["description", "detail", "détail", "note"]);
  const idCol = deliveryCol >= 0 ? deliveryCol : 0;
  const parsed: ParsedUberCharge[] = [];
  for (const row of rows.slice(1)) {
    const deliveryId = (row[idCol] ?? "").trim();
    const description = descCol >= 0 ? (row[descCol] ?? "").trim() : "";
    if (!deliveryId && /total/i.test(description)) continue; // fila resumen
    if (!deliveryId && !description) continue;
    const amount =
      amountCol >= 0 ? parseCsvAmountCents(row[amountCol] ?? "") : null;
    if (amount == null) continue;
    const tax =
      taxCol >= 0 ? (parseCsvAmountCents(row[taxCol] ?? "") ?? 0) : 0;
    const typeText = (
      (typeCol >= 0 ? (row[typeCol] ?? "") : "") +
      " " +
      description
    ).toLowerCase();
    const chargeType: ParsedUberCharge["chargeType"] =
      typeText.includes("cancel") || typeText.includes("annul")
        ? "annulation"
        : typeText.includes("adjust") || typeText.includes("ajust")
          ? "ajustement"
          : "livraison";
    parsed.push({
      deliveryId,
      description,
      amountCents: amount,
      taxCents: tax,
      chargeType,
      fingerprint: closingFingerprint([
        deliveryId,
        chargeType,
        String(amount),
        String(tax),
        description,
      ]),
    });
  }
  return parsed;
}

// Importa los cargos parseados a una factura (creada por
// referencia si no existe): idempotente por (factura,
// huella) — reimportar el mismo archivo no duplica nada.
async function importUberCharges(
  ctx: Ctx,
  args: {
    reference: string;
    issuerName: string;
    companyId: number | null;
    charges: ParsedUberCharge[];
    declaredTotalCents?: number;
  },
): Promise<{
  invoiceId: number;
  created: number;
  duplicates: number;
  linked: number;
  unlinked: number;
  status: string;
}> {
  const db = ctx.db<typeof schema>();
  let invoice = await db
    .select()
    .from(schema.uberInvoices)
    .where(eq(schema.uberInvoices.reference, args.reference))
    .get();
  if (!invoice) {
    const total =
      args.declaredTotalCents ??
      args.charges.reduce(
        (acc, ch) => acc + ch.amountCents + ch.taxCents,
        0,
      );
    const inserted = await db
      .insert(schema.uberInvoices)
      .values({
        reference: args.reference,
        issuerName: args.issuerName,
        companyId: args.companyId,
        periodStart: "",
        periodEnd: "",
        totalCents: total,
        taxCents: args.charges.reduce((acc, ch) => acc + ch.taxCents, 0),
        fileBlobKey: null,
        fileName: "",
        source: "csv",
        status: "ok",
        reviewReason: "",
      })
      .returning();
    invoice = inserted[0]!;
  }
  let created = 0;
  let duplicates = 0;
  let linked = 0;
  for (const charge of args.charges) {
    const existing = await db
      .select()
      .from(schema.uberInvoiceCharges)
      .where(
        and(
          eq(schema.uberInvoiceCharges.invoiceId, invoice.id),
          eq(schema.uberInvoiceCharges.fingerprint, charge.fingerprint),
        ),
      )
      .get();
    if (existing) {
      duplicates += 1;
      continue;
    }
    let orderId: number | null = null;
    if (charge.deliveryId) {
      const order = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.uberDeliveryId, charge.deliveryId))
        .get();
      orderId = order?.id ?? null;
    }
    if (orderId != null) linked += 1;
    await db.insert(schema.uberInvoiceCharges).values({
      invoiceId: invoice.id,
      fingerprint: charge.fingerprint,
      uberDeliveryId: charge.deliveryId,
      description: charge.description,
      chargeType: charge.chargeType,
      amountCents: charge.amountCents,
      taxCents: charge.taxCents,
      orderId,
    });
    created += 1;
  }
  await refreshUberInvoiceStatus(ctx, invoice.id);
  const refreshed = await db
    .select()
    .from(schema.uberInvoices)
    .where(eq(schema.uberInvoices.id, invoice.id))
    .get();
  const totalCharges = await db
    .select()
    .from(schema.uberInvoiceCharges)
    .where(eq(schema.uberInvoiceCharges.invoiceId, invoice.id));
  return {
    invoiceId: invoice.id,
    created,
    duplicates,
    linked,
    unlinked: totalCharges.filter((ch) => ch.orderId == null).length,
    status: refreshed?.status ?? "ok",
  };
}

// ---------- Marketing: portada de Inicio y promociones ----------
//
// La sección «Marketing» del Portal manda en lo que el cliente ve al
// abrir la app, estilo las apps grandes de delivery: el logotipo de
// la empresa en el encabezado de Inicio, el banner grande de portada
// (foto, título y subtítulo que el dueño cambia cuando quiere), los
// platillos destacados de «Los favoritos» y el banner de oferta del
// final de Inicio; la sección «Promociones» guarda los cupones de
// descuento (porcentaje — en todo el pedido o solo en los platillos
// elegidos — o 2×1) que el cliente escribe en el carrito o toca en
// Inicio. El contenido vive en
// `site_settings` (una sola fila) y los cupones en `promotions`; la
// vista del cliente lo lee todo con `getSiteContent`.

const DEFAULT_HERO_TITLE = "Combo de 6 tacos + bebida";
const DEFAULT_HERO_SUBTITLE =
  "Arma tu combo con tus carnes favoritas. El sabor de México en Montréal.";

type SiteSettingsRow = typeof schema.siteSettings.$inferSelect;
type PromotionRow = typeof schema.promotions.$inferSelect;

const moneyText = (cents: number) => "$" + (cents / 100).toFixed(2);

// Lee la fila única del contenido de Marketing; la primera vez la
// crea con los textos por defecto (la portada de siempre).
async function loadSiteSettings(ctx: Ctx): Promise<SiteSettingsRow> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.siteSettings).limit(1);
  const existing = rows[0];
  if (existing) return existing;
  try {
    const inserted = await db
      .insert(schema.siteSettings)
      .values({
        heroTitle: DEFAULT_HERO_TITLE,
        heroSubtitle: DEFAULT_HERO_SUBTITLE,
        popularKeysJson: "[]",
        updatedAt: new Date(),
      })
      .returning();
    if (inserted[0]) return inserted[0];
  } catch {
    // Otra petición la creó al mismo tiempo: se lee la que haya.
  }
  const again = await db.select().from(schema.siteSettings).limit(1);
  const row = again[0];
  if (!row) throw new Error("No se pudo cargar el contenido de Marketing.");
  return row;
}

function parsePopularKeys(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === "string");
  } catch {
    return [];
  }
}


// Descripción corta y honesta de un cupón: la misma en Inicio, en el
// carrito y en el Portal (qué descuenta, en qué platillos y desde
// qué monto aplica), en el idioma que está viendo quien la pide.
// Un porcentaje con platillos elegidos lo dice: el descuento es
// sobre esos platillos, no sobre todo el pedido.
function describePromotion(
  promo: Pick<
    PromotionRow,
    "kind" | "percent" | "buyQty" | "getQty" | "minSubtotal"
  >,
  itemName: string | null,
  scopedNames: string[] = [],
  lang: Lang = "fr",
): string {
  return promotionDescription(lang, promo, itemName, scopedNames, moneyText);
}

const publicPromotionSchema = z.object({
  code: z.string(),
  kind: z.string(),
  percent: z.number(),
  itemKey: z.string().nullable(),
  itemName: z.string().nullable(),
  // Platillos a los que aplica un porcentaje (vacío = todo el
  // pedido) y sus nombres, para anunciar el precio rebajado en cada
  // platillo del menú y explicarlo en el carrito.
  itemKeys: z.array(z.string()),
  itemNames: z.array(z.string()),
  buyQty: z.number(),
  getQty: z.number(),
  minSubtotal: z.number(),
  description: z.string(),
});

const adminPromotionSchema = publicPromotionSchema.extend({
  id: z.number(),
  active: z.boolean(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  createdAt: z.string(),
});

// Claves de platillos guardadas en JSON (las del alcance de un
// porcentaje). JSON dañado o claves que ya no están en el menú se
// descartan al leer: la promoción sigue aplicando a lo que quede.
function parsePromoItemKeys(json: string): string[] {
  return parsePopularKeys(json);
}

async function toPublicPromotion(
  ctx: Ctx,
  row: PromotionRow,
  lang: Lang = "fr",
): Promise<z.infer<typeof publicPromotionSchema>> {
  const itemKeys =
    row.kind === PROMO_KIND_PERCENT
      ? parsePromoItemKeys(row.itemKeysJson)
      : [];
  let itemName: string | null = null;
  let itemNames: string[] = [];
  if (row.itemKey || itemKeys.length > 0) {
    const rows = await loadMenuRows(ctx);
    const nameOf = (key: string) =>
      rows.find((menuRow) => menuRow.itemKey === key)?.name ?? null;
    itemName = row.itemKey ? nameOf(row.itemKey) : null;
    itemNames = itemKeys
      .map((key) => nameOf(key))
      .filter((name): name is string => name != null);
  }
  return {
    code: row.code,
    kind: row.kind,
    percent: row.percent,
    itemKey: row.itemKey,
    itemName,
    itemKeys,
    itemNames,
    buyQty: row.buyQty,
    getQty: row.getQty,
    minSubtotal: row.minSubtotal,
    description: describePromotion(row, itemName, itemNames, lang),
  };
}

async function toAdminPromotion(
  ctx: Ctx,
  row: PromotionRow,
  lang: Lang = "fr",
): Promise<z.infer<typeof adminPromotionSchema>> {
  return {
    ...(await toPublicPromotion(ctx, row, lang)),
    id: row.id,
    active: row.active === 1,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

// Portada del carrusel de Inicio (una fila de hero_slides). Los
// textos del dueño se muestran tal como los escribió, sin traducir.
const heroSlideSchema = z.object({
  id: z.number(),
  position: z.number(),
  imageUrl: z.string().nullable(),
  title: z.string(),
  subtitle: z.string(),
  itemKey: z.string().nullable(),
  active: z.boolean(),
});

type HeroSlideRow = typeof schema.heroSlides.$inferSelect;

async function toHeroSlide(
  ctx: Ctx,
  row: HeroSlideRow,
  options: { displayPhotos?: boolean } = {},
): Promise<z.infer<typeof heroSlideSchema>> {
  return {
    id: row.id,
    position: row.position,
    // La lista pública sirve la versión de exhibición (liviana);
    // el Portal sigue viendo el original (ver images.ts).
    imageUrl: row.imageBlobKey
      ? options.displayPhotos
        ? await customerPhotoUrl(ctx, row.imageBlobKey)
        : await ctx.blobs.getUrl(row.imageBlobKey)
      : null,
    title: row.title,
    subtitle: row.subtitle,
    itemKey: row.itemKey,
    active: row.active === 1,
  };
}

// Las portadas se guardan en orden 1, 2, 3… sin huecos; al borrar o
// reordenar se vuelve a numerar.
async function renumberHeroSlides(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.heroSlides)
    .orderBy(asc(schema.heroSlides.position), asc(schema.heroSlides.id));
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.position !== i + 1) {
      await db
        .update(schema.heroSlides)
        .set({ position: i + 1, updatedAt: new Date() })
        .where(eq(schema.heroSlides.id, row.id));
    }
  }
}

async function listHeroSlideRows(
  ctx: Ctx,
  onlyActive: boolean,
): Promise<HeroSlideRow[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.heroSlides)
    .orderBy(asc(schema.heroSlides.position), asc(schema.heroSlides.id));
  return onlyActive ? rows.filter((row) => row.active === 1) : rows;
}

async function validateHeroSlideItemKey(
  ctx: Ctx,
  itemKey: string | null,
): Promise<void> {
  if (!itemKey) return;
  const rows = await loadMenuRows(ctx);
  if (!rows.some((row) => row.itemKey === itemKey)) {
    throw new Error("El platillo de la portada ya no está en el menú.");
  }
}

// Campos que el dueño edita de una portada (crear o editar): título,
// subtítulo y platillo opcional. La foto se sube aparte con
// setHeroSlideImage, como las demás fotos del Portal.
const heroSlideInputSchema = z.object({
  staffToken: z.string().min(1).max(200).optional(),
  title: z.string().trim().min(1).max(80),
  subtitle: z.string().trim().max(140).default(""),
  itemKey: z.string().max(80).nullable().default(null),
});

async function findPromotionByCode(
  ctx: Ctx,
  code: string,
): Promise<PromotionRow | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.promotions)
    .where(eq(schema.promotions.code, code))
    .limit(1);
  return rows[0];
}

// Por qué un cupón no aplica ahora mismo (null = sí aplica). Sin
// subtotal (carrito vacío o consulta general) solo se revisan el
// estado y la vigencia.
function promotionProblem(
  promo: PromotionRow,
  subtotal?: number,
  lang: Lang = "fr",
): string | null {
  if (promo.active !== 1) {
    return translate(lang, "El cupón «{code}» no está activo ahora.", {
      code: promo.code,
    });
  }
  const now = Date.now();
  if (promo.startsAt && promo.startsAt.getTime() > now) {
    return translate(
      lang,
      "El cupón «{code}» todavía no empieza: estará vigente desde el {date}.",
      {
        code: promo.code,
        date: promo.startsAt.toLocaleDateString(localeFor(lang), {
          day: "numeric",
          month: "long",
          timeZone: PICKUP_TIMEZONE,
        }),
      },
    );
  }
  if (promo.endsAt && promo.endsAt.getTime() < now) {
    return translate(lang, "El cupón «{code}» ya venció.", {
      code: promo.code,
    });
  }
  if (subtotal != null && promo.minSubtotal > 0 && subtotal < promo.minSubtotal) {
    return translate(
      lang,
      "El cupón «{code}» aplica en pedidos desde {min} y tu subtotal es {subtotal}.",
      {
        code: promo.code,
        min: moneyText(promo.minSubtotal),
        subtotal: moneyText(subtotal),
      },
    );
  }
  return null;
}

// ---------- Publicidad impresa: códigos únicos de un solo uso ----------

type PromoBatchRow = typeof schema.promoBatches.$inferSelect;
type PromoCodeRow = typeof schema.promoCodes.$inferSelect;

// Busca un código impreso por su texto, con su lote. Los códigos
// impresos viven aparte de las promociones genéricas y nunca se
// anuncian en público: solo aparecen aquí, cuando el cliente lo
// escribe en el carrito.
async function findUniquePromoCode(
  ctx: Ctx,
  code: string,
): Promise<{ code: PromoCodeRow; batch: PromoBatchRow } | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.promoCodes)
    .where(eq(schema.promoCodes.code, code))
    .limit(1);
  const codeRow = rows[0];
  if (!codeRow) return undefined;
  const batches = await db
    .select()
    .from(schema.promoBatches)
    .where(eq(schema.promoBatches.id, codeRow.batchId))
    .limit(1);
  const batch = batches[0];
  if (!batch) return undefined;
  return { code: codeRow, batch };
}

// Por qué un código impreso no aplica ahora mismo (null = sí
// aplica). El «ya fue utilizado» va primero: es la respuesta que el
// cliente necesita aunque el lote además esté apagado o vencido.
// Los demás mensajes son los mismos de las promociones genéricas.
function uniquePromoProblem(
  entry: { code: PromoCodeRow; batch: PromoBatchRow },
  subtotal?: number,
  lang: Lang = "fr",
): string | null {
  const { code, batch } = entry;
  if (code.usedOrderId != null) {
    return translate(lang, "Este código ya fue utilizado.");
  }
  if (batch.active !== 1) {
    return translate(lang, "El cupón «{code}» no está activo ahora.", {
      code: code.code,
    });
  }
  const now = Date.now();
  if (batch.startsAt && batch.startsAt.getTime() > now) {
    return translate(
      lang,
      "El cupón «{code}» todavía no empieza: estará vigente desde el {date}.",
      {
        code: code.code,
        date: batch.startsAt.toLocaleDateString(localeFor(lang), {
          day: "numeric",
          month: "long",
          timeZone: PICKUP_TIMEZONE,
        }),
      },
    );
  }
  if (batch.endsAt && batch.endsAt.getTime() < now) {
    return translate(lang, "El cupón «{code}» ya venció.", {
      code: code.code,
    });
  }
  if (subtotal != null && batch.minSubtotal > 0 && subtotal < batch.minSubtotal) {
    return translate(
      lang,
      "El cupón «{code}» aplica en pedidos desde {min} y tu subtotal es {subtotal}.",
      {
        code: code.code,
        min: moneyText(batch.minSubtotal),
        subtotal: moneyText(subtotal),
      },
    );
  }
  return null;
}

// Marca como usado el código impreso que trajo un pedido, ahora que
// el pedido quedó confirmado (al crearse si paga al recoger, o
// cuando el pago con tarjeta se confirma). La marca es atómica
// (UPDATE … WHERE used_order_id IS NULL): si otro pedido lo reclamó
// primero, se anota en el registro del servidor pero el pedido
// confirmado NO se toca — su descuento ya se otorgó al pagar. Nunca
// lanza: un fallo aquí no puede tumbar un pago ya confirmado.
export async function claimUniquePromoCode(
  ctx: Ctx,
  row: OrderRow,
): Promise<void> {
  try {
    const code = (row.couponCode ?? "").trim().toUpperCase();
    if (!code) return;
    // Si el texto también es una promoción genérica, el descuento
    // vino de ella (el resolver la prefiere siempre): no hay código
    // impreso que reclamar.
    if (await findPromotionByCode(ctx, code)) return;
    const entry = await findUniquePromoCode(ctx, code);
    if (!entry) return;
    if (entry.code.usedOrderId === row.id) return; // ya es de este pedido
    const db = ctx.db<typeof schema>();
    const updated = await db
      .update(schema.promoCodes)
      .set({ usedOrderId: row.id, usedAt: new Date() })
      .where(
        and(
          eq(schema.promoCodes.id, entry.code.id),
          isNull(schema.promoCodes.usedOrderId),
        ),
      )
      .returning();
    if (!updated[0]) {
      console.error(
        "El pedido #" +
          row.id +
          " traía el código impreso «" +
          code +
          "», pero otro pedido ya lo había reclamado: el código queda marcado como usado por el primer pedido y este conserva su descuento.",
      );
    }
  } catch (error) {
    console.error(
      "No se pudo marcar el código impreso del pedido #" + row.id + ":",
      error,
    );
  }
}

// Libera el código impreso de un solo uso que un pedido traía,
// cuando ese pedido se CANCELA sin cobrarse (o con reembolso
// completo): el código vuelve a estar disponible para que el
// cliente lo use en otro pedido, porque su descuento nunca se
// consumió en una venta. Espejo de claimUniquePromoCode; nunca
// lanza. La entrega exprés cancelada NO pasa por aquí: su cobro
// quedó en firme y el código se da por consumido.
export async function releaseUniquePromoCode(
  ctx: Ctx,
  row: OrderRow,
): Promise<void> {
  try {
    const code = (row.couponCode ?? "").trim().toUpperCase();
    if (!code) return;
    if (await findPromotionByCode(ctx, code)) return;
    const db = ctx.db<typeof schema>();
    await db
      .update(schema.promoCodes)
      .set({ usedOrderId: null, usedAt: null })
      .where(
        and(
          eq(schema.promoCodes.code, code),
          eq(schema.promoCodes.usedOrderId, row.id),
        ),
      );
  } catch (error) {
    console.error(
      "No se pudo liberar el código impreso del pedido #" + row.id + ":",
      error,
    );
  }
}

// Caracteres de la parte al azar de un código impreso: sin 0/O/1/I,
// que se confunden al leerlos de un papel.
const PROMO_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Resumen de un lote de publicidad impresa para el Portal: sus
// datos, cuántos códigos lleva usados de los generados y lo que los
// pedidos confirmados con sus códigos suman en ventas.
const promoBatchSummarySchema = z.object({
  id: z.number(),
  name: z.string(),
  percent: z.number(),
  minSubtotal: z.number(),
  cardText: z.string(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  active: z.boolean(),
  createdAt: z.string(),
  totalCodes: z.number(),
  usedCodes: z.number(),
  ordersCount: z.number(),
  salesCents: z.number(),
});

async function toPromoBatchSummary(
  ctx: Ctx,
  batch: PromoBatchRow,
): Promise<z.infer<typeof promoBatchSummarySchema>> {
  const db = ctx.db<typeof schema>();
  const codeRows = await db
    .select({
      id: schema.promoCodes.id,
      usedOrderId: schema.promoCodes.usedOrderId,
    })
    .from(schema.promoCodes)
    .where(eq(schema.promoCodes.batchId, batch.id));
  const usedOrderIds = codeRows
    .map((row) => row.usedOrderId)
    .filter((id): id is number => id != null);
  let salesCents = 0;
  if (usedOrderIds.length > 0) {
    const orderRows = await db
      .select({ total: schema.orders.total })
      .from(schema.orders)
      .where(inArray(schema.orders.id, usedOrderIds));
    salesCents = orderRows.reduce((sum, row) => sum + row.total, 0);
  }
  return {
    id: batch.id,
    name: batch.name,
    percent: batch.percent,
    minSubtotal: batch.minSubtotal,
    cardText: batch.cardText,
    startsAt: batch.startsAt ? batch.startsAt.toISOString() : null,
    endsAt: batch.endsAt ? batch.endsAt.toISOString() : null,
    active: batch.active === 1,
    createdAt: batch.createdAt.toISOString(),
    totalCodes: codeRows.length,
    usedCodes: usedOrderIds.length,
    ordersCount: usedOrderIds.length,
    salesCents,
  };
}

const siteContentSchema = z.object({
  heroTitle: z.string(),
  heroSubtitle: z.string(),
  heroItemKey: z.string().nullable(),
  heroImageUrl: z.string().nullable(),
  logoUrl: z.string().nullable(),
  popularKeys: z.array(z.string()),
  offer: z
    .object({
      badge: z.string(),
      title: z.string(),
      text: z.string(),
      itemKey: z.string().nullable(),
    })
    .nullable(),
  promotions: z.array(publicPromotionSchema),
  // Promedio real de las opiniones de los clientes (order_feedback):
  // se muestra junto a «Los favoritos». Sin opiniones, count = 0.
  rating: z.object({ average: z.number(), count: z.number() }),
});

// Arma el contenido público de Inicio: portada, logo, destacados,
// banner de oferta, los cupones que un cliente puede usar ahora
// (activos y dentro de su vigencia) y el promedio de opiniones.
async function buildSiteContent(
  ctx: Ctx,
  lang: Lang = "fr",
  options: { displayPhotos?: boolean } = {},
): Promise<z.infer<typeof siteContentSchema>> {
  const settings = await loadSiteSettings(ctx);
  const db = ctx.db<typeof schema>();
  const promoRows = await db
    .select()
    .from(schema.promotions)
    .where(eq(schema.promotions.active, 1))
    .orderBy(desc(schema.promotions.id));
  const now = Date.now();
  const visible = promoRows.filter(
    (row) =>
      (!row.startsAt || row.startsAt.getTime() <= now) &&
      (!row.endsAt || row.endsAt.getTime() >= now),
  );
  const promotions = await Promise.all(
    visible.map((row) => toPublicPromotion(ctx, row, lang)),
  );
  const feedbackRows = await db
    .select({ rating: schema.orderFeedback.rating })
    .from(schema.orderFeedback)
    .limit(1000);
  const ratingCount = feedbackRows.length;
  const ratingAverage =
    ratingCount > 0
      ? Math.round(
          (feedbackRows.reduce((sum, row) => sum + row.rating, 0) /
            ratingCount) *
            10,
        ) / 10
      : 0;
  // Los textos por defecto de la portada se traducen; si el dueño
  // escribió los suyos en Marketing, se muestran tal como los escribió.
  const rawHeroTitle = settings.heroTitle.trim() || DEFAULT_HERO_TITLE;
  const rawHeroSubtitle = settings.heroSubtitle.trim() || DEFAULT_HERO_SUBTITLE;
  return {
    heroTitle:
      rawHeroTitle === DEFAULT_HERO_TITLE
        ? translate(lang, DEFAULT_HERO_TITLE)
        : rawHeroTitle,
    heroSubtitle:
      rawHeroSubtitle === DEFAULT_HERO_SUBTITLE
        ? translate(lang, DEFAULT_HERO_SUBTITLE)
        : rawHeroSubtitle,
    heroItemKey: settings.heroItemKey,
    heroImageUrl: settings.heroImageBlobKey
      ? options.displayPhotos
        ? await customerPhotoUrl(ctx, settings.heroImageBlobKey)
        : await ctx.blobs.getUrl(settings.heroImageBlobKey)
      : null,
    logoUrl: settings.logoBlobKey
      ? await ctx.blobs.getUrl(settings.logoBlobKey)
      : null,
    popularKeys: parsePopularKeys(settings.popularKeysJson),
    offer: settings.offerTitle.trim()
      ? {
          badge: settings.offerBadge,
          title: settings.offerTitle,
          text: settings.offerText,
          itemKey: settings.offerItemKey,
        }
      : null,
    promotions,
    rating: { average: ratingAverage, count: ratingCount },
  };
}

// Decodifica una imagen subida desde el Portal (portada o logotipo):
// JPEG, PNG o WebP de hasta unos 4 MB, igual que las fotos del menú.
function decodePortalImage(image: {
  dataBase64: string;
  mimeType: string;
}): { bytes: Uint8Array; extension: string } {
  const extensions: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const extension = extensions[image.mimeType];
  if (!extension) {
    throw new Error("Esa imagen no sirve: usa una foto JPG, PNG o WebP.");
  }
  const base64 = image.dataBase64.replace(/^data:[^;]+;base64,/, "");
  let bytes: Uint8Array;
  try {
    const binary = atob(base64);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
  } catch {
    throw new Error("No se pudo leer esa imagen. Elige otra foto.");
  }
  if (bytes.length === 0 || bytes.length > 4_500_000) {
    throw new Error("La imagen es demasiado grande: usa una de menos de 4 MB.");
  }
  return { bytes, extension };
}

const promotionInputSchema = z.object({
  staffToken: z.string().min(1).max(200).optional(),
  code: z.string().trim().min(3).max(24),
  kind: z.enum([PROMO_KIND_PERCENT, PROMO_KIND_BOGO]),
  percent: z.number().int().min(0).max(90).default(0),
  itemKey: z.string().max(80).nullable().default(null),
  // Platillos a los que aplica el porcentaje (solo kind = percent):
  // vacío = todo el pedido; con claves, solo esos platillos.
  itemKeys: z
    .array(z.string().trim().min(1).max(80))
    .max(60)
    .default([]),
  buyQty: z.number().int().min(1).max(20).default(1),
  getQty: z.number().int().min(1).max(10).default(1),
  minSubtotal: z.number().int().min(0).max(10000000).default(0),
  startsAt: z.string().max(40).nullable().default(null),
  endsAt: z.string().max(40).nullable().default(null),
});

type PromotionInput = z.infer<typeof promotionInputSchema>;

// Valida los datos de un cupón del Portal y los deja listos para
// guardar: código en mayúsculas sin espacios, porcentaje real en los
// de porcentaje, platillos existentes (el del 2×1 y los del alcance
// de un porcentaje) y fechas sanas.
async function validatePromotionInput(
  ctx: Ctx,
  args: PromotionInput,
): Promise<{
  code: string;
  startsAt: Date | null;
  endsAt: Date | null;
  itemKeys: string[];
}> {
  const code = args.code.toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) {
    throw new Error(
      "El código del cupón solo puede llevar letras, números, guion y guion bajo (3 a 24 caracteres, sin espacios).",
    );
  }
  if (args.kind === PROMO_KIND_PERCENT && args.percent < 1) {
    throw new Error("Escribe el porcentaje de descuento (1 a 90%).");
  }
  let itemKeys: string[] = [];
  if (args.kind === PROMO_KIND_BOGO) {
    if (!args.itemKey) throw new Error("Elige el platillo del 2×1.");
    const rows = await loadMenuRows(ctx);
    if (!rows.some((row) => row.itemKey === args.itemKey)) {
      throw new Error("Ese platillo ya no está en el menú.");
    }
  }
  if (args.kind === PROMO_KIND_PERCENT && args.itemKeys.length > 0) {
    const rows = await loadMenuRows(ctx);
    const known = new Set(rows.map((row) => row.itemKey));
    itemKeys = [...new Set(args.itemKeys)].filter((key) => known.has(key));
    if (itemKeys.length === 0) {
      throw new Error(
        "Los platillos elegidos ya no están en el menú: vuelve a elegirlos.",
      );
    }
  }
  const parseDate = (value: string | null): Date | null => {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new Error("Revisa las fechas de vigencia del cupón.");
    }
    return date;
  };
  const startsAt = parseDate(args.startsAt);
  const endsAt = parseDate(args.endsAt);
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw new Error("La fecha de fin del cupón debe ser después de la de inicio.");
  }
  return { code, startsAt, endsAt, itemKeys };
}

// ---------- Menú editable (portal del restaurante) ----------
//
// El menú vigente vive en la tabla `menu_items`. La primera vez que se
// pide, se siembra desde el catálogo original (MENU de ./catalog, que
// vino de la app del dueño); desde entonces el dueño lo cambia desde el
// portal y tanto la vista del cliente como la cotización de pedidos
// usan esta tabla. Los platillos ocultos (available = 0) no se ofrecen
// ni se pueden pedir.

// La capa de ajustes de UN platillo sobre un grupo vinculado de la
// biblioteca (Etapa 2 del administrador profesional, migración
// 0059): todo es opcional y lo que no viene manda la biblioteca.
// `title` cambia el título visible SOLO en ese platillo;
// `optionCents` pone excepciones de precio por opción;
// `hiddenOptions` oculta opciones solo ahí; las demás llaves
// ajustan las reglas del grupo solo para ese platillo. El servidor
// lo normaliza al guardar (fuera lo que no aplica o ya no existe).
const modifierOverrideSchema = z.object({
  title: z.string().trim().min(1).max(40).optional(),
  required: z.boolean().optional(),
  multi: z.boolean().optional(),
  min: z.number().int().min(0).max(99).optional(),
  max: z.number().int().min(1).max(99).optional(),
  repeat: z.boolean().optional(),
  maxPerOption: z.number().int().min(1).max(99).optional(),
  defaults: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  freeIncluded: z.number().int().min(0).max(99).optional(),
  optionCents: z
    .record(z.string(), z.number().int().min(0).max(10000))
    .optional(),
  hiddenOptions: z
    .array(z.string().trim().min(1).max(60))
    .max(30)
    .optional(),
});

type ModifierOverride = z.infer<typeof modifierOverrideSchema>;

const menuItemSchema = z.object({
  id: z.number(),
  key: z.string(),
  // Categoría PRIMARIA del platillo (menu_items.category): la que
  // usan los grupos de cocina, los reportes y la predicción.
  category: z.string(),
  // TODAS las secciones a las que pertenece el platillo (migración
  // 0055): un platillo puede repetirse en varias secciones y el menú
  // de los clientes lo pinta en cada una. La primaria va incluida.
  categories: z.array(z.string()),
  name: z.string(),
  kind: z.string(),
  // Cada presentación con su precio y SU foto propia (migración
  // 0040): `photoUrl` es la dirección de la foto que el dueño subió
  // para esa presentación, o null si la presentación usa la foto
  // del platillo (`photoUrl` de abajo) o la de referencia.
  variants: z.array(
    z.object({
      label: z.string(),
      cents: z.number(),
      photoUrl: z.string().nullable(),
    }),
  ),
  // Grupos de elección del platillo («Relleno», «Elige tu carne», …)
  // con sus opciones, tal como están en el catálogo: el portal los
  // usa para los interruptores por opción y el cliente para armar el
  // platillo. La presentación-carne va aparte (ver unavailableOptions
  // con grupo «__variant__»). `optionPhotos` trae, por opción, la
  // foto propia que el dueño le subió (migración 0057) o null si esa
  // opción se ve con la foto del platillo.
  choices: z.array(
    z.object({
      group: z.string(),
      options: z.array(z.string()),
      optionPhotos: z.record(z.string(), z.string().nullable()),
      // Atributos del modelo extendido (2026-12-10): si el cliente
      // DEBE elegir del grupo (false = lo puede dejar vacío), si
      // puede marcar varias opciones a la vez, y el recargo en
      // centavos de cada opción (0 o ausente = incluida). En los
      // platillos de siempre: required true, multi false y ningún
      // recargo — el comportamiento histórico exacto.
      required: z.boolean(),
      multi: z.boolean(),
      optionCents: z.record(z.string(), z.number()),
      // Atributos del motor de modificadores (Etapa 1 del
      // administrador profesional, 2026-12-10): mínimo y máximo de
      // selecciones del grupo de varias (null = sin configurar),
      // si una opción se puede repetir con cantidad y su tope,
      // las selecciones predeterminadas de la ficha (null = el
      // arranque de siempre; [] = ninguna) y cuántas unidades del
      // grupo van incluidas gratis.
      min: z.number().nullable(),
      max: z.number().nullable(),
      repeat: z.boolean(),
      maxPerOption: z.number().nullable(),
      defaults: z.array(z.string()).nullable(),
      freeIncluded: z.number(),
      // Biblioteca de grupos (Etapa 2, migración 0059): si el
      // grupo viene VINCULADO a la biblioteca, el identificador del
      // grupo compartido, su nombre interno y la capa de ajustes
      // (override) que ESTE platillo trae encima ({} = sin ajustes;
      // null en los grupos propios del platillo). La definición de
      // arriba ya viene resuelta (biblioteca + override): el
      // cliente y la cotización no necesitan saber de dónde salió.
      libraryGroupId: z.number().nullable(),
      libraryInternalName: z.string().nullable(),
      override: modifierOverrideSchema.nullable(),
    }),
  ),
  // true cuando el platillo se guardó con el modelo extendido de
  // grupos (choices_json en su forma v2): su ficha cotiza desde las
  // elecciones por grupo (`picks`) con estos atributos.
  extendedChoices: z.boolean(),
  description: z.string(),
  // Nombre y descripción por idioma (Etapa 3, migración 0060):
  // el nombre/descripción en cada idioma, YA resueltos con
  // respaldo al principal (`name`/`description`, que son el
  // francés): la ficha del cliente muestra el de su idioma sin
  // que le pueda faltar texto.
  names: z.object({ fr: z.string(), es: z.string(), en: z.string() }),
  descriptions: z.object({
    fr: z.string(),
    es: z.string(),
    en: z.string(),
  }),
  // Capas de precio avanzadas (Etapa 3): el precio por sucursal
  // ({sucursal: {presentación: centavos}}), el precio por
  // modalidad y el precio promocional con su vigencia (fechas
  // ISO; null = sin promoción). Son datos de PRECIO, visibles
  // para que el cliente muestre el precio vigente de su
  // sucursal/modalidad. OJO: el costo de producción, el código
  // interno y el tiempo de preparación NO van aquí a propósito:
  // son privados del Portal y jamás salen en esta respuesta (los
  // lee la acción de administrador getMenuItemAdminDetails).
  branchPrices: z.record(z.string(), z.record(z.string(), z.number())),
  fulfillmentPrices: z.object({
    pickup: z.record(z.string(), z.number()),
    delivery: z.record(z.string(), z.number()),
  }),
  promoPrice: z
    .object({
      variants: z.record(z.string(), z.number()),
      startsAt: z.string(),
      endsAt: z.string(),
    })
    .nullable(),
  // Límite de unidades de este platillo por pedido (null = sin
  // límite): el cliente lo respeta en el carrito y el servidor
  // lo valida al ordenar.
  orderLimit: z.number().nullable(),
  available: z.boolean(),
  // Sucursales donde el platillo NO se vende aunque esté disponible
  // en general: la disponibilidad por sucursal del portal. Vacío = se
  // vende en las tres (si `available` está encendido).
  unavailableBranches: z.array(z.string()),
  // Opciones (una carne, etc.) marcadas NO disponibles solo en una
  // sucursal: el platillo se sigue vendiendo ahí, pero esa opción no
  // se puede elegir. `group` es el grupo de elección o «__variant__»
  // cuando la opción es la presentación-carne del platillo.
  unavailableOptions: z.array(
    z.object({
      branch: z.string(),
      group: z.string(),
      option: z.string(),
    }),
  ),
  // true si el platillo lo agregó el dueño en el portal (se puede
  // eliminar); los del menú original solo se pueden ocultar.
  custom: z.boolean(),
  photoUrl: z.string().nullable(),
});

type MenuItemRow = typeof schema.menuItems.$inferSelect;

function parseRecord<T>(json: string, fallback: T): T {
  try {
    const parsed: unknown = JSON.parse(json);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as T;
    }
  } catch {
    // JSON dañado: se usa el respaldo.
  }
  return fallback;
}

// ---------- Artículo profesional y precios avanzados (Etapa 3) --
//
// Las capas de precio y los datos privados del platillo viven en
// las columnas de la migración 0060. Aquí se leen (saneadas) para
// la cotización y para la respuesta pública, y se validan al
// guardar desde el Portal. El costo, el código interno y el
// tiempo de preparación son SOLO del Portal: la única salida es
// la acción de administrador getMenuItemAdminDetails.

// Traducciones guardadas de un texto del platillo:
// {"es": "...", "en": "..."}; un idioma vacío o ausente no cuenta
// como traducción (al mostrarse cae al texto principal).
function parseItemI18n(json: string): { es?: string; en?: string } {
  const raw = parseRecord<Record<string, unknown>>(json, {});
  const out: { es?: string; en?: string } = {};
  for (const lang of ["es", "en"] as const) {
    const value = raw[lang];
    if (typeof value === "string" && value.trim()) out[lang] = value;
  }
  return out;
}

// Sanea un mapa {presentación: centavos}: solo centavos enteros
// entre 0 y un millón, con nombre de presentación no vacío.
function sanitizeVariantPrices(
  raw: unknown,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [label, cents] of Object.entries(
    raw as Record<string, unknown>,
  )) {
    if (
      label.trim() &&
      typeof cents === "number" &&
      Number.isInteger(cents) &&
      cents >= 0 &&
      cents <= 1_000_000
    ) {
      out[label] = cents;
    }
  }
  return out;
}

// Precio por sucursal guardado: solo sucursales reales del
// restaurante; una sucursal sin presentaciones válidas se omite.
function parseBranchPrices(
  json: string,
): Record<string, Record<string, number>> {
  const raw = parseRecord<Record<string, unknown>>(json, {});
  const out: Record<string, Record<string, number>> = {};
  for (const branch of BRANCHES) {
    const prices = sanitizeVariantPrices(raw[branch]);
    if (Object.keys(prices).length > 0) out[branch] = prices;
  }
  return out;
}

// Precio por modalidad guardado: claves "pickup" y "delivery".
function parseFulfillmentPrices(json: string): {
  pickup?: Record<string, number>;
  delivery?: Record<string, number>;
} {
  const raw = parseRecord<Record<string, unknown>>(json, {});
  const out: {
    pickup?: Record<string, number>;
    delivery?: Record<string, number>;
  } = {};
  const pickup = sanitizeVariantPrices(raw.pickup);
  if (Object.keys(pickup).length > 0) out.pickup = pickup;
  const delivery = sanitizeVariantPrices(raw.delivery);
  if (Object.keys(delivery).length > 0) out.delivery = delivery;
  return out;
}

// Precio promocional guardado: exige presentaciones válidas y
// una ventana [startsAt, endsAt) sana; cualquier otra cosa se
// lee como «sin promoción».
function parsePromoPrice(json: string): PromoPriceDef | null {
  const raw = parseRecord<Record<string, unknown>>(json, {});
  const variants = sanitizeVariantPrices(raw.variants);
  const startsAt = raw.startsAt;
  const endsAt = raw.endsAt;
  if (
    Object.keys(variants).length === 0 ||
    typeof startsAt !== "number" ||
    typeof endsAt !== "number" ||
    !Number.isFinite(startsAt) ||
    !Number.isFinite(endsAt) ||
    endsAt <= startsAt
  ) {
    return null;
  }
  return { variants, startsAt, endsAt };
}

// Un grupo de elección tal como queda GUARDADO en choices_json
// cuando el platillo usa el modelo extendido (la forma v2: una
// lista de grupos con sus atributos). El modelo de siempre guarda
// el mapa {grupo: [nombres]} y no cambia. Los atributos del motor
// de modificadores (Etapa 1) solo se escriben cuando el dueño los
// configuró: un grupo v2 sin ellos se re-guarda byte a byte igual.
interface StoredChoiceGroup {
  group: string;
  required: boolean;
  multi: boolean;
  options: ChoiceOptionDef[];
  min?: number;
  max?: number;
  repeat?: boolean;
  maxPerOption?: number;
  defaults?: string[];
  freeIncluded?: number;
}

// Lee choices_json en CUALQUIERA de sus dos formas y devuelve las
// tres vistas que el sistema consume: el mapa de nombres de siempre
// (`map`), la forma canónica completa (`defs`) y si el platillo se
// guardó con el modelo EXTENDIDO (`extended`: solo entonces la
// cotización usa los atributos; un mapa legado produce defs con los
// valores de siempre pero NO enciende el modelo extendido, para que
// ningún platillo existente cambie de comportamiento).
function parseStoredChoices(json: string): {
  map: Record<string, string[]>;
  defs: ChoiceGroupDef[];
  extended: boolean;
} {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(json);
  } catch {
    parsed = null;
  }
  if (Array.isArray(parsed)) {
    // Entero guardado dentro de un rango sano, o undefined si el
    // valor no sirve (la lectura de la BD nunca revienta por un
    // atributo mal puesto: se ignora y manda el resto del grupo).
    const storedInt = (
      value: unknown,
      lo: number,
      hi: number,
    ): number | undefined =>
      typeof value === "number" && Number.isFinite(value)
        ? Math.min(hi, Math.max(lo, Math.round(value)))
        : undefined;
    const defs: ChoiceGroupDef[] = [];
    for (const rawGroup of parsed) {
      if (!rawGroup || typeof rawGroup !== "object") continue;
      const group = rawGroup as {
        group?: unknown;
        required?: unknown;
        multi?: unknown;
        options?: unknown;
        min?: unknown;
        max?: unknown;
        repeat?: unknown;
        maxPerOption?: unknown;
        defaults?: unknown;
        freeIncluded?: unknown;
      };
      if (typeof group.group !== "string" || !Array.isArray(group.options)) {
        continue;
      }
      const options: ChoiceOptionDef[] = [];
      for (const rawOption of group.options) {
        if (typeof rawOption === "string") {
          options.push({ name: rawOption, cents: 0 });
        } else if (
          rawOption &&
          typeof rawOption === "object" &&
          typeof (rawOption as { name?: unknown }).name === "string"
        ) {
          const cents = (rawOption as { cents?: unknown }).cents;
          options.push({
            name: (rawOption as { name: string }).name,
            cents:
              typeof cents === "number" && Number.isFinite(cents)
                ? Math.max(0, Math.round(cents))
                : 0,
          });
        }
      }
      const def: ChoiceGroupDef = {
        group: group.group,
        required: group.required !== false,
        multi: group.multi === true,
        options,
      };
      // Atributos del motor de modificadores (Etapa 1): solo se
      // adoptan si vienen sanos y aplican al tipo de grupo (el
      // mínimo/máximo y la repetición son de los grupos de varias;
      // en los de una manda el comportamiento de siempre).
      if (def.multi) {
        const min = storedInt(group.min, 0, 99);
        const max = storedInt(group.max, 1, 99);
        if (min !== undefined) def.min = min;
        if (max !== undefined) def.max = max;
        if (group.repeat === true) {
          def.repeat = true;
          const maxPerOption = storedInt(group.maxPerOption, 1, 99);
          if (maxPerOption !== undefined) def.maxPerOption = maxPerOption;
        }
      }
      if (Array.isArray(group.defaults)) {
        const names = new Set(options.map((option) => option.name));
        const defaults = [
          ...new Set(
            group.defaults.filter(
              (name): name is string =>
                typeof name === "string" && names.has(name),
            ),
          ),
        ];
        def.defaults = def.multi ? defaults : defaults.slice(0, 1);
      }
      const freeIncluded = storedInt(group.freeIncluded, 0, 99);
      if (freeIncluded !== undefined && freeIncluded > 0) {
        def.freeIncluded = freeIncluded;
      }
      defs.push(def);
    }
    return { map: choiceMapFromDefs(defs), defs, extended: true };
  }
  const rawMap = parseRecord<Record<string, unknown>>(json, {});
  const map: Record<string, string[]> = {};
  for (const [group, values] of Object.entries(rawMap)) {
    map[group] = Array.isArray(values) ? values.map(String) : [];
  }
  return { map, defs: choiceDefsFromMap(map), extended: false };
}

function rowToEntry(row: MenuItemRow): MenuEntry {
  const stored = parseStoredChoices(row.choicesJson);
  const entry: MenuEntry = {
    key: row.itemKey,
    category: row.category,
    name: row.name,
    kind: row.kind as MenuEntry["kind"],
    variants: parseRecord<Record<string, number>>(row.variantsJson, {}),
    choices: stored.map,
  };
  if (stored.extended) entry.choiceDefs = stored.defs;
  if (row.meat) entry.meat = row.meat;
  // Capas de precio avanzadas (Etapa 3): se adjuntan tal cual; la
  // resolución al precio vigente pasa en priceOrderLines (y en el
  // cliente al armar su menú) con la sucursal y la modalidad del
  // pedido. Sin capas, el platillo cotiza como siempre.
  const branchPrices = parseBranchPrices(row.branchPricesJson);
  if (Object.keys(branchPrices).length > 0) entry.branchPrices = branchPrices;
  const fulfillmentPrices = parseFulfillmentPrices(row.fulfillmentPricesJson);
  if (fulfillmentPrices.pickup || fulfillmentPrices.delivery) {
    entry.fulfillmentPrices = fulfillmentPrices;
  }
  const promoPrice = parsePromoPrice(row.promoPriceJson);
  if (promoPrice) entry.promoPrice = promoPrice;
  if (row.orderLimit != null && row.orderLimit > 0) {
    entry.orderLimit = row.orderLimit;
  }
  return entry;
}

// Un apagado sigue vigente salvo que sea un modo CON vencimiento
// («today», «hour» o «close», migración 0038 y Etapa 2) y ese
// vencimiento ya haya pasado: en ese caso la fila queda como
// historia y el platillo/opción vuelve a venderse solo, sin que
// nadie tenga que reactivarlo a mano. El modo «until» (y las filas
// del portal, sin modo ni vencimiento) no vence nunca solo.
function soldOutStillActive(
  row: { mode: string | null; expiresAt: Date | null },
  nowMs: number,
): boolean {
  if (row.expiresAt && row.mode !== "until") {
    return row.expiresAt.getTime() > nowMs;
  }
  return true;
}

// La próxima medianoche de Toronto (00:00 del día siguiente), como
// instante en milisegundos: el vencimiento de un «agotado por hoy».
function nextTorontoMidnightMs(now: Date): number {
  return torontoDayStartUtc(
    addDaysToReportDate(torontoDateString(now), 1),
  ).getTime();
}

// Instante UTC de «hoy a las HH:MM» en hora de Toronto, con la misma
// doble pasada anti-cambio-de-horario que torontoDayStartUtc.
function torontoTodayAtMs(hhmm: string, now: Date): number {
  const parsed = parseReportDate(torontoDateString(now));
  if (!parsed) return Number.NaN;
  const minutes = hhmmToMinutes(hhmm);
  const guess =
    Date.UTC(parsed.y, parsed.m - 1, parsed.d, 0, 0, 0) + minutes * 60000;
  const firstPass = guess - torontoOffsetMs(new Date(guess));
  return guess - torontoOffsetMs(new Date(firstPass));
}

// Instante UTC de una fecha-hora «YYYY-MM-DDTHH:MM» capturada en
// hora de Toronto (los campos datetime-local de la vigencia de la
// promoción del artículo, Etapa 3), con la misma doble pasada
// anti-cambio-de-horario. NaN si el formato no es válido.
function torontoLocalDateTimeToMs(local: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(
    local.trim(),
  );
  if (!match) return Number.NaN;
  const guess = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
  );
  const firstPass = guess - torontoOffsetMs(new Date(guess));
  return guess - torontoOffsetMs(new Date(firstPass));
}

// La fecha-hora «YYYY-MM-DDTHH:MM» en hora de Toronto de un
// instante: el formato que esperan los campos datetime-local del
// editor (para mostrar la vigencia guardada tal como se capturó).
function msToTorontoLocalDateTime(ms: number): string {
  const date = new Date(ms);
  return torontoDateString(date) + "T" + torontoTimeString(date);
}

// Modos de agotado que puede elegir la cocina (Etapa 2): «today»
// (medianoche de Toronto), «hour» (una hora concreta de hoy),
// «close» (la hora de cierre de la sucursal hoy) y «until» (a mano).
type KitchenSoldOutMode = "today" | "hour" | "close" | "until";

// Vencimiento de un apagado según el modo elegido. «close» lee la
// hora de cierre de HOY en el horario guardado de la sucursal; si
// hoy la sucursal está cerrada, es 24 horas o ya pasó su cierre, se
// cae a la medianoche de Toronto (el mismo vencimiento de «today»)
// para que el platillo nunca quede apagado «para siempre» por un
// horario raro. «hour» exige una hora de hoy que todavía no pase.
async function soldOutExpiry(
  ctx: Ctx,
  branch: string,
  mode: KitchenSoldOutMode,
  untilTime?: string,
): Promise<Date | null> {
  const now = new Date();
  if (mode === "until") return null;
  if (mode === "today") return new Date(nextTorontoMidnightMs(now));
  if (mode === "hour") {
    if (!untilTime || !/^\d{2}:\d{2}$/.test(untilTime)) {
      throw new Error("Elige la hora a la que se reactiva.");
    }
    const ms = torontoTodayAtMs(untilTime, now);
    if (!Number.isFinite(ms) || ms <= now.getTime()) {
      throw new Error(
        "Esa hora ya pasó hoy: elige una hora más tarde o usa «Agotado por hoy».",
      );
    }
    return new Date(ms);
  }
  // mode === "close"
  const settings = await loadBranchSettings(ctx, branch);
  const today = settings.hours[torontoDayIndex(now)];
  if (!today || today.closed || today.allDay) {
    return new Date(nextTorontoMidnightMs(now));
  }
  const ms = torontoTodayAtMs(today.close, now);
  if (!Number.isFinite(ms) || ms <= now.getTime()) {
    return new Date(nextTorontoMidnightMs(now));
  }
  return new Date(ms);
}

// Disponibilidad por sucursal: mapa clave del platillo → sucursales
// donde NO se vende (filas de menu_item_availability con available =
// 0). Sin fila, el platillo se vende en la sucursal si su interruptor
// global está encendido. Los «agotado por hoy» vencidos ya no cuentan.
async function loadUnavailableBranches(
  ctx: Ctx,
): Promise<Map<string, string[]>> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.menuItemAvailability)
    .where(eq(schema.menuItemAvailability.available, 0));
  const nowMs = Date.now();
  const map = new Map<string, string[]>();
  for (const row of rows) {
    if (!(BRANCHES as readonly string[]).includes(row.branch)) continue;
    if (!soldOutStillActive(row, nowMs)) continue;
    const list = map.get(row.itemKey) ?? [];
    list.push(row.branch);
    map.set(row.itemKey, list);
  }
  return map;
}

// Disponibilidad por OPCIÓN y sucursal: mapa clave del platillo →
// opciones marcadas no disponibles (filas de
// menu_item_option_availability con available = 0), cada una con su
// sucursal, su grupo y su valor.
type UnavailableOptionWithBranch = UnavailableOption & { branch: string };

async function loadUnavailableOptions(
  ctx: Ctx,
): Promise<Map<string, UnavailableOptionWithBranch[]>> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.menuItemOptionAvailability)
    .where(eq(schema.menuItemOptionAvailability.available, 0));
  const nowMs = Date.now();
  const map = new Map<string, UnavailableOptionWithBranch[]>();
  for (const row of rows) {
    if (!(BRANCHES as readonly string[]).includes(row.branch)) continue;
    if (!soldOutStillActive(row, nowMs)) continue;
    const list = map.get(row.itemKey) ?? [];
    list.push({
      branch: row.branch,
      group: row.groupName,
      option: row.optionValue,
    });
    map.set(row.itemKey, list);
  }
  return map;
}

async function rowToPublicItem(
  ctx: Ctx,
  row: MenuItemRow,
  unavailable?: Map<string, string[]>,
  unavailableOptions?: Map<string, UnavailableOptionWithBranch[]>,
  memberships?: Map<number, string[]>,
  options: {
    displayPhotos?: boolean;
    // Vínculos de la biblioteca de grupos (Etapa 2): si el llamador
    // ya los cargó (getMenu), se reutilizan; si no, se cargan aquí.
    modifierLinks?: Map<number, ModifierLinkRow[]>;
    modifierGroups?: Map<number, ModifierGroupRow>;
  } = {},
): Promise<z.infer<typeof menuItemSchema>> {
  // Con displayPhotos (el menú que lee el cliente) las fotos van
  // en su versión de exhibición liviana; el Portal sigue viendo
  // los originales (ver images.ts).
  const photoUrlFor = async (blobKey: string | null | undefined) =>
    blobKey
      ? options.displayPhotos
        ? await customerPhotoUrl(ctx, blobKey)
        : await ctx.blobs.getUrl(blobKey)
      : null;
  const variants = parseRecord<Record<string, number>>(row.variantsJson, {});
  const variantPhotos = parseRecord<Record<string, string>>(
    row.variantPhotosJson ?? "{}",
    {},
  );
  const storedChoices = parseStoredChoices(row.choicesJson);
  const choicePhotos = parseRecord<Record<string, Record<string, string>>>(
    row.choicePhotosJson ?? "{}",
    {},
  );
  const map = unavailable ?? (await loadUnavailableBranches(ctx));
  const optionsMap =
    unavailableOptions ?? (await loadUnavailableOptions(ctx));
  // Las secciones del platillo (membresías, migración 0055) en el
  // orden oficial del menú; la primaria siempre va incluida aunque
  // la tabla de membresías aún no la tuviera (red de seguridad).
  const membershipMap = memberships ?? (await loadMembershipMap(ctx));
  const sectionRows = await loadMenuCategoryRows(ctx);
  // Los vínculos de biblioteca de ESTE platillo (Etapa 2): cada
  // grupo materializado sabe de qué grupo compartido salió y qué
  // ajustes trae encima, para que el editor lo pinte vinculado.
  const linksByItem =
    options.modifierLinks ?? (await loadModifierLinksByItem(ctx));
  const groupsById =
    options.modifierGroups ??
    new Map(
      (await loadModifierGroupRows(ctx)).map((group) => [group.id, group]),
    );
  const itemLinks = linksByItem.get(row.id) ?? [];
  const categories = orderMembershipNames(
    membershipMap.get(row.id) ?? [],
    row.category,
    sectionRows,
  );
  const variantList: z.infer<typeof menuItemSchema>["variants"] = [];
  for (const [label, cents] of Object.entries(variants)) {
    const blobKey = variantPhotos[label];
    variantList.push({
      label,
      cents: Number(cents),
      photoUrl: await photoUrlFor(blobKey),
    });
  }
  const choiceList: z.infer<typeof menuItemSchema>["choices"] = [];
  for (const def of storedChoices.defs) {
    const optionPhotos: Record<string, string | null> = {};
    const optionCents: Record<string, number> = {};
    for (const option of def.options) {
      optionPhotos[option.name] = await photoUrlFor(
        choicePhotos[def.group]?.[option.name],
      );
      optionCents[option.name] = option.cents;
    }
    const link = itemLinks.find(
      (candidate) => candidate.localName === def.group,
    );
    choiceList.push({
      group: def.group,
      options: def.options.map((option) => option.name),
      optionPhotos,
      required: def.required,
      multi: def.multi,
      optionCents,
      min: def.min ?? null,
      max: def.max ?? null,
      repeat: def.repeat === true,
      maxPerOption: def.maxPerOption ?? null,
      defaults: def.defaults ? [...def.defaults] : null,
      freeIncluded: def.freeIncluded ?? 0,
      libraryGroupId: link ? link.groupId : null,
      libraryInternalName: link
        ? (groupsById.get(link.groupId)?.internalName ?? null)
        : null,
      override: link ? parseStoredOverride(link.overridesJson) : null,
    });
  }
  const nameI18n = parseItemI18n(row.nameI18nJson);
  const descriptionI18n = parseItemI18n(row.descriptionI18nJson);
  const fulfillmentPrices = parseFulfillmentPrices(row.fulfillmentPricesJson);
  const promoPrice = parsePromoPrice(row.promoPriceJson);
  return {
    id: row.id,
    key: row.itemKey,
    category: row.category,
    categories,
    name: row.name,
    kind: row.kind,
    variants: variantList,
    choices: choiceList,
    extendedChoices: storedChoices.extended,
    description: row.description,
    // Idiomas resueltos con respaldo al principal: la ficha
    // muestra el del idioma activo y nunca queda un hueco.
    names: {
      fr: row.name,
      es: nameI18n.es ?? row.name,
      en: nameI18n.en ?? row.name,
    },
    descriptions: {
      fr: row.description,
      es: descriptionI18n.es ?? row.description,
      en: descriptionI18n.en ?? row.description,
    },
    branchPrices: parseBranchPrices(row.branchPricesJson),
    fulfillmentPrices: {
      pickup: fulfillmentPrices.pickup ?? {},
      delivery: fulfillmentPrices.delivery ?? {},
    },
    promoPrice: promoPrice
      ? {
          variants: promoPrice.variants,
          startsAt: new Date(promoPrice.startsAt).toISOString(),
          endsAt: new Date(promoPrice.endsAt).toISOString(),
        }
      : null,
    orderLimit: row.orderLimit ?? null,
    available: row.available === 1,
    unavailableBranches: map.get(row.itemKey) ?? [],
    unavailableOptions: optionsMap.get(row.itemKey) ?? [],
    custom: !MENU.some((entry) => entry.key === row.itemKey),
    photoUrl: await photoUrlFor(row.photoBlobKey),
  };
}

async function selectMenuRows(ctx: Ctx): Promise<MenuItemRow[]> {
  const db = ctx.db<typeof schema>();
  return await db
    .select()
    .from(schema.menuItems)
    .orderBy(asc(schema.menuItems.sortOrder), asc(schema.menuItems.id));
}

// Lee el menú vigente; si la tabla está vacía (primera vez), la siembra
// desde el catálogo original del dueño y vuelve a leer. Al salir, cada
// platillo tiene garantizada la membresía de su categoría primaria
// (migración 0055): la siembra del menú corre después de la migración
// que sembró las membresías, así que sin esta red una BD nueva
// nacería con platillos sin ninguna sección.
async function loadMenuRows(ctx: Ctx): Promise<MenuItemRow[]> {
  const existing = await selectMenuRows(ctx);
  if (existing.length > 0) {
    await ensurePrimaryMemberships(ctx, existing);
    return existing;
  }
  const db = ctx.db<typeof schema>();
  const statements = MENU.map((entry, index) =>
    db.insert(schema.menuItems).values({
      itemKey: entry.key,
      category: entry.category,
      name: entry.name,
      kind: entry.kind,
      variantsJson: JSON.stringify(entry.variants),
      choicesJson: JSON.stringify(entry.choices),
      meat: entry.meat ?? null,
      description: describeDish(
        entry,
        Object.keys(entry.variants)[0] ?? "",
      ),
      sortOrder: index,
    }),
  );
  const [first, ...rest] = statements;
  if (first) {
    try {
      await db.batch([first, ...rest]);
    } catch {
      // Otra petición sembró al mismo tiempo: se lee lo que haya.
    }
  }
  // El Gran Combo (migración 0025) no forma parte del catálogo base
  // MENU: en una BD nueva la migración no lo siembra (la tabla estaba
  // vacía cuando corrió), así que se siembra aquí junto con el menú.
  // En la BD real ya existe (la migración lo puso) y no se duplica.
  try {
    await db
      .insert(schema.menuItems)
      .values({
        itemKey: "gran-combo-el-mariachi",
        category: "Combos",
        name: "Gran Combo El Mariachi",
        kind: "plain",
        variantsJson: JSON.stringify({ Combo: 9900 }),
        choicesJson: JSON.stringify({}),
        meat: null,
        description:
          "6 tacos (asada, pastor y chorizo), 6 quesabirrias, 1 huarache gigante de chorizo con asada, 1 litro de pozole, ½ litro de consomé de birria y 1 litro de agua de horchata.",
        sortOrder: MENU.length,
      })
      .onConflictDoNothing({ target: schema.menuItems.itemKey });
  } catch {
    // Ya existe o la siembra concurrente lo puso: se lee lo que haya.
  }
  const seeded = await selectMenuRows(ctx);
  await ensurePrimaryMemberships(ctx, seeded);
  return seeded;
}

// Menú que se puede pedir ahora DESDE una sucursal: sin los ocultos
// en general y sin los marcados no disponibles solo en esa sucursal,
// en el orden del portal. Los índices de este arreglo son los
// `product` de las líneas, así que el cliente filtra su menú con la
// misma regla para la sucursal que eligió.
async function loadMenuEntries(
  ctx: Ctx,
  branch: string,
): Promise<MenuEntry[]> {
  const rows = await loadMenuRows(ctx);
  const unavailable = await loadUnavailableBranches(ctx);
  const unavailableOptions = await loadUnavailableOptions(ctx);
  // Las secciones ocultas del Portal tampoco se pueden pedir: un
  // platillo sale del menú cotizable solo cuando TODAS sus
  // secciones (membresías, migración 0055) están ocultas; si se
  // repite en una sección visible, se sigue vendiendo.
  const hiddenCategories = await loadHiddenCategoryNames(ctx);
  const memberships = await loadMembershipMap(ctx);
  return rows
    .filter(
      (row) =>
        row.available === 1 &&
        (memberships.get(row.id) ?? [row.category]).some(
          (name) => !hiddenCategories.has(name),
        ) &&
        !(unavailable.get(row.itemKey) ?? []).includes(branch),
    )
    .map((row) => {
      const entry = rowToEntry(row);
      // Las opciones apagadas SOLO en esta sucursal viajan en la
      // entrada: priceLine las rechaza al cotizar el pedido.
      entry.unavailableOptions = (unavailableOptions.get(row.itemKey) ?? [])
        .filter((unavailableOption) => unavailableOption.branch === branch)
        .map(({ group, option }) => ({ group, option }));
      return entry;
    });
}

async function findMenuItem(
  ctx: Ctx,
  id: number,
): Promise<MenuItemRow | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.menuItems)
    .where(eq(schema.menuItems.id, id))
    .limit(1);
  return rows[0];
}

// ---------- Secciones del menú (Portal → Menú → «Secciones») ----------
//
// Las secciones que ven los clientes en Inicio viven en la tabla
// `menu_categories` (migración 0033): el dueño las crea, renombra,
// reordena, oculta y borra desde el Portal. Desde la migración 0055
// un platillo puede pertenecer a VARIAS secciones a la vez (tabla
// `menu_item_categories`): el menú de los clientes lo pinta en cada
// sección de la que es miembro, y los conteos cuentan membresías.
// `menu_items.category` queda como la categoría PRIMARIA del
// platillo (grupos de cocina, reportes y predicción la siguen
// usando). Invariantes: la primaria siempre es una de las
// membresías, todo platillo tiene al menos una, y quitar la
// membresía de la primaria promueve a otra. Una sección oculta
// desaparece de Inicio, y un platillo solo deja de ofrecerse cuando
// TODAS sus secciones están ocultas; una categoría que NO esté en
// la tabla se sigue mostrando (su sección va al final de Inicio):
// ninguna comida desaparece por accidente si algo sale mal.

// Orden de secciones con el que nació la tabla (el de Inicio hasta
// la migración 0033). Solo se usa como red de seguridad si la tabla
// estuviera vacía (la migración ya la siembra).
const DEFAULT_MENU_CATEGORY_NAMES = [
  "Tacos",
  "Combos",
  "Entradas",
  "Pozole",
  "Antojitos",
  "Especialidades",
  "Bebidas",
  "Postres",
];

type MenuCategoryRow = typeof schema.menuCategories.$inferSelect;

const menuCategorySchema = z.object({
  name: z.string(),
  visible: z.boolean(),
  dishCount: z.number(),
});

async function loadMenuCategoryRows(
  ctx: Ctx,
): Promise<MenuCategoryRow[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.menuCategories)
    .orderBy(
      asc(schema.menuCategories.sortOrder),
      asc(schema.menuCategories.id),
    );
  if (rows.length > 0) return rows;
  // Red de seguridad: la migración 0033 siembra la tabla, pero si
  // una BD la tuviera vacía se siembra aquí con el orden de siempre
  // para que Inicio nunca pierda sus secciones.
  try {
    await db.batch(
      DEFAULT_MENU_CATEGORY_NAMES.map((name, index) =>
        db
          .insert(schema.menuCategories)
          .values({ name, sortOrder: index, visible: 1 })
          .onConflictDoNothing({ target: schema.menuCategories.name }),
      ),
    );
  } catch {
    // Otra petición sembró al mismo tiempo: se lee lo que haya.
  }
  return await db
    .select()
    .from(schema.menuCategories)
    .orderBy(
      asc(schema.menuCategories.sortOrder),
      asc(schema.menuCategories.id),
    );
}

// Nombres de las secciones ocultas: sus platillos no se ofrecen.
async function loadHiddenCategoryNames(ctx: Ctx): Promise<Set<string>> {
  const rows = await loadMenuCategoryRows(ctx);
  return new Set(
    rows.filter((row) => row.visible !== 1).map((row) => row.name),
  );
}

// Mapa platillo → nombres de sus secciones (membresías, migración
// 0055), tal como están en la tabla.
async function loadMembershipMap(
  ctx: Ctx,
): Promise<Map<number, string[]>> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.menuItemCategories);
  const map = new Map<number, string[]>();
  for (const row of rows) {
    const list = map.get(row.itemId) ?? [];
    list.push(row.category);
    map.set(row.itemId, list);
  }
  return map;
}

// Garantiza el invariante «la categoría primaria siempre es una de
// las membresías»: inserta las que falten (la siembra del menú corre
// después de la migración 0055, y los platillos creados antes de
// ella ya nacieron sembrados por la propia migración).
async function ensurePrimaryMemberships(
  ctx: Ctx,
  rows: MenuItemRow[],
): Promise<void> {
  const map = await loadMembershipMap(ctx);
  const missing = rows.filter(
    (row) => !(map.get(row.id) ?? []).includes(row.category),
  );
  if (missing.length === 0) return;
  const db = ctx.db<typeof schema>();
  try {
    await db.batch(
      missing.map((row) =>
        db
          .insert(schema.menuItemCategories)
          .values({ itemId: row.id, category: row.category })
          .onConflictDoNothing(),
      ),
    );
  } catch {
    // Otra petición sembró al mismo tiempo: se sigue con lo que haya.
  }
}

// Las membresías de un platillo en el orden oficial de las
// secciones (las que no estén en la tabla van al final, por nombre),
// con la primaria siempre incluida.
function orderMembershipNames(
  names: string[],
  primary: string,
  sectionRows: MenuCategoryRow[],
): string[] {
  const unique = [...new Set([primary, ...names])];
  const orderOf = (name: string) => {
    const index = sectionRows.findIndex((row) => row.name === name);
    return index === -1 ? sectionRows.length : index;
  };
  return unique.sort(
    (a, b) => orderOf(a) - orderOf(b) || a.localeCompare(b),
  );
}

// La lista completa para el Portal y para getMenu: cada sección con
// su visibilidad y cuántos platillos tiene hoy (de cualquier
// disponibilidad: el conteo manda en si se puede borrar). Desde la
// migración 0055 el conteo cuenta MEMBRESÍAS: un platillo repetido
// en dos secciones cuenta en las dos.
async function menuCategoryList(
  ctx: Ctx,
): Promise<{ categories: z.infer<typeof menuCategorySchema>[] }> {
  const rows = await loadMenuCategoryRows(ctx);
  const items = await loadMenuRows(ctx);
  const memberships = await loadMembershipMap(ctx);
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const name of memberships.get(item.id) ?? [item.category]) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return {
    categories: rows.map((row) => ({
      name: row.name,
      visible: row.visible === 1,
      dishCount: counts.get(row.name) ?? 0,
    })),
  };
}

// Busca una sección por nombre (recortado); undefined si no existe.
async function findMenuCategory(
  ctx: Ctx,
  name: string,
): Promise<MenuCategoryRow | undefined> {
  const rows = await loadMenuCategoryRows(ctx);
  return rows.find((row) => row.name === name);
}

// ---------- Sugerencias del carrito («Completa tu pedido») ----------
//
// Qué platillo es cada línea guardada de un pedido: las líneas solo
// guardan su etiqueta ya cotizada, y casi todas empiezan con el
// nombre del platillo («Flan · Porción»). Dos formas del constructor
// no: los tacos empiezan con su presentación («3 tacos + bebida ·
// 2 de Pastor, 1 de Chorizo · …») y los platillos cuya presentación
// ES la carne dicen «5 quesabirrias de cerdo + bebida · …» cuando el
// platillo se llama «5 quesabirrias + bebida». Sin coincidencia, la
// línea no cuenta para nadie.
function itemKeyForOrderLabel(
  label: string,
  entries: MenuEntry[],
): string | null {
  if (!label) return null;
  let best: MenuEntry | null = null;
  for (const entry of entries) {
    if (label === entry.name || label.startsWith(entry.name + " · ")) {
      if (!best || entry.name.length > best.name.length) best = entry;
    }
  }
  if (best) return best.key;
  for (const entry of entries) {
    if (entry.kind === "tacos") {
      for (const variant of Object.keys(entry.variants)) {
        if (label === variant || label.startsWith(variant + " · ")) {
          return entry.key;
        }
      }
    }
    if (isMeatVariantKind(entry.kind)) {
      const base = entry.name.replace(/ \+ bebida$/, "");
      if (base !== entry.name && label.startsWith(base + " de ")) {
        return entry.key;
      }
    }
  }
  return null;
}

// Cuántas piezas de cada platillo se han pedido de verdad: suma los
// `count` de las líneas de todos los pedidos guardados, atribuidas
// por su etiqueta. Es la popularidad real con la que se ordenan las
// sugerencias (nada de números inventados).
async function orderItemCounts(
  ctx: Ctx,
  entries: MenuEntry[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select({ linesJson: schema.orders.linesJson })
    .from(schema.orders);
  for (const row of rows) {
    let lines: PricedLine[] = [];
    try {
      const parsed: unknown = JSON.parse(row.linesJson);
      if (Array.isArray(parsed)) lines = parsed as PricedLine[];
    } catch {
      continue;
    }
    for (const line of lines) {
      const key = itemKeyForOrderLabel(String(line.label ?? ""), entries);
      if (!key) continue;
      const n = Number(line.count);
      counts.set(key, (counts.get(key) ?? 0) + (Number.isFinite(n) && n > 0 ? n : 1));
    }
  }
  return counts;
}

// Orden de «lo mejor» para sugerir: primero lo más pedido de verdad;
// en empate (o sin historial), el orden de favoritos que el dueño
// puso en Marketing; al final, el orden del menú.
function rankSuggestionCandidates(
  entries: MenuEntry[],
  counts: Map<string, number>,
  popularKeys: string[],
): MenuEntry[] {
  const popularIndex = new Map(popularKeys.map((key, i) => [key, i]));
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const byCount =
        (counts.get(b.entry.key) ?? 0) - (counts.get(a.entry.key) ?? 0);
      if (byCount !== 0) return byCount;
      const byPopular =
        (popularIndex.get(a.entry.key) ?? Number.MAX_SAFE_INTEGER) -
        (popularIndex.get(b.entry.key) ?? Number.MAX_SAFE_INTEGER);
      if (byPopular !== 0) return byPopular;
      return a.index - b.index;
    })
    .map(({ entry }) => entry);
}

// Las hasta 3 claves sugeridas para un carrito en una sucursal:
// nunca lo que ya trae el carrito, nunca ocultos ni no disponibles
// en esa sucursal (eso ya lo filtra loadMenuEntries). Prioridad de
// acompañamiento: si hay comida pero no bebida, la mejor bebida; si
// no hay postre, el mejor postre; el resto de huecos, con los más
// vendidos en general.
async function cartSuggestionKeys(
  ctx: Ctx,
  branch: string,
  cartKeys: string[],
): Promise<string[]> {
  const entries = await loadMenuEntries(ctx, branch);
  if (entries.length === 0) return [];
  const rows = await loadMenuRows(ctx);
  const categoryByKey = new Map(
    rows.map((row) => [row.itemKey, row.category] as const),
  );
  const cartCategories = cartKeys
    .map((key) => categoryByKey.get(key))
    .filter((category): category is string => category != null);
  const hasFood = cartCategories.some(
    (category) => category !== "Bebidas" && category !== "Postres",
  );
  const hasDrink = cartCategories.includes("Bebidas");
  const hasDessert = cartCategories.includes("Postres");
  const counts = await orderItemCounts(ctx, entries);
  const settings = await loadSiteSettings(ctx);
  const popularKeys = parsePopularKeys(settings.popularKeysJson);
  const inCart = new Set(cartKeys);
  const ranked = rankSuggestionCandidates(
    entries.filter((entry) => !inCart.has(entry.key)),
    counts,
    popularKeys,
  );
  const picked: string[] = [];
  const pick = (entry: MenuEntry | undefined) => {
    if (entry && !picked.includes(entry.key)) picked.push(entry.key);
  };
  if (hasFood && !hasDrink) {
    pick(ranked.find((entry) => entry.category === "Bebidas"));
  }
  if (!hasDessert) {
    pick(ranked.find((entry) => entry.category === "Postres"));
  }
  for (const entry of ranked) {
    if (picked.length >= 3) break;
    pick(entry);
  }
  return picked.slice(0, 3);
}

const variantInputSchema = z.object({
  label: z.string().trim().min(1).max(60),
  cents: z.number().int().min(1).max(100000),
});

// ---------- Campos profesionales del artículo (Etapa 3) ----------
//
// Entradas opcionales de createMenuItem/updateMenuItem. TODAS son
// opcionales: un cliente del Portal que no las manda (una versión
// anterior) guarda el platillo sin tocar estos campos.

// Mapa {presentación: centavos} de una capa de precio (sucursal,
// modalidad o promoción): 0 está permitido (una presentación
// puede quedar gratis en una capa concreta).
const priceMapInputSchema = z.record(
  z.string().trim().min(1).max(60),
  z.number().int().min(0).max(1_000_000),
);

// Traducciones del nombre y la descripción: cadena vacía = ese
// idioma no tiene traducción (al mostrarse cae al principal).
const itemTranslationsInputSchema = z.object({
  nameEs: z.string().trim().max(80).default(""),
  nameEn: z.string().trim().max(80).default(""),
  descriptionEs: z.string().trim().max(600).default(""),
  descriptionEn: z.string().trim().max(600).default(""),
});

// Precio promocional con vigencia capturada en hora de Toronto
// (el formato de los campos datetime-local del editor).
const promoPriceInputSchema = z.object({
  variants: priceMapInputSchema,
  startsAtLocal: z.string().trim().min(1).max(40),
  endsAtLocal: z.string().trim().min(1).max(40),
});

// Los campos profesionales tal como llegan en la petición de
// guardar/crear un platillo (todos opcionales).
interface ProfessionalFieldsArgs {
  translations?: z.infer<typeof itemTranslationsInputSchema>;
  branchPrices?: Record<string, Record<string, number>>;
  fulfillmentPrices?: {
    pickup?: Record<string, number>;
    delivery?: Record<string, number>;
  };
  promoPrice?: z.infer<typeof promoPriceInputSchema> | null;
  costCents?: number | null;
  internalCode?: string | null;
  orderLimit?: number | null;
  prepMinutes?: number | null;
}

// Columnas de menu_items que salen de los campos profesionales.
interface ProfessionalFieldsColumns {
  nameI18nJson?: string;
  descriptionI18nJson?: string;
  branchPricesJson?: string;
  fulfillmentPricesJson?: string;
  promoPriceJson?: string;
  costCents?: number | null;
  internalCode?: string | null;
  orderLimit?: number | null;
  prepMinutes?: number | null;
}

// Valida los campos profesionales contra las presentaciones del
// platillo y los convierte a columnas. Solo incluye las columnas
// que la petición TRAE: lo ausente no se toca (en crear, la base
// pone sus valores por defecto). Errores claros para el dueño.
function professionalFieldsColumns(
  args: ProfessionalFieldsArgs,
  variantLabels: string[],
): ProfessionalFieldsColumns {
  const columns: ProfessionalFieldsColumns = {};
  const checkLabels = (
    prices: Record<string, number>,
    where: string,
  ): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const [label, cents] of Object.entries(prices)) {
      if (!variantLabels.includes(label)) {
        throw new Error(
          "El precio " +
            where +
            " trae la presentación «" +
            label +
            "», que este platillo no tiene.",
        );
      }
      out[label] = cents;
    }
    return out;
  };
  if (args.translations !== undefined) {
    const names: Record<string, string> = {};
    if (args.translations.nameEs) names.es = args.translations.nameEs;
    if (args.translations.nameEn) names.en = args.translations.nameEn;
    const descriptions: Record<string, string> = {};
    if (args.translations.descriptionEs) {
      descriptions.es = args.translations.descriptionEs;
    }
    if (args.translations.descriptionEn) {
      descriptions.en = args.translations.descriptionEn;
    }
    columns.nameI18nJson = JSON.stringify(names);
    columns.descriptionI18nJson = JSON.stringify(descriptions);
  }
  if (args.branchPrices !== undefined) {
    const out: Record<string, Record<string, number>> = {};
    for (const [branch, prices] of Object.entries(args.branchPrices)) {
      if (!(BRANCHES as readonly string[]).includes(branch)) {
        throw new Error(
          "El precio por sucursal trae «" +
            branch +
            "», que no es una sucursal del restaurante.",
        );
      }
      const checked = checkLabels(prices, "por sucursal");
      if (Object.keys(checked).length > 0) out[branch] = checked;
    }
    columns.branchPricesJson = JSON.stringify(out);
  }
  if (args.fulfillmentPrices !== undefined) {
    const out: Record<string, Record<string, number>> = {};
    if (args.fulfillmentPrices.pickup) {
      const checked = checkLabels(
        args.fulfillmentPrices.pickup,
        "de recogida",
      );
      if (Object.keys(checked).length > 0) out.pickup = checked;
    }
    if (args.fulfillmentPrices.delivery) {
      const checked = checkLabels(
        args.fulfillmentPrices.delivery,
        "de entrega",
      );
      if (Object.keys(checked).length > 0) out.delivery = checked;
    }
    columns.fulfillmentPricesJson = JSON.stringify(out);
  }
  if (args.promoPrice !== undefined) {
    if (args.promoPrice === null) {
      columns.promoPriceJson = "{}";
    } else {
      const variants = checkLabels(args.promoPrice.variants, "promocional");
      if (Object.keys(variants).length === 0) {
        throw new Error(
          "La promoción necesita el precio de al menos una presentación.",
        );
      }
      const startsAt = torontoLocalDateTimeToMs(args.promoPrice.startsAtLocal);
      const endsAt = torontoLocalDateTimeToMs(args.promoPrice.endsAtLocal);
      if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) {
        throw new Error(
          "Revisa las fechas de la promoción: elige el día y la hora de inicio y de fin.",
        );
      }
      if (endsAt <= startsAt) {
        throw new Error(
          "La promoción debe terminar después de empezar: revisa las fechas.",
        );
      }
      columns.promoPriceJson = JSON.stringify({ variants, startsAt, endsAt });
    }
  }
  if (args.costCents !== undefined) columns.costCents = args.costCents;
  if (args.internalCode !== undefined) {
    const code = (args.internalCode ?? "").trim();
    columns.internalCode = code ? code : null;
  }
  if (args.orderLimit !== undefined) columns.orderLimit = args.orderLimit;
  if (args.prepMinutes !== undefined) columns.prepMinutes = args.prepMinutes;
  return columns;
}

// Valida la lista de presentaciones del portal (nombres sin repetir) y
// la convierte al mapa {etiqueta: centavos} del catálogo.
function variantsRecord(
  variants: z.infer<typeof variantInputSchema>[],
): Record<string, number> {
  const labels = variants.map((variant) => variant.label);
  if (new Set(labels).size !== labels.length) {
    throw new Error("Cada presentación necesita un nombre distinto.");
  }
  const record: Record<string, number> = {};
  for (const variant of variants) record[variant.label] = variant.cents;
  return record;
}

// Una opción del editor: el nombre solo (modelo de siempre, va
// incluida) o el nombre con su recargo en centavos (modelo
// extendido). El recargo lo acota el esquema (0 a $100.00): un
// recargo negativo o absurdo ni siquiera llega al validador.
const choiceOptionInputSchema = z.union([
  z.string().trim().min(1).max(60),
  z.object({
    name: z.string().trim().min(1).max(60),
    cents: z.number().int().min(0).max(10000),
  }),
]);

const choiceGroupInputSchema = z.object({
  group: z.string().trim().min(1).max(40),
  // Modelo extendido (2026-12-10): sin `required` el grupo es
  // obligatorio, como siempre; con required=false el cliente lo
  // puede dejar vacío. Sin `multi` elige UNA opción; con multi=true
  // puede marcar varias. Los clientes viejos del portal no mandan
  // estos campos y todo se comporta como antes.
  required: z.boolean().optional(),
  multi: z.boolean().optional(),
  // Motor de modificadores (Etapa 1 del administrador profesional):
  // mínimo/máximo de selecciones y repetición con tope por opción
  // (solo grupos de varias), selecciones predeterminadas de la
  // ficha y unidades incluidas gratis. Los acota el esquema; la
  // coherencia entre ellos la valida choicesRecord con mensajes
  // amables.
  min: z.number().int().min(0).max(99).optional(),
  max: z.number().int().min(1).max(99).optional(),
  repeat: z.boolean().optional(),
  maxPerOption: z.number().int().min(1).max(99).optional(),
  defaults: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  freeIncluded: z.number().int().min(0).max(99).optional(),
  options: z.array(choiceOptionInputSchema).min(1).max(30),
  // Biblioteca de grupos (Etapa 2 del administrador profesional,
  // migración 0059): si el grupo viene VINCULADO a la biblioteca,
  // el editor manda el identificador del grupo compartido y la capa
  // de ajustes (override) de ESTE platillo; el servidor ignora la
  // definición que viaje en el resto del grupo y la resuelve desde
  // la biblioteca + el override, para que nadie pueda cotizar con
  // una copia vieja del grupo compartido.
  libraryGroupId: z.number().int().positive().optional(),
  override: modifierOverrideSchema.optional(),
});

// La definición de UN grupo tal como la aceptan createModifierGroup
// y updateModifierGroup: la misma forma del editor de opciones,
// sin el nombre (el nombre visible del grupo de biblioteca es su
// `title`, que viaja aparte).
const modifierGroupDefInputSchema = choiceGroupInputSchema.omit({
  group: true,
  libraryGroupId: true,
  override: true,
});

// Valida los grupos de elección del editor de opciones del portal y
// los deja listos para guardar, en DOS vistas: `map` (el mapa
// {grupo: opciones} de siempre, para la limpieza de huérfanos y las
// demás lecturas) y `stored` (lo que va a choices_json: el MISMO
// mapa cuando todos los grupos son los de siempre — obligatorio,
// una elección, sin recargo — o la forma v2 con los atributos
// cuando algún grupo se sale de eso). Así un platillo que no usa el
// modelo extendido guarda byte a byte lo mismo que antes, y ningún
// platillo ya guardado cambia de forma al re-guardarlo sin tocar
// sus atributos.
function choicesRecord(
  choices: z.infer<typeof choiceGroupInputSchema>[],
): { stored: Record<string, string[]> | StoredChoiceGroup[]; map: Record<string, string[]> } {
  const names = choices.map((choice) => choice.group);
  if (names.includes(VARIANT_OPTION_GROUP)) {
    throw new Error("Ese nombre de grupo no se puede usar.");
  }
  if (new Set(names).size !== names.length) {
    throw new Error("Hay dos grupos de opciones con el mismo nombre.");
  }
  const defs: ChoiceGroupDef[] = [];
  const map: Record<string, string[]> = {};
  for (const choice of choices) {
    const options: ChoiceOptionDef[] = choice.options.map((option) =>
      typeof option === "string"
        ? { name: option, cents: 0 }
        : { name: option.name, cents: option.cents },
    );
    const optionNames = options.map((option) => option.name);
    if (new Set(optionNames).size !== optionNames.length) {
      throw new Error(
        "El grupo «" +
          choice.group +
          "» trae una opción repetida: cada opción va una sola vez.",
      );
    }
    const def: ChoiceGroupDef = {
      group: choice.group,
      required: choice.required !== false,
      multi: choice.multi === true,
      options,
    };
    // Motor de modificadores (Etapa 1): coherencia de los
    // atributos nuevos, con mensajes que el dueño entiende. El
    // mínimo/máximo y la repetición son de los grupos de varias;
    // en los de una, un valor que no cambiaría nada se ignora y
    // uno imposible se rechaza.
    if (def.multi) {
      if (
        choice.min !== undefined &&
        choice.max !== undefined &&
        choice.min > choice.max
      ) {
        throw new Error(
          "En el grupo «" +
            choice.group +
            "» el mínimo no puede ser mayor que el máximo.",
        );
      }
      if (choice.min !== undefined) def.min = choice.min;
      if (choice.max !== undefined) def.max = choice.max;
      if (choice.repeat === true) {
        def.repeat = true;
        if (choice.maxPerOption !== undefined) {
          def.maxPerOption = choice.maxPerOption;
        }
      }
    } else {
      if (choice.repeat === true) {
        throw new Error(
          "Solo un grupo de varias opciones puede permitir repetir una opción: revisa el grupo «" +
            choice.group +
            "».",
        );
      }
      if (
        (choice.min !== undefined && choice.min > 1) ||
        (choice.max !== undefined && choice.max !== 1)
      ) {
        throw new Error(
          "El grupo «" +
            choice.group +
            "» es de una sola opción: no puede llevar mínimo ni máximo.",
        );
      }
    }
    if (choice.defaults !== undefined) {
      const defaults = [...new Set(choice.defaults)];
      for (const name of defaults) {
        if (!optionNames.includes(name)) {
          throw new Error(
            "La selección predeterminada «" +
              name +
              "» no es una opción del grupo «" +
              choice.group +
              "».",
          );
        }
      }
      if (!def.multi && defaults.length > 1) {
        throw new Error(
          "El grupo «" +
            choice.group +
            "» es de una sola opción: solo puede traer una selección predeterminada.",
        );
      }
      def.defaults = defaults;
    }
    if (choice.freeIncluded !== undefined && choice.freeIncluded > 0) {
      def.freeIncluded = choice.freeIncluded;
    }
    defs.push(def);
    map[choice.group] = optionNames;
  }
  return serializeChoiceDefs(defs);
}

// Serializa las definiciones canónicas de los grupos de un
// platillo en las DOS vistas que el sistema consume: `map` (el
// mapa {grupo: opciones} de siempre) y `stored` (lo que va a
// choices_json: el MISMO mapa cuando todos los grupos son los de
// siempre, o la forma v2/v3 con los atributos cuando algún grupo
// se sale de eso). Lo usan choicesRecord al guardar desde el
// editor y la biblioteca (Etapa 2) al re-materializar un grupo
// compartido en los platillos que lo tienen vinculado.
function serializeChoiceDefs(defs: ChoiceGroupDef[]): {
  stored: Record<string, string[]> | StoredChoiceGroup[];
  map: Record<string, string[]>;
} {
  const map = choiceMapFromDefs(defs);
  if (!choiceDefsExtended(defs)) return { stored: map, map };
  const stored: StoredChoiceGroup[] = defs.map((def) => {
    const group: StoredChoiceGroup = {
      group: def.group,
      required: def.required,
      multi: def.multi,
      options: def.options.map((option) => ({
        name: option.name,
        cents: option.cents,
      })),
    };
    // Los atributos del motor solo se escriben cuando el dueño
    // los configuró: un grupo v2 sin ellos se re-guarda igual.
    if (def.min !== undefined) group.min = def.min;
    if (def.max !== undefined) group.max = def.max;
    if (def.repeat === true) {
      group.repeat = true;
      if (def.maxPerOption !== undefined) {
        group.maxPerOption = def.maxPerOption;
      }
    }
    if (def.defaults !== undefined) group.defaults = [...def.defaults];
    if ((def.freeIncluded ?? 0) > 0) group.freeIncluded = def.freeIncluded;
    return group;
  });
  return { stored, map };
}

// La definición canónica de UN grupo a partir de su forma de
// entrada del editor: pasa por la MISMA validación de choicesRecord
// (con sus mensajes amables) y se lee de vuelta ya normalizada. La
// usa la biblioteca para guardar grupos compartidos y para
// re-materializarlos en cada platillo vinculado.
function canonicalChoiceDef(
  input: z.infer<typeof choiceGroupInputSchema>,
): ChoiceGroupDef {
  const { stored } = choicesRecord([input]);
  const def = parseStoredChoices(JSON.stringify(stored)).defs[0];
  if (!def) {
    throw new Error("El grupo «" + input.group + "» necesita al menos una opción.");
  }
  return def;
}

// La definición vigente de un grupo VINCULADO para un platillo: la
// de la biblioteca con la capa de ajustes (override) de ese
// platillo encima, en forma de entrada del editor (lista para
// pasar por choicesRecord con los demás grupos). Devuelve también
// el override NORMALIZADO (sin lo que no aplica: opciones que ya no
// existen, valores iguales a los de la biblioteca) para guardarlo
// en el vínculo tal como quedó aplicado.
function resolveLibraryGroupInput(
  libraryTitle: string,
  libraryDef: ChoiceGroupDef,
  override: ModifierOverride | undefined,
): {
  input: z.infer<typeof choiceGroupInputSchema>;
  override: ModifierOverride;
} {
  const o = override ?? {};
  const libraryNames = libraryDef.options.map((option) => option.name);
  const hidden = new Set(
    (o.hiddenOptions ?? []).filter((name) => libraryNames.includes(name)),
  );
  const visible = libraryDef.options.filter(
    (option) => !hidden.has(option.name),
  );
  if (visible.length === 0) {
    throw new Error(
      "No puedes ocultar todas las opciones del grupo «" +
        libraryTitle +
        "» en un platillo: deja al menos una visible o desvincula el grupo.",
    );
  }
  const multi = o.multi ?? libraryDef.multi;
  const cents = o.optionCents ?? {};
  const visibleNames = new Set(visible.map((option) => option.name));
  let defaults = (o.defaults ?? libraryDef.defaults)?.filter((name) =>
    visibleNames.has(name),
  );
  if (defaults !== undefined && !multi) defaults = defaults.slice(0, 1);
  const input: z.infer<typeof choiceGroupInputSchema> = {
    group: o.title ?? libraryTitle,
    required: o.required ?? libraryDef.required,
    multi,
    options: visible.map((option) => ({
      name: option.name,
      cents: cents[option.name] ?? option.cents,
    })),
  };
  // Mínimo/máximo y repetición solo aplican a los grupos de varias;
  // si el override convierte el grupo en uno de una sola, esos
  // valores dejan de aplicar (igual que al leer choices_json).
  if (multi) {
    const min = o.min ?? libraryDef.min;
    const max = o.max ?? libraryDef.max;
    const repeat = o.repeat ?? libraryDef.repeat;
    const maxPerOption = o.maxPerOption ?? libraryDef.maxPerOption;
    if (min !== undefined) input.min = min;
    if (max !== undefined) input.max = max;
    if (repeat !== undefined) input.repeat = repeat;
    if (maxPerOption !== undefined) input.maxPerOption = maxPerOption;
  }
  if (defaults !== undefined) input.defaults = defaults;
  const freeIncluded = o.freeIncluded ?? libraryDef.freeIncluded;
  if (freeIncluded !== undefined) input.freeIncluded = freeIncluded;

  // El override normalizado: solo lo que de verdad se aparta de la
  // biblioteca, para que el vínculo diga exactamente qué ajusta
  // este platillo y nada más.
  const normalized: ModifierOverride = {};
  if (o.title !== undefined && o.title !== libraryTitle) {
    normalized.title = o.title;
  }
  if (o.required !== undefined && o.required !== libraryDef.required) {
    normalized.required = o.required;
  }
  if (o.multi !== undefined && o.multi !== libraryDef.multi) {
    normalized.multi = o.multi;
  }
  if (multi) {
    if (o.min !== undefined && o.min !== libraryDef.min) {
      normalized.min = o.min;
    }
    if (o.max !== undefined && o.max !== libraryDef.max) {
      normalized.max = o.max;
    }
    if (o.repeat !== undefined && o.repeat !== (libraryDef.repeat ?? false)) {
      normalized.repeat = o.repeat;
    }
    if (
      o.maxPerOption !== undefined &&
      o.maxPerOption !== libraryDef.maxPerOption
    ) {
      normalized.maxPerOption = o.maxPerOption;
    }
  }
  if (o.defaults !== undefined) {
    const applied = defaults ?? [];
    const libraryDefaults = libraryDef.defaults ?? [];
    if (
      applied.length !== libraryDefaults.length ||
      applied.some((name, index) => name !== libraryDefaults[index])
    ) {
      normalized.defaults = applied;
    }
  }
  if (
    o.freeIncluded !== undefined &&
    o.freeIncluded !== (libraryDef.freeIncluded ?? 0)
  ) {
    normalized.freeIncluded = o.freeIncluded;
  }
  const appliedCents: Record<string, number> = {};
  for (const option of visible) {
    const centsValue = cents[option.name];
    if (centsValue !== undefined && centsValue !== option.cents) {
      appliedCents[option.name] = centsValue;
    }
  }
  if (Object.keys(appliedCents).length > 0) {
    normalized.optionCents = appliedCents;
  }
  if (hidden.size > 0) {
    normalized.hiddenOptions = libraryNames.filter((name) =>
      hidden.has(name),
    );
  }
  return { input, override: normalized };
}

// Al guardar unos grupos de elección DISTINTOS en un platillo, las
// marcas que cuelgan de grupos u opciones que ya no existen quedan
// huérfanas: los apagados por sucursal de esa opción
// (menu_item_option_availability) y sus fotos propias
// (choice_photos_json). Se borran aquí para que una opción que un
// día se vuelva a agregar no nazca apagada en una sucursal ni con
// una foto vieja. El grupo de presentaciones («__variant__») no es
// un grupo de elección y nunca se toca.
async function pruneOrphanChoiceData(
  ctx: Ctx,
  row: MenuItemRow,
  choices: Record<string, string[]>,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const availability = await db
    .select()
    .from(schema.menuItemOptionAvailability)
    .where(eq(schema.menuItemOptionAvailability.itemKey, row.itemKey));
  for (const orphan of availability) {
    if (orphan.groupName === VARIANT_OPTION_GROUP) continue;
    const stillThere = (choices[orphan.groupName] ?? []).includes(
      orphan.optionValue,
    );
    if (!stillThere) {
      await db
        .delete(schema.menuItemOptionAvailability)
        .where(eq(schema.menuItemOptionAvailability.id, orphan.id));
    }
  }
  const photos = parseRecord<Record<string, Record<string, string>>>(
    (await findMenuItem(ctx, row.id))?.choicePhotosJson ??
      row.choicePhotosJson ??
      "{}",
    {},
  );
  const keptPhotos: Record<string, Record<string, string>> = {};
  let photosChanged = false;
  for (const [group, byOption] of Object.entries(photos)) {
    for (const [option, blobKey] of Object.entries(byOption ?? {})) {
      if ((choices[group] ?? []).includes(option)) {
        (keptPhotos[group] ??= {})[option] = blobKey;
      } else {
        photosChanged = true;
      }
    }
  }
  if (photosChanged) {
    await db
      .update(schema.menuItems)
      .set({ choicePhotosJson: JSON.stringify(keptPhotos) })
      .where(eq(schema.menuItems.id, row.id));
  }
}

// ---------- Biblioteca de grupos de modificadores (Etapa 2) ----------
//
// Los grupos compartidos viven en `modifier_groups` y cada platillo
// se vincula con `menu_item_modifier_links`. La definición VIGENTE
// de un platillo se sigue materializando en su choices_json (la
// biblioteca resuelta con el override del vínculo), así que la
// cotización, la comanda, la disponibilidad por opción y las fotos
// leen exactamente lo mismo que antes de que existiera la
// biblioteca: lo único nuevo es de dónde sale la definición al
// guardar.

type ModifierGroupRow = typeof schema.modifierGroups.$inferSelect;
type ModifierLinkRow = typeof schema.menuItemModifierLinks.$inferSelect;

async function findModifierGroup(
  ctx: Ctx,
  id: number,
): Promise<ModifierGroupRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.modifierGroups)
    .where(eq(schema.modifierGroups.id, id))
    .limit(1);
  return rows[0] ?? null;
}

async function loadModifierGroupRows(ctx: Ctx): Promise<ModifierGroupRow[]> {
  const db = ctx.db<typeof schema>();
  return await db
    .select()
    .from(schema.modifierGroups)
    .orderBy(
      asc(schema.modifierGroups.sortOrder),
      asc(schema.modifierGroups.id),
    );
}

// La definición canónica de un grupo de la biblioteca: su def_json
// guarda la forma v2/v3 de UN grupo y se lee con el mismo lector de
// choices_json. Si el JSON estuviera dañado, se cae a un grupo
// vacío con el título (la lectura nunca revienta el menú).
function libraryGroupDef(row: ModifierGroupRow): ChoiceGroupDef {
  const def = parseStoredChoices(row.defJson).defs[0];
  if (def) return def;
  return { group: row.title, required: true, multi: false, options: [] };
}

// El override guardado en un vínculo, ya validado al escribirse;
// una lectura dañada se trata como «sin ajustes».
function parseStoredOverride(json: string): ModifierOverride {
  const parsed = modifierOverrideSchema.safeParse(
    parseRecord<Record<string, unknown>>(json, {}),
  );
  return parsed.success ? parsed.data : {};
}

// Los vínculos de la biblioteca por platillo (para pintar el editor
// y el menú): mapa itemId → sus vínculos.
async function loadModifierLinksByItem(
  ctx: Ctx,
): Promise<Map<number, ModifierLinkRow[]>> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.menuItemModifierLinks);
  const map = new Map<number, ModifierLinkRow[]>();
  for (const row of rows) {
    const list = map.get(row.itemId) ?? [];
    list.push(row);
    map.set(row.itemId, list);
  }
  return map;
}

// Prepara los grupos que manda el editor de un platillo para pasar
// por choicesRecord: los grupos VINCULADOS se reemplazan por su
// definición resuelta (biblioteca + override de este platillo; lo
// que el editor haya mandado como definición de un grupo vinculado
// se ignora, para que nadie cotice con una copia vieja del grupo
// compartido) y se devuelve la lista de vínculos a persistir, con
// el nombre con el que cada grupo queda materializado y su
// override ya normalizado.
async function prepareChoicesInput(
  ctx: Ctx,
  choices: z.infer<typeof choiceGroupInputSchema>[],
): Promise<{
  groups: z.infer<typeof choiceGroupInputSchema>[];
  links: { groupId: number; localName: string; override: ModifierOverride }[];
}> {
  const groups: z.infer<typeof choiceGroupInputSchema>[] = [];
  const links: {
    groupId: number;
    localName: string;
    override: ModifierOverride;
  }[] = [];
  const seenLibraryIds = new Set<number>();
  for (const choice of choices) {
    if (choice.libraryGroupId === undefined) {
      groups.push(choice);
      continue;
    }
    if (seenLibraryIds.has(choice.libraryGroupId)) {
      throw new Error(
        "Un platillo no puede vincular dos veces el mismo grupo de la biblioteca.",
      );
    }
    seenLibraryIds.add(choice.libraryGroupId);
    const library = await findModifierGroup(ctx, choice.libraryGroupId);
    if (!library) {
      throw new Error(
        "Ese grupo de la biblioteca ya no existe: recarga el menú e inténtalo de nuevo.",
      );
    }
    const resolved = resolveLibraryGroupInput(
      library.title,
      libraryGroupDef(library),
      choice.override,
    );
    groups.push(resolved.input);
    links.push({
      groupId: library.id,
      localName: resolved.input.group,
      override: resolved.override,
    });
  }
  return { groups, links };
}

// Reescribe los vínculos de biblioteca de un platillo tras guardar
// sus grupos: la lista que trae el guardado manda (un grupo que ya
// no viene vinculado deja de estarlo, y su definición materializada
// queda como grupo propio del platillo).
async function persistItemModifierLinks(
  ctx: Ctx,
  itemId: number,
  links: { groupId: number; localName: string; override: ModifierOverride }[],
): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .delete(schema.menuItemModifierLinks)
    .where(eq(schema.menuItemModifierLinks.itemId, itemId));
  for (const link of links) {
    await db.insert(schema.menuItemModifierLinks).values({
      itemId,
      groupId: link.groupId,
      localName: link.localName,
      overridesJson: JSON.stringify(link.override),
    });
  }
}

// Al renombrar el grupo materializado de un platillo (el título de
// la biblioteca cambió, o el override de título cambió), las marcas
// que cuelgan del nombre viejo — apagados por sucursal de sus
// opciones y fotos propias de las opciones — pasan al nombre nuevo
// para que nada se pierda: es el mismo cuidado que al renombrar
// una sección del menú.
async function renameMaterializedGroup(
  ctx: Ctx,
  row: MenuItemRow,
  from: string,
  to: string,
): Promise<void> {
  if (from === to) return;
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.menuItemOptionAvailability)
    .set({ groupName: to })
    .where(
      and(
        eq(schema.menuItemOptionAvailability.itemKey, row.itemKey),
        eq(schema.menuItemOptionAvailability.groupName, from),
      ),
    );
  const photos = parseRecord<Record<string, Record<string, string>>>(
    (await findMenuItem(ctx, row.id))?.choicePhotosJson ??
      row.choicePhotosJson ??
      "{}",
    {},
  );
  if (photos[from]) {
    photos[to] = { ...(photos[to] ?? {}), ...photos[from] };
    delete photos[from];
    await db
      .update(schema.menuItems)
      .set({ choicePhotosJson: JSON.stringify(photos) })
      .where(eq(schema.menuItems.id, row.id));
  }
}

// Re-materializa un grupo de la biblioteca en TODOS los platillos
// que lo tienen vinculado (al editar el grupo compartido): cada
// platillo conserva SU override encima de la definición nueva. Si
// el nombre materializado de algún platillo cambia, sus apagados y
// fotos se renombran con él. Devuelve cuántos platillos se
// actualizaron. Primero se calcula todo y se revisan las
// colisiones de nombre; solo después se escribe.
async function rematerializeLibraryGroup(
  ctx: Ctx,
  groupRow: ModifierGroupRow,
): Promise<number> {
  const db = ctx.db<typeof schema>();
  const links = await db
    .select()
    .from(schema.menuItemModifierLinks)
    .where(eq(schema.menuItemModifierLinks.groupId, groupRow.id));
  const libraryDef = libraryGroupDef(groupRow);
  const plans: {
    row: MenuItemRow;
    link: ModifierLinkRow;
    defs: ChoiceGroupDef[];
    newName: string;
  }[] = [];
  for (const link of links) {
    const row = await findMenuItem(ctx, link.itemId);
    if (!row) continue;
    const defs = parseStoredChoices(row.choicesJson).defs.map((def) => ({
      ...def,
    }));
    const index = defs.findIndex((def) => def.group === link.localName);
    if (index === -1) continue;
    const resolved = resolveLibraryGroupInput(
      groupRow.title,
      libraryDef,
      parseStoredOverride(link.overridesJson),
    );
    const newDef = canonicalChoiceDef(resolved.input);
    if (
      defs.some((def, i) => i !== index && def.group === newDef.group)
    ) {
      throw new Error(
        "El platillo «" +
          row.name +
          "» ya tiene un grupo llamado «" +
          newDef.group +
          "»: cambia primero el título en ese platillo o en la biblioteca.",
      );
    }
    defs[index] = newDef;
    plans.push({ row, link, defs, newName: newDef.group });
  }
  for (const plan of plans) {
    const { stored, map } = serializeChoiceDefs(plan.defs);
    if (plan.newName !== plan.link.localName) {
      await renameMaterializedGroup(
        ctx,
        plan.row,
        plan.link.localName,
        plan.newName,
      );
      await db
        .update(schema.menuItemModifierLinks)
        .set({ localName: plan.newName })
        .where(eq(schema.menuItemModifierLinks.id, plan.link.id));
    }
    await db
      .update(schema.menuItems)
      .set({ choicesJson: JSON.stringify(stored) })
      .where(eq(schema.menuItems.id, plan.row.id));
    const fresh = await findMenuItem(ctx, plan.row.id);
    if (fresh) await pruneOrphanChoiceData(ctx, fresh, map);
  }
  return plans.length;
}

// La forma pública de un grupo de la biblioteca (la que consume el
// Portal): su definición en el mismo vocabulario que los grupos de
// un platillo y los platillos que lo tienen vinculado.
const modifierGroupDefSchema = z.object({
  required: z.boolean(),
  multi: z.boolean(),
  options: z.array(z.object({ name: z.string(), cents: z.number() })),
  min: z.number().nullable(),
  max: z.number().nullable(),
  repeat: z.boolean(),
  maxPerOption: z.number().nullable(),
  defaults: z.array(z.string()).nullable(),
  freeIncluded: z.number(),
});

const modifierGroupSchema = z.object({
  id: z.number(),
  internalName: z.string(),
  title: z.string(),
  description: z.string(),
  group: modifierGroupDefSchema,
  linkedItems: z.array(
    z.object({ itemId: z.number(), itemName: z.string() }),
  ),
});

function libraryDefToPublic(
  def: ChoiceGroupDef,
): z.infer<typeof modifierGroupDefSchema> {
  return {
    required: def.required,
    multi: def.multi,
    options: def.options.map((option) => ({
      name: option.name,
      cents: option.cents,
    })),
    min: def.min ?? null,
    max: def.max ?? null,
    repeat: def.repeat === true,
    maxPerOption: def.maxPerOption ?? null,
    defaults: def.defaults ? [...def.defaults] : null,
    freeIncluded: def.freeIncluded ?? 0,
  };
}

async function rowToLibraryGroup(
  ctx: Ctx,
  row: ModifierGroupRow,
): Promise<z.infer<typeof modifierGroupSchema>> {
  const db = ctx.db<typeof schema>();
  const links = await db
    .select()
    .from(schema.menuItemModifierLinks)
    .where(eq(schema.menuItemModifierLinks.groupId, row.id));
  const linkedItems: { itemId: number; itemName: string }[] = [];
  for (const link of links) {
    const item = await findMenuItem(ctx, link.itemId);
    if (item) linkedItems.push({ itemId: item.id, itemName: item.name });
  }
  linkedItems.sort((a, b) => a.itemName.localeCompare(b.itemName));
  return {
    id: row.id,
    internalName: row.internalName,
    title: row.title,
    description: row.description,
    group: libraryDefToPublic(libraryGroupDef(row)),
    linkedItems,
  };
}

// ---------- Sucursales: estado y horarios (portal del restaurante) ----------
//
// El estado de cada sucursal vive en la tabla `branch_settings`: si
// está activa, si está cerrada por el momento (pausa) y su horario por
// día de la semana. La primera vez que se pide, se siembra con las
// tres sucursales activas y el horario de siempre (11:00–22:00);
// desde entonces el dueño lo cambia desde el portal y tanto la vista
// del cliente como la validación de pedidos usan esta tabla.

const dayHoursSchema = z.object({
  open: z.string(),
  close: z.string(),
  closed: z.boolean(),
  allDay: z.boolean(),
});

const branchSettingsSchema = z.object({
  branch: z.string(),
  active: z.boolean(),
  paused: z.boolean(),
  // «Modo ocupado» (Etapa 2 de cocina): mientras está activo, la
  // cocina propone 30 minutos por defecto al aceptar (en vez de 15).
  busy: z.boolean(),
  // WhatsApp de la sucursal para los avisos (solo dígitos, con
  // código de país); "" cuando el dueño no lo ha configurado.
  whatsappPhone: z.string(),
  hours: z.array(dayHoursSchema),
});

interface BranchSettingsData {
  active: boolean;
  paused: boolean;
  busy: boolean;
  whatsappPhone: string;
  hours: WeekHours;
}

type BranchSettingsRow = typeof schema.branchSettings.$inferSelect;

// Lee el horario guardado; un JSON dañado o incompleto se completa con
// el horario por defecto para que la sucursal nunca quede sin horario.
function parseWeekHours(json: string): WeekHours {
  const fallback = defaultWeekHours();
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return fallback;
  }
  if (!Array.isArray(parsed)) return fallback;
  return fallback.map((day, index) => {
    const raw: unknown = parsed[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return day;
    const record = raw as Partial<DayHours>;
    const time = (value: unknown, keep: string) =>
      typeof value === "string" && /^\d{2}:\d{2}$/.test(value)
        ? value
        : keep;
    return {
      open: time(record.open, day.open),
      close: time(record.close, day.close),
      closed: record.closed === true,
      allDay: record.allDay === true,
    };
  });
}

function rowToSettings(row: BranchSettingsRow): BranchSettingsData {
  return {
    active: row.active === 1,
    paused: row.paused === 1,
    busy: row.busy === 1,
    whatsappPhone: row.whatsappPhone ?? "",
    hours: parseWeekHours(row.hoursJson),
  };
}

async function selectBranchRows(ctx: Ctx): Promise<BranchSettingsRow[]> {
  const db = ctx.db<typeof schema>();
  return await db
    .select()
    .from(schema.branchSettings)
    .orderBy(asc(schema.branchSettings.id));
}

// Lee la configuración de las sucursales; si falta alguna (primera
// vez), la siembra activa y con el horario por defecto.
async function loadBranchRows(ctx: Ctx): Promise<BranchSettingsRow[]> {
  const existing = await selectBranchRows(ctx);
  const missing = BRANCHES.filter(
    (branch) => !existing.some((row) => row.branch === branch),
  );
  if (missing.length === 0) return existing;
  const db = ctx.db<typeof schema>();
  const statements = missing.map((branch) =>
    db.insert(schema.branchSettings).values({
      branch,
      active: 1,
      paused: 0,
      hoursJson: JSON.stringify(defaultWeekHours()),
    }),
  );
  const [first, ...rest] = statements;
  if (first) {
    try {
      await db.batch([first, ...rest]);
    } catch {
      // Otra petición sembró al mismo tiempo: se lee lo que haya.
    }
  }
  return await selectBranchRows(ctx);
}

async function loadBranchSettings(
  ctx: Ctx,
  branch: string,
): Promise<BranchSettingsData> {
  const rows = await loadBranchRows(ctx);
  const row = rows.find((candidate) => candidate.branch === branch);
  if (!row) {
    return {
      active: true,
      paused: false,
      busy: false,
      whatsappPhone: "",
      hours: defaultWeekHours(),
    };
  }
  return rowToSettings(row);
}

// ---------- Tiempo real de cocina para el cliente ----------
//
// Estimación PÚBLICA de cuánto tardaría hoy un pedido «lo antes
// posible» en estar listo en una sucursal. Se calcula SOLO con
// señales reales de la propia cocina:
//
//   base = la mediana de lo que la cocina tardó HOY de verdad
//          (aceptado → listo) en los pedidos cuanto antes ya
//          terminados de la sucursal, si hay al menos 3 muestras
//          (recortada a 8–40 min); sin muestras bastantes, la base
//          es 15, la promesa por defecto de la propia cocina al
//          aceptar (sus pastillas son 10/15/20/25/30).
//   cola = lo que falta para la promesa MÁS lejana de los pedidos
//          ya en preparación (la cocina ya se comprometió a esa
//          hora: un pedido nuevo no sale antes de que ese
//          compromiso se cumpla), más 5 min por cada pedido
//          recibido que aún espera aceptación (trabajo que va por
//          delante en la fila).
//   bruto = max(base, promesa restante) + 5 × esperando;
//          con el «Modo ocupado» encendido se suman 10.
//   minutos = bruto redondeado a 5, entre 10 y 60.
//
// Solo cuentan los pedidos de HOY (día de Montréal), «lo antes
// posible», sin cancelar, sin marca de prueba y con el pago ya
// resuelto (un pago en línea aún sin confirmar no es trabajo de
// cocina todavía). Una sucursal que no está abierta (en pausa,
// desactivada o fuera de horario) NO devuelve número: devuelve su
// estado, y el cliente ve ese estado en vez de un tiempo
// inventado. No viaja ningún dato del personal ni de los pedidos:
// solo el número, el estado, el modo ocupado y cuántos pedidos
// activos hay.
const KITCHEN_ESTIMATE_DEFAULT_BASE = 15;
const KITCHEN_ESTIMATE_MIN_SAMPLES = 3;
const KITCHEN_ESTIMATE_WAITING_MINUTES = 5;
const KITCHEN_ESTIMATE_BUSY_MINUTES = 10;

interface KitchenEstimate {
  branch: string;
  state: "abierta" | "pausada" | "desactivada" | "fuera-de-horario";
  busy: boolean;
  minutes: number | null;
  activeOrders: number;
}

const kitchenEstimateSchema = z.object({
  branch: z.string(),
  state: z.enum(["abierta", "pausada", "desactivada", "fuera-de-horario"]),
  busy: z.boolean(),
  minutes: z.number().nullable(),
  activeOrders: z.number(),
});

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

async function buildKitchenEstimate(
  ctx: Ctx,
  branch: string,
  settings: BranchSettingsData,
  now: Date,
): Promise<KitchenEstimate> {
  const status = branchStatusAt(settings, now);
  const db = ctx.db<typeof schema>();
  const dayStart = torontoDayStartUtc(torontoDateString(now));
  // El trabajo de cocina que cuenta para la estimación: pedidos de
  // hoy, cuanto antes, vivos y ya cobrados o por cobrar en tienda.
  const workFilter = and(
    eq(schema.orders.branch, branch),
    gte(schema.orders.createdAt, dayStart),
    isNull(schema.orders.cancelledAt),
    eq(schema.orders.isTest, 0),
    ne(schema.orders.paymentStatus, "procesando"),
    or(
      isNull(schema.orders.pickupTime),
      eq(schema.orders.pickupTime, PICKUP_ASAP),
    ),
  );
  const active = await db
    .select({
      stage: schema.orders.stage,
      promisedAt: schema.orders.promisedAt,
    })
    .from(schema.orders)
    .where(and(workFilter, inArray(schema.orders.stage, [0, 1])));
  if (status.state !== "abierta") {
    return {
      branch,
      state: status.state,
      busy: settings.busy,
      minutes: null,
      activeOrders: active.length,
    };
  }
  let waiting = 0;
  let promisedRemaining = 0;
  for (const row of active) {
    if (row.stage === 0) waiting += 1;
    if (row.stage === 1 && row.promisedAt) {
      promisedRemaining = Math.max(
        promisedRemaining,
        (row.promisedAt.getTime() - now.getTime()) / 60000,
      );
    }
  }
  const finished = await db
    .select({
      acceptedAt: schema.orders.acceptedAt,
      readyAt: schema.orders.readyAt,
    })
    .from(schema.orders)
    .where(
      and(
        workFilter,
        gte(schema.orders.stage, 2),
        isNotNull(schema.orders.acceptedAt),
        isNotNull(schema.orders.readyAt),
      ),
    );
  const durations: number[] = [];
  for (const row of finished) {
    if (!row.acceptedAt || !row.readyAt) continue;
    const minutes =
      (row.readyAt.getTime() - row.acceptedAt.getTime()) / 60000;
    if (minutes > 0 && minutes <= 120) durations.push(minutes);
  }
  const base =
    durations.length >= KITCHEN_ESTIMATE_MIN_SAMPLES
      ? Math.min(40, Math.max(8, medianOf(durations)))
      : KITCHEN_ESTIMATE_DEFAULT_BASE;
  let raw =
    Math.max(base, promisedRemaining) +
    waiting * KITCHEN_ESTIMATE_WAITING_MINUTES;
  if (settings.busy) raw += KITCHEN_ESTIMATE_BUSY_MINUTES;
  const minutes = Math.min(60, Math.max(10, Math.round(raw / 5) * 5));
  return {
    branch,
    state: status.state,
    busy: settings.busy,
    minutes,
    activeOrders: active.length,
  };
}

const orderRequestSchema = z.object({
  key: z.string().min(8).max(80),
  branch: z.enum(BRANCHES),
  name: z.string().trim().min(1).max(80),
  phone: z.string().min(7).max(20),
  items: z.array(lineInputSchema).min(1).max(100),
  // "ASAP" o una hora "HH:MM" de hoy; se valida contra el horario y la
  // hora actual de Montréal en validateOrderRequest. En recogida es la
  // hora a la que el cliente pasa por su pedido; en entrega, la hora a
  // la que quiere que llegue a su domicilio (entrega programada).
  pickupTime: z.string().min(1).max(10).default(PICKUP_ASAP),
  // Propina como porcentaje del subtotal (antes de impuestos); el
  // servidor convierte a centavos con tipCentsFor y rechaza cualquier
  // porcentaje fuera de las opciones ofrecidas.
  tipPercent: z
    .number()
    .int()
    .refine((value) => TIP_PERCENTS.includes(value as (typeof TIP_PERCENTS)[number]), {
      message: "Propina inválida",
    })
    .default(0),
  // "recoger" en tienda, "entrega" a domicilio o "sala" («Comer
  // aquí»: el cliente ya está en el restaurante, entró por el QR de
  // la mesa y come ahí), en cualquiera de las tres sucursales. En
  // entrega, la dirección y el código postal son obligatorios y el
  // servidor cotiza el envío a $1.49/km; el cliente nunca envía el
  // costo. En sala no hay dirección ni envío: se comporta como la
  // recogida en todo (pago, impuestos, crédito), solo «Lo antes
  // posible» (sin hora programada).
  fulfillment: z
    .enum([FULFILLMENT_PICKUP, FULFILLMENT_DELIVERY, FULFILLMENT_DINE_IN])
    .default(FULFILLMENT_PICKUP),
  // Modo de la entrega a domicilio: "basico" (repartidores propios,
  // $1.49/km) o "expres" (socio externo, solo «Lo antes posible»).
  // El servidor cotiza el modo elegido al crear el pedido y guarda
  // la cotización; el cliente nunca envía el costo de envío.
  deliveryMode: z.enum(["basico", "expres"]).default("basico"),
  deliveryAddress: z.string().trim().min(8).max(160).optional(),
  deliveryPostalCode: z.string().trim().min(6).max(10).optional(),
  // Detalles de la entrega estilo Uber Eats (solo pedidos de entrega):
  // departamento, cómo recibe el cliente (en la puerta o en persona),
  // clave de acceso del edificio y notas para el repartidor. Todos
  // opcionales; el servidor los recorta y los vacíos quedan en null.
  deliveryUnit: z.string().trim().max(40).optional(),
  deliveryHandoff: z.enum(HANDOFF_OPTIONS).default(HANDOFF_DOOR),
  deliveryAccessCode: z.string().trim().max(40).optional(),
  deliveryNotes: z.string().trim().max(300).optional(),
  // Cupón de Marketing que el cliente escribió en el carrito. El
  // servidor lo busca en la tabla de promociones, valida su vigencia
  // y calcula el descuento con las líneas que él mismo cotizó: el
  // cliente nunca envía el monto del descuento.
  couponCode: z.string().trim().max(24).optional(),
  // Idioma que el cliente está viendo al pedir: se guarda en el
  // pedido y los SMS y la página de pago salen en ese idioma.
  lang: z.enum(["es", "fr", "en"]).default("fr"),
  // Clave del perfil del cliente en este dispositivo (su billetera),
  // si tiene uno: al pagar en línea, la página de Stripe sale a
  // nombre de su cliente de Stripe y le ofrece sus tarjetas
  // guardadas. Opcional: sin perfil, el pago es de invitado.
  profileKey: z.string().min(8).max(80).optional(),
  // Token de sesión de la cuenta, si el cliente entró: el servidor
  // resuelve la cuenta DUEÑA del token y el pedido nace ligado a
  // ella aunque la clave de perfil de este dispositivo sea otra
  // (segundo teléfono sin adoptar la clave, clave recreada…). Sin
  // token válido, manda la clave de perfil de siempre.
  accountToken: z.string().min(16).max(200).optional(),
  // Crédito Mariachi que el cliente eligió usar en este pedido
  // (centavos): solo un deseo — el servidor lo recorta a su saldo
  // disponible y a lo útil del pedido, y sin cuenta registrada vale
  // 0 siempre. Sin el campo, no se usa crédito.
  creditToUse: z.number().int().min(0).max(100_000_000).optional(),
});

type OrderRequest = z.infer<typeof orderRequestSchema>;

// Al terminar el pago (o cancelarlo), Stripe devuelve al cliente a la
// app. La dirección sale de APP_URL (la dirección pública de la app);
// la app confirma el pago sola desde el seguimiento del pedido.
// Se lee en cada pago (no en la carga del módulo) para que importar el
// módulo sin APP_URL no falle.

async function findOrderByKey(
  ctx: Ctx,
  key: string,
): Promise<OrderRow | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.orderKey, key))
    .limit(1);
  return rows[0];
}

interface DeliveryQuote {
  // Dirección completa que se guarda en el pedido.
  address: string;
  km: number;
  fee: number;
  // Modo cotizado: "basico" (fee = $1.49/km) o "expres" (fee = la
  // tarifa del socio SIN impuestos; el cliente paga esa tarifa con
  // los impuestos del socio como precio Exprés completo, pero esos
  // impuestos NO entran en el TPS/TVQ del pedido: son el traspaso
  // del costo que el socio factura al negocio — ver orderTotals).
  mode: string;
  // Solo en exprés: la cotización del socio que respalda el costo.
  uberQuoteId: string | null;
  uberFeeCents: number | null;
}

interface DeliveryDetails {
  unit: string | null;
  handoff: string;
  accessCode: string | null;
  notes: string | null;
}

// Recorta un texto opcional del cliente; si queda vacío, null.
function optionalText(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

const POSTAL_CODE_PATTERN = /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/;

// Cotiza el envío de una dirección desde una sucursal: valida el código
// postal, geocodifica y calcula la ruta por el handler privilegiado, y
// convierte los kilómetros a centavos con la regla de $1.49/km del
// catálogo. La usan la vista previa del carrito (quoteDelivery) y la
// creación del pedido, que siempre recalcula el costo.
async function quoteDeliveryFor(
  ctx: Ctx,
  branch: OrderRequest["branch"],
  streetAddress: string,
  postalCode: string,
): Promise<DeliveryQuote> {
  const postal = postalCode.trim().toUpperCase();
  if (!POSTAL_CODE_PATTERN.test(postal)) {
    throw new Error("Escribe un código postal válido (ej. H1X 1S9).");
  }
  const coords = BRANCH_COORDS[branch];
  const quote = await ctx.executePrivileged(privileged.deliveryQuote, {
    branchLat: coords.lat,
    branchLon: coords.lon,
    address: streetAddress + ", " + postal + ", Montréal, Québec, Canada",
  });
  return {
    address: streetAddress + ", Montréal, " + postal,
    km: quote.distanceKm,
    fee: deliveryFeeCents(quote.distanceKm),
    mode: "basico",
    uberQuoteId: null,
    uberFeeCents: null,
  };
}

// ---------- Entrega exprés (socio externo) ----------
//
// El cliente puede elegir «Exprés» en vez del «Delivery básico» de
// siempre: un socio externo manda a su repartidor y el cliente paga
// la tarifa del socio más los impuestos de esa tarifa, que es lo
// que el socio le cobra al negocio en su factura; ese impuesto se
// le traspasa al cliente sin contarse como TPS/TVQ del negocio
// (decisión del dueño, 2026-12-10: ver orderTotals en el catálogo). El nombre del socio NUNCA sale hacia
// el cliente: en la interfaz y en los textos solo existe «Exprés»
// (el módulo ./uber guarda la integración). Sin credenciales en el
// servidor, o si el socio no responde o no tiene repartidores, la
// opción simplemente no se ofrece y el básico sigue igual.

const DELIVERY_MODE_BASIC = "basico";
const DELIVERY_MODE_EXPRESS = "expres";
// Ventana para cancelar con reembolso completo un pedido ya pagado
// (recogida o entrega básica): 5 minutos desde que se creó. La
// entrega exprés pagada se puede cancelar pero NUNCA se reembolsa:
// el socio cobra por servicio en cuanto se crea la entrega y ese
// cobro no se recupera.
const CANCEL_REFUND_WINDOW_MS = 5 * 60 * 1000;
// Anulación automática por no aceptación (decisión del dueño,
// 2026-12-07): si la cocina no acepta un pedido en este plazo
// desde que VENCE — su creación si es «lo antes posible», o su
// hora programada si es programado — el sistema lo anula solo
// (maybeAutoAnnulOrder): sale del tablero activo, queda en el
// Historial marcado «Anulado automático» y, si ya estaba pagado,
// se reembolsa completo por la misma vía de la cancelación del
// cliente (sin la ventana de 5 minutos: la anulación es de la
// casa, no del cliente). Un pedido ya aceptado jamás se toca.
export const UNACCEPTED_ORDER_TTL_MINUTES = 120;
const UNACCEPTED_ORDER_TTL_MS = UNACCEPTED_ORDER_TTL_MINUTES * 60 * 1000;
// Teléfono de recogida cuando la sucursal no tiene un teléfono de
// avisos configurado: el teléfono de pedidos del negocio.
const EXPRESS_FALLBACK_PHONE = "+15149795528";
// Las cotizaciones del socio vencen a los 15 minutos: al crear la
// entrega de un pedido pagado, si la suya ya venció se cotiza otra.
const EXPRESS_QUOTE_TTL_MS = 15 * 60 * 1000;

// Teléfono a formato internacional (+…); null si no tiene los
// dígitos de un número válido. Acepta el número canadiense de
// siempre (10 dígitos, u 11 empezando en 1) y cualquier número que
// ya traiga su código de país (con «+» o en dígitos, 11–15 en total:
// así llegan los teléfonos internacionales que el cliente elige con
// el selector de país).
function toE164Phone(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  const digits = raw.replace(/[^0-9]/g, "");
  if (raw.startsWith("+")) {
    return digits.length >= 8 && digits.length <= 15 ? "+" + digits : null;
  }
  if (digits.length === 10) return "+1" + digits;
  if (digits.length >= 11 && digits.length <= 15) return "+" + digits;
  return null;
}

// Normaliza el teléfono de un cliente para GUARDARLO (solo dígitos,
// como siempre se ha guardado): el canadiense de 10 dígitos queda
// igual que hoy; el que trae código de país (con «+» o en dígitos)
// se guarda con su código incluido. Null si no es un teléfono
// válido: en internacional, 8–15 dígitos y nunca cero inicial.
function normalizeCustomerPhone(
  value: string | null | undefined,
): string | null {
  const raw = (value ?? "").trim();
  const digits = raw.replace(/[^0-9]/g, "");
  if (raw.startsWith("+")) {
    return digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0")
      ? digits
      : null;
  }
  if (digits.length === 10) return digits;
  if (digits.length >= 11 && digits.length <= 15 && !digits.startsWith("0")) {
    return digits;
  }
  return null;
}

// Lo que el cliente paga de envío exprés: la tarifa del socio MÁS
// los impuestos que el socio cobra sobre ella en su factura al
// negocio (su TPS 5% y su TVQ 9.975%, redondeados igual que en
// orderTotals). Es el precio Exprés completo que se le muestra al
// cliente al elegir; en el pedido, la tarifa sin impuestos queda
// como deliveryFee y su impuesto se suma al total como traspaso
// (deliveryTaxPassThrough de orderTotals), FUERA de los renglones
// de TPS/TVQ del pedido: no es un impuesto del negocio.
function expressFeeWithTaxesCents(feeCents: number): number {
  return feeCents + deliveryTaxPassThroughCents(feeCents);
}

interface ExpressQuote {
  // Tarifa del socio sin impuestos: se guarda como deliveryFee.
  fee: number;
  // Lo que el cliente paga de envío: la tarifa con los impuestos
  // del socio incluidos (traspaso, no impuesto del negocio).
  feeWithTaxes: number;
  etaMinutes: number | null;
  quoteId: string;
}

// Cotiza la entrega exprés de una sucursal a una dirección ya
// validada. Null ante cualquier problema (sin credenciales, sin
// repartidores, error del socio): la opción no se ofrece.
async function quoteExpressFor(
  branch: string,
  dropoffAddress: string,
  dropoffPhone: string,
  pickupPhone: string,
): Promise<ExpressQuote | null> {
  const config = uberConfigFromEnv();
  if (!config) return null;
  const quote = await quoteUberDelivery(config, {
    pickupAddress: branch + ", Montréal, Québec, Canada",
    dropoffAddress,
    pickupPhone,
    dropoffPhone,
  });
  if (!quote) return null;
  return {
    fee: quote.feeCents,
    feeWithTaxes: expressFeeWithTaxesCents(quote.feeCents),
    etaMinutes: quote.dropoffEtaMinutes,
    quoteId: quote.quoteId,
  };
}

async function validateOrderRequest(
  ctx: Ctx,
  args: OrderRequest,
): Promise<{
  phone: string;
  pickupTime: string;
  delivery: DeliveryQuote | null;
  details: DeliveryDetails | null;
}> {
  const isDelivery = args.fulfillment === FULFILLMENT_DELIVERY;
  const phone = normalizeCustomerPhone(args.phone);
  if (!phone) {
    throw new Error("Escribe un teléfono válido con su código de país.");
  }
  // «Comer aquí» (sala) es siempre «Lo antes posible»: el cliente
  // ya está sentado en el restaurante y la cocina lo prepara en
  // cuanto entra; no existe hora programada para comer en sala.
  if (
    args.fulfillment === FULFILLMENT_DINE_IN &&
    args.pickupTime !== PICKUP_ASAP
  ) {
    throw new Error(
      "«Comer aquí» es solo «Lo antes posible»: la cocina lo prepara en cuanto entra tu pedido.",
    );
  }
  // Estado de la sucursal según el portal del restaurante: desactivada
  // o cerrada por el momento no recibe pedidos, y el horario del día
  // que el dueño configuró manda en las horas de recogida y en si se
  // puede pedir «lo antes posible» (así salen también las entregas).
  const settings = await loadBranchSettings(ctx, args.branch);
  const status = branchStatusAt(settings);
  if (status.state === "desactivada") {
    throw new Error(
      "Esta sucursal está desactivada y no está recibiendo pedidos. Elige otra sucursal.",
    );
  }
  if (status.state === "pausada") {
    throw new Error(
      "Esta sucursal está cerrada por el momento. Elige otra sucursal o vuelve más tarde.",
    );
  }
  if (status.today.closed) {
    throw new Error(
      "Hoy esta sucursal está cerrada. Elige otra sucursal o vuelve otro día.",
    );
  }
  const pickupTime = validatePickupTimeFor(args.pickupTime, status.today);
  if (!pickupTime) {
    throw new Error(
      isDelivery
        ? "Esa hora de entrega ya no está disponible. Elige otra hora o «Lo antes posible»."
        : "Esa hora de recogida ya no está disponible. Elige otra hora o «Lo antes posible».",
    );
  }
  if (pickupTime === PICKUP_ASAP && status.state === "fuera-de-horario") {
    throw new Error(
      isDelivery
        ? "Esta sucursal está fuera de su horario ahora (hoy abre " +
            status.today.open +
            "–" +
            status.today.close +
            ") y no puede preparar tu entrega. Elige otra sucursal o vuelve dentro del horario."
        : "Esta sucursal está fuera de su horario ahora (hoy abre " +
            status.today.open +
            "–" +
            status.today.close +
            "). Elige una hora de recogida dentro del horario.",
    );
  }
  if (!isDelivery) return { phone, pickupTime, delivery: null, details: null };
  const streetAddress = (args.deliveryAddress ?? "").trim();
  if (streetAddress.length < 8) {
    throw new Error(
      "Escribe la dirección de entrega completa (número y calle).",
    );
  }
  let delivery = await quoteDeliveryFor(
    ctx,
    args.branch,
    streetAddress,
    args.deliveryPostalCode ?? "",
  );
  // Modo exprés: se cotiza en vivo con el socio y ESE costo manda.
  // Solo sale «Lo antes posible» (una hora programada es siempre
  // básica) y si el socio no puede con esta dirección ahora, el
  // pedido se rechaza con la explicación: nunca se cambia al
  // cliente a otro modo ni a otro precio sin que él lo elija.
  if (args.deliveryMode === DELIVERY_MODE_EXPRESS) {
    if (pickupTime !== PICKUP_ASAP) {
      throw new Error(
        translate(
          args.lang,
          "La entrega exprés solo está disponible para «Lo antes posible». Elige esa opción o cambia a «Delivery básico».",
        ),
      );
    }
    const express = await quoteExpressFor(
      args.branch,
      delivery.address,
      toE164Phone(phone) ?? EXPRESS_FALLBACK_PHONE,
      toE164Phone(settings.whatsappPhone) ?? EXPRESS_FALLBACK_PHONE,
    );
    if (!express) {
      throw new Error(
        translate(
          args.lang,
          "La entrega exprés no está disponible para esta dirección en este momento. Elige «Delivery básico» para completar tu pedido.",
        ),
      );
    }
    delivery = {
      ...delivery,
      fee: express.fee,
      mode: DELIVERY_MODE_EXPRESS,
      uberQuoteId: express.quoteId,
      uberFeeCents: express.fee,
    };
  }
  const details: DeliveryDetails = {
    unit: optionalText(args.deliveryUnit),
    handoff: args.deliveryHandoff,
    accessCode: optionalText(args.deliveryAccessCode),
    notes: optionalText(args.deliveryNotes),
  };
  return { phone, pickupTime, delivery, details };
}

// Cotiza las líneas del pedido contra el menú vigente de la
// sucursal; cualquier error de preparación se devuelve tal cual.
// Cada línea cotizada guarda su FOTO (platillo, entrada original y
// opciones elegidas con su grupo): es lo que permite a la cocina
// ofrecer un cambio de opción sobre el pedido ya creado y al
// servidor re-cotizar la línea si el cliente acepta el cambio.
function priceOrderLines(args: OrderRequest, menu: MenuEntry[]): PricedLine[] {
  // Precios avanzados (Etapa 3): el precio vigente de cada
  // platillo se resuelve AQUÍ, en el servidor, con la sucursal y
  // la modalidad de ESTE pedido (promocional vigente > sucursal >
  // modalidad > base), y priceLine cotiza sobre el menú ya
  // resuelto: ningún precio viene del cliente, como siempre. Los
  // platillos sin capas quedan idénticos (misma referencia).
  const priceCtx = {
    branch: args.branch,
    mode: priceModeForFulfillment(args.fulfillment),
  };
  const resolvedMenu = menu.map((entry) =>
    resolveEntryPrices(entry, priceCtx),
  );
  // Límite de unidades por platillo y pedido (Etapa 3): se suman
  // TODAS las líneas del mismo platillo (aunque vengan en
  // presentaciones o preparaciones distintas).
  const unitsByKey = new Map<string, number>();
  for (const item of args.items) {
    const entry = menu[item.product];
    if (!entry) continue;
    unitsByKey.set(entry.key, (unitsByKey.get(entry.key) ?? 0) + item.count);
  }
  for (const entry of menu) {
    if (!entry.orderLimit) continue;
    const units = unitsByKey.get(entry.key) ?? 0;
    if (units > entry.orderLimit) {
      throw new Error(
        "De «" +
          entry.name +
          "» puedes pedir hasta " +
          entry.orderLimit +
          " por pedido.",
      );
    }
  }
  try {
    return args.items.map((item) => {
      const input = item as LineInput;
      const priced = priceLine(input, resolvedMenu);
      const entry = resolvedMenu[input.product];
      if (!entry) return priced;
      // En un platillo con grupos EXTENDIDOS, la foto guarda las
      // elecciones por grupo (`picks`, ya validadas por priceLine)
      // y la lista aplanada se RECONSTRUYE desde ellas: lo que el
      // cliente haya mandado en `options` no manda sobre el orden
      // ni el contenido de la foto.
      const storedInput: LineInput = {
        product: input.product,
        variant: input.variant,
        options:
          entry.choiceDefs && input.picks
            ? flattenPicks(entry.choiceDefs, input.picks)
            : [...input.options],
        count: input.count,
        ...(input.custom ? { custom: input.custom } : {}),
        ...(input.picks
          ? {
              picks: Object.fromEntries(
                Object.entries(input.picks).map(([group, chosen]) => [
                  group,
                  [...chosen],
                ]),
              ),
            }
          : {}),
      };
      return {
        ...priced,
        itemKey: entry.key,
        input: storedInput,
        selections: selectionsForLine(entry, storedInput),
      };
    });
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Selección inválida",
    );
  }
}

function priceOrderItems(
  args: OrderRequest,
  menu: MenuEntry[],
  deliveryFee = 0,
  discount = 0,
  creditUsed = 0,
  expressDelivery = false,
): {
  lines: PricedLine[];
  totals: ReturnType<typeof orderTotals>;
} {
  const lines = priceOrderLines(args, menu);
  const subtotal = lines.reduce(
    (sum, line) => sum + line.cents * line.count,
    0,
  );
  let tip: number;
  try {
    tip = tipCentsFor(subtotal, args.tipPercent);
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Propina inválida",
    );
  }
  return {
    lines,
    totals: orderTotals(subtotal, tip, deliveryFee, discount, creditUsed, expressDelivery),
  };
}

// Resuelve el cupón de Marketing del pedido: lo busca por código,
// valida que esté activo, dentro de su vigencia y que el subtotal
// alcance el mínimo, y calcula el descuento sobre las líneas ya
// cotizadas por el servidor. Sin cupón, descuento 0. Un cupón que no
// aplica rechaza el pedido con la explicación, para que el cliente
// lo quite o lo corrija en el carrito en vez de pagar de más.
async function resolveCouponDiscount(
  ctx: Ctx,
  args: OrderRequest,
  lines: PricedLine[],
  menu: MenuEntry[],
): Promise<{
  discount: number;
  couponCode: string | null;
  promoCodeId: number | null;
}> {
  const code = (args.couponCode ?? "").trim().toUpperCase();
  if (!code) return { discount: 0, couponCode: null, promoCodeId: null };
  const promo = await findPromotionByCode(ctx, code);
  if (!promo) {
    // No es una promoción genérica: puede ser un código impreso de
    // un solo uso (publicidad impresa). Se valida contra su lote y
    // descuenta su porcentaje sobre todo el pedido; el reclamo del
    // código (marcarlo usado) pasa cuando el pedido se confirma.
    const entry = await findUniquePromoCode(ctx, code);
    if (!entry) {
      throw new Error(
        translate(
          args.lang,
          "El cupón «{code}» no existe. Revisa el código o quítalo para continuar.",
          { code },
        ),
      );
    }
    const uniqueSubtotal = lines.reduce(
      (sum, line) => sum + line.cents * line.count,
      0,
    );
    const uniqueProblem = uniquePromoProblem(entry, uniqueSubtotal, args.lang);
    if (uniqueProblem) throw new Error(uniqueProblem);
    const uniqueDiscount = promoDiscountCents(
      {
        kind: PROMO_KIND_PERCENT,
        percent: entry.batch.percent,
        itemKey: null,
        itemKeys: [],
        buyQty: 0,
        getQty: 0,
      },
      lines,
      args.items.map((item) => menu[item.product]?.key ?? null),
    );
    if (uniqueDiscount <= 0) {
      throw new Error(
        translate(args.lang, "El cupón «{code}» no descuenta nada en este pedido.", {
          code: entry.code.code,
        }),
      );
    }
    return {
      discount: uniqueDiscount,
      couponCode: entry.code.code,
      promoCodeId: entry.code.id,
    };
  }
  const subtotal = lines.reduce(
    (sum, line) => sum + line.cents * line.count,
    0,
  );
  const problem = promotionProblem(promo, subtotal, args.lang);
  if (problem) throw new Error(problem);
  const lineKeys = args.items.map(
    (item) => menu[item.product]?.key ?? null,
  );
  const scopedKeys =
    promo.kind === PROMO_KIND_PERCENT
      ? parsePromoItemKeys(promo.itemKeysJson)
      : [];
  const discount = promoDiscountCents(
    {
      kind: promo.kind,
      percent: promo.percent,
      itemKey: promo.itemKey,
      itemKeys: scopedKeys,
      buyQty: promo.buyQty,
      getQty: promo.getQty,
    },
    lines,
    lineKeys,
  );
  if (discount <= 0) {
    const itemName = promo.itemKey
      ? (menu.find((entry) => entry.key === promo.itemKey)?.name ??
        translate(args.lang, "el platillo de la promoción"))
      : "";
    if (promo.kind === PROMO_KIND_BOGO) {
      throw new Error(
        translate(
          args.lang,
          "El cupón «{code}» es compra {buy} y llévate {get} gratis en «{name}»: agrega al menos {n} piezas de ese platillo para que aplique.",
          {
            code: promo.code,
            buy: promo.buyQty,
            get: promo.getQty,
            name: menuText(args.lang, itemName),
            n: promo.buyQty + promo.getQty,
          },
        ),
      );
    }
    if (scopedKeys.length > 0) {
      const names = scopedKeys
        .map(
          (key) => menu.find((entry) => entry.key === key)?.name ?? null,
        )
        .filter((name): name is string => name != null);
      throw new Error(
        translate(
          args.lang,
          "El cupón «{code}» solo descuenta en {names}. Agrega alguno de esos platillos para que aplique.",
          {
            code: promo.code,
            names:
              names.length > 0
                ? dishNamesTextI18n(args.lang, names)
                : translate(args.lang, "los platillos de la promoción"),
          },
        ),
      );
    }
    throw new Error(
      translate(args.lang, "El cupón «{code}» no descuenta nada en este pedido.", {
        code: promo.code,
      }),
    );
  }
  return { discount, couponCode: promo.code, promoCodeId: null };
}

// ---------- Descuento de bienvenida (primer pedido) ----------
//
// Regla del dueño: un cliente RECIÉN registrado tiene 30% de
// descuento en su PRIMER pedido, automático y sin código. «Primer
// pedido» se lee de los pedidos de la cuenta: sigue disponible
// mientras la cuenta no tenga ningún pedido NO cancelado y SIN
// cupón a su nombre (orders.customer_id = su cuenta,
// cancelled_at IS NULL, coupon_code IS NULL). Así, sin banderas
// que consumir:
//  - si el primer pedido se cancela, el descuento vuelve a estar
//    disponible en el siguiente intento (el cancelado no cuenta);
//  - si el primer pedido lo ganó un cupón mayor, la bienvenida NO
//    se consume: ese pedido trae coupon_code y no cuenta, y un
//    pedido posterior aún recibe el 30%.
// Los invitados no tienen cuenta y no reciben nada.
//
// Si el pedido también trae un cupón o un código impreso, aplica
// SOLO el descuento mayor: si gana el cupón/código, se aplica y un
// código impreso se reclama como siempre; si gana la bienvenida,
// el código escrito NO se aplica y un código impreso NO se
// reclama (queda sin usar).
const WELCOME_DISCOUNT_PERCENT = 30;
const DISCOUNT_SOURCE_WELCOME = "welcome";

// Una fila de customers es CUENTA (no solo el perfil de un
// dispositivo) cuando está verificada por correo o tiene
// contraseña: la misma definición que usa la entrada por correo.
function isAccountRow(row: CustomerRow): boolean {
  return row.emailVerified === 1 || row.passwordHash != null;
}

// La cuenta dueña de la clave de perfil con la que se está
// pidiendo; null para invitados (su fila es solo el perfil del
// dispositivo) y cuando el pedido no trae clave de perfil.
async function findOrderAccount(
  ctx: Ctx,
  profileKey: string | undefined,
): Promise<CustomerRow | null> {
  if (!profileKey) return null;
  const row = await findCustomerByKey(ctx, profileKey);
  return row && isAccountRow(row) ? row : null;
}

// ¿La cuenta sigue en su primer pedido? Cuenta los pedidos a su
// nombre que SÍ consumen la bienvenida: los NO cancelados y SIN
// cupón (un primer pedido ganado por un cupón mayor no la
// consume, y uno cancelado tampoco). Con cero, el descuento de
// bienvenida aplica. Los pedidos se ligan a la cuenta al crearse
// (customerId), así que un primer pedido pagado al recoger
// también cuenta.
async function welcomeDiscountEligible(
  ctx: Ctx,
  customerId: number,
): Promise<boolean> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.customerId, customerId),
        isNull(schema.orders.cancelledAt),
        isNull(schema.orders.couponCode),
      ),
    )
    .limit(1);
  return rows.length === 0;
}

// El descuento final de un pedido nuevo: el cupón/código de
// siempre y, si quien pide tiene cuenta en su primer pedido, el
// 30% de bienvenida; gana el mayor. Devuelve también la cuenta
// resuelta (para ligar el pedido a su historial) y el origen del
// descuento ganador («welcome» o null cuando ganó el cupón o no
// hubo descuento).
// La cuenta dueña de un pedido que se está creando: primero el
// token de sesión (la prueba más fuerte: el cliente entró en ESTE
// dispositivo), y si no hay token válido, la cuenta de la clave de
// perfil de siempre. Resolver por token evita que un pedido quede
// huérfano de historial cuando la clave del dispositivo no es la
// de la cuenta (segundo teléfono, clave recreada al entrar).
async function resolveOrderAccount(
  ctx: Ctx,
  args: { profileKey?: string; accountToken?: string },
): Promise<CustomerRow | null> {
  if (args.accountToken) {
    const bySession = await findCustomerBySession(ctx, args.accountToken);
    if (bySession && isAccountRow(bySession)) return bySession;
  }
  return findOrderAccount(ctx, args.profileKey);
}

async function resolveOrderDiscount(
  ctx: Ctx,
  args: OrderRequest,
  lines: PricedLine[],
  menu: MenuEntry[],
): Promise<{
  discount: number;
  couponCode: string | null;
  promoCodeId: number | null;
  discountSource: string | null;
  accountId: number | null;
}> {
  const account = await resolveOrderAccount(ctx, args);
  let coupon: {
    discount: number;
    couponCode: string | null;
    promoCodeId: number | null;
  } = { discount: 0, couponCode: null, promoCodeId: null };
  let couponError: unknown = null;
  try {
    coupon = await resolveCouponDiscount(ctx, args, lines, menu);
  } catch (error) {
    couponError = error;
  }
  let welcome = 0;
  if (account && (await welcomeDiscountEligible(ctx, account.id))) {
    const lineKeys = args.items.map(
      (item) => menu[item.product]?.key ?? null,
    );
    welcome = promoDiscountCents(
      {
        kind: PROMO_KIND_PERCENT,
        percent: WELCOME_DISCOUNT_PERCENT,
        itemKey: null,
        itemKeys: [],
        buyQty: 0,
        getQty: 0,
      },
      lines,
      lineKeys,
    );
  }
  if (welcome > coupon.discount) {
    // Gana la bienvenida: el código escrito no se aplica y un
    // código impreso NO se reclama (el pedido nace sin couponCode,
    // así que claimUniquePromoCode no lo toca y queda sin usar).
    return {
      discount: welcome,
      couponCode: null,
      promoCodeId: null,
      discountSource: DISCOUNT_SOURCE_WELCOME,
      accountId: account?.id ?? null,
    };
  }
  // Gana el cupón (o no hay descuento): si el cupón traía un
  // problema (no existe, venció, no descuenta en este pedido) y no
  // hay bienvenida que lo cubra, el error se mantiene como hoy.
  if (couponError) throw couponError;
  return {
    ...coupon,
    discountSource: null,
    accountId: account?.id ?? null,
  };
}

// ---------- Código público del pedido ----------
//
// Cada pedido lleva un código de 5 caracteres («C9D8E», «4120D»,
// «80E39») que es como el cliente, la cocina y el dueño se refieren
// a él, en vez del número consecutivo. El alfabeto excluye 0/O y
// 1/I a propósito: el código se lee en voz alta por teléfono y
// esas parejas se confunden. 32 símbolos ^ 5 = ~33 millones de
// códigos: la colisión es rarísima, y aun así la generación
// comprueba que el código no exista y el índice único de la base
// es la garantía final (si dos creaciones chocaran, la perdedora
// reintenta con otro código).
const ORDER_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const ORDER_CODE_LENGTH = 5;

function randomOrderCode(): string {
  let code = "";
  for (let i = 0; i < ORDER_CODE_LENGTH; i += 1) {
    code += ORDER_CODE_ALPHABET[randomInt(ORDER_CODE_ALPHABET.length)];
  }
  return code;
}

// Un código que ningún pedido tiene todavía: sortea y comprueba,
// con tope de intentos (con millones de códigos libres, agotar los
// intentos significaría que algo más está mal).
async function generateOrderCode(ctx: Ctx): Promise<string> {
  const db = ctx.db<typeof schema>();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = randomOrderCode();
    const clash = await db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(eq(schema.orders.code, candidate))
      .limit(1);
    if (!clash[0]) return candidate;
  }
  throw new Error("No se pudo generar un código de pedido único.");
}

// ¿El error es el índice único del código? Solo ese se reintenta
// con otro código; cualquier otro error (incluido el de la clave
// de idempotencia del cliente) sube tal cual.
function isOrderCodeClash(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes("UNIQUE constraint failed") &&
    error.message.includes("orders.code")
  );
}

// Relleno de códigos para los pedidos anteriores a la función
// (migración 0047): les asigna el suyo, en tandas, sin tocar los
// que ya lo tienen. Idempotente: sin pedidos sin código no hace
// nada. Lo llama el barrido del arranque y, por si el proceso
// arrancó antes de la migración, las lecturas de pedidos lo
// aseguran una vez por proceso.
export async function backfillOrderCodes(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  let assigned = 0;
  for (;;) {
    const pending = await db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(isNull(schema.orders.code))
      .orderBy(asc(schema.orders.id))
      .limit(500);
    if (pending.length === 0) return assigned;
    for (const row of pending) {
      // Reintento por fila: si otra pasada asignó el código
      // sorteado primero, se sortea otro. La actualización solo
      // toca la fila si sigue sin código.
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const candidate = randomOrderCode();
        try {
          const updated = await db
            .update(schema.orders)
            .set({ code: candidate })
            .where(
              and(
                eq(schema.orders.id, row.id),
                isNull(schema.orders.code),
              ),
            )
            .returning({ id: schema.orders.id });
          if (updated[0]) assigned += 1;
          break;
        } catch (error) {
          if (!isOrderCodeClash(error)) throw error;
        }
      }
    }
  }
}

let orderCodesEnsured: Promise<void> | null = null;

// Asegura el relleno una sola vez por proceso: las lecturas de
// pedidos lo llaman y, tras la primera pasada completa, es un
// no-op (los pedidos nuevos ya nacen con código).
function ensureOrderCodesBackfilled(ctx: Ctx): Promise<void> {
  if (!orderCodesEnsured) {
    orderCodesEnsured = backfillOrderCodes(ctx)
      .then(() => undefined)
      .catch(() => {
        // Si el relleno falla (p. ej. la migración aún no corre),
        // no se marca como hecho: la siguiente lectura reintenta.
        orderCodesEnsured = null;
      });
  }
  return orderCodesEnsured;
}

async function insertOrder(
  ctx: Ctx,
  args: OrderRequest,
  phone: string,
  pickupTime: string,
  priced: ReturnType<typeof priceOrderItems>,
  delivery: DeliveryQuote | null,
  details: DeliveryDetails | null,
  payment: {
    paymentStatus: string;
    stripeSessionId?: string;
    stripeCheckoutUrl?: string;
    stripeLivemode?: number;
    // Cliente del perfil (customers.id) cuando pidió con su
    // billetera, y el PaymentIntent cuando pagó con tarjeta guardada.
    customerId?: number | null;
    stripePaymentIntentId?: string;
    // Código del cupón de Marketing aplicado (null sin cupón); el
    // monto del descuento viaja en priced.totals.discount.
    couponCode?: string | null;
    // Origen del descuento cuando no vino de un cupón: «welcome»
    // si lo ganó el 30% de bienvenida del primer pedido.
    discountSource?: string | null;
    // Crédito Mariachi apartado por este pedido (centavos): la
    // reserva vive en esta columna desde la creación y se asienta
    // como 'spend' al completarse el pedido.
    creditUsed?: number;
  },
): Promise<OrderRow> {
  const db = ctx.db<typeof schema>();
  // El pedido nace con su código público: se sortea uno libre y,
  // si dos creaciones simultáneas chocaran contra el índice único,
  // se reintenta con otro código (la clave de idempotencia del
  // cliente no se toca: su error sigue subiendo tal cual).
  let row: OrderRow | undefined;
  for (let attempt = 0; attempt < 10 && !row; attempt += 1) {
    const code = await generateOrderCode(ctx);
    try {
      const inserted = await db
        .insert(schema.orders)
        .values({
          code,
          orderKey: args.key,
          branch: args.branch,
          customerName: args.name,
          phone,
          linesJson: JSON.stringify(priced.lines),
          subtotal: priced.totals.subtotal,
          discount: priced.totals.discount,
          couponCode: payment.couponCode ?? null,
          discountSource: payment.discountSource ?? null,
          tps: priced.totals.tps,
          tvq: priced.totals.tvq,
          tip: priced.totals.tip,
          total: priced.totals.total,
          stage: 0,
          pickupTime,
          // Con cotización de envío el pedido es de entrega; sin
          // ella manda lo que el cliente eligió: «recoger» o
          // «sala» («Comer aquí» del modo local por QR).
          fulfillment: delivery ? FULFILLMENT_DELIVERY : args.fulfillment,
          deliveryAddress: delivery?.address ?? null,
          deliveryKm: delivery?.km ?? null,
          deliveryFee: delivery?.fee ?? 0,
          deliveryMode: delivery?.mode ?? DELIVERY_MODE_BASIC,
          uberQuoteId: delivery?.uberQuoteId ?? null,
          uberFeeCents: delivery?.uberFeeCents ?? null,
          deliveryUnit: details?.unit ?? null,
          deliveryHandoff: details?.handoff ?? null,
          deliveryAccessCode: details?.accessCode ?? null,
          deliveryNotes: details?.notes ?? null,
          lang: args.lang,
          paymentStatus: payment.paymentStatus,
          stripeSessionId: payment.stripeSessionId ?? null,
          stripeCheckoutUrl: payment.stripeCheckoutUrl ?? null,
          stripeLivemode: payment.stripeLivemode ?? null,
          customerId: payment.customerId ?? null,
          stripePaymentIntentId: payment.stripePaymentIntentId ?? null,
          creditUsed: payment.creditUsed ?? 0,
        })
        .returning();
      row = inserted[0];
    } catch (error) {
      if (!isOrderCodeClash(error)) throw error;
    }
  }
  if (!row) throw new Error("No se pudo guardar el pedido.");
  ctx.invalidateQueries();
  return row;
}

// Crea la entrega exprés de un pedido YA PAGADO que la eligió: se
// llama desde cada camino que confirma un pago (webhook de Stripe,
// confirmación del pago con Checkout, pago con tarjeta guardada).
// Si la cotización guardada ya venció (más de 15 minutos), se
// cotiza otra antes de crear. Un fallo del socio NUNCA detiene ni
// revierte el pago: el pedido queda pagado y visible para el
// personal, y el problema queda escrito en el registro del servidor
// con el número de pedido. Sin entrega creada no hay repartidor
// exprés, pero el pedido no se pierde.
export async function ensureExpressDelivery(
  ctx: Ctx,
  row: OrderRow,
): Promise<void> {
  try {
    if (
      row.cancelledAt ||
      row.deliveryMode !== DELIVERY_MODE_EXPRESS ||
      row.fulfillment !== FULFILLMENT_DELIVERY ||
      row.paymentStatus !== "pagado" ||
      row.uberDeliveryId ||
      !row.deliveryAddress
    ) {
      return;
    }
    const config = uberConfigFromEnv();
    if (!config) {
      console.error(
        "[expres] El pedido #" +
          row.id +
          " está pagado con entrega exprés, pero el servidor no tiene las credenciales del socio: la entrega NO se creó. Hay que despacharla a mano.",
      );
      return;
    }
    const db = ctx.db<typeof schema>();
    const settings = await loadBranchSettings(ctx, row.branch);
    const pickupPhone =
      toE164Phone(settings.whatsappPhone) ?? EXPRESS_FALLBACK_PHONE;
    const dropoffPhone = toE164Phone(row.phone) ?? EXPRESS_FALLBACK_PHONE;
    let quoteId = row.uberQuoteId;
    let uberFeeCents = row.uberFeeCents;
    if (
      !quoteId ||
      Date.now() - row.createdAt.getTime() > EXPRESS_QUOTE_TTL_MS
    ) {
      const fresh = await quoteExpressFor(
        row.branch,
        row.deliveryAddress,
        dropoffPhone,
        pickupPhone,
      );
      if (!fresh) {
        console.error(
          "[expres] El pedido #" +
            row.id +
            " está pagado con entrega exprés, pero su cotización venció y el socio no dio otra: la entrega NO se creó. Hay que despacharla a mano.",
        );
        return;
      }
      quoteId = fresh.quoteId;
      uberFeeCents = fresh.fee;
      await db
        .update(schema.orders)
        .set({ uberQuoteId: quoteId, uberFeeCents })
        .where(eq(schema.orders.id, row.id));
    }
    let lines: PricedLine[] = [];
    try {
      const parsed: unknown = JSON.parse(row.linesJson);
      if (Array.isArray(parsed)) lines = parsed as PricedLine[];
    } catch {
      lines = [];
    }
    const notes = [
      row.deliveryUnit ? "Depto " + row.deliveryUnit : null,
      row.deliveryAccessCode
        ? "Clave de acceso: " + row.deliveryAccessCode
        : null,
      row.deliveryHandoff === "persona"
        ? "Entregar en persona"
        : "Dejar en la puerta",
      row.deliveryNotes,
    ]
      .filter((part): part is string => part != null && part !== "")
      .join(" · ");
    const createRequest = {
      pickupName: "El Mariachi",
      pickupAddress: row.branch + ", Montréal, Québec, Canada",
      pickupPhone,
      dropoffName: row.customerName,
      dropoffAddress: row.deliveryAddress,
      dropoffPhone,
      dropoffNotes: notes || undefined,
      manifestItems: lines.map((line) => ({
        name: String(line.label),
        quantity: Number(line.count),
        price: Number(line.cents),
      })),
      manifestTotalValue: row.subtotal,
      externalId: row.orderKey,
    };
    let created = await createUberDelivery(config, {
      ...createRequest,
      quoteId,
    });
    if (!created) {
      // Reintento inmediato con cotización FRESCA, sea cual sea la
      // causa del rechazo: la más común es que la cotización
      // guardada ya venció — las del socio viven 15 minutos y la de
      // un pedido se pide en el carrito, mucho antes de que el pago
      // se confirme, así que medir su edad desde la creación del
      // pedido no detecta el vencimiento real. Pedir otra y
      // reintentar descarta ese motivo; si el socio vuelve a
      // rechazar, el detalle de su error ya quedó en el registro
      // (ver uber.ts) y el pedido se despacha a mano.
      const fresh = await quoteExpressFor(
        row.branch,
        row.deliveryAddress,
        dropoffPhone,
        pickupPhone,
      );
      if (fresh && fresh.quoteId !== quoteId) {
        quoteId = fresh.quoteId;
        uberFeeCents = fresh.fee;
        await db
          .update(schema.orders)
          .set({ uberQuoteId: quoteId, uberFeeCents })
          .where(eq(schema.orders.id, row.id));
        created = await createUberDelivery(config, {
          ...createRequest,
          quoteId,
        });
      }
    }
    if (!created) {
      console.error(
        "[expres] El pedido #" +
          row.id +
          " está pagado con entrega exprés, pero el socio no aceptó la creación: la entrega NO se creó. Hay que despacharla a mano.",
      );
      return;
    }
    await db
      .update(schema.orders)
      .set({
        uberDeliveryId: created.deliveryId,
        uberTrackingUrl: created.trackingUrl,
        expressStatus: "searching",
      })
      .where(eq(schema.orders.id, row.id));
    // Viaje nuevo: la foto del repartidor del viaje anterior (si
    // la hubiera) muere aquí; la del viaje nuevo nace con la
    // primera sincronización.
    await db
      .delete(schema.expressCourierTracking)
      .where(eq(schema.expressCourierTracking.orderId, row.id));
    // El éxito también se anota: hasta hoy crear bien no dejaba
    // rastro y un fallo solo se encontraba por ausencia.
    console.log(
      "[expres] Entrega exprés creada para el pedido #" +
        row.id +
        " (" +
        created.deliveryId +
        ")",
    );
    ctx.invalidateQueries();
  } catch (error) {
    console.error(
      "[expres] Error creando la entrega exprés del pedido #" +
        row.id +
        ":",
      error,
    );
  }
}

// ---------- Autorreparación de entregas exprés ----------
//
// Si la creación de la entrega falla cuando el pago se confirma
// (el socio rechazó, su red falló…), el pedido queda pagado y sin
// repartidor, y antes nadie se enteraba hasta que el cliente
// reclamaba. Ahora la creación se reintenta sola cuando el
// cliente mira su seguimiento o la cocina abre su tablero, y
// también cuando el socio CANCELA una entrega ya creada (se crea
// otra con cotización fresca, como hacen las plataformas).
// Frenos, para no crear entregas fantasma ni pelear con el socio:
// un intento por minuto y por pedido, solo pedidos de las
// últimas 6 horas (pasado ese tiempo el pedido ya se despachó a
// mano o se resolvió con el cliente) y un máximo de recreaciones
// por cancelaciones del socio por pedido.
const expressEnsureAttemptedAt = new Map<number, number>();
const EXPRESS_ENSURE_RETRY_MS = 60 * 1000;
const EXPRESS_ENSURE_WINDOW_MS = 6 * 60 * 60 * 1000;
const expressRecreations = new Map<number, number>();
const EXPRESS_MAX_RECREATIONS = 5;

// Estado crudo del socio → estado normalizado de la app, el que
// viaja al cliente y a la cocina («searching», «courier_coming»,
// «picked_up», «delivered», «canceled»). Null si el socio manda
// algo que la app no conoce: se conserva el estado anterior.
function normalizeExpressStatus(raw: string): string | null {
  switch (raw) {
    case "pending":
      return "searching";
    case "pickup":
      return "courier_coming";
    case "pickup_complete":
    case "dropoff":
      return "picked_up";
    case "delivered":
      return "delivered";
    case "canceled":
    case "returned":
      return "canceled";
    default:
      return null;
  }
}

// Reintento de creación para un pedido exprés pagado que se quedó
// sin entrega. Devuelve la fila tal como quedó (releída si la
// entrega se creó) para que la respuesta que la disparó — el
// seguimiento del cliente o el tablero de cocina — ya lo refleje.
// Nunca lanza: cualquier problema deja el pedido como estaba.
async function healExpressDeliveryIfStuck(
  ctx: Ctx,
  row: OrderRow,
): Promise<OrderRow> {
  if (
    row.cancelledAt ||
    row.deliveryMode !== DELIVERY_MODE_EXPRESS ||
    row.fulfillment !== FULFILLMENT_DELIVERY ||
    row.paymentStatus !== "pagado" ||
    row.uberDeliveryId ||
    row.stage >= DELIVERY_FINAL_STAGE ||
    Date.now() - row.createdAt.getTime() > EXPRESS_ENSURE_WINDOW_MS ||
    (expressRecreations.get(row.id) ?? 0) >= EXPRESS_MAX_RECREATIONS
  ) {
    return row;
  }
  const last = expressEnsureAttemptedAt.get(row.id) ?? 0;
  if (Date.now() - last < EXPRESS_ENSURE_RETRY_MS) return row;
  expressEnsureAttemptedAt.set(row.id, Date.now());
  await ensureExpressDelivery(ctx, row);
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.id, row.id))
    .limit(1);
  return rows[0] ?? row;
}

// El socio canceló (o devolvió sin entregar) la entrega de un
// pedido que sigue activo y pagado: se limpia la entrega muerta,
// el pedido queda marcado «canceled» y se crea OTRA con
// cotización fresca. Si ya se recreó demasiadas veces, o el
// pedido salió de la ventana de reintento, queda marcado y
// anotado para despacho a mano — la cocina lo ve por el aviso de
// «sin repartidor» de su tarjeta.
async function redispatchExpressDelivery(
  ctx: Ctx,
  row: OrderRow,
): Promise<OrderRow> {
  const db = ctx.db<typeof schema>();
  const cleared: OrderRow = {
    ...row,
    uberDeliveryId: null,
    uberQuoteId: null,
    uberTrackingUrl: null,
    expressStatus: "canceled",
  };
  await db
    .update(schema.orders)
    .set({
      uberDeliveryId: null,
      uberQuoteId: null,
      uberTrackingUrl: null,
      expressStatus: "canceled",
    })
    .where(eq(schema.orders.id, row.id));
  // La foto del repartidor era de ESE viaje: muere con él.
  await db
    .delete(schema.expressCourierTracking)
    .where(eq(schema.expressCourierTracking.orderId, row.id));
  const recreations = expressRecreations.get(row.id) ?? 0;
  if (
    row.paymentStatus !== "pagado" ||
    Date.now() - row.createdAt.getTime() > EXPRESS_ENSURE_WINDOW_MS
  ) {
    console.error(
      "[expres] El socio canceló la entrega del pedido #" +
        row.id +
        " y ya no se recrea sola (pedido fuera de la ventana de reintento): hay que despacharla a mano.",
    );
    ctx.invalidateQueries();
    return cleared;
  }
  if (recreations >= EXPRESS_MAX_RECREATIONS) {
    console.error(
      "[expres] El socio canceló la entrega del pedido #" +
        row.id +
        " y ya se recreó " +
        EXPRESS_MAX_RECREATIONS +
        " veces: no se crea otra sola. Hay que despacharla a mano.",
    );
    ctx.invalidateQueries();
    return cleared;
  }
  expressRecreations.set(row.id, recreations + 1);
  console.log(
    "[expres] El socio canceló la entrega del pedido #" +
      row.id +
      "; creando otra",
  );
  await ensureExpressDelivery(ctx, cleared);
  const rows = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.id, row.id))
    .limit(1);
  return rows[0] ?? cleared;
}

// ---------- Foto del repartidor exprés (solo cocina) ----------
//
// El objeto «delivery» del socio trae, además del estado, la hora
// estimada de llegada a la sucursal, la inminencia y el bloque del
// repartidor (nombre, nota, foto, vehículo, placa parcial,
// teléfono anonimizado y ubicación). Esa foto se guarda en
// express_courier_tracking y SOLO viaja al tablero de cocina
// (listKitchenOrders): el pedido público del cliente no la ve
// nunca. La alimentan dos caminos con el mismo aplicador:
//  - el sondeo (GET de la entrega), desde el seguimiento del
//    cliente (45 s) y desde el tablero de cocina (10 s);
//  - el webhook oficial del socio (event.courier_update /
//    event.delivery_status), cuando el dueño lo registre en su
//    panel: llega solo, cada ~20 s desde que hay repartidor.
// Si el socio cambia de repartidor, la foto se reemplaza entera;
// si recrea la entrega, la foto del viaje muerto se borra.

// Tramo en que el socio marca «inminente»: con estado «pickup»
// el repartidor está a ~1 min / ~80 m de la SUCURSAL; con
// «dropoff», del domicilio del cliente. Solo el primero le
// importa a la cocina para empacar.
function expressImminentLeg(
  detail: UberDeliveryDetail,
): "pickup" | "dropoff" | null {
  if (!detail.courierImminent) return null;
  if (detail.status === "pickup") return "pickup";
  if (detail.status === "dropoff") return "dropoff";
  return null;
}

// Guarda la foto del viaje en express_courier_tracking. Reemplazo
// total en cada escritura (así un cambio de repartidor no mezcla
// datos), con freno: si el socio no ha actualizado nada desde la
// última foto guardada (mismo «updated», mismo repartidor, misma
// inminencia), no se reescribe.
async function upsertExpressCourierTracking(
  ctx: Ctx,
  row: OrderRow,
  detail: UberDeliveryDetail,
  locationOverride?: { lat: number; lng: number; atMs: number } | null,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const existing = await db
    .select()
    .from(schema.expressCourierTracking)
    .where(eq(schema.expressCourierTracking.orderId, row.id))
    .limit(1);
  const prev = existing[0] ?? null;
  const courier = detail.courier;
  const lat = locationOverride?.lat ?? courier?.lat ?? null;
  const lng = locationOverride?.lng ?? courier?.lng ?? null;
  const updatedMs =
    locationOverride?.atMs ?? detail.updatedMs ?? Date.now();
  const leg = expressImminentLeg(detail);
  if (
    prev &&
    prev.uberDeliveryId === detail.deliveryId &&
    prev.locationUpdatedAt != null &&
    prev.locationUpdatedAt.getTime() >= updatedMs &&
    (prev.courierName ?? null) === (courier?.name ?? null) &&
    (prev.courierImminent === 1) === detail.courierImminent &&
    (prev.imminentLeg ?? null) === leg &&
    (prev.pickupEta?.getTime() ?? null) === detail.pickupEtaMs
  ) {
    return;
  }
  // «Llegó»: la primera vez que el tramo de recogida se marca
  // inminente en este viaje (señal GPS del socio, ~80 m). Se
  // conserva mientras el viaje siga vivo con el mismo id.
  const arrivedAt =
    leg === "pickup"
      ? prev && prev.uberDeliveryId === detail.deliveryId && prev.arrivedAt
        ? prev.arrivedAt
        : new Date(updatedMs)
      : prev && prev.uberDeliveryId === detail.deliveryId
        ? prev.arrivedAt
        : null;
  const values = {
    orderId: row.id,
    uberDeliveryId: detail.deliveryId,
    courierName: courier?.name ?? null,
    courierRating: courier?.rating ?? null,
    courierImgHref: courier?.imgHref ?? null,
    vehicleType: courier?.vehicleType ?? null,
    vehicleMake: courier?.vehicleMake ?? null,
    vehicleModel: courier?.vehicleModel ?? null,
    vehicleColor: courier?.vehicleColor ?? null,
    vehicleLicensePlate: courier?.licensePlate ?? null,
    courierPhone: courier?.phone ?? null,
    courierPhonePin: courier?.phonePin ?? null,
    pickupCode: detail.pickupCode,
    lat,
    lng,
    locationUpdatedAt: new Date(updatedMs),
    pickupEta: detail.pickupEtaMs ? new Date(detail.pickupEtaMs) : null,
    dropoffEta: detail.dropoffEtaMs ? new Date(detail.dropoffEtaMs) : null,
    courierImminent: detail.courierImminent ? 1 : 0,
    imminentLeg: leg,
    arrivedAt,
    syncedAt: new Date(),
  };
  await db
    .insert(schema.expressCourierTracking)
    .values(values)
    .onConflictDoUpdate({
      target: schema.expressCourierTracking.orderId,
      set: values,
    });
}

// Aplica UNA foto del socio (venga del sondeo o del webhook) al
// pedido: estado normalizado, enlace de seguimiento, recogida y
// entrega como hacía la sincronización de siempre, más la foto
// del repartidor para cocina. Devuelve el pedido tal como quedó
// (si el socio canceló, pasa por la recreación automática).
async function applyUberDeliveryDetail(
  ctx: Ctx,
  row: OrderRow,
  detail: UberDeliveryDetail,
  locationOverride?: { lat: number; lng: number; atMs: number } | null,
): Promise<OrderRow> {
  // Foto de otro viaje (el pedido ya recreó su entrega): no toca.
  if (!row.uberDeliveryId || detail.deliveryId !== row.uberDeliveryId) {
    return row;
  }
  const db = ctx.db<typeof schema>();
  // Si el socio canceló la entrega (o la devolvió sin entregar) y
  // el pedido sigue activo de este lado, se crea otra sola (la
  // foto del viaje muerto se borra dentro de la recreación).
  if (detail.status === "canceled" || detail.status === "returned") {
    return await redispatchExpressDelivery(ctx, row);
  }
  const patch: Partial<OrderRow> = {};
  // El estado normalizado viaja al cliente y a la cocina: sus
  // avisos (la mascota ya usa courierPickedUpAt; la cocina anuncia
  // con voz cuando el repartidor viene) reaccionan a sus cambios.
  const normalized = normalizeExpressStatus(detail.status);
  if (normalized && normalized !== row.expressStatus) {
    patch.expressStatus = normalized;
  }
  if (detail.trackingUrl && detail.trackingUrl !== row.uberTrackingUrl) {
    patch.uberTrackingUrl = detail.trackingUrl;
  }
  // La recogida del socio (pickup_complete: ya recogió; dropoff:
  // va en camino a entregar) se guarda en courierPickedUpAt: en
  // exprés ese campo no lo usa ningún repartidor propio y ya
  // viaja en el pedido público, así el seguimiento del cliente
  // (la animación de la mascota y su escena «En camino») reacciona
  // a la recogida real del socio igual que a la del repartidor
  // propio, sin exponer el estado crudo del socio.
  if (
    (detail.status === "pickup_complete" ||
      detail.status === "dropoff") &&
    !row.courierPickedUpAt
  ) {
    patch.courierPickedUpAt = new Date();
  }
  if (detail.status === "delivered") {
    patch.stage = DELIVERY_FINAL_STAGE;
    patch.deliveredAt = new Date();
  }
  let updated = row;
  if (Object.keys(patch).length > 0) {
    await db
      .update(schema.orders)
      .set(patch)
      .where(eq(schema.orders.id, row.id));
    updated = { ...row, ...patch };
  }
  // La foto del repartidor se guarda aunque el estado no cambie:
  // la ubicación y la ETA se mueven sin cambiar el estado.
  await upsertExpressCourierTracking(ctx, row, detail, locationOverride);
  if (Object.keys(patch).length > 0) {
    ctx.invalidateQueries();
    // Crédito Mariachi: si el socio ya entregó, el pedido se
    // completó — se asienta su crédito (idempotente: esta
    // sincronización corre en cada lectura y no duplica nada).
    if (patch.deliveredAt) {
      await settleCreditOnCompletion(ctx, updated);
    }
  }
  return updated;
}

// Última consulta del estado exprés por pedido (en memoria): el
// seguimiento del cliente se refresca cada pocos segundos y no
// hay que preguntarle al socio en cada refresco.
const expressStatusCheckedAt = new Map<number, number>();
const EXPRESS_STATUS_POLL_MS = 45 * 1000;

// Refleja el estado de la entrega exprés en el pedido cuando el
// cliente consulta su seguimiento: si el socio ya la entregó, el
// pedido pasa a su etapa final con su hora de entrega (así el
// seguimiento dice «Entregado» y el recuadro de inicio se cierra,
// igual que con repartidor propio). También refresca el enlace de
// seguimiento si el socio lo cambió, guarda la hora de recogida
// del socio en courierPickedUpAt y la foto del repartidor para la
// cocina. Mejor esfuerzo: cualquier fallo deja el pedido tal cual.
async function syncExpressDeliveryStatus(
  ctx: Ctx,
  row: OrderRow,
): Promise<OrderRow> {
  if (
    row.cancelledAt ||
    row.deliveryMode !== DELIVERY_MODE_EXPRESS ||
    !row.uberDeliveryId ||
    row.stage >= DELIVERY_FINAL_STAGE
  ) {
    return row;
  }
  const last = expressStatusCheckedAt.get(row.id) ?? 0;
  if (Date.now() - last < EXPRESS_STATUS_POLL_MS) return row;
  expressStatusCheckedAt.set(row.id, Date.now());
  const config = uberConfigFromEnv();
  if (!config) return row;
  const detail = await getUberDelivery(config, row.uberDeliveryId);
  if (!detail) return row;
  return await applyUberDeliveryDetail(ctx, row, detail);
}

// Sondeo exprés del TABLERO: el mismo aplicador, con su propio
// freno más corto (10 s) porque la cocina mira el tablero cada
// 4 s y la ETA/ubicación deben moverse casi en vivo incluso sin
// webhook registrado. Devuelve el pedido tal como quedó.
const expressCourierCheckedAt = new Map<number, number>();
const EXPRESS_COURIER_POLL_MS = 10 * 1000;

async function syncExpressCourierForKitchen(
  ctx: Ctx,
  row: OrderRow,
): Promise<OrderRow> {
  if (
    row.cancelledAt ||
    row.deliveryMode !== DELIVERY_MODE_EXPRESS ||
    !row.uberDeliveryId ||
    row.stage >= DELIVERY_FINAL_STAGE
  ) {
    return row;
  }
  const last = expressCourierCheckedAt.get(row.id) ?? 0;
  if (Date.now() - last < EXPRESS_COURIER_POLL_MS) return row;
  expressCourierCheckedAt.set(row.id, Date.now());
  const config = uberConfigFromEnv();
  if (!config) return row;
  const detail = await getUberDelivery(config, row.uberDeliveryId);
  if (!detail) return row;
  return await applyUberDeliveryDetail(ctx, row, detail);
}

// Webhook oficial del socio (event.courier_update ~cada 20 s y
// event.delivery_status en cada cambio): el cuerpo trae el id de
// la entrega, su foto completa en `data` y la ubicación vigente
// en `location`. Se busca el pedido por su uber_delivery_id y se
// aplica la foto con el mismo aplicador del sondeo. Devuelve si
// el evento correspondía a un pedido conocido. Nunca lanza: un
// evento raro no debe tumbar la respuesta al socio.
export async function processUberWebhook(
  ctx: Ctx,
  payload: unknown,
): Promise<boolean> {
  try {
    if (typeof payload !== "object" || payload === null) return false;
    const event = payload as Record<string, unknown>;
    const detail = parseUberDelivery(event.data);
    const deliveryId =
      (typeof event.delivery_id === "string" && event.delivery_id) ||
      detail?.deliveryId ||
      null;
    if (!deliveryId || !detail) return false;
    const db = ctx.db<typeof schema>();
    const rows = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.uberDeliveryId, deliveryId))
      .limit(1);
    const row = rows[0];
    if (!row) return false;
    if (row.cancelledAt) return true;
    // La ubicación del nivel superior del evento es la vigente;
    // la hora del evento manda sobre el «updated» de la foto.
    let override: { lat: number; lng: number; atMs: number } | null =
      null;
    const loc =
      typeof event.location === "object" && event.location !== null
        ? (event.location as Record<string, unknown>)
        : null;
    const createdMs =
      typeof event.created === "string"
        ? Date.parse(event.created)
        : NaN;
    if (
      loc &&
      typeof loc.lat === "number" &&
      typeof loc.lng === "number"
    ) {
      override = {
        lat: loc.lat,
        lng: loc.lng,
        atMs: Number.isNaN(createdMs) ? Date.now() : createdMs,
      };
    }
    await applyUberDeliveryDetail(ctx, row, detail, override);
    return true;
  } catch (error) {
    console.error("[expres] Error procesando el webhook del socio:", error);
    return false;
  }
}

// ---------- Avisos SMS automáticos al cliente (Twilio) ----------
//
// Como en Uber Eats: cuando el pedido cambia de momento, el servidor
// le manda solo un mensaje de texto al teléfono que el cliente dejó
// en su pedido — sin que nadie toque nada. Momentos: «recibido» (el
// pedido entró; en pago con tarjeta, cuando Stripe confirma el
// cobro), «preparacion» (la cocina lo aceptó), «listo» (listo para
// recoger, o listo esperando al repartidor), «en-camino» (el
// repartidor lo recogió), «llego» (el repartidor avisa que ya está en
// el domicilio, con su botón en la pestaña Repartidor) y
// «entregado». El envío va por Twilio con la cuenta del dueño: él
// guarda su Account SID, su Auth Token y su número de Twilio en
// Portal → Avisos SMS (tabla sms_settings); Twilio cobra centavos
// por mensaje. El Auth Token NUNCA sale del servidor: ninguna
// respuesta lo incluye, el portal solo dice si ya hay uno guardado.
// Un SMS jamás detiene un pedido: notifyOrderSms captura todo error
// y cada intento queda registrado en sms_log para que el dueño lo
// revise en el portal.

type SmsSettingsRow = typeof schema.smsSettings.$inferSelect;

// Lee la fila única de la conexión de Twilio; la primera vez la crea
// apagada y sin credenciales (ningún SMS sale hasta que el dueño
// conecte su cuenta y encienda los avisos).
async function loadSmsSettings(ctx: Ctx): Promise<SmsSettingsRow> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.smsSettings).limit(1);
  const existing = rows[0];
  if (existing) return existing;
  try {
    const inserted = await db
      .insert(schema.smsSettings)
      .values({ updatedAt: new Date() })
      .returning();
    if (inserted[0]) return inserted[0];
  } catch {
    // Otra petición la creó al mismo tiempo: se lee la que haya.
  }
  const again = await db.select().from(schema.smsSettings).limit(1);
  const row = again[0];
  if (!row) throw new Error("No se pudo cargar la conexión de SMS.");
  return row;
}

// ---------- WhatsApp oficial (Meta, coexistencia) ----------
//
// El número del dueño vive en su app WhatsApp Business y ahí se
// queda (clientes, catálogo y chats intactos): la plataforma de
// Meta (Cloud API) se conecta AL MISMO número por coexistencia con
// el registro incrustado oficial (Embedded Signup). El asistente de
// «agregar número» de la consola de Meta NO sirve para esto (es
// para números nuevos y expulsa los que ya están en la app), así
// que el portal trae su propio botón que abre ese registro.
//
// El intercambio del código por el token se hace AQUÍ, en el
// servidor, con el secreto de la app (META_APP_SECRET, solo en el
// entorno de Render): el secreto nunca llega del cliente, nunca se
// guarda en la base y nunca se registra. El token resultante vive
// solo en el servidor (whatsapp_settings.access_token): ninguna
// respuesta lo devuelve y el portal solo muestra el estado.

type WhatsappSettingsRow = typeof schema.whatsappSettings.$inferSelect;

// La app de Meta de la casa («Mariachi Delivery»): si ni la fila ni
// el entorno traen otra, el botón de conexión usa esta.
const WHATSAPP_DEFAULT_APP_ID = "1882876306176711";
// La configuración de «Facebook Login for Business» del registro
// («Mariachi WhatsApp», con los permisos de gestión y mensajería de
// WhatsApp Business): nace sembrada en la fila para que el botón
// funcione de fábrica; el entorno puede imponer otra.
const WHATSAPP_DEFAULT_CONFIG_ID = "1457438123169218";
const META_GRAPH_BASE = "https://graph.facebook.com/v21.0";
// El portfolio comercial del restaurante en Meta («Pozoleria el
// Mariachi»): si el registro no anuncia los identificadores, el
// servidor descubre la cuenta y el número bajo este negocio.
const RESTAURANT_BUSINESS_ID = "4444873355584104";
// La cuenta de PRUEBA que la incorporación de la consola de Meta
// creó el 2026-12-02 (su número es el +1 (555) 189-2207 de Meta):
// nunca es la conexión buena y el descubrimiento la salta siempre.
const WHATSAPP_TEST_WABA_ID = "1208309874867700";
// El número del restaurante: el descubrimiento solo acepta la
// cuenta cuyo número termine en estos dígitos.
const WHATSAPP_RESTAURANT_PHONE_SUFFIX = "5149795528";

// Lee la fila única de la conexión de WhatsApp; la primera vez la
// crea sin conectar (el mismo patrón que la conexión de SMS).
async function loadWhatsappSettings(
  ctx: Ctx,
): Promise<WhatsappSettingsRow> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.whatsappSettings).limit(1);
  const existing = rows[0];
  if (existing) return existing;
  try {
    const inserted = await db
      .insert(schema.whatsappSettings)
      .values({
        embeddedConfigId: WHATSAPP_DEFAULT_CONFIG_ID,
        updatedAt: new Date(),
      })
      .returning();
    if (inserted[0]) return inserted[0];
  } catch {
    // Otra petición la creó al mismo tiempo: se lee la que haya.
  }
  const again = await db.select().from(schema.whatsappSettings).limit(1);
  const row = again[0];
  if (!row) throw new Error("No se pudo cargar la conexión de WhatsApp.");
  return row;
}

// Qué app y qué configuración de registro usa el botón. La app:
// primero la guardada en la fila, luego el entorno, y la app de la
// casa como último recurso. La configuración: el entorno manda
// sobre la fila (que nace sembrada con la configuración «Mariachi
// WhatsApp»); si ambas quedan vacías, el portal lo dice claro
// («falta la configuración de Meta») en vez de mostrar un botón
// muerto.
function whatsappConnectConfig(row: WhatsappSettingsRow): {
  appId: string;
  configId: string;
} {
  const appId =
    row.metaAppId.trim() ||
    (process.env.META_APP_ID ?? "").trim() ||
    WHATSAPP_DEFAULT_APP_ID;
  const configId =
    (process.env.WHATSAPP_EMBEDDED_CONFIG_ID ?? "").trim() ||
    row.embeddedConfigId.trim();
  return { appId, configId };
}

const whatsappStatusViewSchema = z.object({
  wabaId: z.string(),
  phoneNumberId: z.string(),
  displayPhone: z.string(),
  // sin_conectar | pendiente_token | conectado
  status: z.string(),
  subscribed: z.boolean(),
  connectedAt: z.string().nullable(),
});

// La vista pública de la conexión: identificadores y estado, JAMÁS
// el token.
function toWhatsappStatusView(row: WhatsappSettingsRow) {
  return {
    wabaId: row.wabaId,
    phoneNumberId: row.phoneNumberId,
    displayPhone: row.displayPhone,
    status: row.status,
    subscribed: row.subscribedApps === 1,
    connectedAt: row.connectedAt ? row.connectedAt.toISOString() : null,
  };
}

// GET a la Graph API con el token recién intercambiado. Cualquier
// fallo devuelve null: el descubrimiento nunca rompe el cierre.
async function metaGraphGet(
  accessToken: string,
  path: string,
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(META_GRAPH_BASE + path, {
      headers: { authorization: "Bearer " + accessToken },
    });
    const json = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    return res.ok && json ? json : null;
  } catch {
    return null;
  }
}

// Descubre la cuenta (WABA) y el número del restaurante cuando el
// registro de Meta no los anunció en el evento de sesión — pasó en
// producción el 2026-12-02: el flujo terminó («Tu cuenta está
// conectada») sin pantalla de elección de número y sin evento con
// identificadores utilizables, así que el código solo tiene que
// bastar. Con el token fresco: (a) los alcances granulares del
// propio token nombran las cuentas compartidas; (b) si no, se
// listan las cuentas del negocio del restaurante; (c) de cada
// candidata (la de PRUEBA se salta siempre) se leen sus números y
// gana la que tenga el número del restaurante. Sin hallazgo
// devuelve null: jamás se inventa ni se guarda otra cuenta.
async function discoverWhatsappAssets(
  appId: string,
  appSecret: string,
  accessToken: string,
): Promise<{
  wabaId: string;
  phoneNumberId: string;
  displayPhone: string;
} | null> {
  const candidates: string[] = [];
  const pushCandidate = (id: unknown) => {
    if (
      typeof id === "string" &&
      id !== "" &&
      id !== WHATSAPP_TEST_WABA_ID &&
      !candidates.includes(id)
    ) {
      candidates.push(id);
    }
  };

  // (a) Alcances granulares del token: los target_ids de los
  // permisos de WhatsApp son las cuentas que el dueño compartió.
  const debug = await metaGraphGet(
    accessToken,
    "/debug_token?input_token=" +
      encodeURIComponent(accessToken) +
      "&access_token=" +
      encodeURIComponent(appId + "|" + appSecret),
  );
  const debugData = (debug?.data ?? null) as {
    granular_scopes?: Array<{ scope?: unknown; target_ids?: unknown }>;
  } | null;
  for (const entry of debugData?.granular_scopes ?? []) {
    if (
      entry.scope === "whatsapp_business_management" ||
      entry.scope === "whatsapp_business_messaging"
    ) {
      const targets = Array.isArray(entry.target_ids) ? entry.target_ids : [];
      for (const target of targets) pushCandidate(target);
    }
  }

  // (b) Respaldo: las cuentas de WhatsApp del negocio, propias
  // primero y de cliente después.
  if (candidates.length === 0) {
    for (const edge of [
      "owned_whatsapp_business_accounts",
      "client_whatsapp_business_accounts",
    ]) {
      const json = await metaGraphGet(
        accessToken,
        "/" + RESTAURANT_BUSINESS_ID + "/" + edge + "?fields=id",
      );
      const list = Array.isArray(json?.data) ? json.data : [];
      for (const item of list) {
        pushCandidate((item as { id?: unknown }).id);
      }
      if (candidates.length > 0) break;
    }
  }

  // (c) La cuenta buena es la que tiene el número del restaurante.
  for (const wabaId of candidates) {
    const json = await metaGraphGet(
      accessToken,
      "/" +
        encodeURIComponent(wabaId) +
        "/phone_numbers?fields=id,display_phone_number",
    );
    const list = Array.isArray(json?.data) ? json.data : [];
    for (const item of list) {
      const entry = item as {
        id?: unknown;
        display_phone_number?: unknown;
      };
      const display =
        typeof entry.display_phone_number === "string"
          ? entry.display_phone_number
          : "";
      const digits = display.replace(/[^0-9]/g, "");
      if (
        digits.endsWith(WHATSAPP_RESTAURANT_PHONE_SUFFIX) &&
        typeof entry.id === "string" &&
        entry.id !== ""
      ) {
        return { wabaId, phoneNumberId: entry.id, displayPhone: display };
      }
    }
  }
  return null;
}

type KitchenSoundRow = typeof schema.kitchenSoundSettings.$inferSelect;

// Los timbres que la propia app genera con WebAudio (sin archivos):
// el de siempre y cuatro más que el dueño puede elegir en Cocina.
// «propio» no es un timbre generado: es el archivo que él subió.
const KITCHEN_BUILTIN_SOUNDS = [
  "fuerte",
  "campana",
  "alarma",
  "melodia",
  "timbre",
] as const;
type KitchenBuiltinSound = (typeof KITCHEN_BUILTIN_SOUNDS)[number];
type KitchenSoundChoice = KitchenBuiltinSound | "propio";

const kitchenSoundViewSchema = z.object({
  sound: z.enum(["fuerte", "campana", "alarma", "melodia", "timbre", "propio"]),
  customUrl: z.string().nullable(),
  customName: z.string(),
});

// La fila del sonido de cocina nace la primera vez que se lee, con
// el timbre de siempre («fuerte»): el mismo patrón que la conexión
// de SMS. Una sola fila para todos los aparatos de cocina.
async function loadKitchenSoundSettings(
  ctx: Ctx,
): Promise<KitchenSoundRow> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.kitchenSoundSettings).limit(1);
  const existing = rows[0];
  if (existing) return existing;
  try {
    const inserted = await db
      .insert(schema.kitchenSoundSettings)
      .values({ updatedAt: new Date() })
      .returning();
    if (inserted[0]) return inserted[0];
  } catch {
    // Otra petición la creó al mismo tiempo: se lee la que haya.
  }
  const again = await db.select().from(schema.kitchenSoundSettings).limit(1);
  const row = again[0];
  if (!row) throw new Error("No se pudo cargar el sonido de cocina.");
  return row;
}

async function toKitchenSoundView(
  ctx: Ctx,
  row: KitchenSoundRow,
): Promise<z.infer<typeof kitchenSoundViewSchema>> {
  const sound: KitchenSoundChoice = (
    KITCHEN_BUILTIN_SOUNDS as readonly string[]
  ).includes(row.sound)
    ? (row.sound as KitchenBuiltinSound)
    : row.sound === "propio" && row.customBlobKey
      ? "propio"
      : "fuerte";
  return {
    sound,
    customUrl: row.customBlobKey
      ? await ctx.blobs.getUrl(row.customBlobKey)
      : null,
    customName: row.customName,
  };
}

// La conexión está completa cuando están el Account SID, el Auth
// Token y el número de Twilio que envía.
function smsConfigured(row: SmsSettingsRow): boolean {
  return (
    row.accountSid.trim() !== "" &&
    row.authToken.trim() !== "" &&
    row.fromNumber.trim() !== ""
  );
}

function smsEventEnabled(row: SmsSettingsRow, event: SmsEvent): boolean {
  switch (event) {
    case "recibido":
      return row.onReceived === 1;
    case "preparacion":
      return row.onPreparing === 1;
    case "listo":
      return row.onReady === 1;
    case "en-camino":
      return row.onWay === 1;
    case "llego":
      return row.onArrived === 1;
    case "entregado":
      return row.onDelivered === 1;
    case "anulado":
      // La anulación automática no tiene interruptor propio en
      // el Portal: es un aviso transaccional (como el de la
      // cancelación) y lo manda el interruptor general de SMS.
      return true;
  }
}

// El teléfono del cliente se guarda en dígitos (10 u 11 como
// siempre, o con su código de país si es internacional); Twilio lo
// quiere en formato internacional: 10 dígitos son Canadá/EE. UU.
// (+1) y cualquier número de 11–15 dígitos ya trae el país.
function smsToE164(phone: string): string | null {
  const raw = phone.trim();
  const digits = raw.replace(/[^0-9]/g, "");
  if (raw.startsWith("+")) {
    return digits.length >= 8 && digits.length <= 15 ? "+" + digits : null;
  }
  if (digits.length === 10) return "+1" + digits;
  if (digits.length >= 11 && digits.length <= 15) return "+" + digits;
  return null;
}

// Normaliza el número de Twilio que escribe el dueño (acepta
// «514 555 1234», «1 514 555 1234» o «+1 514 555 1234») al formato
// internacional que exige Twilio; null si no es un número válido.
function smsFromE164(raw: string): string | null {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.length === 10) return "+1" + digits;
  if (digits.length >= 11 && digits.length <= 15) return "+" + digits;
  return null;
}

// El texto exacto de cada aviso: corto, con el número de pedido y el
// dato que el cliente necesita en ese momento, en el idioma que el
// cliente eligió al pedir (guardado en el pedido).
function smsBodyFor(
  event: SmsEvent,
  order: OrderRow,
  courierName?: string | null,
  moneyOutcome?: "not-charged" | "refunded",
): string {
  const lang: Lang = isLang(order.lang) ? order.lang : "fr";
  return smsBodyForLang(lang, event, {
    id: order.code ?? String(order.id),
    firstName: order.customerName.trim().split(/\s+/)[0] ?? "",
    branch: order.branch,
    total: moneyText(order.total),
    pickupTime:
      order.pickupTime && order.pickupTime !== PICKUP_ASAP
        ? order.pickupTime
        : null,
    isDelivery: order.fulfillment === FULFILLMENT_DELIVERY,
    courierName: courierName ?? null,
    address: order.deliveryAddress ?? null,
    moneyOutcome,
  });
}

// Manda un SMS por el handler de Twilio y deja el intento en
// sms_log. Nunca lanza: devuelve si salió y el detalle (el estado de
// Twilio o el motivo del rechazo). Con `mediaUrl` (solo los envíos
// masivos con imagen promocional) el mensaje sale como MMS.
async function attemptSms(
  ctx: Ctx,
  args: {
    settings: SmsSettingsRow;
    orderId: number | null;
    to: string;
    event: string;
    body: string;
    mediaUrl?: string;
  },
): Promise<{ sent: boolean; detail: string }> {
  const db = ctx.db<typeof schema>();
  let sent = false;
  let detail = "";
  try {
    const result = await ctx.executePrivileged(privileged.twilioSendSms, {
      accountSid: args.settings.accountSid.trim(),
      authToken: args.settings.authToken.trim(),
      fromNumber: args.settings.fromNumber.trim(),
      to: args.to,
      body: args.body,
      mediaUrl: args.mediaUrl,
    });
    sent = result.ok;
    detail = result.ok ? result.status || "queued" : result.error;
  } catch (error) {
    detail =
      error instanceof Error
        ? error.message
        : "Twilio no respondió. Inténtalo de nuevo.";
  }
  try {
    await db.insert(schema.smsLog).values({
      orderId: args.orderId,
      toPhone: args.to,
      event: args.event,
      body: args.body,
      status: sent ? "enviado" : "error",
      detail,
    });
  } catch {
    // El registro es informativo: nunca bloquea el aviso ni el pedido.
  }
  return { sent, detail };
}

// Avisa al cliente de un cambio de momento de su pedido, solo. Si
// los avisos están apagados, no pasa nada (ni registro). Si están
// encendidos pero el aviso no puede salir (ese momento apagado,
// conexión incompleta o teléfono que no sirve), el intento queda en
// sms_log como «omitido» con el motivo, para que el dueño lo vea en
// el portal. Nunca lanza: un SMS no detiene un pedido.
export async function notifyOrderSms(
  ctx: Ctx,
  order: OrderRow,
  event: SmsEvent,
  courierName?: string | null,
  // Solo el evento «anulado» lo usa: cómo quedó el dinero, para
  // que el texto lo diga (sin cargo o reembolsado completo).
  moneyOutcome?: "not-charged" | "refunded",
): Promise<void> {
  // Avisos push al personal en los mismos momentos que el SMS al
  // cliente, pero independientes de Twilio: «recibido» avisa a la
  // cocina de la sucursal (el timbre de la página no suena con la
  // pantalla bloqueada; el push sí) y «listo» en una entrega a
  // domicilio avisa a los repartidores. Cada aviso se protege
  // solo: un push jamás detiene el pedido ni el SMS.
  if (event === "recibido") {
    await notifyKitchenNewOrderPush(ctx, order);
  } else if (
    event === "listo" &&
    (order.fulfillment ?? FULFILLMENT_PICKUP) === FULFILLMENT_DELIVERY &&
    order.deliveryMode !== DELIVERY_MODE_EXPRESS
  ) {
    await notifyCouriersDeliveryPush(ctx, order);
  }
  try {
    const settings = await loadSmsSettings(ctx);
    const body = smsBodyFor(event, order, courierName, moneyOutcome);
    const to = smsToE164(order.phone);
    const skip = async (detail: string) => {
      try {
        const db = ctx.db<typeof schema>();
        await db.insert(schema.smsLog).values({
          orderId: order.id,
          toPhone: to ?? order.phone,
          event,
          body,
          status: "omitido",
          detail,
        });
      } catch {
        // El registro nunca bloquea.
      }
    };
    if (settings.enabled !== 1) {
      // Antes este regreso era silencioso: el pedido avanzaba y el
      // historial de SMS no mostraba NADA de él, como si el aviso
      // se hubiera perdido. Ahora queda el renglón «omitido» con
      // su motivo, igual que los demás caminos de omisión.
      await skip(
        "Los avisos SMS están desactivados en Portal → Avisos SMS.",
      );
      return;
    }
    // La preferencia del propio cliente manda sobre todo lo demás:
    // si apagó los SMS de sus pedidos en su Perfil → Configuración,
    // no se le manda NINGUNO de estado (los avisos push al personal
    // ya salieron arriba y no se tocan). Queda el renglón «omitido»
    // con el motivo, para que el dueño sepa que no fue una falla.
    if (order.customerId != null) {
      const db = ctx.db<typeof schema>();
      const owners = await db
        .select({ notifyOrdersSms: schema.customers.notifyOrdersSms })
        .from(schema.customers)
        .where(eq(schema.customers.id, order.customerId))
        .limit(1);
      if (owners[0] && owners[0].notifyOrdersSms === 0) {
        await skip(
          "El cliente desactivó los SMS de sus pedidos en su Perfil.",
        );
        return;
      }
    }
    if (!smsEventEnabled(settings, event)) {
      await skip("Este aviso está apagado en Portal → Avisos SMS.");
      return;
    }
    if (!smsConfigured(settings)) {
      await skip(
        "Falta conectar Twilio en Portal → Avisos SMS (Account SID, Auth Token y número de Twilio).",
      );
      return;
    }
    if (!to) {
      await skip("El teléfono del cliente no sirve para mandar SMS.");
      return;
    }
    await attemptSms(ctx, {
      settings,
      orderId: order.id,
      to,
      event,
      body,
    });
  } catch {
    // Un SMS nunca detiene un pedido.
  }
}

const smsEventsSchema = z.object({
  received: z.boolean(),
  preparing: z.boolean(),
  ready: z.boolean(),
  onWay: z.boolean(),
  arrived: z.boolean(),
  delivered: z.boolean(),
});

// Lo que el portal puede ver de la conexión: jamás el Auth Token,
// solo si ya hay uno guardado.
const smsSettingsViewSchema = z.object({
  enabled: z.boolean(),
  configured: z.boolean(),
  accountSid: z.string(),
  authTokenSet: z.boolean(),
  fromNumber: z.string(),
  publicUrl: z.string(),
  events: smsEventsSchema,
});

function toSmsSettingsView(
  row: SmsSettingsRow,
): z.infer<typeof smsSettingsViewSchema> {
  return {
    enabled: row.enabled === 1,
    configured: smsConfigured(row),
    accountSid: row.accountSid,
    authTokenSet: row.authToken.trim() !== "",
    fromNumber: row.fromNumber,
    publicUrl: row.publicUrl,
    events: {
      received: row.onReceived === 1,
      preparing: row.onPreparing === 1,
      ready: row.onReady === 1,
      onWay: row.onWay === 1,
      arrived: row.onArrived === 1,
      delivered: row.onDelivered === 1,
    },
  };
}

const smsLogEntrySchema = z.object({
  id: z.number(),
  orderId: z.number().nullable(),
  // Código público del pedido del SMS (cuando el SMS es de un
  // pedido): el historial del Portal lo muestra en vez del número.
  orderCode: z.string().nullable(),
  toPhone: z.string(),
  event: z.string(),
  body: z.string(),
  status: z.string(),
  detail: z.string(),
  createdAt: z.string(),
});

type SmsLogRow = typeof schema.smsLog.$inferSelect;

function toSmsLogEntry(
  row: SmsLogRow,
  orderCode: string | null = null,
): z.infer<typeof smsLogEntrySchema> {
  return {
    id: row.id,
    orderId: row.orderId ?? null,
    orderCode,
    toPhone: row.toPhone,
    event: row.event,
    body: row.body,
    status: row.status,
    detail: row.detail,
    createdAt: row.createdAt.toISOString(),
  };
}

// Las entradas del registro de SMS con el código público de su
// pedido resuelto en una sola lectura extra.
async function smsLogEntriesWithCodes(
  ctx: Ctx,
  rows: SmsLogRow[],
): Promise<z.infer<typeof smsLogEntrySchema>[]> {
  const orderIds = [
    ...new Set(
      rows
        .map((row) => row.orderId)
        .filter((id): id is number => id != null),
    ),
  ];
  const codeByOrderId = new Map<number, string | null>();
  if (orderIds.length > 0) {
    const db = ctx.db<typeof schema>();
    const orderRows = await db
      .select({ id: schema.orders.id, code: schema.orders.code })
      .from(schema.orders)
      .where(inArray(schema.orders.id, orderIds));
    for (const order of orderRows) {
      codeByOrderId.set(order.id, order.code ?? null);
    }
  }
  return rows.map((row) =>
    toSmsLogEntry(
      row,
      row.orderId != null
        ? (codeByOrderId.get(row.orderId) ?? null)
        : null,
    ),
  );
}

// ---------- Perfil del cliente y su billetera ----------
//
// Sin cuentas de cliente: el dispositivo guarda una clave de perfil
// opaca y con ella el servidor encuentra su fila en `customers` (sus
// datos de contacto y su cliente de Stripe) y sus tarjetas en
// `wallet_cards`. Las tarjetas REALES viven en Stripe, adjuntas a su
// cliente: la app nunca ve el número completo. La lista de tarjetas
// se sincroniza con Stripe cada vez que se lee la billetera, así lo
// que el cliente ve es siempre lo que Stripe tiene guardado.

type CustomerRow = typeof schema.customers.$inferSelect;
type WalletCardRow = typeof schema.walletCards.$inferSelect;

const walletCardSchema = z.object({
  id: z.string(),
  brand: z.string(),
  last4: z.string(),
  expMonth: z.number(),
  expYear: z.number(),
  isDefault: z.boolean(),
});

const walletViewSchema = z.object({
  // Datos del perfil tal como están guardados ("" si aún no los
  // escribe): el cliente los usa para llenar sus pedidos solos.
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  hasProfile: z.boolean(),
  // La conexión de Stripe del restaurante y su modo: sin conexión no
  // hay billetera; en modo de prueba ningún cargo es real.
  stripeConnected: z.boolean(),
  livemode: z.boolean(),
  cards: z.array(walletCardSchema),
});

type WalletView = z.infer<typeof walletViewSchema>;

// Busca el perfil por su clave de dispositivo; null si este
// dispositivo todavía no tiene perfil guardado.
async function findCustomerByKey(
  ctx: Ctx,
  profileKey: string,
): Promise<CustomerRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.customers)
    .where(eq(schema.customers.profileKey, profileKey))
    .limit(1);
  return rows[0] ?? null;
}

// Crea la fila del perfil si no existe (solo con la clave: los datos
// llegan con saveCustomerProfile o al pagar).
async function ensureCustomerRow(
  ctx: Ctx,
  profileKey: string,
): Promise<CustomerRow> {
  const existing = await findCustomerByKey(ctx, profileKey);
  if (existing) return existing;
  const db = ctx.db<typeof schema>();
  try {
    const inserted = await db
      .insert(schema.customers)
      .values({ profileKey, updatedAt: new Date() })
      .returning();
    if (inserted[0]) return inserted[0];
  } catch {
    // Otra petición la creó al mismo tiempo: se lee la que haya.
  }
  const row = await findCustomerByKey(ctx, profileKey);
  if (!row) throw new Error("No se pudo crear tu perfil.");
  return row;
}

// Asegura que el perfil tenga su cliente de Stripe EN EL MODO
// vigente de la cuenta del restaurante: un cliente creado en modo de
// prueba no existe en la cuenta real (y al revés), así que si el
// modo guardado no coincide con el de la cuenta, se crea uno nuevo y
// las tarjetas del modo anterior se olvidan (en Stripe siguen en el
// otro modo, pero ya no se pueden cobrar aquí).
async function ensureStripeCustomer(
  ctx: Ctx,
  customer: CustomerRow,
): Promise<CustomerRow> {
  const status = await ctx.executePrivileged(privileged.stripeStatus, {});
  if (!status.connected) {
    throw new Error(
      "El pago en línea todavía no está activo en el restaurante.",
    );
  }
  const wantLivemode = status.livemode ? 1 : 0;
  if (
    customer.stripeCustomerId &&
    customer.stripeLivemode === wantLivemode
  ) {
    return customer;
  }
  const created = await ctx.executePrivileged(
    privileged.stripeUpsertCustomer,
    {
      customerId: null,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
    },
  );
  const db = ctx.db<typeof schema>();
  if (customer.stripeCustomerId) {
    // El cliente anterior era del otro modo: sus tarjetas ya no
    // sirven en este modo y salen de la billetera local.
    await db
      .delete(schema.walletCards)
      .where(eq(schema.walletCards.customerId, customer.id));
  }
  await db
    .update(schema.customers)
    .set({
      stripeCustomerId: created.customerId,
      stripeLivemode: created.livemode ? 1 : 0,
      updatedAt: new Date(),
    })
    .where(eq(schema.customers.id, customer.id));
  ctx.invalidateQueries();
  return {
    ...customer,
    stripeCustomerId: created.customerId,
    stripeLivemode: created.livemode ? 1 : 0,
  };
}

// Sincroniza la copia local de las tarjetas con Stripe (la lista de
// Stripe manda) y devuelve las filas vigentes. La predeterminada: la
// que Stripe trae como tal; si ninguna, la primera queda marcada
// como predeterminada para que siempre haya una con la que pagar.
async function syncWalletCards(
  ctx: Ctx,
  customer: CustomerRow,
): Promise<WalletCardRow[]> {
  const db = ctx.db<typeof schema>();
  if (!customer.stripeCustomerId) {
    return db
      .select()
      .from(schema.walletCards)
      .where(eq(schema.walletCards.customerId, customer.id));
  }
  const remote = await ctx.executePrivileged(
    privileged.stripeListPaymentMethods,
    { customerId: customer.stripeCustomerId },
  );
  const local = await db
    .select()
    .from(schema.walletCards)
    .where(eq(schema.walletCards.customerId, customer.id));
  const remoteIds = new Set(remote.cards.map((card) => card.id));
  for (const row of local) {
    if (!remoteIds.has(row.stripePaymentMethodId)) {
      await db
        .delete(schema.walletCards)
        .where(eq(schema.walletCards.id, row.id));
    }
  }
  const localByPm = new Map(
    local.map((row) => [row.stripePaymentMethodId, row]),
  );
  const defaultPm =
    remote.defaultPaymentMethodId &&
    remoteIds.has(remote.defaultPaymentMethodId)
      ? remote.defaultPaymentMethodId
      : (remote.cards[0]?.id ?? null);
  for (const card of remote.cards) {
    const isDefault = card.id === defaultPm ? 1 : 0;
    const existing = localByPm.get(card.id);
    if (existing) {
      if (
        existing.brand !== card.brand ||
        existing.last4 !== card.last4 ||
        existing.expMonth !== card.expMonth ||
        existing.expYear !== card.expYear ||
        existing.isDefault !== isDefault
      ) {
        await db
          .update(schema.walletCards)
          .set({
            brand: card.brand,
            last4: card.last4,
            expMonth: card.expMonth,
            expYear: card.expYear,
            isDefault,
          })
          .where(eq(schema.walletCards.id, existing.id));
      }
    } else {
      await db.insert(schema.walletCards).values({
        customerId: customer.id,
        stripePaymentMethodId: card.id,
        brand: card.brand,
        last4: card.last4,
        expMonth: card.expMonth,
        expYear: card.expYear,
        isDefault,
      });
    }
  }
  ctx.invalidateQueries();
  return db
    .select()
    .from(schema.walletCards)
    .where(eq(schema.walletCards.customerId, customer.id))
    .orderBy(desc(schema.walletCards.isDefault), asc(schema.walletCards.id));
}

// La vista de la billetera que ve el cliente: su perfil, el estado de
// la conexión de Stripe y sus tarjetas sincronizadas. Si Stripe no
// responde, se muestra la copia local en vez de fallar.
async function loadWalletView(
  ctx: Ctx,
  profileKey: string,
): Promise<WalletView> {
  const status = await ctx.executePrivileged(privileged.stripeStatus, {});
  const customer = await findCustomerByKey(ctx, profileKey);
  if (!customer) {
    return {
      name: "",
      phone: "",
      email: null,
      hasProfile: false,
      stripeConnected: status.connected,
      livemode: status.livemode,
      cards: [],
    };
  }
  let cards: WalletCardRow[] = [];
  try {
    cards = await syncWalletCards(ctx, customer);
  } catch {
    const db = ctx.db<typeof schema>();
    cards = await db
      .select()
      .from(schema.walletCards)
      .where(eq(schema.walletCards.customerId, customer.id))
      .orderBy(
        desc(schema.walletCards.isDefault),
        asc(schema.walletCards.id),
      );
  }
  return {
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    hasProfile: true,
    stripeConnected: status.connected,
    livemode: status.livemode,
    cards: cards.map((card) => ({
      id: card.stripePaymentMethodId,
      brand: card.brand,
      last4: card.last4,
      expMonth: card.expMonth,
      expYear: card.expYear,
      isDefault: card.isDefault === 1,
    })),
  };
}

// ---------- Cuentas de clientes, base de datos y accesos ----------
//
// Registro de clientes con correo y contraseña (edit 2026-11-27: el
// dueño pidió cuentas reales y legales, una base de datos de
// clientes en el Portal para promociones masivas, y usuario y
// contraseña por área para cocina y repartidores).
//
// CUENTAS: el perfil de dispositivo (customers, por profile_key) se
// vuelve cuenta cuando el cliente se registra desde su Perfil:
// correo + contraseña (hash scrypt con sal, vía el handler
// privilegiado authHashPassword; el texto plano nunca se guarda),
// aceptación obligatoria de los Términos y la Política de privacidad
// vigentes (LEGAL_VERSION, con su fecha guardada) y consentimiento
// de promociones opcional y aparte. La cuenta se VERIFICA con un
// código de 6 dígitos que vence en 15 minutos: la app no tiene
// ningún servicio de correo saliente conectado, así que el código
// viaja por SMS al teléfono de la cuenta con la conexión de Twilio
// que el dueño ya configuró (el mismo canal de los avisos de
// pedidos); del código solo se guarda su hash SHA-256. Al verificar
// (o al entrar), el cliente recibe un token de sesión de 90 días y
// este dispositivo adopta la profile_key DE LA CUENTA: su perfil,
// su billetera y sus tarjetas lo siguen a cualquier teléfono donde
// entre con su correo. Entrar sin verificar no se puede: el inicio
// de sesión reenvía el código.
//
// BASE DE DATOS (Portal): solo entran las cuentas registradas
// (password_hash no nulo). El dueño ve nombre, correo, teléfono,
// estado de verificación, consentimiento y su historial de pedidos
// (conteo y gasto, de los pedidos ligados a su cuenta) — nada más:
// sin contraseñas (son hashes), sin datos de tarjetas (viven en
// Stripe). El envío masivo sale por SMS solo a la AUDIENCIA:
// cuentas verificadas que aceptaron promociones y tienen teléfono
// válido; cada envío queda en broadcast_log y cada SMS en sms_log
// con el evento «promocion».
//
// PERSONAL: staff_users con rol admin / cocina / repartidor. Las
// vistas de Cocina y Repartidor piden el usuario de su área (el
// admin entra a todas) y el Portal pide el admin — pero SOLO cuando
// el dueño ya creó la cuenta de esa área (staffGateState): la tabla
// nace vacía y, mientras no haya cuentas, todo queda abierto como
// antes para que el dueño pueda entrar al Portal y crearlas. Las
// acciones de administración (base de datos, envíos, cuentas del
// personal) exigen la sesión de admin en el servidor en cuanto
// existe un admin activo (requireAdminAccess); antes de eso están
// en el mismo modo de arranque abierto.

const LEGAL_VERSION = "2026-11-27";
const VERIFY_CODE_MINUTES = 15;
// Seguridad del código por SMS (auditoría 2026-12-04): el código
// se quema al quinto intento fallido y sus envíos tienen freno por
// teléfono (60 s entre envíos, 5 por hora, contados en sms_log).
// Antes no había ni contador ni freno: el código se podía adivinar
// por fuerza bruta y los reenvíos drenaban el saldo de Twilio (o
// bombardeaban el teléfono de un tercero registrado por otro).
const VERIFY_CODE_MAX_ATTEMPTS = 5;
const VERIFY_SMS_COOLDOWN_MS = 60_000;
const VERIFY_SMS_MAX_PER_HOUR = 5;
// Reenvíos del SMS de una tarjeta de regalo: tope por teléfono
// destinatario y hora (el comprador no puede bombardear al
// destinatario con el saldo de Twilio del negocio).
const GIFT_SMS_MAX_PER_HOUR = 4;
// Freno de adivinación de contraseñas por CUENTA (auditoría
// 2026-12-04): el freno por IP del servidor no detiene a quien
// ataca desde muchas IPs a la vez; este cuenta los fallos por
// usuario/correo en memoria — 25 fallos en 15 minutos bloquean
// nuevos intentos hasta que la ventana pasa, y un acierto limpia
// la cuenta. El dueño y su personal jamás llegan ni cerca
// tecleando; un robot sí.
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAIL_MAX = 25;
const loginFailures = new Map<string, number[]>();

function loginFailuresBlocked(key: string): boolean {
  const now = Date.now();
  const hits = (loginFailures.get(key) ?? []).filter(
    (at) => now - at < LOGIN_FAIL_WINDOW_MS,
  );
  loginFailures.set(key, hits);
  return hits.length >= LOGIN_FAIL_MAX;
}

function recordLoginFailure(key: string): void {
  const hits = loginFailures.get(key) ?? [];
  hits.push(Date.now());
  loginFailures.set(key, hits);
  if (loginFailures.size > 1000) {
    const now = Date.now();
    for (const [candidate, list] of loginFailures) {
      if (list.every((at) => now - at >= LOGIN_FAIL_WINDOW_MS)) {
        loginFailures.delete(candidate);
      }
    }
  }
}
const CUSTOMER_SESSION_DAYS = 90;
const STAFF_SESSION_DAYS = 30;
const BROADCAST_MAX_AUDIENCE = 300;

// Segmentos de las campañas SMS inteligentes: la audiencia de
// siempre (verificados con consentimiento y teléfono válido),
// filtrada por su historial de pedidos ligados a la cuenta.
const BROADCAST_SEGMENTS = [
  "todos",
  "dormidos",
  "frecuentes",
  "nuevos",
] as const;
type BroadcastSegment = (typeof BROADCAST_SEGMENTS)[number];
const DAY_MS = 24 * 60 * 60 * 1000;
const BROADCAST_DORMANT_DAYS = 21;
const BROADCAST_FREQUENT_ORDERS = 3;
const BROADCAST_NEW_ACCOUNT_DAYS = 3;

const STAFF_ROLES = ["admin", "cocina", "repartidor"] as const;
type StaffRole = (typeof STAFF_ROLES)[number];
type StaffUserRow = typeof schema.staffUsers.$inferSelect;

const accountViewSchema = z.object({
  name: z.string(),
  email: z.string(),
  phone: z.string(),
  verified: z.boolean(),
  marketingConsent: z.boolean(),
  profileKey: z.string(),
  registeredAt: z.string(),
  // ¿Sigue en su primer pedido? Si sí, la app le anuncia su 30%
  // de descuento de bienvenida y el carrito lo refleja en el total
  // (el servidor lo aplica al crear el pedido, sin código).
  welcomeEligible: z.boolean(),
  // Primer nombre de quien invitó a esta cuenta («Invita a un
  // amigo»); null si nadie la invitó. Con él, la bienvenida del
  // 30% se presenta como el regalo de su amigo.
  invitedByName: z.string().nullable(),
  // Crédito Mariachi: su saldo del libro y lo que puede gastar
  // ahora (saldo menos las reservas de sus pedidos activos). El
  // saldo puede ser negativo (ajuste pendiente de un reembolso).
  creditBalance: z.number(),
  creditAvailable: z.number(),
  // Dirección de su foto de perfil (archivo propio servido como
  // /files/…); null mientras no suba una: la app muestra su inicial.
  photoUrl: z.string().nullable(),
});
type AccountView = z.infer<typeof accountViewSchema>;

function toAccountView(
  row: CustomerRow,
  welcomeEligible = false,
  photoUrl: string | null = null,
  credit: { balance: number; available: number } = { balance: 0, available: 0 },
  invitedByName: string | null = null,
): AccountView {
  return {
    name: row.name,
    email: row.email ?? "",
    phone: row.phone,
    verified: row.emailVerified === 1,
    marketingConsent: row.marketingConsent === 1,
    profileKey: row.profileKey,
    registeredAt: row.createdAt.toISOString(),
    welcomeEligible,
    invitedByName,
    creditBalance: credit.balance,
    creditAvailable: credit.available,
    photoUrl,
  };
}

// La vista de la cuenta con su elegibilidad de bienvenida leída de
// sus pedidos (la misma regla que aplica el descuento al pedir) y
// la dirección de su foto de perfil, si ya subió una.
async function accountViewFor(
  ctx: Ctx,
  row: CustomerRow,
): Promise<AccountView> {
  let invitedByName: string | null = null;
  if (row.referredBy) {
    const db = ctx.db<typeof schema>();
    const inviters = await db
      .select({ name: schema.customers.name })
      .from(schema.customers)
      .where(eq(schema.customers.id, row.referredBy))
      .limit(1);
    if (inviters[0]) invitedByName = firstNameOf(inviters[0].name);
  }
  return toAccountView(
    row,
    await welcomeDiscountEligible(ctx, row.id),
    row.photoKey ? await ctx.blobs.getUrl(row.photoKey) : null,
    await customerCreditAvailable(ctx, row.id),
    invitedByName,
  );
}

// ---------- Preferencias del cliente (Perfil → Configuración) ----------
//
// Lo que el cliente manda sobre su propia experiencia: si le
// llegan los SMS de estado de sus pedidos, si acepta promociones
// (la misma columna de siempre, no una copia), y los valores con
// los que un carrito nuevo abre por defecto. Viven en su fila — la
// cuenta si entró, el perfil del dispositivo si es invitado — para
// que el servidor las honre al avisar y le sigan a cualquier
// teléfono donde entre con su cuenta.
const preferencesViewSchema = z.object({
  notifyOrdersSms: z.boolean(),
  marketingConsent: z.boolean(),
  prefBranch: z.string().nullable(),
  prefFulfillment: z.string().nullable(),
  prefTipPercent: z.number().nullable(),
});
type PreferencesView = z.infer<typeof preferencesViewSchema>;

function toPreferencesView(row: CustomerRow): PreferencesView {
  return {
    notifyOrdersSms: row.notifyOrdersSms === 1,
    marketingConsent: row.marketingConsent === 1,
    prefBranch: row.prefBranch ?? null,
    prefFulfillment: row.prefFulfillment ?? null,
    prefTipPercent: row.prefTipPercent ?? null,
  };
}

const DEFAULT_PREFERENCES: PreferencesView = {
  notifyOrdersSms: true,
  marketingConsent: false,
  prefBranch: null,
  prefFulfillment: null,
  prefTipPercent: null,
};

// La fila dueña de unas preferencias: con token vigente, la cuenta
// (su fila es la que los pedidos referencian); sin token, la fila
// del perfil de este dispositivo. Null si no hay ninguna todavía
// (dispositivo nuevo que nunca guardó nada): quien lee recibe los
// valores de fábrica y quien escribe crea la fila al vuelo.
async function resolvePreferencesRow(
  ctx: Ctx,
  args: { token?: string; profileKey: string },
): Promise<CustomerRow | null> {
  if (args.token) {
    const account = await findCustomerBySession(ctx, args.token);
    if (account) return account;
  }
  return findCustomerByKey(ctx, args.profileKey);
}

// Un movimiento del libro de Crédito Mariachi tal como lo ven el
// cliente (su historial en el Perfil) y el dueño (el historial de
// cada cliente en el Portal): tipo, monto con signo, el pedido que
// lo originó (null en ajustes manuales), el motivo y quién lo hizo.
const creditMovementViewSchema = z.object({
  id: z.number(),
  type: z.enum([
    "earn",
    "spend",
    "spend_return",
    "earn_clawback",
    "manual",
    "gift",
    "invitacion",
  ]),
  amount: z.number(),
  orderId: z.number().nullable(),
  // Código público del pedido que originó el movimiento: el
  // historial lo muestra en vez del número consecutivo.
  orderCode: z.string().nullable(),
  reason: z.string().nullable(),
  actor: z.string().nullable(),
  createdAt: z.string(),
});
type CreditMovementView = z.infer<typeof creditMovementViewSchema>;

function toCreditMovementView(
  row: CreditMovementRow,
  orderCode: string | null = null,
): CreditMovementView {
  return {
    id: row.id,
    type: row.type as CreditMovementView["type"],
    amount: row.amount,
    orderId: row.orderId ?? null,
    orderCode,
    reason: row.reason ?? null,
    actor: row.actor ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

// El historial completo de un cliente, del más nuevo al más viejo.
async function creditHistoryFor(
  ctx: Ctx,
  customerId: number,
): Promise<CreditMovementView[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.creditMovements)
    .where(eq(schema.creditMovements.customerId, customerId))
    .orderBy(desc(schema.creditMovements.id))
    .limit(200);
  // Los códigos de los pedidos referenciados, en una sola lectura.
  const orderIds = [
    ...new Set(
      rows
        .map((row) => row.orderId)
        .filter((id): id is number => id != null),
    ),
  ];
  const codeByOrderId = new Map<number, string | null>();
  if (orderIds.length > 0) {
    const orderRows = await db
      .select({ id: schema.orders.id, code: schema.orders.code })
      .from(schema.orders)
      .where(inArray(schema.orders.id, orderIds));
    for (const order of orderRows) {
      codeByOrderId.set(order.id, order.code ?? null);
    }
  }
  return rows.map((row) =>
    toCreditMovementView(
      row,
      row.orderId != null
        ? (codeByOrderId.get(row.orderId) ?? null)
        : null,
    ),
  );
}

const staffUserViewSchema = z.object({
  id: z.number(),
  username: z.string(),
  role: z.string(),
  // Sucursal fija del trabajador (Etapa 2): null = todas.
  branch: z.string().nullable(),
  active: z.boolean(),
  createdAt: z.string(),
});
type StaffUserView = z.infer<typeof staffUserViewSchema>;

function toStaffUserView(row: StaffUserRow): StaffUserView {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    branch: row.branch ?? null,
    active: row.active === 1,
    createdAt: row.createdAt.toISOString(),
  };
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

// La cuenta registrada con ese correo (la fila con contraseña); las
// filas de dispositivo que solo guardaron el correo como dato de
// contacto no son cuentas y no cuentan.
async function findAccountByEmail(
  ctx: Ctx,
  email: string,
): Promise<CustomerRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.customers)
    .where(eq(schema.customers.email, email))
    .limit(10);
  return rows.find((row) => row.passwordHash != null) ?? null;
}

async function hashValue(ctx: Ctx, value: string): Promise<string> {
  const result = await ctx.executePrivileged(privileged.authHashValue, {
    value,
  });
  return result.hash;
}

// Genera un código de verificación nuevo para la cuenta, guarda su
// hash con vencimiento y lo manda por SMS al teléfono de la cuenta
// con la conexión de Twilio del dueño. Devuelve si el SMS salió; el
// intento queda en sms_log con el evento «verificacion» (también
// cuando no pudo salir, con el motivo).
async function issueVerificationCode(
  ctx: Ctx,
  customer: CustomerRow,
  lang: Lang,
): Promise<{ sent: boolean }> {
  const db = ctx.db<typeof schema>();
  // Freno de envíos por teléfono (auditoría de seguridad
  // 2026-12-04): 60 segundos entre códigos y máximo 5 por hora,
  // contados en sms_log (cada intento de este mismo flujo deja su
  // renglón «verificacion», salga o no). Si el freno actúa NO se
  // genera código nuevo: el que ya llegó por SMS sigue vigente y
  // el cliente lo puede usar; solo se corta el gasto y el acoso.
  const throttleTo = smsToE164(customer.phone);
  if (throttleTo) {
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentSends = await db
      .select({ createdAt: schema.smsLog.createdAt })
      .from(schema.smsLog)
      .where(
        and(
          eq(schema.smsLog.event, "verificacion"),
          eq(schema.smsLog.toPhone, throttleTo),
          gte(schema.smsLog.createdAt, hourAgo),
        ),
      )
      .orderBy(desc(schema.smsLog.id));
    const lastSendAt = recentSends[0]?.createdAt?.getTime() ?? 0;
    if (
      recentSends.length >= VERIFY_SMS_MAX_PER_HOUR ||
      Date.now() - lastSendAt < VERIFY_SMS_COOLDOWN_MS
    ) {
      try {
        await db.insert(schema.smsLog).values({
          orderId: null,
          toPhone: throttleTo,
          event: "verificacion",
          body: "",
          status: "omitido",
          detail:
            "Freno de seguridad: demasiados códigos pedidos a este teléfono. El código anterior sigue vigente.",
        });
      } catch {
        // El registro nunca bloquea.
      }
      return { sent: false };
    }
  }
  const { code } = await ctx.executePrivileged(privileged.authRandomCode, {});
  const codeHash = await hashValue(ctx, code);
  await db
    .update(schema.customers)
    .set({
      verifyCodeHash: codeHash,
      verifyCodeExpiresAt: new Date(
        Date.now() + VERIFY_CODE_MINUTES * 60_000,
      ),
      // Código nuevo = contador de intentos en cero.
      verifyCodeAttempts: 0,
      updatedAt: new Date(),
    })
    .where(eq(schema.customers.id, customer.id));
  const firstName = customer.name.trim().split(/\s+/)[0] ?? "";
  const body = translate(
    lang,
    "Hola {name}, tu código de El Mariachi es {code}. Vence en 15 minutos. Si no pediste este código, ignora este mensaje.",
    { name: firstName, code },
  );
  const settings = await loadSmsSettings(ctx);
  const to = smsToE164(customer.phone);
  if (!smsConfigured(settings) || !to) {
    try {
      await db.insert(schema.smsLog).values({
        orderId: null,
        toPhone: to ?? customer.phone,
        event: "verificacion",
        body,
        status: "omitido",
        detail: !smsConfigured(settings)
          ? "Falta conectar Twilio en Portal → Avisos SMS (Account SID, Auth Token y número de Twilio)."
          : "El teléfono de la cuenta no sirve para mandar SMS.",
      });
    } catch {
      // El registro nunca bloquea.
    }
    return { sent: false };
  }
  const result = await attemptSms(ctx, {
    settings,
    orderId: null,
    to,
    event: "verificacion",
    body,
  });
  return { sent: result.sent };
}

// El código que escribió el cliente contra el vigente de su cuenta:
// debe existir, no haber vencido y coincidir el hash. Cada fallo
// suma un intento (migración 0056) y al quinto el código se quema:
// sin este freno, el millón de combinaciones de 6 dígitos se podía
// probar sin límite contra la verificación de cuenta y contra el
// restablecimiento de contraseña (que abre sesión).
async function checkVerificationCode(
  ctx: Ctx,
  customer: CustomerRow,
  code: string,
): Promise<boolean> {
  if (!customer.verifyCodeHash || !customer.verifyCodeExpiresAt) {
    return false;
  }
  if (customer.verifyCodeExpiresAt.getTime() < Date.now()) return false;
  if ((customer.verifyCodeAttempts ?? 0) >= VERIFY_CODE_MAX_ATTEMPTS) {
    return false;
  }
  const codeHash = await hashValue(ctx, code.trim());
  if (codeHash === customer.verifyCodeHash) return true;
  const db = ctx.db<typeof schema>();
  const attempts = (customer.verifyCodeAttempts ?? 0) + 1;
  if (attempts >= VERIFY_CODE_MAX_ATTEMPTS) {
    // Quemado: ni el código correcto sirve ya; hay que pedir otro
    // (y el freno de envíos pone su propio ritmo a ese pedido).
    await db
      .update(schema.customers)
      .set({
        verifyCodeHash: null,
        verifyCodeExpiresAt: null,
        verifyCodeAttempts: 0,
        updatedAt: new Date(),
      })
      .where(eq(schema.customers.id, customer.id));
  } else {
    await db
      .update(schema.customers)
      .set({ verifyCodeAttempts: attempts, updatedAt: new Date() })
      .where(eq(schema.customers.id, customer.id));
  }
  return false;
}

async function clearVerificationCode(
  ctx: Ctx,
  customerId: number,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.customers)
    .set({
      verifyCodeHash: null,
      verifyCodeExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(eq(schema.customers.id, customerId));
}

// Abre la sesión de la cuenta en este dispositivo: token nuevo de
// 90 días, del que solo se guarda el hash. Devuelve el token en
// claro (solo vive en el teléfono del cliente).
async function startCustomerSession(
  ctx: Ctx,
  customer: CustomerRow,
): Promise<string> {
  const { token } = await ctx.executePrivileged(
    privileged.authRandomToken,
    {},
  );
  const tokenHash = await hashValue(ctx, token);
  const db = ctx.db<typeof schema>();
  const expiresAt = new Date(
    Date.now() + CUSTOMER_SESSION_DAYS * 86_400_000,
  );
  // Sesión por dispositivo (migración 0044): cada entrada crea su
  // propio renglón, así entrar en otro teléfono ya NO mata la
  // sesión de este (antes el hash único se sobreescribía y el
  // primer teléfono perdía su historial sin cerrar sesión). Las
  // columnas viejas del cliente se siguen escribiendo por
  // compatibilidad. De paso se limpian las sesiones vencidas de
  // la cuenta.
  await db
    .delete(schema.customerSessions)
    .where(
      and(
        eq(schema.customerSessions.customerId, customer.id),
        lt(schema.customerSessions.expiresAt, new Date()),
      ),
    );
  await db.insert(schema.customerSessions).values({
    customerId: customer.id,
    tokenHash,
    expiresAt,
  });
  await db
    .update(schema.customers)
    .set({
      sessionTokenHash: tokenHash,
      sessionExpiresAt: expiresAt,
      updatedAt: new Date(),
    })
    .where(eq(schema.customers.id, customer.id));
  ctx.invalidateQueries();
  return token;
}

// La cuenta dueña de un token de sesión vigente; null si el token
// no existe o ya venció. Busca primero en la tabla por dispositivo
// (migración 0044) y después en la columna vieja del cliente, para
// que las sesiones creadas antes de la migración sigan vivas.
async function findCustomerBySession(
  ctx: Ctx,
  token: string,
): Promise<CustomerRow | null> {
  if (!token || token.length < 16) return null;
  const tokenHash = await hashValue(ctx, token);
  const db = ctx.db<typeof schema>();
  const sessions = await db
    .select()
    .from(schema.customerSessions)
    .where(eq(schema.customerSessions.tokenHash, tokenHash))
    .limit(1);
  const session = sessions[0];
  if (session) {
    if (session.expiresAt.getTime() < Date.now()) return null;
    const owners = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, session.customerId))
      .limit(1);
    return owners[0] ?? null;
  }
  const rows = await db
    .select()
    .from(schema.customers)
    .where(eq(schema.customers.sessionTokenHash, tokenHash))
    .limit(1);
  const row = rows[0];
  if (!row || !row.sessionExpiresAt) return null;
  if (row.sessionExpiresAt.getTime() < Date.now()) return null;
  return row;
}

// ---------- Entrada con código por correo (sin contraseña) ----------
//
// El cliente escribe su correo y recibe un código de 6 dígitos por
// correo (Brevo; ver server/src/email.ts). La misma entrada reconoce
// a un cliente existente o crea su cuenta al verificar: la cuenta se
// busca POR CORREO y las cuentas de antes (correo + contraseña,
// verificadas por SMS) siguen entrando igual — su renglón, su
// historial y su billetera no cambian; solo cambia cómo entran.
const EMAIL_CODE_MINUTES = 10;
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const EMAIL_RESEND_COOLDOWN_MS = 60_000;
const EMAIL_MAX_SENDS_PER_HOUR = 5;

type EmailLoginCodeRow = typeof schema.emailLoginCodes.$inferSelect;

// La cuenta a la que entra un correo: primero la cuenta registrada
// de siempre (con contraseña), luego una cuenta creada con código
// por correo (verificada y sin contraseña). Las filas de dispositivo
// que solo guardaron el correo como dato de contacto NO son cuentas.
async function findEmailLoginAccount(
  ctx: Ctx,
  email: string,
): Promise<CustomerRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.customers)
    .where(eq(schema.customers.email, email))
    .limit(10);
  return (
    rows.find((row) => row.passwordHash != null) ??
    rows.find((row) => row.passwordHash == null && row.emailVerified === 1) ??
    null
  );
}

// El código vigente de un correo: el más reciente sin usar.
async function latestEmailLoginCode(
  ctx: Ctx,
  email: string,
): Promise<EmailLoginCodeRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.emailLoginCodes)
    .where(
      and(
        eq(schema.emailLoginCodes.email, email),
        isNull(schema.emailLoginCodes.usedAt),
      ),
    )
    .orderBy(desc(schema.emailLoginCodes.id))
    .limit(1);
  return rows[0] ?? null;
}

// Qué vistas piden usuario y contraseña según las cuentas del
// personal que el dueño ya creó: un área pide su cuenta cuando
// existe un usuario activo de ese rol o un admin (el admin entra a
// todas). Sin ninguna cuenta, todo sigue abierto (modo de arranque)
// para que el dueño pueda entrar al Portal y crear las cuentas.
async function staffGateState(ctx: Ctx): Promise<{
  setupDone: boolean;
  cocinaRequired: boolean;
  repartidorRequired: boolean;
  portalRequired: boolean;
}> {
  const db = ctx.db<typeof schema>();
  const users = await db.select().from(schema.staffUsers);
  const active = users.filter((user) => user.active === 1);
  const has = (role: StaffRole) =>
    active.some((user) => user.role === role);
  const admin = has("admin");
  return {
    setupDone: users.length > 0,
    cocinaRequired: has("cocina") || admin,
    repartidorRequired: has("repartidor") || admin,
    portalRequired: admin,
  };
}

// El usuario del personal dueño de un token de sesión vigente y
// activo; null si no hay sesión válida.
async function findStaffBySession(
  ctx: Ctx,
  token: string,
): Promise<StaffUserRow | null> {
  if (!token || token.length < 16) return null;
  const tokenHash = await hashValue(ctx, token);
  const db = ctx.db<typeof schema>();
  const sessions = await db
    .select()
    .from(schema.staffSessions)
    .where(eq(schema.staffSessions.tokenHash, tokenHash))
    .limit(1);
  const session = sessions[0];
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await db
      .delete(schema.staffSessions)
      .where(eq(schema.staffSessions.id, session.id));
    return null;
  }
  const users = await db
    .select()
    .from(schema.staffUsers)
    .where(eq(schema.staffUsers.id, session.staffUserId))
    .limit(1);
  const user = users[0];
  if (!user || user.active !== 1) return null;
  return user;
}

// Candado de las acciones de administración (base de datos de
// clientes, envíos masivos, cuentas del personal): en cuanto existe
// un admin activo, exigen su sesión; antes de eso (arranque, el
// dueño aún no crea las cuentas) quedan abiertas como el resto del
// portal lo estaba.
async function requireAdminAccess(
  ctx: Ctx,
  token: string | undefined,
): Promise<void> {
  const gate = await staffGateState(ctx);
  if (!gate.portalRequired) return;
  const user = token ? await findStaffBySession(ctx, token) : null;
  if (!user || user.role !== "admin") {
    throw new Error(
      "Inicia sesión como administrador para hacer esto.",
    );
  }
}
// Candado de las acciones de cocina (tablero de pedidos, aceptar,
// marcar listo/recogido/impreso, asignar repartidor): en cuanto
// existe una cuenta de cocina o un admin, exigen su sesión; antes
// de eso (arranque) quedan abiertas como el resto del área.
async function requireKitchenAccess(
  ctx: Ctx,
  token: string | undefined,
): Promise<void> {
  const gate = await staffGateState(ctx);
  if (!gate.cocinaRequired) return;
  const user = token ? await findStaffBySession(ctx, token) : null;
  if (!user || (user.role !== "cocina" && user.role !== "admin")) {
    throw new Error(
      "Inicia sesión como personal de cocina para hacer esto.",
    );
  }
}

// Candado de las acciones del repartidor (entregas disponibles,
// tomar entrega, estados, foto, ubicación, aviso de llegada): en
// cuanto existe una cuenta de repartidor o un admin, exigen su
// sesión; antes de eso (arranque) quedan abiertas.
async function requireCourierAccess(
  ctx: Ctx,
  token: string | undefined,
): Promise<void> {
  const gate = await staffGateState(ctx);
  if (!gate.repartidorRequired) return;
  const user = token ? await findStaffBySession(ctx, token) : null;
  if (!user || (user.role !== "repartidor" && user.role !== "admin")) {
    throw new Error(
      "Inicia sesión como repartidor para hacer esto.",
    );
  }
}

// Candado de las lecturas que usan varias áreas del personal a la
// vez (la lista de repartidores la usan cocina, repartidor y Portal):
// en cuanto existe alguna cuenta del personal, exigen una sesión
// vigente de cualquier rol; antes de eso (arranque) quedan abiertas.
async function requireStaffAccess(
  ctx: Ctx,
  token: string | undefined,
): Promise<void> {
  const gate = await staffGateState(ctx);
  if (!gate.setupDone) return;
  const user = token ? await findStaffBySession(ctx, token) : null;
  if (!user) {
    throw new Error(
      "Inicia sesión como personal para hacer esto.",
    );
  }
}

// Sucursal fija del personal (Etapa 2 de cocina): una cuenta de
// cocina con `branch` solo puede operar sobre ESA sucursal — sus
// pedidos, su disponibilidad y sus controles. El admin nunca queda
// atado y las cuentas sin sucursal (todas las anteriores a la
// migración 0043) operan en todas. En modo de arranque (sin puerta
// de cocina todavía) no hay sesión que revisar y no se bloquea nada,
// igual que el resto de los candados.
async function assertKitchenBranchAccess(
  ctx: Ctx,
  token: string | undefined,
  branch: string,
): Promise<void> {
  const gate = await staffGateState(ctx);
  if (!gate.cocinaRequired) return;
  const user = token ? await findStaffBySession(ctx, token) : null;
  if (!user || user.role === "admin") return;
  if (user.branch && user.branch !== branch) {
    throw new Error(
      `Tu cuenta de cocina es de ${user.branch}: no puedes operar en ${branch}. Pide al encargado que te cambie de sucursal si es un error.`,
    );
  }
}

// La sucursal fija del dueño de un token, para filtrar lecturas que
// abarcan todas las sucursales (el historial reciente): null cuando
// no aplica (arranque, admin o cuenta sin sucursal).
async function kitchenBoundBranch(
  ctx: Ctx,
  token: string | undefined,
): Promise<string | null> {
  const gate = await staffGateState(ctx);
  if (!gate.cocinaRequired) return null;
  const user = token ? await findStaffBySession(ctx, token) : null;
  if (!user || user.role === "admin") return null;
  return user.branch ?? null;
}

// Reembolsos reservados al encargado (Etapa 2): reembolsar un
// artículo — directo o como decisión del tiempo de espera de un
// cambio — exige sesión de admin en cuanto existe uno (el mismo
// patrón de arranque que requireAdminAccess). La cocina sigue
// pudiendo ofrecer cambios, esperar y preparar con la primera
// alternativa; solo el dinero lo mueve el encargado.
async function requireRefundManager(
  ctx: Ctx,
  token: string | undefined,
): Promise<void> {
  const gate = await staffGateState(ctx);
  if (!gate.portalRequired) return;
  const user = token ? await findStaffBySession(ctx, token) : null;
  if (!user || user.role !== "admin") {
    throw new Error(
      "Solo el encargado puede reembolsar: pide a un administrador que lo haga.",
    );
  }
}


// La audiencia de un envío masivo: cuentas registradas y
// verificadas que aceptaron recibir promociones y tienen un
// teléfono al que Twilio puede escribir. Con un segmento, esa
// misma audiencia se filtra por el historial de pedidos ligados
// a la cuenta (los mismos que muestra la base de clientes):
// «dormidos» = ya pidieron y su último pedido fue hace
// BROADCAST_DORMANT_DAYS días o más; «frecuentes» =
// BROADCAST_FREQUENT_ORDERS pedidos o más en total; «nuevos» =
// cuenta creada hace BROADCAST_NEW_ACCOUNT_DAYS días o más y
// todavía sin pedidos.
async function broadcastAudience(
  ctx: Ctx,
  segment: BroadcastSegment = "todos",
): Promise<CustomerRow[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.customers)
    .where(eq(schema.customers.emailVerified, 1))
    .orderBy(asc(schema.customers.id));
  const eligible = rows.filter(
    (row) =>
      // Cuenta verificada = correo verificado (la consulta ya lo
      // exige) O teléfono verificado con contraseña de antes: las
      // cuentas nuevas entran con código por correo y NO tienen
      // contraseña, así que ya no se les pide una.
      row.marketingConsent === 1 && smsToE164(row.phone) != null,
  );
  if (segment === "todos") return eligible;
  const ids = eligible.map((row) => row.id);
  const stats = new Map<number, { count: number; lastAt: number }>();
  if (ids.length > 0) {
    const orderRows = await db
      .select({
        customerId: schema.orders.customerId,
        createdAt: schema.orders.createdAt,
      })
      .from(schema.orders)
      .where(inArray(schema.orders.customerId, ids));
    for (const order of orderRows) {
      if (order.customerId == null) continue;
      const entry = stats.get(order.customerId) ?? { count: 0, lastAt: 0 };
      entry.count += 1;
      entry.lastAt = Math.max(entry.lastAt, order.createdAt.getTime());
      stats.set(order.customerId, entry);
    }
  }
  const now = Date.now();
  return eligible.filter((row) => {
    const entry = stats.get(row.id) ?? { count: 0, lastAt: 0 };
    if (segment === "dormidos") {
      return (
        entry.count >= 1 &&
        now - entry.lastAt >= BROADCAST_DORMANT_DAYS * DAY_MS
      );
    }
    if (segment === "frecuentes") {
      return entry.count >= BROADCAST_FREQUENT_ORDERS;
    }
    // nuevos
    return (
      entry.count === 0 &&
      now - row.createdAt.getTime() >= BROADCAST_NEW_ACCOUNT_DAYS * DAY_MS
    );
  });
}


export const Actions = {
  getMenu: defineAction({
    description:
      "Devuelve el menú vigente del restaurante tal como lo dejó el dueño en el portal del restaurante: cada platillo con su categoría primaria, TODAS sus secciones (categories: un platillo puede repetirse en varias y se pinta en cada una), nombre, descripción, presentaciones con precio en centavos, sus grupos de elección (choices), si está disponible para pedir, en qué sucursales está marcado no disponible solo ahí (unavailableBranches), qué opciones (carnes y demás) están marcadas no disponibles solo en una sucursal (unavailableOptions, con sucursal, grupo y opción) y la dirección de su foto propia si subió una. También devuelve las secciones del menú (categories de la respuesta) en el orden del Portal, con su visibilidad: Inicio pinta sus filas y sus secciones en ese orden y no muestra las secciones ocultas; un platillo cuya categoría no esté en la lista se muestra igual, al final. La primera vez siembra el menú desde el catálogo original del restaurante.",
    request: z.object({}),
    response: z.object({
      items: z.array(menuItemSchema),
      categories: z.array(
        z.object({ name: z.string(), visible: z.boolean() }),
      ),
    }),
    async handler(ctx) {
      const rows = await loadMenuRows(ctx);
      const unavailable = await loadUnavailableBranches(ctx);
      const unavailableOptions = await loadUnavailableOptions(ctx);
      const memberships = await loadMembershipMap(ctx);
      const modifierLinks = await loadModifierLinksByItem(ctx);
      const modifierGroups = new Map(
        (await loadModifierGroupRows(ctx)).map((group) => [
          group.id,
          group,
        ]),
      );
      const items = await Promise.all(
        rows.map((row) =>
          rowToPublicItem(
            ctx,
            row,
            unavailable,
            unavailableOptions,
            memberships,
            { displayPhotos: true, modifierLinks, modifierGroups },
          ),
        ),
      );
      const categoryRows = await loadMenuCategoryRows(ctx);
      return {
        items,
        categories: categoryRows.map((row) => ({
          name: row.name,
          visible: row.visible === 1,
        })),
      };
    },
  }),

  getBranchSettings: defineAction({
    description:
      "Devuelve el estado y el horario de las tres sucursales tal como los dejó el dueño en el portal del restaurante: si cada una está activa, si está cerrada por el momento (en pausa), su número de WhatsApp para avisos (vacío si no lo ha configurado) y su hora de apertura y cierre por día de la semana. La primera vez siembra las sucursales activas con el horario de siempre (11:00–22:00 todos los días).",
    request: z.object({}),
    response: z.object({ branches: z.array(branchSettingsSchema) }),
    async handler(ctx) {
      const rows = await loadBranchRows(ctx);
      return {
        branches: BRANCHES.map((branch) => {
          const row = rows.find((candidate) => candidate.branch === branch);
          const data = row
            ? rowToSettings(row)
            : {
                active: true,
                paused: false,
                busy: false,
                whatsappPhone: "",
                hours: defaultWeekHours(),
              };
          return { branch, ...data };
        }),
      };
    },
  }),

  getKitchenEstimates: defineAction({
    description:
      "Devuelve, para cada sucursal, la estimación pública de cuánto tardaría hoy un pedido «lo antes posible» en estar listo, calculada en el servidor solo con señales reales de la cocina: la mediana de los tiempos reales de preparación de hoy (aceptado → listo) como base, la promesa más lejana de los pedidos ya en preparación, 5 minutos por cada pedido que espera aceptación y 10 más si el «Modo ocupado» está encendido; redondeada a 5 y entre 10 y 60. Una sucursal en pausa, desactivada o fuera de horario devuelve su estado y ningún número (minutes null): jamás un tiempo inventado. No expone datos del personal ni de los pedidos.",
    request: z.object({}),
    response: z.object({ estimates: z.array(kitchenEstimateSchema) }),
    async handler(ctx): Promise<{ estimates: KitchenEstimate[] }> {
      const now = new Date();
      const rows = await loadBranchRows(ctx);
      const estimates: KitchenEstimate[] = [];
      for (const branch of BRANCHES) {
        const row = rows.find((candidate) => candidate.branch === branch);
        const settings = row
          ? rowToSettings(row)
          : {
              active: true,
              paused: false,
              busy: false,
              whatsappPhone: "",
              hours: defaultWeekHours(),
            };
        estimates.push(
          await buildKitchenEstimate(ctx, branch, settings, now),
        );
      }
      return { estimates };
    },
  }),

  getServingBoard: defineAction({
    description:
      "La pantalla «Ahora sirviendo» del restaurante (la TV junto al mostrador): devuelve SOLO los códigos públicos de los pedidos de HOY de UNA sucursal que el cliente recoge ahí mismo — «Para llevar» (recogida) y «Comer aquí» (sala, el que pidió desde su mesa con el QR) — cada uno con su estado («preparing» = recibido o en preparación; «ready» = listo y esperando a que el cliente pase al mostrador) y su clase («llevar» o «sala», para que la pantalla distinga con una etiqueta discreta los de comer en sala). Los «preparing» van del más antiguo al más nuevo; los «ready», del recién listo al más viejo; cada grupo se corta en 30. NUNCA viaja ningún dato del cliente: ni nombre, ni teléfono, ni montos, ni artículos — solo código, estado y clase. No salen: las entregas a domicilio, los pedidos cancelados, los marcados como prueba, los de otro día, ni los cuyo pago en línea sigue sin confirmarse (todavía no son trabajo de cocina, como en la estimación pública). Es pública a propósito: la TV del restaurante la abre sin sesión, igual que un tablero de salidas del aeropuerto.",
    request: z.object({
      branch: z.enum(BRANCHES),
    }),
    response: z.object({
      branch: z.string(),
      orders: z.array(
        z.object({
          code: z.string(),
          state: z.enum(["preparing", "ready"]),
          kind: z.enum(["llevar", "sala"]),
        }),
      ),
    }),
    async handler(ctx, args) {
      await ensureOrderCodesBackfilled(ctx);
      const db = ctx.db<typeof schema>();
      const dayStart = torontoDayStartUtc(torontoDateString(new Date()));
      const baseFilter = and(
        eq(schema.orders.branch, args.branch),
        gte(schema.orders.createdAt, dayStart),
        isNull(schema.orders.cancelledAt),
        eq(schema.orders.isTest, 0),
        ne(schema.orders.paymentStatus, "procesando"),
        isNotNull(schema.orders.code),
        or(
          isNull(schema.orders.fulfillment),
          inArray(schema.orders.fulfillment, [
            FULFILLMENT_PICKUP,
            FULFILLMENT_DINE_IN,
          ]),
        ),
      );
      const preparingRows = await db
        .select({
          code: schema.orders.code,
          fulfillment: schema.orders.fulfillment,
        })
        .from(schema.orders)
        .where(and(baseFilter, inArray(schema.orders.stage, [0, 1])))
        .orderBy(asc(schema.orders.createdAt), asc(schema.orders.id))
        .limit(30);
      const readyRows = await db
        .select({
          code: schema.orders.code,
          fulfillment: schema.orders.fulfillment,
          readyAt: schema.orders.readyAt,
        })
        .from(schema.orders)
        .where(and(baseFilter, eq(schema.orders.stage, 2)))
        .limit(200);
      // Los «listos» van del recién listo al más viejo: se ordena
      // aquí (no en SQL) para que un listo sin hora guardada (una
      // etapa avanzada a mano) caiga al final y no rompa el orden.
      const readySorted = [...readyRows]
        .sort(
          (a, b) =>
            (b.readyAt?.getTime() ?? 0) - (a.readyAt?.getTime() ?? 0),
        )
        .slice(0, 30);
      const toEntry = (
        row: { code: string | null; fulfillment: string | null },
        state: "preparing" | "ready",
      ) => ({
        code: row.code as string,
        state,
        kind:
          row.fulfillment === FULFILLMENT_DINE_IN
            ? ("sala" as const)
            : ("llevar" as const),
      });
      return {
        branch: args.branch,
        orders: [
          ...preparingRows.map((row) => toEntry(row, "preparing")),
          ...readySorted.map((row) => toEntry(row, "ready")),
        ],
      };
    },
  }),

  updateBranchSettings: defineAction({
    description:
      "Guarda el estado y el horario de una sucursal desde el portal del restaurante: la activa o la desactiva, la marca cerrada por el momento (pausa) o la reabre, guarda su número de WhatsApp para avisos (los clientes lo usan desde su seguimiento para avisar al restaurante por WhatsApp con el resumen de su pedido; vacío = sin WhatsApp) y guarda la hora de apertura y de cierre de cada día de la semana (o el día cerrado, o el día abierto las 24 horas). Desde ese momento, los clientes solo pueden pedir de esa sucursal dentro de lo que la configuración permite.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.enum(BRANCHES),
      active: z.boolean(),
      paused: z.boolean(),
      // WhatsApp para avisos tal como lo escribe el dueño; el
      // servidor lo deja en solo dígitos (10–15, con código de país)
      // y lo vacío se guarda como «sin WhatsApp».
      whatsappPhone: z.string().trim().max(25).default(""),
      hours: z
        .array(
          z.object({
            open: z
              .string()
              .regex(/^\d{2}:\d{2}$/, "Hora inválida")
              .refine(
                (value) => {
                  const minutes = hhmmToMinutes(value);
                  return (
                    Number.isFinite(minutes) &&
                    minutes >= 0 &&
                    minutes < 24 * 60
                  );
                },
                { message: "Hora inválida" },
              ),
            close: z
              .string()
              .regex(/^\d{2}:\d{2}$/, "Hora inválida")
              .refine(
                (value) => {
                  const minutes = hhmmToMinutes(value);
                  return (
                    Number.isFinite(minutes) &&
                    minutes >= 0 &&
                    minutes < 24 * 60
                  );
                },
                { message: "Hora inválida" },
              ),
            closed: z.boolean(),
            allDay: z.boolean(),
          }),
        )
        .length(7),
    }),
    response: z.object({ settings: branchSettingsSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      for (const day of args.hours) {
        if (day.closed || day.allDay) continue;
        if (hhmmToMinutes(day.open) >= hhmmToMinutes(day.close)) {
          throw new Error(
            "Revisa el horario: en cada día abierto, la hora de cierre debe ser después de la de apertura.",
          );
        }
      }
      // El WhatsApp para avisos se guarda en solo dígitos: un número
      // de Canadá/EE. UU. son 10 (u 11 con el 1); con código de país
      // de otro lugar puede llegar a 15. Vacío = sin WhatsApp.
      const whatsappDigits = args.whatsappPhone.replace(/[^0-9]/g, "");
      if (
        whatsappDigits.length > 0 &&
        (whatsappDigits.length < 10 || whatsappDigits.length > 15)
      ) {
        throw new Error(
          "Revisa el WhatsApp para avisos: debe tener entre 10 y 15 dígitos, con código de país (ej. 514 555 1234), o ir vacío.",
        );
      }
      // Asegura la siembra antes de actualizar la fila de la sucursal.
      await loadBranchRows(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.branchSettings)
        .set({
          active: args.active ? 1 : 0,
          paused: args.paused ? 1 : 0,
          whatsappPhone: whatsappDigits ? whatsappDigits : null,
          hoursJson: JSON.stringify(args.hours),
        })
        .where(eq(schema.branchSettings.branch, args.branch));
      ctx.invalidateQueries();
      const data = await loadBranchSettings(ctx, args.branch);
      return { settings: { branch: args.branch, ...data } };
    },
  }),

  // Pausa y reanudación DESDE LA COCINA (Etapa 2): hasta ahora solo
  // el portal (updateBranchSettings, admin) podía tocar `paused`;
  // esta acción deja que la cocina pause o reanude SU sucursal sin
  // entrar al portal. Escribe el mismo campo `paused` de
  // branch_settings, así que el cliente deja de poder pedir de esa
  // sucursal al instante y los pedidos ya aceptados siguen su curso
  // normal (aceptar, listo, recogida) porque la pausa solo bloquea
  // pedidos NUEVOS en createOrder.
  setKitchenPaused: defineAction({
    description:
      "La cocina pausa o reanuda los pedidos nuevos de una sucursal (el mismo «cerrada por el momento» que el dueño marca en el portal): pausada, los clientes no pueden crear pedidos de esa sucursal, pero los pedidos ya aceptados se siguen preparando y entregando con normalidad. Exige sesión de cocina o de admin y respeta la sucursal fija de la cuenta.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.enum(BRANCHES),
      paused: z.boolean(),
    }),
    response: z.object({
      ok: z.literal(true),
      branch: z.string(),
      paused: z.boolean(),
    }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      await assertKitchenBranchAccess(ctx, args.staffToken, args.branch);
      await loadBranchRows(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.branchSettings)
        .set({ paused: args.paused ? 1 : 0 })
        .where(eq(schema.branchSettings.branch, args.branch));
      ctx.invalidateQueries();
      return { ok: true as const, branch: args.branch, paused: args.paused };
    },
  }),

  // «Modo ocupado» (Etapa 2): bandera por sucursal en
  // branch_settings.busy. Mientras está activa, el tablero lo
  // anuncia y la cocina propone 30 minutos por defecto al aceptar
  // un pedido cuanto antes (en vez de 15); si el cocinero elige
  // otra pastilla, manda su elección. No cambia NADA del lado del
  // cliente: el seguimiento muestra el tiempo prometido de siempre.
  setKitchenBusy: defineAction({
    description:
      "La cocina enciende o apaga el «Modo ocupado» de una sucursal: con el modo activo, al aceptar un pedido cuanto antes la cocina propone 30 minutos por defecto en vez de 15 (el cocinero puede elegir otro tiempo) y el tablero anuncia el modo. Exige sesión de cocina o de admin y respeta la sucursal fija de la cuenta.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.enum(BRANCHES),
      busy: z.boolean(),
    }),
    response: z.object({
      ok: z.literal(true),
      branch: z.string(),
      busy: z.boolean(),
    }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      await assertKitchenBranchAccess(ctx, args.staffToken, args.branch);
      await loadBranchRows(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.branchSettings)
        .set({ busy: args.busy ? 1 : 0 })
        .where(eq(schema.branchSettings.branch, args.branch));
      ctx.invalidateQueries();
      return { ok: true as const, branch: args.branch, busy: args.busy };
    },
  }),

  getSiteContent: defineAction({
    description:
      "Devuelve el contenido de Marketing que ve el cliente al abrir Inicio: el logotipo de la empresa (si el dueño subió uno en el Portal; si no, la app usa el logotipo incluido), el título, el subtítulo y la foto del banner grande de portada, las claves de los platillos destacados de «Los favoritos», el banner de oferta (si el dueño lo dejó con título), los cupones activos y vigentes que el cliente puede usar, y el promedio real de las opiniones de los clientes con su número de opiniones.",
    request: z.object({
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ content: siteContentSchema }),
    async handler(ctx, args) {
      return {
        content: await buildSiteContent(ctx, args.lang, {
          displayPhotos: true,
        }),
      };
    },
  }),

  updateSiteContent: defineAction({
    description:
      "Guarda los textos de Marketing desde el Portal: el título y el subtítulo del banner grande de portada de Inicio, los platillos destacados de «Los favoritos» (hasta 6 claves de platillos del menú, en orden) y el banner de oferta del final de Inicio (insignia, título, texto y el platillo al que lleva su botón; con el título vacío el banner no se muestra).",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      heroTitle: z.string().trim().min(1).max(80),
      heroSubtitle: z.string().trim().max(140).default(""),
      heroItemKey: z.string().max(80).nullable().default(null),
      popularKeys: z.array(z.string().min(1).max(80)).max(6).default([]),
      offerBadge: z.string().trim().max(12).default(""),
      offerTitle: z.string().trim().max(80).default(""),
      offerText: z.string().trim().max(160).default(""),
      offerItemKey: z.string().max(80).nullable().default(null),
    }),
    response: z.object({ content: siteContentSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const rows = await loadMenuRows(ctx);
      const menuKeys = new Set(rows.map((row) => row.itemKey));
      const popularKeys = args.popularKeys.filter((key) => menuKeys.has(key));
      if (args.heroItemKey && !menuKeys.has(args.heroItemKey)) {
        throw new Error("El platillo del banner de portada ya no está en el menú.");
      }
      if (args.offerItemKey && !menuKeys.has(args.offerItemKey)) {
        throw new Error("El platillo del banner de oferta ya no está en el menú.");
      }
      await loadSiteSettings(ctx);
      const db = ctx.db<typeof schema>();
      await db.update(schema.siteSettings).set({
        heroTitle: args.heroTitle,
        heroSubtitle: args.heroSubtitle,
        heroItemKey: args.heroItemKey,
        popularKeysJson: JSON.stringify(popularKeys),
        offerBadge: args.offerBadge,
        offerTitle: args.offerTitle,
        offerText: args.offerText,
        offerItemKey: args.offerItemKey,
        updatedAt: new Date(),
      });
      ctx.invalidateQueries();
      return { content: await buildSiteContent(ctx) };
    },
  }),

  setHeroImage: defineAction({
    description:
      "Sube la foto del banner grande de portada de Inicio desde la sección Marketing del Portal (JPEG, PNG o WebP, hasta unos 4 MB): queda como fondo del banner que el cliente ve al abrir la app, en lugar de la foto de tacos de siempre.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      image: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
      }),
    }),
    response: z.object({ content: siteContentSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const { bytes, extension } = decodePortalImage(args.image);
      await loadSiteSettings(ctx);
      const blobKey =
        "site/hero-" + Date.now().toString(36) + "." + extension;
      await ctx.blobs.put(blobKey, bytes, {
        contentType: args.image.mimeType,
      });
      await warmDisplayVersion(ctx, blobKey);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.siteSettings)
        .set({ heroImageBlobKey: blobKey, updatedAt: new Date() });
      ctx.invalidateQueries();
      return { content: await buildSiteContent(ctx) };
    },
  }),

  removeHeroImage: defineAction({
    description:
      "Quita la foto propia del banner de portada de Inicio desde Marketing: el banner vuelve a la foto de tacos incluida en la app.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ content: siteContentSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      await loadSiteSettings(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.siteSettings)
        .set({ heroImageBlobKey: null, updatedAt: new Date() });
      ctx.invalidateQueries();
      return { content: await buildSiteContent(ctx) };
    },
  }),

  setLogoImage: defineAction({
    description:
      "Sube el logotipo de la empresa desde la sección Marketing del Portal (JPEG, PNG o WebP, hasta unos 4 MB): queda como el logotipo grande del encabezado de Inicio, en lugar del logotipo incluido en la app.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      image: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
      }),
    }),
    response: z.object({ content: siteContentSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const { bytes, extension } = decodePortalImage(args.image);
      await loadSiteSettings(ctx);
      const blobKey =
        "site/logo-" + Date.now().toString(36) + "." + extension;
      await ctx.blobs.put(blobKey, bytes, {
        contentType: args.image.mimeType,
      });
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.siteSettings)
        .set({ logoBlobKey: blobKey, updatedAt: new Date() });
      ctx.invalidateQueries();
      return { content: await buildSiteContent(ctx) };
    },
  }),

  removeLogoImage: defineAction({
    description:
      "Quita el logotipo subido en Marketing: el encabezado de Inicio vuelve al logotipo que el dueño entregó, incluido en la app.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ content: siteContentSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      await loadSiteSettings(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.siteSettings)
        .set({ logoBlobKey: null, updatedAt: new Date() });
      ctx.invalidateQueries();
      return { content: await buildSiteContent(ctx) };
    },
  }),

  // Carrusel de portadas de Inicio: la lee cualquier cliente al
  // abrir la app (solo las activas, en orden); el dueño las maneja
  // en Marketing (sección «Portadas»).
  listHeroSlides: defineAction({
    description:
      "Devuelve las portadas activas del carrusel de Inicio, en orden: foto, título, subtítulo y el platillo que abre su botón (o null, y el botón baja al menú). Es pública: la lee cualquier cliente al abrir la app.",
    request: z.object({}),
    response: z.object({ slides: z.array(heroSlideSchema) }),
    async handler(ctx) {
      const rows = await listHeroSlideRows(ctx, true);
      return {
        slides: await Promise.all(
          rows.map((row) => toHeroSlide(ctx, row, { displayPhotos: true })),
        ),
      };
    },
  }),

  listAdminHeroSlides: defineAction({
    description:
      "Lista todas las portadas del carrusel para la sección «Portadas» de Marketing, incluidas las ocultas, en orden, con su foto, título, subtítulo, platillo y si está activa.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ slides: z.array(heroSlideSchema) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const rows = await listHeroSlideRows(ctx, false);
      return {
        slides: await Promise.all(rows.map((row) => toHeroSlide(ctx, row))),
      };
    },
  }),

  createHeroSlide: defineAction({
    description:
      "Crea una portada nueva del carrusel desde Marketing: título, subtítulo y platillo opcional. Queda al final del carrusel y activa; su foto se sube aparte con setHeroSlideImage.",
    request: heroSlideInputSchema,
    response: z.object({ slide: heroSlideSchema }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      await validateHeroSlideItemKey(ctx, args.itemKey);
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ position: schema.heroSlides.position })
        .from(schema.heroSlides);
      const position =
        existing.reduce((max, row) => Math.max(max, row.position), 0) + 1;
      const inserted = await db
        .insert(schema.heroSlides)
        .values({
          position,
          imageBlobKey: null,
          title: args.title,
          subtitle: args.subtitle,
          itemKey: args.itemKey,
          active: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("No se pudo crear la portada.");
      ctx.invalidateQueries();
      return { slide: await toHeroSlide(ctx, row) };
    },
  }),

  updateHeroSlide: defineAction({
    description:
      "Guarda los textos de una portada del carrusel desde Marketing: título, subtítulo, platillo y si está activa. La foto, el orden y si está activa se cambian con sus propias acciones.",
    request: heroSlideInputSchema.extend({
      id: z.number().int().positive(),
      active: z.boolean().default(true),
    }),
    response: z.object({ slide: heroSlideSchema }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      await validateHeroSlideItemKey(ctx, args.itemKey);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.heroSlides)
        .where(eq(schema.heroSlides.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Esa portada ya no existe.");
      await db
        .update(schema.heroSlides)
        .set({
          title: args.title,
          subtitle: args.subtitle,
          itemKey: args.itemKey,
          active: args.active ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.heroSlides.id, args.id));
      ctx.invalidateQueries();
      const updated = await db
        .select()
        .from(schema.heroSlides)
        .where(eq(schema.heroSlides.id, args.id))
        .limit(1);
      const updatedRow = updated[0];
      if (!updatedRow) throw new Error("Esa portada ya no existe.");
      return { slide: await toHeroSlide(ctx, updatedRow) };
    },
  }),

  setHeroSlideImage: defineAction({
    description:
      "Sube la foto de una portada del carrusel desde la sección «Portadas» de Marketing (JPEG, PNG o WebP, hasta unos 4 MB): queda como fondo de esa portada en Inicio, en lugar de la que tuviera o del rojo de la marca si no tenía foto.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      image: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
      }),
    }),
    response: z.object({ slide: heroSlideSchema }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const { bytes, extension } = decodePortalImage(args.image);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.heroSlides)
        .where(eq(schema.heroSlides.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Esa portada ya no existe.");
      const imageBlobKey =
        "site/hero-slide-" + Date.now().toString(36) + "." + extension;
      await ctx.blobs.put(imageBlobKey, bytes, {
        contentType: args.image.mimeType,
      });
      await warmDisplayVersion(ctx, imageBlobKey);
      await db
        .update(schema.heroSlides)
        .set({ imageBlobKey, updatedAt: new Date() })
        .where(eq(schema.heroSlides.id, args.id));
      ctx.invalidateQueries();
      const updated = await db
        .select()
        .from(schema.heroSlides)
        .where(eq(schema.heroSlides.id, args.id))
        .limit(1);
      const updatedRow = updated[0];
      if (!updatedRow) throw new Error("Esa portada ya no existe.");
      return { slide: await toHeroSlide(ctx, updatedRow) };
    },
  }),

  removeHeroSlideImage: defineAction({
    description:
      "Quita la foto de una portada del carrusel desde la sección «Portadas» de Marketing: la portada se muestra sobre el rojo de la marca, con su título y subtítulo en grande.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ slide: heroSlideSchema }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.heroSlides)
        .set({ imageBlobKey: null, updatedAt: new Date() })
        .where(eq(schema.heroSlides.id, args.id));
      ctx.invalidateQueries();
      const rows = await db
        .select()
        .from(schema.heroSlides)
        .where(eq(schema.heroSlides.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Esa portada ya no existe.");
      return { slide: await toHeroSlide(ctx, row) };
    },
  }),

  deleteHeroSlide: defineAction({
    description:
      "Borra una portada del carrusel desde Marketing y vuelve a numerar las que quedan.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean() }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.heroSlides)
        .where(eq(schema.heroSlides.id, args.id));
      await renumberHeroSlides(ctx);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reorderHeroSlides: defineAction({
    description:
      "Cambia el orden de las portadas del carrusel de Inicio desde Marketing: recibe los ids en el orden deseado y reescribe la posición de cada portada según ese orden. Las portadas no incluidas conservan su posición relativa.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      ids: z.array(z.number().int().positive()).min(1).max(20),
    }),
    response: z.object({ slides: z.array(heroSlideSchema) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({ id: schema.heroSlides.id })
        .from(schema.heroSlides);
      const current = new Set(rows.map((row) => row.id));
      if (args.ids.some((id) => !current.has(id))) {
        throw new Error(
          "Las portadas cambiaron: vuelve a cargar la lista e inténtalo de nuevo.",
        );
      }
      // Las portadas del orden nuevo quedan primero (1, 2, 3…); las no
      // incluidas conservan su orden relativo detrás de ellas.
      const rest = rows
        .map((row) => row.id)
        .filter((id) => !args.ids.includes(id));
      const ordered = [...args.ids, ...rest];
      for (let i = 0; i < ordered.length; i += 1) {
        await db
          .update(schema.heroSlides)
          .set({ position: i + 1, updatedAt: new Date() })
          .where(eq(schema.heroSlides.id, ordered[i]!));
      }
      ctx.invalidateQueries();
      const orderedRows = await listHeroSlideRows(ctx, false);
      return {
        slides: await Promise.all(orderedRows.map((row) => toHeroSlide(ctx, row))),
      };
    },
  }),

  setHeroSlideActive: defineAction({
    description:
      "Enciende o apaga una portada del carrusel desde Marketing: apagada no se muestra en Inicio, pero no se borra.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      active: z.boolean(),
    }),
    response: z.object({ slide: heroSlideSchema }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.heroSlides)
        .set({ active: args.active ? 1 : 0, updatedAt: new Date() })
        .where(eq(schema.heroSlides.id, args.id));
      ctx.invalidateQueries();
      const rows = await db
        .select()
        .from(schema.heroSlides)
        .where(eq(schema.heroSlides.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Esa portada ya no existe.");
      return { slide: await toHeroSlide(ctx, row) };
    },
  }),

  listPromotions: defineAction({
    description:
      "Lista todas las promociones creadas en la sección Promociones del Portal, de la más nueva a la más antigua, con su tipo (porcentaje o compra X y llévate Y gratis), los platillos a los que aplica, el subtotal mínimo, si está activa y su vigencia. La tabla nace vacía: solo hay promociones cuando el dueño las crea.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ promotions: z.array(adminPromotionSchema) }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.promotions)
        .orderBy(desc(schema.promotions.id));
      return {
        promotions: await Promise.all(
          rows.map((row) => toAdminPromotion(ctx, row, args.lang)),
        ),
      };
    },
  }),

  createPromotion: defineAction({
    description:
      "Crea una promoción desde la sección Promociones del Portal: un código que el cliente escribe en el carrito (o toca en Inicio), de porcentaje — sobre todo el pedido o solo sobre los platillos que el dueño elija, cuyo precio rebajado se anuncia en el menú — o de «compra X y llévate Y gratis» sobre un platillo (el 2×1), con subtotal mínimo opcional y vigencia opcional (desde/hasta). Queda activa al crearse; el servidor la valida y calcula el descuento en cada pedido.",
    request: promotionInputSchema,
    response: z.object({ promotion: adminPromotionSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const valid = await validatePromotionInput(ctx, args);
      const existing = await findPromotionByCode(ctx, valid.code);
      if (existing) {
        throw new Error(
          "Ya existe un cupón con el código «" + valid.code + "». Edítalo o usa otro código.",
        );
      }
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.promotions)
        .values({
          code: valid.code,
          kind: args.kind,
          percent: args.kind === PROMO_KIND_PERCENT ? args.percent : 0,
          itemKey: args.kind === PROMO_KIND_BOGO ? args.itemKey : null,
          itemKeysJson: JSON.stringify(valid.itemKeys),
          buyQty: args.buyQty,
          getQty: args.getQty,
          minSubtotal: args.minSubtotal,
          active: 1,
          startsAt: valid.startsAt,
          endsAt: valid.endsAt,
          createdAt: new Date(),
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("No se pudo crear el cupón.");
      ctx.invalidateQueries();
      return { promotion: await toAdminPromotion(ctx, row) };
    },
  }),

  updatePromotion: defineAction({
    description:
      "Guarda los cambios de una promoción desde la sección Promociones del Portal: su código, tipo, porcentaje y los platillos a los que aplica (o su platillo del 2×1 con las cantidades), el subtotal mínimo, su vigencia y si está activa o apagada. Una promoción apagada o fuera de vigencia no aplica en ningún pedido nuevo.",
    request: promotionInputSchema.extend({
      id: z.number().int().positive(),
      active: z.boolean(),
    }),
    response: z.object({ promotion: adminPromotionSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.promotions)
        .where(eq(schema.promotions.id, args.id))
        .limit(1);
      if (!rows[0]) throw new Error("Ese cupón ya no existe.");
      const valid = await validatePromotionInput(ctx, args);
      const clash = await findPromotionByCode(ctx, valid.code);
      if (clash && clash.id !== args.id) {
        throw new Error(
          "Ya existe otro cupón con el código «" + valid.code + "».",
        );
      }
      await db
        .update(schema.promotions)
        .set({
          code: valid.code,
          kind: args.kind,
          percent: args.kind === PROMO_KIND_PERCENT ? args.percent : 0,
          itemKey: args.kind === PROMO_KIND_BOGO ? args.itemKey : null,
          itemKeysJson: JSON.stringify(valid.itemKeys),
          buyQty: args.buyQty,
          getQty: args.getQty,
          minSubtotal: args.minSubtotal,
          active: args.active ? 1 : 0,
          startsAt: valid.startsAt,
          endsAt: valid.endsAt,
        })
        .where(eq(schema.promotions.id, args.id));
      ctx.invalidateQueries();
      const updated = await db
        .select()
        .from(schema.promotions)
        .where(eq(schema.promotions.id, args.id))
        .limit(1);
      const row = updated[0];
      if (!row) throw new Error("No se pudo guardar el cupón.");
      return { promotion: await toAdminPromotion(ctx, row) };
    },
  }),

  deletePromotion: defineAction({
    description:
      "Elimina una promoción desde la sección Promociones del Portal. Los pedidos ya creados con ese cupón conservan su descuento guardado; la promoción deja de aplicar en pedidos nuevos.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.promotions)
        .where(eq(schema.promotions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  createPromoBatch: defineAction({
    description:
      "Crea un lote de publicidad impresa desde la sección Promociones del Portal: una campaña con nombre, un porcentaje de descuento, una cantidad de códigos ÚNICOS de un solo uso (con el prefijo que el dueño elija), subtotal mínimo opcional, vigencia opcional y la frase que se imprime en la tarjeta. Los códigos se generan al azar y nunca se anuncian en la app: el dueño los imprime y los reparte en persona. Devuelve el lote con sus conteos en cero.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      name: z.string().trim().min(1).max(80),
      percent: z.number().int().min(1).max(90),
      quantity: z.number().int().min(10).max(500),
      prefix: z.string().trim().min(3).max(10),
      minSubtotal: z.number().int().min(0).max(10000000).default(0),
      startsAt: z.string().max(40).nullable().default(null),
      endsAt: z.string().max(40).nullable().default(null),
      // Frase impresa en la tarjeta; vacía = la de siempre con el
      // porcentaje del lote. «{percent}» se reemplaza por el número.
      cardText: z.string().trim().max(140).default(""),
    }),
    response: z.object({ batch: promoBatchSummarySchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const prefix = args.prefix.toUpperCase().replace(/\s+/g, "");
      if (!/^[A-Z0-9]{3,10}$/.test(prefix)) {
        throw new Error(
          "El prefijo solo puede llevar letras y números (3 a 10 caracteres, sin espacios).",
        );
      }
      const parseDate = (value: string | null): Date | null => {
        if (!value) return null;
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) {
          throw new Error("Revisa las fechas de vigencia del lote.");
        }
        return date;
      };
      const startsAt = parseDate(args.startsAt);
      const endsAt = parseDate(args.endsAt);
      if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
        throw new Error("La fecha de fin del lote debe ser después de la de inicio.");
      }
      const cardText = (
        args.cardText.trim() ||
        "{percent}% de descuento en tu pedido en línea"
      ).replaceAll("{percent}", String(args.percent));

      // Generación de códigos: PREFIJO-XXXXXX con 6 caracteres al
      // azar sin ambiguos (0/O/1/I). Se descartan los que ya existan
      // como código impreso o como promoción genérica, y se vuelve a
      // generar hasta completar la cantidad pedida.
      const wanted = new Set<string>();
      const db = ctx.db<typeof schema>();
      for (let round = 0; round < 30 && wanted.size < args.quantity; round += 1) {
        while (wanted.size < args.quantity) {
          let suffix = "";
          for (let i = 0; i < 6; i += 1) {
            suffix += PROMO_CODE_ALPHABET[randomInt(PROMO_CODE_ALPHABET.length)];
          }
          wanted.add(prefix + "-" + suffix);
        }
        const candidates = [...wanted];
        const clashCodes = await db
          .select({ code: schema.promoCodes.code })
          .from(schema.promoCodes)
          .where(inArray(schema.promoCodes.code, candidates));
        const clashPromos = await db
          .select({ code: schema.promotions.code })
          .from(schema.promotions)
          .where(inArray(schema.promotions.code, candidates));
        for (const row of [...clashCodes, ...clashPromos]) {
          wanted.delete(row.code);
        }
      }
      if (wanted.size < args.quantity) {
        throw new Error(
          "No se pudieron generar suficientes códigos únicos. Inténtalo de nuevo.",
        );
      }

      const now = new Date();
      const inserted = await db
        .insert(schema.promoBatches)
        .values({
          name: args.name.trim(),
          percent: args.percent,
          minSubtotal: args.minSubtotal,
          cardText,
          startsAt,
          endsAt,
          active: 1,
          createdAt: now,
        })
        .returning();
      const batch = inserted[0];
      if (!batch) throw new Error("No se pudo crear el lote.");
      await db.insert(schema.promoCodes).values(
        [...wanted].map((code) => ({
          batchId: batch.id,
          code,
          createdAt: now,
        })),
      );
      ctx.invalidateQueries();
      return { batch: await toPromoBatchSummary(ctx, batch) };
    },
  }),

  listPromoBatches: defineAction({
    description:
      "Lista los lotes de publicidad impresa de la sección Promociones del Portal, del más nuevo al más antiguo, con sus conteos: códigos usados de los generados, pedidos que llegaron con sus códigos y las ventas que esos pedidos suman. Los códigos impresos nunca salen en esta lista: solo los conteos.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ batches: z.array(promoBatchSummarySchema) }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.promoBatches)
        .orderBy(desc(schema.promoBatches.id));
      return {
        batches: await Promise.all(
          rows.map((row) => toPromoBatchSummary(ctx, row)),
        ),
      };
    },
  }),

  setPromoBatchActive: defineAction({
    description:
      "Enciende o apaga un lote de publicidad impresa desde la sección Promociones del Portal. Con el lote apagado, ninguno de sus códigos aplica en pedidos nuevos (los ya usados quedan como están).",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      active: z.boolean(),
    }),
    response: z.object({ batch: promoBatchSummarySchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.promoBatches)
        .where(eq(schema.promoBatches.id, args.id))
        .limit(1);
      if (!rows[0]) throw new Error("Ese lote ya no existe.");
      await db
        .update(schema.promoBatches)
        .set({ active: args.active ? 1 : 0 })
        .where(eq(schema.promoBatches.id, args.id));
      ctx.invalidateQueries();
      const updated = await db
        .select()
        .from(schema.promoBatches)
        .where(eq(schema.promoBatches.id, args.id))
        .limit(1);
      const row = updated[0];
      if (!row) throw new Error("No se pudo guardar el lote.");
      return { batch: await toPromoBatchSummary(ctx, row) };
    },
  }),

  downloadPromoBatchPdf: defineAction({
    description:
      "Genera el PDF imprimible de tarjetas de un lote de publicidad impresa: páginas tamaño carta con 8 tarjetas por página, cada una con el nombre del restaurante, la frase del lote, su código único en letras grandes, la dirección de la página y el vencimiento cuando el lote lo tiene. Solo incluye los códigos que aún no se usan. Devuelve el nombre del archivo y los bytes en base64, como el reporte de ventas.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ fileName: z.string(), pdfBase64: z.string() }),
    privileged: [privileged.renderPromoCardsPdf],
    async handler(
      ctx,
      args,
    ): Promise<{ fileName: string; pdfBase64: string }> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const batches = await db
        .select()
        .from(schema.promoBatches)
        .where(eq(schema.promoBatches.id, args.id))
        .limit(1);
      const batch = batches[0];
      if (!batch) throw new Error("Ese lote ya no existe.");
      const codeRows = await db
        .select()
        .from(schema.promoCodes)
        .where(
          and(
            eq(schema.promoCodes.batchId, batch.id),
            isNull(schema.promoCodes.usedOrderId),
          ),
        )
        .orderBy(asc(schema.promoCodes.id));
      if (codeRows.length === 0) {
        throw new Error(
          "Ya no quedan códigos sin usar en este lote: no hay tarjetas por imprimir.",
        );
      }
      const validUntil = batch.endsAt
        ? translate(args.lang, "Válido hasta el {date}", {
            date: batch.endsAt.toLocaleDateString(localeFor(args.lang), {
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: PICKUP_TIMEZONE,
            }),
          })
        : "";
      const pdf = await ctx.executePrivileged(
        privileged.renderPromoCardsPdf,
        {
          cardText: batch.cardText,
          siteLine: translate(
            args.lang,
            "Pide en: el-mariachi-pedidos.onrender.com",
          ),
          validUntil,
          codes: codeRows.map((row) => row.code),
        },
      );
      let bytes: Uint8Array;
      try {
        const binary = atob(pdf.base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
      } catch {
        throw new Error(
          "No se pudo generar el PDF de las tarjetas. Inténtalo de nuevo.",
        );
      }
      if (bytes.length === 0) {
        throw new Error(
          "No se pudo generar el PDF de las tarjetas. Inténtalo de nuevo.",
        );
      }
      const slug =
        batch.name
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "lote";
      const fileName = "tarjetas-" + slug + "-" + batch.id + ".pdf";
      await ctx.blobs.put("tarjetas/" + fileName, bytes, {
        contentType: "application/pdf",
      });
      return { fileName, pdfBase64: pdf.base64 };
    },
  }),

  downloadPromoBatchCsv: defineAction({
    description:
      "Devuelve la lista completa de códigos de un lote de publicidad impresa como texto CSV (código, si ya se usó, en qué pedido y cuándo), para que el dueño la lleve a una imprenta o la revise en una hoja de cálculo. El nombre del archivo viaja en la respuesta.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ fileName: z.string(), csvText: z.string() }),
    async handler(
      ctx,
      args,
    ): Promise<{ fileName: string; csvText: string }> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const batches = await db
        .select()
        .from(schema.promoBatches)
        .where(eq(schema.promoBatches.id, args.id))
        .limit(1);
      const batch = batches[0];
      if (!batch) throw new Error("Ese lote ya no existe.");
      const codeRows = await db
        .select()
        .from(schema.promoCodes)
        .where(eq(schema.promoCodes.batchId, batch.id))
        .orderBy(asc(schema.promoCodes.id));
      const lines = ["codigo,estado,pedido,fecha_de_uso"];
      for (const row of codeRows) {
        lines.push(
          [
            row.code,
            row.usedOrderId != null ? "usado" : "sin usar",
            row.usedOrderId != null ? String(row.usedOrderId) : "",
            row.usedAt ? row.usedAt.toISOString() : "",
          ].join(","),
        );
      }
      const slug =
        batch.name
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "lote";
      return {
        fileName: "codigos-" + slug + "-" + batch.id + ".csv",
        csvText: lines.join("\n") + "\n",
      };
    },
  }),

  validateCoupon: defineAction({
    description:
      "Revisa un código de cupón que el cliente escribió en el carrito: devuelve la promoción si el cupón existe, está activo y vigente (y el subtotal alcanza su mínimo, cuando se manda el subtotal), con su descripción; si no aplica, devuelve la promoción en null y un mensaje en español que explica por qué. El descuento final siempre lo recalcula el servidor al crear el pedido.",
    request: z.object({
      code: z.string().trim().min(1).max(24),
      subtotal: z.number().int().min(0).max(10000000).default(0),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({
      promotion: publicPromotionSchema.nullable(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const code = args.code.toUpperCase().replace(/\s+/g, "");
      if (!code) {
        return {
          promotion: null,
          message: translate(args.lang, "Escribe el código del cupón."),
        };
      }
      const promo = await findPromotionByCode(ctx, code);
      if (!promo) {
        // Tampoco es genérico: puede ser un código impreso de un
        // solo uso. Si es válido, el carrito lo aplica como un
        // porcentaje sobre todo el pedido (la misma forma pública);
        // el servidor lo vuelve a validar al crear el pedido.
        const entry = await findUniquePromoCode(ctx, code);
        if (!entry) {
          return {
            promotion: null,
            message: translate(
              args.lang,
              "El cupón «{code}» no existe. Revisa el código e inténtalo de nuevo.",
              { code },
            ),
          };
        }
        const uniqueProblem = uniquePromoProblem(
          entry,
          args.subtotal > 0 ? args.subtotal : undefined,
          args.lang,
        );
        if (uniqueProblem) return { promotion: null, message: uniqueProblem };
        const promotion: z.infer<typeof publicPromotionSchema> = {
          code: entry.code.code,
          kind: PROMO_KIND_PERCENT,
          percent: entry.batch.percent,
          itemKey: null,
          itemName: null,
          itemKeys: [],
          itemNames: [],
          buyQty: 2,
          getQty: 1,
          minSubtotal: entry.batch.minSubtotal,
          description: describePromotion(
            {
              kind: PROMO_KIND_PERCENT,
              percent: entry.batch.percent,
              buyQty: 2,
              getQty: 1,
              minSubtotal: entry.batch.minSubtotal,
            },
            null,
            [],
            args.lang,
          ),
        };
        return {
          promotion,
          message: translate(args.lang, "Cupón aplicado: {description}.", {
            description: promotion.description,
          }),
        };
      }
      const problem = promotionProblem(
        promo,
        args.subtotal > 0 ? args.subtotal : undefined,
        args.lang,
      );
      if (problem) return { promotion: null, message: problem };
      const promotion = await toPublicPromotion(ctx, promo, args.lang);
      return {
        promotion,
        message: translate(args.lang, "Cupón aplicado: {description}.", {
          description: promotion.description,
        }),
      };
    },
  }),

  quoteDelivery: defineAction({
    description:
      "Cotiza la entrega a domicilio desde una sucursal: geocodifica la dirección del cliente, calcula los kilómetros por carretera y devuelve la distancia y el costo de envío básico a $1.49/km. Si el socio de entrega exprés está conectado y puede con la dirección, devuelve también su tarifa (sin impuestos y con impuestos incluidos) y su tiempo estimado: el cliente elige entre «Delivery básico» y «Exprés» antes de pagar. El cliente la llama automáticamente en cuanto completa su dirección y código postal, y el costo siempre se muestra en el carrito antes de enviar; al crear el pedido el servidor recalcula el costo del modo elegido.",
    request: z.object({
      branch: z.enum(BRANCHES),
      address: z.string().trim().min(8).max(160),
      postalCode: z.string().trim().min(6).max(10),
      // Teléfono del cliente, si ya lo escribió: el socio lo pide
      // para cotizar. Sin teléfono se cotiza con el del negocio.
      phone: z.string().trim().max(20).optional(),
    }),
    response: z.object({
      distanceKm: z.number(),
      feeCents: z.number(),
      // Entrega exprés disponible para esta dirección, o null si el
      // socio no está conectado, no responde o no tiene
      // repartidores: en ese caso solo existe el envío básico.
      express: z
        .object({
          feeCents: z.number(),
          feeWithTaxesCents: z.number(),
          etaMinutes: z.number().nullable(),
        })
        .nullable(),
    }),
    privileged: [privileged.deliveryQuote],
    async handler(ctx, args) {
      const quote = await quoteDeliveryFor(
        ctx,
        args.branch,
        args.address,
        args.postalCode,
      );
      const settings = await loadBranchSettings(ctx, args.branch);
      const express = await quoteExpressFor(
        args.branch,
        quote.address,
        toE164Phone(args.phone) ?? EXPRESS_FALLBACK_PHONE,
        toE164Phone(settings.whatsappPhone) ?? EXPRESS_FALLBACK_PHONE,
      );
      return {
        distanceKm: quote.km,
        feeCents: quote.fee,
        express: express
          ? {
              feeCents: express.fee,
              feeWithTaxesCents: express.feeWithTaxes,
              etaMinutes: express.etaMinutes,
            }
          : null,
      };
    },
  }),

  getCartSuggestions: defineAction({
    description:
      "Sugiere hasta 3 platillos para «Completa tu pedido» en el carrito de una sucursal, a partir de las claves de los platillos que el carrito ya trae: si hay comida pero no bebida, la bebida más pedida; si no hay postre, el postre más pedido; y los huecos que queden, con los más vendidos en general (conteo real de las líneas de los pedidos guardados; en empate, los favoritos de Marketing del dueño y luego el orden del menú). Nunca sugiere lo que ya va en el carrito, ni platillos ocultos o no disponibles en esa sucursal. Devuelve solo las claves: el cliente muestra foto, nombre y precio desde el menú que ya cargó. Ante cualquier problema (sucursal desconocida incluida) devuelve la lista vacía: las sugerencias nunca rompen el carrito.",
    request: z.object({
      branch: z.string().trim().min(1).max(160),
      items: z.array(z.string().min(1).max(80)).max(60).default([]),
    }),
    response: z.object({
      suggestions: z.array(z.object({ key: z.string() })),
    }),
    async handler(ctx, args) {
      try {
        if (!(BRANCHES as readonly string[]).includes(args.branch)) {
          return { suggestions: [] };
        }
        const keys = await cartSuggestionKeys(ctx, args.branch, args.items);
        return { suggestions: keys.map((key) => ({ key })) };
      } catch {
        return { suggestions: [] };
      }
    },
  }),

  suggestAddresses: defineAction({
    description:
      "Sugiere direcciones de entrega mientras el cliente escribe la suya (buscador predictivo de Google Places, con sesgo hacia Montréal): devuelve hasta 6 direcciones con su identificador de lugar, calle y ciudad, para que el cliente toque la suya. Si el buscador no responde, devuelve la lista vacía y el cliente escribe a mano.",
    request: z.object({
      query: z.string().trim().min(3).max(120),
    }),
    response: z.object({
      suggestions: z.array(
        z.object({
          placeId: z.string(),
          streetAddress: z.string(),
          city: z.string(),
          postalCode: z.string(),
          label: z.string(),
        }),
      ),
    }),
    privileged: [privileged.addressSuggest],
    async handler(ctx, args) {
      return await ctx.executePrivileged(privileged.addressSuggest, {
        query: args.query,
      });
    },
  }),

  resolveAddress: defineAction({
    description:
      "Resuelve los datos completos de la dirección que el cliente eligió en el buscador predictivo de Google Places: devuelve la dirección con número y calle, la ciudad, el código postal y las coordenadas del lugar, para llenar el formulario de entrega automáticamente y para que el cliente pueda fijar su ubicación y cambiarse a su sucursal más cercana. Si Google no responde, devuelve los campos vacíos y el cliente escribe el código postal a mano.",
    request: z.object({
      placeId: z.string().min(1).max(300),
    }),
    response: z.object({
      streetAddress: z.string(),
      city: z.string(),
      postalCode: z.string(),
      label: z.string(),
      lat: z.number().nullable(),
      lng: z.number().nullable(),
    }),
    privileged: [privileged.addressDetails],
    async handler(ctx, args) {
      return await ctx.executePrivileged(privileged.addressDetails, {
        placeId: args.placeId,
      });
    },
  }),

  createOrder: defineAction({
    description:
      "Crea un pedido para recoger en tienda con pago pendiente (paga al recoger): valida y cotiza cada línea en el servidor, calcula TPS/TVQ y la propina elegida (porcentaje del subtotal, sin impuestos) y valida la hora de recogida elegida (ASAP o una hora de hoy). La entrega a domicilio NO se crea por aquí: se paga solo con tarjeta en línea (startCardPayment) y un pedido de entrega se rechaza con un error que lo explica.",
    request: orderRequestSchema,
    response: createOrderResponse,
    privileged: [privileged.deliveryQuote, privileged.twilioSendSms],
    async handler(ctx, args): Promise<z.infer<typeof createOrderResponse>> {
      // Regla del dueño: la entrega a domicilio se paga solo con
      // tarjeta en línea; pagar al recibir no existe para entregas.
      if (args.fulfillment === FULFILLMENT_DELIVERY) {
        throw new Error(
          "La entrega a domicilio se paga solo con tarjeta en línea. Elige «Tarjeta en línea» para completar tu pedido.",
        );
      }
      const { phone, pickupTime, delivery, details } =
        await validateOrderRequest(ctx, args);
      // Idempotencia: un reintento con la misma clave devuelve el mismo pedido.
      const existingRow = await findOrderByKey(ctx, args.key);
      if (existingRow) return { order: toOrder(existingRow) };
      const menu = await loadMenuEntries(ctx, args.branch);
      const lines = priceOrderLines(args, menu);
      const coupon = await resolveOrderDiscount(ctx, args, lines, menu);
      // Sin cuenta resuelta, el pedido de invitado queda ligado al
      // renglón del perfil de ESTE dispositivo (como ya hacían los
      // caminos de tarjeta): si después se registra EN este
      // teléfono y el renglón se vuelve su cuenta, sus pedidos de
      // invitado aparecen en su historial en vez de quedar
      // huérfanos con customer_id vacío.
      const deviceCustomer =
        coupon.accountId == null && args.profileKey
          ? await ensureCustomerRow(ctx, args.profileKey)
          : null;
      // Crédito Mariachi: con cuenta y crédito elegido, la pareja
      // comprobar-crear va dentro del candado del cliente (la
      // reserva nace con el pedido). Si el crédito cubre TODO el
      // pedido, nace «pagado» sin tocar Stripe: pagó con su crédito.
      const finishCreate = async (creditUsed: number) => {
        const priced = priceOrderItems(
          args,
          menu,
          delivery?.fee ?? 0,
          coupon.discount,
          creditUsed,
          delivery?.mode === DELIVERY_MODE_EXPRESS,
        );
        const paidWithCredit =
          priced.totals.creditApplied > 0 && priced.totals.total === 0;
        const row = await insertOrder(ctx, args, phone, pickupTime, priced, delivery, details, {
          paymentStatus: paidWithCredit ? "pagado" : "pendiente",
          couponCode: coupon.couponCode,
          discountSource: coupon.discountSource,
          // Con cuenta, el pedido queda ligado a su historial (y
          // cuenta para su primer pedido); de invitado, al renglón
          // del perfil del dispositivo (ver deviceCustomer arriba).
          customerId: coupon.accountId ?? deviceCustomer?.id ?? null,
          creditUsed: priced.totals.creditApplied,
        });
        // Si el pedido trajo un código impreso de un solo uso, queda
        // reclamado desde su creación: este pedido ya está confirmado
        // (paga al recoger). Nunca detiene el pedido.
        await claimUniquePromoCode(ctx, row);
        // Aviso SMS automático «recibimos tu pedido» (si el dueño
        // conectó Twilio y encendió los avisos; nunca detiene el pedido).
        await notifyOrderSms(ctx, row, "recibido");
        return { order: toOrder(row) };
      };
      if (coupon.accountId && (args.creditToUse ?? 0) > 0) {
        const accountId = coupon.accountId;
        return await withCustomerCreditLock(accountId, async () => {
          const raced = await findOrderByKey(ctx, args.key);
          if (raced) return { order: toOrder(raced) };
          const pre = priceOrderItems(
            args,
            menu,
            delivery?.fee ?? 0,
            coupon.discount,
            0,
            delivery?.mode === DELIVERY_MODE_EXPRESS,
          );
          const creditUsed = await resolveOrderCreditCents(
            ctx,
            accountId,
            args.creditToUse,
            pre.totals,
            delivery?.mode === DELIVERY_MODE_EXPRESS,
          );
          return finishCreate(creditUsed);
        });
      }
      return finishCreate(0);
    },
  }),

  getStripeStatus: defineAction({
    description:
      "Dice si la cuenta de Stripe del restaurante está conectada y si opera en modo real o de prueba, para mostrar la opción de pago con tarjeta. También devuelve la dirección pública de la app (APP_URL): el cliente la usa como base de la URL de retorno del pago incrustado, para que el regreso del banco caiga siempre en la dirección oficial y no en el origen que el navegador traiga puesto.",
    request: z.object({}),
    response: z.object({
      connected: z.boolean(),
      livemode: z.boolean(),
      accountName: z.string(),
      // Clave publicable para el pago incrustado (Stripe.js);
      // vacía = la app usa la página de Stripe de siempre.
      publishableKey: z.string(),
      // Dirección pública de la app (APP_URL, sin barra final);
      // vacía solo si el servidor no la tiene configurada, y en ese
      // caso el cliente cae al origen del navegador, como antes.
      appUrl: z.string(),
    }),
    privileged: [privileged.stripeStatus],
    async handler(ctx) {
      const status = await ctx.executePrivileged(privileged.stripeStatus, {});
      return { ...status, appUrl: appUrlOrEmpty() };
    },
  }),

  getSmsSettings: defineAction({
    description:
      "Devuelve la conexión de SMS automáticos (Twilio) tal como la dejó el dueño en el portal: si los avisos están encendidos, si la conexión está completa, su Account SID, si ya hay un Auth Token guardado (el token en sí NUNCA sale del servidor), su número de Twilio y la dirección pública de la app (para las imágenes de los envíos masivos por MMS), qué avisos por momento están encendidos, y el registro reciente de SMS intentados (enviados, con error u omitidos, con su motivo). La primera vez crea la configuración apagada y sin credenciales.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      settings: smsSettingsViewSchema,
      log: z.array(smsLogEntrySchema),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const settings = await loadSmsSettings(ctx);
      const db = ctx.db<typeof schema>();
      const logRows = await db
        .select()
        .from(schema.smsLog)
        .orderBy(desc(schema.smsLog.id))
        .limit(30);
      return {
        settings: toSmsSettingsView(settings),
        log: await smsLogEntriesWithCodes(ctx, logRows),
      };
    },
  }),

  listSmsLog: defineAction({
    description:
      "El historial COMPLETO de SMS del Portal, del más reciente al más antiguo, con paginación por desplazamiento: cada intento de envío de la app (avisos de pedido, cambios, códigos, envíos masivos y pruebas) con su estado (enviado, error u omitido y su motivo). Existe porque getSmsSettings solo trae los últimos 30 y con varios SMS por pedido el historial visible cubría apenas unos pedidos: el dueño creía que se perdían SMS que sí se habían enviado.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      limit: z.number().int().positive().max(500).default(100),
      offset: z.number().int().min(0).default(0),
    }),
    response: z.object({
      entries: z.array(smsLogEntrySchema),
      total: z.number(),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const totalRows = await db
        .select({ count: count() })
        .from(schema.smsLog);
      const rows = await db
        .select()
        .from(schema.smsLog)
        .orderBy(desc(schema.smsLog.id))
        .limit(args.limit)
        .offset(args.offset);
      return {
        entries: await smsLogEntriesWithCodes(ctx, rows),
        total: totalRows[0]?.count ?? 0,
      };
    },
  }),

  updateSmsSettings: defineAction({
    description:
      "Guarda la conexión de SMS automáticos desde el portal: enciende o apaga los avisos, guarda el Account SID de Twilio del dueño, su número de Twilio que envía, la dirección pública de la app (la base con la que se arma la dirección de la imagen de los envíos masivos con foto por MMS) y qué avisos por momento quedan encendidos. El Auth Token solo se reemplaza cuando llega uno nuevo (vacío = se queda el guardado) o se borra con clearAuthToken; el token guardado nunca se devuelve. Encender los avisos exige la conexión completa.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      enabled: z.boolean(),
      accountSid: z.string().trim().max(60).default(""),
      // Vacío = dejar el Auth Token guardado tal como está.
      authToken: z.string().trim().max(80).default(""),
      clearAuthToken: z.boolean().default(false),
      fromNumber: z.string().trim().max(25).default(""),
      // Dirección pública de la app para los MMS con imagen
      // (ej. https://tudominio.com); vacía = sin dirección.
      publicUrl: z.string().trim().max(300).default(""),
      events: smsEventsSchema,
    }),
    response: z.object({ settings: smsSettingsViewSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const current = await loadSmsSettings(ctx);
      const accountSid = args.accountSid.trim();
      if (accountSid && !/^AC[0-9a-zA-Z]{32}$/.test(accountSid)) {
        throw new Error(
          "Revisa el Account SID: empieza con «AC» y tiene 34 caracteres. Cópialo tal cual de la consola de Twilio (Console Dashboard).",
        );
      }
      let fromNumber = "";
      if (args.fromNumber.trim()) {
        const normalized = smsFromE164(args.fromNumber);
        if (!normalized) {
          throw new Error(
            "Revisa el número de Twilio: es el número que compraste en Twilio, con código de país (ej. +1 514 555 1234).",
          );
        }
        fromNumber = normalized;
      }
      const authToken = args.clearAuthToken
        ? ""
        : args.authToken.trim()
          ? args.authToken.trim()
          : current.authToken;
      let publicUrl = "";
      if (args.publicUrl.trim()) {
        let parsed: URL;
        try {
          parsed = new URL(args.publicUrl.trim());
        } catch {
          throw new Error(
            "Revisa la dirección pública de la app: debe ser la dirección completa de tu página, como https://tudominio.com.",
          );
        }
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          throw new Error(
            "Revisa la dirección pública de la app: debe ser la dirección completa de tu página, como https://tudominio.com.",
          );
        }
        publicUrl = args.publicUrl.trim().replace(/\/+$/, "");
      }
      const next: SmsSettingsRow = {
        ...current,
        enabled: args.enabled ? 1 : 0,
        accountSid,
        authToken,
        fromNumber,
        publicUrl,
        onReceived: args.events.received ? 1 : 0,
        onPreparing: args.events.preparing ? 1 : 0,
        onReady: args.events.ready ? 1 : 0,
        onWay: args.events.onWay ? 1 : 0,
        onArrived: args.events.arrived ? 1 : 0,
        onDelivered: args.events.delivered ? 1 : 0,
      };
      if (args.enabled && !smsConfigured(next)) {
        throw new Error(
          "Para encender los avisos SMS falta la conexión completa: Account SID, Auth Token y tu número de Twilio. Guárdalos primero y luego enciende los avisos.",
        );
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.smsSettings)
        .set({
          enabled: next.enabled,
          accountSid: next.accountSid,
          authToken: next.authToken,
          fromNumber: next.fromNumber,
          publicUrl: next.publicUrl,
          onReceived: next.onReceived,
          onPreparing: next.onPreparing,
          onReady: next.onReady,
          onWay: next.onWay,
          onArrived: next.onArrived,
          onDelivered: next.onDelivered,
          updatedAt: new Date(),
        })
        .where(eq(schema.smsSettings.id, current.id));
      ctx.invalidateQueries();
      return { settings: toSmsSettingsView(next) };
    },
  }),

  getWhatsappConnectConfig: defineAction({
    description:
      "Devuelve lo que el botón «Conectar mi número de WhatsApp» del portal necesita para abrir el registro incrustado oficial de Meta (Embedded Signup en modo coexistencia): el identificador de la app de Meta (la guardada, la del entorno META_APP_ID o la app de la casa) y el identificador de la configuración de registro (la guardada o la del entorno WHATSAPP_EMBEDDED_CONFIG_ID; puede venir vacío hasta que el dueño la cree en su panel de Meta, y el portal lo muestra como «falta la configuración de Meta» en vez de un botón muerto). Solo el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      appId: z.string(),
      configId: z.string(),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await loadWhatsappSettings(ctx);
      return whatsappConnectConfig(row);
    },
  }),

  completeWhatsappEmbeddedSignup: defineAction({
    description:
      "Cierra el registro incrustado de WhatsApp que el dueño corrió en el portal: el código del registro BASTA — los identificadores (cuenta WABA y número) son opcionales, porque el flujo de Meta puede terminar sin anunciarlos en el evento de sesión (producción, 2026-12-02). Intercambia el código por el token de acceso AQUÍ en el servidor (con META_APP_SECRET, que solo vive en el entorno: nunca llega del cliente, nunca se guarda en la base, nunca se registra) y, si falta algún identificador, lo descubre con el token fresco: alcances granulares del token o cuentas del negocio, buscando la cuenta que tenga el número del restaurante (la cuenta de prueba de Meta se salta siempre). Guarda token e identificadores, pide de regalo el número visible del teléfono y suscribe la app a la cuenta (si la suscripción falla, la conexión igual queda guardada). Sin META_APP_SECRET, con el intercambio caído o sin descubrimiento posible, guarda lo que haya con estado «pendiente_token» y dice cuál paso faltó (secretMissing, exchangeFailed o discoveryFailed): no finge una conexión completa ni guarda otra cuenta. El token guardado nunca se devuelve. Solo el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      code: z.string().trim().min(1).max(2000),
      wabaId: z.string().trim().max(60).optional().default(""),
      phoneNumberId: z.string().trim().max(60).optional().default(""),
    }),
    response: z.object({
      status: whatsappStatusViewSchema,
      secretMissing: z.boolean(),
      exchangeFailed: z.boolean(),
      discoveryFailed: z.boolean(),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const current = await loadWhatsappSettings(ctx);
      const { appId } = whatsappConnectConfig(current);
      const appSecret = (process.env.META_APP_SECRET ?? "").trim();
      const db = ctx.db<typeof schema>();
      const providedWabaId = args.wabaId ?? "";
      const providedPhoneNumberId = args.phoneNumberId ?? "";

      // Guarda el estado «pendiente» con lo que se tenga y dice
      // qué paso faltó: nunca finge una conexión completa.
      const savePending = async (flags: {
        secretMissing: boolean;
        exchangeFailed: boolean;
        discoveryFailed: boolean;
        wabaId: string;
        phoneNumberId: string;
      }) => {
        await db
          .update(schema.whatsappSettings)
          .set({
            wabaId: flags.wabaId,
            phoneNumberId: flags.phoneNumberId,
            status: "pendiente_token",
            subscribedApps: 0,
            connectedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(schema.whatsappSettings.id, current.id));
        ctx.invalidateQueries();
        const saved = await loadWhatsappSettings(ctx);
        return {
          status: toWhatsappStatusView(saved),
          secretMissing: flags.secretMissing,
          exchangeFailed: flags.exchangeFailed,
          discoveryFailed: flags.discoveryFailed,
        };
      };

      // Sin el secreto de la app no hay intercambio posible: se
      // guardan los identificadores que hayan llegado y el estado
      // queda «pendiente_token», a la vista.
      if (!appSecret) {
        return savePending({
          secretMissing: true,
          exchangeFailed: false,
          discoveryFailed: false,
          wabaId: providedWabaId,
          phoneNumberId: providedPhoneNumberId,
        });
      }

      // Intercambio del código por el token, contra Meta. El código
      // y el secreto viajan solo en esta petición: no se registran.
      let accessToken = "";
      try {
        const res = await fetch(META_GRAPH_BASE + "/oauth/access_token", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: appId,
            client_secret: appSecret,
            code: args.code,
          }).toString(),
        });
        const json = (await res.json().catch(() => null)) as {
          access_token?: unknown;
        } | null;
        if (
          res.ok &&
          json &&
          typeof json.access_token === "string" &&
          json.access_token
        ) {
          accessToken = json.access_token;
        }
      } catch {
        // Sin red o Meta caído: queda como intercambio fallido.
      }
      if (!accessToken) {
        return savePending({
          secretMissing: false,
          exchangeFailed: true,
          discoveryFailed: false,
          wabaId: providedWabaId,
          phoneNumberId: providedPhoneNumberId,
        });
      }

      // Identificadores: los que anunció el registro si llegaron;
      // los que falten se descubren con el token fresco. El
      // descubrimiento solo acepta la cuenta con el número del
      // restaurante: si no aparece, no se guarda ninguna otra.
      let wabaId = providedWabaId;
      let phoneNumberId = providedPhoneNumberId;
      let displayPhone = current.displayPhone;
      if (!wabaId || !phoneNumberId) {
        const discovered = await discoverWhatsappAssets(
          appId,
          appSecret,
          accessToken,
        );
        if (!discovered) {
          return savePending({
            secretMissing: false,
            exchangeFailed: false,
            discoveryFailed: true,
            wabaId,
            phoneNumberId,
          });
        }
        wabaId = wabaId || discovered.wabaId;
        phoneNumberId = phoneNumberId || discovered.phoneNumberId;
        if (discovered.displayPhone) displayPhone = discovered.displayPhone;
      }

      // El número tal como lo muestra Meta (+1 514-979-5528), de
      // regalo: si esta lectura falla, la conexión igual se guarda.
      if (!displayPhone) {
        try {
          const res = await fetch(
            META_GRAPH_BASE +
              "/" +
              encodeURIComponent(phoneNumberId) +
              "?fields=display_phone_number",
            { headers: { authorization: "Bearer " + accessToken } },
          );
          const json = (await res.json().catch(() => null)) as {
            display_phone_number?: unknown;
          } | null;
          if (
            res.ok &&
            json &&
            typeof json.display_phone_number === "string" &&
            json.display_phone_number
          ) {
            displayPhone = json.display_phone_number;
          }
        } catch {
          // El número visible es opcional: la conexión manda.
        }
      }

      // Suscribir la app a la cuenta para recibir sus eventos. Si
      // falla, la conexión queda guardada igual y la suscripción
      // queda marcada como pendiente en la fila.
      let subscribed = false;
      try {
        const res = await fetch(
          META_GRAPH_BASE + "/" + encodeURIComponent(wabaId) + "/subscribed_apps",
          {
            method: "POST",
            headers: { authorization: "Bearer " + accessToken },
          },
        );
        const json = (await res.json().catch(() => null)) as {
          success?: unknown;
        } | null;
        subscribed = res.ok && !!json && json.success === true;
      } catch {
        subscribed = false;
      }

      await db
        .update(schema.whatsappSettings)
        .set({
          wabaId,
          phoneNumberId,
          displayPhone,
          accessToken,
          status: "conectado",
          subscribedApps: subscribed ? 1 : 0,
          connectedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.whatsappSettings.id, current.id));
      ctx.invalidateQueries();
      const saved = await loadWhatsappSettings(ctx);
      return {
        status: toWhatsappStatusView(saved),
        secretMissing: false,
        exchangeFailed: false,
        discoveryFailed: false,
      };
    },
  }),

  getWhatsappConnectionStatus: defineAction({
    description:
      "Devuelve el estado de la conexión de WhatsApp oficial: la cuenta (WABA) y el número conectados, el número visible, el estado (sin_conectar, pendiente_token o conectado), si la app quedó suscrita a la cuenta y cuándo se conectó. El token de acceso NUNCA se devuelve: vive solo en el servidor. Solo el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      status: whatsappStatusViewSchema,
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await loadWhatsappSettings(ctx);
      return { status: toWhatsappStatusView(row) };
    },
  }),

  getKitchenSound: defineAction({
    description:
      "Devuelve el sonido de aviso de comanda nueva tal como lo dejó el dueño en Cocina: cuál de los timbres de la app está elegido (fuerte, campana, alarma, melodia o timbre) o «propio» si suena el archivo que él subió, con la dirección de ese archivo y su nombre. Es un ajuste del servidor: todos los aparatos de cocina usan el mismo sonido. La primera vez crea el ajuste con el timbre de siempre («fuerte»). Solo personal de cocina o el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ sound: kitchenSoundViewSchema }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      const row = await loadKitchenSoundSettings(ctx);
      return { sound: await toKitchenSoundView(ctx, row) };
    },
  }),

  setKitchenSound: defineAction({
    description:
      "Elige el sonido de aviso de comanda nueva desde Cocina: uno de los timbres de la app (fuerte, campana, alarma, melodia, timbre) o «propio» para que suene el archivo que el dueño subió (exige que ya haya uno subido). El cambio vale al momento para todos los aparatos de cocina. Solo personal de cocina o el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      sound: z.enum([
        "fuerte",
        "campana",
        "alarma",
        "melodia",
        "timbre",
        "propio",
      ]),
    }),
    response: z.object({ sound: kitchenSoundViewSchema }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      const row = await loadKitchenSoundSettings(ctx);
      if (args.sound === "propio" && !row.customBlobKey) {
        throw new Error(
          "Primero sube tu sonido propio para poder elegirlo.",
        );
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.kitchenSoundSettings)
        .set({ sound: args.sound, updatedAt: new Date() })
        .where(eq(schema.kitchenSoundSettings.id, row.id));
      ctx.invalidateQueries();
      const updated = await loadKitchenSoundSettings(ctx);
      return { sound: await toKitchenSoundView(ctx, updated) };
    },
  }),

  uploadKitchenSound: defineAction({
    description:
      "Sube el sonido propio del dueño para el aviso de comanda nueva: recibe el audio en base64 (MP3, WAV, M4A u OGG, hasta 2 MB), comprueba en el servidor que el archivo es de verdad ese audio (tipo y firma del contenido) y lo guarda en el almacén de archivos del restaurante. Subirlo NO cambia el sonido que suena: queda como la opción «Sonido propio» para elegirla en Cocina. Solo personal de cocina o el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      audio: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
        fileName: z.string().max(120).default(""),
      }),
    }),
    response: z.object({ sound: kitchenSoundViewSchema }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      // Formato declarado → extensión y familia que debe cumplir la
      // firma del contenido (los primeros bytes del archivo): el
      // tipo que manda el navegador no basta, un archivo disfrazado
      // no pasa.
      const formats: Record<
        string,
        { extension: string; family: "mp3" | "wav" | "m4a" | "ogg" }
      > = {
        "audio/mpeg": { extension: "mp3", family: "mp3" },
        "audio/mp3": { extension: "mp3", family: "mp3" },
        "audio/wav": { extension: "wav", family: "wav" },
        "audio/x-wav": { extension: "wav", family: "wav" },
        "audio/wave": { extension: "wav", family: "wav" },
        "audio/vnd.wave": { extension: "wav", family: "wav" },
        "audio/mp4": { extension: "m4a", family: "m4a" },
        "audio/x-m4a": { extension: "m4a", family: "m4a" },
        "audio/m4a": { extension: "m4a", family: "m4a" },
        "audio/ogg": { extension: "ogg", family: "ogg" },
      };
      const format = formats[args.audio.mimeType];
      if (!format) {
        throw new Error(
          "Ese archivo no sirve: sube un audio MP3, WAV, M4A u OGG.",
        );
      }
      const base64 = args.audio.dataBase64.replace(
        /^data:[^;]+;base64,/,
        "",
      );
      let bytes: Uint8Array;
      try {
        const binary = atob(base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
      } catch {
        throw new Error("No se pudo leer ese archivo de audio. Elige otro.");
      }
      if (bytes.length === 0) {
        throw new Error("No se pudo leer ese archivo de audio. Elige otro.");
      }
      if (bytes.length > 2 * 1024 * 1024) {
        throw new Error(
          "El audio es demasiado grande: usa uno de menos de 2 MB.",
        );
      }
      const ascii = (from: number, to: number) =>
        String.fromCharCode(...bytes.slice(from, to));
      const signatureOk =
        format.family === "mp3"
          ? ascii(0, 3) === "ID3" ||
            (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)
          : format.family === "wav"
            ? ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE"
            : format.family === "m4a"
              ? ascii(4, 8) === "ftyp"
              : ascii(0, 4) === "OggS";
      if (!signatureOk) {
        throw new Error(
          "Ese archivo no sirve: sube un audio MP3, WAV, M4A u OGG.",
        );
      }
      const row = await loadKitchenSoundSettings(ctx);
      const blobKey =
        "kitchen-sound/custom-" +
        Date.now().toString(36) +
        "." +
        format.extension;
      await ctx.blobs.put(blobKey, bytes, {
        contentType: args.audio.mimeType,
      });
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.kitchenSoundSettings)
        .set({
          customBlobKey: blobKey,
          customMime: args.audio.mimeType,
          customName: args.audio.fileName.trim().slice(0, 120),
          updatedAt: new Date(),
        })
        .where(eq(schema.kitchenSoundSettings.id, row.id));
      ctx.invalidateQueries();
      const updated = await loadKitchenSoundSettings(ctx);
      return { sound: await toKitchenSoundView(ctx, updated) };
    },
  }),

  removeKitchenSound: defineAction({
    description:
      "Quita el sonido propio que el dueño subió para el aviso de comanda nueva: la opción «Sonido propio» desaparece de Cocina y, si era el sonido elegido, el aviso vuelve al timbre de siempre («fuerte»). Solo personal de cocina o el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ sound: kitchenSoundViewSchema }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      const row = await loadKitchenSoundSettings(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.kitchenSoundSettings)
        .set({
          customBlobKey: null,
          customMime: "",
          customName: "",
          sound: row.sound === "propio" ? "fuerte" : row.sound,
          updatedAt: new Date(),
        })
        .where(eq(schema.kitchenSoundSettings.id, row.id));
      ctx.invalidateQueries();
      const updated = await loadKitchenSoundSettings(ctx);
      return { sound: await toKitchenSoundView(ctx, updated) };
    },
  }),

  sendTestSms: defineAction({
    description:
      "Manda un SMS de prueba con la conexión de Twilio guardada al teléfono que el dueño escribe en el portal, para comprobar que su Account SID, su Auth Token y su número de Twilio funcionan antes de encender los avisos. El intento queda en el registro de SMS. Funciona aunque los avisos automáticos estén apagados: es una acción manual del dueño.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      phone: z.string().min(7).max(20),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ sent: z.boolean(), detail: z.string() }),
    privileged: [privileged.twilioSendSms],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const settings = await loadSmsSettings(ctx);
      if (!smsConfigured(settings)) {
        throw new Error(
          "Primero guarda la conexión completa (Account SID, Auth Token y número de Twilio) y luego manda la prueba.",
        );
      }
      const to = smsToE164(args.phone);
      if (!to) {
        throw new Error(
          "Ese teléfono no sirve para la prueba: escribe un número válido con su código de país (ej. +1 514 555 1234).",
        );
      }
      const attempt = await attemptSms(ctx, {
        settings,
        orderId: null,
        to,
        event: "prueba",
        body: testSmsBody(args.lang),
      });
      ctx.invalidateQueries();
      return {
        sent: attempt.sent,
        detail: attempt.sent
          ? translate(
              args.lang,
              "Twilio aceptó el mensaje (estado: {status}). Revisa ese teléfono: debe llegar en segundos.",
              { status: attempt.detail },
            )
          : translate(args.lang, "Twilio no mandó el mensaje: {detail}", {
              detail: attempt.detail,
            }),
      };
    },
  }),

  courierArrivedNotice: defineAction({
    description:
      "El repartidor asignado avisa al cliente, con un toque, que ya llegó a su domicilio con el pedido («ya llegué»): si el dueño conectó Twilio y encendió los avisos SMS, el servidor manda solo ese mensaje de texto al teléfono del cliente. Solo el repartidor asignado y solo mientras la entrega va en camino. Devuelve si el SMS salió y el detalle, para que el repartidor sepa si el aviso llegó o si debe llamar al cliente.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      courierId: z.number().int().positive(),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ sent: z.boolean(), detail: z.string() }),
    privileged: [privileged.twilioSendSms],
    async handler(ctx, args) {
      await requireCourierAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Ese pedido ya no existe.");
      if (row.courierId !== args.courierId) {
        throw new Error("Esta entrega no está asignada a ti.");
      }
      if (row.courierStatus !== COURIER_STATUS.PICKED_UP) {
        throw new Error(
          "El aviso de «ya llegué» se manda cuando vas en camino con el pedido.",
        );
      }
      const settings = await loadSmsSettings(ctx);
      if (settings.enabled !== 1) {
        return {
          sent: false,
          detail: translate(
            args.lang,
            "Los avisos SMS están apagados en el Portal. Llama al cliente o avísale por WhatsApp.",
          ),
        };
      }
      if (!smsEventEnabled(settings, "llego")) {
        return {
          sent: false,
          detail: translate(
            args.lang,
            "El aviso de «ya llegué» está apagado en el Portal. Llama al cliente o avísale por WhatsApp.",
          ),
        };
      }
      if (!smsConfigured(settings)) {
        return {
          sent: false,
          detail: translate(
            args.lang,
            "Falta conectar Twilio en el Portal: el aviso no salió. Llama al cliente.",
          ),
        };
      }
      const to = smsToE164(row.phone);
      if (!to) {
        return {
          sent: false,
          detail: translate(
            args.lang,
            "El teléfono del cliente no sirve para SMS. Llama al cliente.",
          ),
        };
      }
      const attempt = await attemptSms(ctx, {
        settings,
        orderId: row.id,
        to,
        event: "llego",
        body: smsBodyFor("llego", row),
      });
      ctx.invalidateQueries();
      return {
        sent: attempt.sent,
        detail: attempt.sent
          ? translate(
              args.lang,
              "Aviso enviado por SMS: el cliente sabe que ya llegaste.",
            )
          : translate(args.lang, "Twilio no mandó el aviso: {detail}", {
              detail: attempt.detail,
            }),
      };
    },
  }),

  startCardPayment: defineAction({
    description:
      "Crea el pedido (para recoger o de entrega a domicilio, con el envío cotizado a $1.49/km) y abre su pago con tarjeta en Stripe Checkout: el servidor cotiza las líneas, calcula TPS/TVQ y devuelve la URL de la página segura de pago de Stripe.",
    request: orderRequestSchema,
    response: z.object({
      order: orderSchema,
      checkoutUrl: z.string().nullable(),
      livemode: z.boolean(),
    }),
    privileged: [
      privileged.stripeCreateCheckout,
      privileged.deliveryQuote,
      privileged.stripeStatus,
      privileged.stripeUpsertCustomer,
      privileged.twilioSendSms,
    ],
    async handler(ctx, args) {
      const { phone, pickupTime, delivery, details } =
        await validateOrderRequest(ctx, args);
      // Idempotencia: si el pedido ya existe con su sesión de pago, se
      // devuelve la misma página de Stripe en vez de duplicar el cobro.
      // Un pedido que nació en el pago incrustado (en «procesando»,
      // sin página de Stripe y sin cancelar) SÍ sigue: abajo se le
      // crea su página, para que el cliente siempre tenga la salida
      // de pagar en Stripe si el formulario incrustado le falla.
      const existingRow = await findOrderByKey(ctx, args.key);
      if (existingRow) {
        const resumable =
          !existingRow.cancelledAt &&
          !existingRow.stripeCheckoutUrl &&
          (existingRow.paymentStatus === "procesando" ||
            (existingRow.paymentStatus === "pendiente" &&
              !!existingRow.stripePaymentIntentId));
        if (!resumable) {
          return {
            order: toOrder(existingRow),
            checkoutUrl: existingRow.stripeCheckoutUrl ?? null,
            livemode: existingRow.stripeLivemode === 1,
          };
        }
      }
      const menu = await loadMenuEntries(ctx, args.branch);
      const pricedLines = priceOrderLines(args, menu);
      const coupon = await resolveOrderDiscount(ctx, args, pricedLines, menu);
      // Crédito Mariachi: el tramo que cotiza, abre la página de
      // Stripe y crea el pedido vive en finishStart para poder
      // correrlo dentro del candado del cliente cuando trae crédito
      // elegido (la reserva nace con el pedido). En una retoma, el
      // crédito es el que el pedido ya trae apartado: no cambia.
      const finishStart = async (creditUsed: number) => {
      const priced = priceOrderItems(
        args,
        menu,
        delivery?.fee ?? 0,
        coupon.discount,
        creditUsed,
        delivery?.mode === DELIVERY_MODE_EXPRESS,
      );
      // La página de Stripe sale en el idioma del cliente: los
      // nombres de las líneas y el cupón se traducen con su idioma.
      const checkoutLines = priced.lines.map((line) => ({
        name: translateLabelText(args.lang, line.label).slice(0, 250),
        unitAmount: line.cents,
        quantity: line.count,
      }));
      if (priced.totals.deliveryFee > 0) {
        checkoutLines.push({
          name: translate(
            args.lang,
            args.deliveryMode === DELIVERY_MODE_EXPRESS
              ? "Entrega exprés"
              : "Entrega a domicilio",
          ),
          // En exprés la línea es el precio Exprés completo: la
          // tarifa más el traspaso de sus impuestos (así las líneas
          // de la página suman exactamente el total del pedido; en
          // básico el traspaso es 0 y la línea es la tarifa de
          // siempre, cuyos impuestos van en sus propios renglones).
          unitAmount:
            priced.totals.deliveryFee + priced.totals.deliveryTaxPassThrough,
          quantity: 1,
        });
      }
      if (priced.totals.tps > 0) {
        checkoutLines.push({
          name: translate(args.lang, "TPS (5%)"),
          unitAmount: priced.totals.tps,
          quantity: 1,
        });
      }
      if (priced.totals.tvq > 0) {
        checkoutLines.push({
          name: translate(args.lang, "TVQ (9.975%)"),
          unitAmount: priced.totals.tvq,
          quantity: 1,
        });
      }
      if (priced.totals.tip > 0) {
        checkoutLines.push({
          name: translate(args.lang, "Propina"),
          unitAmount: priced.totals.tip,
          quantity: 1,
        });
      }
      // Con perfil (billetera), el pago sale a nombre de su cliente
      // de Stripe: la página le ofrece sus tarjetas guardadas sin
      // volver a escribirlas y la tarjeta que use queda guardada.
      // Sin perfil, o si la billetera falla, el pago sigue como
      // invitado, igual que siempre.
      let walletCustomer: CustomerRow | null = null;
      if (args.profileKey) {
        try {
          const row = await ensureCustomerRow(ctx, args.profileKey);
          const withContact =
            row.name || row.phone
              ? row
              : { ...row, name: args.name, phone };
          walletCustomer = await ensureStripeCustomer(ctx, withContact);
        } catch {
          walletCustomer = null;
        }
      }
      // Retoma de un pedido del pago incrustado: la página que se
      // cree debe ser por el total que el pedido ya trae; si el
      // carrito cambió el total, no se crea ninguna página y el
      // cliente se queda con su pedido en proceso.
      if (existingRow && priced.totals.total !== existingRow.total) {
        return {
          order: toOrder(existingRow),
          checkoutUrl: null,
          livemode: existingRow.stripeLivemode === 1,
        };
      }
      if (!existingRow && priced.totals.total === 0) {
        // Total CERO: el pedido nace PAGADO sin página de Stripe
        // (nada que cobrar). Antes solo entraba el cero que venía
        // del Crédito Mariachi; un cupón del 100% sin crédito
        // mandaba al cliente a una sesión de Stripe por $0 que
        // Stripe rechaza y el pedido se caía (auditoría
        // 2026-12-04). Sale el mismo aviso de «recibido» y la
        // entrega exprés si aplica, como cuando un pago se
        // confirma.
        const row = await insertOrder(ctx, args, phone, pickupTime, priced, delivery, details, {
          paymentStatus: "pagado",
          customerId: coupon.accountId ?? walletCustomer?.id ?? null,
          couponCode: coupon.couponCode,
          discountSource: coupon.discountSource,
          creditUsed: priced.totals.creditApplied,
        });
        await notifyOrderSms(ctx, row, "recibido");
        await ensureExpressDelivery(ctx, row);
        await claimUniquePromoCode(ctx, row);
        let livemode = false;
        try {
          livemode = (
            await ctx.executePrivileged(privileged.stripeStatus, {})
          ).livemode;
        } catch {
          livemode = false;
        }
        return { order: toOrder(row), checkoutUrl: null, livemode };
      }
      const session = await ctx.executePrivileged(
        privileged.stripeCreateCheckout,
        {
          orderKey: args.key,
          customerId: walletCustomer?.stripeCustomerId ?? null,
          lines: checkoutLines,
          // El descuento del cupón viaja aparte: el handler crea un
          // cupón de Stripe por el monto exacto para que la página de
          // pago sume lo mismo que la app (si Stripe no lo acepta,
          // reparte el descuento entre las líneas). El Crédito
          // Mariachi usado viaja sumado a ese mismo descuento: la
          // página cobra el total ya con el crédito restado, y el
          // recibo de la app es el que separa las dos cosas.
          discountCents: priced.totals.discount + priced.totals.creditApplied,
          discountLabel:
            coupon.discountSource === DISCOUNT_SOURCE_WELCOME
              ? translate(
                  args.lang,
                  "Descuento de bienvenida · Primer pedido -30%",
                )
              : coupon.couponCode
                ? translate(args.lang, "Cupón {code}", {
                    code: coupon.couponCode,
                  })
                : translate(args.lang, "Descuento"),
          lang: args.lang,
          successUrl: appUrl() + "/?pago=completado",
          cancelUrl: appUrl() + "/?pago=cancelado",
        },
      );
      if (existingRow) {
        // La página queda pegada al pedido que ya existía (nació en
        // el pago incrustado): no se duplica el pedido. Si había
        // caído a «pendiente» por un intento rechazado, vuelve a
        // «procesando»: su pago otra vez va en línea.
        const db = ctx.db<typeof schema>();
        await db
          .update(schema.orders)
          .set({
            stripeSessionId: session.sessionId,
            stripeCheckoutUrl: session.url,
            stripeLivemode: session.livemode ? 1 : 0,
            paymentStatus: "procesando",
          })
          .where(eq(schema.orders.id, existingRow.id));
        ctx.invalidateQueries();
        const updated = await findOrderByKey(ctx, args.key);
        return {
          order: toOrder(updated ?? existingRow),
          checkoutUrl: session.url,
          livemode: session.livemode,
        };
      }
      const row = await insertOrder(ctx, args, phone, pickupTime, priced, delivery, details, {
        paymentStatus: "procesando",
        stripeSessionId: session.sessionId,
        stripeCheckoutUrl: session.url,
        stripeLivemode: session.livemode ? 1 : 0,
        customerId: coupon.accountId ?? walletCustomer?.id ?? null,
        couponCode: coupon.couponCode,
        discountSource: coupon.discountSource,
        creditUsed: priced.totals.creditApplied,
      });
      return { order: toOrder(row), checkoutUrl: session.url, livemode: session.livemode };
      };
      if (existingRow) {
        return finishStart(existingRow.creditUsed ?? 0);
      }
      if (coupon.accountId && (args.creditToUse ?? 0) > 0) {
        const accountId = coupon.accountId;
        return await withCustomerCreditLock(accountId, async () => {
          const raced = await findOrderByKey(ctx, args.key);
          if (raced) {
            return {
              order: toOrder(raced),
              checkoutUrl: raced.stripeCheckoutUrl ?? null,
              livemode: raced.stripeLivemode === 1,
            };
          }
          const pre = priceOrderItems(
            args,
            menu,
            delivery?.fee ?? 0,
            coupon.discount,
            0,
            delivery?.mode === DELIVERY_MODE_EXPRESS,
          );
          const creditUsed = await resolveOrderCreditCents(
            ctx,
            accountId,
            args.creditToUse,
            pre.totals,
            delivery?.mode === DELIVERY_MODE_EXPRESS,
          );
          return finishStart(creditUsed);
        });
      }
      return finishStart(0);
    },
  }),

  confirmCardPayment: defineAction({
    description:
      "Consulta en Stripe si el pago en línea de un pedido ya se completó y actualiza su estado: 'pagado' si el cargo pasó; si la sesión expiró, un pedido para recoger vuelve a 'pendiente' (paga al recoger), pero un pedido de entrega se queda en 'procesando' porque la entrega se paga solo con tarjeta y nunca pasa a pagar al recibir.",
    request: z.object({ key: z.string().min(8).max(80) }),
    response: z.object({ order: orderSchema.nullable() }),
    privileged: [privileged.stripeGetCheckout, privileged.twilioSendSms],
    async handler(ctx, args) {
      const row = await findOrderByKey(ctx, args.key);
      if (!row) return { order: null };
      // Un pedido cancelado por el cliente no se «revive» aunque su
      // pago se confirme un segundo después: queda cancelado y el
      // restaurante revisa el cargo a mano si lo hubo.
      if (row.cancelledAt) return { order: toOrder(row) };
      if (row.paymentStatus !== "procesando" || !row.stripeSessionId) {
        return { order: toOrder(row) };
      }
      let session: {
        status: string;
        paymentStatus: string;
        amountTotal?: number;
      };
      try {
        session = await ctx.executePrivileged(privileged.stripeGetCheckout, {
          sessionId: row.stripeSessionId,
        });
      } catch {
        // Stripe no respondió: se deja el estado como está y el
        // seguimiento lo vuelve a intentar en unos segundos.
        return { order: toOrder(row) };
      }
      const db = ctx.db<typeof schema>();
      if (
        session.paymentStatus === "paid" &&
        typeof session.amountTotal === "number" &&
        session.amountTotal > 0 &&
        session.amountTotal !== row.total
      ) {
        // El monto cobrado no es el total del pedido: NO se marca
        // pagado (el pago incrustado ya verificaba el monto exacto;
        // este camino no lo hacía — auditoría 2026-12-04). Queda
        // en «procesando» y registrado en voz alta para revisión.
        console.error(
          "[pagos] La sesión de Stripe del pedido #" +
            row.id +
            " cobró " +
            session.amountTotal +
            " centavos pero el total del pedido es " +
            row.total +
            ": NO se marca pagado; hay que revisarlo a mano.",
        );
        return { order: toOrder(row) };
      }
      if (session.paymentStatus === "paid") {
        await db
          .update(schema.orders)
          .set({ paymentStatus: "pagado" })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        const paidRow = { ...row, paymentStatus: "pagado" };
        // El pedido pagado con tarjeta recibe aquí su aviso SMS de
        // «recibido»: es cuando el pedido queda confirmado (los de
        // entrega solo existen pagados). Nunca detiene el flujo.
        await notifyOrderSms(ctx, paidRow, "recibido");
        // Si eligió entrega exprés, aquí se crea con el socio (con
        // el pago ya confirmado): un fallo no toca el pago.
        await ensureExpressDelivery(ctx, paidRow);
        // Con el pago confirmado, el código impreso de un solo uso
        // que traiga el pedido queda reclamado. Nunca detiene el flujo.
        await claimUniquePromoCode(ctx, paidRow);
        return { order: toOrder(paidRow) };
      }
      if (session.status === "expired") {
        // Solo la recogida puede caer a «paga al recoger»: la entrega a
        // domicilio se paga solo con tarjeta, así que su pedido se
        // queda en «procesando» y nunca pasa a pagar al recibir.
        if (row.fulfillment === FULFILLMENT_DELIVERY) {
          return { order: toOrder(row) };
        }
        await db
          .update(schema.orders)
          .set({ paymentStatus: "pendiente" })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        return { order: toOrder({ ...row, paymentStatus: "pendiente" }) };
      }
      return { order: toOrder(row) };
    },
  }),

  startEmbeddedCardPayment: defineAction({
    description:
      "Crea el pedido (para recoger o de entrega a domicilio, con el envío cotizado igual que siempre) y su PaymentIntent de Stripe para pagarlo SIN salir de la app, en el formulario incrustado (Payment Element): el servidor cotiza las líneas, calcula TPS/TVQ y el descuento que aplique (incluido el 30% de bienvenida) y devuelve el secreto del intento para que el cliente confirme el pago en el formulario. Si el pedido ya existía en proceso, devuelve el mismo intento mientras siga vivo y por el mismo total; si el intento murió o el total cambió, crea uno nuevo y actualiza el pedido en proceso.",
    request: orderRequestSchema.extend({
      // Permiso del cliente con billetera para guardar la tarjeta
      // que use en este pago: viaja al intento como
      // setup_future_usage. Sin perfil o sin permiso, no se guarda.
      saveCard: z.boolean().default(false),
    }),
    response: z.object({
      order: orderSchema,
      // Secreto del PaymentIntent para montar el formulario;
      // null cuando el pedido ya quedó pagado o cuando el camino
      // que queda es la página de Stripe (checkoutUrl).
      clientSecret: z.string().nullable(),
      checkoutUrl: z.string().nullable(),
      livemode: z.boolean(),
    }),
    privileged: [
      privileged.stripeCreatePaymentIntent,
      privileged.stripeGetPaymentIntent,
      privileged.deliveryQuote,
      privileged.stripeStatus,
      privileged.stripeUpsertCustomer,
      privileged.twilioSendSms,
    ],
    async handler(ctx, args) {
      const { phone, pickupTime, delivery, details } =
        await validateOrderRequest(ctx, args);
      const description = translate(args.lang, "Pedido El Mariachi #{key}", {
        key: args.key.slice(0, 8),
      });
      // Con perfil (billetera), el intento sale a nombre de su
      // cliente de Stripe: hace falta para poder guardar la tarjeta
      // si el cliente lo permite. Sin perfil, o si la billetera
      // falla, el pago sigue como invitado, igual que en Checkout.
      const resolveWalletCustomer =
        async (): Promise<CustomerRow | null> => {
          if (!args.profileKey) return null;
          try {
            const row = await ensureCustomerRow(ctx, args.profileKey);
            const withContact =
              row.name || row.phone
                ? row
                : { ...row, name: args.name, phone };
            return await ensureStripeCustomer(ctx, withContact);
          } catch {
            return null;
          }
        };
      let existingRow = await findOrderByKey(ctx, args.key);
      if (existingRow) {
        // El pedido ya pagó o ya se canceló: no se crea otro cobro.
        // Sí se retoma si sigue en proceso de pago en línea, o si su
        // intento fue rechazado y el de recogida cayó a «pendiente»
        // (trae su intento y ninguna página): el cliente reintenta
        // aquí mismo sin duplicar el pedido.
        const resumable =
          !existingRow.cancelledAt &&
          !existingRow.stripeCheckoutUrl &&
          (existingRow.paymentStatus === "procesando" ||
            (existingRow.paymentStatus === "pendiente" &&
              !!existingRow.stripePaymentIntentId));
        if (!resumable) {
          return {
            order: toOrder(existingRow),
            clientSecret: null,
            checkoutUrl: existingRow.stripeCheckoutUrl ?? null,
            livemode: existingRow.stripeLivemode === 1,
          };
        }
        if (existingRow.paymentStatus !== "procesando") {
          const dbResume = ctx.db<typeof schema>();
          await dbResume
            .update(schema.orders)
            .set({ paymentStatus: "procesando" })
            .where(eq(schema.orders.id, existingRow.id));
          ctx.invalidateQueries();
          existingRow = { ...existingRow, paymentStatus: "procesando" };
        }
        const menu = await loadMenuEntries(ctx, args.branch);
        const pricedLines = priceOrderLines(args, menu);
        const coupon = await resolveOrderDiscount(
          ctx,
          args,
          pricedLines,
          menu,
        );
        const priced = priceOrderItems(
          args,
          menu,
          delivery?.fee ?? 0,
          coupon.discount,
          existingRow.creditUsed ?? 0,
          delivery?.mode === DELIVERY_MODE_EXPRESS,
        );
        if (existingRow.stripePaymentIntentId) {
          let intent: {
            status: string;
            amount: number;
            clientSecret: string | null;
          } | null = null;
          try {
            intent = await ctx.executePrivileged(
              privileged.stripeGetPaymentIntent,
              { paymentIntentId: existingRow.stripePaymentIntentId },
            );
          } catch {
            intent = null;
          }
          if (intent?.status === "succeeded") {
            // El cargo ya pasó y la app no alcanzó a enterarse: no
            // se crea otro intento; confirmEmbeddedCardPayment (o
            // el webhook) marca el pedido pagado.
            return {
              order: toOrder(existingRow),
              clientSecret: null,
              checkoutUrl: null,
              livemode: existingRow.stripeLivemode === 1,
            };
          }
          const reusable =
            intent != null &&
            intent.clientSecret != null &&
            intent.amount === existingRow.total &&
            priced.totals.total === existingRow.total &&
            (intent.status === "requires_payment_method" ||
              intent.status === "requires_confirmation" ||
              intent.status === "requires_action" ||
              intent.status === "processing");
          if (reusable && intent) {
            return {
              order: toOrder(existingRow),
              clientSecret: intent.clientSecret,
              checkoutUrl: null,
              livemode: existingRow.stripeLivemode === 1,
            };
          }
        }
        // El intento anterior ya no sirve (cancelado en Stripe o el
        // carrito cambió el total): se crea uno nuevo por el total
        // actual y el pedido en proceso se actualiza con él y con
        // las líneas recalculadas. El pedido aún no se paga, así
        // que ningún código impreso se ha reclamado todavía.
        const walletCustomer = await resolveWalletCustomer();
        const created = await ctx.executePrivileged(
          privileged.stripeCreatePaymentIntent,
          {
            amountCents: priced.totals.total,
            orderKey: args.key,
            customerId: walletCustomer?.stripeCustomerId ?? null,
            saveCard: args.saveCard,
            description,
          },
        );
        const db = ctx.db<typeof schema>();
        await db
          .update(schema.orders)
          .set({
            linesJson: JSON.stringify(priced.lines),
            subtotal: priced.totals.subtotal,
            discount: priced.totals.discount,
            couponCode: coupon.couponCode,
            discountSource: coupon.discountSource,
            tps: priced.totals.tps,
            tvq: priced.totals.tvq,
            tip: priced.totals.tip,
            total: priced.totals.total,
            stripePaymentIntentId: created.paymentIntentId,
            stripeLivemode: created.livemode ? 1 : 0,
          })
          .where(eq(schema.orders.id, existingRow.id));
        ctx.invalidateQueries();
        const updated = await findOrderByKey(ctx, args.key);
        return {
          order: toOrder(updated ?? existingRow),
          clientSecret: created.clientSecret,
          checkoutUrl: null,
          livemode: created.livemode,
        };
      }
      const menu = await loadMenuEntries(ctx, args.branch);
      const pricedLines = priceOrderLines(args, menu);
      const coupon = await resolveOrderDiscount(ctx, args, pricedLines, menu);
      const walletCustomer = await resolveWalletCustomer();
      // Crédito Mariachi: el tramo que cotiza, crea el intento y
      // crea el pedido vive en finishEmbedded para correrlo dentro
      // del candado del cliente cuando trae crédito elegido (la
      // reserva nace con el pedido). Si el crédito cubre TODO, el
      // pedido nace «pagado» sin crear intento: no hay cobro de $0.
      const finishEmbedded = async (creditUsed: number) => {
        const priced = priceOrderItems(
          args,
          menu,
          delivery?.fee ?? 0,
          coupon.discount,
          creditUsed,
          delivery?.mode === DELIVERY_MODE_EXPRESS,
        );
        if (priced.totals.total === 0 && priced.totals.creditApplied > 0) {
          const row = await insertOrder(ctx, args, phone, pickupTime, priced, delivery, details, {
            paymentStatus: "pagado",
            customerId: coupon.accountId ?? walletCustomer?.id ?? null,
            couponCode: coupon.couponCode,
            discountSource: coupon.discountSource,
            creditUsed: priced.totals.creditApplied,
          });
          await notifyOrderSms(ctx, row, "recibido");
          await ensureExpressDelivery(ctx, row);
          await claimUniquePromoCode(ctx, row);
          let livemode = false;
          try {
            livemode = (
              await ctx.executePrivileged(privileged.stripeStatus, {})
            ).livemode;
          } catch {
            livemode = false;
          }
          return {
            order: toOrder(row),
            clientSecret: null,
            checkoutUrl: null,
            livemode,
          };
        }
        const created = await ctx.executePrivileged(
          privileged.stripeCreatePaymentIntent,
          {
            amountCents: priced.totals.total,
            orderKey: args.key,
            customerId: walletCustomer?.stripeCustomerId ?? null,
            saveCard: args.saveCard,
            description,
          },
        );
        const row = await insertOrder(ctx, args, phone, pickupTime, priced, delivery, details, {
          paymentStatus: "procesando",
          stripePaymentIntentId: created.paymentIntentId,
          stripeLivemode: created.livemode ? 1 : 0,
          customerId: walletCustomer?.id ?? coupon.accountId,
          couponCode: coupon.couponCode,
          discountSource: coupon.discountSource,
          creditUsed: priced.totals.creditApplied,
        });
        return {
          order: toOrder(row),
          clientSecret: created.clientSecret,
          checkoutUrl: null,
          livemode: created.livemode,
        };
      };
      if (coupon.accountId && (args.creditToUse ?? 0) > 0) {
        const accountId = coupon.accountId;
        return await withCustomerCreditLock(accountId, async () => {
          const raced = await findOrderByKey(ctx, args.key);
          if (raced) {
            return {
              order: toOrder(raced),
              clientSecret: null,
              checkoutUrl: raced.stripeCheckoutUrl ?? null,
              livemode: raced.stripeLivemode === 1,
            };
          }
          const pre = priceOrderItems(
            args,
            menu,
            delivery?.fee ?? 0,
            coupon.discount,
            0,
            delivery?.mode === DELIVERY_MODE_EXPRESS,
          );
          const creditUsed = await resolveOrderCreditCents(
            ctx,
            accountId,
            args.creditToUse,
            pre.totals,
            delivery?.mode === DELIVERY_MODE_EXPRESS,
          );
          return finishEmbedded(creditUsed);
        });
      }
      return finishEmbedded(0);
    },
  }),

  confirmEmbeddedCardPayment: defineAction({
    description:
      "Confirma en Stripe el pago incrustado de un pedido: consulta su PaymentIntent y solo lo marca 'pagado' si el cargo pasó Y el monto recibido es exactamente el total del pedido; al pagarse salen el aviso SMS de recibido, la entrega exprés si aplica y el reclamo del código impreso, una sola vez (el webhook de Stripe es el segundo camino y no duplica nada). Si el banco rechazó el intento, un pedido para recoger vuelve a 'pendiente' (paga al recoger) y uno de entrega se queda en 'procesando', porque la entrega se paga solo con tarjeta.",
    request: z.object({ key: z.string().min(8).max(80) }),
    response: z.object({ order: orderSchema.nullable() }),
    privileged: [privileged.stripeGetPaymentIntent, privileged.twilioSendSms],
    async handler(ctx, args) {
      const row = await findOrderByKey(ctx, args.key);
      if (!row) return { order: null };
      // Un pedido cancelado no se «revive» aunque el cargo se
      // confirme un segundo después.
      if (row.cancelledAt) return { order: toOrder(row) };
      if (
        row.paymentStatus !== "procesando" ||
        !row.stripePaymentIntentId
      ) {
        return { order: toOrder(row) };
      }
      let intent: { status: string; amountReceived: number };
      try {
        intent = await ctx.executePrivileged(
          privileged.stripeGetPaymentIntent,
          { paymentIntentId: row.stripePaymentIntentId },
        );
      } catch {
        // Stripe no respondió: el estado queda como está y el
        // seguimiento lo vuelve a intentar en unos segundos.
        return { order: toOrder(row) };
      }
      const db = ctx.db<typeof schema>();
      if (intent.status === "succeeded") {
        // El monto cobrado debe ser el total del pedido: si Stripe
        // dice otra cosa, el pedido NO se marca pagado y el caso
        // queda anotado para revisión manual.
        if (intent.amountReceived !== row.total) {
          console.error(
            "[pago-incrustado] El intento " +
              row.stripePaymentIntentId +
              " del pedido #" +
              row.id +
              " figura cobrado por " +
              intent.amountReceived +
              " centavos, pero el total del pedido es " +
              row.total +
              ": NO se marca pagado; hay que revisarlo a mano.",
          );
          return { order: toOrder(row) };
        }
        await db
          .update(schema.orders)
          .set({ paymentStatus: "pagado" })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        const paidRow = { ...row, paymentStatus: "pagado" };
        await notifyOrderSms(ctx, paidRow, "recibido");
        // Si eligió entrega exprés, aquí se crea con el socio (con
        // el pago ya confirmado): un fallo no toca el pago.
        await ensureExpressDelivery(ctx, paidRow);
        // Con el pago confirmado, el código impreso de un solo uso
        // que traiga el pedido queda reclamado. Nunca detiene el flujo.
        await claimUniquePromoCode(ctx, paidRow);
        return { order: toOrder(paidRow) };
      }
      if (
        intent.status === "requires_payment_method" ||
        intent.status === "canceled"
      ) {
        if (row.fulfillment === FULFILLMENT_DELIVERY) {
          return { order: toOrder(row) };
        }
        await db
          .update(schema.orders)
          .set({ paymentStatus: "pendiente" })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        return { order: toOrder({ ...row, paymentStatus: "pendiente" }) };
      }
      return { order: toOrder(row) };
    },
  }),

  getWallet: defineAction({
    description:
      "Devuelve el perfil y la billetera del cliente de ESTE dispositivo (por su clave de perfil): sus datos de contacto guardados (nombre, teléfono y correo, para llenar sus pedidos solos), si la cuenta de Stripe del restaurante está conectada y en qué modo, y sus tarjetas guardadas (marca, últimos 4 dígitos y vencimiento; el número completo vive solo en Stripe), sincronizadas con Stripe en cada lectura.",
    request: z.object({ profileKey: z.string().min(8).max(80) }),
    response: walletViewSchema,
    privileged: [
      privileged.stripeStatus,
      privileged.stripeListPaymentMethods,
    ],
    async handler(ctx, args): Promise<WalletView> {
      return loadWalletView(ctx, args.profileKey);
    },
  }),

  saveCustomerProfile: defineAction({
    description:
      "Guarda los datos del perfil del cliente de este dispositivo (nombre, teléfono y correo opcional) para que sus pedidos se llenen solos, y los refleja en su cliente de Stripe si ya tiene uno. Devuelve la billetera actualizada.",
    request: z.object({
      profileKey: z.string().min(8).max(80),
      name: z.string().trim().min(1).max(80),
      phone: z.string().trim().min(7).max(20),
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido.")
        .optional()
        .or(z.literal("")),
    }),
    response: walletViewSchema,
    privileged: [
      privileged.stripeStatus,
      privileged.stripeUpsertCustomer,
      privileged.stripeListPaymentMethods,
    ],
    async handler(ctx, args): Promise<WalletView> {
      const phone = normalizeCustomerPhone(args.phone);
      if (!phone) {
        throw new Error("Escribe un teléfono válido con su código de país.");
      }
      const row = await ensureCustomerRow(ctx, args.profileKey);
      const db = ctx.db<typeof schema>();
      const email = args.email?.trim() ? args.email.trim() : null;
      await db
        .update(schema.customers)
        .set({
          name: args.name,
          phone,
          email,
          updatedAt: new Date(),
        })
        .where(eq(schema.customers.id, row.id));
      ctx.invalidateQueries();
      // Si ya tiene cliente de Stripe, sus datos se actualizan ahí
      // también; si la billetera aún no existe, no se crea solo por
      // guardar el perfil.
      if (row.stripeCustomerId) {
        try {
          await ctx.executePrivileged(privileged.stripeUpsertCustomer, {
            customerId: row.stripeCustomerId,
            name: args.name,
            phone,
            email,
          });
        } catch {
          // El perfil local ya quedó guardado; Stripe se reintenta
          // la próxima vez que se use la billetera.
        }
      }
      return loadWalletView(ctx, args.profileKey);
    },
  }),

  addWalletCard: defineAction({
    description:
      "Abre la página segura de Stripe para que el cliente guarde una tarjeta en su billetera sin comprar nada (Checkout en modo setup, a nombre de su cliente de Stripe, que se crea si hace falta). Devuelve la URL de esa página y si la cuenta está en modo real o de prueba; la tarjeta queda guardada al terminar y aparece en su billetera al volver.",
    request: z.object({
      profileKey: z.string().min(8).max(80),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ url: z.string(), livemode: z.boolean() }),
    privileged: [
      privileged.stripeStatus,
      privileged.stripeUpsertCustomer,
      privileged.stripeCreateSetupCheckout,
    ],
    async handler(ctx, args) {
      const row = await ensureCustomerRow(ctx, args.profileKey);
      const customer = await ensureStripeCustomer(ctx, row);
      if (!customer.stripeCustomerId) {
        throw new Error("No se pudo preparar tu billetera en Stripe.");
      }
      const session = await ctx.executePrivileged(
        privileged.stripeCreateSetupCheckout,
        {
          customerId: customer.stripeCustomerId,
          lang: args.lang,
          successUrl: appUrl() + "/?billetera=guardada",
          cancelUrl: appUrl() + "/?billetera=cancelada",
        },
      );
      return { url: session.url, livemode: session.livemode };
    },
  }),

  startWalletCardSetup: defineAction({
    description:
      "Prepara el guardado INCRUSTADO de una tarjeta para la cuenta con sesión vigente (el paso «Pago» del registro completo y cualquier guardado sin salir de la app): crea su cliente de Stripe si hace falta y abre un SetupIntent; el cliente devuelve el secreto con el que el Payment Element confirma el guardado con Stripe.js, sin que la tarjeta pase por la app. La tarjeta vieja de la billetera por página (addWalletCard) sigue existiendo; este es el camino sin salir.",
    request: z.object({
      token: z.string().min(1).max(200),
    }),
    response: z.object({
      setupIntentId: z.string(),
      clientSecret: z.string(),
      livemode: z.boolean(),
    }),
    privileged: [
      privileged.stripeStatus,
      privileged.stripeUpsertCustomer,
      privileged.stripeCreateSetupIntent,
    ],
    async handler(ctx, args) {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) {
        throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
      }
      const customer = await ensureStripeCustomer(ctx, account);
      if (!customer.stripeCustomerId) {
        throw new Error("No se pudo preparar tu billetera en Stripe.");
      }
      const intent = await ctx.executePrivileged(
        privileged.stripeCreateSetupIntent,
        { customerId: customer.stripeCustomerId },
      );
      return {
        setupIntentId: intent.setupIntentId,
        clientSecret: intent.clientSecret,
        livemode: intent.livemode,
      };
    },
  }),

  confirmWalletCardSetup: defineAction({
    description:
      "Confirma en el servidor que el guardado incrustado de la tarjeta SÍ quedó hecho en Stripe: lee el SetupIntent, exige que haya terminado («succeeded») y que sea del cliente de Stripe de ESTA cuenta, y sincroniza la billetera (la lista de Stripe manda) para devolverla ya con la tarjeta nueva. Si el intento no terminó o es de otro cliente, falla sin tocar nada.",
    request: z.object({
      token: z.string().min(1).max(200),
      setupIntentId: z.string().min(1).max(120),
    }),
    response: walletViewSchema,
    privileged: [
      privileged.stripeStatus,
      privileged.stripeGetSetupIntent,
      privileged.stripeListPaymentMethods,
    ],
    async handler(ctx, args): Promise<WalletView> {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) {
        throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
      }
      if (!account.stripeCustomerId) {
        throw new Error(
          "El guardado de tu tarjeta aún no se completa. Inténtalo de nuevo.",
        );
      }
      const intent = await ctx.executePrivileged(
        privileged.stripeGetSetupIntent,
        { setupIntentId: args.setupIntentId },
      );
      if (
        intent.customerId &&
        intent.customerId !== account.stripeCustomerId
      ) {
        throw new Error(
          "El guardado de tu tarjeta aún no se completa. Inténtalo de nuevo.",
        );
      }
      if (intent.status !== "succeeded") {
        throw new Error(
          "El guardado de tu tarjeta aún no se completa. Inténtalo de nuevo.",
        );
      }
      // La sincronización con Stripe es la prueba: la tarjeta solo
      // aparece en la billetera si de verdad quedó adjunta.
      await syncWalletCards(ctx, account);
      ctx.invalidateQueries();
      return loadWalletView(ctx, account.profileKey);
    },
  }),

  removeWalletCard: defineAction({
    description:
      "Quita una tarjeta de la billetera del cliente: la despega de su cliente en Stripe (deja de existir para cobros) y la borra de la copia local. Si era la predeterminada, la siguiente tarjeta queda como predeterminada. Devuelve la billetera actualizada.",
    request: z.object({
      profileKey: z.string().min(8).max(80),
      paymentMethodId: z.string().min(1).max(120),
    }),
    response: walletViewSchema,
    privileged: [
      privileged.stripeStatus,
      privileged.stripeDetachPaymentMethod,
      privileged.stripeListPaymentMethods,
    ],
    async handler(ctx, args): Promise<WalletView> {
      const customer = await findCustomerByKey(ctx, args.profileKey);
      if (!customer) {
        throw new Error("Este dispositivo todavía no tiene billetera.");
      }
      const db = ctx.db<typeof schema>();
      const owned = await db
        .select()
        .from(schema.walletCards)
        .where(
          and(
            eq(schema.walletCards.customerId, customer.id),
            eq(
              schema.walletCards.stripePaymentMethodId,
              args.paymentMethodId,
            ),
          ),
        )
        .limit(1);
      if (!owned[0]) {
        throw new Error("Esa tarjeta no está en tu billetera.");
      }
      // Primero en Stripe: si el despegue falla, la tarjeta sigue en
      // la billetera y el cliente lo puede reintentar.
      await ctx.executePrivileged(privileged.stripeDetachPaymentMethod, {
        paymentMethodId: args.paymentMethodId,
      });
      await db
        .delete(schema.walletCards)
        .where(eq(schema.walletCards.id, owned[0].id));
      ctx.invalidateQueries();
      return loadWalletView(ctx, args.profileKey);
    },
  }),

  setDefaultWalletCard: defineAction({
    description:
      "Marca una tarjeta de la billetera como la predeterminada del cliente: queda como su tarjeta por defecto en la app y en su cliente de Stripe. Devuelve la billetera actualizada.",
    request: z.object({
      profileKey: z.string().min(8).max(80),
      paymentMethodId: z.string().min(1).max(120),
    }),
    response: walletViewSchema,
    privileged: [
      privileged.stripeStatus,
      privileged.stripeSetDefaultPaymentMethod,
      privileged.stripeListPaymentMethods,
    ],
    async handler(ctx, args): Promise<WalletView> {
      const customer = await findCustomerByKey(ctx, args.profileKey);
      if (!customer?.stripeCustomerId) {
        throw new Error("Este dispositivo todavía no tiene billetera.");
      }
      const db = ctx.db<typeof schema>();
      const owned = await db
        .select()
        .from(schema.walletCards)
        .where(
          and(
            eq(schema.walletCards.customerId, customer.id),
            eq(
              schema.walletCards.stripePaymentMethodId,
              args.paymentMethodId,
            ),
          ),
        )
        .limit(1);
      if (!owned[0]) {
        throw new Error("Esa tarjeta no está en tu billetera.");
      }
      await ctx.executePrivileged(
        privileged.stripeSetDefaultPaymentMethod,
        {
          customerId: customer.stripeCustomerId,
          paymentMethodId: args.paymentMethodId,
        },
      );
      await db
        .update(schema.walletCards)
        .set({ isDefault: 0 })
        .where(eq(schema.walletCards.customerId, customer.id));
      await db
        .update(schema.walletCards)
        .set({ isDefault: 1 })
        .where(eq(schema.walletCards.id, owned[0].id));
      ctx.invalidateQueries();
      return loadWalletView(ctx, args.profileKey);
    },
  }),

  payWithSavedCard: defineAction({
    description:
      "Crea el pedido (recogida o entrega, con el envío cotizado igual que siempre) y lo cobra al momento con una tarjeta guardada de la billetera del cliente, sin salir de la app: si el cobro pasa, el pedido entra ya pagado; si el banco pide verificación 3-D Secure, devuelve la URL del banco para que el cliente la complete y el seguimiento confirma el pago; si la tarjeta es rechazada, no se crea ningún pedido.",
    request: orderRequestSchema.extend({
      profileKey: z.string().min(8).max(80),
      paymentMethodId: z.string().min(1).max(120),
    }),
    response: z.object({
      order: orderSchema,
      outcome: z.enum(["paid", "requires_action"]),
      redirectUrl: z.string().nullable(),
      livemode: z.boolean(),
    }),
    privileged: [
      privileged.deliveryQuote,
      privileged.stripeStatus,
      privileged.stripeUpsertCustomer,
      privileged.stripePayWithSavedCard,
      privileged.twilioSendSms,
    ],
    async handler(ctx, args) {
      const { phone, pickupTime, delivery, details } =
        await validateOrderRequest(ctx, args);
      // Idempotencia: si el pedido ya existe, se devuelve su estado
      // de pago en vez de cobrar dos veces.
      const existingRow = await findOrderByKey(ctx, args.key);
      if (existingRow) {
        return {
          order: toOrder(existingRow),
          outcome:
            existingRow.paymentStatus === "pagado"
              ? ("paid" as const)
              : ("requires_action" as const),
          redirectUrl: null,
          livemode: existingRow.stripeLivemode === 1,
        };
      }
      const customer = await findCustomerByKey(ctx, args.profileKey);
      if (!customer) {
        throw new Error(
          "No encontramos tu billetera en este dispositivo. Revisa tus tarjetas en tu perfil.",
        );
      }
      const db = ctx.db<typeof schema>();
      const cardRows = await db
        .select()
        .from(schema.walletCards)
        .where(
          and(
            eq(schema.walletCards.customerId, customer.id),
            eq(
              schema.walletCards.stripePaymentMethodId,
              args.paymentMethodId,
            ),
          ),
        )
        .limit(1);
      if (!cardRows[0]) {
        throw new Error(
          "Esa tarjeta ya no está en tu billetera. Elige otra forma de pago.",
        );
      }
      const withCustomer = await ensureStripeCustomer(ctx, customer);
      if (!withCustomer.stripeCustomerId) {
        throw new Error("No se pudo preparar tu billetera en Stripe.");
      }
      const menu = await loadMenuEntries(ctx, args.branch);
      const pricedLines = priceOrderLines(args, menu);
      const coupon = await resolveOrderDiscount(ctx, args, pricedLines, menu);
      // Crédito Mariachi: el tramo que cotiza, cobra y crea el
      // pedido vive en finishSaved para correrlo dentro del candado
      // del cliente cuando trae crédito elegido. Si la tarjeta es
      // rechazada, finishSaved lanza ANTES de crear el pedido: no
      // nace pedido ni reserva, y el crédito queda intacto. Si el
      // crédito cubre TODO, no hay cobro: el pedido nace «pagado».
      const finishSaved = async (creditUsed: number) => {
      const stripeCustomerId = withCustomer.stripeCustomerId;
      if (!stripeCustomerId) {
        throw new Error("No se pudo preparar tu billetera en Stripe.");
      }
      const priced = priceOrderItems(
        args,
        menu,
        delivery?.fee ?? 0,
        coupon.discount,
        creditUsed,
        delivery?.mode === DELIVERY_MODE_EXPRESS,
      );
      if (priced.totals.total === 0 && priced.totals.creditApplied > 0) {
        const row = await insertOrder(
          ctx,
          args,
          phone,
          pickupTime,
          priced,
          delivery,
          details,
          {
            paymentStatus: "pagado",
            customerId: withCustomer.id,
            couponCode: coupon.couponCode,
            discountSource: coupon.discountSource,
            creditUsed: priced.totals.creditApplied,
          },
        );
        await notifyOrderSms(ctx, row, "recibido");
        await ensureExpressDelivery(ctx, row);
        await claimUniquePromoCode(ctx, row);
        let livemode = false;
        try {
          livemode = (
            await ctx.executePrivileged(privileged.stripeStatus, {})
          ).livemode;
        } catch {
          livemode = false;
        }
        return {
          order: toOrder(row),
          outcome: "paid" as const,
          redirectUrl: null,
          livemode,
        };
      }
      let charge: {
        paymentIntentId: string;
        status: string;
        redirectUrl: string | null;
        livemode: boolean;
      };
      try {
        charge = await ctx.executePrivileged(
          privileged.stripePayWithSavedCard,
          {
            customerId: stripeCustomerId,
            paymentMethodId: args.paymentMethodId,
            amountCents: priced.totals.total,
            orderKey: args.key,
            description: translate(args.lang, "Pedido El Mariachi #{key}", {
              key: args.key.slice(0, 8),
            }),
          },
        );
      } catch {
        throw new Error(
          "Tu tarjeta fue rechazada o el banco no aceptó el cobro. No se hizo ningún cargo: elige otra tarjeta o paga con una tarjeta nueva.",
        );
      }
      if (
        charge.status !== "succeeded" &&
        charge.status !== "requires_action"
      ) {
        throw new Error(
          "Tu tarjeta fue rechazada o el banco no aceptó el cobro. No se hizo ningún cargo: elige otra tarjeta o paga con una tarjeta nueva.",
        );
      }
      const paid = charge.status === "succeeded";
      const row = await insertOrder(
        ctx,
        args,
        phone,
        pickupTime,
        priced,
        delivery,
        details,
        {
          paymentStatus: paid ? "pagado" : "procesando",
          stripePaymentIntentId: charge.paymentIntentId,
          stripeLivemode: charge.livemode ? 1 : 0,
          customerId: withCustomer.id,
          couponCode: coupon.couponCode,
          discountSource: coupon.discountSource,
          creditUsed: priced.totals.creditApplied,
        },
      );
      if (paid) {
        // Como en el pago con Checkout: el aviso de «recibido» sale
        // cuando el cobro quedó confirmado.
        await notifyOrderSms(ctx, row, "recibido");
        // Si eligió entrega exprés, se crea con el socio ahora que
        // el cobro pasó: un fallo no toca el pago.
        await ensureExpressDelivery(ctx, row);
        // Con el cobro confirmado, el código impreso de un solo uso
        // que traiga el pedido queda reclamado.
        await claimUniquePromoCode(ctx, row);
      }
      return {
        order: toOrder(row),
        outcome: paid ? ("paid" as const) : ("requires_action" as const),
        redirectUrl: charge.redirectUrl,
        livemode: charge.livemode,
      };
      };
      if (coupon.accountId && (args.creditToUse ?? 0) > 0) {
        const accountId = coupon.accountId;
        return await withCustomerCreditLock(accountId, async () => {
          const raced = await findOrderByKey(ctx, args.key);
          if (raced) {
            return {
              order: toOrder(raced),
              outcome:
                raced.paymentStatus === "pagado"
                  ? ("paid" as const)
                  : ("requires_action" as const),
              redirectUrl: null,
              livemode: raced.stripeLivemode === 1,
            };
          }
          const pre = priceOrderItems(
            args,
            menu,
            delivery?.fee ?? 0,
            coupon.discount,
            0,
            delivery?.mode === DELIVERY_MODE_EXPRESS,
          );
          const creditUsed = await resolveOrderCreditCents(
            ctx,
            accountId,
            args.creditToUse,
            pre.totals,
            delivery?.mode === DELIVERY_MODE_EXPRESS,
          );
          return finishSaved(creditUsed);
        });
      }
      return finishSaved(0);
    },
  }),

  confirmSavedCardPayment: defineAction({
    description:
      "Consulta en Stripe el cobro con tarjeta guardada de un pedido que quedó esperando la verificación del banco (3-D Secure): si el cobro pasó, el pedido queda 'pagado' y sale su aviso SMS de recibido; si el banco lo rechazó, un pedido para recoger vuelve a 'pendiente' (paga al recoger) y uno de entrega se queda en 'procesando', porque la entrega se paga solo con tarjeta.",
    request: z.object({ key: z.string().min(8).max(80) }),
    response: z.object({ order: orderSchema.nullable() }),
    privileged: [privileged.stripeGetPaymentIntent, privileged.twilioSendSms],
    async handler(ctx, args) {
      const row = await findOrderByKey(ctx, args.key);
      if (!row) return { order: null };
      // Igual que con Checkout: un pedido cancelado no se «revive»
      // si la verificación del banco termina después.
      if (row.cancelledAt) return { order: toOrder(row) };
      if (
        row.paymentStatus !== "procesando" ||
        !row.stripePaymentIntentId
      ) {
        return { order: toOrder(row) };
      }
      let intent: { status: string; amountReceived: number };
      try {
        intent = await ctx.executePrivileged(
          privileged.stripeGetPaymentIntent,
          { paymentIntentId: row.stripePaymentIntentId },
        );
      } catch {
        return { order: toOrder(row) };
      }
      const db = ctx.db<typeof schema>();
      if (
        intent.status === "succeeded" &&
        intent.amountReceived !== row.total
      ) {
        // Cobro por un monto distinto al total del pedido: no se
        // marca pagado y queda registrado para revisión (el pago
        // incrustado ya lo verificaba; este camino no —
        // auditoría 2026-12-04).
        console.error(
          "[pagos] El intento de la tarjeta guardada del pedido #" +
            row.id +
            " cobró " +
            intent.amountReceived +
            " centavos pero el total del pedido es " +
            row.total +
            ": NO se marca pagado; hay que revisarlo a mano.",
        );
        return { order: toOrder(row) };
      }
      if (intent.status === "succeeded") {
        await db
          .update(schema.orders)
          .set({ paymentStatus: "pagado" })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        const paidRow = { ...row, paymentStatus: "pagado" };
        await notifyOrderSms(ctx, paidRow, "recibido");
        // Si eligió entrega exprés, aquí se crea con el socio (con
        // el pago ya confirmado): un fallo no toca el pago.
        await ensureExpressDelivery(ctx, paidRow);
        // Con el pago confirmado, el código impreso de un solo uso
        // que traiga el pedido queda reclamado. Nunca detiene el flujo.
        await claimUniquePromoCode(ctx, paidRow);
        return { order: toOrder(paidRow) };
      }
      if (
        intent.status === "requires_payment_method" ||
        intent.status === "canceled"
      ) {
        if (row.fulfillment === FULFILLMENT_DELIVERY) {
          return { order: toOrder(row) };
        }
        await db
          .update(schema.orders)
          .set({ paymentStatus: "pendiente" })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        return { order: toOrder({ ...row, paymentStatus: "pendiente" }) };
      }
      return { order: toOrder(row) };
    },
  }),

  getOrderStatus: defineAction({
    description:
      "Devuelve el estado actual de un pedido a partir de su clave de seguimiento (la que guarda el teléfono del cliente). En entregas a domicilio incluye el seguimiento del repartidor: su nombre (nunca su teléfono), en qué paso va la entrega, su última ubicación y cuándo se reportó mientras va en camino, las coordenadas del domicilio de destino y la hora de entrega cuando ya se entregó.",
    request: z.object({ key: z.string().min(8).max(80) }),
    response: z.object({ order: orderSchema.nullable() }),
    privileged: [privileged.geocodeAddress],
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.orderKey, args.key))
        .limit(1);
      const row = rows[0];
      if (!row) return { order: null };
      // Cambios de artículo en espera: si ya pasaron 5 minutos sin
      // respuesta, este vistazo manda el SMS recordatorio (una vez).
      await evaluateSwapTimers(ctx, row);
      // Si la creación de la entrega exprés falló al pagarse, este
      // vistazo la reintenta (autorreparación, con sus frenos).
      const healed = await healExpressDeliveryIfStuck(ctx, row);
      // En entregas exprés, el estado del socio se refleja aquí:
      // si ya entregó, el pedido pasa a su etapa final.
      const synced = await syncExpressDeliveryStatus(ctx, healed);
      // Crédito Mariachi: si el pedido ya se completó y su crédito
      // no se hubiera asentado (un fallo a media completación), este
      // vistazo lo asienta (idempotente) y el pedido se relee para
      // que el recibo ya traiga su crédito ganado.
      await maybeSettleCredit(ctx, synced);
      let settledRow = synced;
      if ((synced.pickedUpAt || synced.deliveredAt) && synced.customerId) {
        const freshRows = await db
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.id, synced.id))
          .limit(1);
        if (freshRows[0]) settledRow = freshRows[0];
      }
      // El mapa del seguimiento necesita el pin del destino: si el
      // pedido aún no lo tiene, se geocodifica y se guarda ahora.
      const withDest = await ensureDeliveryDestCoords(ctx, settledRow);
      const order = await toOrderPublic(ctx, withDest);
      // La ubicación del repartidor propio SOLO viaja al cliente
      // mientras va en camino con su pedido. En cualquier otro paso
      // — y siempre en las entregas exprés, donde el socio no
      // comparte su GPS con la app — el DTO público no lleva
      // coordenadas del repartidor.
      if (order.courierStatus !== COURIER_STATUS.PICKED_UP) {
        return {
          order: {
            ...order,
            courierLat: null,
            courierLng: null,
            courierLocationAt: null,
          },
        };
      }
      return { order };
    },
  }),

  cancelOrder: defineAction({
    description:
      "El cliente cancela su propio pedido desde el seguimiento (la clave del pedido es la autorización). Sin pagar: gratis siempre, se expira su sesión de Stripe si quedó abierta y su código impreso de un solo uso se libera. Pagado con entrega exprés: se cancela (y se intenta cancelar la entrega con el socio) pero NUNCA se reembolsa, porque el socio cobra por servicio. Pagado para recoger o con entrega básica: solo dentro de los 5 minutos de creado, con reembolso completo automático a su tarjeta; si el reembolso falla, el pedido NO se cancela. Pasada la ventana, se le pide llamar al restaurante.",
    request: z.object({ key: z.string().min(8).max(80) }),
    response: z.object({
      cancelled: z.literal(true),
      refund: z.enum(["full", "none", "not-paid"]),
      order: orderSchema,
    }),
    privileged: [
      privileged.stripeExpireCheckout,
      privileged.stripeGetCheckout,
      privileged.stripeRefundPayment,
    ],
    async handler(ctx, args) {
      const row = await findOrderByKey(ctx, args.key);
      if (!row) throw new Error("No encontramos ese pedido.");
      const lang: Lang = isLang(row.lang) ? row.lang : "fr";
      if (row.cancelledAt) {
        throw new Error(translate(lang, "Este pedido ya está cancelado."));
      }
      const isFinal =
        row.stage >= DELIVERY_FINAL_STAGE ||
        row.deliveredAt != null ||
        row.pickedUpAt != null;
      if (isFinal) {
        throw new Error(
          translate(
            lang,
            "Este pedido ya se completó y no se puede cancelar.",
          ),
        );
      }
      const db = ctx.db<typeof schema>();
      const now = new Date();

      // --- Sin pagar (pago en línea sin completar o pagar al
      // recoger/recibir): cancelar es gratis, a cualquier hora
      // mientras el pedido siga activo.
      if (row.paymentStatus !== "pagado") {
        if (row.stripeSessionId) {
          try {
            await ctx.executePrivileged(privileged.stripeExpireCheckout, {
              sessionId: row.stripeSessionId,
            });
          } catch (error) {
            // Mejor esfuerzo: la sesión pudo ya expirar sola o
            // haberse completado en el último segundo (ese cargo lo
            // revisa el restaurante); la cancelación sigue.
            console.error(
              "No se pudo expirar la sesión de Stripe del pedido #" +
                row.id +
                " al cancelarlo:",
              error,
            );
          }
        }
        await db
          .update(schema.orders)
          .set({ cancelledAt: now })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        await releaseUniquePromoCode(ctx, row);
        return {
          cancelled: true as const,
          refund: "not-paid" as const,
          order: toOrder({ ...row, cancelledAt: now }),
        };
      }

      // --- Pagado con entrega exprés: se cancela, pero el cobro
      // queda en firme (sin reembolso): el socio cobra por servicio
      // y no lo devuelve. Se intenta cancelar la entrega con el
      // socio si ya se había creado; si no se puede, queda anotado.
      if (
        row.fulfillment === FULFILLMENT_DELIVERY &&
        row.deliveryMode === DELIVERY_MODE_EXPRESS
      ) {
        if (row.uberDeliveryId) {
          const config = uberConfigFromEnv();
          if (config) {
            try {
              await cancelUberDelivery(config, row.uberDeliveryId);
            } catch (error) {
              console.error(
                "No se pudo cancelar la entrega exprés del pedido #" +
                  row.id +
                  ":",
                error,
              );
            }
          } else {
            console.error(
              "El pedido #" +
                row.id +
                " se canceló con entrega exprés creada, pero el servidor no tiene las credenciales del socio para cancelarla: hay que cancelarla a mano en el panel del socio.",
            );
          }
        }
        await db
          .update(schema.orders)
          .set({ cancelledAt: now })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        return {
          cancelled: true as const,
          refund: "none" as const,
          order: toOrder({ ...row, cancelledAt: now }),
        };
      }

      // --- Pagado (recogida o entrega básica): reembolso completo
      // solo dentro de los 5 minutos de creado el pedido.
      const elapsedMs = now.getTime() - row.createdAt.getTime();
      if (elapsedMs > CANCEL_REFUND_WINDOW_MS) {
        throw new Error(
          translate(
            lang,
            "Ya pasaron los 5 minutos para cancelar con reembolso y tu pedido ya entró a preparación. Llama al restaurante al 438-229-5158 o al 514-979-5528 y con gusto te ayudamos.",
          ),
        );
      }
      // --- Pagado SOLO con Crédito Mariachi (sin cargo a ninguna
      // tarjeta: no hay intento ni sesión de Stripe): no hay nada
      // que reembolsar en Stripe; el crédito vuelve solo al saldo
      // porque su reserva se deriva de los pedidos vivos y este
      // deja de estarlo. Se cancela dentro de la misma ventana.
      if (
        !row.stripePaymentIntentId &&
        !row.stripeSessionId &&
        (row.creditUsed ?? 0) > 0
      ) {
        const elapsedCreditMs = now.getTime() - row.createdAt.getTime();
        if (elapsedCreditMs > CANCEL_REFUND_WINDOW_MS) {
          throw new Error(
            translate(
              lang,
              "Ya pasaron los 5 minutos para cancelar con reembolso y tu pedido ya entró a preparación. Llama al restaurante al 438-229-5158 o al 514-979-5528 y con gusto te ayudamos.",
            ),
          );
        }
        await db
          .update(schema.orders)
          .set({ cancelledAt: now, paymentStatus: "reembolsado" })
          .where(eq(schema.orders.id, row.id));
        ctx.invalidateQueries();
        await releaseUniquePromoCode(ctx, row);
        return {
          cancelled: true as const,
          refund: "full" as const,
          order: toOrder({
            ...row,
            cancelledAt: now,
            paymentStatus: "reembolsado",
          }),
        };
      }
      // El cargo a reembolsar: con tarjeta guardada el PaymentIntent
      // quedó guardado en el pedido; con Checkout se lee de la
      // sesión (el pedido solo guarda el id de la sesión).
      let paymentIntentId = row.stripePaymentIntentId ?? null;
      if (!paymentIntentId && row.stripeSessionId) {
        try {
          const session = await ctx.executePrivileged(
            privileged.stripeGetCheckout,
            { sessionId: row.stripeSessionId },
          );
          paymentIntentId = session.paymentIntentId;
        } catch {
          paymentIntentId = null;
        }
      }
      if (!paymentIntentId) {
        throw new Error(
          translate(
            lang,
            "No pudimos hacer el reembolso automático de este pedido. Llama al restaurante al 438-229-5158 o al 514-979-5528 y con gusto te ayudamos.",
          ),
        );
      }
      try {
        await ctx.executePrivileged(privileged.stripeRefundPayment, {
          paymentIntentId,
          // La cancelación de ESTE pedido devuelve su cobro una
          // sola vez aunque la respuesta de Stripe se pierda.
          idempotencyKey: "cancel-refund-" + row.id,
        });
      } catch (error) {
        // Sin reembolso NO hay cancelación: el pedido sigue su
        // curso y el cliente llama al restaurante.
        console.error(
          "No se pudo reembolsar el pedido #" +
            row.id +
            " al cancelarlo; el pedido NO se canceló:",
          error,
        );
        throw new Error(
          translate(
            lang,
            "No se pudo completar el reembolso, así que tu pedido no se canceló. Llama al restaurante al 438-229-5158 o al 514-979-5528 y con gusto te ayudamos.",
          ),
        );
      }
      await db
        .update(schema.orders)
        .set({ cancelledAt: now, paymentStatus: "reembolsado" })
        .where(eq(schema.orders.id, row.id));
      ctx.invalidateQueries();
      await releaseUniquePromoCode(ctx, row);
      return {
        cancelled: true as const,
        refund: "full" as const,
        order: toOrder({
          ...row,
          cancelledAt: now,
          paymentStatus: "reembolsado",
        }),
      };
    },
  }),

  getMyOrders: defineAction({
    description:
      "Devuelve el historial de pedidos de ESTE dispositivo a partir de las claves de seguimiento que el teléfono guarda (sin cuentas de cliente: solo salen los pedidos cuyas claves viajan en la petición). La respuesta trae los pedidos y, en el mismo orden, la clave de cada uno, para que el cliente pueda repetir un pedido anterior («Volver a pedir») o calificarlo. Las claves que ya no existen simplemente no aparecen.",
    request: z.object({
      keys: z.array(z.string().min(8).max(80)).max(100),
    }),
    response: z.object({
      orders: z.array(orderSchema),
      keys: z.array(z.string()),
    }),
    async handler(ctx, args) {
      await ensureOrderCodesBackfilled(ctx);
      const db = ctx.db<typeof schema>();
      const keys = [...new Set(args.keys)];
      if (keys.length === 0) return { orders: [], keys: [] };
      const rows = await db
        .select()
        .from(schema.orders)
        .where(inArray(schema.orders.orderKey, keys));
      const byKey = new Map(rows.map((row) => [row.orderKey, row]));
      // El teléfono manda sus claves de la más nueva a la más vieja y
      // la respuesta conserva ese orden: el historial sale con el
      // pedido más reciente primero.
      const found = keys
        .map((key) => ({ key, row: byKey.get(key) }))
        .filter(
          (entry): entry is { key: string; row: OrderRow } =>
            entry.row != null,
        );
      for (const entry of found) {
        await evaluateSwapTimers(ctx, entry.row);
        // Crédito Mariachi: asienta el crédito de un pedido ya
        // completado que lo tuviera pendiente (idempotente).
        await maybeSettleCredit(ctx, entry.row);
      }
      return {
        orders: await toOrdersPublic(
          ctx,
          found.map((entry) => entry.row),
        ),
        keys: found.map((entry) => entry.key),
      };
    },
  }),

  listKitchenOrders: defineAction({
    description:
      "Lista los pedidos más recientes de una sucursal para el tablero de cocina, del más antiguo al más nuevo dentro de esa ventana reciente. Los pedidos de entrega incluyen el repartidor asignado y el estado de su entrega (sin repartidor, asignado, en camino o entregado) para que la cocina vea quién lo lleva. Los pedidos cancelados por el cliente NO salen en las columnas activas ni disparan el aviso de pedido nuevo: vienen aparte en `cancelled`, solo los de hoy, para la sección «Cancelados» del tablero. Abrir el tablero también reintenta crear las entregas exprés pagadas que se quedaron sin crear al confirmarse el pago (autorreparación, con freno por pedido). Y barre la anulación automática: un pedido que la cocina no aceptó en 2 horas desde que venció se anula solo (con reembolso completo si ya estaba pagado) y sale de las columnas activas antes de armar la respuesta.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.enum(BRANCHES),
      limit: z.number().int().positive().max(200).default(100),
    }),
    response: z.object({
      orders: z.array(orderSchema),
      cancelled: z.array(orderSchema),
      // Foto del repartidor exprés por pedido (solo cocina): el
      // tablero la pinta en la comanda. Vacía para sucursales sin
      // pedidos exprés activos.
      expressTracking: z.array(expressTrackingEntrySchema),
    }),
    privileged: [
      privileged.stripeExpireCheckout,
      privileged.stripeGetCheckout,
      privileged.stripeRefundPayment,
    ],
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      // Sucursal fija (Etapa 2): una cuenta de cocina atada a otra
      // sucursal no ve ni el tablero de esta.
      await assertKitchenBranchAccess(ctx, args.staffToken, args.branch);
      await ensureOrderCodesBackfilled(ctx);
      // Anulación automática por no aceptación: el barrido corre
      // ANTES de leer los pedidos, para que un pedido vencido ya
      // no salga en las columnas activas de ESTA respuesta (y sí
      // en los cancelados de hoy). Nunca bloquea el tablero: si
      // el barrido falla, el tablero sale igual y el siguiente
      // sondeo lo reintenta.
      try {
        await runAutoAnnulSweep(ctx);
      } catch (error) {
        console.error(
          "[anulacion] El barrido al abrir el tablero falló:",
          error,
        );
      }
      const db = ctx.db<typeof schema>();
      // Se toman los MÁS RECENTES (id descendente) y se devuelven en
      // orden ascendente: con orden ascendente + límite, en cuanto la
      // sucursal pasara de `limit` pedidos en su historia, los
      // pedidos nuevos dejarían de llegar al tablero (y de avisar).
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.branch, args.branch))
        .orderBy(desc(schema.orders.id))
        .limit(args.limit);
      rows.reverse();
      const active = rows.filter((row) => !row.cancelledAt);
      // Autorreparación exprés: si un pedido pagado se quedó sin
      // entrega creada (falló al confirmarse el pago), abrir el
      // tablero la reintenta — con su freno de un intento por
      // minuto y por pedido, así el sondeo no pelea con el socio.
      const healedActive: OrderRow[] = [];
      for (const row of active) {
        // Cambios de artículo en espera: el recordatorio de los 5
        // minutos también se evalúa al abrir/sondear la comanda.
        await evaluateSwapTimers(ctx, row);
        // Crédito Mariachi: asienta el crédito de un pedido ya
        // completado que lo tuviera pendiente (idempotente).
        await maybeSettleCredit(ctx, row);
        healedActive.push(await healExpressDeliveryIfStuck(ctx, row));
      }
      // Seguimiento exprés de cocina: el tablero refresca la foto
      // del repartidor (ETA, ubicación, vehículo) con su propio
      // freno de 10 s por pedido — así la comanda se mueve casi en
      // vivo aunque el webhook del socio aún no esté registrado.
      const syncedActive: OrderRow[] = [];
      for (const row of healedActive) {
        syncedActive.push(await syncExpressCourierForKitchen(ctx, row));
      }
      // La foto viaja SOLO aquí (cocina, ya filtrada por sucursal
      // y con la cuenta atada a su sucursal): el pedido público
      // jamás lleva datos del repartidor.
      const trackingRows =
        syncedActive.length > 0
          ? await db
              .select()
              .from(schema.expressCourierTracking)
              .where(
                inArray(
                  schema.expressCourierTracking.orderId,
                  syncedActive.map((row) => row.id),
                ),
              )
          : [];
      const deliveryIdByOrder = new Map(
        syncedActive.map((row) => [row.id, row.uberDeliveryId]),
      );
      const expressTracking = trackingRows
        // Una foto de un viaje ya recreado no se muestra: el id
        // debe ser el viaje vigente del pedido.
        .filter(
          (track) =>
            track.uberDeliveryId != null &&
            track.uberDeliveryId === deliveryIdByOrder.get(track.orderId),
        )
        .map((track) => ({
          orderId: track.orderId,
          deliveryId: track.uberDeliveryId,
          courierName: track.courierName,
          courierRating: track.courierRating,
          courierImgHref: track.courierImgHref,
          vehicleType: track.vehicleType,
          vehicleMake: track.vehicleMake,
          vehicleModel: track.vehicleModel,
          vehicleColor: track.vehicleColor,
          vehicleLicensePlate: track.vehicleLicensePlate,
          courierPhone: track.courierPhone,
          courierPhonePin: track.courierPhonePin,
          pickupCode: track.pickupCode,
          lat: track.lat,
          lng: track.lng,
          locationUpdatedAt:
            track.locationUpdatedAt?.toISOString() ?? null,
          pickupEta: track.pickupEta?.toISOString() ?? null,
          courierImminent: track.courierImminent === 1,
          imminentLeg: track.imminentLeg,
          arrivedAt: track.arrivedAt?.toISOString() ?? null,
        }));
      // Cancelados de hoy (día de Montréal) en esta sucursal, del
      // más reciente al más antiguo: la cocina los ve para NO
      // prepararlos, con su sello de dinero (reembolsado, cobrado
      // exprés o sin pago).
      const todayStr = torontoDateString(new Date());
      const cancelledRows = await db
        .select()
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.branch, args.branch),
            isNotNull(schema.orders.cancelledAt),
            gte(
              schema.orders.cancelledAt,
              torontoDayStartUtc(todayStr),
            ),
            lt(
              schema.orders.cancelledAt,
              torontoDayStartUtc(addDaysToReportDate(todayStr, 1)),
            ),
          ),
        )
        .orderBy(desc(schema.orders.cancelledAt));
      return {
        orders: await toOrdersPublic(ctx, syncedActive),
        cancelled: await toOrdersPublic(ctx, cancelledRows),
        expressTracking,
      };
    },
  }),

  listRecentOrders: defineAction({
    description:
      "Lista los pedidos más recientes, del más nuevo al más antiguo. Sin sucursal devuelve todas mezcladas (así era antes y el dueño se quejó de que se revuelven); con «branch» devuelve SOLO los de esa sucursal. La sucursal fija de una cuenta de cocina (Etapa 2) manda sobre el filtro pedido.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      limit: z.number().int().positive().max(200).default(50),
      branch: z.string().min(1).max(120).optional(),
    }),
    response: z.object({ orders: z.array(orderSchema) }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      await ensureOrderCodesBackfilled(ctx);
      const db = ctx.db<typeof schema>();
      // El filtro de sucursal va en la consulta, ANTES del tope:
      // filtrar después del límite hacía desaparecer pedidos de la
      // sucursal buscada en cuanto las otras tenían 50 más nuevos.
      const bound = await kitchenBoundBranch(ctx, args.staffToken);
      const branch = bound ?? args.branch;
      const base = db.select().from(schema.orders);
      const rows = await (branch
        ? base.where(eq(schema.orders.branch, branch))
        : base
      )
        .orderBy(desc(schema.orders.id))
        .limit(args.limit);
      return { orders: await toOrdersPublic(ctx, rows) };
    },
  }),

  searchOrders: defineAction({
    description:
      "Busca pedidos en TODO el historial (sin el tope de los recientes) por su código público («C9D8E», sin importar mayúsculas y aceptando parte del código) o por su número consecutivo (con o sin «#»). Es la herramienta del Portal para aclarar una compra o un problema: el cliente dicta su código y el dueño llega directo a ese pedido, aunque sea viejo. Una cuenta de cocina con sucursal fija solo encuentra pedidos de su sucursal.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      query: z.string().min(1).max(40),
    }),
    response: z.object({ orders: z.array(orderSchema) }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      await ensureOrderCodesBackfilled(ctx);
      const db = ctx.db<typeof schema>();
      const raw = args.query.trim().replace(/^#/, "").trim();
      if (!raw) return { orders: [] };
      const bound = await kitchenBoundBranch(ctx, args.staffToken);
      const filters = [];
      if (bound) filters.push(eq(schema.orders.branch, bound));
      // Número consecutivo: coincidencia exacta de id. Código:
      // LIKE sobre el código (SQLite lo compara sin distinguir
      // mayúsculas en ASCII), aceptando el código completo o un
      // pedazo. Un texto de solo dígitos busca por las dos vías.
      const byNumber = /^\d+$/.test(raw)
        ? eq(schema.orders.id, Number(raw))
        : null;
      const byCode = like(
        schema.orders.code,
        "%" + raw.toUpperCase() + "%",
      );
      filters.push(byNumber ? or(byNumber, byCode) : byCode);
      const rows = await db
        .select()
        .from(schema.orders)
        .where(and(...filters))
        .orderBy(desc(schema.orders.id))
        .limit(25);
      return { orders: await toOrdersPublic(ctx, rows) };
    },
  }),

  listKitchenHistory: defineAction({
    description:
      "Historial de pedidos para la sección «Historial» de Cocina: los pedidos de UN rango libre de días de Montréal (desde/hasta) en la sucursal del tablero, con las MISMAS reglas de venta del reporte del Portal — fuera los reembolsados y los pagos en línea nunca confirmados ni completados; los cancelados con el cobro en firme quedan dentro y marcados — y el resumen del periodo (cuántos pedidos y cuánto se vendió). Aparte, en `annulled`, los pedidos del rango anulados AUTOMÁTICAMENTE por no aceptación que NO son venta (sin pagar o reembolsados): no cuentan en el resumen, pero quedan visibles y marcados «Anulado automático» (desde la decisión del dueño de 2026-12-07, todo anulado automático pagado se reembolsa, también el exprés, así que ninguno va en `orders`). Una cuenta de cocina con sucursal fija solo ve su sucursal; sin sucursal fija manda la pedida. El rango va acotado en el servidor (un año como máximo) para que la consulta nunca recorra todo el historial.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.string().min(1).max(120).optional(),
      from: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Elige una fecha válida."),
      to: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Elige una fecha válida."),
    }),
    response: z.object({
      orders: z.array(reportOrderRowSchema),
      // Anulados automáticamente que no son venta (ver la
      // descripción): visibles en su propia sección del
      // Historial, fuera del resumen del periodo.
      annulled: z.array(reportOrderRowSchema),
      totalOrders: z.number(),
      totalSold: z.number(),
      branch: z.string().nullable(),
    }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      await ensureOrderCodesBackfilled(ctx);
      if (!parseReportDate(args.from) || !parseReportDate(args.to)) {
        throw new Error("Elige fechas válidas.");
      }
      if (args.to < args.from) {
        throw new Error(
          "La fecha final no puede ser anterior a la inicial.",
        );
      }
      if (addDaysToReportDate(args.from, 366) < args.to) {
        throw new Error(
          "El periodo es demasiado largo: elige como máximo un año.",
        );
      }
      const db = ctx.db<typeof schema>();
      const bound = await kitchenBoundBranch(ctx, args.staffToken);
      const branch =
        bound ??
        (args.branch &&
        (BRANCHES as readonly string[]).includes(args.branch)
          ? args.branch
          : null);
      const startUtc = torontoDayStartUtc(args.from);
      const endUtc = torontoDayStartUtc(addDaysToReportDate(args.to, 1));
      // El MISMO filtro de venta que buildSalesReport: los
      // reembolsados no son venta y quedan fuera; de los
      // cancelados solo quedan los cobrados (exprés), marcados
      // en su fila; los «procesando» solo entran si la cocina
      // los completó (se filtran tras la consulta, como ahí).
      const filters = [
        gte(schema.orders.createdAt, startUtc),
        lt(schema.orders.createdAt, endUtc),
        ne(schema.orders.paymentStatus, "reembolsado"),
        or(
          isNull(schema.orders.cancelledAt),
          eq(schema.orders.paymentStatus, "pagado"),
        ),
      ];
      if (branch) filters.push(eq(schema.orders.branch, branch));
      const fetched = await db
        .select()
        .from(schema.orders)
        .where(and(...filters))
        .orderBy(asc(schema.orders.createdAt), asc(schema.orders.id));
      const rows = fetched.filter(
        (row) =>
          row.paymentStatus !== "procesando" ||
          row.pickedUpAt != null ||
          row.deliveredAt != null ||
          row.stage >= DELIVERY_FINAL_STAGE,
      );
      const orders = rows.map(toReportOrderRow);
      // Anulados automáticamente del rango que NO entraron en
      // las filas de venta: los sin pagar y los reembolsados.
      // (Desde la decisión del dueño de 2026-12-07, TODO
      // anulado automático pagado se reembolsa — también el
      // exprés — así que ningún anulado automático queda como
      // venta: todos vienen en esta lista.) No cuentan en el
      // resumen: no se vendió nada.
      const annulledFilters = [
        gte(schema.orders.createdAt, startUtc),
        lt(schema.orders.createdAt, endUtc),
        isNotNull(schema.orders.autoCancelledAt),
        ne(schema.orders.paymentStatus, "pagado"),
      ];
      if (branch) annulledFilters.push(eq(schema.orders.branch, branch));
      const annulledRows = await db
        .select()
        .from(schema.orders)
        .where(and(...annulledFilters))
        .orderBy(asc(schema.orders.createdAt), asc(schema.orders.id));
      // El resumen del periodo cuadra con los encabezados por día
      // de la lista agrupada (el mismo componente del Portal, que
      // suma TODAS las filas listadas): un cancelado cobrado SÍ
      // fue venta (el dinero se quedó) y cuenta en ambos sitios.
      return {
        orders,
        annulled: annulledRows.map(toReportOrderRow),
        totalOrders: orders.length,
        totalSold: orders.reduce((sum, order) => sum + order.total, 0),
        branch,
      };
    },
  }),

  getAdminOrderDetail: defineAction({
    description:
      "El pedido completo de un id para el detalle del Portal (líneas con sus opciones, totales con TPS/TVQ, pagos, reembolsos, cambios, crédito y entrega): lo abre el dueño al tocar una fila del historial o un resultado de la búsqueda por código. Una cuenta de cocina con sucursal fija solo abre pedidos de su sucursal.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ order: orderSchema }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      await ensureOrderCodesBackfilled(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("El pedido ya no existe.");
      await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      return { order: await toOrderPublic(ctx, row) };
    },
  }),

  advanceStage: defineAction({
    description:
      "Avanza un pedido de cocina a la siguiente etapa (Por preparar → En preparación → Listos/entregados), validando la etapa actual.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      from: z.number().int().min(0).max(1),
    }),
    response: z.object({ ok: z.literal(true), stage: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; stage: number }> {
      await requireKitchenAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("El pedido ya no existe.");
      await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      if (row.stage !== args.from) {
        throw new Error("La etapa ya cambió. Actualiza la cocina.");
      }
      const next = args.from + 1;
      await db
        .update(schema.orders)
        .set({ stage: next })
        .where(eq(schema.orders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const, stage: next };
    },
  }),

  acceptOrder: defineAction({
    description:
      "La cocina acepta un pedido nuevo (como en la tablet de pedidos): pasa de «Por preparar» a «En preparación» y guarda la hora de aceptación. En los pedidos «lo antes posible», la cocina elige en el mismo toque cuántos minutos promete (10/15/20/25/30; 15 si no elige): la hora prometida queda guardada y el cliente la ve en su seguimiento. En los programados la promesa sigue siendo la hora que el cliente eligió y no se toca. La aceptación es atómica: dos toques simultáneos no pueden aceptar dos veces el mismo pedido. El cliente ve su pedido «En preparación» en el seguimiento y, si el dueño conectó Twilio y encendió los avisos SMS, recibe solo el mensaje de texto de que su pedido ya está en preparación.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      // Minutos prometidos al aceptar un pedido «lo antes
      // posible»: los elige la cocina con las pastillas de la
      // comanda. Sin valor (clientes anteriores) valen 15.
      minutes: z.number().int().min(5).max(60).optional(),
    }),
    response: z.object({ ok: z.literal(true), stage: z.number() }),
    privileged: [privileged.twilioSendSms],
    async handler(ctx, args): Promise<{ ok: true; stage: number }> {
      await requireKitchenAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("El pedido ya no existe.");
      await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      if (row.stage !== 0) {
        throw new Error("Este pedido ya fue aceptado. Actualiza la cocina.");
      }
      // Aceptación atómica: la actualización solo toca la fila si
      // sigue «Por preparar»; si otro aparato aceptó en el mismo
      // instante, este toque no actualiza nada y avisa.
      const changes: {
        stage: number;
        acceptedAt: Date;
        promisedAt?: Date;
      } = { stage: 1, acceptedAt: new Date() };
      if ((row.pickupTime ?? PICKUP_ASAP) === PICKUP_ASAP) {
        changes.promisedAt = new Date(
          Date.now() + (args.minutes ?? 15) * 60_000,
        );
      }
      const updated = await db
        .update(schema.orders)
        .set(changes)
        .where(
          and(
            eq(schema.orders.id, args.id),
            eq(schema.orders.stage, 0),
          ),
        )
        .returning();
      if (updated.length === 0) {
        throw new Error("Este pedido ya fue aceptado. Actualiza la cocina.");
      }
      ctx.invalidateQueries();
      await notifyOrderSms(ctx, row, "preparacion");
      return { ok: true as const, stage: 1 };
    },
  }),

  markOrderReady: defineAction({
    description:
      "La cocina marca un pedido en preparación como listo y guarda la hora: en recogida queda «Listo para recoger»; en entrega a domicilio queda listo para el repartidor — aparece en «Entregas disponibles» del portal del repartidor cuando el pago está confirmado, y el repartidor lo marca entregado al llegar con el cliente, que es la etapa final. Si el dueño conectó Twilio y encendió los avisos SMS, el cliente recibe solo el mensaje de texto de que su pedido está listo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true), stage: z.number() }),
    privileged: [privileged.twilioSendSms],
    async handler(ctx, args): Promise<{ ok: true; stage: number }> {
      await requireKitchenAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("El pedido ya no existe.");
      await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      if (row.stage !== 1) {
        throw new Error("Este pedido no está en preparación. Actualiza la cocina.");
      }
      // Atómico, como la aceptación: solo pasa a «Listos» si
      // sigue en preparación en este instante.
      const updated = await db
        .update(schema.orders)
        .set({ stage: 2, readyAt: new Date() })
        .where(
          and(
            eq(schema.orders.id, args.id),
            eq(schema.orders.stage, 1),
          ),
        )
        .returning();
      if (updated.length === 0) {
        throw new Error("Este pedido no está en preparación. Actualiza la cocina.");
      }
      ctx.invalidateQueries();
      await notifyOrderSms(ctx, row, "listo");
      return { ok: true as const, stage: 2 };
    },
  }),

  markOrderPickedUp: defineAction({
    description:
      "La cocina marca un pedido de recogida ya listo como «Recogido» cuando el cliente lo recoge en el mostrador: pasa a la etapa final (3) y guarda la hora de recogida. El pedido sale de la columna «Listos» del tablero y queda en «Recogidos»; el cliente ve «Recogido» en su seguimiento. Antes de entregar la bolsa, el personal escribe el número del pedido tal como lo ve en la comanda: la acción lo valida contra el pedido (si viaja un número que no coincide, no se marca nada). Las entregas a domicilio no usan esta acción: su etapa final la pone el repartidor al entregar.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      // Número que el personal escribió al confirmar la entrega
      // de la bolsa: debe ser el número del propio pedido. Los
      // clientes anteriores no lo mandan y la acción vale como
      // siempre; si viaja, se exige la coincidencia exacta.
      confirmNumber: z.number().int().positive().optional(),
    }),
    response: z.object({ ok: z.literal(true), stage: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; stage: number }> {
      await requireKitchenAccess(ctx, args.staffToken);
      if (
        args.confirmNumber != null &&
        args.confirmNumber !== args.id
      ) {
        throw new Error(
          "El número no coincide con el pedido. Revísalo e inténtalo de nuevo.",
        );
      }
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("El pedido ya no existe.");
      await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      if ((row.fulfillment ?? FULFILLMENT_PICKUP) === FULFILLMENT_DELIVERY) {
        throw new Error(
          "Este pedido es de entrega a domicilio: lo cierra el repartidor al entregarlo.",
        );
      }
      if (row.stage !== 2) {
        throw new Error(
          "Este pedido todavía no está listo para recoger. Actualiza la cocina.",
        );
      }
      // Atómico, como la aceptación: solo se marca recogido si
      // sigue listo en este instante.
      const updated = await db
        .update(schema.orders)
        .set({ stage: 3, pickedUpAt: new Date() })
        .where(
          and(
            eq(schema.orders.id, args.id),
            eq(schema.orders.stage, 2),
          ),
        )
        .returning();
      const updatedRow = updated[0];
      if (!updatedRow) {
        throw new Error(
          "Este pedido todavía no está listo para recoger. Actualiza la cocina.",
        );
      }
      ctx.invalidateQueries();
      // Crédito Mariachi: al recogerse, el pedido se completó — la
      // reserva se asienta como gasto y lo ganado entra al saldo
      // (idempotente; nunca detiene la cocina).
      await settleCreditOnCompletion(ctx, updatedRow);
      return { ok: true as const, stage: 3 };
    },
  }),

  extendOrderTime: defineAction({
    description:
      "La cocina da más tiempo a un pedido en preparación: suma 5, 10 o 15 minutos a la hora prometida (la fijada al aceptar, o la que el cliente eligió en un pedido programado) y el seguimiento del cliente muestra la hora nueva. Si la hora prometida ya pasó, el extra corre desde ahora. Solo vale en preparación: ni antes de aceptar ni cuando ya está listo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      minutes: z.union([z.literal(5), z.literal(10), z.literal(15)]),
    }),
    response: z.object({
      ok: z.literal(true),
      promisedAt: z.string().nullable(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; promisedAt: string | null }> {
      await requireKitchenAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("El pedido ya no existe.");
      await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      if (row.stage !== 1) {
        throw new Error(
          "Solo se puede dar más tiempo a un pedido en preparación.",
        );
      }
      const base = promisedAtOf(row);
      const from = Math.max(base?.getTime() ?? 0, Date.now());
      const next = new Date(from + args.minutes * 60_000);
      // Atómico: la extensión solo toca el pedido si sigue en
      // preparación en este instante.
      const updated = await db
        .update(schema.orders)
        .set({ promisedAt: next })
        .where(
          and(
            eq(schema.orders.id, args.id),
            eq(schema.orders.stage, 1),
          ),
        )
        .returning();
      if (updated.length === 0) {
        throw new Error(
          "Solo se puede dar más tiempo a un pedido en preparación.",
        );
      }
      ctx.invalidateQueries();
      return { ok: true as const, promisedAt: next.toISOString() };
    },
  }),

  markOrderPrinted: defineAction({
    description:
      "Registra que la cocina imprimió (o abrió para imprimir) la comanda de un pedido, guardando la hora de la última impresión para que la tarjeta del pedido lo muestre.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      await requireKitchenAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.id))
        .limit(1);
      const row = rows[0];
      if (row) {
        await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      }
      await db
        .update(schema.orders)
        .set({ printedAt: new Date() })
        .where(eq(schema.orders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  updateMenuItem: defineAction({
    description:
      "Guarda los cambios de un platillo hechos en el portal del restaurante: nombre, descripción, categoría, si está disponible para pedir, el precio de cada presentación y — si el editor los manda — sus grupos de elección (choices: grupos como «Carne» o «Salsa», cada uno con sus opciones; el cliente elige una opción de cada grupo, y con el modelo extendido un grupo puede ser opcional, permitir varias opciones a la vez y tener opciones con costo extra que el servidor suma al precio de la línea). La categoría elegida queda como la PRIMARIA del platillo y su membresía en esa sección queda garantizada, sin quitarle las demás secciones que tenga (migración 0055). Las presentaciones (sus nombres) no cambian desde el portal, solo sus precios, para no romper la preparación guiada de cada platillo. Si los grupos cambian, los apagados por sucursal y las fotos de las opciones que ya no existen se limpian solos.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(80),
      description: z.string().trim().max(600).default(""),
      category: z.string().trim().min(1).max(40),
      available: z.boolean(),
      variants: z.array(variantInputSchema).min(1).max(12),
      choices: z.array(choiceGroupInputSchema).max(10).optional(),
      // Campos profesionales del artículo (Etapa 3), todos
      // opcionales: sin ellos, esos datos quedan como están.
      translations: itemTranslationsInputSchema.optional(),
      branchPrices: z.record(z.string(), priceMapInputSchema).optional(),
      fulfillmentPrices: z
        .object({
          pickup: priceMapInputSchema.optional(),
          delivery: priceMapInputSchema.optional(),
        })
        .optional(),
      promoPrice: promoPriceInputSchema.nullable().optional(),
      costCents: z
        .number()
        .int()
        .min(0)
        .max(100_000_000)
        .nullable()
        .optional(),
      internalCode: z.string().trim().max(40).nullable().optional(),
      orderLimit: z.number().int().min(1).max(99).nullable().optional(),
      prepMinutes: z.number().int().min(1).max(600).nullable().optional(),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const variants = variantsRecord(args.variants);
      const currentLabels = Object.keys(
        parseRecord<Record<string, number>>(row.variantsJson, {}),
      );
      const newLabels = Object.keys(variants);
      const sameLabels =
        currentLabels.length === newLabels.length &&
        currentLabels.every((label) => newLabels.includes(label));
      if (!sameLabels) {
        throw new Error(
          "Las presentaciones de este platillo no se cambian desde el portal; solo sus precios.",
        );
      }
      // Sin `choices` (un cliente viejo del portal) los grupos del
      // platillo quedan como están; con `choices`, el editor manda
      // la lista completa y esa manda. Los grupos VINCULADOS a la
      // biblioteca (Etapa 2) se resuelven primero desde la
      // biblioteca + el override de este platillo: su definición
      // materializada sale de ahí, no de lo que el editor mande.
      const prepared =
        args.choices === undefined
          ? null
          : await prepareChoicesInput(ctx, args.choices);
      const choices = prepared ? choicesRecord(prepared.groups) : null;
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.menuItems)
        .set({
          name: args.name,
          description: args.description,
          category: args.category,
          available: args.available ? 1 : 0,
          variantsJson: JSON.stringify(variants),
          ...(choices ? { choicesJson: JSON.stringify(choices.stored) } : {}),
          // Campos profesionales (Etapa 3): solo las columnas que
          // el editor mandó; lo demás queda como estaba.
          ...professionalFieldsColumns(args, newLabels),
        })
        .where(eq(schema.menuItems.id, args.id));
      if (prepared) {
        // Si un grupo vinculado cambió de nombre materializado
        // (título de la biblioteca o del override), sus apagados y
        // fotos se renombran ANTES de persistir los vínculos y de
        // limpiar huérfanos, para que nada se pierda en el cambio.
        const oldLinks =
          (await loadModifierLinksByItem(ctx)).get(args.id) ?? [];
        for (const link of prepared.links) {
          const old = oldLinks.find(
            (candidate) => candidate.groupId === link.groupId,
          );
          if (old && old.localName !== link.localName) {
            await renameMaterializedGroup(
              ctx,
              row,
              old.localName,
              link.localName,
            );
          }
        }
        await persistItemModifierLinks(ctx, args.id, prepared.links);
      }
      if (choices) {
        const freshRow = (await findMenuItem(ctx, args.id)) ?? row;
        await pruneOrphanChoiceData(ctx, freshRow, choices.map);
      }
      // La categoría elegida en el editor queda como PRIMARIA y su
      // membresía queda garantizada (migración 0055); las demás
      // secciones del platillo no se tocan.
      await db
        .insert(schema.menuItemCategories)
        .values({ itemId: args.id, category: args.category })
        .onConflictDoNothing();
      ctx.invalidateQueries();
      const updated = await findMenuItem(ctx, args.id);
      if (!updated) throw new Error("No se pudo guardar el platillo.");
      return { item: await rowToPublicItem(ctx, updated) };
    },
  }),

  getMenuItemAdminDetails: defineAction({
    description:
      "Lee los datos PRIVADOS y crudos de un platillo para el editor del Portal (Etapa 3): su costo de producción en centavos, su código interno, su tiempo de preparación informativo, sus traducciones de nombre y descripción TAL como están guardadas (cadena vacía = ese idioma no tiene traducción, para que el editor distinga «sin traducir» de «igual al principal») y la vigencia de su precio promocional en hora de Toronto (formato de los campos datetime-local). Es la ÚNICA salida del costo, el código y la preparación: la respuesta pública del menú jamás los incluye. Solo administrador: la cocina y los clientes reciben error.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({
      id: z.number(),
      costCents: z.number().nullable(),
      internalCode: z.string(),
      prepMinutes: z.number().nullable(),
      nameEs: z.string(),
      nameEn: z.string(),
      descriptionEs: z.string(),
      descriptionEn: z.string(),
      promoStartsAtLocal: z.string(),
      promoEndsAtLocal: z.string(),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const nameI18n = parseItemI18n(row.nameI18nJson);
      const descriptionI18n = parseItemI18n(row.descriptionI18nJson);
      const promoPrice = parsePromoPrice(row.promoPriceJson);
      return {
        id: row.id,
        costCents: row.costCents ?? null,
        internalCode: row.internalCode ?? "",
        prepMinutes: row.prepMinutes ?? null,
        nameEs: nameI18n.es ?? "",
        nameEn: nameI18n.en ?? "",
        descriptionEs: descriptionI18n.es ?? "",
        descriptionEn: descriptionI18n.en ?? "",
        promoStartsAtLocal: promoPrice
          ? msToTorontoLocalDateTime(promoPrice.startsAt)
          : "",
        promoEndsAtLocal: promoPrice
          ? msToTorontoLocalDateTime(promoPrice.endsAt)
          : "",
      };
    },
  }),

  createMenuItem: defineAction({
    description:
      "Agrega un platillo nuevo al menú desde el portal del restaurante: nombre, categoría, descripción, una o más presentaciones con su precio en centavos y — si el formulario los trae — sus grupos de elección (choices: grupos como «Carne» o «Salsa», cada uno con sus opciones; el cliente elige una opción de cada grupo en la ficha, y con el modelo extendido un grupo puede ser opcional, permitir varias opciones a la vez y tener opciones con costo extra que el servidor suma al precio de la línea). Queda disponible para pedir de inmediato.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      name: z.string().trim().min(1).max(80),
      category: z.string().trim().min(1).max(40),
      description: z.string().trim().max(600).default(""),
      variants: z.array(variantInputSchema).min(1).max(12),
      choices: z.array(choiceGroupInputSchema).max(10).optional(),
      // Campos profesionales del artículo (Etapa 3), todos
      // opcionales: un platillo puede nacer ya con ellos.
      translations: itemTranslationsInputSchema.optional(),
      branchPrices: z.record(z.string(), priceMapInputSchema).optional(),
      fulfillmentPrices: z
        .object({
          pickup: priceMapInputSchema.optional(),
          delivery: priceMapInputSchema.optional(),
        })
        .optional(),
      promoPrice: promoPriceInputSchema.nullable().optional(),
      costCents: z
        .number()
        .int()
        .min(0)
        .max(100_000_000)
        .nullable()
        .optional(),
      internalCode: z.string().trim().max(40).nullable().optional(),
      orderLimit: z.number().int().min(1).max(99).nullable().optional(),
      prepMinutes: z.number().int().min(1).max(600).nullable().optional(),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const variants = variantsRecord(args.variants);
      // Los grupos vinculados a la biblioteca (Etapa 2) se
      // resuelven desde la biblioteca + su override antes de
      // validar, igual que al editar un platillo.
      const prepared =
        args.choices === undefined
          ? null
          : await prepareChoicesInput(ctx, args.choices);
      const choices = prepared ? choicesRecord(prepared.groups) : null;
      // Asegura la siembra del menú original antes de calcular la
      // clave y el lugar al final de la lista.
      const rows = await loadMenuRows(ctx);
      const usedKeys = new Set(rows.map((row) => row.itemKey));
      let key = menuKey(args.name) || "platillo";
      if (usedKeys.has(key)) {
        let suffix = 2;
        while (usedKeys.has(key + "-" + suffix)) suffix += 1;
        key = key + "-" + suffix;
      }
      const maxSort = rows.reduce(
        (max, row) => Math.max(max, row.sortOrder),
        -1,
      );
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.menuItems)
        .values({
          itemKey: key,
          category: args.category,
          name: args.name,
          kind: "plain",
          variantsJson: JSON.stringify(variants),
          choicesJson: JSON.stringify(choices?.stored ?? {}),
          meat: null,
          description: args.description,
          sortOrder: maxSort + 1,
          // Campos profesionales (Etapa 3): solo las columnas que
          // el formulario mandó; sin ellas, la base pone sus
          // valores por defecto (sin capas, sin datos privados).
          ...professionalFieldsColumns(args, Object.keys(variants)),
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("No se pudo agregar el platillo.");
      // Su primera membresía: la categoría con la que nace (0055).
      await db
        .insert(schema.menuItemCategories)
        .values({ itemId: row.id, category: args.category })
        .onConflictDoNothing();
      // Sus vínculos de biblioteca, si el formulario los trajo.
      if (prepared) {
        await persistItemModifierLinks(ctx, row.id, prepared.links);
      }
      ctx.invalidateQueries();
      return { item: await rowToPublicItem(ctx, row) };
    },
  }),

  deleteMenuItem: defineAction({
    description:
      "Elimina del menú un platillo que el dueño agregó desde el portal del restaurante. Los platillos del menú original no se eliminan (para no romper pedidos anteriores): esos se ocultan dejándolos como no disponibles.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      if (MENU.some((entry) => entry.key === row.itemKey)) {
        throw new Error(
          "Este platillo es del menú original: ocúltalo con el interruptor de «Disponible» en vez de eliminarlo.",
        );
      }
      const db = ctx.db<typeof schema>();
      // Primero se borran las filas HIJAS del platillo y al final
      // el platillo, todo en UNA transacción: las membresías de
      // secciones (menu_item_categories) llevan una llave foránea
      // a menu_items, así que borrar el platillo antes que sus
      // membresías reventaba con un «FOREIGN KEY constraint
      // failed» crudo frente al dueño (bug visto en vivo,
      // 2026-12-04). Los pedidos históricos NO se tocan: sus
      // líneas guardan nombre y precio como foto (lines_json),
      // así que el historial y los reportes quedan idénticos.
      try {
        db.transaction((tx) => {
          tx.delete(schema.menuItemCategories)
            .where(eq(schema.menuItemCategories.itemId, args.id))
            .run();
          // Sus marcas de disponibilidad por sucursal ya no aplican.
          tx.delete(schema.menuItemAvailability)
            .where(eq(schema.menuItemAvailability.itemKey, row.itemKey))
            .run();
          tx.delete(schema.menuItemOptionAvailability)
            .where(
              eq(schema.menuItemOptionAvailability.itemKey, row.itemKey),
            )
            .run();
          // Sus vínculos a la biblioteca de grupos (Etapa 2): el
          // grupo compartido NO se borra; solo se va el vínculo.
          tx.delete(schema.menuItemModifierLinks)
            .where(eq(schema.menuItemModifierLinks.itemId, args.id))
            .run();
          tx.delete(schema.menuItems)
            .where(eq(schema.menuItems.id, args.id))
            .run();
        });
      } catch {
        // Nunca el error crudo de la base frente al dueño.
        throw new Error(
          "No se pudo eliminar el platillo. Inténtalo de nuevo.",
        );
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  listModifierGroups: defineAction({
    description:
      "Lista la biblioteca central de grupos de modificadores (Etapa 2 del administrador profesional de menús): cada grupo compartido con su nombre interno, su título visible para el cliente, su descripción, su definición completa (obligatorio u opcional, una o varias opciones, mínimo/máximo, repetición, predeterminadas, incluidas gratis y el costo extra de cada opción) y los platillos que lo tienen vinculado. Solo el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ groups: z.array(modifierGroupSchema) }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const rows = await loadModifierGroupRows(ctx);
      return {
        groups: await Promise.all(
          rows.map((row) => rowToLibraryGroup(ctx, row)),
        ),
      };
    },
  }),

  createModifierGroup: defineAction({
    description:
      "Crea un grupo compartido en la biblioteca de modificadores (Etapa 2): nombre interno único (como lo busca el dueño en su biblioteca), título que verá el cliente en la ficha, descripción interna y la definición completa del grupo. Nace sin ningún platillo vinculado: se vincula después desde el editor de cada platillo, y desde entonces se edita en un solo lugar. Solo el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      internalName: z.string().trim().min(1).max(60),
      title: z.string().trim().min(1).max(40),
      description: z.string().trim().max(300).default(""),
      group: modifierGroupDefInputSchema,
    }),
    response: z.object({ group: modifierGroupSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const existing = await loadModifierGroupRows(ctx);
      if (
        existing.some(
          (row) =>
            row.internalName.toLowerCase() ===
            args.internalName.toLowerCase(),
        )
      ) {
        throw new Error(
          "Ya hay un grupo en la biblioteca con el nombre interno «" +
            args.internalName +
            "».",
        );
      }
      const def = canonicalChoiceDef({ ...args.group, group: args.title });
      const maxSort = existing.reduce(
        (max, row) => Math.max(max, row.sortOrder),
        -1,
      );
      const inserted = await db
        .insert(schema.modifierGroups)
        .values({
          internalName: args.internalName,
          title: args.title,
          description: args.description,
          defJson: JSON.stringify(serializeChoiceDefs([def]).stored),
          sortOrder: maxSort + 1,
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("No se pudo crear el grupo.");
      ctx.invalidateQueries();
      return { group: await rowToLibraryGroup(ctx, row) };
    },
  }),

  updateModifierGroup: defineAction({
    description:
      "Guarda un grupo compartido de la biblioteca (Etapa 2) y lo aplica a TODOS los platillos que lo tienen vinculado: la definición nueva se re-materializa en el choices_json de cada uno conservando el ajuste (override) propio de cada platillo, y si el título cambia, los apagados por sucursal y las fotos de las opciones se renombran con él. Devuelve el grupo ya actualizado con sus platillos vinculados y cuántos se actualizaron. Solo el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      internalName: z.string().trim().min(1).max(60),
      title: z.string().trim().min(1).max(40),
      description: z.string().trim().max(300).default(""),
      group: modifierGroupDefInputSchema,
    }),
    response: z.object({
      group: modifierGroupSchema,
      affectedItems: z.number(),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findModifierGroup(ctx, args.id);
      if (!row) throw new Error("Ese grupo de la biblioteca ya no está.");
      const db = ctx.db<typeof schema>();
      const existing = await loadModifierGroupRows(ctx);
      if (
        existing.some(
          (other) =>
            other.id !== args.id &&
            other.internalName.toLowerCase() ===
              args.internalName.toLowerCase(),
        )
      ) {
        throw new Error(
          "Ya hay un grupo en la biblioteca con el nombre interno «" +
            args.internalName +
            "».",
        );
      }
      const def = canonicalChoiceDef({ ...args.group, group: args.title });
      await db
        .update(schema.modifierGroups)
        .set({
          internalName: args.internalName,
          title: args.title,
          description: args.description,
          defJson: JSON.stringify(serializeChoiceDefs([def]).stored),
        })
        .where(eq(schema.modifierGroups.id, args.id));
      const updated = await findModifierGroup(ctx, args.id);
      if (!updated) throw new Error("No se pudo guardar el grupo.");
      const affectedItems = await rematerializeLibraryGroup(ctx, updated);
      ctx.invalidateQueries();
      return {
        group: await rowToLibraryGroup(ctx, updated),
        affectedItems,
      };
    },
  }),

  deleteModifierGroup: defineAction({
    description:
      "Elimina un grupo de la biblioteca de modificadores (Etapa 2) SOLO si ningún platillo lo tiene vinculado: con vínculos, la operación se rechaza y el error nombra los platillos que lo usan, para que el dueño lo desvincule primero de cada uno (o lo deje en la biblioteca). Solo el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findModifierGroup(ctx, args.id);
      if (!row) throw new Error("Ese grupo de la biblioteca ya no está.");
      const db = ctx.db<typeof schema>();
      const links = await db
        .select()
        .from(schema.menuItemModifierLinks)
        .where(eq(schema.menuItemModifierLinks.groupId, args.id));
      if (links.length > 0) {
        const names: string[] = [];
        for (const link of links) {
          const item = await findMenuItem(ctx, link.itemId);
          if (item) names.push(item.name);
        }
        names.sort((a, b) => a.localeCompare(b));
        throw new Error(
          "No se puede eliminar «" +
            row.internalName +
            "»: lo usan " +
            links.length +
            (links.length === 1 ? " platillo (" : " platillos (") +
            names.join(", ") +
            "). Desvincúlalo primero de cada platillo.",
        );
      }
      await db
        .delete(schema.modifierGroups)
        .where(eq(schema.modifierGroups.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  listMenuCategories: defineAction({
    description:
      "Lista las secciones del menú para el administrador de secciones de Portal → Menú: nombre, si se muestra en Inicio y cuántos platillos tiene cada una (conteo por membresías: un platillo repetido cuenta en cada sección suya), en el orden en que los clientes las ven. Solo el administrador.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ categories: z.array(menuCategorySchema) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      return await menuCategoryList(ctx);
    },
  }),

  createMenuCategory: defineAction({
    description:
      "Crea una sección nueva del menú desde Portal → Menú → «Secciones del menú»: nace al final de la lista y visible en Inicio, todavía sin platillos (el dueño le agrega platillos después, sin quitárselos a las demás secciones). Un nombre que ya exista se rechaza. Solo el administrador. Devuelve la lista completa ya actualizada.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      name: z.string().trim().min(1).max(40),
    }),
    response: z.object({ categories: z.array(menuCategorySchema) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const name = args.name.trim();
      if (!name) throw new Error("Escribe el nombre de la sección.");
      const rows = await loadMenuCategoryRows(ctx);
      if (
        rows.some(
          (row) => row.name.toLowerCase() === name.toLowerCase(),
        )
      ) {
        throw new Error(`Ya hay una sección llamada «${name}».`);
      }
      const maxSort = rows.reduce(
        (max, row) => Math.max(max, row.sortOrder),
        -1,
      );
      const db = ctx.db<typeof schema>();
      await db.insert(schema.menuCategories).values({
        name,
        sortOrder: maxSort + 1,
        visible: 1,
      });
      ctx.invalidateQueries();
      return await menuCategoryList(ctx);
    },
  }),

  renameMenuCategory: defineAction({
    description:
      "Renombra una sección del menú desde el Portal y, en la misma operación, todos los platillos que estaban en ella pasan a la sección con el nombre nuevo (los platillos guardan su sección por nombre, en la categoría primaria y en las membresías). El nombre nuevo no puede ser el de otra sección. Solo el administrador. Devuelve la lista completa ya actualizada.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      from: z.string().trim().min(1).max(40),
      to: z.string().trim().min(1).max(40),
    }),
    response: z.object({ categories: z.array(menuCategorySchema) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const from = args.from.trim();
      const to = args.to.trim();
      if (!to) throw new Error("Escribe el nombre nuevo de la sección.");
      const current = await findMenuCategory(ctx, from);
      if (!current) throw new Error("Esa sección ya no está en el menú.");
      if (from !== to) {
        const rows = await loadMenuCategoryRows(ctx);
        if (
          rows.some(
            (row) =>
              row.id !== current.id &&
              row.name.toLowerCase() === to.toLowerCase(),
          )
        ) {
          throw new Error(`Ya hay una sección llamada «${to}».`);
        }
        const db = ctx.db<typeof schema>();
        await db
          .update(schema.menuCategories)
          .set({ name: to })
          .where(eq(schema.menuCategories.id, current.id));
        // La cascada: los platillos guardan la sección por nombre,
        // en su categoría primaria y en sus membresías (0055). Un
        // platillo que ya fuera miembro de una categoría con el
        // nombre nuevo (categoría libre del editor, sin sección)
        // no puede duplicar la membresía: la del nombre viejo se
        // borra y la suya manda.
        await db
          .update(schema.menuItems)
          .set({ category: to })
          .where(eq(schema.menuItems.category, from));
        const alreadyThere = new Set(
          (
            await db
              .select()
              .from(schema.menuItemCategories)
              .where(eq(schema.menuItemCategories.category, to))
          ).map((row) => row.itemId),
        );
        const fromRows = await db
          .select()
          .from(schema.menuItemCategories)
          .where(eq(schema.menuItemCategories.category, from));
        const statements = [];
        for (const row of fromRows) {
          if (alreadyThere.has(row.itemId)) {
            statements.push(
              db
                .delete(schema.menuItemCategories)
                .where(
                  and(
                    eq(schema.menuItemCategories.itemId, row.itemId),
                    eq(schema.menuItemCategories.category, from),
                  ),
                ),
            );
          } else {
            statements.push(
              db
                .update(schema.menuItemCategories)
                .set({ category: to })
                .where(
                  and(
                    eq(schema.menuItemCategories.itemId, row.itemId),
                    eq(schema.menuItemCategories.category, from),
                  ),
                ),
            );
          }
        }
        if (statements.length > 0) await db.batch(statements);
        ctx.invalidateQueries();
      }
      return await menuCategoryList(ctx);
    },
  }),

  moveMenuCategory: defineAction({
    description:
      "Sube o baja una sección del menú un lugar en el orden de Inicio, intercambiando su posición con la sección vecina. Si ya está en el extremo, queda igual. Solo el administrador. Devuelve la lista completa ya actualizada.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      name: z.string().trim().min(1).max(40),
      direction: z.enum(["up", "down"]),
    }),
    response: z.object({ categories: z.array(menuCategorySchema) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const rows = await loadMenuCategoryRows(ctx);
      const index = rows.findIndex((row) => row.name === args.name.trim());
      if (index === -1) {
        throw new Error("Esa sección ya no está en el menú.");
      }
      const neighborIndex =
        args.direction === "up" ? index - 1 : index + 1;
      const current = rows[index];
      const neighbor = rows[neighborIndex];
      if (current && neighbor) {
        const db = ctx.db<typeof schema>();
        await db
          .update(schema.menuCategories)
          .set({ sortOrder: neighbor.sortOrder })
          .where(eq(schema.menuCategories.id, current.id));
        await db
          .update(schema.menuCategories)
          .set({ sortOrder: current.sortOrder })
          .where(eq(schema.menuCategories.id, neighbor.id));
        ctx.invalidateQueries();
      }
      return await menuCategoryList(ctx);
    },
  }),

  setMenuCategoryVisible: defineAction({
    description:
      "Muestra u oculta una sección completa del menú de los clientes desde el Portal: al ocultarla, la sección desaparece de Inicio y sus platillos solo se siguen viendo (y pudiendo pedir) si pertenecen a otra sección visible; al mostrarla, vuelve tal como estaba. Solo el administrador. Devuelve la lista completa ya actualizada.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      name: z.string().trim().min(1).max(40),
      visible: z.boolean(),
    }),
    response: z.object({ categories: z.array(menuCategorySchema) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const current = await findMenuCategory(ctx, args.name.trim());
      if (!current) throw new Error("Esa sección ya no está en el menú.");
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.menuCategories)
        .set({ visible: args.visible ? 1 : 0 })
        .where(eq(schema.menuCategories.id, current.id));
      ctx.invalidateQueries();
      return await menuCategoryList(ctx);
    },
  }),

  deleteMenuCategory: defineAction({
    description:
      "Borra una sección del menú desde el Portal, solo si ya no tiene ningún platillo como miembro (conteo por membresías, migración 0055): mientras tenga platillos se rechaza con el conteo, para que el dueño primero los quite de la sección o los elimine (ninguna comida desaparece por accidente). Solo el administrador. Devuelve la lista completa ya actualizada.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      name: z.string().trim().min(1).max(40),
    }),
    response: z.object({ categories: z.array(menuCategorySchema) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const current = await findMenuCategory(ctx, args.name.trim());
      if (!current) throw new Error("Esa sección ya no está en el menú.");
      const items = await loadMenuRows(ctx);
      const memberships = await loadMembershipMap(ctx);
      const dishCount = items.filter((item) =>
        (memberships.get(item.id) ?? [item.category]).includes(current.name),
      ).length;
      if (dishCount > 0) {
        throw new Error(
          `La sección «${current.name}» todavía tiene ${dishCount} platillos: muévelos a otra sección o elimínalos antes de borrarla.`,
        );
      }
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.menuCategories)
        .where(eq(schema.menuCategories.id, current.id));
      ctx.invalidateQueries();
      return await menuCategoryList(ctx);
    },
  }),

  assignDishesToCategory: defineAction({
    description:
      "Agrega uno o varios platillos a una sección del menú en una sola operación, desde Portal → Menú → «Secciones del menú» → «Platillos» (la asignación rápida): desde la migración 0055 un platillo puede estar en VARIAS secciones a la vez, así que agregar NUNCA quita al platillo de las demás secciones que tenga, ni toca su categoría primaria, sus presentaciones, fotos por presentación, precios ni disponibilidad. La sección tiene que existir (coincidencia exacta de nombre) y todos los ids tienen que ser platillos reales; si algo no cuadra se rechaza todo. Solo el administrador. Devuelve la lista de secciones ya actualizada y cuántas membresías NUEVAS se crearon (un platillo que ya estaba en la sección no cuenta).",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      category: z.string().trim().min(1).max(40),
      dishIds: z.array(z.number().int().positive()).min(1).max(200),
    }),
    response: z.object({
      categories: z.array(menuCategorySchema),
      added: z.number(),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const target = await findMenuCategory(ctx, args.category.trim());
      if (!target) throw new Error("Esa sección ya no está en el menú.");
      const ids = [...new Set(args.dishIds)];
      const rows = await loadMenuRows(ctx);
      const known = new Set(rows.map((row) => row.id));
      if (ids.some((id) => !known.has(id))) {
        throw new Error("Uno de los platillos ya no está en el menú.");
      }
      const memberships = await loadMembershipMap(ctx);
      const fresh = ids.filter(
        (id) => !(memberships.get(id) ?? []).includes(target.name),
      );
      if (fresh.length > 0) {
        const db = ctx.db<typeof schema>();
        await db.batch(
          fresh.map((id) =>
            db
              .insert(schema.menuItemCategories)
              .values({ itemId: id, category: target.name })
              .onConflictDoNothing(),
          ),
        );
      }
      ctx.invalidateQueries();
      const list = await menuCategoryList(ctx);
      return { categories: list.categories, added: fresh.length };
    },
  }),

  removeDishFromCategory: defineAction({
    description:
      "Quita UN platillo de UNA sección del menú, desde Portal → Menú → «Secciones del menú» → «Platillos»: el platillo sigue en las demás secciones que tenga (migración 0055). Si era su ÚNICA sección se rechaza («Un platillo debe estar en al menos una categoría»), y si la sección quitada era su categoría primaria, otra de sus membresías pasa a ser la primaria. Solo el administrador. Devuelve la lista de secciones ya actualizada y las secciones que le quedan al platillo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      category: z.string().trim().min(1).max(40),
      dishId: z.number().int().positive(),
    }),
    response: z.object({
      categories: z.array(menuCategorySchema),
      remaining: z.array(z.string()),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const target = await findMenuCategory(ctx, args.category.trim());
      if (!target) throw new Error("Esa sección ya no está en el menú.");
      const row = await findMenuItem(ctx, args.dishId);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const memberships = await loadMembershipMap(ctx);
      const mine = memberships.get(row.id) ?? [row.category];
      if (!mine.includes(target.name)) {
        throw new Error("Ese platillo no está en esa sección.");
      }
      if (mine.length <= 1) {
        throw new Error("Un platillo debe estar en al menos una categoría.");
      }
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.menuItemCategories)
        .where(
          and(
            eq(schema.menuItemCategories.itemId, row.id),
            eq(schema.menuItemCategories.category, target.name),
          ),
        );
      const remaining = mine.filter((name) => name !== target.name);
      // Si la sección quitada era la primaria, otra membresía la
      // reemplaza (la primera en el orden oficial del menú).
      if (row.category === target.name) {
        const sectionRows = await loadMenuCategoryRows(ctx);
        const promoted = orderMembershipNames(remaining, remaining[0] ?? "", sectionRows)[0];
        if (promoted) {
          await db
            .update(schema.menuItems)
            .set({ category: promoted })
            .where(eq(schema.menuItems.id, row.id));
        }
      }
      ctx.invalidateQueries();
      const list = await menuCategoryList(ctx);
      return { categories: list.categories, remaining };
    },
  }),

  setMenuItemPhoto: defineAction({
    description:
      "Sube la foto propia de un platillo desde el portal del restaurante: recibe la imagen en base64 (JPEG, PNG o WebP, hasta unos 4 MB), la guarda como archivo del restaurante y la deja como la foto del platillo en el menú de los clientes, en lugar de la foto de referencia.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      image: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
      }),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const extensions: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };
      const extension = extensions[args.image.mimeType];
      if (!extension) {
        throw new Error("Esa imagen no sirve: usa una foto JPG, PNG o WebP.");
      }
      const base64 = args.image.dataBase64.replace(
        /^data:[^;]+;base64,/,
        "",
      );
      let bytes: Uint8Array;
      try {
        const binary = atob(base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
      } catch {
        throw new Error("No se pudo leer esa imagen. Elige otra foto.");
      }
      if (bytes.length === 0 || bytes.length > 4_500_000) {
        throw new Error("La foto es demasiado grande: usa una de menos de 4 MB.");
      }
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const blobKey =
        "menu-photos/" +
        row.itemKey +
        "-" +
        Date.now().toString(36) +
        "." +
        extension;
      await ctx.blobs.put(blobKey, bytes, {
        contentType: args.image.mimeType,
      });
      await warmDisplayVersion(ctx, blobKey);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.menuItems)
        .set({ photoBlobKey: blobKey })
        .where(eq(schema.menuItems.id, args.id));
      ctx.invalidateQueries();
      const updated = await findMenuItem(ctx, args.id);
      if (!updated) throw new Error("No se pudo guardar la foto.");
      return { item: await rowToPublicItem(ctx, updated) };
    },
  }),

  removeMenuItemPhoto: defineAction({
    description:
      "Quita la foto propia de un platillo en el portal del restaurante: el platillo vuelve a mostrar la foto de referencia del catálogo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.menuItems)
        .set({ photoBlobKey: null })
        .where(eq(schema.menuItems.id, args.id));
      ctx.invalidateQueries();
      const updated = await findMenuItem(ctx, args.id);
      if (!updated) throw new Error("No se pudo quitar la foto.");
      return { item: await rowToPublicItem(ctx, updated) };
    },
  }),

  setMenuItemVariantPhoto: defineAction({
    description:
      "Sube la foto propia de UNA presentación de un platillo desde el portal del restaurante (migración 0040): recibe la imagen en base64 (JPEG, PNG o WebP, hasta unos 4 MB), la guarda como archivo del restaurante y la deja como la foto de esa presentación — las presentaciones de «Tacos» se ven como tarjetas separadas en el menú y cada una muestra la suya; las demás presentaciones y la foto del platillo no cambian.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      variant: z.string().trim().min(1).max(60),
      image: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
      }),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const extensions: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };
      const extension = extensions[args.image.mimeType];
      if (!extension) {
        throw new Error("Esa imagen no sirve: usa una foto JPG, PNG o WebP.");
      }
      const base64 = args.image.dataBase64.replace(
        /^data:[^;]+;base64,/,
        "",
      );
      let bytes: Uint8Array;
      try {
        const binary = atob(base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
      } catch {
        throw new Error("No se pudo leer esa imagen. Elige otra foto.");
      }
      if (bytes.length === 0 || bytes.length > 4_500_000) {
        throw new Error("La foto es demasiado grande: usa una de menos de 4 MB.");
      }
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      // La presentación debe existir en el platillo: el portal no
      // puede inventar presentaciones ni colgar fotos de etiquetas
      // que el menú no vende.
      const variants = parseRecord<Record<string, number>>(
        row.variantsJson,
        {},
      );
      if (!Object.hasOwn(variants, args.variant)) {
        throw new Error("Esa presentación no es parte de este platillo.");
      }
      const variantSlug =
        args.variant
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "presentacion";
      const blobKey =
        "menu-photos/" +
        row.itemKey +
        "-" +
        variantSlug +
        "-" +
        Date.now().toString(36) +
        "." +
        extension;
      await ctx.blobs.put(blobKey, bytes, {
        contentType: args.image.mimeType,
      });
      await warmDisplayVersion(ctx, blobKey);
      const photos = parseRecord<Record<string, string>>(
        row.variantPhotosJson ?? "{}",
        {},
      );
      photos[args.variant] = blobKey;
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.menuItems)
        .set({ variantPhotosJson: JSON.stringify(photos) })
        .where(eq(schema.menuItems.id, args.id));
      ctx.invalidateQueries();
      const updated = await findMenuItem(ctx, args.id);
      if (!updated) throw new Error("No se pudo guardar la foto.");
      return { item: await rowToPublicItem(ctx, updated) };
    },
  }),

  removeMenuItemVariantPhoto: defineAction({
    description:
      "Quita la foto propia de UNA presentación de un platillo en el portal del restaurante: esa presentación vuelve a mostrar la foto del platillo (o la de referencia); las demás presentaciones no cambian.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      variant: z.string().trim().min(1).max(60),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const photos = parseRecord<Record<string, string>>(
        row.variantPhotosJson ?? "{}",
        {},
      );
      delete photos[args.variant];
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.menuItems)
        .set({ variantPhotosJson: JSON.stringify(photos) })
        .where(eq(schema.menuItems.id, args.id));
      ctx.invalidateQueries();
      const updated = await findMenuItem(ctx, args.id);
      if (!updated) throw new Error("No se pudo quitar la foto.");
      return { item: await rowToPublicItem(ctx, updated) };
    },
  }),

  setMenuItemChoicePhoto: defineAction({
    description:
      "Sube la foto propia de UNA opción de un grupo de elección de un platillo en el portal del restaurante (migración 0057): al elegir esa opción en la ficha, el cliente ve ESA foto en vez de la del platillo (p. ej. la salsa «Rojas» y la «Verdes» de las Enchiladas, cada una con su foto). Las demás opciones no cambian.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      group: z.string().trim().min(1).max(60),
      option: z.string().trim().min(1).max(60),
      image: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
      }),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const extensions: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };
      const extension = extensions[args.image.mimeType];
      if (!extension) {
        throw new Error("Esa imagen no sirve: usa una foto JPG, PNG o WebP.");
      }
      const base64 = args.image.dataBase64.replace(
        /^data:[^;]+;base64,/,
        "",
      );
      let bytes: Uint8Array;
      try {
        const binary = atob(base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
      } catch {
        throw new Error("No se pudo leer esa imagen. Elige otra foto.");
      }
      if (bytes.length === 0 || bytes.length > 4_500_000) {
        throw new Error("La foto es demasiado grande: usa una de menos de 4 MB.");
      }
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      // El grupo y la opción deben existir en el platillo: el
      // portal no puede colgar fotos de opciones que el menú no
      // ofrece (mismo candado que las fotos por presentación).
      const choices = parseStoredChoices(row.choicesJson).map;
      if (!(choices[args.group] ?? []).includes(args.option)) {
        throw new Error("Esa opción no es parte de este platillo.");
      }
      const slug = (text: string) =>
        text
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "opcion";
      const blobKey =
        "menu-photos/" +
        row.itemKey +
        "-opcion-" +
        slug(args.group) +
        "-" +
        slug(args.option) +
        "-" +
        Date.now().toString(36) +
        "." +
        extension;
      await ctx.blobs.put(blobKey, bytes, {
        contentType: args.image.mimeType,
      });
      await warmDisplayVersion(ctx, blobKey);
      const photos = parseRecord<Record<string, Record<string, string>>>(
        row.choicePhotosJson ?? "{}",
        {},
      );
      photos[args.group] = { ...(photos[args.group] ?? {}), [args.option]: blobKey };
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.menuItems)
        .set({ choicePhotosJson: JSON.stringify(photos) })
        .where(eq(schema.menuItems.id, args.id));
      ctx.invalidateQueries();
      const updated = await findMenuItem(ctx, args.id);
      if (!updated) throw new Error("No se pudo guardar la foto.");
      return { item: await rowToPublicItem(ctx, updated) };
    },
  }),

  removeMenuItemChoicePhoto: defineAction({
    description:
      "Quita la foto propia de UNA opción de un grupo de elección de un platillo en el portal del restaurante: esa opción vuelve a mostrar la foto del platillo; las demás opciones no cambian.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      group: z.string().trim().min(1).max(60),
      option: z.string().trim().min(1).max(60),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const photos = parseRecord<Record<string, Record<string, string>>>(
        row.choicePhotosJson ?? "{}",
        {},
      );
      if (photos[args.group]) {
        delete photos[args.group]![args.option];
        if (Object.keys(photos[args.group]!).length === 0) {
          delete photos[args.group];
        }
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.menuItems)
        .set({ choicePhotosJson: JSON.stringify(photos) })
        .where(eq(schema.menuItems.id, args.id));
      ctx.invalidateQueries();
      const updated = await findMenuItem(ctx, args.id);
      if (!updated) throw new Error("No se pudo quitar la foto.");
      return { item: await rowToPublicItem(ctx, updated) };
    },
  }),

  setMenuItemBranchAvailability: defineAction({
    description:
      "Marca un platillo como disponible o no disponible SOLO en una sucursal, desde el portal del restaurante: en las demás sucursales se sigue vendiendo igual. Es independiente del interruptor general del platillo: si el platillo está oculto en general, no se vende en ninguna sucursal aunque aquí esté marcado disponible.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      branch: z.enum(BRANCHES),
      available: z.boolean(),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.menuItemAvailability)
        .where(
          and(
            eq(schema.menuItemAvailability.itemKey, row.itemKey),
            eq(schema.menuItemAvailability.branch, args.branch),
          ),
        )
        .limit(1);
      const existingRow = existing[0];
      // El portal apaga sin fecha, como siempre: limpia el modo y el
      // vencimiento que la cocina hubiera puesto (migración 0038),
      // para que un «agotado por hoy» de la cocina no resucite solo
      // ni un apagado del portal caduque.
      if (existingRow) {
        await db
          .update(schema.menuItemAvailability)
          .set({ available: args.available ? 1 : 0, mode: null, expiresAt: null })
          .where(eq(schema.menuItemAvailability.id, existingRow.id));
      } else {
        await db.insert(schema.menuItemAvailability).values({
          itemKey: row.itemKey,
          branch: args.branch,
          available: args.available ? 1 : 0,
          mode: null,
          expiresAt: null,
        });
      }
      ctx.invalidateQueries();
      return { item: await rowToPublicItem(ctx, row) };
    },
  }),

  setMenuItemOptionAvailability: defineAction({
    description:
      "Marca UNA opción de un platillo (una carne de «Elige tu carne» o de «Relleno», o la presentación-carne de especialidades, flautas y quesabirrias) como disponible o no disponible SOLO en una sucursal, desde el portal del restaurante: el platillo se sigue vendiendo en esa sucursal con las demás opciones, y en las demás sucursales la opción se sigue pudiendo elegir. El servidor rechaza cualquier pedido que elija una opción apagada en la sucursal del pedido.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      branch: z.enum(BRANCHES),
      group: z.string().trim().min(1).max(60),
      option: z.string().trim().min(1).max(60),
      available: z.boolean(),
    }),
    response: z.object({ item: menuItemSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const row = await findMenuItem(ctx, args.id);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      // La opción debe existir de verdad en el platillo: un grupo de
      // elección suyo o, si su presentación es la carne, una de sus
      // presentaciones. Así el portal no puede inventar opciones.
      const entry = rowToEntry(row);
      const groups = optionGroupsFor(entry);
      const validOptions = groups[args.group];
      if (!validOptions || !validOptions.includes(args.option)) {
        throw new Error("Esa opción no es parte de este platillo.");
      }
      // No se puede apagar la última opción disponible de un grupo en
      // una sucursal: el cliente se quedaría sin poder pedir el
      // platillo ahí; para eso está apagar el platillo en la sucursal.
      if (!args.available) {
        const unavailableOptions = await loadUnavailableOptions(ctx);
        const offHere = (unavailableOptions.get(row.itemKey) ?? []).filter(
          (unavailableOption) =>
            unavailableOption.branch === args.branch &&
            unavailableOption.group === args.group,
        );
        const remaining = validOptions.filter(
          (option) =>
            option !== args.option &&
            !offHere.some(
              (unavailableOption) => unavailableOption.option === option,
            ),
        );
        if (remaining.length === 0) {
          throw new Error(
            "No puedes apagar la última opción de «" +
              (args.group === VARIANT_OPTION_GROUP
                ? "Elige tu carne"
                : args.group) +
              "» en esta sucursal: apaga el platillo completo en esta sucursal si ya no se vende ahí.",
          );
        }
      }
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.menuItemOptionAvailability)
        .where(
          and(
            eq(schema.menuItemOptionAvailability.itemKey, row.itemKey),
            eq(schema.menuItemOptionAvailability.branch, args.branch),
            eq(schema.menuItemOptionAvailability.groupName, args.group),
            eq(schema.menuItemOptionAvailability.optionValue, args.option),
          ),
        )
        .limit(1);
      const existingRow = existing[0];
      if (existingRow) {
        await db
          .update(schema.menuItemOptionAvailability)
          .set({ available: args.available ? 1 : 0, mode: null, expiresAt: null })
          .where(eq(schema.menuItemOptionAvailability.id, existingRow.id));
      } else {
        await db.insert(schema.menuItemOptionAvailability).values({
          itemKey: row.itemKey,
          branch: args.branch,
          groupName: args.group,
          optionValue: args.option,
          available: args.available ? 1 : 0,
          mode: null,
          expiresAt: null,
        });
      }
      ctx.invalidateQueries();
      return { item: await rowToPublicItem(ctx, row) };
    },
  }),

  // ---------- Cocina: disponibilidad y cambios de artículo ----------
  //
  // La pestaña «Disponibilidad del menú» de la cocina edita LOS
  // MISMOS datos que el portal (menu_item_availability y
  // menu_item_option_availability), con dos modos de apagado:
  // «agotado por hoy» (vence solo a la medianoche de Toronto) y
  // «agotado hasta reactivarlo». Y desde la comanda, la cocina
  // ofrece cambios de opción al cliente («Ofrecer cambio») sobre
  // pedidos ya pagados, con la regla de tiempos de 5/10 minutos.

  getKitchenAvailability: defineAction({
    description:
      "El menú completo con su estado de agotado EN UNA sucursal, para la pestaña «Disponibilidad del menú» de la cocina: cada platillo y cada opción de sus grupos de elección trae si está apagado en esa sucursal y con qué modo ('today' = se reactiva solo mañana, 'hour' = se reactiva a la hora elegida de hoy, 'close' = se reactiva al cierre de la sucursal hoy, 'until' = hasta reactivarlo). Los apagados con vencimiento ya pasado ya no cuentan como apagados. Cada platillo trae además la dirección de su foto en versión de exhibición (la misma que ve el cliente, o null si no tiene foto propia) y la respuesta trae las secciones del menú en su orden oficial, para agrupar las tarjetas igual que en el menú del cliente.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.enum(BRANCHES),
    }),
    response: z.object({
      branch: z.string(),
      sections: z.array(z.string()),
      items: z.array(
        z.object({
          id: z.number(),
          key: z.string(),
          name: z.string(),
          category: z.string(),
          kind: z.string(),
          photoUrl: z.string().nullable(),
          // Precio de cada presentación: la cocina lo usa para
          // ofrecer solo cambios del mismo precio.
          variants: z.record(z.string(), z.number()),
          globalAvailable: z.boolean(),
          off: z
            .object({
              mode: z.enum(["today", "hour", "close", "until"]),
              expiresAt: z.number().nullable(),
            })
            .nullable(),
          options: z.array(
            z.object({
              group: z.string(),
              option: z.string(),
              off: z
                .object({
                  mode: z.enum(["today", "hour", "close", "until"]),
                  expiresAt: z.number().nullable(),
                })
                .nullable(),
            }),
          ),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      await assertKitchenBranchAccess(ctx, args.staffToken, args.branch);
      const db = ctx.db<typeof schema>();
      const nowMs = Date.now();
      // Los modos con vencimiento ('today', 'hour', 'close') pasan
      // su modo y su vencimiento; «until» no vence nunca.
      const stateOf = (row: {
        mode: string | null;
        expiresAt: Date | null;
      }) =>
        row.mode === "today" || row.mode === "hour" || row.mode === "close"
          ? {
              mode: row.mode as "today" | "hour" | "close",
              expiresAt: row.expiresAt ? row.expiresAt.getTime() : null,
            }
          : { mode: "until" as const, expiresAt: null };
      const itemRows = await db
        .select()
        .from(schema.menuItemAvailability)
        .where(
          and(
            eq(schema.menuItemAvailability.branch, args.branch),
            eq(schema.menuItemAvailability.available, 0),
          ),
        );
      const itemOff = new Map(
        itemRows
          .filter((row) => soldOutStillActive(row, nowMs))
          .map((row) => [row.itemKey, stateOf(row)]),
      );
      const optionRows = await db
        .select()
        .from(schema.menuItemOptionAvailability)
        .where(
          and(
            eq(schema.menuItemOptionAvailability.branch, args.branch),
            eq(schema.menuItemOptionAvailability.available, 0),
          ),
        );
      const optionOff = new Map(
        optionRows
          .filter((row) => soldOutStillActive(row, nowMs))
          .map((row) => [
            row.itemKey + "|" + row.groupName + "|" + row.optionValue,
            stateOf(row),
          ]),
      );
      const rows = await loadMenuRows(ctx);
      const sectionRows = await loadMenuCategoryRows(ctx);
      return {
        branch: args.branch,
        sections: sectionRows.map((row) => row.name),
        items: await Promise.all(
          rows.map(async (row) => {
            const entry = rowToEntry(row);
            const groups = optionGroupsFor(entry);
            return {
              id: row.id,
              key: row.itemKey,
              name: row.name,
              category: row.category,
              kind: row.kind,
              photoUrl: await customerPhotoUrl(ctx, row.photoBlobKey),
              variants: entry.variants,
              globalAvailable: row.available === 1,
              off: itemOff.get(row.itemKey) ?? null,
              options: Object.entries(groups).flatMap(([group, options]) =>
                options.map((option) => ({
                  group,
                  option,
                  off:
                    optionOff.get(row.itemKey + "|" + group + "|" + option) ??
                    null,
                })),
              ),
            };
          }),
        ),
      };
    },
  }),

  setKitchenSoldOut: defineAction({
    description:
      "La cocina marca un platillo completo o UNA de sus opciones como agotado SOLO en su sucursal, o lo reactiva: mode 'today' = agotado por hoy (se reactiva solo al empezar el día siguiente en Toronto), 'hour' = agotado hasta una hora de hoy (untilTime, se reactiva solo a esa hora), 'close' = agotado hasta el cierre de la sucursal hoy (si hoy está cerrada, es 24 horas o el cierre ya pasó, vence a medianoche), 'until' = agotado hasta reactivarlo, 'on' = disponible otra vez. Son los mismos datos que edita el portal; el menú del cliente se actualiza al momento y ningún pedido nuevo puede elegir lo agotado. Una cuenta de cocina con sucursal fija solo opera en la suya.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.enum(BRANCHES),
      target: z.enum(["item", "option"]),
      itemKey: z.string().min(1).max(120),
      group: z.string().trim().min(1).max(60).optional(),
      option: z.string().trim().min(1).max(60).optional(),
      mode: z.enum(["today", "hour", "close", "until", "on"]),
      // Hora «HH:MM» de hoy a la que se reactiva, solo con
      // mode 'hour'.
      untilTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/, "Hora inválida")
        .optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      await assertKitchenBranchAccess(ctx, args.staffToken, args.branch);
      const rows = await loadMenuRows(ctx);
      const row = rows.find((item) => item.itemKey === args.itemKey);
      if (!row) throw new Error("Ese platillo ya no está en el menú.");
      const db = ctx.db<typeof schema>();
      const turningOff = args.mode !== "on";
      const modeValue = turningOff ? args.mode : null;
      const expiresAt = turningOff
        ? await soldOutExpiry(
            ctx,
            args.branch,
            args.mode as KitchenSoldOutMode,
            args.untilTime,
          )
        : null;
      if (args.target === "item") {
        const existing = await db
          .select()
          .from(schema.menuItemAvailability)
          .where(
            and(
              eq(schema.menuItemAvailability.itemKey, row.itemKey),
              eq(schema.menuItemAvailability.branch, args.branch),
            ),
          )
          .limit(1);
        if (existing[0]) {
          await db
            .update(schema.menuItemAvailability)
            .set({
              available: turningOff ? 0 : 1,
              mode: modeValue,
              expiresAt,
            })
            .where(eq(schema.menuItemAvailability.id, existing[0].id));
        } else {
          await db.insert(schema.menuItemAvailability).values({
            itemKey: row.itemKey,
            branch: args.branch,
            available: turningOff ? 0 : 1,
            mode: modeValue,
            expiresAt,
          });
        }
      } else {
        const group = args.group ?? "";
        const option = args.option ?? "";
        const entry = rowToEntry(row);
        const validOptions = optionGroupsFor(entry)[group];
        if (!validOptions || !validOptions.includes(option)) {
          throw new Error("Esa opción no es parte de este platillo.");
        }
        // La misma guarda del portal: no se apaga la última opción
        // disponible de un grupo en la sucursal.
        if (turningOff) {
          const unavailableOptions = await loadUnavailableOptions(ctx);
          const offHere = (unavailableOptions.get(row.itemKey) ?? []).filter(
            (unavailableOption) =>
              unavailableOption.branch === args.branch &&
              unavailableOption.group === group,
          );
          const remaining = validOptions.filter(
            (candidate) =>
              candidate !== option &&
              !offHere.some(
                (unavailableOption) => unavailableOption.option === candidate,
              ),
          );
          if (remaining.length === 0) {
            throw new Error(
              "No puedes apagar la última opción de «" +
                (group === VARIANT_OPTION_GROUP ? "Elige tu carne" : group) +
                "» en esta sucursal: apaga el platillo completo si ya no se vende ahí.",
            );
          }
        }
        const existing = await db
          .select()
          .from(schema.menuItemOptionAvailability)
          .where(
            and(
              eq(schema.menuItemOptionAvailability.itemKey, row.itemKey),
              eq(schema.menuItemOptionAvailability.branch, args.branch),
              eq(schema.menuItemOptionAvailability.groupName, group),
              eq(schema.menuItemOptionAvailability.optionValue, option),
            ),
          )
          .limit(1);
        if (existing[0]) {
          await db
            .update(schema.menuItemOptionAvailability)
            .set({
              available: turningOff ? 0 : 1,
              mode: modeValue,
              expiresAt,
            })
            .where(eq(schema.menuItemOptionAvailability.id, existing[0].id));
        } else {
          await db.insert(schema.menuItemOptionAvailability).values({
            itemKey: row.itemKey,
            branch: args.branch,
            groupName: group,
            optionValue: option,
            available: turningOff ? 0 : 1,
            mode: modeValue,
            expiresAt,
          });
        }
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  offerItemSwap: defineAction({
    description:
      "La cocina ofrece al cliente un cambio de opción en UNA línea de un pedido ACTIVO (pagado en línea o por pagar al recoger/entregar: la mayoría de recogidas se pagan en tienda y también necesitan el cambio): elige las alternativas del mismo grupo y disponibles en la sucursal, de CUALQUIER precio (el servidor las valida una por una); la diferencia de precio se liquida cuando el cliente acepta. Puede marcar la opción agotada en el mismo toque (soldOutMode). Al cliente le llega UN SMS con su enlace de seguimiento, donde responde con un toque; la línea queda «esperando respuesta» y el resto del pedido sigue su curso.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      lineIndex: z.number().int().min(0).max(50),
      selectionIndex: z.number().int().min(0).max(20),
      offeredOptions: z.array(z.string().min(1).max(60)).min(1).max(8),
      // Modo de agotado de la opción que faltó (Etapa 2): los
      // mismos modos de la pestaña de disponibilidad; 'hour' usa
      // soldOutUntilTime.
      soldOutMode: z.enum(["today", "hour", "close", "until"]).optional(),
      soldOutUntilTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/, "Hora inválida")
        .optional(),
    }),
    response: z.object({ order: orderSchema }),
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("No encontramos ese pedido.");
      await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      if (row.cancelledAt) {
        throw new Error("Ese pedido está cancelado.");
      }
      // El cambio se ofrece en cualquier pedido activo, se haya
      // pagado en línea o se pague al recoger/entregar; lo que no
      // admite cambios es un pedido ya terminado.
      const isFinal =
        row.stage >= DELIVERY_FINAL_STAGE ||
        row.deliveredAt != null ||
        row.pickedUpAt != null;
      if (isFinal) {
        throw new Error(
          "Ese pedido ya terminó: no se puede ofrecer un cambio.",
        );
      }
      const lines = parseOrderLines(row);
      const line = lines[args.lineIndex];
      if (!line || !line.input || !line.selections) {
        throw new Error("Esa línea no guarda las opciones del cliente.");
      }
      if (line.swap && line.swap.state === "offered") {
        throw new Error("Esa línea ya está esperando la respuesta del cliente.");
      }
      if (line.swap && line.swap.state === "rejected") {
        throw new Error(
          "El cliente ya pidió ayuda o reembolso en esa línea: reembolsa el artículo o habla con él.",
        );
      }
      if (line.swap && line.swap.state === "refunded") {
        throw new Error("Esa línea ya se reembolsó.");
      }
      const selection = line.selections[args.selectionIndex];
      if (!selection) {
        throw new Error("Esa opción no es parte de la línea.");
      }
      const entries = await branchEntriesAll(ctx, row.branch);
      const entry = entries.find((candidate) => candidate.key === line.itemKey);
      if (!entry) throw new Error("Ese platillo ya no está en el menú.");
      const alternatives = swapAlternatives(
        entry,
        selection.group,
        selection.option,
      );
      const offered = [...new Set(args.offeredOptions)];
      if (
        offered.length === 0 ||
        offered.some((option) => !alternatives.includes(option))
      ) {
        throw new Error(
          "Las alternativas deben ser del mismo grupo y estar disponibles en esta sucursal.",
        );
      }
      // Marcar agotada la opción que faltó, en el mismo toque, si la
      // cocina lo pidió (solo si el modelo de disponibilidad la
      // puede representar: un grupo de elección o la carne).
      if (args.soldOutMode) {
        const groups = optionGroupsFor(entry);
        if ((groups[selection.group] ?? []).includes(selection.option)) {
          const expiresAt = await soldOutExpiry(
            ctx,
            row.branch,
            args.soldOutMode,
            args.soldOutUntilTime,
          );
          const existing = await db
            .select()
            .from(schema.menuItemOptionAvailability)
            .where(
              and(
                eq(schema.menuItemOptionAvailability.itemKey, line.itemKey ?? ""),
                eq(schema.menuItemOptionAvailability.branch, row.branch),
                eq(schema.menuItemOptionAvailability.groupName, selection.group),
                eq(schema.menuItemOptionAvailability.optionValue, selection.option),
              ),
            )
            .limit(1);
          if (existing[0]) {
            await db
              .update(schema.menuItemOptionAvailability)
              .set({ available: 0, mode: args.soldOutMode, expiresAt })
              .where(eq(schema.menuItemOptionAvailability.id, existing[0].id));
          } else {
            await db.insert(schema.menuItemOptionAvailability).values({
              itemKey: line.itemKey ?? "",
              branch: row.branch,
              groupName: selection.group,
              optionValue: selection.option,
              available: 0,
              mode: args.soldOutMode,
              expiresAt,
            });
          }
        }
      }
      // Si la línea ya traía un cambio aceptado o preparado con
      // dinero liquidado, la foto nueva lo pliega en los acumulados
      // settled*: los topes y el reporte no pierden lo ya devuelto,
      // descontado o absorbido por esa línea.
      const priorMoney = line.swap
        ? lineSwapMoney(line)
        : {
            refunded: 0,
            removed: 0,
            absorbed: 0,
            creditReturned: 0,
            productReturned: 0,
          };
      line.swap = {
        state: "offered",
        group: selection.group,
        index: selection.index,
        fromOption: selection.option,
        offeredOptions: offered,
        offeredAt: Date.now(),
        reminderSent: false,
        ...(priorMoney.refunded > 0
          ? { settledRefundCents: priorMoney.refunded }
          : {}),
        ...(priorMoney.removed > 0
          ? { settledRemovedCents: priorMoney.removed }
          : {}),
        ...(priorMoney.absorbed > 0
          ? { settledAbsorbedCents: priorMoney.absorbed }
          : {}),
        ...(priorMoney.creditReturned > 0
          ? { settledCreditReturnCents: priorMoney.creditReturned }
          : {}),
        ...(priorMoney.productReturned > 0
          ? { settledProductReturnedCents: priorMoney.productReturned }
          : {}),
      };
      await saveOrderLines(ctx, row.id, lines);
      ctx.invalidateQueries();
      await notifySwapSms(ctx, row, "cambio");
      const fresh = await findOrderByKey(ctx, row.orderKey);
      return { order: await toOrderPublic(ctx, fresh ?? row) };
    },
  }),

  answerItemSwap: defineAction({
    description:
      "El cliente responde a un cambio de artículo desde el seguimiento de su pedido (la clave del pedido es la autorización, con cuenta o como invitado): con choice elige una alternativa del mismo grupo que siga disponible en la sucursal (las ofrecidas o cualquier otra del grupo, de cualquier precio) y la línea se actualiza al momento, liquidando la diferencia de precio (más barata: se le devuelve por Stripe si pagó en línea o se descuenta de lo por cobrar si paga en tienda; más cara: la casa la absorbe y nunca paga más); con choice en null pide ayuda o reembolso. La cocina se entera con un aviso push.",
    request: z.object({
      key: z.string().min(8).max(80),
      lineIndex: z.number().int().min(0).max(50),
      choice: z.string().min(1).max(60).nullable(),
    }),
    response: z.object({ order: orderSchema }),
    privileged: [
      privileged.stripeGetCheckout,
      privileged.stripeRefundPayment,
    ],
    async handler(ctx, args) {
      const row = await findOrderByKey(ctx, args.key);
      if (!row) throw new Error("No encontramos ese pedido.");
      const lines = parseOrderLines(row);
      const line = lines[args.lineIndex];
      if (!line || !line.swap || line.swap.state !== "offered") {
        throw new Error("Ese cambio ya no está esperando respuesta.");
      }
      const swap = line.swap;
      const lang: Lang = isLang(row.lang) ? row.lang : "fr";
      if (args.choice) {
        const entries = await branchEntriesAll(ctx, row.branch);
        const entry = entries.find(
          (candidate) => candidate.key === line.itemKey,
        );
        if (!entry) throw new Error("Ese platillo ya no está en el menú.");
        const valid = swapAlternatives(entry, swap.group, swap.fromOption);
        if (!valid.includes(args.choice)) {
          throw new Error(
            translate(
              lang,
              "Esa opción ya no está disponible. Elige otra de las ofrecidas.",
            ),
          );
        }
        await settleSwapAcceptance(
          ctx,
          row,
          lines,
          args.lineIndex,
          entry,
          args.choice,
          "aceptado",
        );
        await notifyKitchenSwapPush(
          ctx,
          {
            id: row.id,
            branch: row.branch,
            fulfillment: row.fulfillment,
            total: row.total,
          },
          translate(
            "es",
            "El cliente aceptó el cambio: {dish} ahora va con {option}.",
            {
              dish: line.label.split(" · ")[0] ?? "",
              option: args.choice,
            },
          ),
        );
      } else {
        line.swap = {
          ...swap,
          state: "rejected",
          resolution: "rechazado",
          decidedAt: Date.now(),
        };
        await saveOrderLines(ctx, row.id, lines);
        ctx.invalidateQueries();
        await notifyKitchenSwapPush(
          ctx,
          {
            id: row.id,
            branch: row.branch,
            fulfillment: row.fulfillment,
            total: row.total,
          },
          "El cliente pidió ayuda o reembolso por un artículo no disponible.",
        );
      }
      const fresh = await findOrderByKey(ctx, args.key);
      return { order: await toOrderPublic(ctx, fresh ?? row) };
    },
  }),

  refundOrderItem: defineAction({
    description:
      "El ENCARGADO reembolsa UN artículo no disponible de un pedido: devuelve su línea más su parte proporcional de impuestos al método de pago original (reembolso parcial de Stripe), o solo lo marca reembolsado a mano si el pedido no se pagó en línea. Desde la Etapa 2 los reembolsos son solo del encargado (admin): la cocina ofrece cambios, espera y prepara, pero no mueve dinero. Es idempotente: tocarlo dos veces no devuelve dos veces, y el monto nunca pasa de lo cobrado que falta por devolver.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      lineIndex: z.number().int().min(0).max(50),
    }),
    response: z.object({
      order: orderSchema,
      refundCents: z.number(),
    }),
    privileged: [
      privileged.stripeGetCheckout,
      privileged.stripeRefundPayment,
    ],
    async handler(ctx, args) {
      await requireRefundManager(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("No encontramos ese pedido.");
      const result = await executeItemRefund(ctx, row, args.lineIndex);
      const fresh = await findOrderByKey(ctx, row.orderKey);
      return {
        order: await toOrderPublic(ctx, fresh ?? row),
        refundCents: result.refundCents,
      };
    },
  }),

  resolveSwapTimeout: defineAction({
    description:
      "La cocina decide qué hacer con un cambio sin respuesta a los 10 minutos de ofrecido (nada se decide solo): 'wait' sigue esperando (el aviso se pospone otros 10 minutos), 'prepare-first' prepara el artículo con la primera alternativa ofrecida y 'refund' reembolsa el artículo y el pedido se completa sin él. Desde la Etapa 2, la decisión 'refund' es solo del encargado (admin): la cocina la pide y un administrador la ejecuta.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      lineIndex: z.number().int().min(0).max(50),
      decision: z.enum(["wait", "prepare-first", "refund"]),
    }),
    response: z.object({ order: orderSchema }),
    privileged: [
      privileged.stripeGetCheckout,
      privileged.stripeRefundPayment,
    ],
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("No encontramos ese pedido.");
      await assertKitchenBranchAccess(ctx, args.staffToken, row.branch);
      if (args.decision === "refund") {
        // Reembolsar es del encargado (Etapa 2): la cocina puede
        // esperar o preparar con la primera alternativa, pero el
        // dinero solo lo devuelve un administrador.
        await requireRefundManager(ctx, args.staffToken);
        await executeItemRefund(ctx, row, args.lineIndex);
        const fresh = await findOrderByKey(ctx, row.orderKey);
        return { order: await toOrderPublic(ctx, fresh ?? row) };
      }
      const lines = parseOrderLines(row);
      const line = lines[args.lineIndex];
      if (!line || !line.swap || line.swap.state !== "offered") {
        throw new Error("Esa línea no está esperando respuesta del cliente.");
      }
      const swap = line.swap;
      if (Date.now() - swap.offeredAt < SWAP_DECISION_MS) {
        throw new Error(
          "Todavía no pasan los 10 minutos de espera de este cambio.",
        );
      }
      if (args.decision === "wait") {
        line.swap = {
          ...swap,
          snoozedUntil: Date.now() + SWAP_DECISION_MS,
        };
        await saveOrderLines(ctx, row.id, lines);
        ctx.invalidateQueries();
      } else {
        const first = swap.offeredOptions[0];
        if (!first) {
          throw new Error("Este cambio no tiene alternativas ofrecidas.");
        }
        const entries = await branchEntriesAll(ctx, row.branch);
        const entry = entries.find(
          (candidate) => candidate.key === line.itemKey,
        );
        if (!entry) throw new Error("Ese platillo ya no está en el menú.");
        const valid = swapAlternatives(entry, swap.group, swap.fromOption);
        if (!valid.includes(first)) {
          throw new Error(
            "La primera alternativa ya no está disponible: ofrece el cambio de nuevo.",
          );
        }
        // Preparar con la primera alternativa liquida la diferencia
        // de precio igual que si el cliente la hubiera aceptado.
        await settleSwapAcceptance(
          ctx,
          row,
          lines,
          args.lineIndex,
          entry,
          first,
          "preparar-primera",
        );
      }
      const fresh = await findOrderByKey(ctx, row.orderKey);
      return { order: await toOrderPublic(ctx, fresh ?? row) };
    },
  }),

  // ---------- Portal del repartidor (paso 3) ----------
  //
  // Los repartidores son los propios del restaurante: el dueño los
  // crea en el Portal («Repartidores») con nombre y teléfono, sin
  // cuentas ni contraseñas. En el portal del repartidor, cada quien
  // elige su nombre de la lista y ve las entregas listas y pagadas
  // que nadie ha tomado; al tomar una queda asignado y solo él
  // avanza su estado (llegó → recogió/en camino → entregado) y
  // reporta su ubicación mientras va en camino.

  listCouriers: defineAction({
    description:
      "Lista los repartidores del restaurante tal como están en el Portal: nombre, teléfono y si están activos. La tabla nace vacía y se llena solo con los repartidores que el dueño agrega; también la usa el portal del repartidor para que cada quien elija su nombre.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ couriers: z.array(driverSchema) }),
    async handler(ctx, args) {
      await requireStaffAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.drivers)
        .orderBy(asc(schema.drivers.id));
      return { couriers: rows.map(toDriver) };
    },
  }),

  addCourier: defineAction({
    description:
      "Agrega un repartidor propio del restaurante desde el Portal, con su nombre y su teléfono. Queda activo y puede tomar entregas de inmediato en el portal del repartidor.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      name: z.string().trim().min(1, "Escribe el nombre del repartidor.").max(80),
      phone: z.string().trim().min(7, "Escribe el teléfono del repartidor.").max(20),
    }),
    response: z.object({ courier: driverSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const name = args.name.trim();
      if (!name) throw new Error("Escribe el nombre del repartidor.");
      const digits = args.phone.replace(/[^0-9]/g, "");
      if (!/^\d{10,11}$/.test(digits)) {
        throw new Error("Escribe un teléfono de 10 u 11 dígitos.");
      }
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.drivers)
        .values({ name, phone: digits, active: 1 })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("No se pudo agregar al repartidor.");
      ctx.invalidateQueries();
      return { courier: toDriver(row) };
    },
  }),

  setCourierActive: defineAction({
    description:
      "Activa o desactiva un repartidor desde el Portal: un repartidor desactivado ya no puede tomar entregas nuevas en el portal del repartidor, pero conserva las que ya entregó en su historial.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      active: z.boolean(),
    }),
    response: z.object({ courier: driverSchema }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const driver = await findDriver(ctx, args.id);
      if (!driver) throw new Error("Ese repartidor ya no está en la lista.");
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.drivers)
        .set({ active: args.active ? 1 : 0 })
        .where(eq(schema.drivers.id, args.id));
      ctx.invalidateQueries();
      const updated = await findDriver(ctx, args.id);
      if (!updated) throw new Error("No se pudo guardar el cambio.");
      return { courier: toDriver(updated) };
    },
  }),

  listAvailableDeliveries: defineAction({
    description:
      "Lista las entregas a domicilio que un repartidor puede tomar ahora: pedidos que la cocina ya marcó listos (etapa 2), con el pago en línea confirmado y todavía sin repartidor asignado, del más antiguo al más nuevo. Las entregas exprés nunca aparecen: las recoge el repartidor del socio externo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ orders: z.array(orderSchema) }),
    async handler(ctx, args) {
      await requireCourierAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.fulfillment, FULFILLMENT_DELIVERY),
            ne(schema.orders.deliveryMode, DELIVERY_MODE_EXPRESS),
            eq(schema.orders.stage, 2),
            eq(schema.orders.paymentStatus, "pagado"),
            isNull(schema.orders.courierId),
            isNull(schema.orders.cancelledAt),
          ),
        )
        .orderBy(asc(schema.orders.id));
      return { orders: await toOrdersPublic(ctx, rows) };
    },
  }),

  listCourierDeliveries: defineAction({
    description:
      "Lista las entregas de UN repartidor para su portal: las que tiene asignadas o en curso (va por ellas o va en camino) y las que ya entregó hoy, de la más reciente a la más antigua. Solo devuelve pedidos de ese repartidor.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      courierId: z.number().int().positive(),
    }),
    response: z.object({ orders: z.array(orderSchema) }),
    async handler(ctx, args) {
      await requireCourierAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.courierId, args.courierId))
        .orderBy(desc(schema.orders.id));
      const today = torontoDateString(new Date());
      const visible = rows.filter(
        (row) =>
          !row.cancelledAt &&
          (row.courierStatus !== COURIER_STATUS.DELIVERED ||
            (row.deliveredAt != null &&
              torontoDateString(row.deliveredAt) === today)),
      );
      return { orders: await toOrdersPublic(ctx, visible) };
    },
  }),

  claimDelivery: defineAction({
    description:
      "Un repartidor toma una entrega disponible y queda asignado a ella: solo funciona si el pedido sigue listo, pagado y sin repartidor (la asignación es atómica, así dos repartidores no pueden tomar la misma entrega), y si el repartidor está activo. Al asignarla, el servidor geocodifica el domicilio del cliente y guarda sus coordenadas como destino del mapa.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      courierId: z.number().int().positive(),
    }),
    response: z.object({ order: orderSchema }),
    privileged: [privileged.geocodeAddress],
    async handler(ctx, args) {
      await requireCourierAccess(ctx, args.staffToken);
      const driver = await findDriver(ctx, args.courierId);
      if (!driver) throw new Error("Ese repartidor ya no está en la lista.");
      if (driver.active !== 1) {
        throw new Error(
          "Este repartidor está desactivado y no puede tomar entregas. El dueño puede activarlo en el Portal.",
        );
      }
      const db = ctx.db<typeof schema>();
      // Asignación atómica: la actualización solo toca la fila si
      // sigue sin repartidor, lista y pagada; si otro repartidor la
      // tomó primero, no se actualiza nada.
      const updated = await db
        .update(schema.orders)
        .set({
          courierId: args.courierId,
          courierStatus: COURIER_STATUS.ASSIGNED,
          courierAssignedAt: new Date(),
        })
        .where(
          and(
            eq(schema.orders.id, args.orderId),
            eq(schema.orders.fulfillment, FULFILLMENT_DELIVERY),
            ne(schema.orders.deliveryMode, DELIVERY_MODE_EXPRESS),
            eq(schema.orders.stage, 2),
            eq(schema.orders.paymentStatus, "pagado"),
            isNull(schema.orders.courierId),
          ),
        )
        .returning();
      const row = updated[0];
      if (!row) {
        const current = await db
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.id, args.orderId))
          .limit(1);
        const existing = current[0];
        if (!existing) throw new Error("Ese pedido ya no existe.");
        if (existing.deliveryMode === DELIVERY_MODE_EXPRESS) {
          throw new Error(
            "Esta entrega es exprés: la recoge un repartidor externo y no se puede tomar desde el portal del repartidor.",
          );
        }
        if (existing.courierId != null) {
          throw new Error("Otro repartidor ya tomó esta entrega.");
        }
        throw new Error(
          "Esta entrega ya no está disponible para tomar. Actualiza la lista.",
        );
      }
      ctx.invalidateQueries();
      // Destino del mapa: se geocodifica el domicilio guardado en el
      // pedido. Es mejor esfuerzo: si no se encuentra, la entrega
      // sigue asignada y el seguimiento muestra la dirección sin mapa.
      let finalRow = row;
      if (finalRow.deliveryDestLat == null && finalRow.deliveryAddress) {
        try {
          const point = await ctx.executePrivileged(
            privileged.geocodeAddress,
            { address: finalRow.deliveryAddress + ", Canada" },
          );
          if (point.lat != null && point.lng != null) {
            await db
              .update(schema.orders)
              .set({
                deliveryDestLat: point.lat,
                deliveryDestLng: point.lng,
              })
              .where(eq(schema.orders.id, finalRow.id));
            finalRow = {
              ...finalRow,
              deliveryDestLat: point.lat,
              deliveryDestLng: point.lng,
            };
          }
        } catch {
          // Sin coordenadas: el mapa simplemente no se muestra.
        }
      }
      return { order: await toOrderPublic(ctx, finalRow) };
    },
  }),

  assignDelivery: defineAction({
    description:
      "La cocina asigna una entrega a domicilio a un repartidor concreto (o se la cambia a otro) sin esperar a que el repartidor la tome desde su portal: el pedido debe ser de entrega, estar pagado en línea y no ir todavía en camino ni entregado. El repartidor elegido ve la entrega en su portal y sigue el flujo normal (llegó → recogió → entregado); si la entrega cambia de repartidor, el avance y la ubicación del anterior se reinician.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      courierId: z.number().int().positive(),
    }),
    response: z.object({ order: orderSchema }),
    privileged: [privileged.geocodeAddress],
    async handler(ctx, args) {
      await requireKitchenAccess(ctx, args.staffToken);
      const driver = await findDriver(ctx, args.courierId);
      if (!driver) throw new Error("Ese repartidor ya no está en la lista.");
      if (driver.active !== 1) {
        throw new Error(
          "Ese repartidor está desactivado. Actívalo en Portal → Repartidores o elige a otro.",
        );
      }
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const existing = rows[0];
      if (!existing) throw new Error("Ese pedido ya no existe.");
      await assertKitchenBranchAccess(ctx, args.staffToken, existing.branch);
      if (existing.fulfillment !== FULFILLMENT_DELIVERY) {
        throw new Error(
          "Solo los pedidos de entrega a domicilio llevan repartidor.",
        );
      }
      if (existing.deliveryMode === DELIVERY_MODE_EXPRESS) {
        throw new Error(
          "Esta entrega es exprés: la recoge un repartidor externo, no se le asigna un repartidor propio.",
        );
      }
      if (existing.paymentStatus !== "pagado") {
        throw new Error(
          "Todavía no se puede asignar repartidor: la entrega a domicilio solo sale cuando el pago con tarjeta está confirmado.",
        );
      }
      if (
        existing.courierStatus === COURIER_STATUS.PICKED_UP ||
        existing.courierStatus === COURIER_STATUS.DELIVERED ||
        existing.stage >= DELIVERY_FINAL_STAGE
      ) {
        throw new Error(
          "Esta entrega ya salió con su repartidor y no se puede reasignar.",
        );
      }
      if (existing.courierId === args.courierId) {
        return { order: await toOrderPublic(ctx, existing) };
      }
      // Asignación atómica con las mismas condiciones comprobadas
      // arriba: si la entrega se movió en el ínterin (otro repartidor
      // la tomó, ya salió), la actualización no toca la fila.
      const updated = await db
        .update(schema.orders)
        .set({
          courierId: args.courierId,
          courierStatus: COURIER_STATUS.ASSIGNED,
          courierAssignedAt: new Date(),
          courierArrivedAt: null,
          courierPickedUpAt: null,
          deliveredAt: null,
          courierLat: null,
          courierLng: null,
          courierLocationAt: null,
          deliveryPhotoBlobKey: null,
          deliveryPhotoAt: null,
        })
        .where(
          and(
            eq(schema.orders.id, args.orderId),
            eq(schema.orders.fulfillment, FULFILLMENT_DELIVERY),
            eq(schema.orders.paymentStatus, "pagado"),
            ne(schema.orders.courierStatus, COURIER_STATUS.PICKED_UP),
            ne(schema.orders.courierStatus, COURIER_STATUS.DELIVERED),
            ne(schema.orders.stage, DELIVERY_FINAL_STAGE),
          ),
        )
        .returning();
      const row = updated[0];
      if (!row) {
        throw new Error(
          "No se pudo asignar la entrega. Actualiza el tablero y vuelve a intentarlo.",
        );
      }
      ctx.invalidateQueries();
      // Destino del mapa, igual que cuando el repartidor toma la
      // entrega: mejor esfuerzo, sin bloquear la asignación.
      let finalRow = row;
      if (finalRow.deliveryDestLat == null && finalRow.deliveryAddress) {
        try {
          const point = await ctx.executePrivileged(
            privileged.geocodeAddress,
            { address: finalRow.deliveryAddress + ", Canada" },
          );
          if (point.lat != null && point.lng != null) {
            await db
              .update(schema.orders)
              .set({
                deliveryDestLat: point.lat,
                deliveryDestLng: point.lng,
              })
              .where(eq(schema.orders.id, finalRow.id));
            finalRow = {
              ...finalRow,
              deliveryDestLat: point.lat,
              deliveryDestLng: point.lng,
            };
          }
        } catch {
          // Sin coordenadas: el mapa simplemente no se muestra.
        }
      }
      // Aviso push al repartidor asignado: su teléfono suena
      // aunque la pantalla esté bloqueada. Nunca detiene la
      // asignación.
      await notifyCouriersDeliveryPush(ctx, finalRow, args.courierId, true);
      return { order: await toOrderPublic(ctx, finalRow) };
    },
  }),

  setDeliveryStatus: defineAction({
    description:
      "El repartidor asignado avanza el estado de su entrega, en orden: paso 1 «Llegué al restaurante» (guarda la hora de llegada), paso 2 «Recogí el pedido» (guarda la hora y la entrega pasa a «en camino»: desde ahí el teléfono puede reportar la ubicación) y paso 3 «Entregado» (guarda la hora de entrega y el pedido pasa a su etapa final; exige que la foto de confirmación ya esté guardada con submitDeliveryPhoto, sin foto se rechaza). Solo el repartidor asignado a ese pedido puede avanzar su estado. Si el dueño conectó Twilio y encendió los avisos SMS, el paso 2 le manda solo al cliente el texto de que su pedido va en camino y el paso 3 el de que fue entregado.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      courierId: z.number().int().positive(),
      step: z.number().int().min(1).max(3),
    }),
    response: z.object({ order: orderSchema }),
    privileged: [privileged.geocodeAddress, privileged.twilioSendSms],
    async handler(ctx, args) {
      await requireCourierAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Ese pedido ya no existe.");
      if (row.courierId !== args.courierId) {
        throw new Error("Esta entrega no está asignada a ti.");
      }
      const now = new Date();
      let patch: Partial<OrderRow>;
      if (args.step === 1) {
        if (row.courierStatus !== COURIER_STATUS.ASSIGNED) {
          throw new Error(
            "Este paso ya pasó. Actualiza tus entregas para ver el estado actual.",
          );
        }
        patch = {
          courierStatus: COURIER_STATUS.ARRIVED,
          courierArrivedAt: now,
        };
      } else if (args.step === 2) {
        if (row.courierStatus !== COURIER_STATUS.ARRIVED) {
          throw new Error(
            row.courierStatus === COURIER_STATUS.ASSIGNED
              ? "Primero marca «Llegué al restaurante»."
              : "Este paso ya pasó. Actualiza tus entregas para ver el estado actual.",
          );
        }
        patch = {
          courierStatus: COURIER_STATUS.PICKED_UP,
          courierPickedUpAt: now,
        };
      } else {
        if (row.courierStatus !== COURIER_STATUS.PICKED_UP) {
          throw new Error(
            "Solo puedes marcar «Entregado» cuando ya recogiste el pedido y vas en camino.",
          );
        }
        if (!row.deliveryPhotoBlobKey) {
          throw new Error(
            "Antes de marcar «Entregado», toma la foto de confirmación de la entrega: es la prueba de que el pedido llegó.",
          );
        }
        patch = {
          courierStatus: COURIER_STATUS.DELIVERED,
          deliveredAt: now,
          stage: DELIVERY_FINAL_STAGE,
        };
      }
      await db
        .update(schema.orders)
        .set(patch)
        .where(eq(schema.orders.id, args.orderId));
      ctx.invalidateQueries();
      const updatedRows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      let updated = updatedRows[0] ?? { ...row, ...patch };
      // Al recoger, si el destino del mapa aún no se geocodificó (la
      // toma de la entrega no lo logró), se intenta una vez más.
      if (
        args.step === 2 &&
        updated.deliveryDestLat == null &&
        updated.deliveryAddress
      ) {
        try {
          const point = await ctx.executePrivileged(
            privileged.geocodeAddress,
            { address: updated.deliveryAddress + ", Canada" },
          );
          if (point.lat != null && point.lng != null) {
            await db
              .update(schema.orders)
              .set({
                deliveryDestLat: point.lat,
                deliveryDestLng: point.lng,
              })
              .where(eq(schema.orders.id, updated.id));
            updated = {
              ...updated,
              deliveryDestLat: point.lat,
              deliveryDestLng: point.lng,
            };
          }
        } catch {
          // Sin coordenadas: el seguimiento va sin mapa.
        }
      }
      // Avisos SMS automáticos del avance de la entrega (si el dueño
      // conectó Twilio y los encendió): al recoger, «tu pedido va en
      // camino»; al entregar, «tu pedido fue entregado». El paso 1
      // (llegó al restaurante) es interno y no avisa al cliente.
      if (args.step === 2) {
        const courierRows = await db
          .select()
          .from(schema.drivers)
          .where(eq(schema.drivers.id, args.courierId))
          .limit(1);
        await notifyOrderSms(
          ctx,
          updated,
          "en-camino",
          courierRows[0]?.name ?? null,
        );
      } else if (args.step === 3) {
        await notifyOrderSms(ctx, updated, "entregado");
        // Crédito Mariachi: la entrega se completó — la reserva se
        // asienta como gasto y lo ganado entra al saldo del cliente
        // (idempotente; nunca detiene la entrega).
        await settleCreditOnCompletion(ctx, updated);
      }
      return { order: await toOrderPublic(ctx, updated) };
    },
  }),

  submitDeliveryPhoto: defineAction({
    description:
      "El repartidor asignado sube la foto de confirmación de su entrega: la toma al llegar al domicilio, mientras la entrega va en camino (ya recogió el pedido), y queda guardada como prueba en el pedido; sin esta foto no puede marcar «Entregado». Recibe la imagen en base64 (JPEG, PNG o WebP, hasta unos 4 MB) y la guarda como archivo propio del pedido.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      courierId: z.number().int().positive(),
      image: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
      }),
    }),
    response: z.object({ order: orderSchema }),
    async handler(ctx, args) {
      await requireCourierAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Ese pedido ya no existe.");
      if (row.courierId !== args.courierId) {
        throw new Error("Esta entrega no está asignada a ti.");
      }
      if (row.courierStatus !== COURIER_STATUS.PICKED_UP) {
        throw new Error(
          "La foto de confirmación se toma al llegar al domicilio, cuando la entrega va en camino.",
        );
      }
      const extensions: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };
      const extension = extensions[args.image.mimeType];
      if (!extension) {
        throw new Error("Esa imagen no sirve: usa una foto JPG, PNG o WebP.");
      }
      const base64 = args.image.dataBase64.replace(
        /^data:[^;]+;base64,/,
        "",
      );
      let bytes: Uint8Array;
      try {
        const binary = atob(base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
      } catch {
        throw new Error("No se pudo leer esa imagen. Toma la foto de nuevo.");
      }
      if (bytes.length === 0 || bytes.length > 4_500_000) {
        throw new Error(
          "La foto es demasiado grande: usa una de menos de 4 MB.",
        );
      }
      // La clave lleva un tramo al azar (auditoría de seguridad
      // 2026-12-04): la foto se sirve por /files/ sin sesión (el
      // cliente la ve en su seguimiento), y con solo el id del
      // pedido y la hora aproximada la dirección era adivinable.
      const blobKey =
        "delivery-photos/" +
        row.id +
        "-" +
        Date.now().toString(36) +
        "-" +
        randomBytes(8).toString("hex") +
        "." +
        extension;
      await ctx.blobs.put(blobKey, bytes, {
        contentType: args.image.mimeType,
      });
      await db
        .update(schema.orders)
        .set({
          deliveryPhotoBlobKey: blobKey,
          deliveryPhotoAt: new Date(),
        })
        .where(eq(schema.orders.id, args.orderId));
      ctx.invalidateQueries();
      const updatedRows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const updated = updatedRows[0];
      if (!updated) throw new Error("No se pudo guardar la foto.");
      return { order: await toOrderPublic(ctx, updated) };
    },
  }),

  updateCourierLocation: defineAction({
    description:
      "El repartidor asignado reporta la ubicación de su teléfono mientras su entrega va en camino (ya recogió el pedido y aún no lo entrega): guarda la latitud, la longitud y la hora del reporte para que el cliente vea dónde va su pedido en el mapa. Fuera de ese momento, o si no es el repartidor asignado, se rechaza.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      courierId: z.number().int().positive(),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      await requireCourierAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Ese pedido ya no existe.");
      if (row.courierId !== args.courierId) {
        throw new Error("Esta entrega no está asignada a ti.");
      }
      if (row.courierStatus !== COURIER_STATUS.PICKED_UP) {
        throw new Error(
          "La ubicación solo se comparte mientras la entrega va en camino.",
        );
      }
      await db
        .update(schema.orders)
        .set({
          courierLat: args.lat,
          courierLng: args.lng,
          courierLocationAt: new Date(),
        })
        .where(eq(schema.orders.id, args.orderId));
      // Sin invalidateQueries: la ubicación se mueve cada pocos
      // segundos y no debe recargar las demás vistas.
      return { ok: true as const };
    },
  }),

  getSalesReport: defineAction({
    description:
      "Reporte de ventas para la contadora: suma los pedidos guardados de un día, una semana (lunes a domingo) o un mes en hora de Montréal, con el desglose de subtotal, envíos, TPS, TVQ, propinas y total, el detalle día por día, por sucursal y la lista de pedidos. Excluye los pagos en línea que nunca se confirmaron.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      period: z.enum(REPORT_PERIODS),
      anchor: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Elige una fecha válida."),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ report: salesReportSchema }),
    async handler(ctx, args): Promise<{ report: SalesReport }> {
      await requireAdminAccess(ctx, args.staffToken);
      return {
        report: await buildSalesReport(ctx, args.period, args.anchor, args.lang),
      };
    },
  }),

  getDemandForecast: defineAction({
    description:
      "Predicción de demanda para la cocina («Predicción de hoy» del Portal): con los pedidos de las últimas 8 semanas (sin contar hoy y sin los pagos en línea que nunca se confirmaron), promedia cuántos pedidos por hora y cuántas porciones de cada platillo esperar hoy — con los días del mismo día de la semana que hoy si hay al menos 4 de muestra; si no, con todos los días con pedidos — y dice con cuántos pedidos y días se calculó, para que se lea como la guía aproximada que es. Puede limitarse a una sucursal.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.string().min(1).max(120).optional(),
    }),
    response: z.object({ forecast: demandForecastSchema }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args): Promise<{ forecast: DemandForecast }> {
      await requireAdminAccess(ctx, args.staffToken);
      const branch =
        args.branch && (BRANCHES as readonly string[]).includes(args.branch)
          ? args.branch
          : undefined;
      return { forecast: await buildDemandForecast(ctx, branch) };
    },
  }),

  downloadSalesReportPdf: defineAction({
    description:
      "Genera el reporte de ventas del periodo (día, semana o mes en hora de Montréal) como un PDF listo para la contadora — resumen con el desglose de TPS y TVQ, detalle por día, por sucursal y por pedido — lo guarda como archivo propio y devuelve su nombre y los bytes del PDF en base64, para que la app lo entregue como archivo real con su nombre y tipo (el enlace del almacén de archivos se sirve aislado y sin nombre, y el teléfono no lo podía abrir).",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      period: z.enum(REPORT_PERIODS),
      anchor: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Elige una fecha válida."),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ fileName: z.string(), pdfBase64: z.string() }),
    privileged: [privileged.renderSalesReportPdf],
    async handler(
      ctx,
      args,
    ): Promise<{ fileName: string; pdfBase64: string }> {
      await requireAdminAccess(ctx, args.staffToken);
      const report = await buildSalesReport(
        ctx,
        args.period,
        args.anchor,
        args.lang,
      );
      const now = new Date();
      const generatedLabel =
        longDate(args.lang, torontoDateString(now)) +
        (args.lang === "fr" ? " à " : args.lang === "en" ? " at " : " a las ") +
        torontoTimeString(now);
      const pdf = await ctx.executePrivileged(
        privileged.renderSalesReportPdf,
        { report, generatedLabel, lang: args.lang },
      );
      // base64 → bytes, el mismo patrón que las fotos del menú.
      let bytes: Uint8Array;
      try {
        const binary = atob(pdf.base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
      } catch {
        throw new Error(
          "No se pudo generar el PDF del reporte. Inténtalo de nuevo.",
        );
      }
      if (bytes.length === 0) {
        throw new Error(
          "No se pudo generar el PDF del reporte. Inténtalo de nuevo.",
        );
      }
      const fileName = salesReportFileName(args.period, report);
      const blobKey = "reportes/" + fileName;
      await ctx.blobs.put(blobKey, bytes, { contentType: "application/pdf" });
      // Los bytes viajan en la respuesta: la app los convierte en un
      // archivo PDF de verdad (nombre .pdf y tipo application/pdf)
      // para descargar o guardar desde el menú de compartir. El
      // enlace del almacén (`ctx.blobs.getUrl`) se sirve con CSP
      // sandbox y una ruta sin nombre de archivo, así que el teléfono
      // guardaba algo que la app de Archivos no podía abrir.
      return { fileName, pdfBase64: pdf.base64 };
    },
  }),

  downloadMonthlyStatementPdf: defineAction({
    description:
      "Genera el relevé mensual (estilo Uber Eats, en francés, para la contadora) de UNA sucursal o del consolidado para el mes elegido, calculado en vivo desde los pedidos guardados con las mismas reglas del reporte de ventas: ventas brutas, ventas, TPS y TVQ por separado, propinas, remises por origen, reembolsos, la entrega Exprés cobrada a los clientes como dato informativo de traspaso (la factura Uber Direct, aparte) y total neto = ventas brutas menos reembolsos de artículos y de diferencias, con la tabla día por día. Sin comisión de Stripe: no aparece ni se deduce (corrección del dueño, formato v2). Devuelve el nombre del archivo, los bytes en base64 y las cifras.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
      branch: z.enum([...BRANCHES, STATEMENT_CONSOLIDATED_BRANCH]),
    }),
    response: z.object({
      fileName: z.string(),
      pdfBase64: z.string(),
      statementNumber: z.string(),
      figures: monthlyStatementFiguresSchema,
    }),
    privileged: [privileged.renderMonthlyStatementPdf],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const figures = await buildMonthlyStatementFigures(
        ctx,
        args.year,
        args.month,
        args.branch,
      );
      const pdfBase64 = await renderMonthlyStatementPdfBase64(
        ctx,
        args.year,
        args.month,
        args.branch,
        figures,
      );
      const bytes = base64ToBytes(pdfBase64);
      if (!bytes || bytes.length === 0) {
        throw new Error(
          "No se pudo generar el PDF del relevé. Inténtalo de nuevo.",
        );
      }
      const statementNumber = statementNumberFor(
        args.year,
        args.month,
        args.branch,
      );
      const fileName = statementNumber + ".pdf";
      await ctx.blobs.put("releves/descargas/" + fileName, bytes, {
        contentType: "application/pdf",
      });
      return { fileName, pdfBase64, statementNumber, figures };
    },
  }),

  listMonthlyStatements: defineAction({
    description:
      "Lista los relevés mensuales YA EMITIDOS (los que generó la rutina automática del día 1 o el botón de generar): mes, sucursal, número, cuándo se generó, el estado del correo y la foto de sus cifras, tal como se emitieron. También devuelve los destinatarios configurados para el correo mensual.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      statements: z.array(
        z.object({
          id: z.number(),
          year: z.number(),
          month: z.number(),
          branch: z.string(),
          statementNumber: z.string(),
          generatedAt: z.string(),
          formatVersion: z.number(),
          emailStatus: z.string(),
          emailDetail: z.string(),
          figures: monthlyStatementFiguresSchema,
        }),
      ),
      recipients: z.string(),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.monthlyStatements)
        .orderBy(
          desc(schema.monthlyStatements.year),
          desc(schema.monthlyStatements.month),
          asc(schema.monthlyStatements.branch),
        );
      const settings = await loadStatementSettings(ctx);
      return {
        statements: rows.map((row) => {
          let figures = emptyStatementFigures();
          try {
            const raw = JSON.parse(row.figuresJson) as Record<
              string,
              unknown
            >;
            // Foto de una versión anterior del formato (v1: traía
            // comisión de Stripe y costo Exprés): se lee con los
            // campos nuevos en cero para no romper la lista; el
            // barrido la reemite en la versión vigente.
            const parsed = monthlyStatementFiguresSchema.safeParse({
              ...raw,
              livraisonExpresFacturee:
                raw.livraisonExpresFacturee ?? 0,
              livraisonExpresCommandes:
                raw.livraisonExpresCommandes ?? 0,
              formatVersion: raw.formatVersion ?? row.formatVersion,
            });
            if (parsed.success) figures = parsed.data;
          } catch {
            // Foto ilegible: se muestran ceros, sin romper la lista.
          }
          return {
            id: row.id,
            year: row.year,
            month: row.month,
            branch: row.branch,
            statementNumber: row.statementNumber,
            generatedAt: row.generatedAt.toISOString(),
            formatVersion: row.formatVersion,
            emailStatus: row.emailStatus,
            emailDetail: row.emailDetail,
            figures,
          };
        }),
        recipients: settings.recipients,
      };
    },
  }),

  downloadStoredStatementPdf: defineAction({
    description:
      "Descarga el PDF de un relevé mensual YA EMITIDO, byte por byte como se generó: aunque después se editen pedidos, el documento emitido no cambia. Devuelve el nombre del archivo y los bytes en base64.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      statementId: z.number().int().positive(),
    }),
    response: z.object({ fileName: z.string(), pdfBase64: z.string() }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.monthlyStatements)
        .where(eq(schema.monthlyStatements.id, args.statementId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("No encontramos ese relevé.");
      const stored = await ctx.blobs.read(row.pdfBlobKey);
      if (!stored) {
        throw new Error("El PDF de ese relevé no está en el almacén.");
      }
      return {
        fileName: row.statementNumber + ".pdf",
        pdfBase64: Buffer.from(stored.bytes).toString("base64"),
      };
    },
  }),

  generateMonthlyStatements: defineAction({
    description:
      "Emite los relevés de un mes (las tres sucursales y el consolidado) y los manda por correo a los destinatarios configurados; sin mes, corre el barrido completo: emite los de todos los meses ya terminados que tengan pedidos y aún no tengan relevé (así corre también la rutina automática del día 1). Lo ya emitido con la versión vigente del formato no se duplica ni se toca; lo emitido con una versión ANTERIOR del formato se REEMITE (cifras y PDF reemplazados, correo reenviado). Devuelve los números creados o reemitidos en esta corrida y el total de relevés guardados.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      year: z.number().int().min(2020).max(2100).optional(),
      month: z.number().int().min(1).max(12).optional(),
    }),
    response: z.object({
      generated: z.array(z.string()),
      total: z.number(),
    }),
    privileged: [privileged.renderMonthlyStatementPdf],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      let generated: string[] = [];
      if (args.year != null && args.month != null) {
        generated = await generateStatementsForMonth(
          ctx,
          args.year,
          args.month,
        );
      } else {
        generated = await runMonthlyStatementsAutomation(ctx);
      }
      const db = ctx.db<typeof schema>();
      const all = await db
        .select({ id: schema.monthlyStatements.id })
        .from(schema.monthlyStatements);
      return { generated, total: all.length };
    },
  }),

  setStatementEmailRecipients: defineAction({
    description:
      "Guarda los correos que reciben los relevés mensuales automáticos (separados por comas; por defecto el del restaurante). Cada correo se valida antes de guardar.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      recipients: z.string().min(1).max(600),
    }),
    response: z.object({ recipients: z.string() }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const emails = args.recipients
        .split(/[,;\n]/)
        .map((email) => email.trim())
        .filter((email) => email.length > 0);
      if (emails.length === 0) {
        throw new Error("Escribe al menos un correo.");
      }
      for (const email of emails) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new Error(
            "Hay un correo que no se ve válido: " + email,
          );
        }
      }
      const joined = emails.join(", ");
      const db = ctx.db<typeof schema>();
      const settings = await loadStatementSettings(ctx);
      await db
        .update(schema.statementSettings)
        .set({ recipients: joined, updatedAt: new Date() })
        .where(eq(schema.statementSettings.id, settings.id));
      return { recipients: joined };
    },
  }),

  setOrderAdminFlags: defineAction({
    description:
      "Marca o desmarca un pedido como PRUEBA (orders.is_test: el cierre mensual lo excluye de las ventas y lo cuenta como excluido, sin borrarlo) y/o como «también registrado en Clover» (orders.also_in_clover: no hay conexión con Clover; la marca es manual y el cierre cuenta la venta una sola vez). Solo administración.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      orderId: z.number().int().positive(),
      isTest: z.boolean().optional(),
      alsoInClover: z.boolean().optional(),
    }),
    response: z.object({
      orderId: z.number(),
      isTest: z.boolean(),
      alsoInClover: z.boolean(),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const order = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .get();
      if (!order) throw new Error("No encontramos ese pedido.");
      const patch: { isTest?: number; alsoInClover?: number } = {};
      if (args.isTest !== undefined) patch.isTest = args.isTest ? 1 : 0;
      if (args.alsoInClover !== undefined) {
        patch.alsoInClover = args.alsoInClover ? 1 : 0;
      }
      if (Object.keys(patch).length > 0) {
        await db
          .update(schema.orders)
          .set(patch)
          .where(eq(schema.orders.id, args.orderId));
      }
      const updated = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .get();
      return {
        orderId: args.orderId,
        isTest: updated?.isTest === 1,
        alsoInClover: updated?.alsoInClover === 1,
      };
    },
  }),

  getClosingConfig: defineAction({
    description:
      "Lee la configuración de empresas (razones sociales) del cierre mensual: nombre legal, NEQ, números TPS/TVQ, dirección y las sucursales asignadas a cada una. Si aún no existe ninguna, crea la empresa por defecto con las tres sucursales actuales y los números VACÍOS (se muestran «Non configuré»; nunca se inventan).",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      companies: z.array(
        z.object({
          id: z.number(),
          legalName: z.string(),
          neq: z.string(),
          tpsNumber: z.string(),
          tvqNumber: z.string(),
          address: z.string(),
          branches: z.array(z.string()),
        }),
      ),
      allBranches: z.array(z.string()),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const { companies, branchesByCompany } =
        await ensureClosingCompanies(ctx);
      return {
        companies: companies.map((company) => ({
          id: company.id,
          legalName: company.legalName,
          neq: company.neq,
          tpsNumber: company.tpsNumber,
          tvqNumber: company.tvqNumber,
          address: company.address,
          branches: branchesByCompany.get(company.id) ?? [],
        })),
        allBranches: [...BRANCHES],
      };
    },
  }),

  saveClosingCompany: defineAction({
    description:
      "Crea o actualiza una empresa del cierre mensual (razón social, NEQ, TPS, TVQ, dirección) y le asigna sus sucursales: cada sucursal pertenece a UNA sola empresa, así que asignarla aquí la quita de la empresa anterior.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      companyId: z.number().int().positive().optional(),
      legalName: z.string().trim().min(1).max(200),
      neq: z.string().trim().max(40).default(""),
      tpsNumber: z.string().trim().max(40).default(""),
      tvqNumber: z.string().trim().max(40).default(""),
      address: z.string().trim().max(300).default(""),
      branches: z.array(z.string().min(1).max(120)).max(20).default([]),
    }),
    response: z.object({ companyId: z.number() }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const branches = [...new Set(args.branches)].filter((branch) =>
        (BRANCHES as readonly string[]).includes(branch),
      );
      let companyId = args.companyId ?? null;
      if (companyId != null) {
        const existing = await db
          .select()
          .from(schema.companies)
          .where(eq(schema.companies.id, companyId))
          .get();
        if (!existing) throw new Error("Empresa no encontrada.");
        await db
          .update(schema.companies)
          .set({
            legalName: args.legalName,
            neq: args.neq,
            tpsNumber: args.tpsNumber,
            tvqNumber: args.tvqNumber,
            address: args.address,
          })
          .where(eq(schema.companies.id, companyId));
      } else {
        const inserted = await db
          .insert(schema.companies)
          .values({
            legalName: args.legalName,
            neq: args.neq,
            tpsNumber: args.tpsNumber,
            tvqNumber: args.tvqNumber,
            address: args.address,
          })
          .returning({ id: schema.companies.id });
        companyId = inserted[0]!.id;
      }
      // Reasignación: la sucursal queda solo en esta empresa.
      await db
        .delete(schema.companyBranches)
        .where(eq(schema.companyBranches.companyId, companyId));
      for (const branch of branches) {
        await db
          .delete(schema.companyBranches)
          .where(eq(schema.companyBranches.branch, branch));
        await db
          .insert(schema.companyBranches)
          .values({ companyId, branch });
      }
      return { companyId };
    },
  }),

  deleteClosingCompany: defineAction({
    description:
      "Borra una empresa del cierre mensual que aún no tenga cierres generados (si los tiene, se niega: los documentos emitidos no se tocan). Sus sucursales quedan sin asignar hasta que otra empresa las tome.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      companyId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const closings = await db
        .select({ id: schema.monthlyClosings.id })
        .from(schema.monthlyClosings)
        .where(eq(schema.monthlyClosings.companyId, args.companyId))
        .limit(1);
      if (closings.length > 0) {
        throw new Error(
          "Esa empresa ya tiene cierres generados: no se puede borrar.",
        );
      }
      await db
        .delete(schema.companyBranches)
        .where(eq(schema.companyBranches.companyId, args.companyId));
      await db
        .delete(schema.companies)
        .where(eq(schema.companies.id, args.companyId));
      return { ok: true as const };
    },
  }),

  getClosingPreview: defineAction({
    description:
      "Arma la VISTA PREVIA del cierre mensual de una empresa y un alcance (sucursal o «Consolidado»): sincroniza primero las comisiones y transferencias de Stripe que falten y devuelve las cifras completas, la lista «À réviser» con cada pendiente y su motivo, y la foto de la empresa aplicada (los pedidos no guardan la razón social: se asigna por la configuración vigente y así se declara). No guarda nada.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
      companyId: z.number().int().positive(),
      branch: z.string().min(1).max(120),
    }),
    response: z.object({
      closingNumber: z.string(),
      periodStart: z.string(),
      periodEnd: z.string(),
      provisional: z.boolean(),
      figures: closingFiguresSchema,
      reviewItems: z.array(closingReviewItemSchema),
      snapshot: z.object({
        companyId: z.number(),
        legalName: z.string(),
        neq: z.string(),
        tpsNumber: z.string(),
        tvqNumber: z.string(),
        address: z.string(),
        branches: z.array(z.string()),
        scopeBranches: z.array(z.string()),
        assignedByConfig: z.boolean(),
      }),
    }),
    privileged: [privileged.stripeGetChargeSettlement, privileged.stripeListPayouts],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const { companies, branchesByCompany } =
        await ensureClosingCompanies(ctx);
      const company = companies.find((c) => c.id === args.companyId);
      if (!company) throw new Error("Empresa no encontrada.");
      const companyBranches = branchesByCompany.get(company.id) ?? [];
      const scopeBranches =
        args.branch === CLOSING_CONSOLIDATED_BRANCH
          ? companyBranches
          : [args.branch];
      const sync = await syncClosingStripeData(ctx, {
        year: args.year,
        month: args.month,
        branches: scopeBranches,
      });
      const data = await buildClosingData(ctx, {
        year: args.year,
        month: args.month,
        company,
        companyBranches,
        branch: args.branch,
        stripeAvailable: sync.available,
      });
      return {
        closingNumber: closingNumberFor(args.year, args.month, args.branch),
        periodStart: data.periodStart,
        periodEnd: data.periodEnd,
        provisional: data.figures.provisoire,
        figures: data.figures,
        reviewItems: data.reviewItems,
        snapshot: data.snapshot,
      };
    },
  }),

  downloadClosingPdf: defineAction({
    description:
      "Descarga el PDF resumen del cierre mensual (vista en vivo, sin guardar versión): primera página con las 8 secciones, el conteo de pendientes y el gran total «Total facturé aux clients»; si falta algo, el documento sale marcado «Provisoire».",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
      companyId: z.number().int().positive(),
      branch: z.string().min(1).max(120),
    }),
    response: z.object({ fileName: z.string(), pdfBase64: z.string() }),
    privileged: [
      privileged.renderClosingPdf,
      privileged.stripeGetChargeSettlement,
      privileged.stripeListPayouts,
    ],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const { companies, branchesByCompany } =
        await ensureClosingCompanies(ctx);
      const company = companies.find((c) => c.id === args.companyId);
      if (!company) throw new Error("Empresa no encontrada.");
      const companyBranches = branchesByCompany.get(company.id) ?? [];
      const scopeBranches =
        args.branch === CLOSING_CONSOLIDATED_BRANCH
          ? companyBranches
          : [args.branch];
      const sync = await syncClosingStripeData(ctx, {
        year: args.year,
        month: args.month,
        branches: scopeBranches,
      });
      const data = await buildClosingData(ctx, {
        year: args.year,
        month: args.month,
        company,
        companyBranches,
        branch: args.branch,
        stripeAvailable: sync.available,
      });
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ version: schema.monthlyClosings.version })
        .from(schema.monthlyClosings)
        .where(
          and(
            eq(schema.monthlyClosings.year, args.year),
            eq(schema.monthlyClosings.month, args.month),
            eq(schema.monthlyClosings.companyId, company.id),
            eq(schema.monthlyClosings.branch, args.branch),
          ),
        );
      const version =
        existing.reduce((max, row) => Math.max(max, row.version), 0) + 1;
      const closingNumber = closingNumberFor(
        args.year,
        args.month,
        args.branch,
      );
      const pdf = await renderClosingPdf(
        ctx,
        closingPdfArgs(data, {
          closingNumber,
          version,
          statusLabel: "Brouillon",
          generatedAt: Date.now(),
          company,
          branch: args.branch,
        }),
      );
      return { fileName: closingNumber + ".pdf", pdfBase64: pdf.dataBase64 };
    },
  }),

  downloadClosingExcel: defineAction({
    description:
      "Descarga el Excel del detalle del cierre mensual (vista en vivo, sin guardar versión): hojas Résumé, Commandes, Livraisons, Remboursements et ajustements, Encaissements et dépôts, Crédits Mariachi y À réviser, con las mismas cifras del PDF.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
      companyId: z.number().int().positive(),
      branch: z.string().min(1).max(120),
    }),
    response: z.object({ fileName: z.string(), xlsxBase64: z.string() }),
    privileged: [
      privileged.renderClosingWorkbook,
      privileged.stripeGetChargeSettlement,
      privileged.stripeListPayouts,
    ],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const { companies, branchesByCompany } =
        await ensureClosingCompanies(ctx);
      const company = companies.find((c) => c.id === args.companyId);
      if (!company) throw new Error("Empresa no encontrada.");
      const companyBranches = branchesByCompany.get(company.id) ?? [];
      const scopeBranches =
        args.branch === CLOSING_CONSOLIDATED_BRANCH
          ? companyBranches
          : [args.branch];
      const sync = await syncClosingStripeData(ctx, {
        year: args.year,
        month: args.month,
        branches: scopeBranches,
      });
      const data = await buildClosingData(ctx, {
        year: args.year,
        month: args.month,
        company,
        companyBranches,
        branch: args.branch,
        stripeAvailable: sync.available,
      });
      const workbook = await renderClosingWorkbook(ctx, {
        sheets: [
          { name: "Résumé", rows: data.sheets.resume },
          { name: "Commandes", rows: data.sheets.commandes },
          { name: "Livraisons", rows: data.sheets.livraisons },
          {
            name: "Remboursements et ajustements",
            rows: data.sheets.remboursements,
          },
          {
            name: "Encaissements et dépôts",
            rows: data.sheets.encaissements,
          },
          { name: "Crédits Mariachi", rows: data.sheets.credits },
          { name: "À réviser", rows: data.sheets.aReviser },
        ],
      });
      const closingNumber = closingNumberFor(
        args.year,
        args.month,
        args.branch,
      );
      return {
        fileName: closingNumber + ".xlsx",
        xlsxBase64: workbook.dataBase64,
      };
    },
  }),

  generateClosing: defineAction({
    description:
      "Genera y GUARDA una versión nueva e inmutable del cierre mensual (foto de cifras + PDF + Excel como blobs; ninguna versión se sobrescribe). Sin sucursal, genera todas las de la empresa más el consolidado. Si ya existe una versión APROBADA del alcance, exige el motivo del ajuste y lo deja registrado en el diario de la versión aprobada.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
      companyId: z.number().int().positive(),
      branch: z.string().min(1).max(120).optional(),
      reason: z.string().trim().max(500).optional(),
    }),
    response: z.object({
      generated: z.array(
        z.object({
          branch: z.string(),
          closingId: z.number(),
          version: z.number(),
          provisoire: z.boolean(),
          closingNumber: z.string(),
        }),
      ),
    }),
    privileged: [
      privileged.renderClosingPdf,
      privileged.renderClosingWorkbook,
      privileged.stripeGetChargeSettlement,
      privileged.stripeListPayouts,
    ],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const actor = args.staffToken
        ? ((await findStaffBySession(ctx, args.staffToken))?.username ?? "")
        : "";
      const { branchesByCompany } = await ensureClosingCompanies(ctx);
      const companyBranches = branchesByCompany.get(args.companyId) ?? [];
      const scopes = args.branch
        ? [args.branch]
        : [...companyBranches, CLOSING_CONSOLIDATED_BRANCH];
      const generated = [];
      for (const branch of scopes) {
        const result = await generateClosingVersion(ctx, {
          year: args.year,
          month: args.month,
          companyId: args.companyId,
          branch,
          actor,
          reason: args.reason,
        });
        generated.push({ branch, ...result, provisoire: result.provisoire });
      }
      return { generated };
    },
  }),

  listClosings: defineAction({
    description:
      "Lista las versiones guardadas de cierres mensuales (más recientes primero) con su estado (borrador/aprobado), si son provisionales, su foto de cifras y su diario de ajustes (motivos registrados al regenerar tras una aprobación).",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      closings: z.array(
        z.object({
          id: z.number(),
          year: z.number(),
          month: z.number(),
          companyId: z.number(),
          companyName: z.string(),
          branch: z.string(),
          version: z.number(),
          status: z.string(),
          provisional: z.boolean(),
          closingNumber: z.string(),
          generatedAt: z.string(),
          generatedBy: z.string(),
          approvedAt: z.string().nullable(),
          approvedBy: z.string().nullable(),
          figures: closingFiguresSchema.optional(),
          adjustments: z.array(
            z.object({
              id: z.number(),
              reason: z.string(),
              actor: z.string(),
              createdAt: z.string(),
            }),
          ),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.monthlyClosings)
        .orderBy(
          desc(schema.monthlyClosings.year),
          desc(schema.monthlyClosings.month),
          asc(schema.monthlyClosings.branch),
          desc(schema.monthlyClosings.version),
        );
      const { companies } = await ensureClosingCompanies(ctx);
      const companyName = new Map(companies.map((c) => [c.id, c.legalName]));
      const adjustmentRows = await db
        .select()
        .from(schema.closingAdjustments)
        .orderBy(asc(schema.closingAdjustments.createdAt));
      const adjustmentsByClosing = new Map<number, typeof adjustmentRows>();
      for (const adj of adjustmentRows) {
        const list = adjustmentsByClosing.get(adj.closingId) ?? [];
        list.push(adj);
        adjustmentsByClosing.set(adj.closingId, list);
      }
      return {
        closings: rows.map((row) => {
          let figures: z.infer<typeof closingFiguresSchema> | undefined;
          try {
            const parsed = closingFiguresSchema.safeParse(
              JSON.parse(row.figuresJson),
            );
            if (parsed.success) figures = parsed.data;
          } catch {
            // Foto ilegible: la versión se lista igual, sin cifras.
          }
          return {
            id: row.id,
            year: row.year,
            month: row.month,
            companyId: row.companyId,
            companyName: companyName.get(row.companyId) ?? "",
            branch: row.branch,
            version: row.version,
            status: row.status,
            provisional: row.provisional === 1,
            closingNumber: row.closingNumber,
            generatedAt: new Date(row.generatedAt).toISOString(),
            generatedBy: "",
            approvedAt:
              row.approvedAt != null
                ? new Date(row.approvedAt).toISOString()
                : null,
            approvedBy: row.approvedBy,
            figures,
            adjustments: (
              adjustmentsByClosing.get(row.id) ?? []
            ).map((adj) => ({
              id: adj.id,
              reason: adj.reason,
              actor: adj.actor,
              createdAt: new Date(adj.createdAt).toISOString(),
            })),
          };
        }),
      };
    },
  }),

  downloadStoredClosingFile: defineAction({
    description:
      "Descarga el PDF o el Excel de una versión de cierre YA GENERADA, byte por byte como se guardó: las versiones son inmutables y la aprobada se conserva para siempre.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      closingId: z.number().int().positive(),
      kind: z.enum(["pdf", "xlsx"]),
    }),
    response: z.object({ fileName: z.string(), dataBase64: z.string() }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const row = await db
        .select()
        .from(schema.monthlyClosings)
        .where(eq(schema.monthlyClosings.id, args.closingId))
        .get();
      if (!row) throw new Error("No encontramos ese cierre.");
      const key = args.kind === "pdf" ? row.pdfBlobKey : row.xlsxBlobKey;
      const stored = await ctx.blobs.read(key);
      if (!stored) {
        throw new Error("El archivo de ese cierre no está en el almacén.");
      }
      return {
        fileName:
          row.closingNumber + "-v" + row.version + "." + args.kind,
        dataBase64: Buffer.from(stored.bytes).toString("base64"),
      };
    },
  }),

  approveClosing: defineAction({
    description:
      "Aprueba una versión del cierre mensual: queda marcada «approuve» con fecha y responsable, y se conserva para siempre. Regenerar después exige motivo y crea una versión nueva, sin tocar la aprobada.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      closingId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const actor = args.staffToken
        ? ((await findStaffBySession(ctx, args.staffToken))?.username ?? "")
        : "";
      const db = ctx.db<typeof schema>();
      const row = await db
        .select()
        .from(schema.monthlyClosings)
        .where(eq(schema.monthlyClosings.id, args.closingId))
        .get();
      if (!row) throw new Error("No encontramos ese cierre.");
      await db
        .update(schema.monthlyClosings)
        .set({
          status: "approuve",
          approvedAt: new Date(),
          approvedBy: actor,
        })
        .where(eq(schema.monthlyClosings.id, args.closingId));
      return { ok: true as const };
    },
  }),

  attachUberInvoice: defineAction({
    description:
      "Adjunta una factura de Uber Direct: referencia, nombre al que viene dirigida (razón social en la factura), empresa, período, totales y el archivo original (PDF o imagen) guardado como blob. Puede traer sus cargos ya capturados; cada cargo se liga solo a su pedido por el id de entrega de Uber cuando coincide. La factura queda «à réviser» si los cargos no suman su total o si viene a otro nombre que el de la empresa.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      reference: z.string().trim().min(1).max(120),
      issuerName: z.string().trim().max(200).default(""),
      companyId: z.number().int().positive().optional(),
      periodStart: z.string().max(10).default(""),
      periodEnd: z.string().max(10).default(""),
      totalCents: z.number().int().min(0),
      taxCents: z.number().int().min(0).default(0),
      fileBase64: z.string().max(14_000_000).optional(),
      fileName: z.string().trim().max(160).default(""),
      charges: z
        .array(
          z.object({
            deliveryId: z.string().trim().max(120).default(""),
            description: z.string().trim().max(300).default(""),
            amountCents: z.number().int(),
            taxCents: z.number().int().min(0).default(0),
            chargeType: z
              .enum(["livraison", "annulation", "ajustement"])
              .default("livraison"),
            orderId: z.number().int().positive().optional(),
          }),
        )
        .max(500)
        .optional(),
    }),
    response: z.object({ invoiceId: z.number(), status: z.string() }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.uberInvoices)
        .where(eq(schema.uberInvoices.reference, args.reference))
        .get();
      if (existing) {
        throw new Error(
          "Ya existe una factura con esa referencia: no se duplica.",
        );
      }
      let fileBlobKey: string | null = null;
      if (args.fileBase64) {
        const ext =
          args.fileName.includes(".")
            ? args.fileName.slice(args.fileName.lastIndexOf("."))
            : ".pdf";
        fileBlobKey =
          "uber-invoices/" +
          args.reference.replace(/[^a-zA-Z0-9_-]+/g, "_") +
          "-" +
          Date.now() +
          ext;
        await ctx.blobs.put(
          fileBlobKey,
          Buffer.from(args.fileBase64, "base64"),
          {
            contentType:
              ext.toLowerCase() === ".pdf"
                ? "application/pdf"
                : "application/octet-stream",
          },
        );
      }
      const inserted = await db
        .insert(schema.uberInvoices)
        .values({
          reference: args.reference,
          issuerName: args.issuerName,
          companyId: args.companyId ?? null,
          periodStart: args.periodStart,
          periodEnd: args.periodEnd,
          totalCents: args.totalCents,
          taxCents: args.taxCents,
          fileBlobKey,
          fileName: args.fileName,
          source: "manuel",
          status: "ok",
          reviewReason: "",
        })
        .returning({ id: schema.uberInvoices.id });
      const invoiceId = inserted[0]!.id;
      for (const charge of args.charges ?? []) {
        let orderId = charge.orderId ?? null;
        if (orderId == null && charge.deliveryId) {
          const order = await db
            .select()
            .from(schema.orders)
            .where(eq(schema.orders.uberDeliveryId, charge.deliveryId))
            .get();
          orderId = order?.id ?? null;
        }
        await db.insert(schema.uberInvoiceCharges).values({
          invoiceId,
          fingerprint: closingFingerprint([
            charge.deliveryId,
            charge.chargeType,
            String(charge.amountCents),
            String(charge.taxCents),
            charge.description,
          ]),
          uberDeliveryId: charge.deliveryId,
          description: charge.description,
          chargeType: charge.chargeType,
          amountCents: charge.amountCents,
          taxCents: charge.taxCents,
          orderId,
        });
      }
      await refreshUberInvoiceStatus(ctx, invoiceId);
      const refreshed = await db
        .select()
        .from(schema.uberInvoices)
        .where(eq(schema.uberInvoices.id, invoiceId))
        .get();
      return { invoiceId, status: refreshed?.status ?? "ok" };
    },
  }),

  importUberCsv: defineAction({
    description:
      "Importa un CSV de Uber Direct: detecta las columnas por el encabezado (id de entrega, monto, taxes, tipo, descripción), crea la factura por su referencia si no existe y agrega los cargos SIN duplicar (huella por cargo: reimportar el mismo archivo no crea nada nuevo). Cada cargo se liga solo a su pedido por el id de entrega; los que no coinciden quedan para enlace manual.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      csvText: z.string().min(1).max(4_000_000),
      reference: z.string().trim().max(120).optional(),
      issuerName: z.string().trim().max(200).default(""),
      companyId: z.number().int().positive().optional(),
    }),
    response: z.object({
      invoiceId: z.number(),
      created: z.number(),
      duplicates: z.number(),
      linked: z.number(),
      unlinked: z.number(),
      status: z.string(),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const charges = parseUberCsvCharges(args.csvText);
      if (charges.length === 0) {
        throw new Error(
          "No se pudo leer ningún cargo del CSV: revisa que traiga encabezados y montos.",
        );
      }
      const reference =
        args.reference ??
        "CSV-" + closingFingerprint([args.csvText.slice(0, 4000)]);
      return await importUberCharges(ctx, {
        reference,
        issuerName: args.issuerName,
        companyId: args.companyId ?? null,
        charges,
      });
    },
  }),

  listUberInvoices: defineAction({
    description:
      "Lista las facturas de Uber Direct guardadas con sus cargos: cuáles están ligados a un pedido (por código) y cuáles esperan enlace manual, y el estado «à réviser» con su motivo cuando los cargos no suman el total o la factura viene a otro nombre.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      invoices: z.array(
        z.object({
          id: z.number(),
          reference: z.string(),
          issuerName: z.string(),
          companyId: z.number().nullable(),
          periodStart: z.string(),
          periodEnd: z.string(),
          totalCents: z.number(),
          taxCents: z.number(),
          fileName: z.string(),
          hasFile: z.boolean(),
          source: z.string(),
          status: z.string(),
          reviewReason: z.string(),
          charges: z.array(
            z.object({
              id: z.number(),
              uberDeliveryId: z.string(),
              description: z.string(),
              chargeType: z.string(),
              amountCents: z.number(),
              taxCents: z.number(),
              orderId: z.number().nullable(),
              orderCode: z.string().nullable(),
            }),
          ),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const invoices = await db
        .select()
        .from(schema.uberInvoices)
        .orderBy(desc(schema.uberInvoices.id));
      const charges = await db.select().from(schema.uberInvoiceCharges);
      const orderIds = [
        ...new Set(
          charges
            .map((ch) => ch.orderId)
            .filter((id): id is number => id != null),
        ),
      ];
      const codeById = new Map<number, string | null>();
      if (orderIds.length > 0) {
        const orders = await db
          .select({ id: schema.orders.id, code: schema.orders.code })
          .from(schema.orders)
          .where(inArray(schema.orders.id, orderIds));
        for (const order of orders) codeById.set(order.id, order.code);
      }
      return {
        invoices: invoices.map((inv) => ({
          id: inv.id,
          reference: inv.reference,
          issuerName: inv.issuerName,
          companyId: inv.companyId,
          periodStart: inv.periodStart,
          periodEnd: inv.periodEnd,
          totalCents: inv.totalCents,
          taxCents: inv.taxCents,
          fileName: inv.fileName ?? "",
          hasFile: inv.fileBlobKey != null,
          source: inv.source,
          status: inv.status,
          reviewReason: inv.reviewReason,
          charges: charges
            .filter((ch) => ch.invoiceId === inv.id)
            .map((ch) => ({
              id: ch.id,
              uberDeliveryId: ch.uberDeliveryId ?? "",
              description: ch.description,
              chargeType: ch.chargeType,
              amountCents: ch.amountCents,
              taxCents: ch.taxCents,
              orderId: ch.orderId,
              orderCode:
                ch.orderId != null ? (codeById.get(ch.orderId) ?? null) : null,
            })),
        })),
      };
    },
  }),

  linkUberCharge: defineAction({
    description:
      "Liga manualmente un cargo de una factura de Uber a su pedido (la lista de pendientes del cierre): el costo final de esa entrega pasa a contar como confirmado en el cierre.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      chargeId: z.number().int().positive(),
      orderId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const charge = await db
        .select()
        .from(schema.uberInvoiceCharges)
        .where(eq(schema.uberInvoiceCharges.id, args.chargeId))
        .get();
      if (!charge) throw new Error("Cargo no encontrado.");
      const order = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.orderId))
        .get();
      if (!order) throw new Error("Pedido no encontrado.");
      await db
        .update(schema.uberInvoiceCharges)
        .set({ orderId: args.orderId })
        .where(eq(schema.uberInvoiceCharges.id, args.chargeId));
      return { ok: true as const };
    },
  }),

  addDeliveryExpense: defineAction({
    description:
      "Registra un gasto de reparto propio: por defecto la NÓMINA del período (sucursal, fechas, monto, nota «paie des livreurs», comprobante opcional) que se cuenta UNA sola vez en el cierre; si trae un pedido, es un pago por entrega ligado a ese pedido con su comprobante. La repartición por pedido que muestra el Excel es solo «estimé» y nunca duplica la nómina.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      branch: z.string().min(1).max(120),
      periodStart: z.string().min(10).max(10),
      periodEnd: z.string().min(10).max(10),
      amountCents: z.number().int().positive(),
      orderId: z.number().int().positive().optional(),
      note: z.string().trim().max(300).default(""),
      proofBase64: z.string().max(14_000_000).optional(),
      proofName: z.string().trim().max(160).default(""),
    }),
    response: z.object({ expenseId: z.number() }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const actor = args.staffToken
        ? ((await findStaffBySession(ctx, args.staffToken))?.username ?? "")
        : "";
      const db = ctx.db<typeof schema>();
      let proofBlobKey: string | null = null;
      if (args.proofBase64) {
        const ext =
          args.proofName.includes(".")
            ? args.proofName.slice(args.proofName.lastIndexOf("."))
            : ".bin";
        proofBlobKey =
          "delivery-proofs/" + Date.now() + "-" + args.branch.length + ext;
        await ctx.blobs.put(
          proofBlobKey,
          Buffer.from(args.proofBase64, "base64"),
          { contentType: "application/octet-stream" },
        );
      }
      const inserted = await db
        .insert(schema.deliveryExpenses)
        .values({
          branch: args.branch,
          companyId: null,
          periodStart: args.periodStart,
          periodEnd: args.periodEnd,
          amountCents: args.amountCents,
          orderId: args.orderId ?? null,
          proofBlobKey,
          proofName: args.proofName,
          note: args.note,
          createdBy: actor,
        })
        .returning({ id: schema.deliveryExpenses.id });
      return { expenseId: inserted[0]!.id };
    },
  }),

  listDeliveryExpenses: defineAction({
    description:
      "Lista los gastos de reparto propio registrados (nóminas por período y pagos por entrega), con su sucursal, fechas, monto y si traen comprobante.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      expenses: z.array(
        z.object({
          id: z.number(),
          branch: z.string(),
          periodStart: z.string(),
          periodEnd: z.string(),
          amountCents: z.number(),
          orderId: z.number().nullable(),
          orderCode: z.string().nullable(),
          note: z.string(),
          hasProof: z.boolean(),
          createdBy: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.deliveryExpenses)
        .orderBy(desc(schema.deliveryExpenses.id));
      const orderIds = [
        ...new Set(
          rows
            .map((row) => row.orderId)
            .filter((id): id is number => id != null),
        ),
      ];
      const codeById = new Map<number, string | null>();
      if (orderIds.length > 0) {
        const orders = await db
          .select({ id: schema.orders.id, code: schema.orders.code })
          .from(schema.orders)
          .where(inArray(schema.orders.id, orderIds));
        for (const order of orders) codeById.set(order.id, order.code);
      }
      return {
        expenses: rows.map((row) => ({
          id: row.id,
          branch: row.branch,
          periodStart: row.periodStart,
          periodEnd: row.periodEnd,
          amountCents: row.amountCents,
          orderId: row.orderId,
          orderCode:
            row.orderId != null ? (codeById.get(row.orderId) ?? null) : null,
          note: row.note,
          hasProof: row.proofBlobKey != null,
          createdBy: row.createdBy,
        })),
      };
    },
  }),

  deleteDeliveryExpense: defineAction({
    description:
      "Borra un registro de gasto de reparto propio capturado por error (los cierres ya generados no cambian: guardan su propia foto).",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      expenseId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.deliveryExpenses)
        .where(eq(schema.deliveryExpenses.id, args.expenseId));
      return { ok: true as const };
    },
  }),

  listClosingPayouts: defineAction({
    description:
      "Lista las transferencias de Stripe (payouts) enviadas en el mes, con su fecha de envío, la de llegada estimada y si el depósito ya fue confirmado en el banco: «transfert envoyé» no es «dépôt confirmé» hasta que alguien lo confirma aquí.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
    }),
    response: z.object({
      payouts: z.array(
        z.object({
          ledgerId: z.number(),
          stripePayoutId: z.string().nullable(),
          amountCents: z.number(),
          transferDate: z.string(),
          depositDate: z.string().nullable(),
          bankConfirmedAt: z.string().nullable(),
          bankConfirmedBy: z.string().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const startUtc = torontoDayStartUtc(
        reportDateString(args.year, args.month, 1),
      );
      const endUtc = torontoDayStartUtc(
        reportDateString(
          args.month === 12 ? args.year + 1 : args.year,
          args.month === 12 ? 1 : args.month + 1,
          1,
        ),
      );
      const rows = await db
        .select()
        .from(schema.paymentLedger)
        .where(eq(schema.paymentLedger.kind, "transfert"));
      return {
        payouts: rows
          .filter(
            (row) =>
              row.transferAt != null &&
              row.transferAt >= startUtc &&
              row.transferAt < endUtc,
          )
          .map((row) => ({
            ledgerId: row.id,
            stripePayoutId: row.stripePayoutId,
            amountCents: row.amountCents,
            transferDate: torontoDateString(row.transferAt!),
            depositDate:
              row.depositAt != null ? torontoDateString(row.depositAt) : null,
            bankConfirmedAt:
              row.bankConfirmedAt != null
                ? new Date(row.bankConfirmedAt).toISOString()
                : null,
            bankConfirmedBy: row.bankConfirmedBy,
          })),
      };
    },
  }),

  confirmPayoutDeposit: defineAction({
    description:
      "Confirma manualmente que una transferencia de Stripe YA llegó al banco (dépôt confirmé): marca la transferencia y sus pagos con la fecha y el responsable. Hasta esta confirmación, el cierre la cuenta como saldo en espera.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      stripePayoutId: z.string().min(1).max(120),
    }),
    response: z.object({ updated: z.number() }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const actor = args.staffToken
        ? ((await findStaffBySession(ctx, args.staffToken))?.username ?? "")
        : "";
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.paymentLedger)
        .where(eq(schema.paymentLedger.stripePayoutId, args.stripePayoutId));
      let updated = 0;
      for (const row of rows) {
        if (row.bankConfirmedAt != null) continue;
        await db
          .update(schema.paymentLedger)
          .set({ bankConfirmedAt: new Date(), bankConfirmedBy: actor })
          .where(eq(schema.paymentLedger.id, row.id));
        updated += 1;
      }
      return { updated };
    },
  }),

  listClosingReceipts: defineAction({
    description:
      "Lista los comprobantes disponibles para un cierre: los archivos originales de las facturas de Uber de la empresa y los comprobantes de la nómina de reparto del alcance en el período. Si no hay ninguno, la lista sale vacía y el Portal lo explica en vez de ofrecer una descarga rota.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      year: z.number().int().min(2020).max(2100),
      month: z.number().int().min(1).max(12),
      companyId: z.number().int().positive(),
      branch: z.string().min(1).max(120),
    }),
    response: z.object({
      receipts: z.array(
        z.object({
          kind: z.enum(["uber", "paie"]),
          id: z.number(),
          label: z.string(),
          fileName: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const { branchesByCompany } = await ensureClosingCompanies(ctx);
      const companyBranches = branchesByCompany.get(args.companyId) ?? [];
      const scopeBranches =
        args.branch === CLOSING_CONSOLIDATED_BRANCH
          ? companyBranches
          : [args.branch];
      const periodStart = reportDateString(args.year, args.month, 1);
      const periodEnd = reportDateString(
        args.year,
        args.month,
        new Date(Date.UTC(args.year, args.month, 0)).getUTCDate(),
      );
      const receipts: {
        kind: "uber" | "paie";
        id: number;
        label: string;
        fileName: string;
      }[] = [];
      const invoices = await db
        .select()
        .from(schema.uberInvoices)
        .where(isNotNull(schema.uberInvoices.fileBlobKey));
      for (const inv of invoices) {
        if (inv.companyId != null && inv.companyId !== args.companyId) {
          continue;
        }
        receipts.push({
          kind: "uber",
          id: inv.id,
          label: "Facture Uber " + inv.reference,
          fileName: inv.fileName || inv.reference,
        });
      }
      const expenses = await db
        .select()
        .from(schema.deliveryExpenses)
        .where(isNotNull(schema.deliveryExpenses.proofBlobKey));
      for (const entry of expenses) {
        if (!scopeBranches.includes(entry.branch)) continue;
        if (entry.periodStart > periodEnd || entry.periodEnd < periodStart) {
          continue;
        }
        receipts.push({
          kind: "paie",
          id: entry.id,
          label:
            "Paie des livreurs " +
            statementShortBranchName(entry.branch) +
            " " +
            entry.periodStart,
          fileName: entry.proofName || "paie-" + entry.id,
        });
      }
      return { receipts };
    },
  }),

  downloadClosingReceipt: defineAction({
    description:
      "Descarga un comprobante guardado del cierre: el archivo original de una factura de Uber o el comprobante de una nómina de reparto, byte por byte.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      kind: z.enum(["uber", "paie"]),
      id: z.number().int().positive(),
    }),
    response: z.object({ fileName: z.string(), dataBase64: z.string() }),
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      let key: string | null = null;
      let fileName = "comprobante";
      if (args.kind === "uber") {
        const inv = await db
          .select()
          .from(schema.uberInvoices)
          .where(eq(schema.uberInvoices.id, args.id))
          .get();
        if (!inv) throw new Error("Factura no encontrada.");
        key = inv.fileBlobKey;
        fileName = inv.fileName || inv.reference;
      } else {
        const entry = await db
          .select()
          .from(schema.deliveryExpenses)
          .where(eq(schema.deliveryExpenses.id, args.id))
          .get();
        if (!entry) throw new Error("Registro de paie no encontrado.");
        key = entry.proofBlobKey;
        fileName = entry.proofName || "paie-" + entry.id;
      }
      if (!key) throw new Error("Ese registro no trae archivo adjunto.");
      const stored = await ctx.blobs.read(key);
      if (!stored) throw new Error("El archivo no está en el almacén.");
      return {
        fileName,
        dataBase64: Buffer.from(stored.bytes).toString("base64"),
      };
    },
  }),

  submitOrderFeedback: defineAction({
    description:
      "El cliente califica un pedido que ya recibió (estrellas 1–5) y puede reportar qué salió mal (códigos de problema) con un comentario opcional, estilo Uber Eats. Se identifica con la misma clave de seguimiento del pedido; solo se acepta cuando el pedido ya se entregó (a domicilio) o ya quedó listo para recoger. Una opinión por pedido: enviarla de nuevo la actualiza y vuelve a quedar sin atender.",
    request: z.object({
      key: z.string().min(8).max(80),
      rating: z
        .number()
        .int()
        .min(1, "Elige una calificación de 1 a 5 estrellas.")
        .max(5, "Elige una calificación de 1 a 5 estrellas."),
      issues: z
        .array(z.string().min(1).max(40))
        .max(8)
        .default([]),
      comment: z.string().trim().max(500).default(""),
    }),
    response: z.object({ feedback: feedbackSchema }),
    async handler(
      ctx,
      args,
    ): Promise<{ feedback: z.infer<typeof feedbackSchema> }> {
      const db = ctx.db<typeof schema>();
      const order = await findOrderByKey(ctx, args.key);
      if (!order) throw new Error("No encontramos ese pedido.");
      if (!orderWasReceived(order)) {
        throw new Error(
          "Todavía no recibes este pedido: podrás calificarlo y reportar cómo llegó en cuanto lo tengas.",
        );
      }
      // Solo se guardan los códigos de problema conocidos, sin
      // duplicados: la lista de opciones vive en el catálogo.
      const issues = [
        ...new Set(
          args.issues.filter((code) =>
            FEEDBACK_ISSUE_CODES.includes(code),
          ),
        ),
      ];
      const now = new Date();
      const existing = await findFeedbackForOrder(ctx, order.id);
      let saved: FeedbackRow | undefined;
      if (existing) {
        const updated = await db
          .update(schema.orderFeedback)
          .set({
            rating: args.rating,
            issuesJson: JSON.stringify(issues),
            comment: args.comment,
            // Una opinión editada vuelve a quedar por atender: el
            // contenido que el dueño ya había revisado cambió.
            handled: 0,
            updatedAt: now,
          })
          .where(eq(schema.orderFeedback.id, existing.id))
          .returning();
        saved = updated[0];
      } else {
        const inserted = await db
          .insert(schema.orderFeedback)
          .values({
            orderId: order.id,
            rating: args.rating,
            issuesJson: JSON.stringify(issues),
            comment: args.comment,
            handled: 0,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        saved = inserted[0];
      }
      if (!saved) {
        throw new Error("No se pudo guardar tu opinión. Inténtalo de nuevo.");
      }
      ctx.invalidateQueries();
      return { feedback: toFeedback(saved) };
    },
  }),

  getOrderFeedback: defineAction({
    description:
      "Devuelve la opinión que el cliente ya envió sobre su pedido (calificación, problemas marcados y comentario), buscada con la misma clave de seguimiento; null si todavía no ha opinado.",
    request: z.object({ key: z.string().min(8).max(80) }),
    response: z.object({ feedback: feedbackSchema.nullable() }),
    async handler(
      ctx,
      args,
    ): Promise<{ feedback: z.infer<typeof feedbackSchema> | null }> {
      const order = await findOrderByKey(ctx, args.key);
      if (!order) return { feedback: null };
      const row = await findFeedbackForOrder(ctx, order.id);
      return { feedback: row ? toFeedback(row) : null };
    },
  }),

  listOrderFeedback: defineAction({
    description:
      "Lista las opiniones de los clientes para la sección «Opiniones» del Portal, de la más nueva a la más antigua, cada una con los datos de su pedido (sucursal, cliente, teléfono, tipo y total), más el resumen: cuántas opiniones hay, el promedio de estrellas, cuántas reportaron un problema y cuántas faltan por atender.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      limit: z.number().int().positive().max(200).default(100),
    }),
    response: listFeedbackResponse,
    async handler(ctx, args): Promise<FeedbackListResult> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orderFeedback)
        .orderBy(desc(schema.orderFeedback.id))
        .limit(args.limit);
      const entries: FeedbackListResult["entries"] = [];
      let ratingSum = 0;
      let withIssues = 0;
      let pending = 0;
      for (const row of rows) {
        const feedback = toFeedback(row);
        ratingSum += feedback.rating;
        if (feedback.issues.length > 0) withIssues += 1;
        if (!feedback.handled) pending += 1;
        const orderRows = await db
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.id, row.orderId))
          .limit(1);
        const order = orderRows[0];
        entries.push({
          ...feedback,
          branch: order?.branch ?? "",
          customerName: order?.customerName ?? "",
          phone: order?.phone ?? "",
          fulfillment: order?.fulfillment ?? FULFILLMENT_PICKUP,
          orderTotal: order?.total ?? 0,
          orderCode: order?.code ?? null,
          orderCreatedAt: order
            ? order.createdAt.toISOString()
            : feedback.createdAt,
        });
      }
      return {
        summary: {
          count: rows.length,
          average:
            rows.length > 0
              ? Math.round((ratingSum / rows.length) * 10) / 10
              : 0,
          withIssues,
          pending,
        },
        entries,
      };
    },
  }),

  setFeedbackHandled: defineAction({
    description:
      "El dueño marca en el Portal si una opinión de cliente ya quedó atendida (la revisó, llamó al cliente, etc.) o si vuelve a quedar pendiente.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      handled: z.boolean(),
    }),
    response: z.object({ feedback: feedbackSchema }),
    async handler(
      ctx,
      args,
    ): Promise<{ feedback: z.infer<typeof feedbackSchema> }> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const updated = await db
        .update(schema.orderFeedback)
        .set({ handled: args.handled ? 1 : 0, updatedAt: new Date() })
        .where(eq(schema.orderFeedback.id, args.id))
        .returning();
      const row = updated[0];
      if (!row) throw new Error("Esa opinión ya no existe.");
      ctx.invalidateQueries();
      return { feedback: toFeedback(row) };
    },
  }),

  submitOrderComplaint: defineAction({
    description:
      "El cliente envía su queja sobre un pedido DESDE la propia app (sin abrir el correo): qué pasó (código de problema), qué pide para resolverlo (reembolso, crédito o que le envíen lo que faltó) y los detalles que escribió. Se identifica con la misma clave de seguimiento del pedido; no hay cuentas de cliente. Una queja por pedido: enviarla de nuevo la actualiza y vuelve a quedar sin atender.",
    request: z.object({
      key: z.string().min(8).max(80),
      issue: z.string().max(40).default(""),
      wish: z.string().max(40).default(""),
      details: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ complaint: complaintSchema }),
    async handler(
      ctx,
      args,
    ): Promise<{ complaint: z.infer<typeof complaintSchema> }> {
      const db = ctx.db<typeof schema>();
      const order = await findOrderByKey(ctx, args.key);
      if (!order) throw new Error("No encontramos ese pedido.");
      // Solo se guardan los códigos conocidos de las opciones de la
      // tarjeta; cualquier otro valor se guarda como «sin marcar».
      const issue = COMPLAINT_ISSUE_CODES.includes(args.issue)
        ? args.issue
        : "";
      const wish = COMPLAINT_WISH_CODES.includes(args.wish)
        ? args.wish
        : "";
      // Una queja vacía no ayuda a nadie: hace falta al menos saber
      // qué pasó, qué pide o los detalles escritos.
      if (!issue && !wish && !args.details) {
        throw new Error(
          "Cuéntanos qué pasó con tu pedido para poder ayudarte.",
        );
      }
      const now = new Date();
      const existing = await findComplaintForOrder(ctx, order.id);
      let saved: ComplaintRow | undefined;
      if (existing) {
        const updated = await db
          .update(schema.orderComplaints)
          .set({
            issue,
            wish,
            details: args.details,
            // Una queja editada vuelve a quedar por atender: el
            // contenido que el dueño ya había revisado cambió.
            handled: 0,
            updatedAt: now,
          })
          .where(eq(schema.orderComplaints.id, existing.id))
          .returning();
        saved = updated[0];
      } else {
        const inserted = await db
          .insert(schema.orderComplaints)
          .values({
            orderId: order.id,
            issue,
            wish,
            details: args.details,
            handled: 0,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        saved = inserted[0];
      }
      if (!saved) {
        throw new Error("No se pudo guardar tu queja. Inténtalo de nuevo.");
      }
      ctx.invalidateQueries();
      return { complaint: toComplaint(saved) };
    },
  }),

  getOrderComplaint: defineAction({
    description:
      "Devuelve la queja que el cliente ya envió sobre su pedido (qué pasó, qué pide y los detalles), buscada con la misma clave de seguimiento; null si todavía no se ha quejado.",
    request: z.object({ key: z.string().min(8).max(80) }),
    response: z.object({ complaint: complaintSchema.nullable() }),
    async handler(
      ctx,
      args,
    ): Promise<{ complaint: z.infer<typeof complaintSchema> | null }> {
      const order = await findOrderByKey(ctx, args.key);
      if (!order) return { complaint: null };
      const row = await findComplaintForOrder(ctx, order.id);
      return { complaint: row ? toComplaint(row) : null };
    },
  }),

  listOrderComplaints: defineAction({
    description:
      "Lista las quejas de los clientes para la sección «Quejas» del Portal, de la más nueva a la más antigua, cada una con los datos de su pedido (sucursal, cliente, teléfono, tipo y total), más el resumen: cuántas quejas hay y cuántas faltan por atender.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      limit: z.number().int().positive().max(200).default(100),
    }),
    response: listComplaintsResponse,
    async handler(ctx, args): Promise<ComplaintListResult> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orderComplaints)
        .orderBy(desc(schema.orderComplaints.id))
        .limit(args.limit);
      const entries: ComplaintListResult["entries"] = [];
      let pending = 0;
      for (const row of rows) {
        const complaint = toComplaint(row);
        if (!complaint.handled) pending += 1;
        const orderRows = await db
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.id, row.orderId))
          .limit(1);
        const order = orderRows[0];
        entries.push({
          ...complaint,
          branch: order?.branch ?? "",
          customerName: order?.customerName ?? "",
          phone: order?.phone ?? "",
          fulfillment: order?.fulfillment ?? FULFILLMENT_PICKUP,
          orderTotal: order?.total ?? 0,
          orderCode: order?.code ?? null,
          orderCreatedAt: order
            ? order.createdAt.toISOString()
            : complaint.createdAt,
        });
      }
      return {
        summary: { count: rows.length, pending },
        entries,
      };
    },
  }),

  setComplaintHandled: defineAction({
    description:
      "El dueño marca en el Portal si una queja de cliente ya quedó atendida (la revisó, llamó al cliente, resolvió el reembolso o el crédito) o si vuelve a quedar pendiente.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      handled: z.boolean(),
    }),
    response: z.object({ complaint: complaintSchema }),
    async handler(
      ctx,
      args,
    ): Promise<{ complaint: z.infer<typeof complaintSchema> }> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const updated = await db
        .update(schema.orderComplaints)
        .set({ handled: args.handled ? 1 : 0, updatedAt: new Date() })
        .where(eq(schema.orderComplaints.id, args.id))
        .returning();
      const row = updated[0];
      if (!row) throw new Error("Esa queja ya no existe.");
      ctx.invalidateQueries();
      return { complaint: toComplaint(row) };
    },
  }),

  // ---------- Cuentas de clientes (registro, verificación, sesión) ----------

  registerAccount: defineAction({
    description:
      "Registra la cuenta de un cliente con correo y contraseña: el perfil de este dispositivo se vuelve su cuenta (contraseña con hash scrypt, nunca en claro), queda guardado que aceptó los Términos y la Política de privacidad vigentes y si aceptó recibir promociones, y se le manda por SMS el código de 6 dígitos para verificar su cuenta. Sin aceptar los términos no hay registro; un correo que ya tiene cuenta se rechaza.",
    request: z.object({
      profileKey: z.string().min(8).max(80),
      name: z.string().trim().min(1).max(80),
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido."),
      phone: z.string().trim().min(7).max(20),
      password: z
        .string()
        .min(8, "La contraseña necesita al menos 8 caracteres.")
        .max(200),
      acceptTerms: z.boolean(),
      marketingConsent: z.boolean().default(false),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
      // Código de «Invita a un amigo», si el registro llegó por un
      // enlace de invitación o el cliente lo escribió a mano.
      referralCode: z.string().trim().max(20).optional(),
    }),
    response: z.object({
      ok: z.literal(true),
      needsVerification: z.literal(true),
      smsSent: z.boolean(),
      phoneHint: z.string(),
    }),
    privileged: [
      privileged.authHashPassword,
      privileged.authRandomCode,
      privileged.authHashValue,
      privileged.twilioSendSms,
    ],
    async handler(
      ctx,
      args,
    ): Promise<{
      ok: true;
      needsVerification: true;
      smsSent: boolean;
      phoneHint: string;
    }> {
      if (!args.acceptTerms) {
        throw new Error(
          "Para crear tu cuenta acepta los Términos y la Política de privacidad.",
        );
      }
      const digits = normalizeCustomerPhone(args.phone);
      if (!digits) {
        throw new Error("Escribe un teléfono válido con su código de país.");
      }
      const email = normalizeEmail(args.email);
      const existing = await findAccountByEmail(ctx, email);
      if (existing) {
        throw new Error(
          "Ya hay una cuenta con ese correo. Inicia sesión o restablece tu contraseña.",
        );
      }
      const deviceRow = await ensureCustomerRow(ctx, args.profileKey);
      if (deviceRow.passwordHash) {
        throw new Error(
          "Este dispositivo ya tiene una cuenta. Inicia sesión con tu correo y contraseña.",
        );
      }
      // Si la fila de este dispositivo YA era una cuenta (p. ej.
      // verificada por correo), este registro no «crea» una cuenta
      // nueva a efectos de la invitación: no se liga.
      const deviceWasAccount = isAccountRow(deviceRow);
      const { hash } = await ctx.executePrivileged(
        privileged.authHashPassword,
        { password: args.password },
      );
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.customers)
        .set({
          name: args.name,
          phone: digits,
          email,
          passwordHash: hash,
          emailVerified: 0,
          termsAcceptedAt: new Date(),
          termsVersion: LEGAL_VERSION,
          marketingConsent: args.marketingConsent ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.customers.id, deviceRow.id));
      ctx.invalidateQueries();
      const updated = await findCustomerByKey(ctx, args.profileKey);
      // «Invita a un amigo»: la cuenta que nace en este registro se
      // liga con quien la invitó, si trajo código.
      if (!deviceWasAccount && updated) {
        await bindReferral(ctx, {
          newAccount: updated,
          code: args.referralCode,
          deviceProfileKey: args.profileKey,
        });
      }
      const { sent } = await issueVerificationCode(
        ctx,
        updated ?? deviceRow,
        args.lang,
      );
      return {
        ok: true,
        needsVerification: true,
        smsSent: sent,
        phoneHint: digits.slice(-4),
      };
    },
  }),

  verifyAccount: defineAction({
    description:
      "Verifica la cuenta de un cliente con el código de 6 dígitos que recibió por SMS: si el código es el vigente y no venció, la cuenta queda verificada, el código se borra y se abre su sesión (token de 90 días, del que solo se guarda el hash). Devuelve el token y los datos de la cuenta, incluida la clave de perfil que este dispositivo adopta.",
    request: z.object({
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido."),
      code: z.string().trim().min(6).max(6),
    }),
    response: z.object({
      ok: z.literal(true),
      token: z.string(),
      account: accountViewSchema,
    }),
    privileged: [privileged.authHashValue, privileged.authRandomToken],
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; token: string; account: AccountView }> {
      const account = await findAccountByEmail(
        ctx,
        normalizeEmail(args.email),
      );
      if (!account) {
        throw new Error("No encontramos una cuenta con ese correo.");
      }
      if (account.emailVerified === 1) {
        throw new Error(
          "Tu cuenta ya está verificada. Inicia sesión con tu correo y contraseña.",
        );
      }
      const valid = await checkVerificationCode(ctx, account, args.code);
      if (!valid) {
        throw new Error(
          "Ese código no es correcto o ya venció. Pide uno nuevo e inténtalo de nuevo.",
        );
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.customers)
        .set({ emailVerified: 1, updatedAt: new Date() })
        .where(eq(schema.customers.id, account.id));
      await clearVerificationCode(ctx, account.id);
      const token = await startCustomerSession(ctx, account);
      return {
        ok: true,
        token,
        account: await accountViewFor(ctx, { ...account, emailVerified: 1 }),
      };
    },
  }),

  resendVerificationCode: defineAction({
    description:
      "Reenvía el código de verificación por SMS a la cuenta de ese correo (genera uno nuevo y vence el anterior). Si el correo no tiene cuenta o la cuenta ya está verificada, no manda nada y lo dice sin revelar cuál caso fue.",
    request: z.object({
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido."),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ ok: z.literal(true), smsSent: z.boolean() }),
    privileged: [
      privileged.authRandomCode,
      privileged.authHashValue,
      privileged.twilioSendSms,
    ],
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; smsSent: boolean }> {
      const account = await findAccountByEmail(
        ctx,
        normalizeEmail(args.email),
      );
      if (!account || account.emailVerified === 1) {
        return { ok: true, smsSent: false };
      }
      const { sent } = await issueVerificationCode(ctx, account, args.lang);
      return { ok: true, smsSent: sent };
    },
  }),

  loginAccount: defineAction({
    description:
      "Inicia la sesión de un cliente con su correo y contraseña. Si la cuenta aún no está verificada, no abre sesión: reenvía el código por SMS y devuelve needsVerification para que la app pida el código. Si todo está bien, devuelve el token de sesión y la cuenta (con la clave de perfil que este dispositivo adopta). Correo o contraseña incorrectos dan el mismo mensaje, sin decir cuál falló.",
    request: z.object({
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido."),
      password: z.string().min(1).max(200),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({
      ok: z.literal(true),
      needsVerification: z.boolean(),
      token: z.string().nullable(),
      account: accountViewSchema.nullable(),
    }),
    privileged: [
      privileged.authVerifyPassword,
      privileged.authRandomCode,
      privileged.authHashValue,
      privileged.twilioSendSms,
      privileged.authRandomToken,
    ],
    async handler(
      ctx,
      args,
    ): Promise<{
      ok: true;
      needsVerification: boolean;
      token: string | null;
      account: AccountView | null;
    }> {
      const failKey = "cust:" + normalizeEmail(args.email);
      if (loginFailuresBlocked(failKey)) {
        throw new Error(
          "Demasiados intentos fallidos con este correo. Espera 15 minutos e inténtalo de nuevo.",
        );
      }
      const account = await findAccountByEmail(
        ctx,
        normalizeEmail(args.email),
      );
      if (!account || !account.passwordHash) {
        recordLoginFailure(failKey);
        throw new Error("Correo o contraseña incorrectos.");
      }
      const { ok } = await ctx.executePrivileged(
        privileged.authVerifyPassword,
        { password: args.password, hash: account.passwordHash },
      );
      if (!ok) {
        recordLoginFailure(failKey);
        throw new Error("Correo o contraseña incorrectos.");
      }
      loginFailures.delete(failKey);
      if (account.emailVerified !== 1) {
        await issueVerificationCode(ctx, account, args.lang);
        return {
          ok: true,
          needsVerification: true,
          token: null,
          account: null,
        };
      }
      const token = await startCustomerSession(ctx, account);
      return {
        ok: true,
        needsVerification: false,
        token,
        account: await accountViewFor(ctx, account),
      };
    },
  }),

  getMyAccount: defineAction({
    description:
      "Devuelve la cuenta del cliente dueño del token de sesión (nombre, correo, teléfono, si está verificada, su consentimiento de promociones y su clave de perfil), o null si no hay sesión vigente en este dispositivo.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({ account: accountViewSchema.nullable() }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ account: AccountView | null }> {
      const account = await findCustomerBySession(ctx, args.token);
      return { account: account ? await accountViewFor(ctx, account) : null };
    },
  }),

  logoutAccount: defineAction({
    description:
      "Cierra la sesión de la cuenta en este dispositivo: el token deja de servir (se borra su hash de la cuenta). El perfil del dispositivo y su billetera quedan como están.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({ ok: z.literal(true) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args): Promise<{ ok: true }> {
      const account = await findCustomerBySession(ctx, args.token);
      if (account) {
        const db = ctx.db<typeof schema>();
        // Cierra SOLO la sesión de este dispositivo (migración
        // 0044): las sesiones de la cuenta en otros teléfonos
        // siguen vivas. La columna vieja solo se limpia si el
        // hash guardado es el de ESTE token (si es de otro
        // dispositivo, es su sesión y no se toca).
        const tokenHash = await hashValue(ctx, args.token);
        await db
          .delete(schema.customerSessions)
          .where(eq(schema.customerSessions.tokenHash, tokenHash));
        if (account.sessionTokenHash === tokenHash) {
          await db
            .update(schema.customers)
            .set({
              sessionTokenHash: null,
              sessionExpiresAt: null,
              updatedAt: new Date(),
            })
            .where(eq(schema.customers.id, account.id));
        }
        ctx.invalidateQueries();
      }
      return { ok: true };
    },
  }),

  updateAccountPreferences: defineAction({
    description:
      "Actualiza los datos de la cuenta del cliente con sesión vigente: nombre, teléfono y si acepta recibir promociones y recordatorios (ese consentimiento es el que la base de datos del Portal usa para los envíos masivos; apagarlo lo saca de la audiencia). Devuelve la cuenta actualizada.",
    request: z.object({
      token: z.string().min(1).max(200),
      name: z.string().trim().min(1).max(80),
      phone: z.string().trim().min(7).max(20),
      marketingConsent: z.boolean(),
    }),
    response: z.object({ account: accountViewSchema }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ account: AccountView }> {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) {
        throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
      }
      const digits = normalizeCustomerPhone(args.phone);
      if (!digits) {
        throw new Error("Escribe un teléfono válido con su código de país.");
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.customers)
        .set({
          name: args.name,
          phone: digits,
          marketingConsent: args.marketingConsent ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.customers.id, account.id));
      ctx.invalidateQueries();
      return {
        account: await accountViewFor(ctx, {
          ...account,
          name: args.name,
          phone: digits,
          marketingConsent: args.marketingConsent ? 1 : 0,
        }),
      };
    },
  }),

  getMyPreferences: defineAction({
    description:
      "Devuelve las preferencias del cliente (Perfil → Configuración): si le llegan los SMS de estado de sus pedidos, si acepta promociones y los valores con los que un carrito nuevo abre por defecto (sucursal favorita, modo y propina). Con sesión vigente manda la cuenta; sin sesión, el perfil de este dispositivo. Si aún no hay fila, devuelve los valores de fábrica.",
    request: z.object({
      token: z.string().min(1).max(200).optional(),
      profileKey: z.string().min(8).max(80),
    }),
    response: z.object({ preferences: preferencesViewSchema }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ preferences: PreferencesView }> {
      const row = await resolvePreferencesRow(ctx, args);
      return {
        preferences: row ? toPreferencesView(row) : DEFAULT_PREFERENCES,
      };
    },
  }),

  updateMyPreferences: defineAction({
    description:
      "Guarda las preferencias del cliente desde su Perfil → Configuración (solo los campos que vengan: avisos SMS de pedidos, promociones, sucursal favorita, modo y propina por defecto). Con sesión vigente se guardan en la cuenta; sin sesión, en el perfil de este dispositivo (la fila se crea si hace falta). Devuelve las preferencias ya guardadas.",
    request: z.object({
      token: z.string().min(1).max(200).optional(),
      profileKey: z.string().min(8).max(80),
      notifyOrdersSms: z.boolean().optional(),
      marketingConsent: z.boolean().optional(),
      prefBranch: z.string().max(120).nullable().optional(),
      prefFulfillment: z
        .enum(["recoger", "entrega"])
        .nullable()
        .optional(),
      prefTipPercent: z
        .number()
        .int()
        .min(0)
        .max(30)
        .nullable()
        .optional(),
    }),
    response: z.object({ preferences: preferencesViewSchema }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ preferences: PreferencesView }> {
      if (
        args.prefBranch != null &&
        !(BRANCHES as readonly string[]).includes(args.prefBranch)
      ) {
        throw new Error("Esa sucursal no existe.");
      }
      if (
        args.prefTipPercent != null &&
        ![0, 10, 15, 20].includes(args.prefTipPercent)
      ) {
        throw new Error("Esa propina no es una opción válida.");
      }
      let row = await resolvePreferencesRow(ctx, args);
      if (!row) {
        row = await ensureCustomerRow(ctx, args.profileKey);
      }
      const patch: Partial<{
        notifyOrdersSms: number;
        marketingConsent: number;
        prefBranch: string | null;
        prefFulfillment: string | null;
        prefTipPercent: number | null;
        updatedAt: Date;
      }> = { updatedAt: new Date() };
      if (args.notifyOrdersSms !== undefined) {
        patch.notifyOrdersSms = args.notifyOrdersSms ? 1 : 0;
      }
      if (args.marketingConsent !== undefined) {
        patch.marketingConsent = args.marketingConsent ? 1 : 0;
      }
      if (args.prefBranch !== undefined) patch.prefBranch = args.prefBranch;
      if (args.prefFulfillment !== undefined) {
        patch.prefFulfillment = args.prefFulfillment;
      }
      if (args.prefTipPercent !== undefined) {
        patch.prefTipPercent = args.prefTipPercent;
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.customers)
        .set(patch)
        .where(eq(schema.customers.id, row.id));
      ctx.invalidateQueries();
      return {
        preferences: toPreferencesView({ ...row, ...patch } as CustomerRow),
      };
    },
  }),

  deleteMyAccount: defineAction({
    description:
      "Elimina la cuenta del cliente con sesión vigente, como pide la Ley 25: borra sus datos personales (nombre, teléfono, correo, foto, contraseña y tarjetas guardadas), cierra todas sus sesiones y pierde su Crédito Mariachi (queda el movimiento del libro que lo deja en cero). Sus pedidos se conservan para la contabilidad del restaurante pero DESVINCULADOS de la cuenta (customer_id en null; el nombre y teléfono del pedido mismo son el registro de la venta). La fila queda como un perfil de dispositivo vacío: este teléfono vuelve a ser un invitado.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({ ok: z.literal(true) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args): Promise<{ ok: true }> {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) {
        throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
      }
      const db = ctx.db<typeof schema>();
      // El crédito se pierde: el libro lo asienta como un ajuste
      // manual que deja el saldo en cero (también si el saldo era
      // negativo: el ajuste pendiente muere con la cuenta).
      if ((account.creditBalance ?? 0) !== 0) {
        await insertCreditMovement(ctx, {
          customerId: account.id,
          orderId: null,
          type: "manual",
          amount: -(account.creditBalance ?? 0),
          reason: "Cuenta eliminada por el cliente",
          actor: "cliente",
        });
      }
      // Los pedidos se quedan (contabilidad) pero desvinculados.
      await db
        .update(schema.orders)
        .set({ customerId: null })
        .where(eq(schema.orders.customerId, account.id));
      // Tarjetas guardadas y sesiones de todos sus dispositivos.
      await db
        .delete(schema.walletCards)
        .where(eq(schema.walletCards.customerId, account.id));
      await db
        .delete(schema.customerSessions)
        .where(eq(schema.customerSessions.customerId, account.id));
      // La foto de perfil se desvincula (photoKey en null abajo):
      // el almacén de archivos no expone borrado, y sin la clave en
      // la fila el archivo queda huérfano e inalcanzable.
      // La fila se anonimiza entera: queda un perfil de dispositivo
      // vacío (la misma clave), sin nada que lo ate a la persona.
      await db
        .update(schema.customers)
        .set({
          name: "",
          phone: "",
          email: null,
          passwordHash: null,
          emailVerified: 0,
          verifyCodeHash: null,
          verifyCodeExpiresAt: null,
          termsAcceptedAt: null,
          termsVersion: null,
          marketingConsent: 0,
          sessionTokenHash: null,
          sessionExpiresAt: null,
          photoKey: null,
          creditBalance: 0,
          stripeCustomerId: null,
          stripeLivemode: null,
          notifyOrdersSms: 1,
          prefBranch: null,
          prefFulfillment: null,
          prefTipPercent: null,
          updatedAt: new Date(),
        })
        .where(eq(schema.customers.id, account.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setAccountPhoto: defineAction({
    description:
      "Sube la foto de perfil del cliente con sesión vigente: recibe la imagen en base64 (JPEG, PNG o WebP, hasta unos 4 MB, igual que las fotos del menú), la guarda como archivo propio del cliente y la deja como su foto de perfil. Los invitados no tienen foto: sin sesión vigente no se guarda nada. Devuelve la cuenta actualizada, con la dirección de la foto.",
    request: z.object({
      token: z.string().min(1).max(200),
      image: z.object({
        dataBase64: z.string().min(1),
        mimeType: z.string(),
      }),
    }),
    response: z.object({ account: accountViewSchema }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ account: AccountView }> {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) {
        throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
      }
      const { bytes, extension } = decodePortalImage(args.image);
      // Tramo al azar en la clave (auditoría de seguridad
      // 2026-12-04): la foto se sirve por /files/ sin sesión y el
      // id de la cuenta es un entero predecible.
      const blobKey =
        "customer-photos/" +
        account.id +
        "-" +
        Date.now().toString(36) +
        "-" +
        randomBytes(8).toString("hex") +
        "." +
        extension;
      await ctx.blobs.put(blobKey, bytes, {
        contentType: args.image.mimeType,
      });
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.customers)
        .set({ photoKey: blobKey, updatedAt: new Date() })
        .where(eq(schema.customers.id, account.id));
      ctx.invalidateQueries();
      return {
        account: await accountViewFor(ctx, { ...account, photoKey: blobKey }),
      };
    },
  }),

  changeAccountPassword: defineAction({
    description:
      "Cambia la contraseña de la cuenta del cliente con sesión vigente: pide la contraseña actual (se verifica contra el hash guardado) y guarda la nueva con hash scrypt. La sesión de este dispositivo sigue abierta.",
    request: z.object({
      token: z.string().min(1).max(200),
      currentPassword: z.string().min(1).max(200),
      newPassword: z
        .string()
        .min(8, "La contraseña necesita al menos 8 caracteres.")
        .max(200),
    }),
    response: z.object({ ok: z.literal(true) }),
    privileged: [
      privileged.authHashValue,
      privileged.authVerifyPassword,
      privileged.authHashPassword,
    ],
    async handler(ctx, args): Promise<{ ok: true }> {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account || !account.passwordHash) {
        throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
      }
      const { ok } = await ctx.executePrivileged(
        privileged.authVerifyPassword,
        {
          password: args.currentPassword,
          hash: account.passwordHash,
        },
      );
      if (!ok) {
        throw new Error("La contraseña actual no es correcta.");
      }
      const { hash } = await ctx.executePrivileged(
        privileged.authHashPassword,
        { password: args.newPassword },
      );
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.customers)
        .set({ passwordHash: hash, updatedAt: new Date() })
        .where(eq(schema.customers.id, account.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  requestPasswordReset: defineAction({
    description:
      "Pide restablecer la contraseña: si el correo tiene cuenta, le manda por SMS el código de 6 dígitos (el mismo mecanismo de verificación, vence en 15 minutos). La respuesta no revela si el correo tiene cuenta o no.",
    request: z.object({
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido."),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ ok: z.literal(true), smsSent: z.boolean() }),
    privileged: [
      privileged.authRandomCode,
      privileged.authHashValue,
      privileged.twilioSendSms,
    ],
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; smsSent: boolean }> {
      const account = await findAccountByEmail(
        ctx,
        normalizeEmail(args.email),
      );
      if (!account) return { ok: true, smsSent: false };
      const { sent } = await issueVerificationCode(ctx, account, args.lang);
      return { ok: true, smsSent: sent };
    },
  }),

  resetPasswordWithCode: defineAction({
    description:
      "Restablece la contraseña con el código recibido por SMS: si el código es el vigente y no venció, guarda la contraseña nueva con hash, marca la cuenta como verificada (el código prueba que el teléfono es suyo), borra el código y abre su sesión.",
    request: z.object({
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido."),
      code: z.string().trim().min(6).max(6),
      newPassword: z
        .string()
        .min(8, "La contraseña necesita al menos 8 caracteres.")
        .max(200),
    }),
    response: z.object({
      ok: z.literal(true),
      token: z.string(),
      account: accountViewSchema,
    }),
    privileged: [
      privileged.authHashValue,
      privileged.authHashPassword,
      privileged.authRandomToken,
    ],
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; token: string; account: AccountView }> {
      const account = await findAccountByEmail(
        ctx,
        normalizeEmail(args.email),
      );
      if (!account) {
        throw new Error("No encontramos una cuenta con ese correo.");
      }
      const valid = await checkVerificationCode(ctx, account, args.code);
      if (!valid) {
        throw new Error(
          "Ese código no es correcto o ya venció. Pide uno nuevo e inténtalo de nuevo.",
        );
      }
      const { hash } = await ctx.executePrivileged(
        privileged.authHashPassword,
        { password: args.newPassword },
      );
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.customers)
        .set({
          passwordHash: hash,
          emailVerified: 1,
          updatedAt: new Date(),
        })
        .where(eq(schema.customers.id, account.id));
      await clearVerificationCode(ctx, account.id);
      const token = await startCustomerSession(ctx, account);
      return {
        ok: true,
        token,
        account: await accountViewFor(ctx, { ...account, emailVerified: 1 }),
      };
    },
  }),

  requestEmailLoginCode: defineAction({
    description:
      "Pide el código de 6 dígitos para entrar o crear cuenta con el correo: lo manda por correo con Brevo y guarda solo su hash (vence en 10 minutos, un solo uso). La respuesta es la misma tenga o no cuenta ese correo. Límites: 60 segundos entre envíos y máximo 5 por hora. Sin la clave de Brevo en el servidor, falla con un error claro de configuración y nada más se afecta.",
    request: z.object({
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido."),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({ ok: z.literal(true) }),
    privileged: [privileged.authRandomCode, privileged.authHashValue],
    async handler(ctx, args): Promise<{ ok: true }> {
      const config = brevoConfigFromEnv();
      if (!config) {
        throw new Error(
          "El inicio de sesión por correo todavía no está configurado: falta conectar el servicio de correo (Brevo) en el servidor. Puedes seguir pidiendo como invitado.",
        );
      }
      const email = normalizeEmail(args.email);
      const db = ctx.db<typeof schema>();
      const now = Date.now();
      const recent = await db
        .select()
        .from(schema.emailLoginCodes)
        .where(
          and(
            eq(schema.emailLoginCodes.email, email),
            gte(
              schema.emailLoginCodes.createdAt,
              new Date(now - 60 * 60 * 1000),
            ),
          ),
        )
        .orderBy(desc(schema.emailLoginCodes.id));
      const last = recent[0];
      if (last) {
        const waited = now - last.createdAt.getTime();
        if (waited < EMAIL_RESEND_COOLDOWN_MS) {
          const seconds = Math.ceil(
            (EMAIL_RESEND_COOLDOWN_MS - waited) / 1000,
          );
          throw new Error(
            `Espera ${seconds} segundos para pedir otro código.`,
          );
        }
      }
      if (recent.length >= EMAIL_MAX_SENDS_PER_HOUR) {
        throw new Error(
          "Ya pediste varios códigos a este correo. Espera una hora e inténtalo de nuevo.",
        );
      }
      const { code } = await ctx.executePrivileged(
        privileged.authRandomCode,
        {},
      );
      const codeHash = await hashValue(ctx, code);
      // Los códigos anteriores de este correo dejan de servir.
      await db
        .update(schema.emailLoginCodes)
        .set({ usedAt: new Date(now) })
        .where(
          and(
            eq(schema.emailLoginCodes.email, email),
            isNull(schema.emailLoginCodes.usedAt),
          ),
        );
      await db.insert(schema.emailLoginCodes).values({
        email,
        codeHash,
        expiresAt: new Date(now + EMAIL_CODE_MINUTES * 60_000),
        attempts: 0,
        createdAt: new Date(now),
      });
      const sent = await sendLoginCodeEmail({
        config,
        to: email,
        code,
        lang: args.lang,
      });
      if (!sent) {
        throw new Error(
          "No pudimos enviar el correo con tu código. Revisa tu conexión e inténtalo de nuevo en unos minutos.",
        );
      }
      return { ok: true };
    },
  }),

  verifyEmailLoginCode: defineAction({
    description:
      "Verifica el código que llegó por correo y abre la sesión (token de 90 días, solo se guarda su hash). Si el correo ya tiene cuenta (incluidas las de correo + contraseña de antes), entra a ESA cuenta; si no, crea la cuenta sobre el perfil de este dispositivo — por eso pide aceptar los términos solo cuando va a crearla — y aprovecha el nombre y el teléfono que el cliente ya escribió en su pedido. El código admite 5 intentos, vence a los 10 minutos y se usa una sola vez.",
    request: z.object({
      email: z
        .string()
        .trim()
        .max(160)
        .email("Escribe un correo válido."),
      code: z.string().trim().min(6).max(6),
      profileKey: z.string().min(8).max(80),
      name: z.string().trim().max(80).optional(),
      phone: z.string().trim().max(20).optional(),
      acceptTerms: z.boolean().default(false),
      marketingConsent: z.boolean().default(false),
      // Código de «Invita a un amigo», si el registro llegó por un
      // enlace de invitación o el cliente lo escribió a mano. Solo
      // liga cuando la cuenta NACE en esta verificación.
      referralCode: z.string().trim().max(20).optional(),
    }),
    response: z.object({
      ok: z.literal(true),
      token: z.string(),
      account: accountViewSchema,
      isNewAccount: z.boolean(),
    }),
    privileged: [
      privileged.authHashValue,
      privileged.authRandomToken,
    ],
    async handler(
      ctx,
      args,
    ): Promise<{
      ok: true;
      token: string;
      account: AccountView;
      isNewAccount: boolean;
    }> {
      const email = normalizeEmail(args.email);
      const row = await latestEmailLoginCode(ctx, email);
      if (!row || row.usedAt) {
        throw new Error(
          "Ese código no es correcto o ya venció. Pide uno nuevo e inténtalo de nuevo.",
        );
      }
      if (row.expiresAt.getTime() < Date.now()) {
        throw new Error(
          "Ese código ya venció. Pide uno nuevo e inténtalo de nuevo.",
        );
      }
      if (row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
        throw new Error(
          "Ese código ya tuvo demasiados intentos. Pide uno nuevo e inténtalo de nuevo.",
        );
      }
      const codeHash = await hashValue(ctx, args.code.trim());
      if (codeHash !== row.codeHash) {
        const db = ctx.db<typeof schema>();
        await db
          .update(schema.emailLoginCodes)
          .set({ attempts: row.attempts + 1 })
          .where(eq(schema.emailLoginCodes.id, row.id));
        throw new Error(
          "Ese código no es correcto o ya venció. Pide uno nuevo e inténtalo de nuevo.",
        );
      }
      // El código es válido. Antes de consumirlo se resuelve la
      // cuenta: si hay que CREARLA y el cliente no aceptó los
      // términos, el código queda vivo para que lo intente de nuevo
      // ya con la aceptación.
      const existing = await findEmailLoginAccount(ctx, email);
      const db = ctx.db<typeof schema>();
      let account: CustomerRow;
      let isNewAccount = false;
      if (existing) {
        account = existing;
      } else {
        if (!args.acceptTerms) {
          throw new Error(
            "Para crear tu cuenta acepta los Términos y la Política de privacidad.",
          );
        }
        const deviceRow = await ensureCustomerRow(ctx, args.profileKey);
        // El perfil de este dispositivo se puede volver la cuenta
        // nueva solo si todavía no es otra cuenta (sin contraseña,
        // sin verificar y sin otro correo de cuenta).
        const deviceIsFree =
          deviceRow.passwordHash == null &&
          deviceRow.emailVerified !== 1 &&
          (deviceRow.email == null || deviceRow.email === email);
        if (deviceIsFree) {
          account = deviceRow;
        } else {
          const { token: freshKey } = await ctx.executePrivileged(
            privileged.authRandomToken,
            {},
          );
          const inserted = await db
            .insert(schema.customers)
            .values({
              profileKey: "cuenta-" + freshKey.slice(0, 32),
              updatedAt: new Date(),
            })
            .returning();
          const created = inserted[0];
          if (!created) throw new Error("No se pudo crear tu cuenta.");
          account = created;
        }
        isNewAccount = true;
      }
      // Código de un solo uso: queda marcado al entrar.
      await db
        .update(schema.emailLoginCodes)
        .set({ usedAt: new Date() })
        .where(eq(schema.emailLoginCodes.id, row.id));
      // Los datos que el cliente ya escribió (en su pedido) son el
      // arranque de la cuenta nueva; en la cuenta de siempre solo
      // llenan lo que le falte (su nombre y teléfono guardados
      // mandan: este pedido pudo escribirse para otra persona).
      const argName = args.name?.trim() ?? "";
      const argPhone = normalizeCustomerPhone(args.phone) ?? "";
      const name = isNewAccount
        ? argName || account.name
        : account.name || argName;
      const phone = isNewAccount
        ? argPhone || account.phone
        : account.phone || argPhone;
      await db
        .update(schema.customers)
        .set({
          email,
          emailVerified: 1,
          name,
          phone,
          ...(isNewAccount
            ? {
                termsAcceptedAt: new Date(),
                termsVersion: LEGAL_VERSION,
                marketingConsent: args.marketingConsent ? 1 : 0,
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.customers.id, account.id));
      ctx.invalidateQueries();
      // «Invita a un amigo»: solo la cuenta que NACE aquí se liga
      // con quien la invitó (el enlace guardado en este dispositivo
      // o el código escrito en el registro); entrar a una cuenta
      // que ya existía nunca liga nada.
      if (isNewAccount) {
        await bindReferral(ctx, {
          newAccount: account,
          code: args.referralCode,
          deviceProfileKey: args.profileKey,
        });
      }
      const fresh =
        (await findCustomerByKey(ctx, account.profileKey)) ?? account;
      const token = await startCustomerSession(ctx, fresh);
      return {
        ok: true,
        token,
        account: await accountViewFor(ctx, fresh),
        isNewAccount,
      };
    },
  }),

  linkGuestOrder: defineAction({
    description:
      "Liga a la cuenta del cliente con sesión el pedido que hizo como invitado: guarda su id de cliente en el pedido para que aparezca en su historial de cuenta (la base de datos de clientes del Portal también lo cuenta). Solo liga pedidos que aún no son de ninguna cuenta o que ya son suyos; la clave del pedido es la credencial, como en el seguimiento.",
    request: z.object({
      token: z.string().min(1).max(200),
      orderKey: z.string().min(8).max(80),
    }),
    response: z.object({ ok: z.literal(true), linked: z.boolean() }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; linked: boolean }> {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) {
        throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
      }
      const order = await findOrderByKey(ctx, args.orderKey);
      if (!order) {
        throw new Error("No encontramos ese pedido.");
      }
      if (order.customerId != null && order.customerId !== account.id) {
        throw new Error("Ese pedido ya está ligado a otra cuenta.");
      }
      if (order.customerId === account.id) {
        return { ok: true, linked: true };
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.orders)
        .set({ customerId: account.id })
        .where(eq(schema.orders.id, order.id));
      ctx.invalidateQueries();
      return { ok: true, linked: true };
    },
  }),

  getAccountOrders: defineAction({
    description:
      "Devuelve el historial de pedidos DE LA CUENTA del cliente con sesión vigente (los pedidos ligados a su id de cliente, incluidos los que hizo como invitado y ligó después), del más nuevo al más viejo, con la clave de cada uno en el mismo orden — la misma forma que getMyOrders, para que el historial siga a la cuenta entre dispositivos.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      orders: z.array(orderSchema),
      keys: z.array(z.string()),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) return { orders: [], keys: [] };
      await ensureOrderCodesBackfilled(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.customerId, account.id))
        .orderBy(desc(schema.orders.id))
        .limit(200);
      return {
        orders: await toOrdersPublic(ctx, rows),
        keys: rows.map((row) => row.orderKey),
      };
    },
  }),

  // ---------- Accesos del personal (cocina, repartidores, admin) ----------

  getStaffAccess: defineAction({
    description:
      "Dice qué vistas piden usuario y contraseña según las cuentas del personal que el dueño ya creó: cocina y repartidor piden la suya cuando existe un usuario activo de ese rol o un admin, y el Portal pide el admin cuando existe uno. Sin ninguna cuenta, todo queda abierto (modo de arranque) para que el dueño entre al Portal y cree las cuentas.",
    request: z.object({}),
    response: z.object({
      setupDone: z.boolean(),
      cocinaRequired: z.boolean(),
      repartidorRequired: z.boolean(),
      portalRequired: z.boolean(),
    }),
    async handler(ctx) {
      return staffGateState(ctx);
    },
  }),

  staffLogin: defineAction({
    description:
      "Entra un usuario del personal con su usuario y contraseña (cocina, repartidor o admin): devuelve un token de sesión de 30 días para este dispositivo (solo se guarda su hash) y su rol. Usuario o contraseña incorrectos — o cuenta desactivada — dan el mismo mensaje.",
    request: z.object({
      username: z.string().trim().min(1).max(40),
      password: z.string().min(1).max(200),
    }),
    response: z.object({
      ok: z.literal(true),
      token: z.string(),
      username: z.string(),
      role: z.string(),
      // Sucursal fija de la cuenta (Etapa 2): null = todas.
      branch: z.string().nullable(),
    }),
    privileged: [
      privileged.authVerifyPassword,
      privileged.authRandomToken,
      privileged.authHashValue,
    ],
    async handler(
      ctx,
      args,
    ): Promise<{
      ok: true;
      token: string;
      username: string;
      role: string;
      branch: string | null;
    }> {
      const username = args.username.trim().toLowerCase();
      const failKey = "staff:" + username;
      if (loginFailuresBlocked(failKey)) {
        throw new Error(
          "Demasiados intentos fallidos con este usuario. Espera 15 minutos e inténtalo de nuevo.",
        );
      }
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.staffUsers)
        .where(eq(schema.staffUsers.username, username))
        .limit(1);
      const user = rows[0];
      if (!user || user.active !== 1) {
        recordLoginFailure(failKey);
        throw new Error("Usuario o contraseña incorrectos.");
      }
      const { ok } = await ctx.executePrivileged(
        privileged.authVerifyPassword,
        { password: args.password, hash: user.passwordHash },
      );
      if (!ok) {
        recordLoginFailure(failKey);
        throw new Error("Usuario o contraseña incorrectos.");
      }
      loginFailures.delete(failKey);
      const { token } = await ctx.executePrivileged(
        privileged.authRandomToken,
        {},
      );
      const tokenHash = await hashValue(ctx, token);
      await db.insert(schema.staffSessions).values({
        tokenHash,
        staffUserId: user.id,
        expiresAt: new Date(
          Date.now() + STAFF_SESSION_DAYS * 86_400_000,
        ),
      });
      ctx.invalidateQueries();
      return {
        ok: true,
        token,
        username: user.username,
        role: user.role,
        branch: user.branch ?? null,
      };
    },
  }),

  getStaffSession: defineAction({
    description:
      "Devuelve el usuario, el rol y la sucursal fija de la sesión del personal dueña del token, o null si no hay sesión vigente (para que cada vista sepa si ya entró, con qué cuenta y — Etapa 2 — a qué sucursal está atada su cocina).",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      session: z
        .object({
          username: z.string(),
          role: z.string(),
          branch: z.string().nullable(),
        })
        .nullable(),
    }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{
      session: { username: string; role: string; branch: string | null } | null;
    }> {
      const user = await findStaffBySession(ctx, args.token);
      return {
        session: user
          ? {
              username: user.username,
              role: user.role,
              branch: user.branch ?? null,
            }
          : null,
      };
    },
  }),

  staffLogout: defineAction({
    description:
      "Cierra la sesión del personal en este dispositivo: la fila de la sesión se borra y el token deja de servir.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({ ok: z.literal(true) }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args): Promise<{ ok: true }> {
      const tokenHash = await hashValue(ctx, args.token);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.staffSessions)
        .where(eq(schema.staffSessions.tokenHash, tokenHash));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listStaffUsers: defineAction({
    description:
      "Lista las cuentas del personal que el dueño creó en Portal → Accesos del personal (usuario, rol — admin, cocina o repartidor —, si está activa y desde cuándo; nunca las contraseñas). Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({ users: z.array(staffUserViewSchema) }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ users: StaffUserView[] }> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.staffUsers)
        .orderBy(asc(schema.staffUsers.id));
      return { users: rows.map(toStaffUserView) };
    },
  }),

  createStaffUser: defineAction({
    description:
      "Crea una cuenta del personal desde el Portal: usuario (único, en minúsculas), contraseña (se guarda con hash scrypt) y rol — admin (el dueño: entra a todas las áreas y al Portal), cocina (la tablet de cocina) o repartidor (el área de repartidores). Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      username: z.string().trim().min(3).max(40),
      password: z
        .string()
        .min(6, "La contraseña necesita al menos 6 caracteres.")
        .max(200),
      role: z.enum(STAFF_ROLES),
    }),
    response: z.object({ user: staffUserViewSchema }),
    privileged: [privileged.authHashValue, privileged.authHashPassword],
    async handler(
      ctx,
      args,
    ): Promise<{ user: StaffUserView }> {
      await requireAdminAccess(ctx, args.staffToken);
      const username = args.username.trim().toLowerCase();
      if (!/^[a-z0-9._-]+$/.test(username)) {
        throw new Error(
          "Usa solo letras, números, punto o guión en el usuario.",
        );
      }
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.staffUsers)
        .where(eq(schema.staffUsers.username, username))
        .limit(1);
      if (existing[0]) throw new Error("Ese usuario ya existe.");
      const { hash } = await ctx.executePrivileged(
        privileged.authHashPassword,
        { password: args.password },
      );
      const inserted = await db
        .insert(schema.staffUsers)
        .values({ username, passwordHash: hash, role: args.role })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("No se pudo crear el usuario.");
      ctx.invalidateQueries();
      return { user: toStaffUserView(row) };
    },
  }),

  setStaffUserActive: defineAction({
    description:
      "Activa o desactiva una cuenta del personal desde el Portal. Al desactivarla, sus sesiones abiertas se cierran y ya no puede entrar; su historial se queda. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      active: z.boolean(),
    }),
    response: z.object({ user: staffUserViewSchema }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ user: StaffUserView }> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      if (!args.active) {
        // Candado contra el modo de arranque (auditoría de
        // seguridad 2026-12-04): los candados del personal se
        // encienden «en cuanto existe» un usuario activo de cada
        // rol, así que desactivar al ÚLTIMO admin activo — o al
        // último usuario activo en total — los apagaría TODOS y
        // el Portal, la cocina y los reembolsos quedarían abiertos
        // a cualquiera sin sesión. Eso no se permite: primero hay
        // que activar (o crear) a otro.
        const allUsers = await db.select().from(schema.staffUsers);
        const target = allUsers.find((user) => user.id === args.id);
        if (target && target.active === 1) {
          const activeUsers = allUsers.filter((user) => user.active === 1);
          const activeAdmins = activeUsers.filter(
            (user) => user.role === "admin",
          );
          if (activeUsers.length <= 1) {
            throw new Error(
              "No puedes desactivar al último usuario activo del personal: los accesos quedarían abiertos. Crea o activa otra cuenta primero.",
            );
          }
          if (target.role === "admin" && activeAdmins.length <= 1) {
            throw new Error(
              "No puedes desactivar al último administrador activo: el Portal quedaría abierto. Crea o activa otro administrador primero.",
            );
          }
        }
      }
      const updated = await db
        .update(schema.staffUsers)
        .set({ active: args.active ? 1 : 0 })
        .where(eq(schema.staffUsers.id, args.id))
        .returning();
      const row = updated[0];
      if (!row) throw new Error("Ese usuario ya no existe.");
      if (!args.active) {
        await db
          .delete(schema.staffSessions)
          .where(eq(schema.staffSessions.staffUserId, args.id));
      }
      ctx.invalidateQueries();
      return { user: toStaffUserView(row) };
    },
  }),

  // Sucursal fija del trabajador (Etapa 2 de cocina): el portal
  // ata una cuenta de cocina a UNA sucursal (o la libera con
  // branch en null = todas). Con sucursal fija, el servidor
  // rechaza sus acciones de cocina sobre pedidos y disponibilidad
  // de otras sucursales y su tablero se queda en la suya. El admin
  // nunca queda atado: aunque la fila trajera valor, los candados
  // lo ignoran para el rol admin.
  setStaffUserBranch: defineAction({
    description:
      "Fija la sucursal de una cuenta del personal desde el Portal (o la libera con branch en null para que trabaje en todas): una cuenta de cocina con sucursal fija solo opera pedidos y disponibilidad de esa sucursal y su tablero se queda en ella. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      branch: z.enum(BRANCHES).nullable(),
    }),
    response: z.object({ user: staffUserViewSchema }),
    privileged: [privileged.authHashValue],
    async handler(
      ctx,
      args,
    ): Promise<{ user: StaffUserView }> {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const updated = await db
        .update(schema.staffUsers)
        .set({ branch: args.branch })
        .where(eq(schema.staffUsers.id, args.id))
        .returning();
      const row = updated[0];
      if (!row) throw new Error("Ese usuario ya no existe.");
      ctx.invalidateQueries();
      return { user: toStaffUserView(row) };
    },
  }),

  setStaffUserPassword: defineAction({
    description:
      "Cambia la contraseña de una cuenta del personal desde el Portal (la nueva se guarda con hash scrypt) y cierra sus sesiones abiertas, para que entre con la nueva. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      id: z.number().int().positive(),
      password: z
        .string()
        .min(6, "La contraseña necesita al menos 6 caracteres.")
        .max(200),
    }),
    response: z.object({ ok: z.literal(true) }),
    privileged: [privileged.authHashValue, privileged.authHashPassword],
    async handler(ctx, args): Promise<{ ok: true }> {
      await requireAdminAccess(ctx, args.staffToken);
      const { hash } = await ctx.executePrivileged(
        privileged.authHashPassword,
        { password: args.password },
      );
      const db = ctx.db<typeof schema>();
      const updated = await db
        .update(schema.staffUsers)
        .set({ passwordHash: hash })
        .where(eq(schema.staffUsers.id, args.id))
        .returning();
      if (!updated[0]) throw new Error("Ese usuario ya no existe.");
      await db
        .delete(schema.staffSessions)
        .where(eq(schema.staffSessions.staffUserId, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- Base de datos de clientes y envíos masivos (Portal) ----------

  listRegisteredCustomers: defineAction({
    description:
      "La base de datos de clientes del Portal: todas las cuentas registradas (nombre, correo, teléfono, si está verificada, si aceptó promociones, desde cuándo y su historial de pedidos ligados a la cuenta: cuántos y cuánto suman), los totales (registrados, verificados y el tamaño de la audiencia de envíos) y los últimos envíos masivos (con la dirección de su imagen promocional cuando el envío salió como MMS, el segmento al que salió y, si la campaña llevó cupón, cuántos pedidos llegaron con ese cupón desde el envío). No incluye contraseñas ni datos de tarjetas. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      customers: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          email: z.string().nullable(),
          phone: z.string(),
          verified: z.boolean(),
          marketingConsent: z.boolean(),
          registeredAt: z.string(),
          orders: z.number(),
          spent: z.number(),
          // Saldo de Crédito Mariachi (centavos; puede ser
          // negativo como ajuste pendiente de un reembolso).
          creditBalance: z.number(),
        }),
      ),
      totals: z.object({
        registered: z.number(),
        verified: z.number(),
        audience: z.number(),
      }),
      broadcasts: z.array(
        z.object({
          id: z.number(),
          body: z.string(),
          // Dirección de la imagen promocional del envío (MMS), o
          // null si el envío fue de solo texto.
          imageUrl: z.string().nullable(),
          // Segmento de la audiencia al que salió el envío
          // («todos» en los envíos anteriores a los segmentos).
          segment: z.string(),
          // Cupón de la campaña cuando el dueño lo escribió, o null.
          couponCode: z.string().nullable(),
          // Pedidos que llegaron con ese cupón desde el envío
          // (mismo código, sin importar mayúsculas); null cuando
          // el envío no llevó cupón.
          couponOrders: z.number().nullable(),
          audience: z.number(),
          sent: z.number(),
          failed: z.number(),
          createdAt: z.string(),
        }),
      ),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const all = await db
        .select()
        .from(schema.customers)
        .orderBy(desc(schema.customers.createdAt));
      // «Registrado» = cuenta de verdad: con contraseña (sistema
      // anterior) o con el correo verificado (código por correo).
      const registered = all.filter(
        (row) => row.passwordHash != null || row.emailVerified === 1,
      );
      const ids = registered.map((row) => row.id);
      const orderStats = new Map<
        number,
        { count: number; spent: number }
      >();
      if (ids.length > 0) {
        const orderRows = await db
          .select()
          .from(schema.orders)
          .where(inArray(schema.orders.customerId, ids));
        for (const order of orderRows) {
          if (order.customerId == null) continue;
          const entry = orderStats.get(order.customerId) ?? {
            count: 0,
            spent: 0,
          };
          entry.count += 1;
          entry.spent += order.total;
          orderStats.set(order.customerId, entry);
        }
      }
      const audienceRows = await broadcastAudience(ctx);
      const broadcasts = await db
        .select()
        .from(schema.broadcastLog)
        .orderBy(desc(schema.broadcastLog.id))
        .limit(10);
      return {
        customers: registered.slice(0, 500).map((row) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          phone: row.phone,
          verified: row.emailVerified === 1,
          marketingConsent: row.marketingConsent === 1,
          registeredAt: row.createdAt.toISOString(),
          orders: orderStats.get(row.id)?.count ?? 0,
          spent: orderStats.get(row.id)?.spent ?? 0,
          creditBalance: row.creditBalance ?? 0,
        })),
        totals: {
          registered: registered.length,
          verified: registered.filter(
            (row) => row.emailVerified === 1,
          ).length,
          audience: audienceRows.length,
        },
        broadcasts: await Promise.all(
          broadcasts.map(async (row) => {
            let couponOrders: number | null = null;
            if (row.couponCode) {
              const wanted = row.couponCode.trim().toLowerCase();
              const laterOrders = await db
                .select({ couponCode: schema.orders.couponCode })
                .from(schema.orders)
                .where(gte(schema.orders.createdAt, row.createdAt));
              couponOrders = laterOrders.filter(
                (order) =>
                  order.couponCode != null &&
                  order.couponCode.trim().toLowerCase() === wanted,
              ).length;
            }
            return {
              id: row.id,
              body: row.body,
              imageUrl: row.imageBlobKey
                ? await ctx.blobs.getUrl(row.imageBlobKey)
                : null,
              segment: row.segment,
              couponCode: row.couponCode,
              couponOrders,
              audience: row.audience,
              sent: row.sent,
              failed: row.failed,
              createdAt: row.createdAt.toISOString(),
            };
          }),
        ),
      };
    },
  }),

  getMyCredit: defineAction({
    description:
      "El Crédito Mariachi del cliente con sesión iniciada: su saldo del libro, lo que puede gastar ahora (saldo menos las reservas de sus pedidos activos) y su historial completo de movimientos (ganado, gastado, devoluciones, retiros y ajustes manuales), del más nuevo al más viejo. Sin sesión vigente devuelve null: los invitados no tienen crédito.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      credit: z
        .object({
          balance: z.number(),
          available: z.number(),
          movements: z.array(creditMovementViewSchema),
        })
        .nullable(),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) return { credit: null };
      const { balance, available } = await customerCreditAvailable(
        ctx,
        account.id,
      );
      return {
        credit: {
          balance,
          available,
          movements: await creditHistoryFor(ctx, account.id),
        },
      };
    },
  }),

  getCustomerCredit: defineAction({
    description:
      "El Crédito Mariachi de UN cliente para el Portal (Base de datos de clientes): su saldo, su disponible y su historial completo de movimientos. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      customerId: z.number().int().positive(),
    }),
    response: z.object({
      balance: z.number(),
      available: z.number(),
      movements: z.array(creditMovementViewSchema),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const { balance, available } = await customerCreditAvailable(
        ctx,
        args.customerId,
      );
      return {
        balance,
        available,
        movements: await creditHistoryFor(ctx, args.customerId),
      };
    },
  }),

  adjustCustomerCredit: defineAction({
    description:
      "Ajuste manual del Crédito Mariachi de un cliente desde el Portal: suma o resta el monto indicado (centavos, con signo, nunca 0) y lo deja asentado en el libro como movimiento 'manual' con el MOTIVO obligatorio y el usuario del personal que lo hizo. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      customerId: z.number().int().positive(),
      amount: z.number().int().min(-100_000_000).max(100_000_000),
      reason: z.string().trim().min(1).max(300),
    }),
    response: z.object({
      balance: z.number(),
      available: z.number(),
      movements: z.array(creditMovementViewSchema),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      if (args.amount === 0) {
        throw new Error("El ajuste debe ser mayor o menor que cero.");
      }
      if (!args.reason.trim()) {
        throw new Error("Escribe el motivo del ajuste: es obligatorio.");
      }
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.customers)
        .where(eq(schema.customers.id, args.customerId))
        .limit(1);
      const customer = rows[0];
      if (!customer || !isAccountRow(customer)) {
        throw new Error("No encontramos esa cuenta de cliente.");
      }
      const staffUser = args.staffToken
        ? await findStaffBySession(ctx, args.staffToken)
        : null;
      const actor = staffUser?.username ?? "portal";
      await withCustomerCreditLock(args.customerId, async () => {
        await insertCreditMovement(ctx, {
          customerId: args.customerId,
          orderId: null,
          type: "manual",
          amount: args.amount,
          reason: args.reason.trim(),
          actor,
        });
      });
      const { balance, available } = await customerCreditAvailable(
        ctx,
        args.customerId,
      );
      return {
        balance,
        available,
        movements: await creditHistoryFor(ctx, args.customerId),
      };
    },
  }),

  startGiftCardPayment: defineAction({
    description:
      "Empieza la compra de una tarjeta de regalo digital: crea la tarjeta en estado 'pendiente' (su código ya existe, pero nadie puede canjearla) y su PaymentIntent de Stripe por el monto exacto, para pagar SIN salir de la app en el formulario incrustado. La tarjeta solo se vuelve 'activa' cuando el pago se confirma con Stripe (confirmGiftCardPayment o el webhook). No es un pedido: no crea filas en pedidos ni entra en reportes.",
    request: z.object({
      token: z.string().min(1).max(200).optional(),
      profileKey: z.string().min(8).max(80),
      amountCents: z
        .number()
        .int()
        .min(GIFT_CARD_MIN_CENTS)
        .max(GIFT_CARD_MAX_CENTS),
      buyerName: z.string().trim().max(80).default(""),
      recipientName: z.string().trim().min(1).max(80),
      delivery: z.enum(["sms", "compartir"]),
      recipientPhone: z.string().trim().max(40).optional(),
      message: z.string().trim().max(300).optional(),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
      saveCard: z.boolean().default(false),
    }),
    response: z.object({
      card: giftCardViewSchema,
      clientSecret: z.string().nullable(),
      livemode: z.boolean(),
    }),
    privileged: [
      privileged.stripeCreatePaymentIntent,
      privileged.authHashValue,
    ],
    async handler(ctx, args) {
      if (!args.recipientName.trim()) {
        throw new Error("Escribe el nombre de quien recibe el regalo.");
      }
      let recipientPhone: string | null = null;
      if (args.delivery === "sms") {
        recipientPhone = args.recipientPhone
          ? normalizeCustomerPhone(args.recipientPhone)
          : null;
        if (!recipientPhone) {
          throw new Error(
            "Escribe el teléfono de quien recibe: el enlace va por SMS.",
          );
        }
      }
      const buyer = await resolveGiftBuyer(ctx, args);
      const code = await generateGiftCode(ctx);
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.giftCards)
        .values({
          code,
          amount: args.amountCents,
          status: "pendiente",
          buyerCustomerId: buyer.id,
          buyerName: args.buyerName.trim() || buyer.name || "",
          recipientName: args.recipientName.trim(),
          recipientPhone,
          message: args.message?.trim() ? args.message.trim() : null,
          delivery: args.delivery,
          lang: args.lang,
          updatedAt: new Date(),
        })
        .returning();
      const card = inserted[0];
      if (!card) throw new Error("No se pudo crear la tarjeta de regalo.");
      const intent = await ctx.executePrivileged(
        privileged.stripeCreatePaymentIntent,
        {
          amountCents: args.amountCents,
          orderKey: "regalo-" + code,
          customerId: buyer.stripeCustomerId ?? null,
          saveCard: args.saveCard && !!buyer.stripeCustomerId,
          description: "Tarjeta de regalo El Mariachi",
        },
      );
      await db
        .update(schema.giftCards)
        .set({
          stripePaymentIntentId: intent.paymentIntentId,
          updatedAt: new Date(),
        })
        .where(eq(schema.giftCards.id, card.id));
      ctx.invalidateQueries();
      return {
        card: toGiftCardView({
          ...card,
          stripePaymentIntentId: intent.paymentIntentId,
        }),
        clientSecret: intent.clientSecret,
        livemode: intent.livemode,
      };
    },
  }),

  createGiftCardCheckout: defineAction({
    description:
      "El respaldo de la compra de una tarjeta de regalo en la página segura de Stripe (cuando el formulario incrustado no carga): crea la tarjeta 'pendiente' y su sesión de Checkout por el monto exacto; al volver de Stripe, el enlace ?regalo=<code> y la confirmación asientan el pago igual que con el formulario incrustado.",
    request: z.object({
      token: z.string().min(1).max(200).optional(),
      profileKey: z.string().min(8).max(80),
      amountCents: z
        .number()
        .int()
        .min(GIFT_CARD_MIN_CENTS)
        .max(GIFT_CARD_MAX_CENTS),
      buyerName: z.string().trim().max(80).default(""),
      recipientName: z.string().trim().min(1).max(80),
      delivery: z.enum(["sms", "compartir"]),
      recipientPhone: z.string().trim().max(40).optional(),
      message: z.string().trim().max(300).optional(),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
    }),
    response: z.object({
      card: giftCardViewSchema,
      checkoutUrl: z.string(),
    }),
    privileged: [
      privileged.stripeCreateCheckout,
      privileged.authHashValue,
    ],
    async handler(ctx, args) {
      if (!args.recipientName.trim()) {
        throw new Error("Escribe el nombre de quien recibe el regalo.");
      }
      let recipientPhone: string | null = null;
      if (args.delivery === "sms") {
        recipientPhone = args.recipientPhone
          ? normalizeCustomerPhone(args.recipientPhone)
          : null;
        if (!recipientPhone) {
          throw new Error(
            "Escribe el teléfono de quien recibe: el enlace va por SMS.",
          );
        }
      }
      const buyer = await resolveGiftBuyer(ctx, args);
      const code = await generateGiftCode(ctx);
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.giftCards)
        .values({
          code,
          amount: args.amountCents,
          status: "pendiente",
          buyerCustomerId: buyer.id,
          buyerName: args.buyerName.trim() || buyer.name || "",
          recipientName: args.recipientName.trim(),
          recipientPhone,
          message: args.message?.trim() ? args.message.trim() : null,
          delivery: args.delivery,
          lang: args.lang,
          updatedAt: new Date(),
        })
        .returning();
      const card = inserted[0];
      if (!card) throw new Error("No se pudo crear la tarjeta de regalo.");
      const session = await ctx.executePrivileged(
        privileged.stripeCreateCheckout,
        {
          orderKey: "regalo-" + code,
          lines: [
            {
              name:
                "Tarjeta de regalo El Mariachi · " +
                moneyText(args.amountCents),
              unitAmount: args.amountCents,
              quantity: 1,
            },
          ],
          discountCents: 0,
          discountLabel: "Descuento",
          lang: args.lang,
          customerId: buyer.stripeCustomerId ?? null,
          successUrl: appUrl() + "/?regalo=" + code,
          cancelUrl: appUrl() + "/",
        },
      );
      await db
        .update(schema.giftCards)
        .set({
          stripeSessionId: session.sessionId,
          updatedAt: new Date(),
        })
        .where(eq(schema.giftCards.id, card.id));
      ctx.invalidateQueries();
      return {
        card: toGiftCardView({
          ...card,
          stripeSessionId: session.sessionId,
        }),
        checkoutUrl: session.url,
      };
    },
  }),

  confirmGiftCardPayment: defineAction({
    description:
      "Confirma con Stripe el pago de una tarjeta de regalo del comprador (por su código): si el cargo pasó por el monto exacto, la tarjeta queda 'activa' y sale su SMS de entrega si la entrega es por SMS — una sola vez, aunque se llame muchas veces (el webhook es el otro camino y no duplica). Si el pago aún no pasa, la tarjeta sigue 'pendiente' y se devuelve tal cual.",
    request: z.object({
      code: z.string().min(4).max(20),
      token: z.string().min(1).max(200).optional(),
      profileKey: z.string().min(8).max(80),
    }),
    response: z.object({ card: giftCardViewSchema }),
    privileged: [
      privileged.stripeGetPaymentIntent,
      privileged.stripeGetCheckout,
      privileged.twilioSendSms,
      privileged.authHashValue,
    ],
    async handler(ctx, args) {
      const buyer = await resolveGiftBuyer(ctx, args);
      const card = await findGiftCardByCode(ctx, args.code);
      if (!card || card.buyerCustomerId !== buyer.id) {
        throw new Error("No encontramos ninguna tarjeta con ese código.");
      }
      const settled = await settleGiftCard(ctx, card);
      return { card: toGiftCardView(settled) };
    },
  }),

  getGiftCard: defineAction({
    description:
      "La vista previa pública de una tarjeta de regalo para la pantalla de canje (el enlace ?regalo=<code> o el código escrito a mano): monto, de parte de quién, para quién y el mensaje, con su estado. No expone teléfonos ni datos del comprador. Si el código no existe, devuelve null — el mismo aviso para un código inventado que para uno con un error, sin decir qué parte falló.",
    request: z.object({ code: z.string().min(4).max(20) }),
    response: z.object({
      preview: z
        .object({
          code: z.string(),
          amount: z.number(),
          status: z.enum(["pendiente", "activa", "canjeada", "anulada"]),
          buyerName: z.string(),
          recipientName: z.string(),
          message: z.string().nullable(),
        })
        .nullable(),
    }),
    async handler(ctx, args) {
      const card = await findGiftCardByCode(ctx, args.code);
      if (!card) return { preview: null };
      return {
        preview: {
          code: card.code,
          amount: card.amount,
          status: card.status as
            | "pendiente"
            | "activa"
            | "canjeada"
            | "anulada",
          buyerName: card.buyerName ?? "",
          recipientName: card.recipientName ?? "",
          message: card.message ?? null,
        },
      };
    },
  }),

  claimGiftCard: defineAction({
    description:
      "Canjea una tarjeta de regalo en la cuenta del cliente con sesión vigente: el monto entra a su Crédito Mariachi como movimiento 'gift' del libro, una sola vez (el paso a 'canjeada' es atómico por estado). Sin sesión no se canjea nada: el crédito vive en cuentas. Devuelve la tarjeta y el saldo nuevo.",
    request: z.object({
      code: z.string().min(4).max(20),
      token: z.string().min(1).max(200),
    }),
    response: z.object({
      card: giftCardViewSchema,
      balance: z.number(),
      available: z.number(),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account) {
        throw new Error("Para canjear la tarjeta entra primero a tu cuenta.");
      }
      const card = await findGiftCardByCode(ctx, args.code);
      if (!card) {
        throw new Error("No encontramos ninguna tarjeta con ese código.");
      }
      if (card.status === "canjeada") {
        throw new Error("Esa tarjeta ya fue canjeada.");
      }
      if (card.status === "anulada") {
        throw new Error("Esa tarjeta fue anulada.");
      }
      if (card.status !== "activa") {
        throw new Error(
          "Esa tarjeta todavía no está activa: su pago no se ha confirmado.",
        );
      }
      const claimed = await claimGiftCardFor(ctx, card, account);
      const { balance, available } = await customerCreditAvailable(
        ctx,
        account.id,
      );
      return { card: toGiftCardView(claimed), balance, available };
    },
  }),

  listMyGiftCards: defineAction({
    description:
      "Las tarjetas de regalo que ESTE cliente ha comprado (con su cuenta o desde este dispositivo), de la más nueva a la más vieja, con su estado: pendiente de pago, activa, canjeada o anulada. Al leer, las que sigan 'pendiente' reintentan su asentamiento con Stripe (el mismo auto-arreglo de los pedidos): si su pago ya pasó, quedan 'activas' en esta misma respuesta.",
    request: z.object({
      token: z.string().min(1).max(200).optional(),
      profileKey: z.string().min(8).max(80),
    }),
    response: z.object({ cards: z.array(giftCardViewSchema) }),
    privileged: [
      privileged.stripeGetPaymentIntent,
      privileged.stripeGetCheckout,
      privileged.twilioSendSms,
      privileged.authHashValue,
    ],
    async handler(ctx, args) {
      const buyer = await resolveGiftBuyer(ctx, args);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.giftCards)
        .where(eq(schema.giftCards.buyerCustomerId, buyer.id))
        .orderBy(desc(schema.giftCards.id))
        .limit(50);
      const cards: GiftCardView[] = [];
      for (const row of rows) {
        const settled =
          row.status === "pendiente" ? await settleGiftCard(ctx, row) : row;
        cards.push(toGiftCardView(settled));
      }
      return { cards };
    },
  }),

  resendGiftCardSms: defineAction({
    description:
      "Reenvía el SMS de entrega de una tarjeta de regalo a su destinatario (solo quien la compró, solo si la entrega fue por SMS y la tarjeta sigue activa). Devuelve si el SMS salió.",
    request: z.object({
      code: z.string().min(4).max(20),
      token: z.string().min(1).max(200).optional(),
      profileKey: z.string().min(8).max(80),
    }),
    response: z.object({ card: giftCardViewSchema, sent: z.boolean() }),
    privileged: [privileged.twilioSendSms, privileged.authHashValue],
    async handler(ctx, args) {
      const buyer = await resolveGiftBuyer(ctx, args);
      const card = await findGiftCardByCode(ctx, args.code);
      if (!card || card.buyerCustomerId !== buyer.id) {
        throw new Error("No encontramos ninguna tarjeta con ese código.");
      }
      if (card.delivery !== "sms") {
        throw new Error("Esa tarjeta no se entregó por SMS.");
      }
      if (card.status !== "activa") {
        throw new Error("Esa tarjeta ya no está activa.");
      }
      // Freno de reenvíos (auditoría de seguridad 2026-12-04): el
      // SMS sale del saldo de Twilio del negocio y llega al
      // teléfono del destinatario; sin tope, el comprador podía
      // reenviarlo sin límite (gasto y acoso). Máximo
      // GIFT_SMS_MAX_PER_HOUR envíos «regalo» por hora a ese
      // teléfono, contados en sms_log (el envío original cuenta).
      const recipientTo = card.recipientPhone
        ? smsToE164(card.recipientPhone)
        : null;
      if (recipientTo) {
        const db = ctx.db<typeof schema>();
        const sentRows = await db
          .select({ id: schema.smsLog.id })
          .from(schema.smsLog)
          .where(
            and(
              eq(schema.smsLog.event, "regalo"),
              eq(schema.smsLog.toPhone, recipientTo),
              eq(schema.smsLog.status, "enviado"),
              gte(
                schema.smsLog.createdAt,
                new Date(Date.now() - 60 * 60 * 1000),
              ),
            ),
          );
        if (sentRows.length >= GIFT_SMS_MAX_PER_HOUR) {
          throw new Error(
            "Ya se reenvió esta tarjeta varias veces en la última hora. Espera un poco antes de reenviarla de nuevo.",
          );
        }
      }
      const sent = await sendGiftCardSms(ctx, card);
      const fresh = (await findGiftCardByCode(ctx, card.code)) ?? card;
      return { card: toGiftCardView(fresh), sent };
    },
  }),

  listGiftCardsAdmin: defineAction({
    description:
      "El Portal → Tarjetas de regalo: todas las tarjetas compradas (con buscador por código), su estado y los totales del programa (vendidas, canjeadas y el saldo que sigue vivo sin canjear). Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      search: z.string().trim().max(20).optional(),
    }),
    response: z.object({
      cards: z.array(
        giftCardViewSchema.extend({
          recipientPhone: z.string().nullable(),
          claimedByLabel: z.string(),
        }),
      ),
      totals: z.object({
        soldCount: z.number(),
        soldAmount: z.number(),
        claimedCount: z.number(),
        pendingBalance: z.number(),
      }),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const all = await db
        .select()
        .from(schema.giftCards)
        .orderBy(desc(schema.giftCards.id));
      let soldCount = 0;
      let soldAmount = 0;
      let claimedCount = 0;
      let pendingBalance = 0;
      for (const row of all) {
        if (row.status === "activa" || row.status === "canjeada") {
          soldCount += 1;
          soldAmount += row.amount;
        }
        if (row.status === "canjeada") claimedCount += 1;
        if (row.status === "activa") pendingBalance += row.amount;
      }
      const search = args.search ? normalizeGiftCode(args.search) : "";
      const filtered = search
        ? all.filter((row) => row.code.includes(search))
        : all;
      const claimerIds = [
        ...new Set(
          filtered
            .map((row) => row.claimedBy)
            .filter((id): id is number => id != null),
        ),
      ];
      const claimerLabel = new Map<number, string>();
      if (claimerIds.length > 0) {
        const claimers = await db
          .select({
            id: schema.customers.id,
            name: schema.customers.name,
            email: schema.customers.email,
          })
          .from(schema.customers)
          .where(inArray(schema.customers.id, claimerIds));
        for (const claimer of claimers) {
          claimerLabel.set(
            claimer.id,
            claimer.name?.trim() || claimer.email || "",
          );
        }
      }
      return {
        cards: filtered.slice(0, 200).map((row) => ({
          ...toGiftCardView(row),
          recipientPhone: row.recipientPhone ?? null,
          claimedByLabel:
            row.claimedBy != null
              ? (claimerLabel.get(row.claimedBy) ?? "")
              : "",
        })),
        totals: { soldCount, soldAmount, claimedCount, pendingBalance },
      };
    },
  }),

  voidGiftCard: defineAction({
    description:
      "Anula una tarjeta de regalo desde el Portal y devuelve su pago completo a la tarjeta del comprador (reembolso de Stripe del cargo original). Solo tarjetas SIN canjear: una canjeada ya es crédito de otra persona y jamás se anula. Si la tarjeta seguía 'pendiente' pero su pago ya había pasado, se asienta en silencio (sin SMS) y también se reembolsa; si nunca se pagó, se anula sin reembolso. Reservado al encargado, como los demás reembolsos.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      code: z.string().min(4).max(20),
    }),
    response: z.object({ card: giftCardViewSchema }),
    privileged: [
      privileged.stripeRefundPayment,
      privileged.stripeGetPaymentIntent,
      privileged.stripeGetCheckout,
      privileged.authHashValue,
    ],
    async handler(ctx, args) {
      await requireRefundManager(ctx, args.staffToken);
      const found = await findGiftCardByCode(ctx, args.code);
      if (!found) {
        throw new Error("No encontramos ninguna tarjeta con ese código.");
      }
      if (found.status === "canjeada") {
        throw new Error("Una tarjeta canjeada ya no se puede anular.");
      }
      if (found.status === "anulada") {
        throw new Error("Esa tarjeta ya está anulada.");
      }
      // Asentamiento silencioso: si el pago ya había pasado, la
      // tarjeta queda 'activa' (sin mandar su SMS) y se reembolsa
      // como cualquier otra activa; si no, se anula sin reembolso.
      const card = await settleGiftCard(ctx, found, { silent: true });
      const db = ctx.db<typeof schema>();
      if (card.status === "activa" && !card.stripePaymentIntentId) {
        throw new Error(
          "Esa tarjeta no tiene un cargo de Stripe que reembolsar.",
        );
      }
      // PRIMERO se reclama el estado 'anulada' (condicionado al
      // estado exacto recién asentado) y DESPUÉS se reembolsa.
      // Antes el reembolso salía primero: si el destinatario
      // canjeaba la tarjeta mientras la llamada a Stripe estaba en
      // curso, la anulación fallaba pero el dinero YA se había
      // devuelto — la casa perdía el crédito y el efectivo
      // (auditoría 2026-12-04).
      const now = new Date();
      const claimed = await db
        .update(schema.giftCards)
        .set({ status: "anulada", voidedAt: now, updatedAt: now })
        .where(
          and(
            eq(schema.giftCards.id, card.id),
            eq(schema.giftCards.status, card.status),
          ),
        )
        .returning();
      const voided = claimed[0];
      if (!voided) {
        const fresh = await findGiftCardByCode(ctx, card.code);
        if (fresh?.status === "canjeada") {
          throw new Error("Una tarjeta canjeada ya no se puede anular.");
        }
        throw new Error("Esa tarjeta ya está anulada.");
      }
      if (card.status === "activa") {
        try {
          const refund = await ctx.executePrivileged(
            privileged.stripeRefundPayment,
            {
              paymentIntentId: card.stripePaymentIntentId as string,
              idempotencyKey: "gift-void-" + card.id,
            },
          );
          const withRefund = await db
            .update(schema.giftCards)
            .set({ refundId: refund.refundId, updatedAt: new Date() })
            .where(eq(schema.giftCards.id, card.id))
            .returning();
          ctx.invalidateQueries();
          return { card: toGiftCardView(withRefund[0] ?? voided) };
        } catch (error) {
          // El reembolso NO salió: se devuelve la tarjeta a
          // 'activa' para que el encargado pueda reintentar (nadie
          // pudo canjearla mientras tanto: ya estaba 'anulada').
          await db
            .update(schema.giftCards)
            .set({ status: "activa", voidedAt: null, updatedAt: new Date() })
            .where(
              and(
                eq(schema.giftCards.id, card.id),
                eq(schema.giftCards.status, "anulada"),
              ),
            );
          throw error;
        }
      }
      ctx.invalidateQueries();
      return { card: toGiftCardView(voided) };
    },
  }),

  getMyReferral: defineAction({
    description:
      "La pantalla «Invita a un amigo» de una cuenta: su código de invitación personal (nace la primera vez que se pide y ya no cambia), el primer nombre de quien la invitó a ella (si alguien lo hizo), su lista de amigos ligados con su estado (se registró / ya pidió / recompensa ganada) y los totales del programa (registrados, que ya pidieron y crédito ganado a $5 por amigo). Solo cuentas: un invitado no tiene código.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      code: z.string(),
      invitedByName: z.string().nullable(),
      friends: z.array(
        z.object({
          name: z.string(),
          status: z.enum(["registrado", "pidio"]),
          rewardPaid: z.boolean(),
          boundAt: z.string(),
        }),
      ),
      stats: z.object({
        registered: z.number(),
        ordered: z.number(),
        earnedCents: z.number(),
      }),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      const account = await findCustomerBySession(ctx, args.token);
      if (!account || !isAccountRow(account)) {
        throw new Error("Entra a tu cuenta para invitar a tus amigos.");
      }
      const code = await ensureReferralCode(ctx, account);
      const db = ctx.db<typeof schema>();
      const friendRows = await db
        .select()
        .from(schema.customers)
        .where(eq(schema.customers.referredBy, account.id))
        .orderBy(asc(schema.customers.id));
      const friends = [];
      let ordered = 0;
      let earnedCents = 0;
      for (const friend of friendRows) {
        const first = await firstCompletedOrderOf(ctx, friend.id);
        const rewardPaid = friend.referralRewardOrderId != null;
        if (first) ordered += 1;
        if (rewardPaid) earnedCents += REFERRAL_REWARD_CENTS;
        friends.push({
          name: firstNameOf(friend.name),
          status: (first ? "pidio" : "registrado") as
            | "registrado"
            | "pidio",
          rewardPaid,
          boundAt: (friend.referredAt ?? friend.createdAt).toISOString(),
        });
      }
      let invitedByName: string | null = null;
      if (account.referredBy) {
        const inviters = await db
          .select({ name: schema.customers.name })
          .from(schema.customers)
          .where(eq(schema.customers.id, account.referredBy))
          .limit(1);
        if (inviters[0]) invitedByName = firstNameOf(inviters[0].name);
      }
      return {
        code,
        invitedByName,
        friends,
        stats: {
          registered: friendRows.length,
          ordered,
          earnedCents,
        },
      };
    },
  }),

  checkReferralCode: defineAction({
    description:
      "Comprueba un código de invitación antes del registro (el enlace ?invita= o el código escrito a mano en el formulario): dice si es de una cuenta real y el primer nombre de quien invita, para que el amigo vea «Te invitó {nombre}» antes de crear su cuenta. El código de invitación es público por diseño (se comparte), así que esta comprobación no pide sesión.",
    request: z.object({ code: z.string().trim().min(4).max(20) }),
    response: z.object({
      valid: z.boolean(),
      inviterName: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const inviter = await findCustomerByReferralCode(ctx, args.code);
      if (!inviter || !isAccountRow(inviter)) {
        return { valid: false, inviterName: null };
      }
      return { valid: true, inviterName: firstNameOf(inviter.name) };
    },
  }),

  listReferralsAdmin: defineAction({
    description:
      "Portal → Invitaciones: el registro del programa «Invita a un amigo» — quién invitó a quién, cuándo se ligó, si el amigo ya completó su primer pedido (su código y sus productos), si la recompensa de $5 ya se pagó y cuándo, y los totales del programa. Solo lectura. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
    }),
    response: z.object({
      entries: z.array(
        z.object({
          inviterName: z.string(),
          inviterEmail: z.string(),
          friendName: z.string(),
          friendEmail: z.string(),
          boundAt: z.string(),
          status: z.enum(["registrado", "pidio"]),
          orderCode: z.string().nullable(),
          orderSubtotal: z.number().nullable(),
          rewardPaid: z.boolean(),
          rewardAt: z.string().nullable(),
        }),
      ),
      totals: z.object({
        invitations: z.number(),
        friendsOrdered: z.number(),
        rewardsPaid: z.number(),
        creditPaidCents: z.number(),
      }),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      const friendRows = await db
        .select()
        .from(schema.customers)
        .where(isNotNull(schema.customers.referredBy))
        .orderBy(desc(schema.customers.referredAt))
        .limit(200);
      const inviterIds = [
        ...new Set(
          friendRows
            .map((friend) => friend.referredBy)
            .filter((id): id is number => id != null),
        ),
      ];
      const inviterRows = inviterIds.length
        ? await db
            .select()
            .from(schema.customers)
            .where(inArray(schema.customers.id, inviterIds))
        : [];
      const inviterById = new Map(inviterRows.map((row) => [row.id, row]));
      const entries = [];
      let friendsOrdered = 0;
      let rewardsPaid = 0;
      for (const friend of friendRows) {
        const inviter = friend.referredBy
          ? inviterById.get(friend.referredBy)
          : undefined;
        const first = await firstCompletedOrderOf(ctx, friend.id);
        const rewardPaid = friend.referralRewardOrderId != null;
        if (first) friendsOrdered += 1;
        if (rewardPaid) rewardsPaid += 1;
        entries.push({
          inviterName: inviter?.name ?? "",
          inviterEmail: inviter?.email ?? "",
          friendName: friend.name,
          friendEmail: friend.email ?? "",
          boundAt: (friend.referredAt ?? friend.createdAt).toISOString(),
          status: (first ? "pidio" : "registrado") as
            | "registrado"
            | "pidio",
          orderCode: first?.code ?? null,
          orderSubtotal: first?.subtotal ?? null,
          rewardPaid,
          rewardAt: friend.referralRewardAt
            ? friend.referralRewardAt.toISOString()
            : null,
        });
      }
      return {
        entries,
        totals: {
          invitations: friendRows.length,
          friendsOrdered,
          rewardsPaid,
          creditPaidCents: rewardsPaid * REFERRAL_REWARD_CENTS,
        },
      };
    },
  }),

  getBroadcastAudiencePreview: defineAction({
    description:
      "Cuántos clientes de la audiencia de envíos masivos caen en un segmento de las campañas SMS inteligentes («todos», «dormidos», «frecuentes» o «nuevos»), para que el compositor del Portal muestre el tamaño del segmento antes de enviar. La audiencia es la de siempre: cuentas verificadas que aceptaron promociones y tienen teléfono válido. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      segment: z.enum(BROADCAST_SEGMENTS).default("todos"),
    }),
    response: z.object({
      count: z.number(),
    }),
    privileged: [privileged.authHashValue],
    async handler(ctx, args) {
      await requireAdminAccess(ctx, args.staffToken);
      const audience = await broadcastAudience(ctx, args.segment);
      return { count: audience.length };
    },
  }),

  sendBroadcastSms: defineAction({
    description:
      "Manda una promoción o recordatorio por SMS a la audiencia de la base de datos de clientes (o a uno de sus segmentos: «dormidos», «frecuentes» o «nuevos»): cuentas verificadas que aceptaron recibir promociones y tienen teléfono válido (máximo 300 por envío). El mensaje sale con la conexión de Twilio del dueño, con «El Mariachi:» al frente; el envío queda en el registro de envíos masivos con su segmento y el código de cupón de la campaña cuando el dueño lo escribe, y cada SMS en el registro de SMS con el evento «promocion». Si el dueño adjunta una imagen promocional (JPEG, PNG o WebP), el mensaje sale como MMS (texto + imagen): la foto se guarda como blob propio y Twilio la descarga de la dirección pública de la app guardada en Avisos SMS — sin esa dirección el envío con imagen se rechaza con el aviso de escribirla primero. Devuelve cuántos salieron y cuántos fallaron. Exige la sesión de admin en cuanto existe un admin activo.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      message: z.string().trim().min(1).max(600),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
      // Segmento de la audiencia al que sale el envío (campañas
      // SMS inteligentes); sin segmento, a toda la audiencia.
      segment: z.enum(BROADCAST_SEGMENTS).default("todos"),
      // Cupón de la campaña, tal como el dueño lo creó en
      // Promociones: se guarda con el envío para medir cuántos
      // pedidos llegan con ese código. No se manda en el mensaje;
      // el texto lo escribe el dueño.
      couponCode: z.string().trim().max(40).optional(),
      // Imagen promocional opcional del envío (base64, como las
      // fotos del Portal): con imagen, el mensaje sale como MMS.
      image: z
        .object({
          dataBase64: z.string().min(1),
          mimeType: z.string(),
        })
        .optional(),
    }),
    response: z.object({
      ok: z.literal(true),
      audience: z.number(),
      sent: z.number(),
      failed: z.number(),
    }),
    privileged: [privileged.authHashValue, privileged.twilioSendSms],
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; audience: number; sent: number; failed: number }> {
      await requireAdminAccess(ctx, args.staffToken);
      // Primero se resuelve la audiencia del segmento elegido: si
      // el segmento está vacío, el aviso nombra el segmento y no se
      // sigue (ni siquiera se revisa la conexión de Twilio).
      const segment = args.segment ?? "todos";
      const audience = (await broadcastAudience(ctx, segment)).slice(
        0,
        BROADCAST_MAX_AUDIENCE,
      );
      if (audience.length === 0) {
        if (segment === "dormidos") {
          throw new Error(
            "Todavía no hay clientes en el segmento «Dormidos»: se llena con clientes de la audiencia cuyo último pedido fue hace 21 días o más.",
          );
        }
        if (segment === "frecuentes") {
          throw new Error(
            "Todavía no hay clientes en el segmento «Frecuentes»: se llena con clientes de la audiencia con 3 pedidos o más.",
          );
        }
        if (segment === "nuevos") {
          throw new Error(
            "Todavía no hay clientes en el segmento «Nuevos»: se llena con cuentas de la audiencia creadas hace 3 días o más que todavía no piden.",
          );
        }
        throw new Error(
          "Todavía no hay clientes en la audiencia: se llena con cuentas verificadas que acepten recibir promociones.",
        );
      }
      const settings = await loadSmsSettings(ctx);
      if (!smsConfigured(settings)) {
        throw new Error(
          "Primero conecta Twilio en Portal → Avisos SMS: sin esa conexión no se puede enviar.",
        );
      }
      // Con imagen, el mensaje sale como MMS: Twilio descarga la
      // foto de una dirección pública, así que hace falta la
      // dirección pública de la app (Portal → Avisos SMS). La foto
      // se guarda como blob propio y su dirección se arma con esa
      // base + la ruta del blob.
      let imageBlobKey: string | null = null;
      let mediaUrl: string | undefined;
      if (args.image) {
        const { bytes, extension } = decodePortalImage(args.image);
        const publicBase = settings.publicUrl.trim().replace(/\/+$/, "");
        if (!publicBase) {
          throw new Error(
            "Para enviar la imagen falta la dirección pública de la app: escríbela en Portal → Avisos SMS (es la dirección de tu página cuando esté publicada) y vuelve a intentar el envío.",
          );
        }
        imageBlobKey =
          "broadcast-images/" + Date.now().toString(36) + "." + extension;
        await ctx.blobs.put(imageBlobKey, bytes, {
          contentType: args.image.mimeType,
        });
        const blobUrl = await ctx.blobs.getUrl(imageBlobKey);
        mediaUrl = publicBase + "/" + blobUrl.replace(/^\.\//, "");
      }
      const body = "El Mariachi: " + args.message.trim();
      let sent = 0;
      let failed = 0;
      for (const customer of audience) {
        const to = smsToE164(customer.phone);
        if (!to) {
          failed += 1;
          continue;
        }
        const result = await attemptSms(ctx, {
          settings,
          orderId: null,
          to,
          event: "promocion",
          body,
          mediaUrl,
        });
        if (result.sent) sent += 1;
        else failed += 1;
      }
      const db = ctx.db<typeof schema>();
      await db.insert(schema.broadcastLog).values({
        body,
        imageBlobKey,
        segment,
        couponCode: args.couponCode?.trim()
          ? args.couponCode.trim()
          : null,
        audience: audience.length,
        sent,
        failed,
      });
      ctx.invalidateQueries();
      return { ok: true, audience: audience.length, sent, failed };
    },
  }),

  getPushPublicKey: defineAction({
    description:
      "Devuelve la clave pública de VAPID para que el navegador de un aparato del personal se suscriba a los avisos push (pedido nuevo en cocina, entrega lista o asignada en repartidores). La clave pública no es secreta; cadena vacía si el servidor no tiene las claves VAPID configuradas y los avisos push están apagados.",
    request: z.object({}),
    response: z.object({ publicKey: z.string() }),
    async handler() {
      return { publicKey: vapidPublicKey() };
    },
  }),

  subscribePush: defineAction({
    description:
      "Suscribe el aparato del personal (tablet de cocina o teléfono del repartidor) a los avisos push: con la pantalla bloqueada, el aparato suena cuando entra un pedido nuevo (cocina de su sucursal) o cuando una entrega queda lista o se le asigna (repartidor). Exige la sesión del rol correspondiente, como el resto de sus áreas; la suscripción se guarda por endpoint (único por aparato y navegador) y al volver a suscribirse se actualiza la misma fila.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      role: z.enum(["cocina", "repartidor"]),
      branch: z.enum(BRANCHES).optional(),
      driverId: z.number().int().positive().optional(),
      endpoint: z.string().min(10).max(1000),
      p256dh: z.string().min(10).max(200),
      auth: z.string().min(8).max(100),
      userAgent: z.string().max(300).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      if (args.role === "cocina") {
        await requireKitchenAccess(ctx, args.staffToken);
      } else {
        await requireCourierAccess(ctx, args.staffToken);
      }
      const user = args.staffToken
        ? await findStaffBySession(ctx, args.staffToken)
        : null;
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const values = {
        endpoint: args.endpoint,
        p256dh: args.p256dh,
        auth: args.auth,
        role: args.role,
        branch: args.role === "cocina" ? (args.branch ?? null) : null,
        staffUserId: user?.id ?? null,
        driverId:
          args.role === "repartidor" ? (args.driverId ?? null) : null,
        userAgent: args.userAgent,
        lastSeenAt: now,
      };
      const existing = await db
        .select()
        .from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, args.endpoint))
        .limit(1);
      if (existing[0]) {
        await db
          .update(schema.pushSubscriptions)
          .set(values)
          .where(eq(schema.pushSubscriptions.id, existing[0].id));
      } else {
        await db
          .insert(schema.pushSubscriptions)
          .values({ ...values, createdAt: now });
      }
      return { ok: true as const };
    },
  }),

  unsubscribePush: defineAction({
    description:
      "Quita la suscripción push de este aparato del personal: deja de sonar con los avisos de pedidos y entregas. Exige una sesión vigente del personal, como las demás lecturas compartidas de sus áreas.",
    request: z.object({
      staffToken: z.string().min(1).max(200).optional(),
      endpoint: z.string().min(10).max(1000),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      await requireStaffAccess(ctx, args.staffToken);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, args.endpoint));
      return { ok: true as const };
    },
  }),
} satisfies ActionsModule;
