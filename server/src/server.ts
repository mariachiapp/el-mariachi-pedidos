// Servidor único de la app (Bun): sirve el cliente compilado, atiende
// POST /actions (las acciones de server/src/actions.ts, con validación
// zod de petición y respuesta), sirve los archivos subidos como
// /files/<clave> y recibe el webhook de Stripe (POST /webhooks/stripe,
// que marca el pedido pagado y manda el SMS de «recibido»). Para la
// app de tienda (interfaz compilada dentro del paquete Capacitor)
// abre CORS solo a los orígenes de la cáscara y solo en /actions y
// /files/ (ver shellCorsOrigin más abajo).
//
// Arranque: aplica las migraciones (server/src/migrate.ts) y luego
// escucha en PORT (3000 por defecto). La BD vive en DATABASE_PATH y
// los archivos en BLOBS_DIR, ambos en el disco persistente.

import { randomUUID } from "node:crypto";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import Stripe from "stripe";
import { and, eq, isNull } from "drizzle-orm";
import {
  Actions,
  backfillOrderCodes,
  runAutoAnnulSweep,
  runUnpaidCardAttemptSweep,
  runPrepWindowPushSweep,
  runMenuScheduledPublishSweep,
  runBackupSweep,
  claimUniquePromoCode,
  ensureExpressDelivery,
  notifyOrderSms,
  processUberWebhook,
  settleGiftCardByCode,
  runMonthlyClosingsAutomation,
  runMonthlyStatementsAutomation,
} from "./actions";
import { verifyUberWebhookSignature } from "./uber";
import * as schema from "./schema";
import { blobs } from "./blobs";
import { getDb } from "./db";
import { migrate } from "./migrate";
import { createCtx, type PrivilegedHandlers } from "./sdk";
import { privilegedHandlers } from "./privileged";
import { getStripeOrNull } from "./stripe";
import { shellPreflight, withShellCors } from "./shell-cors";

const PORT = Number(process.env.PORT ?? 3000);
const DIST_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "client",
  "dist",
);

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });
}

// ---------- Freno de peticiones por IP (auditoría 2026-12-04) ----------
//
// /actions no tenía NINGÚN límite: un robot podía probar
// contraseñas del personal, códigos de verificación, cupones y
// códigos impresos (prefijo conocido + 6 caracteres) sin freno, y
// crear pedidos fantasma o quemar la cuota de Google Places a
// velocidad de máquina. Tres cubetas por IP y minuto, contadas en
// memoria (el servicio corre en una sola instancia):
// - general: todo /actions (la app sondea seguido: seguimiento,
//   tablero de TV, cocina — el tope va holgado para no estorbar);
// - sensibles: entradas, códigos y oráculos de códigos ajenos;
// - pedidos: creación de pedidos y de pagos (el fraude de cocina
//   fantasma nace aquí).
const RATE_WINDOW_MS = 60_000;
const RATE_GENERAL_PER_MIN = 900;
const RATE_SENSITIVE_PER_MIN = 60;
const RATE_ORDER_PER_MIN = 30;
const SENSITIVE_ACTIONS = new Set([
  "staffLogin",
  "loginAccount",
  "verifyAccount",
  "resendVerificationCode",
  "requestPasswordReset",
  "resetPasswordWithCode",
  "requestEmailLoginCode",
  "verifyEmailLoginCode",
  "validateCoupon",
  "checkReferralCode",
  "getGiftCard",
  "claimGiftCard",
]);
const ORDER_ACTIONS = new Set([
  "createOrder",
  "startCardPayment",
  "startEmbeddedCardPayment",
  "payWithSavedCard",
  "startGiftCardPayment",
  "createGiftCardCheckout",
]);
const rateBuckets = new Map<string, number[]>();

function rateLimitHit(bucket: string, key: string, limit: number): boolean {
  const now = Date.now();
  const mapKey = bucket + ":" + key;
  const hits = (rateBuckets.get(mapKey) ?? []).filter(
    (at) => now - at < RATE_WINDOW_MS,
  );
  if (hits.length >= limit) {
    rateBuckets.set(mapKey, hits);
    return true;
  }
  hits.push(now);
  rateBuckets.set(mapKey, hits);
  // Higiene: el mapa no crece sin fin con IPs de un solo uso.
  if (rateBuckets.size > 5000) {
    for (const [candidate, list] of rateBuckets) {
      if (list.every((at) => now - at >= RATE_WINDOW_MS)) {
        rateBuckets.delete(candidate);
      }
    }
  }
  return false;
}

function clientIp(request: Request, server: { requestIP: (req: Request) => { address: string } | null }): string {
  // En Render la IP real del cliente llega en x-forwarded-for
  // (la primera de la lista); sin proxy, la del socket.
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim();
  if (first) return first;
  try {
    return server.requestIP(request)?.address ?? "desconocida";
  } catch {
    return "desconocida";
  }
}

// Los errores del negocio (validaciones con mensaje en español para
// el usuario) y de autenticación no son fallos del servidor: se
// devuelven como 400 y 401 para no ensuciar los registros con 500.
// Solo los errores inesperados del sistema (SQLite, red, errores de
// tipo…) quedan como 500.
const SYSTEM_ERROR_PATTERNS = [
  /SQLITE/i,
  /no such (table|column)/i,
  /UNIQUE constraint/i,
  /FOREIGN KEY constraint/i,
  /database is locked/i,
  /readonly database/i,
  /disk I\/O error/i,
  /unable to open database/i,
  /Cannot read/i,
  /Cannot set/i,
  /is not a function/i,
  /is not defined/i,
  /is not iterable/i,
  /fetch failed/i,
  /Failed to fetch/i,
  /ECONN/i,
  /ETIMEDOUT/i,
  /ENOTFOUND/i,
  /EPIPE/i,
  /timed out/i,
  /Unexpected token/i,
  /Unexpected end of JSON/i,
  /Maximum call stack/i,
  /Converting circular/i,
];

function actionErrorStatus(error: unknown): number {
  if (!(error instanceof Error)) return 500;
  const message = error.message || "";
  if (!message) return 500;
  if (message.startsWith("Inicia sesión como")) return 401;
  if (SYSTEM_ERROR_PATTERNS.some((pattern) => pattern.test(message))) {
    return 500;
  }
  return 400;
}

// POST /actions — misma forma que el cliente de Muse:
// { action, args, actionCallId } con cabecera x-request-id.
// Respuesta: { data } en éxito, { error } en fallo.
async function handleAction(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "invalid args: []" }, 400);
  }
  const record =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const name = typeof record.action === "string" ? record.action : "";
  const definition = (Actions as Record<string, (typeof Actions)[keyof typeof Actions]>)[name];
  if (!definition) {
    return jsonResponse({ error: "unknown action: " + name }, 404);
  }
  let args: unknown;
  try {
    args = definition.request.parse(record.args ?? {});
  } catch (error) {
    if (error instanceof z.ZodError) {
      return jsonResponse(
        { error: "invalid args: " + JSON.stringify(error.issues) },
        400,
      );
    }
    return jsonResponse({ error: "invalid args: []" }, 400);
  }
  const ctx = createCtx(
    privilegedHandlers as PrivilegedHandlers,
    request.headers.get("x-request-id") ?? randomUUID(),
  );
  let result: unknown;
  try {
    result = await definition.handler(ctx, args as never);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Error interno.";
    const status = actionErrorStatus(error);
    if (status === 500) {
      console.error(`[actions] ${name} 500:`, error);
      // El detalle interno (SQL, rutas, tipos) queda en el
      // registro del servidor; al cliente solo le llega el aviso
      // genérico (auditoría de seguridad 2026-12-04).
      return jsonResponse({ error: "Error interno." }, 500);
    }
    return jsonResponse({ error: message }, status);
  }
  try {
    const validated = definition.response.parse(result);
    return jsonResponse({ data: validated });
  } catch {
    // El handler ya corrió: no se sabe si escribió o no. El cliente
    // lo trata como resultado desconocido y pide recargar.
    return jsonResponse({ error: "response validation failed" }, 500);
  }
}

// POST /webhooks/stripe — Stripe confirma el pago. Solo se marca el
// pedido si todavía está en «procesando»: si el sondeo del cliente ya
// lo marcó, no se repite el SMS de «recibido».
async function handleStripeWebhook(request: Request): Promise<Response> {
  const stripe = getStripeOrNull();
  const secret = (process.env.STRIPE_WEBHOOK_SECRET ?? "").trim();
  if (!stripe || !secret) {
    return new Response("webhook no configurado", { status: 503 });
  }
  const payload = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      payload,
      signature,
      secret,
    );
  } catch {
    return new Response("firma inválida", { status: 400 });
  }
  if (
    event.type === "checkout.session.completed" ||
    event.type === "payment_intent.succeeded"
  ) {
    const orderKey = (
      event.data.object as { metadata?: Record<string, string> }
    ).metadata?.order_key;
    if (orderKey && orderKey.startsWith("regalo-")) {
      // Tarjeta de regalo: no es un pedido — su asentamiento vive
      // en las acciones (activa la tarjeta y manda su SMS, una sola
      // vez). El monto sale del objeto del evento: el intento trae
      // lo recibido; la sesión, su total y su intento.
      const object = event.data.object as {
        amount_received?: number;
        amount_total?: number;
        payment_intent?: string | null;
        id?: string;
      };
      const ctx = createCtx(
        privilegedHandlers as PrivilegedHandlers,
        "webhook-" + event.id,
      );
      await settleGiftCardByCode(
        ctx,
        orderKey.slice("regalo-".length),
        typeof object.amount_received === "number"
          ? object.amount_received
          : typeof object.amount_total === "number"
            ? object.amount_total
            : -1,
        event.type === "payment_intent.succeeded"
          ? (object.id ?? null)
          : (object.payment_intent ?? null),
      );
    } else if (orderKey) {
      const db = getDb();
      // Verificación de monto (auditoría 2026-12-04): el pago
      // incrustado ya exigía el monto exacto; el webhook marcaba
      // «pagado» sin mirar cuánto cobró Stripe. Si el monto del
      // evento no es el total del pedido, NO se marca pagado y
      // queda registrado en voz alta para revisión manual.
      const eventObject = event.data.object as {
        amount_received?: number;
        amount_total?: number;
        payment_intent?: string | null;
        id?: string;
      };
      // El id del cobro, para el detalle de personal: el propio
      // intento, o el intento que la sesión de Checkout creó.
      const webhookPaymentIntentId =
        event.type === "payment_intent.succeeded"
          ? (eventObject.id ?? null)
          : (eventObject.payment_intent ?? null);
      const paidAmount =
        typeof eventObject.amount_received === "number"
          ? eventObject.amount_received
          : typeof eventObject.amount_total === "number"
            ? eventObject.amount_total
            : null;
      const candidates = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.orderKey, orderKey))
        .limit(1);
      const candidate = candidates[0];
      if (
        candidate &&
        candidate.paymentStatus === "procesando" &&
        !candidate.cancelledAt &&
        paidAmount !== null &&
        paidAmount !== candidate.total
      ) {
        console.error(
          "Stripe confirmó un pago de " +
            paidAmount +
            " centavos para el pedido #" +
            candidate.id +
            ", pero su total es " +
            candidate.total +
            ": NO se marca pagado; hay que revisarlo a mano.",
        );
        return new Response("ok", { status: 200 });
      }
      const updated = await db
        .update(schema.orders)
        .set({
          paymentStatus: "pagado",
          confirmedAt: new Date(),
          paidAt: new Date(),
          ...(webhookPaymentIntentId
            ? { stripePaymentIntentId: webhookPaymentIntentId }
            : {}),
        })
        .where(
          and(
            eq(schema.orders.orderKey, orderKey),
            eq(schema.orders.paymentStatus, "procesando"),
            // Un pedido que el cliente ya canceló no se marca
            // pagado: su sesión se expiró al cancelar, así que un
            // cargo confirmado aquí es una rareza que el
            // restaurante debe revisar a mano (abajo se anota).
            isNull(schema.orders.cancelledAt),
          ),
        )
        .returning();
      const row = updated[0];
      if (!row) {
        const existing = await db
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.orderKey, orderKey))
          .limit(1);
        if (existing[0]?.cancelledAt) {
          console.error(
            "Stripe confirmó un pago del pedido #" +
              existing[0].id +
              ", pero el cliente ya lo había cancelado: el pedido queda cancelado y el cargo hay que revisarlo (y reembolsarlo) a mano.",
          );
        }
      }
      if (row) {
        const ctx = createCtx(
          privilegedHandlers as PrivilegedHandlers,
          "webhook-" + event.id,
        );
        await notifyOrderSms(ctx, row, "recibido");
        // Si el pedido eligió entrega exprés, se crea con el socio
        // ahora que el pago quedó confirmado. La función nunca
        // lanza: un fallo del socio no cambia la respuesta a Stripe
        // ni el estado del pago.
        await ensureExpressDelivery(ctx, row);
        // Con el pago confirmado, el código impreso de un solo uso
        // que traiga el pedido queda reclamado. La función nunca
        // lanza: no cambia la respuesta a Stripe ni el pago.
        await claimUniquePromoCode(ctx, row);
      }
    }
  }
  return new Response("ok", { status: 200 });
}

// POST /webhooks/uber — el socio avisa de sus entregas exprés:
// event.courier_update (~cada 20 s desde que hay repartidor) y
// event.delivery_status (cada cambio de estado o de inminencia).
// Alimenta la foto del repartidor que ve la cocina en la comanda.
//
// El webhook se REGISTRA a mano en el panel del socio (Developer
// → Webhooks → Create Webhook, con esta URL y los dos tipos de
// evento): el socio no ofrece registro por API. Al crearlo, el
// panel entrega una clave de firma: si está en
// UBER_DIRECT_WEBHOOK_SIGNING_KEY, la firma «x-uber-signature»
// (HMAC-SHA256 del cuerpo crudo) se exige; sin clave configurada
// el evento se procesa igual pero se anota el aviso — el sondeo
// del tablero cubre la función mientras tanto y la firma es la
// defensa contra eventos falsos, no un requisito para funcionar.
async function handleUberWebhook(request: Request): Promise<Response> {
  const payload = await request.text();
  const signingKey = (process.env.UBER_DIRECT_WEBHOOK_SIGNING_KEY ?? "").trim();
  if (signingKey) {
    const ok = await verifyUberWebhookSignature(
      signingKey,
      payload,
      request.headers.get("x-uber-signature"),
    );
    if (!ok) {
      return new Response("firma inválida", { status: 400 });
    }
  } else {
    console.warn(
      "[expres] Webhook del socio recibido SIN verificar: falta UBER_DIRECT_WEBHOOK_SIGNING_KEY en el entorno.",
    );
  }
  let event: unknown;
  try {
    event = JSON.parse(payload);
  } catch {
    return new Response("json inválido", { status: 400 });
  }
  const ctx = createCtx(
    privilegedHandlers as PrivilegedHandlers,
    "uber-webhook-" + randomUUID(),
  );
  // Un evento de un viaje desconocido (o ya recreado) se acepta
  // igual con 200: el socio reintenta ante errores y no hay nada
  // que reintentar de este lado.
  await processUberWebhook(ctx, event);
  return new Response("ok", { status: 200 });
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

async function serveStatic(pathname: string): Promise<Response | null> {
  const fileName = pathname === "/" ? "index.html" : pathname.slice(1);
  if (fileName.includes("..") || fileName.includes("\\")) return null;
  const file = Bun.file(join(DIST_DIR, fileName));
  if (!(await file.exists())) return null;
  const ext = extname(fileName).toLowerCase();
  // Caché según el archivo: los /assets/ llevan la huella en el
  // nombre (un despliegue nuevo = nombre nuevo), así que el
  // navegador puede guardarlos un año y no volver a pedirlos: la
  // segunda visita abre casi sin descargar código. El HTML se
  // revalida siempre, para que cada despliegue llegue al cliente en
  // su siguiente visita; el resto de la raíz (iconos, manifiesto)
  // se guarda un día.
  const cacheControl = fileName.startsWith("assets/")
    ? "public, max-age=31536000, immutable"
    : fileName === "index.html" || fileName === "sw.js"
      ? "no-cache"
      : "public, max-age=86400";
  return new Response(file, {
    headers: {
      "content-type": CONTENT_TYPES[ext] ?? "application/octet-stream",
      "cache-control": cacheControl,
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });
}

// Compresión gzip al vuelo para los archivos de texto (JS, CSS,
// HTML, JSON, SVG): el paquete inicial baja a una fracción de su
// tamaño en conexiones móviles lentas. Las imágenes ya van
// comprimidas y no se tocan.
const COMPRESSIBLE_TYPE =
  /^(text\/|application\/(json|javascript|manifest\+json)|image\/svg\+xml)/;

function withCompression(request: Request, response: Response): Response {
  if (request.method === "HEAD") return response;
  const type = response.headers.get("content-type") ?? "";
  if (!COMPRESSIBLE_TYPE.test(type)) return response;
  const accept = request.headers.get("accept-encoding") ?? "";
  if (!/\bgzip\b/.test(accept) || !response.body) return response;
  const headers = new Headers(response.headers);
  headers.set("content-encoding", "gzip");
  headers.set("vary", "Accept-Encoding");
  headers.delete("content-length");
  return new Response(
    response.body.pipeThrough(new CompressionStream("gzip")),
    { status: response.status, headers },
  );
}

// Prefijos del almacén que NUNCA se sirven por /files/ (auditoría
// de seguridad 2026-12-04): son documentos del negocio — cierres y
// relevés contables, reportes de ventas, los PDF de lotes de
// códigos impresos (¡con todos sus códigos sin usar!), facturas
// del socio y comprobantes de pago a repartidores — y sus claves
// eran adivinables (número de cierre/relevé, fecha del reporte,
// nombre del lote). Ninguna pantalla los abre por URL: siempre
// viajan dentro de acciones con sesión de admin que los devuelven
// en base64, así que bloquear la ruta no rompe nada y cierra la
// descarga anónima. Las fotos de platillos, portadas, imágenes de
// envíos (Twilio las recoge por URL) y las fotos de entrega y de
// perfil siguen públicas como hasta ahora.
const PRIVATE_FILE_PREFIXES = [
  "closings/",
  "releves/",
  "reportes/",
  "tarjetas/",
  "uber-invoices/",
  "delivery-proofs/",
];

async function handleFiles(pathname: string): Promise<Response> {
  const key = decodeURIComponent(pathname.slice("/files/".length));
  if (!key) return new Response("not found", { status: 404 });
  // La misma normalización que aplica el almacén al guardar y al
  // leer: sin segmentos «..» ni vacíos, para que el prefijo
  // revisado sea el prefijo real del archivo.
  const normalizedKey = key
    .split("/")
    .filter((part) => part !== "" && part !== "." && part !== "..")
    .join("/");
  if (
    PRIVATE_FILE_PREFIXES.some((prefix) => normalizedKey.startsWith(prefix))
  ) {
    return new Response("not found", { status: 404 });
  }
  const stored = await blobs.read(key);
  if (!stored) return new Response("not found", { status: 404 });
  return new Response(stored.bytes, {
    headers: {
      "content-type": stored.contentType,
      // Las fotos se guardan con clave nueva en cada subida, así que
      // la URL nunca cambia de contenido: el navegador puede
      // guardarla un año y la portada sale al instante al volver.
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });
}

// Las migraciones corren antes de escuchar: ningún pedido entra con
// la BD a medias.
await migrate();

const server = Bun.serve({
  port: PORT,
  async fetch(request, server) {
    const url = new URL(request.url);
    if (url.pathname === "/healthz") {
      return new Response("ok", { status: 200 });
    }
    // Preflight de la cáscara (app de tienda): solo /actions y
    // /files/, solo orígenes de la cáscara (ver shellCorsOrigin).
    if (
      request.method === "OPTIONS" &&
      (url.pathname === "/actions" || url.pathname.startsWith("/files/"))
    ) {
      return shellPreflight(request, url.pathname);
    }
    if (url.pathname === "/actions" && request.method === "POST") {
      // Freno por IP antes de ejecutar nada (ver rateLimitHit):
      // primero la cubeta general y, según la acción, la suya.
      const ip = clientIp(request, server);
      if (rateLimitHit("general", ip, RATE_GENERAL_PER_MIN)) {
        return withShellCors(
          request,
          jsonResponse(
            { error: "Demasiadas peticiones. Espera un momento e inténtalo de nuevo." },
            429,
          ),
        );
      }
      let actionName = "";
      try {
        const peek = (await request.clone().json()) as {
          action?: unknown;
        };
        actionName = typeof peek.action === "string" ? peek.action : "";
      } catch {
        // Cuerpo ilegible: handleAction responde su 400 de siempre.
      }
      if (
        SENSITIVE_ACTIONS.has(actionName) &&
        rateLimitHit("sensible", ip, RATE_SENSITIVE_PER_MIN)
      ) {
        return withShellCors(
          request,
          jsonResponse(
            { error: "Demasiados intentos. Espera un minuto e inténtalo de nuevo." },
            429,
          ),
        );
      }
      if (
        ORDER_ACTIONS.has(actionName) &&
        rateLimitHit("pedidos", ip, RATE_ORDER_PER_MIN)
      ) {
        return withShellCors(
          request,
          jsonResponse(
            { error: "Demasiados pedidos seguidos. Espera un minuto e inténtalo de nuevo." },
            429,
          ),
        );
      }
      return withShellCors(request, await handleAction(request));
    }
    if (url.pathname === "/webhooks/stripe" && request.method === "POST") {
      return handleStripeWebhook(request);
    }
    if (url.pathname === "/webhooks/uber" && request.method === "POST") {
      return handleUberWebhook(request);
    }
    if (url.pathname.startsWith("/files/") && request.method === "GET") {
      return withShellCors(request, await handleFiles(url.pathname));
    }
    if (request.method === "GET" || request.method === "HEAD") {
      if (url.pathname === "/favicon.ico") {
        const icon = await serveStatic("/favicon.ico");
        if (icon) return withCompression(request, icon);
      }
      const file = await serveStatic(url.pathname);
      if (file) return withCompression(request, file);
      // SPA: cualquier otra ruta sirve la app (los retornos de Stripe
      // llegan como /?pago=completado, ?billetera=guardada, etc.).
      const index = await serveStatic("/");
      if (index) return withCompression(request, index);
    }
    return new Response("not found", { status: 404 });
  },
});

console.log(
  `El Mariachi Pedidos escuchando en http://localhost:${server.port}`,
);

// Relevés mensuales automáticos para la contadora: un barrido al
// arrancar (con unos minutos de retraso, para no competir con el
// arranque) y luego cada hora. El barrido emite los relevés de los
// meses ya terminados que tengan pedidos y aún no tengan el suyo
// (el día 1 aparece el del mes anterior; la primera vez rellena los
// meses pasados con pedidos) y los manda por correo. La función
// nunca lanza y es idempotente: correrla de más no duplica nada.
const runStatementSweep = () => {
  const ctx = createCtx(
    privilegedHandlers as PrivilegedHandlers,
    "releves-" + randomUUID(),
  );
  void runMonthlyStatementsAutomation(ctx);
  // Cierres mensuales: el mismo barrido genera el borrador v1
  // de cada alcance que aún no tenga ninguna versión.
  void runMonthlyClosingsAutomation(ctx);
  // Códigos públicos de pedido: el mismo barrido rellena los de
  // los pedidos anteriores a la función que aún no tengan el suyo
  // (sin pendientes, no hace nada).
  void backfillOrderCodes(ctx).catch(() => undefined);
  // Anulación automática por no aceptación: el mismo barrido
  // anula los pedidos que la cocina lleva 2 horas sin aceptar
  // (con su reembolso si ya estaban pagados). Entre semana el
  // tablero de cocina lo barre además en cada sondeo; este pase
  // por horas cubre las horas en que nadie abre el tablero.
  void runAutoAnnulSweep(ctx)
    .catch(() => undefined)
    // Caducidad de intentos de tarjeta sin pagar (30 minutos):
    // después del barrido de las 2 horas, como en el tablero.
    // Este pase cubre las horas en que nadie abre Cocina ni el
    // Portal; entre semana el sondeo del tablero lo barre cada
    // pocos segundos.
    .then(() => runUnpaidCardAttemptSweep(ctx).catch(() => undefined));
  // Aviso push de ventana de preparación: el mismo pase por
  // horas avisa a la cocina de los programados que entraron a
  // su ventana mientras nadie abría el tablero (entre semana
  // el sondeo del tablero lo barre además en cada refresco).
  // La marca windowPushSentAt lo hace una sola vez por pedido.
  void runPrepWindowPushSweep(ctx).catch(() => undefined);
  // Publicación programada del menú (Etapa 4): si el borrador
  // trae una publicación programada cuya hora ya llegó, el mismo
  // barrido la aplica solo. La función nunca lanza y sin
  // programación pendiente no hace nada.
  void runMenuScheduledPublishSweep(ctx).catch(() => undefined);
  // Respaldo automático externo (Mariachi Market, Etapa 2): el
  // mismo pase por horas lo intenta y el módulo decide — sin
  // destino configurado por variables de entorno no hace nada
  // (duerme en silencio); con destino, corre una sola vez por
  // día de Toronto a partir de la hora baja (03:00).
  void runBackupSweep(ctx).catch(() => undefined);
};
setTimeout(runStatementSweep, 5 * 60 * 1000);
setInterval(runStatementSweep, 60 * 60 * 1000);
