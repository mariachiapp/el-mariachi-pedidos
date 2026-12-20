// ---------- Avisos push (Web Push) a los aparatos del personal ----------
//
// El timbre de la página (Cocina / Repartidor) solo suena con la app
// abierta y la pantalla encendida: al bloquearse la pantalla, el
// navegador congela la página y ningún sonido de la página puede
// salir. El aviso push sí: lo entrega el servicio de avisos del
// sistema (FCM en Android/Chrome, Apple en iPhone con la app
// instalada en pantalla de inicio, Mozilla en Firefox) y el aparato
// suena aunque la pantalla esté bloqueada.
//
// Las claves VAPID viven en variables de entorno (VAPID_PUBLIC_KEY /
// VAPID_PRIVATE_KEY), como el resto de los secretos: sin ellas, los
// avisos push quedan apagados y todo lo demás sigue igual. La clave
// pública NO es secreta: la acción getPushPublicKey la entrega al
// cliente para que el navegador se suscriba.
//
// Reglas de siempre de esta casa: un aviso jamás detiene un pedido
// (todo va envuelto y nunca lanza), y las suscripciones muertas
// (el servicio responde 404 o 410) se borran solas.
//
// El aviso del DUEÑO (2026-12-17) vive en su propia fila por
// aparato (role «dueno», sin sucursal): la re-escritura de Cocina
// — que guarda la última sucursal vista cada vez que su tablero
// se abre — solo toca la fila de cocina/repartidor, así que nunca
// mueve, borra ni degrada el aviso de las tres sucursales. El
// aviso de pedido nuevo reclama orders.new_order_push_sent_at
// antes de mandar nada (una sola vez por pedido aunque el pago se
// confirme por varios caminos) y agrupa por endpoint: un aparato
// suscrito como dueño Y como cocina recibe UNA notificación, la
// del dueño, que trae código, sucursal, tipo y total.

import { and, eq, isNull, or } from "drizzle-orm";
import {
  sendNotification,
  setVapidDetails,
  WebPushError,
} from "web-push";
import * as schema from "./schema";
import type { Ctx } from "./sdk";

type PushSubscriptionRow = typeof schema.pushSubscriptions.$inferSelect;

// Lo mínimo de un pedido que necesitan los textos del aviso.
export type PushOrderInfo = {
  id: number;
  branch: string;
  fulfillment: string | null;
  total: number;
  // Solo los usa el aviso del dueño: el código público que ve el
  // cliente («C9D8E») y la hora elegida («HH:MM», «ASAP» o null
  // en pedidos viejos) para anunciar el programado como tal.
  code?: string | null;
  pickupTime?: string | null;
  // Estado de pago cuando quien llama lo trae (la fila completa):
  // el aviso de pedido nuevo lo usa como guarda final para no
  // anunciar jamás un intento de tarjeta sin confirmar.
  paymentStatus?: string | null;
};

let vapidConfigured = false;

// ¿Están las claves VAPID en el entorno? Configura web-push una
// sola vez. Sin claves devuelve false y los avisos no salen.
export function pushConfigured(): boolean {
  const publicKey = (process.env.VAPID_PUBLIC_KEY ?? "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  if (!publicKey || !privateKey) return false;
  if (!vapidConfigured) {
    const appUrl = (process.env.APP_URL ?? "").trim();
    // El «subject» de VAPID identifica al remitente ante el
    // servicio de avisos: la dirección pública de la app o, en su
    // defecto, el correo del restaurante.
    const subject = appUrl.startsWith("https://")
      ? appUrl
      : "mailto:pozoleriaelmariachi@gmail.com";
    setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return true;
}

// La clave pública de VAPID para que el navegador se suscriba;
// cadena vacía si los avisos push no están configurados.
export function vapidPublicKey(): string {
  return (process.env.VAPID_PUBLIC_KEY ?? "").trim();
}

// Manda un aviso a una lista de suscripciones. Nunca lanza: cada
// fallo queda en el registro del servidor y las suscripciones
// muertas (404/410) se borran para no insistir.
async function sendPushToRows(
  ctx: Ctx,
  rows: PushSubscriptionRow[],
  payload: Record<string, unknown>,
): Promise<void> {
  if (rows.length === 0) return;
  if (!pushConfigured()) return;
  const db = ctx.db<typeof schema>();
  const body = JSON.stringify(payload);
  await Promise.all(
    rows.map(async (row) => {
      try {
        await sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          body,
          // El aviso importa ahora, no en una hora: si el aparato
          // está apagado, el servicio lo guarda hasta 10 minutos.
          { TTL: 600, urgency: "high" },
        );
        await db
          .update(schema.pushSubscriptions)
          .set({ lastSeenAt: new Date() })
          .where(eq(schema.pushSubscriptions.id, row.id));
      } catch (error) {
        const status =
          error instanceof WebPushError ? error.statusCode : null;
        if (status === 404 || status === 410) {
          // Suscripción muerta (app desinstalada, permisos
          // quitados, navegador renovado): se borran TODAS las
          // filas de ese endpoint, porque la suscripción del
          // navegador es una sola aunque el aparato tenga fila de
          // cocina y fila de dueño — dejar la otra sería insistir
          // contra una dirección que ya no existe.
          try {
            await db
              .delete(schema.pushSubscriptions)
              .where(eq(schema.pushSubscriptions.endpoint, row.endpoint));
          } catch {
            // Borrar es limpieza: nunca bloquea.
          }
          return;
        }
        console.error(
          `[push] aviso a la suscripción ${row.id} falló:`,
          error instanceof Error ? error.message : error,
        );
      }
    }),
  );
}

// Nombre corto de la sucursal para la notificación del dueño:
// «8390 boulevard St Michel» → «St Michel» (misma regla que el
// Portal usa en sus textos compactos).
function branchShortName(branch: string): string {
  return branch.replace(/^\d+\s+(boulevard|rue|avenue|chemin)\s+/i, "");
}

// El texto del aviso del dueño: código del pedido, sucursal,
// recoger o entrega y total. Un programado se anuncia COMO
// programado, con su hora, sin fingir la urgencia de un «lo antes
// posible» — el dueño decide si mira ahora o a su hora. Al tocar
// la notificación, la app abre el tablero de ESA sucursal
// (?vista=cocina&sucursal=…, que App.tsx consume al arrancar).
function ownerNewOrderPayload(
  order: PushOrderInfo,
): Record<string, unknown> {
  const code = order.code ?? `#${order.id}`;
  const branch = branchShortName(order.branch);
  const scheduled =
    order.pickupTime && order.pickupTime !== "ASAP"
      ? order.pickupTime
      : null;
  const kind =
    order.fulfillment === "entrega"
      ? "Entrega a domicilio"
      : order.fulfillment === "sala"
        ? "Comer aquí"
        : "Para recoger";
  const total = "$" + (order.total / 100).toFixed(2);
  return {
    title: scheduled
      ? `Pedido programado ${code} · ${branch} · ${scheduled}`
      : `Pedido nuevo ${code} · ${branch}`,
    body: scheduled
      ? `${kind} a las ${scheduled} · ${total} · toca para abrir el tablero`
      : `${kind} · ${total} · toca para abrir el tablero`,
    // La misma etiqueta que el aviso de cocina: si alguna vez las
    // dos vías llegaran al mismo aparato, el sistema reemplaza la
    // notificación en vez de apilar dos del mismo pedido.
    tag: `pedido-nuevo-${order.id}`,
    url: `/?vista=cocina&sucursal=${encodeURIComponent(order.branch)}`,
  };
}

// Aviso de pedido nuevo: entró un pedido (o quedó confirmado su
// pago en línea, que es cuando la cocina lo ve). Lo llaman los
// mismos puntos que mandan el SMS de «recibido» al cliente, para
// que ambos avisos coincidan siempre. Salen dos audiencias en un
// solo envío agrupado por aparato:
//
// - La cocina de la sucursal del pedido, con el texto, la
//   etiqueta y la dirección de SIEMPRE: nada cambia para las
//   tablets de cocina.
// - Los aparatos del dueño (role «dueno»), de las tres
//   sucursales, con código, sucursal, tipo y total.
//
// Una sola vez por pedido: orders.new_order_push_sent_at se
// reclama con una actualización condicionada antes de mandar
// nada, como la ventana de los programados. Hacía falta de
// verdad — el webhook de Stripe reclama el pago de forma atómica,
// pero las confirmaciones de la página leen «procesando» y luego
// actualizan sin condición, así que un pago que entra por dos
// caminos a la vez podía avisar dos veces. Sin claves VAPID no se
// reclama nada: la marca no se quema por un aviso que no pudo
// salir. Y un endpoint que está en las dos audiencias recibe una
// sola notificación, la del dueño (es la que más dice). Nunca
// lanza.
export async function notifyNewOrderPush(
  ctx: Ctx,
  order: PushOrderInfo,
): Promise<void> {
  try {
    // Guarda final (2026-12-19): un intento de tarjeta sin
    // confirmar no avisa ni a la cocina ni al dueño. Hoy ningún
    // camino llama aquí con «procesando» — el aviso sale al
    // confirmarse el pago o al nacer el «paga al recoger» — y
    // esta línea lo deja así aunque mañana alguien agregue otro
    // camino. Tampoco reclama la marca: al pagarse, el aviso
    // sale normal, una sola vez.
    if (order.paymentStatus === "procesando") return;
    if (!pushConfigured()) return;
    const db = ctx.db<typeof schema>();
    const claimed = await db
      .update(schema.orders)
      .set({ newOrderPushSentAt: new Date() })
      .where(
        and(
          eq(schema.orders.id, order.id),
          isNull(schema.orders.newOrderPushSentAt),
        ),
      )
      .returning();
    if (claimed.length === 0) return;
    const kitchenRows = await db
      .select()
      .from(schema.pushSubscriptions)
      .where(
        and(
          eq(schema.pushSubscriptions.role, "cocina"),
          or(
            eq(schema.pushSubscriptions.branch, order.branch),
            isNull(schema.pushSubscriptions.branch),
          ),
        ),
      );
    const ownerRows = await db
      .select()
      .from(schema.pushSubscriptions)
      .where(eq(schema.pushSubscriptions.role, "dueno"));
    const ownerEndpoints = new Set(ownerRows.map((row) => row.endpoint));
    await Promise.all([
      sendPushToRows(
        ctx,
        kitchenRows.filter((row) => !ownerEndpoints.has(row.endpoint)),
        {
          title: `Pedido nuevo #${order.id}`,
          body: `${order.branch} · toca para abrir la cocina`,
          tag: `pedido-nuevo-${order.id}`,
          url: "/?vista=cocina",
        },
      ),
      sendPushToRows(ctx, ownerRows, ownerNewOrderPayload(order)),
    ]);
  } catch (error) {
    console.error("[push] aviso de pedido nuevo falló:", error);
  }
}

// Aviso a la cocina de la sucursal del pedido: un pedido
// PROGRAMADO entró a su ventana de preparación (su hora
// prometida menos 45 minutos). Al llegar, el programado NO
// suena (vive en silencio en su sección «Programados»); este
// es su único aviso, el que dice «ya toca prepararlo», y suena
// aunque la tablet esté bloqueada. Lo manda el barrido de
// ventanas (runPrepWindowPushSweep), que reclama la marca
// windowPushSentAt antes de llamar aquí: una sola vez por
// pedido. Nunca lanza.
export async function notifyKitchenPrepWindowPush(
  ctx: Ctx,
  order: PushOrderInfo,
): Promise<void> {
  try {
    if (!pushConfigured()) return;
    const db = ctx.db<typeof schema>();
    const rows = await db
      .select()
      .from(schema.pushSubscriptions)
      .where(
        and(
          eq(schema.pushSubscriptions.role, "cocina"),
          or(
            eq(schema.pushSubscriptions.branch, order.branch),
            isNull(schema.pushSubscriptions.branch),
          ),
        ),
      );
    await sendPushToRows(ctx, rows, {
      title: `Pedido programado #${order.id}: a preparar`,
      body: `${order.branch} · entró a su ventana de preparación, toca para abrir la cocina`,
      tag: `pedido-ventana-${order.id}`,
      url: "/?vista=cocina",
    });
  } catch (error) {
    console.error("[push] aviso de ventana de preparación falló:", error);
  }
}

// Aviso a la cocina de la sucursal del pedido: el cliente respondió
// a un cambio de artículo ofrecido (aceptó una alternativa o pidió
// ayuda/reembolso). Suena aunque la tablet esté bloqueada, igual que
// el aviso de pedido nuevo; la comanda muestra el detalle al abrir.
export async function notifyKitchenSwapPush(
  ctx: Ctx,
  order: PushOrderInfo,
  body: string,
): Promise<void> {
  try {
    if (!pushConfigured()) return;
    const db = ctx.db<typeof schema>();
    const rows = await db
      .select()
      .from(schema.pushSubscriptions)
      .where(
        and(
          eq(schema.pushSubscriptions.role, "cocina"),
          or(
            eq(schema.pushSubscriptions.branch, order.branch),
            isNull(schema.pushSubscriptions.branch),
          ),
        ),
      );
    await sendPushToRows(ctx, rows, {
      title: `Pedido #${order.id}: respuesta del cliente`,
      body,
      tag: `cambio-${order.id}`,
      url: "/?vista=cocina",
    });
  } catch (error) {
    console.error("[push] aviso de cambio de artículo falló:", error);
  }
}

// Aviso a los repartidores: una entrega quedó lista para recoger.
// Sin repartidor concreto van a todos los aparatos de repartidor
// (la entrega queda en «Entregas disponibles»); con repartidor
// (asignación directa de la cocina) va a los aparatos de ESE
// repartidor y, si ese repartidor aún no tiene aparato propio
// suscrito, también a los aparatos sin repartidor elegido, para
// que el aviso no se pierda. Nunca lanza.
export async function notifyCouriersDeliveryPush(
  ctx: Ctx,
  order: PushOrderInfo,
  driverId?: number | null,
  assigned = false,
): Promise<void> {
  try {
    if (!pushConfigured()) return;
    const db = ctx.db<typeof schema>();
    let rows: PushSubscriptionRow[];
    if (driverId != null) {
      rows = await db
        .select()
        .from(schema.pushSubscriptions)
        .where(
          and(
            eq(schema.pushSubscriptions.role, "repartidor"),
            eq(schema.pushSubscriptions.driverId, driverId),
          ),
        );
      if (rows.length === 0) {
        rows = await db
          .select()
          .from(schema.pushSubscriptions)
          .where(
            and(
              eq(schema.pushSubscriptions.role, "repartidor"),
              isNull(schema.pushSubscriptions.driverId),
            ),
          );
      }
    } else {
      rows = await db
        .select()
        .from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.role, "repartidor"));
    }
    await sendPushToRows(ctx, rows, {
      title: assigned
        ? `Entrega asignada #${order.id}`
        : `Entrega lista #${order.id}`,
      body: assigned
        ? `${order.branch} · te asignaron esta entrega, toca para verla`
        : `${order.branch} · lista para recoger, toca para verla`,
      tag: `entrega-${order.id}`,
      url: "/?vista=repartidor",
    });
  } catch (error) {
    console.error("[push] aviso a repartidores falló:", error);
  }
}
