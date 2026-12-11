// Vistas del personal — Cocina, Portal y Repartidor.
//
// Este módulo se carga PEREZOSAMENTE (import() desde App): no forma
// parte del paquete inicial del cliente, que así abre la tienda con
// mucho menos código. La app lo precarga en reposo y al tocar la
// navegación del personal, así la primera entrada a cada vista
// sigue siendo instantánea. Los ayudantes compartidos con la tienda
// (formatos, esqueletos, audio de cocina…) se importan de ./App, que
// ya está cargado cuando este trozo se ejecuta.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { fileToBase64 } from "./sdk-client";
import type { TrackingMapHandle } from "./map";
import { FIELDS } from "./fields";
import { mapsDirectionsUrl } from "./map-lite";
import { api, type ApiRequest, type ApiResponse } from "./api";
import {
  ExpressAnnouncementTracker,
  ExpressImminentTracker,
} from "./express-announce";
import {
  buildOrderTicket,
  buildTestTicket,
  loadAutoPrint,
  loadPaperWidth,
  loadPrintedIds,
  printerManager,
  saveAutoPrint,
  savePaperWidth,
  savePrintedIds,
  usePrinterState,
  type OrderTicketData,
  type PaperWidth,
} from "./printer";
import {
  BRANCHES,
  BRANCH_COORDS,
  CATEGORIES,
  COURIER_STATUS,
  DAY_NAMES,
  HANDOFF_DOOR,
  PICKUP_ASAP,
  PROMO_KIND_BOGO,
  PROMO_KIND_PERCENT,
  VARIANT_OPTION_GROUP,
  branchStatusAt,
  discountedCents,
  isOrderDelivered,
  isOrderPickedUp,
  optionGroupLabel,
  optionPriceDelta,
  ticketLine,
  type Branch,
  type DayHours,
  type MenuEntry,
  type MenuSchedule,
  type MenuTimeBand,
} from "../../server/src/catalog";
import {
  useLang,
  type LangApi,
} from "./i18n";
import {
  DAY_NAMES_I18N,
  HANDOFF_LABELS_I18N,
  complaintIssueLabel,
  complaintWishLabel,
  feedbackIssueLabel,
  localeFor,
  translateTicketPart,
} from "../../server/src/i18n";
import logoImg from "./assets/logo-wordmark.jpg";
import {
  BRANCH_STATE_LABELS,
  BranchStatusBadge,
  COURIER_STORAGE_KEY,
  FeedbackStars,
  KITCHEN_COLUMNS,
  KitchenSkeleton,
  ReceiptBreakdown,
  STAFF_CACHE,
  STAFF_GC_TIME,
  SkeletonBar,
  SkeletonRows,
  StaffViewSkeleton,
  WhatsAppGlyph,
  clockTime,
  elapsedLabel,
  kitchenAudioReady,
  kitchenWhatsAppNotice,
  loadSavedCourierId,
  loadStaffToken,
  loadTrackingMapModule,
  minutesSince,
  money,
  optionGroupsForItem,
  orderCodeLabel,
  playCourierChime,
  playExpressImminentChime,
  playKitchenAlertSound,
  playKitchenChime,
  productPhoto,
  saveStaffToken,
  speakKitchenAnnouncement,
  spellOrderCode,
  subscribeKitchenAudioState,
  unlockKitchenAudio,
  useLockPageScroll,
  whatsappLink,
  type AdminPromotionData,
  type BranchSettingsData,
  type ComplaintEntryData,
  type CourierData,
  type FeedbackEntryData,
  type HeroSlideData,
  type KitchenSoundKey,
  type MenuItemData,
  type Order,
  type SiteContentData,
  type StaffArea,
  type WakeLockSentinelLike,
} from "./App";

// ---------- Comanda: desglose legible de una línea (Etapa 2) ----------
//
// Sobre el desglose de ticketLine (catálogo) se aplican dos mejoras
// de lectura pedidas por el dueño:
// 1) Los «sin…» (Sin queso, Sin cebolla, Sans…, No…) NO van como una
//    fila más del desglose: salen como pastillas resaltadas pegadas
//    a la línea, porque un «sin» perdido es el error más caro de la
//    cocina.
// 2) Cuando las opciones guardadas de la línea son POR UNIDAD (los
//    tacos: cada taco guarda su relleno), se listan por unidad —
//    «Taco 1: Res», «Taco 2: Pastor»… — en vez del conteo agregado
//    («Relleno: 3 de Res, 2 de Pastor…»). Las salsas, guarniciones
//    y la bebida siguen por línea, tal como se piden.

type TicketRow = { field: string; value: string };

function isRemovalText(value: string): boolean {
  return /^(sin|sans|no)\s/i.test(value.trim());
}

// Separa los tokens «sin…» de un valor del resto: el resaltado es
// por token para no esconder nunca el resto del valor.
function splitRemovalTokens(value: string): {
  plain: string[];
  removals: string[];
} {
  const plain: string[] = [];
  const removals: string[] = [];
  for (const token of value.split(", ")) {
    (isRemovalText(token) ? removals : plain).push(token);
  }
  return { plain, removals };
}

function ticketRows(line: Order["lines"][number]): {
  dish: string;
  rows: TicketRow[];
  removals: TicketRow[];
} {
  const { dish, details } = ticketLine(line);
  // Opciones por unidad: un mismo grupo con 2+ selecciones (los
  // tacos guardan un relleno por taco, en orden) cuya fila en el
  // desglose es el conteo agregado («3 de Res, 2 de Pastor…»): el
  // conteo debe sumar exactamente las selecciones guardadas.
  const byGroup = new Map<string, { index: number; option: string }[]>();
  for (const selection of line.selections) {
    if (selection.group === VARIANT_OPTION_GROUP) continue;
    const list = byGroup.get(selection.group) ?? [];
    list.push({ index: selection.index, option: selection.option });
    byGroup.set(selection.group, list);
  }
  let perUnit: { group: string; options: string[] } | null = null;
  for (const [group, list] of byGroup) {
    if (list.length < 2) continue;
    const aggregate = details.find(
      ([field, value]) => field === group && /^\d+ de /.test(value),
    );
    if (!aggregate) continue;
    const portions = (aggregate[1].match(/\d+/g) ?? []).reduce(
      (sum, n) => sum + Number(n),
      0,
    );
    if (portions !== list.length) continue;
    perUnit = {
      group,
      options: [...list]
        .sort((a, b) => a.index - b.index)
        .map((entry) => entry.option),
    };
    break;
  }
  const rows: TicketRow[] = [];
  const removals: TicketRow[] = [];
  for (const [field, value] of details) {
    if (perUnit && field === perUnit.group) {
      perUnit.options.forEach((option, i) => {
        rows.push({ field: `Taco ${i + 1}`, value: option });
      });
      continue;
    }
    const split = splitRemovalTokens(value);
    if (split.removals.length > 0) {
      for (const removal of split.removals) {
        removals.push({ field, value: removal });
      }
      if (split.plain.length === 0) continue;
      rows.push({ field, value: split.plain.join(", ") });
      continue;
    }
    rows.push({ field, value });
  }
  return { dish, rows, removals };
}

// El valor de una fila del desglose con sus «sin…» resaltados: en
// la comanda de pantalla como pastillas; en la impresa, en negrita
// subrayada (el papel no tiene color).
function TicketValue({
  value,
  lang,
  print,
}: {
  value: string;
  lang: "es" | "fr" | "en";
  print?: boolean;
}) {
  const translated = translateTicketPart(lang, "value", value);
  const tokens = translated.split(", ");
  return (
    <>
      {tokens.map((token, index) => (
        <span key={index}>
          {index > 0 ? ", " : ""}
          {isRemovalText(token) ? (
            print ? (
              <b className="font-extrabold underline decoration-2">
                {token}
              </b>
            ) : (
              <span className="inline-block rounded-md bg-[#fdecea] px-1.5 py-0.5 font-extrabold text-[#b02a12] ring-1 ring-[#d92d20]">
                {token}
              </span>
            )
          ) : (
            token
          )}
        </span>
      ))}
    </>
  );
}

// Tarjeta resumen del tablero (rediseño 2026-12-02, estilo Uber
// Eats, aprobado por el dueño): en el tablero ya no vive la
// comanda completa, sino este resumen — número grande, cliente,
// modalidad, tiempo, artículos, total y el botón de su etapa —
// para que quepan muchas de un vistazo y ninguna columna se
// corte en la tablet. Tocarla (donde no sea su botón) abre la
// vista de detalle del pedido con la comanda completa
// (KitchenTicket). El botón de etapa actúa directo, sin abrir el
// detalle: «Marcar listo» y «Confirmar recogida» son de un toque;
// «Aceptar y preparar» abre el detalle, porque ahí viven las
// pastillas de minutos a prometer.
// ---------- Repartidor exprés dentro de la comanda ----------
//
// La foto del viaje del socio (quién viene por la bolsa, en qué
// vehículo, dónde está y cuándo llega a la sucursal) llega SOLO
// al tablero, en el bloque `expressTracking` de listKitchenOrders:
// el pedido público del cliente no lleva ninguno de estos datos.
// Aquí se pinta en la tarjeta resumen (líneas cortas) y en la
// comanda completa (bloque entero + mapa). Todo lo que el socio
// no manda simplemente no se pinta: sin foto no hay foto, sin
// teléfono no hay botón de llamada, sin ubicación no hay mapa —
// jamás se inventa un dato.

type ExpressTrackingData =
  ApiResponse<typeof api, "listKitchenOrders">["expressTracking"][number];

// Estado de llegada del repartidor A LA SUCURSAL, derivado del
// pedido y su foto: «llegó» SOLO con la señal GPS del socio
// (inminente en el tramo de recogida o su sello arrivedAt) —
// nunca porque la ETA haya llegado a cero sin confirmación.
type ExpressArrival =
  | { kind: "searching" }
  | { kind: "pending" }
  | { kind: "enroute"; minutes: number }
  | { kind: "arriving" }
  | { kind: "arrived" }
  | { kind: "pickedup" };

function expressArrival(
  order: Order,
  tracking: ExpressTrackingData | null | undefined,
  now: number,
): ExpressArrival {
  if (order.expressStatus === "picked_up" || order.courierPickedUpAt) {
    return { kind: "pickedup" };
  }
  if (!tracking) return { kind: "searching" };
  if (
    tracking.arrivedAt ||
    (tracking.courierImminent && tracking.imminentLeg === "pickup")
  ) {
    return { kind: "arrived" };
  }
  const assigned =
    tracking.courierName != null ||
    tracking.lat != null ||
    order.expressStatus === "courier_coming";
  if (!assigned) return { kind: "searching" };
  if (!tracking.pickupEta) return { kind: "pending" };
  const etaMs = new Date(tracking.pickupEta).getTime();
  if (Number.isNaN(etaMs)) return { kind: "pending" };
  if (etaMs <= now) return { kind: "arriving" };
  return {
    kind: "enroute",
    minutes: Math.max(1, Math.ceil((etaMs - now) / 60000)),
  };
}

// Nombre corto de la sucursal para la línea resumen («Frontenac»
// de «2021 rue Frontenac»): se quita el número y la vía.
function expressBranchShort(branch: string): string {
  return branch.replace(/^\d+\s+(boulevard|boul\.?|rue|avenue|av\.?)\s+/i, "");
}

// Tipo de vehículo del socio → palabra de la app.
const EXPRESS_VEHICLE_WORDS: Record<string, string> = {
  bicycle: "bicicleta",
  car: "automóvil",
  motorcycle: "motocicleta",
  van: "furgoneta",
  truck: "camión",
  walker: "a pie",
  scooter: "scooter",
};

// «Toyota Corolla gris»: marca, modelo y color tal como los
// manda el socio; sin ninguno, el tipo («bicicleta»…).
function expressVehicleLabel(
  tracking: ExpressTrackingData,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const parts = [
    tracking.vehicleMake,
    tracking.vehicleModel,
    tracking.vehicleColor,
  ].filter((part): part is string => !!part);
  if (parts.length > 0) return parts.join(" ");
  if (tracking.vehicleType) {
    return t(EXPRESS_VEHICLE_WORDS[tracking.vehicleType] ?? tracking.vehicleType);
  }
  return "";
}

// Glifo de bicicleta en línea (SVG propio, sin emojis): se usa
// cuando el socio dice que el repartidor viene en bici.
function BicycleGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="5.5" cy="17" r="3.5" />
      <circle cx="18.5" cy="17" r="3.5" />
      <path d="M5.5 17 9 9h6l3.5 8" />
      <path d="M9 9 8 5.5H6" />
      <path d="M15 9l-1.5-3.5h-2" />
    </svg>
  );
}

// Panel de seguimiento dentro de la comanda: mapa con la
// sucursal y la última ubicación del repartidor (zoom que
// encuadra ambos puntos), la ETA y la antigüedad de la
// ubicación. Sin ubicación del socio no hay mapa: se dice y ya.
function ExpressTrackingPanel({
  order,
  tracking,
  now,
}: {
  order: Order;
  tracking: ExpressTrackingData;
  now: number;
}) {
  const L = useLang();
  const { t, lang } = L;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<TrackingMapHandle | null>(null);
  const hasLocation = tracking.lat != null && tracking.lng != null;
  const branchCoords = BRANCH_COORDS[order.branch as Branch];

  // El mapa se monta una vez (módulo perezoso, el mismo del
  // seguimiento del cliente) con la ruta recta sucursal →
  // repartidor; los refrescos del tablero solo mueven el punto.
  useEffect(() => {
    if (!hasLocation || !containerRef.current || !branchCoords) return;
    let cancelled = false;
    void loadTrackingMapModule()
      .then(({ mountTrackingMap }) => {
        if (cancelled || !containerRef.current) return;
        const restaurant = { lat: branchCoords.lat, lng: branchCoords.lon };
        const courier = { lat: tracking.lat!, lng: tracking.lng! };
        handleRef.current = mountTrackingMap(
          containerRef.current,
          {
            restaurant,
            home: courier,
            route: [restaurant, courier],
            courier,
          },
          () => undefined,
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      handleRef.current?.destroy();
      handleRef.current = null;
    };
    // Solo al montar: las posiciones nuevas entran por setCourier.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  useEffect(() => {
    if (
      handleRef.current &&
      tracking.lat != null &&
      tracking.lng != null
    ) {
      handleRef.current.setCourier({
        lat: tracking.lat,
        lng: tracking.lng,
      });
    }
  }, [tracking.lat, tracking.lng]);

  const updatedMs = tracking.locationUpdatedAt
    ? new Date(tracking.locationUpdatedAt).getTime()
    : null;
  const ageMinutes =
    updatedMs != null
      ? Math.max(0, Math.floor((now - updatedMs) / 60000))
      : null;
  const stale = ageMinutes != null && ageMinutes >= 2;
  const etaMs = tracking.pickupEta
    ? new Date(tracking.pickupEta).getTime()
    : null;

  return (
    <div
      data-testid={"express-panel-" + order.id}
      className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
    >
      {hasLocation ? (
        <div
          ref={containerRef}
          data-testid={"express-map-" + order.id}
          className="h-56 w-full overflow-hidden rounded-lg"
        />
      ) : (
        <p
          data-testid={"express-nolocation-" + order.id}
          className="rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm font-medium text-[var(--dim)]"
        >
          {t("Sin ubicación del repartidor todavía")}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {etaMs != null && !Number.isNaN(etaMs) ? (
          <span className="font-bold">
            {t("Llega al restaurante en aproximadamente {n} min", {
              n: Math.max(0, Math.ceil((etaMs - now) / 60000)),
            })}{" "}
            · {clockTime(new Date(etaMs).toISOString(), lang)}
          </span>
        ) : (
          <span className="font-bold">{t("Hora de llegada pendiente")}</span>
        )}
        {ageMinutes != null ? (
          <span
            data-testid={"express-loc-age-" + order.id}
            className={
              stale
                ? "font-bold text-[#b02a12]"
                : "font-medium text-[var(--dim)]"
            }
          >
            {ageMinutes <= 0
              ? t("Ubicación recibida hace un momento")
              : t("Última ubicación recibida hace {n} min", {
                  n: ageMinutes,
                })}
          </span>
        ) : null}
      </div>
      <div className="mt-2 flex items-start gap-3">
        {tracking.courierImgHref ? (
          <img
            src={tracking.courierImgHref}
            alt=""
            className="h-14 w-14 shrink-0 rounded-full border border-[var(--border)] object-cover"
          />
        ) : tracking.courierName ? (
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-xl font-extrabold">
            {tracking.courierName.charAt(0).toUpperCase()}
          </span>
        ) : null}
        <div className="min-w-0 text-sm">
          {tracking.courierName ? (
            <p className="text-base font-bold leading-tight">
              {tracking.courierName}
              {tracking.courierRating ? (
                <span className="ml-2 font-semibold text-[var(--dim)]">
                  ★ {tracking.courierRating}
                </span>
              ) : null}
            </p>
          ) : null}
          {expressVehicleLabel(tracking, t) ? (
            <p className="mt-0.5 flex items-center gap-1.5 font-medium text-[var(--dim)]">
              {tracking.vehicleType === "bicycle" ? (
                <BicycleGlyph className="h-5 w-5 shrink-0" />
              ) : null}
              {expressVehicleLabel(tracking, t)}
              {tracking.vehicleLicensePlate ? (
                <span className="rounded bg-[var(--space-surface-alt)] px-1.5 py-0.5 font-bold text-[var(--text)]">
                  {tracking.vehicleLicensePlate}
                </span>
              ) : null}
            </p>
          ) : null}
          {tracking.pickupCode ? (
            <p className="mt-0.5 font-medium">
              {t("Código de recogida")}:{" "}
              <b className="tabular-nums">{tracking.pickupCode}</b>
            </p>
          ) : null}
        </div>
      </div>
      {tracking.courierPhone ? (
        <div className="mt-2">
          <a
            href={"tel:" + tracking.courierPhone.replace(/[^+\d]/g, "")}
            data-testid={"express-call-" + order.id}
            className="inline-flex min-h-11 items-center rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-white"
          >
            {t("Llamar al repartidor")}
          </a>
          {tracking.courierPhonePin ? (
            <p className="mt-1 text-xs font-medium text-[var(--dim)]">
              {t("PIN al llamar: {pin}", { pin: tracking.courierPhonePin })}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// El bloque exprés de la comanda: en la tarjeta (variant «card»)
// van solo las líneas resumen; en la comanda completa (variant
// «ticket») van además los datos del repartidor y el botón que
// abre el panel con el mapa, sin salir del detalle del pedido.
function ExpressCourierBlock({
  order,
  tracking,
  now,
  variant,
}: {
  order: Order;
  tracking: ExpressTrackingData | null;
  now: number;
  variant: "card" | "ticket";
}) {
  const L = useLang();
  const { t } = L;
  const [mapOpen, setMapOpen] = useState(false);
  if (order.fulfillment !== "entrega" || order.deliveryMode !== "expres") {
    return null;
  }
  const arrival = expressArrival(order, tracking, now);
  if (arrival.kind === "pickedup") {
    // Recogido: el seguimiento de cocina se cierra aquí.
    return (
      <p
        data-testid={"express-pickedup-" + order.id}
        className="mt-2 inline-block rounded-full bg-[#e6f4ea] px-3 py-1.5 text-sm font-bold text-[#137333]"
      >
        {t("Pedido recogido")}
      </p>
    );
  }
  const packAlert = arrival.kind === "enroute" && arrival.minutes <= 3;
  const courierLine =
    tracking && (tracking.courierName || expressVehicleLabel(tracking, t))
      ? [tracking.courierName, expressVehicleLabel(tracking, t)]
          .filter((part) => !!part)
          .join(" · ")
      : null;
  return (
    <div data-testid={"express-block-" + order.id} className="mt-2">
      {packAlert ? (
        <p
          data-testid={"express-pack-" + order.id}
          className="mb-1.5 rounded-lg bg-[#b02a12] px-3 py-2 text-sm font-extrabold text-white"
        >
          {t("Prepara la bolsa · El repartidor está cerca")}
        </p>
      ) : null}
      {arrival.kind === "searching" ? (
        <p
          data-testid={"express-searching-" + order.id}
          className="text-sm font-semibold text-[var(--dim)]"
        >
          {t("Delivery Express · Buscando repartidor")}
        </p>
      ) : (
        <>
          <p className="text-sm font-bold">
            {"Delivery Express · " +
              orderCodeLabel(order) +
              " · " +
              expressBranchShort(order.branch)}
          </p>
          {arrival.kind === "arrived" ? (
            <p
              data-testid={"express-arrived-" + order.id}
              className="mt-0.5 inline-block rounded-full bg-[#b02a12] px-2.5 py-1 text-sm font-extrabold text-white"
            >
              {t("El repartidor llegó")}
            </p>
          ) : arrival.kind === "arriving" ? (
            <p
              data-testid={"express-eta-" + order.id}
              className="mt-0.5 text-sm font-bold"
            >
              {t("Llegada estimada ahora")}
            </p>
          ) : arrival.kind === "enroute" ? (
            <p
              data-testid={"express-eta-" + order.id}
              className="mt-0.5 text-sm font-semibold text-[var(--dim)]"
            >
              {t("Llega al restaurante en aproximadamente {n} min", {
                n: arrival.minutes,
              })}
            </p>
          ) : (
            <p
              data-testid={"express-eta-" + order.id}
              className="mt-0.5 text-sm font-semibold text-[var(--dim)]"
            >
              {t("Hora de llegada pendiente")}
            </p>
          )}
          {courierLine ? (
            <p
              data-testid={"express-courier-" + order.id}
              className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-[var(--dim)]"
            >
              {tracking?.vehicleType === "bicycle" ? (
                <BicycleGlyph className="h-5 w-5 shrink-0" />
              ) : null}
              {courierLine}
            </p>
          ) : null}
        </>
      )}
      {variant === "ticket" && tracking ? (
        <>
          <button
            type="button"
            data-testid={"express-map-btn-" + order.id}
            onClick={(event) => {
              event.stopPropagation();
              setMapOpen((open) => !open);
            }}
            className="mt-2 min-h-11 rounded-xl bg-black px-4 text-sm font-bold text-white"
          >
            {t("Ver mapa y repartidor")}
          </button>
          {mapOpen ? (
            <ExpressTrackingPanel
              order={order}
              tracking={tracking}
              now={now}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function KitchenCard({
  order,
  now,
  busy,
  tracking,
  onOpen,
  onReady,
  onPickedUp,
}: {
  order: Order;
  now: number;
  busy: boolean;
  // Foto del repartidor exprés (solo cocina); null sin viaje aún.
  tracking?: ExpressTrackingData | null;
  onOpen: (order: Order) => void;
  onReady: (order: Order) => void;
  onPickedUp: (order: Order) => void;
}) {
  const L = useLang();
  const { t, lang } = L;
  const isDelivery = order.fulfillment === "entrega";
  // «Comer en sala»: el pedido convertido de una reserva al
  // marcar la llegada. No es entrega ni recogida: se sirve en la
  // mesa y se paga en sala.
  const isDineIn = order.fulfillment === "sala";
  const itemCount = order.lines.reduce((sum, line) => sum + line.count, 0);
  const paymentLabel =
    order.paymentStatus === "pagado"
      ? t("Pagado en línea")
      : order.paymentStatus === "procesando"
        ? t("Pago en línea en proceso")
        : isDineIn
          ? t("Pagar en sala")
          : isDelivery
            ? t("Pago al recibir")
            : t("Paga al recoger");
  // La hora prometida y su cuenta regresiva, como en la comanda:
  // se muestran mientras el pedido no está listo; vencida, el
  // texto se pinta de rojo con los minutos de retraso.
  const promisedMs = order.promisedAt
    ? new Date(order.promisedAt).getTime()
    : null;
  const remainingMs = promisedMs != null ? promisedMs - now : null;
  const promiseOverdue = remainingMs != null && remainingMs <= 0;
  const waitingMinutes = minutesSince(order.createdAt, now);
  // Urgencia visual mientras el pedido no está listo: ámbar a los
  // 10 minutos de espera y rojo a los 20, igual que la comanda.
  const urgency =
    order.stage >= 2
      ? "none"
      : waitingMinutes >= 20
        ? "red"
        : waitingMinutes >= 10
          ? "amber"
          : "none";
  // Resaltado temporal del pedido recién llegado, como en la
  // comanda: anillo pulsante los primeros dos minutos.
  const isFresh =
    order.stage === 0 &&
    now - new Date(order.createdAt).getTime() < 120_000;
  // ¿Hay un cambio de artículo esperando la respuesta del
  // cliente? La tarjeta lo anuncia con su pastilla ámbar para
  // que la cocina lo vea sin abrir el detalle.
  const swapPending = order.lines.some(
    (line) => line.swap?.state === "offered",
  );
  const isScheduled = order.pickupTime !== PICKUP_ASAP;
  // Línea de estado del pedido (listo, recogido, entregado, en
  // camino…), la misma que muestra la comanda completa.
  const statusLine =
    order.stage >= 2 ? (
      <p className="mt-1.5 text-sm font-semibold text-[var(--dim)]">
        {isDelivery
          ? isOrderDelivered(order)
            ? t("Entregado")
            : order.courierStatus === COURIER_STATUS.PICKED_UP
              ? t("En camino con el repartidor")
              : order.courierId != null
                ? t("Listo · repartidor asignado")
                : t("Listo · esperando repartidor")
          : isDineIn
            ? isOrderPickedUp(order)
              ? t("Servido")
              : t("Listo para servir")
            : isOrderPickedUp(order)
              ? t("Recogido")
              : t("Listo para recoger")}
        {!isDelivery && isOrderPickedUp(order)
          ? order.pickedUpAt
            ? " · " +
              elapsedLabel(order.pickedUpAt, now, L) +
              " (" +
              clockTime(order.pickedUpAt, lang) +
              ")"
            : ""
          : order.readyAt
            ? " · " +
              elapsedLabel(order.readyAt, now, L) +
              " (" +
              clockTime(order.readyAt, lang) +
              ")"
            : ""}
      </p>
    ) : order.acceptedAt ? (
      <p className="mt-1.5 text-xs font-medium text-[var(--dim)]">
        {t("Aceptado a las {time}", {
          time: clockTime(order.acceptedAt, lang),
        })}
      </p>
    ) : null;
  return (
    <article
      data-testid={"kitchen-card-" + order.id}
      onClick={() => onOpen(order)}
      className={
        "cursor-pointer rounded-2xl border-2 bg-[var(--surface)] p-3 " +
        (urgency === "red"
          ? "border-[#d92d20]"
          : urgency === "amber"
            ? "border-[#e8a33d]"
            : "border-[var(--border)]") +
        (isFresh ? " kitchen-fresh" : "")
      }
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <p className="text-3xl font-extrabold leading-none tracking-tight">
          {orderCodeLabel(order)}
        </p>
        <span className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <span
            className={
              "rounded-full px-2.5 py-1 text-xs font-bold " +
              (isDelivery
                ? "bg-[var(--accent)] text-white"
                : isDineIn
                  ? "bg-[#0a6b38] text-white"
                  : "bg-black text-white")
            }
          >
            {isDelivery
              ? t("Entrega a domicilio")
              : isDineIn
                ? t("Comer aquí")
                : t("Para recoger")}
          </span>
          {isDelivery && order.deliveryMode === "expres" ? (
            <span className="rounded-full bg-[#8a5a00] px-2.5 py-1 text-xs font-bold text-white">
              {t("Exprés")}
            </span>
          ) : null}
        </span>
      </div>
      <h4 className="mt-1.5 truncate text-lg font-bold leading-tight">
        {order.name}
      </h4>
      {isDineIn && order.dineIn ? (
        <p
          data-testid={"kitchen-card-dinein-" + order.id}
          className="mt-1.5 rounded-lg bg-[#e7f7ee] px-2.5 py-1.5 text-sm font-bold text-[#0a6b38]"
        >
          {t("Comer aquí · Mesa {table}", {
            table: order.dineIn.tableNo ?? "—",
          })}
          {" · "}
          {t("Reserva {code}", { code: order.dineIn.reservationCode })}
          {" · "}
          {t("{n} personas", { n: order.dineIn.partySize })}
        </p>
      ) : null}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold tabular-nums">
          {t("llegó {elapsed}", {
            elapsed: elapsedLabel(order.createdAt, now, L),
          })}
        </span>
        {isScheduled ? (
          <span className="inline-flex items-center rounded-full bg-black px-2.5 py-1 text-xs font-bold text-white">
            {isDelivery
              ? t("Entrega a las {time}", { time: order.pickupTime ?? "" })
              : t("Recoger a las {time}", { time: order.pickupTime ?? "" })}
          </span>
        ) : null}
        {promisedMs != null && order.stage < 2 ? (
          <>
            <span
              className={
                "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold " +
                (promiseOverdue
                  ? "bg-[#fdecea] text-[#b02a12]"
                  : "bg-[var(--space-surface-alt)]")
              }
            >
              {t("Listo hacia las {time}", {
                time: clockTime(order.promisedAt ?? "", lang),
              })}
            </span>
            <span
              className={
                "inline-flex items-center rounded-full px-2 py-1 text-xs font-bold tabular-nums " +
                (promiseOverdue
                  ? "bg-[#b02a12] text-white"
                  : "bg-black text-white")
              }
            >
              {remainingMs != null && remainingMs > 0
                ? t("Faltan {n} min", {
                    n: Math.ceil(remainingMs / 60000),
                  })
                : t("Vencido hace {n} min", {
                    n: Math.ceil(Math.abs(remainingMs ?? 0) / 60000),
                  })}
            </span>
          </>
        ) : null}
      </div>
      <p className="mt-1.5 text-sm font-medium text-[var(--dim)]">
        {itemCount === 1
          ? t("1 artículo")
          : t("{n} artículos", { n: itemCount })}
        {" · "}
        {t("Total")}{" "}
        <b className="text-[var(--text)]">{money(order.total)}</b>
        {" · "}
        {paymentLabel}
      </p>
      {swapPending ? (
        <p className="mt-1.5 inline-block rounded-full bg-[#fdf3e3] px-2.5 py-1 text-xs font-bold text-[#8a5a00]">
          {t("Esperando respuesta del cliente")}
        </p>
      ) : null}
      {statusLine}
      <ExpressCourierBlock
        order={order}
        tracking={tracking ?? null}
        now={now}
        variant="card"
      />
      {order.stage === 0 ? (
        <button
          type="button"
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            onOpen(order);
          }}
          className="mt-2.5 min-h-12 w-full rounded-xl bg-[var(--accent)] px-4 text-base font-bold text-white disabled:opacity-50"
        >
          {t("Aceptar y preparar")}
        </button>
      ) : order.stage === 1 ? (
        <button
          type="button"
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            onReady(order);
          }}
          className="mt-2.5 min-h-12 w-full rounded-xl bg-[var(--accent)] px-4 text-base font-bold text-white disabled:opacity-50"
        >
          {t("Marcar listo")}
        </button>
      ) : !isDelivery && order.stage === 2 ? (
        <button
          type="button"
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            onPickedUp(order);
          }}
          className="mt-2.5 min-h-12 w-full rounded-xl bg-[var(--accent)] px-4 text-base font-bold text-white disabled:opacity-50"
        >
          {isDineIn ? t("Marcar servido") : t("Confirmar recogida")}
        </button>
      ) : null}
    </article>
  );
}

function KitchenTicket({
  order,
  now,
  busy,
  busyMode,
  couriers,
  tracking,
  onAccept,
  onReady,
  onPickedUp,
  onExtend,
  onPrint,
  onPrintBluetooth,
  printerReady,
  onAssign,
}: {
  order: Order;
  now: number;
  busy: boolean;
  // «Modo ocupado» de la sucursal (Etapa 2): la pastilla de minutos
  // destacada al aceptar pasa de 15 a 30.
  busyMode?: boolean;
  couriers: CourierData[];
  // Foto del repartidor exprés (solo cocina); null sin viaje aún.
  tracking?: ExpressTrackingData | null;
  onAccept: (order: Order, minutes?: number) => void;
  onReady: (order: Order) => void;
  onPickedUp: (order: Order) => void;
  onExtend: (order: Order, minutes: number) => void;
  onPrint: (order: Order) => void;
  // Impresión en la térmica Bluetooth conectada (sección
  // «Impresoras»): el botón solo aparece con la impresora lista.
  onPrintBluetooth?: (order: Order) => void;
  printerReady?: boolean;
  onAssign: (order: Order, courierId: number) => void;
}) {
  const L = useLang();
  const { t, lang } = L;
  const isDelivery = order.fulfillment === "entrega";
  // «Comer en sala»: el pedido convertido de una reserva; se
  // sirve en la mesa y se paga en sala (ver KitchenCard).
  const isDineIn = order.fulfillment === "sala";
  // Repartidor elegido en el selector de la tarjeta; null = el que
  // ya trae el pedido (o el primer repartidor activo).
  const [assignCourierId, setAssignCourierId] = useState<number | null>(null);
  // Si el pedido cambia de repartidor desde otra pantalla, el
  // selector vuelve a seguir al pedido.
  useEffect(() => {
    setAssignCourierId(null);
  }, [order.courierId]);
  // Rediseño del tablero (2026-12-02, aprobado por el dueño): la
  // comanda completa vive SOLO en la vista de detalle del pedido —
  // en el tablero van las tarjetas resumen (KitchenCard) — así que
  // aquí todo se muestra siempre completo: ya no hay vista
  // comprimida ni botón «Ver detalles» dentro de la comanda.
  const showDetails = true;
  // Aceptar un pedido «lo antes posible»: el primer toque abre la
  // fila de pastillas con los minutos a prometer (10/15/20/25/30,
  // con 15 destacado como el valor de siempre) y tocar una pastilla
  // acepta con ese tiempo — un solo toque extra. En los pedidos
  // programados no hay pastillas: la promesa ya es la hora que el
  // cliente eligió y el botón acepta directo.
  const [acceptOpen, setAcceptOpen] = useState(false);
  // Confirmar la recogida es de UN toque (rediseño 2026-12-02,
  // por orden del dueño): se quitaron la verificación del número
  // escrito y la revisión de la bolsa porque quitaban tiempo en
  // cocina. El servidor sigue validando el número cuando un
  // cliente lo manda; esta vista ya no lo pide.
  // «Resolver problema» (Etapa 2): un solo botón por comanda que
  // despliega las herramientas de línea que ya existen — ofrecer
  // cambio y marcar agotado — y lleva la vista hasta ellas. No es
  // un flujo nuevo: es la puerta de las mismas herramientas.
  const [problemOpen, setProblemOpen] = useState(false);
  const linesRef = useRef<HTMLDivElement | null>(null);
  const toggleProblem = () => {
    const next = !problemOpen;
    setProblemOpen(next);
    if (next) {
      requestAnimationFrame(() => {
        linesRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    }
  };
  // ¿La franja de botones lleva algo? Sin acciones de etapa y sin
  // los botones de detalle no se pinta la franja vacía.
  const hasActions =
    showDetails || order.stage < 2 || (!isDelivery && order.stage === 2);
  const scheduledPickup = !isDelivery && order.pickupTime !== PICKUP_ASAP;
  const scheduledDelivery = isDelivery && order.pickupTime !== PICKUP_ASAP;
  const isScheduled = order.pickupTime !== PICKUP_ASAP;
  // La hora prometida y su cuenta regresiva: en los programados
  // es la hora del cliente (vale desde que el pedido entra); en
  // los «lo antes posible» nace al aceptar, con los minutos que
  // la cocina eligió, y crece con los +5/+10/+15. Se muestra
  // mientras el pedido no está listo; vencida, la pastilla se
  // pinta de rojo con los minutos de retraso.
  const promisedMs = order.promisedAt
    ? new Date(order.promisedAt).getTime()
    : null;
  const remainingMs = promisedMs != null ? promisedMs - now : null;
  const promiseOverdue = remainingMs != null && remainingMs <= 0;
  const waitingMinutes = minutesSince(order.createdAt, now);
  // Urgencia visual mientras el pedido no está listo: ámbar a los 10
  // minutos de espera y rojo a los 20, como en las tablets de pedidos.
  const urgency =
    order.stage >= 2
      ? "none"
      : waitingMinutes >= 20
        ? "red"
        : waitingMinutes >= 10
          ? "amber"
          : "none";
  // Resaltado temporal del pedido recién llegado: mientras lleva
  // menos de dos minutos en la columna «Nuevos», su tarjeta pulsa
  // con el anillo .kitchen-fresh de theme.css, además del timbre y
  // del aviso a pantalla completa de siempre. Es solo visual: no
  // cambia el orden, el sondeo ni las etapas.
  const isFresh =
    order.stage === 0 &&
    now - new Date(order.createdAt).getTime() < 120_000;
  const paymentLabel =
    order.paymentStatus === "pagado"
      ? t("Pagado en línea")
      : order.paymentStatus === "procesando"
        ? t("Pago en línea en proceso")
        : isDineIn
          ? t("Pagar en sala")
          : isDelivery
            ? t("Pago al recibir")
            : t("Paga al recoger");
  // Aviso por WhatsApp al cliente: el enlace se arma con el teléfono
  // que el cliente dejó al pedir y el mensaje según el momento del
  // pedido; al tocarlo se abre WhatsApp y el personal solo envía.
  const waNotice = kitchenWhatsAppNotice(order, L);
  const waCustomerUrl = whatsappLink(order.phone, waNotice.message);
  // Contacto con el repartidor cuando el pedido YA está listo y él
  // todavía no lo recoge (asignado o ya en el restaurante, pero sin
  // recoger): cocina puede llamarle o escribirle por WhatsApp para
  // saber cómo va, sin salir del tablero. Su teléfono sale de la
  // lista de repartidores que el tablero ya consulta (la misma que
  // usa el selector de asignación); el pedido por sí solo nunca lo
  // trae, porque el seguimiento del cliente no debe verlo.
  const assignedCourier =
    order.courierId != null
      ? (couriers.find((courier) => courier.id === order.courierId) ?? null)
      : null;
  const courierContactable =
    isDelivery &&
    order.stage >= 2 &&
    assignedCourier != null &&
    (order.courierStatus === COURIER_STATUS.ASSIGNED ||
      order.courierStatus === COURIER_STATUS.ARRIVED);
  const waCourierUrl =
    courierContactable && assignedCourier
      ? whatsappLink(
          assignedCourier.phone,
          t(
            "Hola {name}, te escribo de la cocina de Pozolería El Mariachi ({branch}): el pedido {code} ya está listo y te está esperando en la sucursal para entregarlo en {address}. ¿Ya vienes en camino?",
            {
              name:
                assignedCourier.name.trim().split(/\s+/)[0] ??
                assignedCourier.name,
              branch: order.branch,
              code: orderCodeLabel(order),
              address: order.deliveryAddress ?? "",
            },
          ),
        )
      : null;
  // Línea de estado del pedido (listo, recogido, entregado, en
  // camino… o la hora en que se aceptó): se ve siempre, también en
  // la tarjeta comprimida, porque dice de un vistazo cómo va.
  const statusLine =
    order.stage >= 2 ? (
      <p className="mt-2 text-sm font-semibold text-[var(--dim)]">
        {isDelivery
          ? isOrderDelivered(order)
            ? t("Entregado")
            : order.courierStatus === COURIER_STATUS.PICKED_UP
              ? t("En camino con el repartidor")
              : order.courierId != null
                ? t("Listo · repartidor asignado")
                : t("Listo · esperando repartidor")
          : isDineIn
            ? isOrderPickedUp(order)
              ? t("Servido")
              : t("Listo para servir")
            : isOrderPickedUp(order)
              ? t("Recogido")
              : t("Listo para recoger")}
        {!isDelivery && isOrderPickedUp(order)
          ? order.pickedUpAt
            ? " · " +
              elapsedLabel(order.pickedUpAt, now, L) +
              " (" +
              clockTime(order.pickedUpAt, lang) +
              ")"
            : ""
          : order.readyAt
            ? " · " +
              elapsedLabel(order.readyAt, now, L) +
              " (" +
              clockTime(order.readyAt, lang) +
              ")"
            : ""}
      </p>
    ) : order.acceptedAt ? (
      <p className="mt-2 text-xs font-medium text-[var(--dim)]">
        {t("Aceptado a las {time}", {
          time: clockTime(order.acceptedAt, lang),
        })}
      </p>
    ) : null;
  return (
    <article
      className={
        "rounded-2xl border-2 bg-[var(--surface)] " +
        (showDetails ? "p-4 " : "p-3 ") +
        (urgency === "red"
          ? "border-[#d92d20]"
          : urgency === "amber"
            ? "border-[#e8a33d]"
            : "border-[var(--border)]") +
        (isFresh ? " kitchen-fresh" : "")
      }
    >
      <div className="flex items-start justify-between gap-3">
        <p
          className={
            "font-extrabold leading-none tracking-tight " +
            (showDetails ? "text-4xl" : "text-2xl")
          }
        >
          {orderCodeLabel(order)}
        </p>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span
            className={
              "rounded-full px-3 py-1.5 text-sm font-bold " +
              (isDelivery
                ? "bg-[var(--accent)] text-white"
                : isDineIn
                  ? "bg-[#0a6b38] text-white"
                  : "bg-black text-white")
            }
          >
            {isDelivery
              ? t("Entrega a domicilio")
              : isDineIn
                ? t("Comer aquí")
                : t("Para recoger")}
          </span>
          {isDelivery && order.deliveryMode === "expres" ? (
            <span className="rounded-full bg-[#8a5a00] px-3 py-1.5 text-sm font-bold text-white">
              {t("Exprés")}
            </span>
          ) : null}
        </span>
      </div>
      <h3
        className={
          "mt-2 font-bold leading-tight " +
          (showDetails ? "text-xl" : "text-lg")
        }
      >
        {order.name}
      </h3>
      {isDineIn && order.dineIn ? (
        <p
          data-testid={"kitchen-ticket-dinein-" + order.id}
          className="mt-2 rounded-lg bg-[#e7f7ee] px-3 py-2 font-bold text-[#0a6b38]"
        >
          {t("Comer aquí · Mesa {table}", {
            table: order.dineIn.tableNo ?? "—",
          })}
          {" · "}
          {t("Reserva {code}", { code: order.dineIn.reservationCode })}
          {" · "}
          {t("{n} personas", { n: order.dineIn.partySize })}
        </p>
      ) : null}
      {showDetails ? (
        <>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-[var(--dim)]">
          {order.phone}
        </span>
        {/* Chip de espera: ancho mínimo fijo y números tabulares
            para que la tarjeta no se mueva cuando el tiempo avanza. */}
        <span className="inline-flex min-w-28 items-center justify-center rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold tabular-nums">
          {t("llegó {elapsed}", {
            elapsed: elapsedLabel(order.createdAt, now, L),
          })}
        </span>
      </div>
      {isDelivery ? (
        <>
        <p className="mt-2">
          <span
            className={
              "inline-block rounded-full px-3 py-1 text-sm font-bold " +
              (scheduledDelivery
                ? "bg-black text-white"
                : "bg-[var(--space-surface-alt)]")
            }
          >
            {scheduledDelivery
              ? t("Entrega a las {time}", { time: order.pickupTime ?? "" })
              : t("Lo antes posible")}
          </span>
        </p>
        <div className="mt-2 text-sm">
          <p>
            <span className="font-semibold">{t("Dirección")}:</span>{" "}
            {order.deliveryAddress ?? ""}
            {order.deliveryUnit ? (
              <span className="block">
                <span className="font-semibold">{t("Depto:")}</span>{" "}
                {order.deliveryUnit}
              </span>
            ) : null}
            {order.deliveryKm != null ? (
              <span className="block text-xs font-medium text-[var(--dim)]">
                {t("{km} km desde la sucursal · envío {fee}", {
                  km: order.deliveryKm.toFixed(1),
                  fee: money(order.deliveryFee),
                })}
              </span>
            ) : null}
          </p>
          <p className="mt-1.5 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2">
            <span className="font-semibold">
              {order.deliveryHandoff
                ? (HANDOFF_LABELS_I18N[lang][order.deliveryHandoff] ??
                  order.deliveryHandoff)
                : HANDOFF_LABELS_I18N[lang][HANDOFF_DOOR]}
            </span>
            {order.deliveryAccessCode ? (
              <span className="block">
                {t("Clave de acceso")}: <b>{order.deliveryAccessCode}</b>
              </span>
            ) : null}
            {order.deliveryNotes ? (
              <span className="block">
                {t("Notas")}: {order.deliveryNotes}
              </span>
            ) : null}
          </p>
        </div>
        </>
      ) : (
        <p className="mt-2">
          <span
            className={
              "inline-block rounded-full px-3 py-1 text-sm font-bold " +
              (scheduledPickup
                ? "bg-black text-white"
                : "bg-[var(--space-surface-alt)]")
            }
          >
            {scheduledPickup
              ? t("Recoger a las {time}", { time: order.pickupTime ?? "" })
              : t("Lo antes posible")}
          </span>
        </p>
      )}
      {promisedMs != null && order.stage < 2 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span
            data-testid={"kitchen-promise-" + order.id}
            className={
              "inline-flex items-center rounded-full px-3 py-1 text-sm font-bold " +
              (promiseOverdue
                ? "bg-[#fdecea] text-[#b02a12]"
                : "bg-[var(--space-surface-alt)]")
            }
          >
            {t("Listo hacia las {time}", {
              time: clockTime(order.promisedAt ?? "", lang),
            })}
          </span>
          <span
            data-testid={"kitchen-countdown-" + order.id}
            className={
              "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold tabular-nums " +
              (promiseOverdue
                ? "bg-[#b02a12] text-white"
                : "bg-black text-white")
            }
          >
            {remainingMs != null && remainingMs > 0
              ? t("Faltan {n} min", {
                  n: Math.ceil(remainingMs / 60000),
                })
              : t("Vencido hace {n} min", {
                  n: Math.ceil(Math.abs(remainingMs ?? 0) / 60000),
                })}
          </span>
          {order.stage === 1 ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-[var(--dim)]">
                {t("¿Necesitas más tiempo?")}
              </span>
              {[5, 10, 15].map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  disabled={busy}
                  aria-label={t("Agregar {n} minutos al pedido {code}", {
                    n: minutes,
                    code: orderCodeLabel(order),
                  })}
                  onClick={() => onExtend(order, minutes)}
                  className="min-h-10 rounded-full border-2 border-[var(--text)] px-3 text-sm font-bold disabled:opacity-40"
                >
                  {t("+{n} min", { n: minutes })}
                </button>
              ))}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="mt-3 space-y-3" ref={linesRef}>
        {order.lines.map((line, index) => {
          const { dish, rows, removals } = ticketRows(line);
          return (
            <section key={index} className="border-t border-dashed border-[var(--border)] pt-2">
              <h4 className="text-base font-bold">
                <span className="mr-2">{line.count} ×</span>
                {translateTicketPart(lang, "dish", dish)}
              </h4>
              {removals.length > 0 ? (
                <p
                  data-testid={"kitchen-sin-" + order.id + "-" + index}
                  className="mt-1 flex flex-wrap gap-1.5 pl-4"
                >
                  {removals.map((removal, removalIndex) => (
                    <span
                      key={removalIndex}
                      className="inline-block rounded-md bg-[#fdecea] px-2 py-0.5 text-sm font-extrabold uppercase tracking-wide text-[#b02a12] ring-2 ring-[#d92d20]"
                    >
                      {translateTicketPart(lang, "value", removal.value)}
                    </span>
                  ))}
                </p>
              ) : null}
              <dl className="mt-1 space-y-0.5 pl-4 text-sm">
                {rows.map((row) => (
                  <div key={row.field} className="flex gap-2">
                    <dt className="shrink-0 font-semibold text-[var(--dim)]">
                      {translateTicketPart(lang, "field", row.field)}:
                    </dt>
                    <dd>
                      <TicketValue value={row.value} lang={lang} />
                    </dd>
                  </div>
                ))}
              </dl>
              {/* Cambio de artículo de esta línea: ofrecer el cambio
                  si una opción se acabó, y el estado/resolución del
                  cambio cuando ya se ofreció. Las herramientas se
                  despliegan con «Resolver problema». */}
              <KitchenLineSwap
                order={order}
                lineIndex={index}
                now={now}
                toolsOpen={problemOpen}
              />
            </section>
          );
        })}
      </div>
      <div className="mt-3 border-t border-[var(--border)] pt-3 text-sm">
        <div className="flex items-start justify-between gap-2">
          <span>
            {t("Total")} <b className="text-base">{money(order.total)}</b>
          </span>
          <span className="text-right font-semibold">{paymentLabel}</span>
        </div>
        <p className="mt-1 text-xs font-medium text-[var(--dim)]">
          {t("Subtotal {amount}", { amount: money(order.subtotal) })}
          {order.discount > 0
            ? order.discountSource === "welcome"
              ? t(" · Descuento de bienvenida −{amount}", {
                  amount: money(order.discount),
                })
              : t(" · Descuento {code}−{amount}", {
                  code: order.couponCode ? order.couponCode + " " : "",
                  amount: money(order.discount),
                })
            : ""}
          {order.deliveryFee > 0
            ? t(" · Envío {amount}", { amount: money(order.deliveryFee) })
            : ""}
          {t(" · TPS {tps} · TVQ {tvq}", {
            tps: money(order.tps),
            tvq: money(order.tvq),
          })}
          {order.tip > 0
            ? t(" · Propina {amount}", { amount: money(order.tip) })
            : ""}
        </p>
        {order.itemRemovals > 0 && order.paymentStatus !== "pagado" ? (
          <p className="mt-1 text-sm font-bold text-[#b02a12]">
            {t("Artículo no disponible: se descuentan {amount} · A cobrar: {due}", {
              amount: money(order.itemRemovals),
              due: money(order.amountDue),
            })}
          </p>
        ) : null}
      </div>
      {isDelivery ? (
        <p
          className={
            "mt-3 inline-block rounded-full px-3 py-1.5 text-sm font-bold " +
            (isOrderDelivered(order)
              ? "bg-[#e8f7ee] text-[#0d6e35]"
              : order.courierId != null
                ? "bg-black text-white"
                : "bg-[var(--space-surface-alt)] text-[var(--dim)]")
          }
        >
          {isOrderDelivered(order)
            ? order.courierName
              ? t("Entregado por {name}", { name: order.courierName })
              : t("Entregado")
            : order.deliveryMode === "expres"
              ? t("Entrega exprés (repartidor externo)")
              : order.courierStatus === COURIER_STATUS.PICKED_UP
              ? t("Repartidor: {name} · En camino", {
                  name: order.courierName ?? "",
                })
              : order.courierStatus === COURIER_STATUS.ARRIVED
                ? t("Repartidor: {name} · Ya está en el restaurante", {
                    name: order.courierName ?? "",
                  })
                : order.courierStatus === COURIER_STATUS.ASSIGNED
                  ? t("Repartidor: {name} · Asignado", {
                      name: order.courierName ?? "",
                    })
                  : t("Sin repartidor asignado")}
        </p>
      ) : null}
      {isDelivery && order.deliveryPhotoUrl ? (
        <figure className="mt-3">
          <img
            src={order.deliveryPhotoUrl}
            alt={t("Foto de confirmación de la entrega del pedido {code}", {
              code: orderCodeLabel(order),
            })}
            className="max-h-44 w-full rounded-xl border border-[var(--border)] object-cover"
          />
          <figcaption className="mt-1 text-xs font-medium text-[var(--dim)]">
            {t("Foto de confirmación de la entrega")}
            {order.deliveryPhotoAt
              ? " · " + clockTime(order.deliveryPhotoAt, lang)
              : ""}
          </figcaption>
        </figure>
      ) : null}
      {isDelivery && order.deliveryMode === "expres" ? (
        <ExpressCourierBlock
          order={order}
          tracking={tracking ?? null}
          now={now}
          variant="ticket"
        />
      ) : null}
      {isDelivery &&
      order.deliveryMode === "expres" &&
      order.paymentStatus === "pagado" &&
      !order.expressDeliveryCreated &&
      !order.cancelledAt &&
      !isOrderDelivered(order) &&
      Date.now() - new Date(order.createdAt).getTime() <
        6 * 60 * 60 * 1000 ? (
        <p
          role="alert"
          className="mt-2 rounded-lg bg-[#fdf3e3] px-3 py-2 text-sm font-semibold text-[#8a5a00]"
        >
          {t("⚠ Entrega exprés sin repartidor: la app está reintentando")}
        </p>
      ) : null}
      {isDelivery &&
      order.deliveryMode !== "expres" &&
      !isOrderDelivered(order) &&
      order.courierStatus !== COURIER_STATUS.PICKED_UP &&
      order.courierStatus !== COURIER_STATUS.DELIVERED ? (
        order.paymentStatus !== "pagado" ? (
          <p className="mt-2 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm font-medium text-[var(--dim)]">
            {t("El repartidor se asigna desde aquí en cuanto el pago con tarjeta quede confirmado: la entrega a domicilio solo sale pagada.")}
          </p>
        ) : couriers.length === 0 ? (
          <p className="mt-2 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm font-medium text-[var(--dim)]">
            {t("Para asignar un repartidor desde cocina, primero agrégalo en Portal → Repartidores.")}
          </p>
        ) : couriers.every((courier) => !courier.active) ? (
          <p className="mt-2 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm font-medium text-[var(--dim)]">
            {t("Todos los repartidores están desactivados: activa uno en Portal → Repartidores para poder asignar la entrega.")}
          </p>
        ) : (
          <div className="mt-3">
            <label
              htmlFor={"kitchen-courier-" + order.id}
              className="text-sm font-bold"
            >
              {order.courierId != null
                ? t("Cambiar repartidor")
                : t("Asignar repartidor")}
            </label>
            <div className="mt-1.5 flex gap-2">
              <select
                id={"kitchen-courier-" + order.id}
                aria-label={t("Repartidor para el pedido {code}", { code: orderCodeLabel(order) })}
                {...FIELDS.assignDelivery.courierId}
                value={String(
                  assignCourierId ??
                    order.courierId ??
                    couriers.find((courier) => courier.active)?.id ??
                    "",
                )}
                onChange={(event) =>
                  setAssignCourierId(Number(event.target.value))
                }
                className="min-h-12 min-w-0 flex-1 cursor-pointer rounded-xl bg-[var(--space-surface-alt)] px-3 py-2 font-semibold outline-none focus:ring-2 focus:ring-black"
              >
                {couriers.map((courier) => (
                  <option
                    key={courier.id}
                    value={courier.id}
                    disabled={!courier.active}
                  >
                    {courier.name}
                    {courier.active ? "" : t(" (desactivado)")}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={
                  busy ||
                  (assignCourierId ??
                    order.courierId ??
                    couriers.find((courier) => courier.active)?.id) ===
                    order.courierId
                }
                onClick={() => {
                  const courierId =
                    assignCourierId ??
                    order.courierId ??
                    couriers.find((courier) => courier.active)?.id;
                  if (courierId != null) onAssign(order, courierId);
                }}
                className="min-h-12 shrink-0 rounded-xl bg-black px-4 font-bold text-white disabled:opacity-40"
              >
                {order.courierId != null ? t("Cambiar") : t("Asignar")}
              </button>
            </div>
            <p className="mt-1.5 text-xs font-medium text-[var(--dim)]">
              {order.courierId != null
                ? t("La entrega pasa al repartidor elegido y su avance anterior se reinicia.")
                : t("El repartidor elegido la ve en su pestaña «Repartidor» y la lleva paso a paso hasta entregarla.")}
            </p>
          </div>
        )
      ) : null}
      {statusLine}
        </>
      ) : null}
      {hasActions ? (
      <div className="mt-3 space-y-2">
        {order.stage === 0 ? (
          acceptOpen && !isScheduled ? (
            <div
              data-testid={"kitchen-accept-times-" + order.id}
              className="rounded-xl border-2 border-[var(--accent)] p-3"
            >
              <p className="text-sm font-bold">
                {t("¿En cuánto tiempo estará listo?")}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {[10, 15, 20, 25, 30].map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    disabled={busy}
                    onClick={() => onAccept(order, minutes)}
                    className={
                      "min-h-12 flex-1 rounded-xl px-3 text-base font-bold disabled:opacity-50 " +
                      (minutes === (busyMode ? 30 : 15)
                        ? "bg-[var(--accent)] text-white"
                        : "bg-[var(--space-surface-alt)]")
                    }
                  >
                    {t("{n} min", { n: minutes })}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setAcceptOpen(false)}
                  aria-label={t("Cancelar")}
                  className="flex min-h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--space-surface-alt)] font-bold"
                >
                  ✕
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (isScheduled) {
                  onAccept(order);
                } else {
                  setAcceptOpen(true);
                }
              }}
              className="min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
            >
              {t("Aceptar y preparar")}
            </button>
          )
        ) : null}
        {order.stage === 1 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onReady(order)}
            className="min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
          >
            {t("Marcar listo")}
          </button>
        ) : null}
        {!isDelivery && order.stage === 2 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onPickedUp(order)}
            className="min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
          >
            {isDineIn ? t("Marcar servido") : t("Confirmar recogida")}
          </button>
        ) : null}
        {showDetails ? (
          <>
        <button
          type="button"
          disabled={busy}
          onClick={() => onPrint(order)}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[var(--text)] px-4 font-bold disabled:opacity-50"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9V3h12v6" />
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
            <path d="M6 14h12v7H6z" />
          </svg>
          {t("Imprimir comanda")}
          {order.printedAt ? (
            <span className="text-sm font-semibold text-[var(--dim)]">
              {t("· impresa {time}", {
                time: clockTime(order.printedAt, lang),
              })}
            </span>
          ) : null}
        </button>
        {printerReady && onPrintBluetooth ? (
          <button
            type="button"
            data-testid={"kitchen-print-bt-" + order.id}
            onClick={() => onPrintBluetooth(order)}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#a31621] px-4 font-bold text-white"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9V3h12v6" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <path d="M6 14h12v7H6z" />
            </svg>
            {t("Imprimir en la impresora")}
          </button>
        ) : null}
        {/* «Resolver problema» (Etapa 2): la puerta única a las
            herramientas de línea de esta comanda — ofrecer un
            cambio cuando algo se acabó y marcar el platillo
            agotado. Despliega lo que ya vive junto a cada línea;
            no duplica ningún flujo. */}
        <button
          type="button"
          data-testid={"kitchen-resolver-" + order.id}
          aria-expanded={problemOpen}
          onClick={toggleProblem}
          className={
            "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 px-4 font-bold " +
            (problemOpen
              ? "border-[#b02a12] bg-[#fdecea] text-[#b02a12]"
              : "border-[#b02a12] text-[#b02a12]")
          }
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 9v4M12 17h.01" />
            <path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          </svg>
          {t("Resolver problema")}
        </button>
        {waCustomerUrl ? (
          <a
            href={waCustomerUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={t(
              "Avisar por WhatsApp a {name} (pedido {code}): {hint}. Se abre WhatsApp con el mensaje ya escrito.",
              {
                name: order.name,
                code: orderCodeLabel(order),
                hint: waNotice.hint.toLowerCase(),
              },
            )}
            className="pressable flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#25d366] px-4 font-bold text-[#06351d]"
          >
            <WhatsAppGlyph className="h-5 w-5 shrink-0" />
            <span>
              {t("Avisar por WhatsApp")}
              <span className="block text-xs font-semibold">
                {waNotice.hint}
              </span>
            </span>
          </a>
        ) : null}
        {courierContactable && assignedCourier ? (
          <div className="rounded-xl border-2 border-[#e8a33d] bg-[#fdf3e3] p-3">
            <p className="font-bold">{t("¿El repartidor no llega?")}</p>
            <p className="mt-0.5 text-sm font-medium">
              {t("El pedido ya está listo: llámalo o escríbele por WhatsApp para saber cómo va.")}
            </p>
            <div className="mt-2 space-y-2">
              <a
                href={"tel:" + assignedCourier.phone.replace(/[^0-9+]/g, "")}
                aria-label={t(
                  "Llamar al repartidor {name} al {phone} por el pedido {code}",
                  {
                    name: assignedCourier.name,
                    phone: assignedCourier.phone,
                    code: orderCodeLabel(order),
                  },
                )}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-black px-4 font-bold text-white"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                <span>
                  {t("Llamar a {name}", { name: assignedCourier.name })}
                  <span className="block text-xs font-semibold opacity-80">
                    {assignedCourier.phone}
                  </span>
                </span>
              </a>
              {waCourierUrl ? (
                <a
                  href={waCourierUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={t(
                    "Escribir por WhatsApp al repartidor {name} por el pedido {code}: se abre WhatsApp con el mensaje ya escrito.",
                    { name: assignedCourier.name, code: orderCodeLabel(order) },
                  )}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#128c4a] bg-white px-4 font-bold text-[#0d6e35]"
                >
                  <WhatsAppGlyph className="h-5 w-5 shrink-0" />
                  {t("WhatsApp al repartidor")}
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
          </>
        ) : null}
      </div>
      ) : null}
    </article>
  );
}

// La comanda en papel: solo el ticket, en blanco y negro y con letra
// grande, con el nombre del cliente destacado para identificarla. Se
// muestra en una ventana propia; el botón «Imprimir» usa la impresión
// del dispositivo y las reglas @media print de theme.css dejan en la
// hoja únicamente este ticket.
function PrintTicketModal({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const isDelivery = order.fulfillment === "entrega";
  const isDineIn = order.fulfillment === "sala";
  const scheduled = order.pickupTime !== PICKUP_ASAP;
  useLockPageScroll(true);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="comanda-title"
    >
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div
          id="comanda-print"
          className="rounded-lg bg-white p-5 font-mono text-black ring-1 ring-black/10"
        >
          <p className="text-center text-sm font-bold uppercase tracking-widest">
            El Mariachi
          </p>
          <h2 id="comanda-title" className="mt-1 text-center text-lg font-bold">
            {t("Comanda de cocina")}
          </h2>
          <p className="mt-3 text-center text-5xl font-extrabold">
            {orderCodeLabel(order)}
          </p>
          <p className="mt-1 text-center text-sm">
            {new Date(order.createdAt).toLocaleString(localeFor(lang), {
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
            {" · "}
            {order.branch}
          </p>
          <div className="mt-4 border-t-2 border-dashed border-black pt-3">
            <p className="text-sm uppercase">{t("Cliente")}</p>
            <p className="text-2xl font-extrabold leading-tight">
              {order.name}
            </p>
            <p className="text-base">{order.phone}</p>
            <p className="mt-2 text-base font-bold">
              {isDelivery
                ? t("ENTREGA A DOMICILIO")
                : isDineIn
                  ? t("COMER AQUÍ")
                  : t("PARA RECOGER")}
              {scheduled
                ? t(" · a las {time}", { time: order.pickupTime ?? "" })
                : t(" · lo antes posible")}
            </p>
            {isDineIn && order.dineIn ? (
              <p className="mt-1 text-base font-bold">
                {t("Mesa {table}", {
                  table: order.dineIn.tableNo ?? "—",
                })}
                {" · "}
                {t("Reserva {code}", {
                  code: order.dineIn.reservationCode,
                })}
                {" · "}
                {t("{n} personas", { n: order.dineIn.partySize })}
                {" · "}
                {t("Pagar en sala")}
              </p>
            ) : null}
            {isDelivery ? (
              <div className="mt-1 text-base">
                <p>{order.deliveryAddress ?? ""}</p>
                {order.deliveryUnit ? (
                  <p>
                    {t("Depto:")} {order.deliveryUnit}
                  </p>
                ) : null}
                <p>
                  {order.deliveryHandoff
                    ? (HANDOFF_LABELS_I18N[lang][order.deliveryHandoff] ??
                      order.deliveryHandoff)
                    : HANDOFF_LABELS_I18N[lang][HANDOFF_DOOR]}
                </p>
                {order.deliveryAccessCode ? (
                  <p>
                    {t("Clave de acceso")}: {order.deliveryAccessCode}
                  </p>
                ) : null}
                {order.deliveryNotes ? (
                  <p>
                    {t("Notas")}: {order.deliveryNotes}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="mt-4 space-y-3 border-t-2 border-dashed border-black pt-3">
            {order.lines.map((line, index) => {
              const { dish, rows, removals } = ticketRows(line);
              return (
                <div key={index}>
                  <p className="text-lg font-bold">
                    {line.count} × {translateTicketPart(lang, "dish", dish)}
                  </p>
                  {removals.map((removal, removalIndex) => (
                    <p key={"sin-" + removalIndex} className="pl-4 text-base">
                      {translateTicketPart(lang, "field", removal.field)}:{" "}
                      <b className="font-extrabold uppercase underline decoration-2">
                        {translateTicketPart(lang, "value", removal.value)}
                      </b>
                    </p>
                  ))}
                  {rows.map((row) => (
                    <p key={row.field} className="pl-4 text-base">
                      {translateTicketPart(lang, "field", row.field)}:{" "}
                      <TicketValue value={row.value} lang={lang} print />
                    </p>
                  ))}
                  <p className="pl-4 text-base">
                    {t("{count} × {price} c/u = {total}", {
                      count: line.count,
                      price: money(line.cents),
                      total: money(line.cents * line.count),
                    })}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="mt-4 border-t-2 border-dashed border-black pt-3">
            <ReceiptBreakdown
              print
              subtotal={order.subtotal}
              discount={order.discount}
              couponCode={order.couponCode}
              discountSource={order.discountSource}
              deliveryFee={order.deliveryFee}
              deliveryKm={order.deliveryKm}
              showDelivery={order.deliveryFee > 0}
              tps={order.tps}
              tvq={order.tvq}
              tip={order.tip}
              total={order.total}
              itemRemovals={order.itemRemovals}
              creditUsed={order.creditUsed}
              creditEarned={order.creditEarned}
            />
            <p className="mt-2 text-base">
              {order.paymentStatus === "pagado"
                ? order.creditUsed > 0 && order.total === 0
                  ? t("Pagado con Crédito Mariachi")
                  : t("Pagado en línea")
                : order.paymentStatus === "procesando"
                  ? t("Pago en línea en proceso")
                  : isDelivery
                    ? t("Pagar al recibir")
                    : t("Pagar al recoger")}
            </p>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-12 flex-1 rounded-xl bg-black px-4 font-bold text-white"
          >
            {t("Imprimir")}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 flex-1 rounded-xl border-2 border-[var(--border)] px-4 font-bold"
          >
            {t("Cerrar")}
          </button>
        </div>
        <p className="mt-2 text-center text-xs text-[var(--dim)]">
          {t("Si la impresora no abre desde la app, abre esta página en el navegador de la tablet y vuelve a tocar «Imprimir».")}
        </p>
      </div>
    </div>
  );
}

// Cuántas horas hacia atrás se muestran los pedidos ya listos: el
// tablero es del turno actual, no el historial completo.
const KITCHEN_READY_WINDOW_MS = 12 * 60 * 60 * 1000;

// ---- Carga fluida de las vistas del personal ----
//
// Las consultas del candado (StaffGate) y de las tres vistas del
// personal (Cocina, Portal y Repartidor) conservan su caché media
// hora y se consideran frescas por 45 segundos: al volver a una
// pestaña, la vista se pinta AL INSTANTE con lo ya cargado y se
// actualiza por detrás, sin pantalla de carga. Y en la primera
// carga de verdad (sin nada en caché) ya no sale el texto pelón
// «Cargando…»: sale un esqueleto suave con la forma de la vista,
// sobre superficies claras de la marca. Solo cambia la
// presentación de la carga: ningún permiso, dato ni flujo cambia.

function StaffGate({
  area,
  title,
  children,
}: {
  area: StaffArea;
  title: string;
  children: ReactNode;
}) {
  const { t, terr } = useLang();
  const [token, setToken] = useState<string | null>(() =>
    loadStaffToken(area),
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const accessQuery = useQuery({
    queryKey: ["staff-access"],
    queryFn: () => api.getStaffAccess({}),
    ...STAFF_CACHE,
  });
  const sessionQuery = useQuery({
    queryKey: ["staff-session", area, token],
    queryFn: () => api.getStaffSession({ token: token ?? "" }),
    enabled: token != null,
    ...STAFF_CACHE,
  });
  const required = accessQuery.data
    ? area === "cocina"
      ? accessQuery.data.cocinaRequired
      : area === "repartidor"
        ? accessQuery.data.repartidorRequired
        : accessQuery.data.portalRequired
    : false;
  const session = sessionQuery.data?.session ?? null;
  const roleOk =
    session != null && (session.role === "admin" || session.role === area);

  const login = useMutation({
    mutationFn: () => api.staffLogin({ username, password }),
    onSuccess: (data) => {
      saveStaffToken(area, data.token);
      setToken(data.token);
      setPassword("");
      setError("");
    },
    onError: (err) => {
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("Usuario o contraseña incorrectos."),
      );
    },
  });
  const logout = useMutation({
    mutationFn: () => api.staffLogout({ token: token ?? "" }),
    onSettled: () => {
      saveStaffToken(area, null);
      setToken(null);
    },
  });

  if (accessQuery.isPending || (required && token && sessionQuery.isPending)) {
    // Mientras el candado resuelve (primera vez, sin caché), la
    // vista muestra su esqueleto con el título ya pintado: nunca el
    // texto pelón «Cargando…» ni un destello del formulario de
    // acceso para quien trae una sesión válida guardada. El
    // candado no cambia: ningún dato se pinta antes de validar.
    return <StaffViewSkeleton area={area} title={title} />;
  }
  if (!required) return <>{children}</>;
  if (!session || !roleOk) {
    return (
      <main className="mx-auto mt-8 w-full max-w-sm px-1">
        <h2 className="text-2xl font-bold">{title}</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {t("Acceso del personal")}
        </p>
        <p className="mt-3 text-sm">
          {t("Esta área pide usuario y contraseña.")}
        </p>
        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
          >
            {error}
          </p>
        ) : null}
        {session && !roleOk ? (
          <div className="mt-4">
            <p className="rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]">
              {t("Esta cuenta no tiene acceso a esta área.")}
            </p>
            <button
              type="button"
              onClick={() => logout.mutate()}
              className="mt-3 min-h-12 w-full rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
            >
              {t("Cerrar sesión")}
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div>
              <label htmlFor={"staff-user-" + area} className="text-sm font-semibold">
                {t("Usuario")}
              </label>
              <input
                id={"staff-user-" + area}
                {...FIELDS.staffLogin.username}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
              />
            </div>
            <div>
              <label htmlFor={"staff-pass-" + area} className="text-sm font-semibold">
                {t("Contraseña")}
              </label>
              <input
                id={"staff-pass-" + area}
                {...FIELDS.staffLogin.password}
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
              />
            </div>
            <button
              type="button"
              disabled={login.isPending || !username || !password}
              onClick={() => login.mutate()}
              className="min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
            >
              {login.isPending ? t("Enviando…") : t("Entrar")}
            </button>
          </div>
        )}
      </main>
    );
  }
  const roleLabel =
    session.role === "admin"
      ? t("Administrador (tú)")
      : session.role === "cocina"
        ? t("Cocina (tablet)")
        : t("Repartidores");
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm">
        <span className="font-semibold">
          {t("Sesión: {username} ({role})", {
            username: session.username,
            role: roleLabel,
          })}
        </span>
        <button
          type="button"
          onClick={() => logout.mutate()}
          className="min-h-9 rounded-full bg-white px-3 font-semibold"
        >
          {t("Cerrar sesión")}
        </button>
      </div>
      {children}
    </>
  );
}


// ---------- Avisos push con pantalla bloqueada (Web Push) ----------
//
// El timbre de estas vistas suena con la app abierta; con la
// pantalla bloqueada el navegador congela la página y ningún
// sonido de la página puede salir. El aviso push sí suena: lo
// muestra el sistema aunque la app esté cerrada. Este control
// aparece solo en Cocina y Repartidor (nunca en la tienda del
// cliente): un toque pide el permiso del navegador, suscribe el
// aparato en el servidor y desde ahí el servidor le manda los
// avisos de su área. En iPhone, iOS solo deja recibir avisos si
// la app está agregada a la pantalla de inicio (iOS 16.4+): sin
// instalar, el control muestra ese paso en vez de un botón muerto.

function pushBase64ToBytes(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = window.atob(base64.replace(/-/g, "+").replace(/_/g, "/") + padding);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function isIosDevice(): boolean {
  const ua = navigator.userAgent;
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isStandaloneApp(): boolean {
  try {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

type StaffPushState =
  | "checking"
  | "hidden"
  | "ios-install"
  | "off-server"
  | "prompt"
  | "subscribed"
  | "denied"
  | "working";

function StaffPushControl({
  area,
  branch,
  driverId,
}: {
  area: "cocina" | "repartidor";
  branch?: Branch;
  driverId?: number | null;
}) {
  const { t } = useLang();
  const [state, setState] = useState<StaffPushState>("checking");
  const [error, setError] = useState("");
  const supported =
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;

  const syncToServer = async (sub: PushSubscription): Promise<void> => {
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      throw new Error("Suscripción incompleta.");
    }
    await api.subscribePush({
      staffToken: loadStaffToken(area) ?? undefined,
      role: area,
      branch: area === "cocina" ? branch : undefined,
      driverId:
        area === "repartidor" ? (driverId ?? undefined) : undefined,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      userAgent: navigator.userAgent.slice(0, 300),
    });
  };

  // Al abrir la vista: si el aparato ya dio permiso y tiene
  // suscripción, se re-guarda en el servidor (la fila se mantiene
  // al día con la sucursal y el repartidor elegidos, y revive si
  // el navegador renovó el endpoint). Sin permiso no se pide nada:
  // el navegador solo lo deja pedir tras un toque del usuario.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!supported) {
        if (!cancelled) {
          setState(
            isIosDevice() && !isStandaloneApp() ? "ios-install" : "hidden",
          );
        }
        return;
      }
      if (Notification.permission === "denied") {
        if (!cancelled) setState("denied");
        return;
      }
      try {
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        if (Notification.permission === "granted" && existing) {
          try {
            await syncToServer(existing);
          } catch {
            // El servidor no respondió: el estado local manda.
          }
          if (!cancelled) setState("subscribed");
          return;
        }
      } catch {
        // Sin registro de service worker utilizable: se ofrece
        // activar, que lo vuelve a intentar con el toque.
      }
      if (!cancelled) setState("prompt");
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branch, driverId]);

  const enable = async () => {
    setError("");
    setState("working");
    try {
      const { publicKey } = await api.getPushPublicKey({});
      if (!publicKey) {
        setState("off-server");
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "prompt");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: pushBase64ToBytes(publicKey),
        });
      }
      await syncToServer(subscription);
      setState("subscribed");
    } catch {
      setError(
        t("No se pudieron activar los avisos. Revisa la conexión e inténtalo de nuevo."),
      );
      setState("prompt");
    }
  };

  const disable = async () => {
    setState("working");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        try {
          await api.unsubscribePush({
            staffToken: loadStaffToken(area) ?? undefined,
            endpoint: subscription.endpoint,
          });
        } catch {
          // Aunque el servidor no responda, la baja local manda.
        }
        await subscription.unsubscribe();
      }
    } catch {
      // La baja es mejor esfuerzo: el estado vuelve a «activar».
    }
    setState("prompt");
  };

  if (state === "checking" || state === "hidden") return null;
  if (state === "ios-install") {
    return (
      <p className="mt-3 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]">
        {t("Para que este aparato suene con la pantalla bloqueada, agrega la app a la pantalla de inicio (Compartir y luego «Agregar a inicio») y ábrela desde ahí: iOS solo manda los avisos a la app instalada.")}
      </p>
    );
  }
  if (state === "off-server") {
    return (
      <p className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm font-semibold">
        {t("Los avisos con pantalla bloqueada aún no están encendidos en el servidor.")}
      </p>
    );
  }
  if (state === "denied") {
    return (
      <p className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]">
        {t("Este navegador bloqueó los avisos. Actívalos en los ajustes del sitio para que el aparato suene con la pantalla bloqueada.")}
      </p>
    );
  }
  if (state === "subscribed") {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-[#06c167]"
            aria-hidden="true"
          />
          {t("Avisos con pantalla bloqueada: activados")}
        </span>
        <button
          type="button"
          onClick={() => void disable()}
          className="min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
        >
          {t("Desactivar")}
        </button>
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3">
      <p className="text-sm font-bold">{t("Avisos con pantalla bloqueada")}</p>
      <p className="mt-1 text-sm">
        {area === "cocina"
          ? t("Activa los avisos para que esta tablet suene cuando entre un pedido nuevo, aunque la pantalla esté bloqueada o la app cerrada.")
          : t("Activa los avisos para que tu teléfono suene cuando una entrega esté lista o te la asignen, aunque la pantalla esté bloqueada o la app cerrada.")}
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-[#b02a12]">
          {error}
        </p>
      ) : null}
      <button
        type="button"
        disabled={state === "working"}
        onClick={() => void enable()}
        className="mt-3 min-h-11 w-full rounded-full bg-black px-4 font-bold text-white disabled:opacity-50"
      >
        {state === "working" ? t("Un momento…") : t("Activar avisos")}
      </button>
    </div>
  );
}

// ---------- Cocina: disponibilidad del menú y cambios ----------
//
// La pestaña «Disponibilidad del menú»: la cocina busca un platillo,
// una bebida o una opción (guarnición, carne…) y la marca agotada
// SOLO en su sucursal, «por hoy» (se reactiva sola mañana) o «hasta
// reactivarlo», o la reactiva en un toque. Edita los mismos datos
// que el Portal; el menú del cliente se actualiza al momento.

type SoldOutMark = {
  mode: "today" | "hour" | "close" | "until";
  expiresAt: number | null;
};

function soldOutChipText(
  t: (spanish: string, vars?: Record<string, string | number>) => string,
  off: SoldOutMark,
  lang: "es" | "fr" | "en",
): string {
  if (off.mode === "today") return t("Agotado por hoy");
  if (off.mode === "close") return t("Agotado hasta el cierre");
  if (off.mode === "hour") {
    return off.expiresAt != null
      ? t("Agotado hasta las {hora}", {
          hora: clockTime(new Date(off.expiresAt).toISOString(), lang),
        })
      : t("Agotado por hoy");
  }
  return t("Agotado hasta reactivarlo");
}

function KitchenAvailability({
  branch: homeBranch,
  lockedBranch,
  onNotice,
}: {
  branch: Branch;
  // Sucursal fija de la cuenta (Etapa 2): sin selector, la
  // disponibilidad queda atada a la sucursal de la cuenta.
  lockedBranch?: boolean;
  onNotice: (message: string) => void;
}) {
  const { t, tx, terr, lang } = useLang();
  const staffToken = loadStaffToken("cocina") ?? undefined;
  const queryClient = useQueryClient();
  // La sucursal que se está editando: por defecto la del tablero (la
  // de la cuenta de cocina), y se recuerda la última usada aquí.
  const [branch, setBranch] = useState<Branch>(() => {
    try {
      const saved = localStorage.getItem(
        "mariachi.kitchenAvailabilityBranch",
      );
      if (saved && (BRANCHES as readonly string[]).includes(saved)) {
        return saved as Branch;
      }
    } catch {
      // Sin almacenamiento: la sucursal del tablero.
    }
    return homeBranch;
  });
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  // Tarjetas con foto (2026-12-07): la tarjeta cuyo desplegable
  // discreto «Más opciones» (los demás modos de agotado) está
  // abierto; una sola a la vez en toda la pestaña.
  const [moreKey, setMoreKey] = useState<string | null>(null);
  // «Agotado hasta una hora»: la fila que está eligiendo la hora y
  // la hora escrita (una sola a la vez en toda la pestaña).
  const [hourPickKey, setHourPickKey] = useState<string | null>(null);
  const [hourValue, setHourValue] = useState("");
  // Agotado de INGREDIENTE COMPARTIDO (Etapa 6): antes de aplicar
  // un apagado que se propaga a todos los platillos vinculados, la
  // fila pide confirmación con el alcance («se agotará en N
  // platillos») y los platillos que quedarían sin poder pedirse.
  const [sharedConfirm, setSharedConfirm] = useState<{
    rowKey: string;
    mode: "today" | "hour" | "close" | "until";
    untilTime?: string;
    optionLabel: string;
    count: number;
    wouldDisable: string[];
  } | null>(null);
  // Con sucursal fija, la sucursal de la cuenta manda siempre: el
  // estado local se sincroniza y el selector no se pinta.
  useEffect(() => {
    if (lockedBranch) setBranch(homeBranch);
  }, [lockedBranch, homeBranch]);

  const availability = useQuery({
    queryKey: ["cocina-disponibilidad", branch],
    queryFn: () => api.getKitchenAvailability({ staffToken, branch }),
    refetchInterval: 15000,
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const items = useMemo(
    () => availability.data?.items ?? [],
    [availability.data],
  );

  const setSoldOut = useMutation({
    mutationFn: (input: {
      target: "item" | "option";
      itemKey: string;
      group?: string;
      option?: string;
      mode: "today" | "hour" | "close" | "until" | "on";
      untilTime?: string;
      label: string;
    }) =>
      api.setKitchenSoldOut({
        staffToken,
        branch,
        target: input.target,
        itemKey: input.itemKey,
        group: input.group,
        option: input.option,
        mode: input.mode,
        untilTime: input.untilTime,
      }),
    onSuccess: (data, input) => {
      setError("");
      setHourPickKey(null);
      setSharedConfirm(null);
      // Apagado/reactivación de INGREDIENTE COMPARTIDO (Etapa 6):
      // el aviso nombra el alcance real que devolvió el servidor.
      if (input.target === "option" && data.shared) {
        const n = data.affectedItems ?? 1;
        onNotice(
          input.mode === "on"
            ? n > 1
              ? t("{name} está disponible otra vez en los {n} platillos que lo comparten en esta sucursal.", {
                  name: input.label,
                  n,
                })
              : t("{name} está disponible otra vez en esta sucursal.", {
                  name: input.label,
                })
            : n > 1
              ? t("{name}: agotado como ingrediente compartido en {n} platillos de esta sucursal.", {
                  name: input.label,
                  n,
                })
              : t("{name}: agotado como ingrediente compartido en esta sucursal.", {
                  name: input.label,
                }),
        );
        return;
      }
      onNotice(
        input.mode === "on"
          ? t("{name} está disponible otra vez en esta sucursal.", {
              name: input.label,
            })
          : input.mode === "today"
            ? t("{name}: agotado por hoy en esta sucursal.", {
                name: input.label,
              })
            : input.mode === "close"
              ? t("{name}: agotado hasta el cierre en esta sucursal.", {
                  name: input.label,
                })
              : input.mode === "hour"
                ? t("{name}: agotado hasta las {hora} en esta sucursal.", {
                    name: input.label,
                    hora: input.untilTime ?? "",
                  })
                : t("{name}: agotado en esta sucursal hasta reactivarlo.", {
                    name: input.label,
                  }),
      );
      void queryClient.invalidateQueries({
        queryKey: ["cocina-disponibilidad"],
      });
      void queryClient.invalidateQueries({ queryKey: ["menu"] });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se guardó el cambio. Vuelve a intentarlo."),
      );
    },
  });
  const busy = setSoldOut.isPending;

  const searching = query.trim().length > 0;
  const q = query.trim().toLowerCase();
  const visible = items.filter((item) => {
    if (!searching) return true;
    if (item.name.toLowerCase().includes(q)) return true;
    if (item.category.toLowerCase().includes(q)) return true;
    return item.options.some((option) =>
      option.option.toLowerCase().includes(q),
    );
  });

  // Tarjetas agrupadas por sección (2026-12-07): el orden oficial
  // del menú (el que trae la respuesta del servidor, el mismo del
  // menú del cliente) y, dentro de cada sección, el orden del
  // menú. Un platillo con varias secciones se muestra SOLO bajo
  // su categoría primaria: la disponibilidad es por platillo, no
  // por sección, y repetir la tarjeta invitaría a tocarla dos
  // veces para lo mismo. Una categoría que no esté en la lista
  // oficial va al final, con su propio encabezado (la misma red
  // de seguridad del menú del cliente).
  const sectionGroups: { name: string; items: typeof visible }[] = [];
  {
    const byCategory = new Map<string, typeof visible>();
    for (const item of visible) {
      const list = byCategory.get(item.category) ?? [];
      list.push(item);
      byCategory.set(item.category, list);
    }
    for (const name of availability.data?.sections ?? []) {
      const list = byCategory.get(name);
      if (list && list.length > 0) {
        sectionGroups.push({ name, items: list });
        byCategory.delete(name);
      }
    }
    for (const [name, list] of byCategory) {
      if (list.length > 0) sectionGroups.push({ name, items: list });
    }
  }

  const markButtons = (
    target: "item" | "option",
    itemKey: string,
    label: string,
    group?: string,
    option?: string,
    // Ingrediente compartido (Etapa 6): si la opción cuelga de un
    // grupo de la biblioteca, los botones de modo NO disparan el
    // apagado directo: primero piden confirmación con el alcance.
    sharedInfo?: {
      count: number;
      wouldDisable: string[];
    } | null,
  ) => {
    const rowKey = target + "|" + itemKey + "|" + (group ?? "") + "|" + (option ?? "");
    const askOrFire = (
      mode: "today" | "hour" | "close" | "until",
      untilTime?: string,
    ) => {
      if (sharedInfo) {
        setSharedConfirm({
          rowKey,
          mode,
          untilTime,
          optionLabel: label,
          count: sharedInfo.count,
          wouldDisable: sharedInfo.wouldDisable,
        });
        return;
      }
      setSoldOut.mutate({
        target,
        itemKey,
        group,
        option,
        mode,
        untilTime,
        label,
      });
    };
    if (sharedConfirm && sharedConfirm.rowKey === rowKey) {
      return (
        <span
          data-testid="cocina-soldout-shared-confirm"
          className="flex w-full flex-wrap items-center gap-2 rounded-xl bg-[#fff7e6] px-3 py-2"
        >
          <span className="w-full text-sm font-bold text-[#7a5200]">
            {sharedConfirm.count > 1
              ? t("Se agotará «{option}» en {n} platillos de esta sucursal.", {
                  option: sharedConfirm.optionLabel,
                  n: sharedConfirm.count,
                })
              : t("«{option}» es un ingrediente compartido, pero hoy solo este platillo lo trae en esta sucursal.", {
                  option: sharedConfirm.optionLabel,
                })}
            {sharedConfirm.wouldDisable.length > 0
              ? " " +
                t("Y estos platillos quedarán sin poder pedirse aquí: {names}.", {
                  names: sharedConfirm.wouldDisable.join(", "),
                })
              : ""}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setSoldOut.mutate({
                target,
                itemKey,
                group,
                option,
                mode: sharedConfirm.mode,
                untilTime: sharedConfirm.untilTime,
                label,
              })
            }
            className="min-h-11 rounded-full bg-[#b02a12] px-4 font-bold text-white disabled:opacity-50"
          >
            {t("Sí, agotar en todos")}
          </button>
          <button
            type="button"
            onClick={() => setSharedConfirm(null)}
            className="min-h-11 rounded-full px-3 font-bold underline underline-offset-2"
          >
            {t("Cancelar")}
          </button>
        </span>
      );
    }
    if (hourPickKey === rowKey) {
      return (
        <span className="flex flex-wrap items-center gap-2">
          <label className="text-sm font-bold" htmlFor={"cocina-hora-" + rowKey}>
            {t("Se reactiva a las")}
          </label>
          <input
            id={"cocina-hora-" + rowKey}
            data-testid="cocina-soldout-hour-input"
            type="time"
            value={hourValue}
            onChange={(event) => setHourValue(event.target.value)}
            className="min-h-11 rounded-xl bg-[var(--space-surface-alt)] px-3 font-bold outline-none focus:ring-2 focus:ring-black"
          />
          <button
            type="button"
            disabled={busy || !/^\d{2}:\d{2}$/.test(hourValue)}
            onClick={() => askOrFire("hour", hourValue)}
            className="min-h-11 rounded-full bg-[#b02a12] px-4 font-bold text-white disabled:opacity-50"
          >
            {t("Marcar agotado")}
          </button>
          <button
            type="button"
            onClick={() => setHourPickKey(null)}
            className="min-h-11 rounded-full px-3 font-bold underline underline-offset-2"
          >
            {t("Cancelar")}
          </button>
        </span>
      );
    }
    return (
    <span className="flex flex-wrap gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => askOrFire("today")}
        className="min-h-11 rounded-full bg-[#fdecea] px-4 font-bold text-[#b02a12] disabled:opacity-50"
      >
        {t("Agotado por hoy")}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setHourValue("");
          setSharedConfirm(null);
          setHourPickKey(rowKey);
        }}
        className="min-h-11 rounded-full bg-[#fdecea] px-4 font-bold text-[#b02a12] disabled:opacity-50"
      >
        {t("Agotado hasta una hora")}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => askOrFire("close")}
        className="min-h-11 rounded-full bg-[#fdecea] px-4 font-bold text-[#b02a12] disabled:opacity-50"
      >
        {t("Agotado hasta el cierre")}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => askOrFire("until")}
        className="min-h-11 rounded-full bg-[#b02a12] px-4 font-bold text-white disabled:opacity-50"
      >
        {t("Agotado hasta reactivarlo")}
      </button>
    </span>
    );
  };
  const reactivateButton = (
    target: "item" | "option",
    itemKey: string,
    label: string,
    group?: string,
    option?: string,
  ) => (
    <button
      type="button"
      disabled={busy}
      onClick={() =>
        setSoldOut.mutate({ target, itemKey, group, option, mode: "on", label })
      }
      className="min-h-11 rounded-full bg-[#06c167] px-4 font-bold text-white disabled:opacity-50"
    >
      {t("Reactivar")}
    </button>
  );

  // El botón GRANDE de la tarjeta (2026-12-07): un solo toque y
  // sin pensar — «Marcar agotado» agota POR HOY (el modo que se
  // reactiva solo mañana) y «Volver a activar» lo regresa al
  // momento. Los demás modos viven en «Más opciones».
  const bigMarkButton = (item: (typeof items)[number]) => (
    <button
      type="button"
      data-testid={"cocina-dispo-agotar-" + item.key}
      disabled={busy}
      onClick={() =>
        setSoldOut.mutate({
          target: "item",
          itemKey: item.key,
          mode: "today",
          label: tx(item.name),
        })
      }
      className="min-h-12 w-full rounded-full bg-[#a31621] px-4 text-base font-extrabold text-white disabled:opacity-50"
    >
      {t("Marcar agotado")}
    </button>
  );
  const bigReactivateButton = (item: (typeof items)[number]) => (
    <button
      type="button"
      data-testid={"cocina-dispo-reactivar-" + item.key}
      disabled={busy}
      onClick={() =>
        setSoldOut.mutate({
          target: "item",
          itemKey: item.key,
          mode: "on",
          label: tx(item.name),
        })
      }
      className="min-h-12 w-full rounded-full bg-[#06c167] px-4 text-base font-extrabold text-white disabled:opacity-50"
    >
      {t("Volver a activar")}
    </button>
  );

  // La tarjeta de UN platillo: su foto (la misma que ve el
  // cliente), su nombre y UN botón grande. Agotado, la tarjeta
  // entera se apaga — foto en gris, insignia roja «AGOTADO»,
  // nombre tachado y el texto de hasta cuándo — para que se
  // distinga de un vistazo desde el otro lado de la cocina.
  const renderItemCard = (item: (typeof items)[number]) => {
    const expanded = searching || expandedKey === item.key;
    const moreOpen = moreKey === item.key;
    const off = item.off;
    return (
      <article
        key={item.key}
        data-testid={"cocina-dispo-card-" + item.key}
        data-soldout={off ? "true" : "false"}
        data-autooff={item.autoOff ? "true" : "false"}
        className={
          "flex flex-col overflow-hidden rounded-2xl border bg-[var(--surface)] " +
          (off ? "border-[#b02a12]" : "border-[var(--border)]")
        }
      >
        <div className="relative">
          <img
            src={productPhoto(item as unknown as MenuItemData)}
            alt={tx(item.name)}
            loading="lazy"
            className={
              "aspect-[4/3] w-full object-cover " +
              (off ? "opacity-40 grayscale" : "")
            }
          />
          {off ? (
            <span className="absolute left-3 top-3 rounded-full bg-[#b02a12] px-3 py-1.5 text-sm font-extrabold uppercase tracking-wide text-white">
              {t("Agotado")}
            </span>
          ) : null}
          {!item.globalAvailable ? (
            <span className="absolute bottom-3 left-3 rounded-full bg-black/70 px-2.5 py-1 text-xs font-bold text-white">
              {t("Apagado en general (Portal)")}
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 flex-col p-4">
          <h4
            className={
              "text-lg font-extrabold leading-tight " +
              (off ? "text-[var(--dim)] line-through" : "")
            }
          >
            {tx(item.name)}
          </h4>
          {off ? (
            <p className="mt-1 text-sm font-bold text-[#b02a12]">
              {soldOutChipText(t, off, lang)}
            </p>
          ) : null}
          {!off && item.autoOff ? (
            <p
              data-testid={"cocina-dispo-autooff-" + item.key}
              className="mt-1 text-sm font-bold text-[#b02a12]"
            >
              {t("No se puede pedir en esta sucursal: se acabaron las opciones de «{grupo}». Vuelve solo cuando regrese una opción.", {
                grupo: tx(optionGroupLabel(item.autoOff.group, item.kind)),
              })}
            </p>
          ) : null}
          <div className="mt-auto pt-3">
            {off ? bigReactivateButton(item) : bigMarkButton(item)}
          </div>
          <button
            type="button"
            data-testid={"cocina-dispo-mas-" + item.key}
            aria-expanded={moreOpen}
            onClick={() => setMoreKey(moreOpen ? null : item.key)}
            className="mt-2 flex min-h-11 items-center justify-center gap-1 text-sm font-bold text-[var(--dim)]"
          >
            {moreOpen ? t("Ocultar opciones") : t("Más opciones")}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className={
                "h-4 w-4 transition-transform " + (moreOpen ? "rotate-180" : "")
              }
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {moreOpen ? (
            <div className="border-t border-[var(--border)] pt-3">
              {markButtons("item", item.key, tx(item.name))}
            </div>
          ) : null}
          {item.options.length > 0 ? (
            <>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() =>
                  setExpandedKey(expanded && !searching ? null : item.key)
                }
                className="mt-1 flex min-h-11 items-center gap-1 text-sm font-bold text-[var(--dim)]"
              >
                {expanded
                  ? t("Ocultar opciones")
                  : t("Opciones ({n})", { n: item.options.length })}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className={
                    "h-4 w-4 transition-transform " +
                    (expanded ? "rotate-180" : "")
                  }
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
              {expanded ? (
                <ul className="mt-1 divide-y divide-[var(--border)]">
                  {item.options.map((option) => (
                    <li
                      key={option.group + "|" + option.option}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <span className="min-w-0 text-sm">
                        <span className="font-semibold text-[var(--dim)]">
                          {tx(optionGroupLabel(option.group, item.kind))}:{" "}
                        </span>
                        <b>{tx(option.option)}</b>
                        {option.off ? (
                          <span className="ml-2 rounded-full bg-[#fdecea] px-2 py-0.5 text-xs font-bold text-[#b02a12]">
                            {soldOutChipText(t, option.off, lang)}
                          </span>
                        ) : null}
                        {option.sharedOff ? (
                          <span className="ml-2 rounded-full bg-[#fff7e6] px-2 py-0.5 text-xs font-bold text-[#7a5200]">
                            {t("Ingrediente compartido")}
                          </span>
                        ) : null}
                        {option.ownOff && option.sharedOff ? (
                          <span className="ml-2 rounded-full bg-[#fdecea] px-2 py-0.5 text-xs font-bold text-[#b02a12]">
                            {t("y en este platillo")}
                          </span>
                        ) : null}
                        {option.ownOff && !option.sharedOff && option.libraryGroupId ? (
                          <span className="ml-2 rounded-full bg-[var(--space-surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--dim)]">
                            {t("Solo este platillo")}
                          </span>
                        ) : null}
                        {!option.off && option.libraryGroupId ? (
                          <span className="mt-0.5 block text-xs font-semibold text-[#7a5200]">
                            {option.sharedWith.length > 0
                              ? t("Ingrediente compartido: al agotarlo se agota en {n} platillos de esta sucursal.", {
                                  n: option.sharedWith.length + 1,
                                })
                              : t("Ingrediente compartido (hoy solo este platillo lo trae).")}
                          </span>
                        ) : null}
                      </span>
                      {option.off
                        ? reactivateButton(
                            "option",
                            item.key,
                            tx(option.option),
                            option.group,
                            option.option,
                          )
                        : markButtons(
                            "option",
                            item.key,
                            tx(option.option),
                            option.group,
                            option.option,
                            option.libraryGroupId
                              ? {
                                  count: option.sharedWith.length + 1,
                                  wouldDisable: option.wouldDisable,
                                }
                              : null,
                          )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </div>
      </article>
    );
  };

  return (
    <section className="mt-4">
      {lockedBranch ? (
        <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
          {t("Sucursal")}: {branch}
          <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold">
            {t("Sucursal fija de tu cuenta")}
          </span>
        </p>
      ) : (
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm font-bold" htmlFor="cocina-dispo-sucursal">
          {t("Sucursal")}
        </label>
        <select
          id="cocina-dispo-sucursal"
          value={branch}
          onChange={(event) => {
            const next = event.target.value as Branch;
            setBranch(next);
            try {
              localStorage.setItem(
                "mariachi.kitchenAvailabilityBranch",
                next,
              );
            } catch {
              // Sin almacenamiento: vale por esta sesión.
            }
          }}
          className="min-h-12 cursor-pointer rounded-xl bg-[var(--space-surface-alt)] px-3 py-2 font-semibold outline-none focus:ring-2 focus:ring-black"
        >
          {BRANCHES.map((candidate) => (
            <option key={candidate} value={candidate}>
              {candidate}
            </option>
          ))}
        </select>
      </div>
      )}
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("Buscar platillo, bebida u opción…")}
        aria-label={t("Buscar en el menú")}
        className="mt-3 min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-base outline-none focus:ring-2 focus:ring-black"
      />
      <p className="mt-2 text-sm text-[var(--dim)]">
        {t("Lo que marques agotado aquí deja de venderse en ESTA sucursal al momento. «Por hoy» se reactiva solo mañana; también puedes agotarlo hasta una hora de hoy o hasta el cierre. Si una opción es un ingrediente compartido (el mismo grupo en varios platillos), agotarla la agota en todos a la vez, y la tarjeta te avisa antes de aplicarlo.")}
      </p>
      {error ? (
        <p
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
          role="alert"
        >
          {terr(error)}
        </p>
      ) : null}
      {availability.isPending ? (
        <SkeletonRows count={5} />
      ) : availability.isError ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("Sin conexión con cocina.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void availability.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : visible.length === 0 ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("Nada en el menú coincide con tu búsqueda.")}
        </p>
      ) : (
        <div className="mt-3 space-y-7">
          {sectionGroups.map((group) => (
            <div key={group.name}>
              <h3 className="text-base font-extrabold uppercase tracking-wide text-[var(--dim)]">
                {tx(group.name)}
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
                {group.items.map((item) => renderItemCard(item))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// El cambio de artículo de UNA línea de la comanda: el estado del
// cambio (esperando respuesta, confirmado, rechazado, reembolsado),
// el aviso de los 10 minutos con sus tres salidas, y el formulario
// «Ofrecer cambio» con las alternativas del mismo grupo (cualquier
// precio; la diferencia se liquida al aceptar).
function KitchenLineSwap({
  order,
  lineIndex,
  now,
  toolsOpen,
}: {
  order: Order;
  lineIndex: number;
  now: number;
  // Las herramientas de la línea (ofrecer cambio / marcar agotado)
  // se despliegan con el botón «Resolver problema» de la comanda
  // (Etapa 2); los estados del cambio se ven siempre.
  toolsOpen?: boolean;
}) {
  const { t, tx, terr } = useLang();
  const staffToken = loadStaffToken("cocina") ?? undefined;
  const queryClient = useQueryClient();
  const line = order.lines[lineIndex];
  const swap = line?.swap ?? null;
  const [formOpen, setFormOpen] = useState(false);
  const [selectionIdx, setSelectionIdx] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [markMode, setMarkMode] = useState<
    "today" | "hour" | "close" | "until" | null
  >(null);
  const [markUntilTime, setMarkUntilTime] = useState("");
  const [error, setError] = useState("");
  // Marcar el PLATILLO agotado cuando la línea no trae opciones
  // (no hay cambio que ofrecer): la hora del modo «hasta una hora».
  const [dishHourOpen, setDishHourOpen] = useState(false);
  const [dishHourValue, setDishHourValue] = useState("");
  const [dishMarked, setDishMarked] = useState(false);

  // ¿Quién entró en esta tablet? Los reembolsos son solo del
  // encargado (Etapa 2): con sesión de cocina, los botones de
  // reembolsar se ven desactivados con su nota; con sesión de
  // admin (o en el arranque, sin cuentas) quedan activos y el
  // servidor decide.
  const sessionQuery = useQuery({
    queryKey: ["staff-session", "cocina", staffToken ?? ""],
    queryFn: () => api.getStaffSession({ token: staffToken ?? "" }),
    enabled: !!staffToken,
    ...STAFF_CACHE,
  });
  const sessionRole = sessionQuery.data?.session?.role ?? null;
  const canRefund =
    !staffToken || sessionRole === null || sessionRole === "admin";

  const availability = useQuery({
    queryKey: ["cocina-disponibilidad", order.branch],
    queryFn: () =>
      api.getKitchenAvailability({
        staffToken,
        branch: order.branch as Branch,
      }),
    enabled: formOpen,
    ...STAFF_CACHE,
  });
  const item = useMemo(
    () =>
      availability.data?.items.find(
        (candidate) => candidate.key === line?.itemKey,
      ) ?? null,
    [availability.data, line?.itemKey],
  );

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
    void queryClient.invalidateQueries({
      queryKey: ["cocina-disponibilidad"],
    });
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
  };
  const onError = (mutationError: unknown) => {
    setError(
      mutationError instanceof Error
        ? mutationError.message
        : t("No se guardó el cambio. Vuelve a intentarlo."),
    );
  };
  const offer = useMutation({
    mutationFn: () =>
      api.offerItemSwap({
        staffToken,
        orderId: order.id,
        lineIndex,
        selectionIndex: selectionIdx,
        offeredOptions: picked,
        soldOutMode: markMode ?? undefined,
        soldOutUntilTime:
          markMode === "hour" ? markUntilTime : undefined,
      }),
    onSuccess: () => {
      setError("");
      setFormOpen(false);
      invalidate();
    },
    onError,
  });
  // Marcar el platillo completo agotado desde la comanda (líneas
  // sin opciones que cambiar): la misma acción de disponibilidad.
  const markDish = useMutation({
    mutationFn: (input: {
      mode: "today" | "hour" | "close" | "until";
      untilTime?: string;
    }) =>
      api.setKitchenSoldOut({
        staffToken,
        branch: order.branch as Branch,
        target: "item",
        itemKey: line?.itemKey ?? "",
        mode: input.mode,
        untilTime: input.untilTime,
      }),
    onSuccess: () => {
      setError("");
      setDishHourOpen(false);
      setDishMarked(true);
      invalidate();
    },
    onError,
  });
  const refund = useMutation({
    mutationFn: () =>
      api.refundOrderItem({ staffToken, orderId: order.id, lineIndex }),
    onSuccess: () => {
      setError("");
      invalidate();
    },
    onError,
  });
  const resolve = useMutation({
    mutationFn: (decision: "wait" | "prepare-first" | "refund") =>
      api.resolveSwapTimeout({
        staffToken,
        orderId: order.id,
        lineIndex,
        decision,
      }),
    onSuccess: () => {
      setError("");
      invalidate();
    },
    onError,
  });
  const busy =
    offer.isPending || refund.isPending || resolve.isPending || markDish.isPending;

  if (!line) return null;
  const dishName = tx(ticketLine(line).dish);
  const canOffer =
    line.selections.length > 0 &&
    (!swap || swap.state === "accepted" || swap.state === "prepared");
  const waitingMs = swap ? now - swap.offeredAt : 0;
  const decisionDue =
    swap?.state === "offered" &&
    waitingMs >= 10 * 60 * 1000 &&
    (swap.snoozedUntil == null || now >= swap.snoozedUntil);

  // Alternativas del mismo grupo para la selección elegida del
  // formulario, calculadas con los datos de disponibilidad de la
  // sucursal del pedido (las apagadas no se pueden ofrecer). De
  // cualquier precio: cada una trae su diferencia contra la opción
  // que se acabó, para que la cocina la vea antes de ofrecer.
  const selection = line.selections[selectionIdx] ?? line.selections[0];
  const alternatives: { option: string; delta: number }[] = (() => {
    if (!item || !selection) return [];
    const groupOptions =
      selection.group === VARIANT_OPTION_GROUP
        ? Object.keys(item.variants)
        : item.options
            .filter((option) => option.group === selection.group)
            .map((option) => option.option);
    const offSet = new Set(
      item.options
        .filter((option) => option.off)
        .map((option) => option.group + "|" + option.option),
    );
    const choices: Record<string, string[]> = {};
    for (const option of item.options) {
      if (option.group === VARIANT_OPTION_GROUP) continue;
      (choices[option.group] ??= []).push(option.option);
    }
    const entryLike = {
      kind: item.kind,
      variants: item.variants,
      choices,
    } as unknown as MenuEntry;
    const fromDelta = optionPriceDelta(
      entryLike,
      selection.group,
      selection.option,
    );
    return groupOptions
      .filter(
        (option) =>
          option !== selection.option &&
          !offSet.has(selection.group + "|" + option),
      )
      .map((option) => ({
        option,
        delta:
          optionPriceDelta(entryLike, selection.group, option) - fromDelta,
      }));
  })();

  return (
    <div className="mt-2">
      {swap?.state === "offered" ? (
        <p className="inline-block rounded-full bg-[#fdf3e3] px-3 py-1.5 text-sm font-bold text-[#8a5a00]">
          {t("Esperando respuesta del cliente")} ·{" "}
          {Math.max(0, Math.floor(waitingMs / 60000))} min
        </p>
      ) : null}
      {swap?.state === "accepted" || swap?.state === "prepared" ? (
        <>
          <p className="rounded-lg bg-[#e8f7ee] px-3 py-2 text-sm font-bold text-[#0d6e35]">
            {swap.state === "accepted"
              ? t("Cambio confirmado por el cliente · {dish} con {option}", {
                  dish: dishName,
                  option: tx(swap.chosenOption ?? ""),
                })
              : t("Sin respuesta: se prepara con {option} (primera alternativa ofrecida)", {
                  option: tx(swap.chosenOption ?? ""),
                })}
          </p>
          {swap.diffRefundCents != null && swap.diffRefundCents > 0 ? (
            <p className="mt-1 px-3 text-sm font-bold text-[#0d6e35]">
              {t("Diferencia devuelta al cliente: {amount}", {
                amount: money(swap.diffRefundCents),
              })}
            </p>
          ) : null}
          {swap.diffRemovedCents != null && swap.diffRemovedCents > 0 ? (
            <p className="mt-1 px-3 text-sm font-bold text-[#0d6e35]">
              {t("Se descuentan {amount} de lo por cobrar por la diferencia", {
                amount: money(swap.diffRemovedCents),
              })}
            </p>
          ) : null}
          {swap.diffAbsorbedCents != null && swap.diffAbsorbedCents > 0 ? (
            <p className="mt-1 px-3 text-sm font-bold text-[#8a5a00]">
              {t("Diferencia absorbida por la casa: {amount}", {
                amount: money(swap.diffAbsorbedCents),
              })}
            </p>
          ) : null}
        </>
      ) : null}
      {swap?.state === "rejected" ? (
        <div className="rounded-lg bg-[#fdecea] px-3 py-2">
          <p className="text-sm font-bold text-[#b02a12]">
            {t("El cliente pidió ayuda/reembolso")}
          </p>
          <button
            type="button"
            disabled={busy || !canRefund}
            onClick={() => refund.mutate()}
            className="mt-2 min-h-11 rounded-full bg-[#a31621] px-4 font-bold text-white disabled:opacity-50"
          >
            {t("Reembolsar artículo")}
          </button>
          {!canRefund ? (
            <p className="mt-1.5 text-xs font-semibold text-[#b02a12]">
              {t("Solo el encargado puede reembolsar")}
            </p>
          ) : null}
        </div>
      ) : null}
      {swap?.state === "refunded" ? (
        <p className="rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm font-bold text-[var(--dim)]">
          {t("Reembolso por artículo no disponible")}
          {swap.refundCents != null && swap.refundCents > 0
            ? " · " + money(swap.refundCents)
            : swap.removedCents != null && swap.removedCents > 0
              ? " · " +
                t("no se cobra {amount}", {
                  amount: money(swap.removedCents),
                })
              : " · " + t("marcado a mano (sin pago en línea)")}
        </p>
      ) : null}
      {decisionDue ? (
        <div className="mt-2 rounded-lg border-2 border-[#e8a33d] bg-[#fdf3e3] px-3 py-2">
          <p className="text-sm font-bold text-[#8a5a00]">
            {t("El cliente no respondió en 10 minutos. ¿Qué hacemos con este artículo?")}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => resolve.mutate("wait")}
              className="min-h-11 rounded-full bg-white px-4 font-bold text-[#8a5a00] ring-1 ring-[#e8a33d] disabled:opacity-50"
            >
              {t("Seguir esperando")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => resolve.mutate("prepare-first")}
              className="min-h-11 rounded-full bg-black px-4 font-bold text-white disabled:opacity-50"
            >
              {t("Preparar con la primera alternativa ofrecida")}
            </button>
            <button
              type="button"
              disabled={busy || !canRefund}
              onClick={() => resolve.mutate("refund")}
              className="min-h-11 rounded-full bg-[#a31621] px-4 font-bold text-white disabled:opacity-50"
            >
              {t("Reembolsar el artículo y completar sin él")}
            </button>
          </div>
          {!canRefund ? (
            <p className="mt-2 text-xs font-semibold text-[#8a5a00]">
              {t("Reembolsar es solo del encargado: pídele que lo haga desde su sesión.")}
            </p>
          ) : null}
        </div>
      ) : null}
      {canOffer && !formOpen && toolsOpen ? (
        <button
          type="button"
          onClick={() => {
            setFormOpen(true);
            setSelectionIdx(0);
            setPicked([]);
            setMarkMode(null);
            setMarkUntilTime("");
            setError("");
          }}
          className="mt-2 min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-bold"
        >
          {t("Ofrecer cambio")}
        </button>
      ) : null}
      {toolsOpen && line.itemKey && !swap && !formOpen ? (
        <div
          data-testid={"kitchen-dish-soldout-" + order.id + "-" + lineIndex}
          className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
        >
          {dishMarked ? (
            <p className="text-sm font-bold text-[#0d6e35]">
              {t("Platillo marcado agotado en esta sucursal.")}
            </p>
          ) : (
            <>
              <p className="text-sm font-bold">
                {t("Marcar este platillo como agotado en esta sucursal:")}
              </p>
              {dishHourOpen ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label
                    className="text-sm font-bold"
                    htmlFor={"dish-hour-" + order.id + "-" + lineIndex}
                  >
                    {t("Se reactiva a las")}
                  </label>
                  <input
                    id={"dish-hour-" + order.id + "-" + lineIndex}
                    type="time"
                    value={dishHourValue}
                    onChange={(event) => setDishHourValue(event.target.value)}
                    className="min-h-11 rounded-xl bg-[var(--space-surface-alt)] px-3 font-bold outline-none focus:ring-2 focus:ring-black"
                  />
                  <button
                    type="button"
                    disabled={busy || !/^\d{2}:\d{2}$/.test(dishHourValue)}
                    onClick={() =>
                      markDish.mutate({
                        mode: "hour",
                        untilTime: dishHourValue,
                      })
                    }
                    className="min-h-11 rounded-full bg-[#b02a12] px-4 font-bold text-white disabled:opacity-50"
                  >
                    {t("Marcar agotado")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDishHourOpen(false)}
                    className="min-h-11 rounded-full px-3 font-bold underline underline-offset-2"
                  >
                    {t("Cancelar")}
                  </button>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => markDish.mutate({ mode: "today" })}
                    className="min-h-11 rounded-full bg-[#fdecea] px-4 font-bold text-[#b02a12] disabled:opacity-50"
                  >
                    {t("Agotado por hoy")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setDishHourValue("");
                      setDishHourOpen(true);
                    }}
                    className="min-h-11 rounded-full bg-[#fdecea] px-4 font-bold text-[#b02a12] disabled:opacity-50"
                  >
                    {t("Agotado hasta una hora")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => markDish.mutate({ mode: "close" })}
                    className="min-h-11 rounded-full bg-[#fdecea] px-4 font-bold text-[#b02a12] disabled:opacity-50"
                  >
                    {t("Agotado hasta el cierre")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => markDish.mutate({ mode: "until" })}
                    className="min-h-11 rounded-full bg-[#b02a12] px-4 font-bold text-white disabled:opacity-50"
                  >
                    {t("Agotado hasta reactivarlo")}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : null}
      {formOpen ? (
        <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="text-sm font-bold">
            {t("¿Qué se acabó en este artículo?")}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {line.selections.map((candidate, index) => (
              <button
                key={index}
                type="button"
                aria-pressed={selectionIdx === index}
                onClick={() => {
                  setSelectionIdx(index);
                  setPicked([]);
                }}
                className={
                  "min-h-11 rounded-full px-4 font-bold " +
                  (selectionIdx === index
                    ? "bg-black text-white"
                    : "bg-[var(--space-surface-alt)]")
                }
              >
                {tx(optionGroupLabel(candidate.group, item?.kind))}:{" "}
                {tx(candidate.option)}
              </button>
            ))}
          </div>
          {selection ? (
            <>
              <p className="mt-3 text-sm font-bold">
                {t("Alternativas para ofrecer")}
              </p>
              {availability.isPending ? (
                <SkeletonBar className="mt-2 h-11 w-full" />
              ) : alternatives.length === 0 ? (
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {t("No hay otra opción del mismo grupo disponible en esta sucursal.")}
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {alternatives.map(({ option, delta }) => {
                    const active = picked.includes(option);
                    return (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setPicked((current) =>
                            active
                              ? current.filter((value) => value !== option)
                              : [...current, option],
                          )
                        }
                        className={
                          "min-h-11 rounded-full px-4 font-bold " +
                          (active
                            ? "bg-[#a31621] text-white"
                            : "bg-[var(--space-surface-alt)]")
                        }
                      >
                        {tx(option)} ·{" "}
                        {delta === 0
                          ? t("mismo precio")
                          : (delta < 0 ? "−" : "+") + money(Math.abs(delta))}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="mt-3 text-sm font-bold">
                {t("Marcar «{option}» como agotado", {
                  option: tx(selection.option),
                })}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={markMode === "today"}
                  onClick={() =>
                    setMarkMode(markMode === "today" ? null : "today")
                  }
                  className={
                    "min-h-11 rounded-full px-4 font-bold " +
                    (markMode === "today"
                      ? "bg-black text-white"
                      : "bg-[var(--space-surface-alt)]")
                  }
                >
                  {t("Agotado por hoy")}
                </button>
                <button
                  type="button"
                  aria-pressed={markMode === "hour"}
                  onClick={() =>
                    setMarkMode(markMode === "hour" ? null : "hour")
                  }
                  className={
                    "min-h-11 rounded-full px-4 font-bold " +
                    (markMode === "hour"
                      ? "bg-black text-white"
                      : "bg-[var(--space-surface-alt)]")
                  }
                >
                  {t("Agotado hasta una hora")}
                </button>
                <button
                  type="button"
                  aria-pressed={markMode === "close"}
                  onClick={() =>
                    setMarkMode(markMode === "close" ? null : "close")
                  }
                  className={
                    "min-h-11 rounded-full px-4 font-bold " +
                    (markMode === "close"
                      ? "bg-black text-white"
                      : "bg-[var(--space-surface-alt)]")
                  }
                >
                  {t("Agotado hasta el cierre")}
                </button>
                <button
                  type="button"
                  aria-pressed={markMode === "until"}
                  onClick={() =>
                    setMarkMode(markMode === "until" ? null : "until")
                  }
                  className={
                    "min-h-11 rounded-full px-4 font-bold " +
                    (markMode === "until"
                      ? "bg-black text-white"
                      : "bg-[var(--space-surface-alt)]")
                  }
                >
                  {t("Agotado hasta reactivarlo")}
                </button>
              </div>
              {markMode === "hour" ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label
                    className="text-sm font-bold"
                    htmlFor={"swap-hour-" + order.id + "-" + lineIndex}
                  >
                    {t("Se reactiva a las")}
                  </label>
                  <input
                    id={"swap-hour-" + order.id + "-" + lineIndex}
                    data-testid={
                      "swap-soldout-hour-" + order.id + "-" + lineIndex
                    }
                    type="time"
                    value={markUntilTime}
                    onChange={(event) => setMarkUntilTime(event.target.value)}
                    className="min-h-11 rounded-xl bg-[var(--space-surface-alt)] px-3 font-bold outline-none focus:ring-2 focus:ring-black"
                  />
                </div>
              ) : null}
              {error ? (
                <p
                  className="mt-3 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]"
                  role="alert"
                >
                  {terr(error)}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={
                    busy ||
                    picked.length === 0 ||
                    (markMode === "hour" &&
                      !/^\d{2}:\d{2}$/.test(markUntilTime))
                  }
                  onClick={() => offer.mutate()}
                  className="min-h-12 flex-1 rounded-full bg-[#a31621] px-4 font-bold text-white disabled:opacity-50"
                >
                  {t("Enviar oferta al cliente")}
                </button>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-12 rounded-full bg-[var(--space-surface-alt)] px-4 font-bold"
                >
                  {t("Cancelar")}
                </button>
              </div>
              <p className="mt-2 text-xs text-[var(--dim)]">
                {t("Al cliente le llega un SMS con su enlace de seguimiento para responder. El resto del pedido sigue su curso.")}
              </p>
            </>
          ) : null}
        </div>
      ) : null}
      {!formOpen && error ? (
        <p
          className="mt-2 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]"
          role="alert"
        >
          {terr(error)}
        </p>
      ) : null}
    </div>
  );
}

// ---------- Sonido de aviso de comanda nueva (Cocina) ----------
//
// El dueño elige qué suena cuando entra una comanda nueva: uno de
// los cinco timbres que la app genera (fuerte — el de siempre —,
// campana, alarma, melodía o timbre de puerta) o su propio archivo
// de audio. La elección es un ajuste del SERVIDOR (las acciones
// get/set/upload/removeKitchenSound): todos los aparatos de cocina
// suenan igual y el cambio vale al momento, sin tocar cada tablet.
// Cada opción se puede «Escuchar» antes de elegirla; elegir guarda
// al momento. Subir un archivo NO cambia el sonido que suena: queda
// como la opción «Sonido propio» para elegirla en la lista.
const KITCHEN_SOUND_OPTIONS: Array<{ key: KitchenSoundKey; label: string }> = [
  { key: "fuerte", label: "Fuerte (actual)" },
  { key: "campana", label: "Campana" },
  { key: "alarma", label: "Alarma" },
  { key: "melodia", label: "Melodía" },
  { key: "timbre", label: "Timbre" },
];

function KitchenSoundSettings({
  staffToken,
}: {
  staffToken: string | undefined;
}) {
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const soundQuery = useQuery({
    queryKey: ["kitchen-sound"],
    queryFn: () => api.getKitchenSound({ staffToken }),
    ...STAFF_CACHE,
  });
  const view = soundQuery.data?.sound;
  const selected: KitchenSoundKey = view?.sound ?? "fuerte";
  const customUrl = view?.customUrl ?? null;
  const customName = view?.customName ?? "";

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["kitchen-sound"] });
  };
  const showError = (mutationError: unknown) => {
    setNotice("");
    setError(
      mutationError instanceof Error
        ? mutationError.message
        : t("No se guardó el cambio. Vuelve a intentarlo."),
    );
  };

  const select = useMutation({
    mutationFn: (sound: KitchenSoundKey) =>
      api.setKitchenSound({ staffToken, sound }),
    onSuccess: () => {
      setError("");
      setNotice("");
      refresh();
    },
    onError: showError,
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      // El mismo tope que valida el servidor (2 MB): se avisa aquí
      // antes de leer y mandar un archivo enorme.
      if (file.size > 2 * 1024 * 1024) {
        throw new Error(
          "El audio es demasiado grande: usa uno de menos de 2 MB.",
        );
      }
      const { dataBase64, mimeType } = await fileToBase64(file);
      return api.uploadKitchenSound({
        staffToken,
        audio: {
          dataBase64,
          mimeType: mimeType || file.type,
          fileName: file.name,
        },
      });
    },
    onSuccess: () => {
      setError("");
      setNotice(t("Tu sonido se subió: ya puedes elegirlo en la lista."));
      refresh();
    },
    onError: showError,
  });

  const remove = useMutation({
    mutationFn: () => api.removeKitchenSound({ staffToken }),
    onSuccess: () => {
      setError("");
      setNotice("");
      refresh();
    },
    onError: showError,
  });

  const busy = select.isPending || upload.isPending || remove.isPending;

  // Escuchar una opción sin elegirla: el toque ya arma el contexto
  // (es un gesto) y suena esa opción una vez, sea la elegida o no.
  const preview = (sound: KitchenSoundKey) => {
    const audio = unlockKitchenAudio();
    playKitchenAlertSound(audio, sound, customUrl);
  };

  const soundRow = (key: KitchenSoundKey, label: string, sub?: string) => {
    const isSelected = selected === key;
    return (
      <div
        key={key}
        data-sound-option={key}
        data-selected={isSelected ? "true" : "false"}
        className={
          "flex items-center gap-3 rounded-2xl border px-4 py-3 " +
          (isSelected
            ? "border-[#a31621] bg-[#fdf3f3]"
            : "border-[var(--border)] bg-white")
        }
      >
        <button
          type="button"
          disabled={busy}
          onClick={() => select.mutate(key)}
          aria-pressed={isSelected}
          className="flex min-h-11 flex-1 items-center gap-3 text-left disabled:opacity-50"
        >
          <span
            aria-hidden="true"
            className={
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 " +
              (isSelected
                ? "border-[#a31621] bg-[#a31621]"
                : "border-[var(--border)] bg-white")
            }
          >
            {isSelected ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4.5 12.5l5 5L19.5 7" />
              </svg>
            ) : null}
          </span>
          <span>
            <span className="block text-base font-bold">{t(label)}</span>
            {sub ? (
              <span className="block text-xs font-medium text-[var(--dim)]">
                {sub}
              </span>
            ) : null}
            {isSelected ? (
              <span className="block text-xs font-bold text-[#a31621]">
                {t("Elegido")}
              </span>
            ) : null}
          </span>
        </button>
        <button
          type="button"
          onClick={() => preview(key)}
          aria-label={t("Escuchar") + ": " + t(label)}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-black px-4 font-bold text-white"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
            <path d="M7 4.8v14.4c0 .9 1 1.5 1.8 1L20 13a1.2 1.2 0 0 0 0-2L8.8 3.9C8 3.4 7 3.9 7 4.8z" />
          </svg>
          {t("Escuchar")}
        </button>
      </div>
    );
  };

  return (
    <section
      aria-label={t("Sonido de aviso de comanda nueva")}
      className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--space-surface)] px-4 py-4"
    >
      <h3 className="text-lg font-extrabold">
        {t("Sonido de aviso de comanda nueva")}
      </h3>
      <p className="mt-0.5 text-sm font-medium text-[var(--dim)]">
        {t("El cambio vale para todos los aparatos de cocina.")}
      </p>
      {error ? (
        <p
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
          role="alert"
        >
          {terr(error)}
        </p>
      ) : null}
      {notice ? (
        <p
          aria-live="polite"
          className="mt-3 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35]"
        >
          {notice}
        </p>
      ) : null}
      <div className="mt-3 space-y-2">
        {KITCHEN_SOUND_OPTIONS.map((option) =>
          soundRow(option.key, option.label),
        )}
        {customUrl
          ? soundRow(
              "propio",
              "Sonido propio",
              customName || undefined,
            )
          : null}
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/ogg,.mp3,.wav,.m4a,.ogg"
        className="hidden"
        aria-label={t("Subir un sonido propio")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) upload.mutate(file);
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-11 rounded-full bg-black px-5 font-semibold text-white disabled:opacity-40"
        >
          {upload.isPending
            ? t("Subiendo…")
            : customUrl
              ? t("Cambiar el archivo")
              : t("Subir un sonido propio")}
        </button>
        {customUrl ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => remove.mutate()}
            className="min-h-11 rounded-full px-4 font-semibold underline underline-offset-2 disabled:opacity-40"
          >
            {t("Quitar")}
          </button>
        ) : null}
        <span className="text-xs font-medium text-[var(--dim)]">
          {t("Audio MP3, WAV, M4A u OGG, hasta 2 MB.")}
        </span>
      </div>
    </section>
  );
}

// ---------- Cocina: historial de pedidos por periodo ----------
//

// La sección «Historial»: los pedidos de la sucursal en un

type KitchenHistoryPeriod = "hoy" | "semana" | "mes" | "personalizado";

const KITCHEN_HISTORY_PERIODS: {
  value: KitchenHistoryPeriod;
  label: string;
}[] = [
  { value: "hoy", label: "Hoy" },
  { value: "semana", label: "Esta semana" },
  { value: "mes", label: "Este mes" },
  { value: "personalizado", label: "Personalizado" },
];

// Suma días a una fecha «YYYY-MM-DD» (aritmética de calendario
// pura, sin husos horarios de por medio).
function addDaysToYmd(dateStr: string, days: number): string {
  const [y = 0, m = 0, d = 0] = dateStr.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  return (
    shifted.getUTCFullYear() +
    "-" +
    String(shifted.getUTCMonth() + 1).padStart(2, "0") +
    "-" +
    String(shifted.getUTCDate()).padStart(2, "0")
  );
}

// El rango «desde/hasta» de cada periodo, en días de Montréal:
// hoy = el día; semana = el lunes al domingo de esta semana;
// mes = el mes completo; personalizado = lo que escribió el
// personal en los dos campos de fecha.
function kitchenHistoryRange(
  period: KitchenHistoryPeriod,
  customFrom: string,
  customTo: string,
): { from: string; to: string } {
  const today = torontoTodayString();
  if (period === "hoy") return { from: today, to: today };
  if (period === "mes") {
    const [y = 0, m = 0] = today.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      from: today.slice(0, 8) + "01",
      to:
        today.slice(0, 8) + String(lastDay).padStart(2, "0"),
    };
  }
  if (period === "semana") {
    const [y = 0, m = 0, d = 0] = today.split("-").map(Number);
    // 0 = domingo … 6 = sábado; el lunes es el día 1.
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const sinceMonday = (weekday + 6) % 7;
    return {
      from: addDaysToYmd(today, -sinceMonday),
      to: addDaysToYmd(today, 6 - sinceMonday),
    };
  }
  return { from: customFrom, to: customTo };
}

function KitchenHistory({
  branch: homeBranch,
  lockedBranch,
}: {
  branch: Branch;
  // Sucursal fija de la cuenta (Etapa 2): sin selector, el
  // historial queda atado a la sucursal de la cuenta.
  lockedBranch?: boolean;
}) {
  const { t, terr, lang } = useLang();
  const staffToken = loadStaffToken("cocina") ?? undefined;
  // La sucursal consultada: por defecto la del tablero, con el
  // mismo selector que «Disponibilidad del menú» cuando la
  // cuenta no está atada a una sucursal.
  const [branch, setBranch] = useState<Branch>(homeBranch);
  useEffect(() => {
    if (lockedBranch) setBranch(homeBranch);
  }, [lockedBranch, homeBranch]);
  const [period, setPeriod] =
    useState<KitchenHistoryPeriod>("hoy");
  const [customFrom, setCustomFrom] = useState<string>(() =>
    torontoTodayString(),
  );
  const [customTo, setCustomTo] = useState<string>(() =>
    torontoTodayString(),
  );
  const range = kitchenHistoryRange(period, customFrom, customTo);
  const rangeValid =
    /^\d{4}-\d{2}-\d{2}$/.test(range.from) &&
    /^\d{4}-\d{2}-\d{2}$/.test(range.to) &&
    range.from <= range.to;
  const history = useQuery({
    queryKey: ["kitchen-history", branch, range.from, range.to],
    queryFn: () =>
      api.listKitchenHistory({
        staffToken,
        branch,
        from: range.from,
        to: range.to,
      }),
    enabled: rangeValid,
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const orders = useMemo(
    () => history.data?.orders ?? [],
    [history.data],
  );
  // La pantalla pinta como máximo los 200 más recientes (la
  // lista del servidor viene ascendente: la cola es lo nuevo),
  // igual que el historial del Portal; el resumen de arriba es
  // del periodo COMPLETO, no de lo visible.
  const visibleOrders = orders.slice(-200);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [detailError, setDetailError] = useState("");
  const detailMutation = useMutation({
    mutationFn: (id: number) =>
      api.getAdminOrderDetail({ staffToken, id }),
    onSuccess: (data) => {
      setDetailOrder(data.order);
      setDetailError("");
    },
    onError: (err) =>
      setDetailError(
        err instanceof Error ? terr(err.message) : terr(""),
      ),
  });
  // Etiqueta larga de cada día («lunes 2 de diciembre»): la
  // fecha «YYYY-MM-DD» se formatea como fecha de calendario,
  // sin pasar por husos horarios.
  const dayLabel = (date: string): string => {
    const [y = 0, m = 0, d = 0] = date.split("-").map(Number);
    const asDate = new Date(Date.UTC(y, m - 1, d, 12));
    return new Intl.DateTimeFormat(
      lang === "fr" ? "fr-CA" : lang === "en" ? "en-CA" : "es-MX",
      {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "UTC",
      },
    ).format(asDate);
  };
  return (
    <section className="mt-4" aria-label={t("Historial")}>
      {lockedBranch ? (
        <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
          {t("Sucursal")}: {branch}
          <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold">
            {t("Sucursal fija de tu cuenta")}
          </span>
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label
            className="text-sm font-bold"
            htmlFor="cocina-historial-sucursal"
          >
            {t("Sucursal")}
          </label>
          <select
            id="cocina-historial-sucursal"
            data-testid="kitchen-history-branch"
            value={branch}
            onChange={(event) =>
              setBranch(event.target.value as Branch)
            }
            className="min-h-12 cursor-pointer rounded-xl bg-[var(--space-surface-alt)] px-3 py-2 font-semibold outline-none focus:ring-2 focus:ring-black"
          >
            {BRANCHES.map((candidate) => (
              <option key={candidate} value={candidate}>
                {candidate}
              </option>
            ))}
          </select>
        </div>
      )}
      <div
        role="group"
        aria-label={t("Periodo del historial")}
        className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-[var(--space-surface-alt)] p-1 sm:grid-cols-4"
      >
        {KITCHEN_HISTORY_PERIODS.map((option) => (
          <button
            key={option.value}
            type="button"
            data-testid={"kitchen-history-period-" + option.value}
            onClick={() => setPeriod(option.value)}
            aria-pressed={period === option.value}
            className={
              "min-h-10 rounded-xl text-sm font-semibold " +
              (period === option.value
                ? "bg-black text-white"
                : "text-[var(--text)]")
            }
          >
            {t(option.label)}
          </button>
        ))}
      </div>
      {period === "personalizado" ? (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-[var(--dim)]">
              {t("Desde")}
            </span>
            <input
              type="date"
              data-testid="kitchen-history-from"
              value={customFrom}
              onChange={(event) => setCustomFrom(event.target.value)}
              className="mt-1 block min-h-11 rounded-xl border border-[var(--border)] bg-[var(--space-surface)] px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-[var(--dim)]">
              {t("Hasta")}
            </span>
            <input
              type="date"
              data-testid="kitchen-history-to"
              value={customTo}
              onChange={(event) => setCustomTo(event.target.value)}
              className="mt-1 block min-h-11 rounded-xl border border-[var(--border)] bg-[var(--space-surface)] px-3 text-sm"
            />
          </label>
          {!rangeValid ? (
            <p
              role="alert"
              className="text-sm font-semibold text-[#b02a12]"
            >
              {t("La fecha final no puede ser anterior a la inicial.")}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="mt-3 text-sm text-[var(--dim)]">
        {t(
          "Los pedidos de esta sucursal en el periodo elegido, agrupados por día. Toca un pedido para ver su detalle.",
        )}
      </p>
      {history.data ? (
        <p
          data-testid="kitchen-history-summary"
          className="mt-3 text-base font-extrabold"
        >
          {history.data.totalOrders === 1
            ? t("1 pedido")
            : t("{n} pedidos", { n: history.data.totalOrders })}
          {" · "}
          {t("Total vendido")}
          {": "}
          {money(history.data.totalSold)}
        </p>
      ) : null}
      {history.isPending && !history.data ? (
        <SkeletonRows count={5} />
      ) : history.isError && !history.data ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("Sin conexión con cocina.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void history.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : orders.length === 0 &&
        (history.data?.annulled.length ?? 0) === 0 ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("Sin pedidos en este periodo.")}
        </p>
      ) : (
        <>
          {orders.length > 0 ? (
            <GroupedReportOrders
              key={branch + "|" + range.from + "|" + range.to}
              orders={visibleOrders}
              dayLabel={dayLabel}
              onOpenOrder={(id) => detailMutation.mutate(id)}
            />
          ) : null}
          {orders.length > visibleOrders.length ? (
            <p className="mt-2 text-sm text-[var(--dim)]">
              {t("…y {n} pedidos más en este periodo.", {
                n: orders.length - visibleOrders.length,
              })}
            </p>
          ) : null}
          {history.data && history.data.annulled.length > 0 ? (
            <div className="mt-5">
              <h4 className="flex items-center gap-2 text-base font-extrabold">
                {t("Anulados automáticamente")}
                <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                  {history.data.annulled.length}
                </span>
              </h4>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {t(
                  "Pedidos que la cocina no aceptó en 2 horas: se anularon solos y ya no están en el tablero.",
                )}
              </p>
              <ul className="mt-2 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)]">
                {history.data.annulled.map((order) => (
                  <li key={order.id}>
                    <ReportOrderCompactRow
                      order={order}
                      onOpen={() => detailMutation.mutate(order.id)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
      {detailError ? (
        <p
          role="alert"
          className="mt-2 text-sm font-semibold text-[#b02a12]"
        >
          {detailError}
        </p>
      ) : null}
      {detailOrder ? (
        <AdminOrderDetailModal
          order={detailOrder}
          onClose={() => setDetailOrder(null)}
        />
      ) : null}
    </section>
  );
}

// ---------- Impresora térmica Bluetooth (sección «Impresoras») ----------
//
// La comanda de papel de UN pedido, armada con los textos ya
// traducidos de la app: el constructor ESC/POS (./printer) solo
// pone bytes. Las líneas se desglosan con el mismo ticketRows de
// la comanda en pantalla (los «sin…» separados, para gritarlos en
// el papel) y cada parte se traduce como en la hoja de imprimir
// del navegador.
function orderTicketData(
  order: Order,
  L: LangApi,
): OrderTicketData {
  const { t, lang } = L;
  const lines = order.lines.map((line) => {
    const { dish, rows, removals } = ticketRows(line);
    return {
      count: line.count,
      dish: translateTicketPart(lang, "dish", dish),
      details: rows.map(
        (row): [string, string] => [
          translateTicketPart(lang, "field", row.field),
          translateTicketPart(lang, "value", row.value),
        ],
      ),
      removals: removals.map((removal) =>
        translateTicketPart(lang, "value", removal.value),
      ),
    };
  });
  const whenLabel =
    order.pickupTime !== PICKUP_ASAP
      ? t("Recoger a las {time}", { time: order.pickupTime })
      : order.promisedAt
        ? t("Listo hacia las {time}", {
            time: clockTime(order.promisedAt, lang),
          })
        : t("Lo antes posible");
  const paymentLabel =
    order.paymentStatus === "pagado"
      ? t("Pagado en línea")
      : order.paymentStatus === "procesando"
        ? t("Pago en línea en proceso")
        : order.fulfillment === "sala"
          ? t("Pagar en sala")
          : order.fulfillment === "entrega"
            ? t("Pago al recibir")
            : t("Paga al recoger");
  const created = new Date(order.createdAt);
  const dateLabel =
    created.toLocaleDateString(localeFor(lang), {
      day: "numeric",
      month: "short",
    }) +
    " · " +
    clockTime(order.createdAt, lang);
  return {
    code: orderCodeLabel(order),
    branch: order.branch,
    fulfillment: order.fulfillment,
    deliveryMode: order.deliveryMode,
    whenLabel,
    lines,
    note: order.deliveryNotes,
    totalLabel:
      t("Total") + " " + money(order.total) + " · " + paymentLabel,
    dateLabel,
  };
}

function orderTicketStrings(L: LangApi) {
  const { t } = L;
  return {
    brand: "MARIACHI DELIVERY",
    eatHere: t("Comer aquí"),
    takeaway: t("Para llevar"),
    deliveryBasic: t("Delivery básico"),
    deliveryExpress: t("Delivery Exprés"),
    noteLabel: t("NOTAS"),
    totalLabel: t("Total"),
  };
}

// Imprime la comanda de un pedido en la impresora conectada.
// Devuelve el error (o null): quien llama decide cómo avisarlo —
// la impresión NUNCA bloquea el tablero, el sonido ni los avisos.
async function printOrderOnPrinter(
  order: Order,
  L: LangApi,
): Promise<string | null> {
  try {
    await printerManager.print(
      buildOrderTicket(
        orderTicketData(order, L),
        orderTicketStrings(L),
        loadPaperWidth(),
      ),
    );
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

// La sección «Impresoras»: conectar la térmica Bluetooth del
// restaurante en ESTE aparato, probarla con un ticket de prueba y
// dejar la impresión automática de comandas a punto. La conexión
// vive solo en este aparato (Web Bluetooth): si el navegador no
// trae la API (Safari de iPhone/iPad), el panel lo dice claro y
// guía hacia Bluefy o hacia un Android con Chrome, sin botones
// muertos.
function KitchenPrinters({ branch }: { branch: Branch }) {
  const L = useLang();
  const { t, lang } = L;
  const printer = usePrinterState();
  const [autoPrint, setAutoPrint] = useState<boolean>(() =>
    loadAutoPrint(),
  );
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(() =>
    loadPaperWidth(),
  );
  const [connectError, setConnectError] = useState("");
  const [notice, setNotice] = useState("");
  const [testBusy, setTestBusy] = useState(false);

  const connect = async () => {
    setConnectError("");
    setNotice("");
    try {
      await printerManager.connect();
    } catch (error) {
      setConnectError(
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  const printTest = async () => {
    setTestBusy(true);
    setNotice("");
    try {
      const now = new Date();
      const dateLabel =
        now.toLocaleDateString(localeFor(lang), {
          day: "numeric",
          month: "short",
        }) +
        " · " +
        now.toLocaleTimeString(localeFor(lang), {
          hour: "2-digit",
          minute: "2-digit",
        });
      await printerManager.print(
        buildTestTicket(
          branch,
          dateLabel,
          {
            brand: "MARIACHI DELIVERY",
            title: t("Impresión de prueba"),
            okLine: t(
              "Si lees esto completo, la impresora quedó lista.",
            ),
            sizesLabel: t("Tamaños de letra de la comanda:"),
            accentsLabel:
              "á é í ó ú ñ ¡ ¿ à è ê ë ç · " +
              t("Si algún acento sale raro, avísanos."),
            sampleCode: "C9D8E",
          },
          paperWidth,
        ),
      );
      setNotice(t("La impresión de prueba salió: revisa el papel."));
    } catch (error) {
      setConnectError(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setTestBusy(false);
    }
  };

  const toggleAutoPrint = (on: boolean) => {
    setAutoPrint(on);
    saveAutoPrint(on);
  };
  const chooseWidth = (width: PaperWidth) => {
    setPaperWidth(width);
    savePaperWidth(width);
  };

  const toggleRow = (
    <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
      <span>
        <span className="block text-base font-bold">
          {t("Imprimir comandas automáticamente")}
        </span>
        <span className="block text-xs font-medium text-[var(--dim)]">
          {t(
            "Cada pedido nuevo de esta sucursal sale en papel al entrar, sin tocar nada.",
          )}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={autoPrint}
        data-testid="printer-autoprint-toggle"
        data-on={autoPrint ? "true" : "false"}
        onClick={() => toggleAutoPrint(!autoPrint)}
        className={
          "flex h-9 w-16 shrink-0 items-center rounded-full px-1 transition-colors " +
          (autoPrint ? "bg-[#06c167]" : "bg-[#d8cfc4]")
        }
      >
        <span
          className={
            "h-7 w-7 rounded-full bg-white shadow transition-transform " +
            (autoPrint ? "translate-x-7" : "translate-x-0")
          }
        />
      </button>
    </div>
  );

  return (
    <section
      aria-label={t("Impresoras")}
      data-testid="printer-panel"
      className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--space-surface)] px-4 py-4"
    >
      <h3 className="text-lg font-extrabold">{t("Impresoras")}</h3>
      <p className="mt-0.5 text-sm font-medium text-[var(--dim)]">
        {t(
          "La impresora térmica Bluetooth se conecta en este aparato y las comandas salen en papel al entrar cada pedido.",
        )}
      </p>
      {printer.status === "unsupported" ? (
        <div
          data-testid="printer-guidance"
          className="mt-3 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]"
        >
          <p>
            {t(
              "Este navegador no puede hablar con impresoras Bluetooth: el Safari del iPhone y del iPad no trae esa función.",
            )}
          </p>
          <p className="mt-2">
            {t(
              "Para conectar la impresora, abre la cocina en la app Bluefy (en iPhone o iPad) o en un aparato Android con Chrome.",
            )}
          </p>
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span
              data-testid="printer-state"
              data-state={printer.status}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--space-surface-alt)] px-3 py-1.5 text-sm font-bold"
            >
              <span
                aria-hidden="true"
                className={
                  "h-2 w-2 shrink-0 rounded-full " +
                  (printer.status === "connected"
                    ? "bg-[#06c167]"
                    : printer.status === "connecting"
                      ? "bg-[#e8a33d]"
                      : "bg-[#d8cfc4]")
                }
              />
              {printer.status === "connected"
                ? t("Conectada")
                : printer.status === "connecting"
                  ? t("Conectando…")
                  : t("Sin conectar")}
            </span>
            {printer.status === "connected" && printer.deviceName ? (
              <span
                data-testid="printer-name"
                className="text-sm font-bold"
              >
                {printer.deviceName}
              </span>
            ) : null}
          </div>
          {connectError || printer.lastError ? (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
            >
              {connectError || printer.lastError}
            </p>
          ) : null}
          {notice ? (
            <p
              aria-live="polite"
              className="mt-3 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35]"
            >
              {notice}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {printer.status === "connected" ? (
              <>
                <button
                  type="button"
                  data-testid="printer-test-btn"
                  disabled={testBusy}
                  onClick={() => void printTest()}
                  className="min-h-12 rounded-full bg-[#a31621] px-5 font-bold text-white disabled:opacity-50"
                >
                  {t("Impresión de prueba")}
                </button>
                <button
                  type="button"
                  data-testid="printer-disconnect-btn"
                  onClick={() => printerManager.disconnect()}
                  className="min-h-12 rounded-full px-4 font-bold underline underline-offset-2"
                >
                  {t("Desconectar")}
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="printer-connect-btn"
                disabled={printer.status === "connecting"}
                onClick={() => void connect()}
                className="min-h-12 rounded-full bg-[#a31621] px-5 font-bold text-white disabled:opacity-50"
              >
                {t("Conectar impresora")}
              </button>
            )}
          </div>
          {toggleRow}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold">{t("Ancho del papel")}</span>
            {([58, 80] as PaperWidth[]).map((width) => (
              <button
                key={width}
                type="button"
                data-testid={"printer-width-" + width}
                aria-pressed={paperWidth === width}
                onClick={() => chooseWidth(width)}
                className={
                  "min-h-11 rounded-full px-4 font-bold " +
                  (paperWidth === width
                    ? "bg-black text-white"
                    : "bg-[var(--space-surface-alt)] text-[var(--dim)]")
                }
              >
                {width} mm
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs font-medium text-[var(--dim)]">
            {t(
              "La conexión queda guardada en este aparato: al volver a abrir Cocina, la app intenta reconectar sola.",
            )}
          </p>
        </>
      )}
    </section>
  );
}

function KitchenDisplay({
  branch,
  branchNotice,
}: {
  branch: Branch;
  branchNotice: string | null;
}) {
  const staffToken = loadStaffToken("cocina") ?? undefined;
  const { t, terr, lang } = useLang();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  // Sucursal fija de la cuenta (Etapa 2): con una cuenta de cocina
  // atada a una sucursal, el tablero entero — comandas,
  // disponibilidad, avisos push — trabaja en ESA sucursal, no en
  // la que la tienda tenga elegida. El admin nunca queda atado.
  const sessionQuery = useQuery({
    queryKey: ["staff-session", "cocina", staffToken ?? ""],
    queryFn: () => api.getStaffSession({ token: staffToken ?? "" }),
    enabled: !!staffToken,
    ...STAFF_CACHE,
  });
  const boundBranch: Branch | null =
    sessionQuery.data?.session?.role === "cocina" &&
    sessionQuery.data?.session?.branch &&
    (BRANCHES as readonly string[]).includes(
      sessionQuery.data.session.branch,
    )
      ? (sessionQuery.data.session.branch as Branch)
      : null;
  const effectiveBranch: Branch = boundBranch ?? branch;
  // Estado de la sucursal del tablero (pausa y «Modo ocupado»): lo
  // lee de los mismos ajustes públicos que usa la tienda, y las
  // acciones de cocina los escriben (setKitchenPaused/Busy).
  const branchSettingsQuery = useQuery({
    queryKey: ["branch-settings"],
    queryFn: () => api.getBranchSettings({}),
    refetchInterval: 15000,
    ...STAFF_CACHE,
  });
  const mySettings =
    branchSettingsQuery.data?.branches.find(
      (settings) => settings.branch === effectiveBranch,
    ) ?? null;
  const branchPaused = mySettings?.paused ?? false;
  const branchBusy = mySettings?.busy ?? false;
  // El aviso de «no recibiendo» para la sucursal efectiva: cuando
  // es la de la tienda, manda el que ya calcula la app; con
  // sucursal fija se calcula aquí con los mismos textos.
  const effectiveNotice: string | null = (() => {
    if (effectiveBranch === branch) return branchNotice;
    if (!mySettings) return null;
    const status = branchStatusAt(mySettings);
    if (status.state === "pausada") {
      return t("Esta sucursal está cerrada por el momento.");
    }
    if (status.state === "desactivada") {
      return t("Esta sucursal no está recibiendo pedidos por ahora.");
    }
    if (status.state === "fuera-de-horario") {
      return status.today.closed
        ? t("Hoy esta sucursal está cerrada.")
        : t(
            "Esta sucursal está fuera de su horario ahora (hoy abre {open}–{close}).",
            { open: status.today.open, close: status.today.close },
          );
    }
    return null;
  })();
  const [pauseConfirm, setPauseConfirm] = useState(false);
  const setPaused = useMutation({
    mutationFn: (paused: boolean) =>
      api.setKitchenPaused({ staffToken, branch: effectiveBranch, paused }),
    onSuccess: () => {
      setError("");
      setPauseConfirm(false);
      void queryClient.invalidateQueries({ queryKey: ["branch-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["menu"] });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se guardó el cambio. Vuelve a intentarlo."),
      );
    },
  });
  const setBusyMode = useMutation({
    mutationFn: (busy: boolean) =>
      api.setKitchenBusy({ staffToken, branch: effectiveBranch, busy }),
    onSuccess: () => {
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["branch-settings"] });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se guardó el cambio. Vuelve a intentarlo."),
      );
    },
  });
  // Estado de la conexión del tablero: el sondeo de cocina (cada
  // ~4 s) y los eventos en línea/fuera de línea del navegador. La
  // barra de estado lo muestra y, si cae con el tablero abierto,
  // una franja roja avisa hasta que vuelve — antes una falla de
  // sondeo no se veía en ninguna parte.
  const [browserOnline, setBrowserOnline] = useState(
    () => navigator.onLine,
  );
  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  // Pestañas del tablero en el teléfono (Nuevos / En preparación /
  // Listos para recoger) y el desplegable de Recogidos: en la
  // tableta las tres etapas trabajan lado a lado y Recogidos
  // vive al final, a un toque, fuera del flujo principal.
  const [boardTab, setBoardTab] = useState<0 | 1 | 2>(0);
  const [pickedUpOpen, setPickedUpOpen] = useState(false);
  const [printTarget, setPrintTarget] = useState<Order | null>(null);
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem("mariachi.kitchenSound") !== "off";
    } catch {
      return true;
    }
  });
  const [audioReady, setAudioReady] = useState<boolean>(() =>
    kitchenAudioReady(),
  );
  // El estado del contexto se sigue EN VIVO, no solo con el pulso
  // de 1 s de abajo: cuando un toque lo arma o el sistema lo
  // interrumpe (iPhone), el indicador y la banda de activación se
  // enteran en el momento en que pasa.
  useEffect(
    () =>
      subscribeKitchenAudioState(() => setAudioReady(kitchenAudioReady())),
    [],
  );
  // El sonido de aviso elegido por el dueño: ajuste del servidor
  // (lo edita la sección KitchenSoundSettings de este mismo
  // tablero), compartido por todos los aparatos de cocina. El ciclo
  // de aviso suena ESTA elección, no un timbre fijo.
  const soundSettings = useQuery({
    queryKey: ["kitchen-sound"],
    queryFn: () => api.getKitchenSound({ staffToken }),
    ...STAFF_CACHE,
  });
  const soundChoice: KitchenSoundKey =
    soundSettings.data?.sound.sound ?? "fuerte";
  const soundCustomUrl = soundSettings.data?.sound.customUrl ?? null;
  // ¿La pantalla está mantenida encendida por el bloqueo de vigilia
  // (Wake Lock)? Sin él, la tablet se duerme a los pocos minutos, la
  // página queda suspendida y ningún aviso puede sonar ni verse: una
  // página web no puede encender una pantalla ya apagada, solo evitar
  // que se apague mientras el tablero está abierto.
  const [wakeLockOn, setWakeLockOn] = useState(false);
  // Pedidos nuevos que el personal todavía no atiende: suena el timbre
  // y se muestra el aviso a pantalla completa hasta que tocan la
  // pantalla, como en la tablet de Uber Eats.
  const [alertOrders, setAlertOrders] = useState<Order[]>([]);
  // Las secciones de la cocina, con su menú lateral como el del
  // Portal (tres rayitas en el teléfono, barra fija en la tablet):
  // «Pedidos» (SOLO el tablero de comandas), «Disponibilidad del
  // menú» (apagar lo que se acabó en esta sucursal, por hoy o hasta
  // reactivarlo), «Sonido y avisos» (el timbre a elegir, el sonido
  // propio y los avisos con pantalla bloqueada), «Impresoras» (la
  // térmica Bluetooth de este aparato y su impresión automática) e
  // «Historial» (los pedidos de la sucursal por día, semana, mes o
  // rango libre, solo consulta). Cada cosa en su pantalla: el tablero ya no
  // carga con los ajustes encima. Al entrar a Cocina se abre
  // siempre en «Pedidos». `notice` muestra el resultado de cada
  // cambio de disponibilidad.
  const [section, setSection] = useState<
    "pedidos" | "disponibilidad" | "sonido" | "historial" | "impresoras"
  >("pedidos");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notice, setNotice] = useState("");
  // La tecla Escape cierra el cajón lateral del teléfono, como en
  // el Portal.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);
  // Estados de cambio de artículo ya vistos por línea (pedido:línea
  // → estado): cuando una línea pasa de «esperando respuesta» a
  // aceptada/rechazada, la cocina se entera con el timbre fuerte y
  // la voz, además del aviso push. La primera carga solo anota.
  const swapStatesRef = useRef<Map<string, string> | null>(null);
  // Avisos hablados de entregas exprés: el rastreador anota el
  // estado exprés de cada pedido entre un refresco del tablero y
  // el siguiente, y solo avisa en los CAMBIOS (ya viene el
  // repartidor / el socio canceló y se busca otro). El aviso suena,
  // se dice en voz alta y queda unos segundos en una banda
  // visible (`expressBanner`).
  const expressTrackerRef = useRef<ExpressAnnouncementTracker | null>(null);
  // Llegada del repartidor exprés a la sucursal: suena UNA vez
  // por viaje (timbre corto propio, sin voz) y la banda lo dice.
  const expressImminentRef = useRef<ExpressImminentTracker | null>(null);
  const [expressBanner, setExpressBanner] = useState<{
    text: string;
    warn: boolean;
  } | null>(null);
  const expressBannerTimerRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  // Identificadores ya vistos: la primera carga del tablero no cuenta
  // como «pedidos nuevos» (son los que ya estaban esperando), SALVO
  // los que llegaron hace pocos minutos: si la tablet estaba dormida
  // o en otra vista cuando entró el pedido, al abrir el tablero ese
  // pedido sigue siendo nuevo para la cocina y debe avisar igual.
  const seenIdsRef = useRef<Set<number> | null>(null);

  const kitchen = useQuery({
    queryKey: ["kitchen", effectiveBranch],
    queryFn: () =>
      api.listKitchenOrders({
        staffToken,
        branch: effectiveBranch,
        limit: 100,
      }),
    // Reintento corto (1 en vez de los 3 de siempre): el sondeo
    // corre cada 4 s, así que una falla se ve en el indicador de
    // conexión en pocos segundos en vez de esconderse tras los
    // reintentos silenciosos.
    retry: 1,
    refetchInterval: 4000,
    // El sondeo sigue aunque la ventana pierda el foco un momento:
    // la detección de pedidos nuevos no espera a que vuelvan a tocar.
    refetchIntervalInBackground: true,
    // Caché larga y datos anteriores al cambiar de sucursal: al
    // volver a la pestaña el tablero pinta al instante y el sondeo
    // lo actualiza por detrás, sin pantalla de carga.
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  // Los repartidores del restaurante, para asignar las entregas
  // desde la propia tarjeta de cocina.
  const couriersQuery = useQuery({
    queryKey: ["couriers"],
    queryFn: () => api.listCouriers({ staffToken }),
    ...STAFF_CACHE,
  });
  const couriers = useMemo(
    () => couriersQuery.data?.couriers ?? [],
    [couriersQuery.data],
  );
  const orders = useMemo(
    () => kitchen.data?.orders ?? [],
    [kitchen.data],
  );
  // Foto del repartidor exprés por pedido (solo cocina): la
  // tarjeta y la comanda la pintan; el aviso de llegada la observa.
  const expressTrackingByOrder = useMemo(() => {
    const map = new Map<number, ExpressTrackingData>();
    for (const entry of kitchen.data?.expressTracking ?? []) {
      map.set(entry.orderId, entry);
    }
    return map;
  }, [kitchen.data]);
  // La conexión está viva si el navegador dice que hay red y el
  // último sondeo de cocina no terminó en error: cada sondeo
  // exitoso mueve dataUpdatedAt por encima de errorUpdatedAt y
  // cada falla hace lo contrario.
  const connectionOnline =
    browserOnline &&
    (kitchen.errorUpdatedAt === 0 ||
      kitchen.dataUpdatedAt >= kitchen.errorUpdatedAt);

  // El reloj del tablero: los tiempos de espera se actualizan solos.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(timer);
  }, []);

  // Detección de pedidos nuevos al refrescar el tablero.
  useEffect(() => {
    if (!kitchen.data) return;
    if (seenIdsRef.current === null) {
      seenIdsRef.current = new Set(orders.map((order) => order.id));
      // Primera carga: avisan solo los pedidos sin aceptar que
      // llegaron hace menos de 15 minutos (p. ej. mientras la tablet
      // dormía o el tablero estaba cerrado). Los más viejos ya están
      // a la vista en la columna «Nuevos», sin aviso a pantalla
      // completa.
      const cutoff = Date.now() - 15 * 60 * 1000;
      const recent = orders.filter(
        (order) =>
          order.stage === 0 &&
          new Date(order.createdAt).getTime() >= cutoff,
      );
      if (recent.length > 0) setAlertOrders(recent);
      return;
    }
    const seen = seenIdsRef.current;
    const fresh = orders.filter(
      (order) => order.stage === 0 && !seen.has(order.id),
    );
    for (const order of orders) seen.add(order.id);
    if (fresh.length > 0) {
      setAlertOrders((previous) => [
        ...previous,
        ...fresh.filter(
          (order) => !previous.some((alert) => alert.id === order.id),
        ),
      ]);
    }
  }, [kitchen.data, orders]);

  // Impresión automática de comandas en la térmica Bluetooth: el
  // mismo camino de detección de pedidos nuevos que el timbre.
  // Cada pedido nuevo de la sucursal se marca «atendido» por la
  // impresora UNA sola vez — guardado en este aparato, para que
  // una recarga no reimprima el tablero — y sale en papel solo si
  // la impresora está conectada y el interruptor de la sección
  // «Impresoras» está encendido. Una falla deja una banda discreta
  // en «Pedidos»: la impresión nunca frena el tablero, el sonido
  // ni los avisos push.
  const langApi = useLang();
  const printerStateForBoard = usePrinterState();
  const [printWarning, setPrintWarning] = useState("");
  const printHandledRef = useRef<Set<number> | null>(null);
  // Reconexión silenciosa al abrir Cocina: si este aparato ya
  // tenía una impresora concedida, se intenta conectar sola.
  useEffect(() => {
    void printerManager.tryReconnect();
  }, []);
  useEffect(() => {
    if (!kitchen.data) return;
    if (printHandledRef.current === null) {
      printHandledRef.current = new Set(loadPrintedIds());
      const handled = printHandledRef.current;
      // Primera carga: como el aviso a pantalla completa, solo
      // cuentan como nuevos los sin aceptar de hace <15 minutos;
      // el resto del tablero ya estaba a la vista y no se imprime.
      const cutoff = Date.now() - 15 * 60 * 1000;
      for (const order of orders) {
        const isRecentNew =
          order.stage === 0 &&
          new Date(order.createdAt).getTime() >= cutoff;
        if (!isRecentNew) handled.add(order.id);
      }
      savePrintedIds([...handled]);
    }
    const handled = printHandledRef.current;
    const fresh = orders.filter(
      (order) => order.stage === 0 && !handled.has(order.id),
    );
    if (fresh.length === 0) return;
    for (const order of fresh) handled.add(order.id);
    savePrintedIds([...handled]);
    if (printerStateForBoard.status !== "connected" || !loadAutoPrint()) {
      return;
    }
    let cancelled = false;
    void (async () => {
      for (const order of fresh) {
        const printError = await printOrderOnPrinter(order, langApi);
        if (cancelled) return;
        if (printError) {
          setPrintWarning(
            t("No se pudo imprimir la comanda del pedido {code}.", {
              code: orderCodeLabel(order),
            }),
          );
          return;
        }
      }
      setPrintWarning("");
    })();
    return () => {
      cancelled = true;
    };
    // langApi cambia de identidad con el idioma: no debe
    // re-disparar la impresión; los pedidos frescos ya quedaron
    // marcados arriba y el efecto solo corre por datos nuevos o
    // por el cambio de conexión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kitchen.data, orders, printerStateForBoard.status]);
  // Impresión manual desde la comanda (botón «Imprimir en la
  // impresora» de la vista de detalle): imprime ese pedido al
  // momento, salga o no por la vía automática.
  const printViaBluetooth = (order: Order) => {
    void (async () => {
      const printError = await printOrderOnPrinter(order, langApi);
      setPrintWarning(
        printError
          ? t("No se pudo imprimir la comanda del pedido {code}.", {
              code: orderCodeLabel(order),
            })
          : "",
      );
    })();
  };

  // Avisos de entregas exprés al refrescar el tablero: cuando el
  // estado de una entrega cambia (ya viene el repartidor, o el
  // socio canceló y la app busca otro), suena el timbre del
  // repartidor, la cocina lo DICE en voz alta en el idioma de la
  // app y la banda visible lo muestra unos segundos. El
  // interruptor de sonido del tablero manda también sobre estos
  // avisos: silenciado el tablero, no suenan ni se dicen (la banda
  // sí se ve). La primera carga no anuncia nada: el rastreador
  // solo anota el estado en que ya estaban los pedidos.
  useEffect(() => {
    if (!kitchen.data) return;
    if (!expressTrackerRef.current) {
      expressTrackerRef.current = new ExpressAnnouncementTracker();
    }
    const tracker = expressTrackerRef.current;
    for (const order of orders) {
      if (order.deliveryMode !== "expres") continue;
      const kind = tracker.observe(order.id, order.expressStatus);
      if (!kind) continue;
      // El aviso se refiere al pedido por su código público; la
      // voz lo deletrea («C 9 D 8 E») para que se entienda letra
      // por letra, y la banda visual lo muestra normal.
      const label = orderCodeLabel(order);
      const spokenLabel = order.code
        ? spellOrderCode(order.code)
        : String(order.id);
      const text =
        kind === "courier_coming"
          ? t("Ya viene el repartidor del pedido {code}", {
              code: label,
            })
          : kind === "another_courier_coming"
            ? t("Ya viene otro repartidor del pedido {code}", {
                code: label,
              })
            : t(
                "El repartidor canceló el pedido {code}, buscando otro repartidor",
                { code: label },
              );
      const spokenText =
        kind === "courier_coming"
          ? t("Ya viene el repartidor del pedido {code}", {
              code: spokenLabel,
            })
          : kind === "another_courier_coming"
            ? t("Ya viene otro repartidor del pedido {code}", {
                code: spokenLabel,
              })
            : t(
                "El repartidor canceló el pedido {code}, buscando otro repartidor",
                { code: spokenLabel },
              );
      setExpressBanner({ text, warn: kind === "courier_canceled" });
      if (expressBannerTimerRef.current) {
        clearTimeout(expressBannerTimerRef.current);
      }
      expressBannerTimerRef.current = setTimeout(
        () => setExpressBanner(null),
        12000,
      );
      if (soundOn) {
        const audio = unlockKitchenAudio();
        if (audio) playCourierChime(audio);
        speakKitchenAnnouncement(spokenText, lang);
      }
    }
  }, [kitchen.data, orders, soundOn, t, lang]);

  // Llegada del repartidor exprés a la sucursal: cuando el socio
  // marca el viaje «inminente» en el tramo de RECOGIDA (su señal
  // GPS de ~80 m; no expone un «llegó» separado), la banda avisa
  // con el código del pedido y suena el timbre corto de llegada,
  // una sola vez por viaje. La inminencia del tramo de entrega
  // (hacia el cliente) NO avisa aquí. Sin voz: es un aviso de
  // empacar y entregar la bolsa, no un anuncio hablado.
  useEffect(() => {
    if (!kitchen.data) return;
    if (!expressImminentRef.current) {
      expressImminentRef.current = new ExpressImminentTracker();
    }
    const tracker = expressImminentRef.current;
    for (const entry of kitchen.data.expressTracking ?? []) {
      const fired = tracker.observe(entry.deliveryId, entry.imminentLeg);
      if (!fired) continue;
      const order = orders.find((o) => o.id === entry.orderId);
      if (!order) continue;
      setExpressBanner({
        text: t("El repartidor llegó por el pedido {code}", {
          code: orderCodeLabel(order),
        }),
        warn: false,
      });
      if (expressBannerTimerRef.current) {
        clearTimeout(expressBannerTimerRef.current);
      }
      expressBannerTimerRef.current = setTimeout(
        () => setExpressBanner(null),
        12000,
      );
      if (soundOn) {
        const audio = unlockKitchenAudio();
        if (audio) playExpressImminentChime(audio);
      }
    }
  }, [kitchen.data, orders, soundOn, t]);

  // Respuestas del cliente a los cambios de artículo: cuando una
  // línea en espera pasa a aceptada o rechazada entre un refresco y
  // el siguiente, suena el timbre fuerte y la voz lo dice (si el
  // sonido del tablero está activado); la comanda muestra el detalle
  // en la propia línea. La primera carga solo anota los estados.
  useEffect(() => {
    if (!kitchen.data) return;
    if (swapStatesRef.current === null) {
      const seed = new Map<string, string>();
      for (const order of orders) {
        order.lines.forEach((line, index) => {
          if (line.swap) {
            seed.set(order.id + ":" + index, line.swap.state);
          }
        });
      }
      swapStatesRef.current = seed;
      return;
    }
    const seen = swapStatesRef.current;
    for (const order of orders) {
      order.lines.forEach((line, index) => {
        if (!line.swap) return;
        const key = order.id + ":" + index;
        const previous = seen.get(key);
        seen.set(key, line.swap.state);
        if (previous !== "offered") return;
        if (
          line.swap.state !== "accepted" &&
          line.swap.state !== "rejected"
        ) {
          return;
        }
        // Igual que los avisos exprés: banda con el código del
        // pedido y voz que lo deletrea.
        const label = orderCodeLabel(order);
        const spokenLabel = order.code
          ? spellOrderCode(order.code)
          : String(order.id);
        const text =
          line.swap.state === "accepted"
            ? t("El cliente aceptó el cambio del pedido {code}", {
                code: label,
              })
            : t(
                "El cliente pidió ayuda o reembolso en el pedido {code}",
                { code: label },
              );
        const spokenText =
          line.swap.state === "accepted"
            ? t("El cliente aceptó el cambio del pedido {code}", {
                code: spokenLabel,
              })
            : t(
                "El cliente pidió ayuda o reembolso en el pedido {code}",
                { code: spokenLabel },
              );
        setExpressBanner({
          text,
          warn: line.swap.state === "rejected",
        });
        if (expressBannerTimerRef.current) {
          clearTimeout(expressBannerTimerRef.current);
        }
        expressBannerTimerRef.current = setTimeout(
          () => setExpressBanner(null),
          12000,
        );
        if (soundOn) {
          const audio = unlockKitchenAudio();
          if (audio) playKitchenChime(audio);
          speakKitchenAnnouncement(spokenText, lang);
        }
      });
    }
  }, [kitchen.data, orders, soundOn, t, lang]);

  useEffect(() => {
    return () => {
      if (expressBannerTimerRef.current) {
        clearTimeout(expressBannerTimerRef.current);
      }
    };
  }, []);

  // Si un pedido del aviso ya se aceptó (desde otra pantalla), sale
  // del aviso solo.
  useEffect(() => {
    setAlertOrders((previous) =>
      previous.filter((alert) =>
        orders.some(
          (order) => order.id === alert.id && order.stage === 0,
        ),
      ),
    );
  }, [orders]);

  const unlockAudio = () => {
    // El contexto es compartido por toda la app (ver
    // unlockKitchenAudio): cualquier toque en cualquier pantalla ya
    // lo desbloqueó; aquí solo se sincroniza el indicador.
    if (unlockKitchenAudio()) setAudioReady(kitchenAudioReady());
  };

  // La banda roja de activación: su toque ES el gesto que el
  // navegador exige, así que reanuda el contexto dentro del propio
  // toque y, como confirmación, suena el aviso elegido una vez —
  // el personal OYE que la cocina ya quedó armada (y si el sonido
  // elegido es el archivo propio, ese toque también lo deja listo
  // en iPhone, donde un <audio> tampoco suena sin gesto previo).
  const activateSound = () => {
    const audio = unlockKitchenAudio();
    setAudioReady(kitchenAudioReady());
    playKitchenAlertSound(audio, soundChoice, soundCustomUrl);
  };

  // «Probar sonido» (sección «Sonido y avisos»): suena el aviso
  // elegido con el mismo motivo completo y la misma cadena de
  // volumen que usa un pedido nuevo de verdad — no la vista previa
  // corta del selector — para que el personal compruebe el volumen
  // real del aparato. Es un gesto explícito de prueba: suena
  // aunque el interruptor de silencio del aparato esté apagado.
  const testSound = () => {
    const audio = unlockKitchenAudio();
    setAudioReady(kitchenAudioReady());
    playKitchenAlertSound(audio, soundChoice, soundCustomUrl);
  };

  // El estado del sonido se sincroniza solo: el contexto compartido
  // puede desbloquearse con un toque fuera del tablero (la app lo
  // reanuda con cualquier toque) y el sistema puede suspenderlo al
  // bloquear la tablet; este pulso refleja el estado real y, si hay
  // un aviso sin atender, reintenta reanudarlo.
  useEffect(() => {
    const timer = setInterval(() => {
      if (alertOrders.length > 0) unlockKitchenAudio();
      setAudioReady(kitchenAudioReady());
    }, 1000);
    return () => clearInterval(timer);
  }, [alertOrders.length]);

  // Pantalla siempre encendida mientras el tablero está abierto
  // (Screen Wake Lock): la tablet de cocina no se duerme, el sondeo
  // no se suspende y el aviso de pedido nuevo se ve y se oye en
  // cuanto entra. El sistema suelta el bloqueo al ocultar la página;
  // al volver a mostrarla se pide otra vez. Sin soporte del
  // navegador, el tablero funciona igual, sin esta garantía.
  useEffect(() => {
    let sentinel: WakeLockSentinelLike | null = null;
    let disposed = false;
    const request = async () => {
      try {
        const wakeLock = (
          navigator as Navigator & {
            wakeLock?: {
              request: (
                type: "screen",
              ) => Promise<WakeLockSentinelLike>;
            };
          }
        ).wakeLock;
        if (!wakeLock) return;
        sentinel = await wakeLock.request("screen");
        if (disposed) {
          void sentinel.release().catch(() => {});
          return;
        }
        setWakeLockOn(true);
        sentinel.addEventListener("release", () => setWakeLockOn(false));
      } catch {
        setWakeLockOn(false);
      }
    };
    void request();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void request();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, []);

  // El aviso se repite mientras haya un pedido sin atender, con el
  // sonido ELEGIDO por el dueño (el timbre de siempre, otro de la
  // app o su archivo propio). Si el contexto sigue sin poder sonar
  // (nadie ha tocado la pantalla), el ciclo no programa nada — los
  // tonos quedarían en cola — pero la banda roja de activación late
  // en pantalla: el aviso nunca falla en silencio.
  const alertActive = alertOrders.length > 0;
  useEffect(() => {
    if (!alertActive || !soundOn) return;
    const audio = unlockKitchenAudio();
    playKitchenAlertSound(audio, soundChoice, soundCustomUrl);
    try {
      navigator.vibrate?.([220, 110, 220]);
    } catch {
      // Sin vibración disponible: el timbre y el aviso visual siguen.
    }
    const timer = setInterval(() => {
      const current = unlockKitchenAudio();
      playKitchenAlertSound(current, soundChoice, soundCustomUrl);
    }, 4000);
    return () => clearInterval(timer);
  }, [alertActive, soundOn, audioReady, soundChoice, soundCustomUrl]);

  const toggleSound = () => {
    unlockAudio();
    setSoundOn((previous) => {
      const next = !previous;
      try {
        localStorage.setItem("mariachi.kitchenSound", next ? "on" : "off");
      } catch {
        // Sin almacenamiento: el interruptor vale por esta sesión.
      }
      return next;
    });
  };

  const accept = useMutation({
    mutationFn: (input: { order: Order; minutes?: number }) =>
      api.acceptOrder({
        staffToken,
        id: input.order.id,
        minutes: input.minutes,
      }),
    onSuccess: (_data, input) => {
      setError("");
      setAlertOrders((previous) =>
        previous.filter((alert) => alert.id !== input.order.id),
      );
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se guardó el cambio. Vuelve a intentarlo."),
      );
    },
  });

  const markReady = useMutation({
    mutationFn: (order: Order) => api.markOrderReady({ staffToken, id: order.id }),
    onSuccess: () => {
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se guardó el cambio. Vuelve a intentarlo."),
      );
    },
  });

  // Dar más tiempo a un pedido en preparación: suma los minutos
  // a la hora prometida y el seguimiento del cliente muestra la
  // hora nueva en su próximo sondeo.
  const extend = useMutation({
    mutationFn: (input: { order: Order; minutes: number }) =>
      api.extendOrderTime({
        staffToken,
        id: input.order.id,
        minutes: input.minutes as 5 | 10 | 15,
      }),
    onSuccess: () => {
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se guardó el cambio. Vuelve a intentarlo."),
      );
    },
  });

  // Recogida de UN toque (rediseño 2026-12-02): la vista ya no
  // pide el número de la comanda; el servidor lo sigue validando
  // cuando un cliente lo manda, pero aquí no se envía.
  const markPickedUp = useMutation({
    mutationFn: (order: Order) =>
      api.markOrderPickedUp({
        staffToken,
        id: order.id,
      }),
    onSuccess: () => {
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se guardó el cambio. Vuelve a intentarlo."),
      );
    },
  });

  const assign = useMutation({
    mutationFn: (input: { order: Order; courierId: number }) =>
      api.assignDelivery({
        staffToken,
        orderId: input.order.id,
        courierId: input.courierId,
      }),
    onSuccess: () => {
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
      void queryClient.invalidateQueries({
        queryKey: ["available-deliveries"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["courier-deliveries"],
      });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se pudo asignar el repartidor. Vuelve a intentarlo."),
      );
    },
  });

  const markPrinted = useMutation({
    mutationFn: (order: Order) => api.markOrderPrinted({ staffToken, id: order.id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
    },
    // Registrar la impresión es secundario: si falla, la comanda ya
    // está abierta y no se molesta al personal con un aviso.
    onError: () => {},
  });

  const openPrint = (order: Order) => {
    setPrintTarget(order);
    markPrinted.mutate(order);
  };

  const actionBusy =
    accept.isPending ||
    markReady.isPending ||
    extend.isPending ||
    markPickedUp.isPending ||
    assign.isPending;
  // La pantalla de pedido nuevo anuncia el pedido sin atender
  // MÁS ANTIGUO de la cola (rediseño 2026-12-02): se atiende de
  // uno en uno, en orden de llegada, como en Uber Eats.
  const alertHeadline = alertOrders[0];
  // Vista de detalle de UN pedido (rediseño 2026-12-02): la
  // tarjeta resumen que se toca — o la pantalla de pedido nuevo
  // al atenderla — abre aquí la comanda completa de ese pedido.
  const [detailOrderId, setDetailOrderId] = useState<number | null>(
    null,
  );
  const detailOrder =
    detailOrderId != null
      ? (orders.find((order) => order.id === detailOrderId) ?? null)
      : null;
  // La tecla Escape cierra la vista de detalle, como en el Portal.
  useEffect(() => {
    if (detailOrderId == null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDetailOrderId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detailOrderId]);
  // Atender la pantalla de pedido nuevo: sale SOLO ese pedido de
  // la cola de avisos y se abre su detalle; los demás quedan en
  // cola — el timbre sigue sonando — y al cerrar el detalle la
  // pantalla roja vuelve por el siguiente.
  const attendAlert = () => {
    unlockAudio();
    if (!alertHeadline) return;
    setAlertOrders((previous) =>
      previous.filter((alert) => alert.id !== alertHeadline.id),
    );
    setDetailOrderId(alertHeadline.id);
  };

  // ---------- Navegación por secciones, como la del Portal ----------
  const goSection = (
    next:
      | "pedidos"
      | "disponibilidad"
      | "sonido"
      | "historial"
      | "impresoras",
  ) => {
    setSection(next);
    setNotice("");
    setDrawerOpen(false);
    // La vista de detalle pertenece al tablero: al cambiar de
    // sección se cierra, para que no quede flotando sobre la
    // disponibilidad o los ajustes (rediseño 2026-12-02).
    setDetailOrderId(null);
  };
  const sectionTitle =
    section === "pedidos"
      ? "Pedidos"
      : section === "disponibilidad"
        ? "Disponibilidad del menú"
        : section === "historial"
          ? "Historial"
          : section === "impresoras"
            ? "Impresoras"
            : "Sonido y avisos";
  const navItemClass = (isActive: boolean) =>
    "flex min-h-12 w-full items-center gap-4 rounded-lg px-3 text-left text-[15px] " +
    (isActive
      ? "bg-[#ededed] font-semibold text-[var(--text)]"
      : "text-[#4d4d4d] hover:bg-[#f6f6f6]");
  // La misma lista de secciones sirve para la barra lateral de la
  // tablet y para el cajón del teléfono.
  const renderKitchenNav = () => (
    <nav aria-label={t("Secciones de la cocina")}>
      <ul className="space-y-1">
        <li>
          <button
            type="button"
            onClick={() => goSection("pedidos")}
            aria-current={section === "pedidos" ? "page" : undefined}
            className={navItemClass(section === "pedidos")}
          >
            <PortalNavIcon>{PORTAL_ICON_RECEIPT}</PortalNavIcon>
            {t("Pedidos")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={() => goSection("disponibilidad")}
            aria-current={section === "disponibilidad" ? "page" : undefined}
            className={navItemClass(section === "disponibilidad")}
          >
            <PortalNavIcon>{PORTAL_ICON_UTENSILS}</PortalNavIcon>
            {t("Disponibilidad del menú")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={() => goSection("sonido")}
            aria-current={section === "sonido" ? "page" : undefined}
            className={navItemClass(section === "sonido")}
          >
            <PortalNavIcon>
              <path d="M11 5L6.5 9H3v6h3.5L11 19z" />
              <path d="M15 9.5a4 4 0 0 1 0 5M17.5 7a7.5 7.5 0 0 1 0 10" />
            </PortalNavIcon>
            {t("Sonido y avisos")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={() => goSection("impresoras")}
            aria-current={section === "impresoras" ? "page" : undefined}
            className={navItemClass(section === "impresoras")}
          >
            <PortalNavIcon>
              <path d="M6 9V3h12v6" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <path d="M6 14h12v7H6z" />
            </PortalNavIcon>
            {t("Impresoras")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={() => goSection("historial")}
            aria-current={section === "historial" ? "page" : undefined}
            className={navItemClass(section === "historial")}
          >
            <PortalNavIcon>
              <circle cx="12" cy="12" r="8.5" />
              <path d="M12 7.5V12l3 2" />
            </PortalNavIcon>
            {t("Historial")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={openServingBoard}
            className={navItemClass(false)}
          >
            <PortalNavIcon>{PORTAL_ICON_TV}</PortalNavIcon>
            {t("Pantalla TV")}
          </button>
        </li>
      </ul>
    </nav>
  );
  // El estado del sonido (el puntito con su texto) y la banda roja
  // de activación. Viven en «Pedidos» SIEMPRE — la activación nunca
  // queda escondida dentro del menú — y también en «Sonido y
  // avisos», como parte del estado de esa pantalla. Como solo una
  // sección se pinta a la vez, nunca hay dos copias en el DOM.
  const soundChipEl = soundOn ? (
        <p
          data-testid="kitchen-sound-chip"
          data-audio-state={audioReady ? "running" : "not-running"}
          className="mt-3 flex items-center gap-2 text-sm font-semibold text-[var(--dim)]"
        >
          <span
            className={
              "h-2 w-2 shrink-0 rounded-full " +
              (audioReady ? "bg-[#06c167]" : "bg-[#d8cfc4]")
            }
            aria-hidden="true"
          />
          {audioReady ? t("Sonido activado") : t("Sonido sin activar")}
        </p>
  ) : null;
  const soundBannerEl = soundOn && !audioReady ? (
        <button
          type="button"
          data-testid="kitchen-sound-activate"
          data-pulsing={alertActive ? "true" : "false"}
          onClick={activateSound}
          className={
            "mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#a31621] px-4 text-lg font-extrabold text-white " +
            (alertActive ? "kitchen-sound-alert" : "")
          }
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11 5L6.5 9H3v6h3.5L11 19z" />
            <path d="M15 9.5a4 4 0 0 1 0 5M17.5 7a7.5 7.5 0 0 1 0 10" />
          </svg>
          {t("Toca aquí para activar el sonido")}
        </button>
  ) : null;
  const soundStateBlock = (
    <>
      {soundChipEl}
      {soundBannerEl}
    </>
  );
  // La barra de estado de «Pedidos»: la sucursal, la conexión en
  // vivo, el estado del sonido (su propio puntito, con el mismo
  // testid de siempre) y si la sucursal está recibiendo pedidos —
  // la pastilla sale de los mismos ajustes que pintan el aviso
  // ámbar de abajo (pausada, desactivada o fuera de horario = no
  // recibiendo), así que nunca se contradicen.
  const statusBar = (
    <div
      data-testid="kitchen-status-bar"
      className="mt-3 flex flex-wrap items-center gap-2"
    >
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--space-surface-alt)] px-3 py-1.5 text-sm font-bold">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 21s-7-5.5-7-11a7 7 0 1 1 14 0c0 5.5-7 11-7 11z" />
          <circle cx="12" cy="10" r="2.6" />
        </svg>
        {effectiveBranch}
      </span>
      <span
        data-testid="kitchen-connection"
        data-state={connectionOnline ? "online" : "offline"}
        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--space-surface-alt)] px-3 py-1.5 text-sm font-bold"
      >
        <span
          className={
            "h-2 w-2 shrink-0 rounded-full " +
            (connectionOnline ? "bg-[#06c167]" : "bg-[#d92d20]")
          }
          aria-hidden="true"
        />
        {connectionOnline ? t("En línea") : t("Sin conexión")}
      </span>
      <span
        data-testid="kitchen-sound-chip"
        data-audio-state={audioReady ? "running" : "not-running"}
        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--space-surface-alt)] px-3 py-1.5 text-sm font-bold"
      >
        <span
          className={
            "h-2 w-2 shrink-0 rounded-full " +
            (soundOn && audioReady ? "bg-[#06c167]" : "bg-[#d8cfc4]")
          }
          aria-hidden="true"
        />
        {!soundOn
          ? t("Sonido silenciado")
          : audioReady
            ? t("Sonido activado")
            : t("Sonido sin activar")}
      </span>
      <span
        data-testid="kitchen-receiving"
        data-receiving={effectiveNotice == null ? "true" : "false"}
        className={
          "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold " +
          (effectiveNotice == null
            ? "bg-[#e8f7ee] text-[#0d6e35]"
            : "bg-[#fdf3e3] text-[#8a5a00]")
        }
      >
        <span
          className={
            "h-2 w-2 shrink-0 rounded-full " +
            (effectiveNotice == null ? "bg-[#06c167]" : "bg-[#e8a33d]")
          }
          aria-hidden="true"
        />
        {effectiveNotice == null
          ? t("Recibiendo pedidos")
          : t("Pedidos en pausa")}
      </span>
      {branchBusy ? (
        <span
          data-testid="kitchen-busy-chip"
          className="inline-flex items-center gap-1.5 rounded-full bg-[#fdf3e3] px-3 py-1.5 text-sm font-bold text-[#8a5a00]"
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-[#e8a33d]"
            aria-hidden="true"
          />
          {t("Modo ocupado")}
        </span>
      ) : null}
    </div>
  );
  // Controles de la sucursal desde la cocina (Etapa 2): pausar /
  // reanudar los pedidos nuevos (con confirmación: pausar corta la
  // entrada de pedidos) y el «Modo ocupado» (la cocina propone 30
  // minutos por defecto al aceptar). Los pedidos ya aceptados no
  // se tocan: siguen su curso aunque la sucursal esté en pausa.
  const branchControls = (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {branchPaused ? (
        <button
          type="button"
          data-testid="kitchen-resume-btn"
          disabled={setPaused.isPending}
          onClick={() => setPaused.mutate(false)}
          className="min-h-11 rounded-full bg-[#06c167] px-4 font-bold text-white disabled:opacity-50"
        >
          {t("Reanudar pedidos")}
        </button>
      ) : pauseConfirm ? (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-[#8a5a00]">
            {t("¿Pausar los pedidos nuevos de esta sucursal?")}
          </span>
          <button
            type="button"
            data-testid="kitchen-pause-confirm"
            disabled={setPaused.isPending}
            onClick={() => setPaused.mutate(true)}
            className="min-h-11 rounded-full bg-[#b02a12] px-4 font-bold text-white disabled:opacity-50"
          >
            {t("Sí, pausar")}
          </button>
          <button
            type="button"
            onClick={() => setPauseConfirm(false)}
            className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-bold"
          >
            {t("Cancelar")}
          </button>
        </span>
      ) : (
        <button
          type="button"
          data-testid="kitchen-pause-btn"
          onClick={() => setPauseConfirm(true)}
          className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-bold"
        >
          {t("Pausar pedidos")}
        </button>
      )}
      <button
        type="button"
        data-testid="kitchen-busy-toggle"
        aria-pressed={branchBusy}
        disabled={setBusyMode.isPending}
        onClick={() => setBusyMode.mutate(!branchBusy)}
        className={
          "min-h-11 rounded-full px-4 font-bold disabled:opacity-50 " +
          (branchBusy
            ? "bg-[#e8a33d] text-black"
            : "bg-[var(--space-surface-alt)]")
        }
      >
        {t("Modo ocupado")}
        {": "}
        {branchBusy ? t("activado") : t("desactivado")}
      </button>
      {boundBranch ? (
        <span className="rounded-full bg-[var(--space-surface-alt)] px-3 py-1.5 text-xs font-bold">
          {t("Sucursal fija de tu cuenta")}
        </span>
      ) : null}
    </div>
  );
  // Las comandas de cada etapa, con la regla de siempre: dentro
  // de cada columna de TRABAJO (etapas 0 y 1) van primero los «lo
  // antes posible» y luego los programados por su hora (de
  // recogida o de entrega, según el pedido), a igualdad por orden
  // de llegada. «Listos» también muestra las entregas ya
  // entregadas por el repartidor (etapa final 3): para la cocina
  // son pedidos terminados de preparar. Los de recogida ya
  // recogidos (también etapa 3) viven en «Recogidos». «Listos» y
  // «Recogidos» muestran solo las últimas 12 horas, ordenados de
  // forma EXPLÍCITA por cuándo quedaron listos / se recogieron
  // (del más reciente al más viejo): antes se invertía el orden
  // de la fila de trabajo, así que un pedido creado temprano pero
  // marcado listo tarde quedaba debajo de uno creado después y
  // listo antes (auditoría 2026-12-03).
  const columnOrdersFor = (stage: number): Order[] => {
    return orders
      .filter((order) =>
        stage === 3
          ? isOrderPickedUp(order)
          : stage === 2
            ? order.stage >= 2 && !isOrderPickedUp(order)
            : order.stage === stage,
      )
      .filter(
        (order) =>
          stage !== 2 && stage !== 3
            ? true
            : now -
                new Date(
                  (stage === 3
                    ? (order.pickedUpAt ?? order.readyAt)
                    : order.readyAt) ?? order.createdAt,
                ).getTime() <
              KITCHEN_READY_WINDOW_MS,
      )
      .sort((a, b) => {
        if (stage === 2 || stage === 3) {
          const stamp = (order: Order) =>
            new Date(
              (stage === 3
                ? (order.pickedUpAt ?? order.readyAt)
                : order.readyAt) ?? order.createdAt,
            ).getTime();
          return stamp(b) - stamp(a) || b.id - a.id;
        }
        const rank = (order: Order) =>
          order.pickupTime === PICKUP_ASAP ? "" : order.pickupTime;
        return rank(a).localeCompare(rank(b)) || a.id - b.id;
      });
  };
  const pickedUpOrders = columnOrdersFor(3);
  const hiddenReadyCount = orders.filter(
    (order) =>
      order.stage >= 2 &&
      !isOrderPickedUp(order) &&
      now - new Date(order.readyAt ?? order.createdAt).getTime() >=
        KITCHEN_READY_WINDOW_MS,
  ).length;
  const hiddenPickedUpCount = orders.filter(
    (order) =>
      isOrderPickedUp(order) &&
      now -
        new Date(
          order.pickedUpAt ?? order.readyAt ?? order.createdAt,
        ).getTime() >=
        KITCHEN_READY_WINDOW_MS,
  ).length;
  const renderTicket = (order: Order) => (
    <KitchenTicket
      key={order.id}
      order={order}
      now={now}
      busy={actionBusy}
      busyMode={branchBusy}
      couriers={couriers}
      tracking={expressTrackingByOrder.get(order.id) ?? null}
      onAccept={(o, minutes) => accept.mutate({ order: o, minutes })}
      onReady={(o) => markReady.mutate(o)}
      onPickedUp={(o) => markPickedUp.mutate(o)}
      onExtend={(o, minutes) => extend.mutate({ order: o, minutes })}
      onPrint={openPrint}
      onPrintBluetooth={printViaBluetooth}
      printerReady={printerStateForBoard.status === "connected"}
      onAssign={(o, courierId) => assign.mutate({ order: o, courierId })}
    />
  );
  // Las tarjetas resumen del tablero (rediseño 2026-12-02): la
  // comanda completa ya no se pinta en la columna, solo en la
  // vista de detalle que abre renderTicket.
  const renderCard = (order: Order) => (
    <KitchenCard
      key={order.id}
      order={order}
      now={now}
      busy={actionBusy}
      tracking={expressTrackingByOrder.get(order.id) ?? null}
      onOpen={(o) => setDetailOrderId(o.id)}
      onReady={(o) => markReady.mutate(o)}
      onPickedUp={(o) => markPickedUp.mutate(o)}
    />
  );

  return (
    <div
      className="mt-5 md:flex md:items-start md:gap-8"
      onPointerDown={unlockAudio}
    >
      {/* Barra lateral fija en pantallas anchas (la tablet), como
          la del Portal. */}
      <aside className="sticky top-4 hidden w-60 shrink-0 md:block">
        {renderKitchenNav()}
      </aside>

      {/* Cajón lateral en el teléfono, como el del Portal. */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t("Menú de la cocina")}
        >
          <button
            type="button"
            aria-label={t("Cerrar el menú de la cocina")}
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 h-full w-full cursor-default bg-black/40"
          />
          <div className="absolute inset-y-0 left-0 w-[86%] max-w-xs overflow-y-auto bg-white px-3 pb-6 pt-3 shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={t("Cerrar el menú de la cocina")}
              className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--text)]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-6 w-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <div className="mt-2">{renderKitchenNav()}</div>
          </div>
        </div>
      ) : null}

      <main className="min-w-0 flex-1">
      {/* Barra superior del teléfono: abre el cajón lateral. */}
      <div className="flex items-center gap-2 md:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label={t("Abrir el menú de la cocina")}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <h2 className="min-w-0 text-xl font-bold leading-snug">
          {t(sectionTitle)}
        </h2>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 md:mt-0">
        <div>
          <h2 className="text-3xl font-extrabold tracking-tight">{t("Cocina")}</h2>
          <p className="mt-0.5 text-sm font-medium text-[var(--dim)]">
            {effectiveBranch}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={soundOn}
          className={
            "flex min-h-11 items-center gap-2 rounded-full px-4 font-bold " +
            (soundOn
              ? "bg-black text-white"
              : "bg-[var(--space-surface-alt)] text-[var(--dim)]")
          }
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11 5L6.5 9H3v6h3.5L11 19z" />
            {soundOn ? (
              <path d="M15 9.5a4 4 0 0 1 0 5M17.5 7a7.5 7.5 0 0 1 0 10" />
            ) : (
              <path d="M15 9l6 6M21 9l-6 6" />
            )}
          </svg>
          {soundOn ? t("Sonido activado") : t("Sonido silenciado")}
        </button>
      </div>
      {section === "pedidos" ? (
        <>
          {statusBar}
          {branchControls}
          {soundBannerEl}
        </>
      ) : section === "sonido" ? (
        soundStateBlock
      ) : null}
      {section === "pedidos" && wakeLockOn ? (
        <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-[var(--dim)]">
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-[#06c167]"
            aria-hidden="true"
          />
          {t("Pantalla siempre encendida mientras Cocina está abierta")}
        </p>
      ) : null}
      {section === "sonido" ? (
        <>
          <section
            aria-label={t("Sonido del tablero")}
            className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--space-surface)] px-4 py-4"
          >
            <h3 className="text-lg font-extrabold">
              {t("Sonido del tablero")}
            </h3>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {audioReady ? (
                <span
                  data-testid="kitchen-sound-armed"
                  className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[#e8f7ee] px-5 font-bold text-[#0d6e35]"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  {t("Sonido activado")}
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="kitchen-sound-activate-btn"
                  onClick={activateSound}
                  className="min-h-12 rounded-full bg-[#a31621] px-5 font-bold text-white"
                >
                  {t("Activar sonido")}
                </button>
              )}
              <button
                type="button"
                data-testid="kitchen-sound-test-btn"
                onClick={testSound}
                className="min-h-12 rounded-full bg-black px-5 font-bold text-white"
              >
                {t("Probar sonido")}
              </button>
            </div>
            {audioReady ? (
              <p className="mt-2 text-sm font-medium text-[var(--dim)]">
                {t("El sonido de este aparato ya está activado.")}
              </p>
            ) : null}
            <p className="mt-2 text-sm font-medium text-[var(--dim)]">
              {t("«Probar sonido» suena el aviso elegido tal como suena cuando entra un pedido nuevo.")}
            </p>
          </section>
          <StaffPushControl area="cocina" branch={effectiveBranch} />
          <KitchenSoundSettings staffToken={staffToken} />
        </>
      ) : null}
      {section === "pedidos" && effectiveNotice ? (
        <p className="mt-3 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]">
          {t("{notice} Los pedidos nuevos quedan rechazados hasta que la sucursal vuelva a estar abierta en el portal.", {
            notice: terr(effectiveNotice),
          })}
        </p>
      ) : null}
      {section === "pedidos" && error ? (
        <p className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]" role="alert">
          {terr(error)}
        </p>
      ) : null}
      {section === "disponibilidad" && notice ? (
        <p
          aria-live="polite"
          className="mt-3 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35]"
        >
          {notice}
        </p>
      ) : null}
      {expressBanner ? (
        <p
          role="alert"
          aria-live="assertive"
          className={
            "mt-3 rounded-lg px-4 py-3 text-base font-bold " +
            (expressBanner.warn
              ? "bg-[#fdf3e3] text-[#8a5a00]"
              : "bg-[#e8f7ee] text-[#0d6e35]")
          }
        >
          {expressBanner.text}
        </p>
      ) : null}
      {section === "disponibilidad" ? (
        <KitchenAvailability
          branch={effectiveBranch}
          lockedBranch={boundBranch != null}
          onNotice={setNotice}
        />
      ) : null}
      {section === "historial" ? (
        <KitchenHistory
          branch={effectiveBranch}
          lockedBranch={boundBranch != null}
        />
      ) : null}
      {section === "impresoras" ? (
        <KitchenPrinters branch={effectiveBranch} />
      ) : null}
      {section === "pedidos" ? (
        <>
      {kitchen.isPending && !kitchen.data ? (
        <KitchenSkeleton />
      ) : kitchen.isError && !kitchen.data ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("Sin conexión con cocina.")}{" "}
          <button type="button" className="font-bold underline" onClick={() => void kitchen.refetch()}>
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        <>
          {!connectionOnline ? (
            <p
              data-testid="kitchen-offline-banner"
              role="alert"
              className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-bold text-[#b02a12]"
            >
              {t("Sin conexión: los pedidos nuevos no llegarán hasta que vuelva. La app reintenta sola.")}
            </p>
          ) : null}
          {printWarning ? (
            <p
              data-testid="kitchen-print-warning"
              role="alert"
              className="mt-4 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-bold text-[#8a5a00]"
            >
              {printWarning}{" "}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => setPrintWarning("")}
              >
                {t("Descartar")}
              </button>
            </p>
          ) : null}
          {/* Pestañas de etapas en el teléfono: las tres etapas de
              trabajo, grandes y con su contador; la activa muestra
              sus comandas. En la tableta no se ven: ahí las tres
              columnas trabajan lado a lado. Las tres secciones
              quedan montadas siempre (en el teléfono se oculta la
              que no está activa) para que nada del tablero se
              pierda al cambiar de pestaña. */}
          <div
            className="mt-4 grid grid-cols-3 gap-2 md:hidden"
            role="tablist"
            aria-label={t("Etapas de la cocina")}
          >
            {KITCHEN_COLUMNS.slice(0, 3).map((column) => {
              const count = columnOrdersFor(column.stage).length;
              const active = boardTab === column.stage;
              return (
                <button
                  key={column.stage}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-board-tab={column.stage}
                  onClick={() => setBoardTab(column.stage as 0 | 1 | 2)}
                  className={
                    "min-h-14 rounded-2xl px-2 py-2 " +
                    (active
                      ? "bg-black text-white"
                      : "bg-[var(--space-surface-alt)] text-[var(--text)]")
                  }
                >
                  <span className="block text-sm font-extrabold leading-tight">
                    {t(column.title)}
                  </span>
                  <span
                    className={
                      "mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold tabular-nums " +
                      (active ? "bg-white/25" : "bg-black/10")
                    }
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-3 lg:gap-4">
            {KITCHEN_COLUMNS.slice(0, 3).map((column) => {
              const columnOrders = columnOrdersFor(column.stage);
              return (
              <section
                key={column.stage}
                aria-label={t(column.title)}
                className={
                  "min-w-0" +
                  (boardTab === column.stage ? "" : " hidden md:block")
                }
              >
                <h3
                  className={
                    "flex items-center gap-2 text-xl font-extrabold " +
                    (column.stage === 0 && columnOrders.length > 0
                      ? "text-[#d92d20]"
                      : "")
                  }
                >
                  {t(column.title)}
                  <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                    {columnOrders.length}
                  </span>
                </h3>
                <div className="mt-3 space-y-3">
                  {columnOrders.length ? (
                    columnOrders.map((order) => renderCard(order))
                  ) : (
                    <p className="text-sm text-[var(--dim)]">{t("Sin pedidos")}</p>
                  )}
                  {column.stage === 2 && hiddenReadyCount > 0 ? (
                    <p className="text-xs text-[var(--dim)]">
                      {hiddenReadyCount === 1
                        ? t("{n} pedido listo de hace más de 12 horas no se muestra.", {
                            n: hiddenReadyCount,
                          })
                        : t("{n} pedidos listos de hace más de 12 horas no se muestran.", {
                            n: hiddenReadyCount,
                          })}
                    </p>
                  ) : null}
                </div>
              </section>
              );
            })}
          </div>
          {/* Recogidos: fuera del flujo principal del tablero, al
              final y a un toque — su encabezado con contador abre
              y cierra la lista, con las mismas comandas y acciones
              de siempre. */}
          <section aria-label={t("Recogidos")} className="mt-8">
            <button
              type="button"
              aria-expanded={pickedUpOpen}
              onClick={() => setPickedUpOpen((value) => !value)}
              className="flex min-h-12 w-full items-center gap-2 text-left text-xl font-extrabold"
            >
              {t("Recogidos")}
              <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                {pickedUpOrders.length}
              </span>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={
                  "ml-auto h-5 w-5 shrink-0 " +
                  (pickedUpOpen ? "rotate-180" : "")
                }
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {pickedUpOpen ? (
              <div className="mt-3 space-y-3">
                {pickedUpOrders.length ? (
                  pickedUpOrders.map((order) => renderCard(order))
                ) : (
                  <p className="text-sm text-[var(--dim)]">
                    {t("Sin pedidos")}
                  </p>
                )}
                {hiddenPickedUpCount > 0 ? (
                  <p className="text-xs text-[var(--dim)]">
                    {hiddenPickedUpCount === 1
                      ? t("{n} pedido recogido de hace más de 12 horas no se muestra.", {
                          n: hiddenPickedUpCount,
                        })
                      : t("{n} pedidos recogidos de hace más de 12 horas no se muestran.", {
                          n: hiddenPickedUpCount,
                        })}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        </>
      )}

      {kitchen.data && kitchen.data.cancelled.length > 0 ? (
        <section className="mt-8" aria-label={t("Cancelados")}>
          <h3 className="flex items-center gap-2 text-xl font-extrabold">
            {t("Cancelados")}
            <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
              {kitchen.data.cancelled.length}
            </span>
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {t("Pedidos que los clientes cancelaron hoy: no hay que prepararlos.")}
          </p>
          <ul className="mt-3 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)]">
            {kitchen.data.cancelled.map((order) => (
              <li
                key={order.id}
                className="flex flex-wrap items-center gap-2 px-4 py-3"
              >
                <span className="font-extrabold">{orderCodeLabel(order)}</span>
                <span className="text-sm text-[var(--dim)]">
                  {order.branch}
                  {" · "}
                  {t("Cancelado a las {time}", {
                    time: clockTime(
                      order.cancelledAt ?? order.createdAt,
                      lang,
                    ),
                  })}
                </span>
                {order.autoCancelledAt ? (
                  <span className="rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-bold text-[#b02a12]">
                    {t("Anulado automático")}
                  </span>
                ) : null}
                <span className="ml-auto rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold">
                  {order.cancellationRefund === "full"
                    ? t("Reembolsado")
                    : order.cancellationRefund === "none"
                      ? t("Cobrado (Exprés)")
                      : t("Sin pago")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
        </>
      ) : null}

      {detailOrder ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center md:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={t("Pedido {code}", { code: orderCodeLabel(detailOrder) })}
        >
          <button
            type="button"
            aria-label={t("Cerrar")}
            onClick={() => setDetailOrderId(null)}
            className="absolute inset-0 h-full w-full cursor-default"
          />
          <div
            data-testid={"kitchen-detail-" + detailOrder.id}
            className="relative flex max-h-full w-full flex-col bg-[var(--surface)] shadow-2xl md:w-[min(880px,94vw)] md:rounded-3xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
              <p className="text-xl font-extrabold">
                {t("Pedido {code}", { code: orderCodeLabel(detailOrder) })}
              </p>
              <button
                type="button"
                data-testid="kitchen-detail-close"
                aria-label={t("Cerrar")}
                onClick={() => setDetailOrderId(null)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
              {renderTicket(detailOrder)}
            </div>
          </div>
        </div>
      ) : null}

      {alertActive && alertHeadline && detailOrderId == null && section === "pedidos" ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#a31621] p-5"
          role="alertdialog"
          aria-modal="true"
          aria-label={t("Pedido nuevo")}
        >
          <button
            type="button"
            onClick={attendAlert}
            className="w-full max-w-lg text-center text-white motion-safe:animate-pulse"
          >
            <p className="text-xl font-extrabold uppercase tracking-widest">
              {alertOrders.length > 1
                ? t("¡{n} pedidos nuevos!", { n: alertOrders.length })
                : t("¡Pedido nuevo!")}
            </p>
            <p className="mt-4 text-[6rem] font-extrabold leading-none">
              {orderCodeLabel(alertHeadline)}
            </p>
            <p className="mt-3 text-3xl font-bold">{alertHeadline.name}</p>
            <p className="mt-2 text-lg font-semibold text-white/90">
              {alertHeadline.fulfillment === "entrega"
                ? alertHeadline.pickupTime !== PICKUP_ASAP
                  ? t("Entrega a domicilio a las {time}", {
                      time: alertHeadline.pickupTime ?? "",
                    })
                  : t("Entrega a domicilio")
                : alertHeadline.fulfillment === "sala"
                  ? alertHeadline.dineIn
                    ? t("Comer aquí · Mesa {table}", {
                        table: alertHeadline.dineIn.tableNo ?? "—",
                      }) +
                      " · " +
                      t("Reserva {code}", {
                        code: alertHeadline.dineIn.reservationCode,
                      })
                    : t("Comer aquí")
                  : alertHeadline.pickupTime !== PICKUP_ASAP
                    ? t("Para recoger a las {time}", {
                        time: alertHeadline.pickupTime ?? "",
                      })
                    : t("Para recoger · lo antes posible")}
              {" · "}
              {money(alertHeadline.total)}
            </p>
            <p className="mt-1 font-medium text-white/80">
              {alertHeadline.branch}
              {" · "}
              {alertHeadline.lines.reduce(
                (sum, line) => sum + line.count,
                0,
              ) === 1
                ? t("1 artículo")
                : t("{n} artículos", {
                    n: alertHeadline.lines.reduce(
                      (sum, line) => sum + line.count,
                      0,
                    ),
                  })}
            </p>
            <p className="mx-auto mt-6 max-w-sm rounded-full bg-white px-4 py-3.5 text-lg font-extrabold text-[#a31621]">
              {t("Toca para ver el pedido")}
            </p>
          </button>
        </div>
      ) : null}

      {printTarget ? (
        <PrintTicketModal
          order={printTarget}
          onClose={() => setPrintTarget(null)}
        />
      ) : null}
      </main>
    </div>
  );
}

// ---------- Portal del repartidor ----------
//
// La vista «Repartidor» de la app: el repartidor elige su nombre de
// la lista que el dueño creó en el Portal (sin cuentas: la elección
// se guarda en este teléfono), ve las entregas listas y pagadas que
// nadie ha tomado, toma la suya y la lleva paso a paso: «Llegué al
// restaurante» → «Recogí el pedido» → «Entregado». Mientras va en
// camino, su teléfono comparte su ubicación (con su permiso) para
// que el cliente lo vea en el mapa; sin permiso, la entrega sigue
// igual y la vista lo dice.


export type CourierSharingState = "off" | "on" | "denied";

// Enlace «Ir a la dirección en Google Maps» del repartidor: abre la
// ruta en coche hasta el domicilio EXACTO del pedido, sin que tenga
// que buscar la dirección a mano. El destino es el pin que el
// servidor geocodificó de la dirección del cliente
// (deliveryDestLat/Lng) cuando ya existe; si todavía no hay pin, va
// la dirección tal como la escribió el cliente. Se construye con el
// constructor oficial de enlaces de mapas de la plataforma; si ese
// script no cargó, se arma el mismo enlace oficial a mano. Sin
// destino (ni pin ni dirección) no hay enlace.
function courierDirectionsUrl(order: Order): string | null {
  const destLat = order.deliveryDestLat;
  const destLng = order.deliveryDestLng;
  const address = (order.deliveryAddress ?? "").trim();
  const hasPin = destLat != null && destLng != null;
  if (!hasPin && !address) return null;
  const url = hasPin
    ? mapsDirectionsUrl({ lat: destLat, lng: destLng }, { travelmode: "driving" })
    : mapsDirectionsUrl({ address }, { travelmode: "driving" });
  if (url) return url;
  if (hasPin) {
    return `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=driving`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}&travelmode=driving`;
}

function CourierDeliveryCard({
  order,
  mode,
  busy,
  photoBusy,
  sharingNote,
  arrivedBusy,
  arrivedNotice,
  onClaim,
  onStep,
  onPhoto,
  onArrivedNotice,
}: {
  order: Order;
  mode: "disponible" | "mia";
  busy: boolean;
  photoBusy?: boolean;
  sharingNote?: string | null;
  arrivedBusy?: boolean;
  arrivedNotice?: string | null;
  onClaim?: (order: Order) => void;
  onStep?: (order: Order, step: number) => void;
  onPhoto?: (order: Order, file: File) => void;
  onArrivedNotice?: (order: Order) => void;
}) {
  const L = useLang();
  const { t, lang } = L;
  const status = order.courierStatus;
  const photoInputRef = useRef<HTMLInputElement>(null);
  const hasPhoto = order.deliveryPhotoUrl != null;
  // Ruta a Google Maps al domicilio del cliente: solo en las
  // entregas del propio repartidor que aún no se entregan (desde que
  // la acepta; es el botón clave cuando ya recogió el pedido).
  const mapsUrl =
    mode === "mia" && status !== COURIER_STATUS.DELIVERED
      ? courierDirectionsUrl(order)
      : null;
  // Tarjeta comprimida, como en cocina: las entregas disponibles
  // (listas, esperando repartidor) y las ya entregadas se ven
  // resumidas — número, cliente, dirección, artículos, total y
  // estado — para que la lista se vea limpia y quepan muchas de un
  // vistazo; al tocar «Ver detalles» se despliega la tarjeta
  // completa con la dirección detallada, las notas, la comanda y la
  // foto, como siempre. El botón «Aceptar entrega» queda visible
  // también en la vista comprimida: es el toque que más se usa con
  // una entrega disponible. Las entregas en curso (asignada, en el
  // restaurante, en camino) se ven completas desde el principio:
  // son las que el repartidor está trabajando y sus botones de paso
  // y la ruta deben estar a la vista sin desplegar nada.
  const compactable =
    mode === "disponible" || status === COURIER_STATUS.DELIVERED;
  const [expanded, setExpanded] = useState(false);
  const showDetails = !compactable || expanded;
  const itemCount = order.lines.reduce((sum, line) => sum + line.count, 0);
  // Línea de estado de la vista comprimida: a qué hora se entregó
  // (entregadas) o para qué hora es la entrega (disponibles).
  const compactStatus =
    status === COURIER_STATUS.DELIVERED
      ? order.deliveredAt
        ? t("Entregada a las {time}", {
            time: clockTime(order.deliveredAt, lang),
          })
        : t("Entregada")
      : order.pickupTime !== PICKUP_ASAP
        ? t("Entrega a las {time}", { time: order.pickupTime ?? "" })
        : t("Lo antes posible");
  // Destino de la etapa ACTUAL de la entrega propia: si el
  // repartidor va al restaurante (asignada o ya llegó), la dirección
  // que manda es la sucursal; si ya recogió el pedido, manda el
  // domicilio del cliente. Esa dirección se pinta resaltada y en
  // letra grande para leerla de un vistazo desde el celular.
  const goingToRestaurant =
    mode === "mia" &&
    (status === COURIER_STATUS.ASSIGNED ||
      status === COURIER_STATUS.ARRIVED);
  const goingToCustomer =
    mode === "mia" && status === COURIER_STATUS.PICKED_UP;
  return (
    <article
      className={
        "rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] " +
        (showDetails ? "p-4" : "p-3")
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p
          className={
            "font-extrabold leading-none " +
            (showDetails ? "text-3xl" : "text-2xl")
          }
        >
          {orderCodeLabel(order)}
        </p>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span className="rounded-full bg-[var(--accent)] px-3 py-1.5 text-sm font-bold text-white">
            {t("Entrega a domicilio")}
          </span>
          {compactable ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={t(
                expanded
                  ? "Ocultar la información del pedido {code}"
                  : "Ver toda la información del pedido {code}",
                { code: orderCodeLabel(order) },
              )}
              onClick={() => setExpanded((value) => !value)}
              className="flex min-h-12 items-center gap-1 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-bold"
            >
              {expanded ? t("Ocultar detalles") : t("Ver detalles")}
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={
                  "h-4 w-4 transition-transform " +
                  (expanded ? "rotate-180" : "")
                }
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          ) : null}
        </span>
      </div>
      {mode === "mia" ? (
        // Progreso de la entrega de un vistazo: cuatro tramos
        // (asignada, en el restaurante, en camino, entregada) que se
        // van llenando con el estado que ya trae el pedido.
        <div aria-hidden="true" className="mt-3 flex gap-1.5">
          {[
            COURIER_STATUS.ASSIGNED,
            COURIER_STATUS.ARRIVED,
            COURIER_STATUS.PICKED_UP,
            COURIER_STATUS.DELIVERED,
          ].map((step) => (
            <span
              key={step}
              className={
                "h-1.5 flex-1 rounded-full " +
                (status >= step
                  ? "bg-[var(--accent)]"
                  : "bg-[var(--border)]")
              }
            />
          ))}
        </div>
      ) : null}
      {compactable && !expanded ? (
        <>
          <h3 className="mt-2 text-lg font-bold leading-tight">
            {order.name}
          </h3>
          <p className="mt-1 text-sm font-medium text-[var(--dim)]">
            {order.deliveryAddress ?? ""}
          </p>
          <p className="mt-1 text-sm font-medium text-[var(--dim)]">
            {itemCount === 1
              ? t("1 artículo")
              : t("{n} artículos", { n: itemCount })}
            {" · "}
            {t("Total")}{" "}
            <b className="text-[var(--text)]">{money(order.total)}</b>
          </p>
          <p className="mt-2 text-sm font-semibold text-[var(--dim)]">
            {mode === "disponible" ? (
              <>
                {t("Recoger en")}{" "}
                <b className="text-[var(--text)]">{order.branch}</b>
                {order.readyAt
                  ? t(" · listo {elapsed}", {
                      elapsed: elapsedLabel(order.readyAt, Date.now(), L),
                    })
                  : ""}
                {" · "}
                {compactStatus}
              </>
            ) : (
              compactStatus
            )}
          </p>
        </>
      ) : null}
      {showDetails ? (
        <>
      <p
        className={
          goingToRestaurant
            ? "mt-3 rounded-xl bg-[var(--space-surface-alt)] px-3 py-2.5 text-base font-semibold"
            : "mt-2 text-sm font-medium text-[var(--dim)]"
        }
      >
        {t("Recoger en")}{" "}
        <b className={goingToRestaurant ? "" : "text-[var(--text)]"}>
          {order.branch}
        </b>
        {order.readyAt
          ? t(" · listo {elapsed}", {
              elapsed: elapsedLabel(order.readyAt, Date.now(), L),
            })
          : ""}
      </p>
      <p className="mt-2">
        <span
          className={
            "inline-block rounded-full px-3 py-1 text-sm font-bold " +
            (order.pickupTime !== PICKUP_ASAP
              ? "bg-black text-white"
              : "bg-[var(--space-surface-alt)]")
          }
        >
          {order.pickupTime !== PICKUP_ASAP
            ? t("Entrega a las {time}", { time: order.pickupTime ?? "" })
            : t("Lo antes posible")}
        </span>
      </p>
      <div className="mt-3 text-sm">
        <p>
          <span className="font-semibold">{t("Cliente")}:</span> {order.name} ·{" "}
          {order.phone}
        </p>
        <p
          className={
            goingToCustomer
              ? "mt-2 rounded-xl bg-[var(--space-surface-alt)] px-3 py-2.5 text-base leading-snug"
              : "mt-1"
          }
        >
          <span className="font-semibold">{t("Dirección")}:</span>{" "}
          {goingToCustomer ? (
            <b>{order.deliveryAddress ?? ""}</b>
          ) : (
            (order.deliveryAddress ?? "")
          )}
          {order.deliveryUnit ? (
            <span className="block">
              <span className="font-semibold">{t("Depto:")}</span>{" "}
              {order.deliveryUnit}
            </span>
          ) : null}
          {order.deliveryKm != null ? (
            <span className="block text-xs font-medium text-[var(--dim)]">
              {t("{km} km desde la sucursal · envío {fee}", {
                km: order.deliveryKm.toFixed(1),
                fee: money(order.deliveryFee),
              })}
            </span>
          ) : null}
        </p>
        <p className="mt-1.5 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2">
          <span className="font-semibold">
            {order.deliveryHandoff
              ? (HANDOFF_LABELS_I18N[lang][order.deliveryHandoff] ??
                order.deliveryHandoff)
              : HANDOFF_LABELS_I18N[lang][HANDOFF_DOOR]}
          </span>
          {order.deliveryAccessCode ? (
            <span className="block">
              {t("Clave de acceso")}: <b>{order.deliveryAccessCode}</b>
            </span>
          ) : null}
          {order.deliveryNotes ? (
            <span className="block">
              {t("Notas")}: {order.deliveryNotes}
            </span>
          ) : null}
        </p>
      </div>
      {mapsUrl ? (
        <a
          href={mapsUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={t("Abrir en Google Maps la ruta a la dirección del pedido {code}", {
            code: orderCodeLabel(order),
          })}
          className={
            "pressable mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-4 font-bold " +
            (status === COURIER_STATUS.PICKED_UP
              ? "min-h-14 bg-[var(--accent)] text-lg text-white"
              : "min-h-12 border-2 border-black")
          }
        >
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            className="h-5 w-5 shrink-0"
          >
            <polygon points="3 11 22 2 13 21 11 13 3 11" />
          </svg>
          {t("Ir a la dirección en Google Maps")}
        </a>
      ) : null}
      <div className="mt-3 space-y-1.5 border-t border-dashed border-[var(--border)] pt-3 text-sm">
        {order.lines.map((line, index) => (
          <p key={index} className="flex justify-between gap-3">
            <span>
              {line.count} × {translateTicketPart(lang, "dish", ticketLine(line).dish)}
            </span>
            <span className="shrink-0 font-medium">
              {money(line.cents * line.count)}
            </span>
          </p>
        ))}
        <p className="flex justify-between gap-3 border-t border-[var(--border)] pt-1.5 font-bold">
          <span>{t("Total (ya pagado en línea)")}</span>
          <span>{money(order.total)}</span>
        </p>
      </div>
        </>
      ) : null}
      {mode === "disponible" ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => onClaim?.(order)}
          className="mt-3 min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
        >
          {t("Aceptar entrega")}
        </button>
      ) : status === COURIER_STATUS.DELIVERED ? (
        showDetails ? (
          <div className="mt-3">
            <p className="rounded-xl bg-[#e8f7ee] px-4 py-3 text-center font-bold text-[#0d6e35]">
              {order.deliveredAt
                ? t("Entregada a las {time}", {
                    time: clockTime(order.deliveredAt, lang),
                  })
                : t("Entregada")}
            </p>
            {order.deliveryPhotoUrl ? (
              <img
                src={order.deliveryPhotoUrl}
                alt={t("Foto de confirmación de la entrega del pedido {code}", {
                  code: orderCodeLabel(order),
                })}
                className="mt-2 w-full rounded-xl border border-[var(--border)] object-cover"
              />
            ) : null}
          </div>
        ) : null
      ) : (
        <div className="mt-3 space-y-2">
          {status === COURIER_STATUS.ASSIGNED ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onStep?.(order, 1)}
              className="min-h-14 w-full rounded-xl bg-black px-4 text-lg font-bold text-white disabled:opacity-50"
            >
              {t("Llegué al restaurante")}
            </button>
          ) : null}
          {status === COURIER_STATUS.ARRIVED ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onStep?.(order, 2)}
              className="min-h-14 w-full rounded-xl bg-black px-4 text-lg font-bold text-white disabled:opacity-50"
            >
              {t("Recogí el pedido")}
            </button>
          ) : null}
          {status === COURIER_STATUS.PICKED_UP ? (
            <>
              <div>
                <button
                  type="button"
                  disabled={busy || arrivedBusy}
                  onClick={() => onArrivedNotice?.(order)}
                  aria-label={t("Avisar por SMS que ya llegué al domicilio del pedido {code}", {
                    code: orderCodeLabel(order),
                  })}
                  className="min-h-12 w-full rounded-xl border-2 border-black px-4 font-bold disabled:opacity-50"
                >
                  {arrivedBusy
                    ? t("Enviando el aviso…")
                    : t("Ya llegué: avisar al cliente por SMS")}
                </button>
                {arrivedNotice ? (
                  <p
                    role="status"
                    className="mt-1.5 text-center text-xs font-semibold text-[var(--dim)]"
                  >
                    {arrivedNotice}
                  </p>
                ) : null}
              </div>
              <div className="rounded-xl bg-[var(--space-surface-alt)] px-3 py-3">
                <p className="text-sm font-bold">
                  {t("Foto de confirmación de la entrega")}
                </p>
                {hasPhoto ? (
                  <div className="mt-2 flex items-center gap-3">
                    <img
                      src={order.deliveryPhotoUrl ?? ""}
                      alt={t("Foto de confirmación de la entrega del pedido {code}", {
                        code: orderCodeLabel(order),
                      })}
                      className="h-16 w-16 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0d6e35]">
                        {t("Foto lista")}
                        {order.deliveryPhotoAt
                          ? " · " + clockTime(order.deliveryPhotoAt, lang)
                          : ""}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        {t("Ya puedes marcar «Entregado».")}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    {t("Al llegar al domicilio, toma la foto del pedido entregado: es la confirmación de la entrega y sin ella no se puede cerrar.")}
                  </p>
                )}
                <button
                  type="button"
                  disabled={busy || photoBusy}
                  onClick={() => photoInputRef.current?.click()}
                  aria-label={t("{action} de confirmación de la entrega del pedido {code}", {
                    action: hasPhoto ? t("Cambiar la foto") : t("Tomar la foto"),
                    code: orderCodeLabel(order),
                  })}
                  className="mt-2.5 min-h-12 w-full rounded-xl bg-black px-4 font-bold text-white disabled:opacity-50"
                >
                  {photoBusy
                    ? t("Subiendo la foto…")
                    : hasPhoto
                      ? t("Cambiar foto")
                      : t("Tomar foto de confirmación")}
                </button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  aria-label={t("Elegir la foto de confirmación de la entrega del pedido {code}", {
                    code: orderCodeLabel(order),
                  })}
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) onPhoto?.(order, file);
                  }}
                />
              </div>
              <button
                type="button"
                disabled={busy || photoBusy || !hasPhoto}
                onClick={() => onStep?.(order, 3)}
                className="min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
              >
                {t("Entregado")}
              </button>
              {!hasPhoto ? (
                <p className="text-center text-xs font-medium text-[var(--dim)]">
                  {t("Primero toma la foto de confirmación para poder marcar «Entregado».")}
                </p>
              ) : null}
              {sharingNote ? (
                <p className="text-center text-xs font-medium text-[var(--dim)]">
                  {sharingNote}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      )}
    </article>
  );
}

// ---------- Ubicación en vivo del repartidor (nivel app) ----------
//
// La vigilancia de la posición vive AQUÍ, montada una sola vez en
// la raíz de la app, y NO dentro de la vista Repartidor: antes el
// watchPosition se creaba en CourierDisplay y, al cambiar de
// pestaña dentro de la app (p. ej. el repartidor abre Pedidos para
// verse como cliente), la vista se desmontaba, la limpieza del
// efecto apagaba la vigilancia y la ubicación quedaba congelada
// en el servidor aunque el repartidor siguiera en camino. Ahora,
// mientras la sesión del repartidor de este teléfono (token +
// nombre elegido, ambos en localStorage) tenga una entrega «en
// camino», la posición se sigue reportando igual sin importar
// qué pestaña se esté viendo, con la misma cadencia de siempre
// (como mucho cada 15 segundos, con la acción de siempre).
// Límite honesto de la web: con el teléfono bloqueado o el
// navegador cerrado, iOS pausa los reportes; al volver a la app,
// visibilitychange rearranca la vigilancia y manda la posición
// actual de inmediato.

function CourierDisplay({ sharing }: { sharing: CourierSharingState }) {
  const staffToken = loadStaffToken("repartidor") ?? undefined;
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const [failure, setFailure] = useState("");
  const [courierId, setCourierId] = useState<number | null>(() =>
    loadSavedCourierId(),
  );

  const couriersQuery = useQuery({
    queryKey: ["couriers"],
    queryFn: () => api.listCouriers({ staffToken }),
    refetchInterval: 30000,
    ...STAFF_CACHE,
  });
  const couriers = useMemo(
    () => couriersQuery.data?.couriers ?? [],
    [couriersQuery.data],
  );
  const me = couriers.find((courier) => courier.id === courierId) ?? null;

  const chooseCourier = (courier: CourierData) => {
    setCourierId(courier.id);
    setFailure("");
    try {
      localStorage.setItem(COURIER_STORAGE_KEY, String(courier.id));
    } catch {
      // Sin almacenamiento: la elección vale por esta sesión.
    }
  };
  const changeCourier = () => {
    setCourierId(null);
    try {
      localStorage.removeItem(COURIER_STORAGE_KEY);
    } catch {
      // Sin almacenamiento no hay nada que borrar.
    }
  };

  const availableQuery = useQuery({
    queryKey: ["available-deliveries"],
    queryFn: () => api.listAvailableDeliveries({ staffToken }),
    enabled: me != null,
    // Sondeo corto y también en segundo plano: la alarma de entrega
    // nueva debe sonar en cuanto la cocina marca el pedido listo,
    // sin esperar a que el repartidor vuelva a tocar la pantalla.
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
    // Caché larga: al volver a la pestaña las listas pintan al
    // instante con lo ya cargado y el sondeo las actualiza.
    ...STAFF_CACHE,
  });
  const mineQuery = useQuery({
    queryKey: ["courier-deliveries", courierId],
    queryFn: () => api.listCourierDeliveries({ staffToken, courierId: courierId ?? 0 }),
    enabled: me != null,
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const available = availableQuery.data?.orders ?? [];
  const mine = mineQuery.data?.orders ?? [];
  const inProgress = mine.filter(
    (order) => order.courierStatus !== COURIER_STATUS.DELIVERED,
  );
  const deliveredToday = mine.filter(
    (order) => order.courierStatus === COURIER_STATUS.DELIVERED,
  );
  const enCamino = mine.filter(
    (order) => order.courierStatus === COURIER_STATUS.PICKED_UP,
  );

  // ---------- Alarma de entrega nueva del repartidor (verde) ----------
  //
  // La misma idea que la alarma roja de cocina, pero en verde y con
  // su propio timbre ascendente: suena, vibra y muestra el aviso a
  // pantalla completa cuando aparece una entrega lista que nadie ha
  // tomado («disponible») o cuando la cocina asigna una entrega
  // directamente a ESTE repartidor («asignada»), para que la acepte
  // y se dirija al restaurante a recoger el pedido.
  const [courierSoundOn, setCourierSoundOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem("mariachi.courierSound") !== "off";
    } catch {
      return true;
    }
  });
  const [courierAudioReady, setCourierAudioReady] = useState<boolean>(() =>
    kitchenAudioReady(),
  );
  // Pantalla mantenida encendida (Wake Lock) mientras el repartidor
  // tiene su vista abierta: si el teléfono se duerme, la página se
  // suspende y la alarma no puede sonar ni verse.
  const [courierWakeLockOn, setCourierWakeLockOn] = useState(false);
  const [deliveryAlerts, setDeliveryAlerts] = useState<
    { order: Order; kind: "disponible" | "asignada" }[]
  >([]);
  // Entregas ya vistas por este repartidor: la primera carga no
  // cuenta como «nueva», SALVO las que llegaron hace menos de 15
  // minutos (p. ej. mientras el teléfono dormía o la vista estaba
  // cerrada), igual que en el tablero de cocina.
  const seenAvailableRef = useRef<Set<number> | null>(null);
  const seenAssignedRef = useRef<Set<number> | null>(null);
  const meId = me?.id ?? null;

  // Al cambiar de repartidor en este teléfono, la alarma empieza de
  // cero: lo «nuevo» es lo nuevo para quien acaba de elegirse.
  useEffect(() => {
    seenAvailableRef.current = null;
    seenAssignedRef.current = null;
    setDeliveryAlerts([]);
  }, [courierId]);

  // Detección de entregas disponibles nuevas al refrescar la lista.
  useEffect(() => {
    if (!availableQuery.data) return;
    const pushAlerts = (
      fresh: Order[],
      kind: "disponible" | "asignada",
    ) => {
      setDeliveryAlerts((previous) => [
        ...previous,
        ...fresh
          .filter(
            (order) => !previous.some((alert) => alert.order.id === order.id),
          )
          .map((order) => ({ order, kind })),
      ]);
    };
    if (seenAvailableRef.current === null) {
      seenAvailableRef.current = new Set(available.map((order) => order.id));
      const cutoff = Date.now() - 15 * 60 * 1000;
      const recent = available.filter(
        (order) =>
          new Date(order.readyAt ?? order.createdAt).getTime() >= cutoff,
      );
      if (recent.length > 0) pushAlerts(recent, "disponible");
      return;
    }
    const seen = seenAvailableRef.current;
    const fresh = available.filter((order) => !seen.has(order.id));
    for (const order of available) seen.add(order.id);
    if (fresh.length > 0) pushAlerts(fresh, "disponible");
  }, [availableQuery.data, available]);

  // Detección de entregas que la cocina asigna a este repartidor.
  useEffect(() => {
    if (!mineQuery.data) return;
    const assigned = inProgress.filter(
      (order) => order.courierStatus === COURIER_STATUS.ASSIGNED,
    );
    const pushAlerts = (fresh: Order[]) => {
      setDeliveryAlerts((previous) => [
        ...previous,
        ...fresh
          .filter(
            (order) => !previous.some((alert) => alert.order.id === order.id),
          )
          .map((order) => ({ order, kind: "asignada" as const })),
      ]);
    };
    if (seenAssignedRef.current === null) {
      seenAssignedRef.current = new Set(assigned.map((order) => order.id));
      const cutoff = Date.now() - 15 * 60 * 1000;
      const recent = assigned.filter(
        (order) =>
          new Date(order.courierAssignedAt ?? order.createdAt).getTime() >=
          cutoff,
      );
      if (recent.length > 0) pushAlerts(recent);
      return;
    }
    const seen = seenAssignedRef.current;
    const fresh = assigned.filter((order) => !seen.has(order.id));
    for (const order of assigned) seen.add(order.id);
    if (fresh.length > 0) pushAlerts(fresh);
  }, [mineQuery.data, inProgress]);

  // Si una entrega del aviso ya no está (otro repartidor la tomó, o
  // este ya avanzó al siguiente paso), sale del aviso sola.
  useEffect(() => {
    setDeliveryAlerts((previous) => {
      const next = previous.filter((alert) =>
        alert.kind === "disponible"
          ? available.some((order) => order.id === alert.order.id)
          : inProgress.some(
              (order) =>
                order.id === alert.order.id &&
                order.courierStatus === COURIER_STATUS.ASSIGNED,
            ),
      );
      return next.length === previous.length ? previous : next;
    });
  }, [available, inProgress]);

  const unlockCourierAudio = () => {
    // El contexto de audio es el compartido de toda la app: cualquier
    // toque en cualquier pantalla ya lo desbloqueó; aquí solo se
    // sincroniza el indicador.
    if (unlockKitchenAudio()) setCourierAudioReady(kitchenAudioReady());
  };

  // El estado del sonido se sincroniza solo, como en cocina.
  useEffect(() => {
    const timer = setInterval(() => {
      if (deliveryAlerts.length > 0) unlockKitchenAudio();
      setCourierAudioReady(kitchenAudioReady());
    }, 1000);
    return () => clearInterval(timer);
  }, [deliveryAlerts.length]);

  // Pantalla siempre encendida mientras la vista del repartidor está
  // abierta con su nombre elegido (Screen Wake Lock).
  useEffect(() => {
    if (meId == null) {
      setCourierWakeLockOn(false);
      return;
    }
    let sentinel: WakeLockSentinelLike | null = null;
    let disposed = false;
    const request = async () => {
      try {
        const wakeLock = (
          navigator as Navigator & {
            wakeLock?: {
              request: (
                type: "screen",
              ) => Promise<WakeLockSentinelLike>;
            };
          }
        ).wakeLock;
        if (!wakeLock) return;
        sentinel = await wakeLock.request("screen");
        if (disposed) {
          void sentinel.release().catch(() => {});
          return;
        }
        setCourierWakeLockOn(true);
        sentinel.addEventListener("release", () =>
          setCourierWakeLockOn(false),
        );
      } catch {
        setCourierWakeLockOn(false);
      }
    };
    void request();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void request();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, [meId]);

  // El timbre del repartidor se repite mientras haya un aviso sin
  // atender, con vibración si el teléfono la permite.
  const courierAlertActive = deliveryAlerts.length > 0;
  useEffect(() => {
    if (!courierAlertActive || !courierSoundOn) return;
    const audio = unlockKitchenAudio();
    if (!audio) return;
    playCourierChime(audio);
    try {
      navigator.vibrate?.([200, 100, 200, 100, 200]);
    } catch {
      // Sin vibración disponible: el timbre y el aviso verde siguen.
    }
    const timer = setInterval(() => {
      const current = unlockKitchenAudio();
      if (current) playCourierChime(current);
    }, 4000);
    return () => clearInterval(timer);
  }, [courierAlertActive, courierSoundOn, courierAudioReady]);

  const toggleCourierSound = () => {
    unlockCourierAudio();
    setCourierSoundOn((previous) => {
      const next = !previous;
      try {
        localStorage.setItem("mariachi.courierSound", next ? "on" : "off");
      } catch {
        // Sin almacenamiento: el interruptor vale por esta sesión.
      }
      return next;
    });
  };

  const showError = (error: unknown) =>
    setFailure(
      error instanceof Error
        ? error.message
        : t("No se guardó el cambio. Vuelve a intentarlo."),
    );

  const claim = useMutation({
    mutationFn: (order: Order) =>
      api.claimDelivery({ staffToken, orderId: order.id, courierId: courierId ?? 0 }),
    onSuccess: (_data, order) => {
      setFailure("");
      // La entrega que el propio repartidor acaba de aceptar no es
      // una «asignación nueva»: no debe dispararle la alarma verde
      // como si la cocina se la hubiera asignado.
      seenAssignedRef.current?.add(order.id);
      setDeliveryAlerts((previous) =>
        previous.filter((alert) => alert.order.id !== order.id),
      );
      void queryClient.invalidateQueries({ queryKey: ["available-deliveries"] });
      void queryClient.invalidateQueries({ queryKey: ["courier-deliveries"] });
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
    },
    onError: showError,
  });

  // Aceptar directamente desde el aviso verde a pantalla completa:
  // el aviso de esa entrega se apaga y la toma queda en curso.
  const acceptFromAlert = (order: Order) => {
    setDeliveryAlerts((previous) =>
      previous.filter((alert) => alert.order.id !== order.id),
    );
    claim.mutate(order);
  };

  const uploadDeliveryPhoto = useMutation({
    mutationFn: async (args: { order: Order; file: File }) => {
      const { dataBase64, mimeType } = await fileToBase64(args.file);
      return api.submitDeliveryPhoto({
        staffToken,
        orderId: args.order.id,
        courierId: courierId ?? 0,
        image: { dataBase64, mimeType },
      });
    },
    onSuccess: () => {
      setFailure("");
      void queryClient.invalidateQueries({ queryKey: ["courier-deliveries"] });
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    },
    onError: showError,
  });

  const advance = useMutation({
    mutationFn: (args: { order: Order; step: number }) =>
      api.setDeliveryStatus({
        staffToken,
        orderId: args.order.id,
        courierId: courierId ?? 0,
        step: args.step,
      }),
    onSuccess: () => {
      setFailure("");
      void queryClient.invalidateQueries({ queryKey: ["courier-deliveries"] });
      void queryClient.invalidateQueries({ queryKey: ["kitchen"] });
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    },
    onError: showError,
  });

  // Aviso «ya llegué» por SMS: el repartidor lo toca al llegar al
  // domicilio y el servidor manda solo el mensaje de texto al
  // cliente (si Twilio está conectado y el aviso encendido). El
  // resultado se muestra en la misma tarjeta: si el SMS no salió, la
  // acción devuelve el motivo y el repartidor sabe que debe llamar.
  const [arrivedNotices, setArrivedNotices] = useState<
    Record<number, string>
  >({});
  const arrivedNoticeMutation = useMutation({
    mutationFn: (order: Order) =>
      api.courierArrivedNotice({
        staffToken,
        orderId: order.id,
        courierId: courierId ?? 0,
        lang,
      }),
    onSuccess: (data, order) => {
      setArrivedNotices((current) => ({
        ...current,
        [order.id]: data.detail,
      }));
      void queryClient.invalidateQueries({ queryKey: ["sms-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["sms-log"] });
    },
    onError: (error, order) => {
      setArrivedNotices((current) => ({
        ...current,
        [order.id]:
          error instanceof Error
            ? terr(error.message)
            : t("No se pudo mandar el aviso. Llama al cliente."),
      }));
    },
  });

  // La ubicación en vivo ya no se vigila aquí: la reporta
  // CourierLocationSharer a nivel app (montado siempre), para que
  // siga llegando aunque el repartidor cambie de pestaña. Esta
  // vista solo muestra el estado que llega por la prop `sharing`.
  const sharingNote =
    enCamino.length === 0
      ? null
      : sharing === "on"
        ? t("Compartiendo tu ubicación: el cliente ve dónde va su pedido.")
        : sharing === "denied"
          ? t("Tu ubicación no se está compartiendo: el cliente no verá el mapa. Revisa el permiso de ubicación de tu teléfono; la entrega sigue normal.")
          : t("Activando la ubicación…");

  const busy = claim.isPending || advance.isPending;
  const courierAlertHeadline = deliveryAlerts[deliveryAlerts.length - 1];

  return (
    <main className="mt-5" onPointerDown={unlockCourierAudio}>
      <h2 className="text-3xl font-extrabold tracking-tight">{t("Repartidor")}</h2>
      {couriersQuery.isPending ? (
        <SkeletonRows className="mt-4" count={4} />
      ) : couriersQuery.isError ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("No se pudo cargar la lista de repartidores.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void couriersQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : couriers.length === 0 ? (
        <p className="mt-4 rounded-xl bg-[var(--space-surface-alt)] px-4 py-4 text-sm font-medium">
          {t("Todavía no hay repartidores registrados. El dueño los agrega en Portal → Repartidores con su nombre y teléfono; en cuanto haya uno, aquí podrá elegir su nombre y empezar a entregar.")}
        </p>
      ) : !me ? (
        <section className="mt-4" aria-label={t("Elegir repartidor")}>
          <h3 className="text-lg font-bold">{t("¿Quién eres?")}</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {t("Elige tu nombre para ver las entregas. Tu elección se guarda en este teléfono.")}
          </p>
          <div className="mt-3 space-y-2">
            {couriers.map((courier) => (
              <button
                key={courier.id}
                type="button"
                disabled={!courier.active}
                onClick={() => chooseCourier(courier)}
                aria-label={
                  t("Soy {name}", { name: courier.name }) +
                  (courier.active ? "" : t(" (desactivado)"))
                }
                className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border-2 border-[var(--border)] px-4 text-left font-bold disabled:opacity-50"
              >
                <span>{courier.name}</span>
                <span className="text-sm font-medium text-[var(--dim)]">
                  {courier.active ? courier.phone : t("Desactivado")}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-lg">
              {t("Hola, {name}", { name: me.name })}
            </p>
            <button
              type="button"
              onClick={changeCourier}
              className="min-h-10 rounded-full bg-[var(--space-surface-alt)] px-4 text-sm font-bold"
            >
              {t("Cambiar")}
            </button>
          </div>
          <div className="mt-3">
            <button
              type="button"
              onClick={toggleCourierSound}
              aria-pressed={courierSoundOn}
              className={
                "flex min-h-11 items-center gap-2 rounded-full px-4 font-bold " +
                (courierSoundOn
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--space-surface-alt)] text-[var(--dim)]")
              }
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6.5 9H3v6h3.5L11 19z" />
                {courierSoundOn ? (
                  <path d="M15 9.5a4 4 0 0 1 0 5M17.5 7a7.5 7.5 0 0 1 0 10" />
                ) : (
                  <path d="M15 9l6 6M21 9l-6 6" />
                )}
              </svg>
              {courierSoundOn ? t("Sonido activado") : t("Sonido silenciado")}
            </button>
            {courierSoundOn && !courierAudioReady ? (
              <p className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm font-semibold">
                {t("Toca la pantalla una vez para activar el sonido: cuando haya una entrega nueva, tu teléfono suena hasta que la aceptes.")}
              </p>
            ) : null}
            {courierWakeLockOn ? (
              <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-[var(--dim)]">
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-[#06c167]"
                  aria-hidden="true"
                />
                {t("Pantalla siempre encendida mientras Repartidor está abierta")}
              </p>
            ) : null}
            <StaffPushControl area="repartidor" driverId={courierId} />
          </div>
          {!me.active ? (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
            >
              {t("Estás desactivado: no puedes tomar entregas nuevas. El dueño puede activarte en Portal → Repartidores.")}
            </p>
          ) : null}
          {failure ? (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
            >
              {terr(failure)}
            </p>
          ) : null}
          {sharingNote && enCamino.length > 0 ? (
            <p className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm font-semibold">
              {sharingNote}
            </p>
          ) : null}

          <section className="mt-6" aria-label={t("Entregas disponibles")}>
            <h3 className="text-xl font-extrabold">
              {t("Entregas disponibles")}{" "}
              <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-0.5 text-sm font-bold">
                {available.length}
              </span>
            </h3>
            <div className="mt-3 space-y-3">
              {availableQuery.isPending ? (
                <SkeletonBar className="h-28 w-full rounded-2xl" />
              ) : available.length > 0 ? (
                available.map((order) => (
                  <CourierDeliveryCard
                    key={order.id}
                    order={order}
                    mode="disponible"
                    busy={busy || !me.active}
                    onClaim={(target) => claim.mutate(target)}
                  />
                ))
              ) : (
                <p className="text-sm text-[var(--dim)]">
                  {t("No hay entregas listas esperando repartidor ahora. Esta lista se actualiza sola cada pocos segundos.")}
                </p>
              )}
            </div>
          </section>

          <section className="mt-8" aria-label={t("Mis entregas")}>
            <h3 className="text-xl font-extrabold">
              {t("Mis entregas")}{" "}
              <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-0.5 text-sm font-bold">
                {inProgress.length}
              </span>
            </h3>
            <div className="mt-3 space-y-3">
              {mineQuery.isPending ? (
                <SkeletonBar className="h-28 w-full rounded-2xl" />
              ) : inProgress.length > 0 ? (
                inProgress.map((order) => (
                  <CourierDeliveryCard
                    key={order.id}
                    order={order}
                    mode="mia"
                    busy={busy}
                    photoBusy={uploadDeliveryPhoto.isPending}
                    sharingNote={sharingNote}
                    arrivedBusy={
                      arrivedNoticeMutation.isPending &&
                      arrivedNoticeMutation.variables?.id === order.id
                    }
                    arrivedNotice={arrivedNotices[order.id] ?? null}
                    onStep={(target, step) => advance.mutate({ order: target, step })}
                    onPhoto={(target, file) =>
                      uploadDeliveryPhoto.mutate({ order: target, file })
                    }
                    onArrivedNotice={(target) =>
                      arrivedNoticeMutation.mutate(target)
                    }
                  />
                ))
              ) : (
                <p className="text-sm text-[var(--dim)]">
                  {t("No tienes entregas en curso. Toma una de «Entregas disponibles» cuando haya.")}
                </p>
              )}
            </div>
          </section>

          {deliveredToday.length > 0 ? (
            <section className="mt-8" aria-label={t("Entregadas hoy")}>
              <h3 className="text-xl font-extrabold">{t("Entregadas hoy")}</h3>
              <div className="mt-3 space-y-3">
                {deliveredToday.map((order) => (
                  <CourierDeliveryCard
                    key={order.id}
                    order={order}
                    mode="mia"
                    busy={busy}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {courierAlertActive && courierAlertHeadline ? (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#067647] p-5"
              role="alertdialog"
              aria-modal="true"
              aria-label={t("Entrega nueva")}
            >
              <div className="w-full max-w-lg rounded-3xl bg-white p-6 text-center shadow-2xl motion-safe:animate-pulse">
                <p className="text-lg font-bold uppercase tracking-widest text-[#067647]">
                  {courierAlertHeadline.kind === "asignada"
                    ? t("¡Entrega asignada!")
                    : deliveryAlerts.length > 1
                      ? t("¡{n} entregas nuevas!", {
                          n: deliveryAlerts.length,
                        })
                      : t("¡Entrega nueva!")}
                </p>
                <p className="mt-3 text-6xl font-extrabold">
                  #{courierAlertHeadline.order.id}
                </p>
                <p className="mt-2 text-xl font-bold">
                  {t("Recoger en")} {courierAlertHeadline.order.branch}
                </p>
                <p className="mt-1 font-medium text-[var(--dim)]">
                  {courierAlertHeadline.order.deliveryAddress ?? ""}
                  {" · "}
                  {courierAlertHeadline.order.pickupTime !== PICKUP_ASAP
                    ? t("Entrega a las {time}", {
                        time: courierAlertHeadline.order.pickupTime ?? "",
                      })
                    : t("Lo antes posible")}
                  {" · "}
                  {money(courierAlertHeadline.order.total)}
                </p>
                <p className="mt-2 text-sm font-medium text-[var(--dim)]">
                  {courierAlertHeadline.kind === "asignada"
                    ? t("La cocina te asignó esta entrega: ve al restaurante por el pedido.")
                    : t("Hay una entrega lista esperando repartidor.")}
                </p>
                {courierAlertHeadline.kind === "disponible" ? (
                  <button
                    type="button"
                    disabled={busy || !me.active}
                    onClick={() => acceptFromAlert(courierAlertHeadline.order)}
                    className="mt-5 min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
                  >
                    {t("Aceptar entrega")}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDeliveryAlerts([])}
                    className="mt-5 min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white"
                  >
                    {t("Voy por el pedido")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDeliveryAlerts([])}
                  className="mt-2 min-h-11 w-full rounded-xl bg-[var(--space-surface-alt)] px-4 font-bold"
                >
                  {t("Ver después")}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </main>
  );
}


// Orden en que se muestra la semana en el portal: lunes primero. El
// arreglo de horarios guarda el índice 0 = domingo … 6 = sábado.
const PORTAL_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];


function AdminBranchCard({
  settings,
  onNotice,
}: {
  settings: BranchSettingsData;
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const [active, setActive] = useState(settings.active);
  const [paused, setPaused] = useState(settings.paused);
  const [whatsappPhone, setWhatsappPhone] = useState(settings.whatsappPhone);
  const [hours, setHours] = useState<DayHours[]>(() =>
    settings.hours.map((day) => ({ ...day })),
  );
  const [error, setError] = useState("");

  // Si el servidor trae otra configuración (otro dispositivo guardó),
  // el formulario se sincroniza con lo guardado. La comparación es por
  // valores, no por identidad: una recarga con los mismos datos no
  // borra los cambios que el dueño está escribiendo.
  const savedJsonRef = useRef(JSON.stringify(settings));
  useEffect(() => {
    const json = JSON.stringify(settings);
    if (json === savedJsonRef.current) return;
    savedJsonRef.current = json;
    setActive(settings.active);
    setPaused(settings.paused);
    setWhatsappPhone(settings.whatsappPhone);
    setHours(settings.hours.map((day) => ({ ...day })));
  }, [settings]);

  const status = branchStatusAt({ active, paused, hours });
  // «Abierto 24 horas» de la sucursal: está encendido cuando los 7
  // días están en modo 24 horas. El interruptor lo aplica a toda la
  // semana de una vez, sin tener que marcar día por día.
  const all24 = hours.length === 7 && hours.every((day) => day.allDay);
  const dirty =
    active !== settings.active ||
    paused !== settings.paused ||
    whatsappPhone.replace(/[^0-9]/g, "") !== settings.whatsappPhone ||
    JSON.stringify(hours) !== JSON.stringify(settings.hours);

  const save = useMutation({
    mutationFn: (args: {
      branch: Branch;
      active: boolean;
      paused: boolean;
      whatsappPhone: string;
      hours: DayHours[];
    }) => api.updateBranchSettings({ ...args, staffToken }),
    onSuccess: (_data, variables) => {
      // Lo recién guardado es la nueva base: la recarga que sigue no
      // debe tratarse como un cambio externo.
      savedJsonRef.current = JSON.stringify({
        branch: variables.branch,
        active: variables.active,
        paused: variables.paused,
        whatsappPhone: variables.whatsappPhone.replace(/[^0-9]/g, ""),
        hours: variables.hours,
      });
      void queryClient.invalidateQueries({ queryKey: ["branch-settings"] });
      setError("");
      onNotice(
        t("«{branch}» quedó guardada: {detail}", {
          branch: settings.branch,
          detail: !active
            ? t("la sucursal está desactivada y no recibe pedidos.")
            : paused
              ? t("la sucursal quedó marcada como cerrada por el momento.")
              : t("la sucursal quedó activa con su horario actualizado."),
        }),
      );
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("No se guardó la sucursal. Inténtalo de nuevo."),
      ),
  });

  const setDay = (index: number, patch: Partial<DayHours>) => {
    setHours((current) =>
      current.map((day, i) => (i === index ? { ...day, ...patch } : day)),
    );
  };

  const submit = () => {
    const waDigits = whatsappPhone.replace(/[^0-9]/g, "");
    if (waDigits.length > 0 && (waDigits.length < 10 || waDigits.length > 15)) {
      setError(
        t("Revisa el WhatsApp para avisos: debe tener entre 10 y 15 dígitos, con código de país (ej. 514 555 1234), o ir vacío."),
      );
      return;
    }
    for (const dayIndex of PORTAL_DAY_ORDER) {
      const day = hours[dayIndex];
      if (!day || day.closed || day.allDay) continue;
      if (!/^\d{2}:\d{2}$/.test(day.open) || !/^\d{2}:\d{2}$/.test(day.close)) {
        setError(
          t("Revisa el horario de {day}: elige la hora de apertura y la de cierre.", {
            day: DAY_NAMES_I18N[lang][dayIndex] ?? "",
          }),
        );
        return;
      }
      if (day.open >= day.close) {
        setError(
          t("Revisa el horario de {day}: la hora de cierre debe ser después de la de apertura.", {
            day: DAY_NAMES_I18N[lang][dayIndex] ?? "",
          }),
        );
        return;
      }
    }
    setError("");
    save.mutate({
      branch: settings.branch as Branch,
      active,
      paused,
      whatsappPhone,
      hours,
    });
  };

  return (
    <section
      aria-label={t("Sucursal {branch}", { branch: settings.branch })}
      className="mt-5 rounded-xl border border-[var(--border)] p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold leading-snug">{settings.branch}</h3>
          <p className="text-sm text-[var(--dim)]">Montréal</p>
        </div>
        <BranchStatusBadge state={status.state} />
      </div>

      <div className="mt-3 divide-y divide-[var(--border)]">
        <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 py-2">
          <span className="text-sm">
            <b className="text-base">{t("Sucursal activa")}</b>
            <span className="block text-[var(--dim)]">
              {t("Si la apagas, esta sucursal deja de recibir pedidos de todo tipo hasta que la vuelvas a activar.")}
            </span>
          </span>
          <input
            type="checkbox"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
            aria-label={t("Sucursal activa: {branch}", { branch: settings.branch })}
            className="h-6 w-6 shrink-0 accent-black"
          />
        </label>
        <label
          className={
            "flex min-h-12 items-center justify-between gap-3 py-2 " +
            (active ? "cursor-pointer" : "cursor-not-allowed opacity-50")
          }
        >
          <span className="text-sm">
            <b className="text-base">{t("Cerrada por el momento")}</b>
            <span className="block text-[var(--dim)]">
              {t("Pausa temporal, como en Uber Eats: no entran pedidos nuevos pero el horario se queda como está, y reabres con el mismo interruptor.")}
            </span>
          </span>
          <input
            type="checkbox"
            checked={paused}
            disabled={!active}
            onChange={(event) => setPaused(event.target.checked)}
            aria-label={t("Cerrada por el momento: {branch}", { branch: settings.branch })}
            className="h-6 w-6 shrink-0 accent-black"
          />
        </label>
        <label
          className={
            "flex min-h-12 items-center justify-between gap-3 py-2 " +
            (active ? "cursor-pointer" : "cursor-not-allowed opacity-50")
          }
        >
          <span className="text-sm">
            <b className="text-base">{t("Abierto 24 horas")}</b>
            <span className="block text-[var(--dim)]">
              {t("La sucursal recibe pedidos a cualquier hora, todos los días, sin tener que poner el horario día por día. Al apagarlo, cada día vuelve a su hora de apertura y cierre de abajo.")}
            </span>
          </span>
          <input
            type="checkbox"
            checked={all24}
            disabled={!active}
            onChange={(event) => {
              const on = event.target.checked;
              setHours((current) =>
                current.map((day) => ({
                  ...day,
                  allDay: on,
                  closed: on ? false : day.closed,
                })),
              );
            }}
            aria-label={t("Abierto 24 horas: {branch}", { branch: settings.branch })}
            className="h-6 w-6 shrink-0 accent-black"
          />
        </label>
        <div className="py-3">
          <label
            htmlFor={"whatsapp-" + settings.branch}
            className="flex items-center gap-2 text-base font-bold"
          >
            <span className="text-[#128c4a]">
              <WhatsAppGlyph className="h-5 w-5" />
            </span>
            {t("WhatsApp para avisos")}
          </label>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {t("El número de WhatsApp de esta sucursal. Con él, el cliente ve en su seguimiento el botón «Avisar al restaurante por WhatsApp» y te llega su pedido con el resumen ya escrito, por si no lo viste en cocina. Al personal no le hace falta: en Cocina cada pedido ya trae su propio botón para avisarle al cliente por WhatsApp cuando está listo. Si lo dejas vacío, el botón del cliente no aparece en esta sucursal.")}
          </p>
          <input
            id={"whatsapp-" + settings.branch}
            {...FIELDS.updateBranchSettings.whatsappPhone}
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            value={whatsappPhone}
            onChange={(event) => setWhatsappPhone(event.target.value)}
            placeholder="Ej. 514 555 1234"
            aria-describedby={"whatsapp-hint-" + settings.branch}
            className="mt-2 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 font-semibold outline-none focus:ring-2 focus:ring-black"
          />
          <p
            id={"whatsapp-hint-" + settings.branch}
            className="mt-1 text-xs text-[var(--dim)]"
          >
            {t("Con código de país si no es de Canadá o EE. UU. (ej. 52 para México). Se guarda en solo dígitos.")}
          </p>
          {whatsappLink(
            whatsappPhone,
            t("Hola, esta es una prueba del aviso por WhatsApp de Pozolería El Mariachi ({branch}).", {
              branch: settings.branch,
            }),
          ) ? (
            <a
              href={
                whatsappLink(
                  whatsappPhone,
                  t("Hola, esta es una prueba del aviso por WhatsApp de Pozolería El Mariachi ({branch}).", {
                    branch: settings.branch,
                  }),
                ) ?? "#"
              }
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-full border-2 border-[#128c4a] px-4 text-sm font-bold text-[#0d6e35]"
            >
              <WhatsAppGlyph className="h-4 w-4" />
              {t("Probar este WhatsApp")}
            </a>
          ) : null}
        </div>
      </div>

      <fieldset className="mt-2">
        <legend className="text-base font-bold">{t("Horario de la semana")}</legend>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          {t("Fuera de este horario no entran pedidos «lo antes posible» ni entregas; el cliente solo puede programar su recogida dentro del horario.")}
        </p>
        <div className="mt-2 divide-y divide-[var(--border)]">
          {PORTAL_DAY_ORDER.map((dayIndex) => {
            const day = hours[dayIndex] ?? {
              open: "11:00",
              close: "22:00",
              closed: false,
              allDay: false,
            };
            const dayName = DAY_NAMES_I18N[lang][dayIndex] ?? "";
            return (
              <div
                key={dayIndex}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5"
              >
                <span className="w-24 shrink-0 text-sm font-semibold">
                  {dayName}
                </span>
                {day.allDay ? (
                  <span className="text-sm font-semibold text-[#0d6e35]">
                    {t("Abierto 24 horas")}
                  </span>
                ) : (
                  <>
                    <label className="flex cursor-pointer items-center gap-1.5 text-sm">
                      <input
                        type="checkbox"
                        checked={day.closed}
                        onChange={(event) =>
                          setDay(dayIndex, { closed: event.target.checked })
                        }
                        aria-label={t("Cerrado el {day}", { day: dayName })}
                        className="h-5 w-5 shrink-0 accent-black"
                      />
                      {t("Cerrado")}
                    </label>
                    {!day.closed ? (
                  <span className="flex items-center gap-1.5">
                    <label
                      className="sr-only"
                      htmlFor={"open-" + settings.branch + "-" + dayIndex}
                    >
                      {t("Apertura del {day}", { day: dayName })}
                    </label>
                    <input
                      id={"open-" + settings.branch + "-" + dayIndex}
                      {...FIELDS.updateBranchSettings.hours.open}
                      type="time"
                      value={day.open}
                      onChange={(event) =>
                        setDay(dayIndex, { open: event.target.value })
                      }
                      className="min-h-10 rounded-lg bg-[var(--space-surface-alt)] px-2 py-1 outline-none focus:ring-2 focus:ring-black"
                    />
                    <span aria-hidden="true" className="text-[var(--dim)]">
                      –
                    </span>
                    <label
                      className="sr-only"
                      htmlFor={"close-" + settings.branch + "-" + dayIndex}
                    >
                      {t("Cierre del {day}", { day: dayName })}
                    </label>
                    <input
                      id={"close-" + settings.branch + "-" + dayIndex}
                      {...FIELDS.updateBranchSettings.hours.close}
                      type="time"
                      value={day.close}
                      onChange={(event) =>
                        setDay(dayIndex, { close: event.target.value })
                      }
                      className="min-h-10 rounded-lg bg-[var(--space-surface-alt)] px-2 py-1 outline-none focus:ring-2 focus:ring-black"
                    />
                      </span>
                    ) : null}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(error)}
        </p>
      ) : null}

      <button
        type="button"
        onClick={submit}
        disabled={!dirty || save.isPending}
        className="mt-4 min-h-11 w-full rounded-full bg-black px-4 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        {save.isPending ? t("Guardando…") : t("Guardar sucursal")}
      </button>
    </section>
  );
}

// Disponibilidad de los platillos SOLO en esta sucursal: la lista que
// el dueño revisa cuando en un restaurante se acaba algo y en los
// demás no. Cada interruptor se guarda al momento y no toca a las
// otras sucursales. Los platillos apagados en general (desde «Menú»)
// se muestran como ocultos en todas y aquí no se pueden encender.
function AdminBranchAvailability({
  branch,
  items,
  loading,
  error,
  onRetry,
  onNotice,
}: {
  branch: string;
  items: MenuItemData[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const [failure, setFailure] = useState("");
  const groups = useMemo(() => {
    const map = new Map<string, MenuItemData[]>();
    for (const item of items) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return [...map.entries()];
  }, [items]);

  const toggle = useMutation({
    mutationFn: (args: { id: number; available: boolean }) =>
      api.setMenuItemBranchAvailability({
        staffToken,
        id: args.id,
        branch: branch as Branch,
        available: args.available,
      }),
    onSuccess: (data, args) => {
      setFailure("");
      void queryClient.invalidateQueries({ queryKey: ["menu"] });
      onNotice(
        args.available
          ? t("«{name}» ya se vende otra vez en {branch}.", {
              name: tx(data.item.name),
              branch: branchShortName(branch),
            })
          : t("«{name}» quedó no disponible solo en {branch}: en las demás sucursales se sigue vendiendo.", {
              name: tx(data.item.name),
              branch: branchShortName(branch),
            }),
      );
    },
    onError: (err) =>
      setFailure(
        err instanceof Error
          ? err.message
          : t("No se guardó el cambio. Inténtalo de nuevo."),
      ),
  });

  const toggleOption = useMutation({
    mutationFn: (args: {
      id: number;
      group: string;
      option: string;
      available: boolean;
    }) =>
      api.setMenuItemOptionAvailability({
        staffToken,
        id: args.id,
        branch: branch as Branch,
        group: args.group,
        option: args.option,
        available: args.available,
      }),
    onSuccess: (data, args) => {
      setFailure("");
      void queryClient.invalidateQueries({ queryKey: ["menu"] });
      onNotice(
        args.available
          ? t("La opción «{option}» de «{name}» ya se puede elegir otra vez en {branch}.", {
              option: tx(args.option),
              name: tx(data.item.name),
              branch: branchShortName(branch),
            })
          : t("La opción «{option}» de «{name}» quedó no disponible solo en {branch}: el platillo se sigue vendiendo ahí con las demás opciones.", {
              option: tx(args.option),
              name: tx(data.item.name),
              branch: branchShortName(branch),
            }),
      );
    },
    onError: (err) =>
      setFailure(
        err instanceof Error
          ? err.message
          : t("No se guardó el cambio. Inténtalo de nuevo."),
      ),
  });

  return (
    <section aria-label={t("Platillos en esta sucursal")} className="mt-8">
      <h3 className="text-lg font-bold">{t("Platillos en esta sucursal")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Si algo se acaba solo aquí, apágalo en esta lista: desaparece del menú de esta sucursal y en las demás se sigue vendiendo. Y si lo que se acabó es solo una carne, apágala bajo su platillo: el platillo se sigue vendiendo aquí con las demás carnes. Todo se guarda al momento.")}
      </p>
      {failure ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(failure)}
        </p>
      ) : null}
      {loading ? (
        <SkeletonRows className="mt-4" count={4} />
      ) : error ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("No se pudieron cargar los platillos.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={onRetry}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        groups.map(([categoryName, list]) => (
          <div key={categoryName} className="mt-5">
            <h4 className="text-base font-bold">{tx(categoryName)}</h4>
            <div className="mt-2 space-y-2">
              {list.map((item) => {
                const offHere = item.unavailableBranches.includes(branch);
                const optionGroups = optionGroupsForItem(item);
                const sellsHere = item.available && !offHere;
                return (
                  <div key={item.id}>
                    <AdminSwitchRow
                      label={tx(item.name)}
                      sub={
                        !item.available
                          ? t("Oculto en todas las sucursales (se enciende en «Menú»)")
                          : offHere
                            ? t("No disponible en esta sucursal")
                            : t("Se vende en esta sucursal")
                      }
                      checked={sellsHere}
                      disabled={!item.available || toggle.isPending}
                      onToggle={() =>
                        toggle.mutate({ id: item.id, available: offHere })
                      }
                    />
                    {sellsHere && optionGroups.length > 0 ? (
                      <div className="ml-3 mt-1.5 space-y-1.5 border-l-2 border-[var(--border)] pl-3">
                        {optionGroups.map((groupDef) => (
                          <div key={groupDef.group}>
                            <p className="pt-1 text-xs font-bold text-[var(--dim)]">
                              {tx(item.name)} · {tx(groupDef.label)}
                            </p>
                            <div className="mt-1 space-y-1.5">
                              {groupDef.options.map((option) => {
                                const offEntry = (
                                  item.unavailableOptions ?? []
                                ).find(
                                  (unavailableOption) =>
                                    unavailableOption.branch === branch &&
                                    unavailableOption.group ===
                                      groupDef.group &&
                                    unavailableOption.option === option,
                                );
                                const optionOff = !!offEntry;
                                return (
                                  <AdminSwitchRow
                                    key={groupDef.group + ":" + option}
                                    label={tx(option)}
                                    sub={
                                      optionOff
                                        ? offEntry?.shared
                                          ? t("No disponible en esta sucursal (ingrediente compartido)")
                                          : t("No disponible en esta sucursal")
                                        : t("Se puede elegir en esta sucursal")
                                    }
                                    checked={!optionOff}
                                    disabled={toggleOption.isPending}
                                    onToggle={() =>
                                      toggleOption.mutate({
                                        id: item.id,
                                        group: groupDef.group,
                                        option,
                                        available: optionOff,
                                      })
                                    }
                                  />
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </section>
  );
}

// Repartidores propios del restaurante: el dueño los da de alta aquí
// (nombre y teléfono) y los activa o desactiva. La lista nace vacía:
// no hay ningún repartidor hasta que el dueño agrega el primero. En
// la vista «Repartidor» de la app, cada quien elige su nombre de esta
// misma lista para tomar entregas.
function AdminCouriers({
  onNotice,
}: {
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const couriersQuery = useQuery({
    queryKey: ["couriers"],
    queryFn: () => api.listCouriers({ staffToken }),
    ...STAFF_CACHE,
  });
  const couriers = couriersQuery.data?.couriers ?? [];

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["couriers"] });
  const showError = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? err.message : fallback);

  const add = useMutation({
    mutationFn: (args: { name: string; phone: string }) =>
      api.addCourier({ ...args, staffToken }),
    onSuccess: (data) => {
      invalidate();
      setName("");
      setPhone("");
      setError("");
      onNotice(
        t("«{name}» ya es repartidor: puede elegir su nombre en la pestaña «Repartidor» y tomar entregas.", {
          name: data.courier.name,
        }),
      );
    },
    onError: (err) =>
      showError(err, t("No se pudo agregar al repartidor. Inténtalo de nuevo.")),
  });

  const toggle = useMutation({
    mutationFn: (courier: CourierData) =>
      api.setCourierActive({ staffToken, id: courier.id, active: !courier.active }),
    onSuccess: (data) => {
      invalidate();
      setError("");
      onNotice(
        data.courier.active
          ? t("«{name}» quedó activo: ya puede tomar entregas.", {
              name: data.courier.name,
            })
          : t("«{name}» quedó desactivado: ya no puede tomar entregas nuevas.", {
              name: data.courier.name,
            }),
      );
    },
    onError: (err) =>
      showError(err, t("No se guardó el cambio. Inténtalo de nuevo.")),
  });

  const submit = () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setError(t("Escribe el nombre del repartidor."));
      return;
    }
    const digits = phone.replace(/[^0-9]/g, "");
    if (!/^\d{10,11}$/.test(digits)) {
      setError(t("Escribe un teléfono de 10 u 11 dígitos."));
      return;
    }
    setError("");
    add.mutate({ name: cleanName, phone: phone.trim() });
  };

  return (
    <section aria-label={t("Repartidores")} className="mt-5">
      <h3 className="text-lg font-bold">{t("Repartidores")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Son tus repartidores: cada uno abre la pestaña «Repartidor» en su teléfono, elige su nombre de esta lista y toma las entregas listas. Desactiva a quien ya no reparta para que no pueda tomar entregas nuevas.")}
      </p>

      <form
        className="mt-4 rounded-xl border border-[var(--border)] p-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <h4 className="font-bold">{t("Agregar repartidor")}</h4>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor="courier-name" className="text-sm font-semibold">
              {t("Nombre")}
            </label>
            <input
              id="courier-name"
              {...FIELDS.addCourier.name}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("Ej. Juan Pérez")}
              autoComplete="name"
              className="mt-1 min-h-11 w-full rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>
          <div>
            <label htmlFor="courier-phone" className="text-sm font-semibold">
              {t("Teléfono")}
            </label>
            <input
              id="courier-phone"
              {...FIELDS.addCourier.phone}
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Ej. 514 555 1234"
              autoComplete="tel"
              className="mt-1 min-h-11 w-full rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>
        </div>
        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
          >
            {terr(error)}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={add.isPending}
          className="mt-4 min-h-11 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
        >
          {add.isPending ? t("Agregando…") : t("Agregar repartidor")}
        </button>
      </form>

      <div className="mt-5">
        {couriersQuery.isPending ? (
          <SkeletonRows count={3} />
        ) : couriersQuery.isError ? (
          <p className="text-[var(--dim)]">
            {t("No se pudieron cargar los repartidores.")}{" "}
            <button
              type="button"
              className="font-bold underline"
              onClick={() => void couriersQuery.refetch()}
            >
              {t("Reintentar")}
            </button>
          </p>
        ) : couriers.length === 0 ? (
          <p className="rounded-xl bg-[var(--space-surface-alt)] px-4 py-4 text-sm font-medium">
            {t("Todavía no hay repartidores. Agrega el primero con el formulario de arriba: en cuanto exista, podrá elegir su nombre en la pestaña «Repartidor» y tomar entregas.")}
          </p>
        ) : (
          <div className="space-y-2">
            {couriers.map((courier) => (
              <AdminSwitchRow
                key={courier.id}
                label={courier.name}
                sub={
                  courier.active
                    ? t("{phone} · Activo: puede tomar entregas", {
                        phone: courier.phone,
                      })
                    : t("{phone} · Desactivado: no puede tomar entregas", {
                        phone: courier.phone,
                      })
                }
                checked={courier.active}
                disabled={toggle.isPending}
                onToggle={() => toggle.mutate(courier)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// ---------- Reportes de ventas (portal, para la contadora) ----------


type ReportPeriodUi = "dia" | "semana" | "mes";
type SalesReportData = ApiResponse<typeof api, "getSalesReport">["report"];

// Fecha de hoy «YYYY-MM-DD» en hora de Montréal.
function torontoTodayString(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

// Mueve la fecha ancla según el periodo: ±1 día, ±7 días o ±1 mes
// (con el día ajustado al último día del mes destino si hace falta).
function shiftReportAnchor(
  anchor: string,
  period: ReportPeriodUi,
  direction: 1 | -1,
): string {
  const [y = 0, m = 0, d = 0] = anchor.split("-").map(Number);
  if (!y || !m || !d) return anchor;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (period === "dia") {
    date.setUTCDate(date.getUTCDate() + direction);
  } else if (period === "semana") {
    date.setUTCDate(date.getUTCDate() + direction * 7);
  } else {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + direction);
    const lastDay = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
    ).getUTCDate();
    date.setUTCDate(Math.min(day, lastDay));
  }
  return (
    date.getUTCFullYear() +
    "-" +
    String(date.getUTCMonth() + 1).padStart(2, "0") +
    "-" +
    String(date.getUTCDate()).padStart(2, "0")
  );
}

const REPORT_PERIOD_OPTIONS: { value: ReportPeriodUi; label: string }[] = [
  { value: "dia", label: "Día" },
  { value: "semana", label: "Semana" },
  { value: "mes", label: "Mes" },
];

const REPORT_PERIOD_STEP_LABEL: Record<ReportPeriodUi, string> = {
  dia: "día",
  semana: "semana",
  mes: "mes",
};

// Reportes de ventas para la contadora: el dueño elige el periodo
// (día, semana de lunes a domingo o mes, en hora de Montréal) y una
// fecha dentro de él, ve el resumen con el desglose de TPS y TVQ, el
// detalle por sucursal, por día y por pedido, y descarga el mismo
// reporte en PDF. Todo sale de los pedidos guardados; los pagos en
// línea que nunca se confirmaron no cuentan como ventas.
// Portal → Inicio: «Predicción de hoy». Lo que la cocina puede
// esperar hoy según el historial propio del restaurante: pedidos
// esperados por hora (el promedio de los días de muestra), la hora
// pico y los platillos a preparar. La tarjeta siempre dice con
// cuántos pedidos se calculó: con poco historial es una guía
// aproximada, no una promesa.
function AdminDemandForecast({ branches }: { branches: string[] }) {
  const { t, tx } = useLang();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const [branch, setBranch] = useState<string>("");
  const forecastQuery = useQuery({
    queryKey: ["demand-forecast", branch],
    queryFn: () =>
      api.getDemandForecast({
        staffToken,
        ...(branch ? { branch } : {}),
      }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const forecast = forecastQuery.data?.forecast ?? null;
  const maxExpected = forecast
    ? Math.max(0, ...forecast.hourly.map((entry) => entry.expected))
    : 0;
  const hourLabel = (hour: number) => String(hour).padStart(2, "0") + ":00";
  const selectClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";
  return (
    <div className="mt-8 rounded-2xl border border-[var(--border)] px-4 py-4">
      <h3 className="font-bold">{t("Predicción de hoy")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Qué esperar hoy en la cocina: pedidos por hora y platillos a preparar, según tu propio historial.")}
      </p>
      <div className="mt-3">
        <label htmlFor="forecast-branch" className="text-sm font-semibold">
          {t("Sucursal")}
        </label>
        <select
          id="forecast-branch"
          value={branch}
          onChange={(event) => setBranch(event.target.value)}
          className={selectClass}
        >
          <option value="">{t("Todas las sucursales")}</option>
          {branches.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      {forecastQuery.isPending ? (
        <div aria-hidden="true" className="mt-4 space-y-3">
          <SkeletonBar className="h-6 w-48" />
          <SkeletonBar className="h-24 w-full rounded-2xl" />
        </div>
      ) : forecastQuery.isError || !forecast ? (
        <p className="mt-4 text-sm text-[var(--dim)]">
          {t("No se pudo cargar la predicción.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void forecastQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : forecast.sampleOrders === 0 ? (
        <p className="mt-4 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
          {t("Todavía no hay historial suficiente: la predicción se activa sola cuando entren pedidos.")}
        </p>
      ) : (
        <>
          <p className="mt-4 text-lg font-bold">
            {t("Pedidos esperados hoy: ~{n}", {
              n: Math.round(forecast.totalExpected),
            })}
          </p>
          {forecast.peakHour != null ? (
            <p className="mt-0.5 text-sm font-semibold text-[#a31621]">
              {t("Hora pico esperada: {time}", {
                time: hourLabel(forecast.peakHour),
              })}
            </p>
          ) : null}

          <div
            className="mt-4 flex items-end gap-1"
            role="img"
            aria-label={t("Pedidos esperados hoy: ~{n}", {
              n: Math.round(forecast.totalExpected),
            })}
          >
            {forecast.hourly.map((entry) => {
              const isPeak = entry.hour === forecast.peakHour;
              const heightPct =
                maxExpected > 0
                  ? Math.max(entry.expected > 0 ? 8 : 0, (entry.expected / maxExpected) * 100)
                  : 0;
              return (
                <div
                  key={entry.hour}
                  className="flex min-w-0 flex-1 flex-col items-center gap-1"
                  title={hourLabel(entry.hour) + ": ~" + entry.expected}
                >
                  <span
                    className={
                      "text-[10px] font-semibold " +
                      (isPeak ? "text-[#a31621]" : "text-[var(--dim)]")
                    }
                  >
                    {entry.expected > 0 ? entry.expected : ""}
                  </span>
                  <div className="flex h-24 w-full items-end">
                    <div
                      className={
                        "w-full rounded-t " +
                        (isPeak ? "bg-[#a31621]" : "bg-[#c9c9c9]")
                      }
                      style={{ height: heightPct + "%" }}
                    />
                  </div>
                  <span className="text-[10px] text-[var(--dim)]">
                    {entry.hour}
                  </span>
                </div>
              );
            })}
          </div>

          {forecast.topDishes.length > 0 ? (
            <div className="mt-5">
              <h4 className="text-sm font-bold">{t("Platillos a preparar")}</h4>
              <ul className="mt-2 divide-y divide-[var(--border)]">
                {forecast.topDishes.map((dish) => (
                  <li
                    key={dish.key}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <span className="min-w-0 font-semibold">{tx(dish.name)}</span>
                    <span className="shrink-0 text-sm text-[var(--dim)]">
                      {t("~{qty} porciones", { qty: dish.expectedQty })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="mt-4 text-xs text-[var(--dim)]">
            {t("Basado en {count} pedidos de las últimas 8 semanas. Con pocos pedidos es una guía aproximada; mejora sola con cada pedido real.", {
              count: forecast.sampleOrders,
            })}
          </p>
        </>
      )}
    </div>
  );
}


// ============================================================
// Historial de pedidos del Portal (Reportes): la lista ya no es
// una columna interminable de comandas: se agrupa por día con
// encabezados plegables (fecha, cuántos pedidos y total del
// día), las filas son compactas (código, hora, cliente,
// sucursal, modalidad, total y estado de pago) y tocar una fila
// abre el detalle completo del pedido. Arriba, una búsqueda por
// código público o por número consecutivo que consulta TODOS
// los pedidos (no solo los recientes) vía searchOrders.
// ============================================================

type ReportOrderRowData = SalesReportData["orders"][number];

type TFunction = ReturnType<typeof useLang>["t"];

function paymentStatusText(paymentStatus: string, t: TFunction): string {
  return paymentStatus === "pagado"
    ? t("Pagado en línea")
    : paymentStatus === "procesando"
      ? t("Pago en línea sin confirmar · Completado")
      : t("Pagar al recoger");
}

function fullOrderPaymentText(
  order: {
    cancelledAt: string | null;
    deliveryMode: string | null;
    paymentStatus: string;
  },
  t: TFunction,
): string {
  if (order.cancelledAt != null) {
    return order.deliveryMode === "expres"
      ? t("Cancelado · Cobrado (Exprés)")
      : t("Cancelado");
  }
  return paymentStatusText(order.paymentStatus, t);
}

function ReportOrderCompactRow({
  order,
  onOpen,
}: {
  order: ReportOrderRowData;
  onOpen: () => void;
}) {
  const { t } = useLang();
  const code = order.code ?? "#" + order.id;
  return (
    <button
      type="button"
      data-testid={"report-order-row-" + order.id}
      aria-label={t("Ver el detalle del pedido {code}", { code })}
      onClick={onOpen}
      className="pressable flex w-full items-center gap-3 px-3 py-2.5 text-left"
    >
      <span className="w-[4.5rem] shrink-0 font-extrabold tracking-wide">
        {code}
      </span>
      <span className="w-14 shrink-0 text-sm font-semibold text-[var(--dim)]">
        {order.time}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{order.name}</span>
        <span className="block truncate text-xs font-medium text-[var(--dim)]">
          {order.branch} ·{" "}
          {order.fulfillment === "entrega"
            ? t("A domicilio")
            : t("Para recoger")}
          {" · "}
          {order.autoAnnulled
            ? t("Anulado automático") +
              (order.paymentStatus === "pagado"
                ? " · " + t("Cobrado (Exprés)")
                : order.paymentStatus === "reembolsado"
                  ? " · " + t("Reembolsado")
                  : " · " + t("Sin pago"))
            : order.cancelled
              ? t("Cancelado · Cobrado (Exprés)")
              : paymentStatusText(order.paymentStatus, t)}
        </span>
      </span>
      <span className="shrink-0 font-extrabold">{money(order.total)}</span>
      <span aria-hidden="true" className="shrink-0 text-[var(--dim)]">
        ›
      </span>
    </button>
  );
}

function FullOrderCompactRow({
  order,
  onOpen,
}: {
  order: Order;
  onOpen: () => void;
}) {
  const { t, lang } = useLang();
  const code = orderCodeLabel(order);
  return (
    <button
      type="button"
      data-testid={"search-order-row-" + order.id}
      aria-label={t("Ver el detalle del pedido {code}", { code })}
      onClick={onOpen}
      className="pressable flex w-full items-center gap-3 px-3 py-2.5 text-left"
    >
      <span className="w-[4.5rem] shrink-0 font-extrabold tracking-wide">
        {code}
      </span>
      <span className="w-14 shrink-0 text-sm font-semibold text-[var(--dim)]">
        {clockTime(order.createdAt, lang)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{order.name}</span>
        <span className="block truncate text-xs font-medium text-[var(--dim)]">
          {order.branch} ·{" "}
          {order.fulfillment === "entrega"
            ? t("A domicilio")
            : t("Para recoger")}
          {" · "}
          {fullOrderPaymentText(order, t)}
        </span>
      </span>
      <span className="shrink-0 font-extrabold">{money(order.total)}</span>
      <span aria-hidden="true" className="shrink-0 text-[var(--dim)]">
        ›
      </span>
    </button>
  );
}

function GroupedReportOrders({
  orders,
  dayLabel,
  onOpenOrder,
}: {
  orders: ReportOrderRowData[];
  dayLabel: (date: string) => string;
  onOpenOrder: (id: number) => void;
}) {
  const { t } = useLang();
  const groups = useMemo(() => {
    const byDate = new Map<string, ReportOrderRowData[]>();
    for (const order of orders) {
      const list = byDate.get(order.date) ?? [];
      list.push(order);
      byDate.set(order.date, list);
    }
    return [...byDate.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, dayOrders]) => ({
        date,
        // Dentro del día, del más nuevo al más viejo con una
        // ordenación EXPLÍCITA (hora de Montréal descendente y el
        // id de desempate): antes se invertía la lista ascendente
        // del servidor, un supuesto frágil que se voltearía en
        // silencio si el servidor cambiara su orden (auditoría
        // 2026-12-03). La fila trae fecha y hora de Montréal, no
        // el instante completo: hora + id equivale al instante.
        orders: [...dayOrders].sort(
          (a, b) => b.time.localeCompare(a.time) || b.id - a.id,
        ),
        total: dayOrders.reduce((sum, order) => sum + order.total, 0),
      }));
  }, [orders]);
  // Solo el día más reciente nace abierto; el resto, plegado,
  // para que la página no se vea llena.
  const [openDates, setOpenDates] = useState<ReadonlySet<string>>(
    () => new Set(groups.length > 0 && groups[0] ? [groups[0].date] : []),
  );
  const toggleDate = (date: string) => {
    setOpenDates((current) => {
      const next = new Set(current);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  };
  return (
    <div className="mt-3 space-y-2">
      {groups.map((group) => {
        const open = openDates.has(group.date);
        return (
          <section
            key={group.date}
            data-testid={"report-day-group-" + group.date}
            className="overflow-hidden rounded-2xl border border-[var(--border)]"
          >
            <button
              type="button"
              aria-expanded={open}
              onClick={() => toggleDate(group.date)}
              className="flex w-full items-center gap-3 bg-[var(--space-surface-alt)] px-3 py-2.5 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-extrabold capitalize">
                  {dayLabel(group.date)}
                </span>
                <span className="block text-xs font-semibold text-[var(--dim)]">
                  {group.orders.length === 1
                    ? t("1 pedido")
                    : t("{n} pedidos", { n: group.orders.length })}
                </span>
              </span>
              <span className="shrink-0 font-extrabold">
                {money(group.total)}
              </span>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={
                  "h-4 w-4 shrink-0 transition-transform " +
                  (open ? "rotate-180" : "")
                }
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {open ? (
              <ul className="divide-y divide-[var(--border)]">
                {group.orders.map((order) => (
                  <li key={order.id}>
                    <ReportOrderCompactRow
                      order={order}
                      onOpen={() => onOpenOrder(order.id)}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

// Detalle completo de un pedido para el encargado: líneas con
// sus opciones, totales con impuestos, pago, reembolsos,
// cambios, crédito y datos de entrega. El número consecutivo
// queda como referencia secundaria pequeña («#62») para
// resolver referencias viejas; el identificador principal es
// el código.
function AdminOrderDetailModal({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const [isTest, setIsTest] = useState(order.isTest);
  const [alsoInClover, setAlsoInClover] = useState(order.alsoInClover);
  const [flagsError, setFlagsError] = useState("");
  const saveFlags = useMutation({
    mutationFn: (patch: { isTest?: boolean; alsoInClover?: boolean }) =>
      api.setOrderAdminFlags({ staffToken, orderId: order.id, ...patch }),
    onSuccess: (data) => {
      setIsTest(data.isTest);
      setAlsoInClover(data.alsoInClover);
      setFlagsError("");
    },
    onError: (err) =>
      setFlagsError(
        err instanceof Error ? err.message : t("No se pudo guardar."),
      ),
  });
  const isDelivery = order.fulfillment === "entrega";
  const stageText =
    order.cancelledAt != null
      ? order.autoCancelledAt != null
        ? t("Anulado automático")
        : t("Cancelado")
      : order.stage === 0
        ? t("Recibido")
        : order.stage === 1
          ? t("En preparación")
          : order.stage === 2
            ? t("Listo")
            : t("Completado");
  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("Detalle del pedido")}
    >
      <div
        data-testid="admin-order-detail"
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-[var(--surface)] p-5 sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-3xl font-extrabold leading-none tracking-tight">
              {orderCodeLabel(order)}
            </p>
            <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
              #{order.id} · {order.branch}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Cerrar")}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-xl font-bold"
          >
            ×
          </button>
        </div>
        <dl className="mt-4 space-y-1.5 text-sm">
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 font-semibold text-[var(--dim)]">
              {t("Cliente")}
            </dt>
            <dd className="font-bold">
              {order.name} · {order.phone}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 font-semibold text-[var(--dim)]">
              {t("Fecha y hora")}
            </dt>
            <dd>
              {new Date(order.createdAt).toLocaleString(
                lang === "fr"
                  ? "fr-CA"
                  : lang === "en"
                    ? "en-CA"
                    : "es-MX",
                { timeZone: "America/Toronto" },
              )}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 font-semibold text-[var(--dim)]">
              {t("Estado")}
            </dt>
            <dd>
              {stageText}
              {order.pickupTime
                ? " · " +
                  t("Hora elegida: {time}", { time: order.pickupTime })
                : ""}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 font-semibold text-[var(--dim)]">
              {t("Pago")}
            </dt>
            <dd>{fullOrderPaymentText(order, t)}</dd>
          </div>
          {isDelivery ? (
            <>
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 font-semibold text-[var(--dim)]">
                  {t("Dirección")}
                </dt>
                <dd>
                  {order.deliveryAddress ?? ""}
                  {order.deliveryUnit
                    ? t(" · Depto {unit}", { unit: order.deliveryUnit })
                    : ""}
                  {order.deliveryMode === "expres"
                    ? " · " + t("Exprés")
                    : " · " + t("Delivery básico")}
                </dd>
              </div>
              {order.deliveryNotes ? (
                <div className="flex gap-2">
                  <dt className="w-28 shrink-0 font-semibold text-[var(--dim)]">
                    {t("Notas")}
                  </dt>
                  <dd>{order.deliveryNotes}</dd>
                </div>
              ) : null}
              {order.courierName ? (
                <div className="flex gap-2">
                  <dt className="w-28 shrink-0 font-semibold text-[var(--dim)]">
                    {t("Repartidor")}
                  </dt>
                  <dd>{order.courierName}</dd>
                </div>
              ) : null}
            </>
          ) : null}
          {order.cancelledAt != null ? (
            <div className="flex gap-2">
              <dt className="w-28 shrink-0 font-semibold text-[var(--dim)]">
                {t("Cancelado")}
              </dt>
              <dd>{clockTime(order.cancelledAt, lang)}</dd>
            </div>
          ) : null}
        </dl>
        <div className="mt-4 space-y-3">
          {order.lines.map((line, index) => {
            const { dish, rows, removals } = ticketRows(line);
            return (
              <section
                key={index}
                className="border-t border-dashed border-[var(--border)] pt-2"
              >
                <h4 className="text-base font-bold">
                  <span className="mr-2">{line.count} ×</span>
                  {translateTicketPart(lang, "dish", dish)}
                  <span className="float-right">
                    {money(line.cents * line.count)}
                  </span>
                </h4>
                {removals.length > 0 ? (
                  <p className="mt-1 flex flex-wrap gap-1.5 pl-4">
                    {removals.map((removal, removalIndex) => (
                      <span
                        key={removalIndex}
                        className="inline-block rounded-md bg-[#fdecea] px-2 py-0.5 text-sm font-extrabold uppercase tracking-wide text-[#b02a12] ring-2 ring-[#d92d20]"
                      >
                        {translateTicketPart(lang, "value", removal.value)}
                      </span>
                    ))}
                  </p>
                ) : null}
                <dl className="mt-1 space-y-0.5 pl-4 text-sm">
                  {rows.map((row) => (
                    <div key={row.field} className="flex gap-2">
                      <dt className="shrink-0 font-semibold text-[var(--dim)]">
                        {translateTicketPart(lang, "field", row.field)}:
                      </dt>
                      <dd>
                        <TicketValue value={row.value} lang={lang} />
                      </dd>
                    </div>
                  ))}
                </dl>
                {line.swap ? (
                  <p className="mt-1 pl-4 text-sm font-semibold text-[var(--dim)]">
                    {line.swap.state === "accepted" && line.swap.chosenOption
                      ? t(
                          "Cambio confirmado por el cliente · {dish} con {option}",
                          {
                            dish: translateTicketPart(lang, "dish", dish),
                            option: line.swap.chosenOption,
                          },
                        )
                      : line.swap.state === "accepted"
                        ? t("Cambio aceptado")
                        : line.swap.state === "rejected"
                          ? t("Cambio rechazado")
                          : t("Cambio ofrecido, esperando respuesta")}
                  </p>
                ) : null}
              </section>
            );
          })}
        </div>
        <div className="mt-4 border-t-2 border-dashed border-[var(--border)] pt-3">
          <ReceiptBreakdown
            subtotal={order.subtotal}
            discount={order.discount}
            couponCode={order.couponCode}
            discountSource={order.discountSource}
            deliveryFee={order.deliveryFee}
            deliveryKm={order.deliveryKm}
            showDelivery={order.deliveryFee > 0}
            tps={order.tps}
            tvq={order.tvq}
            tip={order.tip}
            total={order.total}
            itemRemovals={order.itemRemovals}
            creditUsed={order.creditUsed}
            creditEarned={order.creditEarned}
          />
        </div>
        <div className="mt-4 border-t border-[var(--border)] pt-3">
          <p className="text-sm font-bold">{t("Cierre mensual")}</p>
          <label className="mt-2 flex items-center justify-between gap-3 text-sm">
            <span>
              {t("Marcar como prueba")}
              <span className="block text-xs font-semibold text-[var(--dim)]">
                {t(
                  "El cierre lo excluye de las ventas y lo cuenta como excluido; no se borra.",
                )}
              </span>
            </span>
            <input
              type="checkbox"
              data-testid="order-flag-test"
              checked={isTest}
              disabled={saveFlags.isPending}
              onChange={(event) =>
                saveFlags.mutate({ isTest: event.target.checked })
              }
              className="h-6 w-6 shrink-0 accent-[#a31621]"
            />
          </label>
          <label className="mt-2 flex items-center justify-between gap-3 text-sm">
            <span>
              {t("También registrado en Clover")}
              <span className="block text-xs font-semibold text-[var(--dim)]">
                {t(
                  "Marca manual (no hay conexión con Clover): el cierre cuenta la venta una sola vez.",
                )}
              </span>
            </span>
            <input
              type="checkbox"
              data-testid="order-flag-clover"
              checked={alsoInClover}
              disabled={saveFlags.isPending}
              onChange={(event) =>
                saveFlags.mutate({ alsoInClover: event.target.checked })
              }
              className="h-6 w-6 shrink-0 accent-[#a31621]"
            />
          </label>
          {flagsError ? (
            <p className="mt-2 text-sm font-semibold text-[#b02a12]">
              {flagsError}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function AdminReports() {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang, terr } = useLang();
  const [period, setPeriod] = useState<ReportPeriodUi>("dia");
  const [anchor, setAnchor] = useState<string>(() => torontoTodayString());
  // Filtro de sucursal de la LISTA de pedidos: sin filtro la lista
  // mezcla las tres sucursales (la queja del dueño); con filtro se
  // ven solo los pedidos de esa sucursal. Los totales del periodo
  // no cambian (ya traen su desglose por sucursal).
  const [branchFilter, setBranchFilter] = useState<string>("");
  // Búsqueda de pedidos por código público o número consecutivo:
  // consulta el servidor (searchOrders) para encontrar también
  // pedidos viejos fuera del periodo. Mientras hay resultados,
  // la lista del periodo se reemplaza por ellos.
  const [searchInput, setSearchInput] = useState("");
  const [searchResults, setSearchResults] = useState<Order[] | null>(null);
  const [searchError, setSearchError] = useState("");
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [detailError, setDetailError] = useState("");
  const searchMutation = useMutation({
    mutationFn: (query: string) =>
      api.searchOrders({ staffToken, query }),
    onSuccess: (data) => {
      setSearchResults(data.orders);
      setSearchError("");
    },
    onError: (err) => {
      setSearchResults(null);
      setSearchError(terr(err.message));
    },
  });
  const detailMutation = useMutation({
    mutationFn: (id: number) =>
      api.getAdminOrderDetail({ staffToken, id }),
    onSuccess: (data) => {
      setDetailOrder(data.order);
      setDetailError("");
    },
    onError: (err) => setDetailError(terr(err.message)),
  });
  const [pdfError, setPdfError] = useState("");
  // El PDF generado vive como archivo real en memoria (nombre .pdf
  // y tipo application/pdf): el teléfono lo guarda con su nombre y
  // la app de Archivos lo abre, cosa que el enlace del almacén de
  // archivos no lograba (se sirve aislado y con una ruta sin nombre).
  const [pdfReady, setPdfReady] = useState<{
    fileName: string;
    objectUrl: string;
  } | null>(null);
  const pdfFileRef = useRef<File | null>(null);
  const pdfUrlRef = useRef<string | null>(null);

  const clearPdf = () => {
    if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    pdfUrlRef.current = null;
    pdfFileRef.current = null;
    setPdfReady(null);
  };

  const savePdfFile = (fileName: string) => {
    const url = pdfUrlRef.current;
    if (!url) return;
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  // Guardar el PDF desde el menú de compartir del teléfono («Guardar
  // en Archivos», WhatsApp, correo…) cuando el navegador lo permite;
  // si no, descarga normal del archivo.
  const sharePdf = async () => {
    const file = pdfFileRef.current;
    if (!file) return;
    type FileShare = { files: File[]; title: string };
    const nav = navigator as {
      canShare?: (data: FileShare) => boolean;
      share?: (data: FileShare) => Promise<void>;
    };
    const data: FileShare = { files: [file], title: file.name };
    if (nav.share && nav.canShare?.(data)) {
      try {
        await nav.share(data);
      } catch (err) {
        // Cerrar el menú de compartir no es un error; cualquier otra
        // falla cae a la descarga normal del archivo.
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        savePdfFile(file.name);
      }
      return;
    }
    savePdfFile(file.name);
  };

  const reportQuery = useQuery({
    queryKey: ["sales-report", period, anchor, lang],
    queryFn: () => api.getSalesReport({ staffToken, period, anchor, lang }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const report: SalesReportData | null = reportQuery.data?.report ?? null;

  const download = useMutation({
    mutationFn: () => api.downloadSalesReportPdf({ staffToken, period, anchor, lang }),
    onSuccess: (data) => {
      setPdfError("");
      // base64 → archivo PDF real en memoria, con su nombre y tipo.
      let file: File | null = null;
      try {
        const binary = atob(data.pdfBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        file = new File([bytes], data.fileName, {
          type: "application/pdf",
        });
      } catch {
        file = null;
      }
      if (!file) {
        setPdfError(t("No se pudo preparar el PDF. Inténtalo de nuevo."));
        return;
      }
      clearPdf();
      const objectUrl = URL.createObjectURL(file);
      pdfUrlRef.current = objectUrl;
      pdfFileRef.current = file;
      setPdfReady({ fileName: data.fileName, objectUrl });
      // Descarga inmediata del archivo; el panel de abajo deja
      // guardarlo o compartirlo por si el navegador la bloquea.
      savePdfFile(data.fileName);
    },
    onError: (err) =>
      setPdfError(
        err instanceof Error
          ? err.message
          : t("No se pudo generar el PDF. Inténtalo de nuevo."),
      ),
  });

  const changePeriod = (next: ReportPeriodUi) => {
    setPeriod(next);
    clearPdf();
    setPdfError("");
  };
  const changeAnchor = (next: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return;
    setAnchor(next);
    clearPdf();
    setPdfError("");
  };

  const stepLabel = t(REPORT_PERIOD_STEP_LABEL[period]);
  const filteredOrders = report
    ? branchFilter
      ? report.orders.filter((order) => order.branch === branchFilter)
      : report.orders
    : [];
  // La lista del servidor viene en orden cronológico ASCENDENTE:
  // el corte visible se queda con los 200 MÁS RECIENTES (la cola
  // de la lista), no con los 200 más viejos — antes, en periodos
  // con más de 200 pedidos, los días nuevos desaparecían de la
  // pantalla y lo oculto era justo lo nuevo (auditoría
  // 2026-12-03). La nota «…y N pedidos más» sigue contando los
  // ocultos de verdad, y el PDF se genera en el servidor con los
  // datos completos: este corte es solo de pantalla.
  const visibleOrders = filteredOrders.slice(-200);

  return (
    <section aria-label={t("Reportes de ventas")} className="mt-5">
      <h3 className="text-lg font-bold">{t("Reportes de ventas")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Las ventas de tus restaurantes con el desglose de impuestos, listas para tu contadora. Elige el periodo y la fecha, revisa el resumen y descarga el PDF.")}
      </p>

      <div
        role="group"
        aria-label={t("Periodo del reporte")}
        className="mt-4 grid grid-cols-3 gap-1 rounded-full bg-[var(--space-surface-alt)] p-1"
      >
        {REPORT_PERIOD_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => changePeriod(option.value)}
            aria-pressed={period === option.value}
            className={
              "min-h-10 rounded-full text-sm font-semibold " +
              (period === option.value
                ? "bg-black text-white"
                : "text-[var(--text)]")
            }
          >
            {t(option.label)}
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() =>
            changeAnchor(shiftReportAnchor(anchor, period, -1))
          }
          aria-label={t("Anterior {step}", { step: stepLabel })}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-xl font-bold"
        >
          ‹
        </button>
        <label htmlFor="report-anchor" className="sr-only">
          {t("Fecha del reporte")}
        </label>
        <input
          id="report-anchor"
          {...FIELDS.getSalesReport.anchor}
          type="date"
          value={anchor}
          onChange={(event) => changeAnchor(event.target.value)}
          className="min-h-11 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
        />
        <button
          type="button"
          onClick={() => changeAnchor(torontoTodayString())}
          className="min-h-11 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-4 text-sm font-semibold"
        >
          {t("Hoy")}
        </button>
        <button
          type="button"
          onClick={() => changeAnchor(shiftReportAnchor(anchor, period, 1))}
          aria-label={t("Siguiente {step}", { step: stepLabel })}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-xl font-bold"
        >
          ›
        </button>
      </div>

      {reportQuery.isPending ? (
        <div aria-hidden="true" className="mt-5 space-y-3">
          <SkeletonBar className="h-24 w-full rounded-2xl" />
          <SkeletonBar className="h-40 w-full rounded-2xl" />
        </div>
      ) : reportQuery.isError ? (
        <p className="mt-5 text-[var(--dim)]">
          {t("No se pudo cargar el reporte.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void reportQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : report ? (
        <div className="mt-5">
          <p className="text-base font-bold leading-snug">{report.label}</p>
          <p className="text-sm text-[var(--dim)]">
            {report.startDate === report.endDate
              ? report.startDate
              : t("Del {start} al {end}", {
                  start: report.startDate,
                  end: report.endDate,
                })}
            {t(" · Hora de Montréal")}
          </p>

          <button
            type="button"
            onClick={() => download.mutate()}
            disabled={download.isPending}
            className="mt-4 min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
          >
            {download.isPending
              ? t("Generando el PDF…")
              : t("Descargar PDF para la contadora")}
          </button>
          {pdfError ? (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
            >
              {terr(pdfError)}
            </p>
          ) : null}
          {pdfReady ? (
            <div className="mt-3 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35]">
              <p>{t("PDF listo: {name}", { name: pdfReady.fileName })}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void sharePdf()}
                  className="min-h-10 rounded-full bg-[#0d6e35] px-4 font-semibold text-white"
                >
                  {t("Guardar o compartir el PDF")}
                </button>
                <a
                  href={pdfReady.objectUrl}
                  download={pdfReady.fileName}
                  className="flex min-h-10 items-center rounded-full bg-white px-4 font-semibold text-[#0d6e35] underline"
                >
                  {t("Descargar el archivo")}
                </a>
              </div>
              <p className="mt-2 font-medium">
                {t("Con «Guardar o compartir» lo guardas en tus Archivos o se lo mandas a tu contadora.")}
              </p>
            </div>
          ) : null}

          {report.totals.orderCount === 0 ? (
            <p className="mt-4 rounded-xl bg-[var(--space-surface-alt)] px-4 py-4 text-sm font-medium">
              {t("No hay pedidos en este periodo. El PDF se puede descargar igual: saldrá con los totales en cero.")}
            </p>
          ) : (
            <>
              <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[
                  {
                    label: t("Pedidos"),
                    value: String(report.totals.orderCount),
                  },
                  { label: t("Ventas (subtotal)"), value: money(report.totals.subtotal) },
                  ...(report.totals.discounts > 0
                    ? [
                        {
                          label: t("Descuentos (cupones y bienvenida)"),
                          value: "−" + money(report.totals.discounts),
                        },
                      ]
                    : []),
                  { label: t("Envíos"), value: money(report.totals.deliveryFees) },
                  { label: t("TPS (5%)"), value: money(report.totals.tps) },
                  { label: t("TVQ (9.975%)"), value: money(report.totals.tvq) },
                  { label: t("Propinas"), value: money(report.totals.tips) },
                  ...(report.totals.creditUsed > 0
                    ? [
                        {
                          label: t("Crédito Mariachi usado"),
                          value: "−" + money(report.totals.creditUsed),
                        },
                      ]
                    : []),
                  ...(report.totals.creditEarned > 0
                    ? [
                        {
                          label: t("Crédito Mariachi ganado"),
                          value: money(report.totals.creditEarned),
                        },
                      ]
                    : []),
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-[var(--border)] px-3 py-2.5"
                  >
                    <dt className="text-xs font-medium text-[var(--dim)]">
                      {stat.label}
                    </dt>
                    <dd className="mt-0.5 text-lg font-bold tabular-nums leading-tight">
                      {stat.value}
                    </dd>
                  </div>
                ))}
                <div className="col-span-2 rounded-xl bg-black px-3 py-2.5 text-white sm:col-span-3">
                  <dt className="text-xs font-medium text-white/70">
                    {t("Total del periodo")}
                  </dt>
                  <dd className="mt-0.5 text-xl font-bold tabular-nums leading-tight">
                    {money(report.totals.total)}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-sm text-[var(--dim)]">
                {t("{a} pagados en línea ({ta}) · {b} por cobrar al recoger ({tb})", {
                  a: report.paidOnlineCount,
                  ta: money(report.paidOnlineTotal),
                  b: report.payAtPickupCount,
                  tb: money(report.payAtPickupTotal),
                })}
                <br />
                {t("{a} para recoger · {b} a domicilio", {
                  a: report.pickupCount,
                  b: report.deliveryCount,
                })}
                {report.salaCount > 0
                  ? " " +
                    t("· {c} en el local", { c: report.salaCount })
                  : ""}
              </p>
            </>
          )}

          <p className="mt-3 text-xs text-[var(--dim)]">
            {t("Incluye los pedidos pagados en línea y los de pagar al recoger. Los pagos en línea que nunca se confirmaron no cuentan como ventas, salvo que la cocina haya completado el pedido: ese sí cuenta, marcado «sin confirmar». El TPS y la TVQ son los de cada pedido, ya redondeados al cobrar.")}
          </p>

          {report.totals.orderCount > 0 ? (
            <>
              <h4 className="mt-6 font-bold">{t("Por sucursal")}</h4>
              <ul className="mt-2 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {report.branches.map((branchRow) => (
                  <li
                    key={branchRow.branch}
                    className="flex items-center gap-3 py-2.5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold leading-snug">
                        {branchShortName(branchRow.branch)}
                      </span>
                      <span className="block text-xs text-[var(--dim)]">
                        {t("{n} pedidos · TPS {tps} · TVQ {tvq}", {
                          n: branchRow.orderCount,
                          tps: money(branchRow.tps),
                          tvq: money(branchRow.tvq),
                        })}
                      </span>
                    </span>
                    <span className="font-bold">{money(branchRow.total)}</span>
                  </li>
                ))}
              </ul>

              {period !== "dia" ? (
                <>
                  <h4 className="mt-6 font-bold">{t("Por día")}</h4>
                  <ul className="mt-2 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                    {report.days.map((dayRow) => (
                      <li
                        key={dayRow.date}
                        className="flex items-center gap-3 py-2.5"
                      >
                        <span className="min-w-0 flex-1">
                          <span
                            className={
                              "block font-semibold capitalize leading-snug " +
                              (dayRow.orderCount === 0
                                ? "text-[var(--dim)]"
                                : "")
                            }
                          >
                            {dayRow.label}
                          </span>
                          <span className="block text-xs text-[var(--dim)]">
                            {t("{n} pedidos · TPS {tps} · TVQ {tvq}", {
                              n: dayRow.orderCount,
                              tps: money(dayRow.tps),
                              tvq: money(dayRow.tvq),
                            })}
                          </span>
                        </span>
                        <span className="font-bold">
                          {money(dayRow.total)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}

              <h4 className="mt-6 font-bold">
                {t("Pedidos del periodo ({n})", { n: filteredOrders.length })}
              </h4>
              {/* Buscar un pedido por su código o su número, en
                  todo el historial (no solo en este periodo). */}
              <form
                className="mt-3 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const query = searchInput.trim();
                  if (query) searchMutation.mutate(query);
                }}
              >
                <label className="min-w-0 flex-1">
                  <span className="sr-only">{t("Buscar pedido")}</span>
                  <input
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder={t("Código del pedido (ej. C9D8E) o su número")}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--space-surface)] px-3 text-sm uppercase"
                  />
                </label>
                <button
                  type="submit"
                  disabled={searchMutation.isPending || !searchInput.trim()}
                  className="min-h-11 shrink-0 rounded-xl bg-[var(--accent)] px-4 font-bold text-white disabled:opacity-50"
                >
                  {searchMutation.isPending
                    ? t("Buscando…")
                    : t("Buscar")}
                </button>
              </form>
              {searchError ? (
                <p role="alert" className="mt-2 text-sm font-semibold text-[#b02a12]">
                  {searchError}
                </p>
              ) : null}
              {searchResults !== null ? (
                <div className="mt-3">
                  <div className="flex items-center justify-between gap-3">
                    <h5 className="font-bold">
                      {t("Resultados de la búsqueda")}
                    </h5>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchResults(null);
                        setSearchInput("");
                        setSearchError("");
                      }}
                      className="shrink-0 text-sm font-bold text-[var(--accent)]"
                    >
                      {t("Limpiar búsqueda")}
                    </button>
                  </div>
                  {searchResults.length === 0 ? (
                    <p className="mt-2 text-sm text-[var(--dim)]">
                      {t("Sin resultados para «{query}»", {
                        query: searchInput.trim(),
                      })}
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)]">
                      {searchResults.map((order) => (
                        <li key={order.id}>
                          <FullOrderCompactRow
                            order={order}
                            onOpen={() => setDetailOrder(order)}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <>
                  <label className="mt-3 block">
                    <span className="text-xs font-semibold text-[var(--dim)]">
                      {t("Sucursal")}
                    </span>
                    <select
                      value={branchFilter}
                      onChange={(event) => setBranchFilter(event.target.value)}
                      className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--space-surface)] px-3 text-sm"
                    >
                      <option value="">{t("Todas las sucursales")}</option>
                      {BRANCHES.map((branchName) => (
                        <option key={branchName} value={branchName}>
                          {branchShortName(branchName)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <GroupedReportOrders
                    key={period + "|" + anchor + "|" + branchFilter}
                    orders={visibleOrders}
                    dayLabel={(date) =>
                      report?.days.find((day) => day.date === date)?.label ??
                      date
                    }
                    onOpenOrder={(id) => detailMutation.mutate(id)}
                  />
                  {filteredOrders.length > visibleOrders.length ? (
                    <p className="mt-2 text-sm text-[var(--dim)]">
                      {t("…y {n} pedidos más: todos vienen en el PDF.", {
                        n: filteredOrders.length - visibleOrders.length,
                      })}
                    </p>
                  ) : null}
                </>
              )}
              {detailError ? (
                <p role="alert" className="mt-2 text-sm font-semibold text-[#b02a12]">
                  {detailError}
                </p>
              ) : null}
              {detailOrder ? (
                <AdminOrderDetailModal
                  order={detailOrder}
                  onClose={() => setDetailOrder(null)}
                />
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// ---------- Relevé mensual por restaurante (portal, para la contadora) ----------

type MonthlyStatementData =
  ApiResponse<typeof api, "listMonthlyStatements">["statements"][number];

// Relevé mensual estilo Uber Eats, uno por restaurante: el dueño
// elige el mes y la sucursal (o el consolidado) y descarga el PDF
// en francés calculado en vivo; abajo quedan los relevés YA
// emitidos por la rutina automática del día 1, guardados tal como
// se emitieron (su PDF no cambia aunque se editen pedidos), con el
// estado del correo a la contadora y el ajuste de destinatarios.
// ---------- Cierre mensual (portal, para la contadora) ----------
// Sucesor grande del relevé: por empresa (razón social) y
// sucursal, con PDF resumen, Excel de detalle, comprobantes,
// facturas de Uber Direct, nómina de reparto propio, depósitos
// de Stripe por confirmar y versiones aprobadas que no se tocan.
function AdminMonthlyClosings() {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t } = useLang();
  const queryClient = useQueryClient();
  const [monthValue, setMonthValue] = useState<string>(() => {
    const today = torontoTodayString();
    const [y = 0, m = 0] = today.split("-").map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1));
    return (
      prev.getUTCFullYear() +
      "-" +
      String(prev.getUTCMonth() + 1).padStart(2, "0")
    );
  });
  const [yearText = "", monthText = ""] = monthValue.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const [companyId, setCompanyId] = useState<number | null>(null);
  const [branch, setBranch] = useState<string>("Consolidado");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reason, setReason] = useState("");
  const showError = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? err.message : fallback);

  const configQuery = useQuery({
    queryKey: ["closing-config"],
    queryFn: () => api.getClosingConfig({ staffToken }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const companies = configQuery.data?.companies ?? [];
  const allBranches = configQuery.data?.allBranches ?? [];
  const company =
    companies.find((c) => c.id === companyId) ?? companies[0] ?? null;
  const branchOptions = company
    ? [...company.branches, "Consolidado"]
    : ["Consolidado"];
  const selectedBranch = branchOptions.includes(branch)
    ? branch
    : (branchOptions[0] ?? "Consolidado");

  const previewQuery = useQuery({
    queryKey: ["closing-preview", year, month, company?.id, selectedBranch],
    queryFn: () =>
      api.getClosingPreview({
        staffToken,
        year,
        month,
        companyId: company!.id,
        branch: selectedBranch as never,
      }),
    enabled: company != null && year > 0 && month >= 1 && month <= 12,
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const preview = previewQuery.data;
  const figures = preview?.figures;

  const closingsQuery = useQuery({
    queryKey: ["closings"],
    queryFn: () => api.listClosings({ staffToken }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const closings = closingsQuery.data?.closings ?? [];

  const invoicesQuery = useQuery({
    queryKey: ["uber-invoices"],
    queryFn: () => api.listUberInvoices({ staffToken }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const invoices = invoicesQuery.data?.invoices ?? [];

  const expensesQuery = useQuery({
    queryKey: ["delivery-expenses"],
    queryFn: () => api.listDeliveryExpenses({ staffToken }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const expenses = expensesQuery.data?.expenses ?? [];

  const payoutsQuery = useQuery({
    queryKey: ["closing-payouts", year, month],
    queryFn: () => api.listClosingPayouts({ staffToken, year, month }),
    enabled: year > 0 && month >= 1 && month <= 12,
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const payouts = payoutsQuery.data?.payouts ?? [];

  const receiptsQuery = useQuery({
    queryKey: ["closing-receipts", year, month, company?.id, selectedBranch],
    queryFn: () =>
      api.listClosingReceipts({
        staffToken,
        year,
        month,
        companyId: company!.id,
        branch: selectedBranch as never,
      }),
    enabled: company != null && year > 0,
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const receipts = receiptsQuery.data?.receipts ?? [];

  const invalidateAll = () => {
    for (const key of [
      "closing-config",
      "closing-preview",
      "closings",
      "uber-invoices",
      "delivery-expenses",
      "closing-payouts",
      "closing-receipts",
    ]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  const saveBase64 = (
    fileName: string,
    dataBase64: string,
    mime: string,
  ): boolean => {
    try {
      const binary = atob(dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const file = new File([bytes], fileName, { type: mime });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return true;
    } catch {
      return false;
    }
  };

  const readFileBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? "");
        resolve(result.includes(",") ? result.split(",", 2)[1]! : result);
      };
      reader.onerror = () => reject(new Error("read"));
      reader.readAsDataURL(file);
    });
  const readFileText = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("read"));
      reader.readAsText(file);
    });

  const downloadPdf = useMutation({
    mutationFn: () =>
      api.downloadClosingPdf({
        staffToken,
        year,
        month,
        companyId: company!.id,
        branch: selectedBranch as never,
      }),
    onSuccess: (data) => {
      setError("");
      if (!saveBase64(data.fileName, data.pdfBase64, "application/pdf")) {
        setError(t("No se pudo preparar el PDF. Inténtalo de nuevo."));
      }
    },
    onError: (err) => showError(err, t("No se pudo generar el PDF.")),
  });
  const downloadExcel = useMutation({
    mutationFn: () =>
      api.downloadClosingExcel({
        staffToken,
        year,
        month,
        companyId: company!.id,
        branch: selectedBranch as never,
      }),
    onSuccess: (data) => {
      setError("");
      if (
        !saveBase64(
          data.fileName,
          data.xlsxBase64,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
      ) {
        setError(t("No se pudo preparar el Excel. Inténtalo de nuevo."));
      }
    },
    onError: (err) => showError(err, t("No se pudo generar el Excel.")),
  });
  const generate = useMutation({
    mutationFn: () =>
      api.generateClosing({
        staffToken,
        year,
        month,
        companyId: company!.id,
        reason: reason.trim() || undefined,
      }),
    onSuccess: (data) => {
      setError("");
      setReason("");
      setNotice(
        t("Se guardaron {n} versiones del cierre.", {
          n: data.generated.length,
        }),
      );
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo generar el cierre.")),
  });
  const downloadStored = useMutation({
    mutationFn: (args: { closingId: number; kind: "pdf" | "xlsx" }) =>
      api.downloadStoredClosingFile({ staffToken, ...args }),
    onSuccess: (data, args) => {
      setError("");
      saveBase64(
        data.fileName,
        data.dataBase64,
        args.kind === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
    },
    onError: (err) => showError(err, t("No se pudo descargar el archivo.")),
  });
  const approve = useMutation({
    mutationFn: (closingId: number) =>
      api.approveClosing({ staffToken, closingId }),
    onSuccess: () => {
      setError("");
      setNotice(t("Cierre aprobado: esa versión queda guardada para siempre."));
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo aprobar el cierre.")),
  });
  const downloadReceipt = useMutation({
    mutationFn: (args: { kind: "uber" | "paie"; id: number }) =>
      api.downloadClosingReceipt({ staffToken, ...args }),
    onSuccess: (data) => {
      setError("");
      saveBase64(data.fileName, data.dataBase64, "application/octet-stream");
    },
    onError: (err) => showError(err, t("No se pudo descargar el comprobante.")),
  });
  const confirmDeposit = useMutation({
    mutationFn: (stripePayoutId: string) =>
      api.confirmPayoutDeposit({ staffToken, stripePayoutId }),
    onSuccess: () => {
      setError("");
      setNotice(t("Depósito confirmado en el banco."));
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo confirmar el depósito.")),
  });

  // --- Configuración de la empresa seleccionada ---
  const [companyDraft, setCompanyDraft] = useState<null | {
    legalName: string;
    neq: string;
    tpsNumber: string;
    tvqNumber: string;
    address: string;
    branches: string[];
  }>(null);
  const draft = companyDraft ?? {
    legalName: company?.legalName ?? "",
    neq: company?.neq ?? "",
    tpsNumber: company?.tpsNumber ?? "",
    tvqNumber: company?.tvqNumber ?? "",
    address: company?.address ?? "",
    branches: company?.branches ?? [],
  };
  const saveCompany = useMutation({
    mutationFn: () =>
      api.saveClosingCompany({
        staffToken,
        companyId: company?.id,
        legalName: draft.legalName.trim(),
        neq: draft.neq,
        tpsNumber: draft.tpsNumber,
        tvqNumber: draft.tvqNumber,
        address: draft.address,
        branches: draft.branches,
      }),
    onSuccess: (data) => {
      setError("");
      setCompanyId(data.companyId);
      setCompanyDraft(null);
      setNotice(t("Empresa guardada."));
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo guardar la empresa.")),
  });
  const newCompany = useMutation({
    mutationFn: () =>
      api.saveClosingCompany({
        staffToken,
        legalName: t("Nueva empresa"),
        branches: [],
      }),
    onSuccess: (data) => {
      setCompanyId(data.companyId);
      setCompanyDraft(null);
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo crear la empresa.")),
  });
  const deleteCompany = useMutation({
    mutationFn: () => api.deleteClosingCompany({ staffToken, companyId: company!.id }),
    onSuccess: () => {
      setCompanyId(null);
      setCompanyDraft(null);
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo borrar la empresa.")),
  });

  // --- Facturas de Uber ---
  const [invRef, setInvRef] = useState("");
  const [invIssuer, setInvIssuer] = useState("");
  const [invStart, setInvStart] = useState("");
  const [invEnd, setInvEnd] = useState("");
  const [invTotal, setInvTotal] = useState("");
  const [invTax, setInvTax] = useState("");
  const attachInvoice = useMutation({
    mutationFn: async (file: File | null) => {
      const fileBase64 = file ? await readFileBase64(file) : undefined;
      return api.attachUberInvoice({
        staffToken,
        reference: invRef.trim(),
        issuerName: invIssuer,
        companyId: company?.id,
        periodStart: invStart,
        periodEnd: invEnd,
        totalCents: Math.round(Number(invTotal || "0") * 100),
        taxCents: Math.round(Number(invTax || "0") * 100),
        fileBase64,
        fileName: file?.name ?? "",
      });
    },
    onSuccess: (data) => {
      setError("");
      setInvRef("");
      setNotice(
        data.status === "a_reviser"
          ? t("Factura guardada, pero quedó marcada «à réviser».")
          : t("Factura de Uber guardada."),
      );
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo guardar la factura.")),
  });
  const importCsv = useMutation({
    mutationFn: async (file: File) => {
      const csvText = await readFileText(file);
      return api.importUberCsv({
        staffToken,
        csvText,
        issuerName: invIssuer,
        companyId: company?.id,
      });
    },
    onSuccess: (data) => {
      setError("");
      setNotice(
        t(
          "CSV importado: {created} cargos nuevos, {dup} duplicados ignorados, {linked} ligados a su pedido.",
          { created: data.created, dup: data.duplicates, linked: data.linked },
        ),
      );
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo importar el CSV.")),
  });
  const [linkCodes, setLinkCodes] = useState<Record<number, string>>({});
  const linkCharge = useMutation({
    mutationFn: async (chargeId: number) => {
      const code = (linkCodes[chargeId] ?? "").trim();
      if (!code) throw new Error(t("Escribe el código del pedido."));
      const found = await api.searchOrders({ staffToken, query: code });
      const order = found.orders[0];
      if (!order) throw new Error(t("No se encontró un pedido con ese código."));
      return api.linkUberCharge({ staffToken, chargeId, orderId: order.id });
    },
    onSuccess: () => {
      setError("");
      setNotice(t("Cargo ligado a su pedido."));
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo ligar el cargo.")),
  });

  // --- Nómina de reparto propio ---
  const [payBranch, setPayBranch] = useState("");
  const [payStart, setPayStart] = useState("");
  const [payEnd, setPayEnd] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");
  const addExpense = useMutation({
    mutationFn: async (file: File | null) => {
      const proofBase64 = file ? await readFileBase64(file) : undefined;
      return api.addDeliveryExpense({
        staffToken,
        branch: (payBranch || company?.branches[0] || "") as never,
        periodStart: payStart,
        periodEnd: payEnd,
        amountCents: Math.round(Number(payAmount || "0") * 100),
        note: payNote || "paie des livreurs",
        proofBase64,
        proofName: file?.name ?? "",
      });
    },
    onSuccess: () => {
      setError("");
      setPayAmount("");
      setNotice(t("Nómina de reparto registrada."));
      invalidateAll();
    },
    onError: (err) => showError(err, t("No se pudo registrar la nómina.")),
  });
  const deleteExpense = useMutation({
    mutationFn: (expenseId: number) =>
      api.deleteDeliveryExpense({ staffToken, expenseId }),
    onSuccess: () => invalidateAll(),
    onError: (err) => showError(err, t("No se pudo borrar el registro.")),
  });

  const inputCls =
    "min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm";
  const btnCls =
    "min-h-10 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-50";
  const btnRedCls =
    "min-h-10 rounded-full bg-[#a31621] px-4 text-sm font-semibold text-white disabled:opacity-50";

  return (
    <section aria-label={t("Cierre mensual")} className="mt-10">
      <h3 className="text-lg font-bold">{t("Cierre mensual")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t(
          "El cierre completo para la contadora, por empresa y sucursal: cuánto se vendió, cuánto se cobró, cuánto costó la entrega y qué falta por revisar. El relevé sigue existiendo aparte; esto no lo reemplaza.",
        )}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="text-xs font-semibold text-[var(--dim)]">
          {t("Mes")}
          <input
            type="month"
            value={monthValue}
            onChange={(event) => setMonthValue(event.target.value)}
            className={inputCls}
          />
        </label>
        <label className="text-xs font-semibold text-[var(--dim)]">
          {t("Empresa (razón social)")}
          <select
            value={company?.id ?? ""}
            onChange={(event) => {
              setCompanyId(Number(event.target.value));
              setCompanyDraft(null);
            }}
            className={inputCls}
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.legalName}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-[var(--dim)]">
          {t("Sucursal")}
          <select
            value={selectedBranch}
            onChange={(event) => setBranch(event.target.value)}
            className={inputCls}
          >
            {branchOptions.map((b) => (
              <option key={b} value={b}>
                {b === "Consolidado" ? t("Consolidado") : b}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <button
            type="button"
            className={btnCls}
            disabled={!company || downloadPdf.isPending}
            onClick={() => downloadPdf.mutate()}
          >
            {t("PDF")}
          </button>
          <button
            type="button"
            className={btnCls}
            disabled={!company || downloadExcel.isPending}
            onClick={() => downloadExcel.mutate()}
          >
            {t("Excel")}
          </button>
        </div>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm font-semibold">
          {notice}
        </p>
      ) : null}

      {previewQuery.isPending ? (
        <div aria-hidden="true" className="mt-4 space-y-3">
          <SkeletonBar className="h-20 w-full rounded-2xl" />
        </div>
      ) : figures ? (
        <div className="mt-4 rounded-2xl border border-[var(--border)] px-4 py-3">
          <p className="font-bold">
            {preview?.closingNumber} · {preview?.periodStart} →{" "}
            {preview?.periodEnd}
            {preview?.provisional ? (
              <span className="ml-2 rounded-full bg-[#fdecea] px-2 py-0.5 text-xs font-bold text-[#b02a12]">
                {t("Provisoire")}
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-sm">
            {t("Total facturé aux clients")}{" "}
            <b>{money(figures.totalFacture)}</b> · {figures.orderCount}{" "}
            {t("pedidos")} · {t("Encaissement net")}{" "}
            <b>{money(figures.encaissements.encaissementNet)}</b>
          </p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {t("Pendientes:")} {figures.pendings.paiementsNonConfirmes}{" "}
            {t("pagos sin confirmar")} · {figures.pendings.commissionsManquantes}{" "}
            {t("comisiones")} · {figures.pendings.coutsManquants}{" "}
            {t("costos Exprés")} · {figures.pendings.facturesAReviser}{" "}
            {t("facturas por revisar")} · {figures.pendings.testsExclus}{" "}
            {t("pruebas excluidas")}
            {figures.pendings.configIncomplete
              ? " · " + t("números de empresa incompletos")
              : ""}
          </p>
          {preview && preview.reviewItems.length > 0 ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-bold">
                {t("À réviser")} ({preview.reviewItems.length})
              </summary>
              <ul className="mt-2 space-y-1 text-sm">
                {preview.reviewItems.map((item, index) => (
                  <li key={index} className="rounded-lg bg-[var(--space-surface-alt)] px-3 py-2">
                    <b>{item.ref}</b> — {item.detail}{" "}
                    <span className="text-[var(--dim)]">{item.needed}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={t("Motivo (solo si ya hay una versión aprobada)")}
              className={inputCls + " max-w-md"}
            />
            <button
              type="button"
              className={btnRedCls}
              disabled={!company || generate.isPending}
              onClick={() => generate.mutate()}
            >
              {t("Generar y guardar el cierre (todas las sucursales)")}
            </button>
          </div>
          <div className="mt-3">
            <p className="text-sm font-bold">{t("Comprobantes")}</p>
            {receipts.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--dim)]">
                {t(
                  "Todavía no hay comprobantes guardados para este cierre: se adjuntan con cada factura de Uber y con cada nómina de reparto.",
                )}
              </p>
            ) : (
              <ul className="mt-1 space-y-1 text-sm">
                {receipts.map((receipt) => (
                  <li key={receipt.kind + receipt.id} className="flex items-center justify-between gap-2">
                    <span>{receipt.label} · {receipt.fileName}</span>
                    <button
                      type="button"
                      className="font-bold underline"
                      onClick={() =>
                        downloadReceipt.mutate({
                          kind: receipt.kind,
                          id: receipt.id,
                        })
                      }
                    >
                      {t("Descargar")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      {/* Versiones guardadas */}
      <h4 className="mt-6 text-base font-bold">{t("Versiones guardadas")}</h4>
      {closings.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          {t("Aún no se ha guardado ninguna versión. El día 1 se genera sola la del mes anterior como borrador.")}
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {closings.map((closing) => (
            <li
              key={closing.id}
              className="rounded-2xl border border-[var(--border)] px-4 py-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold leading-snug">
                    {closing.closingNumber} · v{closing.version} ·{" "}
                    {closing.branch === "Consolidado"
                      ? t("Consolidado")
                      : closing.branch}{" "}
                    · {closing.companyName}
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">
                    {closing.status === "approuve"
                      ? t("Aprobado")
                      : t("Borrador")}
                    {closing.provisional ? " · Provisoire" : ""}
                    {closing.figures
                      ? " · " +
                        t("Total facturé aux clients") +
                        " " +
                        money(closing.figures.totalFacture)
                      : ""}
                  </p>
                  {closing.adjustments.map((adj) => (
                    <p key={adj.id} className="mt-0.5 text-xs text-[var(--dim)]">
                      {t("Ajuste:")} {adj.reason} — {adj.actor} ·{" "}
                      {new Date(adj.createdAt).toLocaleDateString()}
                    </p>
                  ))}
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    className={btnCls}
                    onClick={() =>
                      downloadStored.mutate({ closingId: closing.id, kind: "pdf" })
                    }
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    className={btnCls}
                    onClick={() =>
                      downloadStored.mutate({ closingId: closing.id, kind: "xlsx" })
                    }
                  >
                    Excel
                  </button>
                  {closing.status !== "approuve" ? (
                    <button
                      type="button"
                      className={btnRedCls}
                      disabled={approve.isPending}
                      onClick={() => approve.mutate(closing.id)}
                    >
                      {t("Aprobar")}
                    </button>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Depósitos de Stripe por confirmar */}
      <h4 className="mt-6 text-base font-bold">
        {t("Transferencias de Stripe del mes")}
      </h4>
      {payouts.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          {t("Sin transferencias registradas en este mes (se llenan al generar o previsualizar el cierre con Stripe conectado).")}
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {payouts.map((payout) => (
            <li
              key={payout.ledgerId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] px-4 py-3 text-sm"
            >
              <span>
                <b>{payout.stripePayoutId ?? "—"}</b> · {money(payout.amountCents)}{" "}
                · {t("enviada")} {payout.transferDate}
                {payout.depositDate ? " · " + t("llegada") + " " + payout.depositDate : ""}
                {" · "}
                {payout.bankConfirmedAt
                  ? t("Depósito confirmado")
                  : t("Transfert envoyé (sin confirmar en el banco)")}
              </span>
              {!payout.bankConfirmedAt && payout.stripePayoutId ? (
                <button
                  type="button"
                  className={btnRedCls}
                  disabled={confirmDeposit.isPending}
                  onClick={() => confirmDeposit.mutate(payout.stripePayoutId!)}
                >
                  {t("Confirmar depósito")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {/* Facturas de Uber Direct */}
      <h4 className="mt-6 text-base font-bold">{t("Facturas de Uber Direct")}</h4>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <input value={invRef} onChange={(e) => setInvRef(e.target.value)} placeholder={t("Referencia de la factura")} className={inputCls} />
        <input value={invIssuer} onChange={(e) => setInvIssuer(e.target.value)} placeholder={t("Nombre en la factura (razón social)")} className={inputCls} />
        <input value={invTotal} onChange={(e) => setInvTotal(e.target.value)} placeholder={t("Total $")} inputMode="decimal" className={inputCls} />
        <input value={invTax} onChange={(e) => setInvTax(e.target.value)} placeholder={t("Taxes $")} inputMode="decimal" className={inputCls} />
        <input type="date" value={invStart} onChange={(e) => setInvStart(e.target.value)} className={inputCls} />
        <input type="date" value={invEnd} onChange={(e) => setInvEnd(e.target.value)} className={inputCls} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={btnCls + " inline-flex cursor-pointer items-center"}>
          {t("Adjuntar factura (archivo)")}
          <input
            type="file"
            accept=".pdf,image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (invRef.trim()) attachInvoice.mutate(file);
              event.target.value = "";
            }}
          />
        </label>
        <button
          type="button"
          className={btnCls}
          disabled={!invRef.trim() || attachInvoice.isPending}
          onClick={() => attachInvoice.mutate(null)}
        >
          {t("Guardar sin archivo")}
        </button>
        <label className={btnCls + " inline-flex cursor-pointer items-center"}>
          {t("Importar CSV de Uber")}
          <input
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (file) importCsv.mutate(file);
              event.target.value = "";
            }}
          />
        </label>
      </div>
      {invoices.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {invoices.map((invoice) => (
            <li key={invoice.id} className="rounded-2xl border border-[var(--border)] px-4 py-3 text-sm">
              <p className="font-bold">
                {invoice.reference} · {money(invoice.totalCents)}
                {invoice.status === "a_reviser" ? (
                  <span className="ml-2 rounded-full bg-[#fdecea] px-2 py-0.5 text-xs font-bold text-[#b02a12]">
                    à réviser
                  </span>
                ) : null}
              </p>
              {invoice.reviewReason ? (
                <p className="mt-0.5 text-[var(--dim)]">{invoice.reviewReason}</p>
              ) : null}
              <ul className="mt-1 space-y-1">
                {invoice.charges.map((charge) => (
                  <li key={charge.id} className="flex flex-wrap items-center gap-2">
                    <span>
                      {charge.chargeType} · {money(charge.amountCents)} ·{" "}
                      {charge.orderCode
                        ? t("Pedido") + " " + charge.orderCode
                        : t("sin pedido ligado")}
                    </span>
                    {charge.orderId == null ? (
                      <>
                        <input
                          value={linkCodes[charge.id] ?? ""}
                          onChange={(e) =>
                            setLinkCodes((prev) => ({
                              ...prev,
                              [charge.id]: e.target.value,
                            }))
                          }
                          placeholder={t("Código del pedido")}
                          className="min-h-9 w-36 rounded-lg border border-[var(--border)] px-2 text-sm"
                        />
                        <button
                          type="button"
                          className="font-bold underline"
                          disabled={linkCharge.isPending}
                          onClick={() => linkCharge.mutate(charge.id)}
                        >
                          {t("Ligar")}
                        </button>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}

      {/* Nómina de reparto propio */}
      <h4 className="mt-6 text-base font-bold">{t("Nómina de reparto propio")}</h4>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Los repartidores cobran $17/h: registra la nómina del período UNA vez por sucursal. La repartición por pedido del Excel es solo «estimé» y nunca duplica este gasto.")}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <select value={payBranch} onChange={(e) => setPayBranch(e.target.value)} className={inputCls}>
          <option value="">{company?.branches[0] ?? ""}</option>
          {(company?.branches ?? []).map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <input type="date" value={payStart} onChange={(e) => setPayStart(e.target.value)} className={inputCls} />
        <input type="date" value={payEnd} onChange={(e) => setPayEnd(e.target.value)} className={inputCls} />
        <input value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={t("Monto $")} inputMode="decimal" className={inputCls} />
        <input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="paie des livreurs" className={inputCls} />
        <label className={btnCls + " inline-flex cursor-pointer items-center justify-center"}>
          {t("Guardar con comprobante")}
          <input
            type="file"
            accept=".pdf,image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (payStart && payEnd && payAmount) addExpense.mutate(file);
              event.target.value = "";
            }}
          />
        </label>
      </div>
      <button
        type="button"
        className={btnCls + " mt-2"}
        disabled={!payStart || !payEnd || !payAmount || addExpense.isPending}
        onClick={() => addExpense.mutate(null)}
      >
        {t("Guardar nómina sin comprobante")}
      </button>
      {expenses.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm">
          {expenses.map((expense) => (
            <li key={expense.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2">
              <span>
                {expense.branch} · {expense.periodStart} → {expense.periodEnd} ·{" "}
                <b>{money(expense.amountCents)}</b> · {expense.note}
                {expense.orderCode ? " · " + t("Pedido") + " " + expense.orderCode : ""}
                {expense.hasProof ? " · " + t("con comprobante") : ""}
              </span>
              <button
                type="button"
                className="font-bold underline"
                onClick={() => deleteExpense.mutate(expense.id)}
              >
                {t("Borrar")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {/* Configuración de empresas */}
      <h4 className="mt-6 text-base font-bold">{t("Empresas (razones sociales)")}</h4>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Los pedidos no guardan la razón social: el cierre la toma de esta configuración y así lo declara en el documento. Los números vacíos salen como «Non configuré» y cuentan como pendiente: nunca se inventan.")}
      </p>
      {company ? (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input value={draft.legalName} onChange={(e) => setCompanyDraft({ ...draft, legalName: e.target.value })} placeholder={t("Nombre legal")} className={inputCls} />
          <input value={draft.address} onChange={(e) => setCompanyDraft({ ...draft, address: e.target.value })} placeholder={t("Dirección")} className={inputCls} />
          <input value={draft.neq} onChange={(e) => setCompanyDraft({ ...draft, neq: e.target.value })} placeholder="NEQ" className={inputCls} />
          <input value={draft.tpsNumber} onChange={(e) => setCompanyDraft({ ...draft, tpsNumber: e.target.value })} placeholder={t("Número TPS")} className={inputCls} />
          <input value={draft.tvqNumber} onChange={(e) => setCompanyDraft({ ...draft, tvqNumber: e.target.value })} placeholder={t("Número TVQ")} className={inputCls} />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {allBranches.map((b) => (
              <label key={b} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={draft.branches.includes(b)}
                  onChange={(e) =>
                    setCompanyDraft({
                      ...draft,
                      branches: e.target.checked
                        ? [...draft.branches, b]
                        : draft.branches.filter((x) => x !== b),
                    })
                  }
                  className="h-5 w-5 accent-[#a31621]"
                />
                {b}
              </label>
            ))}
          </div>
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btnRedCls} disabled={!company || saveCompany.isPending} onClick={() => saveCompany.mutate()}>
          {t("Guardar empresa")}
        </button>
        <button type="button" className={btnCls} disabled={newCompany.isPending} onClick={() => newCompany.mutate()}>
          {t("Nueva empresa")}
        </button>
        {company && companies.length > 1 ? (
          <button type="button" className={btnCls} disabled={deleteCompany.isPending} onClick={() => deleteCompany.mutate()}>
            {t("Borrar empresa")}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function AdminMonthlyStatements({ branches }: { branches: string[] }) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [monthValue, setMonthValue] = useState<string>(() => {
    // Mes anterior por defecto: es el relevé que la contadora pide.
    const today = torontoTodayString();
    const [y = 0, m = 0] = today.split("-").map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1));
    return (
      prev.getUTCFullYear() +
      "-" +
      String(prev.getUTCMonth() + 1).padStart(2, "0")
    );
  });
  const [branch, setBranch] = useState<string>("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [recipientsDraft, setRecipientsDraft] = useState<string | null>(
    null,
  );

  const listQuery = useQuery({
    queryKey: ["monthly-statements"],
    queryFn: () => api.listMonthlyStatements({ staffToken }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const statements = listQuery.data?.statements ?? [];
  const recipients = listQuery.data?.recipients ?? "";
  const recipientsValue = recipientsDraft ?? recipients;

  const [yearText = "", monthText = ""] = monthValue.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const branchOptions = [...branches, "Consolidado"];
  const selectedBranch = branch || branches[0] || "Consolidado";

  // Descarga un PDF que llega en base64 como archivo real (nombre
  // .pdf y tipo application/pdf), el mismo patrón del reporte.
  const savePdfBase64 = (fileName: string, pdfBase64: string) => {
    try {
      const binary = atob(pdfBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const file = new File([bytes], fileName, {
        type: "application/pdf",
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return true;
    } catch {
      return false;
    }
  };

  const downloadLive = useMutation({
    mutationFn: () =>
      api.downloadMonthlyStatementPdf({
        staffToken,
        year,
        month,
        branch: selectedBranch as never,
      }),
    onSuccess: (data) => {
      setError("");
      if (!savePdfBase64(data.fileName, data.pdfBase64)) {
        setError(t("No se pudo preparar el PDF. Inténtalo de nuevo."));
      }
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? err.message
          : t("No se pudo generar el PDF. Inténtalo de nuevo."),
      ),
  });

  const downloadStored = useMutation({
    mutationFn: (statementId: number) =>
      api.downloadStoredStatementPdf({ staffToken, statementId }),
    onSuccess: (data) => {
      setError("");
      if (!savePdfBase64(data.fileName, data.pdfBase64)) {
        setError(t("No se pudo preparar el PDF. Inténtalo de nuevo."));
      }
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? err.message
          : t("No se pudo generar el PDF. Inténtalo de nuevo."),
      ),
  });

  const generate = useMutation({
    mutationFn: () =>
      api.generateMonthlyStatements({ staffToken, year, month }),
    onSuccess: (data) => {
      setError("");
      setNotice(
        data.generated.length > 0
          ? t("Se generaron o reemitieron {n} relevés.", {
              n: data.generated.length,
            })
          : t("Ese mes ya tenía sus relevés: no se duplicó nada."),
      );
      void queryClient.invalidateQueries({
        queryKey: ["monthly-statements"],
      });
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? err.message
          : t("No se pudo generar el PDF. Inténtalo de nuevo."),
      ),
  });

  const saveRecipients = useMutation({
    mutationFn: () =>
      api.setStatementEmailRecipients({
        staffToken,
        recipients: recipientsValue,
      }),
    onSuccess: () => {
      setError("");
      setNotice(t("Correos guardados."));
      setRecipientsDraft(null);
      void queryClient.invalidateQueries({
        queryKey: ["monthly-statements"],
      });
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? err.message
          : t("No se pudo generar el PDF. Inténtalo de nuevo."),
      ),
  });

  const emailLine = (statement: MonthlyStatementData) => {
    if (statement.emailStatus === "sent") {
      return t("Correo enviado a {detail}", {
        detail: statement.emailDetail,
      });
    }
    if (statement.emailStatus === "pending") return t("Correo pendiente");
    return t("Correo no enviado: {detail}", {
      detail: statement.emailDetail,
    });
  };

  const selectClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";

  return (
    <section aria-label={t("Relevé mensual")} className="mt-10">
      <h3 className="text-lg font-bold">{t("Relevé mensual")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("El estado de cuenta de cada restaurante para tu contadora, estilo el relevé de Uber Eats: ventas brutas, TPS y TVQ por separado, remises, reembolsos y el total neto (ventas brutas menos los reembolsos), con el detalle día por día. La entrega Exprés que pagan los clientes sale solo como dato informativo: Uber Direct te expide su propia factura por ella. El documento sale en francés.")}
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="statement-month" className="text-sm font-semibold">
            {t("Mes del relevé")}
          </label>
          <input
            id="statement-month"
            type="month"
            value={monthValue}
            onChange={(event) => setMonthValue(event.target.value)}
            className={selectClass}
          />
        </div>
        <div>
          <label htmlFor="statement-branch" className="text-sm font-semibold">
            {t("Sucursal")}
          </label>
          <select
            id="statement-branch"
            value={selectedBranch}
            onChange={(event) => setBranch(event.target.value)}
            className={selectClass}
          >
            {branchOptions.map((name) => (
              <option key={name} value={name}>
                {name === "Consolidado"
                  ? t("Consolidado (las tres sucursales)")
                  : name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => downloadLive.mutate()}
          disabled={downloadLive.isPending || !year || !month}
          className="min-h-12 flex-1 rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
        >
          {downloadLive.isPending
            ? t("Generando el PDF…")
            : t("Descargar el relevé en PDF")}
        </button>
        <button
          type="button"
          onClick={() => generate.mutate()}
          disabled={generate.isPending || !year || !month}
          className="min-h-12 flex-1 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold disabled:opacity-50"
        >
          {generate.isPending
            ? t("Generando…")
            : t("Generar los relevés del mes elegido")}
        </button>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(error)}
        </p>
      ) : null}
      {notice ? (
        <p
          aria-live="polite"
          className="mt-3 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35]"
        >
          {notice}
        </p>
      ) : null}

      <h4 className="mt-8 font-bold">{t("Relevés ya emitidos")}</h4>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Cada día 1 se generan solos los del mes anterior y se mandan por correo. Aquí quedan guardados tal como se emitieron: aunque después se edite un pedido, el relevé no cambia.")}
      </p>

      {listQuery.isPending ? (
        <div aria-hidden="true" className="mt-4 space-y-3">
          <SkeletonBar className="h-20 w-full rounded-2xl" />
          <SkeletonBar className="h-20 w-full rounded-2xl" />
        </div>
      ) : listQuery.isError ? (
        <p className="mt-4 text-sm text-[var(--dim)]">
          {t("No se pudo cargar la lista de relevés.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void listQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : statements.length === 0 ? (
        <p className="mt-4 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
          {t("Todavía no hay relevés emitidos. El primero se genera solo el día 1, o puedes generarlo ahora con el botón de generar.")}
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {statements.map((statement) => (
            <li
              key={statement.id}
              className="rounded-2xl border border-[var(--border)] px-4 py-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold leading-snug">
                    {statement.statementNumber}
                    {" · "}
                    {statement.branch === "Consolidado"
                      ? t("Consolidado (las tres sucursales)")
                      : statement.branch}
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">
                    {t("Ventas brutas")}{" "}
                    <b className="text-[var(--text)]">
                      {money(statement.figures.ventesBrutes)}
                    </b>
                    {" · "}
                    {t("Total neto")}{" "}
                    <b className="text-[var(--text)]">
                      {money(statement.figures.totalNet)}
                    </b>
                    {" · "}
                    {statement.figures.orderCount} {t("Pedidos")}
                    {" · "}
                    {t("Formato")} v{statement.formatVersion}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    {emailLine(statement)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => downloadStored.mutate(statement.id)}
                  disabled={downloadStored.isPending}
                  className="min-h-10 shrink-0 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {t("Descargar el relevé en PDF")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-8 rounded-2xl border border-[var(--border)] px-4 py-4">
        <h4 className="font-bold">{t("Correo para los relevés automáticos")}</h4>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {t("Correos que reciben los relevés cada mes, separados por comas (el tuyo y el de tu contadora, por ejemplo).")}
        </p>
        <label htmlFor="statement-recipients" className="sr-only">
          {t("Correo para los relevés automáticos")}
        </label>
        <input
          id="statement-recipients"
          type="text"
          value={recipientsValue}
          onChange={(event) => setRecipientsDraft(event.target.value)}
          className={selectClass}
        />
        <button
          type="button"
          onClick={() => saveRecipients.mutate()}
          disabled={
            saveRecipients.isPending ||
            recipientsValue.trim() === "" ||
            recipientsValue === recipients
          }
          className="mt-3 min-h-11 rounded-full bg-black px-5 font-semibold text-white disabled:opacity-50"
        >
          {t("Guardar correos")}
        </button>
      </div>
    </section>
  );
}

// ---------- Opiniones de los clientes (portal) ----------

// Lo que los clientes calificaron y reportaron al recibir su pedido:
// promedio de estrellas, cuántos reportaron un problema y la lista de
// opiniones con los datos del pedido y el teléfono del cliente, para
// poder atender cada reporte. El interruptor «Atendida» marca que el
// restaurante ya revisó ese reporte.
function AdminFeedback() {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const feedbackQuery = useQuery({
    queryKey: ["order-feedback"],
    queryFn: () => api.listOrderFeedback({ staffToken, limit: 100 }),
    refetchInterval: 30000,
    ...STAFF_CACHE,
  });
  const summary = feedbackQuery.data?.summary ?? null;
  const entries = feedbackQuery.data?.entries ?? [];

  const toggleHandled = useMutation({
    mutationFn: (entry: FeedbackEntryData) =>
      api.setFeedbackHandled({ staffToken, id: entry.id, handled: !entry.handled }),
    onSuccess: () => {
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["order-feedback"] });
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? err.message
          : t("No se guardó el cambio. Inténtalo de nuevo."),
      ),
  });

  return (
    <section aria-label={t("Opiniones de los clientes")} className="mt-5">
      <h3 className="text-lg font-bold">{t("Opiniones de los clientes")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Cuando un cliente recibe su pedido, puede calificarlo y reportar si algo salió mal desde su seguimiento. Aquí ves esas opiniones para atender cada reporte y cuidar la confianza de tus clientes.")}
      </p>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(error)}
        </p>
      ) : null}

      {feedbackQuery.isPending ? (
        <SkeletonRows className="mt-4" count={4} />
      ) : feedbackQuery.isError ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("No se pudieron cargar las opiniones.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void feedbackQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : entries.length === 0 || !summary ? (
        <p className="mt-4 rounded-xl bg-[var(--space-surface-alt)] px-4 py-4 text-sm font-medium">
          {t("Todavía no hay opiniones. Cuando un cliente reciba su pedido y lo califique desde «Pedidos», su opinión aparecerá aquí.")}
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-[var(--space-surface-alt)] px-3 py-3">
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Promedio")}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-lg font-bold">
                {summary.average.toFixed(1)}
                <FeedbackStars value={Math.round(summary.average)} className="h-4 w-4" />
              </p>
            </div>
            <div className="rounded-xl bg-[var(--space-surface-alt)] px-3 py-3">
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Opiniones")}
              </p>
              <p className="mt-0.5 text-lg font-bold">{summary.count}</p>
            </div>
            <div className="rounded-xl bg-[var(--space-surface-alt)] px-3 py-3">
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Con problema")}
              </p>
              <p className="mt-0.5 text-lg font-bold">
                {summary.withIssues}
                {summary.pending > 0
                  ? t(" · {n} sin atender", { n: summary.pending })
                  : ""}
              </p>
            </div>
          </div>

          <ul className="mt-4 space-y-3">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="rounded-xl border border-[var(--border)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <FeedbackStars value={entry.rating} />
                    <p className="mt-1 font-bold leading-snug">
                      {t("Pedido {code}", { code: entry.orderCode ?? "#" + entry.orderId })} ·{" "}
                      {branchShortName(entry.branch)}
                    </p>
                    <p className="text-sm text-[var(--dim)]">
                      {entry.customerName} ·{" "}
                      {entry.fulfillment === "entrega"
                        ? t("Entrega a domicilio")
                        : t("Para recoger")}{" "}
                      ·{" "}
                      {new Date(entry.createdAt).toLocaleString(localeFor(lang), {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                  {entry.issues.length > 0 ? (
                    entry.handled ? (
                      <span className="shrink-0 rounded-full bg-[#e8f7ee] px-2.5 py-1 text-xs font-bold text-[#0d6e35]">
                        {t("Atendida")}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-bold text-[#b02a12]">
                        {t("Sin atender")}
                      </span>
                    )
                  ) : (
                    <span className="shrink-0 rounded-full bg-[#e8f7ee] px-2.5 py-1 text-xs font-bold text-[#0d6e35]">
                      {t("Todo bien")}
                    </span>
                  )}
                </div>
                {entry.issues.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {entry.issues.map((code) => (
                      <span
                        key={code}
                        className="rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-semibold text-[#b02a12]"
                      >
                        {feedbackIssueLabel(lang, code)}
                      </span>
                    ))}
                  </div>
                ) : null}
                {entry.comment ? (
                  <p className="mt-3 text-sm">«{entry.comment}»</p>
                ) : null}
                <p className="mt-3 text-sm text-[var(--dim)]">
                  {t("Teléfono del cliente:")}{" "}
                  <a
                    href={"tel:" + entry.phone.replace(/[^0-9+]/g, "")}
                    className="font-semibold text-[var(--text)] underline"
                  >
                    {entry.phone}
                  </a>{" "}
                  {t("· Total del pedido {total}", {
                    total: money(entry.orderTotal),
                  })}
                </p>
                <div className="mt-3">
                  <AdminSwitchRow
                    label={t("Atendida")}
                    sub={
                      entry.handled
                        ? t("Ya revisaste esta opinión")
                        : t("Marca cuando ya hayas revisado este reporte")
                    }
                    checked={entry.handled}
                    disabled={toggleHandled.isPending}
                    onToggle={() => toggleHandled.mutate(entry)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// ---------- Quejas de los clientes (portal) ----------

// Las quejas que los clientes envían desde la tarjeta «¿Problemas
// con tu pedido?» de su pedido, sin salir de la app: qué pasó, qué
// piden para resolverlo (reembolso, crédito o que les envíen lo que
// faltó) y los detalles que escribieron, con los datos del pedido y
// el teléfono del cliente para poder contactarlo. El interruptor
// «Atendida» marca que el restaurante ya resolvió esa queja.
function AdminComplaints() {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const complaintsQuery = useQuery({
    queryKey: ["order-complaints"],
    queryFn: () => api.listOrderComplaints({ staffToken, limit: 100 }),
    refetchInterval: 30000,
    ...STAFF_CACHE,
  });
  const summary = complaintsQuery.data?.summary ?? null;
  const entries = complaintsQuery.data?.entries ?? [];

  const toggleHandled = useMutation({
    mutationFn: (entry: ComplaintEntryData) =>
      api.setComplaintHandled({ staffToken, id: entry.id, handled: !entry.handled }),
    onSuccess: () => {
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["order-complaints"] });
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? err.message
          : t("No se guardó el cambio. Inténtalo de nuevo."),
      ),
  });

  return (
    <section aria-label={t("Quejas de los clientes")} className="mt-5">
      <h3 className="text-lg font-bold">{t("Quejas de los clientes")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Cuando un cliente reporta un problema con su pedido desde «Pedidos» — la comida no llegó bien, le faltó algo o el repartidor no entregó lo indicado — su queja llega aquí con lo que pide (reembolso, crédito o que le envíen lo que faltó), para que puedas atenderla.")}
      </p>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(error)}
        </p>
      ) : null}

      {complaintsQuery.isPending ? (
        <SkeletonRows className="mt-4" count={4} />
      ) : complaintsQuery.isError ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("No se pudieron cargar las quejas.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void complaintsQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : entries.length === 0 || !summary ? (
        <p className="mt-4 rounded-xl bg-[var(--space-surface-alt)] px-4 py-4 text-sm font-medium">
          {t("Todavía no hay quejas. Cuando un cliente reporte un problema con su pedido desde «Pedidos», su queja aparecerá aquí.")}
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-[var(--space-surface-alt)] px-3 py-3">
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Quejas")}
              </p>
              <p className="mt-0.5 text-lg font-bold">{summary.count}</p>
            </div>
            <div className="rounded-xl bg-[var(--space-surface-alt)] px-3 py-3">
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Sin atender")}
              </p>
              <p className="mt-0.5 text-lg font-bold">{summary.pending}</p>
            </div>
          </div>

          <ul className="mt-4 space-y-3">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="rounded-xl border border-[var(--border)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold leading-snug">
                      {entry.issue
                        ? complaintIssueLabel(lang, entry.issue)
                        : t("Sin detallar qué pasó")}
                    </p>
                    <p className="mt-1 text-sm text-[var(--dim)]">
                      {t("Pedido {code}", { code: entry.orderCode ?? "#" + entry.orderId })} ·{" "}
                      {branchShortName(entry.branch)} · {entry.customerName} ·{" "}
                      {entry.fulfillment === "entrega"
                        ? t("Entrega a domicilio")
                        : t("Para recoger")}{" "}
                      ·{" "}
                      {new Date(entry.createdAt).toLocaleString(localeFor(lang), {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                  {entry.handled ? (
                    <span className="shrink-0 rounded-full bg-[#e8f7ee] px-2.5 py-1 text-xs font-bold text-[#0d6e35]">
                      {t("Atendida")}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-bold text-[#b02a12]">
                      {t("Sin atender")}
                    </span>
                  )}
                </div>
                {entry.wish ? (
                  <p className="mt-3">
                    <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-semibold">
                      {t("Pide: {wish}", {
                        wish: complaintWishLabel(lang, entry.wish),
                      })}
                    </span>
                  </p>
                ) : null}
                {entry.details ? (
                  <p className="mt-3 text-sm">«{entry.details}»</p>
                ) : null}
                <p className="mt-3 text-sm text-[var(--dim)]">
                  {t("Teléfono del cliente:")}{" "}
                  <a
                    href={"tel:" + entry.phone.replace(/[^0-9+]/g, "")}
                    className="font-semibold text-[var(--text)] underline"
                  >
                    {entry.phone}
                  </a>{" "}
                  {t("· Total del pedido {total}", {
                    total: money(entry.orderTotal),
                  })}
                </p>
                <div className="mt-3">
                  <AdminSwitchRow
                    label={t("Atendida")}
                    sub={
                      entry.handled
                        ? t("Ya atendiste esta queja")
                        : t("Marca cuando ya hayas atendido esta queja")
                    }
                    checked={entry.handled}
                    disabled={toggleHandled.isPending}
                    onToggle={() => toggleHandled.mutate(entry)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// ---------- Marketing del portal ----------
//
// La sección «Marketing» manda en la cara de la app, como en las apps
// grandes de delivery: el logotipo del encabezado de Inicio, el
// banner grande de portada (foto, título, subtítulo y el platillo de
// su botón «Pedir ahora»), los platillos de «Los favoritos» y el
// banner de oferta del final de Inicio. Los descuentos viven en su
// propia sección «Promociones» del menú lateral, como en Uber Eats
// Manager, que separa Promociones de Marketing. Todo se
// guarda en el servidor y la vista del cliente se actualiza sola al
// invalidar la consulta ["site-content"] (y ["promotions"]).


function AdminMarketing({
  items,
  loading,
  onNotice,
}: {
  items: MenuItemData[];
  loading: boolean;
  onNotice: (message: string) => void;
}) {
  const { t, lang } = useLang();
  const contentQuery = useQuery({
    queryKey: ["site-content", lang],
    queryFn: () => api.getSiteContent({ lang }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const content = contentQuery.data?.content ?? null;
  return (
    <div className="mt-4 space-y-10">
      <p className="text-sm text-[var(--dim)]">
        {t("Aquí controlas la cara de tu app: tu logotipo en grande, la portada con la promoción del momento, los favoritos y el banner de oferta. Lo que guardes aquí se ve en Inicio al momento. Los descuentos y el 2×1 se crean en la sección «Promociones».")}
      </p>
      {contentQuery.isPending ? (
        <div aria-hidden="true" className="space-y-3">
          <SkeletonBar className="h-40 w-full rounded-2xl" />
          <SkeletonBar className="h-24 w-full rounded-2xl" />
        </div>
      ) : contentQuery.isError || !content ? (
        <p className="text-[var(--dim)]">
          {t("No se pudo cargar el contenido de Marketing.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void contentQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        <>
          <MarketingBrandCard content={content} onNotice={onNotice} />
          <MarketingSlidesSection items={items} onNotice={onNotice} />
          <MarketingCoverForm
            key={JSON.stringify([
              content.heroTitle,
              content.heroSubtitle,
              content.heroItemKey,
              content.popularKeys,
              content.offer,
            ])}
            content={content}
            items={items}
            itemsLoading={loading}
            onNotice={onNotice}
          />
        </>
      )}
    </div>
  );
}

// Logotipo de la empresa y foto de la portada: se suben como las
// fotos del menú y reemplazan a los incluidos en la app.
function MarketingBrandCard({
  content,
  onNotice,
}: {
  content: SiteContentData;
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const logoRef = useRef<HTMLInputElement>(null);
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["site-content"] });
  const showError = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? err.message : fallback);

  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      const { dataBase64, mimeType } = await fileToBase64(file);
      return api.setLogoImage({ staffToken, image: { dataBase64, mimeType } });
    },
    onSuccess: () => {
      invalidate();
      setError("");
      onNotice(t("Logotipo actualizado: ya es el que se ve en grande en Inicio."));
    },
    onError: (err) => showError(err, t("No se pudo subir el logotipo.")),
  });
  const removeLogo = useMutation({
    mutationFn: () => api.removeLogoImage({ staffToken }),
    onSuccess: () => {
      invalidate();
      setError("");
      onNotice(t("Logotipo quitado: Inicio vuelve al logotipo incluido en la app."));
    },
    onError: (err) => showError(err, t("No se pudo quitar el logotipo.")),
  });
  const busy = uploadLogo.isPending || removeLogo.isPending;

  return (
    <section aria-label={t("Logotipo")} className="space-y-8">
      <div>
        <h3 className="text-lg font-bold">{t("Tu logotipo")}</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          {t("Es el que se ve en grande en el encabezado de Inicio, como el de las cadenas internacionales. El de ahora es el que entregaste para la app; si subes otro, el nuevo lo reemplaza.")}
        </p>
        <div className="mt-3 rounded-2xl border border-[var(--border)] bg-white px-4 py-5">
          <img
            src={content.logoUrl ?? logoImg}
            alt={t("Logotipo actual de El Mariachi")}
            className="mx-auto h-16 w-auto max-w-full object-contain"
          />
        </div>
        <input
          ref={logoRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          aria-label={t("Elegir la imagen del logotipo")}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) uploadLogo.mutate(file);
          }}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => logoRef.current?.click()}
            className="min-h-11 rounded-full bg-black px-5 font-semibold text-white disabled:opacity-40"
          >
            {uploadLogo.isPending
              ? t("Subiendo…")
              : content.logoUrl
                ? t("Cambiar logotipo")
                : t("Subir otro logotipo")}
          </button>
          {content.logoUrl ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => removeLogo.mutate()}
              className="min-h-11 rounded-full px-4 font-semibold underline underline-offset-2 disabled:opacity-40"
            >
              {t("Volver al logotipo de la app")}
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(error)}
        </p>
      ) : null}
    </section>
  );
}

// Portadas del carrusel de Inicio: lista, orden, activas/ocultas,
// foto, título, subtítulo y platillo de cada una.
function MarketingSlidesSection({
  items,
  onNotice,
}: {
  items: MenuItemData[];
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const slidesQuery = useQuery({
    queryKey: ["hero-slides-admin"],
    queryFn: () => api.listAdminHeroSlides({ staffToken }),
    ...STAFF_CACHE,
  });
  const slides = slidesQuery.data?.slides ?? [];
  const [editingId, setEditingId] = useState<number | "new" | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: ["hero-slides-admin"],
    });
    void queryClient.invalidateQueries({ queryKey: ["hero-slides"] });
  };
  const showError = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? err.message : fallback);

  const reorder = useMutation({
    mutationFn: (ids: number[]) =>
      api.reorderHeroSlides({ staffToken, ids }),
    onSuccess: () => {
      invalidate();
      setError("");
    },
    onError: (err) =>
      showError(err, t("No se pudo reordenar las portadas.")),
  });
  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      api.setHeroSlideActive({ staffToken, id, active }),
    onSuccess: () => {
      invalidate();
      setError("");
    },
    onError: (err) =>
      showError(err, t("No se pudo cambiar la portada.")),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteHeroSlide({ staffToken, id }),
    onSuccess: () => {
      invalidate();
      setError("");
      setConfirmDeleteId(null);
      onNotice(t("Portada eliminada."));
    },
    onError: (err) =>
      showError(err, t("No se pudo eliminar la portada.")),
  });

  const move = (index: number, direction: -1 | 1) => {
    const next = [...slides];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    const tmp = next[index]!;
    next[index] = next[target]!;
    next[target] = tmp;
    reorder.mutate(next.map((slide) => slide.id));
  };

  const busy = reorder.isPending || setActive.isPending || remove.isPending;

  return (
    <section aria-label={t("Portadas")}>
      <h3 className="text-lg font-bold">{t("Portadas")}</h3>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        {t("Las portadas que ve el cliente al abrir Inicio: arrastra o usa las flechas para cambiar de portada. La primera es la que se ve al abrir la app.")}
      </p>
      {slidesQuery.isPending ? (
        <SkeletonRows className="mt-3" count={3} />
      ) : slidesQuery.isError ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("No se pudieron cargar las portadas.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void slidesQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        <>
          <ul className="mt-3 space-y-3">
            {slides.map((slide, index) => {
              const itemName = slide.itemKey
                ? (items.find((item) => item.key === slide.itemKey)?.name ??
                  slide.itemKey)
                : null;
              return (
                <li
                  key={slide.id}
                  className="rounded-2xl border border-[var(--border)] p-3"
                >
                  <div className="flex items-center gap-3">
                    {slide.imageUrl ? (
                      <img
                        src={slide.imageUrl}
                        alt=""
                        className="h-14 w-20 shrink-0 rounded-lg object-cover"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="h-14 w-20 shrink-0 rounded-lg bg-gradient-to-br from-[#a31621] via-[#8c1d18] to-[#5c1210]"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold leading-snug">
                        {index + 1}. {slide.title}
                      </p>
                      <p className="truncate text-xs text-[var(--dim)]">
                        {slide.subtitle}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        {slide.active ? t("Activa") : t("Oculta")}
                        {itemName ? " · " + tx(itemName) : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col gap-1">
                      <button
                        type="button"
                        disabled={busy || index === 0}
                        aria-label={t("Mover arriba")}
                        onClick={() => move(index, -1)}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-base font-bold disabled:opacity-40"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={busy || index === slides.length - 1}
                        aria-label={t("Mover abajo")}
                        onClick={() => move(index, 1)}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-base font-bold disabled:opacity-40"
                      >
                        ↓
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setEditingId(editingId === slide.id ? null : slide.id)
                      }
                      className="min-h-10 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      {editingId === slide.id
                        ? t("Cancelar")
                        : t("Editar portada")}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setActive.mutate({
                          id: slide.id,
                          active: !slide.active,
                        })
                      }
                      className="min-h-10 rounded-full px-4 text-sm font-semibold underline underline-offset-2 disabled:opacity-40"
                    >
                      {slide.active ? t("Ocultar") : t("Mostrar")}
                    </button>
                    {confirmDeleteId === slide.id ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => remove.mutate(slide.id)}
                        className="min-h-10 rounded-full bg-[#b02a12] px-4 text-sm font-semibold text-white disabled:opacity-40"
                      >
                        {t("¿Eliminar esta portada?")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(slide.id)}
                        className="min-h-10 rounded-full px-4 text-sm font-semibold underline underline-offset-2 disabled:opacity-40"
                      >
                        {t("Eliminar portada")}
                      </button>
                    )}
                  </div>
                  {editingId === slide.id ? (
                    <MarketingSlideForm
                      slide={slide}
                      items={items}
                      onDone={() => {
                        setEditingId(null);
                        invalidate();
                      }}
                      onNotice={onNotice}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
          {editingId === "new" ? (
            <div className="mt-3 rounded-2xl border border-[var(--border)] p-3">
              <MarketingSlideForm
                slide={null}
                items={items}
                onDone={() => {
                  setEditingId(null);
                  invalidate();
                }}
                onNotice={onNotice}
              />
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditingId("new")}
              className="mt-3 min-h-11 rounded-full bg-black px-5 font-semibold text-white disabled:opacity-40"
            >
              {t("Agregar portada")}
            </button>
          )}
        </>
      )}
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(error)}
        </p>
      ) : null}
    </section>
  );
}

// Formulario para crear o editar una portada: foto, título,
// subtítulo y platillo del botón.
function MarketingSlideForm({
  slide,
  items,
  onDone,
  onNotice,
}: {
  slide: HeroSlideData | null;
  items: MenuItemData[];
  onDone: () => void;
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, tx, terr } = useLang();
  const [title, setTitle] = useState(slide?.title ?? "");
  const [subtitle, setSubtitle] = useState(slide?.subtitle ?? "");
  const [itemKey, setItemKey] = useState(slide?.itemKey ?? "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const photoRef = useRef<HTMLInputElement>(null);
  const fields = slide ? FIELDS.updateHeroSlide : FIELDS.createHeroSlide;
  const titleId = slide ? "hero-slide-title-" + slide.id : "hero-slide-title-new";
  const subtitleId = slide
    ? "hero-slide-subtitle-" + slide.id
    : "hero-slide-subtitle-new";
  const itemId = slide ? "hero-slide-item-" + slide.id : "hero-slide-item-new";

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  const queryClient = useQueryClient();
  const invalidateSlides = () => {
    void queryClient.invalidateQueries({
      queryKey: ["hero-slides-admin"],
    });
    void queryClient.invalidateQueries({ queryKey: ["hero-slides"] });
  };

  const save = useMutation({
    mutationFn: async () => {
      // Primero los textos; la foto se sube aparte, con su propia
      // acción, sobre la portada ya guardada.
      let saved: HeroSlideData;
      if (slide) {
        saved = (
          await api.updateHeroSlide({
            staffToken,
            id: slide.id,
            title: title.trim(),
            subtitle: subtitle.trim(),
            itemKey: itemKey || null,
            active: slide.active,
          })
        ).slide;
      } else {
        saved = (
          await api.createHeroSlide({
            staffToken,
            title: title.trim(),
            subtitle: subtitle.trim(),
            itemKey: itemKey || null,
          })
        ).slide;
      }
      if (photoFile) {
        const image = await fileToBase64(photoFile);
        saved = (
          await api.setHeroSlideImage({ staffToken, id: saved.id, image })
        ).slide;
      }
      return saved;
    },
    onSuccess: () => {
      setError("");
      onNotice(t("Portada guardada."));
      onDone();
    },
    onError: (err) =>
      setError(
        err instanceof Error ? err.message : t("No se pudo guardar la portada."),
      ),
  });

  const removePhoto = useMutation({
    mutationFn: () =>
      api.removeHeroSlideImage({ staffToken, id: slide!.id }),
    onSuccess: () => {
      setError("");
      setPhotoFile(null);
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      setPhotoPreview(null);
      invalidateSlides();
      onNotice(t("Foto quitada: la portada se muestra sobre el rojo de la marca."));
    },
    onError: (err) =>
      setError(
        err instanceof Error ? err.message : t("No se pudo quitar la foto."),
      ),
  });

  const submit = () => {
    if (!title.trim()) {
      setError(t("Escribe el título de la portada."));
      return;
    }
    setError("");
    save.mutate();
  };

  const onPhotoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const inputClass =
    "mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black";

  return (
    <div className="mt-3 space-y-4 border-t border-[var(--border)] pt-3">
      <div>
        <p className="text-sm font-semibold">{t("Foto")}</p>
        {photoPreview || slide?.imageUrl ? (
          <img
            src={photoPreview ?? slide?.imageUrl ?? undefined}
            alt=""
            className="mt-1.5 h-28 w-full rounded-xl object-cover"
          />
        ) : (
          <p className="mt-1.5 text-sm text-[var(--dim)]">
            {t("Sin foto: la portada se muestra sobre el rojo de la marca.")}
          </p>
        )}
        <input
          ref={photoRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          aria-label={t("Elegir la foto de la portada")}
          onChange={onPhotoChange}
        />
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => photoRef.current?.click()}
          className="mt-2 min-h-10 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
        >
          {save.isPending
            ? t("Subiendo…")
            : photoFile || slide?.imageUrl
              ? t("Cambiar la foto")
              : t("Subir foto")}
        </button>
        {slide?.imageUrl && !photoFile ? (
          <button
            type="button"
            disabled={save.isPending || removePhoto.isPending}
            onClick={() => removePhoto.mutate()}
            className="mt-2 min-h-10 rounded-full px-4 text-sm font-semibold underline underline-offset-2 disabled:opacity-40"
          >
            {removePhoto.isPending ? t("Quitando…") : t("Quitar la foto")}
          </button>
        ) : null}
      </div>
      <div>
        <label htmlFor={titleId} className="text-sm font-semibold">
          {t("Título de la portada")}
        </label>
        <input
          id={titleId}
          aria-label={t("Título de la portada")}
          {...fields.title}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t("Ej. Gran Combo El Mariachi")}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={subtitleId} className="text-sm font-semibold">
          {t("Subtítulo de la portada")}
        </label>
        <input
          id={subtitleId}
          aria-label={t("Subtítulo de la portada")}
          {...fields.subtitle}
          value={subtitle}
          onChange={(event) => setSubtitle(event.target.value)}
          placeholder={t("Ej. Hechas al momento, con consomé para mojar.")}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={itemId} className="text-sm font-semibold">
          {t("El botón de esta portada abre")}
        </label>
        <select
          id={itemId}
          aria-label={t("El botón de esta portada abre")}
          value={itemKey}
          onChange={(event) => setItemKey(event.target.value)}
          className={inputClass + " cursor-pointer"}
        >
          <option value="">{t("Sin platillo: el botón solo baja al menú")}</option>
          {items.map((item) => (
            <option key={item.key} value={item.key}>
              {tx(item.name)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={save.isPending}
          onClick={submit}
          className="min-h-11 rounded-full bg-black px-5 font-semibold text-white disabled:opacity-40"
        >
          {save.isPending ? t("Guardando…") : t("Guardar portada")}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="min-h-11 rounded-full px-4 font-semibold underline underline-offset-2"
        >
          {t("Cancelar")}
        </button>
      </div>
      {error ? (
        <p
          role="alert"
          className="rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(error)}
        </p>
      ) : null}
    </div>
  );
}

// Textos de favoritos y banner de oferta: un solo formulario que se
// guarda con updateSiteContent (la portada única se reenvía tal como
// está; las portadas las manda la sección «Portadas»).
function MarketingCoverForm({
  content,
  items,
  itemsLoading,
  onNotice,
}: {
  content: SiteContentData;
  items: MenuItemData[];
  itemsLoading: boolean;
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const [popularKeys, setPopularKeys] = useState<string[]>(content.popularKeys);
  const [offerBadge, setOfferBadge] = useState(content.offer?.badge ?? "");
  const [offerTitle, setOfferTitle] = useState(content.offer?.title ?? "");
  const [offerText, setOfferText] = useState(content.offer?.text ?? "");
  const [offerItemKey, setOfferItemKey] = useState(content.offer?.itemKey ?? "");
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      api.updateSiteContent({
        staffToken,
        // La portada única quedó en desuso (ahora manda el carrusel
        // de «Portadas»): se reenvía tal como está.
        heroTitle: content.heroTitle,
        heroSubtitle: content.heroSubtitle,
        heroItemKey: content.heroItemKey,
        popularKeys,
        offerBadge: offerBadge.trim(),
        offerTitle: offerTitle.trim(),
        offerText: offerText.trim(),
        offerItemKey: offerItemKey || null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["site-content"] });
      setError("");
      onNotice(
        t("Guardado: Inicio ya muestra tus favoritos y tu banner de oferta."),
      );
    },
    onError: (err) =>
      setError(
        err instanceof Error ? err.message : t("No se guardó la portada."),
      ),
  });

  const submit = () => {
    setError("");
    save.mutate();
  };

  const togglePick = (key: string) => {
    setPopularKeys((current) => {
      if (current.includes(key)) return current.filter((k) => k !== key);
      if (current.length >= 6) return current;
      return [...current, key];
    });
  };

  const inputClass =
    "mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black";

  return (
    <section aria-label={t("Favoritos y banner de oferta")}>
      <h3 className="text-lg font-bold">{t("Los favoritos de Inicio")}</h3>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        {t("Elige hasta 6 platillos para la fila de tarjetas grandes de Inicio, en el orden en que los tocas. Si no eliges ninguno, Inicio muestra los de siempre: tacos, quesabirrias, pozole y huarache.")}
      </p>
      {itemsLoading ? (
        <SkeletonRows className="mt-3" count={4} />
      ) : (
        <ul className="mt-3 divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {items.map((item) => {
            const position = popularKeys.indexOf(item.key);
            const selected = position >= 0;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selected}
                  aria-label={t("Destacar «{name}» en Los favoritos de Inicio", {
                    name: tx(item.name),
                  })}
                  onClick={() => togglePick(item.key)}
                  className="flex min-h-12 w-full items-center gap-3 py-2.5 text-left"
                >
                  <span
                    aria-hidden="true"
                    className={
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-extrabold " +
                      (selected
                        ? "bg-[#a31621] text-white"
                        : "bg-[var(--space-surface-alt)] text-[var(--dim)]")
                    }
                  >
                    {selected ? position + 1 : ""}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold leading-snug">
                      {tx(item.name)}
                    </span>
                    <span className="block text-xs text-[var(--dim)]">
                      {tx(item.category)}
                      {item.available ? "" : t(" · oculto en el menú")}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={
                      "relative h-7 w-12 shrink-0 rounded-full transition-colors " +
                      (selected ? "bg-[var(--accent)]" : "bg-[#c9c9c9]")
                    }
                  >
                    <span
                      className={
                        "absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all " +
                        (selected ? "left-[1.375rem]" : "left-0.5")
                      }
                    />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <h3 className="mt-8 text-lg font-bold">{t("Banner de oferta")}</h3>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        {t("El banner que cierra Inicio, bajo el menú. Con el título vacío no se muestra; úsalo para la oferta fuerte del momento.")}
      </p>
      <div className="mt-3 space-y-4">
        <div>
          <label htmlFor="marketing-offer-badge" className="text-sm font-semibold">
            {t("Insignia (el círculo de la oferta)")}
          </label>
          <input
            id="marketing-offer-badge"
            aria-label={t("Insignia del banner de oferta")}
            {...FIELDS.updateSiteContent.offerBadge}
            value={offerBadge}
            onChange={(event) => setOfferBadge(event.target.value)}
            placeholder={t("Ej. 2×1 o −25%")}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="marketing-offer-title" className="text-sm font-semibold">
            {t("Título de la oferta")}
          </label>
          <input
            id="marketing-offer-title"
            aria-label={t("Título del banner de oferta")}
            {...FIELDS.updateSiteContent.offerTitle}
            value={offerTitle}
            onChange={(event) => setOfferTitle(event.target.value)}
            placeholder={t("Ej. Martes de tacos: 2×1 en la orden de 6")}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="marketing-offer-text" className="text-sm font-semibold">
            {t("Texto de la oferta")}
          </label>
          <input
            id="marketing-offer-text"
            aria-label={t("Texto del banner de oferta")}
            {...FIELDS.updateSiteContent.offerText}
            value={offerText}
            onChange={(event) => setOfferText(event.target.value)}
            placeholder={t("Ej. Solo en St-Michel, para recoger. Menciona el cupón MARTES2X1.")}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="marketing-offer-item" className="text-sm font-semibold">
            {t("El botón de la oferta abre")}
          </label>
          <select
            id="marketing-offer-item"
            aria-label={t("Platillo que abre el botón del banner de oferta")}
            value={offerItemKey}
            onChange={(event) => setOfferItemKey(event.target.value)}
            className={inputClass + " cursor-pointer"}
          >
            <option value="">{t("Sin botón (solo el anuncio)")}</option>
            {items.map((item) => (
              <option key={item.key} value={item.key}>
                {tx(item.name)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {terr(error)}
        </p>
      ) : null}
      <button
        type="button"
        disabled={save.isPending}
        onClick={submit}
        className="mt-5 min-h-12 w-full rounded-lg bg-black px-4 font-semibold text-white disabled:opacity-50 sm:w-auto sm:px-8"
      >
        {save.isPending ? t("Guardando…") : t("Guardar la portada")}
      </button>
    </section>
  );
}

// ---------- Promociones del portal ----------
//
// Sección propia del menú lateral, como en Uber Eats Manager, que
// separa «Promociones» de «Marketing»: aquí viven las campañas de
// descuento. Cada promoción es un cupón que el cliente toca en
// Inicio o escribe en el carrito:
//   · Porcentaje: en todo el pedido o SOLO en los platillos que el
//     dueño elija. En los platillos elegidos (o en todos, si aplica
//     a todo el pedido) el precio se ve rebajado en el menú, en
//     «Los favoritos» y en el constructor, con el precio normal
//     tachado — el descuento nace en el platillo, no solo en el
//     total del carrito.
//   · Compra X y llévate Y gratis en un platillo (el 2×1 clásico).
// El formulario va por pasos (1 tipo, 2 descuento y platillos,
// 3 código y vigencia) y trae una vista previa de cómo lo ve el
// cliente, con el precio del platillo ya rebajado. El servidor
// valida el código en cada pedido y calcula el descuento.

function AdminPromotions({
  items,
  onNotice,
}: {
  items: MenuItemData[];
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const promotionsQuery = useQuery({
    queryKey: ["promotions", lang],
    queryFn: () => api.listPromotions({ staffToken, lang }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const promotions = promotionsQuery.data?.promotions ?? [];
  const [editingId, setEditingId] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<
    typeof PROMO_KIND_PERCENT | typeof PROMO_KIND_BOGO
  >(PROMO_KIND_PERCENT);
  const [percent, setPercent] = useState("25");
  // Alcance de un porcentaje: "all" = todo el pedido; "items" =
  // solo los platillos marcados en `pickedKeys`.
  const [scope, setScope] = useState<"all" | "items">("all");
  const [pickedKeys, setPickedKeys] = useState<string[]>([]);
  const [itemKey, setItemKey] = useState("");
  const [buyQty, setBuyQty] = useState("1");
  const [getQty, setGetQty] = useState("1");
  const [minSubtotal, setMinSubtotal] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [active, setActive] = useState(true);
  const [error, setError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["promotions"] });
    void queryClient.invalidateQueries({ queryKey: ["site-content"] });
  };
  const showError = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? err.message : fallback);
  const resetForm = () => {
    setEditingId(null);
    setCode("");
    setKind(PROMO_KIND_PERCENT);
    setPercent("25");
    setScope("all");
    setPickedKeys([]);
    setItemKey("");
    setBuyQty("1");
    setGetQty("1");
    setMinSubtotal("");
    setStartsAt("");
    setEndsAt("");
    setActive(true);
    setError("");
  };
  const dateToInput = (iso: string | null): string =>
    iso ? new Date(iso).toLocaleDateString("en-CA") : "";
  const startEdit = (promo: AdminPromotionData) => {
    setEditingId(promo.id);
    setCode(promo.code);
    setKind(
      promo.kind === PROMO_KIND_BOGO ? PROMO_KIND_BOGO : PROMO_KIND_PERCENT,
    );
    setPercent(String(promo.percent > 0 ? promo.percent : 25));
    setScope(promo.itemKeys.length > 0 ? "items" : "all");
    setPickedKeys(promo.itemKeys);
    setItemKey(promo.itemKey ?? "");
    setBuyQty(String(promo.buyQty));
    setGetQty(String(promo.getQty));
    setMinSubtotal(
      promo.minSubtotal > 0 ? (promo.minSubtotal / 100).toFixed(2) : "",
    );
    setStartsAt(dateToInput(promo.startsAt));
    setEndsAt(dateToInput(promo.endsAt));
    setActive(promo.active);
    setConfirmDeleteId(null);
    setError("");
  };

  const create = useMutation({
    mutationFn: (args: ApiRequest<typeof api, "createPromotion">) =>
      api.createPromotion({ ...args, staffToken }),
    onSuccess: () => {
      invalidate();
      resetForm();
      onNotice(t("Promoción creada y activa: el precio rebajado ya se ve en los platillos y los clientes pueden usar el código."));
    },
    onError: (err) => showError(err, t("No se pudo crear la promoción.")),
  });
  const update = useMutation({
    mutationFn: (args: ApiRequest<typeof api, "updatePromotion">) =>
      api.updatePromotion({ ...args, staffToken }),
    onSuccess: () => {
      invalidate();
      resetForm();
      onNotice(t("Promoción guardada: el cambio ya aplica en los pedidos nuevos."));
    },
    onError: (err) => showError(err, t("No se pudo guardar la promoción.")),
  });
  const toggleActive = useMutation({
    mutationFn: (promo: AdminPromotionData) =>
      api.updatePromotion({
        staffToken,
        id: promo.id,
        code: promo.code,
        kind:
          promo.kind === PROMO_KIND_BOGO
            ? PROMO_KIND_BOGO
            : PROMO_KIND_PERCENT,
        percent: promo.percent,
        itemKey: promo.itemKey,
        itemKeys: promo.itemKeys,
        buyQty: promo.buyQty,
        getQty: promo.getQty,
        minSubtotal: promo.minSubtotal,
        startsAt: promo.startsAt,
        endsAt: promo.endsAt,
        active: !promo.active,
      }),
    onSuccess: (_data, promo) => {
      invalidate();
      setError("");
      onNotice(
        promo.active
          ? t("La promoción «{code}» quedó apagada: ya no aplica en pedidos nuevos.", {
              code: promo.code,
            })
          : t("La promoción «{code}» quedó activa otra vez.", {
              code: promo.code,
            }),
      );
    },
    onError: (err) => showError(err, t("No se pudo cambiar la promoción.")),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deletePromotion({ staffToken, id }),
    onSuccess: () => {
      invalidate();
      setConfirmDeleteId(null);
      if (editingId != null) resetForm();
      onNotice(t("Promoción eliminada: ya no aplica en pedidos nuevos."));
    },
    onError: (err) => showError(err, t("No se pudo eliminar la promoción.")),
  });

  const submit = () => {
    if (code.trim().length < 3) {
      setError(t("Escribe el código de la promoción (mínimo 3 caracteres, sin espacios)."));
      return;
    }
    if (kind === PROMO_KIND_PERCENT) {
      const value = Number.parseInt(percent, 10);
      if (!Number.isFinite(value) || value < 1 || value > 90) {
        setError(t("Escribe el porcentaje de descuento (1 a 90%)."));
        return;
      }
      if (scope === "items" && pickedKeys.length === 0) {
        setError(t("Marca al menos un platillo para el descuento, o elige «En todo el pedido»."));
        return;
      }
    }
    if (kind === PROMO_KIND_BOGO && !itemKey) {
      setError(t("Elige el platillo del 2×1."));
      return;
    }
    let minCents = 0;
    if (minSubtotal.trim()) {
      const parsed = parsePriceToCents(minSubtotal);
      if (parsed == null) {
        setError(t("Revisa el subtotal mínimo: escribe un monto como 30.00 o déjalo vacío."));
        return;
      }
      minCents = parsed;
    }
    const buyValue = Number.parseInt(buyQty, 10);
    const getValue = Number.parseInt(getQty, 10);
    const args = {
      code: code.trim().toUpperCase(),
      kind,
      percent: Number.parseInt(percent, 10) || 0,
      itemKey: kind === PROMO_KIND_BOGO ? itemKey || null : null,
      itemKeys:
        kind === PROMO_KIND_PERCENT && scope === "items" ? pickedKeys : [],
      buyQty: Number.isFinite(buyValue) ? buyValue : 1,
      getQty: Number.isFinite(getValue) ? getValue : 1,
      minSubtotal: minCents,
      startsAt: startsAt ? new Date(startsAt + "T00:00:00").toISOString() : null,
      endsAt: endsAt ? new Date(endsAt + "T23:59:59").toISOString() : null,
    };
    setError("");
    if (editingId != null) {
      update.mutate({ ...args, id: editingId, active });
    } else {
      create.mutate(args);
    }
  };

  const busy = create.isPending || update.isPending;
  const inputClass =
    "mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black";
  const vigenciaLabel = (promo: AdminPromotionData): string => {
    const format = (iso: string) =>
      new Date(iso).toLocaleDateString(localeFor(lang), {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    if (promo.startsAt && promo.endsAt) {
      return t("Del {start} al {end}", {
        start: format(promo.startsAt),
        end: format(promo.endsAt),
      });
    }
    if (promo.startsAt)
      return t("Desde el {date}", { date: format(promo.startsAt) });
    if (promo.endsAt)
      return t("Hasta el {date}", { date: format(promo.endsAt) });
    return t("Sin fecha límite");
  };
  // Estado de una promoción tal como está ahora mismo, para la
  // insignia de su tarjeta: apagada, programada, vencida o activa.
  const promoStatus = (
    promo: AdminPromotionData,
  ): { label: string; className: string } => {
    if (!promo.active) {
      return {
        label: "Apagada",
        className: "bg-[var(--space-surface-alt)] text-[var(--dim)]",
      };
    }
    const now = Date.now();
    if (promo.startsAt && new Date(promo.startsAt).getTime() > now) {
      return {
        label: "Programada",
        className: "bg-[#fdf3e3] text-[#8a5a00]",
      };
    }
    if (promo.endsAt && new Date(promo.endsAt).getTime() < now) {
      return { label: "Vencida", className: "bg-[#fdecea] text-[#b02a12]" };
    }
    return { label: "Activa ahora", className: "bg-[#e8f7ee] text-[#0d6e35]" };
  };
  const activeNowCount = promotions.filter(
    (promo) => promoStatus(promo).label === "Activa ahora",
  ).length;

  // Platillos agrupados por categoría para el selector del paso 2.
  const itemsByCategory: { category: string; dishes: MenuItemData[] }[] = [];
  for (const item of items) {
    const group = itemsByCategory.find(
      (entry) => entry.category === item.category,
    );
    if (group) group.dishes.push(item);
    else itemsByCategory.push({ category: item.category, dishes: [item] });
  }
  const togglePicked = (key: string, checked: boolean) => {
    setPickedKeys((current) =>
      checked
        ? [...new Set([...current, key])]
        : current.filter((picked) => picked !== key),
    );
  };
  const pickedNames = pickedKeys
    .map((key) => items.find((item) => item.key === key)?.name ?? null)
    .filter((name): name is string => name != null)
    .map((name) => tx(name));

  // Vista previa: el primer platillo elegido (o el primero del
  // menú) con su precio ya rebajado, tal como lo verá el cliente.
  const percentValue = Number.parseInt(percent, 10);
  const previewItem =
    (scope === "items"
      ? items.find((item) => pickedKeys.includes(item.key))
      : undefined) ?? items[0];
  const previewPrices = previewItem
    ? previewItem.variants.map((variant) => variant.cents)
    : [];
  const previewPrice =
    previewPrices.length > 0 ? Math.min(...previewPrices) : 0;
  const previewText =
    kind === PROMO_KIND_PERCENT
      ? scope === "items"
        ? pickedNames.length > 0
          ? t("{p}% de descuento en {names}", {
              p: Number.isFinite(percentValue) && percentValue > 0
                ? percentValue
                : 0,
              names:
                pickedNames.slice(0, 3).join(", ") +
                (pickedNames.length > 3
                  ? t(" y {n} más", { n: pickedNames.length - 3 })
                  : ""),
            })
          : t("{p}% de descuento en los platillos que elijas", {
              p: Number.isFinite(percentValue) && percentValue > 0
                ? percentValue
                : 0,
            })
        : t("{p}% de descuento en todo el pedido", {
            p: Number.isFinite(percentValue) && percentValue > 0
              ? percentValue
              : 0,
          })
      : t("Compra {buy} y llévate {get} gratis{suffix}", {
          buy: buyQty || "1",
          get: getQty || "1",
          suffix: itemKey
            ? t(" en «{name}»", {
                name: tx(
                  items.find((item) => item.key === itemKey)?.name ?? "",
                ),
              })
            : "",
        });

  const stepTitle = (number: number, title: string, sub: string) => (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black text-sm font-extrabold text-white"
      >
        {number}
      </span>
      <span>
        <span className="block font-bold leading-tight">{title}</span>
        <span className="block text-sm text-[var(--dim)]">{sub}</span>
      </span>
    </div>
  );

  return (
    <>
    <section aria-label={t("Promociones")} className="mt-4">
      <p className="text-sm text-[var(--dim)]">
        {t("Las campañas de descuento de tu restaurante. Cuando una promoción de porcentaje está activa, el precio rebajado se ve en el platillo mismo — en el menú, en «Los favoritos» y en el carrito — y el cliente aplica el código tocando la promoción en Inicio o escribiéndolo en su carrito.")}
      </p>

      {promotionsQuery.isPending ? (
        <SkeletonRows className="mt-3" count={4} />
      ) : promotionsQuery.isError ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("No se pudieron cargar las promociones.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void promotionsQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-[var(--border)] px-3 py-3 text-center">
              <dt className="text-xs font-semibold text-[var(--dim)]">
                {t("Promociones")}
              </dt>
              <dd className="mt-0.5 text-2xl font-extrabold tabular-nums">
                {promotions.length}
              </dd>
            </div>
            <div className="rounded-2xl border border-[var(--border)] px-3 py-3 text-center">
              <dt className="text-xs font-semibold text-[var(--dim)]">
                {t("Activas ahora")}
              </dt>
              <dd className="mt-0.5 text-2xl font-extrabold tabular-nums text-[#0d6e35]">
                {activeNowCount}
              </dd>
            </div>
            <div className="rounded-2xl border border-[var(--border)] px-3 py-3 text-center">
              <dt className="text-xs font-semibold text-[var(--dim)]">
                {t("Apagadas o vencidas")}
              </dt>
              <dd className="mt-0.5 text-2xl font-extrabold tabular-nums">
                {promotions.length - activeNowCount}
              </dd>
            </div>
          </dl>

          {promotions.length === 0 ? (
            <p className="mt-3 rounded-xl bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
              {t("Todavía no hay promociones. Crea la primera aquí abajo: por ejemplo un 25% en los tacos y las quesabirrias, o un 2×1 en quesabirrias.")}
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {promotions.map((promo) => {
                const status = promoStatus(promo);
                return (
                  <li
                    key={promo.id}
                    className="rounded-2xl border border-[var(--border)] p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#a31621] px-2.5 py-0.5 text-xs font-extrabold text-white">
                            {promo.kind === PROMO_KIND_PERCENT
                              ? promo.percent + "% OFF"
                              : promo.buyQty + promo.getQty + "×" + promo.buyQty}
                          </span>
                          <span className="text-base font-extrabold tracking-wide">
                            {promo.code}
                          </span>
                          <span
                            className={
                              "rounded-full px-2.5 py-0.5 text-xs font-bold " +
                              status.className
                            }
                          >
                            {t(status.label)}
                          </span>
                        </p>
                        <p className="mt-1 text-sm text-[var(--dim)]">
                          {promo.description}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                          {vigenciaLabel(promo)}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <AdminSwitchRow
                        label={promo.active ? t("Promoción activa") : t("Promoción apagada")}
                        sub={
                          promo.active
                            ? t("Los clientes la pueden usar ahora.")
                            : t("Nadie la puede usar mientras esté apagada.")
                        }
                        checked={promo.active}
                        disabled={toggleActive.isPending}
                        onToggle={() => toggleActive.mutate(promo)}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => startEdit(promo)}
                        className="min-h-10 rounded-full bg-[var(--space-surface-alt)] px-4 text-sm font-semibold"
                      >
                        {t("Editar")}
                      </button>
                      {confirmDeleteId === promo.id ? (
                        <>
                          <span className="flex items-center text-sm font-semibold text-[#b02a12]">
                            {t("¿Eliminar esta promoción?")}
                          </span>
                          <button
                            type="button"
                            disabled={remove.isPending}
                            onClick={() => remove.mutate(promo.id)}
                            className="min-h-10 rounded-full bg-[#b02a12] px-4 text-sm font-semibold text-white disabled:opacity-40"
                          >
                            {t("Sí, eliminar")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-10 rounded-full px-3 text-sm font-semibold underline underline-offset-2"
                          >
                            {t("No")}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(promo.id)}
                          className="min-h-10 rounded-full px-3 text-sm font-semibold text-[#b02a12] underline underline-offset-2"
                        >
                          {t("Eliminar")}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <div className="mt-6 rounded-2xl border border-[var(--border)] p-4">
        <h4 className="text-lg font-bold">
          {editingId != null ? t("Editar la promoción") : t("Crear una promoción")}
        </h4>
        <div className="mt-4 space-y-7">
          <fieldset>
            {stepTitle(1, t("Tipo de promoción"), t("Elige cómo descuenta."))}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={kind === PROMO_KIND_PERCENT}
                onClick={() => setKind(PROMO_KIND_PERCENT)}
                className={
                  "min-h-12 rounded-lg px-3 py-2 text-left " +
                  (kind === PROMO_KIND_PERCENT
                    ? "bg-black text-white"
                    : "bg-[var(--space-surface-alt)]")
                }
              >
                <span className="block text-sm font-bold">{t("Porcentaje de descuento")}</span>
                <span
                  className={
                    "block text-xs " +
                    (kind === PROMO_KIND_PERCENT
                      ? "text-white/70"
                      : "text-[var(--dim)]")
                  }
                >
                  {t("Un % que baja el precio de los platillos que elijas (o de todo el pedido).")}
                </span>
              </button>
              <button
                type="button"
                aria-pressed={kind === PROMO_KIND_BOGO}
                onClick={() => setKind(PROMO_KIND_BOGO)}
                className={
                  "min-h-12 rounded-lg px-3 py-2 text-left " +
                  (kind === PROMO_KIND_BOGO
                    ? "bg-black text-white"
                    : "bg-[var(--space-surface-alt)]")
                }
              >
                <span className="block text-sm font-bold">
                  {t("Compra X y llévate Y gratis")}
                </span>
                <span
                  className={
                    "block text-xs " +
                    (kind === PROMO_KIND_BOGO
                      ? "text-white/70"
                      : "text-[var(--dim)]")
                  }
                >
                  {t("El clásico 2×1: compra 1 y llévate 1 gratis en un platillo.")}
                </span>
              </button>
            </div>
          </fieldset>

          <div>
            {stepTitle(
              2,
              kind === PROMO_KIND_PERCENT
                ? t("El descuento y sus platillos")
                : t("El platillo de la promoción"),
              kind === PROMO_KIND_PERCENT
                ? t("El precio de esos platillos baja en el menú en cuanto la promoción esté activa.")
                : t("Las piezas gratis se calculan por cada grupo completo en el pedido."),
            )}
            {kind === PROMO_KIND_PERCENT ? (
              <div className="mt-3 space-y-4">
                <div>
                  <span className="text-sm font-semibold" id="promo-percent-label">
                    {t("Porcentaje de descuento")}
                  </span>
                  <div
                    className="mt-2 flex flex-wrap gap-2"
                    role="group"
                    aria-labelledby="promo-percent-label"
                  >
                    {[10, 15, 20, 25, 30, 40, 50].map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={percent === String(value)}
                        onClick={() => setPercent(String(value))}
                        className={
                          "min-h-11 rounded-full px-4 font-bold " +
                          (percent === String(value)
                            ? "bg-black text-white"
                            : "bg-[var(--space-surface-alt)]")
                        }
                      >
                        {value}%
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      id="promo-percent"
                      aria-label={t("Porcentaje de descuento")}
                      {...FIELDS.createPromotion.percent}
                      type="number"
                      inputMode="numeric"
                      value={percent}
                      onChange={(event) => setPercent(event.target.value)}
                      className="min-h-12 w-28 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
                    />
                    <span className="font-bold">{t("% de descuento")}</span>
                  </div>
                </div>
                <fieldset>
                  <legend className="text-sm font-semibold">
                    {t("¿En qué aplica el descuento?")}
                  </legend>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      aria-pressed={scope === "items"}
                      onClick={() => setScope("items")}
                      className={
                        "min-h-12 rounded-lg px-3 py-2 text-left " +
                        (scope === "items"
                          ? "bg-black text-white"
                          : "bg-[var(--space-surface-alt)]")
                      }
                    >
                      <span className="block text-sm font-bold">
                        {t("Solo en los platillos que elija")}
                      </span>
                      <span
                        className={
                          "block text-xs " +
                          (scope === "items"
                            ? "text-white/70"
                            : "text-[var(--dim)]")
                        }
                      >
                        {t("Su precio baja en el menú; lo demás se cobra normal.")}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={scope === "all"}
                      onClick={() => setScope("all")}
                      className={
                        "min-h-12 rounded-lg px-3 py-2 text-left " +
                        (scope === "all"
                          ? "bg-black text-white"
                          : "bg-[var(--space-surface-alt)]")
                      }
                    >
                      <span className="block text-sm font-bold">
                        {t("En todo el pedido")}
                      </span>
                      <span
                        className={
                          "block text-xs " +
                          (scope === "all"
                            ? "text-white/70"
                            : "text-[var(--dim)]")
                        }
                      >
                        {t("El % se aplica al subtotal completo del pedido.")}
                      </span>
                    </button>
                  </div>
                </fieldset>
                {scope === "items" ? (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold" aria-live="polite">
                        {pickedKeys.length === 0
                          ? t("Ningún platillo elegido todavía")
                          : pickedKeys.length === 1
                            ? t("{n} platillo elegido", { n: pickedKeys.length })
                            : t("{n} platillos elegidos", { n: pickedKeys.length })}
                      </p>
                      <span className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPickedKeys(items.map((item) => item.key))
                          }
                          className="min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3 text-xs font-bold"
                        >
                          {t("Elegir todos")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPickedKeys([])}
                          className="min-h-9 rounded-full px-3 text-xs font-bold underline underline-offset-2"
                        >
                          {t("Quitar todos")}
                        </button>
                      </span>
                    </div>
                    <div className="mt-2 max-h-80 space-y-4 overflow-y-auto rounded-xl border border-[var(--border)] p-3">
                      {itemsByCategory.map((group) => (
                        <fieldset key={group.category}>
                          <legend className="text-xs font-extrabold uppercase tracking-wide text-[var(--dim)]">
                            {tx(group.category)}
                          </legend>
                          <div className="mt-1 divide-y divide-[var(--border)]">
                            {group.dishes.map((dish) => {
                              const dishPrices = dish.variants.map(
                                (variant) => variant.cents,
                              );
                              const dishMin =
                                dishPrices.length > 0
                                  ? Math.min(...dishPrices)
                                  : 0;
                              const checked = pickedKeys.includes(dish.key);
                              return (
                                <label
                                  key={dish.key}
                                  className="flex min-h-12 cursor-pointer items-center gap-3 py-2"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(event) =>
                                      togglePicked(
                                        dish.key,
                                        event.target.checked,
                                      )
                                    }
                                    aria-label={t("Aplicar el descuento en {name}", {
                                      name: tx(dish.name),
                                    })}
                                    className="h-5 w-5 shrink-0 accent-black"
                                  />
                                  <img
                                    src={productPhoto(dish)}
                                    alt=""
                                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-semibold">
                                      {tx(dish.name)}
                                      {!dish.available ? (
                                        <span className="font-medium text-[var(--dim)]">
                                          {t(" (oculto en el menú)")}
                                        </span>
                                      ) : null}
                                    </span>
                                    <span className="block text-xs text-[var(--dim)]">
                                      {dishPrices.length > 1
                                        ? t("Desde {price}", { price: money(dishMin) })
                                        : money(dishMin)}
                                      {checked &&
                                      Number.isFinite(percentValue) &&
                                      percentValue > 0
                                        ? t(" → {price} con la promoción", {
                                            price: money(
                                              discountedCents(
                                                dishMin,
                                                percentValue,
                                              ),
                                            ),
                                          })
                                        : ""}
                                    </span>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>
                      ))}
                      {items.length === 0 ? (
                        <p className="text-sm text-[var(--dim)]">
                          {t("El menú todavía no cargó: espera un momento y vuelve a abrir esta sección.")}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-3 space-y-4">
                <div>
                  <label htmlFor="promo-item" className="text-sm font-semibold">
                    {t("Platillo de la promoción")}
                  </label>
                  <select
                    id="promo-item"
                    aria-label={t("Platillo de la promoción")}
                    value={itemKey}
                    onChange={(event) => setItemKey(event.target.value)}
                    className={inputClass + " cursor-pointer"}
                  >
                    <option value="">{t("Elige el platillo…")}</option>
                    {items.map((item) => (
                      <option key={item.key} value={item.key}>
                        {tx(item.name)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="promo-buy" className="text-sm font-semibold">
                      {t("El cliente paga")}
                    </label>
                    <input
                      id="promo-buy"
                      aria-label={t("Piezas que el cliente paga")}
                      {...FIELDS.createPromotion.buyQty}
                      type="number"
                      inputMode="numeric"
                      value={buyQty}
                      onChange={(event) => setBuyQty(event.target.value)}
                      className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
                    />
                  </div>
                  <div>
                    <label htmlFor="promo-get" className="text-sm font-semibold">
                      {t("Y se lleva gratis")}
                    </label>
                    <input
                      id="promo-get"
                      aria-label={t("Piezas gratis")}
                      {...FIELDS.createPromotion.getQty}
                      type="number"
                      inputMode="numeric"
                      value={getQty}
                      onChange={(event) => setGetQty(event.target.value)}
                      className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
                    />
                  </div>
                </div>
                <p className="text-sm text-[var(--dim)]">
                  {t("Para el 2×1 clásico: paga 1 y se lleva 1 gratis. El descuento se calcula por cada grupo completo de piezas del platillo en el pedido.")}
                </p>
              </div>
            )}
          </div>

          <div>
            {stepTitle(3, t("Código y condiciones"), t("El código que el cliente toca en Inicio o escribe en su carrito."))}
            <div className="mt-3 space-y-4">
              <div>
                <label htmlFor="promo-code" className="text-sm font-semibold">
                  {t("Código de la promoción")}
                </label>
                <input
                  id="promo-code"
                  aria-label={t("Código de la promoción")}
                  {...FIELDS.createPromotion.code}
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  autoComplete="off"
                  autoCapitalize="characters"
                  placeholder="Ej. TACOS25"
                  className={inputClass + " font-semibold uppercase"}
                />
              </div>
              <div>
                <label htmlFor="promo-min" className="text-sm font-semibold">
                  {t("Subtotal mínimo para que aplique")}{" "}
                  <span className="font-normal text-[var(--dim)]">{t("(opcional)")}</span>
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="font-bold">$</span>
                  <input
                    id="promo-min"
                    aria-label={t("Subtotal mínimo en dólares")}
                    type="text"
                    inputMode="decimal"
                    value={minSubtotal}
                    onChange={(event) => setMinSubtotal(event.target.value)}
                    placeholder={t("Sin mínimo")}
                    className="min-h-12 w-36 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="promo-starts" className="text-sm font-semibold">
                    {t("Vigente desde")}{" "}
                    <span className="font-normal text-[var(--dim)]">{t("(opcional)")}</span>
                  </label>
                  <input
                    id="promo-starts"
                    aria-label={t("Fecha de inicio de la promoción")}
                    type="date"
                    value={startsAt}
                    onChange={(event) => setStartsAt(event.target.value)}
                    className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
                  />
                </div>
                <div>
                  <label htmlFor="promo-ends" className="text-sm font-semibold">
                    {t("Hasta")}{" "}
                    <span className="font-normal text-[var(--dim)]">{t("(opcional)")}</span>
                  </label>
                  <input
                    id="promo-ends"
                    aria-label={t("Fecha de fin de la promoción")}
                    type="date"
                    value={endsAt}
                    onChange={(event) => setEndsAt(event.target.value)}
                    className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
                  />
                </div>
              </div>
              {editingId != null ? (
                <AdminSwitchRow
                  label={t("Promoción activa")}
                  sub={t("Apagada, ningún cliente la puede usar.")}
                  checked={active}
                  onToggle={() => setActive((value) => !value)}
                />
              ) : null}
            </div>
          </div>

          <div
            aria-label={t("Vista previa de la promoción")}
            className="rounded-2xl bg-[var(--space-surface-alt)] p-4"
          >
            <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--dim)]">
              {t("Vista previa · así lo ve el cliente")}
            </p>
            {previewItem ? (
              <div className="mt-3 flex items-center gap-3 rounded-xl bg-white p-3">
                <img
                  src={productPhoto(previewItem)}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold leading-snug">
                    {tx(previewItem.name)}
                  </p>
                  {kind === PROMO_KIND_PERCENT &&
                  Number.isFinite(percentValue) &&
                  percentValue > 0 &&
                  (scope === "all" || pickedKeys.includes(previewItem.key)) ? (
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm">
                      <span className="font-extrabold">
                        {money(discountedCents(previewPrice, percentValue))}
                      </span>
                      <span className="font-medium text-[var(--dim)] line-through">
                        {money(previewPrice)}
                      </span>
                      <span className="rounded-full bg-[#a31621] px-2 py-0.5 text-xs font-extrabold text-white">
                        -{percentValue}%
                      </span>
                    </p>
                  ) : (
                    <p className="mt-0.5 text-sm font-medium">
                      {money(previewPrice)}
                    </p>
                  )}
                </div>
              </div>
            ) : null}
            <p className="mt-3 text-sm leading-relaxed">
              <b>{previewText}</b>
              {code.trim()
                ? t(" con el código {code}", {
                    code: code.trim().toUpperCase(),
                  })
                : t(" con el código que escribas")}
              {minSubtotal.trim()
                ? t(" · en pedidos desde ${min}", { min: minSubtotal.trim() })
                : ""}
              .
            </p>
            <p className="mt-1 text-xs text-[var(--dim)]">
              {t("En cuanto la promoción esté activa, el precio rebajado se anuncia en el menú y en «Los favoritos», y el descuento se aplica antes de los impuestos.")}
            </p>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
            >
              {terr(error)}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={submit}
              className="min-h-12 rounded-lg bg-black px-6 font-semibold text-white disabled:opacity-50"
            >
              {busy
                ? t("Guardando…")
                : editingId != null
                  ? t("Guardar la promoción")
                  : t("Crear la promoción")}
            </button>
            {editingId != null ? (
              <button
                type="button"
                onClick={resetForm}
                className="min-h-12 rounded-lg px-4 font-semibold underline underline-offset-2"
              >
                {t("Cancelar la edición")}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
    <AdminPrintPromo onNotice={onNotice} />
    </>
  );
}

// ---------- Publicidad impresa del portal ----------
//
// Bloque de la misma sección «Promociones»: lotes de códigos
// ÚNICOS de un solo uso para imprimir en volantes o tarjetas y
// repartir en persona (cumpleaños, mesas, bolsas de pedidos…). A
// diferencia de las promociones de arriba, estos códigos NUNCA se
// anuncian en Inicio ni en el carrito: el cliente lo escribe y solo
// sirve una vez. El dueño crea el lote (porcentaje, cantidad,
// prefijo, vigencia), descarga el PDF de tarjetas listo para
// imprimir o el CSV con todos los códigos, y aquí ve cuántos se han
// usado y qué ventas trajeron.


type PromoBatchData =
  ApiResponse<typeof api, "listPromoBatches">["batches"][number];

function AdminPrintPromo({
  onNotice,
}: {
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const batchesQuery = useQuery({
    queryKey: ["promo-batches"],
    queryFn: () => api.listPromoBatches({ staffToken }),
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const batches = batchesQuery.data?.batches ?? [];
  const [name, setName] = useState("");
  const [percent, setPercent] = useState("25");
  const [quantityChoice, setQuantityChoice] = useState("50");
  const [quantityOther, setQuantityOther] = useState("100");
  const [prefix, setPrefix] = useState("");
  const [minSubtotal, setMinSubtotal] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [cardText, setCardText] = useState("");
  const [error, setError] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["promo-batches"] });
  };
  const showError = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? err.message : fallback);

  const create = useMutation({
    mutationFn: (args: ApiRequest<typeof api, "createPromoBatch">) =>
      api.createPromoBatch({ ...args, staffToken }),
    onSuccess: (data) => {
      invalidate();
      setName("");
      setPrefix("");
      setError("");
      onNotice(
        t("Lote «{name}» creado: {count} códigos únicos listos para imprimir.", {
          name: data.batch.name,
          count: data.batch.totalCodes,
        }),
      );
    },
    onError: (err) => showError(err, t("No se pudo crear el lote.")),
  });
  const toggle = useMutation({
    mutationFn: (batch: PromoBatchData) =>
      api.setPromoBatchActive({
        staffToken,
        id: batch.id,
        active: !batch.active,
      }),
    onSuccess: (_data, batch) => {
      invalidate();
      setError("");
      onNotice(
        batch.active
          ? t("El lote «{name}» quedó apagado: sus códigos ya no aplican en pedidos nuevos.", {
              name: batch.name,
            })
          : t("El lote «{name}» quedó activo otra vez.", {
              name: batch.name,
            }),
      );
    },
    onError: (err) => showError(err, t("No se pudo cambiar el lote.")),
  });
  const downloadPdf = useMutation({
    mutationFn: (batch: PromoBatchData) =>
      api.downloadPromoBatchPdf({ staffToken, id: batch.id, lang }),
    onSuccess: (data) => {
      setError("");
      // base64 → archivo PDF real y descarga inmediata, como el
      // reporte de ventas.
      try {
        const binary = atob(data.pdfBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const file = new File([bytes], data.fileName, {
          type: "application/pdf",
        });
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = url;
        link.download = data.fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch {
        setError(t("No se pudo generar el PDF de las tarjetas."));
      }
    },
    onError: (err) =>
      showError(err, t("No se pudo generar el PDF de las tarjetas.")),
  });
  const downloadCsv = useMutation({
    mutationFn: (batch: PromoBatchData) =>
      api.downloadPromoBatchCsv({ staffToken, id: batch.id }),
    onSuccess: (data) => {
      setError("");
      try {
        const file = new File([data.csvText], data.fileName, {
          type: "text/csv",
        });
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = url;
        link.download = data.fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch {
        setError(t("No se pudo descargar la lista de códigos."));
      }
    },
    onError: (err) =>
      showError(err, t("No se pudo descargar la lista de códigos.")),
  });

  const submit = () => {
    if (!name.trim()) {
      setError(t("Escribe el nombre de la campaña."));
      return;
    }
    const percentValue = Number.parseInt(percent, 10);
    if (!Number.isFinite(percentValue) || percentValue < 1 || percentValue > 90) {
      setError(t("Escribe el porcentaje de descuento (1 a 90%)."));
      return;
    }
    const quantity =
      quantityChoice === "otro"
        ? Number.parseInt(quantityOther, 10)
        : Number.parseInt(quantityChoice, 10);
    if (!Number.isFinite(quantity) || quantity < 10 || quantity > 500) {
      setError(t("La cantidad debe ser entre 10 y 500 códigos."));
      return;
    }
    const cleanPrefix = prefix.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,10}$/.test(cleanPrefix)) {
      setError(t("El prefijo solo puede llevar letras y números (3 a 10 caracteres)."));
      return;
    }
    let minCents = 0;
    if (minSubtotal.trim()) {
      const parsed = parsePriceToCents(minSubtotal);
      if (parsed == null) {
        setError(t("Revisa el subtotal mínimo: escribe un monto como 30.00 o déjalo vacío."));
        return;
      }
      minCents = parsed;
    }
    setError("");
    create.mutate({
      name: name.trim(),
      percent: percentValue,
      quantity,
      prefix: cleanPrefix,
      minSubtotal: minCents,
      startsAt: startsAt ? new Date(startsAt + "T00:00:00").toISOString() : null,
      endsAt: endsAt ? new Date(endsAt + "T23:59:59").toISOString() : null,
      cardText: cardText.trim(),
    });
  };

  const vigenciaLabel = (batch: PromoBatchData): string => {
    const format = (iso: string) =>
      new Date(iso).toLocaleDateString(localeFor(lang), {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    if (batch.startsAt && batch.endsAt) {
      return t("Del {start} al {end}", {
        start: format(batch.startsAt),
        end: format(batch.endsAt),
      });
    }
    if (batch.startsAt)
      return t("Desde el {date}", { date: format(batch.startsAt) });
    if (batch.endsAt)
      return t("Hasta el {date}", { date: format(batch.endsAt) });
    return t("Sin fecha límite");
  };

  const inputClass =
    "mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black";
  const percentValue = Number.parseInt(percent, 10);

  return (
    <section aria-label={t("Publicidad impresa")} className="mt-10">
      <h3 className="text-lg font-extrabold">{t("Publicidad impresa")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Códigos únicos de un solo uso para imprimir en volantes o tarjetas y repartir en persona. Nunca se anuncian en la app: el cliente lo escribe en su carrito y solo sirve una vez.")}
      </p>

      {batchesQuery.isPending ? (
        <SkeletonRows className="mt-3" count={3} />
      ) : batchesQuery.isError ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("No se pudieron cargar los lotes.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void batchesQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        <>
          {batches.length === 0 ? (
            <p className="mt-3 rounded-xl bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
              {t("Todavía no hay lotes de publicidad impresa. Crea el primero aquí arriba.")}
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {batches.map((batch) => (
                <li
                  key={batch.id}
                  className="rounded-2xl border border-[var(--border)] p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#a31621] px-2.5 py-0.5 text-xs font-extrabold text-white">
                          {batch.percent}% OFF
                        </span>
                        <span className="font-bold leading-snug">
                          {batch.name}
                        </span>
                        {batch.active ? (
                          <span className="rounded-full bg-[#e8f7ee] px-2 py-0.5 text-xs font-bold text-[#0d6e35]">
                            {t("Activa ahora")}
                          </span>
                        ) : (
                          <span className="rounded-full bg-[var(--space-surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--dim)]">
                            {t("Lote apagado")}
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-sm text-[var(--dim)]">
                        {t("{used} de {total} códigos usados", {
                          used: batch.usedCodes,
                          total: batch.totalCodes,
                        })}
                        {" · "}
                        {t("{orders} pedidos · {sales} en ventas", {
                          orders: batch.ordersCount,
                          sales: money(batch.salesCents),
                        })}
                      </p>
                      <p className="text-sm text-[var(--dim)]">
                        {vigenciaLabel(batch)}
                        {batch.minSubtotal > 0
                          ? t(" · en pedidos desde {min}", {
                              min: money(batch.minSubtotal),
                            })
                          : ""}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={downloadPdf.isPending}
                      onClick={() => downloadPdf.mutate(batch)}
                      className="min-h-11 rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
                    >
                      {downloadPdf.isPending
                        ? t("Generando…")
                        : t("Imprimir tarjetas")}
                    </button>
                    <button
                      type="button"
                      disabled={downloadCsv.isPending}
                      onClick={() => downloadCsv.mutate(batch)}
                      className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold disabled:opacity-50"
                    >
                      {downloadCsv.isPending
                        ? t("Descargando…")
                        : t("Descargar códigos")}
                    </button>
                    <button
                      type="button"
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate(batch)}
                      className="min-h-11 rounded-full px-4 font-semibold underline underline-offset-2 disabled:opacity-50"
                    >
                      {batch.active
                        ? t("Apagar el lote")
                        : t("Encender el lote")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="mt-6 rounded-2xl border border-[var(--border)] p-4">
        <h4 className="font-bold">{t("Crear un lote de códigos")}</h4>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="batch-name" className="text-sm font-semibold">
              {t("Nombre de la campaña")}
            </label>
            <input
              id="batch-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("Ej. Volantes de marzo")}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="batch-percent" className="text-sm font-semibold">
              {t("% de descuento")}
            </label>
            <input
              id="batch-percent"
              type="number"
              min={1}
              max={90}
              value={percent}
              onChange={(event) => setPercent(event.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="batch-quantity" className="text-sm font-semibold">
              {t("Cantidad de códigos")}
            </label>
            <select
              id="batch-quantity"
              value={quantityChoice}
              onChange={(event) => setQuantityChoice(event.target.value)}
              className={inputClass}
            >
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
              <option value="200">200</option>
              <option value="otro">{t("Otro")}</option>
            </select>
            {quantityChoice === "otro" ? (
              <input
                aria-label={t("Cantidad de códigos")}
                type="number"
                min={10}
                max={500}
                value={quantityOther}
                onChange={(event) => setQuantityOther(event.target.value)}
                className={inputClass}
              />
            ) : null}
          </div>
          <div>
            <label htmlFor="batch-prefix" className="text-sm font-semibold">
              {t("Prefijo de los códigos")}
            </label>
            <input
              id="batch-prefix"
              value={prefix}
              onChange={(event) =>
                setPrefix(event.target.value.toUpperCase())
              }
              placeholder={t("Ej. VOLANTE")}
              autoCapitalize="characters"
              autoComplete="off"
              className={inputClass + " uppercase"}
            />
            <p className="mt-1 text-xs text-[var(--dim)]">
              {t("Los códigos salen como PREFIJO-XXXXXX, con letras y números al azar.")}
            </p>
          </div>
          <div>
            <label htmlFor="batch-min" className="text-sm font-semibold">
              {t("Subtotal mínimo (opcional)")}
            </label>
            <input
              id="batch-min"
              value={minSubtotal}
              onChange={(event) => setMinSubtotal(event.target.value)}
              placeholder="30.00"
              inputMode="decimal"
              className={inputClass}
            />
          </div>
          <div>
            <span className="text-sm font-semibold">
              {t("Vigencia (opcional)")}
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <label className="text-xs font-semibold text-[var(--dim)]">
                {t("Desde")}
                <input
                  type="date"
                  value={startsAt}
                  onChange={(event) => setStartsAt(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="text-xs font-semibold text-[var(--dim)]">
                {t("Hasta")}
                <input
                  type="date"
                  value={endsAt}
                  onChange={(event) => setEndsAt(event.target.value)}
                  className={inputClass}
                />
              </label>
            </div>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="batch-card-text" className="text-sm font-semibold">
              {t("Texto de la tarjeta")}
            </label>
            <input
              id="batch-card-text"
              value={cardText}
              onChange={(event) => setCardText(event.target.value)}
              placeholder={t("{percent}% de descuento en tu pedido en línea", {
                percent:
                  Number.isFinite(percentValue) && percentValue > 0
                    ? percentValue
                    : 25,
              })}
              className={inputClass}
            />
          </div>
        </div>
        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
          >
            {terr(error)}
          </p>
        ) : null}
        <button
          type="button"
          disabled={create.isPending}
          onClick={submit}
          className="mt-4 min-h-12 rounded-lg bg-black px-6 font-semibold text-white disabled:opacity-50"
        >
          {create.isPending ? t("Creando…") : t("Crear el lote")}
        </button>
      </div>
    </section>
  );
}

// Secciones del portal estilo Uber Eats Manager: «Inicio» (el resumen
// con el estado de cada sucursal), «Restaurantes» (se despliega en el
// menú lateral con las tres sucursales; cada una abre su estado y sus
// horarios) y «Menú» (el menú compartido). «Pedidos» no es una sección
// propia: lleva al tablero de Cocina de la app.
// ---------- Portal: avisos SMS automáticos (Twilio) ----------
//
// Como Uber Eats: el cliente recibe un mensaje de texto SOLO, sin
// que nadie toque nada, en cada momento de su pedido (recibido, en
// preparación, listo, en camino, entregado), y el repartidor puede
// avisar «ya llegué a tu domicilio» con un botón en su pestaña. Los
// manda Twilio con la cuenta del dueño: aquí él guarda su Account
// SID, su Auth Token (el servidor nunca lo devuelve: el campo llega
// vacío y solo dice si ya hay uno guardado) y su número de Twilio, y
// enciende los avisos y cada momento por separado. Twilio cobra
// centavos por mensaje a la cuenta del dueño. Abajo va el registro
// de los últimos SMS intentados, para comprobar que salen.

type SmsSettingsData = ApiResponse<typeof api, "getSmsSettings">["settings"];
type SmsEventsData = SmsSettingsData["events"];

const SMS_EVENT_LABELS: Record<string, string> = {
  recibido: "Pedido recibido",
  preparacion: "En preparación",
  listo: "Listo",
  "en-camino": "En camino",
  llego: "Repartidor llegó al domicilio",
  entregado: "Entregado",
  prueba: "SMS de prueba",
};

const SMS_EVENT_SWITCHES: {
  key: keyof SmsEventsData;
  label: string;
  sub: string;
}[] = [
  {
    key: "received",
    label: "Pedido recibido",
    sub: "Cuando el pedido entra. Si paga con tarjeta, el aviso sale cuando el pago se confirma.",
  },
  {
    key: "preparing",
    label: "En preparación",
    sub: "Cuando la cocina acepta el pedido.",
  },
  {
    key: "ready",
    label: "Listo",
    sub: "Listo para recoger; en entrega, listo esperando al repartidor.",
  },
  {
    key: "onWay",
    label: "En camino",
    sub: "Cuando el repartidor recoge el pedido y sale hacia el domicilio.",
  },
  {
    key: "arrived",
    label: "Repartidor llegó",
    sub: "Cuando el repartidor toca «Ya llegué a tu domicilio» en su pestaña.",
  },
  {
    key: "delivered",
    label: "Entregado",
    sub: "Cuando el repartidor marca la entrega como entregada.",
  },
];


// ---------- WhatsApp oficial (Meta, coexistencia) ----------
//
// El botón que corre el registro incrustado oficial de Meta
// (Embedded Signup) en modo coexistencia: el número del dueño sigue
// en su app WhatsApp Business (clientes, catálogo y chats intactos)
// y la plataforma queda conectada al mismo número para los avisos
// futuros. El asistente de «agregar número» de la consola de Meta
// no sirve aquí (expulsa los números que ya están en la app): este
// es el camino oficial.
//
// El navegador le pasa a la acción del servidor el código que
// devuelve FB.login y, si llegaron, los identificadores que Meta
// anuncia en el evento de sesión (WA_EMBEDDED_SIGNUP). El código
// SOLO basta: en producción (2026-12-02) el flujo terminó sin
// anunciar identificadores utilizables y el panel se quedaba en
// «Conectando…» para siempre; cuando faltan, el servidor los
// descubre con el token. El servidor es quien intercambia el
// código por el token con el secreto de la app. El token nunca
// toca el navegador.

type FbSdk = {
  init: (opts: Record<string, unknown>) => void;
  login: (
    cb: (res: { authResponse?: { code?: string } | null }) => void,
    opts: Record<string, unknown>,
  ) => void;
};

declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

let fbSdkPromise: Promise<FbSdk> | null = null;

// Carga el SDK de Facebook una sola vez y lo inicia con la app de
// Meta del negocio. Si la red o Meta fallan, rechaza con un mensaje
// claro en vez de dejar el botón colgado.
function loadFbSdk(appId: string): Promise<FbSdk> {
  if (window.FB) return Promise.resolve(window.FB);
  if (fbSdkPromise) return fbSdkPromise;
  fbSdkPromise = new Promise<FbSdk>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      fbSdkPromise = null;
      reject(new Error("sdk-timeout"));
    }, 20000);
    window.fbAsyncInit = () => {
      try {
        window.FB!.init({
          appId,
          autoLogAppEvents: true,
          xfbml: true,
          version: "v21.0",
        });
        window.clearTimeout(timer);
        resolve(window.FB!);
      } catch {
        window.clearTimeout(timer);
        fbSdkPromise = null;
        reject(new Error("sdk-init"));
      }
    };
    const script = document.createElement("script");
    script.src = "https://connect.facebook.net/en_US/sdk.js";
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.onerror = () => {
      window.clearTimeout(timer);
      fbSdkPromise = null;
      reject(new Error("sdk-load"));
    };
    document.body.appendChild(script);
  });
  return fbSdkPromise;
}

function AdminWhatsappConnect({
  onNotice,
}: {
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang } = useLang();
  const queryClient = useQueryClient();
  const configQuery = useQuery({
    queryKey: ["whatsapp-connect-config"],
    queryFn: () => api.getWhatsappConnectConfig({ staffToken }),
    ...STAFF_CACHE,
  });
  const statusQuery = useQuery({
    queryKey: ["whatsapp-connection-status"],
    queryFn: () => api.getWhatsappConnectionStatus({ staffToken }),
    ...STAFF_CACHE,
  });
  const config = configQuery.data ?? null;
  const connection = statusQuery.data?.status ?? null;

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"ok" | "error" | "info">(
    "info",
  );
  const codeRef = useRef<string>("");
  const sessionRef = useRef<{ wabaId: string; phoneNumberId: string } | null>(
    null,
  );
  const finishingRef = useRef(false);

  const completeMutation = useMutation({
    mutationFn: (input: {
      code: string;
      wabaId?: string;
      phoneNumberId?: string;
    }) => api.completeWhatsappEmbeddedSignup({ staffToken, ...input }),
    onSuccess: (result) => {
      setBusy(false);
      finishingRef.current = false;
      void queryClient.invalidateQueries({
        queryKey: ["whatsapp-connection-status"],
      });
      if (result.status.status === "conectado") {
        setMessageKind("ok");
        setMessage(
          t(
            "¡Listo! Tu número de WhatsApp quedó conectado a la plataforma de Meta y tu app de WhatsApp sigue igual que siempre.",
          ),
        );
        onNotice(t("WhatsApp oficial conectado."));
      } else if (result.secretMissing) {
        setMessageKind("error");
        setMessage(
          t(
            "Meta confirmó tu número, pero falta un paso en el servidor: todavía no está guardado el secreto de la app de Meta, así que la conexión quedó pendiente. Avísale a Muse para terminarla.",
          ),
        );
      } else if (result.discoveryFailed) {
        setMessageKind("error");
        setMessage(
          t(
            "Meta confirmó tu registro, pero no pudimos encontrar tu número dentro de tu cuenta de Meta, así que la conexión quedó pendiente y no se guardó ninguna otra cuenta. Avísale a Muse.",
          ),
        );
      } else {
        setMessageKind("error");
        setMessage(
          t(
            "Meta confirmó tu número, pero el intercambio final falló. La conexión quedó pendiente: inténtalo de nuevo en un momento.",
          ),
        );
      }
    },
    onError: (error) => {
      setBusy(false);
      finishingRef.current = false;
      setMessageKind("error");
      setMessage(
        t("No se pudo terminar la conexión: ") +
          (error instanceof Error ? error.message : String(error)),
      );
    },
  });
  const completeRef = useRef(completeMutation.mutate);
  completeRef.current = completeMutation.mutate;

  // Con el código basta para cerrar el registro en el servidor,
  // una vez: si el evento de sesión ya anunció los identificadores
  // van incluidos; si no llegaron (o llegan tarde), el servidor
  // los descubre con el token. Esperar el evento dejaba el panel
  // colgado en «Conectando…» cuando Meta no lo anunciaba.
  const tryFinish = () => {
    const code = codeRef.current;
    if (!code || finishingRef.current) return;
    finishingRef.current = true;
    setMessageKind("info");
    setMessage(t("Meta confirmó tu número. Terminando la conexión…"));
    const session = sessionRef.current;
    completeRef.current({
      code,
      ...(session
        ? { wabaId: session.wabaId, phoneNumberId: session.phoneNumberId }
        : {}),
    });
  };
  const tryFinishRef = useRef(tryFinish);
  tryFinishRef.current = tryFinish;

  // El evento de sesión del registro incrustado llega por
  // postMessage desde facebook.com: trae la cuenta y el número
  // confirmados, o el aviso de cancelación o de error.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!event.origin.endsWith("facebook.com")) return;
      let data: unknown = event.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      const msg = data as {
        type?: string;
        event?: string;
        data?: {
          waba_id?: string;
          phone_number_id?: string;
          error_message?: string;
        };
      } | null;
      if (!msg || msg.type !== "WA_EMBEDDED_SIGNUP") return;
      if (
        msg.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" ||
        msg.event === "FINISH"
      ) {
        const wabaId = msg.data?.waba_id ?? "";
        const phoneNumberId = msg.data?.phone_number_id ?? "";
        if (wabaId && phoneNumberId) {
          sessionRef.current = { wabaId, phoneNumberId };
          tryFinishRef.current();
        }
      } else if (msg.event === "CANCEL") {
        setBusy(false);
        setMessageKind("info");
        setMessage(
          t(
            "Cancelaste el registro en Meta. Tu WhatsApp no cambió en nada; puedes intentarlo cuando quieras.",
          ),
        );
      } else if (msg.event === "ERROR") {
        setBusy(false);
        setMessageKind("error");
        setMessage(
          t("Meta devolvió un error en el registro: ") +
            (msg.data?.error_message ?? t("error desconocido.")),
        );
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [t]);

  const launch = async () => {
    if (!config || !config.configId || busy) return;
    setBusy(true);
    setMessageKind("info");
    setMessage(t("Abriendo el registro de Meta…"));
    codeRef.current = "";
    sessionRef.current = null;
    finishingRef.current = false;
    let fb: FbSdk;
    try {
      fb = await loadFbSdk(config.appId);
    } catch {
      setBusy(false);
      setMessageKind("error");
      setMessage(
        t(
          "No se pudo cargar el registro de Meta. Revisa tu conexión a internet e inténtalo de nuevo.",
        ),
      );
      return;
    }
    fb.login(
      (response) => {
        const code = response.authResponse?.code ?? "";
        if (code) {
          codeRef.current = code;
          tryFinishRef.current();
        } else {
          setBusy(false);
          setMessageKind("info");
          setMessage(
            t(
              "El registro de Meta se cerró sin terminar. Tu WhatsApp no cambió en nada.",
            ),
          );
        }
      },
      {
        config_id: config.configId,
        response_type: "code",
        override_default_response_type: true,
        extras: {
          setup: {},
          featureType: "whatsapp_business_app_onboarding",
          sessionInfoVersion: "3",
        },
      },
    );
  };

  const connectedAtText = connection?.connectedAt
    ? new Date(connection.connectedAt).toLocaleString(
        lang === "en" ? "en-CA" : lang === "fr" ? "fr-CA" : "es-MX",
      )
    : null;

  return (
    <section aria-label={t("WhatsApp oficial")} className="mt-5">
      <h3 className="text-lg font-bold">{t("WhatsApp oficial (Meta)")}</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {t(
          "Conecta tu número de siempre a la plataforma oficial de WhatsApp sin dejar tu app: tus clientes, tu catálogo y tus chats se quedan en tu app WhatsApp Business, y esta app podrá mandar los avisos de pedido también por WhatsApp. La conexión se hace una sola vez, con el registro oficial de Meta, y se confirma dentro de tu app de WhatsApp.",
        )}
      </p>

      {configQuery.isPending || statusQuery.isPending ? (
        <p className="mt-3 text-sm text-[var(--muted)]">
          {t("Cargando la conexión de WhatsApp…")}
        </p>
      ) : configQuery.isError || statusQuery.isError || !config || !connection ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-[#a31621]">
            {t("No se pudo cargar la conexión de WhatsApp.")}
          </p>
          <button
            type="button"
            className="mt-2 min-h-11 rounded-lg border border-[var(--border)] px-4 text-sm font-semibold"
            onClick={() => {
              void configQuery.refetch();
              void statusQuery.refetch();
            }}
          >
            {t("Reintentar")}
          </button>
        </div>
      ) : (
        <div className="mt-3">
          {connection.status === "conectado" ? (
            <p className="rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35]">
              {t("Conectado")}
              {connection.displayPhone
                ? ": " + connection.displayPhone
                : ""}
              {connectedAtText ? " · " + connectedAtText : ""}
            </p>
          ) : connection.status === "pendiente_token" ? (
            <p className="rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]">
              {t(
                "Conexión pendiente: Meta ya confirmó tu número, pero falta terminar el paso final en el servidor. Avísale a Muse.",
              )}
            </p>
          ) : (
            <p className="text-sm font-semibold">
              {t("Todavía no está conectado.")}
            </p>
          )}

          {config.configId === "" ? (
            <p className="mt-3 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]">
              {t(
                "Falta la configuración de Meta: todavía no está creada la configuración de registro de la app «Mariachi Delivery» en el panel de Meta, así que el botón de conexión no puede abrirse aún. Avísale a Muse para prepararla.",
              )}
            </p>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void launch()}
              className="mt-3 min-h-12 rounded-lg bg-[#a31621] px-5 text-[15px] font-bold text-white disabled:opacity-50"
            >
              {busy
                ? t("Conectando…")
                : connection.status === "conectado"
                  ? t("Volver a conectar mi número de WhatsApp")
                  : t("Conectar mi número de WhatsApp")}
            </button>
          )}

          {message ? (
            <p
              aria-live="polite"
              className={
                "mt-3 rounded-lg px-4 py-3 text-sm font-semibold " +
                (messageKind === "ok"
                  ? "bg-[#e8f7ee] text-[#0d6e35]"
                  : messageKind === "error"
                    ? "bg-[#fdecec] text-[#a31621]"
                    : "bg-[#eef3fb] text-[#274b8f]")
              }
            >
              {message}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

function AdminSms({ onNotice }: { onNotice: (message: string) => void }) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const smsQuery = useQuery({
    queryKey: ["sms-settings"],
    queryFn: () => api.getSmsSettings({ staffToken }),
    ...STAFF_CACHE,
  });
  const settings = smsQuery.data?.settings ?? null;
  // El historial sale de listSmsLog (sin el tope de 30 de
  // getSmsSettings, que hacía creer que se perdían SMS): se piden
  // 100 y «Ver más» trae los siguientes hasta el total real.
  const [logLimit, setLogLimit] = useState(100);
  const smsLogQuery = useQuery({
    queryKey: ["sms-log", logLimit],
    queryFn: () => api.listSmsLog({ staffToken, limit: logLimit, offset: 0 }),
    ...STAFF_CACHE,
  });
  const log = smsLogQuery.data?.entries ?? [];
  const logTotal = smsLogQuery.data?.total ?? log.length;

  const [enabled, setEnabled] = useState(false);
  const [accountSid, setAccountSid] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [clearAuthToken, setClearAuthToken] = useState(false);
  const [fromNumber, setFromNumber] = useState("");
  const [publicUrl, setPublicUrl] = useState("");
  const [events, setEvents] = useState<SmsEventsData>({
    received: true,
    preparing: true,
    ready: true,
    onWay: true,
    arrived: true,
    delivered: true,
  });
  const [error, setError] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testError, setTestError] = useState("");
  const [testResult, setTestResult] = useState<{
    sent: boolean;
    detail: string;
  } | null>(null);

  // El formulario se sincroniza con lo guardado cuando el servidor
  // trae otros valores (comparación por valores, como en la tarjeta
  // de sucursal: una recarga igual no borra lo que se está
  // escribiendo). El Auth Token nunca viene del servidor: el campo
  // siempre arranca vacío.
  const savedJsonRef = useRef("");
  useEffect(() => {
    if (!settings) return;
    const json = JSON.stringify(settings);
    if (json === savedJsonRef.current) return;
    savedJsonRef.current = json;
    setEnabled(settings.enabled);
    setAccountSid(settings.accountSid);
    setFromNumber(settings.fromNumber);
    setPublicUrl(settings.publicUrl);
    setEvents(settings.events);
    setAuthToken("");
    setClearAuthToken(false);
  }, [settings]);

  const dirty =
    settings != null &&
    (enabled !== settings.enabled ||
      accountSid.trim() !== settings.accountSid ||
      authToken.trim() !== "" ||
      clearAuthToken ||
      fromNumber.replace(/[^0-9]/g, "") !==
        settings.fromNumber.replace(/[^0-9]/g, "") ||
      publicUrl.trim() !== settings.publicUrl ||
      JSON.stringify(events) !== JSON.stringify(settings.events));

  const save = useMutation({
    mutationFn: () =>
      api.updateSmsSettings({
        staffToken,
        enabled,
        accountSid,
        authToken,
        clearAuthToken,
        fromNumber,
        publicUrl,
        events,
      }),
    onSuccess: (data) => {
      savedJsonRef.current = JSON.stringify(data.settings);
      setAccountSid(data.settings.accountSid);
      setFromNumber(data.settings.fromNumber);
      setPublicUrl(data.settings.publicUrl);
      setAuthToken("");
      setClearAuthToken(false);
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["sms-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["sms-log"] });
      onNotice(
        data.settings.enabled
          ? t("Avisos SMS encendidos: el cliente recibirá un mensaje de texto en cada momento encendido de su pedido.")
          : t("Conexión de Twilio guardada. Los avisos automáticos están apagados."),
      );
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("No se guardó la conexión. Inténtalo de nuevo."),
      ),
  });

  const test = useMutation({
    mutationFn: () => api.sendTestSms({ staffToken, phone: testPhone, lang }),
    onSuccess: (data) => {
      setTestResult(data);
      void queryClient.invalidateQueries({ queryKey: ["sms-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["sms-log"] });
    },
    onError: (err) =>
      setTestResult({
        sent: false,
        detail:
          err instanceof Error
            ? terr(err.message)
            : t("No se pudo mandar la prueba. Inténtalo de nuevo."),
      }),
  });

  const submit = () => {
    if (enabled) {
      if (!accountSid.trim()) {
        setError(
          t("Para encender los avisos escribe tu Account SID de Twilio (está en tu consola de Twilio)."),
        );
        return;
      }
      if (!fromNumber.trim()) {
        setError(
          t("Para encender los avisos escribe tu número de Twilio: el número que compraste para mandar los SMS."),
        );
        return;
      }
      if (clearAuthToken && !authToken.trim()) {
        setError(
          t("Marcaste quitar el Auth Token guardado: escribe el nuevo o desmarca la casilla para poder encender los avisos."),
        );
        return;
      }
      if (!settings?.authTokenSet && !authToken.trim()) {
        setError(
          t("Para encender los avisos escribe tu Auth Token de Twilio (está en tu consola, junto al Account SID)."),
        );
        return;
      }
    }
    setError("");
    save.mutate();
  };

  const submitTest = () => {
    if (!testPhone.trim()) {
      setTestError(t("Escribe el teléfono al que quieres mandar la prueba."));
      return;
    }
    setTestError("");
    setTestResult(null);
    test.mutate();
  };

  const inputClass =
    "mt-2 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 font-semibold outline-none focus:ring-2 focus:ring-black";

  return (
    <section aria-label={t("Avisos SMS automáticos")} className="mt-5">
      <h3 className="text-lg font-bold">{t("Avisos SMS automáticos (Twilio)")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Como en Uber Eats: el cliente recibe un mensaje de texto solo, sin que nadie toque nada, cuando su pedido se recibe, está en preparación, está listo, va en camino y se entrega — y el repartidor puede avisar «ya llegué a tu domicilio» con un botón. Los manda Twilio con tu cuenta: Twilio cobra centavos por cada mensaje que sale, y ese cobro es de tu cuenta de Twilio, no de esta app. Sin pedidos no salen mensajes y no hay cobro.")}
      </p>

      {smsQuery.isPending ? (
        <div aria-hidden="true" className="mt-4 space-y-3">
          <SkeletonBar className="h-24 w-full rounded-2xl" />
          <SkeletonBar className="h-40 w-full rounded-2xl" />
        </div>
      ) : smsQuery.isError || !settings ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("No se pudo cargar la conexión de SMS.")}{" "}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => void smsQuery.refetch()}
          >
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        <div>
          <p className="mt-3">
            <span
              className={
                "rounded-full px-3 py-1 text-xs font-bold " +
                (!settings.configured
                  ? "bg-[#fdecea] text-[#b02a12]"
                  : settings.enabled
                    ? "bg-[#e8f7ee] text-[#0d6e35]"
                    : "bg-[#fdf3e3] text-[#8a5a00]")
              }
            >
              {!settings.configured
                ? t("Sin conectar: ningún SMS sale")
                : settings.enabled
                  ? t("Avisos encendidos")
                  : t("Conectado · avisos apagados")}
            </span>
          </p>

          <div className="mt-4 rounded-xl border border-[var(--border)] p-4">
            <h4 className="font-bold">{t("Tu conexión de Twilio")}</h4>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-[var(--dim)]">
              <li>{t("Crea tu cuenta en twilio.com (o inicia sesión).")}</li>
              <li>
                {t("Compra un número de Twilio con SMS (Phone Numbers → Buy a number): ese número es el que manda los avisos.")}
              </li>
              <li>
                {t("En la consola de Twilio (Console Dashboard) copia tu Account SID y tu Auth Token.")}
              </li>
              <li>{t("Pégalos aquí con tu número de Twilio y guarda.")}</li>
            </ol>

            <div className="mt-4">
              <label htmlFor="sms-account-sid" className="text-base font-bold">
                Account SID
              </label>
              <input
                id="sms-account-sid"
                {...FIELDS.updateSmsSettings.accountSid}
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={accountSid}
                onChange={(event) => setAccountSid(event.target.value)}
                placeholder="AC…"
                className={inputClass}
              />
            </div>

            <div className="mt-4">
              <label htmlFor="sms-auth-token" className="text-base font-bold">
                Auth Token
              </label>
              <input
                id="sms-auth-token"
                {...FIELDS.updateSmsSettings.authToken}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={authToken}
                onChange={(event) => setAuthToken(event.target.value)}
                placeholder={
                  settings.authTokenSet
                    ? t("Guardado — déjalo vacío para no cambiarlo")
                    : t("Pega tu Auth Token de Twilio")
                }
                className={inputClass}
              />
              <p className="mt-1 text-xs text-[var(--dim)]">
                {t("Es la llave secreta de tu cuenta de Twilio: se guarda solo en el servidor y nunca se muestra. No la mandes por chat ni por correo.")}
              </p>
              {settings.authTokenSet ? (
                <label className="mt-2 flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={clearAuthToken}
                    onChange={(event) =>
                      setClearAuthToken(event.target.checked)
                    }
                    aria-label={t("Quitar el Auth Token guardado")}
                    className="h-5 w-5 shrink-0 accent-black"
                  />
                  {t("Quitar el Auth Token guardado")}
                </label>
              ) : null}
            </div>

            <div className="mt-4">
              <label htmlFor="sms-from-number" className="text-base font-bold">
                {t("Tu número de Twilio")}
              </label>
              <input
                id="sms-from-number"
                {...FIELDS.updateSmsSettings.fromNumber}
                type="tel"
                autoComplete="off"
                inputMode="tel"
                value={fromNumber}
                onChange={(event) => setFromNumber(event.target.value)}
                placeholder="Ej. +1 514 555 1234"
                className={inputClass}
              />
              <p className="mt-1 text-xs text-[var(--dim)]">
                {t("El número que compraste en Twilio, con código de país. Es el número que el cliente verá como remitente.")}
              </p>
            </div>

            <div className="mt-4">
              <label htmlFor="sms-public-url" className="text-base font-bold">
                {t("Dirección pública de la app")}
              </label>
              <input
                id="sms-public-url"
                {...FIELDS.updateSmsSettings.publicUrl}
                type="url"
                autoComplete="off"
                spellCheck={false}
                inputMode="url"
                value={publicUrl}
                onChange={(event) => setPublicUrl(event.target.value)}
                placeholder="https://tudominio.com"
                className={inputClass}
              />
              <p className="mt-1 text-xs text-[var(--dim)]">
                {t("La dirección de tu página cuando esté publicada. Twilio la necesita para descargar la imagen de los envíos masivos con foto (MMS): sin ella, un envío con imagen no puede salir. Los avisos de pedidos no la usan.")}
              </p>
            </div>

            <div className="mt-4">
              <AdminSwitchRow
                label={t("Avisos SMS automáticos")}
                sub={t("Encendido: cada momento encendido de un pedido manda un SMS al cliente, solo.")}
                checked={enabled}
                onToggle={() => setEnabled((value) => !value)}
              />
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-[var(--border)] p-4">
            <h4 className="font-bold">{t("Qué momentos avisan")}</h4>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {t("Cada momento encendido es un mensaje por pedido: apaga los que no quieras pagar.")}
            </p>
            <div className="mt-3 space-y-2">
              {SMS_EVENT_SWITCHES.map((row) => (
                <AdminSwitchRow
                  key={row.key}
                  label={t(row.label)}
                  sub={t(row.sub)}
                  checked={events[row.key]}
                  onToggle={() =>
                    setEvents((current) => ({
                      ...current,
                      [row.key]: !current[row.key],
                    }))
                  }
                />
              ))}
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
            >
              {error}
            </p>
          ) : null}

          <button
            type="button"
            disabled={!dirty || save.isPending}
            onClick={submit}
            className="mt-4 min-h-12 w-full rounded-xl bg-black px-4 font-bold text-white disabled:opacity-40"
          >
            {save.isPending ? t("Guardando…") : t("Guardar la conexión de SMS")}
          </button>

          <div className="mt-4 rounded-xl border border-[var(--border)] p-4">
            <h4 className="font-bold">{t("SMS de prueba")}</h4>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {t("Manda una prueba con la conexión guardada a tu propio teléfono, para comprobar que todo funciona antes de que salga un aviso de verdad. Funciona aunque los avisos automáticos estén apagados.")}
            </p>
            <label htmlFor="sms-test-phone" className="mt-3 block text-base font-bold">
              {t("Teléfono para la prueba")}
            </label>
            <input
              id="sms-test-phone"
              {...FIELDS.sendTestSms.phone}
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              value={testPhone}
              onChange={(event) => setTestPhone(event.target.value)}
              placeholder="Ej. 514 555 1234"
              aria-describedby={testError ? "sms-test-phone-error" : undefined}
              className={inputClass}
            />
            {testError ? (
              <p
                id="sms-test-phone-error"
                role="alert"
                className="mt-1 text-sm font-semibold text-[#b02a12]"
              >
                {testError}
              </p>
            ) : null}
            <button
              type="button"
              disabled={!settings.configured || test.isPending}
              onClick={submitTest}
              className="mt-3 min-h-12 w-full rounded-xl bg-[var(--accent)] px-4 font-bold text-white disabled:opacity-40"
            >
              {test.isPending ? t("Enviando…") : t("Enviar SMS de prueba")}
            </button>
            {!settings.configured ? (
              <p className="mt-2 text-xs font-medium text-[var(--dim)]">
                {t("Primero guarda la conexión completa (Account SID, Auth Token y número de Twilio).")}
              </p>
            ) : null}
            {testResult ? (
              <p
                role="status"
                className={
                  "mt-3 rounded-lg px-4 py-3 text-sm font-semibold " +
                  (testResult.sent
                    ? "bg-[#e8f7ee] text-[#0d6e35]"
                    : "bg-[#fdecea] text-[#b02a12]")
                }
              >
                {testResult.detail}
              </p>
            ) : null}
          </div>

          <div className="mt-4">
            <h4 className="font-bold">{t("Últimos SMS")}</h4>
            {logTotal > 0 ? (
              <p className="mt-1 text-xs text-[var(--dim)]">
                {t("Mostrando {a} de {b} SMS del historial.", {
                  a: log.length,
                  b: logTotal,
                })}
              </p>
            ) : null}
            {log.length === 0 ? (
              <p className="mt-2 rounded-xl bg-[var(--space-surface-alt)] px-4 py-4 text-sm font-medium">
                {t("Todavía no se ha intentado mandar ningún SMS. Cuando entre un pedido con los avisos encendidos, o mandes una prueba, cada intento aparecerá aquí con su resultado.")}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {log.map((entry) => (
                  <li key={entry.id} className="py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 font-bold leading-snug">
                        {t(SMS_EVENT_LABELS[entry.event] ?? entry.event)}
                        {entry.orderId != null
                          ? t(" · Pedido {code}", {
                            code: entry.orderCode ?? "#" + entry.orderId,
                          })
                          : ""}
                      </p>
                      <span
                        className={
                          "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold " +
                          (entry.status === "enviado"
                            ? "bg-[#e8f7ee] text-[#0d6e35]"
                            : entry.status === "error"
                              ? "bg-[#fdecea] text-[#b02a12]"
                              : "bg-[#fdf3e3] text-[#8a5a00]")
                        }
                      >
                        {entry.status === "enviado"
                          ? t("Enviado")
                          : entry.status === "error"
                            ? t("Error")
                            : t("No salió")}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm text-[var(--dim)]">
                      {entry.toPhone} ·{" "}
                      {new Date(entry.createdAt).toLocaleString(localeFor(lang), {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                    <p className="mt-1 text-sm">{entry.body}</p>
                    {entry.detail && entry.status !== "enviado" ? (
                      <p className="mt-0.5 text-xs font-medium text-[var(--dim)]">
                        {entry.detail}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {log.length < logTotal ? (
              <button
                type="button"
                onClick={() => setLogLimit((current) => current + 100)}
                className="mt-3 min-h-11 w-full rounded-full bg-[var(--space-surface-alt)] text-sm font-semibold"
              >
                {t("Ver más SMS")}
              </button>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}


type PortalSection =
  | "inicio"
  | "sucursal"
  | "menu"
  | "repartidores"
  | "reportes"
  | "opiniones"
  | "quejas"
  | "promociones"
  | "regalos"
  | "invitaciones"
  | "marketing"
  | "sms"
  | "clientes"
  | "accesos";

// Icono de línea del menú lateral del portal, como los del panel de
// Uber Eats Manager: trazo gris que se oscurece en la sección activa.
function PortalNavIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-6 w-6 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

const PORTAL_ICON_HOME = (
  <>
    <path d="M3 10.5L12 3l9 7.5" />
    <path d="M5.5 9.5V21h13V9.5" />
    <path d="M9.5 21v-6h5v6" />
  </>
);

const PORTAL_ICON_STORE = (
  <>
    <path d="M4 7l1.2-3.5h13.6L20 7a2.8 2.8 0 0 1-5.3 1.2A2.9 2.9 0 0 1 12 9.5a2.9 2.9 0 0 1-2.7-1.3A2.8 2.8 0 0 1 4 7z" />
    <path d="M5.5 10.5V20h13v-9.5" />
    <path d="M9.5 20v-5h5v5" />
  </>
);

const PORTAL_ICON_RECEIPT = (
  <>
    <path d="M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21z" />
    <path d="M9 8h6M9 12h6" />
  </>
);

const PORTAL_ICON_UTENSILS = (
  <>
    <path d="M6.5 3v5.5" />
    <path d="M4 3v3.2a2.5 2.5 0 0 0 5 0V3" />
    <path d="M6.5 8.5V21" />
    <path d="M17.5 3c-1.7.9-2.7 3-2.7 5.5 0 2 .9 3.5 2.7 3.5v9" />
  </>
);

const PORTAL_ICON_BIKE = (
  <>
    <circle cx="5.5" cy="17" r="3.5" />
    <circle cx="18.5" cy="17" r="3.5" />
    <path d="M5.5 17L9 9h6l3.5 8" />
    <path d="M9 9L7.5 5.5H5" />
    <path d="M12.5 5.5h3L18.5 17" />
    <path d="M9 9h6.5" />
  </>
);

const PORTAL_ICON_CHART = (
  <>
    <path d="M4 4v16h16" />
    <path d="M8.5 20v-5" />
    <path d="M12.5 20V9" />
    <path d="M16.5 20v-3.5" />
  </>
);

const PORTAL_ICON_STAR = (
  <path d="M12 3.6l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.6l-5.2 2.9L8 13.7 3.6 9.7l5.9-.7z" />
);

const PORTAL_ICON_ALERT = (
  <>
    <path d="M12 3.5L22 20H2z" />
    <path d="M12 10v4.5" />
    <path d="M12 17.4h.01" strokeWidth="2.6" />
  </>
);

const PORTAL_ICON_TAG = (
  <>
    <path d="M3.5 12.5v-9h9L21 12a2 2 0 0 1 0 2.8l-6.2 6.2a2 2 0 0 1-2.8 0l-8.5-8.5z" />
    <circle cx="8" cy="8" r="1.6" />
  </>
);

const PORTAL_ICON_GIFT = (
  <>
    <path d="M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9Z" />
    <path d="M3 7h18v4H3z" />
    <path d="M12 7v14" />
    <path d="M12 7c-1.5 0-4-.6-4-2.2C8 3.4 9 3 9.8 3c1.4 0 2.2 2 2.2 4Zm0 0c1.5 0 4-.6 4-2.2 0-1.4-1-1.8-1.8-1.8C12.8 3 12 5 12 7Z" />
  </>
);

const PORTAL_ICON_MEGAPHONE = (
  <>
    <path d="M3 11v3l3 .5V10.5L3 11z" />
    <path d="M6 10.5L18 5v14l-12-4.5" />
    <path d="M18 8.5a4 4 0 0 1 0 7" />
    <path d="M8.5 15.5V19a1.8 1.8 0 0 0 3.6 0v-2.6" />
  </>
);

// La pantalla «Ahora sirviendo»: un televisor con su base.
const PORTAL_ICON_TV = (
  <>
    <rect x="3" y="5" width="18" height="12" rx="2" />
    <path d="M9 21h6M12 17v4" />
  </>
);

// Abre la pantalla «Ahora sirviendo» en una pestaña nueva: el
// personal la deja puesta en el televisor del restaurante (o la
// revisa desde su teléfono) sin salir de su área.
function openServingBoard(): void {
  try {
    window.open("/?vista=pantalla", "_blank", "noopener");
  } catch {
    // Sin ventana nueva disponible: no pasa nada.
  }
}

const PORTAL_ICON_SMS = (
  <>
    <path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z" />
    <path d="M7.5 11h.01M11 11h.01M14.5 11h.01" strokeWidth="2.6" />
  </>
);

const PORTAL_ICON_USERS = (
  <>
    <circle cx="9" cy="8.5" r="3.2" />
    <path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
    <path d="M15.5 5.9a3.2 3.2 0 0 1 0 5.7M17.8 15.4c1.6.7 2.6 2 3 4.1" />
  </>
);

const PORTAL_ICON_KEY = (
  <>
    <circle cx="8" cy="14.5" r="4.5" />
    <path d="M11.2 11.3 20 2.5M17 5.5l3 3M14.2 8.3l2.3 2.3" />
  </>
);

const PORTAL_ICON_CHEVRON_RIGHT = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="h-5 w-5 shrink-0 text-[var(--dim)]"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M9 5l7 7-7 7" />
  </svg>
);

// Nombre corto de una sucursal para textos compactos del portal:
// «8390 boulevard St Michel» → «St Michel».
function branchShortName(branch: string): string {
  return branch.replace(/^\d+\s+(boulevard|rue|avenue|chemin)\s+/i, "");
}

// Interruptor del portal: fila con etiqueta, explicación y el control
// a la derecha. Lo usan el «Disponible para pedir» general y los
// interruptores de disponibilidad por sucursal.
function AdminSwitchRow({
  label,
  sub,
  checked,
  onToggle,
  disabled = false,
}: {
  label: string;
  sub: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-3 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2.5 text-left disabled:opacity-50"
    >
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-[var(--dim)]">{sub}</span>
      </span>
      <span
        aria-hidden="true"
        className={
          "relative h-7 w-12 shrink-0 rounded-full transition-colors " +
          (checked ? "bg-[var(--accent)]" : "bg-[#c9c9c9]")
        }
      >
        <span
          className={
            "absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all " +
            (checked ? "left-[1.375rem]" : "left-0.5")
          }
        />
      </span>
    </button>
  );
}

// Punto de color con el estado de una sucursal en el menú lateral:
// verde abierta, ámbar fuera de horario, rojo pausada o desactivada.
function branchDotClass(state: string): string {
  return state === "abierta"
    ? "bg-[#06c167]"
    : state === "fuera-de-horario"
      ? "bg-[#e8a33d]"
      : "bg-[#e03131]";
}

// Portal con la navegación del Uber Eats Manager de la captura del
// dueño: menú lateral con iconos y secciones (en el teléfono es un
// cajón que se abre con el botón ☰ y se cierra con la ✕; en pantallas
// anchas queda fijo a la izquierda), la sección activa resaltada en
// gris y «Restaurantes» desplegable con las tres sucursales. El
// contenido cambia a la derecha sin mezclar todo en una sola página.
// Crédito Mariachi de UN cliente en el Portal: su saldo, su
// historial de movimientos y el ajuste manual (monto + motivo
// obligatorio; queda asentado con el usuario que lo hizo).
// Historial de Crédito Mariachi del Portal agrupado por mes
// (mismo criterio que la vista del cliente): el mes más
// reciente nace abierto y los demás plegados; cada encabezado
// muestra el mes, cuántos movimientos, el neto del mes y el
// saldo al cierre de ese mes.
type CreditMovementView =
  ApiResponse<typeof api, "getCustomerCredit">["movements"][number];

function PortalCreditMovements({
  movements,
  balance,
  typeLabel,
}: {
  movements: CreditMovementView[];
  balance: number;
  typeLabel: (type: string) => string;
}) {
  const { t, lang } = useLang();
  const groups = useMemo(() => {
    const keyFormat = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "2-digit",
    });
    const labelFormat = new Intl.DateTimeFormat(localeFor(lang), {
      timeZone: "America/Toronto",
      month: "long",
      year: "numeric",
    });
    const byMonth = new Map<
      string,
      { label: string; items: CreditMovementView[] }
    >();
    for (const movement of movements) {
      const date = new Date(movement.createdAt);
      const key = keyFormat.format(date);
      const group = byMonth.get(key) ?? {
        label: labelFormat.format(date),
        items: [],
      };
      group.items.push(movement);
      byMonth.set(key, group);
    }
    let running = balance;
    return [...byMonth.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([key, group]) => {
        const net = group.items.reduce((sum, item) => sum + item.amount, 0);
        const closing = running;
        running -= net;
        return {
          key,
          label:
            group.label.charAt(0).toUpperCase() + group.label.slice(1),
          items: group.items,
          net,
          closing,
        };
      });
  }, [movements, balance, lang]);
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(
    () => new Set(groups.length > 0 && groups[0] ? [groups[0].key] : []),
  );
  const toggleKey = (key: string) => {
    setOpenKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  return (
    <div className="mt-2 space-y-2">
      {groups.map((group) => {
        const open = openKeys.has(group.key);
        return (
          <section
            key={group.key}
            data-testid={"portal-credit-month-" + group.key}
            className="overflow-hidden rounded-xl border border-[var(--border)]"
          >
            <button
              type="button"
              aria-expanded={open}
              onClick={() => toggleKey(group.key)}
              className="flex w-full items-center gap-3 bg-[var(--space-surface-alt)] px-3 py-2 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-extrabold">
                  {group.label}
                </span>
                <span className="block text-xs font-semibold text-[var(--dim)]">
                  {group.items.length === 1
                    ? t("1 movimiento")
                    : t("{n} movimientos", { n: group.items.length })}
                  {t(" · Saldo al cierre {amount}", {
                    amount: money(group.closing),
                  })}
                </span>
              </span>
              <span className="shrink-0 text-sm font-extrabold tabular-nums">
                {group.net >= 0 ? "+" : "−"}
                {money(Math.abs(group.net))}
              </span>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={
                  "h-4 w-4 shrink-0 transition-transform " +
                  (open ? "rotate-180" : "")
                }
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {open ? (
              <ul className="divide-y divide-[var(--border)] px-3">
                {group.items.map((movement) => (
                  <li key={movement.id} className="flex gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">
                        {typeLabel(movement.type)}
                        {movement.orderId != null
                          ? t(" · Pedido {code}", {
                              code:
                                movement.orderCode ??
                                "#" + movement.orderId,
                            })
                          : ""}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        {new Date(movement.createdAt).toLocaleString(
                          localeFor(lang),
                          {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          },
                        )}
                        {movement.actor
                          ? t(" · por {actor}", { actor: movement.actor })
                          : ""}
                      </p>
                      {movement.reason ? (
                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                          {movement.reason}
                        </p>
                      ) : null}
                    </div>
                    <p className="shrink-0 text-sm font-bold tabular-nums">
                      {movement.amount >= 0 ? "+" : "−"}
                      {money(Math.abs(movement.amount))}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function CustomerCreditPanel({
  customerId,
  staffToken,
  onNotice,
}: {
  customerId: number;
  staffToken: string | undefined;
  onNotice: (message: string) => void;
}) {
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [direction, setDirection] = useState<"sumar" | "restar">("sumar");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const creditQuery = useQuery({
    queryKey: ["customer-credit", staffToken ?? "", customerId],
    queryFn: () => api.getCustomerCredit({ staffToken, customerId }),
  });
  const credit = creditQuery.data ?? null;
  const typeLabel = (type: string): string =>
    type === "earn"
      ? t("Crédito ganado")
      : type === "spend"
        ? t("Crédito usado")
        : type === "spend_return"
          ? t("Crédito devuelto")
          : type === "earn_clawback"
            ? t("Crédito retirado por reembolso")
            : type === "gift"
              ? t("Tarjeta de regalo canjeada")
              : type === "invitacion"
                ? t("Crédito por invitar a un amigo")
                : t("Ajuste manual");
  const adjust = useMutation({
    mutationFn: () => {
      const cents = Math.round(
        (Number.parseFloat(amount.replace(",", ".")) || 0) * 100,
      );
      return api.adjustCustomerCredit({
        staffToken,
        customerId,
        amount: direction === "restar" ? -cents : cents,
        reason: reason.trim(),
      });
    },
    onSuccess: () => {
      setAmount("");
      setReason("");
      setError("");
      onNotice(t("Ajuste de crédito aplicado."));
      void queryClient.invalidateQueries({
        queryKey: ["customer-credit"],
      });
      void queryClient.invalidateQueries({ queryKey: ["customers-db"] });
    },
    onError: (err) => {
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("No se pudo aplicar el ajuste. Inténtalo de nuevo."),
      );
    },
  });
  const amountCents = Math.round(
    (Number.parseFloat(amount.replace(",", ".")) || 0) * 100,
  );
  const inputClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";
  return (
    <div className="mt-3 rounded-xl border border-[var(--border)] px-4 py-3">
      {creditQuery.isPending ? (
        <SkeletonRows count={2} />
      ) : creditQuery.isError || !credit ? (
        <p role="alert" className="text-sm font-semibold text-[#b02a12]">
          {creditQuery.error instanceof Error
            ? terr(creditQuery.error.message)
            : t("No se pudo cargar el crédito de este cliente.")}
        </p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-bold">{t("Crédito Mariachi")}</span>
            {" · "}
            {t("Saldo {amount}", { amount: money(credit.balance) })}
            {" · "}
            {t("Disponible {amount}", {
              amount: money(Math.max(0, credit.available)),
            })}
          </p>
          {credit.balance < 0 ? (
            <p className="mt-1 text-sm font-semibold text-[#8a5a00]">
              {t(
                "Saldo negativo: ajuste pendiente de un reembolso; sus próximas recompensas lo cubren.",
              )}
            </p>
          ) : null}
          {credit.movements.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">
              {t("Sin movimientos de crédito todavía.")}
            </p>
          ) : (
            <PortalCreditMovements
              movements={credit.movements}
              balance={credit.balance}
              typeLabel={typeLabel}
            />
          )}
          <div className="mt-3 border-t border-[var(--border)] pt-3">
            <p className="text-sm font-bold">{t("Ajuste manual")}</p>
            {error ? (
              <p
                role="alert"
                className="mt-2 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]"
              >
                {error}
              </p>
            ) : null}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor={"credit-adj-dir-" + customerId}
                  className="text-sm font-semibold"
                >
                  {t("Movimiento")}
                </label>
                <select
                  id={"credit-adj-dir-" + customerId}
                  value={direction}
                  onChange={(event) =>
                    setDirection(event.target.value as "sumar" | "restar")
                  }
                  className={inputClass}
                >
                  <option value="sumar">{t("Sumar crédito")}</option>
                  <option value="restar">{t("Restar crédito")}</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={"credit-adj-amount-" + customerId}
                  className="text-sm font-semibold"
                >
                  {t("Monto ($)")}
                </label>
                <input
                  id={"credit-adj-amount-" + customerId}
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  inputMode="decimal"
                  placeholder="0.00"
                  className={inputClass}
                />
              </div>
            </div>
            <div className="mt-2">
              <label
                htmlFor={"credit-adj-reason-" + customerId}
                className="text-sm font-semibold"
              >
                {t("Motivo (obligatorio)")}
              </label>
              <input
                id={"credit-adj-reason-" + customerId}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t("Ej. Compensación por un error en su pedido")}
                className={inputClass}
              />
            </div>
            <button
              type="button"
              disabled={
                adjust.isPending || amountCents <= 0 || !reason.trim()
              }
              onClick={() => {
                setError("");
                adjust.mutate();
              }}
              className="mt-3 min-h-12 w-full rounded-full bg-[#a31621] px-4 font-semibold text-white disabled:opacity-50"
            >
              {adjust.isPending ? t("Aplicando…") : t("Aplicar ajuste")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// Portal → Base de datos de clientes: los clientes que se
// registraron con su cuenta se guardan solos aquí (nombre, correo,
// teléfono, verificación, consentimiento y su historial de
// pedidos). Desde aquí el dueño manda promociones y recordatorios
// por SMS a la audiencia (verificados que aceptaron promociones).
function AdminCustomers({
  onNotice,
}: {
  onNotice: (message: string) => void;
}) {
  const { t, terr, lang } = useLang();
  const queryClient = useQueryClient();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const [search, setSearch] = useState("");
  // Cliente con el panel de Crédito Mariachi abierto (saldo,
  // historial y ajuste manual).
  const [creditOpenId, setCreditOpenId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const imageRef = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  // Campañas SMS inteligentes: segmento elegido, cupón de la
  // campaña (para medir pedidos) y plantilla aplicada al mensaje.
  const [segment, setSegment] = useState<
    "todos" | "dormidos" | "frecuentes" | "nuevos"
  >("todos");
  const [couponCode, setCouponCode] = useState("");
  const [templateId, setTemplateId] = useState("");
  // Vista previa de la imagen promocional elegida (URL local del
  // archivo; se libera al cambiarla o quitarla).
  useEffect(() => {
    if (!imageFile) {
      setImagePreview("");
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);
  const dbQuery = useQuery({
    queryKey: ["customers-db", staffToken ?? ""],
    queryFn: () => api.listRegisteredCustomers({ staffToken }),
    ...STAFF_CACHE,
  });
  // Tamaño del segmento elegido, para mostrarlo antes de enviar.
  const previewQuery = useQuery({
    queryKey: ["broadcast-preview", staffToken ?? "", segment],
    queryFn: () => api.getBroadcastAudiencePreview({ staffToken, segment }),
  });
  const segmentCount = previewQuery.data?.count;
  const segmentOptions: { id: typeof segment; label: string }[] = [
    { id: "todos", label: t("Todos los de la audiencia") },
    {
      id: "dormidos",
      label: t("Dormidos: último pedido hace 21 días o más"),
    },
    { id: "frecuentes", label: t("Frecuentes: 3 pedidos o más") },
    {
      id: "nuevos",
      label: t("Nuevos: cuenta de 3 días o más, sin pedidos"),
    },
  ];
  const segmentLabel = (value: string) =>
    segmentOptions.find((option) => option.id === value)?.label ?? value;
  // Plantillas listas: llenan el mensaje (editable después). La
  // frase del cupón solo entra si el campo de cupón tiene código;
  // sin código, la plantilla sale sin esa frase.
  const APP_LINK = "https://el-mariachi-pedidos.onrender.com";
  const couponSentence = couponCode.trim()
    ? " " +
      t("Usa el cupón {CUPON} en tu próximo pedido.", {
        CUPON: couponCode.trim(),
      })
    : "";
  const templates: { id: string; label: string; text: string }[] = [
    {
      id: "regreso",
      label: t("Regreso: para clientes dormidos"),
      text:
        t("¡Te extrañamos! Tus tacos favoritos te esperan en El Mariachi.") +
        couponSentence +
        " " +
        t("Pide aquí: {link}", { link: APP_LINK }),
    },
    {
      id: "gracias",
      label: t("Gracias: para clientes frecuentes"),
      text:
        t(
          "¡Gracias por ser de nuestros clientes más fieles! Este detalle es para ti.",
        ) + couponSentence,
    },
    {
      id: "bienvenida",
      label: t("Bienvenida: para clientes nuevos"),
      text:
        t(
          "¡Bienvenido a El Mariachi! Gracias por crear tu cuenta: tu primer pedido te espera.",
        ) +
        couponSentence +
        " " +
        t("Pide aquí: {link}", { link: APP_LINK }),
    },
    {
      id: "combo",
      label: t("Fin de semana: Gran Combo para todos"),
      text: t(
        "¡Este fin de semana se antoja el Gran Combo El Mariachi! 6 tacos, 6 quesabirrias, huarache gigante, pozole y horchata para compartir por $99. Pide aquí: {link}",
        { link: APP_LINK },
      ),
    },
  ];
  const applyTemplate = (id: string) => {
    setTemplateId(id);
    const picked = templates.find((tpl) => tpl.id === id);
    if (picked) {
      setMessage(picked.text);
      setConfirming(false);
    }
  };
  const data = dbQuery.data ?? null;
  const needle = search.trim().toLowerCase();
  const visible = (data?.customers ?? []).filter(
    (customer) =>
      !needle ||
      customer.name.toLowerCase().includes(needle) ||
      (customer.email ?? "").toLowerCase().includes(needle) ||
      customer.phone.includes(needle),
  );
  const send = useMutation({
    mutationFn: async () => {
      const image = imageFile ? await fileToBase64(imageFile) : null;
      return api.sendBroadcastSms({
        staffToken,
        message,
        lang,
        segment,
        ...(couponCode.trim()
          ? { couponCode: couponCode.trim() }
          : {}),
        ...(image
          ? { image: { dataBase64: image.dataBase64, mimeType: image.mimeType } }
          : {}),
      });
    },
    onSuccess: (result) => {
      setMessage("");
      setImageFile(null);
      setConfirming(false);
      setError("");
      onNotice(
        t(
          "Envío hecho: {sent} enviados, {failed} con error, de {audience} en la audiencia.",
          {
            sent: result.sent,
            failed: result.failed,
            audience: result.audience,
          },
        ),
      );
      void queryClient.invalidateQueries({ queryKey: ["customers-db"] });
    },
    onError: (err) => {
      setConfirming(false);
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("No se pudo hacer el envío. Inténtalo de nuevo."),
      );
    },
  });
  const inputClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";
  return (
    <div>
      <p className="text-sm text-[var(--dim)]">
        {t("Aquí están TODOS los clientes que se registran con su cuenta, acepten o no las promociones: nombre, correo y teléfono. Desde aquí encuentras a cualquiera para ayudarlo — por ejemplo, darle Crédito Mariachi si algo salió mal con su pedido. Las promociones por SMS solo le llegan a la audiencia: los verificados que sí aceptaron recibirlas. Sin contraseñas (van cifradas) y sin datos de tarjetas (viven en Stripe).")}
      </p>
      {dbQuery.isPending ? (
        <SkeletonRows className="mt-4" count={4} />
      ) : dbQuery.isError || !data ? (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {dbQuery.error instanceof Error
            ? terr(dbQuery.error.message)
            : t("No se pudo cargar la base de datos. Inténtalo de nuevo.")}
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="rounded-2xl bg-[var(--space-surface-alt)] px-3 py-3 text-center">
              <p className="text-2xl font-bold tabular-nums">{data.totals.registered}</p>
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Registrados")}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--space-surface-alt)] px-3 py-3 text-center">
              <p className="text-2xl font-bold tabular-nums">{data.totals.verified}</p>
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Verificados")}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--space-surface-alt)] px-3 py-3 text-center">
              <p className="text-2xl font-bold tabular-nums">{data.totals.audience}</p>
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Audiencia de envíos")}
              </p>
            </div>
          </div>

          <div className="mt-4">
            <label htmlFor="customers-search" className="text-sm font-semibold">
              {t("Buscar")}
            </label>
            <input
              id="customers-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Buscar por nombre, correo o teléfono")}
              className={inputClass}
            />
          </div>

          {data.customers.length === 0 ? (
            <p className="mt-4 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
              {t("Todavía no hay clientes registrados. Cuando un cliente cree su cuenta desde su Perfil, aparece aquí solo.")}
            </p>
          ) : visible.length === 0 ? (
            <p className="mt-4 text-sm text-[var(--dim)]">
              {t("Ningún cliente coincide con tu búsqueda.")}
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-[var(--border)]">
              {visible.map((customer) => (
                <li key={customer.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold">{customer.name}</p>
                    {customer.verified ? (
                      <span className="rounded-full bg-[#e6f7ee] px-2 py-0.5 text-xs font-bold text-[#0a6b38]">
                        {t("Cuenta verificada")}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[#fdf3e3] px-2 py-0.5 text-xs font-bold text-[#8a5a00]">
                        {t("Sin verificar")}
                      </span>
                    )}
                    <span className="rounded-full bg-[var(--space-surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--dim)]">
                      {customer.marketingConsent
                        ? t("Acepta promociones")
                        : t("No acepta promociones")}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">
                    {customer.email ?? ""} · {customer.phone}
                  </p>
                  <p className="text-sm text-[var(--dim)]">
                    {customer.orders > 0
                      ? t("{count} pedidos · {spent}", {
                          count: customer.orders,
                          spent: money(customer.spent),
                        })
                      : t("Sin pedidos todavía")}
                    {" · "}
                    {new Date(customer.registeredAt).toLocaleDateString(
                      localeFor(lang),
                      { day: "numeric", month: "short", year: "numeric" },
                    )}
                  </p>
                  <p className="mt-1 text-sm">
                    <span className="font-semibold">
                      {t("Crédito Mariachi: {amount}", {
                        amount: money(customer.creditBalance),
                      })}
                    </span>
                    {customer.creditBalance < 0 ? (
                      <span className="font-semibold text-[#8a5a00]">
                        {" "}
                        {t("(ajuste pendiente)")}
                      </span>
                    ) : null}{" "}
                    <button
                      type="button"
                      onClick={() =>
                        setCreditOpenId(
                          creditOpenId === customer.id ? null : customer.id,
                        )
                      }
                      className="font-semibold text-[#a31621] underline"
                    >
                      {creditOpenId === customer.id
                        ? t("Cerrar crédito")
                        : t("Ver crédito")}
                    </button>
                  </p>
                  {creditOpenId === customer.id ? (
                    <CustomerCreditPanel
                      customerId={customer.id}
                      staffToken={staffToken}
                      onNotice={onNotice}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-8 rounded-2xl border border-[var(--border)] px-4 py-4">
            <h3 className="font-bold">
              {t("Enviar promoción o recordatorio por SMS")}
            </h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {t("El mensaje sale por SMS con tu conexión de Twilio, solo a la audiencia: clientes verificados que aceptaron recibir promociones ({count} ahora). Al frente va «El Mariachi:».", {
                count: data.totals.audience,
              })}
            </p>
            {error ? (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
              >
                {error}
              </p>
            ) : null}
            <div className="mt-3">
              <label htmlFor="broadcast-segment" className="text-sm font-semibold">
                {t("¿A quién le llega?")}
              </label>
              <select
                id="broadcast-segment"
                value={segment}
                onChange={(event) => {
                  setSegment(
                    event.target.value as typeof segment,
                  );
                  setConfirming(false);
                }}
                className={inputClass}
              >
                {segmentOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {segmentCount != null
                  ? t("{count} clientes en este segmento", {
                      count: segmentCount,
                    })
                  : t("Calculando el segmento…")}
              </p>
            </div>
            <div className="mt-3">
              <label htmlFor="broadcast-template" className="text-sm font-semibold">
                {t("Plantillas de mensaje")}
              </label>
              <select
                id="broadcast-template"
                value={templateId}
                onChange={(event) => applyTemplate(event.target.value)}
                className={inputClass}
              >
                <option value="">
                  {t("Sin plantilla (escribo el mío)")}
                </option>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-3">
              <label htmlFor="broadcast-message" className="text-sm font-semibold">
                {t("Mensaje")}
              </label>
              <textarea
                id="broadcast-message"
                {...FIELDS.sendBroadcastSms.message}
                value={message}
                onChange={(event) => {
                  setMessage(event.target.value);
                  setConfirming(false);
                }}
                rows={3}
                placeholder={t("Escribe tu mensaje… (ej. ¡Hoy 2×1 en tacos al pastor!)")}
                className={inputClass + " min-h-24 py-3"}
              />
              <p className="mt-1 text-right text-xs text-[var(--dim)]">
                {message.length}/600
              </p>
            </div>
            <div className="mt-3">
              <label htmlFor="broadcast-coupon" className="text-sm font-semibold">
                {t("Código de cupón (opcional)")}
              </label>
              <input
                id="broadcast-coupon"
                value={couponCode}
                onChange={(event) => setCouponCode(event.target.value)}
                placeholder={t("Ej. REGRESO10")}
                className={inputClass}
              />
              <p className="mt-1 text-sm text-[var(--dim)]">
                {t("Debe existir en Promociones. Se guarda con el envío para contar cuántos pedidos llegan con ese código.")}
              </p>
            </div>
            <div className="mt-3">
              <span className="text-sm font-semibold">
                {t("Imagen promocional (opcional)")}
              </span>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {t("Con imagen, el mensaje sale como MMS: a cada cliente le llega el texto con la foto junta. Cuesta un poco más por mensaje que el SMS solo.")}
              </p>
              <input
                ref={imageRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                aria-label={t("Elegir la imagen promocional del envío")}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) {
                    setImageFile(file);
                    setConfirming(false);
                  }
                }}
              />
              {imagePreview ? (
                <div className="mt-2">
                  <img
                    src={imagePreview}
                    alt={t("Imagen promocional elegida para el envío")}
                    className="max-h-56 w-full rounded-xl object-cover"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => imageRef.current?.click()}
                      className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
                    >
                      {t("Cambiar imagen")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImageFile(null);
                        setConfirming(false);
                      }}
                      className="min-h-11 rounded-full px-4 font-semibold underline underline-offset-2"
                    >
                      {t("Quitar imagen")}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => imageRef.current?.click()}
                  className="mt-2 min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
                >
                  {t("Agregar imagen")}
                </button>
              )}
            </div>
            <p className="mt-3 text-sm text-[var(--dim)]">
              {t("Consejo: los envíos suelen responder mejor los viernes entre 4:00 y 6:00 pm.")}
            </p>
            {confirming ? (
              <div className="mt-2">
                <p className="text-sm font-semibold">
                  {imageFile
                    ? t("¿Seguro? Se manda en este momento, con la imagen (MMS), y Twilio cobra por mensaje.")
                    : t("¿Seguro? Se manda en este momento y Twilio cobra por mensaje.")}
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={send.isPending}
                    onClick={() => send.mutate()}
                    className="min-h-12 flex-1 rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
                  >
                    {send.isPending
                      ? t("Enviando…")
                      : t("Sí, enviar ahora")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="min-h-12 flex-1 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
                  >
                    {t("Cancelar")}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={
                  !message.trim() ||
                  (segmentCount ?? (segment === "todos" ? 1 : 0)) === 0
                }
                onClick={() => setConfirming(true)}
                className="mt-2 min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
              >
                {t("Enviar a {count} clientes", {
                  count:
                    segmentCount ??
                    (segment === "todos" ? data.totals.audience : 0),
                })}
              </button>
            )}
          </div>

          {data.broadcasts.length > 0 ? (
            <div className="mt-6">
              <h3 className="font-bold">{t("Envíos anteriores")}</h3>
              <ul className="mt-2 divide-y divide-[var(--border)]">
                {data.broadcasts.map((broadcast) => (
                  <li key={broadcast.id} className="py-3">
                    <p className="text-sm">{broadcast.body}</p>
                    {broadcast.imageUrl ? (
                      <img
                        src={broadcast.imageUrl}
                        alt={t("Imagen promocional de este envío")}
                        className="mt-2 h-24 w-40 rounded-lg object-cover"
                      />
                    ) : null}
                    <p className="mt-0.5 text-sm text-[var(--dim)]">
                      {t("{sent} de {audience} enviados", {
                        sent: broadcast.sent,
                        audience: broadcast.audience,
                      })}
                      {" · "}
                      {new Date(broadcast.createdAt).toLocaleString(
                        localeFor(lang),
                        {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        },
                      )}
                    </p>
                    <p className="mt-0.5 text-sm text-[var(--dim)]">
                      {t("Segmento: {segment}", {
                        segment: segmentLabel(broadcast.segment),
                      })}
                      {broadcast.couponCode ? (
                        <>
                          {" · "}
                          {t("Cupón {code}", {
                            code: broadcast.couponCode,
                          })}
                        </>
                      ) : null}
                      {broadcast.couponOrders != null ? (
                        <>
                          {" · "}
                          {t("{count} pedidos con este cupón", {
                            count: broadcast.couponOrders,
                          })}
                        </>
                      ) : null}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

// Portal → Accesos del personal: el dueño crea y administra los
// usuarios con contraseña de cada área (admin, cocina, repartidor),
// los desactiva y les cambia la contraseña. En cuanto un área tiene
// su cuenta, su vista la pide al abrir.
function AdminStaff({
  onNotice,
}: {
  onNotice: (message: string) => void;
}) {
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"admin" | "cocina" | "repartidor">(
    "cocina",
  );
  const [error, setError] = useState("");
  const [newPasswords, setNewPasswords] = useState<Record<number, string>>(
    {},
  );
  const usersQuery = useQuery({
    queryKey: ["staff-users", staffToken ?? ""],
    queryFn: () => api.listStaffUsers({ staffToken }),
    ...STAFF_CACHE,
  });
  const users = usersQuery.data?.users ?? [];
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["staff-users"] });
    void queryClient.invalidateQueries({ queryKey: ["staff-access"] });
  };
  const fail = (err: unknown) => {
    setError(
      err instanceof Error
        ? terr(err.message)
        : t("No se pudo guardar. Inténtalo de nuevo."),
    );
  };
  const create = useMutation({
    mutationFn: () =>
      api.createStaffUser({ staffToken, username, password, role }),
    onSuccess: (data) => {
      setUsername("");
      setPassword("");
      setError("");
      onNotice(
        t("Usuario creado: {username} ({role}).", {
          username: data.user.username,
          role:
            data.user.role === "admin"
              ? t("Administrador (tú)")
              : data.user.role === "cocina"
                ? t("Cocina (tablet)")
                : t("Repartidores"),
        }),
      );
      refresh();
    },
    onError: fail,
  });
  const setActive = useMutation({
    mutationFn: (args: { id: number; active: boolean }) =>
      api.setStaffUserActive({
        staffToken,
        id: args.id,
        active: args.active,
      }),
    onSuccess: () => {
      setError("");
      refresh();
    },
    onError: fail,
  });
  // Sucursal fija del trabajador (Etapa 2): una cuenta de cocina
  // atada solo opera en su sucursal; sin fijar (null) trabaja en
  // todas. El admin nunca queda atado.
  const setBranch = useMutation({
    mutationFn: (args: { id: number; branch: Branch | null }) =>
      api.setStaffUserBranch({
        staffToken,
        id: args.id,
        branch: args.branch,
      }),
    onSuccess: () => {
      setError("");
      refresh();
    },
    onError: fail,
  });
  const changePassword = useMutation({
    mutationFn: (args: { id: number; username: string }) =>
      api.setStaffUserPassword({
        staffToken,
        id: args.id,
        password: newPasswords[args.id] ?? "",
      }),
    onSuccess: (_data, args) => {
      setNewPasswords((prev) => ({ ...prev, [args.id]: "" }));
      setError("");
      onNotice(t("Contraseña cambiada para {username}.", {
        username: args.username,
      }));
      refresh();
    },
    onError: fail,
  });
  const inputClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";
  const roleLabel = (value: string) =>
    value === "admin"
      ? t("Administrador (tú)")
      : value === "cocina"
        ? t("Cocina (tablet)")
        : t("Repartidores");
  return (
    <div>
      <p className="text-sm text-[var(--dim)]">
        {t("Cada área entra con su propio usuario y contraseña: la tablet de cocina con el de cocina, los repartidores con el suyo, y el tuyo de administrador entra a todo y es el único que abre el Portal. Los cambios se guardan al momento.")}
      </p>
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {error}
        </p>
      ) : null}
      {usersQuery.isPending ? (
        <SkeletonRows className="mt-4" count={3} />
      ) : usersQuery.isError ? (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {usersQuery.error instanceof Error
            ? terr(usersQuery.error.message)
            : t("No se pudieron cargar los usuarios. Inténtalo de nuevo.")}
        </p>
      ) : (
        <>
          {users.length === 0 ? (
            <p className="mt-4 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]">
              {t("Todavía no hay usuarios del personal. Crea primero tu cuenta de administrador y luego la de cocina y la de repartidores: en cuanto existan, cada vista pedirá su usuario y contraseña.")}
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {users.map((user) => (
                <li
                  key={user.id}
                  className="rounded-2xl border border-[var(--border)] px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold">{user.username}</p>
                    <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold">
                      {roleLabel(user.role)}
                    </span>
                    <span
                      className={
                        "rounded-full px-2.5 py-1 text-xs font-bold " +
                        (user.active
                          ? "bg-[#e6f7ee] text-[#0a6b38]"
                          : "bg-[#fdecea] text-[#b02a12]")
                      }
                    >
                      {user.active ? t("Activa") : t("Desactivada")}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <div className="flex-1">
                      <label
                        htmlFor={"staff-newpw-" + user.id}
                        className="sr-only"
                      >
                        {t("Nueva contraseña")}
                      </label>
                      <input
                        id={"staff-newpw-" + user.id}
                        {...FIELDS.setStaffUserPassword.password}
                        type="password"
                        value={newPasswords[user.id] ?? ""}
                        onChange={(event) =>
                          setNewPasswords((prev) => ({
                            ...prev,
                            [user.id]: event.target.value,
                          }))
                        }
                        placeholder={t("Nueva contraseña")}
                        autoComplete="new-password"
                        className="min-h-11 w-full rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={
                        changePassword.isPending ||
                        (newPasswords[user.id] ?? "").length < 6
                      }
                      onClick={() =>
                        changePassword.mutate({
                          id: user.id,
                          username: user.username,
                        })
                      }
                      className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold disabled:opacity-50"
                    >
                      {t("Cambiar")}
                    </button>
                    <button
                      type="button"
                      disabled={setActive.isPending}
                      onClick={() =>
                        setActive.mutate({
                          id: user.id,
                          active: !user.active,
                        })
                      }
                      className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold disabled:opacity-50"
                    >
                      {user.active ? t("Desactivar") : t("Activar")}
                    </button>
                  </div>
                  {user.role === "cocina" ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label
                        htmlFor={"staff-branch-" + user.id}
                        className="text-sm font-semibold"
                      >
                        {t("Sucursal fija")}
                      </label>
                      <select
                        id={"staff-branch-" + user.id}
                        data-testid={"staff-branch-" + user.id}
                        value={user.branch ?? ""}
                        disabled={setBranch.isPending}
                        onChange={(event) =>
                          setBranch.mutate({
                            id: user.id,
                            branch:
                              event.target.value === ""
                                ? null
                                : (event.target.value as Branch),
                          })
                        }
                        className="min-h-11 cursor-pointer rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 font-semibold outline-none focus:ring-2 focus:ring-black disabled:opacity-50"
                      >
                        <option value="">
                          {t("Todas las sucursales")}
                        </option>
                        {BRANCHES.map((candidate) => (
                          <option key={candidate} value={candidate}>
                            {candidate}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs font-medium text-[var(--dim)]">
                        {t("Con sucursal fija, su cocina solo opera en esa sucursal.")}
                      </span>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-6 rounded-2xl border border-[var(--border)] px-4 py-4">
            <h3 className="font-bold">{t("Crear usuario")}</h3>
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="staff-new-user" className="text-sm font-semibold">
                  {t("Usuario")}
                </label>
                <input
                  id="staff-new-user"
                  {...FIELDS.createStaffUser.username}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="staff-new-pass" className="text-sm font-semibold">
                  {t("Contraseña")}
                </label>
                <input
                  id="staff-new-pass"
                  {...FIELDS.createStaffUser.password}
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="staff-new-role" className="text-sm font-semibold">
                  {t("Área")}
                </label>
                <select
                  id="staff-new-role"
                  value={role}
                  onChange={(event) =>
                    setRole(
                      event.target.value as
                        | "admin"
                        | "cocina"
                        | "repartidor",
                    )
                  }
                  className={inputClass}
                >
                  <option value="admin">{t("Administrador (tú)")}</option>
                  <option value="cocina">{t("Cocina (tablet)")}</option>
                  <option value="repartidor">{t("Repartidores")}</option>
                </select>
              </div>
              <button
                type="button"
                disabled={
                  create.isPending ||
                  username.trim().length < 3 ||
                  password.length < 6
                }
                onClick={() => create.mutate()}
                className="min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
              >
                {create.isPending ? t("Enviando…") : t("Crear usuario")}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Encabezado único de las secciones del Portal en computadora:
// título grande y, cuando la sección ya tiene una frase corta que la
// describe (las mismas que usa el resumen de «Inicio»), el subtítulo
// debajo. En el teléfono manda la barra superior con el título, como
// siempre, así que este encabezado solo se ve en pantallas md+.
function PortalSectionHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <>
      <h2 className="hidden text-2xl font-bold md:block">{title}</h2>
      {subtitle ? (
        <p className="mt-1 hidden text-sm text-[var(--dim)] md:block">
          {subtitle}
        </p>
      ) : null}
    </>
  );
}


function AdminPortal({
  items,
  loading,
  error,
  onRetry,
  onOpenOrders,
}: {
  items: MenuItemData[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onOpenOrders: () => void;
}) {
  const { t } = useLang();
  const [section, setSection] = useState<PortalSection>("inicio");
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [restaurantsOpen, setRestaurantsOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const settingsQuery = useQuery({
    queryKey: ["branch-settings"],
    queryFn: () => api.getBranchSettings({}),
    ...STAFF_CACHE,
  });
  const branches = settingsQuery.data?.branches ?? [];
  const selectedSettings =
    branches.find((settings) => settings.branch === selectedBranch) ?? null;

  // La tecla Escape cierra el cajón lateral del teléfono.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const goInicio = () => {
    setSection("inicio");
    setNotice("");
    setDrawerOpen(false);
  };
  const goMenu = () => {
    setSection("menu");
    setNotice("");
    setDrawerOpen(false);
  };
  const goCouriers = () => {
    setSection("repartidores");
    setNotice("");
    setDrawerOpen(false);
  };
  const goReports = () => {
    setSection("reportes");
    setNotice("");
    setDrawerOpen(false);
  };
  const goFeedback = () => {
    setSection("opiniones");
    setNotice("");
    setDrawerOpen(false);
  };
  const goComplaints = () => {
    setSection("quejas");
    setNotice("");
    setDrawerOpen(false);
  };
  const goMarketing = () => {
    setSection("marketing");
    setNotice("");
    setDrawerOpen(false);
  };
  const goPromotions = () => {
    setSection("promociones");
    setNotice("");
    setDrawerOpen(false);
  };
  const goGiftCards = () => {
    setSection("regalos");
    setNotice("");
    setDrawerOpen(false);
  };
  const goReferrals = () => {
    setSection("invitaciones");
    setNotice("");
    setDrawerOpen(false);
  };
  const goSms = () => {
    setSection("sms");
    setNotice("");
    setDrawerOpen(false);
  };
  const goCustomers = () => {
    setSection("clientes");
    setNotice("");
    setDrawerOpen(false);
  };
  const goStaff = () => {
    setSection("accesos");
    setNotice("");
    setDrawerOpen(false);
  };
  const goBranch = (branchName: Branch) => {
    setSelectedBranch(branchName);
    setSection("sucursal");
    setNotice("");
    setDrawerOpen(false);
  };

  const sectionTitle =
    section === "inicio"
      ? "Inicio"
      : section === "menu"
        ? "Menú"
        : section === "repartidores"
          ? "Repartidores"
          : section === "reportes"
            ? "Reportes"
              : section === "opiniones"
              ? "Opiniones"
              : section === "quejas"
                ? "Quejas"
                : section === "promociones"
                ? "Promociones"
                : section === "regalos"
                  ? "Tarjetas de regalo"
                : section === "invitaciones"
                  ? "Invitaciones"
                : section === "marketing"
                  ? "Marketing"
                  : section === "sms"
                    ? "Avisos SMS"
                    : section === "clientes"
                      ? "Base de datos de clientes"
                      : section === "accesos"
                        ? "Accesos del personal"
                        : (selectedBranch ?? "Restaurantes");

  const visibleCount = items.filter((item) => item.available).length;
  const hiddenCount = items.length - visibleCount;

  const itemClass = (isActive: boolean) =>
    "flex min-h-12 w-full items-center gap-4 rounded-lg px-3 text-left text-[15px] " +
    (isActive
      ? "bg-[#ededed] font-semibold text-[var(--text)]"
      : "text-[#4d4d4d] hover:bg-[#f6f6f6]");

  const subItemClass = (isActive: boolean) =>
    "flex min-h-11 w-full items-center gap-3 rounded-lg py-2 pl-12 pr-3 text-left text-[15px] " +
    (isActive
      ? "bg-[#ededed] font-semibold text-[var(--text)]"
      : "text-[#4d4d4d] hover:bg-[#f6f6f6]");

  // La misma lista de navegación sirve para la barra lateral de
  // escritorio y para el cajón del teléfono; el sufijo evita ids
  // duplicados cuando las dos copias están en el DOM.
  const renderNavigation = (idSuffix: string) => (
    <nav aria-label={t("Secciones del portal")}>
      <ul className="space-y-1">
        <li>
          <button
            type="button"
            onClick={goInicio}
            aria-current={section === "inicio" ? "page" : undefined}
            className={itemClass(section === "inicio")}
          >
            <PortalNavIcon>{PORTAL_ICON_HOME}</PortalNavIcon>
            {t("Inicio")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={() => setRestaurantsOpen((open) => !open)}
            aria-expanded={restaurantsOpen}
            aria-controls={"portal-restaurantes-" + idSuffix}
            className={itemClass(section === "sucursal")}
          >
            <PortalNavIcon>{PORTAL_ICON_STORE}</PortalNavIcon>
            <span className="flex-1">{t("Restaurantes")}</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className={
                "h-4 w-4 shrink-0 transition-transform " +
                (restaurantsOpen ? "rotate-180" : "")
              }
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {restaurantsOpen ? (
            <ul id={"portal-restaurantes-" + idSuffix} className="mt-1 space-y-1">
              {branches.map((settings) => {
                const status = branchStatusAt(settings);
                const isActive =
                  section === "sucursal" && selectedBranch === settings.branch;
                return (
                  <li key={settings.branch}>
                    <button
                      type="button"
                      onClick={() => goBranch(settings.branch as Branch)}
                      aria-current={isActive ? "page" : undefined}
                      aria-label={t("{branch}. Estado: {state}", {
                        branch: settings.branch,
                        state: t(
                          BRANCH_STATE_LABELS[status.state] ?? status.state,
                        ),
                      })}
                      className={subItemClass(isActive)}
                    >
                      <span
                        aria-hidden="true"
                        className={
                          "h-2.5 w-2.5 shrink-0 rounded-full " +
                          branchDotClass(status.state)
                        }
                      />
                      <span className="min-w-0 flex-1 leading-snug">
                        {settings.branch}
                      </span>
                    </button>
                  </li>
                );
              })}
              {settingsQuery.isPending ? (
                <li className="py-2 pl-12 pr-3" aria-hidden="true">
                  <div className="skeleton-pulse h-4 w-24 rounded bg-[var(--space-surface-alt)]" />
                </li>
              ) : null}
            </ul>
          ) : null}
        </li>
        <li>
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              onOpenOrders();
            }}
            className={itemClass(false)}
          >
            <PortalNavIcon>{PORTAL_ICON_RECEIPT}</PortalNavIcon>
            {t("Pedidos")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goMenu}
            aria-current={section === "menu" ? "page" : undefined}
            className={itemClass(section === "menu")}
          >
            <PortalNavIcon>{PORTAL_ICON_UTENSILS}</PortalNavIcon>
            {t("Menú")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goCouriers}
            aria-current={section === "repartidores" ? "page" : undefined}
            className={itemClass(section === "repartidores")}
          >
            <PortalNavIcon>{PORTAL_ICON_BIKE}</PortalNavIcon>
            {t("Repartidores")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={openServingBoard}
            className={itemClass(false)}
          >
            <PortalNavIcon>{PORTAL_ICON_TV}</PortalNavIcon>
            {t("Pantalla TV")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goReports}
            aria-current={section === "reportes" ? "page" : undefined}
            className={itemClass(section === "reportes")}
          >
            <PortalNavIcon>{PORTAL_ICON_CHART}</PortalNavIcon>
            {t("Reportes")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goFeedback}
            aria-current={section === "opiniones" ? "page" : undefined}
            className={itemClass(section === "opiniones")}
          >
            <PortalNavIcon>{PORTAL_ICON_STAR}</PortalNavIcon>
            {t("Opiniones")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goComplaints}
            aria-current={section === "quejas" ? "page" : undefined}
            className={itemClass(section === "quejas")}
          >
            <PortalNavIcon>{PORTAL_ICON_ALERT}</PortalNavIcon>
            {t("Quejas")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goPromotions}
            aria-current={section === "promociones" ? "page" : undefined}
            className={itemClass(section === "promociones")}
          >
            <PortalNavIcon>{PORTAL_ICON_TAG}</PortalNavIcon>
            {t("Promociones")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goGiftCards}
            aria-current={section === "regalos" ? "page" : undefined}
            className={itemClass(section === "regalos")}
          >
            <PortalNavIcon>{PORTAL_ICON_GIFT}</PortalNavIcon>
            {t("Tarjetas de regalo")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goReferrals}
            aria-current={section === "invitaciones" ? "page" : undefined}
            className={itemClass(section === "invitaciones")}
          >
            <PortalNavIcon>{PORTAL_ICON_GIFT}</PortalNavIcon>
            {t("Invitaciones")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goMarketing}
            aria-current={section === "marketing" ? "page" : undefined}
            className={itemClass(section === "marketing")}
          >
            <PortalNavIcon>{PORTAL_ICON_MEGAPHONE}</PortalNavIcon>
            {t("Marketing")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goSms}
            aria-current={section === "sms" ? "page" : undefined}
            className={itemClass(section === "sms")}
          >
            <PortalNavIcon>{PORTAL_ICON_SMS}</PortalNavIcon>
            {t("Avisos SMS")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goCustomers}
            aria-current={section === "clientes" ? "page" : undefined}
            className={itemClass(section === "clientes")}
          >
            <PortalNavIcon>{PORTAL_ICON_USERS}</PortalNavIcon>
            {t("Base de datos de clientes")}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={goStaff}
            aria-current={section === "accesos" ? "page" : undefined}
            className={itemClass(section === "accesos")}
          >
            <PortalNavIcon>{PORTAL_ICON_KEY}</PortalNavIcon>
            {t("Accesos del personal")}
          </button>
        </li>
      </ul>
    </nav>
  );

  return (
    <div className="mt-5 md:flex md:items-start md:gap-8">
      {/* Barra lateral fija en pantallas anchas. */}
      <aside className="sticky top-4 hidden w-60 shrink-0 md:block">
        {renderNavigation("lateral")}
      </aside>

      {/* Cajón lateral en el teléfono, como el menú de la captura. */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t("Menú del portal")}
        >
          <button
            type="button"
            aria-label={t("Cerrar el menú del portal")}
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 h-full w-full cursor-default bg-black/40"
          />
          <div className="absolute inset-y-0 left-0 w-[86%] max-w-xs overflow-y-auto bg-white px-3 pb-6 pt-3 shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={t("Cerrar el menú del portal")}
              className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--text)]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-6 w-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <div className="mt-2">{renderNavigation("cajon")}</div>
          </div>
        </div>
      ) : null}

      <main className="min-w-0 flex-1">
        {/* Barra superior del teléfono: abre el cajón lateral. */}
        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={t("Abrir el menú del portal")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <h2 className="min-w-0 text-xl font-bold leading-snug">
            {t(sectionTitle)}
          </h2>
        </div>

        {section === "inicio" ? (
          <div>
            <PortalSectionHeader
              title={t("Inicio")}
              subtitle={t("El estado de tus restaurantes en este momento.")}
            />

            {settingsQuery.isPending ? (
              <SkeletonRows className="mt-4" count={3} />
            ) : settingsQuery.isError ? (
              <p className="mt-4 text-[var(--dim)]">
                {t("No se pudieron cargar las sucursales.")}{" "}
                <button
                  type="button"
                  className="font-bold underline"
                  onClick={() => void settingsQuery.refetch()}
                >
                  {t("Reintentar")}
                </button>
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {branches.map((settings) => {
                  const status = branchStatusAt(settings);
                  return (
                    <li key={settings.branch}>
                      <button
                        type="button"
                        onClick={() => goBranch(settings.branch as Branch)}
                        aria-label={t("Abrir {branch}: estado y horarios. Estado actual: {state}", {
                          branch: settings.branch,
                          state: t(
                            BRANCH_STATE_LABELS[status.state] ?? status.state,
                          ),
                        })}
                        className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                      >
                        <span className="text-[#4d4d4d]">
                          <PortalNavIcon>{PORTAL_ICON_STORE}</PortalNavIcon>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold leading-snug">
                            {settings.branch}
                          </span>
                          <span className="block text-sm text-[var(--dim)]">
                            {status.today.closed
                              ? t("Hoy no abre")
                              : status.today.allDay
                                ? t("Hoy abierto 24 horas")
                                : t("Hoy {open}–{close}", {
                                    open: status.today.open,
                                    close: status.today.close,
                                  })}
                          </span>
                        </span>
                        <BranchStatusBadge state={status.state} />
                        {PORTAL_ICON_CHEVRON_RIGHT}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <ul className="mt-2 divide-y divide-[var(--border)] border-b border-[var(--border)]">
              <li>
                <button
                  type="button"
                  onClick={goMenu}
                  aria-label={t("Abrir el menú: precios, fotos y descripciones")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_UTENSILS}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Menú")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {loading ? (
                        <span
                          aria-hidden="true"
                          className="skeleton-pulse block h-4 w-32 rounded bg-[var(--space-surface-alt)]"
                        />
                      ) : (
                        t("{n} platillos visibles", { n: visibleCount }) +
                        (hiddenCount > 0
                          ? t(" · {n} ocultos", { n: hiddenCount })
                          : "")
                      )}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenOrders}
                  aria-label={t("Abrir Pedidos: el tablero de cocina")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_RECEIPT}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Pedidos")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {t("El tablero de cocina: por preparar, en preparación y listos")}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={goCouriers}
                  aria-label={t("Abrir Repartidores: dar de alta y activar repartidores")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_BIKE}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Repartidores")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {t("Tus repartidores: dar de alta, activar y desactivar")}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={goReports}
                  aria-label={t("Abrir Reportes: ventas por día, semana y mes con el desglose de impuestos, en PDF para la contadora")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_CHART}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Reportes")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {t("Ventas por día, semana y mes con TPS y TVQ, en PDF para tu contadora")}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={goFeedback}
                  aria-label={t("Abrir Opiniones: calificaciones y reportes de los clientes al recibir su pedido")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_STAR}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Opiniones")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {t("Calificaciones y reportes de los clientes al recibir su pedido")}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={goComplaints}
                  aria-label={t("Abrir Quejas: los problemas que los clientes reportan con sus pedidos y lo que piden para resolverlos")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_ALERT}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Quejas")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {t("Los problemas que los clientes reportan con sus pedidos y lo que piden para resolverlos")}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={goPromotions}
                  aria-label={t("Abrir Promociones: descuentos por porcentaje en los platillos que elijas y 2×1")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_TAG}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Promociones")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {t("Descuentos por porcentaje en los platillos que elijas y 2×1, con su vigencia")}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={goMarketing}
                  aria-label={t("Abrir Marketing: logotipo, portada de Inicio, favoritos y banner de oferta")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_MEGAPHONE}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Marketing")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {t("Logotipo, portada de Inicio, favoritos y banner de oferta")}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={goSms}
                  aria-label={t("Abrir Avisos SMS: mensajes de texto automáticos al cliente en cada momento de su pedido, con Twilio")}
                  className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
                >
                  <span className="text-[#4d4d4d]">
                    <PortalNavIcon>{PORTAL_ICON_SMS}</PortalNavIcon>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold leading-snug">{t("Avisos SMS")}</span>
                    <span className="block text-sm text-[var(--dim)]">
                      {t("Mensajes de texto automáticos al cliente en cada momento de su pedido, con tu cuenta de Twilio")}
                    </span>
                  </span>
                  {PORTAL_ICON_CHEVRON_RIGHT}
                </button>
              </li>
            </ul>

            <AdminDemandForecast
              branches={branches.map((settings) => settings.branch)}
            />
          </div>
        ) : null}

        {section === "sucursal" ? (
          <div>
            {notice ? (
              <p
                aria-live="polite"
                className="mt-1 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35] md:mt-0"
              >
                {notice}
              </p>
            ) : null}
            {selectedSettings ? (
              <div>
                <AdminBranchCard
                  key={selectedSettings.branch}
                  settings={selectedSettings}
                  onNotice={setNotice}
                />
                <AdminBranchAvailability
                  branch={selectedSettings.branch}
                  items={items}
                  loading={loading}
                  error={error}
                  onRetry={onRetry}
                  onNotice={setNotice}
                />
              </div>
            ) : settingsQuery.isPending ? (
              <SkeletonRows className="mt-4" count={3} />
            ) : settingsQuery.isError ? (
              <p className="mt-4 text-[var(--dim)]">
                {t("No se pudo cargar esta sucursal.")}{" "}
                <button
                  type="button"
                  className="font-bold underline"
                  onClick={() => void settingsQuery.refetch()}
                >
                  {t("Reintentar")}
                </button>
              </p>
            ) : (
              <p className="mt-4 text-[var(--dim)]">
                {t("Elige una sucursal en «Restaurantes» del menú lateral.")}
              </p>
            )}
          </div>
        ) : null}

        {section === "menu" ? (
          <div>
            <PortalSectionHeader title={t("Menú")} />
            <AdminMenu
              items={items}
              loading={loading}
              error={error}
              onRetry={onRetry}
            />
          </div>
        ) : null}

        {section === "repartidores" ? (
          <div>
            <PortalSectionHeader
              title={t("Repartidores")}
              subtitle={t("Tus repartidores: dar de alta, activar y desactivar")}
            />
            {notice ? (
              <p
                aria-live="polite"
                className="mt-1 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35] md:mt-3"
              >
                {notice}
              </p>
            ) : null}
            <AdminCouriers onNotice={setNotice} />
          </div>
        ) : null}

        {section === "reportes" ? (
          <div>
            <PortalSectionHeader
              title={t("Reportes")}
              subtitle={t("Ventas por día, semana y mes con TPS y TVQ, en PDF para tu contadora")}
            />
            <AdminReports />
            <AdminMonthlyStatements branches={[...BRANCHES]} />
            <AdminMonthlyClosings />
          </div>
        ) : null}


        {section === "opiniones" ? (
          <div>
            <PortalSectionHeader
              title={t("Opiniones")}
              subtitle={t("Calificaciones y reportes de los clientes al recibir su pedido")}
            />
            <AdminFeedback />
          </div>
        ) : null}

        {section === "quejas" ? (
          <div>
            <PortalSectionHeader
              title={t("Quejas")}
              subtitle={t("Los problemas que los clientes reportan con sus pedidos y lo que piden para resolverlos")}
            />
            <AdminComplaints />
          </div>
        ) : null}

        {section === "promociones" ? (
          <div>
            <PortalSectionHeader
              title={t("Promociones")}
              subtitle={t("Descuentos por porcentaje en los platillos que elijas y 2×1, con su vigencia")}
            />
            {notice ? (
              <p
                aria-live="polite"
                className="mt-1 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35] md:mt-3"
              >
                {notice}
              </p>
            ) : null}
            <AdminPromotions items={items} onNotice={setNotice} />
          </div>
        ) : null}

        {section === "regalos" ? (
          <div>
            <PortalSectionHeader
              title={t("Tarjetas de regalo")}
              subtitle={t("Las tarjetas de Crédito Mariachi que los clientes han regalado: su estado, los totales y la anulación con reembolso de las que nadie ha canjeado")}
            />
            {notice ? (
              <p
                aria-live="polite"
                className="mt-1 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35] md:mt-3"
              >
                {notice}
              </p>
            ) : null}
            <AdminGiftCards onNotice={setNotice} />
          </div>
        ) : null}

        {section === "invitaciones" ? (
          <div>
            <PortalSectionHeader
              title={t("Invitaciones")}
              subtitle={t("El programa «Invita a un amigo»: quién invitó a quién, si el amigo ya pidió y si la recompensa de $5 ya se pagó")}
            />
            <AdminReferrals />
          </div>
        ) : null}

        {section === "marketing" ? (
          <div>
            <PortalSectionHeader
              title={t("Marketing")}
              subtitle={t("Logotipo, portada de Inicio, favoritos y banner de oferta")}
            />
            {notice ? (
              <p
                aria-live="polite"
                className="mt-1 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35] md:mt-3"
              >
                {notice}
              </p>
            ) : null}
            <AdminMarketing
              items={items}
              loading={loading}
              onNotice={setNotice}
            />
          </div>
        ) : null}

        {section === "sms" ? (
          <div>
            <PortalSectionHeader
              title={t("Avisos SMS")}
              subtitle={t("Mensajes de texto automáticos al cliente en cada momento de su pedido, con tu cuenta de Twilio")}
            />
            {notice ? (
              <p
                aria-live="polite"
                className="mt-1 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35] md:mt-3"
              >
                {notice}
              </p>
            ) : null}
            <AdminWhatsappConnect onNotice={setNotice} />
            <AdminSms onNotice={setNotice} />
          </div>
        ) : null}

        {section === "clientes" ? (
          <div>
            <PortalSectionHeader title={t("Base de datos de clientes")} />
            {notice ? (
              <p
                aria-live="polite"
                className="mt-1 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35] md:mt-3"
              >
                {notice}
              </p>
            ) : null}
            <div className="mt-1 md:mt-3">
              <AdminCustomers onNotice={setNotice} />
            </div>
          </div>
        ) : null}

        {section === "accesos" ? (
          <div>
            <PortalSectionHeader title={t("Accesos del personal")} />
            {notice ? (
              <p
                aria-live="polite"
                className="mt-1 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35] md:mt-3"
              >
                {notice}
              </p>
            ) : null}
            <div className="mt-1 md:mt-3">
              <AdminStaff onNotice={setNotice} />
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}

// Precio escrito por el dueño ("12.50") a centavos; null si no es un
// monto válido de $0.01 a $1,000.00.

function parsePriceToCents(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents >= 1 && cents <= 100000 ? cents : null;
}

// Como parsePriceToCents pero acepta 0: las capas de precio de la
// Etapa 3 (sucursal, modalidad, promoción) y el costo pueden
// valer $0 (una presentación gratis en una sucursal, p. ej.).
function parseLayerPriceToCents(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents >= 0 && cents <= 100000 ? cents : null;
}

// ---------- Editor de grupos de opciones (Portal → Menú) ----------
//
// Los grupos de elección del platillo («Carne», «Salsa», «Verdura»…)
// con sus opciones: parten del MISMO modelo de los platillos
// precargados (choices_json: grupo → opciones; de cada grupo el
// cliente elige UNA opción y ninguna lleva precio propio) y el
// editor puede EXTENDER cada grupo (ampliación 2026-12-10): hacerlo
// OPCIONAL (el cliente lo puede dejar vacío), de VARIAS opciones a
// la vez (casillas) y con opciones de COSTO EXTRA que el servidor
// suma al precio de la línea. Este editor lo comparten el
// formulario de platillo nuevo y el de editar: la lista se guarda
// completa con «Guardar cambios» / «Agregar al menú» (acciones
// createMenuItem / updateMenuItem), y el camino rápido es «Copiar
// las opciones de otro platillo»: trae los grupos de un platillo
// que ya los tiene (unos tacos o un huarache) sin teclearlos otra
// vez — con sus atributos incluidos.

interface ChoiceOptionDraft {
  name: string;
  // El costo extra escrito por el dueño, en dólares ("2.00");
  // vacío = la opción va incluida, como siempre.
  cents: string;
}

interface ChoiceGroupDraft {
  group: string;
  required: boolean;
  multi: boolean;
  options: ChoiceOptionDraft[];
  // Motor de modificadores (Etapa 1 del administrador
  // profesional): mínimo y máximo de selecciones y el máximo por
  // opción, escritos como texto ("" = sin configurar, como el
  // costo); si el grupo permite repetir una opción; cuántas
  // unidades van incluidas gratis ("" = ninguna); y las
  // selecciones predeterminadas de la ficha (null = el arranque
  // de siempre; [] = ninguna marcada; [...] = esas).
  min: string;
  max: string;
  repeat: boolean;
  maxPerOption: string;
  freeIncluded: string;
  defaults: string[] | null;
  // Biblioteca de grupos (Etapa 2): si el grupo está VINCULADO a
  // la biblioteca, el identificador del grupo compartido y su
  // nombre interno; las opciones de la biblioteca que ESTE
  // platillo oculta van en hiddenOptions (no están en `options`).
  // En un grupo propio (suelto), ambos van vacíos.
  libraryGroupId: number | null;
  libraryInternalName: string | null;
  hiddenOptions: string[];
}

// Un grupo de la biblioteca tal como lo devuelve listModifierGroups.
type LibraryGroupData =
  ApiResponse<typeof api, "listModifierGroups">["groups"][number];

// La capa de ajustes de un platillo sobre su grupo vinculado, tal
// como viaja en la ficha del platillo y al guardar.
type ModifierOverrideData = NonNullable<
  MenuItemData["choices"][number]["override"]
>;

// Un grupo tal como viaja al servidor al guardar.
interface SavedChoiceGroup {
  group: string;
  required: boolean;
  multi: boolean;
  options: { name: string; cents: number }[];
  min?: number;
  max?: number;
  repeat?: boolean;
  maxPerOption?: number;
  defaults?: string[];
  freeIncluded?: number;
  // Solo en los grupos vinculados: el servidor ignora la
  // definición de arriba y resuelve desde la biblioteca + este
  // override (la diferencia entre lo que el dueño dejó en este
  // platillo y el original compartido).
  libraryGroupId?: number;
  override?: ModifierOverrideData;
}

// El borrador de un grupo a partir de la ficha de un platillo: lo
// que el cliente ve (la definición vigente, ya resuelta en el
// servidor) más, si está vinculado, de qué grupo de la biblioteca
// salió y qué opciones trae ocultas este platillo.
function choiceToDraft(
  choice: MenuItemData["choices"][number],
): ChoiceGroupDraft {
  return {
    group: choice.group,
    required: choice.required,
    multi: choice.multi,
    options: choice.options.map((name) => {
      const cents = choice.optionCents[name] ?? 0;
      return {
        name,
        cents: cents > 0 ? (cents / 100).toFixed(2) : "",
      };
    }),
    min: choice.min != null ? String(choice.min) : "",
    max: choice.max != null ? String(choice.max) : "",
    repeat: choice.repeat,
    maxPerOption:
      choice.maxPerOption != null ? String(choice.maxPerOption) : "",
    freeIncluded:
      choice.freeIncluded > 0 ? String(choice.freeIncluded) : "",
    defaults: choice.defaults ? [...choice.defaults] : null,
    libraryGroupId: choice.libraryGroupId,
    libraryInternalName: choice.libraryInternalName,
    hiddenOptions: choice.override?.hiddenOptions
      ? [...choice.override.hiddenOptions]
      : [],
  };
}

// El borrador de un grupo a partir de su definición en la
// biblioteca (al vincularlo a un platillo, o al abrir el editor
// del grupo compartido): nace vinculado y sin ajustes.
function libraryGroupToDraft(lib: LibraryGroupData): ChoiceGroupDraft {
  const def = lib.group;
  return {
    group: lib.title,
    required: def.required,
    multi: def.multi,
    options: def.options.map((option) => ({
      name: option.name,
      cents: option.cents > 0 ? (option.cents / 100).toFixed(2) : "",
    })),
    min: def.min != null ? String(def.min) : "",
    max: def.max != null ? String(def.max) : "",
    repeat: def.repeat,
    maxPerOption:
      def.maxPerOption != null ? String(def.maxPerOption) : "",
    freeIncluded: def.freeIncluded > 0 ? String(def.freeIncluded) : "",
    defaults: def.defaults ? [...def.defaults] : null,
    libraryGroupId: lib.id,
    libraryInternalName: lib.internalName,
    hiddenOptions: [],
  };
}

// La diferencia entre el borrador de un platillo y el original de
// la biblioteca: eso es el override que se guarda con el vínculo.
// El servidor lo normaliza otra vez al guardar; esto solo evita
// mandar ajustes que no ajustan nada.
function draftLibraryOverride(
  draft: ChoiceGroupDraft,
  lib: LibraryGroupData,
): ModifierOverrideData {
  const def = lib.group;
  const override: ModifierOverrideData = {};
  const title = draft.group.trim();
  if (title && title !== lib.title) override.title = title;
  if (draft.required !== def.required) override.required = draft.required;
  if (draft.multi !== def.multi) override.multi = draft.multi;
  if (draft.multi) {
    const min = parseGroupCount(draft.min, 0, 99);
    if (typeof min === "number" && min !== def.min) override.min = min;
    const max = parseGroupCount(draft.max, 1, 99);
    if (typeof max === "number" && max !== def.max) override.max = max;
    if (draft.repeat !== def.repeat) override.repeat = draft.repeat;
    if (draft.repeat) {
      const maxPerOption = parseGroupCount(draft.maxPerOption, 1, 99);
      if (
        typeof maxPerOption === "number" &&
        maxPerOption !== def.maxPerOption
      ) {
        override.maxPerOption = maxPerOption;
      }
    }
  }
  const freeIncluded = parseGroupCount(draft.freeIncluded, 0, 99);
  if (typeof freeIncluded === "number" && freeIncluded !== def.freeIncluded) {
    override.freeIncluded = freeIncluded;
  }
  if (draft.defaults !== null) {
    const visible = new Set(
      draft.options.map((option) => option.name.trim()),
    );
    const current = draft.defaults.filter((name) => visible.has(name));
    const original = def.defaults;
    if (
      original === null ||
      current.length !== original.length ||
      current.some((name, index) => name !== original[index])
    ) {
      override.defaults = current;
    }
  }
  const cents: Record<string, number> = {};
  for (const option of draft.options) {
    const name = option.name.trim();
    if (!name) continue;
    const original = def.options.find((entry) => entry.name === name);
    const value = parseOptionCostToCents(option.cents);
    if (original && value !== null && value !== original.cents) {
      cents[name] = value;
    }
  }
  if (Object.keys(cents).length > 0) override.optionCents = cents;
  const hidden = draft.hiddenOptions.filter((name) =>
    def.options.some((entry) => entry.name === name),
  );
  if (hidden.length > 0) override.hiddenOptions = hidden;
  return override;
}

// El borrador vigente de un platillo cuando su grupo compartido
// cambió en la biblioteca: la definición nueva con los ajustes que
// ESTE platillo ya traía encima (su override, calculado contra el
// original anterior).
function draftWithOverride(
  lib: LibraryGroupData,
  override: ModifierOverrideData,
): ChoiceGroupDraft {
  const base = libraryGroupToDraft(lib);
  if (override.title !== undefined) base.group = override.title;
  if (override.required !== undefined) base.required = override.required;
  if (override.multi !== undefined) base.multi = override.multi;
  if (override.min !== undefined) base.min = String(override.min);
  if (override.max !== undefined) base.max = String(override.max);
  if (override.repeat !== undefined) base.repeat = override.repeat;
  if (override.maxPerOption !== undefined) {
    base.maxPerOption = String(override.maxPerOption);
  }
  if (override.freeIncluded !== undefined) {
    base.freeIncluded =
      override.freeIncluded > 0 ? String(override.freeIncluded) : "";
  }
  if (override.defaults !== undefined) {
    base.defaults = [...override.defaults];
  }
  if (override.optionCents) {
    const cents = override.optionCents;
    base.options = base.options.map((option) =>
      cents[option.name] !== undefined
        ? {
            ...option,
            cents:
              cents[option.name]! > 0
                ? (cents[option.name]! / 100).toFixed(2)
                : "",
          }
        : option,
    );
  }
  if (override.hiddenOptions && override.hiddenOptions.length > 0) {
    const hidden = new Set(override.hiddenOptions);
    base.hiddenOptions = base.options
      .map((option) => option.name)
      .filter((name) => hidden.has(name));
    base.options = base.options.filter((option) => !hidden.has(option.name));
  }
  return base;
}

// Un borrador vacío, para «+ Agregar grupo» y para crear un grupo
// nuevo en la biblioteca.
function emptyChoiceGroupDraft(): ChoiceGroupDraft {
  return {
    group: "",
    required: true,
    multi: false,
    options: [],
    min: "",
    max: "",
    repeat: false,
    maxPerOption: "",
    freeIncluded: "",
    defaults: null,
    libraryGroupId: null,
    libraryInternalName: null,
    hiddenOptions: [],
  };
}

// Un conteo escrito por el dueño en los campos del motor (mínimo,
// máximo, incluidas gratis…): vacío = sin configurar (null); un
// entero dentro del rango da su número; otra cosa, "malo" — el
// editor lo marca antes de guardar y el servidor acota igual.
function parseGroupCount(
  text: string,
  lo: number,
  hi: number,
): number | null | "malo" {
  const normalized = text.trim();
  if (normalized === "") return null;
  if (!/^\d+$/.test(normalized)) return "malo";
  const value = Number(normalized);
  return value >= lo && value <= hi ? value : "malo";
}

// El costo extra de una opción, en centavos: vacío o "0" = incluida
// (0); un monto válido de $0.01 a $100.00 da sus centavos; cualquier
// otra cosa, null (el editor lo marca antes de guardar y el
// servidor acota igual: 0 a 10000 centavos).
function parseOptionCostToCents(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (normalized === "") return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents >= 0 && cents <= 10000 ? cents : null;
}

// La lista tal como la espera el servidor: nombres y opciones
// recortados, sin opciones vacías, con el costo extra de cada
// opción ya en centavos (null si alguno no es un monto válido: el
// problema lo reporta choiceGroupsProblem antes de guardar). Los
// atributos del motor solo viajan cuando el dueño los configuró,
// para que un grupo de siempre se re-guarde exactamente igual.
function choiceGroupsToSave(
  groups: ChoiceGroupDraft[],
  libraryGroups: LibraryGroupData[] = [],
): SavedChoiceGroup[] {
  return groups.map((group) => {
    const saved: SavedChoiceGroup = {
      group: group.group.trim(),
      required: group.required,
      multi: group.multi,
      options: group.options
        .map((option) => ({
          name: option.name.trim(),
          cents: parseOptionCostToCents(option.cents) ?? 0,
        }))
        .filter((option) => option.name.length > 0),
    };
    if (group.multi) {
      const min = parseGroupCount(group.min, 0, 99);
      if (typeof min === "number") saved.min = min;
      const max = parseGroupCount(group.max, 1, 99);
      if (typeof max === "number") saved.max = max;
      if (group.repeat) {
        saved.repeat = true;
        const maxPerOption = parseGroupCount(group.maxPerOption, 1, 99);
        if (typeof maxPerOption === "number") {
          saved.maxPerOption = maxPerOption;
        }
      }
    }
    const freeIncluded = parseGroupCount(group.freeIncluded, 0, 99);
    if (typeof freeIncluded === "number" && freeIncluded > 0) {
      saved.freeIncluded = freeIncluded;
    }
    if (group.defaults !== null) {
      const names = new Set(saved.options.map((option) => option.name));
      saved.defaults = group.defaults.filter((name) => names.has(name));
    }
    // Grupo vinculado (Etapa 2): viaja el identificador y el
    // override calculado contra el original; el servidor resuelve
    // la definición desde la biblioteca y normaliza el override.
    if (group.libraryGroupId !== null) {
      saved.libraryGroupId = group.libraryGroupId;
      const lib = libraryGroups.find(
        (entry) => entry.id === group.libraryGroupId,
      );
      if (lib) saved.override = draftLibraryOverride(group, lib);
    }
    return saved;
  });
}

// Error amable del editor de opciones, o null si la lista se puede
// guardar. El servidor valida lo mismo; esto solo evita el viaje.
function choiceGroupsProblem(
  groups: ChoiceGroupDraft[],
  t: (spanish: string, vars?: Record<string, string | number>) => string,
  libraryGroups: LibraryGroupData[] = [],
): string | null {
  const saved = choiceGroupsToSave(groups, libraryGroups);
  const names = saved.map((group) => group.group);
  for (const group of saved) {
    if (!group.group) {
      return t(
        "Cada grupo de opciones necesita un nombre, como «Carne» o «Salsa».",
      );
    }
    if (group.options.length === 0) {
      return t("El grupo «{name}» necesita al menos una opción.", {
        name: group.group,
      });
    }
    const optionNames = group.options.map((option) => option.name);
    if (new Set(optionNames).size !== optionNames.length) {
      return t("El grupo «{name}» trae una opción repetida.", {
        name: group.group,
      });
    }
  }
  for (const group of groups) {
    for (const option of group.options) {
      if (
        option.name.trim() &&
        parseOptionCostToCents(option.cents) === null
      ) {
        return t("El costo extra de «{name}» no es un monto válido.", {
          name: option.name.trim(),
        });
      }
    }
  }
  // Motor de modificadores: los conteos escritos y su coherencia,
  // con el mismo criterio que el servidor aplica al guardar.
  for (const group of groups) {
    const name = group.group.trim();
    if (group.multi) {
      const min = parseGroupCount(group.min, 0, 99);
      if (min === "malo") {
        return t("El mínimo del grupo «{name}» no es un número válido.", {
          name,
        });
      }
      const max = parseGroupCount(group.max, 1, 99);
      if (max === "malo") {
        return t("El máximo del grupo «{name}» no es un número válido.", {
          name,
        });
      }
      if (
        typeof min === "number" &&
        typeof max === "number" &&
        min > max
      ) {
        return t(
          "En el grupo «{name}» el mínimo no puede ser mayor que el máximo.",
          { name },
        );
      }
      if (
        group.repeat &&
        parseGroupCount(group.maxPerOption, 1, 99) === "malo"
      ) {
        return t(
          "El máximo por opción del grupo «{name}» no es un número válido.",
          { name },
        );
      }
    }
    if (parseGroupCount(group.freeIncluded, 0, 99) === "malo") {
      return t(
        "Las incluidas gratis del grupo «{name}» no son un número válido.",
        { name },
      );
    }
  }
  if (new Set(names).size !== names.length) {
    return t("Hay dos grupos de opciones con el mismo nombre.");
  }
  // Un grupo vinculado cuyo original ya no está en la biblioteca
  // (lo borraron en otra pantalla): el servidor lo rechaza igual;
  // esto solo evita el viaje cuando la lista ya cargó.
  if (libraryGroups.length > 0) {
    for (const group of groups) {
      if (
        group.libraryGroupId !== null &&
        !libraryGroups.some((entry) => entry.id === group.libraryGroupId)
      ) {
        return t(
          "Un grupo vinculado ya no está en la biblioteca: recarga el menú e inténtalo de nuevo.",
        );
      }
    }
  }
  return null;
}

function moveInList<T>(list: T[], from: number, to: number): T[] {
  if (from === to || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return list;
  next.splice(to, 0, moved);
  return next;
}

// La definición de UN grupo tal como la aceptan createModifierGroup
// y updateModifierGroup: el grupo guardado sin su nombre (el título
// viaja aparte) y sin datos de vínculo.
type SavedGroupDef = Omit<
  SavedChoiceGroup,
  "group" | "libraryGroupId" | "override"
>;

function savedGroupDef(draft: ChoiceGroupDraft): SavedGroupDef {
  const saved = choiceGroupsToSave([
    { ...draft, libraryGroupId: null, hiddenOptions: [] },
  ])[0]!;
  const { group: _groupName, ...def } = saved;
  return def;
}

function AdminChoiceGroupsEditor({
  groups,
  onChange,
  copySources,
  idPrefix,
  libraryGroups = [],
  bare = false,
  draft = false,
}: {
  groups: ChoiceGroupDraft[];
  onChange: (groups: ChoiceGroupDraft[]) => void;
  // Modo borrador (Etapa 4): las salidas que tocan la biblioteca
  // («Aplicar a todos» y «Guardar en la biblioteca») escriben en
  // el BORRADOR, no en el menú en vivo.
  draft?: boolean;
  // Platillos con grupos de los que se pueden copiar (los que ya
  // tienen): al copiar, sus grupos REEMPLAZAN los de este editor.
  copySources: MenuItemData[];
  idPrefix: string;
  // Biblioteca de grupos (Etapa 2): los grupos compartidos que se
  // pueden vincular a este platillo y contra los que se calcula el
  // ajuste (override) de cada grupo vinculado.
  libraryGroups?: LibraryGroupData[];
  // Modo desnudo (editar UN grupo dentro de la biblioteca o el
  // original de un grupo compartido): sin encabezado, sin copiar
  // ni vincular y sin agregar/quitar grupos — solo las tarjetas.
  bare?: boolean;
}) {
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const [copyId, setCopyId] = useState("");
  const [confirmCopy, setConfirmCopy] = useState(false);
  // Texto de la opción nueva de cada grupo (por índice de grupo).
  const [newOption, setNewOption] = useState<Record<number, string>>({});
  // Vincular un grupo de la biblioteca: el elegido en el selector.
  const [linkId, setLinkId] = useState("");
  // Editar el original de un grupo compartido: el índice del grupo
  // y el borrador del ORIGINAL (no el de este platillo).
  const [sharedEdit, setSharedEdit] = useState<{
    index: number;
    draft: ChoiceGroupDraft;
  } | null>(null);
  const [sharedError, setSharedError] = useState("");
  // Desvincular: el índice que espera confirmación.
  const [confirmUnlink, setConfirmUnlink] = useState<number | null>(null);
  // Guardar un grupo propio en la biblioteca: el índice abierto y
  // el nombre interno escrito.
  const [saveLibIndex, setSaveLibIndex] = useState<number | null>(null);
  const [saveLibName, setSaveLibName] = useState("");
  const [saveLibError, setSaveLibError] = useState("");

  const applyCopy = () => {
    const source = copySources.find((item) => item.id === Number(copyId));
    if (!source) return;
    // La copia trae TODO del grupo: si es obligatorio u opcional,
    // si es de una o de varias, el costo extra de cada opción y los
    // atributos del motor (mínimo/máximo, repetición y su tope,
    // predeterminadas e incluidas gratis). La copia es SUELTA:
    // aunque el grupo del otro platillo esté vinculado a la
    // biblioteca, aquí nace como grupo propio de este platillo.
    onChange(
      source.choices.map((choice) => ({
        ...choiceToDraft(choice),
        libraryGroupId: null,
        libraryInternalName: null,
        hiddenOptions: [],
      })),
    );
    setConfirmCopy(false);
    setCopyId("");
    setNewOption({});
  };

  const applyLink = () => {
    const lib = libraryGroups.find((entry) => entry.id === Number(linkId));
    if (!lib) return;
    onChange([...groups, libraryGroupToDraft(lib)]);
    setLinkId("");
  };

  // Ocultar o volver a mostrar una opción de la biblioteca SOLO en
  // este platillo: las visibles conservan su borrador (precio
  // ajustado incluido) y el orden siempre es el de la biblioteca.
  const setOptionHidden = (index: number, name: string, hidden: boolean) => {
    const draft = groups[index];
    if (!draft || draft.libraryGroupId === null) return;
    const lib = libraryGroups.find(
      (entry) => entry.id === draft.libraryGroupId,
    );
    if (!lib) return;
    const hiddenSet = new Set(draft.hiddenOptions);
    if (hidden) hiddenSet.add(name);
    else hiddenSet.delete(name);
    const byName = new Map(
      draft.options.map((option) => [option.name.trim(), option]),
    );
    const options = lib.group.options
      .filter((option) => !hiddenSet.has(option.name))
      .map(
        (option) =>
          byName.get(option.name) ?? {
            name: option.name,
            cents: option.cents > 0 ? (option.cents / 100).toFixed(2) : "",
          },
      );
    setGroup(index, {
      ...draft,
      options,
      hiddenOptions: lib.group.options
        .map((option) => option.name)
        .filter((optionName) => hiddenSet.has(optionName)),
      defaults:
        draft.defaults === null
          ? null
          : draft.defaults.filter((optionName) => !hiddenSet.has(optionName)),
    });
  };

  const applySharedToAll = useMutation({
    mutationFn: (args: {
      index: number;
      lib: LibraryGroupData;
      draft: ChoiceGroupDraft;
    }) =>
      api.updateModifierGroup({
        staffToken,
        draft: draft || undefined,
        id: args.lib.id,
        internalName: args.lib.internalName,
        title: args.draft.group.trim(),
        description: args.lib.description,
        group: savedGroupDef(args.draft),
      }),
    onSuccess: (data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["modifier-groups"] });
      void queryClient.invalidateQueries({ queryKey: ["menu"] });
      if (draft) {
        void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
        void queryClient.invalidateQueries({
          queryKey: ["menu-draft-state"],
        });
      }
      // El grupo de este platillo se reconstruye con la definición
      // nueva y los ajustes que ESTE platillo ya traía encima.
      const current = groups[variables.index];
      if (current) {
        const previousOverride = draftLibraryOverride(
          current,
          variables.lib,
        );
        setGroup(
          variables.index,
          draftWithOverride(data.group, previousOverride),
        );
      }
      setSharedEdit(null);
      setSharedError("");
    },
    onError: (err) =>
      setSharedError(
        err instanceof Error &&
          !/foreign key|sqlite|constraint failed/i.test(err.message)
          ? terr(err.message)
          : t("No se pudo guardar el grupo compartido."),
      ),
  });

  const saveGroupToLibrary = useMutation({
    mutationFn: (args: { index: number; internalName: string }) => {
      const groupDraft = groups[args.index];
      if (!groupDraft) throw new Error("El grupo ya no está.");
      return api.createModifierGroup({
        staffToken,
        draft: draft || undefined,
        internalName: args.internalName,
        title: groupDraft.group.trim(),
        description: "",
        group: savedGroupDef(groupDraft),
      });
    },
    onSuccess: (data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["modifier-groups"] });
      if (draft) {
        void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
        void queryClient.invalidateQueries({
          queryKey: ["menu-draft-state"],
        });
      }
      const current = groups[variables.index];
      if (current) {
        setGroup(variables.index, {
          ...current,
          libraryGroupId: data.group.id,
          libraryInternalName: data.group.internalName,
          hiddenOptions: [],
        });
      }
      setSaveLibIndex(null);
      setSaveLibError("");
    },
    onError: (err) =>
      setSaveLibError(
        err instanceof Error &&
          !/foreign key|sqlite|constraint failed/i.test(err.message)
          ? terr(err.message)
          : t("No se pudo guardar el grupo en la biblioteca."),
      ),
  });

  const setGroup = (index: number, next: ChoiceGroupDraft) =>
    onChange(groups.map((group, i) => (i === index ? next : group)));

  const addOption = (index: number) => {
    const text = (newOption[index] ?? "").trim();
    if (!text) return;
    const group = groups[index];
    if (!group) return;
    setGroup(index, {
      ...group,
      options: [...group.options, { name: text, cents: "" }],
    });
    setNewOption({ ...newOption, [index]: "" });
  };

  const smallButton =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] font-bold disabled:opacity-40";

  return (
    <div>
      {!bare ? (
        <>
          <p className="text-sm font-semibold">{t("Opciones del platillo")}</p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {t("Los grupos que el cliente elige en la ficha: la carne, la salsa, la verdura… De cada grupo elige una opción (la primera queda marcada y puede cambiarla). Un grupo puede ser OPCIONAL (el cliente lo puede dejar vacío), de VARIAS opciones a la vez, y cada opción puede llevar un costo extra que se suma al precio. Los grupos de varias pueden pedir un MÍNIMO y un MÁXIMO de selecciones, permitir REPETIR una opción con cantidad, traer selecciones ya marcadas e incluir las primeras selecciones GRATIS. Sin grupos, el platillo se agrega tal cual.")}
          </p>
        </>
      ) : null}

      {!bare && copySources.length > 0 ? (
        <div className="mt-3 rounded-lg bg-[var(--space-surface-alt)] p-3">
          <label htmlFor={idPrefix + "-copy"} className="block text-sm font-semibold">
            {t("Copiar las opciones de otro platillo")}
          </label>
          <div className="mt-1.5 flex gap-2">
            <select
              id={idPrefix + "-copy"}
              value={copyId}
              onChange={(event) => {
                setCopyId(event.target.value);
                setConfirmCopy(false);
              }}
              className="min-h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-white px-2 outline-none focus:ring-2 focus:ring-black"
            >
              <option value="">{t("Elige un platillo…")}</option>
              {copySources.map((item) => (
                <option key={item.id} value={item.id}>
                  {tx(item.name)} (
                  {item.choices.map((choice) => tx(choice.group)).join(", ")})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!copyId}
              onClick={() => {
                if (groups.length > 0) setConfirmCopy(true);
                else applyCopy();
              }}
              className="min-h-10 shrink-0 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              {t("Copiar")}
            </button>
          </div>
          {confirmCopy ? (
            <div className="mt-2">
              <p className="text-sm font-semibold">
                {t("Esto reemplaza los grupos que ya tienes en este platillo.")}
              </p>
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  onClick={applyCopy}
                  className="min-h-9 flex-1 rounded-lg bg-[#b02a12] px-3 text-sm font-semibold text-white"
                >
                  {t("Sí, reemplazar")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCopy(false)}
                  className="min-h-9 rounded-lg bg-white px-3 text-sm font-semibold"
                >
                  {t("Cancelar")}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {!bare && libraryGroups.length > 0 ? (
        <div className="mt-3 rounded-lg bg-[var(--space-surface-alt)] p-3">
          <label
            htmlFor={idPrefix + "-link"}
            className="block text-sm font-semibold"
          >
            {t("Vincular un grupo de la biblioteca")}
          </label>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {t("Un grupo vinculado se edita en un solo lugar (la biblioteca) y el cambio llega a todos los platillos que lo usan. Aquí solo le pones los ajustes propios de este platillo.")}
          </p>
          <div className="mt-1.5 flex gap-2">
            <select
              id={idPrefix + "-link"}
              value={linkId}
              onChange={(event) => setLinkId(event.target.value)}
              className="min-h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-white px-2 outline-none focus:ring-2 focus:ring-black"
            >
              <option value="">{t("Elige un grupo…")}</option>
              {libraryGroups
                .filter(
                  (lib) =>
                    !groups.some(
                      (group) => group.libraryGroupId === lib.id,
                    ),
                )
                .map((lib) => (
                  <option key={lib.id} value={lib.id}>
                    {lib.internalName} — {tx(lib.title)} (
                    {lib.group.options.map((option) => tx(option.name)).join(", ")})
                  </option>
                ))}
            </select>
            <button
              type="button"
              disabled={!linkId}
              onClick={applyLink}
              className="min-h-10 shrink-0 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              {t("Vincular")}
            </button>
          </div>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("Este platillo no tiene grupos de opciones: el cliente lo agrega tal cual.")}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {groups.map((group, groupIndex) => {
            const groupName = group.group.trim() || String(groupIndex + 1);
            const linked = !bare && group.libraryGroupId !== null;
            const linkedLib = linked
              ? libraryGroups.find(
                  (entry) => entry.id === group.libraryGroupId,
                )
              : undefined;
            return (
              <div
                key={groupIndex}
                className="rounded-lg border border-[var(--border)] p-3"
              >
                <div className="flex items-center gap-2">
                  <label
                    className="sr-only"
                    htmlFor={idPrefix + "-group-" + groupIndex}
                  >
                    {t("Nombre del grupo {n}", { n: groupIndex + 1 })}
                  </label>
                  <input
                    id={idPrefix + "-group-" + groupIndex}
                    value={group.group}
                    onChange={(event) =>
                      setGroup(groupIndex, {
                        ...group,
                        group: event.target.value,
                      })
                    }
                    placeholder={t("Ej. Carne")}
                    className="min-h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] px-2 font-semibold outline-none placeholder:font-normal placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
                  />
                  <button
                    type="button"
                    aria-label={t("Subir el grupo «{name}»", { name: groupName })}
                    disabled={groupIndex === 0}
                    onClick={() =>
                      onChange(moveInList(groups, groupIndex, groupIndex - 1))
                    }
                    className={smallButton}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={t("Bajar el grupo «{name}»", { name: groupName })}
                    disabled={groupIndex === groups.length - 1}
                    onClick={() =>
                      onChange(moveInList(groups, groupIndex, groupIndex + 1))
                    }
                    className={smallButton}
                  >
                    ↓
                  </button>
                  {!bare ? (
                    <button
                      type="button"
                      onClick={() =>
                        onChange(groups.filter((_, i) => i !== groupIndex))
                      }
                      className="min-h-9 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold text-[#b02a12]"
                    >
                      {t("Quitar grupo")}
                    </button>
                  ) : null}
                </div>

                {linked ? (
                  <div className="mt-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-bold text-[#b02a12]">
                        {t("De la biblioteca · {name}", {
                          name: group.libraryInternalName ?? "",
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!linkedLib) return;
                          setSharedError("");
                          setSharedEdit({
                            index: groupIndex,
                            draft: {
                              ...libraryGroupToDraft(linkedLib),
                              libraryGroupId: null,
                              libraryInternalName: null,
                              hiddenOptions: [],
                            },
                          });
                        }}
                        className="min-h-8 rounded-full bg-black px-3 text-xs font-semibold text-white"
                      >
                        {t("Editar el original…")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmUnlink(groupIndex)}
                        className="min-h-8 rounded-full bg-[var(--space-surface-alt)] px-3 text-xs font-semibold"
                      >
                        {t("Desvincular")}
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-[var(--dim)]">
                      {t("Las opciones y su orden se editan en el original (la biblioteca). Aquí ajustas solo este platillo: el título, las reglas, el costo extra de cada opción y qué opciones se ocultan aquí.")}
                    </p>
                    {confirmUnlink === groupIndex ? (
                      <div className="mt-2 rounded-lg bg-[var(--space-surface-alt)] p-2.5">
                        <p className="text-sm font-semibold">
                          {t("Al desvincular, este platillo se queda con una copia propia del grupo tal como se ve aquí; las opciones ocultas no vuelven, y el original de la biblioteca no cambia.")}
                        </p>
                        <div className="mt-1.5 flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setGroup(groupIndex, {
                                ...group,
                                libraryGroupId: null,
                                libraryInternalName: null,
                                hiddenOptions: [],
                              });
                              setConfirmUnlink(null);
                            }}
                            className="min-h-9 flex-1 rounded-lg bg-[#b02a12] px-3 text-sm font-semibold text-white"
                          >
                            {t("Sí, desvincular")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmUnlink(null)}
                            className="min-h-9 rounded-lg bg-white px-3 text-sm font-semibold"
                          >
                            {t("Cancelar")}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--dim)]">
                      {t("¿Debe elegir?")}
                    </span>
                    <button
                      type="button"
                      aria-pressed={group.required}
                      onClick={() =>
                        setGroup(groupIndex, { ...group, required: true })
                      }
                      className={
                        "min-h-8 rounded-full px-3 text-xs font-semibold " +
                        (group.required
                          ? "bg-black text-white"
                          : "bg-[var(--space-surface-alt)]")
                      }
                    >
                      {t("Obligatorio")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={!group.required}
                      onClick={() =>
                        setGroup(groupIndex, { ...group, required: false })
                      }
                      className={
                        "min-h-8 rounded-full px-3 text-xs font-semibold " +
                        (!group.required
                          ? "bg-black text-white"
                          : "bg-[var(--space-surface-alt)]")
                      }
                    >
                      {t("Opcional")}
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--dim)]">
                      {t("¿Cuántas puede marcar?")}
                    </span>
                    <button
                      type="button"
                      aria-pressed={!group.multi}
                      onClick={() =>
                        setGroup(groupIndex, { ...group, multi: false })
                      }
                      className={
                        "min-h-8 rounded-full px-3 text-xs font-semibold " +
                        (!group.multi
                          ? "bg-black text-white"
                          : "bg-[var(--space-surface-alt)]")
                      }
                    >
                      {t("Una opción")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={group.multi}
                      onClick={() =>
                        setGroup(groupIndex, { ...group, multi: true })
                      }
                      className={
                        "min-h-8 rounded-full px-3 text-xs font-semibold " +
                        (group.multi
                          ? "bg-black text-white"
                          : "bg-[var(--space-surface-alt)]")
                      }
                    >
                      {t("Varias opciones")}
                    </button>
                  </div>
                </div>

                {group.multi ? (
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--dim)]">
                        {t("¿Cuántas debe elegir?")}
                      </span>
                      <label
                        className="sr-only"
                        htmlFor={idPrefix + "-min-" + groupIndex}
                      >
                        {t("Mínimo del grupo «{name}»", { name: groupName })}
                      </label>
                      <input
                        id={idPrefix + "-min-" + groupIndex}
                        value={group.min}
                        inputMode="numeric"
                        placeholder={t("Mín.")}
                        onChange={(event) =>
                          setGroup(groupIndex, {
                            ...group,
                            min: event.target.value,
                          })
                        }
                        className="min-h-8 w-14 rounded-lg border border-[var(--border)] px-2 text-sm outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
                      />
                      <label
                        className="sr-only"
                        htmlFor={idPrefix + "-max-" + groupIndex}
                      >
                        {t("Máximo del grupo «{name}»", { name: groupName })}
                      </label>
                      <input
                        id={idPrefix + "-max-" + groupIndex}
                        value={group.max}
                        inputMode="numeric"
                        placeholder={t("Máx.")}
                        onChange={(event) =>
                          setGroup(groupIndex, {
                            ...group,
                            max: event.target.value,
                          })
                        }
                        className="min-h-8 w-14 rounded-lg border border-[var(--border)] px-2 text-sm outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--dim)]">
                        {t("¿Puede repetir una opción?")}
                      </span>
                      <button
                        type="button"
                        aria-pressed={!group.repeat}
                        onClick={() =>
                          setGroup(groupIndex, { ...group, repeat: false })
                        }
                        className={
                          "min-h-8 rounded-full px-3 text-xs font-semibold " +
                          (!group.repeat
                            ? "bg-black text-white"
                            : "bg-[var(--space-surface-alt)]")
                        }
                      >
                        {t("No")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={group.repeat}
                        onClick={() =>
                          setGroup(groupIndex, {
                            ...group,
                            repeat: true,
                            maxPerOption: group.maxPerOption || "5",
                          })
                        }
                        className={
                          "min-h-8 rounded-full px-3 text-xs font-semibold " +
                          (group.repeat
                            ? "bg-black text-white"
                            : "bg-[var(--space-surface-alt)]")
                        }
                      >
                        {t("Sí")}
                      </button>
                      {group.repeat ? (
                        <>
                          <span className="text-xs font-semibold text-[var(--dim)]">
                            {t("Máximo por opción")}
                          </span>
                          <label
                            className="sr-only"
                            htmlFor={idPrefix + "-maxper-" + groupIndex}
                          >
                            {t("Máximo por opción del grupo «{name}»", {
                              name: groupName,
                            })}
                          </label>
                          <input
                            id={idPrefix + "-maxper-" + groupIndex}
                            value={group.maxPerOption}
                            inputMode="numeric"
                            placeholder="5"
                            onChange={(event) =>
                              setGroup(groupIndex, {
                                ...group,
                                maxPerOption: event.target.value,
                              })
                            }
                            className="min-h-8 w-14 rounded-lg border border-[var(--border)] px-2 text-sm outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
                          />
                        </>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--dim)]">
                        {t("¿Cuántas van incluidas gratis?")}
                      </span>
                      <label
                        className="sr-only"
                        htmlFor={idPrefix + "-free-" + groupIndex}
                      >
                        {t("Incluidas gratis del grupo «{name}»", {
                          name: groupName,
                        })}
                      </label>
                      <input
                        id={idPrefix + "-free-" + groupIndex}
                        value={group.freeIncluded}
                        inputMode="numeric"
                        placeholder="0"
                        onChange={(event) =>
                          setGroup(groupIndex, {
                            ...group,
                            freeIncluded: event.target.value,
                          })
                        }
                        className="min-h-8 w-14 rounded-lg border border-[var(--border)] px-2 text-sm outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
                      />
                    </div>
                  </div>
                ) : null}

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-[var(--dim)]">
                    {t("¿Qué arranca marcado?")}
                  </span>
                  {group.multi ? (
                    group.options
                      .filter((option) => option.name.trim())
                      .map((option) => {
                        const marked = (group.defaults ?? []).includes(
                          option.name.trim(),
                        );
                        return (
                          <button
                            key={option.name}
                            type="button"
                            aria-pressed={marked}
                            aria-label={t(
                              "Selección predeterminada de «{name}»",
                              { name: option.name.trim() },
                            )}
                            onClick={() => {
                              const current = group.defaults ?? [];
                              const name = option.name.trim();
                              setGroup(groupIndex, {
                                ...group,
                                defaults: marked
                                  ? current.filter((value) => value !== name)
                                  : [...current, name],
                              });
                            }}
                            className={
                              "min-h-8 rounded-full px-3 text-xs font-semibold " +
                              (marked
                                ? "bg-black text-white"
                                : "bg-[var(--space-surface-alt)]")
                            }
                          >
                            {option.name.trim()}
                          </button>
                        );
                      })
                  ) : (
                    <>
                      <label
                        className="sr-only"
                        htmlFor={idPrefix + "-default-" + groupIndex}
                      >
                        {t("Selección predeterminada del grupo «{name}»", {
                          name: groupName,
                        })}
                      </label>
                      <select
                        id={idPrefix + "-default-" + groupIndex}
                        value={
                          group.defaults === null
                            ? "__auto"
                            : group.defaults.length === 0
                              ? "__none"
                              : (group.defaults[0] ?? "__none")
                        }
                        onChange={(event) => {
                          const value = event.target.value;
                          setGroup(groupIndex, {
                            ...group,
                            defaults:
                              value === "__auto"
                                ? null
                                : value === "__none"
                                  ? []
                                  : [value],
                          });
                        }}
                        className="min-h-8 max-w-full rounded-lg border border-[var(--border)] bg-white px-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-black"
                      >
                        <option value="__auto">
                          {t("Automático: la primera opción")}
                        </option>
                        <option value="__none">{t("Ninguna")}</option>
                        {group.options
                          .filter((option) => option.name.trim())
                          .map((option) => (
                            <option
                              key={option.name}
                              value={option.name.trim()}
                            >
                              {option.name.trim()}
                            </option>
                          ))}
                      </select>
                    </>
                  )}
                </div>

                <div className="mt-2 space-y-2">
                  {group.options.map((option, optionIndex) => (
                    <div key={optionIndex} className="flex items-center gap-2">
                      <label
                        className="sr-only"
                        htmlFor={
                          idPrefix + "-option-" + groupIndex + "-" + optionIndex
                        }
                      >
                        {t("Opción {n} del grupo «{name}»", {
                          n: optionIndex + 1,
                          name: groupName,
                        })}
                      </label>
                      <input
                        id={
                          idPrefix + "-option-" + groupIndex + "-" + optionIndex
                        }
                        value={option.name}
                        disabled={linked}
                        onChange={(event) =>
                          setGroup(groupIndex, {
                            ...group,
                            options: group.options.map((current, i) =>
                              i === optionIndex
                                ? { ...current, name: event.target.value }
                                : current,
                            ),
                          })
                        }
                        className="min-h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] px-2 outline-none focus:ring-2 focus:ring-black disabled:bg-[var(--space-surface-alt)] disabled:text-[var(--dim)]"
                      />
                      <label
                        className="sr-only"
                        htmlFor={
                          idPrefix + "-cost-" + groupIndex + "-" + optionIndex
                        }
                      >
                        {t("Costo extra de «{name}» en dólares", {
                          name: option.name,
                        })}
                      </label>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="text-xs font-semibold text-[var(--dim)]">
                          +$
                        </span>
                        <input
                          id={
                            idPrefix + "-cost-" + groupIndex + "-" + optionIndex
                          }
                          value={option.cents}
                          inputMode="decimal"
                          placeholder="0.00"
                          onChange={(event) =>
                            setGroup(groupIndex, {
                              ...group,
                              options: group.options.map((current, i) =>
                                i === optionIndex
                                  ? { ...current, cents: event.target.value }
                                  : current,
                              ),
                            })
                          }
                          className="min-h-10 w-20 rounded-lg border border-[var(--border)] px-2 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
                        />
                      </div>
                      <button
                        type="button"
                        aria-label={t("Subir la opción «{name}»", { name: option.name })}
                        disabled={linked || optionIndex === 0}
                        onClick={() =>
                          setGroup(groupIndex, {
                            ...group,
                            options: moveInList(
                              group.options,
                              optionIndex,
                              optionIndex - 1,
                            ),
                          })
                        }
                        className={smallButton}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={t("Bajar la opción «{name}»", { name: option.name })}
                        disabled={
                          linked || optionIndex === group.options.length - 1
                        }
                        onClick={() =>
                          setGroup(groupIndex, {
                            ...group,
                            options: moveInList(
                              group.options,
                              optionIndex,
                              optionIndex + 1,
                            ),
                          })
                        }
                        className={smallButton}
                      >
                        ↓
                      </button>
                      {linked ? (
                        <button
                          type="button"
                          aria-label={t("Ocultar la opción «{name}» en este platillo", { name: option.name })}
                          onClick={() =>
                            setOptionHidden(
                              groupIndex,
                              option.name.trim(),
                              true,
                            )
                          }
                          className="min-h-9 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3 text-xs font-semibold"
                        >
                          {t("Ocultar")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={t("Quitar la opción «{name}»", { name: option.name })}
                          onClick={() =>
                            setGroup(groupIndex, {
                              ...group,
                              options: group.options.filter(
                                (_, i) => i !== optionIndex,
                              ),
                            })
                          }
                          className={smallButton}
                        >
                          −
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {linked && group.hiddenOptions.length > 0 ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--dim)]">
                      {t("Ocultas en este platillo:")}
                    </span>
                    {group.hiddenOptions.map((name) => (
                      <span
                        key={name}
                        className="flex items-center gap-1.5 rounded-full bg-[var(--space-surface-alt)] py-1 pl-3 pr-1.5 text-xs font-semibold"
                      >
                        {tx(name)}
                        <button
                          type="button"
                          aria-label={t("Mostrar la opción «{name}» en este platillo", { name })}
                          onClick={() =>
                            setOptionHidden(groupIndex, name, false)
                          }
                          className="rounded-full bg-white px-2 py-0.5 text-xs font-bold"
                        >
                          {t("Mostrar")}
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}

                {!linked ? (
                <div className="mt-2 flex items-center gap-2">
                  <label
                    className="sr-only"
                    htmlFor={idPrefix + "-new-option-" + groupIndex}
                  >
                    {t("Nueva opción del grupo «{name}»", { name: groupName })}
                  </label>
                  <input
                    id={idPrefix + "-new-option-" + groupIndex}
                    value={newOption[groupIndex] ?? ""}
                    onChange={(event) =>
                      setNewOption({
                        ...newOption,
                        [groupIndex]: event.target.value,
                      })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addOption(groupIndex);
                      }
                    }}
                    placeholder={t("Ej. Al pastor")}
                    className="min-h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] px-2 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
                  />
                  <button
                    type="button"
                    disabled={!(newOption[groupIndex] ?? "").trim()}
                    onClick={() => addOption(groupIndex)}
                    className="min-h-9 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
                  >
                    {t("+ Agregar opción")}
                  </button>
                </div>
                ) : null}

                {!bare && !linked ? (
                  <div className="mt-3 border-t border-[var(--border)] pt-2.5">
                    {saveLibIndex === groupIndex ? (
                      <div>
                        <label
                          htmlFor={idPrefix + "-libname-" + groupIndex}
                          className="block text-xs font-semibold text-[var(--dim)]"
                        >
                          {t("Nombre interno en la biblioteca")}
                        </label>
                        <div className="mt-1 flex gap-2">
                          <input
                            id={idPrefix + "-libname-" + groupIndex}
                            value={saveLibName}
                            onChange={(event) =>
                              setSaveLibName(event.target.value)
                            }
                            placeholder={t("Ej. Carnes base")}
                            className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--border)] px-2 text-sm outline-none focus:ring-2 focus:ring-black"
                          />
                          <button
                            type="button"
                            disabled={
                              !saveLibName.trim() ||
                              saveGroupToLibrary.isPending
                            }
                            onClick={() => {
                              setSaveLibError("");
                              saveGroupToLibrary.mutate({
                                index: groupIndex,
                                internalName: saveLibName.trim(),
                              });
                            }}
                            className="min-h-9 shrink-0 rounded-full bg-black px-3.5 text-sm font-semibold text-white disabled:opacity-40"
                          >
                            {t("Guardar")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSaveLibIndex(null)}
                            className="min-h-9 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
                          >
                            {t("Cancelar")}
                          </button>
                        </div>
                        {saveLibError ? (
                          <p className="mt-1.5 text-sm font-semibold text-[#b02a12]">
                            {saveLibError}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSaveLibError("");
                          setSaveLibName(group.group.trim());
                          setSaveLibIndex(groupIndex);
                        }}
                        className="min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold"
                      >
                        {t("Guardar en la biblioteca")}
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {sharedEdit && !bare
        ? (() => {
            const current = groups[sharedEdit.index];
            const lib =
              current && current.libraryGroupId !== null
                ? libraryGroups.find(
                    (entry) => entry.id === current.libraryGroupId,
                  )
                : undefined;
            return (
              <div className="mt-3 rounded-xl border-2 border-black p-3">
                <p className="text-sm font-bold">
                  {t("Editar el grupo compartido «{name}»", {
                    name: lib?.internalName ?? "",
                  })}
                </p>
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  {t("Esto es el ORIGINAL de la biblioteca. Lo que cambies aquí no se aplica hasta que elijas una de las dos salidas de abajo.")}
                </p>
                <div className="mt-2">
                  <AdminChoiceGroupsEditor
                    bare
                    groups={[sharedEdit.draft]}
                    onChange={(next) =>
                      setSharedEdit({
                        index: sharedEdit.index,
                        draft: next[0] ?? sharedEdit.draft,
                      })
                    }
                    copySources={[]}
                    idPrefix={idPrefix + "-shared"}
                  />
                </div>
                {lib ? (
                  <p className="mt-2 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm">
                    {lib.linkedItems.length === 1
                      ? t("Este grupo lo usa 1 platillo: {names}.", {
                          names: lib.linkedItems
                            .map((entry) => entry.itemName)
                            .join(", "),
                        })
                      : t("Este grupo lo usan {n} platillos: {names}.", {
                          n: lib.linkedItems.length,
                          names: lib.linkedItems
                            .map((entry) => entry.itemName)
                            .join(", "),
                        })}{" "}
                    {t("Con «Aplicar a todos» el cambio llega a cada uno, conservando los ajustes propios de cada platillo.")}
                  </p>
                ) : null}
                {sharedError ? (
                  <p className="mt-2 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]" role="alert">
                    {sharedError}
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!lib || applySharedToAll.isPending}
                    onClick={() => {
                      if (!lib) return;
                      setSharedError("");
                      applySharedToAll.mutate({
                        index: sharedEdit.index,
                        lib,
                        draft: sharedEdit.draft,
                      });
                    }}
                    className="min-h-10 flex-1 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    {t("Aplicar a todos")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGroup(sharedEdit.index, {
                        ...sharedEdit.draft,
                        libraryGroupId: null,
                        libraryInternalName: null,
                        hiddenOptions: [],
                      });
                      setSharedEdit(null);
                    }}
                    className="min-h-10 flex-1 rounded-full bg-[var(--space-surface-alt)] px-4 text-sm font-semibold"
                  >
                    {t("Guardar como copia solo en este platillo")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSharedEdit(null)}
                    className="min-h-10 rounded-full bg-[var(--space-surface-alt)] px-4 text-sm font-semibold"
                  >
                    {t("Cancelar")}
                  </button>
                </div>
              </div>
            );
          })()
        : null}

      {!bare ? (
        <button
          type="button"
          onClick={() => onChange([...groups, emptyChoiceGroupDraft()])}
          className="mt-3 min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold"
        >
          {t("+ Agregar grupo")}
        </button>
      ) : null}
    </div>
  );
}

// Recorte de la foto del platillo a CUADRADO antes de subirla
// (Etapa 3): el dueño encuadra la foto arrastrándola dentro del
// visor cuadrado y acercándola con el control de zoom; al
// confirmar, el recorte se dibuja en un lienzo de 1000 × 1000 y
// ese archivo sube por el camino de siempre (la optimización de
// exhibición del servidor no cambia). La foto sigue siendo
// cuadrada completa, como manda la regla de las fotos del menú.
function AdminPhotoCropper({
  file,
  onConfirm,
  onCancel,
}: {
  file: File;
  onConfirm: (file: File) => void;
  onCancel: () => void;
}) {
  const { t } = useLang();
  const VIEW = 280;
  const [url, setUrl] = useState("");
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
  } | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  const baseScale = natural
    ? Math.max(VIEW / natural.w, VIEW / natural.h)
    : 1;
  const scale = baseScale * zoom;
  const dispW = natural ? natural.w * scale : VIEW;
  const dispH = natural ? natural.h * scale : VIEW;
  const clamp = (x: number, y: number) => ({
    x: Math.min(0, Math.max(VIEW - dispW, x)),
    y: Math.min(0, Math.max(VIEW - dispH, y)),
  });
  const confirm = () => {
    if (!natural || !url) return;
    const img = new Image();
    img.onload = () => {
      const side = VIEW / scale;
      const canvas = document.createElement("canvas");
      canvas.width = 1000;
      canvas.height = 1000;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(
        img,
        -offset.x / scale,
        -offset.y / scale,
        side,
        side,
        0,
        0,
        1000,
        1000,
      );
      canvas.toBlob(
        (blob) => {
          if (blob) {
            onConfirm(
              new File([blob], "foto-recortada.jpg", {
                type: "image/jpeg",
              }),
            );
          }
        },
        "image/jpeg",
        0.92,
      );
    };
    img.src = url;
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-label={t("Encuadra la foto")}
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl">
        <h4 className="font-bold">{t("Encuadra la foto")}</h4>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          {t("Arrastra la foto para centrar el platillo: la foto del menú es cuadrada y así se verá.")}
        </p>
        <div
          className="relative mx-auto mt-3 touch-none overflow-hidden rounded-xl bg-[#f7f5f1] ring-1 ring-black/10"
          style={{ width: VIEW, height: VIEW }}
          onPointerDown={(event) => {
            dragRef.current = {
              startX: event.clientX,
              startY: event.clientY,
              baseX: offset.x,
              baseY: offset.y,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag) return;
            setOffset(
              clamp(
                drag.baseX + (event.clientX - drag.startX),
                drag.baseY + (event.clientY - drag.startY),
              ),
            );
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
        >
          {url ? (
            <img
              src={url}
              alt={t("Foto por recortar")}
              draggable={false}
              onLoad={(event) => {
                const target = event.currentTarget;
                const w = target.naturalWidth;
                const h = target.naturalHeight;
                setNatural({ w, h });
                const s = Math.max(VIEW / w, VIEW / h);
                setOffset({
                  x: (VIEW - w * s) / 2,
                  y: (VIEW - h * s) / 2,
                });
                setZoom(1);
              }}
              className="absolute left-0 top-0 max-w-none select-none"
              style={{
                width: dispW,
                height: dispH,
                transform:
                  "translate(" + offset.x + "px, " + offset.y + "px)",
              }}
            />
          ) : null}
        </div>
        <label htmlFor="admin-crop-zoom" className="mt-3 block text-sm font-semibold">
          {t("Acercamiento")}
        </label>
        <input
          id="admin-crop-zoom"
          type="range"
          min={1}
          max={3}
          step={0.01}
          value={zoom}
          onChange={(event) => {
            const nextZoom = Number(event.target.value);
            setZoom(nextZoom);
            if (natural) {
              const s = baseScale * nextZoom;
              const w = natural.w * s;
              const h = natural.h * s;
              setOffset((current) => ({
                x: Math.min(0, Math.max(VIEW - w, current.x)),
                y: Math.min(0, Math.max(VIEW - h, current.y)),
              }));
            }
          }}
          className="mt-1 w-full"
        />
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 flex-1 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
          >
            {t("Cancelar")}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={!natural}
            className="min-h-11 flex-1 rounded-full bg-black px-4 font-semibold text-white disabled:opacity-40"
          >
            {t("Usar esta foto")}
          </button>
        </div>
      </div>
    </div>
  );
}

function AdminItemEditor({
  item,
  categories,
  allItems,
  onClose,
  onNotice,
  draft = false,
}: {
  item: MenuItemData;
  // Modo borrador (Etapa 4): guardar, fotos y eliminar escriben
  // en el BORRADOR. La disponibilidad por sucursal NO: se sigue
  // aplicando al momento sobre el menú en vivo, y en un platillo
  // que aún no se publica queda deshabilitada.
  draft?: boolean;
  categories: string[];
  // Todos los platillos del menú: las fuentes de «Copiar las
  // opciones de otro platillo» (los que ya tienen grupos).
  allItems: MenuItemData[];
  onClose: () => void;
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState(item.category);
  // Opciones del selector de categoría: las secciones del Portal,
  // en su orden. Si el platillo trae una categoría que no está en
  // la tabla (de antes de que hubiera secciones), va primero en la
  // lista para que guardar el platillo no se la cambie sola.
  const categoryOptions = categories.includes(item.category)
    ? categories
    : [item.category, ...categories];
  const [description, setDescription] = useState(item.description);
  const [available, setAvailable] = useState(item.available);
  // Grupos de elección del platillo (el editor de opciones): se
  // editan aquí y se guardan completos con «Guardar cambios».
  const [choiceGroups, setChoiceGroups] = useState<ChoiceGroupDraft[]>(
    () => item.choices.map((choice) => choiceToDraft(choice)),
  );
  // La biblioteca de grupos compartidos (Etapa 2): alimenta el
  // «Vincular» del editor y el cálculo de ajustes por platillo.
  const libraryQuery = useQuery({
    queryKey: ["modifier-groups", draft ? "draft" : "live"],
    queryFn: () =>
      api.listModifierGroups({ staffToken, draft: draft || undefined }),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  const libraryGroups = useMemo(
    () => libraryQuery.data?.groups ?? [],
    [libraryQuery.data],
  );
  // Sucursales donde el platillo está apagado solo ahí; se guarda al
  // momento con su propio interruptor, sin esperar a «Guardar cambios».
  const [branchOff, setBranchOff] = useState<string[]>(item.unavailableBranches);
  // Un platillo que nació en el borrador aún no existe en el menú
  // en vivo: su disponibilidad por sucursal se ajusta al publicar.
  const unpublishedDraftItem = draft && item.id < 0;
  // Opciones (carnes y demás) apagadas solo en una sucursal; igual que
  // la disponibilidad por sucursal, cada interruptor se guarda al
  // momento sin esperar a «Guardar cambios».
  const [optionOff, setOptionOff] = useState(item.unavailableOptions ?? []);
  const optionGroups = optionGroupsForItem(item);
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      item.variants.map((variant) => [
        variant.label,
        (variant.cents / 100).toFixed(2),
      ]),
    ),
  );
  // ---------- Artículo profesional (Etapa 3) ----------
  // Las capas de precio salen del platillo público; los datos
  // PRIVADOS y las traducciones crudas llegan de la acción de
  // administrador getMenuItemAdminDetails (el menú público jamás
  // trae el costo, el código interno ni la preparación).
  const priceTextsFrom = (map?: Record<string, number>) =>
    Object.fromEntries(
      item.variants.map((variant) => [
        variant.label,
        map?.[variant.label] != null
          ? ((map[variant.label] as number) / 100).toFixed(2)
          : "",
      ]),
    );
  const [branchPriceTexts, setBranchPriceTexts] = useState<
    Record<string, Record<string, string>>
  >(() =>
    Object.fromEntries(
      BRANCHES.map((branch) => [
        branch,
        priceTextsFrom(item.branchPrices?.[branch]),
      ]),
    ),
  );
  const [pickupPriceTexts, setPickupPriceTexts] = useState(() =>
    priceTextsFrom(item.fulfillmentPrices?.pickup),
  );
  const [deliveryPriceTexts, setDeliveryPriceTexts] = useState(() =>
    priceTextsFrom(item.fulfillmentPrices?.delivery),
  );
  const [promoPriceTexts, setPromoPriceTexts] = useState(() =>
    priceTextsFrom(item.promoPrice?.variants),
  );
  const [promoStart, setPromoStart] = useState("");
  const [promoEnd, setPromoEnd] = useState("");
  const [nameEs, setNameEs] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [descriptionEs, setDescriptionEs] = useState("");
  const [descriptionEn, setDescriptionEn] = useState("");
  const [costText, setCostText] = useState("");
  const [internalCode, setInternalCode] = useState("");
  const [orderLimitText, setOrderLimitText] = useState(
    item.orderLimit != null ? String(item.orderLimit) : "",
  );
  const [prepMinutesText, setPrepMinutesText] = useState("");
  const [detailsLoaded, setDetailsLoaded] = useState(false);
  const detailsQuery = useQuery({
    queryKey: ["menu-item-admin-details", item.id, draft ? "draft" : "live"],
    queryFn: () =>
      api.getMenuItemAdminDetails({
        staffToken,
        id: item.id,
        draft: draft || undefined,
      }),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  useEffect(() => {
    const details = detailsQuery.data;
    if (!details || detailsLoaded) return;
    setNameEs(details.nameEs);
    setNameEn(details.nameEn);
    setDescriptionEs(details.descriptionEs);
    setDescriptionEn(details.descriptionEn);
    setCostText(
      details.costCents != null
        ? (details.costCents / 100).toFixed(2)
        : "",
    );
    setInternalCode(details.internalCode);
    setPrepMinutesText(
      details.prepMinutes != null ? String(details.prepMinutes) : "",
    );
    setPromoStart(details.promoStartsAtLocal);
    setPromoEnd(details.promoEndsAtLocal);
    setDetailsLoaded(true);
  }, [detailsQuery.data, detailsLoaded]);
  // La foto principal pasa primero por el recorte a cuadrado.
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const invalidateMenu = () => {
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
    if (draft) {
      void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
      void queryClient.invalidateQueries({
        queryKey: ["menu-draft-state"],
      });
    }
  };
  const showError = (err: unknown, fallback: string) =>
    // Nunca el error crudo de la base frente al dueño (un
    // «FOREIGN KEY constraint failed» llegó a verse en vivo): si
    // el mensaje trae tripas técnicas, se muestra el texto amable.
    setError(
      err instanceof Error &&
        !/foreign key|sqlite|constraint failed/i.test(err.message)
        ? terr(err.message)
        : fallback,
    );

  // Al abrirse el editor (platillo nuevo o existente), la vista se
  // desplaza sola hasta él y el foco cae en el nombre: sin esto el
  // formulario abría lejos y había que buscarlo a mano (bug
  // reportado por el dueño, 2026-12-04).
  const editorRootRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    editorRootRef.current?.scrollIntoView({ block: "start" });
    nameInputRef.current?.focus({ preventScroll: true });
  }, []);

  const save = useMutation({
    mutationFn: (args: {
      id: number;
      name: string;
      description: string;
      category: string;
      available: boolean;
      variants: { label: string; cents: number }[];
      choices: SavedChoiceGroup[];
      // Campos profesionales (Etapa 3): el editor siempre los
      // manda completos; son su fuente de verdad al guardar.
      translations: {
        nameEs: string;
        nameEn: string;
        descriptionEs: string;
        descriptionEn: string;
      };
      branchPrices: Record<string, Record<string, number>>;
      fulfillmentPrices: {
        pickup?: Record<string, number>;
        delivery?: Record<string, number>;
      };
      promoPrice: {
        variants: Record<string, number>;
        startsAtLocal: string;
        endsAtLocal: string;
      } | null;
      costCents: number | null;
      internalCode: string | null;
      orderLimit: number | null;
      prepMinutes: number | null;
    }) => api.updateMenuItem({ ...args, staffToken, draft: draft || undefined }),
    onSuccess: () => {
      invalidateMenu();
      // Los datos privados recién guardados (Etapa 3) se
      // invalidan también: al reabrir el editor se leen frescos
      // del servidor, no la copia de antes de guardar.
      void queryClient.invalidateQueries({
        queryKey: ["menu-item-admin-details", item.id],
      });
      onNotice(
        draft
          ? t("«{name}» quedó guardado en el BORRADOR: los clientes lo verán cuando publiques.", {
              name: name.trim(),
            })
          : t("«{name}» quedó guardado: el menú de los clientes ya muestra el cambio.", {
              name: name.trim(),
            }),
      );
      onClose();
    },
    onError: (err) => showError(err, t("No se guardó el cambio. Inténtalo de nuevo.")),
  });

  const setBranchAvailability = useMutation({
    mutationFn: (args: { branch: Branch; available: boolean }) =>
      api.setMenuItemBranchAvailability({
        staffToken,
        id: item.id,
        branch: args.branch,
        available: args.available,
      }),
    onSuccess: (data, args) => {
      setBranchOff(data.item.unavailableBranches);
      setError("");
      invalidateMenu();
      onNotice(
        args.available
          ? t("«{name}» ya se vende otra vez en {branch}.", {
              name: item.name,
              branch: branchShortName(args.branch),
            })
          : t("«{name}» quedó no disponible solo en {branch}: en las demás sucursales se sigue vendiendo.", {
              name: item.name,
              branch: branchShortName(args.branch),
            }),
      );
    },
    onError: (err) =>
      showError(err, t("No se guardó la disponibilidad. Inténtalo de nuevo.")),
  });

  const setOptionAvailability = useMutation({
    mutationFn: (args: {
      branch: Branch;
      group: string;
      option: string;
      available: boolean;
    }) =>
      api.setMenuItemOptionAvailability({
        staffToken,
        id: item.id,
        branch: args.branch,
        group: args.group,
        option: args.option,
        available: args.available,
      }),
    onSuccess: (data, args) => {
      setOptionOff(data.item.unavailableOptions);
      setError("");
      invalidateMenu();
      onNotice(
        args.available
          ? t("La opción «{option}» de «{name}» ya se puede elegir otra vez en {branch}.", {
              option: tx(args.option),
              name: item.name,
              branch: branchShortName(args.branch),
            })
          : t("La opción «{option}» de «{name}» quedó no disponible solo en {branch}: el platillo se sigue vendiendo ahí con las demás opciones.", {
              option: tx(args.option),
              name: item.name,
              branch: branchShortName(args.branch),
            }),
      );
    },
    onError: (err) =>
      showError(err, t("No se guardó la opción. Inténtalo de nuevo.")),
  });

  const uploadPhoto = useMutation({
    mutationFn: async (file: File) => {
      const { dataBase64, mimeType } = await fileToBase64(file);
      return api.setMenuItemPhoto({
        staffToken,
        draft: draft || undefined,
        id: item.id,
        image: { dataBase64, mimeType },
      });
    },
    onSuccess: () => {
      invalidateMenu();
      setError("");
      onNotice(
        draft
          ? t("Foto guardada en el borrador para «{name}»: los clientes la verán cuando publiques.", { name: item.name })
          : t("Foto actualizada: ya es la que ven los clientes en «{name}».", { name: item.name }),
      );
    },
    onError: (err) => showError(err, t("No se pudo subir la foto. Inténtalo de nuevo.")),
  });

  const removePhoto = useMutation({
    mutationFn: () =>
      api.removeMenuItemPhoto({
        staffToken,
        draft: draft || undefined,
        id: item.id,
      }),
    onSuccess: () => {
      invalidateMenu();
      onNotice(t("Foto quitada: «{name}» vuelve a la foto de referencia.", { name: item.name }));
    },
    onError: (err) => showError(err, t("No se pudo quitar la foto. Inténtalo de nuevo.")),
  });

  // Foto propia de cada presentación (migración 0040): como los
  // interruptores de sucursal, se guarda al momento sin esperar a
  // «Guardar cambios». `variantPhotos` guarda etiqueta → photoUrl
  // (null = esa presentación se ve con la foto del platillo).
  const [variantPhotos, setVariantPhotos] = useState<
    Record<string, string | null>
  >(() =>
    Object.fromEntries(
      item.variants.map((variant) => [variant.label, variant.photoUrl]),
    ),
  );
  const variantFileRef = useRef<HTMLInputElement>(null);
  const [pendingVariant, setPendingVariant] = useState<string>("");

  const uploadVariantPhoto = useMutation({
    mutationFn: async (args: { variant: string; file: File }) => {
      const { dataBase64, mimeType } = await fileToBase64(args.file);
      return api.setMenuItemVariantPhoto({
        staffToken,
        draft: draft || undefined,
        id: item.id,
        variant: args.variant,
        image: { dataBase64, mimeType },
      });
    },
    onSuccess: (data, args) => {
      const updated = data.item.variants.find(
        (variant) => variant.label === args.variant,
      );
      setVariantPhotos((current) => ({
        ...current,
        [args.variant]: updated?.photoUrl ?? null,
      }));
      invalidateMenu();
      setError("");
      onNotice(
        t("Foto de «{label}» actualizada: ya es la que ven los clientes en esa presentación.", {
          label: tx(args.variant),
        }),
      );
    },
    onError: (err) => showError(err, t("No se pudo subir la foto. Inténtalo de nuevo.")),
  });

  const removeVariantPhoto = useMutation({
    mutationFn: (variant: string) =>
      api.removeMenuItemVariantPhoto({
        staffToken,
        draft: draft || undefined,
        id: item.id,
        variant,
      }),
    onSuccess: (_data, variant) => {
      setVariantPhotos((current) => ({ ...current, [variant]: null }));
      invalidateMenu();
      setError("");
      onNotice(
        t("Foto de «{label}» quitada: esa presentación vuelve a la foto del platillo.", {
          label: tx(variant),
        }),
      );
    },
    onError: (err) => showError(err, t("No se pudo quitar la foto. Inténtalo de nuevo.")),
  });

  // Foto propia de cada OPCIÓN de los grupos de elección
  // (migración 0057): igual que las de presentación, se guarda al
  // momento. `choicePhotos` guarda «grupo\noption» → photoUrl
  // (null = esa opción se ve con la foto del platillo). Es la foto
  // que la ficha del cliente muestra al elegir esa opción (la
  // salsa «Rojas» / «Verdes» de las Enchiladas, p. ej.).
  const choiceKey = (group: string, option: string) => group + "\n" + option;
  const [choicePhotos, setChoicePhotos] = useState<
    Record<string, string | null>
  >(() =>
    Object.fromEntries(
      item.choices.flatMap((choice) =>
        choice.options.map((option) => [
          choiceKey(choice.group, option),
          choice.optionPhotos?.[option] ?? null,
        ]),
      ),
    ),
  );
  const choiceFileRef = useRef<HTMLInputElement>(null);
  const [pendingChoice, setPendingChoice] = useState<{
    group: string;
    option: string;
  } | null>(null);

  const uploadChoicePhoto = useMutation({
    mutationFn: async (args: {
      group: string;
      option: string;
      file: File;
    }) => {
      const { dataBase64, mimeType } = await fileToBase64(args.file);
      return api.setMenuItemChoicePhoto({
        staffToken,
        draft: draft || undefined,
        id: item.id,
        group: args.group,
        option: args.option,
        image: { dataBase64, mimeType },
      });
    },
    onSuccess: (data, args) => {
      const updated = data.item.choices.find(
        (choice) => choice.group === args.group,
      );
      setChoicePhotos((current) => ({
        ...current,
        [choiceKey(args.group, args.option)]:
          updated?.optionPhotos?.[args.option] ?? null,
      }));
      invalidateMenu();
      setError("");
      onNotice(
        t("Foto de la opción «{label}» actualizada: ya es la que ven los clientes al elegirla.", {
          label: tx(args.option),
        }),
      );
    },
    onError: (err) => showError(err, t("No se pudo subir la foto. Inténtalo de nuevo.")),
  });

  const removeChoicePhoto = useMutation({
    mutationFn: (args: { group: string; option: string }) =>
      api.removeMenuItemChoicePhoto({
        staffToken,
        draft: draft || undefined,
        id: item.id,
        group: args.group,
        option: args.option,
      }),
    onSuccess: (_data, args) => {
      setChoicePhotos((current) => ({
        ...current,
        [choiceKey(args.group, args.option)]: null,
      }));
      invalidateMenu();
      setError("");
      onNotice(
        t("Foto de la opción «{label}» quitada: esa opción vuelve a la foto del platillo.", {
          label: tx(args.option),
        }),
      );
    },
    onError: (err) => showError(err, t("No se pudo quitar la foto. Inténtalo de nuevo.")),
  });

  const removeItem = useMutation({
    mutationFn: () =>
      api.deleteMenuItem({
        staffToken,
        draft: draft || undefined,
        id: item.id,
      }),
    onSuccess: () => {
      invalidateMenu();
      onNotice(
        draft
          ? t("«{name}» se eliminó del BORRADOR: en el menú en vivo sigue hasta que publiques.", { name: item.name })
          : t("«{name}» se eliminó del menú.", { name: item.name }),
      );
      onClose();
    },
    onError: (err) => showError(err, t("No se pudo eliminar el platillo.")),
  });

  const submit = () => {
    if (!name.trim()) {
      setError(t("Escribe el nombre del platillo."));
      return;
    }
    if (!category.trim()) {
      setError(t("Escribe la categoría del platillo."));
      return;
    }
    const variants: { label: string; cents: number }[] = [];
    for (const variant of item.variants) {
      const cents = parsePriceToCents(prices[variant.label] ?? "");
      if (cents == null) {
        setError(
          t("Revisa el precio de «{label}»: escribe un monto como 12.50.", {
            label: tx(variant.label),
          }),
        );
        return;
      }
      variants.push({ label: variant.label, cents });
    }
    const choicesProblem = choiceGroupsProblem(
      choiceGroups,
      t,
      libraryGroups,
    );
    if (choicesProblem) {
      setError(choicesProblem);
      return;
    }
    // Campos profesionales (Etapa 3): sin los datos privados ya
    // cargados no se guarda, para no borrarlos por accidente.
    if (!detailsLoaded) {
      setError(
        t("Espera un momento: todavía se están cargando los datos del platillo."),
      );
      return;
    }
    // Convierte los textos de una capa de precio a centavos;
    // campo vacío = esa presentación no tiene precio en la capa.
    const layerPrices = (
      texts: Record<string, string>,
      where: string,
    ): Record<string, number> | null => {
      const out: Record<string, number> = {};
      for (const variant of item.variants) {
        const text = (texts[variant.label] ?? "").trim();
        if (!text) continue;
        const cents = parseLayerPriceToCents(text);
        if (cents == null) {
          setError(
            t("Revisa el precio {where} de «{label}»: escribe un monto como 12.50.", {
              where,
              label: tx(variant.label),
            }),
          );
          return null;
        }
        out[variant.label] = cents;
      }
      return out;
    };
    const branchPrices: Record<string, Record<string, number>> = {};
    for (const branch of BRANCHES) {
      const parsed = layerPrices(
        branchPriceTexts[branch] ?? {},
        t("por sucursal"),
      );
      if (!parsed) return;
      if (Object.keys(parsed).length > 0) branchPrices[branch] = parsed;
    }
    const pickupPrices = layerPrices(pickupPriceTexts, t("de recogida"));
    if (!pickupPrices) return;
    const deliveryPrices = layerPrices(deliveryPriceTexts, t("de entrega"));
    if (!deliveryPrices) return;
    const fulfillmentPrices: {
      pickup?: Record<string, number>;
      delivery?: Record<string, number>;
    } = {};
    if (Object.keys(pickupPrices).length > 0) {
      fulfillmentPrices.pickup = pickupPrices;
    }
    if (Object.keys(deliveryPrices).length > 0) {
      fulfillmentPrices.delivery = deliveryPrices;
    }
    // Promoción del artículo: con al menos un precio capturado,
    // la vigencia es obligatoria; sin ningún precio, se quita.
    const promoVariants = layerPrices(promoPriceTexts, t("promocional"));
    if (!promoVariants) return;
    let promoPrice: {
      variants: Record<string, number>;
      startsAtLocal: string;
      endsAtLocal: string;
    } | null = null;
    if (Object.keys(promoVariants).length > 0) {
      if (!promoStart || !promoEnd) {
        setError(
          t("La promoción necesita la fecha y hora de inicio y de fin."),
        );
        return;
      }
      if (promoEnd <= promoStart) {
        setError(
          t("La promoción debe terminar después de empezar: revisa las fechas."),
        );
        return;
      }
      promoPrice = {
        variants: promoVariants,
        startsAtLocal: promoStart,
        endsAtLocal: promoEnd,
      };
    }
    let costCents: number | null = null;
    if (costText.trim()) {
      const parsed = parseLayerPriceToCents(costText);
      if (parsed == null) {
        setError(
          t("Revisa el costo: escribe un monto como 8.25, o déjalo vacío."),
        );
        return;
      }
      costCents = parsed;
    }
    const parseOptionalInt = (
      text: string,
      max: number,
    ): number | null | undefined => {
      const trimmed = text.trim();
      if (!trimmed) return null;
      if (!/^\d+$/.test(trimmed)) return undefined;
      const value = Number(trimmed);
      return value >= 1 && value <= max ? value : undefined;
    };
    const orderLimit = parseOptionalInt(orderLimitText, 99);
    if (orderLimit === undefined) {
      setError(
        t("Revisa el límite por pedido: un número entre 1 y 99, o vacío para no limitar."),
      );
      return;
    }
    const prepMinutes = parseOptionalInt(prepMinutesText, 600);
    if (prepMinutes === undefined) {
      setError(
        t("Revisa el tiempo de preparación: minutos entre 1 y 600, o vacío."),
      );
      return;
    }
    setError("");
    save.mutate({
      id: item.id,
      name: name.trim(),
      description: description.trim(),
      category: category.trim(),
      available,
      variants,
      choices: choiceGroupsToSave(choiceGroups, libraryGroups),
      translations: {
        nameEs: nameEs.trim(),
        nameEn: nameEn.trim(),
        descriptionEs: descriptionEs.trim(),
        descriptionEn: descriptionEn.trim(),
      },
      branchPrices,
      fulfillmentPrices,
      promoPrice,
      costCents,
      internalCode: internalCode.trim() ? internalCode.trim() : null,
      orderLimit,
      prepMinutes,
    });
  };

  const busy =
    save.isPending ||
    uploadPhoto.isPending ||
    removePhoto.isPending ||
    uploadVariantPhoto.isPending ||
    removeVariantPhoto.isPending ||
    uploadChoicePhoto.isPending ||
    removeChoicePhoto.isPending ||
    removeItem.isPending ||
    setBranchAvailability.isPending ||
    setOptionAvailability.isPending;

  // Margen estimado por presentación (Etapa 3): precio base
  // capturado menos el costo capturado, en vivo mientras escribe.
  // Solo informativo y solo del Portal: el cliente jamás lo ve.
  const costCentsForMargin = costText.trim()
    ? parseLayerPriceToCents(costText)
    : null;
  const marginLines =
    costCentsForMargin == null
      ? []
      : item.variants.flatMap((variant) => {
          const base = parsePriceToCents(prices[variant.label] ?? "");
          if (base == null) return [];
          const margin = base - costCentsForMargin;
          const percent =
            base > 0 ? Math.round((margin / base) * 1000) / 10 : 0;
          return [{ label: variant.label, margin, percent }];
        });
  // Una fila de precio de una capa (sucursal / modalidad /
  // promoción): la etiqueta de la presentación y su campo $.
  const layerPriceRow = (
    idSuffix: string,
    label: string,
    value: string,
    onChange: (next: string) => void,
  ) => (
    <div key={idSuffix} className="flex items-center justify-between gap-3">
      <label
        htmlFor={"admin-" + idSuffix}
        className="min-w-0 flex-1 text-sm"
      >
        {label}
      </label>
      <span className="flex items-center gap-1">
        <span aria-hidden="true" className="text-sm text-[var(--dim)]">
          $
        </span>
        <input
          id={"admin-" + idSuffix}
          type="number"
          inputMode="decimal"
          min="0"
          max="1000"
          step="0.01"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-10 w-28 rounded-lg border border-[var(--border)] px-2 text-right outline-none focus:ring-2 focus:ring-black"
        />
      </span>
    </div>
  );

  return (
    <div ref={editorRootRef} className="mt-3 rounded-xl border border-[var(--border)] p-4">
      <div className="flex items-center gap-3">
        <img
          src={productPhoto(item)}
          alt={t("Foto actual de {name}", { name: tx(item.name) })}
          className="h-16 w-16 shrink-0 rounded-lg object-cover"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{t("Foto del platillo")}</p>
          <p className="text-xs text-[var(--dim)]">
            {item.photoUrl
              ? t("Es tu foto propia, la que ven los clientes.")
              : t("Por ahora se ve la foto de referencia. Sube la tuya cuando la tengas.")}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="min-h-9 rounded-full bg-black px-3.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {uploadPhoto.isPending ? t("Subiendo…") : item.photoUrl ? t("Cambiar foto") : t("Subir mi foto")}
            </button>
            {item.photoUrl ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => removePhoto.mutate()}
                className="min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
              >
                {t("Quitar foto")}
              </button>
            ) : null}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label={t("Elegir la foto de {name}", { name: tx(item.name) })}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              // Primero el encuadre a cuadrado (Etapa 3); al
              // confirmar, el recorte sube como la foto nueva.
              if (file) setCropFile(file);
            }}
          />
          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
            {t("Foto cuadrada: 1200 × 1200 px (mínimo 800 × 800). Platillo centrado ocupando casi todo el cuadro; deja libre la esquina inferior derecha, ahí va el botón +. Formato JPG o WebP.")}
          </p>
        </div>
      </div>

      <label htmlFor={"admin-name-" + item.id} className="mt-4 block text-sm font-semibold">
        {t("Nombre")}
      </label>
      <input
        ref={nameInputRef}
        id={"admin-name-" + item.id}
        {...FIELDS.updateMenuItem.name}
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none focus:ring-2 focus:ring-black"
      />

      <label htmlFor={"admin-category-" + item.id} className="mt-3 block text-sm font-semibold">
        {t("Categoría")}
      </label>
      <select
        id={"admin-category-" + item.id}
        {...FIELDS.updateMenuItem.category}
        value={category}
        onChange={(event) => setCategory(event.target.value)}
        className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] bg-white px-3 outline-none focus:ring-2 focus:ring-black"
      >
        {categoryOptions.map((option) => (
          <option key={option} value={option}>
            {tx(option)}
          </option>
        ))}
      </select>

      <label htmlFor={"admin-description-" + item.id} className="mt-3 block text-sm font-semibold">
        {t("Descripción")}
      </label>
      <textarea
        id={"admin-description-" + item.id}
        {...FIELDS.updateMenuItem.description}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        rows={3}
        className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
      />

      <div className="mt-4">
        <p className="text-sm font-semibold">{t("Precios por presentación")}</p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {t("Cada presentación puede llevar su propia foto; sin foto propia se ve la foto del platillo.")}
        </p>
        <div className="mt-1 space-y-3">
          {item.variants.map((variant) => (
            <div key={variant.label}>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor={"admin-price-" + item.id + "-" + variant.label} className="min-w-0 flex-1 text-sm">
                  {tx(variant.label)}
                </label>
                <span className="flex items-center gap-1">
                  <span aria-hidden="true" className="text-sm text-[var(--dim)]">$</span>
                  <input
                    id={"admin-price-" + item.id + "-" + variant.label}
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    max="1000"
                    step="0.01"
                    value={prices[variant.label] ?? ""}
                    onChange={(event) =>
                      setPrices({ ...prices, [variant.label]: event.target.value })
                    }
                    className="min-h-10 w-28 rounded-lg border border-[var(--border)] px-2 text-right outline-none focus:ring-2 focus:ring-black"
                  />
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2.5">
                <img
                  src={variantPhotos[variant.label] ?? productPhoto(item)}
                  alt={t("Foto de {name}", { name: tx(variant.label) })}
                  className="h-10 w-10 shrink-0 rounded-md object-cover"
                />
                <p className="min-w-0 flex-1 text-xs text-[var(--dim)]">
                  {variantPhotos[variant.label]
                    ? t("Foto propia de esta presentación.")
                    : t("Sin foto propia: se ve la foto del platillo.")}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPendingVariant(variant.label);
                    variantFileRef.current?.click();
                  }}
                  className="min-h-9 shrink-0 rounded-full bg-black px-3.5 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {uploadVariantPhoto.isPending &&
                  uploadVariantPhoto.variables?.variant === variant.label
                    ? t("Subiendo…")
                    : variantPhotos[variant.label]
                      ? t("Cambiar foto")
                      : t("Subir foto")}
                </button>
                {variantPhotos[variant.label] ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => removeVariantPhoto.mutate(variant.label)}
                    className="min-h-9 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
                  >
                    {t("Quitar foto")}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <input
          ref={variantFileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label={t("Elegir la foto de la presentación {label}", {
            label: tx(pendingVariant),
          })}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file && pendingVariant) {
              uploadVariantPhoto.mutate({ variant: pendingVariant, file });
            }
          }}
        />
        <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
          {t("Foto cuadrada: 1200 × 1200 px (mínimo 800 × 800). Platillo centrado ocupando casi todo el cuadro; deja libre la esquina inferior derecha, ahí va el botón +. Formato JPG o WebP.")}
        </p>
        <p className="mt-1 text-xs text-[var(--dim)]">
          {t("Las presentaciones no cambian desde aquí, solo sus precios.")}
        </p>
      </div>

      {/* Precios por sucursal (Etapa 3): el precio que manda solo
          en esa sucursal; vacío = el precio base de arriba. */}
      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <p className="text-sm font-semibold">{t("Precios por sucursal")}</p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {t("Si una sucursal vende este platillo a otro precio, escríbelo aquí: ese precio manda SOLO en esa sucursal. Vacío = el precio de arriba.")}
        </p>
        {BRANCHES.map((branch, branchIndex) => (
          <div key={branch} className="mt-3">
            <p className="text-sm font-semibold">{branchShortName(branch)}</p>
            <div className="mt-1 space-y-2">
              {item.variants.map((variant) =>
                layerPriceRow(
                  "branch-" + item.id + "-" + branchIndex + "-" + variant.label,
                  tx(variant.label),
                  branchPriceTexts[branch]?.[variant.label] ?? "",
                  (next) =>
                    setBranchPriceTexts((current) => ({
                      ...current,
                      [branch]: {
                        ...(current[branch] ?? {}),
                        [variant.label]: next,
                      },
                    })),
                ),
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Precios por modalidad (Etapa 3): entrega vs recogida. */}
      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <p className="text-sm font-semibold">{t("Precios por modalidad")}</p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {t("Si este platillo cuesta distinto en entrega que en recogida, escríbelo aquí. Vacío = el precio de arriba (o el de la sucursal, si esa sucursal tiene el suyo).")}
        </p>
        <p className="mt-3 text-sm font-semibold">{t("Entrega a domicilio")}</p>
        <div className="mt-1 space-y-2">
          {item.variants.map((variant) =>
            layerPriceRow(
              "delivery-" + item.id + "-" + variant.label,
              tx(variant.label),
              deliveryPriceTexts[variant.label] ?? "",
              (next) =>
                setDeliveryPriceTexts((current) => ({
                  ...current,
                  [variant.label]: next,
                })),
            ),
          )}
        </div>
        <p className="mt-3 text-sm font-semibold">{t("Recogida y comer en el local")}</p>
        <div className="mt-1 space-y-2">
          {item.variants.map((variant) =>
            layerPriceRow(
              "pickup-" + item.id + "-" + variant.label,
              tx(variant.label),
              pickupPriceTexts[variant.label] ?? "",
              (next) =>
                setPickupPriceTexts((current) => ({
                  ...current,
                  [variant.label]: next,
                })),
            ),
          )}
        </div>
      </div>

      {/* Precio promocional del artículo con vigencia (Etapa 3). */}
      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <p className="text-sm font-semibold">{t("Precio promocional")}</p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {t("Un precio especial de este platillo con fecha de inicio y de fin (hora de Montreal). Dentro de esas fechas manda sobre todos los demás precios; fuera, es como si no existiera. Esto es aparte de las Promociones (cupones y 2×1), que siguen igual.")}
        </p>
        <div className="mt-2 space-y-2">
          {item.variants.map((variant) =>
            layerPriceRow(
              "promo-" + item.id + "-" + variant.label,
              tx(variant.label),
              promoPriceTexts[variant.label] ?? "",
              (next) =>
                setPromoPriceTexts((current) => ({
                  ...current,
                  [variant.label]: next,
                })),
            ),
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={"admin-promo-start-" + item.id}
              className="block text-sm font-semibold"
            >
              {t("Empieza")}
            </label>
            <input
              id={"admin-promo-start-" + item.id}
              type="datetime-local"
              value={promoStart}
              onChange={(event) => setPromoStart(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>
          <div>
            <label
              htmlFor={"admin-promo-end-" + item.id}
              className="block text-sm font-semibold"
            >
              {t("Termina")}
            </label>
            <input
              id={"admin-promo-end-" + item.id}
              type="datetime-local"
              value={promoEnd}
              onChange={(event) => setPromoEnd(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>
        </div>
        {item.promoPrice || promoStart || promoEnd ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setPromoPriceTexts(priceTextsFrom(undefined));
              setPromoStart("");
              setPromoEnd("");
            }}
            className="mt-2 min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
          >
            {t("Quitar la promoción")}
          </button>
        ) : null}
      </div>

      {/* Nombre y descripción por idioma (Etapa 3). */}
      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <p className="text-sm font-semibold">{t("Nombre y descripción por idioma")}</p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {t("El nombre y la descripción de arriba son el texto principal (francés). Si escribes la versión en español o en inglés, la ficha del cliente la muestra en su idioma; si la dejas vacía, el cliente ve el principal.")}
        </p>
        <label
          htmlFor={"admin-name-es-" + item.id}
          className="mt-3 block text-sm font-semibold"
        >
          {t("Nombre en español")}
        </label>
        <input
          id={"admin-name-es-" + item.id}
          value={nameEs}
          onChange={(event) => setNameEs(event.target.value)}
          className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none focus:ring-2 focus:ring-black"
        />
        <label
          htmlFor={"admin-name-en-" + item.id}
          className="mt-3 block text-sm font-semibold"
        >
          {t("Nombre en inglés")}
        </label>
        <input
          id={"admin-name-en-" + item.id}
          value={nameEn}
          onChange={(event) => setNameEn(event.target.value)}
          className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none focus:ring-2 focus:ring-black"
        />
        <label
          htmlFor={"admin-description-es-" + item.id}
          className="mt-3 block text-sm font-semibold"
        >
          {t("Descripción en español")}
        </label>
        <textarea
          id={"admin-description-es-" + item.id}
          value={descriptionEs}
          onChange={(event) => setDescriptionEs(event.target.value)}
          rows={2}
          className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
        />
        <label
          htmlFor={"admin-description-en-" + item.id}
          className="mt-3 block text-sm font-semibold"
        >
          {t("Descripción en inglés")}
        </label>
        <textarea
          id={"admin-description-en-" + item.id}
          value={descriptionEn}
          onChange={(event) => setDescriptionEn(event.target.value)}
          rows={2}
          className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
        />
      </div>

      {/* Datos internos (Etapa 3): privados, solo Portal. */}
      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <p className="text-sm font-semibold">{t("Datos internos (solo los ves tú)")}</p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {t("El costo, el código interno y el tiempo de preparación NUNCA los ve el cliente: solo salen en este Portal.")}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={"admin-cost-" + item.id}
              className="block text-sm font-semibold"
            >
              {t("Costo de producción")}
            </label>
            <span className="mt-1 flex items-center gap-1">
              <span aria-hidden="true" className="text-sm text-[var(--dim)]">
                $
              </span>
              <input
                id={"admin-cost-" + item.id}
                type="number"
                inputMode="decimal"
                min="0"
                max="1000"
                step="0.01"
                value={costText}
                onChange={(event) => setCostText(event.target.value)}
                className="min-h-11 w-full rounded-lg border border-[var(--border)] px-2 text-right outline-none focus:ring-2 focus:ring-black"
              />
            </span>
          </div>
          <div>
            <label
              htmlFor={"admin-code-" + item.id}
              className="block text-sm font-semibold"
            >
              {t("Código interno")}
            </label>
            <input
              id={"admin-code-" + item.id}
              value={internalCode}
              onChange={(event) => setInternalCode(event.target.value)}
              placeholder={t("Ej. COC-001")}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
            />
          </div>
          <div>
            <label
              htmlFor={"admin-limit-" + item.id}
              className="block text-sm font-semibold"
            >
              {t("Límite por pedido")}
            </label>
            <input
              id={"admin-limit-" + item.id}
              type="number"
              inputMode="numeric"
              min="1"
              max="99"
              step="1"
              value={orderLimitText}
              onChange={(event) => setOrderLimitText(event.target.value)}
              placeholder={t("Sin límite")}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
            />
          </div>
          <div>
            <label
              htmlFor={"admin-prep-" + item.id}
              className="block text-sm font-semibold"
            >
              {t("Preparación (minutos)")}
            </label>
            <input
              id={"admin-prep-" + item.id}
              type="number"
              inputMode="numeric"
              min="1"
              max="600"
              step="1"
              value={prepMinutesText}
              onChange={(event) => setPrepMinutesText(event.target.value)}
              placeholder={t("Ej. 15")}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
            />
          </div>
        </div>
        {marginLines.length > 0 ? (
          <div className="mt-3 space-y-0.5">
            {marginLines.map((line) => (
              <p key={line.label} className="text-sm text-[var(--dim)]">
                {t("Margen estimado en «{label}»: {amount} ({percent}%)", {
                  label: tx(line.label),
                  amount: money(line.margin),
                  percent: String(line.percent).replace(".", ","),
                })}
              </p>
            ))}
            <p className="text-xs text-[var(--dim)]">
              {t("Contra el precio base de arriba; es una estimación para ti, no cambia ningún precio.")}
            </p>
          </div>
        ) : null}
      </div>

      <div className="mt-4">
        <AdminChoiceGroupsEditor
          groups={choiceGroups}
          onChange={setChoiceGroups}
          copySources={allItems.filter(
            (other) => other.id !== item.id && other.choices.length > 0,
          )}
          libraryGroups={libraryGroups}
          idPrefix={"admin-choices-" + item.id}
          draft={draft}
        />
      </div>

      {item.choices.length > 0 ? (
        <div className="mt-4">
          <p className="text-sm font-semibold">{t("Fotos por opción")}</p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {t("Cada opción de un grupo puede llevar su propia foto: al elegirla en la ficha, el cliente ve esa foto en vez de la del platillo.")}
          </p>
          {item.choices.map((choice) => (
            <div key={choice.group} className="mt-3">
              <p className="text-xs font-bold text-[var(--dim)]">
                {tx(choice.group)}
              </p>
              <div className="mt-1 space-y-3">
                {choice.options.map((option) => {
                  const photo = choicePhotos[choiceKey(choice.group, option)];
                  return (
                    <div key={option}>
                      <p className="text-sm">{tx(option)}</p>
                      <div className="mt-1.5 flex items-center gap-2.5">
                        <img
                          src={photo ?? productPhoto(item)}
                          alt={t("Foto de {name}", { name: tx(option) })}
                          className="h-10 w-10 shrink-0 rounded-md object-cover"
                        />
                        <p className="min-w-0 flex-1 text-xs text-[var(--dim)]">
                          {photo
                            ? t("Foto propia de esta opción.")
                            : t("Sin foto propia: se ve la foto del platillo.")}
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setPendingChoice({ group: choice.group, option });
                            choiceFileRef.current?.click();
                          }}
                          className="min-h-9 shrink-0 rounded-full bg-black px-3.5 text-sm font-semibold text-white disabled:opacity-40"
                        >
                          {uploadChoicePhoto.isPending &&
                          uploadChoicePhoto.variables?.group === choice.group &&
                          uploadChoicePhoto.variables?.option === option
                            ? t("Subiendo…")
                            : photo
                              ? t("Cambiar foto")
                              : t("Subir foto")}
                        </button>
                        {photo ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              removeChoicePhoto.mutate({
                                group: choice.group,
                                option,
                              })
                            }
                            className="min-h-9 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
                          >
                            {t("Quitar foto")}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <input
            ref={choiceFileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label={t("Elegir la foto de la opción {label}", {
              label: tx(pendingChoice?.option ?? ""),
            })}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file && pendingChoice) {
                uploadChoicePhoto.mutate({ ...pendingChoice, file });
              }
            }}
          />
        </div>
      ) : null}

      <div className="mt-4">
        <AdminSwitchRow
          label={t("Disponible para pedir")}
          sub={
            available
              ? t("Encendido: se vende en las sucursales marcadas abajo.")
              : t("Apagado: no se vende en NINGUNA sucursal.")
          }
          checked={available}
          onToggle={() => setAvailable(!available)}
        />
      </div>

      {draft ? (
        <p className="mt-4 rounded-lg bg-[#fff7e6] px-3 py-2 text-xs font-semibold text-[#7a5200]">
          {unpublishedDraftItem
            ? t("Este platillo nace en el borrador: su disponibilidad por sucursal se podrá ajustar cuando ya esté publicado en el menú en vivo.")
            : t("Ojo: la disponibilidad por sucursal NO forma parte del borrador. Estos interruptores se aplican AL MOMENTO sobre el menú en vivo, aunque estés editando el borrador.")}
        </p>
      ) : null}

      <div className="mt-4">
        <p className="text-sm font-semibold">{t("Disponibilidad por sucursal")}</p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {t("Apaga el platillo solo donde no haya: en las demás sucursales se sigue vendiendo. Cada interruptor se guarda al momento, sin tocar «Guardar cambios».")}
        </p>
        <div className="mt-2 space-y-2">
          {BRANCHES.map((branchName) => {
            const offHere = branchOff.includes(branchName);
            return (
              <AdminSwitchRow
                key={branchName}
                label={branchName}
                sub={
                  !available
                    ? t("El platillo está apagado en todas las sucursales.")
                    : offHere
                      ? t("No disponible en esta sucursal.")
                      : t("Se vende en esta sucursal.")
                }
                checked={available && !offHere}
                disabled={
                  !available ||
                  unpublishedDraftItem ||
                  setBranchAvailability.isPending
                }
                onToggle={() =>
                  setBranchAvailability.mutate({
                    branch: branchName,
                    available: offHere,
                  })
                }
              />
            );
          })}
        </div>
      </div>

      {optionGroups.length > 0 ? (
        <div className="mt-4">
          <p className="text-sm font-semibold">
            {t("Carnes y opciones por sucursal")}
          </p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {t("Si en una sucursal se acaba una carne, apágala solo ahí: el platillo se sigue vendiendo en esa sucursal con las demás opciones, y en las demás sucursales no cambia nada. Cada interruptor se guarda al momento.")}
          </p>
          {item.choices.some((choice) => choice.libraryGroupId != null) ? (
            <p className="mt-1 text-xs font-semibold text-[#7a5200]">
              {t("Este platillo trae grupos compartidos de la biblioteca: estos interruptores apagan la opción SOLO en este platillo. El agotado del ingrediente para TODOS los platillos se marca desde Cocina → Disponibilidad, y aquí se ve marcado como «ingrediente compartido».")}
            </p>
          ) : null}
          {BRANCHES.map((branchName) => {
            const dishOffHere = branchOff.includes(branchName);
            return (
              <div key={branchName} className="mt-3">
                <p className="text-sm font-bold">{branchName}</p>
                {optionGroups.map((groupDef) => (
                  <div key={groupDef.group} className="mt-2">
                    <p className="text-xs font-bold text-[var(--dim)]">
                      {tx(groupDef.label)}
                    </p>
                    <div className="mt-1 space-y-2">
                      {groupDef.options.map((option) => {
                        const optionOffEntry = optionOff.find(
                          (unavailableOption) =>
                            unavailableOption.branch === branchName &&
                            unavailableOption.group === groupDef.group &&
                            unavailableOption.option === option,
                        );
                        const optionOffHere = !!optionOffEntry;
                        const optionDisabled =
                          !available ||
                          dishOffHere ||
                          unpublishedDraftItem ||
                          setOptionAvailability.isPending;
                        return (
                          <AdminSwitchRow
                            key={groupDef.group + ":" + option}
                            label={tx(option)}
                            sub={
                              !available
                                ? t("El platillo está apagado en todas las sucursales.")
                                : dishOffHere
                                  ? t("El platillo no se vende en esta sucursal.")
                                  : optionOffHere
                                    ? optionOffEntry?.shared
                                      ? t("No disponible en esta sucursal (ingrediente compartido: se reactiva desde Cocina).")
                                      : t("No disponible en esta sucursal.")
                                    : t("Se puede elegir en esta sucursal.")
                            }
                            checked={
                              available && !dishOffHere && !optionOffHere
                            }
                            disabled={optionDisabled}
                            onToggle={() =>
                              setOptionAvailability.mutate({
                                branch: branchName,
                                group: groupDef.group,
                                option,
                                available: optionOffHere,
                              })
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : null}

      {error ? (
        <p className="mt-3 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={submit}
          className="min-h-11 flex-1 rounded-lg bg-black px-4 font-semibold text-white disabled:opacity-40"
        >
          {save.isPending ? t("Guardando…") : t("Guardar cambios")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="min-h-11 rounded-lg bg-[var(--space-surface-alt)] px-4 font-semibold disabled:opacity-40"
        >
          {t("Cancelar")}
        </button>
      </div>

      {item.custom ? (
        <div className="mt-4 border-t border-[var(--border)] pt-3">
          {confirmDelete ? (
            <div>
              <p className="text-sm font-semibold">
                {t("¿Eliminar «{name}» del menú? No se puede deshacer.", {
                  name: tx(item.name),
                })}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeItem.mutate()}
                  className="min-h-10 flex-1 rounded-lg bg-[#b02a12] px-4 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {removeItem.isPending ? t("Eliminando…") : t("Sí, eliminar")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-10 rounded-lg bg-[var(--space-surface-alt)] px-4 text-sm font-semibold disabled:opacity-40"
                >
                  {t("Cancelar")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
              className="min-h-10 rounded-lg px-3 text-sm font-semibold text-[#b02a12] disabled:opacity-40"
            >
              {t("Eliminar platillo")}
            </button>
          )}
        </div>
      ) : (
        <p className="mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--dim)]">
          {t("Es un platillo del menú original: para quitarlo de la venta, apaga «Disponible para pedir», o apágalo solo en la sucursal donde no haya, en «Disponibilidad por sucursal».")}
        </p>
      )}

      {cropFile ? (
        <AdminPhotoCropper
          file={cropFile}
          onCancel={() => setCropFile(null)}
          onConfirm={(cropped) => {
            setCropFile(null);
            uploadPhoto.mutate(cropped);
          }}
        />
      ) : null}
    </div>
  );
}

function AdminNewItem({
  categories,
  initialCategory,
  allItems,
  onClose,
  onNotice,
  draft = false,
}: {
  // Modo borrador (Etapa 4): el platillo nace en el BORRADOR y
  // los clientes lo ven recién cuando se publique.
  draft?: boolean;
  categories: string[];
  // Categoría con la que nace el formulario («Combos» desde el botón
  // «+ Combo» del portal); sin ella, la primera categoría de la lista.
  initialCategory?: string;
  // Todos los platillos del menú: las fuentes de «Copiar las
  // opciones de otro platillo» (los que ya tienen grupos).
  allItems: MenuItemData[];
  onClose: () => void;
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const isCombo = initialCategory === "Combos";
  // Si la categoría inicial no está en la lista (p. ej. las
  // secciones aún no cargan), va primero para que el selector la
  // muestre seleccionada en vez de un hueco.
  const categoryOptions =
    initialCategory && !categories.includes(initialCategory)
      ? [initialCategory, ...categories]
      : categories;
  const [name, setName] = useState("");
  const [category, setCategory] = useState(initialCategory ?? categories[0] ?? "");
  const [description, setDescription] = useState("");
  const [rows, setRows] = useState<{ label: string; price: string }[]>([
    { label: isCombo ? "Combo" : "Porción", price: "" },
  ]);
  // Grupos de elección con los que nace el platillo (el editor de
  // opciones): puede nacer sin ninguno y agregárselos después en
  // Editar, o traerlos copiados de otro platillo desde aquí mismo.
  const [choiceGroups, setChoiceGroups] = useState<ChoiceGroupDraft[]>([]);
  // La biblioteca de grupos compartidos (Etapa 2): un platillo
  // nuevo también puede nacer con grupos vinculados.
  const libraryQuery = useQuery({
    queryKey: ["modifier-groups", draft ? "draft" : "live"],
    queryFn: () =>
      api.listModifierGroups({ staffToken, draft: draft || undefined }),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  const libraryGroups = useMemo(
    () => libraryQuery.data?.groups ?? [],
    [libraryQuery.data],
  );
  const [error, setError] = useState("");

  // Al abrirse el formulario, la vista se desplaza sola hasta él
  // y el foco cae en el nombre: sin esto abría lejos en la página
  // y había que bajar a mano hasta los campos (bug reportado por
  // el dueño, 2026-12-04).
  const formRootRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    formRootRef.current?.scrollIntoView({ block: "start" });
    nameInputRef.current?.focus({ preventScroll: true });
  }, []);

  const create = useMutation({
    mutationFn: (args: {
      name: string;
      category: string;
      description: string;
      variants: { label: string; cents: number }[];
      choices: SavedChoiceGroup[];
    }) => api.createMenuItem({ ...args, staffToken, draft: draft || undefined }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["menu"] });
      if (draft) {
        void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
        void queryClient.invalidateQueries({
          queryKey: ["menu-draft-state"],
        });
      }
      onNotice(
        draft
          ? t("«{name}» nació en el BORRADOR: los clientes lo verán cuando publiques. Si tienes su foto, súbela desde Editar.", {
              name: data.item.name,
            })
          : t("«{name}» ya está en el menú y los clientes lo pueden pedir. Si tienes su foto, súbela desde Editar.", {
              name: data.item.name,
            }),
      );
      onClose();
    },
    onError: (err) =>
      // Nunca el error crudo de la base frente al dueño.
      setError(
        err instanceof Error &&
          !/foreign key|sqlite|constraint failed/i.test(err.message)
          ? terr(err.message)
          : t("No se pudo agregar el platillo."),
      ),
  });

  const submit = () => {
    if (!name.trim()) {
      setError(t("Escribe el nombre del platillo."));
      return;
    }
    if (!category.trim()) {
      setError(t("Escribe la categoría del platillo."));
      return;
    }
    const variants: { label: string; cents: number }[] = [];
    for (const row of rows) {
      if (!row.label.trim()) {
        setError(t("Cada presentación necesita un nombre, como «Porción» o «Grande»."));
        return;
      }
      const cents = parsePriceToCents(row.price);
      if (cents == null) {
        setError(t("Revisa el precio de «{label}»: escribe un monto como 12.50.", { label: row.label.trim() }));
        return;
      }
      variants.push({ label: row.label.trim(), cents });
    }
    const choicesProblem = choiceGroupsProblem(
      choiceGroups,
      t,
      libraryGroups,
    );
    if (choicesProblem) {
      setError(choicesProblem);
      return;
    }
    setError("");
    create.mutate({
      name: name.trim(),
      category: category.trim(),
      description: description.trim(),
      variants,
      choices: choiceGroupsToSave(choiceGroups, libraryGroups),
    });
  };

  return (
    <div ref={formRootRef} className="mt-4 rounded-xl border border-[var(--border)] p-4">
      <h3 className="text-lg font-bold">{isCombo ? t("Combo nuevo") : t("Platillo nuevo")}</h3>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        {isCombo
          ? t("Es un combo sencillo: el cliente lo agrega tal cual, sin preparación guiada.")
          : t("Es un platillo sencillo: el cliente lo agrega tal cual, sin preparación guiada.")}
      </p>

      <label htmlFor="admin-new-name" className="mt-3 block text-sm font-semibold">
        {t("Nombre")}
      </label>
      <input
        ref={nameInputRef}
        id="admin-new-name"
        {...FIELDS.createMenuItem.name}
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder={isCombo ? t("Ej. Gran Combo El Mariachi") : t("Ej. Agua de pepino")}
        className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
      />

      <label htmlFor="admin-new-category" className="mt-3 block text-sm font-semibold">
        {t("Categoría")}
      </label>
      <select
        id="admin-new-category"
        {...FIELDS.createMenuItem.category}
        value={category}
        onChange={(event) => setCategory(event.target.value)}
        className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] bg-white px-3 outline-none focus:ring-2 focus:ring-black"
      >
        {categoryOptions.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>

      <label htmlFor="admin-new-description" className="mt-3 block text-sm font-semibold">
        {t("Descripción")}
      </label>
      <textarea
        id="admin-new-description"
        {...FIELDS.createMenuItem.description}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        rows={3}
        className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
      />

      <div className="mt-4">
        <p className="text-sm font-semibold">{t("Presentaciones y precios")}</p>
        <div className="mt-1 space-y-2">
          {rows.map((row, index) => (
            <div key={index} className="flex items-center gap-2">
              <label className="sr-only" htmlFor={"admin-new-variant-" + index}>
                {t("Nombre de la presentación {n}", { n: index + 1 })}
              </label>
              <input
                id={"admin-new-variant-" + index}
                {...FIELDS.createMenuItem.variants.label}
                value={row.label}
                onChange={(event) =>
                  setRows(rows.map((r, i) => (i === index ? { ...r, label: event.target.value } : r)))
                }
                className="min-h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] px-2 outline-none focus:ring-2 focus:ring-black"
              />
              <span className="flex items-center gap-1">
                <span aria-hidden="true" className="text-sm text-[var(--dim)]">$</span>
                <label className="sr-only" htmlFor={"admin-new-price-" + index}>
                  {t("Precio de la presentación {n}", { n: index + 1 })}
                </label>
                <input
                  id={"admin-new-price-" + index}
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  max="1000"
                  step="0.01"
                  value={row.price}
                  onChange={(event) =>
                    setRows(rows.map((r, i) => (i === index ? { ...r, price: event.target.value } : r)))
                  }
                  className="min-h-10 w-24 rounded-lg border border-[var(--border)] px-2 text-right outline-none focus:ring-2 focus:ring-black"
                />
              </span>
              {rows.length > 1 ? (
                <button
                  type="button"
                  aria-label={t("Quitar la presentación {label}", {
                    label: row.label || String(index + 1),
                  })}
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] font-bold"
                >
                  −
                </button>
              ) : null}
            </div>
          ))}
        </div>
        {rows.length < 12 ? (
          <button
            type="button"
            onClick={() => setRows([...rows, { label: "", price: "" }])}
            className="mt-2 min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold"
          >
            {t("+ Otra presentación")}
          </button>
        ) : null}
      </div>

      <div className="mt-4">
        <AdminChoiceGroupsEditor
          groups={choiceGroups}
          onChange={setChoiceGroups}
          copySources={allItems.filter((item) => item.choices.length > 0)}
          libraryGroups={libraryGroups}
          idPrefix="admin-new-choices"
          draft={draft}
        />
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={create.isPending}
          onClick={submit}
          className="min-h-11 flex-1 rounded-lg bg-black px-4 font-semibold text-white disabled:opacity-40"
        >
          {create.isPending ? t("Agregando…") : t("Agregar al menú")}
        </button>
        <button
          type="button"
          disabled={create.isPending}
          onClick={onClose}
          className="min-h-11 rounded-lg bg-[var(--space-surface-alt)] px-4 font-semibold disabled:opacity-40"
        >
          {t("Cancelar")}
        </button>
      </div>
    </div>
  );
}

// Administrador de secciones del menú (Portal → Menú): el dueño
// crea, renombra, reordena (subir/bajar), oculta/muestra y borra las
// secciones que los clientes ven en Inicio. Borrar solo se puede sin
// platillos: con platillos el botón queda deshabilitado y se explica
// por qué, para que ninguna comida desaparezca por accidente. Cada
// cambio se guarda al momento con su propia acción y se avisa arriba
// (onNotice, el aviso verde del Menú).
type MenuSectionData =
  ApiResponse<typeof api, "listMenuCategories">["categories"][number];

// Panel de asignación rápida de una sección (Portal → Menú →
// «Secciones del menú» → «Platillos»): lista TODOS los platillos
// agrupados por su categoría primaria, con casillas que significan
// «es miembro de ESTA sección» (migración 0055: un platillo puede
// estar en varias categorías a la vez). Marcar uno que no está lo
// agrega con el botón del pie (acción assignDishesToCategory) SIN
// quitarlo de las demás; desmarcar uno que ya está lo quita solo
// de esta sección (acción removeDishFromCategory). Cada fila dice
// «También en: …» con las demás secciones del platillo. Hoja a
// pantalla completa en el teléfono, como las demás vistas del
// personal.
function AdminSectionDishesPanel({
  sectionName,
  sectionNames,
  items,
  itemsLoading,
  onClose,
  onNotice,
  draft = false,
}: {
  sectionName: string;
  sectionNames: string[];
  items: MenuItemData[];
  itemsLoading: boolean;
  onClose: () => void;
  onNotice: (message: string) => void;
  // Modo borrador (Etapa 4): las membresías se mueven en el
  // BORRADOR, no en el menú en vivo.
  draft?: boolean;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [failure, setFailure] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["menu-categories"] });
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
    if (draft) {
      void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
      void queryClient.invalidateQueries({
        queryKey: ["menu-draft-state"],
      });
    }
  };
  const showError = (err: unknown) =>
    setFailure(
      err instanceof Error
        ? terr(err.message)
        : t("No se pudieron guardar los platillos. Inténtalo de nuevo."),
    );

  const assign = useMutation({
    mutationFn: (dishIds: number[]) =>
      api.assignDishesToCategory({
        staffToken,
        draft: draft || undefined,
        category: sectionName,
        dishIds,
      }),
    onSuccess: (data) => {
      setFailure("");
      setSelected(new Set());
      invalidate();
      onNotice(
        data.added === 1
          ? t("1 platillo se agregó a «{name}».", { name: sectionName })
          : t("{count} platillos se agregaron a «{name}».", {
              count: data.added,
              name: sectionName,
            }),
      );
    },
    onError: showError,
  });

  // Quitar de ESTA sección: el platillo sigue en las demás que
  // tenga. El servidor rechaza si es su única sección y el error
  // se muestra aquí en el panel.
  const removeOne = useMutation({
    mutationFn: (dish: MenuItemData) =>
      api.removeDishFromCategory({
        staffToken,
        draft: draft || undefined,
        category: sectionName,
        dishId: dish.id,
      }),
    onSuccess: (_data, dish) => {
      setFailure("");
      invalidate();
      onNotice(
        t("«{dish}» ya no está en «{name}».", {
          dish: tx(dish.name),
          name: sectionName,
        }),
      );
    },
    onError: showError,
  });

  const busy = assign.isPending || removeOne.isPending;

  // Grupos por categoría PRIMARIA: primero la sección abierta,
  // luego las demás en el orden oficial del menú y al final las
  // categorías que no estén en la tabla. Dentro de cada grupo se
  // conserva el orden del menú (el orden en que llegan los
  // platillos). La búsqueda también mira las demás secciones del
  // platillo (sus membresías).
  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (item: MenuItemData) =>
      !needle ||
      item.name.toLowerCase().includes(needle) ||
      (item.categories ?? [item.category]).some((name) =>
        name.toLowerCase().includes(needle),
      );
    const map = new Map<string, MenuItemData[]>();
    for (const item of items) {
      if (!matches(item)) continue;
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    const orderOf = (name: string) =>
      name === sectionName
        ? -1
        : sectionNames.indexOf(name) === -1
          ? sectionNames.length
          : sectionNames.indexOf(name);
    return [...map.entries()].sort((a, b) => orderOf(a[0]) - orderOf(b[0]));
  }, [items, query, sectionName, sectionNames]);

  // Las secciones de un platillo (membresías): la casilla marcada
  // significa «es miembro de ESTA sección».
  const membershipsOf = (item: MenuItemData) =>
    item.categories ?? [item.category];
  const isMember = (item: MenuItemData) =>
    membershipsOf(item).includes(sectionName);

  const hereCount = items.filter((item) => isMember(item)).length;

  const toggle = (id: number, checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  // Marcar un platillo que no está lo deja listo para agregarlo
  // con el botón del pie; DESMARCAR uno que ya está lo quita de
  // esta sección al momento (sigue en las demás).
  const onToggleDish = (item: MenuItemData, checked: boolean) => {
    if (isMember(item)) {
      if (!checked) removeOne.mutate(item);
    } else {
      toggle(item.id, checked);
    }
  };

  const dishCountText = (count: number) =>
    count === 0
      ? t("Sin platillos")
      : count === 1
        ? t("1 platillo")
        : t("{count} platillos", { count });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("Platillos de «{name}»", { name: sectionName })}
    >
      <button
        type="button"
        aria-label={t("Cerrar")}
        onClick={onClose}
        className="absolute inset-0 hidden h-full w-full cursor-default sm:block"
      />
      <div
        data-testid="section-dishes-panel"
        className="relative flex h-full w-full flex-col bg-[var(--surface)] shadow-2xl sm:h-auto sm:max-h-[92vh] sm:max-w-lg sm:rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-lg font-extrabold leading-tight">
              {t("Platillos de «{name}»", { name: sectionName })}
            </p>
            <p className="text-sm text-[var(--dim)]">
              {dishCountText(hereCount)}
            </p>
          </div>
          <button
            type="button"
            data-testid="section-dishes-close"
            aria-label={t("Cerrar")}
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="border-b border-[var(--border)] px-4 py-3">
          <p className="text-sm text-[var(--dim)]">
            {t("Un platillo puede estar en varias categorías a la vez; marcarlo aquí NO lo quita de las demás.")}
          </p>
          <input
            type="search"
            data-testid="assign-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Buscar platillos")}
            aria-label={t("Buscar platillos")}
            className="mt-2 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none focus:ring-2 focus:ring-black"
          />
          {failure ? (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
            >
              {failure}
            </p>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
          {itemsLoading ? (
            <SkeletonRows className="mt-2" count={5} />
          ) : groups.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--dim)]">
              {t("Ningún platillo coincide con tu búsqueda.")}
            </p>
          ) : (
            groups.map(([categoryName, list]) => (
              <section
                key={categoryName}
                aria-label={tx(categoryName)}
                className="mt-2"
              >
                <h4 className="py-1 text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
                  {tx(categoryName)}
                </h4>
                <ul className="divide-y divide-[var(--border)]">
                  {list.map((item) => {
                    const here = isMember(item);
                    // Dónde más vive el platillo, para que el dueño
                    // siempre vea sus demás secciones.
                    const others = membershipsOf(item).filter(
                      (name) => name !== sectionName,
                    );
                    return (
                      <li key={item.id} className="py-2.5">
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            data-testid={"assign-dish-" + item.id}
                            checked={here || selected.has(item.id)}
                            disabled={busy}
                            onChange={(event) =>
                              onToggleDish(item, event.target.checked)
                            }
                            aria-label={tx(item.name)}
                            className="h-6 w-6 shrink-0 accent-[#a31621] disabled:opacity-60"
                          />
                          <img
                            src={productPhoto(item)}
                            alt=""
                            className="h-11 w-11 shrink-0 rounded-lg object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold leading-snug">
                              {tx(item.name)}
                            </p>
                            {here ? (
                              others.length > 0 ? (
                                <p className="mt-0.5 text-xs text-[var(--dim)]">
                                  {t("También en: {names}", {
                                    names: others.map((name) => tx(name)).join(", "),
                                  })}
                                </p>
                              ) : null
                            ) : (
                              <p className="mt-0.5 text-xs text-[var(--dim)]">
                                {t("Está en: {names}", {
                                  names: membershipsOf(item).map((name) => tx(name)).join(", "),
                                })}
                              </p>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-[var(--border)] px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-[var(--dim)]">
            {t("Marca los platillos que quieras agregar a esta sección.")}
          </p>
          <button
            type="button"
            data-testid="assign-apply"
            disabled={busy || selected.size === 0}
            onClick={() => assign.mutate([...selected])}
            className="min-h-11 shrink-0 rounded-full bg-[#a31621] px-4 font-semibold text-white disabled:opacity-40"
          >
            {selected.size === 1
              ? t("Agregar 1 platillo a esta sección")
              : t("Agregar {count} platillos a esta sección", { count: selected.size })}
          </button>
        </div>
      </div>
    </div>
  );
}

function AdminMenuSections({
  sections,
  items,
  itemsLoading,
  loading,
  error,
  onRetry,
  onNotice,
  draft = false,
}: {
  sections: MenuSectionData[];
  items: MenuItemData[];
  itemsLoading: boolean;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onNotice: (message: string) => void;
  // Modo borrador (Etapa 4): las secciones se editan en el
  // BORRADOR, no en el menú en vivo.
  draft?: boolean;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [failure, setFailure] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["menu-categories"] });
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
    if (draft) {
      void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
      void queryClient.invalidateQueries({
        queryKey: ["menu-draft-state"],
      });
    }
  };
  const showError = (err: unknown) =>
    setFailure(
      err instanceof Error
        ? terr(err.message)
        : t("No se pudo guardar la sección. Inténtalo de nuevo."),
    );

  const create = useMutation({
    mutationFn: (name: string) =>
      api.createMenuCategory({ staffToken, draft: draft || undefined, name }),
    onSuccess: (_data, name) => {
      setFailure("");
      setNewName("");
      invalidate();
      onNotice(
        t("Sección «{name}» creada: aparece al final de Inicio. Para llenarla, toca «Platillos» en su fila y marca los que quieras agregar.", {
          name,
        }),
      );
    },
    onError: showError,
  });

  const rename = useMutation({
    mutationFn: (args: { from: string; to: string }) =>
      api.renameMenuCategory({ staffToken, draft: draft || undefined, ...args }),
    onSuccess: (_data, args) => {
      setFailure("");
      setRenaming(null);
      invalidate();
      onNotice(
        t("La sección ahora se llama «{name}» y sus platillos se movieron con ella.", {
          name: args.to,
        }),
      );
    },
    onError: showError,
  });

  const move = useMutation({
    mutationFn: (args: { name: string; direction: "up" | "down" }) =>
      api.moveMenuCategory({ staffToken, draft: draft || undefined, ...args }),
    onSuccess: () => {
      setFailure("");
      invalidate();
      onNotice(t("El orden de las secciones se actualizó."));
    },
    onError: showError,
  });

  const setVisible = useMutation({
    mutationFn: (args: { name: string; visible: boolean }) =>
      api.setMenuCategoryVisible({ staffToken, draft: draft || undefined, ...args }),
    onSuccess: (_data, args) => {
      setFailure("");
      invalidate();
      onNotice(
        args.visible
          ? t("Sección «{name}» visible otra vez en Inicio.", {
              name: args.name,
            })
          : t("Sección «{name}» oculta: sus platillos no se ven ni se pueden pedir.", {
              name: args.name,
            }),
      );
    },
    onError: showError,
  });

  const remove = useMutation({
    mutationFn: (name: string) =>
      api.deleteMenuCategory({ staffToken, draft: draft || undefined, name }),
    onSuccess: (_data, name) => {
      setFailure("");
      setConfirmDelete(null);
      invalidate();
      onNotice(t("Sección «{name}» borrada.", { name }));
    },
    onError: showError,
  });

  const busy =
    create.isPending ||
    rename.isPending ||
    move.isPending ||
    setVisible.isPending ||
    remove.isPending;

  const submitCreate = () => {
    const name = newName.trim();
    if (!name) {
      setFailure(t("Escribe el nombre de la sección."));
      return;
    }
    setFailure("");
    create.mutate(name);
  };

  const submitRename = (from: string) => {
    const to = renameValue.trim();
    if (!to) {
      setFailure(t("Escribe el nombre nuevo de la sección."));
      return;
    }
    setFailure("");
    rename.mutate({ from, to });
  };

  const dishCountText = (count: number) =>
    count === 0
      ? t("Sin platillos")
      : count === 1
        ? t("1 platillo")
        : t("{count} platillos", { count });

  return (
    <section
      aria-label={t("Secciones del menú")}
      className="mt-6 rounded-2xl border border-[var(--border)] p-4"
    >
      <h3 className="text-lg font-bold">{t("Secciones del menú")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("El orden y la visibilidad de las secciones que ven los clientes en Inicio. Al ocultar una sección, sus platillos dejan de verse y de pedirse hasta que la vuelvas a mostrar.")}
      </p>

      {failure ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {failure}
        </p>
      ) : null}

      {loading ? (
        <SkeletonRows className="mt-4" count={4} />
      ) : error ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("No se pudieron cargar las secciones.")}{" "}
          <button type="button" className="font-bold underline" onClick={onRetry}>
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {sections.map((section, index) => (
              <li key={section.name} className="py-3">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 font-semibold leading-snug">
                    {tx(section.name)}
                  </p>
                  <span
                    className={
                      "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold " +
                      (section.visible
                        ? "bg-[#e8f7ee] text-[#0d6e35]"
                        : "bg-[var(--space-surface-alt)] text-[var(--dim)]")
                    }
                  >
                    {section.visible
                      ? t("Visible en Inicio")
                      : t("Oculta en Inicio")}
                  </span>
                </div>
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  {dishCountText(section.dishCount)}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || index === 0}
                    aria-label={t("Subir «{name}»", { name: section.name })}
                    onClick={() =>
                      move.mutate({ name: section.name, direction: "up" })
                    }
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] disabled:opacity-40"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 14l7-7 7 7" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    disabled={busy || index === sections.length - 1}
                    aria-label={t("Bajar «{name}»", { name: section.name })}
                    onClick={() =>
                      move.mutate({ name: section.name, direction: "down" })
                    }
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] disabled:opacity-40"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 10l7 7 7-7" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    data-testid={"section-dishes-" + section.name}
                    onClick={() => {
                      setAssigning(section.name);
                      setRenaming(null);
                      setConfirmDelete(null);
                    }}
                    className="min-h-11 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
                  >
                    {section.dishCount === 0
                      ? t("Agregar platillos")
                      : t("Platillos")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={section.visible}
                    onClick={() =>
                      setVisible.mutate({
                        name: section.name,
                        visible: !section.visible,
                      })
                    }
                    className="min-h-11 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
                  >
                    {section.visible ? t("Ocultar") : t("Mostrar")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRenaming(
                        renaming === section.name ? null : section.name,
                      );
                      setRenameValue(section.name);
                      setConfirmDelete(null);
                    }}
                    className="min-h-11 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
                  >
                    {t("Renombrar")}
                  </button>
                  <button
                    type="button"
                    disabled={busy || section.dishCount > 0}
                    title={
                      section.dishCount > 0
                        ? t("Primero mueve o elimina sus platillos para poder borrar esta sección.")
                        : undefined
                    }
                    onClick={() => {
                      setConfirmDelete(
                        confirmDelete === section.name ? null : section.name,
                      );
                      setRenaming(null);
                    }}
                    className="min-h-11 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold disabled:opacity-40"
                  >
                    {t("Borrar")}
                  </button>
                </div>

                {section.dishCount > 0 ? (
                  <p className="mt-2 text-xs text-[var(--dim)]">
                    {t("Primero mueve o elimina sus platillos para poder borrar esta sección.")}
                  </p>
                ) : null}

                {renaming === section.name ? (
                  <div className="mt-3">
                    <label
                        htmlFor={"admin-rename-section-" + section.name}
                        className="block text-sm font-semibold"
                      >
                        {t("Nombre nuevo")}
                      </label>
                      <input
                        id={"admin-rename-section-" + section.name}
                        {...FIELDS.renameMenuCategory.to}
                        value={renameValue}
                        onChange={(event) => setRenameValue(event.target.value)}
                        className="mt-1 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 outline-none focus:ring-2 focus:ring-black"
                      />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                      type="button"
                      disabled={busy}
                      onClick={() => submitRename(section.name)}
                      className="min-h-11 rounded-full bg-black px-4 font-semibold text-white disabled:opacity-40"
                    >
                      {t("Guardar")}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRenaming(null)}
                      className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold disabled:opacity-40"
                    >
                      {t("Cancelar")}
                    </button>
                    </div>
                  </div>
                ) : null}

                {confirmDelete === section.name && section.dishCount === 0 ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <p className="min-w-44 flex-1 text-sm font-semibold">
                      {t("¿Borrar la sección «{name}»? Ya no tiene platillos.", {
                        name: section.name,
                      })}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => remove.mutate(section.name)}
                      className="min-h-11 rounded-full bg-[#b02a12] px-4 font-semibold text-white disabled:opacity-40"
                    >
                      {t("Borrar")}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDelete(null)}
                      className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold disabled:opacity-40"
                    >
                      {t("Cancelar")}
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          <div className="mt-2 border-t border-[var(--border)] pt-4">
            <label
              htmlFor="admin-new-section"
              className="block text-sm font-semibold"
            >
              {t("Nombre de la sección nueva")}
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="admin-new-section"
                {...FIELDS.createMenuCategory.name}
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder={t("Ej.: Mariscos")}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--border)] px-3 outline-none focus:ring-2 focus:ring-black"
              />
              <button
                type="button"
                disabled={busy || !newName.trim()}
                onClick={submitCreate}
                className="min-h-11 shrink-0 rounded-full bg-black px-4 font-semibold text-white disabled:opacity-40"
              >
                {t("Agregar sección")}
              </button>
            </div>
          </div>
        </>
      )}

      {assigning && sections.some((section) => section.name === assigning) ? (
        <AdminSectionDishesPanel
          sectionName={assigning}
          sectionNames={sections.map((section) => section.name)}
          items={items}
          itemsLoading={itemsLoading}
          onClose={() => setAssigning(null)}
          onNotice={onNotice}
          draft={draft}
        />
      ) : null}
    </section>
  );
}

// La biblioteca central de grupos de modificadores (Etapa 2 del
// administrador profesional de menús): los grupos compartidos se
// crean, editan y eliminan AQUÍ, en un solo lugar, y cada platillo
// los vincula desde su editor. Editar un grupo con platillos
// vinculados pide confirmación con la lista de afectados (aplicar
// a todos); eliminarlo con vínculos lo bloquea el servidor y el
// error nombra los platillos.
function AdminModifierLibrary({
  onNotice,
  draft = false,
}: {
  onNotice: (message: string) => void;
  // Modo borrador (Etapa 4): la biblioteca que se edita es la
  // del BORRADOR; la de los clientes no cambia hasta publicar.
  draft?: boolean;
}) {
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const libraryQuery = useQuery({
    queryKey: ["modifier-groups", draft ? "draft" : "live"],
    queryFn: () =>
      api.listModifierGroups({ staffToken, draft: draft || undefined }),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  const libraryGroups = useMemo(
    () => libraryQuery.data?.groups ?? [],
    [libraryQuery.data],
  );
  const [editing, setEditing] = useState<{
    id: number | null;
    internalName: string;
    description: string;
    draft: ChoiceGroupDraft;
  } | null>(null);
  const [confirmApply, setConfirmApply] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState("");

  const invalidateLibrary = () => {
    void queryClient.invalidateQueries({ queryKey: ["modifier-groups"] });
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
    if (draft) {
      void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
      void queryClient.invalidateQueries({
        queryKey: ["menu-draft-state"],
      });
    }
  };
  const friendlyError = (err: unknown, fallback: string) =>
    err instanceof Error &&
    !/foreign key|sqlite|constraint failed/i.test(err.message)
      ? terr(err.message)
      : fallback;

  const saveGroup = useMutation({
    mutationFn: (args: {
      id: number | null;
      internalName: string;
      description: string;
      draft: ChoiceGroupDraft;
    }) => {
      const group = savedGroupDef(args.draft);
      const title = args.draft.group.trim();
      if (args.id === null) {
        return api.createModifierGroup({
          staffToken,
          draft: draft || undefined,
          internalName: args.internalName,
          title,
          description: args.description,
          group,
        });
      }
      return api.updateModifierGroup({
        staffToken,
        draft: draft || undefined,
        id: args.id,
        internalName: args.internalName,
        title,
        description: args.description,
        group,
      });
    },
    onSuccess: (data, variables) => {
      invalidateLibrary();
      setEditing(null);
      setConfirmApply(false);
      setFormError("");
      if (variables.id === null) {
        onNotice(
          t("Grupo «{name}» creado en la biblioteca.", {
            name: variables.internalName,
          }),
        );
      } else if (
        typeof (data as { affectedItems?: number }).affectedItems ===
          "number" &&
        (data as { affectedItems?: number }).affectedItems! > 0
      ) {
        onNotice(
          t("Grupo «{name}» guardado y aplicado a {n} platillos.", {
            name: variables.internalName,
            n: (data as { affectedItems?: number }).affectedItems!,
          }),
        );
      } else {
        onNotice(
          t("Grupo «{name}» guardado en la biblioteca.", {
            name: variables.internalName,
          }),
        );
      }
    },
    onError: (err) =>
      setFormError(
        friendlyError(err, t("No se pudo guardar el grupo.")),
      ),
  });

  const deleteGroup = useMutation({
    mutationFn: (id: number) =>
      api.deleteModifierGroup({ staffToken, draft: draft || undefined, id }),
    onSuccess: (_data, id) => {
      invalidateLibrary();
      setConfirmDeleteId(null);
      setDeleteError("");
      const lib = libraryGroups.find((entry) => entry.id === id);
      onNotice(
        t("Grupo «{name}» eliminado de la biblioteca.", {
          name: lib?.internalName ?? "",
        }),
      );
    },
    onError: (err) =>
      setDeleteError(
        friendlyError(err, t("No se pudo eliminar el grupo.")),
      ),
  });

  const editingLinked =
    editing && editing.id !== null
      ? libraryGroups.find((entry) => entry.id === editing.id)
      : undefined;

  const submitEditing = () => {
    if (!editing) return;
    if (!editing.internalName.trim()) {
      setFormError(t("Escribe el nombre interno del grupo."));
      return;
    }
    if (!editing.draft.group.trim()) {
      setFormError(t("Escribe el título que verá el cliente."));
      return;
    }
    const problem = choiceGroupsProblem([editing.draft], t);
    if (problem) {
      setFormError(problem);
      return;
    }
    // Con platillos vinculados, guardar ES aplicar a todos: primero
    // se muestra a cuántos y cuáles afecta y se confirma.
    if (
      editingLinked &&
      editingLinked.linkedItems.length > 0 &&
      !confirmApply
    ) {
      setConfirmApply(true);
      return;
    }
    setFormError("");
    saveGroup.mutate({
      id: editing.id,
      internalName: editing.internalName.trim(),
      description: editing.description.trim(),
      draft: editing.draft,
    });
  };

  return (
    <div className="mt-6 rounded-xl border border-[var(--border)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold">{t("Biblioteca de grupos")}</h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {t("Los grupos de opciones que se repiten en varios platillos (las carnes, las salsas…) viven aquí una sola vez: se vinculan a cada platillo desde su editor y se editan en este único lugar. Cada platillo puede traer sus propios ajustes encima, sin tocar el original.")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError("");
            setConfirmApply(false);
            setEditing({
              id: null,
              internalName: "",
              description: "",
              draft: emptyChoiceGroupDraft(),
            });
          }}
          className="min-h-11 shrink-0 rounded-full bg-black px-4 font-semibold text-white"
        >
          {t("+ Nuevo grupo")}
        </button>
      </div>

      {libraryQuery.isPending ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{t("Cargando…")}</p>
      ) : libraryQuery.isError ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-[#b02a12]">
            {t("No se pudo cargar la biblioteca.")}
          </p>
          <button
            type="button"
            onClick={() => void libraryQuery.refetch()}
            className="mt-1.5 min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold"
          >
            {t("Reintentar")}
          </button>
        </div>
      ) : libraryGroups.length === 0 && !editing ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("Todavía no hay grupos en la biblioteca. Crea el primero o guarda aquí un grupo desde el editor de un platillo.")}
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {libraryGroups.map((lib) => (
            <div
              key={lib.id}
              className="rounded-lg bg-[var(--space-surface-alt)] p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {lib.internalName}
                    <span className="ml-2 text-sm font-normal text-[var(--dim)]">
                      {tx(lib.title)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    {lib.group.required
                      ? t("Obligatorio")
                      : t("Opcional")}
                    {" · "}
                    {lib.group.multi
                      ? t("Varias opciones")
                      : t("Una opción")}
                    {" · "}
                    {lib.group.options
                      .map((option) => tx(option.name))
                      .join(", ")}
                  </p>
                  <p className="mt-0.5 text-xs">
                    {lib.linkedItems.length === 0
                      ? t("Sin platillos vinculados.")
                      : lib.linkedItems.length === 1
                        ? t("Lo usa 1 platillo: {names}.", {
                            names: lib.linkedItems
                              .map((entry) => entry.itemName)
                              .join(", "),
                          })
                        : t("Lo usan {n} platillos: {names}.", {
                            n: lib.linkedItems.length,
                            names: lib.linkedItems
                              .map((entry) => entry.itemName)
                              .join(", "),
                          })}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFormError("");
                      setConfirmApply(false);
                      setEditing({
                        id: lib.id,
                        internalName: lib.internalName,
                        description: lib.description,
                        draft: {
                          ...libraryGroupToDraft(lib),
                          libraryGroupId: null,
                          libraryInternalName: null,
                          hiddenOptions: [],
                        },
                      });
                    }}
                    className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold"
                  >
                    {t("Editar")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError("");
                      setConfirmDeleteId(lib.id);
                    }}
                    className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold text-[#b02a12]"
                  >
                    {t("Eliminar")}
                  </button>
                </div>
              </div>
              {confirmDeleteId === lib.id ? (
                <div className="mt-2 rounded-lg bg-white p-2.5">
                  <p className="text-sm font-semibold">
                    {lib.linkedItems.length > 0
                      ? t("Este grupo tiene platillos vinculados: al intentar eliminarlo, el sistema te dirá cuáles son. Desvincúlalo primero de cada platillo.")
                      : t("¿Eliminar «{name}» de la biblioteca?", {
                          name: lib.internalName,
                        })}
                  </p>
                  <div className="mt-1.5 flex gap-2">
                    <button
                      type="button"
                      disabled={deleteGroup.isPending}
                      onClick={() => {
                        setDeleteError("");
                        deleteGroup.mutate(lib.id);
                      }}
                      className="min-h-9 flex-1 rounded-lg bg-[#b02a12] px-3 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      {t("Sí, eliminar")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-9 rounded-lg bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
                    >
                      {t("Cancelar")}
                    </button>
                  </div>
                  {deleteError ? (
                    <p className="mt-1.5 text-sm font-semibold text-[#b02a12]">
                      {deleteError}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {editing ? (
        <div className="mt-3 rounded-xl border-2 border-black p-3">
          <p className="text-sm font-bold">
            {editing.id === null
              ? t("Grupo nuevo en la biblioteca")
              : t("Editar «{name}»", { name: editing.internalName })}
          </p>
          <label
            htmlFor="library-internal-name"
            className="mt-3 block text-sm font-semibold"
          >
            {t("Nombre interno")}
          </label>
          <input
            id="library-internal-name"
            value={editing.internalName}
            onChange={(event) =>
              setEditing({ ...editing, internalName: event.target.value })
            }
            placeholder={t("Ej. Carnes base")}
            className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] px-2 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
          />
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {t("Es el nombre con el que TÚ lo buscas en tu biblioteca; el cliente no lo ve.")}
          </p>
          <label
            htmlFor="library-description"
            className="mt-3 block text-sm font-semibold"
          >
            {t("Descripción interna")}
          </label>
          <input
            id="library-description"
            value={editing.description}
            onChange={(event) =>
              setEditing({ ...editing, description: event.target.value })
            }
            className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] px-2 outline-none focus:ring-2 focus:ring-black"
          />
          <p className="mt-3 text-sm font-semibold">
            {t("Título que ve el cliente y sus opciones")}
          </p>
          <div className="mt-1">
            <AdminChoiceGroupsEditor
              bare
              groups={[editing.draft]}
              onChange={(next) =>
                setEditing({
                  ...editing,
                  draft: next[0] ?? editing.draft,
                })
              }
              copySources={[]}
              idPrefix="library-group"
              draft={draft}
            />
          </div>
          {confirmApply && editingLinked ? (
            <p className="mt-2 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm">
              {editingLinked.linkedItems.length === 1
                ? t("Este grupo lo usa 1 platillo: {names}.", {
                    names: editingLinked.linkedItems
                      .map((entry) => entry.itemName)
                      .join(", "),
                  })
                : t("Este grupo lo usan {n} platillos: {names}.", {
                    n: editingLinked.linkedItems.length,
                    names: editingLinked.linkedItems
                      .map((entry) => entry.itemName)
                      .join(", "),
                  })}{" "}
              {t("Al aplicar, el cambio llega a todos, conservando los ajustes propios de cada platillo.")}
            </p>
          ) : null}
          {formError ? (
            <p className="mt-2 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]" role="alert">
              {formError}
            </p>
          ) : null}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={saveGroup.isPending}
              onClick={submitEditing}
              className="min-h-10 flex-1 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              {confirmApply ? t("Aplicar a todos") : t("Guardar")}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setConfirmApply(false);
              }}
              className="min-h-10 rounded-full bg-[var(--space-surface-alt)] px-4 text-sm font-semibold"
            >
              {t("Cancelar")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Menús programados con horario (Etapa 5 del Administrador
// Profesional de Menús). Además del MENÚ PRINCIPAL (el menú de
// siempre, activo siempre), el dueño puede crear menús que se
// SUMAN a la oferta durante su ventana: «Menú de noche» de
// viernes y sábado, «Menú de fin de semana», etc. Cada menú
// elige sus sucursales, sus platillos (a mano o por sección
// completa) y su horario: varias bandas por día, bandas que
// cruzan la medianoche y excepciones por fecha, en hora de
// Montréal. Un platillo marcado «solo en este menú» sale del
// principal y solo se puede pedir en la ventana de sus menús.
// ESTAS definiciones son configuración operativa: se aplican AL
// MOMENTO al guardar, fuera del borrador — por eso esta sección
// no sigue el modo borrador de la pantalla.
type ScheduledMenuData = ApiResponse<
  typeof api,
  "listScheduledMenus"
>["menus"][number];

interface ScheduledMenuDraftState {
  id: number | null;
  name: string;
  active: boolean;
  branches: string[];
  categories: string[];
  days: MenuTimeBand[][];
  exceptions: { date: string; off: boolean; bands: MenuTimeBand[] }[];
  // Platillos elegidos a mano: clave → «solo en este menú».
  items: Record<string, boolean>;
}

function scheduledMenuDraftFrom(
  menu: ScheduledMenuData,
): ScheduledMenuDraftState {
  const items: Record<string, boolean> = {};
  for (const item of menu.items) items[item.itemKey] = item.exclusive;
  return {
    id: menu.id,
    name: menu.name,
    active: menu.active,
    branches: [...menu.branches],
    categories: [...menu.categories],
    days: menu.schedule.days.map((bands) =>
      bands.map((band) => ({ ...band })),
    ),
    exceptions: menu.schedule.exceptions.map((exception) => ({
      date: exception.date,
      off: exception.off,
      bands: exception.bands.map((band) => ({ ...band })),
    })),
    items,
  };
}

function emptyScheduledMenuDraft(): ScheduledMenuDraftState {
  return {
    id: null,
    name: "",
    active: true,
    branches: [],
    categories: [],
    days: DAY_NAMES.map(() => []),
    exceptions: [],
    items: {},
  };
}

// Resumen corto del horario para la lista de menús: cuántos días
// tienen bandas, si alguna cruza la medianoche y cuántas
// excepciones hay.
function scheduledMenuSummary(
  menu: ScheduledMenuData,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const daysWithBands = menu.schedule.days.filter(
    (bands) => bands.length > 0,
  ).length;
  const crosses = menu.schedule.days.some((bands) =>
    bands.some((band) => band.end <= band.start),
  );
  if (daysWithBands === 0 && menu.schedule.exceptions.length === 0) {
    return t("Sin horario: nunca está en ventana");
  }
  const parts: string[] = [];
  if (daysWithBands > 0) {
    parts.push(
      daysWithBands === 1
        ? t("1 día con bandas")
        : t("{n} días con bandas", { n: daysWithBands }),
    );
  }
  if (crosses) parts.push(t("cruza la medianoche"));
  if (menu.schedule.exceptions.length > 0) {
    parts.push(
      menu.schedule.exceptions.length === 1
        ? t("1 excepción por fecha")
        : t("{n} excepciones por fecha", {
            n: menu.schedule.exceptions.length,
          }),
    );
  }
  return parts.join(" · ");
}

function AdminScheduledMenus({
  items,
  onNotice,
}: {
  // Los platillos EN VIVO del catálogo (los menús programados
  // son configuración en vivo, aunque la pantalla esté en modo
  // borrador para el contenido).
  items: MenuItemData[];
  onNotice: (message: string) => void;
}) {
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const [editing, setEditing] =
    useState<ScheduledMenuDraftState | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(
    null,
  );
  const [formError, setFormError] = useState("");
  const [deleteError, setDeleteError] = useState("");

  const menusQuery = useQuery({
    queryKey: ["scheduled-menus"],
    queryFn: () => api.listScheduledMenus({ staffToken }),
    staleTime: 10000,
    gcTime: STAFF_GC_TIME,
  });
  const menus = useMemo(
    () => menusQuery.data?.menus ?? [],
    [menusQuery.data],
  );
  const sectionsQuery = useQuery({
    queryKey: ["menu-categories", "live"],
    queryFn: () => api.listMenuCategories({ staffToken }),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  const sectionNames = useMemo(
    () => (sectionsQuery.data?.categories ?? []).map((entry) => entry.name),
    [sectionsQuery.data],
  );

  const friendlyError = (err: unknown, fallback: string) =>
    err instanceof Error &&
    !/foreign key|sqlite|constraint failed/i.test(err.message)
      ? terr(err.message)
      : fallback;

  const invalidateMenus = () => {
    void queryClient.invalidateQueries({ queryKey: ["scheduled-menus"] });
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
  };

  const saveMenu = useMutation({
    mutationFn: async (draft: ScheduledMenuDraftState) => {
      const schedule: MenuSchedule = {
        days: draft.days,
        exceptions: draft.exceptions,
      };
      const payloadItems = Object.entries(draft.items).map(
        ([itemKey, exclusive]) => ({ itemKey, exclusive }),
      );
      let id = draft.id;
      if (id === null) {
        const created = await api.createScheduledMenu({
          staffToken,
          name: draft.name.trim(),
        });
        id = created.menu.id;
      }
      return await api.updateScheduledMenu({
        staffToken,
        id,
        name: draft.name.trim(),
        active: draft.active,
        branches: draft.branches as typeof BRANCHES[number][],
        categories: draft.categories,
        schedule,
        items: payloadItems,
      });
    },
    onSuccess: (data) => {
      invalidateMenus();
      setEditing(null);
      setFormError("");
      onNotice(
        t("Menú «{name}» guardado: ya está aplicado en vivo.", {
          name: data.menu.name,
        }),
      );
    },
    onError: (err) =>
      setFormError(friendlyError(err, t("No se pudo guardar el menú."))),
  });

  const deleteMenu = useMutation({
    mutationFn: (id: number) =>
      api.deleteScheduledMenu({ staffToken, id }),
    onSuccess: (_data, id) => {
      invalidateMenus();
      setConfirmDeleteId(null);
      setDeleteError("");
      const menu = menus.find((entry) => entry.id === id);
      onNotice(
        t("Menú «{name}» eliminado: sus platillos volvieron al menú principal.", {
          name: menu?.name ?? "",
        }),
      );
    },
    onError: (err) =>
      setDeleteError(friendlyError(err, t("No se pudo eliminar el menú."))),
  });

  const submitEditing = () => {
    if (!editing) return;
    if (!editing.name.trim()) {
      setFormError(t("Escribe el nombre del menú."));
      return;
    }
    setFormError("");
    saveMenu.mutate(editing);
  };

  const bandEditor = (
    bands: MenuTimeBand[],
    onChange: (next: MenuTimeBand[]) => void,
    idPrefix: string,
  ) => (
    <div className="space-y-1.5">
      {bands.map((band, index) => (
        <div key={index} className="flex items-center gap-2">
          <input
            type="time"
            aria-label={t("Apertura")}
            value={band.start}
            onChange={(event) => {
              const next = bands.map((candidate, i) =>
                i === index
                  ? { ...candidate, start: event.target.value }
                  : candidate,
              );
              onChange(next);
            }}
            className="min-h-10 rounded-lg border border-[var(--border)] px-2 outline-none focus:ring-2 focus:ring-black"
          />
          <span aria-hidden="true">–</span>
          <input
            type="time"
            aria-label={t("Cierre")}
            value={band.end}
            onChange={(event) => {
              const next = bands.map((candidate, i) =>
                i === index
                  ? { ...candidate, end: event.target.value }
                  : candidate,
              );
              onChange(next);
            }}
            className="min-h-10 rounded-lg border border-[var(--border)] px-2 outline-none focus:ring-2 focus:ring-black"
          />
          <button
            type="button"
            onClick={() =>
              onChange(bands.filter((_, i) => i !== index))
            }
            className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold text-[#b02a12]"
          >
            {t("Quitar")}
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([...bands, { start: "18:00", end: "22:00" }])
        }
        className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold"
      >
        {t("+ Agregar banda")}
      </button>
      <span className="sr-only">{idPrefix}</span>
    </div>
  );

  return (
    <div className="mt-6 rounded-xl border border-[var(--border)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold">{t("Menús programados")}</h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {t("Además de tu menú de siempre (el «Menú principal», activo siempre), puedes tener menús especiales con horario: un «Menú de noche», uno de fin de semana… Durante su ventana, sus platillos se SUMAN a la oferta y el cliente los ve con la etiqueta del menú. Un platillo marcado «solo en este menú» no se vende fuera de la ventana. Todo esto se aplica AL MOMENTO al guardar: no pasa por el borrador.")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError("");
            setEditing(emptyScheduledMenuDraft());
          }}
          className="min-h-11 shrink-0 rounded-full bg-black px-4 font-semibold text-white"
        >
          {t("+ Nuevo menú")}
        </button>
      </div>

      <div className="mt-3 rounded-lg bg-[var(--space-surface-alt)] p-3">
        <p className="font-semibold">
          {t("Menú principal")}
          <span className="ml-2 rounded-full bg-[#e8f7ee] px-2 py-0.5 text-xs font-bold text-[#0d6e35]">
            {t("Siempre activo")}
          </span>
        </p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {t("Es el menú de siempre: todos los platillos que no estén marcados «solo en este menú» en un menú programado. Se edita en esta misma pantalla, con su borrador y publicación.")}
        </p>
      </div>

      {menusQuery.isPending ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{t("Cargando…")}</p>
      ) : menusQuery.isError ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-[#b02a12]">
            {t("No se pudieron cargar los menús programados.")}
          </p>
          <button
            type="button"
            onClick={() => void menusQuery.refetch()}
            className="mt-1.5 min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3.5 text-sm font-semibold"
          >
            {t("Reintentar")}
          </button>
        </div>
      ) : menus.length === 0 && !editing ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("Todavía no tienes menús programados. Crea el primero con «+ Nuevo menú».")}
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {menus.map((menu) => (
            <div
              key={menu.id}
              className="rounded-lg bg-[var(--space-surface-alt)] p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {tx(menu.name)}
                    <span
                      className={
                        "ml-2 rounded-full px-2 py-0.5 text-xs font-bold " +
                        (menu.active
                          ? "bg-[#e8f7ee] text-[#0d6e35]"
                          : "bg-[#fdecea] text-[#b02a12]")
                      }
                    >
                      {menu.active ? t("Encendido") : t("Apagado")}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    {menu.branches.length === 0
                      ? t("Las tres sucursales")
                      : menu.branches.map(branchShortName).join(", ")}
                    {" · "}
                    {scheduledMenuSummary(menu, t)}
                  </p>
                  <p className="mt-0.5 text-xs">
                    {menu.items.length === 0 && menu.categories.length === 0
                      ? t("Sin platillos todavía.")
                      : t("{direct} elegidos a mano ({exclusive} solo de este menú) y {sections} secciones completas.", {
                          direct: menu.items.length,
                          exclusive: menu.items.filter(
                            (item) => item.exclusive,
                          ).length,
                          sections: menu.categories.length,
                        })}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFormError("");
                      setEditing(scheduledMenuDraftFrom(menu));
                    }}
                    className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold"
                  >
                    {t("Editar")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError("");
                      setConfirmDeleteId(menu.id);
                    }}
                    className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold text-[#b02a12]"
                  >
                    {t("Eliminar")}
                  </button>
                </div>
              </div>
              {confirmDeleteId === menu.id ? (
                <div className="mt-2 rounded-lg bg-white p-2.5">
                  <p className="text-sm font-semibold">
                    {t("¿Eliminar el menú «{name}»? Sus platillos marcados «solo en este menú» vuelven al menú principal; ningún platillo se borra.", {
                      name: menu.name,
                    })}
                  </p>
                  <div className="mt-1.5 flex gap-2">
                    <button
                      type="button"
                      disabled={deleteMenu.isPending}
                      onClick={() => {
                        setDeleteError("");
                        deleteMenu.mutate(menu.id);
                      }}
                      className="min-h-9 flex-1 rounded-lg bg-[#b02a12] px-3 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      {t("Sí, eliminar")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-9 rounded-lg bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
                    >
                      {t("Cancelar")}
                    </button>
                  </div>
                  {deleteError ? (
                    <p className="mt-1.5 text-sm font-semibold text-[#b02a12]">
                      {deleteError}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {editing ? (
        <div className="mt-3 rounded-xl border-2 border-black p-3">
          <p className="text-sm font-bold">
            {editing.id === null
              ? t("Menú programado nuevo")
              : t("Editar «{name}»", { name: editing.name })}
          </p>

          <label
            htmlFor="scheduled-menu-name"
            className="mt-3 block text-sm font-semibold"
          >
            {t("Nombre del menú")}
          </label>
          <input
            id="scheduled-menu-name"
            value={editing.name}
            onChange={(event) =>
              setEditing({ ...editing, name: event.target.value })
            }
            placeholder={t("Ej. Menú de noche")}
            className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] px-2 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
          />
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {t("Es la etiqueta que el cliente ve en los platillos del menú cuando está en ventana.")}
          </p>

          <label className="mt-3 flex min-h-10 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={editing.active}
              onChange={(event) =>
                setEditing({ ...editing, active: event.target.checked })
              }
              className="h-5 w-5"
            />
            {t("Menú encendido")}
          </label>
          <p className="text-xs text-[var(--dim)]">
            {t("Apagado, el menú nunca ofrece nada, esté en la hora que esté.")}
          </p>

          <p className="mt-4 text-sm font-semibold">{t("Sucursales")}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {BRANCHES.map((branch) => (
              <label
                key={branch}
                className="flex min-h-10 items-center gap-2 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
              >
                <input
                  type="checkbox"
                  checked={editing.branches.includes(branch)}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      branches: event.target.checked
                        ? [...editing.branches, branch]
                        : editing.branches.filter(
                            (candidate) => candidate !== branch,
                          ),
                    })
                  }
                  className="h-5 w-5"
                />
                {branchShortName(branch)}
              </label>
            ))}
          </div>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {t("Sin ninguna marcada, el menú aplica en las tres sucursales.")}
          </p>

          <p className="mt-4 text-sm font-semibold">
            {t("Horario por día")}
          </p>
          <p className="text-xs text-[var(--dim)]">
            {t("Puedes poner varias bandas el mismo día. Si el cierre es MENOR que la apertura, la banda cruza la medianoche: de 22:00 a 02:00 el menú corre desde las 10 de la noche hasta las 2 de la mañana. Todo en hora de Montréal.")}
          </p>
          <div className="mt-2 space-y-3">
            {DAY_NAMES.map((dayName, dayIndex) => (
              <div key={dayName}>
                <p className="text-sm font-semibold">{t(dayName)}</p>
                <div className="mt-1">
                  {bandEditor(
                    editing.days[dayIndex] ?? [],
                    (next) => {
                      const days = editing.days.map((bands, i) =>
                        i === dayIndex ? next : bands,
                      );
                      setEditing({ ...editing, days });
                    },
                    "day-" + dayIndex,
                  )}
                </div>
              </div>
            ))}
          </div>

          <p className="mt-4 text-sm font-semibold">
            {t("Excepciones por fecha")}
          </p>
          <p className="text-xs text-[var(--dim)]">
            {t("Para un día concreto: que el menú NO corra esa fecha (ni lo que cruzaría desde la víspera) o que corra con un horario especial.")}
          </p>
          <div className="mt-2 space-y-2">
            {editing.exceptions.map((exception, index) => (
              <div
                key={index}
                className="rounded-lg bg-[var(--space-surface-alt)] p-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    aria-label={t("Fecha de la excepción")}
                    value={exception.date}
                    onChange={(event) => {
                      const exceptions = editing.exceptions.map(
                        (candidate, i) =>
                          i === index
                            ? { ...candidate, date: event.target.value }
                            : candidate,
                      );
                      setEditing({ ...editing, exceptions });
                    }}
                    className="min-h-10 rounded-lg border border-[var(--border)] bg-white px-2 outline-none focus:ring-2 focus:ring-black"
                  />
                  <label className="flex items-center gap-1.5 text-sm font-semibold">
                    <input
                      type="radio"
                      name={"exception-mode-" + index}
                      checked={exception.off}
                      onChange={() => {
                        const exceptions = editing.exceptions.map(
                          (candidate, i) =>
                            i === index
                              ? { ...candidate, off: true, bands: [] }
                              : candidate,
                        );
                        setEditing({ ...editing, exceptions });
                      }}
                      className="h-5 w-5"
                    />
                    {t("No corre ese día")}
                  </label>
                  <label className="flex items-center gap-1.5 text-sm font-semibold">
                    <input
                      type="radio"
                      name={"exception-mode-" + index}
                      checked={!exception.off}
                      onChange={() => {
                        const exceptions = editing.exceptions.map(
                          (candidate, i) =>
                            i === index
                              ? { ...candidate, off: false }
                              : candidate,
                        );
                        setEditing({ ...editing, exceptions });
                      }}
                      className="h-5 w-5"
                    />
                    {t("Horario especial")}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        ...editing,
                        exceptions: editing.exceptions.filter(
                          (_, i) => i !== index,
                        ),
                      })
                    }
                    className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold text-[#b02a12]"
                  >
                    {t("Quitar")}
                  </button>
                </div>
                {!exception.off ? (
                  <div className="mt-2">
                    {bandEditor(
                      exception.bands,
                      (next) => {
                        const exceptions = editing.exceptions.map(
                          (candidate, i) =>
                            i === index
                              ? { ...candidate, bands: next }
                              : candidate,
                        );
                        setEditing({ ...editing, exceptions });
                      },
                      "exception-" + index,
                    )}
                  </div>
                ) : null}
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setEditing({
                  ...editing,
                  exceptions: [
                    ...editing.exceptions,
                    { date: "", off: true, bands: [] },
                  ],
                })
              }
              className="min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
            >
              {t("+ Agregar excepción")}
            </button>
          </div>

          <p className="mt-4 text-sm font-semibold">
            {t("Secciones completas del menú")}
          </p>
          <p className="text-xs text-[var(--dim)]">
            {t("Todo platillo de una sección marcada entra al menú (sin salir del principal).")}
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            {sectionNames.map((name) => (
              <label
                key={name}
                className="flex min-h-10 items-center gap-2 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
              >
                <input
                  type="checkbox"
                  checked={editing.categories.includes(name)}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      categories: event.target.checked
                        ? [...editing.categories, name]
                        : editing.categories.filter(
                            (candidate) => candidate !== name,
                          ),
                    })
                  }
                  className="h-5 w-5"
                />
                {tx(name)}
              </label>
            ))}
          </div>

          <p className="mt-4 text-sm font-semibold">
            {t("Platillos del menú")}
          </p>
          <p className="text-xs text-[var(--dim)]">
            {t("Marca los platillos del menú. «Solo en este menú» lo saca del menú principal: fuera de la ventana no se puede pedir. Sin la marca, el platillo se sigue vendiendo siempre y el menú solo lo etiqueta en su ventana.")}
          </p>
          <div className="mt-2 max-h-96 space-y-1 overflow-y-auto pr-1">
            {items.map((item) => {
              const included = item.key in editing.items;
              return (
                <div
                  key={item.key}
                  className="flex items-center gap-2 rounded-lg bg-[var(--space-surface-alt)] px-2.5 py-2"
                >
                  <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={included}
                      onChange={(event) => {
                        const next = { ...editing.items };
                        if (event.target.checked) next[item.key] = false;
                        else delete next[item.key];
                        setEditing({ ...editing, items: next });
                      }}
                      className="h-5 w-5 shrink-0"
                    />
                    <span className="min-w-0">
                      {tx(item.name)}
                      <span className="block text-xs font-normal text-[var(--dim)]">
                        {tx(item.category)}
                      </span>
                    </span>
                  </label>
                  <label
                    className={
                      "flex shrink-0 items-center gap-1.5 text-xs font-semibold " +
                      (included ? "" : "opacity-40")
                    }
                  >
                    <input
                      type="checkbox"
                      disabled={!included}
                      checked={editing.items[item.key] === true}
                      onChange={(event) =>
                        setEditing({
                          ...editing,
                          items: {
                            ...editing.items,
                            [item.key]: event.target.checked,
                          },
                        })
                      }
                      className="h-4 w-4"
                    />
                    {t("Solo en este menú")}
                  </label>
                </div>
              );
            })}
          </div>

          {formError ? (
            <p
              className="mt-2 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]"
              role="alert"
            >
              {formError}
            </p>
          ) : null}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={saveMenu.isPending}
              onClick={submitEditing}
              className="min-h-10 flex-1 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              {t("Guardar el menú")}
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="min-h-10 rounded-full bg-[var(--space-surface-alt)] px-4 text-sm font-semibold"
            >
              {t("Cancelar")}
            </button>
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">
            {t("Al guardar, el cambio se aplica en vivo en ese momento: no necesitas publicar nada.")}
          </p>
        </div>
      ) : null}
    </div>
  );
}

// Borrador, publicación e historial del menú (Etapa 4 del
// Administrador Profesional de Menús). El administrador prepara
// cambios sobre una COPIA del menú (platillos, precios,
// secciones, grupos y biblioteca) sin que el cliente vea nada;
// publicar aplica todo de un golpe y queda registrado en el
// historial con fecha y responsable. La disponibilidad de cocina
// NO pasa por aquí: se sigue aplicando al momento, fuera del
// borrador, como manda la especificación.
type MenuDraftStateData = ApiResponse<typeof api, "getMenuDraftState">;
type MenuChangeSummaryData = NonNullable<MenuDraftStateData["summary"]>;

function menuChangeSummaryText(
  summary: MenuChangeSummaryData,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const parts: string[] = [];
  if (summary.itemsAdded.length > 0)
    parts.push(
      t("{n} platillos nuevos", { n: summary.itemsAdded.length }),
    );
  if (summary.itemsChanged.length > 0)
    parts.push(
      t("{n} platillos modificados", { n: summary.itemsChanged.length }),
    );
  if (summary.itemsRemoved.length > 0)
    parts.push(
      t("{n} platillos eliminados", { n: summary.itemsRemoved.length }),
    );
  if (summary.categoriesChanged)
    parts.push(t("secciones cambiadas"));
  if (summary.groupsAdded.length > 0)
    parts.push(
      t("{n} grupos nuevos en la biblioteca", {
        n: summary.groupsAdded.length,
      }),
    );
  if (summary.groupsChanged.length > 0)
    parts.push(
      t("{n} grupos de la biblioteca modificados", {
        n: summary.groupsChanged.length,
      }),
    );
  if (summary.groupsRemoved.length > 0)
    parts.push(
      t("{n} grupos de la biblioteca eliminados", {
        n: summary.groupsRemoved.length,
      }),
    );
  return parts.join(" · ");
}

function formatDraftDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    timeZone: "America/Toronto",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

// Vista previa de un documento de menú (el borrador o una
// versión del historial) con la presentación del cliente:
// secciones en orden, foto, nombre y precio de cada platillo.
// Solo lectura: no se puede pedir ni editar desde aquí.
function MenuDocPreview({
  title,
  items,
  categories,
  onClose,
}: {
  title: string;
  items: MenuItemData[];
  categories: { name: string; visible: boolean }[];
  onClose: () => void;
}) {
  const { t, tx } = useLang();
  const membershipsOf = (item: MenuItemData) =>
    item.categories && item.categories.length > 0
      ? item.categories
      : [item.category];
  const groups = categories
    .map((section) => ({
      section,
      dishes: items.filter((item) =>
        membershipsOf(item).includes(section.name),
      ),
    }))
    .filter((group) => group.dishes.length > 0);
  const orphans = items.filter(
    (item) =>
      !membershipsOf(item).some((name) =>
        categories.some((section) => section.name === name),
      ),
  );
  const priceText = (item: MenuItemData) => {
    const prices = item.variants.map((variant) => variant.cents);
    if (prices.length === 0) return "";
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const amount = "$" + (min / 100).toFixed(2);
    return min === max
      ? amount
      : t("Desde {amount}", { amount });
  };
  const promoCents = (item: MenuItemData): number | null => {
    if (!item.promoPrice) return null;
    const startsAt = Date.parse(item.promoPrice.startsAt);
    const endsAt = Date.parse(item.promoPrice.endsAt);
    const now = Date.now();
    if (
      !Number.isFinite(startsAt) ||
      !Number.isFinite(endsAt) ||
      now < startsAt ||
      now >= endsAt
    ) {
      return null;
    }
    const values = Object.values(item.promoPrice.variants);
    return values.length > 0 ? Math.min(...values) : null;
  };
  const renderDish = (item: MenuItemData) => (
    <div
      key={item.id}
      className="flex items-center gap-3 rounded-xl bg-[var(--space-surface-alt)] px-3 py-2"
    >
      <img
        src={productPhoto(item)}
        alt={t("Foto de {name}", { name: tx(item.name) })}
        className="h-11 w-11 shrink-0 rounded-lg object-cover"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{tx(item.name)}</p>
        <p className="text-xs text-[var(--dim)]">{priceText(item)}</p>
      </div>
      {promoCents(item) !== null ? (
        <span className="shrink-0 rounded-full bg-[var(--brand)] px-2 py-0.5 text-xs font-bold text-white">
          {t("Promo {amount}", {
            amount: "$" + (promoCents(item)! / 100).toFixed(2),
          })}
        </span>
      ) : null}
      {!item.available ? (
        <span className="shrink-0 rounded-full bg-black px-2 py-0.5 text-xs font-bold text-white">
          {t("Oculto")}
        </span>
      ) : null}
    </div>
  );
  return (
    <div className="mt-3 rounded-xl border border-[var(--border)] p-3">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-sm font-bold">{title}</p>
        <button
          type="button"
          onClick={onClose}
          className="min-h-9 shrink-0 rounded-full border border-[var(--border)] px-3 text-sm font-semibold"
        >
          {t("Cerrar")}
        </button>
      </div>
      {groups.map((group) => (
        <div key={group.section.name} className="mt-3">
          <p className="text-sm font-bold">
            {tx(group.section.name)}
            {!group.section.visible ? (
              <span className="ml-2 text-xs font-semibold text-[var(--dim)]">
                {t("(oculta para los clientes)")}
              </span>
            ) : null}
          </p>
          <div className="mt-1.5 space-y-1.5">
            {group.dishes.map(renderDish)}
          </div>
        </div>
      ))}
      {orphans.length > 0 ? (
        <div className="mt-3">
          <p className="text-sm font-bold">{t("Sin sección")}</p>
          <div className="mt-1.5 space-y-1.5">{orphans.map(renderDish)}</div>
        </div>
      ) : null}
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          {t("Este menú no tiene platillos.")}
        </p>
      ) : null}
    </div>
  );
}

function AdminMenuPublishing({
  state,
  stateLoading,
  draftMode,
  onEnterDraft,
  onExitDraft,
  onNotice,
  previewItems,
  previewCategories,
}: {
  state: MenuDraftStateData | undefined;
  stateLoading: boolean;
  draftMode: boolean;
  onEnterDraft: () => void;
  onExitDraft: () => void;
  onNotice: (message: string) => void;
  previewItems: MenuItemData[] | undefined;
  previewCategories: { name: string; visible: boolean }[] | undefined;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [scheduleLocal, setScheduleLocal] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [viewingVersionId, setViewingVersionId] = useState<number | null>(
    null,
  );
  const [restoreArmedId, setRestoreArmedId] = useState<number | null>(null);
  const [failure, setFailure] = useState("");

  const versionsQuery = useQuery({
    queryKey: ["menu-versions"],
    queryFn: () => api.listMenuVersions({ staffToken }),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  const versionQuery = useQuery({
    queryKey: ["menu-version", viewingVersionId],
    queryFn: () =>
      api.getMenuVersion({ staffToken, versionId: viewingVersionId! }),
    enabled: viewingVersionId !== null,
    staleTime: 60000,
    gcTime: STAFF_GC_TIME,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
    void queryClient.invalidateQueries({ queryKey: ["menu-categories"] });
    void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
    void queryClient.invalidateQueries({ queryKey: ["menu-draft-state"] });
    void queryClient.invalidateQueries({ queryKey: ["menu-versions"] });
    void queryClient.invalidateQueries({ queryKey: ["modifier-groups"] });
  };
  const invalidateDraft = () => {
    void queryClient.invalidateQueries({ queryKey: ["menu-draft"] });
    void queryClient.invalidateQueries({ queryKey: ["menu-draft-state"] });
  };
  const fail = (err: unknown, fallback: string) => {
    setFailure(
      err instanceof Error &&
        !/foreign key|sqlite|constraint failed/i.test(err.message)
        ? terr(err.message)
        : fallback,
    );
  };

  const startDraft = useMutation({
    mutationFn: () => api.startMenuDraft({ staffToken }),
    onSuccess: () => {
      setFailure("");
      invalidateDraft();
      onEnterDraft();
      onNotice(
        t("Borrador creado: todo lo que edites ahora queda en el borrador. Los clientes siguen viendo el menú de siempre hasta que publiques."),
      );
    },
    onError: (err) => fail(err, t("No se pudo crear el borrador.")),
  });
  const publishDraft = useMutation({
    mutationFn: () => api.publishMenuDraft({ staffToken }),
    onSuccess: (data) => {
      setFailure("");
      setConfirmPublish(false);
      setShowPreview(false);
      invalidateAll();
      onExitDraft();
      onNotice(
        t("Menú publicado: quedó como la versión {n}. Los clientes ya ven los cambios.", {
          n: data.version,
        }),
      );
    },
    onError: (err) =>
      fail(err, t("No se pudo publicar el borrador.")),
  });
  const discardDraft = useMutation({
    mutationFn: () => api.discardMenuDraft({ staffToken }),
    onSuccess: () => {
      setFailure("");
      setConfirmDiscard(false);
      setShowPreview(false);
      invalidateDraft();
      onExitDraft();
      onNotice(
        t("Borrador descartado: el menú sigue como estaba publicado."),
      );
    },
    onError: (err) => fail(err, t("No se pudo descartar el borrador.")),
  });
  const scheduleDraft = useMutation({
    mutationFn: (publishAtLocal: string) =>
      api.scheduleMenuDraft({ staffToken, publishAtLocal }),
    onSuccess: (data) => {
      setFailure("");
      invalidateDraft();
      onNotice(
        t("Publicación programada para el {date}: a esa hora el borrador se aplica solo.", {
          date: data.scheduledAt
            ? formatDraftDateTime(data.scheduledAt)
            : "",
        }),
      );
    },
    onError: (err) =>
      fail(err, t("No se pudo programar la publicación.")),
  });
  const cancelSchedule = useMutation({
    mutationFn: () => api.cancelMenuDraftSchedule({ staffToken }),
    onSuccess: () => {
      setFailure("");
      invalidateDraft();
      onNotice(t("Programación cancelada: el borrador sigue guardado."));
    },
    onError: (err) =>
      fail(err, t("No se pudo cancelar la programación.")),
  });
  const restoreVersion = useMutation({
    mutationFn: (args: { versionId: number; force: boolean }) =>
      api.restoreMenuVersion({
        staffToken,
        versionId: args.versionId,
        force: args.force || undefined,
      }),
    onSuccess: (_data, variables) => {
      setFailure("");
      setRestoreArmedId(null);
      invalidateDraft();
      onEnterDraft();
      onNotice(
        t("La versión {n} ahora es tu borrador: revísala y publícala cuando quieras. El menú en vivo no cambió.", {
          n: variables.versionId,
        }),
      );
    },
    onError: (err) =>
      fail(err, t("No se pudo traer esa versión como borrador.")),
  });

  const busy =
    startDraft.isPending ||
    publishDraft.isPending ||
    discardDraft.isPending ||
    scheduleDraft.isPending ||
    cancelSchedule.isPending ||
    restoreVersion.isPending;
  const hasDraft = state?.hasDraft === true;
  const hasChanges = state?.hasChanges === true;

  return (
    <section className="mt-4 rounded-2xl border-2 border-black bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 text-base font-bold">
          {t("Borrador y publicación")}
        </h3>
        {stateLoading ? (
          <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold text-[var(--dim)]">
            {t("Revisando…")}
          </span>
        ) : !hasDraft ? (
          <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold text-[var(--dim)]">
            {t("Sin borrador")}
          </span>
        ) : hasChanges ? (
          <span className="rounded-full bg-[var(--brand)] px-2.5 py-1 text-xs font-bold text-white">
            {t("Cambios sin publicar")}
          </span>
        ) : (
          <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-bold text-[var(--dim)]">
            {t("Borrador sin cambios")}
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Prepara cambios del menú en un borrador: platillos, precios, secciones y grupos. Nada de eso lo ven los clientes hasta que publiques. Los agotados de cocina se siguen aplicando al momento, como siempre.")}
      </p>

      {hasDraft && state ? (
        <div className="mt-2 space-y-1 text-sm">
          {state.updatedAt ? (
            <p className="text-[var(--dim)]">
              {t("Último cambio del borrador: {date} por {who}.", {
                date: formatDraftDateTime(state.updatedAt),
                who: state.updatedBy ?? "",
              })}
            </p>
          ) : null}
          {hasChanges && state.summary ? (
            <p className="font-semibold">
              {menuChangeSummaryText(state.summary, t)}
            </p>
          ) : (
            <p className="text-[var(--dim)]">
              {t("El borrador está igual que el menú publicado.")}
            </p>
          )}
          {state.scheduledAt ? (
            <p className="font-semibold text-[#7a5200]">
              {t("Publicación programada: {date} (por {who}).", {
                date: formatDraftDateTime(state.scheduledAt),
                who: state.scheduledBy ?? "",
              })}
            </p>
          ) : null}
        </div>
      ) : null}

      {failure ? (
        <p
          className="mt-3 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#b02a12]"
          role="alert"
        >
          {failure}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {!hasDraft ? (
          <button
            type="button"
            disabled={busy || stateLoading}
            onClick={() => startDraft.mutate()}
            className="min-h-11 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
          >
            {t("Crear borrador")}
          </button>
        ) : (
          <>
            {draftMode ? (
              <button
                type="button"
                disabled={busy}
                onClick={onExitDraft}
                className="min-h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold disabled:opacity-40"
              >
                {t("Ver el menú en vivo")}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={onEnterDraft}
                className="min-h-11 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
              >
                {t("Editar el borrador")}
              </button>
            )}
            <button
              type="button"
              disabled={busy || !previewItems}
              onClick={() => setShowPreview(!showPreview)}
              className="min-h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold disabled:opacity-40"
            >
              {showPreview
                ? t("Ocultar la vista previa")
                : t("Vista previa del borrador")}
            </button>
            {confirmPublish ? (
              <>
                <button
                  type="button"
                  disabled={busy || !hasChanges}
                  onClick={() => publishDraft.mutate()}
                  className="min-h-11 rounded-full bg-[var(--brand)] px-4 text-sm font-bold text-white disabled:opacity-40"
                >
                  {t("Sí, publicar ahora")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmPublish(false)}
                  className="min-h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold disabled:opacity-40"
                >
                  {t("Cancelar")}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy || !hasChanges}
                onClick={() => {
                  setFailure("");
                  setConfirmPublish(true);
                }}
                className="min-h-11 rounded-full bg-[var(--brand)] px-4 text-sm font-bold text-white disabled:opacity-40"
              >
                {t("Publicar ahora")}
              </button>
            )}
            {confirmDiscard ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => discardDraft.mutate()}
                  className="min-h-11 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {t("Sí, descartar")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDiscard(false)}
                  className="min-h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold disabled:opacity-40"
                >
                  {t("Cancelar")}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setFailure("");
                  setConfirmDiscard(true);
                }}
                className="min-h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold text-[#b02a12] disabled:opacity-40"
              >
                {t("Descartar borrador")}
              </button>
            )}
          </>
        )}
      </div>

      {hasDraft ? (
        confirmPublish ? (
          <p className="mt-2 text-sm font-semibold text-[#b02a12]">
            {t("Publicar aplica TODO el borrador al menú de los clientes de una vez. ¿Seguro?")}
          </p>
        ) : confirmDiscard ? (
          <p className="mt-2 text-sm font-semibold text-[#b02a12]">
            {t("Descartar borra el borrador completo y cualquier publicación programada. El menú publicado no se toca. ¿Seguro?")}
          </p>
        ) : null
      ) : null}

      {hasDraft && state ? (
        state.scheduledAt ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 text-sm">
              {t("A la hora programada el servidor aplica el borrador solo, aunque nadie tenga el Portal abierto.")}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => cancelSchedule.mutate()}
              className="min-h-10 shrink-0 rounded-full border border-[var(--border)] px-3.5 text-sm font-semibold disabled:opacity-40"
            >
              {t("Cancelar la programación")}
            </button>
          </div>
        ) : (
          <div className="mt-3">
            <label
              htmlFor="draft-schedule-at"
              className="block text-sm font-semibold"
            >
              {t("¿Publicarlo solo a una hora?")}
            </label>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <input
                id="draft-schedule-at"
                type="datetime-local"
                value={scheduleLocal}
                onChange={(event) => setScheduleLocal(event.target.value)}
                className="min-h-11 rounded-lg border border-[var(--border)] px-3 outline-none focus:ring-2 focus:ring-black"
              />
              <button
                type="button"
                disabled={busy || !hasChanges || scheduleLocal === ""}
                onClick={() => scheduleDraft.mutate(scheduleLocal)}
                className="min-h-11 rounded-full bg-black px-4 text-sm font-semibold text-white disabled:opacity-40"
              >
                {t("Programar publicación")}
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">
              {t("Hora de Montreal. Sin programar, el borrador se queda guardado hasta que lo publiques a mano.")}
            </p>
          </div>
        )
      ) : null}

      {showPreview && previewItems && previewCategories ? (
        <MenuDocPreview
          title={t("Así se vería el menú de los clientes con el borrador")}
          items={previewItems}
          categories={previewCategories}
          onClose={() => setShowPreview(false)}
        />
      ) : null}

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <button
          type="button"
          onClick={() => setShowHistory(!showHistory)}
          className="min-h-10 rounded-full border border-[var(--border)] px-4 text-sm font-semibold"
        >
          {showHistory
            ? t("Ocultar el historial")
            : t("Historial de versiones")}
        </button>
        {showHistory ? (
          <div className="mt-3 space-y-2">
            {versionsQuery.isPending ? (
              <p className="text-sm text-[var(--dim)]">{t("Cargando…")}</p>
            ) : (versionsQuery.data?.versions ?? []).length === 0 ? (
              <p className="text-sm text-[var(--dim)]">
                {t("Todavía no hay versiones registradas.")}
              </p>
            ) : (
              (versionsQuery.data?.versions ?? []).map((version) => (
                <div
                  key={version.id}
                  className="rounded-xl bg-[var(--space-surface-alt)] px-3 py-2.5"
                >
                  <p className="text-sm font-bold">
                    {t("Versión {n}", { n: version.versionNumber })}
                    {version.summary.initial
                      ? t(" · Menú con el que arrancó el historial")
                      : ""}
                    {version.summary.scheduled
                      ? t(" · Publicación programada")
                      : ""}
                    {version.summary.restoredFrom
                      ? t(" · Traída de la versión {n}", {
                          n: version.summary.restoredFrom,
                        })
                      : ""}
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    {t("{date} · por {who}", {
                      date: formatDraftDateTime(version.publishedAt),
                      who: version.publishedBy,
                    })}
                  </p>
                  <p className="mt-0.5 text-sm">
                    {menuChangeSummaryText(version.summary, t) ||
                      t("Sin cambios de contenido.")}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setViewingVersionId(
                          viewingVersionId === version.id
                            ? null
                            : version.id,
                        )
                      }
                      className="min-h-9 rounded-full border border-[var(--border)] bg-white px-3 text-sm font-semibold disabled:opacity-40"
                    >
                      {viewingVersionId === version.id
                        ? t("Cerrar")
                        : t("Ver qué contenía")}
                    </button>
                    {restoreArmedId === version.id ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            restoreVersion.mutate({
                              versionId: version.id,
                              force: true,
                            })
                          }
                          className="min-h-9 rounded-full bg-[var(--brand)] px-3 text-sm font-bold text-white disabled:opacity-40"
                        >
                          {t("Sí, reemplazar mi borrador")}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRestoreArmedId(null)}
                          className="min-h-9 rounded-full border border-[var(--border)] bg-white px-3 text-sm font-semibold disabled:opacity-40"
                        >
                          {t("Cancelar")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setFailure("");
                          if (hasChanges) {
                            setRestoreArmedId(version.id);
                          } else {
                            restoreVersion.mutate({
                              versionId: version.id,
                              force: false,
                            });
                          }
                        }}
                        className="min-h-9 rounded-full bg-black px-3 text-sm font-semibold text-white disabled:opacity-40"
                      >
                        {t("Usar como borrador")}
                      </button>
                    )}
                  </div>
                  {restoreArmedId === version.id ? (
                    <p className="mt-2 text-sm font-semibold text-[#b02a12]">
                      {t("Tu borrador actual tiene cambios sin publicar: traer esta versión lo REEMPLAZA por completo. El menú en vivo no se toca. ¿Seguro?")}
                    </p>
                  ) : null}
                  {viewingVersionId === version.id ? (
                    versionQuery.isPending ? (
                      <p className="mt-2 text-sm text-[var(--dim)]">
                        {t("Cargando…")}
                      </p>
                    ) : versionQuery.data ? (
                      <MenuDocPreview
                        title={t("Menú de la versión {n}", {
                          n: version.versionNumber,
                        })}
                        items={versionQuery.data.items}
                        categories={versionQuery.data.categories}
                        onClose={() => setViewingVersionId(null)}
                      />
                    ) : null
                  ) : null}
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function AdminMenu({
  items,
  loading,
  error,
  onRetry,
}: {
  items: MenuItemData[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  const { t, tx } = useLang();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const [editingId, setEditingId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  // Categoría con la que se abre el formulario de platillo nuevo:
  // «Combos» cuando el dueño toca «+ Combo», para que el combo nazca
  // ya en su categoría sin tener que escribirla.
  const [addingCategory, setAddingCategory] = useState<string | undefined>(
    undefined,
  );
  const [notice, setNotice] = useState("");
  // Modo borrador (Etapa 4): cuando está activo, TODA la pantalla
  // (lista, secciones, biblioteca y editores) lee y escribe en el
  // BORRADOR; el menú en vivo sigue intacto para los clientes
  // hasta que se publique desde el panel «Borrador y publicación».
  const [draftMode, setDraftMode] = useState(false);
  const draftStateQuery = useQuery({
    queryKey: ["menu-draft-state"],
    queryFn: () => api.getMenuDraftState({ staffToken }),
    staleTime: 10000,
    gcTime: STAFF_GC_TIME,
  });
  const draftQuery = useQuery({
    queryKey: ["menu-draft"],
    queryFn: () => api.getMenuDraft({ staffToken }),
    enabled: draftStateQuery.data?.hasDraft === true,
    staleTime: 10000,
    gcTime: STAFF_GC_TIME,
  });
  const shownItems =
    draftMode && draftQuery.data?.hasDraft ? draftQuery.data.items : items;
  const listLoading = draftMode
    ? draftStateQuery.isPending || draftQuery.isPending
    : loading;
  const listError = draftMode ? draftQuery.isError : error;
  const retryList = draftMode
    ? () => {
        void draftStateQuery.refetch();
        void draftQuery.refetch();
      }
    : onRetry;
  // Las secciones oficiales del menú: las manda la tabla que el
  // dueño administra aquí mismo («Secciones del menú»). La lista de
  // categorías para agrupar y para los selectores de categoría sale
  // de ahí, en su orden; una categoría con platillos que no esté en
  // la tabla va al final, para que ningún platillo se pierda.
  const sectionsQuery = useQuery({
    queryKey: ["menu-categories", draftMode ? "draft" : "live"],
    queryFn: () =>
      api.listMenuCategories({ staffToken, draft: draftMode || undefined }),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  const sections = useMemo(
    () => sectionsQuery.data?.categories ?? [],
    [sectionsQuery.data],
  );
  const categories = useMemo(() => {
    const fromSections = sections.map((section) => section.name);
    const extras = [...new Set(shownItems.map((item) => item.category))].filter(
      (name) => !fromSections.includes(name),
    );
    if (fromSections.length > 0) return [...fromSections, ...extras];
    // Sin la tabla (aún cargando o respuesta anterior): las del
    // catálogo más las que ya tengan platillos, como antes.
    return [
      ...new Set([...CATEGORIES, ...shownItems.map((item) => item.category)]),
    ];
  }, [sections, shownItems]);
  const groups = useMemo(() => {
    const map = new Map<string, MenuItemData[]>();
    for (const item of shownItems) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    const entries = [...map.entries()];
    entries.sort((a, b) => {
      const indexA = categories.indexOf(a[0]);
      const indexB = categories.indexOf(b[0]);
      return (
        (indexA === -1 ? entries.length : indexA) -
        (indexB === -1 ? entries.length : indexB)
      );
    });
    return entries;
  }, [shownItems, categories]);

  return (
    <div className="mt-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {draftMode ? (
            <p className="rounded-lg bg-[#fff7e6] px-3 py-2 text-sm font-semibold text-[#7a5200]">
              {t("Estás editando el BORRADOR: nada de lo que cambies aquí lo ven los clientes hasta que publiques desde el panel de abajo. La disponibilidad por sucursal y los agotados se siguen aplicando al momento, fuera del borrador.")}
            </p>
          ) : (
            <p className="text-sm text-[var(--dim)]">
              {t("Los precios, las descripciones y las fotos son los mismos para las tres sucursales, pero la disponibilidad no tiene que serlo: en cada platillo puedes apagarlo solo en la sucursal donde no haya, o apagar solo una carne u opción donde se haya acabado, y también desde la página de cada sucursal en «Restaurantes». Todo se aplica al momento en el menú que ven los clientes.")}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              setAddingCategory(undefined);
              setAdding(true);
              setEditingId(null);
            }}
            className="min-h-11 rounded-full bg-black px-4 font-semibold text-white"
          >
            {t("+ Platillo")}
          </button>
          <button
            type="button"
            onClick={() => {
              setAddingCategory("Combos");
              setAdding(true);
              setEditingId(null);
            }}
            className="min-h-11 rounded-full border border-[var(--border)] bg-white px-4 font-semibold"
          >
            {t("+ Combo")}
          </button>
        </div>
      </div>

      {notice ? (
        <p
          aria-live="polite"
          className="mt-3 rounded-lg bg-[#e8f7ee] px-4 py-3 text-sm font-semibold text-[#0d6e35]"
        >
          {notice}
        </p>
      ) : null}

      <AdminMenuPublishing
        state={draftStateQuery.data}
        stateLoading={draftStateQuery.isPending}
        draftMode={draftMode}
        onEnterDraft={() => setDraftMode(true)}
        onExitDraft={() => setDraftMode(false)}
        onNotice={setNotice}
        previewItems={draftQuery.data?.items}
        previewCategories={draftQuery.data?.categories}
      />

      <AdminMenuSections
        sections={sections}
        items={shownItems}
        itemsLoading={listLoading}
        loading={sectionsQuery.isPending}
        error={sectionsQuery.isError}
        onRetry={() => void sectionsQuery.refetch()}
        onNotice={setNotice}
        draft={draftMode}
      />

      <AdminModifierLibrary onNotice={setNotice} draft={draftMode} />

      <AdminScheduledMenus items={items} onNotice={setNotice} />

      {adding ? (
        <AdminNewItem
          categories={categories}
          initialCategory={addingCategory}
          allItems={shownItems}
          onClose={() => setAdding(false)}
          onNotice={setNotice}
          draft={draftMode}
        />
      ) : null}

      {listLoading ? (
        <SkeletonRows className="mt-4" count={5} />
      ) : listError ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("No se pudo cargar el menú.")}{" "}
          <button type="button" className="font-bold underline" onClick={retryList}>
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        groups.map(([categoryName, list]) => (
          <section key={categoryName} className="mt-6" aria-label={tx(categoryName)}>
            <h3 className="text-lg font-bold">{tx(categoryName)}</h3>
            <div className="mt-1 divide-y divide-[var(--border)]">
              {list.map((item) => {
                const prices = item.variants.map((variant) => variant.cents);
                const summary =
                  prices.length > 1
                    ? t("Desde {price}", { price: money(Math.min(...prices)) })
                    : money(prices[0] ?? 0);
                return (
                  <div key={item.id} className="py-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={productPhoto(item)}
                        alt=""
                        className="h-14 w-14 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-snug">{tx(item.name)}</p>
                        <p className="text-sm text-[var(--dim)]">
                          {summary}
                          {item.custom ? t(" · Agregado por ti") : ""}
                          {!item.available
                            ? t(" · Oculto en todas las sucursales")
                            : item.unavailableBranches.length > 0
                              ? t(" · No disponible en {branches}", {
                                  branches: item.unavailableBranches
                                    .map(branchShortName)
                                    .join(", "),
                                })
                              : ""}
                          {(item.unavailableOptions ?? []).length > 0
                            ? t(" · Sin {list}", {
                                list: [
                                  ...new Set(
                                    (item.unavailableOptions ?? []).map(
                                      (unavailableOption) =>
                                        t("{option} en {branch}", {
                                          option: tx(unavailableOption.option),
                                          branch: branchShortName(
                                            unavailableOption.branch,
                                          ),
                                        }),
                                    ),
                                  ),
                                ].join(", "),
                              })
                            : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-expanded={editingId === item.id}
                        onClick={() => {
                          setEditingId(editingId === item.id ? null : item.id);
                          setAdding(false);
                          setAddingCategory(undefined);
                        }}
                        className="min-h-10 shrink-0 rounded-full bg-[var(--space-surface-alt)] px-4 text-sm font-semibold"
                      >
                        {editingId === item.id ? t("Cerrar") : t("Editar")}
                      </button>
                    </div>
                    {editingId === item.id ? (
                      <AdminItemEditor
                        item={item}
                        categories={categories}
                        allItems={shownItems}
                        onClose={() => setEditingId(null)}
                        onNotice={setNotice}
                        draft={draftMode}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

// Hoja de «Direcciones» (como la de las apps de delivery): el
// cliente busca su dirección con el buscador predictivo, usa la
// ubicación actual de su teléfono o toca una dirección guardada, y
// la app lo cambia a su sucursal más cercana. Abajo, «Explorar cerca
// de ti» lista las sucursales ordenadas por distancia a su ubicación
// y «Direcciones guardadas» las de este dispositivo.

// ── Áreas completas que la app monta perezosamente ─────────────────
// Cada una compone la puerta de acceso con su vista, exactamente
// como la app las montaba antes en línea.

export function KitchenArea({
  branch,
  branchNotice,
}: {
  branch: Branch;
  branchNotice: string | null;
}) {
  const { t } = useLang();
  return (
    <StaffGate area="cocina" title={t("Cocina")}>
      <KitchenDisplay branch={branch} branchNotice={branchNotice} />
    </StaffGate>
  );
}

// Portal → Tarjetas de regalo: el registro de las tarjetas
// digitales vendidas. Buscador por código, el estado de cada una,
// los totales del programa (vendidas, canjeadas y el saldo que
// sigue vivo sin canjear) y la anulación con reembolso completo
// de las que nadie ha canjeado — una canjeada ya es crédito de
// otra persona y el botón ni aparece (el servidor también lo
// prohíbe). La anulación pide confirmación en dos pasos, como los
// demás movimientos de dinero del Portal.
function AdminGiftCards({
  onNotice,
}: {
  onNotice: (message: string) => void;
}) {
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const [search, setSearch] = useState("");
  const [confirmingCode, setConfirmingCode] = useState<string | null>(null);
  const [error, setError] = useState("");
  const cardsQuery = useQuery({
    queryKey: ["admin-gift-cards", staffToken ?? "", search],
    queryFn: () =>
      api.listGiftCardsAdmin({
        staffToken,
        search: search.trim() || undefined,
      }),
  });
  const cards = cardsQuery.data?.cards ?? [];
  const totals = cardsQuery.data?.totals ?? null;
  const voidCard = useMutation({
    mutationFn: (code: string) => api.voidGiftCard({ staffToken, code }),
    onSuccess: () => {
      setConfirmingCode(null);
      setError("");
      onNotice(t("Tarjeta anulada y pago reembolsado al comprador."));
      void queryClient.invalidateQueries({ queryKey: ["admin-gift-cards"] });
    },
    onError: (err) => {
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("No se pudo anular la tarjeta."),
      );
    },
  });
  const statusLabel = (status: string): string =>
    status === "activa"
      ? t("Activa")
      : status === "canjeada"
        ? t("Canjeada")
        : status === "anulada"
          ? t("Anulada")
          : t("Pendiente de pago");
  return (
    <div className="mt-4">
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl bg-[#f6f6f6] px-4 py-3">
          <p className="text-xs font-semibold text-[#4d4d4d]">
            {t("Vendidas")}
          </p>
          <p className="mt-1 text-lg font-bold">
            {totals ? totals.soldCount : "—"}
          </p>
          <p className="text-sm text-[#4d4d4d]">
            {totals ? money(totals.soldAmount) : ""}
          </p>
        </div>
        <div className="rounded-xl bg-[#f6f6f6] px-4 py-3">
          <p className="text-xs font-semibold text-[#4d4d4d]">
            {t("Canjeadas")}
          </p>
          <p className="mt-1 text-lg font-bold">
            {totals ? totals.claimedCount : "—"}
          </p>
        </div>
        <div className="rounded-xl bg-[#f6f6f6] px-4 py-3">
          <p className="text-xs font-semibold text-[#4d4d4d]">
            {t("Saldo pendiente por canjear")}
          </p>
          <p className="mt-1 text-lg font-bold">
            {totals ? money(totals.pendingBalance) : "—"}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <label htmlFor="regalos-buscar" className="text-sm font-semibold">
          {t("Buscar por código")}
        </label>
        <input
          id="regalos-buscar"
          value={search}
          onChange={(event) => setSearch(event.target.value.toUpperCase())}
          placeholder={t("Código de la tarjeta")}
          autoCapitalize="characters"
          autoCorrect="off"
          className="mt-1 min-h-12 w-full max-w-md rounded-lg bg-[#f6f6f6] px-4 py-2 font-bold uppercase tracking-widest outline-none focus:ring-2 focus:ring-black"
        />
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-[#b00020]">
          {error}
        </p>
      ) : null}

      {cardsQuery.isPending ? (
        <SkeletonRows className="mt-4" count={3} />
      ) : cards.length === 0 ? (
        <p className="mt-4 text-sm text-[#4d4d4d]">
          {t("Todavía no se ha vendido ninguna tarjeta de regalo.")}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {cards.map((card) => (
            <li
              key={card.id}
              className="rounded-xl border border-[#e5e5e5] px-4 py-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold tracking-[0.15em]">{card.code}</p>
                  <p className="text-sm text-[#4d4d4d]">
                    {t("Para {name}", { name: card.recipientName })}
                    {card.buyerName
                      ? " · " +
                        t("De parte de {name}", { name: card.buyerName })
                      : ""}
                  </p>
                  <p className="text-sm text-[#4d4d4d]">
                    {card.delivery === "sms"
                      ? t("Entrega por SMS")
                      : t("El comprador la comparte")}
                    {card.status === "canjeada" && card.claimedByLabel
                      ? " · " +
                        t("Canjeada por {name}", { name: card.claimedByLabel })
                      : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold">{money(card.amount)}</p>
                  <p className="text-sm font-semibold">
                    {statusLabel(card.status)}
                  </p>
                </div>
              </div>
              {card.status === "activa" || card.status === "pendiente" ? (
                confirmingCode === card.code ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">
                      {t(
                        "Se devuelve el pago completo a la tarjeta del comprador y la tarjeta deja de servir.",
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={voidCard.isPending}
                      onClick={() => voidCard.mutate(card.code)}
                      className="min-h-11 rounded-full bg-[#b00020] px-4 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {t("Sí, anular y reembolsar")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingCode(null)}
                      className="min-h-11 rounded-full border border-[#d4d4d4] px-4 text-sm font-semibold"
                    >
                      {t("Volver")}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setConfirmingCode(card.code);
                    }}
                    className="mt-3 min-h-11 rounded-full border border-[#b00020] px-4 text-sm font-semibold text-[#b00020]"
                  >
                    {t("Anular y reembolsar")}
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Portal → Invitaciones: el registro del programa «Invita a un
// amigo», solo lectura. Quién invitó a quién, cuándo se ligó, si el
// amigo ya completó su primer pedido (su código y sus productos) y
// si la recompensa de $5 ya se pagó, con los totales del programa.
function AdminReferrals() {
  const { t } = useLang();
  const staffToken = loadStaffToken("admin") ?? undefined;
  const referralsQuery = useQuery({
    queryKey: ["admin-referrals", staffToken ?? ""],
    queryFn: () => api.listReferralsAdmin({ staffToken }),
  });
  const entries = referralsQuery.data?.entries ?? [];
  const totals = referralsQuery.data?.totals ?? null;
  const dateLabel = (iso: string): string =>
    new Intl.DateTimeFormat("es-CA", {
      timeZone: "America/Toronto",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl bg-[#f6f6f6] px-4 py-3">
          <p className="text-xs font-semibold text-[#4d4d4d]">
            {t("Invitaciones")}
          </p>
          <p className="mt-1 text-lg font-bold">
            {totals ? totals.invitations : "—"}
          </p>
        </div>
        <div className="rounded-xl bg-[#f6f6f6] px-4 py-3">
          <p className="text-xs font-semibold text-[#4d4d4d]">
            {t("Amigos que ya pidieron")}
          </p>
          <p className="mt-1 text-lg font-bold">
            {totals ? totals.friendsOrdered : "—"}
          </p>
        </div>
        <div className="rounded-xl bg-[#f6f6f6] px-4 py-3">
          <p className="text-xs font-semibold text-[#4d4d4d]">
            {t("Recompensas pagadas")}
          </p>
          <p className="mt-1 text-lg font-bold">
            {totals ? totals.rewardsPaid : "—"}
          </p>
        </div>
        <div className="rounded-xl bg-[#f6f6f6] px-4 py-3">
          <p className="text-xs font-semibold text-[#4d4d4d]">
            {t("Crédito pagado")}
          </p>
          <p className="mt-1 text-lg font-bold">
            {totals ? money(totals.creditPaidCents) : "—"}
          </p>
        </div>
      </div>
      {entries.length === 0 ? (
        <p className="mt-4 rounded-xl bg-[#f6f6f6] px-4 py-3 text-sm font-semibold text-[#4d4d4d]">
          {t("Todavía no hay invitaciones ligadas.")}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[#e5e5e5] rounded-xl border border-[#e5e5e5]">
          {entries.map((entry, index) => (
            <li
              key={`${entry.friendEmail}-${entry.boundAt}-${index}`}
              className="px-4 py-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-bold">
                  {entry.inviterName || entry.inviterEmail}
                  <span className="mx-1 font-normal text-[#4d4d4d]">→</span>
                  {entry.friendName || entry.friendEmail}
                </p>
                {entry.rewardPaid ? (
                  <span className="rounded-full bg-[#e7f6ec] px-3 py-1 text-xs font-bold text-[#177245]">
                    {t("Pagada")}
                  </span>
                ) : (
                  <span className="rounded-full bg-[#f6f6f6] px-3 py-1 text-xs font-bold text-[#4d4d4d]">
                    {t("Sin pagar")}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[#4d4d4d]">
                {t("Se ligó")}: {dateLabel(entry.boundAt)}
                {" · "}
                {entry.status === "pidio"
                  ? `${t("Ya pidió")} (${entry.orderCode ?? ""} · ${entry.orderSubtotal != null ? money(entry.orderSubtotal) : ""})`
                  : t("Se registró")}
                {entry.rewardPaid && entry.rewardAt
                  ? ` · ${t("Recompensa")}: ${dateLabel(entry.rewardAt)}`
                  : ""}
              </p>
              <p className="text-xs text-[#4d4d4d]">
                {entry.inviterEmail} → {entry.friendEmail}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PortalArea({
  items,
  loading,
  error,
  onRetry,
  onOpenOrders,
}: {
  items: MenuItemData[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onOpenOrders: () => void;
}) {
  const { t } = useLang();
  return (
    <StaffGate area="admin" title={t("Portal")}>
      <AdminPortal
        items={items}
        loading={loading}
        error={error}
        onRetry={onRetry}
        onOpenOrders={onOpenOrders}
      />
    </StaffGate>
  );
}

export function CourierArea({ sharing }: { sharing: CourierSharingState }) {
  const { t } = useLang();
  return (
    <StaffGate area="repartidor" title={t("Repartidor")}>
      <CourierDisplay sharing={sharing} />
    </StaffGate>
  );
}

// ---------- Puerta del personal (?vista=equipo) ----------
//
// La tienda pública ya no enseña las áreas del personal en su
// navegación: el personal entra por esta puerta. Sin sesión en el
// dispositivo hay UN solo formulario para las tres áreas (antes
// cada área pedía su propio acceso desde la barra del cliente);
// al entrar, el token se guarda en las áreas que el rol autoriza
// — admin: las tres; cocina: Cocina; repartidor: Repartidor — y
// la app lleva a la persona directo a su área. Con una sesión ya
// guardada y vigente no hay formulario: la puerta detecta el rol
// y lleva directo al área (admin → Portal, cocina → Cocina,
// repartidor → Repartidor). Los candados de cada vista no
// cambian: cada área sigue validando su sesión antes de pintar.
export function EquipoArea({
  onNavigate,
}: {
  onNavigate: (view: "portal" | "cocina" | "repartidor") => void;
}) {
  const { t, terr } = useLang();
  const [tokens] = useState(() => ({
    admin: loadStaffToken("admin"),
    cocina: loadStaffToken("cocina"),
    repartidor: loadStaffToken("repartidor"),
  }));
  const sessionAdmin = useQuery({
    queryKey: ["staff-session", "admin", tokens.admin],
    queryFn: () => api.getStaffSession({ token: tokens.admin ?? "" }),
    enabled: tokens.admin != null,
    ...STAFF_CACHE,
  });
  const sessionCocina = useQuery({
    queryKey: ["staff-session", "cocina", tokens.cocina],
    queryFn: () => api.getStaffSession({ token: tokens.cocina ?? "" }),
    enabled: tokens.cocina != null,
    ...STAFF_CACHE,
  });
  const sessionRepartidor = useQuery({
    queryKey: ["staff-session", "repartidor", tokens.repartidor],
    queryFn: () => api.getStaffSession({ token: tokens.repartidor ?? "" }),
    enabled: tokens.repartidor != null,
    ...STAFF_CACHE,
  });
  // La mejor sesión vigente manda: admin primero (su casa es el
  // Portal), luego cocina, luego repartidor.
  const activeRole =
    sessionAdmin.data?.session?.role ??
    sessionCocina.data?.session?.role ??
    sessionRepartidor.data?.session?.role ??
    null;
  const stillChecking =
    (tokens.admin != null && sessionAdmin.isPending) ||
    (tokens.cocina != null && sessionCocina.isPending) ||
    (tokens.repartidor != null && sessionRepartidor.isPending);
  const navigatedRef = useRef(false);
  useEffect(() => {
    if (navigatedRef.current || !activeRole) return;
    navigatedRef.current = true;
    onNavigate(
      activeRole === "admin"
        ? "portal"
        : activeRole === "cocina"
          ? "cocina"
          : "repartidor",
    );
  }, [activeRole, onNavigate]);
  // Token guardado que el servidor ya no reconoce: se retira
  // para que la puerta quede en el formulario, limpia.
  useEffect(() => {
    const checks = [
      ["admin", tokens.admin, sessionAdmin.data],
      ["cocina", tokens.cocina, sessionCocina.data],
      ["repartidor", tokens.repartidor, sessionRepartidor.data],
    ] as const;
    for (const [area, token, data] of checks) {
      if (token && data && data.session === null) {
        saveStaffToken(area, null);
      }
    }
  }, [tokens, sessionAdmin.data, sessionCocina.data, sessionRepartidor.data]);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const login = useMutation({
    mutationFn: () => api.staffLogin({ username, password }),
    onSuccess: (data) => {
      // El token es de la PERSONA, no del área: se guarda en
      // cada área que su rol puede abrir, para que su navegación
      // enseñe sus áreas y cada candado lo valide sin pedirle la
      // contraseña otra vez por área.
      if (data.role === "admin") {
        saveStaffToken("admin", data.token);
        saveStaffToken("cocina", data.token);
        saveStaffToken("repartidor", data.token);
      } else if (data.role === "cocina") {
        saveStaffToken("cocina", data.token);
      } else if (data.role === "repartidor") {
        saveStaffToken("repartidor", data.token);
      }
      setPassword("");
      setError("");
      onNavigate(
        data.role === "admin"
          ? "portal"
          : data.role === "cocina"
            ? "cocina"
            : "repartidor",
      );
    },
    onError: (err) => {
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("Usuario o contraseña incorrectos."),
      );
    },
  });

  if (activeRole || stillChecking) {
    // Con sesión vigente la puerta no enseña el formulario ni un
    // instante: esqueleto breve mientras el efecto lleva al área.
    return <StaffViewSkeleton area="admin" title={t("Equipo")} />;
  }
  return (
    <main className="mx-auto mt-8 w-full max-w-sm px-1">
      <h2 className="text-2xl font-bold">{t("Equipo")}</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Acceso del personal")}
      </p>
      <p className="mt-3 text-sm">
        {t("Entra con tu usuario y contraseña: llegas directo a tu área.")}
      </p>
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {error}
        </p>
      ) : null}
      <div className="mt-4 space-y-3">
        <div>
          <label htmlFor="staff-user-equipo" className="text-sm font-semibold">
            {t("Usuario")}
          </label>
          <input
            id="staff-user-equipo"
            {...FIELDS.staffLogin.username}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
          />
        </div>
        <div>
          <label htmlFor="staff-pass-equipo" className="text-sm font-semibold">
            {t("Contraseña")}
          </label>
          <input
            id="staff-pass-equipo"
            {...FIELDS.staffLogin.password}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
          />
        </div>
        <button
          type="button"
          disabled={login.isPending || !username || !password}
          onClick={() => login.mutate()}
          className="min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
        >
          {login.isPending ? t("Enviando…") : t("Entrar")}
        </button>
      </div>
    </main>
  );
}
