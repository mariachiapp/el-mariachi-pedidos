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

// ---------- Foto completa de una entrega (sondeo y webhook) ----------
//
// El objeto «delivery» del socio trae mucho más que el estado: la
// hora estimada de llegada a la sucursal (pickup_eta), si el
// repartidor ya está «inminente» (~1 min / ~80 m del punto, según
// el estado: recogida o entrega) y el bloque del repartidor
// (nombre, nota, foto, vehículo, placa parcial, teléfono
// anonimizado llamable por el restaurante y su ubicación). Es el
// MISMO objeto en la respuesta del GET, en la creación y en el
// `data` de los webhooks (event.courier_update cada ~20 s desde
// que se asigna repartidor, y event.delivery_status en cada
// cambio de estado o de inminencia), así que UN solo analizador
// alimenta los dos caminos. Todo campo es opcional en la práctica:
// el socio manda lo que tiene y lo que falta queda en null — la
// cocina muestra solo lo que haya, sin inventar nada.

export interface UberCourierInfo {
  name: string | null;
  rating: string | null;
  imgHref: string | null;
  vehicleType: string | null;
  vehicleMake: string | null;
  vehicleModel: string | null;
  vehicleColor: string | null;
  // Placa parcial tal como la manda el socio (p. ej. «**E54Q»).
  licensePlate: string | null;
  // Teléfono que el restaurante puede llamar: el anonimizado de
  // public_phone_info; si no viene, el enmascarado del repartidor
  // (ese solo recibe llamadas del teléfono de destino).
  phone: string | null;
  // PIN que el sistema de voz pide al llamar al número anonimizado.
  phonePin: string | null;
  lat: number | null;
  lng: number | null;
}

export interface UberDeliveryDetail {
  deliveryId: string;
  status: string;
  trackingUrl: string | null;
  feeCents: number | null;
  // Épocas en milisegundos, tal como las manda el socio (ISO-8601).
  pickupEtaMs: number | null;
  dropoffEtaMs: number | null;
  // Cuándo el socio actualizó por última vez esta foto («updated»).
  updatedMs: number | null;
  courierImminent: boolean;
  courier: UberCourierInfo | null;
  // Código de recogida SOLO si la entrega se creó pidiendo
  // verificación por PIN en la recogida: el socio lo expone en
  // pickup.verification_requirements.pincode.value. Sin esa
  // petición, el código que muestra el panel del socio NO viaja
  // por la API y aquí queda null.
  pickupCode: string | null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : null;
}

function etaMsOrNull(value: unknown): number | null {
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Algunas respuestas viejas traen la época en segundos.
    return value < 1e12 ? value * 1000 : value;
  }
  return null;
}

function coordOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// Analiza el objeto «delivery» crudo del socio. Devuelve null si
// no trae ni el id: sin id no hay viaje al que colgar la foto.
export function parseUberDelivery(
  data: unknown,
): UberDeliveryDetail | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  const deliveryId = textOrNull(d.id);
  if (!deliveryId) return null;
  const rawCourier =
    typeof d.courier === "object" && d.courier !== null
      ? (d.courier as Record<string, unknown>)
      : null;
  let courier: UberCourierInfo | null = null;
  if (rawCourier) {
    const loc =
      typeof rawCourier.location === "object" &&
      rawCourier.location !== null
        ? (rawCourier.location as Record<string, unknown>)
        : null;
    const pub =
      typeof rawCourier.public_phone_info === "object" &&
      rawCourier.public_phone_info !== null
        ? (rawCourier.public_phone_info as Record<string, unknown>)
        : null;
    courier = {
      name: textOrNull(rawCourier.name),
      rating:
        typeof rawCourier.rating === "number"
          ? String(rawCourier.rating)
          : textOrNull(rawCourier.rating),
      imgHref: textOrNull(rawCourier.img_href),
      vehicleType: textOrNull(rawCourier.vehicle_type),
      vehicleMake: textOrNull(rawCourier.vehicle_make),
      vehicleModel: textOrNull(rawCourier.vehicle_model),
      vehicleColor: textOrNull(rawCourier.vehicle_color),
      licensePlate: textOrNull(rawCourier.vehicle_license_plate),
      phone:
        textOrNull(pub?.phone_number) ??
        textOrNull(rawCourier.phone_number),
      phonePin: textOrNull(pub?.pin_code),
      lat: coordOrNull(loc?.lat),
      lng: coordOrNull(loc?.lng),
    };
    // Un bloque vacío (el socio a veces manda courier sin nada
    // útil antes de asignar) equivale a «sin repartidor».
    if (
      courier.name === null &&
      courier.lat === null &&
      courier.lng === null &&
      courier.vehicleType === null &&
      courier.phone === null
    ) {
      courier = null;
    }
  }
  // Código de recogida: solo si la entrega pidió verificación por
  // PIN en la recogida al crearse.
  let pickupCode: string | null = null;
  const pickup =
    typeof d.pickup === "object" && d.pickup !== null
      ? (d.pickup as Record<string, unknown>)
      : null;
  const requirements =
    typeof pickup?.verification_requirements === "object" &&
    pickup?.verification_requirements !== null
      ? (pickup.verification_requirements as Record<string, unknown>)
      : null;
  const pincode =
    typeof requirements?.pincode === "object" &&
    requirements?.pincode !== null
      ? (requirements.pincode as Record<string, unknown>)
      : null;
  if (pincode?.enabled === true) {
    pickupCode = textOrNull(pincode.value);
  }
  return {
    deliveryId,
    status: typeof d.status === "string" ? d.status : "",
    trackingUrl: textOrNull(d.tracking_url),
    feeCents:
      typeof d.fee === "number" && Number.isFinite(d.fee) ? d.fee : null,
    pickupEtaMs: etaMsOrNull(d.pickup_eta),
    dropoffEtaMs: etaMsOrNull(d.dropoff_eta),
    updatedMs: etaMsOrNull(d.updated),
    courierImminent: d.courier_imminent === true,
    courier,
    pickupCode,
  };
}

// Estado actual de una entrega exprés ya creada, con la foto
// completa del viaje (repartidor, ETAs, inminencia): lo usa la
// sincronización que alimenta la comanda de cocina.
export async function getUberDelivery(
  config: UberConfig,
  deliveryId: string,
): Promise<UberDeliveryDetail | null> {
  const response = await uberFetch(
    config,
    "/deliveries/" + encodeURIComponent(deliveryId),
    { method: "GET" },
  );
  if (!response || !response.ok) return null;
  try {
    return parseUberDelivery(await response.json());
  } catch {
    return null;
  }
}

// Firma de los webhooks del socio: la cabecera «x-uber-signature»
// es el HMAC-SHA256 (hex) del cuerpo crudo con la clave de firma
// que el panel del socio entrega al crear el webhook. Comparación
// en tiempo constante; sin clave configurada no hay verificación
// posible y se devuelve false (el servidor decide la política).
export async function verifyUberWebhookSignature(
  signingKey: string,
  rawBody: string,
  signatureHeader: string | null,
): Promise<boolean> {
  if (!signingKey || !signatureHeader) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(signingKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(rawBody),
    );
    const expected = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const given = signatureHeader.trim().toLowerCase();
    if (expected.length !== given.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
      diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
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
