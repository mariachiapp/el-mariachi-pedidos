// Integración con el servicio de reparto exprés (socio externo).
//
// El cliente NUNCA ve el nombre del socio: en la interfaz y en los
// textos el servicio se llama solo «Exprés». Este módulo habla con
// la API del socio usando OAuth2 (client_credentials, alcance
// eats.deliveries) y guarda el token en memoria hasta que vence
// (los tokens duran 30 días; se renueva solo al expirar).
//
// Las credenciales viven SOLO en variables de entorno del servidor:
//   UBER_DIRECT_CUSTOMER_ID, UBER_DIRECT_CLIENT_ID,
//   UBER_DIRECT_CLIENT_SECRET
// Sin ellas (o ante cualquier fallo de red/API) todo devuelve null:
// la entrega exprés simplemente no se ofrece y el delivery básico
// (repartidores propios) sigue funcionando exactamente igual.

const AUTH_URL = "https://auth.uber.com/oauth/v2/token";
const API_BASE = "https://api.uber.com/v1/customers";

export interface UberConfig {
  customerId: string;
  clientId: string;
  clientSecret: string;
}

export function uberConfigFromEnv(): UberConfig | null {
  const customerId = process.env.UBER_DIRECT_CUSTOMER_ID?.trim();
  const clientId = process.env.UBER_DIRECT_CLIENT_ID?.trim();
  const clientSecret = process.env.UBER_DIRECT_CLIENT_SECRET?.trim();
  if (!customerId || !clientId || !clientSecret) return null;
  return { customerId, clientId, clientSecret };
}

let cachedToken: { value: string; expiresAt: number } | null = null;

// Detalle del error del socio para el registro del servidor: ante
// un rechazo, la API devuelve un JSON con code/title/message (por
// ejemplo una cotización vencida). Guardarlo en el registro es lo
// que permite saber la causa exacta de un fallo en vez de solo el
// número HTTP — sin él, un 400 es una caja negra. El cuerpo se lee
// una sola vez y el texto se recorta a un tamaño sano.
async function uberErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return "";
    let detail = text;
    try {
      const data = JSON.parse(text) as {
        code?: unknown;
        title?: unknown;
        message?: unknown;
        error?: unknown;
      };
      const parts = [data.code, data.title, data.message, data.error].filter(
        (value): value is string => typeof value === "string" && value !== "",
      );
      if (parts.length > 0) detail = parts.join(" · ");
    } catch {
      // No era JSON: se deja el texto tal cual (recortado abajo).
    }
    return detail.length > 300 ? detail.slice(0, 300) + "…" : detail;
  } catch {
    return "";
  }
}

async function accessToken(config: UberConfig): Promise<string | null> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) {
    return cachedToken.value;
  }
  try {
    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "client_credentials",
      scope: "eats.deliveries",
    });
    const response = await fetch(AUTH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!response.ok) {
      console.error(
        "[expres] No se pudo obtener el token del socio de reparto:",
        response.status,
        await uberErrorDetail(response),
      );
      return null;
    }
    const data = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    const ttlSeconds =
      typeof data.expires_in === "number" && data.expires_in > 0
        ? data.expires_in
        : 30 * 24 * 3600;
    cachedToken = {
      value: data.access_token,
      expiresAt: now + ttlSeconds * 1000,
    };
    return data.access_token;
  } catch (error) {
    console.error(
      "[expres] Error de red al pedir el token del socio de reparto:",
      error,
    );
    return null;
  }
}

async function uberFetch(
  config: UberConfig,
  path: string,
  init: RequestInit,
): Promise<Response | null> {
  const token = await accessToken(config);
  if (!token) return null;
  try {
    return await fetch(API_BASE + "/" + config.customerId + path, {
      ...init,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
  } catch (error) {
    console.error("[expres] Error de red llamando al socio de reparto:", error);
    return null;
  }
}

export interface UberQuote {
  quoteId: string;
  // Costo que el socio cobra al negocio, en centavos, SIN impuestos.
  feeCents: number;
  currency: string;
  // Minutos estimados hasta la entrega (dropoff), si el socio los da.
  dropoffEtaMinutes: number | null;
  expiresAt: number | null;
}

export interface UberQuoteRequest {
  pickupAddress: string;
  dropoffAddress: string;
  pickupPhone: string;
  dropoffPhone: string;
}

// Minutos estimados hasta la entrega según la respuesta de la
// cotización. El socio no siempre manda el mismo campo: a veces
// `dropoff_eta` viene como época en segundos, a veces como texto
// ISO-8601, y a veces solo viene la duración (`duration` o
// `duration_seconds`, en segundos). Se acepta lo que haya; sin nada
// utilizable, null (la interfaz no muestra tiempo estimado).
export function parseQuoteEtaMinutes(
  data: {
    dropoff_eta?: unknown;
    duration?: unknown;
    duration_seconds?: unknown;
  },
  nowMs: number = Date.now(),
): number | null {
  const eta = data.dropoff_eta;
  if (typeof eta === "number" && Number.isFinite(eta) && eta > 0) {
    return Math.max(1, Math.round((eta * 1000 - nowMs) / 60000));
  }
  if (typeof eta === "string" && eta.trim() !== "") {
    const parsed = Date.parse(eta);
    if (!Number.isNaN(parsed)) {
      return Math.max(1, Math.round((parsed - nowMs) / 60000));
    }
  }
  const duration =
    typeof data.duration === "number"
      ? data.duration
      : typeof data.duration_seconds === "number"
        ? data.duration_seconds
        : null;
  if (duration != null && Number.isFinite(duration) && duration > 0) {
    return Math.max(1, Math.round(duration / 60));
  }
  return null;
}

// Cotiza una entrega exprés. Devuelve null ante CUALQUIER problema
// (sin credenciales, sin repartidores —HTTP 422—, error de red…):
// en ese caso la opción Exprés simplemente no se ofrece.
export async function quoteUberDelivery(
  config: UberConfig,
  request: UberQuoteRequest,
): Promise<UberQuote | null> {
  const response = await uberFetch(config, "/delivery_quotes", {
    method: "POST",
    body: JSON.stringify({
      pickup_address: request.pickupAddress,
      dropoff_address: request.dropoffAddress,
      pickup_phone_number: request.pickupPhone,
      dropoff_phone_number: request.dropoffPhone,
    }),
  });
  if (!response) return null;
  if (!response.ok) {
    // 422 = no hay repartidores disponibles: no es un error del
    // sistema, solo que Exprés no se ofrece para este pedido.
    if (response.status !== 422) {
      console.error(
        "[expres] La cotización del socio de reparto falló:",
        response.status,
        await uberErrorDetail(response),
      );
    }
    return null;
  }
  try {
    const data = (await response.json()) as {
      id?: string;
      fee?: number;
      currency?: string;
      dropoff_eta?: unknown;
      duration?: unknown;
      duration_seconds?: unknown;
      expires?: string;
    };
    if (!data.id || typeof data.fee !== "number") return null;
    return {
      quoteId: data.id,
      feeCents: data.fee,
      currency: data.currency ?? "cad",
      dropoffEtaMinutes: parseQuoteEtaMinutes(data),
      expiresAt: data.expires ? Date.parse(data.expires) || null : null,
    };
  } catch {
    return null;
  }
}

export interface UberDeliveryResult {
  deliveryId: string;
  status: string;
  trackingUrl: string | null;
}

export interface UberCreateRequest {
  quoteId: string;
  pickupName: string;
  pickupAddress: string;
  pickupPhone: string;
  dropoffName: string;
  dropoffAddress: string;
  dropoffPhone: string;
  dropoffNotes?: string;
  manifestItems: { name: string; quantity: number; price: number }[];
  manifestTotalValue: number;
  externalId: string;
}

// Crea la entrega exprés a partir de una cotización vigente.
// Devuelve null si falla (cotización vencida, sin repartidores…):
// el pedido queda pagado y visible para el personal de todos modos.
export async function createUberDelivery(
  config: UberConfig,
  request: UberCreateRequest,
): Promise<UberDeliveryResult | null> {
  const response = await uberFetch(config, "/deliveries", {
    method: "POST",
    body: JSON.stringify({
      quote_id: request.quoteId,
      pickup_name: request.pickupName,
      pickup_address: request.pickupAddress,
      pickup_phone_number: request.pickupPhone,
      dropoff_name: request.dropoffName,
      dropoff_address: request.dropoffAddress,
      dropoff_phone_number: request.dropoffPhone,
      ...(request.dropoffNotes
        ? { dropoff_notes: request.dropoffNotes }
        : {}),
      manifest_items: request.manifestItems.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        price: item.price,
      })),
      manifest_total_value: request.manifestTotalValue,
      external_id: request.externalId,
    }),
  });
  if (!response) return null;
  if (!response.ok) {
    console.error(
      "[expres] La creación de la entrega exprés falló:",
      response.status,
      await uberErrorDetail(response),
    );
    return null;
  }
  try {
    const data = (await response.json()) as {
      id?: string;
      status?: string;
      tracking_url?: string;
    };
    if (!data.id) return null;
    return {
      deliveryId: data.id,
      status: data.status ?? "",
      trackingUrl: data.tracking_url ?? null,
    };
  } catch {
    return null;
  }
}

// Estado actual de una entrega exprés ya creada (por si el portal
// necesita consultarlo en el futuro).
export async function getUberDelivery(
  config: UberConfig,
  deliveryId: string,
): Promise<{ status: string; trackingUrl: string | null } | null> {
  const response = await uberFetch(
    config,
    "/deliveries/" + encodeURIComponent(deliveryId),
    { method: "GET" },
  );
  if (!response || !response.ok) return null;
  try {
    const data = (await response.json()) as {
      status?: string;
      tracking_url?: string;
    };
    return {
      status: data.status ?? "",
      trackingUrl: data.tracking_url ?? null,
    };
  } catch {
    return null;
  }
}

// Cancela una entrega exprés ya creada (el cliente canceló su
// pedido desde la app). Es mejor esfuerzo: si el socio no responde
// o ya no acepta la cancelación (el repartidor ya recogió), se
// anota en el registro y se devuelve false — la cancelación del
// pedido en la app no depende de esto, y el cargo del socio no se
// recupera de todos modos (por eso la entrega exprés no tiene
// reembolso para el cliente).
export async function cancelUberDelivery(
  config: UberConfig,
  deliveryId: string,
): Promise<boolean> {
  const response = await uberFetch(
    config,
    "/deliveries/" + encodeURIComponent(deliveryId) + "/cancel",
    { method: "POST", body: JSON.stringify({}) },
  );
  if (!response) return false;
  if (!response.ok) {
    console.error(
      "[expres] El socio no aceptó cancelar la entrega:",
      response.status,
      await uberErrorDetail(response),
    );
    return false;
  }
  return true;
}
