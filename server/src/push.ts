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
          // quitados, navegador renovado): se borra sola.
          try {
            await db
              .delete(schema.pushSubscriptions)
              .where(eq(schema.pushSubscriptions.id, row.id));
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

// Aviso a la cocina de la sucursal del pedido: entró un pedido
// nuevo (o quedó confirmado su pago en línea, que es cuando la
// cocina lo ve). Lo llaman los mismos puntos que mandan el SMS de
// «recibido» al cliente, para que ambos avisos coincidan siempre.
// Nunca lanza.
export async function notifyKitchenNewOrderPush(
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
      title: `Pedido nuevo #${order.id}`,
      body: `${order.branch} · toca para abrir la cocina`,
      tag: `pedido-nuevo-${order.id}`,
      url: "/?vista=cocina",
    });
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
