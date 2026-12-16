// Cliente RPC local (sustituto de @hatch/space-sdk/client): llama a
// POST ./actions del servidor propio, con la misma semántica que tenía
// el cliente de Muse — SpaceActionError con status/retryAfterMs/
// retrySafe/issues, reintentos con backoff para errores reintentables,
// aviso de fallo de guardado y SafeAreaTopScrim. Sin nada del host de
// Muse (sin viewer assertion, sin refresco de auth, sin invalidación
// por postMessage): la app corre sola en su dominio.

import { MutationCache, QueryClient } from "@tanstack/react-query";
import { createElement, type CSSProperties, type ReactNode } from "react";
import type { z } from "zod";

// ---------------------------------------------------------------------------
// Errores de acción
// ---------------------------------------------------------------------------

export class SpaceActionError extends Error {
  status: number;
  retryAfterMs?: number;
  retrySafe: boolean;
  code?: string;
  issues: Array<{ path: string[]; message: string }>;
  detail: string;

  constructor(
    message: string,
    status: number,
    retryAfterMs?: number,
    retrySafe = false,
    code?: string,
    issues: Array<{ path: string[]; message: string }> = [],
    detail: string = message,
  ) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.retrySafe = retrySafe;
    this.code = code;
    this.issues = issues;
    this.detail = detail;
    this.name = "SpaceActionError";
  }
}

// Las acciones pueden escribir aunque las invoque useQuery. Una
// conexión caída o una respuesta del servidor no prueban que el
// handler no haya confirmado una escritura.
export const PERMANENT_ACTION_STATUSES = new Set([
  400, 401, 403, 404, 409, 413, 415, 422,
]);
export const MAX_ACTION_RETRIES = 3;
const RETRY_BASE_MS = 1_000;
const RETRY_CAP_MS = 30_000;

export function shouldRetryAction(
  failureCount: number,
  error: unknown,
): boolean {
  if (
    error instanceof SpaceActionError &&
    PERMANENT_ACTION_STATUSES.has(error.status)
  ) {
    return false;
  }
  return (
    error instanceof SpaceActionError &&
    error.retrySafe &&
    failureCount < MAX_ACTION_RETRIES
  );
}

export function actionRetryDelay(
  failureCount: number,
  error: unknown,
): number {
  const ceiling = Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** failureCount);
  const floor =
    error instanceof SpaceActionError && error.retryAfterMs != null
      ? Math.min(RETRY_CAP_MS, Math.max(0, error.retryAfterMs))
      : 0;
  return floor + Math.random() * ceiling;
}

// ---------------------------------------------------------------------------
// Aviso de fallo de guardado (una mutación sin onError no falla en silencio)
// ---------------------------------------------------------------------------

const NOTICE_ID = "hatch-space-failure-notice";
const VISIBLE_MS = 6_000;
const FALLBACK_NOTICE = "Algo salió mal. Inténtalo de nuevo.";
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let pageText:
  | ((error: unknown, message: string) => string | null | undefined)
  | undefined;

export function setFailureNoticeText(
  text: (error: unknown, message: string) => string | null | undefined,
): void {
  pageText = text;
}

function noticeText(error: unknown): string {
  if (
    error !== null &&
    typeof error === "object" &&
    (error as { name?: unknown }).name === "SpaceActionError"
  ) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return FALLBACK_NOTICE;
}

export function showFailureNotice(error: unknown): void {
  if (typeof document === "undefined" || document.body === null) return;
  const message = noticeText(error);
  let text: string | null | undefined;
  try {
    text = pageText?.(error, message);
  } catch {
    text = undefined;
  }
  if (text === null || text === "") return;
  let notice = document.getElementById(NOTICE_ID);
  if (notice === null) {
    notice = document.createElement("div");
    notice.id = NOTICE_ID;
    notice.setAttribute("role", "alert");
    Object.assign(notice.style, {
      position: "fixed",
      left: "16px",
      right: "16px",
      bottom: "calc(16px + var(--bottom-padding, 0px) + env(safe-area-inset-bottom, 0px))",
      width: "fit-content",
      maxWidth: "480px",
      marginInline: "auto",
      pointerEvents: "none",
      padding: "12px 16px",
      borderRadius: "12px",
      background: "var(--text, #1c1c1e)",
      color: "var(--bg, #ffffff)",
      font: "500 15px/1.4 system-ui, -apple-system, sans-serif",
      whiteSpace: "pre-line",
      boxShadow: "0 6px 24px rgba(0, 0, 0, 0.2)",
      zIndex: "2147483647",
    });
    document.body.appendChild(notice);
  }
  notice.textContent = text ?? message;
  notice.hidden = false;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (notice !== null) notice.hidden = true;
  }, VISIBLE_MS);
}

// ---------------------------------------------------------------------------
// Cliente de consultas compartido
// ---------------------------------------------------------------------------

export const spaceQueryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (
        mutation.options.onError === undefined &&
        mutation.options.onSettled === undefined
      ) {
        showFailureNotice(error);
      }
    },
  }),
  defaultOptions: {
    queries: {
      retry: shouldRetryAction,
      retryDelay: actionRetryDelay,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

// Sonda de asentamiento para auditorías: cuántas consultas/mutaciones
// siguen en vuelo. Introspección: no muta nada.
const AUDIT_SETTLE_GLOBAL = "__hatchAuditSettle";
export function installAuditSettleProbe(
  queryClient: QueryClient = spaceQueryClient,
): void {
  if (typeof window === "undefined") return;
  const target = window as unknown as Record<string, unknown>;
  if (typeof target[AUDIT_SETTLE_GLOBAL] === "function") return;
  target[AUDIT_SETTLE_GLOBAL] = () =>
    queryClient.isFetching() + queryClient.isMutating();
}
installAuditSettleProbe();

// ---------------------------------------------------------------------------
// Base de la API según el entorno (web vs. app de tienda)
// ---------------------------------------------------------------------------
//
// En la web, la interfaz y la API viven en el mismo origen y las
// llamadas van relativas ("./actions"), como siempre: esta sección
// no cambia NADA del comportamiento en producción web.
//
// En la app de tienda (Capacitor) la interfaz React viaja compilada
// DENTRO del paquete y se sirve desde el origen propio de la
// cáscara — capacitor://localhost en iOS, https://localhost en
// Android — así que ahí las llamadas van a la base absoluta de
// producción y las direcciones de fotos que el servidor devuelve
// relativas ("./files/<clave>", ver blobs.getUrl en el servidor) se
// resuelven contra esa misma base. La detección es por plataforma/
// protocolo nativo (el puente de Capacitor o el protocolo del
// documento), nunca por user-agent.
//
// Gancho de pruebas: el arnés puede fijar la base con
// window.__MARIACHI_API_ORIGIN__ antes de cargar la app (así la
// verificación «en modo compilado» apunta al servidor sandbox sin
// tocar producción). En producción nadie lo fija.
export const PRODUCTION_API_ORIGIN = "https://mariachidelivery.ca";

export function isNativeShell(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }
  ).Capacitor;
  if (cap && typeof cap.isNativePlatform === "function") {
    try {
      if (cap.isNativePlatform()) return true;
    } catch {
      // Puente a medias: se sigue con la sonda por protocolo.
    }
  }
  const { protocol, hostname } = window.location;
  if (protocol === "capacitor:") return true;
  // La cáscara de Android sirve el paquete desde https://localhost.
  if (protocol === "https:" && hostname === "localhost") return true;
  return false;
}

// Origen absoluto de la API bajo la cáscara, o null en la web
// (donde todo sigue relativo).
export function apiBaseOrigin(): string | null {
  if (typeof window === "undefined") return null;
  const override = (
    window as unknown as { __MARIACHI_API_ORIGIN__?: unknown }
  ).__MARIACHI_API_ORIGIN__;
  if (typeof override === "string" && override.length > 0) {
    return override.replace(/\/+$/, "");
  }
  return isNativeShell() ? PRODUCTION_API_ORIGIN : null;
}

// Las fotos del servidor viajan como "./files/<clave>": bajo la
// cáscara se resuelven contra la base absoluta; en la web el valor
// pasa intacto. Se recorre la respuesta completa porque las
// direcciones vienen anidadas (menú, portadas, historias…).
function absolutizeFileUrls(value: unknown, origin: string): unknown {
  if (typeof value === "string") {
    return value.startsWith("./files/")
      ? origin + value.slice(1)
      : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => absolutizeFileUrls(item, origin));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = absolutizeFileUrls(item, origin);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Cliente de acciones
// ---------------------------------------------------------------------------

export type ApiRequest<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Parameters<C[K]>[0];
export type ApiResponse<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Awaited<ReturnType<C[K]>>;

type ClientActionShape = { request: z.ZodType; response: z.ZodType };
export type ActionClient<A extends Record<string, ClientActionShape>> = {
  [K in keyof A]: (
    args: z.input<A[K]["request"]>,
  ) => Promise<z.output<A[K]["response"]>>;
};

function createActionCallId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const RETRY_MESSAGE = "Algo salió mal. Inténtalo de nuevo.";
const BUSY_MESSAGE =
  "La app está ocupada ahora mismo. Inténtalo de nuevo en un momento.";
const OUTCOME_UNKNOWN_MESSAGE =
  "La app no pudo confirmar el resultado. Recarga para revisar tus cambios antes de intentarlo de nuevo.";
const SHOWN_REFUSAL_CODES = new Set(["view_only", "peer_artifact_view_only"]);

// Lo que el servidor manda para un fallo, una petición rechazada o un
// fallo de base de datos.
const CRASH_TEXT =
  /^[A-Za-z]*(?:Error|Exception)\b|^invalid args\b|^Failed query\b|^\s*[{[]|\bat \S+:\d+:\d+/;
function isActionsOwnMessage(text: string): boolean {
  return (
    text.length > 0 &&
    text.length <= 500 &&
    !text.includes("\n") &&
    !CRASH_TEXT.test(text)
  );
}

const INVALID_ARGS_PREFIX = "invalid args: ";
export function requestSchemaIssues(
  body: unknown,
): Array<{ path: string[]; message: string }> {
  if (body === null || typeof body !== "object") return [];
  const record = body as Record<string, unknown>;
  let raw: unknown = "issues" in record ? record.issues : undefined;
  const error = "error" in record ? record.error : undefined;
  if (
    raw === undefined &&
    typeof error === "string" &&
    error.startsWith(INVALID_ARGS_PREFIX)
  ) {
    try {
      raw = JSON.parse(error.slice(INVALID_ARGS_PREFIX.length));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((issue) => issue !== null && typeof issue === "object")
    .map((issue) => {
      const item = issue as Record<string, unknown>;
      const path = Array.isArray(item.path)
        ? item.path.map(String)
        : [];
      const message =
        typeof item.message === "string" && item.message.trim().length > 0
          ? item.message.trim()
          : "This value is invalid.";
      return { path, message };
    });
}

export function requestSchemaMessage(
  issues: Array<{ path: string[]; message: string }>,
): string {
  return [...new Set(issues.map((issue) => issue.message))].join("\n");
}

function actionErrorText(body: unknown): string | undefined {
  const error =
    body !== null && typeof body === "object" && "error" in body
      ? (body as Record<string, unknown>).error
      : undefined;
  const message =
    typeof error === "string"
      ? error
      : (error as { message?: unknown } | null)?.message;
  return typeof message === "string"
    ? message.replace(/^Error: /, "").trim()
    : undefined;
}

function actionErrorCode(body: unknown): string | undefined {
  if (body === null || typeof body !== "object") return undefined;
  const record = body as Record<string, unknown>;
  if ("code" in record && typeof record.code === "string") return record.code;
  const error = "error" in record ? record.error : undefined;
  const nested =
    error !== null && typeof error === "object" && "code" in error
      ? (error as Record<string, unknown>).code
      : undefined;
  return typeof nested === "string" && SHOWN_REFUSAL_CODES.has(nested)
    ? nested
    : undefined;
}

function actionFailureMessage(status: number, body: unknown): string {
  const text = actionErrorText(body);
  const code = actionErrorCode(body);
  if (
    code !== undefined &&
    SHOWN_REFUSAL_CODES.has(code) &&
    text !== undefined &&
    text.length > 0
  ) {
    return text;
  }
  if (code === "action_outcome_unknown") return OUTCOME_UNKNOWN_MESSAGE;
  // El servidor corre el handler antes de validar la respuesta, así
  // que la escritura pudo haber ocurrido.
  if (text !== undefined && /^response validation failed\b/.test(text)) {
    return OUTCOME_UNKNOWN_MESSAGE;
  }
  if (status < 502 && text !== undefined && isActionsOwnMessage(text)) {
    return text;
  }
  return status === 429 || status >= 502 ? BUSY_MESSAGE : RETRY_MESSAGE;
}

function actionFailureDetail(
  name: string,
  failure: string,
  status: number,
  body: unknown,
): string {
  const text = typeof body === "string" ? body : JSON.stringify(body ?? null);
  return `action ${name} ${failure}: ${status} ${text}`;
}

function isActionRetrySafe(body: unknown): boolean {
  return (
    body !== null &&
    typeof body === "object" &&
    "retrySafe" in body &&
    (body as Record<string, unknown>).retrySafe === true
  );
}

function parseRetryAfterMs(response: Response): number | undefined {
  const raw = response.headers.get("retry-after");
  if (raw == null) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  return undefined;
}

async function readActionErrorBody(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

function failedActionError(
  name: string,
  failure: string,
  response: Response,
  body: unknown,
): SpaceActionError {
  const issues = requestSchemaIssues(body);
  const detail = actionFailureDetail(name, failure, response.status, body);
  return new SpaceActionError(
    issues.length > 0
      ? requestSchemaMessage(issues)
      : actionFailureMessage(response.status, body),
    response.status,
    parseRetryAfterMs(response),
    isActionRetrySafe(body),
    actionErrorCode(body),
    issues,
    detail,
  );
}

export function createActionClient<
  A extends Record<string, ClientActionShape>,
>(options: { endpoint?: string; fetch?: typeof fetch } = {}): ActionClient<A> {
  const baseOrigin = apiBaseOrigin();
  const endpoint =
    options.endpoint ??
    (baseOrigin ? `${baseOrigin}/actions` : "./actions");
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const callAction = (action: string, args: unknown, actionCallId: string) =>
    fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-request-id": actionCallId,
      },
      body: JSON.stringify({ action, args: args ?? {}, actionCallId }),
    });
  const readActionData = async (
    response: Response,
    name: string,
  ): Promise<unknown> => {
    const body = (await response.json()) as unknown;
    if (
      body &&
      typeof body === "object" &&
      "error" in body &&
      (body as Record<string, unknown>).error
    ) {
      throw new Error(
        `action ${name} error: ${String((body as Record<string, unknown>).error)}`,
      );
    }
    const data = (body as { data: unknown }).data;
    // Bajo la cáscara, las direcciones de fotos relativas se
    // resuelven contra la base absoluta (ver apiBaseOrigin).
    return baseOrigin ? absolutizeFileUrls(data, baseOrigin) : data;
  };
  return new Proxy(
    {},
    {
      get(_target, name) {
        // Las claves de símbolo y los nombres del protocolo de promesas
        // (then/catch/finally) NO deben resolver a una acción fantasma:
        // si `then` devolviera una función, un `await client` accidental
        // dispararía un POST a una acción inexistente llamada "then".
        if (typeof name !== "string") return undefined;
        if (name === "then" || name === "catch" || name === "finally") {
          return undefined;
        }
        const invokeAction = async (args: unknown): Promise<unknown> => {
          const actionCallId = createActionCallId();
          let response: Response;
          try {
            response = await callAction(name, args, actionCallId);
          } catch (error) {
            // Caída de red: la petición pudo haber corrido, así que se
            // lee como un resultado que no se puede confirmar.
            throw new SpaceActionError(
              OUTCOME_UNKNOWN_MESSAGE,
              0,
              undefined,
              false,
              undefined,
              [],
              String(error),
            );
          }
          if (!response.ok) {
            const body = await readActionErrorBody(response);
            throw failedActionError(name, "failed", response, body);
          }
          return readActionData(response, name);
        };
        return (args: unknown) => invokeAction(args);
      },
    },
  ) as ActionClient<A>;
}

// ---------------------------------------------------------------------------
// Codificación de archivos para subir (fotos de entrega, imágenes de portal)
// ---------------------------------------------------------------------------

export function bytesToBase64(bytes: Uint8Array): string {
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (typeof native.toBase64 === "function") {
    return native.toBase64();
  }
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
  }
  return btoa(binary);
}

export async function fileToBase64(
  file: File | Blob,
): Promise<{ dataBase64: string; mimeType: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return {
    dataBase64: bytesToBase64(bytes),
    mimeType: file.type || "application/octet-stream",
  };
}

// ---------------------------------------------------------------------------
// SafeAreaTopScrim: protección del área segura superior (notch/status bar)
// ---------------------------------------------------------------------------

const TOP_SAFE_AREA_SCRIM_HEIGHT =
  "calc(var(--twsa-safe-area-inset-top) + min(2rem, var(--twsa-safe-area-inset-top)))";
const TOP_SAFE_AREA_INSET_HEIGHT = "var(--twsa-safe-area-inset-top)";
const TOP_SAFE_AREA_GRADIENT_MASK =
  "linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.99) 10%, rgba(0, 0, 0, 0.96) 20%, rgba(0, 0, 0, 0.90) 30%, rgba(0, 0, 0, 0.80) 40%, rgba(0, 0, 0, 0.67) 50%, rgba(0, 0, 0, 0.52) 60%, rgba(0, 0, 0, 0.36) 70%, rgba(0, 0, 0, 0.20) 80%, rgba(0, 0, 0, 0.08) 90%, rgba(0, 0, 0, 0) 100%)";

export function SafeAreaTopScrim({
  variant = "gradient",
  backgroundColor,
  zIndex = 40,
  className,
  style,
  ...props
}: {
  variant?: "gradient" | "inset" | "blur";
  backgroundColor?: string;
  zIndex?: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  [key: string]: unknown;
}): ReactNode {
  const resolvedBackgroundColor =
    backgroundColor ?? style?.backgroundColor ?? "var(--bg)";
  const managedStyle: CSSProperties = {
    ...style,
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    zIndex,
    pointerEvents: "none",
    height:
      variant === "gradient"
        ? TOP_SAFE_AREA_SCRIM_HEIGHT
        : TOP_SAFE_AREA_INSET_HEIGHT,
    backgroundColor: resolvedBackgroundColor,
  };
  if (variant === "gradient") {
    managedStyle.maskImage = TOP_SAFE_AREA_GRADIENT_MASK;
    managedStyle.WebkitMaskImage = TOP_SAFE_AREA_GRADIENT_MASK;
  } else if (variant === "blur") {
    managedStyle.backdropFilter = style?.backdropFilter ?? "blur(12px)";
    managedStyle.WebkitBackdropFilter =
      style?.WebkitBackdropFilter ?? "blur(12px)";
  }
  return createElement("div", {
    ...props,
    "aria-hidden": (props["aria-hidden"] as boolean | undefined) ?? true,
    className,
    style: managedStyle,
  });
}
