// El Mariachi Pedidos — app de pedidos para recoger o a domicilio con
// interfaz estilo app internacional de delivery: menú en filas con foto,
// constructor a pantalla completa con opciones en lista, carrito
// flotante y navegación inferior. Los precios se muestran desde el
// catálogo compartido, pero el servidor siempre recalcula al ordenar
// (incluido el envío: $1.49/km desde la sucursal elegida).

import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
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
  type QueryClient,
} from "@tanstack/react-query";
import { SafeAreaTopScrim, fileToBase64 } from "./sdk-client";
import { FIELDS } from "./fields";
import { fetchRouteGeometry } from "./map-lite";
import type { TrackingMapHandle } from "./map";

// El módulo del mapa (MapLibre, ~1 MB) se pide perezosamente: solo
// cuando una vista de seguimiento con mapa se monta de verdad. La
// promesa se comparte para que la precarga al abrir el seguimiento
// y el montaje al hacerse visible la tarjeta usen la misma descarga.
let trackingMapModulePromise: Promise<typeof import("./map")> | null = null;
export function loadTrackingMapModule(): Promise<typeof import("./map")> {
  trackingMapModulePromise ??= import("./map");
  return trackingMapModulePromise;
}

// Vistas del personal (Cocina, Portal, Repartidor): su código vive
// en ./staff-views y NO forma parte de la carga inicial del
// cliente. El trozo se descarga solo al entrar al área del personal
// (import() dinámico al montar la vista, o prefetchStaffArea al
// tocar su navegación); si aún no hubiera llegado, el Suspense
// muestra el mismo esqueleto cálido de las vistas del personal de
// siempre.
const KitchenArea = lazy(
  () => import("./staff-views").then((m) => ({ default: m.KitchenArea })),
);
const PortalArea = lazy(
  () => import("./staff-views").then((m) => ({ default: m.PortalArea })),
);
const CourierArea = lazy(
  () => import("./staff-views").then((m) => ({ default: m.CourierArea })),
);
const EquipoArea = lazy(
  () => import("./staff-views").then((m) => ({ default: m.EquipoArea })),
);
// Pantalla «Ahora sirviendo» (la TV del restaurante): también va
// en su propio trozo — casi ningún teléfono de cliente la abre, y
// el televisor la descarga una sola vez al encender.
const ServingBoardArea = lazy(
  () => import("./serving-board").then((m) => ({ default: m.ServingBoardView })),
);
// Mariachi Market (Etapa 7): la vista del cliente del supermercado
// va en su propio trozo de verdad. Las piezas ligeras del carrito
// viven en ./market-cart; si se importaran desde ./market-view, el
// empaquetador volvería a meter toda la vitrina en la carga inicial
// (medido: el trozo perezoso había quedado en 115 bytes).
const MarketView = lazy(
  () => import("./market-view").then((m) => ({ default: m.MarketView })),
);
import {
  MarketCartSection,
  marketCartTotals,
  type MarketAddFlight,
  type MarketCartLine,
  type MarketProduct,
} from "./market-cart";
import { api, type ApiResponse } from "./api";
import { SurfaceHint, useSurfaceSwipe } from "./market-gesto";
import {
  centerCategoryInRow,
  scrollBelowStickyBars,
  stickyBarsHeight,
  useStickyCategoryBar,
} from "./categorias-fijas";
import type { CourierSharingState } from "./staff-views";
import { MascotMini, MascotTracking } from "./mascot";
import { SegmentedTrackingBar } from "./tracking-progress";
import { PhoneInput, isValidPhoneValue } from "./phone-input";
import {
  EmbeddedPaymentSection,
  WalletCardSetupSection,
  preloadEmbeddedStripe,
  type EmbeddedPayFn,
  type EmbeddedPhase,
  type SetupSaveFn,
} from "./embedded-payment";
import {
BRANCH_CITY_LINES,
BRANCH_COORDS,
BRANCHES,
CATEGORIES,
CHEESE_OPTIONS,
COURIER_STATUS,
DELIVERY_CENTS_PER_KM,
HANDOFF_DOOR,
HANDOFF_IN_PERSON,
MENU as FALLBACK_MENU,
MEATS,
PICKUP_ASAP,
PILOT_BRANCH,
PROMO_KIND_BOGO,
PROMO_KIND_PERCENT,
TIP_PERCENTS,
VARIANT_OPTION_GROUP,
branchStatusAt,
torontoParts,
upcomingSpecialHours,
choiceGroupMax,
choiceGroupMin,
choiceGroups,
choiceOptionMaxQty,
deliveryTaxPassThroughCents,
describeDish,
discountedCents,
flattenPicks,
groupFreeUnitCounts,
isCustomKind,
isOrderDelivered,
isOrderPickedUp,
isMeatVariantKind,
isOptionUnavailable,
modifiersFor,
optionGroupLabel,
optionGroupsFor,
optionPriceDelta,
orderTotals,
pickupSlotsForHours,
priceLine,
priceModeForFulfillment,
NO_BENEFIT_DISCOUNT,
unifiedOrderTotals,
unifiedPromoDiscount,
resolveEntryPrices,
scheduledMenuActiveAt,
selectionsForLine,
tacoCount,
ticketLine,
tipCentsFor,
type Branch,
type CustomSelection,
type LineInput,
type MenuEntry,
type PriceMode,
type ScheduledMenuDef,
} from "../../server/src/catalog";
import {
LangContext,
initialLang,
makeLangApi,
persistLang,
useLang,
type Lang,
type LangApi,
} from "./i18n";
import { LEGAL_TEXT, LEGAL_VERSION_LABEL, LegalPage } from "./legal";
import {
COMPLAINT_ISSUES_I18N,
COMPLAINT_WISHES_I18N,
FEEDBACK_ISSUES_I18N,
FEEDBACK_RATING_LABELS_I18N,
HANDOFF_LABELS_I18N,
TRACKING_STAGES_I18N,
complaintIssueLabel,
complaintWishLabel,
localeFor,
translateTicketPart,
} from "../../server/src/i18n";
import logoImg from "./assets/logo-wordmark.jpg";
import chefRecibidoImg from "./assets/mascot-recibido.webp";
import tacosImg from "./assets/tacos.webp";
import guacamoleImg from "./assets/guacamole.webp";
import picoImg from "./assets/pico.webp";
import papasImg from "./assets/papas.webp";
import pozoleImg from "./assets/pozole.jpg";
import quesabirriasImg from "./assets/quesabirrias.jpg";
import huaracheImg from "./assets/huarache.webp";
import empanadasImg from "./assets/empanadas.webp";
import sopesImg from "./assets/sopes.jpg";
import flautasImg from "./assets/flautas.webp";
import enchiladasImg from "./assets/enchiladas.webp";
import chilaquilesImg from "./assets/chilaquiles.webp";
import enmoladasImg from "./assets/enmoladas.jpg";
import horchataImg from "./assets/horchata.webp";
import jamaicaImg from "./assets/jamaica.jpg";
import tamarindoImg from "./assets/tamarindo.jpg";
import refrescosImg from "./assets/refrescos.png";
import arrozImg from "./assets/arroz.jpg";
import carlotaImg from "./assets/carlota.jpg";
import flanImg from "./assets/flan.jpg";
import comboImg from "./assets/combo.jpg";

export type Order = ApiResponse<typeof api, "createOrder">["order"];
export type CourierData = ApiResponse<typeof api, "listCouriers">["couriers"][number];
type FeedbackData = NonNullable<
  ApiResponse<typeof api, "getOrderFeedback">["feedback"]
>;
export type FeedbackEntryData = ApiResponse<
  typeof api,
  "listOrderFeedback"
>["entries"][number];
type ComplaintData = NonNullable<
  ApiResponse<typeof api, "getOrderComplaint">["complaint"]
>;
export type ComplaintEntryData = ApiResponse<
  typeof api,
  "listOrderComplaints"
>["entries"][number];
// Contenido de Marketing (portada, logo, destacados, oferta y
// cupones vigentes) tal como lo devuelve el servidor.
export type SiteContentData = ApiResponse<typeof api, "getSiteContent">["content"];
type PublicPromotionData = SiteContentData["promotions"][number];
export type AdminPromotionData = ApiResponse<
  typeof api,
  "listPromotions"
>["promotions"][number];
type View = "menu" | "market" | "pedido" | "cocina" | "portal" | "repartidor" | "perfil" | "credito" | "regalar" | "regalo" | "invita" | "pantalla" | "equipo" | "registro";


export const money = (cents: number) => "$" + (cents / 100).toFixed(2);

// La identificación que se muestra de un pedido: su código
// público («C9D8E»), que es como el cliente lo dicta y la cocina
// lo busca. El número consecutivo solo aparece si el pedido aún
// no tiene código (los viejos, hasta que el servidor se lo asigna)
// y como referencia secundaria pequeña en el detalle del Portal.
export function orderCodeLabel(order: {
  id: number;
  code?: string | null;
}): string {
  return order.code ?? "#" + order.id;
}

// El código deletreado para la voz de la cocina («C 9 D 8 E»):
// la síntesis de voz lo lee letra por letra en vez de intentar
// pronunciarlo como palabra o número.
export function spellOrderCode(code: string): string {
  return code.split("").join(" ");
}

// El nombre CORTO de una sucursal para el selector de Inicio:
// la dirección completa («4565 rue Bélanger») se envolvía en dos
// renglones y se veía tosca junto a la pastilla del crédito; el
// selector muestra solo el nombre del rumbo («Bélanger»), que
// nunca se envuelve ni se corta. Se deriva quitando el número
// cívico inicial y la palabra del tipo de vía (rue, boulevard…).
// La dirección completa sigue viviendo en la hoja de sucursales.
export function shortBranchName(branch: string): string {
  const match = branch.match(
    /^\s*\d+\s+(?:boulevard|boul\.?|rue|avenue|av\.?|chemin|blvd\.?)\s+(.+)$/i,
  );
  return match?.[1] ?? branch;
}
const simplify = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// ---------- Avisos por WhatsApp ----------
//
// Los avisos por WhatsApp de la app son enlaces wa.me: al tocar el
// botón se abre WhatsApp con el mensaje ya escrito y dirigido al
// número correcto, y la persona solo toca «enviar». No hay envío
// automático en segundo plano: WhatsApp no lo permite sin su API de
// empresa conectada, y la app lo dice en pantalla para que nadie
// crea que el aviso salió solo.

// Deja un teléfono en solo dígitos listos para wa.me: un número de
// 10 dígitos se trata como Canadá/EE. UU. y lleva el 1 delante; uno
// que ya trae código de país (11–15 dígitos) se usa tal cual.
function whatsappDigits(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  return digits.length === 10 ? "1" + digits : digits;
}

// Enlace de WhatsApp con el mensaje ya escrito, o null si el número
// no sirve (sin número configurado o con dígitos de más o de menos).
export function whatsappLink(phone: string, message: string): string | null {
  const digits = whatsappDigits(phone);
  if (digits.length < 11 || digits.length > 15) return null;
  return "https://wa.me/" + digits + "?text=" + encodeURIComponent(message);
}

// El aviso que la cocina le manda AL CLIENTE según el momento del
// pedido: qué dice el botón y el mensaje completo que se abre en
// WhatsApp dirigido al teléfono que el cliente dejó al pedir. Sale
// en el idioma que la cocina está viendo (el del selector ES/FR/EN).
export function kitchenWhatsAppNotice(
  order: Order,
  L: LangApi,
): { hint: string; message: string } {
  const { t } = L;
  const firstName = order.name.trim().split(/\s+/)[0] ?? "";
  const head = t(
    "Hola{first}, te escribimos de Pozolería El Mariachi ({branch}) por tu pedido {code}: ",
    {
      first: firstName ? " " + firstName : "",
      branch: order.branch,
      code: orderCodeLabel(order),
    },
  );
  const address = order.deliveryAddress ?? t("tu dirección");
  if (order.fulfillment === "entrega") {
    if (isOrderDelivered(order)) {
      return {
        hint: t("Avisarle que ya se entregó"),
        message:
          head +
          t(
            "tu pedido ya fue entregado. ¡Gracias por tu compra! Esperamos que lo disfrutes.",
          ),
      };
    }
    if (order.courierStatus === COURIER_STATUS.PICKED_UP) {
      return {
        hint: t("Avisarle que va en camino"),
        message:
          head +
          t(
            "tu pedido ya salió del restaurante y va en camino a {address}. Puedes seguirlo en vivo en la app, en «Mi pedido».",
            { address },
          ),
      };
    }
    if (order.stage >= 2) {
      return {
        hint: t("Avisarle que está listo"),
        message:
          head +
          t(
            "tu pedido ya está listo en el restaurante y en cuanto salga el repartidor va en camino a {address}.",
            { address },
          ),
      };
    }
    if (order.stage === 1) {
      return {
        hint: t("Avisarle que se está preparando"),
        message: head + t("ya estamos preparando tu pedido."),
      };
    }
    return {
      hint: t("Avisarle que lo recibimos"),
      message:
        head +
        t("recibimos tu pedido y lo empezamos a preparar. Total: {total}.", {
          total: money(order.total),
        }) +
        (order.pickupTime !== PICKUP_ASAP
          ? " " +
            t("Entrega programada para hoy a las {time}", {
              time: order.pickupTime,
            }) +
            "."
          : ""),
    };
  }
  if (isOrderPickedUp(order)) {
    return {
      hint: t("Avisarle que ya recogió su pedido"),
      message:
        head +
        t("ya recogiste tu pedido. ¡Gracias por tu compra! Esperamos que lo disfrutes."),
    };
  }
  if (order.stage >= 2) {
    return {
      hint: t("Avisarle que está listo para recoger"),
      message:
        head +
        t("¡tu pedido ya está listo para recoger! Te esperamos en {branch}.", {
          branch: order.branch,
        }),
    };
  }
  if (order.stage === 1) {
    return {
      hint: t("Avisarle que se está preparando"),
      message:
        head +
        t("ya estamos preparando tu pedido{when}.", {
          when:
            order.pickupTime !== PICKUP_ASAP
              ? t(" para recogerlo hoy a las {time}", { time: order.pickupTime })
              : "",
        }),
    };
  }
  return {
    hint: t("Avisarle que lo recibimos"),
    message:
      head +
      t("recibimos tu pedido{when}. Total: {total}{pay}.", {
        when:
          order.pickupTime !== PICKUP_ASAP
            ? t(" para recoger hoy a las {time}", { time: order.pickupTime })
            : "",
        total: money(order.total),
        pay:
          order.paymentStatus === "pagado"
            ? t(" (pagado en línea)")
            : t(" (se paga al recoger)"),
      }),
  };
}

// El aviso que el CLIENTE le manda AL RESTAURANTE desde su
// seguimiento: el resumen de su pedido ya escrito, dirigido al
// WhatsApp de la sucursal que el dueño configuró en el Portal. Sale
// en el idioma que el cliente está viendo.
function customerWhatsAppNotice(order: Order, L: LangApi): string {
  const { t, lang } = L;
  const lines = order.lines
    .map(
      (line) =>
        "• " +
        line.count +
        " × " +
        translateTicketPart(lang, "dish", ticketLine(line).dish),
    )
    .join("\n");
  const state =
    order.fulfillment === "entrega"
      ? deliveryHeadline(order, L).title
      : isOrderPickedUp(order)
        ? t("Recogido")
        : order.stage === 2
          ? t("Listo para recoger")
          : order.stage === 1
            ? t("En preparación")
            : t("Recibido");
  return (
    t(
      "Hola, soy {name}. Hice el pedido {code} en la app de Pozolería El Mariachi ({branch}):\n{lines}\nTotal: {total}",
      { name: order.name, code: orderCodeLabel(order), branch: order.branch, lines, total: money(order.total) },
    ) +
    (order.fulfillment === "entrega"
      ? t("\nEntrega a domicilio: {address}", {
          address: order.deliveryAddress ?? "",
        }) +
        (order.pickupTime !== PICKUP_ASAP
          ? t(" hoy a las {time}", { time: order.pickupTime })
          : "")
      : t("\nPara recoger{when}", {
          when:
            order.pickupTime !== PICKUP_ASAP
              ? t(" hoy a las {time}", { time: order.pickupTime })
              : t(" lo antes posible"),
        })) +
    t(
      "\nEstado en la app: {state}.\nLes aviso por WhatsApp por si no lo vieron en cocina. ¡Gracias!",
      { state },
    )
  );
}

// Glifo de WhatsApp (burbuja con teléfono) para los botones de aviso.
export function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className ?? "h-6 w-6 shrink-0"}
      fill="currentColor"
    >
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22c5.46 0 9.9-4.45 9.9-9.91C21.95 6.45 17.5 2 12.04 2zm0 18.03a8.1 8.1 0 0 1-4.13-1.13l-.3-.18-3.12.82.83-3.04-.19-.31a8.08 8.08 0 0 1-1.24-4.28c0-4.47 3.64-8.11 8.15-8.11 4.5 0 8.14 3.64 8.14 8.11 0 4.47-3.64 8.12-8.14 8.12zm4.46-6.08c-.25-.12-1.45-.72-1.67-.8-.22-.08-.39-.13-.55.12-.16.25-.63.8-.77.97-.14.16-.29.18-.54.06-.25-.13-1.03-.38-1.97-1.22-.73-.65-1.22-1.45-1.36-1.7-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.12-.15.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.55-1.35-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.13.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.45-.6 1.77-1.17.32-.58.32-1.07.22-1.17-.1-.1-.23-.16-.48-.28z" />
    </svg>
  );
}

// ---------- Ayuda con un pedido: queja, reembolso o crédito ----------
//
// Si algo salió mal con un pedido — la comida no llegó bien por un
// error de cocina, faltó algo, o el repartidor no entregó lo
// indicado — el cliente pide ayuda desde el propio pedido, en la
// pestaña «Pedidos» (en su seguimiento y en el detalle de su
// historial): elige qué pasó y qué le gustaría (un reembolso, un
// crédito para otra compra o que le envíen lo que faltó), ESCRIBE
// los detalles en la propia tarjeta y la queja se ENVÍA DESDE LA
// PROPIA APP: queda guardada en el servidor (tabla
// order_complaints, una por pedido) y el dueño la atiende en la
// sección «Quejas» del Portal, con el teléfono del cliente (el de
// su pedido) para poder contactarlo. Como no hay cuentas de
// cliente, la queja se identifica con la misma clave de
// seguimiento del pedido que ya usa la opinión.
//
// Antes la queja salía por correo (primero un enlace mailto:, que
// dentro de la vista de la app no abría nada; después «Redactar en
// Gmail», que en el teléfono del dueño abría la app de Gmail sin el
// destinatario ni el mensaje) y el dueño pidió que se enviara sin
// salir de la app: por eso ya no hay ningún botón de correo aquí.
// Los teléfonos de la empresa quedan como alternativa de contacto
// directo; son los que dio el dueño y no se cambian desde el
// Portal.

const SUPPORT_PHONES = [
  { display: "(438) 229-5158", href: "tel:+14382295158" },
  { display: "(514) 979-5528", href: "tel:+15149795528" },
];

// Opciones de «qué pasó» que solo tienen sentido en una entrega a
// domicilio (en recogida no hay repartidor).
const DELIVERY_ONLY_COMPLAINT_ISSUES = new Set(["repartidor"]);

// Tarjeta de ayuda de un pedido: el cliente marca qué pasó y qué le
// gustaría, escribe los detalles ahí mismo y envía su queja sin
// salir de la app; la queja llega a la sección «Quejas» del Portal
// del restaurante. Si ya envió una, ve el resumen de lo que mandó y
// puede editarla. Aparece en el seguimiento del pedido y en el
// detalle de cada pedido del historial, en la pestaña «Pedidos».
function OrderHelpCard({
  orderKey,
  order,
  isDelivery,
}: {
  orderKey: string;
  order: Order;
  isDelivery: boolean;
}) {
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const complaintQuery = useQuery({
    queryKey: ["order-complaint", orderKey],
    queryFn: () => api.getOrderComplaint({ key: orderKey }),
    enabled: orderKey.length > 0,
  });
  const existing: ComplaintData | null =
    complaintQuery.data?.complaint ?? null;
  const [formOpen, setFormOpen] = useState(false);
  const [issue, setIssue] = useState("");
  const [wish, setWish] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const detailsId = useId();

  const issueOptions = COMPLAINT_ISSUES_I18N[lang].filter(
    (option) =>
      isDelivery || !DELIVERY_ONLY_COMPLAINT_ISSUES.has(option.code),
  );

  const openForm = () => {
    setIssue(existing?.issue ?? "");
    setWish(existing?.wish ?? "");
    setDetails(existing?.details ?? "");
    setError("");
    setFormOpen(true);
  };

  const submit = useMutation({
    mutationFn: () =>
      api.submitOrderComplaint({
        key: orderKey,
        issue,
        wish,
        details: details.trim(),
      }),
    onSuccess: () => {
      setFormOpen(false);
      setError("");
      void queryClient.invalidateQueries({
        queryKey: ["order-complaint"],
      });
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("No se pudo enviar tu queja. Inténtalo de nuevo."),
      ),
  });

  const send = () => {
    if (!issue && !wish && !details.trim()) {
      setError(
        t("Cuéntanos qué pasó en los detalles para poder ayudarte."),
      );
      return;
    }
    setError("");
    submit.mutate();
  };

  const chipClass = (selected: boolean) =>
    "min-h-9 rounded-full px-3 text-sm font-semibold " +
    (selected
      ? "bg-black text-white"
      : "bg-[var(--space-surface-alt)] text-[var(--text)]");

  const header = (
    <>
      <h4 className="text-base font-bold">{t("¿Problemas con tu pedido?")}</h4>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t(
          "Si algo salió mal con tu pedido — la comida no llegó bien o te faltó algo — cuéntanos aquí mismo y lo resolvemos: puedes pedir un reembolso, un crédito para tu próxima compra o que te enviemos lo que faltó. Tu queja llega directo al restaurante, sin salir de la app; si prefieres, también puedes llamarnos.",
        )}
      </p>
    </>
  );

  const phoneButtons = SUPPORT_PHONES.map((phone) => (
    <a
      key={phone.href}
      href={phone.href}
      aria-label={t("Llamar a El Mariachi al {phone} por tu pedido {code}", {
        phone: phone.display,
        code: orderCodeLabel(order),
      })}
      className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="h-5 w-5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
      </svg>
      {t("Llamar al {phone}", { phone: phone.display })}
    </a>
  ));

  // Sin la clave de seguimiento de este dispositivo no hay forma de
  // ligar la queja al pedido: la tarjeta ofrece solo la llamada.
  if (!orderKey) {
    return (
      <section
        aria-label={t("Ayuda con este pedido: quejas, reembolsos y crédito")}
        className="mt-6 rounded-2xl border border-[var(--border)] p-4"
      >
        {header}
        <div className="mt-4 grid gap-2">{phoneButtons}</div>
      </section>
    );
  }

  if (complaintQuery.isPending) {
    return (
      <section
        aria-label={t("Ayuda con este pedido: quejas, reembolsos y crédito")}
        className="mt-6 rounded-2xl border border-[var(--border)] p-4"
      >
        {header}
        <CreamRows className="mt-3" count={2} />
      </section>
    );
  }

  // Ya envió su queja: ve el resumen de lo que mandó y puede
  // editarla (al guardarla vuelve a quedar sin atender en el
  // Portal, porque su contenido cambió).
  if (existing && !formOpen) {
    return (
      <section
        aria-label={t("Ayuda con este pedido: quejas, reembolsos y crédito")}
        className="mt-6 rounded-2xl border border-[var(--border)] p-4"
      >
        {header}
        <p className="mt-3 font-semibold">
          {t("Tu queja ya llegó al restaurante")}
        </p>
        {existing.issue || existing.wish ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {existing.issue ? (
              <span className="rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-semibold text-[#a31621]">
                {complaintIssueLabel(lang, existing.issue)}
              </span>
            ) : null}
            {existing.wish ? (
              <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-semibold">
                {complaintWishLabel(lang, existing.wish)}
              </span>
            ) : null}
          </div>
        ) : null}
        {existing.details ? (
          <p className="mt-3 text-sm text-[var(--dim)]">
            «{existing.details}»
          </p>
        ) : null}
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t(
            "El equipo la revisa en su Portal y te contacta a tu teléfono {phone} si hace falta.",
            { phone: order.phone },
          )}
        </p>
        <button
          type="button"
          onClick={openForm}
          className="mt-3 min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
        >
          {t("Editar mi queja")}
        </button>
        <div className="mt-4 grid gap-2">{phoneButtons}</div>
      </section>
    );
  }

  return (
    <section
      aria-label={t("Ayuda con este pedido: quejas, reembolsos y crédito")}
      className="mt-6 rounded-2xl border border-[var(--border)] p-4"
    >
      {header}

      <p className="mt-3 text-sm font-semibold">{t("¿Qué pasó? (opcional)")}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {issueOptions.map((option) => (
          <button
            key={option.code}
            type="button"
            onClick={() => setIssue(issue === option.code ? "" : option.code)}
            aria-pressed={issue === option.code}
            className={chipClass(issue === option.code)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <p className="mt-3 text-sm font-semibold">
        {t("¿Qué te gustaría? (opcional)")}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {COMPLAINT_WISHES_I18N[lang].map((option) => (
          <button
            key={option.code}
            type="button"
            onClick={() => setWish(wish === option.code ? "" : option.code)}
            aria-pressed={wish === option.code}
            className={chipClass(wish === option.code)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="mt-4">
        <label htmlFor={detailsId} className="text-sm font-semibold">
          {t("Cuéntanos los detalles")}
        </label>
        <textarea
          id={detailsId}
          {...FIELDS.submitOrderComplaint.details}
          value={details}
          onChange={(event) => setDetails(event.target.value)}
          rows={3}
          placeholder={t("Ej. Faltó la bebida de mi combo…")}
          className="mt-1 w-full rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
        />
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-4 grid gap-2">
        <button
          type="button"
          onClick={send}
          disabled={submit.isPending}
          aria-label={t("Enviar mi queja al restaurante por mi pedido {code}", {
            code: orderCodeLabel(order),
          })}
          className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-5 w-5 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m22 2-7 20-4-9-9-4z" />
            <path d="M22 2 11 13" />
          </svg>
          {submit.isPending
            ? t("Enviando…")
            : existing
              ? t("Guardar mi queja")
              : t("Enviar mi queja")}
        </button>
        {existing ? (
          <button
            type="button"
            onClick={() => setFormOpen(false)}
            className="min-h-11 rounded-full px-4 font-semibold"
          >
            {t("Cancelar")}
          </button>
        ) : null}
        {phoneButtons}
      </div>
    </section>
  );
}

// ---------- Cancelar el pedido (el cliente, desde su seguimiento) ----------
//
// La política la hace cumplir el servidor (acción cancelOrder); este
// ---------- Cambio de artículo (cliente) ----------
//
// Cuando a la cocina se le acaba una opción que el cliente ya había
// elegido, le ofrece un cambio entre alternativas del mismo grupo
// (cualquier precio: si la alternativa es más barata se le devuelve
// la diferencia; si es más cara, la casa la absorbe y nunca paga
// más). La tarjeta aparece en el seguimiento del pedido (con cuenta
// o con el enlace privado de invitado) y se responde con un toque;
// la elección queda guardada en el pedido y se ve en el recibo. Si
// ninguna sirve, el cliente pide ayuda o reembolso y la cocina lo
// resuelve (reembolso del artículo desde la comanda).

type OrderLineData = Order["lines"][number];

// La liquidación por diferencia de precio de un cambio aceptado,
// como coletilla de la nota del recibo: lo que el servidor YA
// guardó en el pedido (el monto real, no una estimación).
function swapMoneySuffix(
  swap: NonNullable<OrderLineData["swap"]>,
  t: (spanish: string, vars?: Record<string, string | number>) => string,
): string {
  if (swap.diffRefundCents != null && swap.diffRefundCents > 0) {
    return (
      " · " +
      t("Se te devolvieron {amount}", {
        amount: money(swap.diffRefundCents),
      })
    );
  }
  if (swap.diffRemovedCents != null && swap.diffRemovedCents > 0) {
    return (
      " · " +
      t("Pagas {amount} menos por la diferencia", {
        amount: money(swap.diffRemovedCents),
      })
    );
  }
  return "";
}

// Nota breve del estado del cambio bajo una línea del recibo.
export function LineSwapNote({ line }: { line: OrderLineData }) {
  const { t, tx } = useLang();
  const swap = line.swap;
  if (!swap) return null;
  if (swap.state === "accepted") {
    return (
      <p className="mt-0.5 text-xs font-semibold text-[#0d6e35]">
        {t("Cambio confirmado: ahora va con {option}", {
          option: tx(swap.chosenOption ?? ""),
        })}
        {swapMoneySuffix(swap, t)}
      </p>
    );
  }
  if (swap.state === "prepared") {
    return (
      <p className="mt-0.5 text-xs font-semibold text-[#0d6e35]">
        {t("La cocina lo prepara con {option} (la primera alternativa ofrecida)", {
          option: tx(swap.chosenOption ?? ""),
        })}
        {swapMoneySuffix(swap, t)}
      </p>
    );
  }
  if (swap.state === "rejected") {
    return (
      <p className="mt-0.5 text-xs font-semibold text-[#a31621]">
        {t("Pediste ayuda o reembolso por este artículo")}
      </p>
    );
  }
  if (swap.state === "refunded") {
    return (
      <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">
        {t("Reembolso por artículo no disponible")}
        {swap.refundCents != null && swap.refundCents > 0
          ? " · " + money(swap.refundCents)
          : swap.removedCents != null && swap.removedCents > 0
            ? " · " +
              t("no se cobra {amount}", {
                amount: money(swap.removedCents),
              })
            : ""}
      </p>
    );
  }
  return (
    <p className="mt-0.5 text-xs font-semibold text-[#8a5a00]">
      {t("La cocina te ofreció un cambio: respóndelo en la tarjeta de arriba")}
    </p>
  );
}

// ¿El envío de un pedido GUARDADO es exprés con traspaso? Desde el
// cambio de 2026-12-10, en un pedido exprés el impuesto de la tarifa
// del socio NO quedó dentro de tps/tvq (es traspaso del costo del
// socio, no impuesto del negocio): su base de impuestos es solo la
// de productos. En los exprés anteriores la tarifa sí quedó gravada
// dentro de tps/tvq. Se reconoce el estilo comparando los impuestos
// guardados con los que saldrían de la base sin tarifa (el mismo
// cálculo del servidor), para mostrar y prorratear cada pedido
// viejo tal como se cobró.
export function orderExpressPassThrough(order: Order): boolean {
  if (order.deliveryMode !== "expres" || order.deliveryFee <= 0) {
    return false;
  }
  const discount = Math.min(Math.max(order.discount ?? 0, 0), order.subtotal);
  const creditOnProducts = Math.min(
    Math.max(order.creditUsed ?? 0, 0),
    Math.max(0, order.subtotal - discount),
  );
  const productsTaxable = order.subtotal - discount - creditOnProducts;
  const taxOnProducts =
    Math.round(productsTaxable / 20) +
    Math.round((productsTaxable * 399) / 4000);
  return taxOnProducts === (order.tps ?? 0) + (order.tvq ?? 0);
}

function OrderSwapCards({
  order,
  orderKey,
}: {
  order: Order;
  orderKey: string;
}) {
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const [showOthers, setShowOthers] = useState<Record<number, boolean>>({});
  const [error, setError] = useState("");
  const menuQuery = useQuery({
    queryKey: ["menu"],
    queryFn: () => api.getMenu({}),
  });
  const answer = useMutation({
    mutationFn: (input: { lineIndex: number; choice: string | null }) =>
      api.answerItemSwap({
        key: orderKey,
        lineIndex: input.lineIndex,
        choice: input.choice,
      }),
    onSuccess: () => {
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t("No se pudo guardar tu respuesta. Inténtalo de nuevo."),
      );
    },
  });
  const pending = order.lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.swap?.state === "offered");
  if (pending.length === 0) return null;
  const items = menuQuery.data?.items ?? [];
  return (
    <div className="mt-5 space-y-3">
      {pending.map(({ line, index }) => {
        const swap = line.swap;
        if (!swap) return null;
        const { dish } = ticketLine(line);
        const item = items.find(
          (candidate) => candidate.key === line.itemKey,
        );
        const entry = item
          ? toMenuEntry(
              item,
              order.branch,
              priceModeForFulfillment(order.fulfillment),
            )
          : null;
        // «Ver otras opciones»: las demás del mismo grupo que siguen
        // disponibles en esta sucursal, de cualquier precio (el
        // servidor valida la elección final de todos modos).
        const others: string[] = (() => {
          if (!entry) return [];
          const groupOptions =
            swap.group === VARIANT_OPTION_GROUP
              ? Object.keys(entry.variants)
              : (entry.choices[swap.group] ?? []);
          return groupOptions.filter(
            (option) =>
              option !== swap.fromOption &&
              !swap.offeredOptions.includes(option) &&
              !isOptionUnavailable(entry, swap.group, option),
          );
        })();
        // La nota de precio de cada alternativa: más barata → cuánto
        // se le devuelve (la diferencia de la línea con el descuento
        // repartido y su parte proporcional de impuestos, la misma
        // fórmula del servidor; el monto definitivo es el que el
        // pedido guarda al aceptar); más cara → sin costo extra,
        // porque la casa absorbe la diferencia; igual → sin nota.
        const diffNote = (
          option: string,
        ): { kind: "back"; amount: number } | { kind: "free" } | null => {
          if (!entry) return null;
          const unitDelta =
            optionPriceDelta(entry, swap.group, option) -
            optionPriceDelta(entry, swap.group, swap.fromOption);
          if (unitDelta === 0) return null;
          if (unitDelta > 0) return { kind: "free" };
          if (order.subtotal <= 0) return null;
          const discount = Math.min(Math.max(order.discount, 0), order.subtotal);
          const diffBase = Math.round(
            (Math.abs(unitDelta) * line.count * (order.subtotal - discount)) /
              order.subtotal,
          );
          const taxableBase =
            order.subtotal -
            discount +
            (orderExpressPassThrough(order) ? 0 : order.deliveryFee);
          const taxShare =
            taxableBase > 0
              ? Math.round(((order.tps + order.tvq) * diffBase) / taxableBase)
              : 0;
          return { kind: "back", amount: diffBase + taxShare };
        };
        const optionButton = (option: string, primary: boolean) => {
          const note = diffNote(option);
          return (
            <button
              key={option}
              type="button"
              disabled={answer.isPending}
              onClick={() =>
                answer.mutate({ lineIndex: index, choice: option })
              }
              className={
                primary
                  ? "min-h-14 rounded-xl bg-[#a31621] px-4 text-base font-bold text-white disabled:opacity-50"
                  : "min-h-14 rounded-xl bg-[var(--space-surface-alt)] px-4 text-base font-bold disabled:opacity-50"
              }
            >
              <span className="block">
                {t("Con {option}", { option: tx(option) })}
              </span>
              {note?.kind === "back" ? (
                <span className="block text-sm font-semibold opacity-90">
                  {t("Se te devuelven {amount}", {
                    amount: money(note.amount),
                  })}
                </span>
              ) : null}
              {note?.kind === "free" ? (
                <span className="block text-sm font-semibold opacity-90">
                  {t("Sin costo extra para ti")}
                </span>
              ) : null}
            </button>
          );
        };
        return (
          <section
            key={index}
            className="rounded-2xl border-2 border-[#a31621] bg-white p-4"
            aria-label={t("Un cambio en tu pedido")}
          >
            <p className="text-sm font-bold uppercase tracking-wide text-[#a31621]">
              {t("Un cambio en tu pedido")}
            </p>
            <h4 className="mt-1 text-xl font-extrabold leading-tight">
              {t("Se nos acabó un ingrediente")}
            </h4>
            <p className="mt-1 text-sm">
              {t(
                "Tu {dish} lleva {from}, y se nos acabó en esta sucursal. Sin costo extra, ¿con qué lo preparamos?",
                { dish: tx(dish), from: tx(swap.fromOption) },
              )}
            </p>
            <div className="mt-3 grid gap-2">
              {swap.offeredOptions.map((option) => optionButton(option, true))}
            </div>
            {others.length > 0 ? (
              showOthers[index] ? (
                <div className="mt-2 grid gap-2">
                  {others.map((option) => optionButton(option, false))}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setShowOthers((current) => ({ ...current, [index]: true }))
                  }
                  className="mt-3 min-h-11 font-bold text-[#a31621] underline"
                >
                  {t("Ver otras opciones")}
                </button>
              )
            ) : null}
            <button
              type="button"
              disabled={answer.isPending}
              onClick={() => answer.mutate({ lineIndex: index, choice: null })}
              className="mt-3 flex min-h-11 items-center font-bold text-[#a31621] disabled:opacity-50"
            >
              {t("Ninguna me sirve — pedir ayuda o reembolso")}
            </button>
            {error ? (
              <p
                className="mt-2 rounded-lg bg-[#fdecea] px-3 py-2 text-sm font-semibold text-[#a31621]"
                role="alert"
              >
                {terr(error)}
              </p>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

// control solo presenta el caso que le toca al cliente según su
// pedido: sin pagar = gratis siempre; pagado con entrega exprés =
// cancela pero SIN reembolso (aviso en rojo antes de confirmar);
// pagado para recoger o con entrega básica = reembolso completo
// solo dentro de los 5 minutos de creado; pasada la ventana, no hay
// botón de confirmar, solo llamar al restaurante.
const CANCEL_REFUND_WINDOW_MS_CLIENT = 5 * 60 * 1000;
const RESTAURANT_PHONES = ["438-229-5158", "514-979-5528"];

function OrderCancelControl({
  order,
  orderKey,
}: {
  order: Order;
  orderKey: string;
}) {
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [error, setError] = useState("");

  const cancel = useMutation({
    mutationFn: () => api.cancelOrder({ key: orderKey }),
    onSuccess: () => {
      setSheetOpen(false);
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("No se pudo cancelar tu pedido. Inténtalo de nuevo."),
      ),
  });

  // Ya cancelado: solo la nota de cómo quedó el dinero.
  if (order.cancelledAt) {
    return (
      <div className="mt-4 rounded-xl bg-[var(--space-surface-alt)] px-4 py-3">
        <p className="text-sm">
          <b>{t("Pedido cancelado")}</b>{" "}
          <span className="text-[var(--dim)]">
            {order.cancellationRefund === "full"
              ? t(
                  "Cancelaste este pedido y tu reembolso va en camino: el total vuelve a tu tarjeta en 5 a 10 días hábiles.",
                )
              : order.cancellationRefund === "none"
                ? t(
                    "Cancelaste este pedido. Como era entrega exprés, el cobro quedó completo, sin reembolso.",
                  )
                : t("Cancelaste este pedido. No se te cobró nada.")}
          </span>
        </p>
      </div>
    );
  }

  const finished = isOrderDelivered(order) || isOrderPickedUp(order);
  if (finished || !orderKey) return null;

  const paid = order.paymentStatus === "pagado";
  const express =
    order.fulfillment === "entrega" && order.deliveryMode === "expres";
  const elapsedMs = Date.now() - new Date(order.createdAt).getTime();
  const withinWindow = elapsedMs <= CANCEL_REFUND_WINDOW_MS_CLIENT;
  const minutesLeft = Math.max(
    1,
    Math.ceil((CANCEL_REFUND_WINDOW_MS_CLIENT - elapsedMs) / 60000),
  );
  const canConfirm = !paid || express || withinWindow;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError("");
          setSheetOpen(true);
        }}
        className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl border border-[#d92d20] px-4 font-bold text-[#a31621]"
      >
        {t("Cancelar pedido")}
      </button>
      {sheetOpen ? (
        <CancelOrderSheet
          title={t("Cancelar el pedido {code}", { code: orderCodeLabel(order) })}
          error={error}
          busy={cancel.isPending}
          canConfirm={canConfirm}
          confirmLabel={
            express ? t("Cancelar de todos modos") : t("Sí, cancelar el pedido")
          }
          onConfirm={() => cancel.mutate()}
          onClose={() => setSheetOpen(false)}
        >
          {!paid ? (
            <p className="mt-3 text-sm text-[var(--dim)]">
              {t(
                "Todavía no se te cobra nada: si cancelas, el pedido se anula y la cocina no lo prepara. No hay ningún cargo.",
              )}
            </p>
          ) : express ? (
            <>
              <p className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 font-bold text-[#a31621]">
                {t(
                  "Este pedido NO tiene reembolso: se te cobrará el total completo.",
                )}
              </p>
              <p className="mt-3 text-sm text-[var(--dim)]">
                {t(
                  "La entrega exprés se cobra por servicio en cuanto se pide y ese cobro no se puede recuperar. Si cancelas, el pedido no sale, pero el cargo queda completo.",
                )}
              </p>
            </>
          ) : withinWindow ? (
            <p className="mt-3 text-sm text-[var(--dim)]">
              {t(
                "Tu pedido se pagó en línea. Como estás dentro de los 5 minutos (te quedan {min} min), el reembolso es completo: el total vuelve a tu tarjeta en 5 a 10 días hábiles.",
                { min: minutesLeft },
              )}
            </p>
          ) : (
            <>
              <p className="mt-3 text-sm text-[var(--dim)]">
                {t(
                  "Ya pasaron los 5 minutos para cancelar con reembolso desde la app y tu pedido ya entró a preparación. Llama al restaurante y con gusto te ayudamos:",
                )}
              </p>
              <div className="mt-3 grid gap-2">
                {RESTAURANT_PHONES.map((phone) => (
                  <a
                    key={phone}
                    href={"tel:+1" + phone.replace(/[^0-9]/g, "")}
                    className="flex min-h-12 items-center justify-center rounded-xl bg-black px-4 font-bold text-white"
                  >
                    {t("Llamar al {phone}", { phone })}
                  </a>
                ))}
              </div>
            </>
          )}
        </CancelOrderSheet>
      ) : null}
    </>
  );
}

// Hoja de confirmación de la cancelación: el texto del caso lo pone
// OrderCancelControl como hijos; aquí solo vive el marco (fondo,
// botones y el bloqueo del scroll de la página detrás).
function CancelOrderSheet({
  title,
  error,
  busy,
  canConfirm,
  confirmLabel,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  error: string;
  busy: boolean;
  canConfirm: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useLang();
  useLockPageScroll(true);
  return (
    <div
      className="backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      style={{ "--backdrop-bg": "rgba(0, 0, 0, 0.6)" } as React.CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-order-title"
    >
      <div className="sheet-in max-h-full w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <h3 id="cancel-order-title" className="text-xl font-extrabold">
          {title}
        </h3>
        {children}
        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]"
          >
            {error}
          </p>
        ) : null}
        <div className="mt-5 grid gap-2">
          {canConfirm ? (
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="flex min-h-14 w-full items-center justify-center rounded-xl bg-[#a31621] px-4 text-base font-bold text-white disabled:opacity-60"
            >
              {busy ? t("Cancelando…") : confirmLabel}
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[var(--space-surface-alt)] px-4 font-bold"
          >
            {t("No, volver")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- «Me encanta» y compartir un platillo ----------
//
// El cliente marca con un corazón los platillos que le gustaron
// («Me encanta») y quedan guardados en ESTE dispositivo
// (localStorage, como el idioma): no hay cuentas de cliente, así que
// los favoritos son del teléfono, no de una persona. Se guardan las
// claves estables de los platillos (menu_items.item_key), así que un
// favorito sobrevive a que el dueño renombre el platillo, y si el
// platillo deja de venderse en la sucursal elegida simplemente no
// aparece en «Mis favoritos» de esa sucursal.
//
// Compartir manda una recomendación de TEXTO (nombre, precio y
// descripción del platillo, en el idioma del cliente): nunca la
// dirección de la página. La hoja de compartir ofrece el menú
// Compartir del sistema (navigator.share, sin URL), WhatsApp con el
// texto ya escrito (enlace wa.me, como los demás avisos de la app) y
// copiar el texto para pegarlo donde sea.

const FAVORITES_STORAGE_KEY = "mariachi.favorites";

function initialFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (value): value is string => typeof value === "string",
    );
  } catch {
    // Sin almacenamiento disponible: sin favoritos guardados.
    return [];
  }
}

function persistFavorites(keys: string[]): void {
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // Los favoritos simplemente no quedan guardados en este dispositivo.
  }
}

// ---------- Ubicación del cliente y sucursal más cercana ----------
//
// Como en las apps de delivery, el cliente pone su ubicación en la
// hoja de «Direcciones» (busca su dirección con el mismo buscador
// predictivo de Google Places del carrito, o usa la ubicación actual
// de su teléfono) y la app lo cambia SOLA a su sucursal más cercana:
// la distancia en línea recta desde sus coordenadas hasta las de cada
// sucursal (BRANCH_COORDS) decide cuál es. La ubicación vigente y las
// direcciones guardadas viven en ESTE dispositivo (localStorage, como
// los favoritos): no hay cuentas de cliente. Fijar una dirección
// completa también llena sola la dirección y el código postal de la
// entrega a domicilio, para no escribirla dos veces.

interface CustomerLocation {
  // "gps" = la ubicación actual del teléfono (sin dirección escrita);
  // "address" = una dirección elegida en el buscador.
  source: "gps" | "address";
  // Etiqueta para mostrar: la dirección formateada de Google.
  label: string;
  streetAddress: string;
  city: string;
  postalCode: string;
  lat: number;
  lng: number;
  // Etiqueta que el cliente le pone en su Perfil → Direcciones
  // («Casa», «Trabajo» u «Otra»): solo organiza su lista.
  kind?: "casa" | "trabajo" | "otra";
  // Su dirección predeterminada: la que el pago llena sola al
  // abrir el carrito. Sin ninguna marcada manda la más reciente.
  isDefault?: boolean;
}

const LOCATION_STORAGE_KEY = "mariachi.location";
const SAVED_ADDRESSES_STORAGE_KEY = "mariachi.savedAddresses";
const MAX_SAVED_ADDRESSES = 5;

function parseCustomerLocation(value: unknown): CustomerLocation | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const lat = Number(record.lat);
  const lng = Number(record.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    source: record.source === "gps" ? "gps" : "address",
    label: typeof record.label === "string" ? record.label : "",
    streetAddress:
      typeof record.streetAddress === "string" ? record.streetAddress : "",
    city: typeof record.city === "string" ? record.city : "",
    postalCode: typeof record.postalCode === "string" ? record.postalCode : "",
    lat,
    lng,
    kind:
      record.kind === "casa" ||
      record.kind === "trabajo" ||
      record.kind === "otra"
        ? record.kind
        : undefined,
    isDefault: record.isDefault === true ? true : undefined,
  };
}

function initialLocation(): CustomerLocation | null {
  try {
    const raw = window.localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return null;
    return parseCustomerLocation(JSON.parse(raw));
  } catch {
    // Sin almacenamiento disponible: sin ubicación guardada.
    return null;
  }
}

function persistLocation(location: CustomerLocation | null): void {
  try {
    if (location) {
      window.localStorage.setItem(
        LOCATION_STORAGE_KEY,
        JSON.stringify(location),
      );
    } else {
      window.localStorage.removeItem(LOCATION_STORAGE_KEY);
    }
  } catch {
    // La ubicación simplemente no queda guardada en este dispositivo.
  }
}

function initialSavedAddresses(): CustomerLocation[] {
  try {
    const raw = window.localStorage.getItem(SAVED_ADDRESSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((value) => parseCustomerLocation(value))
      .filter((value): value is CustomerLocation => value !== null)
      .slice(0, MAX_SAVED_ADDRESSES);
  } catch {
    return [];
  }
}

function persistSavedAddresses(list: CustomerLocation[]): void {
  try {
    window.localStorage.setItem(
      SAVED_ADDRESSES_STORAGE_KEY,
      JSON.stringify(list),
    );
  } catch {
    // Las direcciones simplemente no quedan guardadas.
  }
}

// ---------- Preferencias del cliente (Perfil → Configuración) ----------
//
// El espejo en este dispositivo de las preferencias que el
// servidor guarda en su fila (getMyPreferences/updateMyPreferences):
// con sesión son las de su cuenta (le siguen a cualquier teléfono);
// como invitado, las de su perfil de este dispositivo. La App las
// lee de aquí para abrir un carrito nuevo con sus valores (sucursal
// favorita, modo y propina) sin esperar a la red, y cada cambio en
// Configuración se guarda aquí y en el servidor a la vez.
interface DevicePrefs {
  notifyOrdersSms: boolean;
  marketingConsent: boolean;
  prefBranch: string | null;
  // La preferencia guardada solo puede ser recogida o entrega:
  // «Comer aquí» (sala) no se guarda — existe solo dentro de la
  // sesión del modo local (el QR del restaurante).
  prefFulfillment: "recoger" | "entrega" | null;
  prefTipPercent: number | null;
}

const DEFAULT_DEVICE_PREFS: DevicePrefs = {
  notifyOrdersSms: true,
  marketingConsent: false,
  prefBranch: null,
  prefFulfillment: null,
  prefTipPercent: null,
};

const PREFS_STORAGE_KEY = "mariachi.prefs";

function parseDevicePrefs(value: unknown): DevicePrefs {
  if (typeof value !== "object" || value === null) {
    return { ...DEFAULT_DEVICE_PREFS };
  }
  const record = value as Record<string, unknown>;
  return {
    notifyOrdersSms: record.notifyOrdersSms !== false,
    marketingConsent: record.marketingConsent === true,
    prefBranch:
      typeof record.prefBranch === "string" ? record.prefBranch : null,
    prefFulfillment:
      record.prefFulfillment === "recoger" ||
      record.prefFulfillment === "entrega"
        ? record.prefFulfillment
        : null,
    prefTipPercent:
      typeof record.prefTipPercent === "number" &&
      [0, 10, 15, 20].includes(record.prefTipPercent)
        ? record.prefTipPercent
        : null,
  };
}

function initialDevicePrefs(): DevicePrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) return parseDevicePrefs(JSON.parse(raw));
  } catch {
    // Sin almacenamiento: los valores de fábrica.
  }
  return { ...DEFAULT_DEVICE_PREFS };
}

function persistDevicePrefs(prefs: DevicePrefs): void {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Las preferencias simplemente no quedan en este dispositivo.
  }
}

// Distancia en línea recta (km) entre dos coordenadas.
function straightLineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Las tres sucursales ordenadas por cercanía a un punto, la más
// cercana primero, cada una con su distancia en línea recta.
function branchesByDistance(
  lat: number,
  lng: number,
): { branch: Branch; km: number }[] {
  return BRANCHES.map((branch) => ({
    branch,
    km: straightLineKm(lat, lng, BRANCH_COORDS[branch].lat, BRANCH_COORDS[branch].lon),
  })).sort((a, b) => a.km - b.km);
}

// ---------- Historial de pedidos de este dispositivo y «Volver a pedir» ----------
//
// Sin cuentas de cliente, el historial vive en el teléfono: se guardan
// las claves de seguimiento de los pedidos hechos desde este
// dispositivo (las mismas claves que ya usa el seguimiento) y la
// pestaña «Pedidos» le pide al servidor esos pedidos con `getMyOrders`.
// La lista se ve compacta: cada pedido es una fila con fecha, lo que
// pidió, el total y su estado, y al tocarla se despliega el detalle
// completo de la compra (líneas, recibo desglosado, datos de entrega).
//
// Para «Volver a pedir» se guarda además, por cada pedido, una foto de
// su carrito tal como se envió: la clave estable de cada platillo (no
// su posición en el menú, que cambia si el dueño reordena o filtra por
// sucursal), su etiqueta ya cotizada, la presentación, las opciones y
// la preparación, más la sucursal, la forma de entrega, los datos del
// domicilio y la propina. Al repetir, cada línea se vuelve a cotizar
// contra el menú vigente de esa sucursal y solo entra al carrito si
// su etiqueta coincide con la guardada: si el dueño cambió el platillo
// o ya no se vende ahí, esa línea se salta y se avisa, nunca se cobra
// un platillo por otro.
//
// Los pedidos hechos ANTES de esta función no tienen foto del carrito
// en el dispositivo, pero el servidor sí guardó sus líneas ya
// cotizadas (etiqueta, cantidad y precio), su sucursal, su forma de
// entrega, su domicilio y su propina. Para ellos, «Volver a pedir»
// reconstruye cada línea desde su etiqueta guardada contra el menú
// vigente de su sucursal (lineInputFromSavedLine) y aplica la misma
// regla: la línea reconstruida solo entra si al volver a cotizarla su
// etiqueta coincide exactamente con la guardada; la que no coincide
// se salta y se avisa, igual que con la foto del carrito.

const ORDER_KEYS_STORAGE_KEY = "mariachi.orderKeys";
// Clave del enlace privado (?pedido=) consumido en ESTA sesión: vive
// en sessionStorage para que al recargar dentro de la misma sesión
// el seguimiento se reabra aunque la URL ya quedó limpia; una sesión
// nueva (otro navegador, otra pestaña) no la hereda y abre en Inicio.
const SESSION_ORDER_KEY = "mariachi.sessionOrderKey";
const REORDERS_STORAGE_KEY = "mariachi.reorders";
const MAX_DEVICE_ORDERS = 30;

interface ReorderItem {
  // Clave estable del platillo (menu_items.item_key).
  key: string;
  // Etiqueta cotizada al pedir («Tacos · 3 de Pastor · …»): al
  // repetir, la línea solo entra si vuelve a cotizar igual.
  label: string;
  variant: string;
  options: string[];
  count: number;
  custom?: CustomSelection;
  // Elecciones por grupo de un platillo EXTENDIDO, tal como se
  // pidieron: sin esto, repetir el pedido no podría reconstruir
  // los grupos opcionales que quedaron vacíos.
  picks?: Record<string, string[]>;
}

interface ReorderSnapshot {
  branch: string;
  fulfillment: string;
  tipPercent: number;
  deliveryAddress?: string;
  deliveryPostalCode?: string;
  deliveryUnit?: string;
  deliveryHandoff: string;
  deliveryAccessCode?: string;
  deliveryNotes?: string;
  items: ReorderItem[];
}

function initialOrderKeys(): string[] {
  try {
    const raw = window.localStorage.getItem(ORDER_KEYS_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((value): value is string => typeof value === "string")
          .slice(0, MAX_DEVICE_ORDERS);
      }
    }
    // Dispositivos de antes de esta función: solo conocían la clave
    // del último pedido (la del seguimiento en vivo).
    const tracked = window.localStorage.getItem("mariachi.tracking");
    return tracked ? [tracked] : [];
  } catch {
    return [];
  }
}

function persistOrderKeys(keys: string[]): void {
  try {
    window.localStorage.setItem(
      ORDER_KEYS_STORAGE_KEY,
      JSON.stringify(keys.slice(0, MAX_DEVICE_ORDERS)),
    );
  } catch {
    // El historial simplemente no queda guardado en este dispositivo.
  }
}

function initialReorders(): Record<string, ReorderSnapshot> {
  try {
    const raw = window.localStorage.getItem(REORDERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, ReorderSnapshot> = {};
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (!value || typeof value !== "object") continue;
      const snapshot = value as Partial<ReorderSnapshot>;
      if (
        typeof snapshot.branch !== "string" ||
        !Array.isArray(snapshot.items)
      ) {
        continue;
      }
      result[key] = {
        branch: snapshot.branch,
        fulfillment:
          snapshot.fulfillment === "entrega" ? "entrega" : "recoger",
        tipPercent:
          typeof snapshot.tipPercent === "number" ? snapshot.tipPercent : 0,
        deliveryAddress: snapshot.deliveryAddress,
        deliveryPostalCode: snapshot.deliveryPostalCode,
        deliveryUnit: snapshot.deliveryUnit,
        deliveryHandoff:
          snapshot.deliveryHandoff === "persona" ? "persona" : "puerta",
        deliveryAccessCode: snapshot.deliveryAccessCode,
        deliveryNotes: snapshot.deliveryNotes,
        items: snapshot.items.filter(
          (item): item is ReorderItem =>
            !!item &&
            typeof item === "object" &&
            typeof (item as ReorderItem).key === "string" &&
            typeof (item as ReorderItem).label === "string",
        ),
      };
    }
    return result;
  } catch {
    return {};
  }
}

function persistReorders(map: Record<string, ReorderSnapshot>): void {
  try {
    window.localStorage.setItem(REORDERS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // «Volver a pedir» simplemente no queda guardado en este dispositivo.
  }
}

// Reconstruye la línea de carrito de una línea ya cotizada y guardada
// en un pedido anterior (su etiqueta y su cantidad), contra el menú
// vigente de la sucursal de ese pedido. La etiqueta que produce
// priceLine trae todo lo que el cliente eligió — platillo,
// presentación, opciones, salsas, guarniciones, bebida y extras — así
// que se desarma siguiendo el mismo formato en que priceLine la arma
// y el candidato se acepta SOLO si al volver a cotizarlo la etiqueta
// coincide exactamente con la guardada. Si el platillo ya no se vende
// en esa sucursal, cambió de nombre o su preparación ya no cotiza
// igual, devuelve null y esa línea se salta (nunca se cobra un
// platillo por otro).
function lineInputFromSavedLine(
  label: string,
  count: number,
  targetMenu: MenuEntry[],
): LineInput | null {
  if (!Number.isInteger(count) || count < 1 || count > 99) return null;
  const segments = label.split(" · ");
  const verify = (candidate: LineInput): LineInput | null => {
    try {
      return priceLine(candidate, targetMenu).label === label
        ? candidate
        : null;
    } catch {
      return null;
    }
  };
  const salsaIndex = segments.findIndex((segment) =>
    segment.startsWith("Salsas: "),
  );
  if (salsaIndex < 0) {
    // Línea sin preparación: «Nombre · Presentación · opciones…».
    if (segments.length < 2) return null;
    for (let product = 0; product < targetMenu.length; product += 1) {
      const entry = targetMenu[product];
      if (!entry || entry.name !== segments[0]) continue;
      const variant = segments[1] ?? "";
      if (!Object.hasOwn(entry.variants, variant)) continue;
      // Platillo EXTENDIDO: sus segmentos son «Grupo: elegida, …»
      // en el orden de los grupos (el grupo opcional vacío no deja
      // segmento). Se reconstruyen las elecciones por grupo y la
      // verificación de la etiqueta decide, como siempre.
      if (entry.choiceDefs && !isCustomKind(entry, variant)) {
        const picks: Record<string, string[]> = {};
        let cursor = 2;
        for (const def of entry.choiceDefs) {
          const prefix = def.group + ": ";
          const segment = segments[cursor];
          if (segment !== undefined && segment.startsWith(prefix)) {
            // Una opción repetida viaja junta en la etiqueta
            // («Queso extra ×2»): se expande a sus porciones. La
            // verificación de la etiqueta completa decide si la
            // reconstrucción quedó idéntica, como siempre.
            const names = new Set(def.options.map((option) => option.name));
            picks[def.group] = segment
              .slice(prefix.length)
              .split(", ")
              .flatMap((token) => {
                const repeated = /^(.+) ×(\d+)$/.exec(token);
                if (repeated && names.has(repeated[1] ?? "")) {
                  const qty = Number(repeated[2]);
                  if (qty >= 2 && qty <= 99) {
                    return Array.from({ length: qty }, () => repeated[1] as string);
                  }
                }
                return [token];
              });
            cursor += 1;
          } else {
            picks[def.group] = [];
          }
        }
        if (cursor === segments.length) {
          const found = verify({
            product,
            variant,
            options: flattenPicks(entry.choiceDefs, picks),
            count,
            picks,
          });
          if (found) return found;
        }
      }
      const found = verify({
        product,
        variant,
        options: segments.slice(2),
        count,
      });
      if (found) return found;
    }
    return null;
  }
  // Línea con preparación: las partes del platillo van antes de
  // «Salsas: …», luego «Guarniciones: …», la lata si el platillo la
  // trae y al final los extras.
  const dishSegments = segments.slice(0, salsaIndex);
  const salsaText = (segments[salsaIndex] ?? "").slice("Salsas: ".length);
  const toppingsSegment = segments[salsaIndex + 1] ?? "";
  if (!toppingsSegment.startsWith("Guarniciones: ")) return null;
  const toppingsText = toppingsSegment.slice("Guarniciones: ".length);
  const salsa = salsaText ? salsaText.split(", ") : [];
  const toppings =
    !toppingsText || toppingsText === "ninguna"
      ? []
      : toppingsText.split(", ");
  let drink: string | undefined;
  const extraSegments: string[] = [];
  for (const segment of segments.slice(salsaIndex + 2)) {
    if (segment.startsWith("Lata: ")) {
      drink = segment.slice("Lata: ".length);
    } else {
      extraSegments.push(segment);
    }
  }
  // En especialidades, pozole, antojitos y flautas los extras viajan
  // como «Extra: X» en la etiqueta; en tacos y quesabirrias van tal
  // cual. Al reconstruir se quita el prefijo solo donde priceLine lo
  // pone; la verificación final garantiza que quedó igual.
  const stripExtraPrefix = (segment: string) =>
    segment.startsWith("Extra: ") ? segment.slice("Extra: ".length) : segment;
  for (let product = 0; product < targetMenu.length; product += 1) {
    const entry = targetMenu[product];
    if (!entry) continue;
    let candidate: LineInput | null = null;
    if (
      entry.kind === "pozole" &&
      dishSegments.length === 2 &&
      dishSegments[0] === entry.name
    ) {
      candidate = {
        product,
        variant: dishSegments[1] ?? "",
        options: [],
        count,
        custom: {
          salsa,
          toppings,
          extras: extraSegments.map(stripExtraPrefix),
          ...(drink ? { drink } : {}),
        },
      };
    } else if (
      entry.kind === "antojito" &&
      dishSegments.length >= 2 &&
      dishSegments[0] === entry.name
    ) {
      candidate = {
        product,
        variant: dishSegments[1] ?? "",
        options: dishSegments.slice(2),
        count,
        custom: {
          salsa,
          toppings,
          extras: extraSegments.map(stripExtraPrefix),
        },
      };
    } else if (
      entry.kind === "specialty" &&
      dishSegments.length >= 4 &&
      dishSegments[0] === entry.name &&
      (dishSegments[1] ?? "").startsWith("Carne: ") &&
      (dishSegments[2] ?? "").startsWith("Queso: ") &&
      (dishSegments[3] ?? "").startsWith("Crema: ")
    ) {
      const options = [
        (dishSegments[2] ?? "").slice("Queso: ".length),
        (dishSegments[3] ?? "").slice("Crema: ".length),
      ];
      const huevoOptions = entry.choices["Huevo"];
      if (huevoOptions) {
        options.push(
          dishSegments.includes("Extra: Huevo")
            ? (huevoOptions[1] ?? "")
            : (huevoOptions[0] ?? ""),
        );
      }
      candidate = {
        product,
        variant: (dishSegments[1] ?? "").slice("Carne: ".length),
        options,
        count,
        custom: {
          salsa,
          toppings,
          extras: extraSegments.map(stripExtraPrefix),
        },
      };
    } else if (entry.kind === "flautas" && dishSegments.length === 1) {
      const match = /^5 flautas de (.+) \+ bebida$/.exec(
        dishSegments[0] ?? "",
      );
      const variant = match
        ? Object.keys(entry.variants).find(
            (name) => name.toLowerCase() === (match[1] ?? ""),
          )
        : undefined;
      if (variant) {
        candidate = {
          product,
          variant,
          options: [],
          count,
          custom: {
            salsa,
            toppings,
            extras: extraSegments.map(stripExtraPrefix),
            ...(drink ? { drink } : {}),
          },
        };
      }
    } else if (entry.kind === "quesabirrias" && dishSegments.length === 2) {
      const match = /^5 quesabirrias de (.+) \+ bebida$/.exec(
        dishSegments[0] ?? "",
      );
      const variant = match
        ? Object.keys(entry.variants).find(
            (name) => name.toLowerCase() === (match[1] ?? ""),
          )
        : undefined;
      if (variant) {
        candidate = {
          product,
          variant,
          options: [],
          count,
          custom: {
            salsa,
            toppings,
            extras: [...extraSegments],
            cheese: dishSegments[1] ?? "",
            ...(drink ? { drink } : {}),
          },
        };
      }
    } else if (entry.kind === "tacos" && dishSegments.length === 2) {
      const variant = dishSegments[0] ?? "";
      if (tacoCount(variant) > 0) {
        // «2 de Pastor, 1 de Pollo» → la carne de cada taco.
        const options: string[] = [];
        let portionsOk = true;
        for (const portion of (dishSegments[1] ?? "").split(", ")) {
          const portionMatch = /^(\d+) de (.+)$/.exec(portion);
          if (!portionMatch) {
            portionsOk = false;
            break;
          }
          const times = Number(portionMatch[1]);
          for (let i = 0; i < times; i += 1) {
            options.push(portionMatch[2] ?? "");
          }
        }
        if (portionsOk) {
          candidate = {
            product,
            variant,
            options,
            count,
            custom: {
              salsa,
              toppings,
              extras: [...extraSegments],
              ...(drink ? { drink } : {}),
            },
          };
        }
      }
    }
    if (candidate) {
      const found = verify(candidate);
      if (found) return found;
    }
  }
  return null;
}

// Corazón de «Me encanta»: relleno del rojo de la marca cuando el
// platillo ya está en Mis favoritos; solo trazo cuando no.
function HeartGlyph({
  filled,
  className,
}: {
  filled: boolean;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className ?? "h-5 w-5"}
      fill={filled ? "#a31621" : "none"}
      stroke={filled ? "#a31621" : "currentColor"}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 20.6C6.5 17 3.2 13.7 3.2 10 3.2 7.3 5.2 5.2 7.7 5.2c1.7 0 3.3.9 4.3 2.5 1-1.6 2.6-2.5 4.3-2.5 2.5 0 4.5 2.1 4.5 4.8 0 3.7-3.3 7-8.8 10.6z" />
    </svg>
  );
}

// Icono de compartir (flecha que sale de una caja).
function ShareGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className ?? "h-5 w-5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 14.5V3.5" />
      <path d="M7.8 6.8L12 3.2l4.2 3.6" />
      <path d="M5 11.5V19a1.8 1.8 0 0 0 1.8 1.8h10.4A1.8 1.8 0 0 0 19 19v-7.5" />
    </svg>
  );
}

// Mientras un panel (constructor o carrito) está abierto, la página de
// atrás queda fija. Sin esto, al deslizar el dedo dentro del panel el
// fondo se mueve también y el panel parece no responder a los toques.
export function useLockPageScroll(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    const targets = [document.documentElement, document.body];
    const saved = targets.map((el) => ({
      overflow: el.style.overflow,
      overscroll: el.style.overscrollBehavior,
    }));
    targets.forEach((el) => {
      el.style.overflow = "hidden";
      el.style.overscrollBehavior = "none";
    });
    return () => {
      targets.forEach((el, i) => {
        el.style.overflow = saved[i]?.overflow ?? "";
        el.style.overscrollBehavior = saved[i]?.overscroll ?? "";
      });
    };
  }, [locked]);
}

const CATEGORY_PHOTOS: Record<string, string> = {
  Tacos: tacosImg,
  Combos: comboImg,
  Entradas: guacamoleImg,
  Pozole: pozoleImg,
  Antojitos: quesabirriasImg,
  Especialidades: enchiladasImg,
  Bebidas: horchataImg,
  Postres: flanImg,
};

// Iconos de línea de la fila de categorías de Inicio, estilo app
// profesional: cada categoría se representa con un pictograma de
// trazo dentro de un círculo (la activa, en círculo relleno del rojo
// de la marca), en vez de la foto circular de un platillo. Las fotos
// siguen en las tarjetas y filas de platillos; esto es solo la fila
// de categorías. Una categoría nueva que el dueño cree en el portal
// y no tenga pictograma propio usa el de cubiertos.
const CATEGORY_ICON_UTENSILS: ReactNode = (
  <>
    <path d="M6.5 3v5.5" />
    <path d="M4 3v3.2a2.5 2.5 0 0 0 5 0V3" />
    <path d="M6.5 8.5V21" />
    <path d="M17.5 3c-1.7.9-2.7 3-2.7 5.5 0 2 .9 3.5 2.7 3.5v9" />
  </>
);

const CATEGORY_ICONS: Record<string, ReactNode> = {
  Tacos: (
    <>
      <path d="M4 17.2a8 8 0 0 1 16 0" />
      <path d="M4 17.2h16" />
      <path d="M8.2 13.8h.01M12 12.2h.01M15.8 13.8h.01" strokeWidth="2.6" />
    </>
  ),
  Combos: (
    <>
      <path d="M12 8.2c-1.9.1-4.3-.4-4.3-2.1 0-1.5 1.8-2.4 3.2-1.6.9.6 1.1 3.7 1.1 3.7z" />
      <path d="M12 8.2c1.9.1 4.3-.4 4.3-2.1 0-1.5-1.8-2.4-3.2-1.6-.9.6-1.1 3.7-1.1 3.7z" />
      <path d="M3.2 8.2h17.6V12H3.2z" />
      <path d="M12 12v8.8" />
      <path d="M4.8 12v7.3a1 1 0 0 0 1 1h12.4a1 1 0 0 0 1-1V12" />
    </>
  ),
  Entradas: (
    <>
      <path d="M8.2 12.5L10.4 5.5l2.9 7" />
      <path d="M3.5 12.5h17" />
      <path d="M5.3 12.5a6.7 6.7 0 0 0 13.4 0" />
    </>
  ),
  Pozole: (
    <>
      <path d="M9.3 4.5c-1 1.4-1 2.8 0 4.2" />
      <path d="M14 4.5c-1 1.4-1 2.8 0 4.2" />
      <path d="M3.5 13h17" />
      <path d="M5.3 13a6.7 6.7 0 0 0 13.4 0" />
    </>
  ),
  Antojitos: (
    <>
      <path d="M4 16.2a8 6.8 0 0 1 16 0" />
      <path d="M4 16.2c1.3 1.3 2.7 1.3 4 0 1.3 1.3 2.7 1.3 4 0 1.3 1.3 2.7 1.3 4 0 1.3 1.3 2.7 1.3 4 0" />
    </>
  ),
  Especialidades: (
    <>
      <circle cx="12" cy="5.6" r="1.4" />
      <path d="M12 7v2.2" />
      <path d="M4.2 17a7.8 7.8 0 0 1 15.6 0" />
      <path d="M2.8 20.3h18.4" />
    </>
  ),
  Bebidas: (
    <>
      <path d="M15.2 2.8L12.9 8" />
      <path d="M5.8 8h13.4" />
      <path d="M6.8 8l1 11a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8l1-11" />
      <path d="M7.4 13.2c1.5-1 3-1 4.6 0 1.5 1 3.1 1 4.6 0" />
    </>
  ),
  Postres: (
    <>
      <path d="M12 9.6c.2-1.2 1-2 2.2-2.3" />
      <circle cx="12" cy="11.3" r="1.7" />
      <path d="M5 20.5v-5.7A1.8 1.8 0 0 1 6.8 13h10.4A1.8 1.8 0 0 1 19 14.8v5.7" />
      <path d="M5 16.8c1.2 1.2 2.3 1.2 3.5 0 1.2 1.2 2.3 1.2 3.5 0 1.2 1.2 2.3 1.2 3.5 0 1.2 1.2 2.3 1.2 3.5 0" />
      <path d="M3.5 20.5h17" />
    </>
  ),
};

function CategoryIcon({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-8 w-8"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {CATEGORY_ICONS[name] ?? CATEGORY_ICON_UTENSILS}
    </svg>
  );
}

// Una foto por platillo (parecida a la real, buscada por platillo),
// indexada por la clave estable del platillo para que siga saliendo
// aunque el dueño le cambie el nombre en el portal. Los pozoles
// comparten foto porque es el mismo plato con distinta carne, y los
// refrescos en lata comparten la foto de latas surtidas.
const DISH_PHOTOS: Record<string, string> = {
  "gran-combo-el-mariachi": comboImg,
  "guacamole-con-totopos": guacamoleImg,
  "pico-de-gallo-con-totopos": picoImg,
  "papas-el-mariachi-con-salsa-fuego": papasImg,
  tacos: tacosImg,
  "pozole-de-puerco": pozoleImg,
  "pozole-de-pollo": pozoleImg,
  "pozole-de-mixto": pozoleImg,
  "5-quesabirrias-bebida": quesabirriasImg,
  huarache: huaracheImg,
  empanadas: empanadasImg,
  sopes: sopesImg,
  "5-flautas-bebida": flautasImg,
  enchiladas: enchiladasImg,
  chilaquiles: chilaquilesImg,
  enmoladas: enmoladasImg,
  horchata: horchataImg,
  jamaica: jamaicaImg,
  tamarindo: tamarindoImg,
  "coca-cola": refrescosImg,
  "coca-cola-zero": refrescosImg,
  "coca-cola-dieta": refrescosImg,
  "fanta-fresa": refrescosImg,
  "fanta-pina": refrescosImg,
  "fanta-naranja": refrescosImg,
  sprite: refrescosImg,
  "canada-dry": refrescosImg,
  "fuze-tea": refrescosImg,
  "arroz-con-leche": arrozImg,
  "carlota-de-limon": carlotaImg,
  flan: flanImg,
};

// Un platillo tal como lo devuelve el servidor (acción getMenu): es el
// menú vigente que el dueño dejó en el portal del restaurante.
export type MenuItemData = ApiResponse<typeof api, "getMenu">["items"][number];

// Menús programados (Etapa 5): los nombres de los menús especiales
// del platillo que están EN VENTANA en una sucursal ahora mismo.
// La resolución es la misma del servidor (catalog.ts): el cliente
// la usa para pintar la oferta y etiquetar los platillos del menú
// especial; la palabra final al pedir la tiene el servidor, que
// rechaza al cotizar lo que no esté en ventana.
export function activeScheduledMenuNames(
  item: MenuItemData,
  defs: ScheduledMenuDef[],
  branch: Branch,
  now: Date,
): string[] {
  return (item.menus ?? [])
    .filter((ref) => {
      const def = defs.find((candidate) => candidate.id === ref.id);
      return def ? scheduledMenuActiveAt(def, branch, now) : false;
    })
    .map((ref) => ref.name);
}

// ¿El platillo se puede pedir en una sucursal ahora por la capa
// de menús programados? El del menú principal (sin la marca de
// «solo en este menú») siempre; el exclusivo, solo con alguno de
// sus menús en ventana en esa sucursal. Los demás filtros
// (disponible, agotado en la sucursal, sección oculta) se aplican
// aparte y se suman: un menú en ventana nunca revive un agotado.
export function itemOrderableViaMenus(
  item: MenuItemData,
  defs: ScheduledMenuDef[],
  branch: Branch,
  now: Date,
): boolean {
  if (!item.menuExclusive) return true;
  return activeScheduledMenuNames(item, defs, branch, now).length > 0;
}

// Una portada del carrusel de Inicio (acción listHeroSlides).
export type HeroSlideData = ApiResponse<
  typeof api,
  "listHeroSlides"
>["slides"][number];

// Las portadas se guardan en el dispositivo para que la primera
// portada salga en la primera pintura al volver a abrir la app,
// mientras llega la lista fresca del servidor. La foto misma la
// guarda el navegador (el servidor la sirve con caché inmutable).
const HERO_SLIDES_CACHE_KEY = "mariachi-hero-slides-v1";

// La caché es POR IDIOMA (0065): los textos de la portada vienen
// resueltos para el idioma activo, así que la primera pintura al
// cambiar de idioma nunca muestra los textos de otro idioma.
function heroSlidesCacheKey(lang: string): string {
  return HERO_SLIDES_CACHE_KEY + "-" + lang;
}

function readCachedHeroSlides(lang: string): HeroSlideData[] | null {
  try {
    const raw = window.localStorage.getItem(heroSlidesCacheKey(lang));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const slides = parsed.filter(
      (value): value is HeroSlideData =>
        typeof value === "object" &&
        value !== null &&
        typeof (value as { id?: unknown }).id === "number" &&
        typeof (value as { title?: unknown }).title === "string",
    );
    return slides.length > 0 ? slides : null;
  } catch {
    return null;
  }
}

function saveCachedHeroSlides(lang: string, slides: HeroSlideData[]): void {
  try {
    window.localStorage.setItem(
      heroSlidesCacheKey(lang),
      JSON.stringify(slides),
    );
  } catch {
    // Sin almacenamiento: la app sigue igual, solo sin caché.
  }
}

// Una historia de promos de Inicio (acción listPromoStories).
export type PromoStoryData = ApiResponse<
  typeof api,
  "listPromoStories"
>["stories"][number];

// Las historias también se guardan en el dispositivo, como las
// portadas: la fila sale en la primera pintura al volver a abrir
// la app, mientras llega la lista fresca del servidor.
const PROMO_STORIES_CACHE_KEY = "mariachi-promo-stories-v1";

function readCachedPromoStories(): PromoStoryData[] | null {
  try {
    const raw = window.localStorage.getItem(PROMO_STORIES_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const stories = parsed.filter(
      (value): value is PromoStoryData =>
        typeof value === "object" &&
        value !== null &&
        typeof (value as { id?: unknown }).id === "number" &&
        typeof (value as { title?: unknown }).title === "string",
    );
    return stories.length > 0 ? stories : null;
  } catch {
    return null;
  }
}

function saveCachedPromoStories(stories: PromoStoryData[]): void {
  try {
    window.localStorage.setItem(
      PROMO_STORIES_CACHE_KEY,
      JSON.stringify(stories),
    );
  } catch {
    // Sin almacenamiento: la app sigue igual, solo sin caché.
  }
}

// Historias ya vistas en este dispositivo: su aro se apaga a gris
// (el rojo de la marca solo marca lo nuevo, como en las apps
// grandes). Se guarda la lista de ids vistos en localStorage.
const STORIES_SEEN_KEY = "historias-vistas";

function readSeenStoryIds(): number[] {
  try {
    const raw = window.localStorage.getItem(STORIES_SEEN_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (value): value is number => typeof value === "number",
    );
  } catch {
    return [];
  }
}

function saveSeenStoryIds(ids: number[]): void {
  try {
    window.localStorage.setItem(STORIES_SEEN_KEY, JSON.stringify(ids));
  } catch {
    // Sin almacenamiento: los aros se quedan en rojo, nada más.
  }
}

// Un pedido del historial tal como lo devuelve el servidor (acción
// getMyOrders): trae sus líneas ya cotizadas y guardadas, su sucursal,
// su forma de entrega, su domicilio y su propina — todo lo que
// «Volver a pedir» necesita para reconstruir el carrito de los
// pedidos hechos antes de que se guardara la foto del carrito.
type MyOrderData = ApiResponse<typeof api, "getMyOrders">["orders"][number];

// ---------- Revalidación compartida de un pedido anterior ----------
//
// Las dos vías de repetición (la foto del carrito guardada en el
// dispositivo y las líneas guardadas del pedido) revalidan igual
// contra el menú vigente de la sucursal del pedido: cada línea
// vuelve a cotizar y solo entra si su etiqueta coincide con la
// guardada. Las que no entran devuelven su etiqueta guardada, para
// poder NOMBRARLAS en el aviso: «Lo de siempre» enseña en el
// carrito qué platillo se quedó fuera hoy, nunca lo cambia en
// silencio. El panel de «Lo de siempre» y el toque que carga el
// carrito salen de ESTAS mismas funciones, así el total que el
// panel promete es el que el carrito cobra.

interface ReorderBuild {
  lines: LineInput[];
  skippedLabels: string[];
}

function buildLinesFromSnapshot(
  snapshot: ReorderSnapshot,
  targetMenu: MenuEntry[],
): ReorderBuild {
  const lines: LineInput[] = [];
  const skippedLabels: string[] = [];
  for (const saved of snapshot.items) {
    const product = targetMenu.findIndex((entry) => entry.key === saved.key);
    if (product < 0) {
      skippedLabels.push(saved.label);
      continue;
    }
    const candidate: LineInput = {
      product,
      variant: saved.variant,
      options: saved.options,
      count: saved.count,
      custom: saved.custom,
      ...(saved.picks ? { picks: saved.picks } : {}),
    };
    try {
      if (priceLine(candidate, targetMenu).label !== saved.label) {
        skippedLabels.push(saved.label);
        continue;
      }
      lines.push(candidate);
    } catch {
      skippedLabels.push(saved.label);
    }
  }
  return { lines, skippedLabels };
}

function buildLinesFromOrder(
  order: MyOrderData,
  targetMenu: MenuEntry[],
): ReorderBuild {
  const lines: LineInput[] = [];
  const skippedLabels: string[] = [];
  for (const saved of order.lines) {
    const rebuilt = lineInputFromSavedLine(
      saved.label,
      saved.count,
      targetMenu,
    );
    if (rebuilt) {
      lines.push(rebuilt);
    } else {
      skippedLabels.push(saved.label);
    }
  }
  return { lines, skippedLabels };
}

// Estado y horario de una sucursal tal como los devuelve el servidor
// (acción getBranchSettings): lo que el dueño dejó en el portal.
export type BranchSettingsData =
  ApiResponse<typeof api, "getBranchSettings">["branches"][number];

// Estimación pública del tiempo de cocina de una sucursal (acción
// getKitchenEstimates): los minutos que un pedido «lo antes posible»
// tardaría hoy en estar listo según la carga real de la cocina, o
// null (con su estado) cuando la sucursal no está abierta. En el
// cliente se usa en la notita de Inicio junto a la sucursal y, con
// el pedido ya hecho, en su seguimiento (decisión del dueño,
// 2026-12-03) — nunca en la hoja de sucursales ni en el checkout.
export type KitchenEstimateData =
  ApiResponse<typeof api, "getKitchenEstimates">["estimates"][number];

// Convierte el platillo del servidor a la entrada de catálogo que usan
// el constructor y la cotización del cliente, para la sucursal
// elegida: las opciones (carnes y demás) marcadas no disponibles solo
// en esa sucursal viajan en la entrada, para que el constructor las
// deshabilite y priceLine las rechace igual que el servidor.
function toMenuEntry(
  item: MenuItemData,
  branch?: string,
  mode?: PriceMode,
  opts?: { ignorePromo?: boolean },
): MenuEntry {
  const variants: Record<string, number> = {};
  for (const variant of item.variants) variants[variant.label] = variant.cents;
  const base = FALLBACK_MENU.find((entry) => entry.key === item.key);
  const choices: Record<string, string[]> =
    item.choices && item.choices.length > 0
      ? Object.fromEntries(
          item.choices.map((choice) => [choice.group, [...choice.options]]),
        )
      : (base?.choices ?? {});
  const entry: MenuEntry = {
    key: item.key,
    category: item.category,
    categories: item.categories ?? [item.category],
    name: item.name,
    kind: item.kind as MenuEntry["kind"],
    variants,
    choices,
    unavailableOptions: (item.unavailableOptions ?? [])
      .filter(
        (unavailableOption) =>
          !branch || unavailableOption.branch === branch,
      )
      .map(({ group, option }) => ({ group, option })),
  };
  // Platillo guardado con el modelo EXTENDIDO de grupos (opcional /
  // varias / costo extra): la ficha cotiza y recoge las elecciones
  // por grupo (`picks`) desde estas definiciones, las mismas que el
  // servidor usa para cobrar — nunca precios del cliente.
  if (item.extendedChoices && item.choices && item.choices.length > 0) {
    entry.choiceDefs = item.choices.map((choice) => ({
      group: choice.group,
      required: choice.required,
      multi: choice.multi,
      options: choice.options.map((name) => ({
        name,
        cents: choice.optionCents[name] ?? 0,
      })),
      // Motor de modificadores (Etapa 1): los mismos atributos
      // que el servidor usa para cotizar, para que la ficha
      // arranque, cuente y avise igual que el cobro.
      ...(choice.min != null ? { min: choice.min } : {}),
      ...(choice.max != null ? { max: choice.max } : {}),
      ...(choice.repeat ? { repeat: true } : {}),
      ...(choice.maxPerOption != null
        ? { maxPerOption: choice.maxPerOption }
        : {}),
      ...(choice.defaults != null ? { defaults: [...choice.defaults] } : {}),
      ...(choice.freeIncluded > 0
        ? { freeIncluded: choice.freeIncluded }
        : {}),
    }));
  }
  if (base?.meat) entry.meat = base.meat;
  // Capas de precio avanzadas (Etapa 3): el precio vigente se
  // resuelve AQUÍ con la sucursal y la modalidad del contexto
  // (promocional vigente > sucursal > modalidad > base), igual
  // que en el servidor, para que la ficha, las tarjetas y el
  // carrito muestren exactamente lo que se va a cobrar. El
  // servidor vuelve a resolverlo todo al ordenar: nada de esto
  // se confía desde el cliente.
  const branchPrices = item.branchPrices ?? {};
  if (Object.keys(branchPrices).length > 0) entry.branchPrices = branchPrices;
  const fulfillmentPrices: MenuEntry["fulfillmentPrices"] = {};
  if (item.fulfillmentPrices?.pickup &&
    Object.keys(item.fulfillmentPrices.pickup).length > 0) {
    fulfillmentPrices.pickup = item.fulfillmentPrices.pickup;
  }
  if (item.fulfillmentPrices?.delivery &&
    Object.keys(item.fulfillmentPrices.delivery).length > 0) {
    fulfillmentPrices.delivery = item.fulfillmentPrices.delivery;
  }
  if (fulfillmentPrices.pickup || fulfillmentPrices.delivery) {
    entry.fulfillmentPrices = fulfillmentPrices;
  }
  if (item.promoPrice && !opts?.ignorePromo) {
    const startsAt = Date.parse(item.promoPrice.startsAt);
    const endsAt = Date.parse(item.promoPrice.endsAt);
    if (Number.isFinite(startsAt) && Number.isFinite(endsAt)) {
      entry.promoPrice = {
        variants: item.promoPrice.variants,
        startsAt,
        endsAt,
      };
    }
  }
  if (item.orderLimit != null) entry.orderLimit = item.orderLimit;
  return resolveEntryPrices(entry, { branch, mode });
}

// Traducción del NOMBRE guardada por el dueño para el idioma
// activo (Etapa 3): si existe y difiere del nombre principal,
// esa manda en la ficha y las tarjetas; si no, devuelve null y
// manda el diccionario de siempre sobre el nombre principal
// (así el catálogo original se sigue traduciendo solo y los
// nombres del dueño quedan intactos).
export function storedItemName(
  item: MenuItemData,
  lang: Lang,
): string | null {
  const stored = item.names?.[lang];
  return stored && stored !== item.name ? stored : null;
}

// Igual que storedItemName, para la DESCRIPCIÓN del platillo.
export function storedItemDescription(
  item: MenuItemData,
  lang: Lang,
): string | null {
  const stored = item.descriptions?.[lang];
  return stored && stored !== item.description ? stored : null;
}

// Precio NORMAL (sin la promoción del artículo, pero con la
// sucursal y la modalidad aplicadas) para tacharlo cuando la
// promoción del artículo está vigente y baja el precio: de una
// presentación concreta o el mínimo de todas. null si no hay
// promoción activa o esta no baja el precio en este contexto.
export function articlePromoRegularCents(
  item: MenuItemData,
  branch?: string,
  fulfillment?: string | null,
  variant?: string,
): number | null {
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
  const mode = priceModeForFulfillment(fulfillment);
  const regular = toMenuEntry(item, branch, mode, { ignorePromo: true });
  const resolved = toMenuEntry(item, branch, mode);
  if (variant) {
    const regularCents = regular.variants[variant];
    const promoCents = resolved.variants[variant];
    return regularCents != null && promoCents != null && promoCents < regularCents
      ? regularCents
      : null;
  }
  const labels = Object.keys(resolved.variants);
  if (labels.length === 0) return null;
  const promoMin = Math.min(
    ...labels.map((label) => resolved.variants[label] ?? Number.POSITIVE_INFINITY),
  );
  const regularMin = Math.min(
    ...labels.map((label) => regular.variants[label] ?? Number.POSITIVE_INFINITY),
  );
  return promoMin < regularMin ? regularMin : null;
}

// Grupos de opciones que el dueño puede apagar por sucursal en un
// platillo del portal: sus grupos de elección más, si la presentación
// es la carne, el grupo de presentaciones con su nombre visible.
interface OptionGroupDef {
  group: string;
  label: string;
  options: string[];
}

export function optionGroupsForItem(item: MenuItemData): OptionGroupDef[] {
  const groups: OptionGroupDef[] = [];
  const choices =
    item.choices && item.choices.length > 0
      ? item.choices
      : Object.entries(
          FALLBACK_MENU.find((entry) => entry.key === item.key)?.choices ??
            {},
        ).map(([group, options]) => ({ group, options: [...options] }));
  for (const choice of choices) {
    groups.push({
      group: choice.group,
      label: choice.group,
      options: [...choice.options],
    });
  }
  if (isMeatVariantKind(item.kind as MenuEntry["kind"])) {
    groups.push({
      group: VARIANT_OPTION_GROUP,
      label: optionGroupLabel(VARIANT_OPTION_GROUP, item.kind),
      options: item.variants.map((variant) => variant.label),
    });
  }
  return groups;
}

// ¿Esta opción está apagada solo en esta sucursal?
export function isOptionOffAt(
  item: MenuItemData,
  branch: string,
  group: string,
  option: string,
): boolean {
  return (item.unavailableOptions ?? []).some(
    (unavailableOption) =>
      unavailableOption.branch === branch &&
      unavailableOption.group === group &&
      unavailableOption.option === option,
  );
}

// Foto que ve el cliente: primero la foto propia que el dueño subió en
// el portal; si no hay, la foto de referencia del platillo o de su
// categoría.
export function productPhoto(item: MenuItemData): string {
  return item.photoUrl ?? DISH_PHOTOS[item.key] ?? CATEGORY_PHOTOS[item.category] ?? tacosImg;
}

// La foto del platillo en versión de EXHIBICIÓN (1200 px), para la
// cabecera de la ficha (REN-2): las tarjetas usan productPhoto
// (600 px); la ficha, donde la foto se ve grande, usa esta.
export function productDisplayPhoto(item: MenuItemData): string {
  return item.photoDisplayUrl ?? productPhoto(item);
}

// Foto de UNA presentación del platillo (migración 0040): si el
// dueño le subió foto propia a esa presentación, esa manda; si no,
// la foto del platillo. Las tarjetas de «Tacos» y la cabecera de la
// ficha usan esta, para que cada presentación se vea con su foto.
export function variantPhoto(
  item: MenuItemData,
  variant: string,
  display = false,
): string {
  const found = item.variants.find((v) => v.label === variant);
  const own = display ? found?.photoDisplayUrl : found?.photoUrl;
  return own ?? (display ? productDisplayPhoto(item) : productPhoto(item));
}

// Foto de la OPCIÓN elegida (migración 0057): si el dueño le subió
// foto propia a alguna de las opciones que el cliente lleva
// elegidas en los grupos del platillo (la salsa «Rojas» de las
// Enchiladas, p. ej.), ESA es la foto de la ficha: al cambiar de
// opción, la imagen cambia con ella. Si varias opciones elegidas
// tuvieran foto, manda la del grupo que va más abajo en la ficha
// (la elección más específica). Sin foto de opción, devuelve null
// y manda la cadena de siempre (presentación → platillo →
// referencia) vía variantPhoto.
export function choicePhoto(
  item: MenuItemData,
  entry: MenuEntry,
  draft: LineInput,
  display = false,
): string | null {
  // Platillo EXTENDIDO: las elecciones viajan por grupo (picks) y
  // la foto manda de la ÚLTIMA opción elegida que tenga foto propia,
  // igual que en el mapeo posicional de abajo.
  if (draft.picks && entry.choiceDefs) {
    let foundPicks: string | null = null;
    for (const def of entry.choiceDefs) {
      for (const selected of draft.picks[def.group] ?? []) {
        const choice = item.choices.find(
          (choice) => choice.group === def.group,
        );
        const photo = display
          ? choice?.optionDisplayPhotos?.[selected]
          : choice?.optionPhotos?.[selected];
        if (photo) foundPicks = photo;
      }
    }
    return foundPicks;
  }
  const groups =
    entry.kind === "antojito" || entry.kind === "specialty"
      ? entry.choices
      : isCustomKind(entry, draft.variant)
        ? {}
        : choiceGroups(entry, draft.variant);
  let found: string | null = null;
  Object.keys(groups).forEach((groupName, index) => {
    const realGroup = /^Taco \d+$/.test(groupName) ? "Relleno" : groupName;
    const selected = draft.options[index];
    if (!selected) return;
    const choice = item.choices.find(
      (choice) => choice.group === realGroup,
    );
    const photo = display
      ? choice?.optionDisplayPhotos?.[selected]
      : choice?.optionPhotos?.[selected];
    if (photo) found = photo;
  });
  return found;
}

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "pedido-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e9).toString(36);
}

// ---------- Clave de idempotencia del checkout, persistente ----------
//
// El incidente del 2026-12-19: la clave vivía solo en memoria
// (useState), así que recargar la página o volver de Stripe y
// reintentar el MISMO pedido generaba una clave nueva y otro
// pedido en «procesando» — cuatro idénticos, uno pagado. Ahora la
// clave vive en este dispositivo (localStorage), atada a la firma
// del pedido: el mismo carrito con los mismos datos reutiliza la
// misma clave y el servidor devuelve el pedido que ya existe, con
// su misma página o intento de Stripe. Un carrito distinto firma
// distinto y nace con clave propia.
//
// De la firma se guarda solo su huella, no el texto: la firma trae
// nombre, teléfono y dirección, y eso no tiene por qué quedarse
// escrito en el teléfono para reconocer un reintento.
//
// La clave se limpia cuando el pedido se completa (pagado o «paga
// al recoger» confirmado, lo diga la respuesta del checkout o el
// seguimiento), y además vence sola a los 25 minutos: el servidor
// caduca el intento sin pagar a los 30, y reutilizar la clave de
// un pedido ya anulado dejaría al cliente atado a un pedido
// muerto. Vencida la clave, el mismo carrito parte de cero.
const CHECKOUT_KEY_STORAGE = "mariachi.checkoutRequestKey";
const CHECKOUT_KEY_TTL_MS = 25 * 60 * 1000;

interface CheckoutRequestKey {
  signature: string;
  key: string;
  savedAt: number;
}

// Huella corta y estable (dos FNV-1a con semillas distintas) de
// la firma del pedido: suficiente para reconocer «es el mismo
// pedido» sin guardar los datos del cliente.
function checkoutSignature(details: unknown): string {
  const text = JSON.stringify(details);
  const hash = (seed: number) => {
    let value = seed >>> 0;
    for (let i = 0; i < text.length; i += 1) {
      value ^= text.charCodeAt(i);
      value = Math.imul(value, 0x01000193) >>> 0;
    }
    return value.toString(36);
  };
  return hash(0x811c9dc5) + "-" + hash(0x9e3779b1) + "-" + text.length;
}

function initialCheckoutRequestKey(): CheckoutRequestKey | null {
  try {
    const raw = window.localStorage.getItem(CHECKOUT_KEY_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CheckoutRequestKey>;
    if (
      typeof parsed.signature !== "string" ||
      typeof parsed.key !== "string" ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > CHECKOUT_KEY_TTL_MS
    ) {
      window.localStorage.removeItem(CHECKOUT_KEY_STORAGE);
      return null;
    }
    return {
      signature: parsed.signature,
      key: parsed.key,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

function persistCheckoutRequestKey(value: CheckoutRequestKey | null): void {
  try {
    if (value) {
      window.localStorage.setItem(CHECKOUT_KEY_STORAGE, JSON.stringify(value));
    } else {
      window.localStorage.removeItem(CHECKOUT_KEY_STORAGE);
    }
  } catch {
    // Sin almacenamiento: la clave vale por esta sesión, como antes.
  }
}

// Clave del perfil del cliente en ESTE dispositivo: con ella el
// servidor encuentra su perfil y su billetera (sus datos de contacto
// y las tarjetas que guardó en Stripe). Como los favoritos y las
// claves de sus pedidos, vive en el teléfono (localStorage): no hay
// cuentas de cliente ni contraseñas. Se crea la primera vez que se
// necesita y ya no cambia.
const PROFILE_KEY_STORAGE = "mariachi.profileKey";

function initialProfileKey(): string {
  try {
    const saved = window.localStorage.getItem(PROFILE_KEY_STORAGE);
    if (saved && saved.length >= 8) return saved;
    const created = "perfil-" + newKey();
    window.localStorage.setItem(PROFILE_KEY_STORAGE, created);
    return created;
  } catch {
    return "perfil-" + newKey();
  }
}

// ---------- Cuentas de clientes y accesos del personal ----------
//
// La cuenta registrada (correo + contraseña) vive en el servidor; en
// el dispositivo solo queda su token de sesión (localStorage), como
// las claves de seguimiento de los pedidos. Al entrar, el
// dispositivo ADOPTA la clave de perfil de la cuenta (se guarda en
// el mismo lugar de siempre): así el perfil, la billetera y las
// tarjetas del cliente lo siguen a cualquier teléfono.
const ACCOUNT_TOKEN_STORAGE = "mariachi.accountToken";

function loadAccountToken(): string | null {
  try {
    const saved = window.localStorage.getItem(ACCOUNT_TOKEN_STORAGE);
    return saved && saved.length >= 16 ? saved : null;
  } catch {
    return null;
  }
}

function saveAccountToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(ACCOUNT_TOKEN_STORAGE, token);
    } else {
      window.localStorage.removeItem(ACCOUNT_TOKEN_STORAGE);
    }
  } catch {
    // Sin almacenamiento: la sesión vale mientras la app esté abierta.
  }
}

function persistProfileKey(key: string): void {
  try {
    window.localStorage.setItem(PROFILE_KEY_STORAGE, key);
  } catch {
    // Sin almacenamiento no hay adopción persistente.
  }
}

// Sesiones del personal por área (cocina, repartidor, admin): cada
// tablet guarda el token de SU área; el servidor solo guarda el
// hash, así que el token en claro vive únicamente en el dispositivo.
export type StaffArea = "cocina" | "repartidor" | "admin";

function staffTokenStorage(area: StaffArea): string {
  return "mariachi.staffToken." + area;
}

// Aviso interno de la cáscara: una sesión del personal apareció o
// desapareció en este dispositivo (entró por su candado o por la
// puerta /equipo, o cerró sesión). La navegación inferior depende
// de qué sesiones guarda el aparato, así que escucha este evento
// para enseñar u ocultar las áreas del personal al momento.
const STAFF_SESSION_EVENT = "mariachi:staff-session";

export function loadStaffToken(area: StaffArea): string | null {
  try {
    const saved = window.localStorage.getItem(staffTokenStorage(area));
    return saved && saved.length >= 16 ? saved : null;
  } catch {
    return null;
  }
}

export function saveStaffToken(area: StaffArea, token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(staffTokenStorage(area), token);
    } else {
      // Cerrar una sesión la cierra en TODO el dispositivo: el
      // mismo token puede estar guardado bajo varias áreas (la
      // puerta /equipo lo guarda en las que el rol autoriza) y
      // una sesión cerrada o muerta no debe seguir abriendo
      // ninguna — el servidor ya la borró entera.
      const closing = window.localStorage.getItem(staffTokenStorage(area));
      window.localStorage.removeItem(staffTokenStorage(area));
      if (closing) {
        for (const other of ["admin", "cocina", "repartidor"] as const) {
          if (other === area) continue;
          if (
            window.localStorage.getItem(staffTokenStorage(other)) === closing
          ) {
            window.localStorage.removeItem(staffTokenStorage(other));
          }
        }
      }
    }
  } catch {
    // Sin almacenamiento: la sesión vale mientras la app esté abierta.
  }
  try {
    window.dispatchEvent(new Event(STAFF_SESSION_EVENT));
  } catch {
    // Sin eventos: la cáscara relee las sesiones al enfocar la app.
  }
}

type AccountData = ApiResponse<typeof api, "getMyAccount">["account"];

type WalletData = ApiResponse<typeof api, "getWallet">;
type WalletCardData = WalletData["cards"][number];

// Nombre bonito de la marca de una tarjeta guardada (Stripe devuelve
// "visa", "mastercard", "amex"…).
function cardBrandLabel(brand: string): string {
  switch (brand.toLowerCase()) {
    case "visa":
      return "Visa";
    case "mastercard":
      return "Mastercard";
    case "amex":
      return "Amex";
    case "discover":
      return "Discover";
    case "diners":
      return "Diners";
    case "jcb":
      return "JCB";
    case "unionpay":
      return "UnionPay";
    default:
      return brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : "Card";
  }
}

function freshDraft(product: number, menu: MenuEntry[], variant?: string): LineInput {
  const entry = menu[product];
  if (!entry) return { product: 0, variant: "Porción", options: [], count: 1 };
  // La presentación inicial es la primera DISPONIBLE en esta sucursal:
  // si la primera carne está apagada aquí, se empieza en la siguiente.
  const variantKeys = Object.keys(entry.variants);
  const v =
    variant ??
    variantKeys.find(
      (key) =>
        !(
          isMeatVariantKind(entry.kind) &&
          isOptionUnavailable(entry, VARIANT_OPTION_GROUP, key)
        ),
    ) ??
    variantKeys[0] ??
    "Porción";
  const draft: LineInput = { product, variant: v, options: [], count: 1 };
  // Primera opción disponible de cada grupo (una carne apagada en esta
  // sucursal nunca queda preseleccionada).
  const firstAvailable = (
    groups: Record<string, string[]>,
  ): string[] =>
    Object.entries(groups).map(([groupName, values]) => {
      const realGroup = /^Taco \d+$/.test(groupName) ? "Relleno" : groupName;
      return (
        values.find((value) => !isOptionUnavailable(entry, realGroup, value)) ??
        values[0] ??
        ""
      );
    });
  if (isCustomKind(entry, v)) {
    draft.custom = {
      salsa: [],
      toppings: [],
      extras: [],
      ...(entry.kind === "quesabirrias" ? { cheese: CHEESE_OPTIONS[0] } : {}),
    };
    if (entry.kind === "antojito" || entry.kind === "specialty") {
      draft.options = firstAvailable(entry.choices);
    }
  } else if (entry.choiceDefs) {
    // Platillo EXTENDIDO: los grupos obligatorios de UNA elección
    // arrancan con su primera opción disponible marcada (como
    // siempre); los OPCIONALES y los de VARIAS arrancan VACÍOS —
    // el cliente marca solo lo que quiere, y el servidor acepta el
    // grupo vacío solo cuando es opcional. Si el dueño configuró
    // SELECCIONES PREDETERMINADAS en un grupo (motor de
    // modificadores, Etapa 1), ese grupo arranca con ellas — las
    // que estén apagadas en esta sucursal se saltan — y una lista
    // predeterminada VACÍA significa «ninguna marcada», sin caer
    // al arranque de siempre.
    const picks: Record<string, string[]> = {};
    for (const def of entry.choiceDefs) {
      if (def.defaults !== undefined) {
        const available = def.defaults.filter(
          (name) =>
            def.options.some((option) => option.name === name) &&
            !isOptionUnavailable(entry, def.group, name),
        );
        picks[def.group] = def.multi ? available : available.slice(0, 1);
      } else if (def.required && !def.multi) {
        const first = def.options.find(
          (option) => !isOptionUnavailable(entry, def.group, option.name),
        );
        picks[def.group] = first ? [first.name] : [];
      } else {
        picks[def.group] = [];
      }
    }
    draft.picks = picks;
    draft.options = flattenPicks(entry.choiceDefs, picks);
  } else {
    draft.options = firstAvailable(choiceGroups(entry, v));
  }
  return draft;
}

function draftStatus(
  draft: LineInput,
  menu: MenuEntry[],
  L: LangApi,
): { valid: boolean; cents: number; hint: string } {
  const { t } = L;
  const entry = menu[draft.product];
  if (!entry) return { valid: false, cents: 0, hint: t("Selección inválida") };
  const base = entry.variants[draft.variant] ?? 0;
  const preview = base + (draft.custom ? 199 * draft.custom.extras.length : 0);
  try {
    const line = priceLine(draft, menu);
    return { valid: true, cents: line.cents, hint: t("Agregar al pedido") };
  } catch {
    const size = entry.kind === "tacos" ? tacoCount(draft.variant) : 0;
    let hint = t("Completa tu selección");
    // Platillo EXTENDIDO: el aviso nombra el grupo que falta, con
    // su mínimo o su máximo, para que el cliente sepa qué tocar.
    if (entry.choiceDefs && draft.picks && !isCustomKind(entry, draft.variant)) {
      for (const def of entry.choiceDefs) {
        const chosen = draft.picks[def.group] ?? [];
        const min = choiceGroupMin(def);
        if (chosen.length < min) {
          hint =
            min === 1
              ? def.multi
                ? t("Elige al menos una opción en «{group}»", { group: def.group })
                : t("Elige una opción en «{group}»", { group: def.group })
              : t("Elige al menos {n} opciones en «{group}»", {
                  n: min,
                  group: def.group,
                });
          break;
        }
        const max = choiceGroupMax(def);
        if (chosen.length > max) {
          hint = t("En «{group}» puedes elegir hasta {n}", {
            group: def.group,
            n: max,
          });
          break;
        }
      }
    }
    if (size && draft.options.length < size) {
      hint = t("Elige {n} taco(s) más", { n: size - draft.options.length });
    } else if (draft.custom && !draft.custom.salsa.length) {
      hint = entry.kind === "pozole" ? t("Elige tu salsa") : t("Elige una o dos salsas");
    } else if (draft.custom && modifiersFor(entry).drink && !draft.custom.drink) {
      hint = t("Elige tu refresco");
    }
    return { valid: false, cents: preview, hint };
  }
}

// Fila de opción estilo app de delivery: etiqueta a la izquierda y un
// círculo (una sola elección) o cuadro (varias) a la derecha.
function OptionRow({
  label,
  sub,
  checked,
  multi,
  onToggle,
  disabled = false,
}: {
  label: string;
  sub?: string;
  checked: boolean;
  multi?: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const { t } = useLang();
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={onToggle}
      className={
        "flex w-full items-center justify-between gap-3 py-3 text-left " +
        (disabled ? "cursor-not-allowed opacity-50" : "")
      }
    >
      <span>
        <span className="block text-base">{label}</span>
        {disabled ? (
          <span className="block text-sm font-semibold text-[#a31621]">
            {t("No disponible en esta sucursal")}
          </span>
        ) : sub ? (
          <span className="block text-sm text-[var(--dim)]">{sub}</span>
        ) : null}
      </span>
      <span
        aria-hidden="true"
        className={
          "flex h-6 w-6 shrink-0 items-center justify-center border-2 " +
          (multi ? "rounded-md " : "rounded-full ") +
          (checked ? "border-black bg-black" : "border-[#c9c9c9] bg-white")
        }
      >
        {checked ? (
          multi ? (
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 12.5l5 5L20 6.5" />
            </svg>
          ) : (
            <span className="h-2.5 w-2.5 rounded-full bg-white" />
          )
        ) : null}
      </span>
    </button>
  );
}

function Group({
  title,
  hint,
  required,
  badge,
  children,
}: {
  title: string;
  hint?: string;
  required?: boolean;
  // Contador corto junto al título (p. ej. «2 de 3» en un grupo
  // con máximo de selecciones).
  badge?: string;
  children: ReactNode;
}) {
  const { t } = useLang();
  return (
    <section className="mt-7">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold">{title}</h3>
        {badge || required ? (
          <span className="flex shrink-0 items-center gap-1.5">
            {badge ? (
              <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-semibold text-[var(--dim)]">
                {badge}
              </span>
            ) : null}
            {required ? (
              <span className="rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-semibold text-[var(--dim)]">
                {t("Obligatorio")}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
      {hint ? <p className="mt-0.5 text-sm text-[var(--dim)]">{hint}</p> : null}
      <div className="mt-1 divide-y divide-[var(--border)]" role="group" aria-label={title}>
        {children}
      </div>
    </section>
  );
}

function BuilderDialog({
  draft,
  setDraft,
  menu,
  items,
  branch,
  fulfillment,
  promo,
  promoApplied,
  onApplyPromo,
  onClose,
  onAdd,
  onAddFlight,
  enteredViaPhoto = false,
  isFavorite,
  onToggleFavorite,
  onShare,
  scheduledMenus,
}: {
  draft: LineInput;
  setDraft: (draft: LineInput) => void;
  menu: MenuEntry[];
  items: MenuItemData[];
  // Menús programados encendidos (Etapa 5): la ficha etiqueta el
  // platillo con el nombre del menú especial en ventana, igual
  // que las tarjetas de Inicio.
  scheduledMenus?: ScheduledMenuDef[];
  // Sucursal y modalidad elegidas: la ficha tacha el precio
  // normal cuando la promoción del artículo (Etapa 3) está
  // vigente en este contexto.
  branch?: string;
  fulfillment?: string;
  // Promoción de porcentaje vigente que cubre este platillo (la de
  // mayor descuento): el constructor muestra el precio ya rebajado
  // y deja aplicar el cupón sin salir al carrito.
  promo: PublicPromotionData | null;
  promoApplied: boolean;
  onApplyPromo: (promo: PublicPromotionData) => void;
  onClose: () => void;
  onAdd: () => void;
  // El vuelo del platillo a la bolsa: la ficha avisa DESPUÉS de
  // agregar, con la foto y el rectángulo del botón tocado (la
  // ficha se cierra al agregar, así que la posición se captura
  // antes). El padre anima el clon; el agregado nunca espera.
  onAddFlight?: (photo: string, fromRect: DOMRect) => void;
  // La apertura vino de una foto (tarjeta o héroe): la foto ya se
  // está expandiendo sobre la ficha, así que la hoja no hace su
  // entrada sheet-in; su cabecera queda quieta bajo el clon.
  enteredViaPhoto?: boolean;
  // «Me encanta» (guardar en Mis favoritos de este dispositivo) y
  // compartir la recomendación del platillo con los amigos.
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onShare: () => void;
}) {
  const L = useLang();
  const { t, tx } = L;
  const entry = menu[draft.product];
  if (!entry) return null;
  const itemData = items[draft.product];
  const status = draftStatus(draft, menu, L);
  const modifiers = modifiersFor(entry);
  const custom = draft.custom;
  const size = entry.kind === "tacos" ? tacoCount(draft.variant) : 0;
  // Grupos EXTENDIDOS de la ficha (opcional / varias / costo
  // extra): solo en los flujos libres — los guiados (tacos con
  // tamaño, antojitos, especialidades…) pintan sus grupos como
  // siempre, aunque el platillo se haya guardado en la forma v2.
  const extendedDefs =
    entry.choiceDefs &&
    entry.kind !== "antojito" &&
    entry.kind !== "specialty" &&
    !isCustomKind(entry, draft.variant)
      ? entry.choiceDefs
      : null;
  const variantKeys = Object.keys(entry.variants);
  const title =
    entry.kind === "pozole"
      ? "Pozole"
      : entry.kind === "tacos"
        ? tx(draft.variant)
        : // Nombre en el idioma del cliente (Etapa 3): la
          // traducción que el dueño guardó manda; sin ella, el
          // nombre principal con el diccionario de siempre.
          ((itemData ? storedItemName(itemData, L.lang) : null) ??
          tx(entry.name));
  // Precio normal (sin la promoción del artículo) de la
  // presentación elegida, para tacharlo en la cabecera cuando
  // esa promoción está vigente en esta sucursal/modalidad.
  const articleStrike = itemData
    ? articlePromoRegularCents(itemData, branch, fulfillment, draft.variant)
    : null;
  // Foto de la cabecera de la ficha: primero la foto de la opción
  // elegida que tenga foto propia (la salsa de las Enchiladas);
  // si ninguna la tiene, la de la presentación elegida (o la del
  // platillo). La cabecera la muestra COMPLETA, sin recorte,
  // centrada sobre fondo blanco.
  const sheetPhoto = itemData
    ? (choicePhoto(itemData, entry, draft, true) ??
      variantPhoto(itemData, draft.variant, true))
    : tacosImg;

  const setVariant = (variant: string) => {
    const next = freshDraft(draft.product, menu, variant);
    next.count = draft.count;
    setDraft(next);
  };
  const setCustom = (patch: Partial<NonNullable<LineInput["custom"]>>) => {
    if (!draft.custom) return;
    setDraft({ ...draft, custom: { ...draft.custom, ...patch } });
  };
  const toggleMulti = (
    field: "salsa" | "toppings" | "extras",
    value: string,
    checked: boolean,
  ) => {
    if (!draft.custom) return;
    const allowed = modifiers[field];
    const next = allowed.filter((x) =>
      x === value ? checked : (draft.custom?.[field] ?? []).includes(x),
    );
    setCustom({ [field]: next });
  };

  return (
    <div className={(enteredViaPhoto ? "" : "sheet-in ") + "fixed inset-0 z-40 bg-[var(--surface)]"} role="dialog" aria-modal="true" aria-label={title}>
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col">
        <div className="relative h-52 shrink-0 overflow-hidden bg-white sm:h-64">
          {/* La foto va COMPLETA y centrada («contain») sobre el
              fondo blanco del área: un vaso alto se ve entero, una
              foto ancha también, y los lados que sobren quedan en
              blanco limpio, sin que el dueño tenga que subir
              tamaños distintos. (El fondo desenfocado con la misma
              foto se probó y el dueño lo rechazó: se veía como una
              mancha a los lados.) */}
          <img
            src={sheetPhoto}
            alt={t("Foto de {name}", { name: tx(entry.name) })}
            draggable={false}
            data-sheet-photo="main"
            className="absolute inset-0 h-full w-full object-contain"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Cerrar")}
            className="absolute left-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-md"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
          <h2 className="mt-4 text-2xl font-bold">{title}</h2>
          {itemData && branch
            ? (() => {
                const menuTag = activeScheduledMenuNames(
                  itemData,
                  scheduledMenus ?? [],
                  branch as Branch,
                  new Date(),
                )[0];
                return menuTag ? (
                  <p className="mt-1">
                    <span className="inline-block rounded-full bg-[#fdf3e3] px-2.5 py-0.5 text-xs font-bold text-[#8a5a00]">
                      {tx(menuTag)}
                    </span>
                  </p>
                ) : null;
              })()
            : null}
          {promo ? (
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-lg font-extrabold">
                {money(
                  discountedCents(
                    entry.variants[draft.variant] ?? 0,
                    promo.percent,
                  ),
                )}
              </span>
              <span className="font-medium text-[var(--dim)] line-through">
                {money(entry.variants[draft.variant] ?? 0)}
              </span>
              <span className="rounded-full bg-[#a31621] px-2 py-0.5 text-xs font-extrabold text-white">
                -{promo.percent}%
              </span>
            </p>
          ) : articleStrike != null ? (
            // Promoción del ARTÍCULO vigente (Etapa 3): el precio
            // ya resuelto de la entrada es el promocional; se
            // tacha el normal del mismo contexto, como con las
            // promociones de porcentaje.
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-lg font-extrabold">
                {money(entry.variants[draft.variant] ?? 0)}
              </span>
              <span className="font-medium text-[var(--dim)] line-through">
                {money(articleStrike)}
              </span>
              <span className="rounded-full bg-[#a31621] px-2 py-0.5 text-xs font-extrabold text-white">
                {t("Promo")}
              </span>
            </p>
          ) : (
            <p className="mt-1 font-medium text-[var(--dim)]">
              {money(entry.variants[draft.variant] ?? 0)}
            </p>
          )}
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
            {(itemData ? storedItemDescription(itemData, L.lang) : null) ??
              tx(itemData?.description || describeDish(entry, draft.variant))}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={isFavorite}
              onClick={onToggleFavorite}
              className={
                "flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-bold ring-1 " +
                (isFavorite
                  ? "bg-[#fdecea] text-[#a31621] ring-[#a31621]/30"
                  : "bg-[var(--surface)] ring-[var(--border)]")
              }
            >
              <HeartGlyph filled={isFavorite} className="h-5 w-5" />
              {isFavorite ? t("Guardado en Mis favoritos") : t("Me encanta")}
            </button>
            <button
              type="button"
              onClick={onShare}
              className="flex min-h-10 items-center gap-2 rounded-full bg-[var(--surface)] px-4 text-sm font-bold ring-1 ring-[var(--border)]"
            >
              <ShareGlyph className="h-5 w-5" />
              {t("Compartir")}
            </button>
          </div>
          {promo ? (
            <div className="mt-3 rounded-xl bg-[#fdf3e3] px-4 py-3">
              <p className="text-sm font-bold text-[#5c3a00]">
                {t("Promoción en este platillo: {description}", {
                  description: promo.description,
                })}
              </p>
              <p className="mt-0.5 text-sm text-[#7a5a1e]">
                {promoApplied
                  ? t(
                      "El cupón «{code}» ya está aplicado: el descuento se verá en tu carrito.",
                      { code: promo.code },
                    )
                  : t(
                      "Aplica el cupón «{code}» y el descuento se verá en tu carrito.",
                      { code: promo.code },
                    )}
              </p>
              {!promoApplied ? (
                <button
                  type="button"
                  onClick={() => onApplyPromo(promo)}
                  className="mt-2 min-h-10 rounded-full bg-black px-4 text-sm font-semibold text-white"
                >
                  {t("Aplicar el cupón {code}", { code: promo.code })}
                </button>
              ) : null}
            </div>
          ) : null}

          {entry.kind === "pozole" ? (
            <>
              <Group title={t("Elige tu carne")} required>
                {menu.map((pozole, pozoleIndex) =>
                  (pozole.categories ?? [pozole.category]).includes("Pozole") ? (
                    <OptionRow
                      key={pozole.key}
                      label={tx(pozole.meat ?? pozole.name)}
                      checked={draft.product === pozoleIndex}
                      onToggle={() => {
                        const next = freshDraft(pozoleIndex, menu, draft.variant);
                        next.count = draft.count;
                        setDraft(next);
                      }}
                    />
                  ) : null,
                )}
              </Group>
              <Group title={t("Elige tu tamaño")} required>
                {variantKeys.map((variant) => (
                  <OptionRow
                    key={variant}
                    label={tx(variant)}
                    sub={money(entry.variants[variant] ?? 0)}
                    checked={draft.variant === variant}
                    onToggle={() => setVariant(variant)}
                  />
                ))}
              </Group>
            </>
          ) : variantKeys.length > 1 ? (
            <Group
              title={
                entry.kind === "specialty"
                  ? t("Elige tu carne")
                  : entry.kind === "flautas" || entry.kind === "quesabirrias"
                    ? t("Elige una carne")
                    : entry.kind === "antojito"
                      ? t("Elige tu presentación")
                      : entry.kind === "tacos"
                        ? t("Elige tu combo")
                        : t("Elige tu tamaño")
              }
              hint={
                entry.kind === "flautas" || entry.kind === "quesabirrias"
                  ? t("Elige una carne para las cinco piezas.")
                  : undefined
              }
              required
            >
              {variantKeys.map((variant) => (
                <OptionRow
                  key={variant}
                  label={tx(variant)}
                  sub={money(entry.variants[variant] ?? 0)}
                  checked={draft.variant === variant}
                  disabled={
                    isMeatVariantKind(entry.kind) &&
                    isOptionUnavailable(entry, VARIANT_OPTION_GROUP, variant)
                  }
                  onToggle={() => setVariant(variant)}
                />
              ))}
            </Group>
          ) : null}

          {size > 0 ? (
            <section className="mt-7">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-lg font-bold">{t("Elige tus carnes")}</h3>
                <span className="shrink-0 rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-semibold text-[var(--dim)]">
                  {t("Obligatorio")}
                </span>
              </div>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {t("Reparte los {size} tacos como quieras. Puedes repetir carne.", {
                  size,
                })}
              </p>
              <p className="mt-1 text-sm font-semibold text-[var(--accent)]" aria-live="polite">
                {t("{n} de {size} tacos elegidos", {
                  n: draft.options.length,
                  size,
                })}
              </p>
              <div className="mt-1 divide-y divide-[var(--border)]">
                {MEATS.map((meat) => {
                  const qty = draft.options.filter((x) => x === meat).length;
                  const meatOff = isOptionUnavailable(entry, "Relleno", meat);
                  return (
                    <div
                      key={meat}
                      className={
                        "flex items-center justify-between py-3 " +
                        (meatOff ? "opacity-50" : "")
                      }
                    >
                      <span>
                        {tx(meat)}
                        {meatOff ? (
                          <span className="block text-sm font-semibold text-[#a31621]">
                            {t("No disponible en esta sucursal")}
                          </span>
                        ) : null}
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          aria-label={t("Quitar un taco de {meat}", {
                            meat: tx(meat),
                          })}
                          disabled={!qty || meatOff}
                          onClick={() => {
                            const options = [...draft.options];
                            options.splice(options.indexOf(meat), 1);
                            setDraft({ ...draft, options });
                          }}
                          className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-lg font-bold disabled:opacity-40"
                        >
                          −
                        </button>
                        <b className="w-5 text-center">{qty}</b>
                        <button
                          type="button"
                          aria-label={t("Agregar un taco de {meat}", {
                            meat: tx(meat),
                          })}
                          disabled={draft.options.length >= size || meatOff}
                          onClick={() =>
                            setDraft({ ...draft, options: [...draft.options, meat].sort() })
                          }
                          className="flex h-9 w-9 items-center justify-center rounded-full bg-black text-lg font-bold text-white disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : extendedDefs ? (
            extendedDefs.map((def) => {
              const chosen = draft.picks?.[def.group] ?? [];
              const setPicks = (next: string[]) => {
                const picks = { ...(draft.picks ?? {}), [def.group]: next };
                setDraft({
                  ...draft,
                  picks,
                  options: flattenPicks(extendedDefs, picks),
                });
              };
              // Motor de modificadores (Etapa 1): mínimo/máximo,
              // repetición con cantidad e incluidas gratis, con el
              // mismo cálculo que el servidor hace al cobrar.
              const min = choiceGroupMin(def);
              const max = choiceGroupMax(def);
              const freeCounts = groupFreeUnitCounts(def, chosen);
              const qtyOf = (name: string) =>
                chosen.filter((value) => value === name).length;
              // El texto bajo el precio de una opción: su recargo,
              // o «Incluida» cuando las unidades elegidas de esa
              // opción van dentro de las incluidas gratis del
              // grupo (y cuántas, cuando solo una parte va gratis).
              const subFor = (option: (typeof def.options)[number]) => {
                if (option.cents <= 0) return undefined;
                const qty = qtyOf(option.name);
                if (qty === 0) return "+" + money(option.cents);
                const free = freeCounts[option.name] ?? 0;
                if (free >= qty) return t("Incluida");
                if (free > 0) {
                  return t("Incluidas gratis: {free} de {qty}", {
                    free,
                    qty,
                  });
                }
                return "+" + money(option.cents);
              };
              const hintParts: string[] = [];
              if (def.multi) {
                hintParts.push(t("Puedes elegir varias."));
                if (min >= 2 && Number.isFinite(max)) {
                  hintParts.push(
                    t("Elige entre {min} y {max}.", { min, max }),
                  );
                } else if (min >= 2) {
                  hintParts.push(t("Elige al menos {min}.", { min }));
                }
                const freeIncluded = def.freeIncluded ?? 0;
                if (freeIncluded > 0) {
                  hintParts.push(
                    freeIncluded === 1
                      ? t("1 incluida gratis.")
                      : t("{n} incluidas gratis.", { n: freeIncluded }),
                  );
                }
              } else if (!def.required) {
                hintParts.push(t("Opcional: puedes no elegir ninguna."));
              }
              return (
                <Group
                  key={def.group}
                  title={tx(def.group)}
                  required={def.required}
                  badge={
                    def.multi && Number.isFinite(max)
                      ? t("{n} de {max}", { n: chosen.length, max })
                      : undefined
                  }
                  hint={hintParts.length > 0 ? hintParts.join(" ") : undefined}
                >
                  {def.options.map((option) => {
                    const isChosen = chosen.includes(option.name);
                    const off = isOptionUnavailable(
                      entry,
                      def.group,
                      option.name,
                    );
                    if (def.multi && def.repeat) {
                      // Grupo que permite REPETIR: cada opción trae
                      // su contador +/− (como las carnes de los
                      // tacos), con el tope por opción y el máximo
                      // del grupo ya aplicados a los botones.
                      const qty = qtyOf(option.name);
                      const perOptionCap = choiceOptionMaxQty(def);
                      return (
                        <div
                          key={option.name}
                          className={
                            "flex items-center justify-between gap-3 py-3 " +
                            (off ? "opacity-50" : "")
                          }
                        >
                          <span>
                            <span className="block text-base">
                              {tx(option.name)}
                            </span>
                            {off ? (
                              <span className="block text-sm font-semibold text-[#a31621]">
                                {t("No disponible en esta sucursal")}
                              </span>
                            ) : subFor(option) ? (
                              <span className="block text-sm text-[var(--dim)]">
                                {subFor(option)}
                              </span>
                            ) : null}
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              aria-label={t("Quitar uno de {name}", {
                                name: tx(option.name),
                              })}
                              disabled={!qty || off}
                              onClick={() => {
                                const next = [...chosen];
                                next.splice(next.lastIndexOf(option.name), 1);
                                setPicks(next);
                              }}
                              className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-lg font-bold disabled:opacity-40"
                            >
                              −
                            </button>
                            <b className="w-5 text-center">{qty}</b>
                            <button
                              type="button"
                              aria-label={t("Agregar uno de {name}", {
                                name: tx(option.name),
                              })}
                              disabled={
                                qty >= perOptionCap ||
                                chosen.length >= max ||
                                off
                              }
                              onClick={() =>
                                setPicks([...chosen, option.name])
                              }
                              className="flex h-9 w-9 items-center justify-center rounded-full bg-black text-lg font-bold text-white disabled:opacity-40"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <OptionRow
                        key={option.name}
                        label={tx(option.name)}
                        sub={subFor(option)}
                        multi={def.multi}
                        checked={isChosen}
                        disabled={off}
                        onToggle={() => {
                          if (def.multi) {
                            if (isChosen) {
                              setPicks(
                                chosen.filter((value) => value !== option.name),
                              );
                            } else if (chosen.length < max) {
                              setPicks([...chosen, option.name]);
                            }
                            // En el máximo del grupo, tocar otra
                            // opción no hace nada: el contador del
                            // título («2 de 3») lo explica y el
                            // servidor lo valida igual.
                          } else if (isChosen) {
                            // En un grupo opcional, tocar la opción ya
                            // marcada la DESMARCA: el grupo queda vacío.
                            if (!def.required) setPicks([]);
                          } else {
                            setPicks([option.name]);
                          }
                        }}
                      />
                    );
                  })}
                </Group>
              );
            })
          ) : (
            Object.entries(
              entry.kind === "antojito" || entry.kind === "specialty"
                ? entry.choices
                : isCustomKind(entry, draft.variant)
                  ? {}
                  : choiceGroups(entry, draft.variant),
            ).map(([groupName, values]) => {
              const groupIndex = Object.keys(
                entry.kind === "antojito" || entry.kind === "specialty"
                  ? entry.choices
                  : choiceGroups(entry, draft.variant),
              ).indexOf(groupName);
              const realGroup = /^Taco \d+$/.test(groupName)
                ? "Relleno"
                : groupName;
              return (
                <Group key={groupName} title={tx(groupName)} required>
                  {values.map((value) => (
                    <OptionRow
                      key={value}
                      label={tx(value)}
                      checked={draft.options[groupIndex] === value}
                      disabled={isOptionUnavailable(entry, realGroup, value)}
                      onToggle={() => {
                        const options = [...draft.options];
                        options[groupIndex] = value;
                        setDraft({ ...draft, options });
                      }}
                    />
                  ))}
                </Group>
              );
            })
          )}

          {entry.kind === "quesabirrias" && custom ? (
            <Group title={t("¿Cómo quieres tus 5 quesabirrias?")} required>
              {CHEESE_OPTIONS.map((value) => (
                <OptionRow
                  key={value}
                  label={tx(value)}
                  checked={custom.cheese === value}
                  onToggle={() => setCustom({ cheese: value })}
                />
              ))}
            </Group>
          ) : null}

          {custom ? (
            <>
              <Group
                title={entry.kind === "pozole" ? t("Elige tu salsa") : t("Elige tus salsas")}
                hint={entry.kind === "pozole" ? t("Una salsa incluida.") : t("Incluidas. Elige una o las dos.")}
                required
              >
                {modifiers.salsa.map((value) =>
                  entry.kind === "pozole" ? (
                    <OptionRow
                      key={value}
                      label={tx(value)}
                      checked={custom.salsa.includes(value)}
                      onToggle={() => setCustom({ salsa: [value] })}
                    />
                  ) : (
                    <OptionRow
                      key={value}
                      label={tx(value)}
                      multi
                      checked={custom.salsa.includes(value)}
                      onToggle={() => toggleMulti("salsa", value, !custom.salsa.includes(value))}
                    />
                  ),
                )}
              </Group>
              <Group title={t("Elige tus guarniciones")} hint={t("Incluidas. Marca todas las que quieras.")}>
                {modifiers.toppings.map((value) => (
                  <OptionRow
                    key={value}
                    label={tx(value)}
                    multi
                    checked={custom.toppings.includes(value)}
                    onToggle={() => toggleMulti("toppings", value, !custom.toppings.includes(value))}
                  />
                ))}
              </Group>
              {modifiers.drink ? (
                <Group title={t("Elige tu refresco")} hint={t("Una lata incluida.")} required>
                  {modifiers.drink.map((value) => (
                    <OptionRow
                      key={value}
                      label={tx(value)}
                      checked={custom.drink === value}
                      onToggle={() => setCustom({ drink: value })}
                    />
                  ))}
                </Group>
              ) : null}
              <Group title={t("Agrega extras")} hint={t("Porciones adicionales.")}>
                {modifiers.extras.map((value) => (
                  <OptionRow
                    key={value}
                    label={tx(value)}
                    sub={"+" + money(199)}
                    multi
                    checked={custom.extras.includes(value)}
                    onToggle={() => toggleMulti("extras", value, !custom.extras.includes(value))}
                  />
                ))}
              </Group>
            </>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-3 border-t border-[var(--border)] bg-[var(--surface)] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <div className="flex items-center gap-1 rounded-full bg-[var(--space-surface-alt)] p-1">
            <button
              type="button"
              aria-label={t("Quitar una unidad")}
              disabled={draft.count <= 1}
              onClick={() => setDraft({ ...draft, count: draft.count - 1 })}
              className="flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold disabled:opacity-40"
            >
              −
            </button>
            <b className="w-6 text-center">{draft.count}</b>
            <button
              type="button"
              aria-label={t("Agregar una unidad")}
              disabled={draft.count >= (itemData?.orderLimit ?? 99)}
              onClick={() => setDraft({ ...draft, count: draft.count + 1 })}
              className="flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold disabled:opacity-40"
            >
              +
            </button>
          </div>
          <button
            type="button"
            disabled={!status.valid}
            onClick={(event) => {
              // Primero se agrega (la ficha se cierra al momento)
              // y luego sale el vuelo desde donde estaba el botón:
              // su posición se captura antes de que se desmonte.
              const rect = event.currentTarget.getBoundingClientRect();
              const photo = sheetPhoto;
              onAdd();
              onAddFlight?.(photo, rect);
            }}
            className="flex min-h-14 flex-1 items-center justify-between gap-2 rounded-lg bg-[var(--accent)] px-3 text-sm font-semibold text-white disabled:opacity-40"
          >
            <span className="whitespace-nowrap">{status.hint}</span>
            <span>{money(status.cents * draft.count)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

type PayMethod = "recoger" | "tarjeta";
type Fulfillment = "recoger" | "entrega" | "sala";
type Handoff = "puerta" | "persona";
// Modo de la entrega a domicilio: "basico" (repartidores propios) o
// "expres" (socio externo; en la interfaz nunca se le nombra).
type DeliveryMode = "basico" | "expres";
// Los datos de un pedido que se paga con tarjeta nueva: los
// comparten el pago con la página de Stripe, el incrustado y la
// salida de respaldo de este último.
type CardPaymentArgs = {
  key: string;
  branch: Branch;
  name: string;
  phone: string;
  items: LineInput[];
  pickupTime: string;
  tipPercent: number;
  fulfillment: Fulfillment;
  deliveryMode?: DeliveryMode;
  deliveryAddress?: string;
  deliveryPostalCode?: string;
  deliveryUnit?: string;
  deliveryHandoff: Handoff;
  deliveryAccessCode?: string;
  deliveryNotes?: string;
  couponCode?: string;
  lang: Lang;
  profileKey?: string;
  accountToken?: string;
};
type DeliveryQuote = {
  km: number;
  // Envío básico: la tarifa a $1.49/km, sin impuestos.
  fee: number;
  // Envío exprés si el socio puede con la dirección: su tarifa sin
  // impuestos, lo que el cliente paga con impuestos incluidos y el
  // tiempo estimado. Null si no se ofrece.
  express: {
    fee: number;
    feeWithTaxes: number;
    etaMinutes: number | null;
  } | null;
};
type StripeStatus = ApiResponse<typeof api, "getStripeStatus">;
type AddressSuggestion = ApiResponse<
  typeof api,
  "suggestAddresses"
>["suggestions"][number];

// ---------- Recibo detallado ----------
//
// El desglose completo del cobro, el mismo en el carrito, en el
// recibo del cliente (pestaña Pedidos), en la tarjeta de cocina y en
// la comanda impresa: subtotal, envío, la base sobre la que se
// calculan los impuestos (subtotal + envío), TPS y TVQ por separado
// con su tasa, el total de impuestos junto, la propina con su
// porcentaje y el total. La propina no paga impuestos: se suma al
// final, después de TPS y TVQ.
// ---- Crédito Mariachi al pagar: moneda, conteo y vuelo ----
// La monedita dorada del bloque «Usar mi crédito»: un disco con
// degradado dorado y el «$» al centro, en CSS puro (sin emoji ni
// imágenes). Es el único toque dorado de la app a propósito: el
// crédito se lee como dinero de verdad junto al rojo de marca.
export function CreditCoin({ size = 40 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      data-credit-coin=""
      className="flex shrink-0 select-none items-center justify-center rounded-full font-extrabold"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.52),
        color: "#7c5203",
        background:
          "radial-gradient(circle at 32% 30%, #ffe9a8, #f6c453 45%, #d99a16 78%, #b97e0c)",
        boxShadow:
          "inset 0 0 0 2px rgba(255,255,255,0.55), inset 0 -3px 6px rgba(146,94,0,0.45), 0 2px 6px rgba(146,94,0,0.35)",
        textShadow: "0 1px 0 rgba(255,255,255,0.5)",
      }}
    >
      $
    </span>
  );
}

// Un monto que CUENTA de su valor anterior al nuevo cuando cambia
// (Pieza 3 de motion design: todos los renglones del resumen del
// checkout y el total del botón «Ordenar ahora»): el cliente VE
// cómo se mueve su cuenta en vez de que el número salte. Con
// movimiento reducido el cambio es instantáneo. Nunca bloquea:
// es rAF puro y dura ~550 ms con ease-out cúbico; lo pintado a
// mitad de camino es solo visual — el estado real cobra exacto
// y el valor final pintado es el exacto.
export function AnimatedMoney({
  value,
  duration = 550,
}: {
  value: number;
  duration?: number;
}) {
  const [display, setDisplay] = useState(value);
  const displayRef = useRef(value);
  const rafRef = useRef(0);
  useEffect(() => {
    const from = displayRef.current;
    if (from === value) return;
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      displayRef.current = value;
      setDisplay(value);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(from + (value - from) * eased);
      displayRef.current = current;
      setDisplay(current);
      if (progress < 1) rafRef.current = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value, duration]);
  return <>{money(display)}</>;
}

// El vuelo de la monedita: al aplicarse crédito, una moneda sale
// de la tarjeta del crédito y vuela en arco hasta el renglón del
// Total del resumen, encogiéndose al aterrizar. Es puro adorno
// (el descuento ya ocurrió); sigue el mismo patrón que el vuelo
// del platillo a la bolsa (WAAPI, posición fija, una sola vez).
export type CreditCoinFlightState = {
  id: number;
  from: { x: number; y: number };
};

export function CreditCoinFlight({
  flight,
  onDone,
}: {
  flight: CreditCoinFlightState;
  onDone: (id: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const target = document.getElementById("cart-credit-total");
    if (!el || !target) {
      onDone(flight.id);
      return;
    }
    const targetRect = target.getBoundingClientRect();
    const dx = targetRect.x + targetRect.width / 2 - flight.from.x;
    const dy = targetRect.y + targetRect.height / 2 - flight.from.y;
    const dist = Math.hypot(dx, dy);
    const arc = Math.min(90, 30 + dist * 0.15);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onDone(flight.id);
    };
    const anim = el.animate(
      [
        { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
        {
          transform:
            "translate(" +
            dx * 0.5 +
            "px, " +
            (dy * 0.5 - arc) +
            "px) scale(0.72)",
          opacity: 1,
          offset: 0.55,
        },
        {
          transform: "translate(" + dx + "px, " + dy + "px) scale(0.15)",
          opacity: 0.25,
        },
      ],
      { duration: 680, easing: "cubic-bezier(.25,.7,.35,1)", fill: "forwards" },
    );
    anim.onfinish = finish;
    const fallback = window.setTimeout(finish, 1000);
    return () => {
      window.clearTimeout(fallback);
      anim.onfinish = null;
      anim.cancel();
    };
    // Solo al montar: el vuelo es de una sola vez por moneda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-credit-coin-flight=""
      className="credit-coin-flight"
      style={{ left: flight.from.x - 15, top: flight.from.y - 15 }}
    >
      <CreditCoin size={30} />
    </div>
  );
}

export function ReceiptBreakdown({
  subtotal,
  marketSubtotal = 0,
  discount = 0,
  couponCode = null,
  discountSource = null,
  deliveryFee = 0,
  expressPassThrough = false,
  deliveryKm = null,
  showDelivery = false,
  deliveryFeeNode = null,
  tps,
  tvq,
  tip = 0,
  tipPercent = null,
  total,
  totalValue = null,
  itemRemovals = 0,
  creditUsed = 0,
  creditEarned = 0,
  print = false,
  animate = false,
}: {
  subtotal: number;
  // La parte de Mariachi Market del pedido (fusión del carrito):
  // cuando es > 0, el desglose separa «Subtotal restaurante» y
  // «Mariachi Market» y los impuestos de los renglones TPS/TVQ
  // son los TOTALES (restaurante + Market, cada uno con su
  // motor). En 0 (o ausente) el desglose es el de siempre, renglón
  // por renglón. `subtotal` sigue siendo SOLO el del restaurante.
  marketSubtotal?: number;
  discount?: number;
  couponCode?: string | null;
  // "welcome" cuando el descuento es el 30% de bienvenida del
  // primer pedido: su renglón se nombra como tal, no como cupón.
  discountSource?: string | null;
  deliveryFee?: number;
  // Pedido exprés con traspaso (desde 2026-12-10): la tarifa del
  // socio NO entra en la base de impuestos (su impuesto no es del
  // negocio) y el renglón de envío muestra el precio Exprés
  // completo: tarifa + el impuesto del socio que el cliente
  // reembolsa. En básico (y en exprés anteriores al cambio) es
  // false y el desglose es el de siempre.
  expressPassThrough?: boolean;
  deliveryKm?: number | null;
  showDelivery?: boolean;
  deliveryFeeNode?: ReactNode;
  tps: number;
  tvq: number;
  tip?: number;
  tipPercent?: number | null;
  total: number;
  // Valor del renglón «Total» ya renderizado por el padre (en el
  // checkout: el monto que cuenta al aplicar crédito, con el ancla
  // a la que vuela la monedita). Sin él se pinta money(total) como
  // siempre; la vista de impresión lo ignora.
  totalValue?: ReactNode;
  // Lo retirado del cobro por artículos no disponibles en un
  // pedido sin pago en línea (línea + su parte de impuestos, ya
  // calculado por el servidor): se muestra como renglón negativo
  // y el total final es lo que el cliente sí paga.
  itemRemovals?: number;
  // Crédito Mariachi del pedido: lo que el cliente pagó con su
  // crédito (renglón negativo; el total ya lo trae restado y la
  // base de impuestos ya lo trae fuera de los productos) y lo que
  // ganó al completarse (renglón informativo al final, no suma).
  creditUsed?: number;
  creditEarned?: number;
  print?: boolean;
  // Pieza 3 de motion design: SOLO el checkout lo activa. Cada
  // renglón numérico cuenta de su valor anterior al nuevo con
  // AnimatedMoney (dígitos tabulares para que el ancho no vibre).
  // Las demás vistas (detalle de pedido, personal, impresión)
  // pintan el texto exacto de siempre, sin animación.
  animate?: boolean;
}) {
  const { t } = useLang();
  const creditOnProducts = Math.min(
    Math.max(creditUsed, 0),
    Math.max(0, subtotal - discount),
  );
  const taxable =
    subtotal - discount - creditOnProducts + (expressPassThrough ? 0 : deliveryFee);
  const rows: {
    label: string;
    value: ReactNode;
    strong?: boolean;
    isTotal?: boolean;
    // Monto numérico del renglón (centavos) y su prefijo («−» en
    // los negativos): solo se usan cuando `animate` está activo.
    cents?: number;
    prefix?: string;
  }[] = [
    {
      label:
        marketSubtotal > 0 ? t("Subtotal restaurante") : t("Subtotal"),
      value: money(subtotal),
      cents: subtotal,
    },
  ];
  if (marketSubtotal > 0) {
    rows.push({
      label: "Mariachi Market",
      value: money(marketSubtotal),
      cents: marketSubtotal,
    });
  }
  if (discount > 0) {
    rows.push({
      label:
        discountSource === "welcome"
          ? t("Descuento de bienvenida · Primer pedido −30%")
          : t("Descuento") +
            (couponCode ? t(" (cupón {code})", { code: couponCode }) : ""),
      value: "−" + money(discount),
      cents: discount,
      prefix: "−",
    });
  }
  if (creditUsed > 0) {
    rows.push({
      label: t("Crédito Mariachi"),
      value: "−" + money(creditUsed),
      cents: creditUsed,
      prefix: "−",
    });
  }
  if (showDelivery) {
    const deliveryCents = expressPassThrough
      ? deliveryFee + deliveryTaxPassThroughCents(deliveryFee)
      : deliveryFee;
    rows.push({
      label:
        t("Envío a domicilio") +
        (deliveryKm != null ? " (" + deliveryKm.toFixed(1) + " km)" : ""),
      value: deliveryFeeNode ?? money(deliveryCents),
      // Con nodo («Calculando…» / «Por calcular») no hay número que
      // contar: el renglón queda como texto, igual que hoy.
      cents: deliveryFeeNode == null ? deliveryCents : undefined,
    });
  }
  if ((deliveryFee > 0 || discount > 0 || creditUsed > 0) && marketSubtotal === 0) {
    rows.push({
      label: t("Base de impuestos (subtotal{d}{c}{e})", {
        d: discount > 0 ? t(" − descuento") : "",
        c: creditUsed > 0 ? t(" − crédito") : "",
        e: deliveryFee > 0 && !expressPassThrough ? t(" + envío") : "",
      }),
      value: money(taxable),
      cents: taxable,
    });
  }
  rows.push({ label: t("TPS (5%)"), value: money(tps), cents: tps });
  rows.push({ label: t("TVQ (9.975%)"), value: money(tvq), cents: tvq });
  rows.push({
    label: t("Total de impuestos (TPS + TVQ)"),
    value: money(tps + tvq),
    cents: tps + tvq,
    strong: true,
  });
  if (tip > 0) {
    rows.push({
      label:
        t("Propina") +
        (tipPercent != null
          ? t(" ({percent}% del subtotal)", { percent: tipPercent })
          : ""),
      value: money(tip),
      cents: tip,
    });
  }
  if (itemRemovals > 0) {
    rows.push({
      label: t("Artículo no disponible (no se cobra)"),
      value: "−" + money(itemRemovals),
      cents: itemRemovals,
      prefix: "−",
    });
  }
  rows.push({
    label: t("Total"),
    value: money(total - itemRemovals),
    cents: total - itemRemovals,
    isTotal: true,
  });
  const taxNote =
    marketSubtotal > 0
      ? t(
          "Impuestos: el restaurante sobre su base de siempre; en Mariachi Market cada producto paga según su clase fiscal (los de tasa cero no llevan impuesto). La propina no lleva impuestos.",
        )
      : t(
          "Impuestos calculados sobre {money} (subtotal{d}{c}{e}). La propina no lleva impuestos.",
          {
            money: money(taxable),
            d: discount > 0 ? t(" − descuento") : "",
            c: creditUsed > 0 ? t(" − crédito") : "",
            e: deliveryFee > 0 && !expressPassThrough ? t(" + envío") : "",
          },
        );
  // Crédito ganado con este pedido: renglón informativo tras el
  // total (no suma al total: es saldo que entra a su cuenta).
  const earnedRow =
    creditEarned > 0 ? (
      <p className="mt-1 flex justify-between gap-3 font-semibold text-[#0a6b38]">
        <span>{t("Crédito Mariachi ganado con este pedido")}</span>
        <span>{"+" + money(creditEarned)}</span>
      </p>
    ) : null;

  if (print) {
    return (
      <div className="text-base">
        {rows.map((row) => (
          <p
            key={row.label}
            className={
              "flex justify-between gap-3 " +
              (row.isTotal ? "text-lg font-bold" : row.strong ? "font-bold" : "")
            }
          >
            <span>{row.label}</span>
            <span>{row.value}</span>
          </p>
        ))}
        {earnedRow}
        <p className="mt-1 text-sm">{taxNote}</p>
      </div>
    );
  }
  return (
    <div>
      <dl className="space-y-1.5 text-sm">
        {rows.map((row) => (
          <div
            key={row.label}
            className={
              "flex justify-between gap-3 " +
              (row.isTotal
                ? "pt-1 text-base font-bold"
                : row.strong
                  ? "font-semibold"
                  : "")
            }
          >
            <dt className={row.isTotal || row.strong ? "" : "text-[var(--dim)]"}>
              {row.label}
            </dt>
            <dd
              className={
                "shrink-0 text-right" + (animate ? " tabular-nums" : "")
              }
            >
              {row.isTotal && totalValue != null
                ? totalValue
                : animate && row.cents != null
                  ? (
                      <>
                        {row.prefix ?? ""}
                        <AnimatedMoney value={row.cents} />
                      </>
                    )
                  : row.value}
            </dd>
          </div>
        ))}
      </dl>
      {earnedRow}
      <p className="mt-2 text-xs text-[var(--dim)]">{taxNote}</p>
    </div>
  );
}

// ---------- Opiniones del cliente (calificar y reportar) ----------

// Fila de estrellas de solo lectura: doradas hasta la calificación y
// grises después. La usa el resumen de la opinión del cliente y la
// sección «Opiniones» del Portal.
// Las líneas de Mariachi Market de un pedido ya hecho, en su
// propia sección (fusión del carrito): el seguimiento y el
// historial las separan de los platillos como lo hacen la
// comanda y el Portal. Sin líneas del Market no pinta nada.
export function MarketOrderLines({ lines }: { lines: Order["lines"] }) {
  const { t } = useLang();
  const market = lines.filter((line) => line.kind === "market");
  if (market.length === 0) return null;
  return (
    <div className="mt-4">
      <h5 className="text-sm font-bold">Mariachi Market</h5>
      <div className="mt-2 space-y-3">
        {market.map((line, i) => (
          <div key={i} className="flex gap-3 text-sm">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--space-surface-alt)] font-bold">
              {line.count}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-3">
                <b>{line.label}</b>
                <span className="shrink-0">
                  {money(line.totalCents ?? line.cents * line.count)}
                </span>
              </p>
              {line.taxClass === "tasa_cero" ? (
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  {t("Sin impuesto (tasa cero)")}
                </p>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FeedbackStars({
  value,
  className = "h-5 w-5",
}: {
  value: number;
  className?: string;
}) {
  const { t } = useLang();
  return (
    <span
      className="inline-flex items-center gap-0.5"
      role="img"
      aria-label={t("Calificación: {value} de 5 estrellas", { value })}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <svg
          key={star}
          aria-hidden="true"
          viewBox="0 0 24 24"
          className={
            className +
            (star <= value ? " text-[#b97e0c]" : " text-[#d8d8d8]")
          }
          fill="currentColor"
        >
          <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
        </svg>
      ))}
    </span>
  );
}

// Tarjeta de la vista de seguimiento que aparece cuando el cliente ya
// recibió su pedido (entrega entregada o recogida lista), estilo Uber
// Eats: califica con estrellas si todo llegó bien y, si algo salió
// mal, lo reporta marcando qué pasó y escribiendo un comentario. La
// opinión llega al Portal del restaurante («Opiniones»). Si ya opinó,
// ve el resumen de lo que envió y puede editarlo.
function OrderFeedbackCard({
  orderKey,
  isDelivery,
}: {
  orderKey: string;
  isDelivery: boolean;
}) {
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const feedbackQuery = useQuery({
    queryKey: ["order-feedback", orderKey],
    queryFn: () => api.getOrderFeedback({ key: orderKey }),
  });
  const existing: FeedbackData | null = feedbackQuery.data?.feedback ?? null;
  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [issues, setIssues] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");

  const openForm = () => {
    setRating(existing?.rating ?? 0);
    setIssues(existing?.issues ?? []);
    setComment(existing?.comment ?? "");
    setError("");
    setFormOpen(true);
  };

  const submit = useMutation({
    mutationFn: () =>
      api.submitOrderFeedback({
        key: orderKey,
        rating,
        issues,
        comment: comment.trim(),
      }),
    onSuccess: () => {
      setFormOpen(false);
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["order-feedback"] });
    },
    onError: (err) =>
      setError(
        err instanceof Error
          ? terr(err.message)
          : t("No se pudo enviar tu opinión. Inténtalo de nuevo."),
      ),
  });

  const send = () => {
    if (rating < 1) {
      setError(t("Elige una calificación de 1 a 5 estrellas."));
      return;
    }
    setError("");
    submit.mutate();
  };

  const toggleIssue = (code: string) =>
    setIssues((current) =>
      current.includes(code)
        ? current.filter((item) => item !== code)
        : [...current, code],
    );

  // En recogida no hay repartidor ni «llegó tarde»: esas dos opciones
  // solo se ofrecen en entregas a domicilio.
  const issueOptions = FEEDBACK_ISSUES_I18N[lang].filter(
    (issue) =>
      isDelivery || (issue.code !== "repartidor" && issue.code !== "llego-tarde"),
  );

  if (feedbackQuery.isPending) {
    return <CreamRows className="mt-6" count={2} />;
  }

  if (existing && !formOpen) {
    const allGood = existing.rating >= 4 && existing.issues.length === 0;
    return (
      <section
        aria-label={t("Tu opinión sobre este pedido")}
        className="mt-6 rounded-2xl border border-[var(--border)] p-4"
      >
        <h4 className="text-base font-bold">
          {allGood
            ? t("¡Gracias! Nos alegra que todo haya llegado bien")
            : t("Gracias por contarnos cómo llegó tu pedido")}
        </h4>
        <div className="mt-2 flex items-center gap-2">
          <FeedbackStars value={existing.rating} />
          <span className="text-sm font-semibold">
            {FEEDBACK_RATING_LABELS_I18N[lang][existing.rating] ?? ""}
          </span>
        </div>
        {existing.issues.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {existing.issues.map((code) => (
              <span
                key={code}
                className="rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-semibold text-[#a31621]"
              >
                {FEEDBACK_ISSUES_I18N[lang].find((issue) => issue.code === code)
                  ?.label ?? code}
              </span>
            ))}
          </div>
        ) : null}
        {existing.comment ? (
          <p className="mt-3 text-sm text-[var(--dim)]">
            «{existing.comment}»
          </p>
        ) : null}
        <p className="mt-3 text-sm text-[var(--dim)]">
          {allGood
            ? t("Tu opinión ya llegó al restaurante.")
            : t("Tu reporte ya llegó al restaurante: el equipo lo revisa en su Portal.")}
        </p>
        <button
          type="button"
          onClick={openForm}
          className="mt-3 min-h-11 rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
        >
          {t("Editar mi opinión")}
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label={t("Califica tu pedido y reporta cómo llegó")}
      className="mt-6 rounded-2xl border border-[var(--border)] p-4"
    >
      <h4 className="text-base font-bold">
        {isDelivery ? t("¿Cómo llegó tu pedido?") : t("¿Cómo estuvo tu pedido?")}
      </h4>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t(
          "Califícalo y, si algo salió mal, repórtalo aquí: tu opinión llega directo al restaurante.",
        )}
      </p>

      <div
        className="mt-3 flex items-center gap-1"
        role="group"
        aria-label={t("Tu calificación en estrellas")}
      >
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => setRating(star)}
            aria-pressed={rating === star}
            aria-label={t(
              star === 1
                ? "Dar {star} estrella: {label}"
                : "Dar {star} estrellas: {label}",
              { star, label: FEEDBACK_RATING_LABELS_I18N[lang][star] ?? "" },
            )}
            className="flex h-11 w-11 items-center justify-center"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className={
                "h-9 w-9 " +
                (star <= rating ? "text-[#b97e0c]" : "text-[#d8d8d8]")
              }
              fill="currentColor"
            >
              <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
            </svg>
          </button>
        ))}
        <span aria-live="polite" className="ml-1 text-sm font-semibold">
          {rating > 0 ? (FEEDBACK_RATING_LABELS_I18N[lang][rating] ?? "") : ""}
        </span>
      </div>

      <p className="mt-2 text-sm font-semibold">
        {t("¿Algo salió mal? Marca lo que pasó (opcional)")}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {issueOptions.map((issue) => {
          const selected = issues.includes(issue.code);
          return (
            <button
              key={issue.code}
              type="button"
              onClick={() => toggleIssue(issue.code)}
              aria-pressed={selected}
              className={
                "min-h-9 rounded-full px-3 text-sm font-semibold " +
                (selected
                  ? "bg-black text-white"
                  : "bg-[var(--space-surface-alt)] text-[var(--text)]")
              }
            >
              {issue.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        <label htmlFor="feedback-comment" className="text-sm font-semibold">
          {t("Cuéntanos más (opcional)")}
        </label>
        <textarea
          id="feedback-comment"
          {...FIELDS.submitOrderFeedback.comment}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          rows={3}
          placeholder={t("Ej. Faltó la bebida de mi combo…")}
          className="mt-1 w-full rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 outline-none focus:ring-2 focus:ring-black"
        />
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]"
        >
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={send}
        disabled={submit.isPending}
        className="mt-4 min-h-11 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
      >
        {submit.isPending
          ? t("Enviando…")
          : existing
            ? t("Guardar mi opinión")
            : t("Enviar opinión")}
      </button>
      {existing ? (
        <button
          type="button"
          onClick={() => setFormOpen(false)}
          className="mt-2 min-h-11 w-full rounded-full px-4 font-semibold"
        >
          {t("Cancelar")}
        </button>
      ) : null}
    </section>
  );
}

// ---------- Perfil del cliente: datos, billetera, favoritos e historial ----------
//
// La pestaña «Perfil» junta lo del cliente en un solo lugar, como en
// las apps grandes de delivery: sus datos (nombre, teléfono y correo,
// que llenan sus pedidos solos), su billetera con las tarjetas
// guardadas en Stripe (agregar, quitar y elegir la predeterminada),
// sus platillos favoritos de «Me encanta», su historial de pedidos de
// este dispositivo y su configuración (idioma y direcciones). Sin
// cuentas ni contraseñas: el perfil vive en este dispositivo (su
// clave de perfil) y las tarjetas las guarda Stripe.
// Los textos legales (LEGAL_TEXT) y las páginas públicas
// /privacidad y /terminos viven en ./legal: la hoja de abajo los
// lee de ahí, para que el texto aceptado en el registro y el de
// la página pública sean siempre el mismo.

// Hoja con los Términos y la Política de privacidad completos: el
// cliente la abre desde el registro (antes de aceptar) y desde su
// Perfil cuando quiera volver a leerlos.
function LegalSheet({
  onClose,
  initialTab = "terms",
}: {
  onClose: () => void;
  initialTab?: "terms" | "privacy";
}) {
  const { t, lang } = useLang();
  const [tab, setTab] = useState<"terms" | "privacy">(initialTab);
  const sections = LEGAL_TEXT[lang][tab];
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={t("Términos y condiciones")}
    >
      <button
        type="button"
        aria-label={t("Cerrar")}
        onClick={onClose}
        className="backdrop-in absolute inset-0 h-full w-full cursor-default bg-black/40"
        style={{ "--backdrop-bg": "rgba(0, 0, 0, 0.4)" } as React.CSSProperties}
      />
      <div className="sheet-in relative flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-xl font-bold">
            {tab === "terms"
              ? t("Términos y condiciones")
              : t("Política de privacidad")}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Cerrar")}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTab("terms")}
            aria-pressed={tab === "terms"}
            className={
              "min-h-11 rounded-full px-3 text-sm font-semibold " +
              (tab === "terms"
                ? "bg-black text-white"
                : "bg-[var(--space-surface-alt)]")
            }
          >
            {t("Términos y condiciones")}
          </button>
          <button
            type="button"
            onClick={() => setTab("privacy")}
            aria-pressed={tab === "privacy"}
            className={
              "min-h-11 rounded-full px-3 text-sm font-semibold " +
              (tab === "privacy"
                ? "bg-black text-white"
                : "bg-[var(--space-surface-alt)]")
            }
          >
            {t("Política de privacidad")}
          </button>
        </div>
        <div className="mt-4 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {sections.map((section) => (
            <div key={section.h}>
              <h4 className="font-bold">{section.h}</h4>
              <p className="mt-1 text-sm leading-relaxed text-[#333]">
                {section.p}
              </p>
            </div>
          ))}
          <p className="text-xs text-[var(--dim)]">
            Pozoleria El Mariachi · Montréal, Québec · {LEGAL_VERSION_LABEL}
          </p>
        </div>
      </div>
    </div>
  );
}

// «Descarga la app»: El Mariachi Pedidos es una app web, así que no
// hay tienda de aplicaciones de por medio — el cliente la agrega a
// su pantalla de inicio y queda con su icono, como una app. Las
// instrucciones dependen de su aparato; si el navegador ofrece la
// instalación directa (Android/Chrome), el botón la dispara.
function InstallAppCard() {
  const { t } = useLang();
  const [deferred, setDeferred] = useState<Event | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  const isIos =
    typeof navigator !== "undefined" &&
    /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isAndroid =
    typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
  const install = () => {
    const promptEvent = deferred as unknown as {
      prompt?: () => void;
    } | null;
    if (promptEvent?.prompt) {
      promptEvent.prompt();
      setDeferred(null);
    }
  };
  return (
    <section aria-labelledby="perfil-descarga" className="mt-10">
      <h3 id="perfil-descarga" className="text-xl font-bold">
        {t("Descarga la app")}
      </h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("El Mariachi Pedidos es una app web: no necesitas tienda de aplicaciones. Agrégala a tu pantalla de inicio y se abre como una app, con su icono.")}
      </p>
      {installed ? (
        <p className="mt-3 rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
          {t("¡Listo! La app ya está en tu pantalla de inicio.")}
        </p>
      ) : deferred ? (
        <button
          type="button"
          onClick={install}
          className="mt-3 min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white"
        >
          {t("Instalar la app")}
        </button>
      ) : (
        <p className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
          {isIos
            ? t("En iPhone: toca el botón Compartir de Safari y luego «Agregar a pantalla de inicio».")
            : isAndroid
              ? t("En Android: toca el menú ⋮ de Chrome y luego «Instalar app» o «Agregar a pantalla de inicio».")
              : t("En computadora: busca el icono de instalar en la barra de direcciones del navegador.")}
        </p>
      )}
    </section>
  );
}

// Panel «Tu cuenta» del Perfil: registro con correo y contraseña
// (con aceptación de Términos y Política de privacidad y
// consentimiento de promociones aparte), verificación por código
// SMS, inicio de sesión, restablecer contraseña, preferencias de la
// cuenta y cerrar sesión. Al entrar, el dispositivo adopta la clave
// de perfil de la cuenta (onAdoptProfileKey) para que el perfil y
// la billetera lo sigan.
// ---------- Entrada con código por correo ----------
//
// El cliente escribe su correo y recibe un código de 6 dígitos por
// correo (Brevo): sin contraseñas. La misma entrada reconoce a un
// cliente existente o crea su cuenta al verificar el código. Se usa
// igual en el Perfil, al pagar y en la oferta de «crea tu cuenta»
// después de comprar como invitado.
function EmailLoginForm({
  profileKey,
  onAdoptProfileKey,
  prefillName,
  prefillPhone,
  initialEmail,
  onAuthenticated,
}: {
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  // Datos que el cliente ya escribió (su pedido): llenan la cuenta
  // nueva sin preguntarle dos veces.
  prefillName?: string;
  prefillPhone?: string;
  initialEmail?: string;
  onAuthenticated: (
    token: string,
    account: NonNullable<AccountData>,
    isNewAccount: boolean,
  ) => void;
}) {
  const { t, terr, lang } = useLang();
  const queryClient = useQueryClient();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [step, setStep] = useState<"email" | "code" | "profile">("email");
  const [email, setEmail] = useState(initialEmail ?? "");
  const [code, setCode] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [pendingSession, setPendingSession] = useState<{
    token: string;
    account: NonNullable<AccountData>;
    isNewAccount: boolean;
  } | null>(null);
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [legalOpen, setLegalOpen] = useState(false);
  // «Invita a un amigo»: el código con el que llegó este registro
  // (el del enlace guardado en el dispositivo, o el que el cliente
  // escribe a mano aquí). Se comprueba en vivo para nombrar a quien
  // invita y viaja con la verificación: solo liga si la cuenta
  // NACE en este registro.
  const [inviteCode, setInviteCode] = useState<string>(() =>
    loadPendingInviteCode(),
  );
  const [inviteCheck, setInviteCheck] = useState<{
    code: string;
    valid: boolean;
    inviterName: string | null;
  } | null>(null);
  useEffect(() => {
    const clean = inviteCode.trim().toUpperCase();
    if (clean.length < 4) {
      setInviteCheck(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .checkReferralCode({ code: clean })
        .then((res) => {
          if (!cancelled) {
            setInviteCheck({
              code: clean,
              valid: res.valid,
              inviterName: res.inviterName,
            });
          }
        })
        .catch(() => {
          // Sin red no se bloquea el registro: el servidor liga
          // igual si el código es bueno.
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inviteCode]);

  // Cuenta regresiva del reenvío (60 s, como manda el servidor).
  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(
      () => setResendSeconds((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const fail = (err: unknown, fallback: string) => {
    setNotice("");
    setError(err instanceof Error ? terr(err.message) : t(fallback));
  };

  const requestCode = useMutation({
    mutationFn: () => api.requestEmailLoginCode({ email: email.trim(), lang }),
    onSuccess: () => {
      setStep("code");
      setCode("");
      setResendSeconds(60);
      setError("");
      setNotice(
        t("Te mandamos un código de 6 dígitos a {email}.", {
          email: email.trim().toLowerCase(),
        }),
      );
    },
    onError: (err) =>
      fail(err, "No se pudo mandar el código. Inténtalo de nuevo."),
  });

  const resendCode = useMutation({
    mutationFn: () => api.requestEmailLoginCode({ email: email.trim(), lang }),
    onSuccess: () => {
      setResendSeconds(60);
      setError("");
      setNotice(t("Te mandamos un código nuevo por correo."));
    },
    onError: (err) =>
      fail(err, "No se pudo mandar el código. Inténtalo de nuevo."),
  });

  const finish = (
    token: string,
    account: NonNullable<AccountData>,
    isNewAccount: boolean,
  ) => {
    // La invitación pendiente cumplió su ciclo: si la cuenta nació
    // aquí, el servidor ya la ligó con quien invitó; si era una
    // cuenta que ya existía, nunca liga y el código guardado se
    // descarta igual.
    clearPendingInviteCode();
    if (account.profileKey !== profileKey) {
      onAdoptProfileKey(account.profileKey);
    }
    void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    void queryClient.invalidateQueries({ queryKey: ["my-account"] });
    onAuthenticated(token, account, isNewAccount);
  };

  const verify = useMutation({
    mutationFn: () =>
      api.verifyEmailLoginCode({
        email: email.trim(),
        code,
        profileKey,
        name: prefillName?.trim() || undefined,
        phone: prefillPhone?.trim() || undefined,
        acceptTerms,
        marketingConsent: marketing,
        referralCode: inviteCode.trim().toUpperCase() || undefined,
      }),
    onSuccess: (data) => {
      setError("");
      setNotice("");
      // Si a la cuenta le falta nombre o teléfono, se piden en un
      // solo paso corto antes de dar la entrada por terminada.
      if (!data.account.name.trim() || !data.account.phone.trim()) {
        setPendingSession({
          token: data.token,
          account: data.account,
          isNewAccount: data.isNewAccount,
        });
        setProfileName(data.account.name || prefillName || "");
        setProfilePhone(data.account.phone || prefillPhone || "");
        setStep("profile");
        return;
      }
      finish(data.token, data.account, data.isNewAccount);
    },
    onError: (err) =>
      fail(err, "No se pudo entrar con el código. Inténtalo de nuevo."),
  });

  const saveProfileStep = useMutation({
    mutationFn: () =>
      api.updateAccountPreferences({
        token: pendingSession?.token ?? "",
        name: profileName.trim(),
        phone: profilePhone.trim(),
        marketingConsent: pendingSession?.account.marketingConsent ?? false,
      }),
    onSuccess: (data) => {
      if (!pendingSession) return;
      const session = pendingSession;
      setPendingSession(null);
      finish(session.token, data.account, session.isNewAccount);
    },
    onError: (err) =>
      fail(err, "No se pudieron guardar tus datos. Inténtalo de nuevo."),
  });

  const busy =
    requestCode.isPending || verify.isPending || resendCode.isPending;
  const inputClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";
  const primaryClass =
    "min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50";

  return (
    <div>
      {error ? (
        <p
          role="alert"
          className="mb-3 rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mb-3 rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
          {notice}
        </p>
      ) : null}

      {step === "email" ? (
        <div className="space-y-3">
          <p className="text-sm text-[var(--dim)]">
            {t(
              "Te mandamos un código de 6 dígitos a tu correo: sin contraseña, así de fácil. Si no tienes cuenta, se crea al verificarlo.",
            )}
          </p>
          <div>
            <label
              htmlFor={`${uid}-email`}
              className="text-sm font-semibold"
            >
              {t("Correo")}
            </label>
            <input
              id={`${uid}-email`}
              {...FIELDS.requestEmailLoginCode.email}
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={t("tucorreo@ejemplo.com")}
              className={inputClass}
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={acceptTerms}
              onChange={(event) => setAcceptTerms(event.target.checked)}
              className="mt-1 size-4 shrink-0 accent-black"
            />
            <span>
              {t("Acepto los")}{" "}
              <button
                type="button"
                onClick={() => setLegalOpen(true)}
                className="font-semibold underline"
              >
                {t("Términos y la Política de privacidad")}
              </button>
              .
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={marketing}
              onChange={(event) => setMarketing(event.target.checked)}
              className="mt-1 size-4 shrink-0 accent-black"
            />
            <span>
              {t("Quiero recibir promociones por mensaje de texto (opcional).")}
            </span>
          </label>
          <div>
            <label
              htmlFor={`${uid}-invita`}
              className="text-sm font-semibold"
            >
              {t("¿Tienes un código de invitación?")}
            </label>
            <input
              id={`${uid}-invita`}
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              value={inviteCode}
              onChange={(event) =>
                setInviteCode(
                  event.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, "")
                    .slice(0, 12),
                )
              }
              placeholder={t("Código de invitación (opcional)")}
              className={`${inputClass} uppercase tracking-[0.2em]`}
            />
            {inviteCheck?.valid && inviteCheck.inviterName ? (
              <p className="mt-1 text-sm font-semibold text-[#177245]">
                {t("Te invitó {name}", { name: inviteCheck.inviterName })}
              </p>
            ) : inviteCode.trim().length >= 4 &&
              inviteCheck &&
              !inviteCheck.valid ? (
              <p className="mt-1 text-sm font-semibold text-[#8a5a00]">
                {t(
                  "Ese código de invitación no existe. Revísalo o sigue sin código.",
                )}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            disabled={busy || !email.trim()}
            onClick={() => {
              setError("");
              requestCode.mutate();
            }}
            className={primaryClass}
          >
            {requestCode.isPending
              ? t("Enviando el código…")
              : t("Enviarme el código")}
          </button>
        </div>
      ) : null}

      {step === "code" ? (
        <div className="space-y-3">
          <p className="text-sm text-[var(--dim)]">
            {t("Escribe el código de 6 dígitos que te mandamos por correo.")}
          </p>
          <div>
            <label htmlFor={`${uid}-code`} className="text-sm font-semibold">
              {t("Código de 6 dígitos")}
            </label>
            <input
              id={`${uid}-code`}
              {...FIELDS.verifyEmailLoginCode.code}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="123456"
              className={`${inputClass} text-center text-2xl font-bold tracking-[0.4em]`}
            />
          </div>
          <button
            type="button"
            disabled={busy || code.length !== 6}
            onClick={() => {
              setError("");
              verify.mutate();
            }}
            className={primaryClass}
          >
            {verify.isPending ? t("Verificando…") : t("Entrar")}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setCode("");
                setError("");
                setNotice("");
              }}
              className="min-h-10 rounded-full px-3 text-sm font-semibold underline"
            >
              {t("Corregir el correo")}
            </button>
            <button
              type="button"
              disabled={busy || resendSeconds > 0}
              onClick={() => {
                setError("");
                resendCode.mutate();
              }}
              className="min-h-10 rounded-full px-3 text-sm font-semibold underline disabled:opacity-50"
            >
              {resendSeconds > 0
                ? t("Reenviar en {seconds} s", { seconds: resendSeconds })
                : t("Reenviar código")}
            </button>
          </div>
          <p className="text-xs text-[var(--dim)]">
            {t("El código vence en 10 minutos.")}
          </p>
        </div>
      ) : null}

      {step === "profile" ? (
        <div className="space-y-3">
          <p className="text-sm text-[var(--dim)]">
            {t(
              "Solo falta un paso: ¿a qué nombre y teléfono preparamos tus pedidos?",
            )}
          </p>
          <div>
            <label htmlFor={`${uid}-name`} className="text-sm font-semibold">
              {t("Nombre")}
            </label>
            <input
              id={`${uid}-name`}
              type="text"
              autoComplete="name"
              value={profileName}
              onChange={(event) => setProfileName(event.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor={`${uid}-phone`} className="text-sm font-semibold">
              {t("Teléfono")}
            </label>
            <PhoneInput
              id={`${uid}-phone`}
              value={profilePhone}
              onChange={setProfilePhone}
              className="mt-1"
              inputClassName="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>
          <button
            type="button"
            disabled={
              saveProfileStep.isPending ||
              !profileName.trim() ||
              !profilePhone.trim()
            }
            onClick={() => {
              setError("");
              saveProfileStep.mutate();
            }}
            className={primaryClass}
          >
            {saveProfileStep.isPending
              ? t("Guardando…")
              : t("Guardar y continuar")}
          </button>
        </div>
      ) : null}

      {legalOpen ? <LegalSheet onClose={() => setLegalOpen(false)} /> : null}
    </div>
  );
}

// ---------- Registro completo («Crear cuenta») ----------
//
// La pantalla de registro que el dueño pidió el 2026-12-05: hoy
// «Crear cuenta» solo pedía el correo y el código, y la cuenta
// nacía a medias (el nombre, el teléfono, la dirección y la
// tarjeta se llenaban después, cada uno en su rincón del Perfil).
// Esta vista — pantalla completa, como Pedidos, nunca una
// ventanita — registra TODO de una vez, en orden:
//   1. Datos: nombre, correo y teléfono (con su selector de país).
//   2. Verificación: el código de 6 dígitos por correo de siempre,
//      con todas sus protecciones (la cuenta NACE aquí, con la
//      liga de «Invita a un amigo» de siempre).
//   3. Dirección: buscador de Google Places, etiqueta Casa/
//      Trabajo/Otra, guardada como la PREDETERMINADA del
//      dispositivo (la misma lista del Perfil → Direcciones: el
//      pago la llena sola).
//   4. Pago (opcional): guardar una tarjeta sin salir de la app
//      (SetupIntent incrustado); «Ahora no» siempre está y nunca
//      bloquea.
// Al verificar (paso 2) la sesión se abre de una vez: si el
// cliente abandona a mitad de camino, su cuenta ya existe y entra
// con el código de siempre — nunca queda una media cuenta que
// rompa la entrada. Y si el correo YA tenía cuenta, no se crea
// ninguna duplicada: la verificación entra a ESA cuenta (es el
// mismo mecanismo correo + código de la entrada normal) y la
// pantalla lo dice con claridad, sin pasos de registro.
type RegisterStep = "datos" | "codigo" | "direccion" | "pago" | "listo";

function RegisterView({
  profileKey,
  onAdoptProfileKey,
  prefillName,
  prefillPhone,
  prefillEmail,
  savedAddresses,
  onSavedAddressesChange,
  publishableKey,
  returnBaseUrl,
  hasOrderToLink,
  onSession,
  onFinish,
  onCancel,
}: {
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  prefillName?: string;
  prefillPhone?: string;
  prefillEmail?: string;
  savedAddresses: CustomerLocation[];
  onSavedAddressesChange: (next: CustomerLocation[]) => void;
  publishableKey: string | null;
  returnBaseUrl?: string | null;
  // El registro vino de la oferta tras comprar como invitado: al
  // entrar, ese pedido se liga solo a la cuenta nueva.
  hasOrderToLink?: boolean;
  onSession: (
    token: string,
    account: NonNullable<AccountData>,
    isNewAccount: boolean,
  ) => void;
  onFinish: () => void;
  onCancel: () => void;
}) {
  const { t, terr, lang } = useLang();
  const queryClient = useQueryClient();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [step, setStep] = useState<RegisterStep>("datos");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Paso 1: datos.
  const [name, setName] = useState(prefillName ?? "");
  const [email, setEmail] = useState(prefillEmail ?? "");
  const [phone, setPhone] = useState(prefillPhone ?? "");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  // La invitación, igual que en el formulario de entrada: el
  // código del enlace guardado en el dispositivo o el que el
  // cliente escribe a mano; se comprueba en vivo y viaja con la
  // verificación (solo liga si la cuenta NACE aquí).
  const [inviteCode, setInviteCode] = useState<string>(() =>
    loadPendingInviteCode(),
  );
  const [inviteCheck, setInviteCheck] = useState<{
    code: string;
    valid: boolean;
    inviterName: string | null;
  } | null>(null);
  useEffect(() => {
    const clean = inviteCode.trim().toUpperCase();
    if (clean.length < 4) {
      setInviteCheck(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .checkReferralCode({ code: clean })
        .then((res) => {
          if (!cancelled) {
            setInviteCheck({
              code: clean,
              valid: res.valid,
              inviterName: res.inviterName,
            });
          }
        })
        .catch(() => {
          // Sin red no se bloquea el registro.
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inviteCode]);
  // Paso 2: verificación.
  const [code, setCode] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(
      () => setResendSeconds((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);
  const [session, setSession] = useState<{
    token: string;
    account: NonNullable<AccountData>;
    isNewAccount: boolean;
  } | null>(null);
  // Paso 3: dirección.
  const [addrQuery, setAddrQuery] = useState("");
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [postal, setPostal] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  const [pickedLabel, setPickedLabel] = useState("");
  const pickedStreetRef = useRef("");
  const [kind, setKind] = useState<"casa" | "trabajo" | "otra">("casa");
  const addrQueryRef = useRef("");
  // Paso 4: tarjeta.
  const setupSaveRef = useRef<SetupSaveFn | null>(null);
  const setupIntentIdRef = useRef("");
  const [cardPhase, setCardPhase] = useState<EmbeddedPhase>("loading");
  const [savedCard, setSavedCard] = useState<{
    brand: string;
    last4: string;
  } | null>(null);
  const [cardCheckError, setCardCheckError] = useState("");
  const [cardPending, setCardPending] = useState(false);
  const handleCardPhase = useCallback(
    (phase: EmbeddedPhase) => setCardPhase(phase),
    [],
  );

  const fail = (err: unknown, fallback: string) => {
    setNotice("");
    setError(err instanceof Error ? terr(err.message) : t(fallback));
  };

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const datosValid =
    name.trim().length >= 2 && emailValid && isValidPhoneValue(phone) && acceptTerms;

  const requestCode = useMutation({
    mutationFn: () => api.requestEmailLoginCode({ email: email.trim(), lang }),
    onSuccess: () => {
      setStep("codigo");
      setCode("");
      setResendSeconds(60);
      setError("");
      setNotice(
        t("Te mandamos un código de 6 dígitos a {email}.", {
          email: email.trim().toLowerCase(),
        }),
      );
    },
    onError: (err) =>
      fail(err, "No se pudo mandar el código. Inténtalo de nuevo."),
  });

  const resendCode = useMutation({
    mutationFn: () => api.requestEmailLoginCode({ email: email.trim(), lang }),
    onSuccess: () => {
      setResendSeconds(60);
      setError("");
      setNotice(t("Te mandamos un código nuevo por correo."));
    },
    onError: (err) =>
      fail(err, "No se pudo mandar el código. Inténtalo de nuevo."),
  });

  const verify = useMutation({
    mutationFn: () =>
      api.verifyEmailLoginCode({
        email: email.trim(),
        code,
        profileKey,
        name: name.trim(),
        phone: phone.trim(),
        acceptTerms,
        marketingConsent: marketing,
        referralCode: inviteCode.trim().toUpperCase() || undefined,
      }),
    onSuccess: (data) => {
      setError("");
      setNotice("");
      // La invitación cumplió su ciclo (el servidor ya ligó si la
      // cuenta nació) y este dispositivo adopta la clave de la
      // cuenta, como en la entrada de siempre.
      clearPendingInviteCode();
      if (data.account.profileKey !== profileKey) {
        onAdoptProfileKey(data.account.profileKey);
      }
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["my-account"] });
      setSession({
        token: data.token,
        account: data.account,
        isNewAccount: data.isNewAccount,
      });
      // La sesión se abre YA: abandonar después de este paso no
      // deja ninguna media cuenta — la cuenta existe y entra con
      // el código de siempre.
      onSession(data.token, data.account, data.isNewAccount);
      // ¿El correo ya tenía cuenta? No se creó ninguna duplicada:
      // la verificación entró a la cuenta de siempre. Se dice con
      // claridad y el registro termina aquí, sin pasos de cuenta
      // nueva.
      setStep(data.isNewAccount ? "direccion" : "listo");
    },
    onError: (err) =>
      fail(err, "No se pudo entrar con el código. Inténtalo de nuevo."),
  });

  // ---------- Paso 3: buscador de direcciones ----------
  const suggest = useMutation({
    mutationFn: (query: string) => api.suggestAddresses({ query }),
    onSuccess: (data, query) => {
      if (addrQueryRef.current !== query) return;
      setSuggestions(data.suggestions);
      setSuggestionsOpen(data.suggestions.length > 0);
    },
    onError: (_err, query) => {
      if (addrQueryRef.current !== query) return;
      setSuggestions([]);
      setSuggestionsOpen(false);
    },
  });
  const suggestMutate = suggest.mutate;
  useEffect(() => {
    if (step !== "direccion") return;
    const typed = addrQuery.trim();
    addrQueryRef.current = typed;
    if (typed.length < 3 || typed === pickedLabel) {
      setSuggestions([]);
      setSuggestionsOpen(false);
      return;
    }
    const timer = window.setTimeout(() => suggestMutate(typed), 350);
    return () => window.clearTimeout(timer);
  }, [step, addrQuery, pickedLabel, suggestMutate]);

  const resolvePickRef = useRef<AddressSuggestion | null>(null);
  const resolve = useMutation({
    mutationFn: (placeId: string) => api.resolveAddress({ placeId }),
    onSuccess: (data) => {
      const picked = resolvePickRef.current;
      resolvePickRef.current = null;
      if (!picked) return;
      const streetValue = data.streetAddress || picked.streetAddress;
      setStreet(streetValue);
      pickedStreetRef.current = streetValue;
      setCity(data.city || picked.city);
      if (data.postalCode) setPostal(data.postalCode);
      if (data.lat !== null && data.lng !== null) {
        setCoords({ lat: data.lat, lng: data.lng });
      }
      const label = data.label || picked.label || streetValue;
      setPickedLabel(label);
      setAddrQuery(label);
      setSuggestions([]);
      setSuggestionsOpen(false);
    },
    onError: () => {
      setError(
        t(
          "No pudimos ubicar esa dirección. Prueba de nuevo o escríbela a mano.",
        ),
      );
    },
  });

  const pickSuggestion = (suggestion: AddressSuggestion) => {
    setError("");
    resolvePickRef.current = suggestion;
    resolve.mutate(suggestion.placeId);
  };

  const postalClean = postal.trim().toUpperCase();
  const addressValid =
    street.trim().length >= 8 &&
    /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/.test(postalClean);

  const saveAddress = () => {
    const location: CustomerLocation = {
      source: "address",
      label:
        pickedLabel && street.trim() === pickedStreetRef.current
          ? pickedLabel
          : `${street.trim()}, ${city.trim() || "Montréal"}`,
      streetAddress: street.trim(),
      city: city.trim(),
      postalCode: postalClean,
      // Sin elección de la lista no hay coordenadas: la dirección
      // igual sirve para el llenado del pago (calle y código
      // postal); las coordenadas solo alimentan el cambio de
      // sucursal por cercanía cuando se fija desde Inicio.
      lat: coords?.lat ?? 0,
      lng: coords?.lng ?? 0,
      kind,
      isDefault: true,
    };
    const rest = savedAddresses
      .filter(
        (saved) =>
          saved.streetAddress !== location.streetAddress ||
          saved.postalCode !== location.postalCode,
      )
      .map((saved) => ({ ...saved, isDefault: undefined }));
    onSavedAddressesChange(
      [location, ...rest].slice(0, MAX_SAVED_ADDRESSES),
    );
    setError("");
    setStep("pago");
  };

  // ---------- Paso 4: guardar la tarjeta ----------
  const checkSavedCard = useCallback(async () => {
    if (!session || !setupIntentIdRef.current) return;
    setCardCheckError("");
    try {
      const wallet = await api.confirmWalletCardSetup({
        token: session.token,
        setupIntentId: setupIntentIdRef.current,
      });
      const card =
        wallet.cards.find((candidate) => candidate.isDefault) ??
        wallet.cards[wallet.cards.length - 1];
      if (card) {
        setSavedCard({ brand: card.brand, last4: card.last4 });
        setCardPending(false);
        void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      } else {
        setCardCheckError(
          t("Esa tarjeta no quedó guardada. Inténtalo de nuevo."),
        );
      }
    } catch (err) {
      setCardCheckError(
        err instanceof Error
          ? terr(err.message)
          : t("Esa tarjeta no quedó guardada. Inténtalo de nuevo."),
      );
    }
  }, [session, queryClient, t, terr]);

  const handleCardSaved = useCallback(() => {
    void checkSavedCard();
  }, [checkSavedCard]);

  const handleCardPending = useCallback(() => {
    setCardPending(true);
  }, []);

  const createSetup = useCallback(async () => {
    const result = await api.startWalletCardSetup({
      token: session?.token ?? "",
    });
    setupIntentIdRef.current = result.setupIntentId;
    return { clientSecret: result.clientSecret };
  }, [session]);

  const saveCard = () => {
    setCardCheckError("");
    if (setupSaveRef.current) {
      void setupSaveRef.current(createSetup).catch(() => {
        setCardCheckError(
          t("No se pudo guardar la tarjeta. Inténtalo de nuevo."),
        );
      });
    }
  };

  // ---------- Encabezado y progreso ----------
  const stepNumber =
    step === "datos"
      ? 1
      : step === "codigo"
        ? 2
        : step === "direccion"
          ? 3
          : 4;
  const stepName =
    step === "datos"
      ? t("Tus datos")
      : step === "codigo"
        ? t("Verificación")
        : step === "direccion"
          ? t("Tu dirección")
          : t("Tu tarjeta");
  const goBack = () => {
    setError("");
    setNotice("");
    if (step === "datos" || step === "listo") {
      onCancel();
    } else if (step === "codigo") {
      setStep("datos");
    } else if (step === "direccion") {
      // La cuenta ya nació y la sesión está abierta: volver aquí
      // sale del registro (la cuenta queda creada y entra con el
      // código de siempre).
      onCancel();
    } else {
      setStep("direccion");
    }
  };

  const inputClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";
  const primaryClass =
    "min-h-12 w-full rounded-full bg-[#a31621] px-4 font-semibold text-white disabled:opacity-50";
  const ghostClass =
    "min-h-11 rounded-full px-3 text-sm font-semibold underline";

  return (
    <div className="mx-auto w-full max-w-xl pb-44">
      <button type="button" onClick={goBack} className={ghostClass}>
        {step === "datos" ? t("Cancelar") : t("Volver")}
      </button>
      <h1 className="text-2xl font-bold">{t("Crear cuenta")}</h1>

      {step !== "listo" ? (
        <div className="mt-4">
          <div
            className="flex gap-1.5"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={4}
            aria-valuenow={stepNumber}
            aria-label={t("Paso {step} de {total}", {
              step: stepNumber,
              total: 4,
            })}
          >
            {[1, 2, 3, 4].map((n) => (
              <span
                key={n}
                className={
                  "h-1.5 flex-1 rounded-full " +
                  (n <= stepNumber ? "bg-[#a31621]" : "bg-[var(--border)]")
                }
              />
            ))}
          </div>
          <p className="mt-2 text-sm font-semibold">
            {t("Paso {step} de {total}", { step: stepNumber, total: 4 })}
            {" · "}
            {stepName}
          </p>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-4 rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
          {notice}
        </p>
      ) : null}

      {step === "datos" ? (
        <div className="mt-5 space-y-4">
          <p className="text-sm text-[var(--dim)]">
            {t(
              "Regístrate una sola vez con todo: tus datos, tu dirección y, si quieres, tu tarjeta. Después tus pedidos se llenan solos.",
            )}
          </p>
          <div>
            <label htmlFor={`${uid}-name`} className="text-sm font-semibold">
              {t("Nombre")}
            </label>
            <input
              id={`${uid}-name`}
              {...FIELDS.verifyEmailLoginCode.name}
              type="text"
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor={`${uid}-email`} className="text-sm font-semibold">
              {t("Correo")}
            </label>
            <input
              id={`${uid}-email`}
              {...FIELDS.requestEmailLoginCode.email}
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={t("tucorreo@ejemplo.com")}
              className={inputClass}
            />
            {email.trim() && !emailValid ? (
              <p className="mt-1 text-sm font-semibold text-[#8a5a00]">
                {t("Revisa tu correo: parece incompleto.")}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor={`${uid}-phone`} className="text-sm font-semibold">
              {t("Teléfono")}
            </label>
            <PhoneInput
              id={`${uid}-phone`}
              value={phone}
              onChange={setPhone}
              className="mt-1"
              inputClassName="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
            />
            {phone.trim() && !isValidPhoneValue(phone) ? (
              <p className="mt-1 text-sm font-semibold text-[#8a5a00]">
                {t("Revisa tu teléfono: elige tu país y escribe tu número.")}
              </p>
            ) : null}
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={acceptTerms}
              onChange={(event) => setAcceptTerms(event.target.checked)}
              className="mt-1 size-4 shrink-0 accent-black"
            />
            <span>
              {t("Acepto los")}{" "}
              <button
                type="button"
                onClick={() => setLegalOpen(true)}
                className="font-semibold underline"
              >
                {t("Términos y la Política de privacidad")}
              </button>
              .
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={marketing}
              onChange={(event) => setMarketing(event.target.checked)}
              className="mt-1 size-4 shrink-0 accent-black"
            />
            <span>
              {t("Quiero recibir promociones por mensaje de texto (opcional).")}
            </span>
          </label>
          <div>
            <label
              htmlFor={`${uid}-invita`}
              className="text-sm font-semibold"
            >
              {t("¿Tienes un código de invitación?")}
            </label>
            <input
              id={`${uid}-invita`}
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              value={inviteCode}
              onChange={(event) =>
                setInviteCode(
                  event.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, "")
                    .slice(0, 12),
                )
              }
              placeholder={t("Código de invitación (opcional)")}
              className={`${inputClass} uppercase tracking-[0.2em]`}
            />
            {inviteCheck?.valid && inviteCheck.inviterName ? (
              <p className="mt-1 text-sm font-semibold text-[#177245]">
                {t("Te invitó {name}", { name: inviteCheck.inviterName })}
              </p>
            ) : inviteCode.trim().length >= 4 &&
              inviteCheck &&
              !inviteCheck.valid ? (
              <p className="mt-1 text-sm font-semibold text-[#8a5a00]">
                {t(
                  "Ese código de invitación no existe. Revísalo o sigue sin código.",
                )}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            disabled={!datosValid || requestCode.isPending}
            onClick={() => {
              setError("");
              requestCode.mutate();
            }}
            className={primaryClass}
          >
            {requestCode.isPending
              ? t("Enviando el código…")
              : t("Continuar")}
          </button>
        </div>
      ) : null}

      {step === "codigo" ? (
        <div className="mt-5 space-y-4">
          <p className="text-sm text-[var(--dim)]">
            {t("Escribe el código de 6 dígitos que te mandamos por correo.")}
          </p>
          <div>
            <label htmlFor={`${uid}-code`} className="text-sm font-semibold">
              {t("Código de 6 dígitos")}
            </label>
            <input
              id={`${uid}-code`}
              {...FIELDS.verifyEmailLoginCode.code}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="123456"
              className={`${inputClass} text-center text-2xl font-bold tracking-[0.4em]`}
            />
          </div>
          <button
            type="button"
            disabled={verify.isPending || code.length !== 6}
            onClick={() => {
              setError("");
              verify.mutate();
            }}
            className={primaryClass}
          >
            {verify.isPending ? t("Verificando…") : t("Crear mi cuenta")}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setStep("datos");
                setCode("");
                setError("");
                setNotice("");
              }}
              className={ghostClass}
            >
              {t("Corregir el correo")}
            </button>
            <button
              type="button"
              disabled={resendCode.isPending || resendSeconds > 0}
              onClick={() => {
                setError("");
                resendCode.mutate();
              }}
              className={ghostClass + " disabled:opacity-50"}
            >
              {resendSeconds > 0
                ? t("Reenviar en {seconds} s", { seconds: resendSeconds })
                : t("Reenviar código")}
            </button>
          </div>
          <p className="text-xs text-[var(--dim)]">
            {t("El código vence en 10 minutos.")}
          </p>
        </div>
      ) : null}

      {step === "direccion" ? (
        <div className="mt-5 space-y-4">
          <p className="text-sm text-[var(--dim)]">
            {t(
              "La guardamos como tu dirección predeterminada: cuando pidas a domicilio, el pago la llena sola.",
            )}
          </p>
          <div className="relative">
            <label htmlFor={`${uid}-addr`} className="text-sm font-semibold">
              {t("Busca tu dirección")}
            </label>
            <input
              id={`${uid}-addr`}
              type="text"
              autoComplete="street-address"
              value={addrQuery}
              onChange={(event) => {
                setAddrQuery(event.target.value);
                setError("");
              }}
              onFocus={() => {
                if (suggestions.length > 0) setSuggestionsOpen(true);
              }}
              placeholder={t("Calle y número, ciudad…")}
              className={inputClass}
            />
            {suggestionsOpen && suggestions.length > 0 ? (
              <ul
                aria-label={t("Direcciones sugeridas")}
                className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-lg"
              >
                {suggestions.map((suggestion) => (
                  <li key={suggestion.placeId}>
                    <button
                      type="button"
                      disabled={resolve.isPending}
                      onClick={() => pickSuggestion(suggestion)}
                      className="min-h-12 w-full px-4 py-2 text-left text-sm hover:bg-[var(--space-surface-alt)] disabled:opacity-50"
                    >
                      <span className="font-semibold">
                        {suggestion.streetAddress}
                      </span>
                      <span className="block text-[var(--dim)]">
                        {suggestion.label || suggestion.city}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div>
            <label
              htmlFor={`${uid}-street`}
              className="text-sm font-semibold"
            >
              {t("Dirección")}
            </label>
            <input
              id={`${uid}-street`}
              type="text"
              autoComplete="street-address"
              value={street}
              onChange={(event) => {
                setStreet(event.target.value);
                if (event.target.value !== pickedStreetRef.current) {
                  setCoords(null);
                }
              }}
              className={inputClass}
            />
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <label
                htmlFor={`${uid}-city`}
                className="text-sm font-semibold"
              >
                {t("Ciudad")}
              </label>
              <input
                id={`${uid}-city`}
                type="text"
                autoComplete="address-level2"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                className={inputClass}
              />
            </div>
            <div className="w-32 shrink-0">
              <label
                htmlFor={`${uid}-postal`}
                className="text-sm font-semibold"
              >
                {t("Código postal")}
              </label>
              <input
                id={`${uid}-postal`}
                type="text"
                autoComplete="postal-code"
                value={postal}
                onChange={(event) => setPostal(event.target.value)}
                placeholder="H1Z 3E2"
                className={`${inputClass} uppercase`}
              />
            </div>
          </div>
          <div>
            <p className="text-sm font-semibold">{t("Etiqueta")}</p>
            <div className="mt-1.5 flex gap-2">
              {(
                [
                  ["casa", t("Casa")],
                  ["trabajo", t("Trabajo")],
                  ["otra", t("Otra")],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={kind === value}
                  onClick={() => setKind(value)}
                  className={
                    "min-h-11 flex-1 rounded-full px-3 text-sm font-semibold " +
                    (kind === value
                      ? "bg-black text-white"
                      : "bg-[var(--space-surface-alt)]")
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            disabled={!addressValid}
            onClick={saveAddress}
            className={primaryClass}
          >
            {t("Guardar y continuar")}
          </button>
          <p className="text-xs text-[var(--dim)]">
            {t(
              "Elige tu dirección de la lista para guardarla con su código postal, o escríbela completa a mano.",
            )}
          </p>
        </div>
      ) : null}

      {step === "pago" ? (
        <div className="mt-5 space-y-4">
          <p className="text-sm text-[var(--dim)]">
            {t(
              "Si quieres, guarda tu tarjeta ahora y tus próximos pedidos se pagan en un toque. No se hace ningún cargo: solo queda guardada en tu Billetera.",
            )}
          </p>
          {savedCard ? (
            <>
              <p className="rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
                {t("Tu tarjeta quedó guardada: {brand} •••• {last4}", {
                  brand: savedCard.brand,
                  last4: savedCard.last4,
                })}
              </p>
              <button
                type="button"
                onClick={() => setStep("listo")}
                className={primaryClass}
              >
                {t("Continuar")}
              </button>
            </>
          ) : publishableKey ? (
            <>
              <div id="registro-tarjeta">
                <WalletCardSetupSection
                  publishableKey={publishableKey}
                  returnBaseUrl={returnBaseUrl ?? undefined}
                  lang={lang}
                  saveRef={setupSaveRef}
                  onSaved={handleCardSaved}
                  onPending={handleCardPending}
                  onPhase={handleCardPhase}
                  onUnavailable={() => setCardPhase("failed")}
                />
              </div>
              {cardCheckError ? (
                <p
                  role="alert"
                  className="rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]"
                >
                  {cardCheckError}
                </p>
              ) : null}
              {cardPending ? (
                <p className="rounded-lg bg-[#fff7e6] px-4 py-3 text-sm font-semibold text-[#8a5a00]">
                  {t(
                    "Tu banco está confirmando la tarjeta. En unos segundos toca «Revisar mi tarjeta».",
                  )}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {cardPhase !== "failed" ? (
                  <button
                    type="button"
                    disabled={
                      cardPhase !== "ready" && cardPhase !== "verifying"
                    }
                    onClick={saveCard}
                    className="min-h-12 flex-1 rounded-full bg-[#a31621] px-4 font-semibold text-white disabled:opacity-50"
                  >
                    {cardPhase === "processing" || cardPhase === "verifying"
                      ? t("Guardando…")
                      : cardPhase === "loading"
                        ? t("Cargando el formulario…")
                        : t("Guardar tarjeta")}
                  </button>
                ) : null}
                {cardPending || cardCheckError ? (
                  <button
                    type="button"
                    onClick={() => void checkSavedCard()}
                    className="min-h-12 flex-1 rounded-full border border-[var(--border)] px-4 font-semibold"
                  >
                    {t("Revisar mi tarjeta")}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setStep("listo")}
                  className={ghostClass}
                >
                  {t("Ahora no")}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
                {t(
                  "El pago en línea no está disponible en este momento: puedes agregar tu tarjeta después, en tu Billetera.",
                )}
              </p>
              <button
                type="button"
                onClick={() => setStep("listo")}
                className={primaryClass}
              >
                {t("Continuar")}
              </button>
            </>
          )}
        </div>
      ) : null}

      {step === "listo" ? (
        <div className="mt-5 space-y-4">
          {session && !session.isNewAccount ? (
            <>
              <p className="rounded-lg bg-[#e6f7ee] px-4 py-3 font-semibold text-[#0a6b38]">
                {t("Ya tenías una cuenta con este correo.")}
              </p>
              <p className="text-sm text-[var(--dim)]">
                {t(
                  "No se creó ninguna cuenta nueva: entraste a tu cuenta de siempre, con tus datos, tus direcciones y tu historial tal como estaban.",
                )}
              </p>
              <button
                type="button"
                onClick={onFinish}
                className={primaryClass}
              >
                {t("Entrar a mi cuenta")}
              </button>
            </>
          ) : (
            <>
              <p className="rounded-lg bg-[#e6f7ee] px-4 py-3 font-semibold text-[#0a6b38]">
                {t("¡Tu cuenta está completa!")}
              </p>
              {session?.account.welcomeEligible ? (
                <div className="rounded-lg bg-[#fff7e6] px-4 py-3">
                  <p className="text-sm font-bold">
                    {session.account.invitedByName
                      ? t(
                          "Fuiste invitado por {name}: tu primer pedido tiene 30% de descuento",
                          { name: session.account.invitedByName },
                        )
                      : t("Tu primer pedido tiene 30% de descuento")}
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">
                    {t(
                      "Se aplica solo, sin código, sobre el subtotal de tu primer pedido.",
                    )}
                  </p>
                </div>
              ) : null}
              <ul className="space-y-2 text-sm">
                <li>
                  <b>{t("Nombre")}:</b> {session?.account.name || name}
                </li>
                <li>
                  <b>{t("Correo")}:</b> {session?.account.email || email}
                </li>
                <li>
                  <b>{t("Dirección")}:</b>{" "}
                  {street.trim()
                    ? `${street.trim()}, ${postalClean}`
                    : t("Sin dirección guardada")}
                </li>
                <li>
                  <b>{t("Tarjeta")}:</b>{" "}
                  {savedCard
                    ? `${savedCard.brand} •••• ${savedCard.last4}`
                    : t(
                        "Sin tarjeta guardada — agrégala cuando quieras en tu Billetera.",
                      )}
                </li>
              </ul>
              {hasOrderToLink ? (
                <p className="text-sm font-semibold text-[#0a6b38]">
                  {t("Tu pedido ya quedó en tu historial.")}
                </p>
              ) : null}
              <button
                type="button"
                onClick={onFinish}
                className={primaryClass}
              >
                {t("Empezar a pedir")}
              </button>
            </>
          )}
        </div>
      ) : null}

      {legalOpen ? <LegalSheet onClose={() => setLegalOpen(false)} /> : null}
    </div>
  );
}

// Panel «Mi cuenta» del Perfil: entrada con código por correo (sin
// contraseñas) y, ya dentro, los datos guardados de la cuenta. La
// sesión es el token de 90 días que vive en la App.
function AccountPanel({
  profileKey,
  onAdoptProfileKey,
  token,
  onTokenChange,
  onOpenRegister,
}: {
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  token: string | null;
  onTokenChange: (token: string | null) => void;
  // Abre el registro completo (pantalla «Crear cuenta»): el
  // registro nuevo pasa por ahí; este formulario queda como la
  // entrada de siempre para quien ya tiene cuenta.
  onOpenRegister?: () => void;
}) {
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [marketing, setMarketing] = useState(false);

  const accountQuery = useQuery({
    queryKey: ["my-account", token],
    queryFn: () => api.getMyAccount({ token: token ?? "" }),
    enabled: token != null,
  });
  const account = accountQuery.data?.account ?? null;

  useEffect(() => {
    if (account) {
      setName(account.name);
      setPhone(account.phone);
      setMarketing(account.marketingConsent);
    }
  }, [account]);

  // Token que el servidor ya no reconoce (cuenta borrada, sesión
  // vencida): se limpia sin ruido para que la entrada vuelva a salir.
  useEffect(() => {
    if (token && accountQuery.isSuccess && !accountQuery.data.account) {
      onTokenChange(null);
    }
  }, [token, accountQuery.isSuccess, accountQuery.data, onTokenChange]);

  const fail = (err: unknown, fallback: string) => {
    setNotice("");
    setError(err instanceof Error ? terr(err.message) : t(fallback));
  };

  const savePrefs = useMutation({
    mutationFn: () =>
      api.updateAccountPreferences({
        token: token ?? "",
        name: name.trim(),
        phone: phone.trim(),
        marketingConsent: marketing,
      }),
    onSuccess: () => {
      setError("");
      setNotice(t("Datos guardados."));
      void queryClient.invalidateQueries({ queryKey: ["my-account"] });
    },
    onError: (err) =>
      fail(err, "No se pudieron guardar tus datos. Inténtalo de nuevo."),
  });

  const logout = useMutation({
    mutationFn: () => api.logoutAccount({ token: token ?? "" }),
    onSettled: () => {
      onTokenChange(null);
      setNotice("");
      setError("");
    },
  });

  const inputClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";

  return (
    <section className="rounded-2xl bg-[var(--space-surface)] px-5 py-5">
      <h3 className="text-lg font-bold">{t("Mi cuenta")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t(
          "Tu cuenta guarda tus datos, tus direcciones y tu historial; tus pedidos se llenan solos.",
        )}
      </p>
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-3 rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
          {notice}
        </p>
      ) : null}

      {account ? (
        <div className="mt-4 space-y-3">
          <p className="rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
            {account.verified
              ? t("Cuenta verificada con tu correo.")
              : t("Cuenta sin verificar.")}
            <span className="block font-normal">{account.email}</span>
          </p>
          {account.welcomeEligible ? (
            <div className="rounded-lg bg-[#fff7e6] px-4 py-3">
              <p className="text-sm font-bold">
                {account.invitedByName
                  ? t(
                      "Fuiste invitado por {name}: tu primer pedido tiene 30% de descuento",
                      { name: account.invitedByName },
                    )
                  : t("Tu primer pedido tiene 30% de descuento")}
              </p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {account.invitedByName
                  ? t(
                      "Es el regalo de tu amigo: 30% de descuento sobre el subtotal en tu primer pedido, automático y sin código: se aplica solo cuando pides.",
                    )
                  : t(
                      "Como acabas de registrarte, tu primer pedido lleva 30% de descuento sobre el subtotal, automático y sin código: se aplica solo cuando pides.",
                    )}
              </p>
            </div>
          ) : null}
          <div>
            <label
              htmlFor="account-name"
              className="text-sm font-semibold"
            >
              {t("Nombre")}
            </label>
            <input
              id="account-name"
              {...FIELDS.updateAccountPreferences.name}
              type="text"
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label
              htmlFor="account-phone"
              className="text-sm font-semibold"
            >
              {t("Teléfono")}
            </label>
            <PhoneInput
              id="account-phone"
              inputProps={{ ...FIELDS.updateAccountPreferences.phone }}
              value={phone}
              onChange={setPhone}
              className="mt-1"
              inputClassName="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={marketing}
              onChange={(event) => setMarketing(event.target.checked)}
              className="mt-1 size-4 shrink-0 accent-black"
            />
            <span>
              {t("Quiero recibir promociones por mensaje de texto (opcional).")}
            </span>
          </label>
          <button
            type="button"
            disabled={savePrefs.isPending}
            onClick={() => {
              setError("");
              setNotice("");
              savePrefs.mutate();
            }}
            className="min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
          >
            {savePrefs.isPending ? t("Guardando…") : t("Guardar datos")}
          </button>
          <button
            type="button"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
            className="min-h-11 w-full rounded-full border border-[var(--border)] px-4 font-semibold disabled:opacity-50"
          >
            {t("Cerrar sesión")}
          </button>
        </div>
      ) : token ? (
        // Hay sesión en este dispositivo: el formulario de entrada
        // NO vuelve a salir mientras la cuenta carga (o si la
        // consulta falla); solo sale cuando no hay sesión o el
        // servidor confirma que el token ya no vale (el efecto de
        // arriba lo limpia y entonces sí aparece el formulario).
        <div className="mt-4">
          {accountQuery.isError ? (
            <>
              <p role="alert" className="rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]">
                {t(
                  "No se pudo revisar tu sesión. Revisa tu conexión e inténtalo de nuevo.",
                )}
              </p>
              <button
                type="button"
                onClick={() => void accountQuery.refetch()}
                className="mt-3 min-h-11 w-full rounded-full border border-[var(--border)] px-4 font-semibold"
              >
                {t("Reintentar")}
              </button>
            </>
          ) : (
            <p className="text-sm text-[var(--dim)]">
              {t("Revisando tu sesión…")}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-4">
          {onOpenRegister ? (
            <div className="mb-4">
              <button
                type="button"
                onClick={onOpenRegister}
                className="min-h-12 w-full rounded-full bg-[#a31621] px-4 font-semibold text-white"
              >
                {t("Crear mi cuenta")}
              </button>
              <p className="mt-3 text-sm font-semibold">
                {t("¿Ya tienes cuenta? Entra con tu correo:")}
              </p>
            </div>
          ) : null}
          <EmailLoginForm
            profileKey={profileKey}
            onAdoptProfileKey={onAdoptProfileKey}
            onAuthenticated={(newToken, _account, isNewAccount) => {
              onTokenChange(newToken);
              setError("");
              setNotice(
                isNewAccount
                  ? t("¡Cuenta creada! Ya entraste.")
                  : t("¡Ya entraste!"),
              );
            }}
          />
        </div>
      )}
    </section>
  );
}

// Moneda del Crédito Mariachi: el mismo glifo en la pastilla del
// encabezado y en la tarjeta de saldo de la pantalla del crédito.
function CreditCoinGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className ?? "h-5 w-5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 6.8v10.4M15.2 9.3c-.6-1-1.8-1.5-3.2-1.5-1.8 0-3.2.9-3.2 2.2 0 3.1 6.4 1.7 6.4 4.1 0 1.3-1.4 2.2-3.2 2.2-1.4 0-2.6-.6-3.2-1.5" />
    </svg>
  );
}

type CreditMovementData = NonNullable<
  ApiResponse<typeof api, "getMyCredit">["credit"]
>["movements"][number];

// La lista de movimientos del libro de crédito (ganado, gastado,
// devoluciones, retiros y ajustes), compartida por el bloque del
// Perfil y por la pantalla «Crédito Mariachi»: fecha, pedido y
// monto con signo, igual en los dos sitios. Los movimientos van
// AGRUPADOS POR MES (cabecera plegable con el mes, el movimiento
// neto del mes y, si el saldo actual viene dado, el saldo al
// cierre de ese mes): el mes más reciente abierto y los demás
// cerrados, para que el historial no llene la pantalla.
function CreditHistoryList({
  movements,
  balance,
}: {
  movements: CreditMovementData[];
  balance?: number;
}) {
  const { t, lang, terr } = useLang();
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
                : t("Ajuste del restaurante");
  // Mes de Montréal (año-mes) de un instante, para agrupar igual
  // que el resto de la app aunque el teléfono esté en otra zona.
  const monthKeyOf = (iso: string): string => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date(iso));
    const get = (type: string) =>
      parts.find((part) => part.type === type)?.value ?? "";
    return get("year") + "-" + get("month");
  };
  const groups: {
    key: string;
    label: string;
    net: number;
    closing: number | null;
    items: CreditMovementData[];
  }[] = [];
  // Se agrupa por clave de mes con un mapa: el historial llega
  // del más nuevo al más viejo, pero dos movimientos del mismo
  // mes podrían venir separados por otro mes si sus registros
  // se crearon en distinto orden; el mapa los junta igual.
  const groupByKey = new Map<string, (typeof groups)[number]>();
  for (const movement of movements) {
    const key = monthKeyOf(movement.createdAt);
    let group = groupByKey.get(key);
    if (!group) {
      const rawLabel = new Date(movement.createdAt).toLocaleDateString(
        localeFor(lang),
        {
          month: "long",
          year: "numeric",
          timeZone: "America/Toronto",
        },
      );
      group = {
        key,
        label: rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1),
        net: 0,
        closing: null,
        items: [],
      };
      groupByKey.set(key, group);
      groups.push(group);
    }
    group.items.push(movement);
    group.net += movement.amount;
  }
  // Del mes más reciente al más viejo, siempre: el orden de
  // llegada de los movimientos no debe cambiar cuál mes se
  // presenta primero (y nace abierto).
  groups.sort((a, b) => (a.key < b.key ? 1 : -1));
  // Saldo al cierre de cada mes: el del mes más reciente es el
  // saldo actual; el de cada mes anterior sale restando los
  // movimientos de los meses más nuevos.
  if (balance != null) {
    let running = balance;
    for (const group of groups) {
      group.closing = running;
      running -= group.net;
    }
  }
  const [openMonths, setOpenMonths] = useState<ReadonlySet<string>>(
    () => new Set(groups[0] ? [groups[0].key] : []),
  );
  const toggleMonth = (key: string) =>
    setOpenMonths((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return (
    <div>
      {groups.map((group) => {
        const open = openMonths.has(group.key);
        return (
          <div
            key={group.key}
            data-testid={"credit-month-" + group.key}
            className="border-b border-[var(--border)]"
          >
            <button
              type="button"
              onClick={() => toggleMonth(group.key)}
              aria-expanded={open}
              className="flex w-full items-center gap-3 py-3 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{group.label}</span>
                <span className="block text-xs text-[var(--dim)]">
                  {group.items.length === 1
                    ? t("1 movimiento")
                    : t("{n} movimientos", { n: group.items.length })}
                  {group.closing != null
                    ? t(" · Saldo al cierre {amount}", {
                        amount: money(group.closing),
                      })
                    : ""}
                </span>
              </span>
              <span
                className={
                  "shrink-0 text-sm font-bold tabular-nums " +
                  (group.net >= 0 ? "text-[#0a6b38]" : "text-[var(--dim)]")
                }
              >
                {group.net >= 0 ? "+" : "−"}
                {money(Math.abs(group.net))}
              </span>
              <span aria-hidden="true" className="shrink-0 text-[var(--dim)]">
                {open ? "▾" : "▸"}
              </span>
            </button>
            {open ? (
              <ul className="divide-y divide-[var(--border)]">
                {group.items.map((movement) => (
                  <li key={movement.id} className="flex gap-3 py-2.5">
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
                      </p>
                      {movement.reason ? (
                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                          {terr(movement.reason)}
                        </p>
                      ) : null}
                    </div>
                    <p
                      className={
                        "shrink-0 text-sm font-bold tabular-nums " +
                        (movement.amount >= 0
                          ? "text-[#0a6b38]"
                          : "text-[var(--dim)]")
                      }
                    >
                      {movement.amount >= 0 ? "+" : "−"}
                      {money(Math.abs(movement.amount))}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

// Pantalla «Crédito Mariachi»: la vitrina del programa para el
// cliente con sesión. Tarjeta roja con su saldo, el ancla que
// traduce el disponible a un platillo real del menú, la
// explicación del 3% en tres pasos, el ejemplo que motiva
// ($50 → $1.50), su historial y el botón para volver a pedir. Se
// abre desde la pastilla del encabezado de Inicio y desde el
// bloque del Perfil. Con saldo en cero también se muestra
// completa: es la pantalla que enseña el programa y dan ganas de
// estrenarlo.
function CreditScreenView({
  token,
  profileKey,
  items,
  onBack,
  onOrderNow,
  onGift,
  onClaim,
  onInvite,
}: {
  token: string;
  profileKey: string;
  items: ApiResponse<typeof api, "getMenu">["items"];
  onBack: () => void;
  onOrderNow: () => void;
  onGift: () => void;
  onClaim: (code: string) => void;
  onInvite: () => void;
}) {
  const { t, tx } = useLang();
  const [claimCode, setClaimCode] = useState("");
  const creditQuery = useQuery({
    queryKey: ["my-credit", token],
    queryFn: () => api.getMyCredit({ token }),
  });
  const credit = creditQuery.data?.credit ?? null;
  // La cuenta misma, para el letrero de «te invitó un amigo»
  // mientras su bienvenida del 30% siga viva.
  const accountQuery = useQuery({
    queryKey: ["my-account", token],
    queryFn: () => api.getMyAccount({ token }),
  });
  const creditAccount = accountQuery.data?.account ?? null;
  const steps = [
    t("Pide como siempre y completa tu pedido, al recoger o a domicilio."),
    t("Ganas el 3% de tus productos, directo a tu saldo, automáticamente."),
    t("Úsalo como dinero en tu próximo pedido, todo o una parte."),
  ];
  // El ancla en comida real: el disponible traducido a un platillo
  // del menú vigente de su sucursal (precio base o la presentación
  // más barata de cada platillo). Si ya le alcanza para algo, el
  // platillo MÁS CARO que cubre; si no, la meta más barata con lo
  // que le falta. Una sola línea, bajo la tarjeta del saldo.
  const anchor = (() => {
    if (!credit || items.length === 0) return null;
    const availableCents = Math.max(0, credit.available);
    const priced = items
      .map((item) => ({
        name: item.name,
        price: Math.min(...item.variants.map((variant) => variant.cents)),
      }))
      .filter((entry) => Number.isFinite(entry.price) && entry.price > 0);
    if (priced.length === 0) return null;
    let bestCovered: { name: string; price: number } | null = null;
    for (const entry of priced) {
      if (
        entry.price <= availableCents &&
        (bestCovered == null || entry.price > bestCovered.price)
      ) {
        bestCovered = entry;
      }
    }
    if (bestCovered) {
      return { kind: "covered" as const, ...bestCovered, missing: 0 };
    }
    let cheapest = priced[0]!;
    for (const entry of priced) {
      if (entry.price < cheapest.price) cheapest = entry;
    }
    return {
      kind: "missing" as const,
      ...cheapest,
      missing: cheapest.price - availableCents,
    };
  })();
  return (
    <main className="customer-main mt-5">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm font-semibold text-[var(--dim)]"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        {t("Volver")}
      </button>
      <h2 className="mt-3 text-2xl font-bold">{t("Crédito Mariachi")}</h2>

      {/* Tarjeta del saldo: el rojo de la marca, con el saldo
          grande, lo disponible para el próximo pedido y el
          «No vence» que quita el miedo a perderlo. */}
      <section
        aria-label={t("Mi Crédito Mariachi")}
        className="mt-4 rounded-2xl bg-[var(--accent)] px-5 py-5 text-white"
      >
        <p className="flex items-center gap-2 text-sm font-semibold text-white/85">
          <CreditCoinGlyph className="h-5 w-5" />
          {t("Mi Crédito Mariachi")}
        </p>
        {credit ? (
          <>
            <p className="mt-2 text-4xl font-bold tabular-nums">
              {money(credit.balance)}
            </p>
            <p className="mt-1.5 text-sm text-white/90">
              {t("Disponible para usar en tu próximo pedido")}:{" "}
              <span className="font-bold">
                {money(Math.max(0, credit.available))}
              </span>
            </p>
            <p className="mt-3 inline-flex rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
              {t("No vence")}
            </p>
          </>
        ) : creditQuery.isError ? (
          <p role="alert" className="mt-3 text-sm font-semibold">
            {t("No se pudo cargar tu crédito. Inténtalo de nuevo.")}
          </p>
        ) : (
          <div
            aria-hidden="true"
            className="mt-3 h-16 animate-pulse rounded-xl bg-white/20"
          />
        )}
      </section>
      {anchor ? (
        <p className="mt-3 rounded-2xl bg-[var(--space-surface)] px-5 py-3.5 text-[15px] font-semibold leading-snug">
          {anchor.kind === "covered"
            ? t("Ya te alcanza para: {name} ({price})", {
                name: tx(anchor.name),
                price: money(anchor.price),
              })
            : t("Te faltan {missing} para: {name} ({price})", {
                missing: money(anchor.missing),
                name: tx(anchor.name),
                price: money(anchor.price),
              })}
        </p>
      ) : null}
      {credit && credit.balance < 0 ? (
        <p className="mt-3 rounded-lg bg-[#fff7e6] px-4 py-3 text-sm font-semibold">
          {t(
            "Tienes un ajuste pendiente: un reembolso retiró crédito que ya habías usado. Tus próximas recompensas lo cubren primero; nunca se te cobra nada.",
          )}
        </p>
      ) : null}
      {credit && credit.available < credit.balance && credit.balance >= 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t(
            "Parte de tu saldo está apartado en un pedido en curso y se libera si el pedido se cancela.",
          )}
        </p>
      ) : null}
      {creditAccount?.invitedByName && creditAccount.welcomeEligible ? (
        <p className="mt-3 rounded-lg bg-[#fff7e6] px-4 py-3 text-sm font-semibold">
          {t("Fuiste invitado por {name}", {
            name: creditAccount.invitedByName,
          })}
          <span className="block font-normal">
            {t(
              "Es el regalo de tu amigo: 30% de descuento sobre el subtotal en tu primer pedido, automático y sin código: se aplica solo cuando pides.",
            )}
          </span>
        </p>
      ) : null}

      {/* Invitar a un amigo: la entrada a la pantalla del programa
          de referidos (código, enlace, estados y ganancias). */}
      <section className="mt-6 rounded-2xl border-2 border-[var(--accent)]/25 bg-[var(--space-surface)] px-5 py-4">
        <h3 className="text-lg font-bold">{t("Invita a un amigo")}</h3>
        <p className="mt-1 text-sm leading-snug text-[var(--dim)]">
          {t(
            "Tu amigo recibe 30% de descuento en su primera orden y tú ganas $5.00 de crédito cuando la complete.",
          )}
        </p>
        <button
          type="button"
          onClick={onInvite}
          className="mt-3 min-h-12 w-full rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
        >
          {t("Invitar a mis amigos")}
        </button>
      </section>

      {/* Regalar crédito: la entrada a la compra de tarjetas de
          regalo digitales y el canje manual por código. */}
      <section className="mt-6 rounded-2xl border-2 border-[var(--accent)]/25 bg-[var(--space-surface)] px-5 py-4">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9Z" />
            <path d="M3 7h18v4H3z" />
            <path d="M12 7v14" />
            <path d="M12 7c-1.5 0-4-.6-4-2.2C8 3.4 9 3 9.8 3c1.4 0 2.2 2 2.2 4Zm0 0c1.5 0 4-.6 4-2.2 0-1.4-1-1.8-1.8-1.8C12.8 3 12 5 12 7Z" />
          </svg>
          {t("Regala Crédito Mariachi")}
        </h3>
        <p className="mt-1 text-sm leading-snug text-[var(--dim)]">
          {t(
            "Mándale crédito a quien quieras: paga en línea y le llega al instante.",
          )}
        </p>
        <button
          type="button"
          onClick={onGift}
          className="mt-3 min-h-12 w-full rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
        >
          {t("Regalar crédito")}
        </button>
        <p className="mt-2 text-center text-xs font-semibold text-[var(--dim)]">
          {t("Sin caducidad")}
        </p>
      </section>

      <section aria-labelledby="credito-canjear" className="mt-6">
        <h3 id="credito-canjear" className="text-lg font-bold">
          {t("Canjear tarjeta de regalo")}
        </h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {t("¿Te regalaron una? Escribe su código:")}
        </p>
        <div className="mt-2 flex gap-2">
          <input
            value={claimCode}
            onChange={(event) =>
              setClaimCode(event.target.value.toUpperCase())
            }
            placeholder={t("Código de la tarjeta")}
            autoCapitalize="characters"
            autoCorrect="off"
            className="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface)] px-4 py-2 font-bold uppercase tracking-widest outline-none focus:ring-2 focus:ring-black"
          />
          <button
            type="button"
            disabled={claimCode.trim().length < 4}
            onClick={() => onClaim(claimCode.trim())}
            className="min-h-12 shrink-0 rounded-full bg-black px-5 font-semibold text-white disabled:opacity-40"
          >
            {t("Canjear")}
          </button>
        </div>
      </section>

      {/* La explicación del programa en tres pasos. */}
      <section aria-labelledby="credito-como-funciona" className="mt-7">
        <h3 id="credito-como-funciona" className="text-lg font-bold">
          {t("¿Cómo funciona el 3%?")}
        </h3>
        <ol className="mt-3 space-y-3.5">
          {steps.map((step, index) => (
            <li key={index} className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-bold text-white">
                {index + 1}
              </span>
              <p className="pt-0.5 text-[15px] leading-snug">{step}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* El ejemplo que motiva: cifras exactas del programa. */}
      <section className="mt-6 rounded-2xl bg-[var(--space-surface)] px-5 py-4">
        <p className="text-[15px] font-semibold leading-snug">
          {t(
            "Un pedido de $50 te deja $1.50 de crédito. Mientras más pides, más crece.",
          )}
        </p>
      </section>

      {/* Su historial: los mismos movimientos del Perfil. */}
      <section aria-labelledby="credito-historial" className="mt-7">
        <h3 id="credito-historial" className="text-lg font-bold">
          {t("Tu historial")}
        </h3>
        {credit ? (
          credit.movements.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">
              {t(
                "Todavía no tienes movimientos. Tu primer crédito llega cuando completes un pedido.",
              )}
            </p>
          ) : (
            <CreditHistoryList movements={credit.movements} balance={credit.balance} />
          )
        ) : (
          <CreamRows className="mt-2" count={3} />
        )}
      </section>

      {/* Las tarjetas que este cliente ha regalado, con su estado
          y sus acciones (reenviar el SMS o compartir el enlace). */}
      <MyGiftCardsList token={token} profileKey={profileKey} />

      <button
        type="button"
        onClick={onOrderNow}
        className="mt-7 min-h-12 w-full rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
      >
        {t("Pedir ahora")}
      </button>
    </main>
  );
}

// ---------- Tarjetas de regalo digitales ----------
//
// Crédito Mariachi que se compra para otra persona. La compra se
// paga con Stripe como cualquier pago de la app (formulario
// incrustado con su respaldo en la página segura), pero NO es un
// pedido: al pagar, la tarjeta queda «activa» y su código/enlace
// es lo que el destinatario canjea en su cuenta.

type GiftCardData =
  Awaited<ReturnType<typeof api.listMyGiftCards>>["cards"][number];

// El enlace de reclamo de una tarjeta: abre la app con
// ?regalo=<code> (la app lo consume y lo retira de la barra de
// direcciones, como los demás enlaces privados).
function giftClaimLink(code: string): string {
  return `${window.location.origin}${window.location.pathname}?regalo=${code}`;
}

// La invitación que llegó por enlace (?invita=CODIGO) se guarda en
// el dispositivo hasta que la cuenta nace: el registro la manda
// junto con la verificación y el servidor liga la cuenta nueva
// con quien la invitó. Solo se guarda para VISITANTES: una cuenta
// que ya existe nunca se liga.
const INVITE_STORAGE_KEY = "mariachi.invita";

function loadPendingInviteCode(): string {
  try {
    return (window.localStorage.getItem(INVITE_STORAGE_KEY) ?? "")
      .trim()
      .toUpperCase();
  } catch {
    return "";
  }
}

function persistPendingInviteCode(code: string): void {
  try {
    window.localStorage.setItem(INVITE_STORAGE_KEY, code);
  } catch {
    // Sin almacenamiento: la invitación solo vive en el enlace.
  }
}

function clearPendingInviteCode(): void {
  try {
    window.localStorage.removeItem(INVITE_STORAGE_KEY);
  } catch {
    // Sin almacenamiento no hay nada que limpiar.
  }
}

function referralLink(code: string): string {
  return `${window.location.origin}${window.location.pathname}?invita=${code}`;
}

// El modo local: el cliente escaneó el QR del restaurante
// (?sucursal=<dirección>&local=1) y YA está ahí. Vive en la
// SESIÓN (sessionStorage): dura mientras dura la visita, no se
// queda pegado al teléfono para siempre. En modo local no hay
// entrega a domicilio: la elección es «Comer aquí» o «Para
// llevar», y la sucursal del QR manda al entrar.
const LOCAL_MODE_KEY = "mariachi.local";

function loadLocalMode(): boolean {
  try {
    return window.sessionStorage.getItem(LOCAL_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

function persistLocalMode(): void {
  try {
    window.sessionStorage.setItem(LOCAL_MODE_KEY, "1");
  } catch {
    // Sin almacenamiento de sesión: el modo local vive en la visita.
  }
}

// Los botones para pasarle la tarjeta a su destinatario cuando el
// comprador la comparte él mismo: compartir del sistema (con el
// texto ya escrito) o copiar el enlace.
function GiftCardShareButtons({
  code,
  amount,
}: {
  code: string;
  amount: number;
}) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  const link = giftClaimLink(code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Sin portapapeles: el código en pantalla sigue sirviendo.
    }
  };
  const share = async () => {
    const text = t(
      "Te regalo {amount} de Crédito Mariachi en El Mariachi. Canjéalo aquí: {link}",
      { amount: money(amount), link },
    );
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        // Compartir cancelado: no se hace nada más.
        return;
      }
    }
    await copy();
  };
  return (
    <div>
      <p className="break-all rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-center text-lg font-bold tracking-[0.2em]">
        {code}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void share()}
          className="min-h-12 rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
        >
          {t("Compartir")}
        </button>
        <button
          type="button"
          onClick={() => void copy()}
          className="min-h-12 rounded-full border border-[var(--border)] px-4 font-semibold"
        >
          {copied ? t("Enlace copiado") : t("Copiar enlace")}
        </button>
      </div>
    </div>
  );
}

// La tarjeta que ve un VISITANTE que llegó por un enlace de
// invitación: nombra a quien lo invitó y lo lleva a crear su
// cuenta (la liga ocurre en el registro). Si el código no es de
// ninguna cuenta, la tarjeta no se muestra y el código guardado se
// descarta en silencio.
function InviteLandingBanner({
  code,
  onCreateAccount,
  onInvalid,
}: {
  code: string;
  onCreateAccount: () => void;
  onInvalid: () => void;
}) {
  const { t } = useLang();
  const check = useQuery({
    queryKey: ["referral-check", code],
    queryFn: () => api.checkReferralCode({ code }),
    enabled: code.length >= 4,
    retry: false,
  });
  const valid = check.isSuccess && check.data.valid;
  useEffect(() => {
    if (check.isSuccess && !check.data.valid) onInvalid();
  }, [check.isSuccess, check.data, onInvalid]);
  if (!valid) return null;
  return (
    <section className="mt-4 rounded-2xl border border-[#a31621]/30 bg-[#fdf3e3] px-4 py-3">
      <p className="font-bold text-[#8a5a00]">
        {t("{name} te invitó a El Mariachi", {
          name: check.data.inviterName ?? "",
        })}
      </p>
      <p className="mt-1 text-sm">
        {t("Crea tu cuenta y tu primer pedido lleva 30% de descuento.")}
      </p>
      <button
        type="button"
        onClick={onCreateAccount}
        className="mt-3 min-h-11 rounded-full bg-[#a31621] px-5 font-semibold text-white"
      >
        {t("Crear mi cuenta")}
      </button>
    </section>
  );
}

// La pantalla «Invita a un amigo»: el código y el enlace personal
// del cliente, las tres formas de compartirlo (SMS, WhatsApp y
// copiar), el cómo funciona en tres pasos, sus números (registrados,
// que ya pidieron y crédito ganado) y la lista de sus amigos con su
// estado. Solo cuentas: un invitado no tiene código.
function ReferralScreenView({
  token,
  onBack,
}: {
  token: string;
  onBack: () => void;
}) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  const referralQuery = useQuery({
    queryKey: ["my-referral", token],
    queryFn: () => api.getMyReferral({ token }),
  });
  const data = referralQuery.data ?? null;
  const link = data ? referralLink(data.code) : "";
  const shareText = data
    ? `${t("Te invito a El Mariachi: crea tu cuenta con mi enlace y tu primer pedido lleva 30% de descuento.")} ${link}`
    : "";
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Sin portapapeles: el enlace en pantalla sigue sirviendo.
    }
  };
  return (
    <div className="mx-auto w-full max-w-xl">
      <button
        type="button"
        onClick={onBack}
        className="min-h-11 rounded-full px-3 text-sm font-semibold underline"
      >
        {t("Volver")}
      </button>
      <h1 className="text-2xl font-bold">{t("Invita a un amigo")}</h1>
      <p className="mt-2 text-sm text-[var(--dim)]">
        {t(
          "Comparte tu enlace o tu código: tu amigo crea su cuenta, su primer pedido lleva 30% de descuento y, cuando lo complete con $15 o más en productos, ganas $5.00 de Crédito Mariachi.",
        )}
      </p>
      {data ? (
        <>
          <section className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--space-surface)] p-4">
            <p className="text-sm font-semibold text-[var(--dim)]">
              {t("Tu código de invitación")}
            </p>
            <p className="mt-1 break-all text-center text-3xl font-bold tracking-[0.2em]">
              {data.code}
            </p>
            <p className="mt-2 break-all rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-center text-sm">
              {link}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <a
                href={`sms:?&body=${encodeURIComponent(shareText)}`}
                className="flex min-h-12 items-center justify-center rounded-full bg-[var(--accent)] px-2 text-center text-sm font-semibold text-white"
              >
                {t("Compartir por SMS")}
              </a>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-12 items-center justify-center rounded-full bg-[#1faa55] px-2 text-center text-sm font-semibold text-white"
              >
                {t("Compartir por WhatsApp")}
              </a>
              <button
                type="button"
                onClick={() => void copyLink()}
                className="min-h-12 rounded-full border border-[var(--border)] px-2 text-sm font-semibold"
              >
                {copied ? t("¡Enlace copiado!") : t("Copiar enlace")}
              </button>
            </div>
          </section>
          <section className="mt-5">
            <h2 className="font-bold">{t("Así funciona:")}</h2>
            <ol className="mt-2 space-y-2 text-sm">
              <li className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#a31621] font-bold text-white">
                  1
                </span>
                <span>{t("Comparte tu enlace o tu código con un amigo.")}</span>
              </li>
              <li className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#a31621] font-bold text-white">
                  2
                </span>
                <span>
                  {t(
                    "Tu amigo crea su cuenta y su primer pedido lleva 30% de descuento.",
                  )}
                </span>
              </li>
              <li className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#a31621] font-bold text-white">
                  3
                </span>
                <span>
                  {t(
                    "Cuando su primer pedido de $15 o más en productos se completa, ganas $5.00 de crédito.",
                  )}
                </span>
              </li>
            </ol>
          </section>
          <section className="mt-5 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[var(--space-surface-alt)] px-2 py-3">
              <p className="text-xl font-bold">{data.stats.registered}</p>
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Amigos registrados")}
              </p>
            </div>
            <div className="rounded-xl bg-[var(--space-surface-alt)] px-2 py-3">
              <p className="text-xl font-bold">{data.stats.ordered}</p>
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Ya pidieron")}
              </p>
            </div>
            <div className="rounded-xl bg-[var(--space-surface-alt)] px-2 py-3">
              <p className="text-xl font-bold">
                {money(data.stats.earnedCents)}
              </p>
              <p className="text-xs font-semibold text-[var(--dim)]">
                {t("Crédito ganado")}
              </p>
            </div>
          </section>
          <section className="mt-5">
            <h2 className="font-bold">{t("Tus invitaciones")}</h2>
            {data.friends.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--dim)]">
                {t(
                  "Todavía no invitas a nadie. Comparte tu enlace y empieza a ganar.",
                )}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)]">
                {data.friends.map((friend, index) => (
                  <li
                    key={`${friend.name}-${friend.boundAt}-${index}`}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <span className="font-semibold">{friend.name}</span>
                    {friend.rewardPaid ? (
                      <span className="rounded-full bg-[#e7f6ec] px-3 py-1 text-xs font-bold text-[#177245]">
                        {t("Ganaste $5")}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[var(--space-surface-alt)] px-3 py-1 text-xs font-bold">
                        {friend.status === "pidio"
                          ? t("Ya pidió")
                          : t("Se registró")}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <div className="mt-5 space-y-3" aria-hidden="true">
          <div className="h-44 animate-pulse rounded-2xl bg-[var(--space-surface-alt)]" />
          <div className="h-24 animate-pulse rounded-2xl bg-[var(--space-surface-alt)]" />
        </div>
      )}
    </div>
  );
}

function giftStatusLabel(
  t: (spanish: string, vars?: Record<string, string | number>) => string,
  status: GiftCardData["status"],
): string {
  if (status === "activa") return t("Activa");
  if (status === "canjeada") return t("Canjeada");
  if (status === "anulada") return t("Anulada");
  return t("Pendiente de pago");
}

// «Tarjetas que regalé»: el seguimiento del comprador dentro de la
// pantalla de Crédito. Cada tarjeta con su estado; reenviar el SMS
// si la entrega fue por SMS, o compartir el enlace si la comparte
// él. Sin tarjetas, la sección no existe.
function MyGiftCardsList({
  token,
  profileKey,
}: {
  token: string | null;
  profileKey: string;
}) {
  const { t, lang } = useLang();
  const queryClient = useQueryClient();
  const cardsQuery = useQuery({
    queryKey: ["my-gift-cards", token ?? "", profileKey],
    queryFn: () =>
      api.listMyGiftCards({ token: token ?? undefined, profileKey }),
  });
  const [resentCode, setResentCode] = useState<string | null>(null);
  const [resendFailed, setResendFailed] = useState(false);
  const resend = useMutation({
    mutationFn: (code: string) =>
      api.resendGiftCardSms({
        code,
        token: token ?? undefined,
        profileKey,
      }),
    onSuccess: (res, code) => {
      setResendFailed(!res.sent);
      if (res.sent) {
        setResentCode(code);
        void queryClient.invalidateQueries({ queryKey: ["my-gift-cards"] });
      }
    },
    onError: () => setResendFailed(true),
  });
  const cards = cardsQuery.data?.cards ?? [];
  if (cardsQuery.isPending || cards.length === 0) return null;
  const dateText = (iso: string) =>
    new Intl.DateTimeFormat(lang === "es" ? "es" : lang === "en" ? "en" : "fr", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  return (
    <section aria-labelledby="credito-regaladas" className="mt-7">
      <h3 id="credito-regaladas" className="text-lg font-bold">
        {t("Tarjetas que regalé")}
      </h3>
      <ul className="mt-3 space-y-3">
        {cards.map((card) => (
          <li
            key={card.id}
            className="rounded-2xl bg-[var(--space-surface)] px-5 py-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-bold tabular-nums">
                  {money(card.amount)}
                </p>
                <p className="text-sm text-[var(--dim)]">
                  {t("Para {name}", { name: card.recipientName })} ·{" "}
                  {dateText(card.createdAt)}
                </p>
              </div>
              <span
                className={
                  card.status === "activa"
                    ? "rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-white"
                    : "rounded-full bg-[var(--space-surface-alt)] px-3 py-1 text-xs font-bold"
                }
              >
                {giftStatusLabel(t, card.status)}
              </span>
            </div>
            {card.status === "activa" && card.delivery === "sms" ? (
              <div className="mt-3">
                <button
                  type="button"
                  disabled={resend.isPending}
                  onClick={() => resend.mutate(card.code)}
                  className="min-h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold disabled:opacity-50"
                >
                  {t("Reenviar SMS")}
                </button>
                {resentCode === card.code ? (
                  <p className="mt-2 text-sm font-semibold">
                    {t("SMS reenviado a {name}.", {
                      name: card.recipientName,
                    })}
                  </p>
                ) : null}
                {resendFailed ? (
                  <p role="alert" className="mt-2 text-sm font-semibold">
                    {t("No se pudo reenviar el SMS. Inténtalo de nuevo.")}
                  </p>
                ) : null}
              </div>
            ) : null}
            {card.status === "activa" && card.delivery === "compartir" ? (
              <div className="mt-3">
                <GiftCardShareButtons code={card.code} amount={card.amount} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

const GIFT_PRESET_CENTS = [2500, 5000, 7500, 10000];

// La compra de la tarjeta de regalo: monto, destinatario, cómo se
// entrega y el pago con Stripe (incrustado, con la página segura
// de respaldo). Al confirmarse el pago, la pantalla de listo trae
// el código y las opciones para compartir.
function GiftPurchaseView({
  token,
  profileKey,
  publishableKey,
  returnBaseUrl,
  onEmbeddedUnavailable,
  onBack,
  onDone,
}: {
  token: string | null;
  profileKey: string;
  publishableKey: string | null;
  returnBaseUrl: string | null;
  onEmbeddedUnavailable: () => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const { t, lang, terr } = useLang();
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState<number | null>(5000);
  const [custom, setCustom] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [delivery, setDelivery] = useState<"sms" | "compartir">("sms");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [formError, setFormError] = useState("");
  const [phase, setPhase] = useState<"form" | "pay" | "confirming" | "done">(
    "form",
  );
  const [card, setCard] = useState<GiftCardData | null>(null);
  const [payError, setPayError] = useState("");
  const [payKey, setPayKey] = useState(0);
  const payRef = useRef<EmbeddedPayFn | null>(null);
  const createdCodeRef = useRef<string | null>(null);
  const confirmingRef = useRef(false);

  const customCents = Math.round((Number(custom.replace(",", ".")) || 0) * 100);
  const amountCents = preset !== null ? preset : customCents;
  const amountValid = amountCents >= 1000 && amountCents <= 25000;

  const formArgs = () => ({
    token: token ?? undefined,
    profileKey,
    amountCents,
    buyerName: buyerName.trim(),
    recipientName: recipientName.trim(),
    delivery,
    recipientPhone: delivery === "sms" ? phone : undefined,
    message: message.trim() || undefined,
    lang,
  });

  // La confirmación con el servidor: la tarjeta solo queda lista
  // cuando Stripe confirma el cargo por el monto exacto. Se
  // reintenta unos segundos (el webhook es el otro camino y llega
  // al mismo lugar sin duplicar).
  const confirmLoop = async (code: string) => {
    if (confirmingRef.current) return;
    confirmingRef.current = true;
    setPhase("confirming");
    try {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        try {
          const res = await api.confirmGiftCardPayment({
            code,
            token: token ?? undefined,
            profileKey,
          });
          setCard(res.card);
          if (res.card.status === "activa" || res.card.status === "canjeada") {
            void queryClient.invalidateQueries({
              queryKey: ["my-gift-cards"],
            });
            setPhase("done");
            return;
          }
        } catch {
          // Se reintenta: la confirmación puede tardar un respiro.
        }
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      setPayError(
        t(
          "Estamos confirmando tu pago. Si ya pagaste, toca «Revisar de nuevo» en un momento.",
        ),
      );
    } finally {
      confirmingRef.current = false;
    }
  };

  const beginPay = () => {
    setFormError("");
    if (!amountValid) {
      setFormError(t("El monto de la tarjeta debe estar entre $10 y $250."));
      return;
    }
    if (!recipientName.trim()) {
      setFormError(t("Escribe el nombre de quien recibe el regalo."));
      return;
    }
    if (delivery === "sms" && !isValidPhoneValue(phone)) {
      setFormError(t("Revisa el teléfono: parece que le faltan dígitos."));
      return;
    }
    setPayError("");
    setPayKey((key) => key + 1);
    setPhase("pay");
  };

  const payNow = async () => {
    setPayError("");
    const handle = payRef.current;
    if (!handle) {
      setPayError(t("El formulario de pago todavía está cargando."));
      return;
    }
    await handle(async () => {
      const res = await api.startGiftCardPayment({
        ...formArgs(),
        saveCard: false,
      });
      createdCodeRef.current = res.card.code;
      setCard(res.card);
      if (!res.clientSecret) {
        throw new Error("La tarjeta no trajo su clave de pago.");
      }
      return { clientSecret: res.clientSecret };
    });
    // El resultado llega por onPaid → confirmLoop; si el cargo no
    // pasa, el propio formulario enseña el error de Stripe y deja
    // corregir la tarjeta sin salir de la pantalla.
  };

  const goHosted = async () => {
    setPayError("");
    try {
      const res = await api.createGiftCardCheckout(formArgs());
      window.location.assign(res.checkoutUrl);
    } catch (err) {
      setPayError(
        err instanceof Error
          ? terr(err.message)
          : t("No se pudo abrir la página segura de pago."),
      );
    }
  };

  return (
    <main className="customer-main mt-5">
      <button
        type="button"
        onClick={phase === "pay" ? () => setPhase("form") : onBack}
        className="flex items-center gap-1 text-sm font-semibold text-[var(--dim)]"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        {t("Volver")}
      </button>
      <h2 className="mt-3 text-2xl font-bold">{t("Regala Crédito Mariachi")}</h2>

      {phase === "done" && card ? (
        <section className="mt-5 rounded-2xl bg-[var(--space-surface)] px-5 py-5">
          <p className="text-lg font-bold">
            {t("¡Listo! {name} ya tiene su regalo.", {
              name: card.recipientName,
            })}
          </p>
          <p className="mt-1 text-3xl font-bold tabular-nums">
            {money(card.amount)}
          </p>
          {card.delivery === "sms" && card.smsSent ? (
            <p className="mt-2 text-sm leading-snug">
              {t("Ya le mandamos el SMS a {name} con el enlace para canjearla.", {
                name: card.recipientName,
              })}
            </p>
          ) : card.delivery === "sms" ? (
            <>
              <p className="mt-2 text-sm leading-snug">
                {t(
                  "No pudimos confirmar el envío del SMS. Compártele el enlace tú mismo para que no se pierda:",
                )}
              </p>
              <div className="mt-3">
                <GiftCardShareButtons code={card.code} amount={card.amount} />
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm leading-snug">
                {t("Pásale el código o el enlace: con eso canjea su crédito.")}
              </p>
              <div className="mt-3">
                <GiftCardShareButtons code={card.code} amount={card.amount} />
              </div>
            </>
          )}
          <p className="mt-4 inline-flex rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-white">
            {t("Sin caducidad")}
          </p>
          <button
            type="button"
            onClick={onDone}
            className="mt-4 min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white"
          >
            {token ? t("Volver a mi crédito") : t("Volver al menú")}
          </button>
        </section>
      ) : phase === "confirming" ? (
        <section className="mt-5 rounded-2xl bg-[var(--space-surface)] px-5 py-5">
          <div aria-hidden="true" className="h-6 w-2/3 animate-pulse rounded bg-[var(--space-surface-alt)]" />
          <p className="mt-3 font-semibold">{t("Confirmando tu pago…")}</p>
          {payError ? (
            <>
              <p role="alert" className="mt-2 text-sm font-semibold">
                {payError}
              </p>
              <button
                type="button"
                onClick={() => {
                  const code = createdCodeRef.current ?? card?.code;
                  if (code) void confirmLoop(code);
                }}
                className="mt-3 min-h-12 w-full rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
              >
                {t("Revisar de nuevo")}
              </button>
            </>
          ) : null}
        </section>
      ) : phase === "pay" ? (
        <section className="mt-5">
          <div className="rounded-2xl bg-[var(--space-surface)] px-5 py-4">
            <p className="font-bold">
              {t("Tarjeta de regalo de {amount} para {name}", {
                amount: money(amountCents),
                name: recipientName.trim(),
              })}
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {delivery === "sms"
                ? t("Le llega por SMS en cuanto se confirme el pago.")
                : t("Al pagar recibes el código para compartirlo tú.")}
            </p>
          </div>
          {publishableKey ? (
            <>
              <div className="mt-4">
                <EmbeddedPaymentSection
                  key={payKey}
                  publishableKey={publishableKey}
                  returnBaseUrl={returnBaseUrl ?? undefined}
                  amountCents={amountCents}
                  lang={lang}
                  payRef={payRef}
                  onPaid={() => {
                    const code = createdCodeRef.current;
                    if (code) void confirmLoop(code);
                  }}
                  onPhase={() => {}}
                  onUnavailable={onEmbeddedUnavailable}
                  onFallback={() => void goHosted()}
                />
              </div>
              {payError ? (
                <p role="alert" className="mt-3 text-sm font-semibold">
                  {payError}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => void payNow()}
                className="mt-4 min-h-12 w-full rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
              >
                {t("Pagar y regalar {amount}", { amount: money(amountCents) })}
              </button>
            </>
          ) : (
            <>
              {payError ? (
                <p role="alert" className="mt-3 text-sm font-semibold">
                  {payError}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => void goHosted()}
                className="mt-4 min-h-12 w-full rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
              >
                {t("Pagar y regalar {amount}", { amount: money(amountCents) })}
              </button>
            </>
          )}
        </section>
      ) : (
        <section className="mt-5">
          <h3 className="text-lg font-bold">{t("Elige el monto")}</h3>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {GIFT_PRESET_CENTS.map((cents) => (
              <button
                key={cents}
                type="button"
                onClick={() => setPreset(cents)}
                className={
                  preset === cents
                    ? "min-h-12 rounded-xl bg-[var(--accent)] font-bold text-white"
                    : "min-h-12 rounded-xl bg-[var(--space-surface)] font-bold"
                }
              >
                {money(cents)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPreset(null)}
            className={
              preset === null
                ? "mt-2 min-h-11 w-full rounded-xl border-2 border-[var(--accent)] font-semibold"
                : "mt-2 min-h-11 w-full rounded-xl border border-[var(--border)] font-semibold"
            }
          >
            {t("Otro monto")}
          </button>
          {preset === null ? (
            <div className="mt-2">
              <label htmlFor="regalo-monto" className="text-sm font-semibold">
                {t("Monto entre $10 y $250")}
              </label>
              <input
                id="regalo-monto"
                value={custom}
                onChange={(event) => setCustom(event.target.value)}
                inputMode="decimal"
                placeholder="40"
                className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface)] px-4 py-2 text-lg font-bold outline-none focus:ring-2 focus:ring-black"
              />
            </div>
          ) : null}

          <div className="mt-5">
            <label htmlFor="regalo-para" className="text-sm font-semibold">
              {t("¿Para quién es?")}
            </label>
            <input
              id="regalo-para"
              value={recipientName}
              onChange={(event) => setRecipientName(event.target.value)}
              placeholder={t("Nombre de quien recibe")}
              className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>

          <fieldset className="mt-5">
            <legend className="text-sm font-semibold">
              {t("¿Cómo se lo entregamos?")}
            </legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDelivery("sms")}
                className={
                  delivery === "sms"
                    ? "min-h-12 rounded-xl border-2 border-[var(--accent)] px-3 font-semibold"
                    : "min-h-12 rounded-xl border border-[var(--border)] px-3 font-semibold"
                }
              >
                {t("SMS al destinatario")}
              </button>
              <button
                type="button"
                onClick={() => setDelivery("compartir")}
                className={
                  delivery === "compartir"
                    ? "min-h-12 rounded-xl border-2 border-[var(--accent)] px-3 font-semibold"
                    : "min-h-12 rounded-xl border border-[var(--border)] px-3 font-semibold"
                }
              >
                {t("Lo comparto yo")}
              </button>
            </div>
          </fieldset>

          {delivery === "sms" ? (
            <div className="mt-4">
              <label htmlFor="regalo-telefono" className="text-sm font-semibold">
                {t("Teléfono de quien recibe")}
              </label>
              <PhoneInput
                id="regalo-telefono"
                value={phone}
                onChange={setPhone}
                className="mt-1"
                inputClassName="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
              />
            </div>
          ) : null}

          <div className="mt-4">
            <label htmlFor="regalo-de" className="text-sm font-semibold">
              {t("¿De parte de quién?")}
            </label>
            <input
              id="regalo-de"
              value={buyerName}
              onChange={(event) => setBuyerName(event.target.value)}
              placeholder={t("Tu nombre (opcional)")}
              className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>

          <div className="mt-4">
            <label htmlFor="regalo-mensaje" className="text-sm font-semibold">
              {t("Mensaje personal (opcional)")}
            </label>
            <textarea
              id="regalo-mensaje"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={300}
              rows={2}
              placeholder={t("Ej.: ¡Feliz cumpleaños!")}
              className="mt-1 w-full rounded-lg bg-[var(--space-surface)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>

          {formError ? (
            <p role="alert" className="mt-3 text-sm font-semibold">
              {formError}
            </p>
          ) : null}
          <button
            type="button"
            onClick={beginPay}
            className="mt-5 min-h-12 w-full rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
          >
            {t("Continuar al pago")}
          </button>
          <p className="mt-2 text-center text-xs font-semibold text-[var(--dim)]">
            {t("Sin caducidad")}
          </p>
        </section>
      )}
    </main>
  );
}

// La pantalla de canje: llega por el enlace ?regalo=<code> o
// escribiendo el código en la pantalla de Crédito. Enseña la
// tarjeta (de parte de quién, el monto, el mensaje) y el canje
// exige cuenta: el invitado entra ahí mismo y el canje se
// completa solo en cuanto entra.
function GiftClaimView({
  initialCode,
  token,
  profileKey,
  onAdoptProfileKey,
  onAuthenticated,
  onBack,
  onGoCredit,
  onGoMenu,
}: {
  initialCode: string;
  token: string | null;
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  onAuthenticated: (token: string) => void;
  onBack: () => void;
  onGoCredit: () => void;
  onGoMenu: () => void;
}) {
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [input, setInput] = useState(initialCode);
  const [activeCode, setActiveCode] = useState(initialCode.toUpperCase());
  const previewQuery = useQuery({
    queryKey: ["gift-card-preview", activeCode],
    queryFn: () => api.getGiftCard({ code: activeCode }),
    enabled: activeCode.trim().length >= 4,
  });
  const preview = previewQuery.data?.preview ?? null;
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState("");
  const [claimed, setClaimed] = useState<{
    amount: number;
    balance: number;
  } | null>(null);
  const justLoggedInRef = useRef(false);

  const doClaim = useCallback(
    async (withToken: string) => {
      setClaiming(true);
      setClaimError("");
      try {
        const res = await api.claimGiftCard({
          code: activeCode,
          token: withToken,
        });
        setClaimed({ amount: res.card.amount, balance: res.balance });
        void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
        void queryClient.invalidateQueries({
          queryKey: ["my-gift-cards"],
        });
      } catch (err) {
        setClaimError(
          err instanceof Error
            ? terr(err.message)
            : t("No se pudo canjear la tarjeta."),
        );
      } finally {
        setClaiming(false);
      }
    },
    [activeCode, queryClient, t, terr],
  );

  // Si el cliente entró a su cuenta desde esta pantalla, el canje
  // se completa solo (no tiene que tocar nada más).
  useEffect(() => {
    if (
      token &&
      justLoggedInRef.current &&
      preview?.status === "activa" &&
      !claimed &&
      !claiming
    ) {
      justLoggedInRef.current = false;
      void doClaim(token);
    }
  }, [token, preview, claimed, claiming, doClaim]);

  const search = () => {
    setClaimed(null);
    setClaimError("");
    setActiveCode(input.trim().toUpperCase());
  };

  return (
    <main className="customer-main mt-5">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm font-semibold text-[var(--dim)]"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        {t("Volver")}
      </button>
      <h2 className="mt-3 text-2xl font-bold">{t("Tarjeta de regalo")}</h2>

      {claimed ? (
        <section className="mt-5 rounded-2xl bg-[var(--accent)] px-5 py-5 text-white">
          <p className="text-xl font-bold">{t("¡Ya es tuyo!")}</p>
          <p className="mt-2 text-[15px] leading-snug">
            {t("Se sumaron {amount} a tu Crédito Mariachi.", {
              amount: money(claimed.amount),
            })}
          </p>
          <p className="mt-1 text-[15px] leading-snug">
            {t("Tu saldo ahora es {balance}.", {
              balance: money(claimed.balance),
            })}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onGoCredit}
              className="min-h-12 rounded-full bg-white px-4 font-semibold text-[var(--accent)]"
            >
              {t("Ver mi Crédito Mariachi")}
            </button>
            <button
              type="button"
              onClick={onGoMenu}
              className="min-h-12 rounded-full border border-white/60 px-4 font-semibold text-white"
            >
              {t("Ir al menú")}
            </button>
          </div>
        </section>
      ) : activeCode.trim().length < 4 ? (
        <section className="mt-5">
          <p className="text-sm text-[var(--dim)]">
            {t("Escribe el código de tu tarjeta:")}
          </p>
          <div className="mt-2 flex gap-2">
            <input
              value={input}
              onChange={(event) => setInput(event.target.value.toUpperCase())}
              placeholder={t("Código de la tarjeta")}
              autoCapitalize="characters"
              autoCorrect="off"
              className="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface)] px-4 py-2 font-bold uppercase tracking-widest outline-none focus:ring-2 focus:ring-black"
            />
            <button
              type="button"
              disabled={input.trim().length < 4}
              onClick={search}
              className="min-h-12 shrink-0 rounded-full bg-black px-5 font-semibold text-white disabled:opacity-40"
            >
              {t("Buscar")}
            </button>
          </div>
        </section>
      ) : previewQuery.isPending ? (
        <div aria-hidden="true" className="mt-5 h-44 animate-pulse rounded-2xl bg-[var(--space-surface)]" />
      ) : !preview ? (
        <section className="mt-5">
          <p role="alert" className="rounded-2xl bg-[var(--space-surface)] px-5 py-4 font-semibold">
            {t("No encontramos ninguna tarjeta con ese código.")}
          </p>
          <div className="mt-3 flex gap-2">
            <input
              value={input}
              onChange={(event) => setInput(event.target.value.toUpperCase())}
              placeholder={t("Código de la tarjeta")}
              autoCapitalize="characters"
              autoCorrect="off"
              className="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface)] px-4 py-2 font-bold uppercase tracking-widest outline-none focus:ring-2 focus:ring-black"
            />
            <button
              type="button"
              disabled={input.trim().length < 4}
              onClick={search}
              className="min-h-12 shrink-0 rounded-full bg-black px-5 font-semibold text-white disabled:opacity-40"
            >
              {t("Buscar")}
            </button>
          </div>
        </section>
      ) : preview.status !== "activa" ? (
        <p role="alert" className="mt-5 rounded-2xl bg-[var(--space-surface)] px-5 py-4 font-semibold">
          {preview.status === "canjeada"
            ? t("Esa tarjeta ya fue canjeada.")
            : preview.status === "anulada"
              ? t("Esa tarjeta fue anulada.")
              : t(
                  "Esta tarjeta todavía se está activando. Vuelve en unos minutos con el mismo enlace.",
                )}
        </p>
      ) : (
        <section className="mt-5">
          <div className="rounded-2xl bg-[var(--accent)] px-5 py-5 text-white">
            <p className="text-sm font-semibold text-white/85">
              {t("Te regalaron Crédito Mariachi")}
            </p>
            <p className="mt-2 text-4xl font-bold tabular-nums">
              {money(preview.amount)}
            </p>
            {preview.buyerName ? (
              <p className="mt-2 text-[15px]">
                {t("De parte de {name}", { name: preview.buyerName })}
              </p>
            ) : null}
            {preview.recipientName ? (
              <p className="text-[15px]">
                {t("Para {name}", { name: preview.recipientName })}
              </p>
            ) : null}
            {preview.message ? (
              <p className="mt-3 rounded-xl bg-white/15 px-4 py-3 text-[15px] italic leading-snug">
                «{preview.message}»
              </p>
            ) : null}
            <p className="mt-3 inline-flex rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
              {t("Sin caducidad")}
            </p>
          </div>
          {token ? (
            <div className="mt-4">
              {claimError ? (
                <p role="alert" className="mb-3 text-sm font-semibold">
                  {claimError}
                </p>
              ) : null}
              <button
                type="button"
                disabled={claiming}
                onClick={() => void doClaim(token)}
                className="min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
              >
                {t("Canjear en mi cuenta")}
              </button>
            </div>
          ) : (
            <div className="mt-4">
              <p className="font-semibold">
                {t("Entra a tu cuenta para canjearla")}
              </p>
              <p className="mt-1 text-sm leading-snug text-[var(--dim)]">
                {t(
                  "El crédito vive en tu cuenta: entra o crea la tuya y la tarjeta se canjea sola.",
                )}
              </p>
              {claimError ? (
                <p role="alert" className="mt-2 text-sm font-semibold">
                  {claimError}
                </p>
              ) : null}
              <div className="mt-3">
                <EmailLoginForm
                  profileKey={profileKey}
                  onAdoptProfileKey={onAdoptProfileKey}
                  onAuthenticated={(newToken) => {
                    justLoggedInRef.current = true;
                    onAuthenticated(newToken);
                  }}
                />
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

// Enlace privado de un pedido: la clave del pedido ES el acceso, así
// que el cliente puede guardarlo o compartirlo desde cualquier
// teléfono sin cuenta.
function OrderPrivateLinkCard({ orderKey }: { orderKey: string }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!orderKey) return null;
  const link = `${window.location.origin}${window.location.pathname}?pedido=${orderKey}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <section className="mt-6 rounded-2xl bg-[var(--space-surface)] px-5 py-5">
      <h4 className="font-bold">{t("Guarda tu enlace privado")}</h4>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t(
          "Con este enlace consultas tu pedido desde cualquier teléfono. Guárdalo o compártelo solo con quien tú quieras.",
        )}
      </p>
      <p className="mt-2 break-all rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-xs">
        {link}
      </p>
      <button
        type="button"
        onClick={() => void copy()}
        className="mt-3 min-h-11 w-full rounded-full bg-black px-4 font-semibold text-white"
      >
        {copied ? t("¡Enlace copiado!") : t("Copiar mi enlace privado")}
      </button>
      {failed ? (
        <p
          role="alert"
          className="mt-2 text-sm font-semibold text-[#a31621]"
        >
          {t("No se pudo copiar. Mantén presionado el enlace para copiarlo.")}
        </p>
      ) : null}
    </section>
  );
}

// Oferta «crea tu cuenta» tras comprar como invitado: el código va al
// correo que escribió (o al que escriba ahora) y, al verificarlo, la
// cuenta nace con el nombre, el teléfono y la dirección del pedido y
// el pedido queda ligado a su historial.
function GuestAccountOffer({
  order,
  orderKey,
  profileKey,
  onAdoptProfileKey,
  guestEmail,
  onAccountSession,
  onOpenRegister,
}: {
  order: { name: string; phone: string };
  orderKey: string;
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  guestEmail: string;
  onAccountSession: (token: string | null) => void;
  // Abre el registro completo (con los datos de este pedido ya
  // escritos y el pedido listo para ligarse solo).
  onOpenRegister?: () => void;
}) {
  const { t, terr } = useLang();
  const queryClient = useQueryClient();
  const [done, setDone] = useState(false);
  const [linkError, setLinkError] = useState("");

  if (done) {
    return (
      <section className="mt-6 rounded-2xl bg-[#e6f7ee] px-5 py-5">
        <p className="font-semibold text-[#0a6b38]">
          {t("¡Listo! Tu pedido ya está en tu historial.")}
        </p>
      </section>
    );
  }
  return (
    <section className="mt-6 rounded-2xl bg-[var(--space-surface)] px-5 py-5">
      <h4 className="font-bold">{t("Crea tu cuenta y guarda tus datos")}</h4>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t(
          "Este pedido queda en tu historial y tus próximos pedidos se llenan solos: nombre, teléfono y dirección ya están escritos.",
        )}
      </p>
      {onOpenRegister ? (
        <button
          type="button"
          onClick={onOpenRegister}
          className="mt-3 min-h-12 w-full rounded-full bg-[#a31621] px-4 font-semibold text-white"
        >
          {t("Crear mi cuenta")}
        </button>
      ) : null}
      <div className="mt-3">
        <EmailLoginForm
          profileKey={profileKey}
          onAdoptProfileKey={onAdoptProfileKey}
          prefillName={order.name}
          prefillPhone={order.phone}
          initialEmail={guestEmail || undefined}
          onAuthenticated={(token) => {
            onAccountSession(token);
            void api
              .linkGuestOrder({ token, orderKey })
              .then(() => {
                setDone(true);
                void queryClient.invalidateQueries({
                  queryKey: ["account-orders"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["my-orders"],
                });
              })
              .catch((err: unknown) => {
                setLinkError(
                  err instanceof Error
                    ? terr(err.message)
                    : t("No encontramos ese pedido."),
                );
              });
          }}
        />
      </div>
      {linkError ? (
        <p
          role="alert"
          className="mt-2 text-sm font-semibold text-[#a31621]"
        >
          {linkError}
        </p>
      ) : null}
    </section>
  );
}

// ---------- Perfil del cliente: índice ordenado y sus pantallas ----------
//
// El Perfil ya no es un pergamino infinito con todo mezclado y
// repetido (el formulario de datos salía dos veces, el saldo del
// crédito dos veces, el historial y los favoritos incrustados):
// ahora es un ÍNDICE por grupos, como las apps de ajustes — cada
// renglón abre su propia pantalla y cada cosa vive en un solo
// lugar. El historial de pedidos vive en «Pedidos», el detalle del
// crédito en su pantalla, y la configuración de verdad (idioma,
// avisos y preferencias de pedido) tiene su propia casa.

type ProfileSection =
  | "index"
  | "datos"
  | "favoritos"
  | "billetera"
  | "direcciones"
  | "config"
  | "ayuda"
  | "instalar";

// Iconos de los renglones del índice (el mismo trazo del sistema).
const profileIconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const ProfileIcons = {
  user: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-3.6 4.5-5.4 8-5.4s6.5 1.8 8 5.4" />
    </svg>
  ),
  users: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <circle cx="9" cy="8.5" r="3.4" />
      <path d="M2.8 20c1.2-3 3.4-4.5 6.2-4.5s5 1.5 6.2 4.5" />
      <path d="M15.6 5.4a3.4 3.4 0 0 1 0 6.2M17.8 15.9c1.7.7 2.9 2 3.6 4.1" />
    </svg>
  ),
  receipt: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21z" />
      <path d="M9 8h6M9 12h6" />
    </svg>
  ),
  wallet: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" />
      <path d="M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z" />
      <circle cx="16.5" cy="14" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  ),
  pin: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11z" />
      <circle cx="12" cy="10" r="2.6" />
    </svg>
  ),
  gear: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" />
    </svg>
  ),
  help: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.3A2.6 2.6 0 0 1 12 7.5c1.4 0 2.5 1 2.5 2.3 0 1.7-2.4 2-2.4 3.4" />
      <circle cx="12" cy="17" r="0.6" fill="currentColor" />
    </svg>
  ),
  download: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M12 3v11M7 10l5 5 5-5" />
      <path d="M4 19h16" />
    </svg>
  ),
  phone: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />
    </svg>
  ),
  mail: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </svg>
  ),
  doc: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4M10 12h5M10 16h5" />
    </svg>
  ),
  shield: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  ),
  trash: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
    </svg>
  ),
  chat: (
    <svg aria-hidden="true" className="h-5 w-5" {...profileIconProps}>
      <path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z" />
      <path d="M8.5 11h7M8.5 14h4" />
    </svg>
  ),
};

// Un renglón del índice: icono en círculo, etiqueta, valor breve
// opcional y flecha. Toda la fila es el botón.
function ProfileRow({
  icon,
  label,
  value,
  onClick,
  danger = false,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left"
    >
      <span
        aria-hidden="true"
        className={
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full " +
          (danger
            ? "bg-[#fdeceb] text-[#a31621]"
            : "bg-[var(--space-surface-alt)]")
        }
      >
        {icon}
      </span>
      <span
        className={
          "min-w-0 flex-1 whitespace-nowrap font-semibold " +
          (danger ? "text-[#a31621]" : "")
        }
      >
        {label}
      </span>
      {value ? (
        <span className="min-w-0 max-w-40 truncate text-sm text-[var(--dim)]">
          {value}
        </span>
      ) : null}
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
        <path d="M9 6l6 6-6 6" />
      </svg>
    </button>
  );
}

// Un interruptor de Configuración (avisos): grande, claro y con su
// explicación al lado.
function PrefToggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{label}</p>
        <p className="mt-0.5 text-sm text-[var(--dim)]">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={
          "relative h-8 w-14 shrink-0 rounded-full transition-colors " +
          (checked ? "bg-[var(--accent)]" : "bg-black/25")
        }
      >
        <span
          aria-hidden="true"
          className={
            "absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-[left] " +
            (checked ? "left-7" : "left-1")
          }
        />
      </button>
    </div>
  );
}

// Una opción elegible de Configuración (sucursal, modo, propina):
// pastillas en fila, la elegida en negro como en el resto de la app.
function PrefChips({
  options,
  selected,
  onSelect,
}: {
  options: { value: string; label: string }[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={selected === option.value}
          onClick={() => onSelect(option.value)}
          className={
            "min-h-10 rounded-full px-4 text-sm font-semibold " +
            (selected === option.value
              ? "bg-black text-white"
              : "bg-[var(--space-surface-alt)]")
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ProfileView({
  profileKey,
  wallet,
  walletLoading,
  favorites,
  menu,
  percentPromoFor,
  onOpenDish,
  onToggleFavorite,
  onShareDish,
  onOpenOrders,
  savedAddresses,
  onManageAddresses,
  onSavedAddressesChange,
  onRemoveSavedAddress,
  prefs,
  onPrefsChange,
  branches,
  branch,
  fulfillment,
  onAdoptProfileKey,
  accountToken,
  onAccountTokenChange,
  onOpenCredit,
  onOpenReferral,
  onOpenRegister,
}: {
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  accountToken: string | null;
  onAccountTokenChange: (token: string | null) => void;
  onOpenCredit: () => void;
  onOpenReferral: () => void;
  onOpenRegister: () => void;
  wallet: WalletData | null;
  walletLoading: boolean;
  favorites: { item: MenuItemData; index: number }[];
  menu: MenuEntry[];
  percentPromoFor: (itemKey: string) => PublicPromotionData | null;
  onOpenDish: (index: number) => void;
  onToggleFavorite: (key: string) => void;
  onShareDish: (item: MenuItemData, index: number) => void;
  onOpenOrders: () => void;
  savedAddresses: CustomerLocation[];
  onManageAddresses: () => void;
  onSavedAddressesChange: (next: CustomerLocation[]) => void;
  onRemoveSavedAddress: (target: CustomerLocation) => void;
  prefs: DevicePrefs;
  onPrefsChange: (partial: Partial<DevicePrefs>) => void;
  branches: readonly string[];
  // Sucursal y modalidad actuales: para tachar el precio normal
  // cuando la promoción del artículo (Etapa 3) está vigente.
  branch?: string;
  fulfillment?: string;
}) {
  const { t, tx, terr, lang, setLang } = useLang();
  const queryClient = useQueryClient();
  const [section, setSection] = useState<ProfileSection>("index");
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formReady, setFormReady] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState("");
  const [setupLink, setSetupLink] = useState<{
    url: string;
    livemode: boolean;
  } | null>(null);
  const [walletError, setWalletError] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(
    null,
  );
  const [legalTab, setLegalTab] = useState<"terms" | "privacy" | null>(
    null,
  );
  // Datos de la CUENTA (distintos de los del dispositivo): su
  // propio formulario en «Datos personales», guardado una sola vez.
  const [acctName, setAcctName] = useState("");
  const [acctPhone, setAcctPhone] = useState("");
  const [acctNotice, setAcctNotice] = useState("");
  const [acctError, setAcctError] = useState("");
  // Eliminar la cuenta pide dos confirmaciones seguidas.
  const [deleteStage, setDeleteStage] = useState<0 | 1>(0);
  const [deleteError, setDeleteError] = useState("");
  // ¿Ya corre como app instalada? Entonces el renglón de instalar
  // no sale: ya está en su pantalla de inicio.
  const [isStandalone] = useState<boolean>(() => {
    try {
      return (
        window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as unknown as { standalone?: boolean })
          .standalone === true
      );
    } catch {
      return false;
    }
  });

  // Al cambiar de pantalla interna, la vista empieza arriba.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [section]);

  // La cuenta de este dispositivo (si hay sesión): la misma consulta
  // que usa el panel «Mi cuenta» — comparten caché. De ella salen el
  // encabezado (nombre, correo y foto) y el estado invitado.
  const accountQuery = useQuery({
    queryKey: ["my-account", accountToken],
    queryFn: () => api.getMyAccount({ token: accountToken ?? "" }),
    enabled: accountToken != null,
  });
  const account = accountQuery.data?.account ?? null;
  // Hay token pero la cuenta aún no resolvió: la sesión se está
  // revisando y el encabezado no enseña ni invitado ni identidad.
  const sessionChecking =
    accountToken != null && account == null && !accountQuery.isSuccess;

  // Token que el servidor ya no reconoce (cuenta borrada en otro
  // teléfono, sesión vencida): se limpia sin ruido, igual que hacía
  // el panel «Mi cuenta», para que la entrada vuelva a salir.
  useEffect(() => {
    if (
      accountToken &&
      accountQuery.isSuccess &&
      !accountQuery.data.account
    ) {
      onAccountTokenChange(null);
    }
  }, [
    accountToken,
    accountQuery.isSuccess,
    accountQuery.data,
    onAccountTokenChange,
  ]);

  // El saldo del crédito para la pastilla del encabezado: la misma
  // consulta de la pantalla «Crédito Mariachi» (caché compartida).
  const creditQuery = useQuery({
    queryKey: ["my-credit", accountToken],
    queryFn: () => api.getMyCredit({ token: accountToken ?? "" }),
    enabled: accountToken != null && account != null,
  });
  const creditBalance = creditQuery.data?.credit?.balance ?? null;

  // El formulario de la cuenta se llena con sus datos guardados.
  useEffect(() => {
    if (account) {
      setAcctName(account.name);
      setAcctPhone(account.phone);
    }
  }, [account]);

  // Foto de perfil de la cuenta: se sube como las fotos del menú
  // (base64) y el servidor la guarda como archivo del cliente.
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [photoError, setPhotoError] = useState("");
  const [photoNotice, setPhotoNotice] = useState("");
  const setPhoto = useMutation({
    mutationFn: async (file: File) => {
      const { dataBase64, mimeType } = await fileToBase64(file);
      return api.setAccountPhoto({
        token: accountToken ?? "",
        image: { dataBase64, mimeType },
      });
    },
    onSuccess: () => {
      setPhotoError("");
      setPhotoNotice(t("Foto guardada."));
      void queryClient.invalidateQueries({ queryKey: ["my-account"] });
    },
    onError: (error) => {
      setPhotoNotice("");
      setPhotoError(
        error instanceof Error
          ? terr(error.message)
          : t("No se pudo guardar la foto. Inténtalo de nuevo."),
      );
    },
  });

  // El formulario del dispositivo se llena con los datos guardados
  // en cuanto la billetera carga; después manda lo que el cliente
  // escriba.
  useEffect(() => {
    if (wallet && !formReady) {
      setFormName(wallet.name);
      setFormPhone(wallet.phone);
      setFormEmail(wallet.email ?? "");
      setFormReady(true);
    }
  }, [wallet, formReady]);

  const refreshWallet = (data: WalletData) => {
    queryClient.setQueryData(["wallet", profileKey], data);
  };

  const saveProfile = useMutation({
    mutationFn: (args: { name: string; phone: string; email: string }) =>
      api.saveCustomerProfile({
        profileKey,
        name: args.name,
        phone: args.phone,
        email: args.email || undefined,
      }),
    onSuccess: (data) => {
      refreshWallet(data);
      setProfileError("");
      setProfileMessage(
        t("Datos guardados. Tus próximos pedidos se llenan solos."),
      );
    },
    onError: (error) => {
      setProfileMessage("");
      setProfileError(
        error instanceof Error
          ? terr(error.message)
          : t("No se pudieron guardar tus datos. Inténtalo de nuevo."),
      );
    },
  });

  // Guardar los datos DE LA CUENTA: el consentimiento de
  // promociones viaja intacto (vive en Configuración → Avisos y
  // este formulario ya no lo toca).
  const saveAccount = useMutation({
    mutationFn: () =>
      api.updateAccountPreferences({
        token: accountToken ?? "",
        name: acctName.trim(),
        phone: acctPhone.trim(),
        marketingConsent: account?.marketingConsent ?? false,
      }),
    onSuccess: () => {
      setAcctError("");
      setAcctNotice(t("Datos guardados."));
      void queryClient.invalidateQueries({ queryKey: ["my-account"] });
    },
    onError: (error) => {
      setAcctNotice("");
      setAcctError(
        error instanceof Error
          ? terr(error.message)
          : t("No se pudieron guardar tus datos. Inténtalo de nuevo."),
      );
    },
  });

  const logout = useMutation({
    mutationFn: () => api.logoutAccount({ token: accountToken ?? "" }),
    onSettled: () => {
      onAccountTokenChange(null);
      setSection("index");
    },
  });

  const deleteAccount = useMutation({
    mutationFn: () => api.deleteMyAccount({ token: accountToken ?? "" }),
    onSuccess: () => {
      // La App suelta la sesión y limpia lo de la cuenta en este
      // dispositivo (el mismo camino que cerrar sesión): el
      // teléfono queda como invitado.
      onAccountTokenChange(null);
      setDeleteStage(0);
      setDeleteError("");
      setSection("index");
    },
    onError: (error) => {
      setDeleteError(
        error instanceof Error
          ? terr(error.message)
          : t("No se pudo eliminar tu cuenta. Inténtalo de nuevo."),
      );
    },
  });

  const addCard = useMutation({
    mutationFn: () => api.addWalletCard({ profileKey, lang }),
    onSuccess: (data) => {
      setWalletError("");
      setSetupLink({ url: data.url, livemode: data.livemode });
    },
    onError: (error) => {
      setWalletError(
        error instanceof Error
          ? terr(error.message)
          : t("No se pudieron guardar tus datos. Inténtalo de nuevo."),
      );
    },
  });

  const removeCard = useMutation({
    mutationFn: (paymentMethodId: string) =>
      api.removeWalletCard({ profileKey, paymentMethodId }),
    onSuccess: (data) => {
      refreshWallet(data);
      setConfirmRemoveId(null);
      setWalletError("");
    },
    onError: (error) => {
      setWalletError(
        error instanceof Error
          ? terr(error.message)
          : t("No se pudieron guardar tus datos. Inténtalo de nuevo."),
      );
    },
  });

  const makeDefault = useMutation({
    mutationFn: (paymentMethodId: string) =>
      api.setDefaultWalletCard({ profileKey, paymentMethodId }),
    onSuccess: (data) => {
      refreshWallet(data);
      setWalletError("");
    },
    onError: (error) => {
      setWalletError(
        error instanceof Error
          ? terr(error.message)
          : t("No se pudieron guardar tus datos. Inténtalo de nuevo."),
      );
    },
  });

  const submitProfile = () => {
    const cleanName = formName.trim();
    if (!cleanName || !isValidPhoneValue(formPhone)) {
      setProfileMessage("");
      setProfileError(
        t("Escribe un nombre y un teléfono válido con su código de país."),
      );
      return;
    }
    setProfileError("");
    saveProfile.mutate({
      name: cleanName,
      phone: formPhone,
      email: formEmail.trim(),
    });
  };

  const submitAccount = () => {
    if (!acctName.trim() || !isValidPhoneValue(acctPhone)) {
      setAcctNotice("");
      setAcctError(
        t("Escribe un nombre y un teléfono válido con su código de país."),
      );
      return;
    }
    setAcctError("");
    setAcctNotice("");
    saveAccount.mutate();
  };

  const cards = wallet?.cards ?? [];
  const walletBusy =
    addCard.isPending || removeCard.isPending || makeDefault.isPending;

  const inputClass =
    "mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black";
  const groupClass =
    "divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)]";
  const defaultAddress =
    savedAddresses.find((address) => address.isDefault) ??
    savedAddresses[0];

  const kindLabel = (kind?: CustomerLocation["kind"]): string =>
    kind === "casa"
      ? t("Casa")
      : kind === "trabajo"
        ? t("Trabajo")
        : kind === "otra"
          ? t("Otra")
          : t("Etiqueta");

  const subHeader = (title: string) => (
    <>
      <button
        type="button"
        onClick={() => setSection("index")}
        className="flex items-center gap-1 text-sm font-semibold text-[var(--dim)]"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M15 6l-6 6 6 6" />
        </svg>
        {t("Perfil")}
      </button>
      <h2 className="mt-3 text-2xl font-bold">{title}</h2>
    </>
  );

  // ---------- Pantalla: Datos personales ----------
  const datosView = (
    <>
      {subHeader(t("Datos personales"))}
      {account ? (
        <div className="mt-4 space-y-3">
          <p className="rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
            {account.verified
              ? t("Cuenta verificada con tu correo.")
              : t("Cuenta sin verificar.")}
            <span className="block font-normal">{account.email}</span>
          </p>
          {account.welcomeEligible ? (
            <div className="rounded-lg bg-[#fff7e6] px-4 py-3">
              <p className="text-sm font-bold">
                {account.invitedByName
                  ? t(
                      "Fuiste invitado por {name}: tu primer pedido tiene 30% de descuento",
                      { name: account.invitedByName },
                    )
                  : t("Tu primer pedido tiene 30% de descuento")}
              </p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {account.invitedByName
                  ? t(
                      "Es el regalo de tu amigo: 30% de descuento sobre el subtotal en tu primer pedido, automático y sin código: se aplica solo cuando pides.",
                    )
                  : t(
                      "Como acabas de registrarte, tu primer pedido lleva 30% de descuento sobre el subtotal, automático y sin código: se aplica solo cuando pides.",
                    )}
              </p>
            </div>
          ) : null}
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label={t("Editar foto")}
              title={t("Editar foto")}
              disabled={setPhoto.isPending}
              onClick={() => photoInputRef.current?.click()}
              className="relative h-14 w-14 shrink-0 rounded-full disabled:opacity-60"
            >
              {account.photoUrl ? (
                <img
                  src={account.photoUrl}
                  alt={t("Foto de perfil")}
                  className="h-14 w-14 rounded-full object-cover"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-black text-xl font-bold text-white"
                >
                  {(account.name.trim().charAt(0) || "P").toUpperCase()}
                </span>
              )}
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[var(--accent)] text-white"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </span>
            </button>
            <button
              type="button"
              disabled={setPhoto.isPending}
              onClick={() => photoInputRef.current?.click()}
              className="text-sm font-semibold text-[var(--accent)] disabled:opacity-50"
            >
              {setPhoto.isPending ? t("Subiendo foto…") : t("Editar foto")}
            </button>
          </div>
          {photoError ? (
            <p
              role="alert"
              className="rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]"
            >
              {photoError}
            </p>
          ) : null}
          {photoNotice ? (
            <p className="rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
              {photoNotice}
            </p>
          ) : null}
          <div>
            <label htmlFor="account-name" className="text-sm font-semibold">
              {t("Nombre")}
            </label>
            <input
              id="account-name"
              {...FIELDS.updateAccountPreferences.name}
              type="text"
              autoComplete="name"
              value={acctName}
              onChange={(event) => setAcctName(event.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="account-phone" className="text-sm font-semibold">
              {t("Teléfono")}
            </label>
            <PhoneInput
              id="account-phone"
              inputProps={{ ...FIELDS.updateAccountPreferences.phone }}
              value={acctPhone}
              onChange={setAcctPhone}
              className="mt-1"
              inputClassName="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>
          {acctError ? (
            <p
              role="alert"
              className="rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]"
            >
              {acctError}
            </p>
          ) : null}
          {acctNotice ? (
            <p className="rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
              {acctNotice}
            </p>
          ) : null}
          <button
            type="button"
            disabled={saveAccount.isPending}
            onClick={submitAccount}
            className="min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
          >
            {saveAccount.isPending ? t("Guardando…") : t("Guardar datos")}
          </button>
        </div>
      ) : (
        <div className="mt-4">
          <p className="text-sm text-[var(--dim)]">
            {t("Así te llenamos tus pedidos solos: ya no escribes tu nombre y tu teléfono en cada compra.")}
          </p>
          <div className="mt-3 space-y-3">
            <div>
              <label htmlFor="profile-name" className="text-sm font-semibold">
                {t("Nombre")}
              </label>
              <input
                id="profile-name"
                {...FIELDS.saveCustomerProfile.name}
                value={formName}
                onChange={(event) => setFormName(event.target.value)}
                autoComplete="name"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="profile-phone" className="text-sm font-semibold">
                {t("Teléfono")}
              </label>
              <PhoneInput
                id="profile-phone"
                inputProps={{ ...FIELDS.saveCustomerProfile.phone }}
                value={formPhone}
                onChange={setFormPhone}
                className="mt-1"
                inputClassName="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
              />
            </div>
            <div>
              <label htmlFor="profile-email" className="text-sm font-semibold">
                {t("Correo electrónico (opcional)")}
              </label>
              <input
                id="profile-email"
                {...FIELDS.saveCustomerProfile.email}
                value={formEmail}
                onChange={(event) => setFormEmail(event.target.value)}
                autoComplete="email"
                inputMode="email"
                className={inputClass}
              />
            </div>
          </div>
          {profileError ? (
            <p role="alert" className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]">
              {profileError}
            </p>
          ) : null}
          {profileMessage ? (
            <p className="mt-3 rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
              {profileMessage}
            </p>
          ) : null}
          <button
            type="button"
            onClick={submitProfile}
            disabled={saveProfile.isPending || walletLoading}
            className="mt-3 min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
          >
            {saveProfile.isPending ? t("Enviando…") : t("Guardar mis datos")}
          </button>
        </div>
      )}
    </>
  );

  // ---------- Pantalla: Favoritos ----------
  const favoritosView = (
    <>
      {subHeader(t("Mis favoritos"))}
      {favorites.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("Todavía no guardas ningún platillo. Toca el corazón de un platillo que te encante y queda guardado aquí.")}
        </p>
      ) : (
        <div className="mt-1 divide-y divide-[var(--border)]">
          {favorites.map(({ item, index }) => {
            const entry = menu[index];
            if (!entry) return null;
            const prices = Object.values(entry.variants);
            const minPrice = Math.min(...prices);
            const percentPromo = percentPromoFor(item.key);
            const articleStrike = percentPromo
              ? null
              : articlePromoRegularCents(item, branch, fulfillment);
            return (
              <MenuRow
                key={item.key}
                name={storedItemName(item, lang) ?? item.name}
                meta={
                  storedItemDescription(item, lang) ??
                  tx(
                    item.description ||
                      describeDish(
                        entry,
                        Object.keys(entry.variants)[0] ?? "",
                      ),
                  )
                }
                price={
                  prices.length > 1
                    ? t("Desde {price}", {
                        price: money(
                          percentPromo
                            ? discountedCents(minPrice, percentPromo.percent)
                            : minPrice,
                        ),
                      })
                    : money(
                        percentPromo
                          ? discountedCents(minPrice, percentPromo.percent)
                          : minPrice,
                      )
                }
                oldPrice={
                  percentPromo
                    ? prices.length > 1
                      ? t("Desde {price}", { price: money(minPrice) })
                      : money(minPrice)
                    : articleStrike != null
                      ? prices.length > 1
                        ? t("Desde {price}", { price: money(articleStrike) })
                        : money(articleStrike)
                      : undefined
                }
                badge={
                  percentPromo
                    ? "-" + percentPromo.percent + "%"
                    : articleStrike != null
                      ? t("Promo")
                      : undefined
                }
                photo={productPhoto(item)}
                photoAlt={t("Foto de {name}", { name: tx(item.name) })}
                onOpen={() => onOpenDish(index)}
                isFavorite
                onToggleFavorite={() => onToggleFavorite(item.key)}
                onShare={() => onShareDish(item, index)}
              />
            );
          })}
        </div>
      )}
    </>
  );

  // ---------- Pantalla: Billetera ----------
  const billeteraView = (
    <>
      {subHeader(t("Billetera"))}
      <p className="mt-3 text-sm text-[var(--dim)]">
        {t("Paga sin volver a escribir tu tarjeta: eliges tu tarjeta guardada al pagar y tu pedido entra pagado, sin salir de la app.")}
      </p>
      {wallet && !wallet.stripeConnected ? (
        <p className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
          {t("La billetera se activa cuando el restaurante conecte su cuenta de Stripe.")}
        </p>
      ) : (
        <>
          {cards.length === 0 ? (
            walletLoading ? (
              <CreamBar className="mt-3 h-12 w-full rounded-xl" />
            ) : (
              <p className="mt-3 text-sm text-[var(--dim)]">
                {t("Todavía no tienes tarjetas guardadas. Agrega una y paga tus próximos pedidos sin escribirla cada vez.")}
              </p>
            )
          ) : (
            <ul className="mt-3 space-y-3">
              {cards.map((card) => (
                <li
                  key={card.id}
                  className="rounded-2xl border border-[var(--border)] px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-8 w-8 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
                      <path d="M2.5 10h19" />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        {cardBrandLabel(card.brand)} •••• {card.last4}
                      </p>
                      <p className="text-sm text-[var(--dim)]">
                        {t("Vence {month}/{year}", {
                          month: String(card.expMonth).padStart(2, "0"),
                          year: card.expYear,
                        })}
                      </p>
                    </div>
                    {card.isDefault ? (
                      <span className="shrink-0 rounded-full bg-[#e6f7ee] px-2.5 py-1 text-xs font-bold text-[#0a6b38]">
                        {t("Predeterminada")}
                      </span>
                    ) : null}
                  </div>
                  {confirmRemoveId === card.id ? (
                    <div className="mt-3">
                      <p className="text-sm font-semibold">
                        {t("¿Quitar tu tarjeta {brand} •••• {last4}? Ya no podrás pagar con ella.", {
                          brand: cardBrandLabel(card.brand),
                          last4: card.last4,
                        })}
                      </p>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          disabled={walletBusy}
                          onClick={() => removeCard.mutate(card.id)}
                          className="min-h-11 flex-1 rounded-full bg-[#a31621] px-4 font-semibold text-white disabled:opacity-50"
                        >
                          {t("Quitar tarjeta")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(null)}
                          className="min-h-11 flex-1 rounded-full px-4 font-semibold"
                        >
                          {t("Cancelar")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex gap-2">
                      {card.isDefault ? null : (
                        <button
                          type="button"
                          disabled={walletBusy}
                          onClick={() => makeDefault.mutate(card.id)}
                          className="min-h-10 flex-1 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold disabled:opacity-50"
                        >
                          {t("Hacer predeterminada")}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={walletBusy}
                        onClick={() => setConfirmRemoveId(card.id)}
                        className="min-h-10 flex-1 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold text-[#a31621] disabled:opacity-50"
                      >
                        {t("Quitar tarjeta")}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {walletError ? (
            <p role="alert" className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]">
              {walletError}
            </p>
          ) : null}
          {setupLink ? (
            <div className="mt-3 rounded-2xl bg-[var(--space-surface-alt)] px-4 py-3">
              <p className="text-sm">
                {t("Escribes tu tarjeta en la página segura de Stripe; al terminar, vuelve aquí y tu tarjeta aparece en tu billetera. La app nunca ve ni guarda el número completo.")}
                {!setupLink.livemode
                  ? " " + t("Modo de prueba: usa la tarjeta 4242 4242 4242 4242, cualquier fecha futura y cualquier CVC; ningún cargo es real.")
                  : ""}
              </p>
              <a
                href={setupLink.url}
                target="_blank"
                rel="noreferrer"
                className="mt-3 flex min-h-12 w-full items-center justify-center rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
              >
                {t("Ir a guardar mi tarjeta en Stripe")}
              </a>
              <button
                type="button"
                onClick={() => setSetupLink(null)}
                className="mt-1 min-h-10 w-full rounded-full px-4 text-sm font-semibold"
              >
                {t("Cancelar")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={walletBusy || walletLoading}
              onClick={() => addCard.mutate()}
              className="mt-3 min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white disabled:opacity-50"
            >
              {addCard.isPending ? t("Enviando…") : t("Agregar tarjeta")}
            </button>
          )}
          <h4 className="mt-6 text-base font-bold">
            {t("Otros modos de pago")}
          </h4>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {t("En la página de pago de Stripe también puedes pagar con Apple Pay o Google Pay si tu teléfono los tiene. Al recoger, también puedes pagar en caja con efectivo o tarjeta.")}
          </p>
        </>
      )}
    </>
  );

  // ---------- Pantalla: Direcciones ----------
  const direccionesView = (
    <>
      {subHeader(t("Direcciones"))}
      <p className="mt-3 text-sm text-[var(--dim)]">
        {t("Ponle nombre a cada dirección y elige la predeterminada: esa es la que tu pedido llena sola.")}
      </p>
      {savedAddresses.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("Sin direcciones guardadas todavía. Fija tu ubicación desde Inicio y queda guardada aquí.")}
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {savedAddresses.map((address, index) => (
            <li
              key={address.label + "|" + index}
              className="rounded-2xl border border-[var(--border)] px-4 py-3"
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{address.label}</p>
                  {address.postalCode ? (
                    <p className="text-sm text-[var(--dim)]">
                      {address.postalCode}
                    </p>
                  ) : null}
                </div>
                {address.isDefault ? (
                  <span className="shrink-0 rounded-full bg-[#e6f7ee] px-2.5 py-1 text-xs font-bold text-[#0a6b38]">
                    {t("Predeterminada")}
                  </span>
                ) : null}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--dim)]">
                  {t("Etiqueta")}:
                </span>
                {(
                  [
                    ["casa", t("Casa")],
                    ["trabajo", t("Trabajo")],
                    ["otra", t("Otra")],
                  ] as const
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={address.kind === kind}
                    onClick={() =>
                      onSavedAddressesChange(
                        savedAddresses.map((saved, i) =>
                          i === index ? { ...saved, kind } : saved,
                        ),
                      )
                    }
                    className={
                      "min-h-8 rounded-full px-3 text-xs font-semibold " +
                      (address.kind === kind
                        ? "bg-black text-white"
                        : "bg-[var(--space-surface-alt)]")
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                {address.isDefault ? null : (
                  <button
                    type="button"
                    onClick={() =>
                      onSavedAddressesChange(
                        savedAddresses.map((saved, i) => ({
                          ...saved,
                          isDefault: i === index,
                        })),
                      )
                    }
                    className="min-h-10 flex-1 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
                  >
                    {t("Usar como predeterminada")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRemoveSavedAddress(address)}
                  className="min-h-10 flex-1 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold text-[#a31621]"
                >
                  {t("Quitar")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={onManageAddresses}
        className="mt-3 min-h-11 w-full rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
      >
        {t("Administrar direcciones")}
      </button>
    </>
  );

  // ---------- Pantalla: Configuración ----------
  const configView = (
    <>
      {subHeader(t("Configuración"))}

      <h3 className="mt-5 text-base font-bold">{t("Idioma")}</h3>
      <div
        className="mt-2 grid grid-cols-3 gap-1 rounded-full bg-[var(--space-surface-alt)] p-1"
        role="group"
        aria-label={t("Idioma")}
      >
        {(["fr", "en", "es"] as Lang[]).map((code) => (
          <button
            key={code}
            type="button"
            aria-pressed={lang === code}
            onClick={() => setLang(code)}
            className={
              "min-h-10 rounded-full text-sm font-bold " +
              (lang === code ? "bg-black text-white" : "")
            }
          >
            {code.toUpperCase()}
          </button>
        ))}
      </div>

      <h3 className="mt-7 text-base font-bold">{t("Avisos")}</h3>
      <div className="divide-y divide-[var(--border)]">
        <PrefToggle
          checked={prefs.notifyOrdersSms}
          onChange={(next) => onPrefsChange({ notifyOrdersSms: next })}
          label={t("SMS de mis pedidos")}
          hint={t("Te avisamos por mensaje de texto cuando tu pedido se recibe, se prepara y está listo.")}
        />
        <PrefToggle
          checked={prefs.marketingConsent}
          onChange={(next) => onPrefsChange({ marketingConsent: next })}
          label={t("Promociones por SMS")}
          hint={t("Ofertas y novedades del restaurante por mensaje de texto.")}
        />
      </div>

      <h3 className="mt-7 text-base font-bold">
        {t("Preferencias de pedido")}
      </h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {t("Así abre un pedido nuevo para ti. Lo que cambies al pedir manda siempre sobre esto.")}
      </p>
      <p className="mt-4 text-sm font-semibold">{t("Sucursal favorita")}</p>
      <PrefChips
        options={[
          { value: "", label: t("La más cercana") },
          ...branches.map((branch) => ({
            value: branch,
            label: shortBranchName(branch),
          })),
        ]}
        selected={prefs.prefBranch ?? ""}
        onSelect={(value) =>
          onPrefsChange({ prefBranch: value === "" ? null : value })
        }
      />
      <p className="mt-4 text-sm font-semibold">{t("Modo predeterminado")}</p>
      <PrefChips
        options={[
          { value: "", label: t("Sin preferencia") },
          { value: "recoger", label: t("Recoger") },
          { value: "entrega", label: t("Entrega") },
        ]}
        selected={prefs.prefFulfillment ?? ""}
        onSelect={(value) =>
          onPrefsChange({
            prefFulfillment:
              value === "recoger" || value === "entrega" ? value : null,
          })
        }
      />
      <p className="mt-4 text-sm font-semibold">{t("Propina por defecto")}</p>
      <PrefChips
        options={[
          { value: "", label: t("Sin preferencia") },
          { value: "0", label: "0%" },
          { value: "10", label: "10%" },
          { value: "15", label: "15%" },
          { value: "20", label: "20%" },
        ]}
        selected={
          prefs.prefTipPercent == null ? "" : String(prefs.prefTipPercent)
        }
        onSelect={(value) =>
          onPrefsChange({
            prefTipPercent: value === "" ? null : Number(value),
          })
        }
      />

      {account ? (
        <div className="mt-9 rounded-2xl border border-[#f3c1bb] px-4 py-4">
          <h3 className="flex items-center gap-2 text-base font-bold text-[#a31621]">
            {ProfileIcons.trash}
            {t("Eliminar mi cuenta")}
          </h3>
          {deleteStage === 0 ? (
            <>
              <p className="mt-1.5 text-sm text-[var(--dim)]">
                {t("Se borran tu nombre, tu teléfono, tu correo, tu foto y tus tarjetas guardadas, y pierdes el Crédito Mariachi que tengas. Tus pedidos se quedan en los registros del restaurante, ya sin tu cuenta. Esto no se puede deshacer.")}
              </p>
              <button
                type="button"
                onClick={() => {
                  setDeleteError("");
                  setDeleteStage(1);
                }}
                className="mt-3 min-h-11 w-full rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold text-[#a31621]"
              >
                {t("Eliminar mi cuenta")}
              </button>
            </>
          ) : (
            <>
              <p className="mt-1.5 text-sm font-semibold">
                {t("¿Seguro? Tu cuenta y tu Crédito Mariachi se pierden para siempre.")}
              </p>
              {deleteError ? (
                <p role="alert" className="mt-2 rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]">
                  {deleteError}
                </p>
              ) : null}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={deleteAccount.isPending}
                  onClick={() => deleteAccount.mutate()}
                  className="min-h-11 flex-1 rounded-full bg-[#a31621] px-4 font-semibold text-white disabled:opacity-50"
                >
                  {deleteAccount.isPending
                    ? t("Eliminando…")
                    : t("Sí, eliminar mi cuenta")}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteStage(0)}
                  className="min-h-11 flex-1 rounded-full px-4 font-semibold"
                >
                  {t("Cancelar")}
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}
    </>
  );

  // ---------- Pantalla: Ayuda ----------
  const ayudaView = (
    <>
      {subHeader(t("Ayuda"))}
      <div className={"mt-4 " + groupClass}>
        <ProfileRow
          icon={ProfileIcons.chat}
          label={t("Quejas")}
          value={t("Ayuda con un pedido")}
          onClick={onOpenOrders}
        />
      </div>
      <p className="mt-2 px-1 text-sm text-[var(--dim)]">
        {t("Entra a tu pedido y toca «Ayuda con este pedido»: tu queja llega directo al restaurante.")}
      </p>
      <h3 className="mt-6 text-base font-bold">{t("Contacto")}</h3>
      <div className={"mt-2 " + groupClass}>
        {SUPPORT_PHONES.map((phone) => (
          <a
            key={phone.href}
            href={phone.href}
            className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5"
          >
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
            >
              {ProfileIcons.phone}
            </span>
            <span className="min-w-0 flex-1 font-semibold">
              {phone.display}
            </span>
          </a>
        ))}
        <a
          href="mailto:pozoleriaelmariachi@gmail.com"
          className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5"
        >
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
          >
            {ProfileIcons.mail}
          </span>
          <span className="min-w-0 flex-1 truncate font-semibold">
            pozoleriaelmariachi@gmail.com
          </span>
        </a>
      </div>
      <h3 className="mt-6 text-base font-bold">{t("Legal")}</h3>
      <div className={"mt-2 " + groupClass}>
        <ProfileRow
          icon={ProfileIcons.doc}
          label={t("Términos")}
          onClick={() => setLegalTab("terms")}
        />
        <ProfileRow
          icon={ProfileIcons.shield}
          label={t("Privacidad")}
          onClick={() => setLegalTab("privacy")}
        />
      </div>
    </>
  );

  // ---------- Pantalla: Instalar la app ----------
  const instalarView = (
    <>
      {subHeader(t("Instalar la app"))}
      <InstallAppCard />
    </>
  );

  return (
    <main className="customer-main mt-5">
      <input
        ref={photoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            setPhotoError("");
            setPhotoNotice("");
            setPhoto.mutate(file);
          }
        }}
      />
      {legalTab ? (
        <LegalSheet
          initialTab={legalTab}
          onClose={() => setLegalTab(null)}
        />
      ) : null}

      {section === "datos" ? (
        datosView
      ) : section === "favoritos" ? (
        favoritosView
      ) : section === "billetera" ? (
        billeteraView
      ) : section === "direcciones" ? (
        direccionesView
      ) : section === "config" ? (
        configView
      ) : section === "ayuda" ? (
        ayudaView
      ) : section === "instalar" ? (
        instalarView
      ) : (
        <>
          {/* Encabezado: con sesión, su foto (o su inicial), su
              nombre y su correo; sin sesión, el estado «Invitado»
              dicho en claro. El nombre y el teléfono que el
              dispositivo guardó para llenar pedidos NO se presentan
              como si fueran una cuenta. */}
          <div className="flex items-center gap-4">
            {account ? (
              <button
                type="button"
                aria-label={t("Editar foto")}
                title={t("Editar foto")}
                disabled={setPhoto.isPending}
                onClick={() => photoInputRef.current?.click()}
                className="relative h-16 w-16 shrink-0 rounded-full disabled:opacity-60"
              >
                {account.photoUrl ? (
                  <img
                    src={account.photoUrl}
                    alt={t("Foto de perfil")}
                    className="h-16 w-16 rounded-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-black text-2xl font-bold text-white"
                  >
                    {(account.name.trim().charAt(0) || "P").toUpperCase()}
                  </span>
                )}
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[var(--accent)] text-white"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-3.5 w-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                </span>
              </button>
            ) : (
              <span
                aria-hidden="true"
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-[var(--dim)]"
              >
                {sessionChecking ? (
                  <span className="text-2xl font-bold">…</span>
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    className="h-8 w-8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 21c1.5-3.6 4.5-5.4 8-5.4s6.5 1.8 8 5.4" />
                  </svg>
                )}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-2xl font-bold">
                {account
                  ? account.name.trim() || t("Tu perfil")
                  : sessionChecking
                    ? t("Revisando tu sesión…")
                    : t("Invitado")}
              </h2>
              {account ? (
                <p className="truncate text-sm text-[var(--dim)]">
                  {account.email}
                </p>
              ) : sessionChecking ? null : (
                <p className="text-sm text-[var(--dim)]">
                  {t("Estás pidiendo como invitado")}
                </p>
              )}
              {account ? (
                <button
                  type="button"
                  disabled={setPhoto.isPending}
                  onClick={() => photoInputRef.current?.click()}
                  className="mt-0.5 text-sm font-semibold text-[var(--accent)] disabled:opacity-50"
                >
                  {setPhoto.isPending
                    ? t("Subiendo foto…")
                    : t("Editar foto")}
                </button>
              ) : null}
            </div>
          </div>
          {photoError ? (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#a31621]"
            >
              {photoError}
            </p>
          ) : null}
          {photoNotice ? (
            <p className="mt-3 rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
              {photoNotice}
            </p>
          ) : null}

          {/* Su Crédito Mariachi, una sola vez: la pastilla del
              encabezado con el saldo; el detalle y los movimientos
              viven en su pantalla, ya no incrustados aquí. */}
          {account && accountToken ? (
            <section
              aria-labelledby="perfil-credito-titulo"
              onClick={onOpenCredit}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpenCredit();
                }
              }}
              className="mt-5 cursor-pointer rounded-2xl bg-[var(--space-surface)] px-5 py-4"
            >
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#fdf3d8] text-[#9a7b0c]"
                >
                  <CreditCoinGlyph className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3
                    id="perfil-credito-titulo"
                    className="font-bold leading-tight"
                  >
                    {t("Mi Crédito Mariachi")}
                  </h3>
                  <p className="text-sm text-[var(--dim)]">
                    {t("Ganas 3% en cada pedido completado")}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xl font-bold tabular-nums leading-tight">
                    {creditBalance == null
                      ? "…"
                      : money(creditBalance)}
                  </p>
                  <span className="text-sm font-semibold text-[var(--accent)]">
                    {t("Ver detalle")}
                  </span>
                </div>
              </div>
            </section>
          ) : null}

          {/* Sin sesión: la entrada con código por correo, arriba,
              como siempre, con su título claro (el anuncio «Gana 3%»
              de Inicio aterriza justo aquí: #perfil-cuenta). Ya
              dentro, este bloque desaparece y su lugar lo toman los
              renglones. */}
          {!account && !sessionChecking ? (
            <div className="mt-6" id="perfil-cuenta">
              <h3 className="text-lg font-bold">
                {t("Iniciar sesión / Crear cuenta")}
              </h3>
              <div className="mt-2">
                <AccountPanel
                  profileKey={profileKey}
                  onAdoptProfileKey={onAdoptProfileKey}
                  token={accountToken}
                  onTokenChange={onAccountTokenChange}
                  onOpenRegister={onOpenRegister}
                />
              </div>
            </div>
          ) : null}

          {/* Grupo: su cuenta y sus cosas. */}
          <div className={"mt-6 " + groupClass}>
            <ProfileRow
              icon={ProfileIcons.user}
              label={t("Datos personales")}
              onClick={() => setSection("datos")}
            />
            <ProfileRow
              icon={ProfileIcons.receipt}
              label={t("Mis pedidos")}
              onClick={onOpenOrders}
            />
            <ProfileRow
              icon={<HeartGlyph filled={false} className="h-5 w-5" />}
              label={t("Favoritos")}
              value={
                favorites.length > 0 ? String(favorites.length) : undefined
              }
              onClick={() => setSection("favoritos")}
            />
            {account ? (
              <ProfileRow
                icon={ProfileIcons.wallet}
                label={t("Billetera")}
                value={
                  cards.length > 0 ? String(cards.length) : undefined
                }
                onClick={() => setSection("billetera")}
              />
            ) : null}
            {account ? (
              <ProfileRow
                icon={ProfileIcons.users}
                label={t("Invita a un amigo")}
                onClick={onOpenReferral}
              />
            ) : null}
          </div>

          {/* Grupo: sus direcciones. */}
          <div className={"mt-4 " + groupClass}>
            <ProfileRow
              icon={ProfileIcons.pin}
              label={t("Direcciones")}
              value={
                defaultAddress
                  ? kindLabel(defaultAddress.kind)
                  : undefined
              }
              onClick={() => setSection("direcciones")}
            />
          </div>

          {/* Grupo: la app misma. */}
          <div className={"mt-4 " + groupClass}>
            <ProfileRow
              icon={ProfileIcons.gear}
              label={t("Configuración")}
              onClick={() => setSection("config")}
            />
            <ProfileRow
              icon={ProfileIcons.help}
              label={t("Ayuda")}
              onClick={() => setSection("ayuda")}
            />
            {!isStandalone ? (
              <ProfileRow
                icon={ProfileIcons.download}
                label={t("Instalar la app")}
                onClick={() => setSection("instalar")}
              />
            ) : null}
          </div>

          {account ? (
            <button
              type="button"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
              className="mt-6 min-h-12 w-full rounded-full border border-[var(--border)] px-4 font-semibold disabled:opacity-50"
            >
              {t("Cerrar sesión")}
            </button>
          ) : null}

          <p className="mt-5 text-xs text-[var(--dim)]">
            {t("Tu perfil, tus favoritos y tu historial viven en este dispositivo; tus tarjetas las guarda Stripe de forma segura.")}
          </p>
        </>
      )}
    </main>
  );
}

// Un problema de disponibilidad del carrito en la sucursal elegida:
// el platillo completo se agotó ahí (type "dish") o una de las
// opciones elegidas de la línea se agotó (type "option", con las
// alternativas que sí quedan para elegir otra en el momento).
export interface CartProblem {
  lineIndex: number;
  type: "dish" | "option";
  dishName: string;
  group?: string;
  option?: string;
  // Posición de la opción dentro de input.options; -1 = la
  // presentación (input.variant).
  selectionIndex?: number;
  alternatives: string[];
}

// ---------- Salto al primer campo que falta al pagar ----------
//
// Cuando el cliente toca «Pagar» y falta algo arriba (su nombre,
// la dirección, la hora…), el aviso junto al botón no basta: la
// página lo lleva sola hasta ese campo, lo enfoca si se puede
// escribir en él y lo marca con un anillo rojo hasta que lo
// corrige. Las anclas son los id de los campos/secciones del
// propio panel del carrito; cuando faltan varias cosas, manda la
// que va PRIMERO en el orden de la página (la dirección va arriba
// del nombre), no la primera que el código revisó.
export const CHECKOUT_ANCHORS = {
  fulfillment: "checkout-fulfillment",
  address: "delivery-address",
  postal: "delivery-postal",
  name: "pickup-name",
  phone: "pickup-phone",
  time: "checkout-time",
  payment: "checkout-payment",
  problems: "checkout-cart-problems",
} as const;

// De varias anclas con error, la primera en el documento.
export function firstCheckoutAnchorInPageOrder(
  ids: string[],
): string | null {
  let best: string | null = null;
  let bestEl: HTMLElement | null = null;
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (
      !bestEl ||
      (bestEl.compareDocumentPosition(el) &
        Node.DOCUMENT_POSITION_PRECEDING) !==
        0
    ) {
      best = id;
      bestEl = el;
    }
  }
  return best;
}

// Lleva la vista al ancla (suave, centrada), la marca con el
// anillo rojo hasta que el cliente la corrige (escribir o cambiar
// algo dentro la desmarca) y enfoca su campo si tiene uno.
export function jumpToCheckoutAnchor(id: string): void {
  window.setTimeout(() => {
    const el = document.getElementById(id);
    if (!el) return;
    document
      .querySelectorAll(".checkout-jump-highlight")
      .forEach((node) => node.classList.remove("checkout-jump-highlight"));
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("checkout-jump-highlight");
    const clear = () => el.classList.remove("checkout-jump-highlight");
    el.addEventListener("input", clear, { once: true });
    el.addEventListener("change", clear, { once: true });
    const focusable = el.matches("input, select, textarea")
      ? (el as HTMLElement)
      : el.querySelector<HTMLElement>("input, select, textarea");
    if (focusable) {
      window.setTimeout(() => focusable.focus({ preventScroll: true }), 450);
    }
  }, 60);
}

// Foto PROPIA de una línea del carrito para su miniatura: la de la
// presentación elegida si tiene una, si no la del platillo (la
// subida en el Portal o la de referencia de su clave). Las fotos
// genéricas de categoría NO cuentan como foto del platillo: sin
// foto propia, la línea muestra el icono de su categoría.
function ownLinePhoto(
  item: MenuItemData | undefined,
  variant: string,
): string | null {
  if (!item) return null;
  const variantOwn = item.variants.find(
    (candidate) => candidate.label === variant,
  )?.photoUrl;
  return variantOwn ?? item.photoUrl ?? DISH_PHOTOS[item.key] ?? null;
}

// Miniatura de una línea de «Tu pedido»: la foto del platillo en
// miniatura (cuadrada, «cover» como la cuadrícula) o, si el
// platillo no tiene foto propia, su icono de categoría sobre el
// fondo suave de la app. Nunca una imagen rota.
function CartLineThumb({
  photo,
  category,
}: {
  photo: string | null;
  category: string;
}) {
  if (photo) {
    return (
      <img
        src={photo}
        alt=""
        loading="lazy"
        draggable={false}
        data-cart-thumb="photo"
        className="h-14 w-14 shrink-0 rounded-xl object-cover ring-1 ring-black/5"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-cart-thumb="placeholder"
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[var(--space-surface-alt)] text-[var(--dim)] [&>svg]:h-7 [&>svg]:w-7"
    >
      <CategoryIcon name={category} />
    </span>
  );
}

// Una fila del menú completo del carrito (la arma el panel del
// carrito con el índice del menú de trabajo y, en los tacos, la
// presentación que la fila representa).
type CartMenuRow = {
  id: string;
  name: string;
  meta: string;
  priceText: string;
  photo: string;
  onPick: () => void;
};

// El menú completo SIN salir del carrito (idea del dueño): un
// panel sobre el carrito con las categorías en vertical — la
// misma identidad de Inicio (icono de categoría en círculo, filas
// con foto, nombre, precio y el «+» negro en círculo blanco de la
// fila) —; tocar una categoría despliega sus platillos
// (acordeón, una abierta a la vez) y tocar un platillo abre su
// ficha de siempre; al agregarlo, el cliente vuelve a este panel
// con el pie ya actualizado (cuántos lleva y el total). El botón
// del pie («Ver mi pedido») cierra el panel y deja el carrito
// exactamente como estaba, con lo agregado ya en el resumen.
function CartMenuPanel({
  groups,
  branchLine,
  cartCount,
  cartTotalText,
  onClose,
}: {
  groups: { category: string; rows: CartMenuRow[] }[];
  branchLine: string;
  cartCount: number;
  cartTotalText: ReactNode;
  onClose: () => void;
}) {
  const { t, tx } = useLang();
  const [openCategory, setOpenCategory] = useState<string | null>(
    groups[0]?.category ?? null,
  );
  return (
    <div
      className="sheet-in absolute inset-0 z-20 flex flex-col bg-[var(--surface)]"
      role="dialog"
      aria-modal="true"
      aria-label={t("Menú completo")}
      data-cart-menu-panel="true"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-[var(--border)] px-4 py-3">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Cerrar el menú")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold leading-tight">
            {t("Menú completo")}
          </h3>
          <p className="truncate text-xs text-[var(--dim)]">{branchLine}</p>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
        {groups.map((group) => {
          const open = openCategory === group.category;
          return (
            <section
              key={group.category}
              className="border-b border-[var(--border)] last:border-b-0"
              data-panel-category={group.category}
            >
              <button
                type="button"
                aria-expanded={open}
                onClick={() =>
                  setOpenCategory(open ? null : group.category)
                }
                className="flex min-h-14 w-full items-center gap-3 py-2 text-left"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] [&>svg]:h-6 [&>svg]:w-6">
                  <CategoryIcon name={group.category} />
                </span>
                <span className="min-w-0 flex-1 text-base font-bold">
                  {tx(group.category)}
                </span>
                <span className="shrink-0 text-xs font-medium text-[var(--dim)]">
                  {group.rows.length}
                </span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className={
                    "h-5 w-5 shrink-0 text-[var(--dim)] transition-transform " +
                    (open ? "rotate-180" : "")
                  }
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
              {open ? (
                <div className="divide-y divide-[var(--border)]">
                  {group.rows.map((row) => (
                    <MenuRow
                      key={row.id}
                      name={row.name}
                      meta={row.meta}
                      price={row.priceText}
                      photo={row.photo}
                      photoAlt={t("Foto de {name}", { name: row.name })}
                      onOpen={() => row.onPick()}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
      <div className="shrink-0 border-t border-[var(--border)] bg-[var(--surface)] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-[var(--accent)] px-4 font-bold text-white"
        >
          <span>
            {t("Ver mi pedido")} · {cartCount}
          </span>
          <span>{cartTotalText}</span>
        </button>
      </div>
    </div>
  );
}

function CartPanel({
  cart,
  setCart,
  menu,
  menuItems,
  categories,
  onOpenDish,
  branch,
  name,
  setName,
  phone,
  setPhone,
  pickupTime,
  setPickupTime,
  tipPercent,
  setTipPercent,
  fulfillment,
  setFulfillment,
  localMode,
  deliveryMode,
  setDeliveryMode,
  deliveryAddress,
  setDeliveryAddress,
  addressSuggestions,
  suggestionsOpen,
  setSuggestionsOpen,
  onPickAddress,
  deliveryPostal,
  setDeliveryPostal,
  deliveryUnit,
  setDeliveryUnit,
  deliveryHandoff,
  setDeliveryHandoff,
  deliveryAccessCode,
  setDeliveryAccessCode,
  deliveryNotes,
  setDeliveryNotes,
  deliveryQuote,
  quoteBusy,
  quoteError,
  slots,
  branchNotice,
  message,
  cartProblems,
  onFixCartProblem,
  busy,
  embeddedPublishableKey,
  embeddedReturnBaseUrl,
  embeddedPayRef,
  embeddedPhase,
  onEmbeddedPhase,
  onEmbeddedPaid,
  onEmbeddedUnavailable,
  onEmbeddedFallback,
  saveCard,
  onSaveCardChange,
  payMethod,
  setPayMethod,
  walletCards,
  selectedCardId,
  onSelectCard,
  payingWithSavedCard,
  stripe,
  appliedPromo,
  onApplyPromo,
  onRemovePromo,
  onClose,
  onSubmit,
  creditChoice,
  setCreditChoice,
  creditCustom,
  setCreditCustom,
  profileKey,
  onAdoptProfileKey,
  accountToken,
  onAccountSession,
  onOpenRegister,
  guestEmail,
  setGuestEmail,
  fieldErrors,
  clearFieldError,
  marketLines,
  onMarketQty,
  onMarketRemove,
}: {
  cart: LineInput[];
  setCart: (cart: LineInput[]) => void;
  menu: MenuEntry[];
  // Platillos tal como los devolvió getMenu (con su foto) para las
  // tarjetas de sugerencia; el menú de trabajo (`menu`) no trae foto.
  menuItems: MenuItemData[];
  // Las secciones visibles del menú en su orden real (las mismas
  // que pinta Inicio) para el menú completo vertical del carrito.
  categories: string[];
  // Abre el constructor de un platillo (para las sugerencias que
  // necesitan elegir carne u opciones antes de entrar al carrito,
  // y para las filas del menú completo del carrito).
  onOpenDish: (product: number, variant?: string) => void;
  branch: Branch;
  name: string;
  setName: (value: string) => void;
  phone: string;
  setPhone: (value: string) => void;
  pickupTime: string;
  setPickupTime: (value: string) => void;
  tipPercent: number;
  setTipPercent: (value: number) => void;
  fulfillment: Fulfillment;
  setFulfillment: (value: Fulfillment) => void;
  // Modo local (entró por el QR del restaurante): la elección es
  // «Comer aquí» / «Para llevar» con control segmentado y sin
  // entrega a domicilio.
  localMode: boolean;
  deliveryMode: DeliveryMode;
  setDeliveryMode: (value: DeliveryMode) => void;
  deliveryAddress: string;
  setDeliveryAddress: (value: string) => void;
  addressSuggestions: AddressSuggestion[];
  suggestionsOpen: boolean;
  setSuggestionsOpen: (open: boolean) => void;
  onPickAddress: (suggestion: AddressSuggestion) => void;
  deliveryPostal: string;
  setDeliveryPostal: (value: string) => void;
  deliveryUnit: string;
  setDeliveryUnit: (value: string) => void;
  deliveryHandoff: Handoff;
  setDeliveryHandoff: (value: Handoff) => void;
  deliveryAccessCode: string;
  setDeliveryAccessCode: (value: string) => void;
  deliveryNotes: string;
  setDeliveryNotes: (value: string) => void;
  deliveryQuote: DeliveryQuote | null;
  quoteBusy: boolean;
  quoteError: string | null;
  slots: string[];
  branchNotice: string | null;
  message: string;
  // Problemas de disponibilidad detectados antes de pagar y cómo
  // corregirlos (elegir otra opción o quitar el artículo).
  cartProblems: CartProblem[];
  onFixCartProblem: (problem: CartProblem, alternative: string | null) => void;
  busy: boolean;
  // Pago incrustado (Payment Element): clave publicable de Stripe
  // cuando está disponible (null = pago con la página de Stripe de
  // siempre), la función de pago que registra el formulario, su
  // fase para el botón principal y el permiso de guardar tarjeta.
  embeddedPublishableKey: string | null;
  // Base oficial (APP_URL) de la URL de retorno del pago
  // incrustado; null = el formulario usa el origen del navegador.
  embeddedReturnBaseUrl: string | null;
  embeddedPayRef: React.MutableRefObject<EmbeddedPayFn | null>;
  embeddedPhase: EmbeddedPhase;
  onEmbeddedPhase: (phase: EmbeddedPhase) => void;
  onEmbeddedPaid: (status: string) => void;
  onEmbeddedUnavailable: () => void;
  onEmbeddedFallback: () => void;
  saveCard: boolean;
  onSaveCardChange: (value: boolean) => void;
  payMethod: PayMethod;
  setPayMethod: (method: PayMethod) => void;
  // Billetera del cliente: sus tarjetas guardadas (para pagar sin
  // salir de la app) y cuál eligió; null = «Otra tarjeta» (la página
  // de Stripe de siempre).
  walletCards: WalletCardData[];
  selectedCardId: string | null;
  onSelectCard: (id: string | null) => void;
  payingWithSavedCard: boolean;
  stripe: StripeStatus | null;
  // Cupón de Marketing aplicado en este carrito (lo valida el
  // servidor; aquí solo se guarda la promoción para mostrar el
  // descuento, que el servidor recalcula al crear el pedido).
  appliedPromo: PublicPromotionData | null;
  onApplyPromo: (promo: PublicPromotionData) => void;
  onRemovePromo: () => void;
  onClose: () => void;
  onSubmit: () => void;
  // Elección de Crédito Mariachi al pagar (vive en la App).
  creditChoice: "none" | "all" | "custom";
  setCreditChoice: (value: "none" | "all" | "custom") => void;
  creditCustom: string;
  setCreditCustom: (value: string) => void;
  // Entrada con código por correo a mitad del pago: la sesión vive
  // en la App; entrar aquí NO reinicia el carrito ni los datos.
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  accountToken: string | null;
  onAccountSession: (token: string | null) => void;
  // Abre el registro completo desde el pago (el carrito y los
  // datos del pedido se conservan; al terminar se regresa aquí).
  onOpenRegister: (prefill: { name?: string; phone?: string }) => void;
  // Correo opcional del invitado y errores junto a cada campo.
  guestEmail: string;
  setGuestEmail: (value: string) => void;
  fieldErrors: { name?: string; phone?: string; address?: string };
  clearFieldError: (field: "name" | "phone" | "address") => void;
  // Carrito de Mariachi Market (fusión): las líneas del Market
  // del carrito ÚNICO — se pintan en su sección, se suman al
  // mismo total y viajan en el mismo pedido (marketItems).
  marketLines: MarketCartLine[];
  onMarketQty: (productId: number, qty: number) => void;
  onMarketRemove: (productId: number) => void;
}) {
  const { t, lang, tx, terr } = useLang();
  // Horas programadas de hoy según el horario de la sucursal (las
  // calcula App desde la configuración del portal: intervalos de 15
  // min entre apertura y cierre, mínimo 20 min desde ahora). La misma
  // lista sirve para la hora de recogida y para la hora de entrega.
  // Si la hora elegida ya no está en la lista, se vuelve a «Lo antes
  // posible».
  const scheduled = pickupTime !== PICKUP_ASAP;
  useEffect(() => {
    if (scheduled && !slots.includes(pickupTime)) setPickupTime(PICKUP_ASAP);
  }, [scheduled, slots, pickupTime, setPickupTime]);
  const priced = cart.map((line) => {
    try {
      return priceLine(line, menu);
    } catch {
      return null;
    }
  });
  const subtotal = priced.reduce(
    (sum, line, i) => sum + (line ? line.cents * (cart[i]?.count ?? 0) : 0),
    0,
  );
  // La parte Market del carrito único, con la fórmula del
  // servidor (marketCartTotals): subtotal y sus impuestos por
  // clase fiscal.
  const marketTotals = marketCartTotals(marketLines);
  // Propina sobre el subtotal COMBINADO (restaurante + Market:
  // el Market es un artículo más del carrito fusionado), antes
  // de impuestos; el servidor la recalcula igual y la valida
  // contra las opciones ofrecidas.
  const tip = tipCentsFor(subtotal + marketTotals.subtotal, tipPercent);
  // Envío cotizado por el servidor ($1.49/km desde la sucursal). Sin
  // cotización vigente el total no lo incluye y el envío no se puede
  // completar; al enviar, el servidor recalcula el costo.
  const isDelivery = fulfillment === "entrega";
  // «Comer aquí» (modo local): como la recogida en todo —sin
  // envío, paga en la app o en el restaurante— pero sin hora
  // programada y con su etiqueta propia.
  const isDineIn = fulfillment === "sala";
  // Cuenta del cliente en este pago: la misma consulta del Perfil
  // (caché compartida). «Invitado» es la opción por defecto; entrar
  // con la cuenta no toca ningún dato ya escrito en el formulario.
  const checkoutAccountQuery = useQuery({
    queryKey: ["my-account", accountToken],
    queryFn: () => api.getMyAccount({ token: accountToken ?? "" }),
    enabled: accountToken != null,
  });
  const checkoutAccount = checkoutAccountQuery.data?.account ?? null;
  // Si el servidor confirma que el token ya no vale (la cuenta
  // respondió null), la sesión se limpia: solo entonces el bloque
  // de abajo vuelve a ofrecer entrar o seguir como invitado.
  useEffect(() => {
    if (
      accountToken &&
      checkoutAccountQuery.isSuccess &&
      !checkoutAccountQuery.data?.account
    ) {
      onAccountSession(null);
    }
  }, [
    accountToken,
    checkoutAccountQuery.isSuccess,
    checkoutAccountQuery.data,
    onAccountSession,
  ]);
  const [continueMode, setContinueMode] = useState<"guest" | "login">(
    "guest",
  );
  // Entrega exprés: solo si la cotización la ofrece y la entrega es
  // «Lo antes posible» (con hora programada solo hay básico). Si el
  // modo quedó en exprés y ya no aplica — cambió la hora o la
  // dirección ya no tiene exprés — vuelve solo a básico.
  const expressQuote = deliveryQuote?.express ?? null;
  const expressAvailable = expressQuote != null && pickupTime === PICKUP_ASAP;
  useEffect(() => {
    if (deliveryMode === "expres" && !expressAvailable) {
      setDeliveryMode("basico");
    }
  }, [deliveryMode, expressAvailable, setDeliveryMode]);
  const deliveryFee =
    isDelivery && deliveryQuote
      ? deliveryMode === "expres" && expressAvailable
        ? expressQuote.fee
        : deliveryQuote.fee
      : 0;
  // Exprés elegido y disponible: su tarifa se cobra como traspaso
  // (el cliente paga la tarifa con los impuestos del socio, pero
  // esos impuestos no entran en el TPS/TVQ del pedido), con la
  // misma regla que el servidor aplica al crear el pedido.
  const expressSelected = deliveryMode === "expres" && expressAvailable;
  // «Completa tu pedido»: el servidor sugiere hasta 3 platillos que
  // acompañan lo que ya trae el carrito (bebida si falta, postre si
  // falta, los más vendidos). Se vuelve a pedir cuando cambia el
  // contenido del carrito; lo sugerido que ya entró al carrito se
  // filtra aquí también, para que desaparezca al momento de agregarlo.
  const cartKeys = useMemo(
    () =>
      [
        ...new Set(
          cart
            .map((line) => menu[line.product]?.key)
            .filter((key): key is string => !!key),
        ),
      ],
    [cart, menu],
  );
  const suggestionsQuery = useQuery({
    queryKey: ["cart-suggestions", branch, cartKeys.join(",")],
    queryFn: () => api.getCartSuggestions({ branch, items: cartKeys }),
    enabled: cart.length > 0,
    staleTime: 30000,
  });
  const suggestionKeys = (suggestionsQuery.data?.suggestions ?? [])
    .map((suggestion) => suggestion.key)
    .filter((key) => !cartKeys.includes(key));
  // Agregar una sugerencia: si el platillo tiene una sola
  // presentación y nada que elegir, entra directo al carrito; si
  // hay que elegir (presentación, carne, opciones…), se abre su
  // constructor como desde el menú, sin preseleccionar nada a
  // escondidas.
  const addSuggestion = (key: string) => {
    const product = menu.findIndex((entry) => entry.key === key);
    const entry = menu[product];
    if (!entry) return;
    const variantKeys = Object.keys(entry.variants);
    const onlyVariant = variantKeys.length === 1 ? variantKeys[0] : undefined;
    const simple =
      onlyVariant != null &&
      Object.keys(entry.choices).length === 0 &&
      !isCustomKind(entry, onlyVariant);
    if (!simple) {
      onOpenDish(product);
      return;
    }
    // Límite por pedido del platillo (Etapa 3): si el carrito ya
    // trae el máximo de este platillo, la sugerencia no agrega.
    if (entry.orderLimit != null) {
      const inCart = cart.reduce(
        (sum, candidate) =>
          candidate.product === product ? sum + candidate.count : sum,
        0,
      );
      if (inCart >= entry.orderLimit) return;
    }
    const line: LineInput = {
      product,
      variant: onlyVariant,
      options: [],
      count: 1,
    };
    const match = cart.find(
      (candidate) =>
        candidate.product === line.product &&
        candidate.variant === line.variant &&
        JSON.stringify(candidate.options) === JSON.stringify(line.options) &&
        JSON.stringify(candidate.custom) === JSON.stringify(line.custom),
    );
    if (match) {
      setCart(
        cart.map((candidate) =>
          candidate === match
            ? { ...candidate, count: Math.min(99, candidate.count + 1) }
            : candidate,
        ),
      );
    } else if (cart.length < 100) {
      setCart([...cart, line]);
    }
  };
  // Descuento del cupón de Marketing aplicado: se calcula con la
  // misma regla compartida que usa el servidor (promoDiscountCents)
  // sobre las líneas ya cotizadas y las claves de sus platillos. Si
  // el subtotal ya no alcanza el mínimo del cupón, no descuenta y se
  // avisa; al enviar, el servidor vuelve a validar todo.
  const [couponInput, setCouponInput] = useState("");
  const [couponMessage, setCouponMessage] = useState("");
  const validateCoupon = useMutation({
    mutationFn: (code: string) => api.validateCoupon({ code, subtotal: subtotal + marketTotals.subtotal, lang }),
    onSuccess: (data) => {
      if (data.promotion) {
        onApplyPromo(data.promotion);
        setCouponInput("");
        setCouponMessage("");
      } else {
        setCouponMessage(terr(data.message));
      }
    },
    onError: (error) => {
      setCouponMessage(
        error instanceof Error
          ? terr(error.message)
          : t("No se pudo revisar el cupón. Inténtalo de nuevo."),
      );
    },
  });
  // Crédito Mariachi del carrito (solo cuentas con sesión y saldo
  // disponible: los invitados no ven nada de esto): cuánto elige
  // usar el cliente en ESTE pedido — nada, todo su disponible o un
  // monto escrito. La elección vive en la App (el envío del pedido
  // la necesita); aquí se calcula lo pedido y lo aplicado con la
  // misma regla del servidor (orderTotals) para que el resumen sea
  // el cobro exacto. El servidor recorta la cifra a su disponible
  // real y a lo útil del pedido al crear el pedido.
  const creditAvailable = checkoutAccount?.creditAvailable ?? 0;
  const creditRequested =
    !checkoutAccount || creditAvailable <= 0
      ? 0
      : creditChoice === "all"
        ? creditAvailable
        : creditChoice === "custom"
          ? Math.max(
              0,
              Math.round(
                (Number.parseFloat(creditCustom.replace(",", ".")) || 0) *
                  100,
              ),
            )
          : 0;
  const promoBelowMinimum =
    appliedPromo != null && appliedPromo.minSubtotal > subtotal + marketTotals.subtotal;
  // Líneas válidas ya cotizadas, compartidas por el cálculo del
  // cupón y el de la bienvenida.
  const validLines: { label: string; count: number; cents: number }[] = [];
  const validKeys: (string | null)[] = [];
  priced.forEach((line, index) => {
    if (!line) return;
    validLines.push(line);
    validKeys.push(menu[cart[index]?.product ?? -1]?.key ?? null);
  });
  const couponAllocation =
    !appliedPromo || promoBelowMinimum
      ? NO_BENEFIT_DISCOUNT
      : unifiedPromoDiscount(appliedPromo, validLines, validKeys, marketTotals.gravada, marketTotals.subtotal - marketTotals.gravada);
  const couponDiscount = couponAllocation.discount;
  // Descuento de bienvenida: 30% del subtotal en el primer pedido
  // de una cuenta recién registrada (el servidor decide la
  // elegibilidad y lo recalcula igual al crear el pedido). Si el
  // cliente también trae un cupón, se muestra y se cobra SOLO el
  // mayor de los dos, como hace el servidor.
  const welcomeAllocation = checkoutAccount?.welcomeEligible
    ? unifiedPromoDiscount(
        {
          kind: PROMO_KIND_PERCENT,
          percent: 30,
          itemKey: null,
          itemKeys: [],
          buyQty: 0,
          getQty: 0,
        },
        validLines,
        validKeys,
        marketTotals.gravada,
        marketTotals.subtotal - marketTotals.gravada,
      )
    : NO_BENEFIT_DISCOUNT;
  const welcomeDiscount = welcomeAllocation.discount;
  const discountAllocation = welcomeDiscount > couponDiscount ? welcomeAllocation : couponAllocation;
  const discount = discountAllocation.discount;
  const discountIsWelcome = welcomeDiscount > couponDiscount;
  // Descuento de UNA línea con el cupón aplicado, para mostrar el
  // precio rebajado en la línea misma y no solo en el total: en
  // porcentaje, el precio por pieza ya rebajado (el mismo que
  // anuncia el menú) por el número de piezas; en 2×1, las piezas
  // gratis de esa línea a su precio. El descuento exacto del pedido
  // es el del desglose de abajo (el servidor lo recalcula igual).
  const lineDiscountAt = (index: number): number => {
    // Si el descuento que manda es el de bienvenida, las líneas no
    // llevan rebaja por cupón: el descuento va en el desglose.
    if (!appliedPromo || promoBelowMinimum || couponDiscount <= 0 || discountIsWelcome)
      return 0;
    const line = priced[index];
    const cartLine = cart[index];
    if (!line || !cartLine) return 0;
    const key = menu[cartLine.product]?.key ?? null;
    if (appliedPromo.kind === PROMO_KIND_PERCENT) {
      if (
        appliedPromo.itemKeys.length > 0 &&
        (key == null || !appliedPromo.itemKeys.includes(key))
      ) {
        return 0;
      }
      return (
        (line.cents - discountedCents(line.cents, appliedPromo.percent)) *
        line.count
      );
    }
    if (
      appliedPromo.kind === PROMO_KIND_BOGO &&
      appliedPromo.itemKey != null &&
      key === appliedPromo.itemKey
    ) {
      const groupSize = appliedPromo.buyQty + appliedPromo.getQty;
      if (groupSize <= 0) return 0;
      return (
        Math.floor(line.count / groupSize) * appliedPromo.getQty * line.cents
      );
    }
    return 0;
  };
  const totals = unifiedOrderTotals({ restaurantSubtotal: subtotal, marketGravada: marketTotals.gravada, marketCero: marketTotals.subtotal - marketTotals.gravada, tip, deliveryFee, discount: discountAllocation, creditUsed: creditRequested, expressDelivery: expressSelected });
  const totalsAll = totals;
  // Crédito que de verdad se aplica en este resumen (orderTotals lo
  // recorta a lo útil del pedido) y lo que el pedido va a ganar al
  // completarse: 3% de los productos ya con descuentos y con el
  // crédito usado restado.
  const creditApplied = totals.creditApplied;
  // La monedita que vuela al Total: cuando el crédito APLICADO
  // sube (tocar «Usar todo» o escribir un monto mayor), una moneda
  // sale de la tarjeta del crédito hacia el renglón del Total
  // mientras éste cuenta hacia abajo. Al bajar el crédito no vuela
  // nada (el total solo cuenta de vuelta). Con movimiento reducido
  // no hay vuelo. Un respiro de 900 ms entre vuelos evita la
  // lluvia de monedas al escribir el monto tecla a tecla.
  const creditCardRef = useRef<HTMLDivElement | null>(null);
  const [coinFlight, setCoinFlight] = useState<CreditCoinFlightState | null>(
    null,
  );
  const coinFlightSeq = useRef(0);
  const prevCreditApplied = useRef(creditApplied);
  const lastCoinAt = useRef(0);
  useEffect(() => {
    const prev = prevCreditApplied.current;
    prevCreditApplied.current = creditApplied;
    if (creditApplied <= prev) return;
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const now = performance.now();
    if (now - lastCoinAt.current < 900) return;
    const card = creditCardRef.current;
    const target = document.getElementById("cart-credit-total");
    if (!card || !target) return;
    lastCoinAt.current = now;
    const coinEl = card.querySelector("[data-credit-coin]");
    const rect = (coinEl ?? card).getBoundingClientRect();
    setCoinFlight({
      id: ++coinFlightSeq.current,
      from: {
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2,
      },
    });
  }, [creditApplied]);
  const creditEarnEstimate = checkoutAccount
    ? Math.round(
        (Math.max(0, totals.subtotal - discount - totals.creditOnProducts) * 3) /
          100,
      )
    : 0;
  // El pago incrustado manda cuando el cliente paga con tarjeta
  // nueva («Otra tarjeta» o sin billetera) y la clave publicable
  // está disponible: el botón principal confirma el cargo dentro
  // del panel y su estado sigue la fase del formulario.
  const embeddedActive =
    payMethod === "tarjeta" &&
    selectedCardId === null &&
    !!embeddedPublishableKey;
  // Lo que el cliente paga de envío con impuestos incluidos, para
  // comparar los dos modos en el selector: el total con ese envío
  // menos el total sin envío (en básico, el envío más sus TPS/TVQ;
  // en exprés, la tarifa más el traspaso de los impuestos del
  // socio: en ambos casos con la misma regla de orderTotals que
  // usa el servidor, así el precio mostrado es el cobro exacto).
  const shippingAllIn = (fee: number, express = false): number =>
    unifiedOrderTotals({ restaurantSubtotal: subtotal, marketGravada: marketTotals.gravada, marketCero: marketTotals.subtotal - marketTotals.gravada, tip, deliveryFee: fee, discount: discountAllocation, expressDelivery: express }).total -
    unifiedOrderTotals({ restaurantSubtotal: subtotal, marketGravada: marketTotals.gravada, marketCero: marketTotals.subtotal - marketTotals.gravada, tip, discount: discountAllocation }).total;
  // La tarjeta guardada elegida para pagar sin salir de la app (si
  // eligió una en la sección de pago).
  const selectedCard =
    walletCards.find((card) => card.id === selectedCardId) ?? null;

  // Menú completo sin salir del carrito: el panel va abierto o
  // cerrado sobre este mismo panel; las filas se arman con las
  // secciones visibles en su orden real y con el menú de trabajo
  // de ESTA sucursal (lo no disponible o agotado ya viene fuera,
  // igual que en el menú principal). Los tacos se despliegan por
  // presentación, como en Inicio.
  const [menuPanelOpen, setMenuPanelOpen] = useState(false);
  const panelGroups = categories
    .map((category) => {
      const rows: CartMenuRow[] = [];
      menu.forEach((entry, index) => {
        // El platillo aparece bajo CADA sección suya (membresías,
        // migración 0055), conservando el orden global del menú.
        if (!(entry.categories ?? [entry.category]).includes(category)) return;
        const itemData = menuItems.find((item) => item.key === entry.key);
        if (!itemData) return;
        if (entry.kind === "tacos") {
          for (const [label, cents] of Object.entries(entry.variants)) {
            rows.push({
              id: entry.key + "|" + label,
              name:
                label === "1 taco"
                  ? tx(label)
                  : t("Combo {variant}", { variant: tx(label) }),
              meta: tx(itemData.description || describeDish(entry, label)),
              priceText: money(cents),
              photo: variantPhoto(itemData, label),
              onPick: () => onOpenDish(index, label),
            });
          }
        } else {
          const prices = Object.values(entry.variants);
          const minPrice = Math.min(...prices);
          rows.push({
            id: entry.key,
            name: tx(entry.name),
            meta: tx(
              itemData.description ||
                describeDish(entry, Object.keys(entry.variants)[0] ?? ""),
            ),
            priceText:
              prices.length > 1
                ? t("Desde {price}", { price: money(minPrice) })
                : money(minPrice),
            photo: productPhoto(itemData),
            onPick: () => onOpenDish(index),
          });
        }
      });
      return { category, rows };
    })
    .filter((group) => group.rows.length > 0);
  const cartCount = cart.reduce((sum, line) => sum + line.count, 0);

  return (
    <div className="sheet-in fixed inset-0 z-40 bg-[var(--surface)]" role="dialog" aria-modal="true" aria-label={t("Tu pedido")}>
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col">
        <div className="flex shrink-0 items-center gap-3 px-5 pt-4">
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Cerrar el carrito")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <div>
            <h2 className="text-xl font-bold leading-tight">{t("Tu pedido")}</h2>
            <p className="text-sm text-[var(--dim)]">El Mariachi · {branch}</p>
            {branchNotice ? (
              <p className="mt-0.5 text-sm font-semibold text-[#a31621]">
                {terr(branchNotice)}
              </p>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
          {cart.length === 0 && marketLines.length === 0 ? (
            <>
              <div className="mt-16 text-center">
              <p className="text-lg font-semibold">{t("Tu carrito está vacío")}</p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {t("Cuando agregues platillos, aparecerán aquí.")}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 min-h-11 rounded-full bg-black px-6 font-semibold text-white"
              >
                {t("Ver el menú")}
              </button>
              </div>
            </>
          ) : (
            <>
              <MarketCartSection
                lines={marketLines}
                onSetQty={onMarketQty}
                onRemove={onMarketRemove}
              />
              <div className="divide-y divide-[var(--border)]">
                {cart.map((line, index) => {
                  const pricedLine = priced[index];
                  if (!pricedLine) return null;
                  // Límite de unidades de este platillo por pedido
                  // (Etapa 3): el carrito suma TODAS las líneas
                  // del mismo platillo y no deja pasar del límite,
                  // con su nota amable; el servidor lo valida
                  // igual al ordenar.
                  const itemLimit = menu[line.product]?.orderLimit ?? null;
                  const itemUnits =
                    itemLimit != null
                      ? cart.reduce(
                          (sum, candidate) =>
                            candidate.product === line.product
                              ? sum + candidate.count
                              : sum,
                          0,
                        )
                      : 0;
                  const atItemLimit =
                    itemLimit != null && itemUnits >= itemLimit;
                  const { dish, details } = ticketLine(pricedLine);
                  const dishText = translateTicketPart(lang, "dish", dish);
                  const lineDiscount = lineDiscountAt(index);
                  const lineTotal = pricedLine.cents * line.count;
                  const lineEntry = menu[line.product];
                  const lineItem = lineEntry
                    ? menuItems.find((item) => item.key === lineEntry.key)
                    : undefined;
                  return (
                    <section key={index} className="py-4">
                      <div className="flex gap-3">
                        <CartLineThumb
                          photo={ownLinePhoto(lineItem, line.variant)}
                          category={lineEntry?.category ?? ""}
                        />
                        <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-semibold">{dishText}</h3>
                        {lineDiscount > 0 ? (
                          <span className="shrink-0 text-right">
                            <b>{money(lineTotal - lineDiscount)}</b>
                            <span className="block text-xs font-medium text-[var(--dim)] line-through">
                              {money(lineTotal)}
                            </span>
                          </span>
                        ) : (
                          <b className="shrink-0">{money(lineTotal)}</b>
                        )}
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
                        {details
                          .map(
                            ([field, value]) =>
                              translateTicketPart(lang, "field", field) +
                              ": " +
                              translateTicketPart(lang, "value", value),
                          )
                          .join(" · ")}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--dim)]">
                        {t("{count} × {price} c/u", {
                          count: line.count,
                          price: money(pricedLine.cents),
                        })}
                      </p>
                      {lineDiscount > 0 && appliedPromo ? (
                        <p className="mt-0.5 text-xs font-bold text-[#0d6e35]">
                          {t("Con el cupón {code}: te ahorras {amount} en este platillo", {
                            code: appliedPromo.code,
                            amount: money(lineDiscount),
                          })}
                        </p>
                      ) : null}
                      <div className="mt-3 flex items-center justify-between">
                        <div className="flex items-center gap-1 rounded-full bg-[var(--space-surface-alt)] p-1">
                          <button
                            type="button"
                            aria-label={t("Quitar una unidad de {dish}", { dish: dishText })}
                            disabled={busy}
                            onClick={() => {
                              const next = [...cart];
                              if (line.count <= 1) next.splice(index, 1);
                              else next[index] = { ...line, count: line.count - 1 };
                              setCart(next);
                            }}
                            className="flex h-9 w-9 items-center justify-center rounded-full font-bold disabled:opacity-40"
                          >
                            −
                          </button>
                          <b className="w-5 text-center text-sm">{line.count}</b>
                          <button
                            type="button"
                            aria-label={t("Agregar una unidad de {dish}", { dish: dishText })}
                            disabled={busy || line.count >= 99 || atItemLimit}
                            onClick={() => {
                              const next = [...cart];
                              next[index] = { ...line, count: line.count + 1 };
                              setCart(next);
                            }}
                            className="flex h-9 w-9 items-center justify-center rounded-full font-bold disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setCart(cart.filter((_, i) => i !== index))}
                          className="text-sm font-semibold text-[var(--dim)] underline underline-offset-2 disabled:opacity-40"
                        >
                          {t("Eliminar")}
                        </button>
                      </div>
                      {atItemLimit && itemLimit != null ? (
                        <p className="mt-2 text-xs font-semibold text-[#a31621]">
                          {t(
                            "De este platillo puedes pedir hasta {limit} por pedido.",
                            { limit: itemLimit },
                          )}
                        </p>
                      ) : null}
                        </div>
                      </div>
                    </section>
                  );
                })}
              </div>

              <section
                className="mt-6"
                aria-label={t("Completa tu pedido")}
              >
                <h3 className="text-base font-bold">
                  {t("Completa tu pedido")}
                </h3>
                {suggestionKeys.length > 0 ? (
                  <div className="-mx-1 mt-3 flex snap-x snap-proximity gap-3 overflow-x-auto px-1 pb-2 pt-1">
                    {suggestionKeys.map((key) => {
                      const product = menu.findIndex(
                        (entry) => entry.key === key,
                      );
                      const entry = menu[product];
                      const item = menuItems.find(
                        (candidate) => candidate.key === key,
                      );
                      if (!entry || !item) return null;
                      const prices = Object.values(entry.variants);
                      const minPrice = Math.min(...prices);
                      const name = tx(item.name);
                      // Tarjeta con el mismo lenguaje de las del menú:
                      // caja blanca de radio generoso con sombra suave,
                      // foto cuadrada que llena su marco y el «+» negro
                      // en círculo blanco colgando de la esquina de la
                      // foto. El riel deja ver dos tarjetas completas y
                      // un asomo limpio de la siguiente, con snap suave.
                      // Todo sigue pasando por addSuggestion: el look
                      // cambia, el comportamiento no.
                      return (
                        <article
                          key={key}
                          className="card-press w-[9.5rem] shrink-0 snap-start rounded-[18px] bg-white p-2.5 pb-3 shadow-[0_2px_14px_rgba(0,0,0,0.07)] ring-1 ring-black/5"
                        >
                          <div className="relative">
                            <button
                              type="button"
                              aria-label={t("Ver {name}", { name })}
                              onClick={() => {
                                if (!busy) addSuggestion(key);
                              }}
                              className="block w-full cursor-pointer"
                            >
                              <span className="relative block aspect-square overflow-hidden rounded-xl bg-[#f7f5f1] ring-1 ring-black/5">
                                <img
                                  src={productPhoto(item)}
                                  alt={t("Foto de {name}", { name })}
                                  loading="lazy"
                                  decoding="async"
                                  className="h-full w-full object-cover object-center"
                                />
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label={t("Agregar {name}", { name })}
                              disabled={busy}
                              onClick={() => addSuggestion(key)}
                              className="absolute -bottom-3.5 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-white text-black shadow-md ring-1 ring-black/10 disabled:opacity-40"
                            >
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 24 24"
                                className="h-[18px] w-[18px]"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                              >
                                <path d="M12 5v14M5 12h14" />
                              </svg>
                            </button>
                          </div>
                          <div
                            onClick={() => {
                              if (!busy) addSuggestion(key);
                            }}
                            className="mt-5 cursor-pointer px-0.5"
                          >
                            <p className="line-clamp-2 min-h-[2.6rem] text-sm font-semibold leading-snug">
                              {name}
                            </p>
                            <p className="mt-0.5 text-sm font-semibold">
                              {prices.length > 1
                                ? t("Desde {price}", {
                                    price: money(minPrice),
                                  })
                                : money(minPrice)}
                            </p>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => setMenuPanelOpen(true)}
                  className="card-press mt-3 flex min-h-12 w-full items-center gap-3 rounded-[18px] bg-white px-4 py-3 text-left shadow-[0_2px_14px_rgba(0,0,0,0.07)] ring-1 ring-black/5"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      className="h-5 w-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 6.5C10.6 4.9 8.6 4.2 5.5 4.2c-.8 0-1.5.1-1.5.1v13.4s.7-.1 1.5-.1c3.1 0 5.1.7 6.5 2.3 1.4-1.6 3.4-2.3 6.5-2.3.8 0 1.5.1 1.5.1V4.3s-.7-.1-1.5-.1c-3.1 0-5.1.7-6.5 2.3z" />
                      <path d="M12 6.5v13.4" />
                    </svg>
                  </span>
                  <span className="min-w-0 flex-1 font-semibold">
                    {t("Ver todo el menú")}
                  </span>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-5 w-5 shrink-0 text-[var(--dim)]"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </button>
              </section>

              <fieldset className="mt-6">
                <legend className="text-base font-bold">{t("Propina")}</legend>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {t("Opcional, sobre el subtotal. Gracias por apoyar al equipo.")}
                </p>
                <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label={t("Elige tu propina")}>
                  {TIP_PERCENTS.map((percent) => {
                    const selected = tipPercent === percent;
                    return (
                      <button
                        key={percent}
                        type="button"
                        aria-pressed={selected}
                        aria-label={
                          percent === 0
                            ? t("Sin propina")
                            : t("Propina del {percent}%: {amount}", {
                                percent,
                                amount: money(
                                  tipCentsFor(
                                    subtotal + marketTotals.subtotal,
                                    percent,
                                  ),
                                ),
                              })
                        }
                        disabled={busy}
                        onClick={() => setTipPercent(percent)}
                        className={
                          "min-h-12 rounded-lg px-2 py-2 text-center disabled:opacity-40 " +
                          (selected
                            ? "bg-black text-white"
                            : "bg-[var(--space-surface-alt)]")
                        }
                      >
                        <span className="block text-sm font-bold">
                          {percent === 0 ? t("Sin propina") : percent + "%"}
                        </span>
                        {percent > 0 ? (
                          <span className={"block text-xs " + (selected ? "text-white/70" : "text-[var(--dim)]")}>
                            {money(
                              tipCentsFor(subtotal + marketTotals.subtotal, percent),
                            )}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {cart.length > 0 ? (
              <div className="mt-6">
                <h3 className="text-base font-bold">{t("Cupón de descuento")}</h3>
                {appliedPromo ? (
                  <div className="mt-2 flex items-start justify-between gap-3 rounded-lg bg-[#e8f7ee] px-4 py-3">
                    <p className="min-w-0 text-sm">
                      <b className="text-base">{appliedPromo.code}</b>
                      <span className="block font-medium text-[#0d6e35]">
                        {appliedPromo.description}
                        {couponDiscount > 0
                          ? t(" · Te ahorras {amount}", { amount: money(couponDiscount) })
                          : ""}
                      </span>
                      {promoBelowMinimum ? (
                        <span className="block font-semibold text-[#8a5a00]">
                          {t("Este cupón aplica en pedidos desde {min}: agrega {rest} más para usarlo.", {
                            min: money(appliedPromo.minSubtotal),
                            rest: money(appliedPromo.minSubtotal - subtotal),
                          })}
                        </span>
                      ) : couponDiscount === 0 &&
                        appliedPromo.kind === PROMO_KIND_BOGO ? (
                        <span className="block font-semibold text-[#8a5a00]">
                          {t("Agrega al menos {n} piezas de «{name}» para que aplique la promoción.", {
                            n: appliedPromo.buyQty + appliedPromo.getQty,
                            name: appliedPromo.itemName
                              ? tx(appliedPromo.itemName)
                              : t("el platillo"),
                          })}
                        </span>
                      ) : couponDiscount === 0 &&
                        appliedPromo.kind === PROMO_KIND_PERCENT &&
                        appliedPromo.itemKeys.length > 0 ? (
                        <span className="block font-semibold text-[#8a5a00]">
                          {t("Este cupón solo descuenta en los platillos de la promoción ({names}): agrega alguno para que aplique.", {
                            names: appliedPromo.itemNames
                              .map((itemName) => tx(itemName))
                              .join(", "),
                          })}
                        </span>
                      ) : null}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        onRemovePromo();
                        setCouponMessage("");
                      }}
                      aria-label={t("Quitar el cupón {code}", { code: appliedPromo.code })}
                      className="shrink-0 text-sm font-bold text-[#0d6e35] underline underline-offset-2 disabled:opacity-40"
                    >
                      {t("Quitar")}
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="mt-2 flex gap-2">
                      <label htmlFor="coupon-code" className="sr-only">
                        {t("Código del cupón")}
                      </label>
                      <input
                        id="coupon-code"
                        aria-label={t("Código del cupón")}
                        {...FIELDS.validateCoupon.code}
                        value={couponInput}
                        onChange={(event) =>
                          setCouponInput(event.target.value.toUpperCase())
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && couponInput.trim()) {
                            event.preventDefault();
                            validateCoupon.mutate(couponInput.trim());
                          }
                        }}
                        autoComplete="off"
                        autoCapitalize="characters"
                        placeholder={t("Ej. 2X1QUESABIRRIA")}
                        className="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 font-semibold uppercase outline-none placeholder:font-normal placeholder:normal-case placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                      />
                      <button
                        type="button"
                        disabled={
                          busy ||
                          validateCoupon.isPending ||
                          !couponInput.trim()
                        }
                        onClick={() =>
                          validateCoupon.mutate(couponInput.trim())
                        }
                        className="min-h-12 shrink-0 rounded-lg bg-black px-5 font-semibold text-white disabled:opacity-40"
                      >
                        {validateCoupon.isPending ? t("Revisando…") : t("Aplicar")}
                      </button>
                    </div>
                    {couponMessage ? (
                      <p
                        role="alert"
                        className="mt-2 text-sm font-semibold text-[#a31621]"
                      >
                        {couponMessage}
                      </p>
                    ) : (
                      <p className="mt-1 text-sm text-[var(--dim)]">
                        {t("Si tienes un código de promoción, escríbelo y toca Aplicar: el descuento se ve en el recibo antes de pagar.")}
                      </p>
                    )}
                  </>
                )}
              </div>
              ) : null}

              <div className="mt-6 border-t border-[var(--border)] pt-4">
                <h3 className="text-base font-bold">
                  {t("Resumen de tu pedido")}
                </h3>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {isDelivery
                    ? t("Entrega en {address}", {
                        address:
                          deliveryAddress.trim() +
                          (deliveryUnit.trim()
                            ? ` · ${deliveryUnit.trim()}`
                            : ""),
                      })
                    : t("Recogida en {branch}", { branch })}
                  {" · "}
                  {scheduled
                    ? t("Hoy a las {time}", { time: pickupTime })
                    : isDelivery &&
                        deliveryMode === "expres" &&
                        expressQuote?.etaMinutes != null
                      ? t("Llega en ~{min} min", {
                          min: expressQuote.etaMinutes,
                        })
                      : t("Lo antes posible")}
                </p>
                {discountIsWelcome ? (
                  <p className="mt-3 rounded-lg bg-[#fff7e6] px-4 py-3 text-sm font-semibold">
                    {checkoutAccount?.invitedByName
                      ? t(
                          "{name} te invitó: tu descuento de bienvenida del 30% ya va aplicado en este primer pedido.",
                          { name: checkoutAccount.invitedByName },
                        )
                      : t(
                          "Tu descuento de bienvenida del 30% ya va aplicado en este primer pedido.",
                        )}
                  </p>
                ) : null}
                {cart.length > 0 && checkoutAccount && creditAvailable > 0 ? (
                  <div
                    ref={creditCardRef}
                    className="mt-3 rounded-[18px] bg-white p-4 shadow-[0_2px_14px_rgba(0,0,0,0.07)] ring-1 ring-black/5"
                  >
                    <div className="flex items-center gap-3">
                      <CreditCoin size={42} />
                      <div className="min-w-0">
                        <p className="text-sm font-bold leading-tight">
                          {t("Crédito Mariachi")}
                        </p>
                        <p className="text-xs leading-tight text-[var(--dim)]">
                          {t("Úsalo como dinero en este pedido")}
                        </p>
                      </div>
                      <div className="ml-auto shrink-0 text-right">
                        <p className="text-xl font-extrabold leading-tight tabular-nums">
                          {money(creditAvailable)}
                        </p>
                        <p className="text-xs leading-tight text-[var(--dim)]">
                          {t("disponibles")}
                        </p>
                      </div>
                    </div>
                    <div
                      id="cart-credit-choice"
                      role="radiogroup"
                      aria-label={t("Usar mi crédito")}
                      className="mt-3 grid grid-cols-3 gap-1 rounded-full bg-[var(--space-surface-alt)] p-1"
                    >
                      {(
                        [
                          { value: "none", label: t("No usar") },
                          { value: "all", label: t("Usar todo") },
                          { value: "custom", label: t("Otro monto") },
                        ] as const
                      ).map((option) => {
                        const selected = creditChoice === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            data-credit-choice={option.value}
                            onClick={() => setCreditChoice(option.value)}
                            className={
                              "min-h-11 rounded-full px-1 text-sm font-bold transition-colors " +
                              (selected
                                ? "bg-[var(--accent)] text-white shadow"
                                : "text-[var(--dim)]")
                            }
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                    {creditChoice === "custom" ? (
                      <div className="relative mt-3">
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-bold text-[var(--dim)]"
                        >
                          $
                        </span>
                        <input
                          id="cart-credit-amount"
                          aria-label={t("Monto de crédito a usar")}
                          value={creditCustom}
                          onChange={(event) => setCreditCustom(event.target.value)}
                          inputMode="decimal"
                          placeholder="0.00"
                          className="min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] py-2 pl-8 pr-4 font-semibold outline-none focus:ring-2 focus:ring-black"
                        />
                      </div>
                    ) : null}
                    {creditChoice === "custom" &&
                    creditRequested > creditApplied ? (
                      <p className="mt-2 text-sm font-semibold text-[#8a5a00]">
                        {t(
                          "En este pedido solo se aplican {amount} de crédito.",
                          { amount: money(creditApplied) },
                        )}
                      </p>
                    ) : null}
                    {creditApplied > 0 ? (
                      <p className="mt-2 text-sm text-[var(--dim)]">
                        {t("Se aplican {amount} de tu crédito en este pedido.", {
                          amount: money(creditApplied),
                        })}
                      </p>
                    ) : null}
                    {creditApplied > 0 && totalsAll.total === 0 ? (
                      <p className="mt-2 text-sm font-semibold text-[#0a6b38]">
                        {t(
                          "Tu crédito cubre todo el pedido: no necesitas pagar nada más.",
                        )}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <div className="mt-3">
                  <ReceiptBreakdown
                  animate
                  subtotal={subtotal}
                  marketSubtotal={marketTotals.subtotal}
                  discount={totals.discount}
                  couponCode={discountIsWelcome ? null : (appliedPromo?.code ?? null)}
                  discountSource={discountIsWelcome ? "welcome" : null}
                  deliveryFee={totals.deliveryFee}
                  expressPassThrough={expressSelected}
                  deliveryKm={deliveryQuote ? deliveryQuote.km : null}
                  showDelivery={isDelivery}
                  deliveryFeeNode={
                    deliveryQuote
                      ? undefined
                      : quoteBusy
                        ? t("Calculando…")
                        : t("Por calcular")
                  }
                  tps={totalsAll.tps}
                  tvq={totalsAll.tvq}
                  tip={totals.tip}
                  tipPercent={tipPercent}
                  total={totalsAll.total}
                  totalValue={
                    <span id="cart-credit-total" className="inline-block tabular-nums">
                      <AnimatedMoney value={totalsAll.total} />
                    </span>
                  }
                  creditUsed={creditApplied}
                />
                </div>
                {checkoutAccount && creditEarnEstimate > 0 ? (
                  <p className="mt-2 text-sm font-semibold text-[#0a6b38]">
                    {marketTotals.subtotal > 0
                      ? t("Con este pedido ganarás {amount} CAD de Crédito Mariachi — tu compra de Mariachi Market también cuenta para tu 3%", { amount: money(creditEarnEstimate) })
                      : t("Con este pedido ganarás {amount} CAD de Crédito Mariachi", { amount: money(creditEarnEstimate) })}
                  </p>
                ) : null}
              </div>

              <fieldset className="mt-6" id={CHECKOUT_ANCHORS.fulfillment}>
                <legend className="text-base font-bold">{t("Entrega o recogida")}</legend>
                {localMode ? (
                  <div className="mt-2">
                    {/* Modo local: un solo control segmentado,
                        nunca un formulario — «Comer aquí» o «Para
                        llevar», como el selector del encabezado. */}
                    <div
                      role="group"
                      aria-label={t("Entrega o recogida")}
                      className="flex overflow-hidden rounded-full bg-[var(--space-surface-alt)] text-sm font-semibold"
                    >
                      <button
                        type="button"
                        aria-pressed={isDineIn}
                        onClick={() => setFulfillment("sala")}
                        className={
                          "min-h-12 flex-1 px-3 " +
                          (isDineIn ? "bg-black text-white" : "text-[var(--dim)]")
                        }
                      >
                        {t("Comer aquí")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={fulfillment === "recoger"}
                        onClick={() => setFulfillment("recoger")}
                        className={
                          "min-h-12 flex-1 px-3 " +
                          (fulfillment === "recoger"
                            ? "bg-black text-white"
                            : "text-[var(--dim)]")
                        }
                      >
                        {t("Para llevar")}
                      </button>
                    </div>
                    <p className="mt-2 text-sm text-[var(--dim)]">
                      {isDineIn
                        ? t("Pide desde tu mesa: cuando tu código salga en la pantalla, pasa al mostrador.")
                        : t("Para llevar a casa: pasa al mostrador cuando tu código salga en la pantalla.")}
                    </p>
                  </div>
                ) : (
                <div className="mt-2 divide-y divide-[var(--border)]">
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 py-3">
                    <input
                      type="radio"
                      name="entrega"
                      checked={!isDelivery}
                      onChange={() => setFulfillment("recoger")}
                      className="h-5 w-5 shrink-0 accent-black"
                    />
                    <span className="text-sm">
                      <b className="text-base">{t("Recoger en tienda")}</b>
                      <span className="block text-[var(--dim)]">
                        {t("{branch}, Montréal · Sin costo", { branch })}
                      </span>
                    </span>
                  </label>
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 py-3">
                    <input
                      type="radio"
                      name="entrega"
                      checked={isDelivery}
                      onChange={() => setFulfillment("entrega")}
                      className="h-5 w-5 shrink-0 accent-black"
                    />
                    <span className="text-sm">
                      <b className="text-base">{t("Entrega a domicilio")}</b>
                      <span className="block text-[var(--dim)]">
                        {t("{price} por kilómetro desde la sucursal que elegiste.", {
                          price: "$" + (DELIVERY_CENTS_PER_KM / 100).toFixed(2),
                        })}
                      </span>
                    </span>
                  </label>
                </div>
                )}
                {isDelivery ? (
                  <div className="mt-2 space-y-4">
                    <div className="relative">
                      <label htmlFor="delivery-address" className="text-sm font-semibold">
                        {t("Dirección de entrega")}
                      </label>
                      <input
                        id="delivery-address"
                        aria-label={t("Dirección de entrega")}
                        {...FIELDS.createOrder.deliveryAddress}
                        value={deliveryAddress}
                        onChange={(event) => {
                          setDeliveryAddress(event.target.value);
                          clearFieldError("address");
                        }}
                        onFocus={() => {
                          if (addressSuggestions.length > 0) {
                            setSuggestionsOpen(true);
                          }
                        }}
                        onBlur={() => {
                          // Se cierra con un respiro para que el toque
                          // sobre una sugerencia alcance a registrarse.
                          window.setTimeout(() => setSuggestionsOpen(false), 200);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") setSuggestionsOpen(false);
                        }}
                        autoComplete="off"
                        role="combobox"
                        aria-expanded={suggestionsOpen && addressSuggestions.length > 0}
                        aria-controls="address-suggestions"
                        aria-autocomplete="list"
                        placeholder="Ej. 3675 rue Masson"
                        className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                      />
                      {fieldErrors.address ? (
                        <p
                          role="alert"
                          className="mt-1 text-sm font-semibold text-[#a31621]"
                        >
                          {fieldErrors.address}
                        </p>
                      ) : null}
                      <p className="mt-1 text-sm text-[var(--dim)]">
                        {t("Empieza a escribir y toca tu dirección en la lista: el código postal se llena solo.")}
                      </p>
                      {suggestionsOpen && addressSuggestions.length > 0 ? (
                        <ul
                          id="address-suggestions"
                          role="listbox"
                          aria-label={t("Direcciones sugeridas")}
                          className="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-lg bg-[var(--surface)] shadow-lg ring-1 ring-black/10"
                        >
                          {addressSuggestions.map((suggestion) => (
                            <li key={suggestion.placeId} role="option" aria-selected={false}>
                              <button
                                type="button"
                                aria-label={
                                  t("Usar la dirección {label}", {
                                    label: suggestion.label,
                                  }) +
                                  (suggestion.postalCode
                                    ? t(", código postal {code}", {
                                        code: suggestion.postalCode,
                                      })
                                    : "")
                                }
                                onClick={() => onPickAddress(suggestion)}
                                className="flex min-h-12 w-full flex-col justify-center px-4 py-2 text-left hover:bg-[var(--space-surface-alt)]"
                              >
                                <span className="text-sm font-semibold">
                                  {suggestion.streetAddress}
                                </span>
                                <span className="text-sm text-[var(--dim)]">
                                  {suggestion.city}
                                  {suggestion.postalCode
                                    ? " · " + suggestion.postalCode
                                    : ""}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                    <div>
                      <label htmlFor="delivery-postal" className="text-sm font-semibold">
                        {t("Código postal")}
                      </label>
                      <input
                        id="delivery-postal"
                        aria-label={t("Código postal")}
                        {...FIELDS.createOrder.deliveryPostalCode}
                        value={deliveryPostal}
                        onChange={(event) => setDeliveryPostal(event.target.value)}
                        autoComplete="postal-code"
                        placeholder="H1X 1S9"
                        className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                      />
                    </div>
                    <div>
                      <label htmlFor="delivery-unit" className="text-sm font-semibold">
                        {t("Departamento / apartamento")}{" "}
                        <span className="font-normal text-[var(--dim)]">{t("(opcional)")}</span>
                      </label>
                      <input
                        id="delivery-unit"
                        aria-label={t("Departamento o apartamento")}
                        {...FIELDS.createOrder.deliveryUnit}
                        value={deliveryUnit}
                        onChange={(event) => setDeliveryUnit(event.target.value)}
                        autoComplete="address-line2"
                        placeholder={t("Ej. Apto 4, piso 2")}
                        className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                      />
                    </div>
                    <fieldset>
                      <legend className="text-sm font-semibold">
                        {t("¿Cómo te entregamos el pedido?")}
                      </legend>
                      <div className="mt-1 divide-y divide-[var(--border)]">
                        <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2.5">
                          <input
                            type="radio"
                            name="entrega-en-mano"
                            checked={deliveryHandoff === HANDOFF_DOOR}
                            onChange={() => setDeliveryHandoff(HANDOFF_DOOR)}
                            className="h-5 w-5 shrink-0 accent-black"
                          />
                          <span className="text-sm">
                            <b>{HANDOFF_LABELS_I18N[lang][HANDOFF_DOOR]}</b>
                            <span className="block text-[var(--dim)]">
                              {t("El repartidor deja tu pedido en la puerta y te avisa.")}
                            </span>
                          </span>
                        </label>
                        <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2.5">
                          <input
                            type="radio"
                            name="entrega-en-mano"
                            checked={deliveryHandoff === HANDOFF_IN_PERSON}
                            onChange={() => setDeliveryHandoff(HANDOFF_IN_PERSON)}
                            className="h-5 w-5 shrink-0 accent-black"
                          />
                          <span className="text-sm">
                            <b>{HANDOFF_LABELS_I18N[lang][HANDOFF_IN_PERSON]}</b>
                            <span className="block text-[var(--dim)]">
                              {t("El repartidor te lo entrega en la mano.")}
                            </span>
                          </span>
                        </label>
                      </div>
                    </fieldset>
                    <div>
                      <label htmlFor="delivery-access" className="text-sm font-semibold">
                        {t("Clave de acceso del edificio")}{" "}
                        <span className="font-normal text-[var(--dim)]">{t("(opcional)")}</span>
                      </label>
                      <input
                        id="delivery-access"
                        aria-label={t("Clave de acceso del edificio")}
                        {...FIELDS.createOrder.deliveryAccessCode}
                        value={deliveryAccessCode}
                        onChange={(event) => setDeliveryAccessCode(event.target.value)}
                        autoComplete="off"
                        placeholder={t("Ej. 4521# o timbre 204")}
                        className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                      />
                    </div>
                    <div>
                      <label htmlFor="delivery-notes" className="text-sm font-semibold">
                        {t("Instrucciones para el repartidor")}{" "}
                        <span className="font-normal text-[var(--dim)]">{t("(opcional)")}</span>
                      </label>
                      <textarea
                        id="delivery-notes"
                        aria-label={t("Instrucciones para el repartidor")}
                        {...FIELDS.createOrder.deliveryNotes}
                        value={deliveryNotes}
                        onChange={(event) => setDeliveryNotes(event.target.value)}
                        rows={2}
                        placeholder={t("Ej. Entrada por el costado, deja el pedido junto a la planta")}
                        className="mt-1.5 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2.5 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                      />
                    </div>
                    {deliveryQuote ? (
                      <fieldset>
                        <legend className="text-sm font-semibold">
                          {t("Tipo de entrega")}
                        </legend>
                        <div
                          className="mt-1 divide-y divide-[var(--border)]"
                          role="radiogroup"
                          aria-label={t("Tipo de entrega")}
                        >
                          <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2.5">
                            <input
                              type="radio"
                              name="delivery-mode"
                              checked={deliveryMode === "basico"}
                              onChange={() => setDeliveryMode("basico")}
                              className="h-5 w-5 shrink-0 accent-black"
                            />
                            <span className="min-w-0 text-sm">
                              <b>{t("Delivery básico")}</b>
                              <span className="block text-[var(--dim)]">
                                {t("Con nuestro repartidor · {km} km", {
                                  km: deliveryQuote.km.toFixed(1),
                                })}
                              </span>
                              {/* Nota fija de siempre (PR #25): el
                                  tiempo de cocina ya no se muestra
                                  antes de pedir (corrección del
                                  dueño, 2026-12-03); aparece solo en
                                  el seguimiento, con el pedido ya
                                  hecho. */}
                              <span className="block text-xs text-[var(--dim)]">
                                {t("El tiempo puede ser de 45 a 80 minutos")}
                              </span>
                            </span>
                            <b className="ml-auto shrink-0">
                              {money(shippingAllIn(deliveryQuote.fee))}
                            </b>
                          </label>
                          {expressAvailable ? (
                            <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2.5">
                              <input
                                type="radio"
                                name="delivery-mode"
                                checked={deliveryMode === "expres"}
                                onChange={() => setDeliveryMode("expres")}
                                className="h-5 w-5 shrink-0 accent-black"
                              />
                              <span className="min-w-0 text-sm">
                                <b>{t("Exprés")}</b>
                                <span className="block text-[var(--dim)]">
                                  {expressQuote.etaMinutes != null
                                    ? t("Llega en ~{min} min", {
                                        min: expressQuote.etaMinutes,
                                      })
                                    : t("La opción rápida, con un repartidor externo")}
                                </span>
                              </span>
                              <b className="ml-auto shrink-0">
                                {money(shippingAllIn(expressQuote.fee, true))}
                              </b>
                            </label>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-[var(--dim)]">
                          {t("Precios de envío con impuestos incluidos. Si cambias la dirección o la sucursal, se actualizan solos.")}
                        </p>
                      </fieldset>
                    ) : quoteError ? (
                      <p className="rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]" role="alert">
                        {terr(quoteError)}
                      </p>
                    ) : quoteBusy ? (
                      <p className="rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm" aria-live="polite">
                        {t("Calculando el envío…")}
                      </p>
                    ) : (
                      <p className="text-sm text-[var(--dim)]">
                        {t("El costo de envío se calcula solo en cuanto escribas tu dirección y tu código postal.")}
                      </p>
                    )}
                  </div>
                ) : null}
              </fieldset>

              <div className="mt-6 space-y-4">
                <div>
                  <label htmlFor="pickup-name" className="text-sm font-semibold">
                    {isDelivery || isDineIn ? t("Nombre") : t("Nombre para recoger")}
                  </label>
                  <input
                    id="pickup-name"
                    aria-label={isDelivery || isDineIn ? t("Nombre") : t("Nombre para recoger")}
                    {...FIELDS.createOrder.name}
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      clearFieldError("name");
                    }}
                    autoComplete="name"
                    placeholder={t("Tu nombre")}
                    className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                  />
                  {fieldErrors.name ? (
                    <p
                      role="alert"
                      className="mt-1 text-sm font-semibold text-[#a31621]"
                    >
                      {fieldErrors.name}
                    </p>
                  ) : null}
                </div>
                <div>
                  <label htmlFor="pickup-phone" className="text-sm font-semibold">
                    {t("Teléfono")}
                  </label>
                  <PhoneInput
                    id="pickup-phone"
                    ariaLabel={t("Teléfono")}
                    inputProps={{ ...FIELDS.createOrder.phone }}
                    value={phone}
                    onChange={(next) => {
                      setPhone(next);
                      clearFieldError("phone");
                    }}
                    placeholder="514 555 1234"
                    className="mt-1.5"
                    inputClassName="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                  />
                  {fieldErrors.phone ? (
                    <p
                      role="alert"
                      className="mt-1 text-sm font-semibold text-[#a31621]"
                    >
                      {fieldErrors.phone}
                    </p>
                  ) : null}
                </div>
                {!checkoutAccount && !accountToken ? (
                  <div>
                    <label
                      htmlFor="checkout-email"
                      className="text-sm font-semibold"
                    >
                      {t("Correo (opcional)")}
                    </label>
                    <input
                      id="checkout-email"
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      value={guestEmail}
                      onChange={(event) => setGuestEmail(event.target.value)}
                      placeholder={t("tucorreo@ejemplo.com")}
                      className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#6b6b6b] focus:ring-2 focus:ring-black"
                    />
                    <p className="mt-1 text-xs text-[var(--dim)]">
                      {t(
                        "Para enviarte el enlace de tu pedido y guardar tus datos",
                      )}
                    </p>
                  </div>
                ) : null}
              </div>

              {/* «Comer aquí» no tiene hora: es siempre «Lo antes
                  posible», así que el bloque de hora ni se pinta. */}
              {!isDineIn ? (
              <fieldset className="mt-7" id={CHECKOUT_ANCHORS.time}>
                <legend className="text-base font-bold">
                  {isDelivery ? t("Hora de entrega") : t("Hora de recogida")}
                </legend>
                <div className="mt-2 divide-y divide-[var(--border)]">
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 py-3">
                    <input
                      type="radio"
                      name={isDelivery ? "entrega-hora" : "recogida"}
                      checked={!scheduled}
                      onChange={() => setPickupTime(PICKUP_ASAP)}
                      className="h-5 w-5 shrink-0 accent-black"
                    />
                    <span className="text-sm">
                      <b className="text-base">{t("Lo antes posible")}</b>
                      <span className="block text-[var(--dim)]">
                        {t("La cocina lo prepara en cuanto entra el pedido.")}
                      </span>
                    </span>
                  </label>
                  <div className="py-3">
                    <label
                      className={
                        "flex min-h-12 items-center gap-3 " +
                        (slots.length ? "cursor-pointer" : "cursor-not-allowed opacity-50")
                      }
                    >
                      <input
                        type="radio"
                        name={isDelivery ? "entrega-hora" : "recogida"}
                        disabled={!slots.length}
                        checked={scheduled}
                        onChange={() => {
                          const first = slots[0];
                          if (first) setPickupTime(first);
                        }}
                        className="h-5 w-5 shrink-0 accent-black"
                      />
                      <span className="text-sm">
                        <b className="text-base">{t("A una hora")}</b>
                        <span className="block text-[var(--dim)]">
                          {slots.length
                            ? isDelivery
                              ? t("Elige la hora de hoy a la que quieres que llegue tu pedido.")
                              : t("Elige la hora de hoy a la que pasas por tu pedido.")
                            : isDelivery
                              ? t("Hoy ya no quedan horas de entrega disponibles en esta sucursal.")
                              : t("Hoy ya no quedan horas de recogida disponibles en esta sucursal.")}
                        </span>
                      </span>
                    </label>
                    {scheduled && slots.length ? (
                      <div className="mt-2">
                        <label
                          htmlFor={isDelivery ? "delivery-time" : "pickup-time"}
                          className="sr-only"
                        >
                          {isDelivery ? t("Hora de entrega") : t("Hora de recogida")}
                        </label>
                        <select
                          id={isDelivery ? "delivery-time" : "pickup-time"}
                          aria-label={isDelivery ? t("Hora de entrega") : t("Hora de recogida")}
                          {...FIELDS.createOrder.pickupTime}
                          value={pickupTime}
                          onChange={(event) => setPickupTime(event.target.value)}
                          className="min-h-12 w-full cursor-pointer rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 font-semibold outline-none focus:ring-2 focus:ring-black"
                        >
                          {slots.map((slot) => (
                            <option key={slot} value={slot}>
                              {t("Hoy a las {slot}", { slot })}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}
                  </div>
                </div>
              </fieldset>
              ) : null}

              <fieldset className="mt-7">
                <legend className="text-base font-bold">
                  {t("¿Cómo quieres continuar?")}
                </legend>
                {checkoutAccount ? (
                  <p className="mt-2 rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
                    {t("Entraste como {name}", {
                      name: checkoutAccount.name || checkoutAccount.email,
                    })}
                    <span className="block font-normal">
                      {checkoutAccount.email}
                    </span>
                  </p>
                ) : accountToken ? (
                  // Con sesión en el dispositivo, mientras la cuenta
                  // carga (o la consulta falla) NO se ofrece entrar
                  // ni seguir como invitado: ya entró. Si el token ya
                  // no vale, el efecto de arriba lo limpia y las
                  // opciones vuelven solas.
                  <p className="mt-2 text-sm text-[var(--dim)]">
                    {t("Revisando tu sesión…")}
                  </p>
                ) : (
                  <>
                    <div className="mt-2 divide-y divide-[var(--border)]">
                      <label className="flex min-h-12 cursor-pointer items-center gap-3 py-3">
                        <input
                          type="radio"
                          name="continuar"
                          checked={continueMode === "guest"}
                          onChange={() => setContinueMode("guest")}
                          className="h-5 w-5 shrink-0 accent-black"
                        />
                        <span className="text-sm">
                          <b className="text-base">
                            {t("Continuar como invitado")}
                          </b>
                          <span className="block text-[var(--dim)]">
                            {t(
                              "Sin cuenta: solo escribe tu nombre y tu teléfono en este pedido.",
                            )}
                          </span>
                        </span>
                      </label>
                      <label className="flex min-h-12 cursor-pointer items-center gap-3 py-3">
                        <input
                          type="radio"
                          name="continuar"
                          checked={continueMode === "login"}
                          onChange={() => setContinueMode("login")}
                          className="h-5 w-5 shrink-0 accent-black"
                        />
                        <span className="text-sm">
                          <b className="text-base">{t("Iniciar sesión")}</b>
                          <span className="block text-[var(--dim)]">
                            {t(
                              "Con tu cuenta tus datos se llenan solos y tus pedidos quedan en tu historial.",
                            )}
                          </span>
                        </span>
                      </label>
                    </div>
                    {continueMode === "login" ? (
                      <div className="mt-3 rounded-2xl border border-[var(--border)] px-4 py-4">
                        <EmailLoginForm
                          profileKey={profileKey}
                          onAdoptProfileKey={onAdoptProfileKey}
                          prefillName={name}
                          prefillPhone={phone}
                          onAuthenticated={(newToken, account) => {
                            onAccountSession(newToken);
                            // Los datos de la cuenta llenan SOLO los
                            // huecos: lo que el cliente ya escribió en
                            // este pedido manda.
                            if (!name.trim() && account.name) {
                              setName(account.name);
                            }
                            if (!phone.trim() && account.phone) {
                              setPhone(account.phone);
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onOpenRegister({
                              name: name || undefined,
                              phone: phone || undefined,
                            })
                          }
                          className="mt-3 min-h-11 w-full rounded-full border border-[var(--border)] px-4 text-sm font-semibold"
                        >
                          {t(
                            "¿No tienes cuenta? Crea la tuya en un minuto",
                          )}
                        </button>
                      </div>
                    ) : null}
                  </>
                )}
              </fieldset>

              <fieldset className="mt-7">
                <legend className="text-base font-bold">{t("Pago")}</legend>
                {isDelivery ? (
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    {t("La entrega a domicilio se paga solo con tarjeta en línea.")}
                  </p>
                ) : null}
                <div className="mt-2 divide-y divide-[var(--border)]">
                  {isDelivery ? null : (
                    <label className="flex min-h-12 cursor-pointer items-center gap-3 py-3">
                      <input
                        type="radio"
                        name="pago"
                        checked={payMethod === "recoger"}
                        onChange={() => setPayMethod("recoger")}
                        className="h-5 w-5 shrink-0 accent-black"
                      />
                      <span className="text-sm">
                        <b className="text-base">
                          {isDineIn
                            ? t("Pagar en el restaurante")
                            : t("Pagar al recoger")}
                        </b>
                        <span className="block text-[var(--dim)]">
                          {isDineIn
                            ? t("Efectivo o tarjeta en caja, cuando pases al mostrador.")
                            : t("Efectivo o tarjeta en caja al recoger tu pedido.")}
                        </span>
                      </span>
                    </label>
                  )}
                  <label
                    className={
                      "flex min-h-12 items-center gap-3 py-3 " +
                      (stripe?.connected ? "cursor-pointer" : "cursor-not-allowed opacity-50")
                    }
                  >
                    <input
                      type="radio"
                      name="pago"
                      disabled={!stripe?.connected}
                      checked={payMethod === "tarjeta"}
                      onChange={() => setPayMethod("tarjeta")}
                      className="h-5 w-5 shrink-0 accent-black"
                    />
                    <span className="text-sm">
                      <b className="text-base">{t("Tarjeta en línea")}</b>
                      <span className="block text-[var(--dim)]">
                        {!stripe
                          ? t("Consultando Stripe…")
                          : !stripe.connected
                            ? t("Todavía no está activo: se habilita cuando el restaurante conecte su cuenta de Stripe.")
                            : embeddedPublishableKey
                              ? t("Paga ahora aquí mismo con tu tarjeta y tu pedido entra a cocina ya pagado.")
                              : stripe.livemode
                                ? t("Paga ahora en la página segura de Stripe y tu pedido entra a cocina ya pagado.")
                                : t("Paga ahora en la página segura de Stripe. La cuenta está en modo de prueba: ningún cargo es real (tarjeta de prueba 4242 4242 4242 4242, cualquier fecha futura y CVC).")}
                      </span>
                    </span>
                  </label>
                </div>
                {payMethod === "tarjeta" && stripe?.connected ? (
                  walletCards.length > 0 ? (
                    <div className="mt-1 divide-y divide-[var(--border)] rounded-xl bg-[var(--space-surface-alt)] px-4">
                      {walletCards.map((card) => (
                        <label
                          key={card.id}
                          className="flex min-h-12 cursor-pointer items-center gap-3 py-3"
                        >
                          <input
                            type="radio"
                            name="tarjeta-guardada"
                            checked={selectedCardId === card.id}
                            onChange={() => onSelectCard(card.id)}
                            className="h-5 w-5 shrink-0 accent-black"
                          />
                          <span className="flex-1 text-sm">
                            <b className="text-base">
                              {cardBrandLabel(card.brand)} •••• {card.last4}
                            </b>
                            <span className="block text-[var(--dim)]">
                              {t("Tarjeta guardada")}
                              {card.isDefault
                                ? " · " + t("Predeterminada")
                                : ""}
                            </span>
                          </span>
                        </label>
                      ))}
                      <label className="flex min-h-12 cursor-pointer items-center gap-3 py-3">
                        <input
                          type="radio"
                          name="tarjeta-guardada"
                          checked={selectedCardId === null}
                          onChange={() => onSelectCard(null)}
                          className="h-5 w-5 shrink-0 accent-black"
                        />
                        <span className="text-sm">
                          <b className="text-base">{t("Otra tarjeta")}</b>
                          <span className="block text-[var(--dim)]">
                            {embeddedPublishableKey
                              ? t("Paga ahora aquí mismo con una tarjeta nueva y tu pedido entra a cocina ya pagado.")
                              : t("Paga ahora en la página segura de Stripe y tu pedido entra a cocina ya pagado.")}
                          </span>
                        </span>
                      </label>
                    </div>
                  ) : embeddedPublishableKey ? null : (
                    <p className="mt-2 text-xs text-[var(--dim)]">
                      {t("Tu tarjeta queda guardada en tu billetera para pagar más rápido la próxima vez.")}
                    </p>
                  )
                ) : null}
                {payMethod === "tarjeta" && stripe?.connected && selectedCardId === null && embeddedPublishableKey ? (
                  <div className="mt-4" id={CHECKOUT_ANCHORS.payment}>
                    {accountToken ? (
                      <label className="flex min-h-11 cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          checked={saveCard}
                          onChange={(event) =>
                            onSaveCardChange(event.target.checked)
                          }
                          className="h-5 w-5 shrink-0 accent-[#a31621]"
                        />
                        <span className="text-sm font-medium">
                          {t("Guardar mi tarjeta para la próxima")}
                        </span>
                      </label>
                    ) : null}
                    <div className={accountToken ? "mt-2" : ""}>
                      <EmbeddedPaymentSection
                        publishableKey={embeddedPublishableKey}
                        returnBaseUrl={embeddedReturnBaseUrl ?? undefined}
                        amountCents={totalsAll.total}
                        lang={lang}
                        payRef={embeddedPayRef}
                        onPaid={onEmbeddedPaid}
                        onPhase={onEmbeddedPhase}
                        onUnavailable={onEmbeddedUnavailable}
                        onFallback={onEmbeddedFallback}
                        onValidationError={() =>
                          jumpToCheckoutAnchor(CHECKOUT_ANCHORS.payment)
                        }
                      />
                    </div>
                  </div>
                ) : null}
              </fieldset>

              {cartProblems.length > 0 ? (
                <div
                  id={CHECKOUT_ANCHORS.problems}
                  className="mt-4 rounded-xl border-2 border-[#a31621] bg-white p-4"
                  role="alert"
                >
                  <p className="font-extrabold text-[#a31621]">
                    {t("Algo se agotó en esta sucursal")}
                  </p>
                  {cartProblems.map((problem, problemIndex) => (
                    <div
                      key={problemIndex}
                      className="mt-3 border-t border-[var(--border)] pt-3 first:border-t-0 first:pt-0"
                    >
                      {problem.type === "dish" ? (
                        <>
                          <p className="text-sm">
                            {t("«{dish}» se agotó en esta sucursal.", {
                              dish: tx(problem.dishName),
                            })}
                          </p>
                          <button
                            type="button"
                            onClick={() => onFixCartProblem(problem, null)}
                            className="mt-2 min-h-11 rounded-full bg-[#a31621] px-4 font-bold text-white"
                          >
                            {t("Quitar del carrito")}
                          </button>
                        </>
                      ) : (
                        <>
                          <p className="text-sm">
                            {t(
                              "De tu «{dish}» se acabó «{option}». Elige otra opción:",
                              {
                                dish: tx(problem.dishName),
                                option: tx(problem.option ?? ""),
                              },
                            )}
                          </p>
                          {problem.alternatives.length > 0 ? (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {problem.alternatives.map((alternative) => (
                                <button
                                  key={alternative}
                                  type="button"
                                  onClick={() =>
                                    onFixCartProblem(problem, alternative)
                                  }
                                  className="min-h-11 rounded-full bg-[#a31621] px-4 font-bold text-white"
                                >
                                  {tx(alternative)}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <p className="mt-1 text-sm text-[var(--dim)]">
                              {t("No queda otra opción para este artículo.")}
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => onFixCartProblem(problem, null)}
                            className="mt-2 min-h-11 font-bold text-[#a31621] underline"
                          >
                            {t("Quitar del carrito")}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}

              {message ? (
                <p className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]" role="alert">
                  {terr(message)}
                </p>
              ) : null}
            </>
          )}
        </div>

        {cart.length > 0 || marketLines.length > 0 ? (
          <div className="shrink-0 border-t border-[var(--border)] bg-[var(--surface)] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            <button
              type="button"
              disabled={
                busy ||
                (embeddedActive &&
                  embeddedPhase !== "ready" &&
                  embeddedPhase !== "failed")
              }
              onClick={onSubmit}
              className="flex min-h-14 w-full items-center justify-between rounded-lg bg-[var(--accent)] px-4 text-base font-semibold text-white disabled:opacity-50"
            >
              <span>
                {embeddedActive && embeddedPhase === "processing"
                  ? t("Procesando el pago…")
                  : embeddedActive && embeddedPhase === "verifying"
                    ? t("Confirmando tu pago…")
                    : busy
                      ? payingWithSavedCard
                        ? t("Cobrando tu tarjeta…")
                        : payMethod === "tarjeta"
                          ? t("Creando el pago…")
                          : t("Enviando…")
                      : t("Ordenar ahora")}
              </span>
              <span className="tabular-nums">
                <AnimatedMoney value={totalsAll.total} />
              </span>
            </button>
            <p className="mt-2 text-center text-xs text-[var(--dim)]">
              {embeddedActive
                ? t("Paga aquí mismo: los datos de tu tarjeta viajan seguros a Stripe y tu pedido entra pagado, sin salir de la app.")
                : payMethod === "tarjeta" && selectedCard
                  ? t("Al enviar, cobramos tu tarjeta guardada y tu pedido entra pagado, sin salir de la app. Si tu banco pide confirmación, te mostramos su enlace.")
                  : payMethod === "tarjeta"
                    ? t("Al enviar, aparece el botón para ir a la página segura de Stripe y pagar. Al terminar, vuelve aquí: tu pedido se confirma solo.")
                    : isDelivery
                      ? t("Pagas al recibir tu pedido en tu dirección.")
                      : isDineIn
                        ? t("Pagas en el restaurante, en {branch}.", { branch })
                        : t("Pagas al recoger en {branch}.", { branch })}
            </p>
          </div>
        ) : null}
      </div>
      {menuPanelOpen ? (
        <CartMenuPanel
          groups={panelGroups}
          branchLine={"El Mariachi · " + branch}
          cartCount={cartCount}
          cartTotalText={
            <span className="tabular-nums">
              <AnimatedMoney value={totalsAll.total} />
            </span>
          }
          onClose={() => setMenuPanelOpen(false)}
        />
      ) : null}
      {coinFlight ? (
        <CreditCoinFlight
          key={coinFlight.id}
          flight={coinFlight}
          onDone={(id) =>
            setCoinFlight((current) =>
              current && current.id === id ? null : current,
            )
          }
        />
      ) : null}
    </div>
  );
}

// ---------- Cocina: tablero estilo tablet de pedidos ----------
//
// La vista de Cocina funciona como la tablet que las plataformas de
// delivery dejan en el restaurante: cuatro columnas (Nuevos, En
// preparación, Listos, Recogidos), tarjetas grandes pensadas para tocarse con el
// dedo, y aviso con sonido cuando entra un pedido nuevo hasta que el
// personal toca la pantalla. Cada tarjeta lleva el número de pedido y
// el nombre del cliente en grande para identificar la comanda, el
// botón de aceptar, el de marcar listo y el de imprimir la comanda
// (una vista limpia de solo el ticket, lista para la impresora).

// Minutos enteros entre un instante ISO y «ahora» (nunca negativos).
export function minutesSince(iso: string, now: number): number {
  const elapsed = Math.floor((now - new Date(iso).getTime()) / 60000);
  return Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
}

export function elapsedLabel(iso: string, now: number, L: LangApi): string {
  const minutes = minutesSince(iso, now);
  if (minutes < 1) return L.t("ahora mismo");
  if (minutes < 60) return L.t("hace {n} min", { n: minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0
    ? L.t("hace {h} h {rest} min", { h: hours, rest })
    : L.t("hace {h} h", { h: hours });
}

export function clockTime(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleTimeString(localeFor(lang), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Timbre de pedido nuevo generado con WebAudio (sin archivos): tres
// tonos cortos que se repiten mientras haya pedidos sin atender.
//
// El contexto de audio es UNO SOLO para toda la app y vive fuera de
// los componentes: los navegadores solo dejan sonar un AudioContext
// después de un toque del usuario (política de autoplay), así que la
// app lo crea y lo reanuda con el primer toque EN CUALQUIER parte de
// la pantalla (también el toque que abre la pestaña «Cocina», que
// ocurre fuera del tablero). Antes el contexto vivía dentro del
// tablero y solo se desbloqueaba tocando dentro de él: si nadie
// tocaba el tablero tras abrirlo, el timbre nunca sonaba aunque el
// aviso visual sí saliera.
//
// LA FALLA DE 2026-12-01 («ya no suena la cocina»): el desbloqueo
// solo llamaba a resume() cuando el estado era exactamente
// «suspended», pero en iPhone el sistema pasa el contexto a
// «interrupted» (una llamada, Siri, el bloqueo de pantalla, cambiar
// de app) y en ese estado resume() nunca se intentaba: ni los
// toques ni el ciclo del aviso lo recuperaban, y la cocina quedaba
// en silencio hasta recargar la página. Ahora resume() se intenta
// siempre que el contexto no esté «running», el estado se publica
// a quien lo escuche (el tablero muestra si el sonido está listo o
// pide el toque en una banda roja grande) y el armado se reintenta
// con cada toque, cada tecla y cada vez que la página vuelve a
// verse. Segunda vía de silencio, también tapada: si la app se abre
// directo en Cocina (icono de inicio, aviso push) sin ningún toque
// previo, el contexto nace suspendido y antes solo lo avisaba un
// texto gris pequeño; ahora la banda roja de activación es un botón
// grande que late cuando hay un pedido esperando sin sonido.
let sharedKitchenAudio: AudioContext | null = null;

// Forma mínima del bloqueo de vigilia de pantalla (Screen Wake Lock)
// que usa el tablero de cocina; se declara aquí en vez de depender
// de que la lib DOM del compilador lo incluya.
export interface WakeLockSentinelLike {
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
}

// Estado del contexto de audio compartido, publicado a quien lo
// escuche (el tablero de cocina pinta su indicador y su banda de
// activación con esto, en vivo, sin sondear): «none» si aún no se
// crea, o el estado del propio contexto («suspended», «running»,
// «interrupted» en iPhone, «closed»).
const kitchenAudioStateListeners = new Set<(state: string) => void>();
let lastKitchenAudioState = "none";

export function kitchenAudioState(): string {
  return sharedKitchenAudio ? sharedKitchenAudio.state : "none";
}

function notifyKitchenAudioState(): void {
  const state = kitchenAudioState();
  if (state === lastKitchenAudioState) return;
  lastKitchenAudioState = state;
  for (const listener of [...kitchenAudioStateListeners]) {
    try {
      listener(state);
    } catch {
      // Un oyente roto no calla a los demás.
    }
  }
}

export function subscribeKitchenAudioState(
  listener: (state: string) => void,
): () => void {
  kitchenAudioStateListeners.add(listener);
  return () => {
    kitchenAudioStateListeners.delete(listener);
  };
}

export function unlockKitchenAudio(): AudioContext | null {
  try {
    if (!sharedKitchenAudio) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (Ctor) {
        sharedKitchenAudio = new Ctor();
        try {
          sharedKitchenAudio.addEventListener(
            "statechange",
            notifyKitchenAudioState,
          );
        } catch {
          // Sin eventos de estado: el tablero sincroniza por su pulso.
        }
      }
    }
    // resume() se intenta SIEMPRE que el contexto no esté sonando:
    // «suspended» (sin toque aún) e «interrupted» (iPhone lo usa tras
    // una llamada, Siri o el bloqueo) se recuperan igual; filtrar
    // solo «suspended» dejó la cocina en silencio en 2026-12-01.
    if (sharedKitchenAudio && sharedKitchenAudio.state !== "running") {
      void sharedKitchenAudio.resume();
    }
    notifyKitchenAudioState();
    return sharedKitchenAudio;
  } catch {
    return sharedKitchenAudio;
  }
}

// Armado del sonido: UNA sola instalación para toda la app. Cada
// toque y cada tecla en cualquier pantalla crean/reanudan el
// contexto (el gesto es lo que el navegador exige), y cada vez que
// la página vuelve a verse se reintenta: si el sistema lo había
// interrumpido mientras la tablet estaba bloqueada o en otra app,
// el primer toque — o la propia vuelta, cuando el sistema lo
// permite — lo deja sonando otra vez.
let kitchenAudioArmingInstalled = false;

export function installKitchenAudioArming(): void {
  if (kitchenAudioArmingInstalled) return;
  kitchenAudioArmingInstalled = true;
  try {
    const arm = () => {
      unlockKitchenAudio();
    };
    window.addEventListener("pointerdown", arm, { passive: true });
    window.addEventListener("keydown", arm);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") arm();
    });
  } catch {
    // Sin ventana (pruebas): el armado simplemente no aplica.
  }
}

// ¿El sonido de cocina ya puede sonar? (contexto creado y corriendo).
export function kitchenAudioReady(): boolean {
  return sharedKitchenAudio != null && sharedKitchenAudio.state === "running";
}

// Cadena de salida de las alertas sonoras: una ganancia maestra
// alta y un compresor que trabaja de limitador. Los pitidos salen
// casi a nivel máximo sin llegar nunca a la distorsión por recorte
// (clipping): si la suma de osciladores pasara de lo seguro, el
// compresor la baja de forma suave en vez de dejarla reventar.
// Antes cada tono iba directo al destino con pico de ganancia de
// 0.22 en onda senoidal, y en una cocina con ruido el aviso casi
// no se oía: ese era el problema que reportó el dueño.
function alertOutputChain(audio: AudioContext): AudioNode {
  const master = audio.createGain();
  master.gain.value = 0.9;
  const limiter = audio.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 18;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.2;
  master.connect(limiter);
  limiter.connect(audio.destination);
  return master;
}

// Un pitido de alerta: onda cuadrada (rica en armónicos, se percibe
// mucho más fuerte que una senoidal al mismo nivel y atraviesa el
// ruido de una cocina) reforzada con su octava en senoidal. Ataque
// casi instantáneo y pico de ganancia de 0.9 — frente al 0.22 de
// antes — con una caída corta al final para que no chasquee.
function scheduleAlertBeep(
  audio: AudioContext,
  output: AudioNode,
  frequency: number,
  at: number,
  duration: number,
) {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.9, at + 0.012);
  gain.gain.setValueAtTime(0.9, Math.max(at + 0.012, at + duration - 0.03));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  gain.connect(output);

  const fundamental = audio.createOscillator();
  fundamental.type = "square";
  fundamental.frequency.value = frequency;
  fundamental.connect(gain);
  fundamental.start(at);
  fundamental.stop(at + duration + 0.05);

  const octave = audio.createOscillator();
  octave.type = "sine";
  octave.frequency.value = frequency * 2;
  const octaveGain = audio.createGain();
  octaveGain.gain.value = 0.35;
  octave.connect(octaveGain);
  octaveGain.connect(gain);
  octave.start(at);
  octave.stop(at + duration + 0.05);
}

export function playKitchenChime(audio: AudioContext) {
  try {
    if (audio.state !== "running") void audio.resume();
    // Con el contexto aún suspendido (nadie ha tocado la pantalla en
    // esta sesión) no se programa nada: los tonos quedarían en cola y
    // sonarían todos juntos al desbloquear. El ciclo del aviso lo
    // reintenta cada pocos segundos.
    if (audio.state !== "running") return;
    const output = alertOutputChain(audio);
    const start = audio.currentTime;
    // El motivo de cocina (dos tonos iguales y uno alto, en la banda
    // de 1–3 kHz que mejor se oye entre ruido) suena DOS veces por
    // llamada: seis pitidos en ~1,6 s. El ciclo del tablero ya lo
    // repite cada 4 s mientras el pedido siga sin atender.
    [1175, 1175, 1568].forEach((frequency, index) => {
      scheduleAlertBeep(audio, output, frequency, start + index * 0.24, 0.19);
      scheduleAlertBeep(
        audio,
        output,
        frequency,
        start + 0.92 + index * 0.24,
        0.19,
      );
    });
  } catch {
    // Sin sonido disponible: el aviso visual sigue funcionando.
  }
}

// Timbre del repartidor: usa el MISMO contexto de audio compartido
// (la app lo desbloquea con cualquier toque), pero con una melodía
// distinta a la de cocina — tres tonos ascendentes — para que el
// repartidor distinga su aviso del de la tablet de cocina. Suena
// cuando hay una entrega nueva lista para aceptar o cuando la
// cocina le asigna una entrega directamente.
export function playCourierChime(audio: AudioContext) {
  try {
    if (audio.state !== "running") void audio.resume();
    if (audio.state !== "running") return;
    const output = alertOutputChain(audio);
    const start = audio.currentTime;
    // La subida de tres tonos del repartidor suena DOS veces por
    // llamada (seis pitidos en ~1,35 s), con la misma fuerza que el
    // timbre de cocina: ver alertOutputChain y scheduleAlertBeep.
    [988, 1319, 1760].forEach((frequency, index) => {
      scheduleAlertBeep(audio, output, frequency, start + index * 0.2, 0.16);
      scheduleAlertBeep(
        audio,
        output,
        frequency,
        start + 0.78 + index * 0.2,
        0.16,
      );
    });
  } catch {
    // Sin sonido disponible: el aviso visual verde sigue funcionando.
  }
}

// Timbre de «el repartidor exprés ya llegó a la sucursal»: UN
// aviso corto (dos pitidos altos y rápidos, una sola pasada),
// distinto del motivo de pedido nuevo de cocina y del de
// repartidor propio, por la MISMA cadena fuerte. Suena una sola
// vez por viaje: el tablero lo dispara solo en la transición a
// «inminente» del tramo de recogida.
export function playExpressImminentChime(audio: AudioContext) {
  try {
    if (audio.state !== "running") void audio.resume();
    if (audio.state !== "running") return;
    const output = alertOutputChain(audio);
    const start = audio.currentTime;
    [2093, 2093].forEach((frequency, index) => {
      scheduleAlertBeep(audio, output, frequency, start + index * 0.16, 0.13);
    });
  } catch {
    // Sin sonido disponible: el aviso visual sigue funcionando.
  }
}

// ---------- Sonido de compra confirmada (solo cliente) ----------
//
// El «ka-ching» del cliente: cuando su pedido queda confirmado
// (y pagado, cuando el pago es en línea), suena UNA vez un
// tintineo corto y limpio, estilo la confirmación de compra de
// Apple Pay: un ding de registro (Mi6) y el brillo de una moneda
// encima (La6 con su destello en Mi7), todo senoidal y suave en
// ~0,5 s. Nada de archivos: se sintetiza con WebAudio sobre el
// MISMO contexto compartido de la app, que el toque en «Ordenar
// ahora» ya creó y reanudó (el armado global escucha cualquier
// toque; submitOrder además lo desbloquea al arrancar). Su cadena
// de salida es SUAVE a propósito — ganancia moderada con el
// limitador de la casa — jamás el volumen de alerta de cocina.
// Si el audio no está disponible o el contexto no corre, no suena
// nada y el pedido sigue igual: esto es puro adorno.
function purchaseOutputChain(audio: AudioContext): AudioNode {
  const master = audio.createGain();
  master.gain.value = 0.5;
  const limiter = audio.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 18;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.2;
  master.connect(limiter);
  limiter.connect(audio.destination);
  return master;
}

function scheduleChimeTone(
  audio: AudioContext,
  output: AudioNode,
  frequency: number,
  at: number,
  duration: number,
  peak: number,
) {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  gain.connect(output);
  const osc = audio.createOscillator();
  osc.type = "sine";
  osc.frequency.value = frequency;
  osc.connect(gain);
  osc.start(at);
  osc.stop(at + duration + 0.05);
}

export function playPurchaseSuccessChime() {
  try {
    const audio = unlockKitchenAudio();
    if (!audio) return;
    if (audio.state !== "running") void audio.resume();
    if (audio.state !== "running") return;
    const output = purchaseOutputChain(audio);
    const start = audio.currentTime + 0.01;
    // El ding de la caja y, un instante después, el tono alto con
    // su brillo: dos tonos ascendentes que se apagan en ~0,45 s.
    scheduleChimeTone(audio, output, 1319, start, 0.22, 0.5);
    scheduleChimeTone(audio, output, 1760, start + 0.09, 0.34, 0.42);
    scheduleChimeTone(audio, output, 2637, start + 0.09, 0.2, 0.14);
  } catch {
    // Sin sonido disponible: la confirmación visual sigue igual.
  }
}

// Una sola vez por pedido: cada camino de confirmación (pedido al
// recoger, tarjeta guardada pagada, pago incrustado confirmado,
// crédito que cubre todo) llama con la llave del pedido y el
// registro descarta cualquier repetición.
const purchaseChimeKeys = new Set<string>();

export function playPurchaseSuccessChimeOnce(orderKey: string) {
  if (purchaseChimeKeys.has(orderKey)) return;
  purchaseChimeKeys.add(orderKey);
  if (purchaseChimeKeys.size > 100) {
    // El registro se mantiene chico: fuera las llaves más viejas.
    for (const old of purchaseChimeKeys) {
      if (purchaseChimeKeys.size <= 100) break;
      purchaseChimeKeys.delete(old);
    }
  }
  playPurchaseSuccessChime();
}

// ---------- Sonidos de aviso a elegir (Cocina, migración 0041) ----------
//
// El dueño elige en Cocina qué suena cuando entra una comanda
// nueva: el timbre fuerte de siempre («fuerte», el predeterminado)
// u otro de los timbres generados aquí mismo con WebAudio — sin
// archivos, todos por la MISMA cadena fuerte (ganancia 0.9 con
// limitador) y con el mismo ciclo de repetición del tablero — o su
// propio archivo («propio»), que suena con un elemento de audio a
// volumen completo. La elección vive en el servidor: todos los
// aparatos de cocina suenan igual.
export type KitchenSoundKey =
  | "fuerte"
  | "campana"
  | "alarma"
  | "melodia"
  | "timbre"
  | "propio";

// Un golpe de campana: fundamental con sus parciales inarmónicos
// (×2, ×2.74, ×3.76, ×5.4) en senoidal, cada uno cayendo a su ritmo
// — los altos se apagan antes, como una campana de verdad.
function scheduleBellStrike(
  audio: AudioContext,
  output: AudioNode,
  at: number,
) {
  const base = 1175;
  const partials: Array<{ ratio: number; peak: number; decay: number }> = [
    { ratio: 1, peak: 0.8, decay: 1.05 },
    { ratio: 2, peak: 0.45, decay: 0.7 },
    { ratio: 2.74, peak: 0.32, decay: 0.5 },
    { ratio: 3.76, peak: 0.18, decay: 0.36 },
    { ratio: 5.4, peak: 0.08, decay: 0.24 },
  ];
  for (const partial of partials) {
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(partial.peak, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + partial.decay);
    gain.connect(output);
    const osc = audio.createOscillator();
    osc.type = "sine";
    osc.frequency.value = base * partial.ratio;
    osc.connect(gain);
    osc.start(at);
    osc.stop(at + partial.decay + 0.05);
  }
}

export function playBellChime(audio: AudioContext) {
  try {
    if (audio.state !== "running") void audio.resume();
    if (audio.state !== "running") return;
    const output = alertOutputChain(audio);
    const start = audio.currentTime;
    // Tres golpes de campana por llamada (~2,2 s con la cola).
    [0, 0.55, 1.1].forEach((offset) => {
      scheduleBellStrike(audio, output, start + offset);
    });
  } catch {
    // Sin sonido disponible: el aviso visual sigue funcionando.
  }
}

export function playAlarmChime(audio: AudioContext) {
  try {
    if (audio.state !== "running") void audio.resume();
    if (audio.state !== "running") return;
    const output = alertOutputChain(audio);
    const start = audio.currentTime;
    // Sirena de dos tonos: ocho pitidos cuadrados que alternan
    // 950/1319 Hz cada ~0,21 s (~1,7 s por llamada). Inconfundible
    // entre ruido, a propósito.
    for (let index = 0; index < 8; index += 1) {
      scheduleAlertBeep(
        audio,
        output,
        index % 2 === 0 ? 950 : 1319,
        start + index * 0.21,
        0.17,
      );
    }
  } catch {
    // Sin sonido disponible: el aviso visual sigue funcionando.
  }
}

// Una nota suave: senoidal con su octava discreta y caída
// exponencial (suena a cristal, no a pitido). Base de «Melodía» y
// de «Timbre».
function scheduleSoftNote(
  audio: AudioContext,
  output: AudioNode,
  frequency: number,
  at: number,
  peak: number,
  decay: number,
) {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  gain.connect(output);
  const fundamental = audio.createOscillator();
  fundamental.type = "sine";
  fundamental.frequency.value = frequency;
  fundamental.connect(gain);
  fundamental.start(at);
  fundamental.stop(at + decay + 0.05);
  const octave = audio.createOscillator();
  octave.type = "sine";
  octave.frequency.value = frequency * 2;
  const octaveGain = audio.createGain();
  octaveGain.gain.value = 0.25;
  octave.connect(octaveGain);
  octaveGain.connect(gain);
  octave.start(at);
  octave.stop(at + decay + 0.05);
}

export function playMelodyChime(audio: AudioContext) {
  try {
    if (audio.state !== "running") void audio.resume();
    if (audio.state !== "running") return;
    const output = alertOutputChain(audio);
    const start = audio.currentTime;
    // Cuatro notas ascendentes (Mi–Sol–Do–Mi), agradables pero con
    // cuerpo: pico 0.85 por la cadena fuerte, ~1,1 s por llamada.
    [659.26, 783.99, 1046.5, 1318.5].forEach((frequency, index) => {
      scheduleSoftNote(audio, output, frequency, start + index * 0.17, 0.85, 0.55);
    });
  } catch {
    // Sin sonido disponible: el aviso visual sigue funcionando.
  }
}

export function playDoorbellChime(audio: AudioContext) {
  try {
    if (audio.state !== "running") void audio.resume();
    if (audio.state !== "running") return;
    const output = alertOutputChain(audio);
    const start = audio.currentTime;
    // El «din-don» de toda la vida: Mi largo, luego Do más largo.
    scheduleSoftNote(audio, output, 659.26, start, 0.9, 0.7);
    scheduleSoftNote(audio, output, 523.25, start + 0.45, 0.9, 1.0);
  } catch {
    // Sin sonido disponible: el aviso visual sigue funcionando.
  }
}

// El sonido propio del dueño suena con UN elemento de audio
// reutilizado, a volumen completo. Como todo audio en el navegador,
// necesita el mismo armado por toque que el contexto (la banda de
// activación de Cocina lo suena una vez al tocarla, y ese toque ya
// lo deja listo); el ciclo del tablero lo repite en la misma
// cadencia de ~4 s mientras el pedido siga sin atender.
let customKitchenAudioEl: HTMLAudioElement | null = null;

export function playCustomKitchenSound(url: string) {
  try {
    if (!customKitchenAudioEl) customKitchenAudioEl = new Audio();
    const el = customKitchenAudioEl;
    const absolute = new URL(url, window.location.href).href;
    if (el.src !== absolute) el.src = url;
    el.volume = 1;
    try {
      el.currentTime = 0;
    } catch {
      // Aún sin metadatos: play() arranca de todos modos.
    }
    void el.play().catch(() => {
      // Sin permiso de sonido todavía: el aviso visual sigue.
    });
  } catch {
    // Sin audio disponible: el aviso visual sigue funcionando.
  }
}

// Toca el sonido de aviso elegido: el timbre generado que toque o,
// con «propio», el archivo del dueño. Lo usan el ciclo de aviso del
// tablero, la banda de activación (como confirmación al armar) y el
// botón «Escuchar» de cada opción en Cocina.
export function playKitchenAlertSound(
  audio: AudioContext | null,
  sound: KitchenSoundKey,
  customUrl: string | null,
) {
  if (sound === "propio") {
    if (customUrl) playCustomKitchenSound(customUrl);
    return;
  }
  if (!audio) return;
  switch (sound) {
    case "campana":
      playBellChime(audio);
      return;
    case "alarma":
      playAlarmChime(audio);
      return;
    case "melodia":
      playMelodyChime(audio);
      return;
    case "timbre":
      playDoorbellChime(audio);
      return;
    default:
      playKitchenChime(audio);
  }
}

// Voz de la cocina para los avisos de entregas exprés («ya viene
// el repartidor», «el repartidor canceló…»): habla con la síntesis
// de voz del propio aparato, en el idioma de la app. Un aviso
// nuevo CORTA el anterior (nada de colas de voz), y si el aparato
// no tiene voz disponible, el timbre y el aviso visual siguen.
export function speakKitchenAnnouncement(text: string, lang: Lang) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = localeFor(lang);
    // Volumen al máximo que permite la síntesis de voz (1 es el
    // tope de la API): el aviso hablado acompaña al timbre fuerte,
    // no lo sustituye.
    utterance.volume = 1;
    synth.speak(utterance);
  } catch {
    // Sin voz disponible: el aviso visual sigue funcionando.
  }
}

// ---------- Seguimiento del repartidor (cliente) ----------
//
// Titular del seguimiento de una entrega según su estado real: la
// cocina (etapas 0–2), el repartidor (courierStatus) y la entrega
// final (etapa 3). Lo comparten el recuadro negro del inicio y la
// pestaña «Pedidos», para que los dos digan lo mismo.
function deliveryHeadline(
  order: Order,
  L: LangApi,
): { title: string; detail: string } {
  if (isOrderDelivered(order)) {
    return {
      title: L.t("Entregado"),
      detail: order.deliveredAt
        ? L.t("Entregado a las {time}", {
            time: clockTime(order.deliveredAt, L.lang),
          })
        : L.t("Tu pedido ya fue entregado"),
    };
  }
  if (
    order.courierStatus === COURIER_STATUS.PICKED_UP ||
    // En exprés no hay repartidor propio: la recogida del socio
    // se reconoce por courierPickedUpAt (mismo criterio que la
    // mascota y la barra por segmentos), sin nombrarlo.
    (order.deliveryMode === "expres" && order.courierPickedUpAt != null)
  ) {
    return {
      title: L.t("En camino"),
      detail: order.courierName
        ? L.t("Tu repartidor {name} va en camino con tu pedido", {
            name: order.courierName,
          })
        : L.t("Tu repartidor va en camino con tu pedido"),
    };
  }
  if (
    order.courierStatus === COURIER_STATUS.ASSIGNED ||
    order.courierStatus === COURIER_STATUS.ARRIVED
  ) {
    return {
      title: L.t("Repartidor asignado"),
      detail: order.courierName
        ? L.t("Tu repartidor es {name}", { name: order.courierName })
        : L.t("Ya tienes repartidor asignado"),
    };
  }
  if (order.stage === 2) {
    return {
      title: L.t("Listo · esperando repartidor"),
      detail: L.t("Tu pedido está listo en el restaurante y espera repartidor"),
    };
  }
  if (order.stage === 1) {
    return {
      title: L.t("En preparación"),
      detail: L.t("Estamos preparando tu pedido"),
    };
  }
  if (order.pickupTime !== PICKUP_ASAP) {
    return {
      title: L.t("Recibido"),
      detail: L.t("Entrega programada para hoy a las {time}", {
        time: order.pickupTime ?? "",
      }),
    };
  }
  return { title: L.t("Recibido"), detail: L.t("Recibimos tu pedido") };
}

// Mapa del seguimiento del cliente, DENTRO de la app: el
// restaurante, la casa del cliente y la línea del recorrido que
// hará el pedido. En entregas básicas ya recogidas se suma el
// carrito del repartidor propio, que se mueve con el GPS de su
// teléfono: el seguimiento se vuelve a consultar cada pocos
// segundos y el mapa se actualiza por su manejador, sin remontarse
// ni perder el zoom. En entregas exprés el socio NO comparte su GPS
// con la app: el mapa muestra el recorrido y el botón de
// seguimiento del socio (en la tarjeta exprés, abajo) lleva a su
// recorrido en vivo — nunca se inventa una posición del carrito.
// El mapa se crea solo cuando la tarjeta entra en pantalla, para
// que el seguimiento abra ligero y fluido. Donde el control de
// mapas no puede correr, NO se carga ninguna imagen de mapa
// externa: la tarjeta muestra el estado, la dirección de destino,
// la distancia restante y la hora de la última ubicación, y el
// seguimiento sigue en vivo en texto. Sin coordenadas no se dibuja
// ningún mapa: solo el estado y la dirección, nunca un mapa falso.
function haversineKmClient(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function DeliveryTrackingMap({ order }: { order: Order }) {
  const L = useLang();
  const { t, lang } = L;
  const cardRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<TrackingMapHandle | null>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [route, setRoute] = useState<[number, number][] | null>(null);
  // Punto del repartidor que ancló la última ruta por calles: la
  // geometría solo se vuelve a pedir cuando ya se movió de ahí.
  const routeAnchorRef = useRef<{ lat: number; lng: number } | null>(null);

  const isExpress = order.deliveryMode === "expres";
  const branchCoords = BRANCH_COORDS[order.branch as Branch] ?? null;
  const destLat = order.deliveryDestLat;
  const destLng = order.deliveryDestLng;
  const hasDest = destLat != null && destLng != null;
  const enCamino =
    !isExpress && order.courierStatus === COURIER_STATUS.PICKED_UP;
  const courierPoint =
    enCamino && order.courierLat != null && order.courierLng != null
      ? { lat: order.courierLat, lng: order.courierLng }
      : null;
  const hasCourier = courierPoint != null;

  const straightRoute = useMemo<[number, number][] | null>(() => {
    if (!branchCoords || !hasDest) return null;
    const pts: [number, number][] = [[branchCoords.lon, branchCoords.lat]];
    if (courierPoint) pts.push([courierPoint.lng, courierPoint.lat]);
    pts.push([destLng, destLat]);
    return pts;
  }, [branchCoords, hasDest, destLat, destLng, courierPoint]);

  // Geometría por calles (OSRM, el mismo servicio de la cotización):
  // al abrir y al entrar en camino. Si no responde, queda la recta.
  const branchLat = branchCoords?.lat;
  const branchLon = branchCoords?.lon;
  useEffect(() => {
    if (branchLat == null || branchLon == null || !hasDest) return;
    let cancelled = false;
    const points = [
      { lat: branchLat, lng: branchLon },
      ...(courierPoint ? [courierPoint] : []),
      { lat: destLat, lng: destLng },
    ];
    void fetchRouteGeometry(points).then((coords) => {
      if (cancelled || !coords) return;
      routeAnchorRef.current = courierPoint;
      setRoute(coords);
    });
    return () => {
      cancelled = true;
    };
    // Solo al cambiar de sucursal/destino o al entrar en camino: el
    // goteo de ubicaciones lo atiende el efecto de abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchLat, branchLon, destLat, destLng, enCamino]);

  // En camino: si el repartidor ya se movió ≥75 m del ancla, la ruta
  // por calles se vuelve a trazar pasando por su posición nueva.
  useEffect(() => {
    if (!courierPoint || branchLat == null || branchLon == null || !hasDest) {
      return;
    }
    const anchor = routeAnchorRef.current;
    if (!anchor) return;
    if (
      haversineKmClient(anchor.lat, anchor.lng, courierPoint.lat, courierPoint.lng) <
      0.075
    ) {
      return;
    }
    let cancelled = false;
    void fetchRouteGeometry([
      { lat: branchLat, lng: branchLon },
      courierPoint,
      { lat: destLat, lng: destLng },
    ]).then((coords) => {
      if (cancelled || !coords) return;
      routeAnchorRef.current = courierPoint;
      setRoute(coords);
    });
    return () => {
      cancelled = true;
    };
  }, [courierPoint, branchLat, branchLon, hasDest, destLat, destLng]);

  // El mapa nace cuando la tarjeta se acerca a la pantalla.
  useEffect(() => {
    const el = cardRef.current;
    if (!el || visible) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
      },
      { rootMargin: "240px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  // Precarga del módulo del mapa en cuanto la tarjeta existe en el
  // seguimiento: la descarga (~1 MB) corre mientras el cliente lee
  // su pedido, y al hacerse visible la tarjeta el montaje ya no
  // espera red. Si el módulo no carga, el montaje lo intenta de
  // nuevo y la tarjeta cae a su aviso de siempre.
  useEffect(() => {
    void loadTrackingMapModule().catch(() => {
      trackingMapModulePromise = null;
    });
  }, []);

  // Últimos valores de ruta y repartidor, para aplicarlos al mapa
  // recién montado si llegaron mientras el módulo cargaba.
  const latestRouteRef = useRef<[number, number][] | null>(null);
  const latestCourierRef = useRef<{ lat: number; lng: number } | null>(null);

  // Montaje único del mapa, ya visible: con la ruta por calles si ya
  // llegó; si no, con la recta (se mejora sola cuando llega).
  useEffect(() => {
    if (!visible || failed || handleRef.current) return;
    if (!branchCoords || !hasDest) return;
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    void loadTrackingMapModule()
      .then(({ mountTrackingMap }) => {
        if (cancelled || handleRef.current) return;
        const handle = mountTrackingMap(
          el,
          {
            restaurant: {
              label: t("Restaurante"),
              lat: branchCoords.lat,
              lng: branchCoords.lon,
            },
            home: {
              label: t("Tu casa"),
              lat: destLat,
              lng: destLng,
              address: order.deliveryAddress ?? undefined,
            },
            route:
              route ??
              straightRoute ?? [
                [branchCoords.lon, branchCoords.lat],
                [destLng, destLat],
              ],
            courier: courierPoint
              ? { label: t("Tu repartidor"), ...courierPoint }
              : null,
            baseStyle: "light",
          },
          () => setFailed(true),
        );
        if (handle === null) {
          setFailed(true);
          return;
        }
        handleRef.current = handle;
        // Lo que llegó mientras el módulo cargaba se aplica ahora.
        if (latestRouteRef.current) handle.setRoute(latestRouteRef.current);
        handle.setCourier(latestCourierRef.current);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // El mapa se monta una sola vez por pedido; las novedades
    // llegan por los efectos de ruta y de carrito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, failed, branchCoords, hasDest, destLat, destLng]);

  // La ruta mejora (OSRM) y el carrito se mueve sin remontar el mapa.
  useEffect(() => {
    latestRouteRef.current = route;
    if (route) handleRef.current?.setRoute(route);
  }, [route]);
  useEffect(() => {
    latestCourierRef.current = courierPoint;
    handleRef.current?.setCourier(courierPoint);
  }, [courierPoint]);
  useEffect(() => {
    return () => {
      handleRef.current?.destroy();
      handleRef.current = null;
    };
  }, []);

  const remainingKm =
    courierPoint && hasDest
      ? haversineKmClient(courierPoint.lat, courierPoint.lng, destLat, destLng)
      : null;
  const remainingLabel =
    remainingKm != null
      ? remainingKm < 1
        ? Math.max(50, Math.round((remainingKm * 1000) / 50) * 50) + " m"
        : remainingKm.toFixed(1) + " km"
      : null;

  const statusLine = enCamino
    ? hasCourier
      ? t("Tu repartidor va en camino con tu pedido")
      : t("Tu repartidor va en camino; su ubicación aparece en cuanto el teléfono la comparta")
    : !isExpress && order.courierStatus === COURIER_STATUS.ARRIVED
      ? t("Tu repartidor ya está en el restaurante recogiendo tu pedido")
      : !isExpress && order.courierStatus === COURIER_STATUS.ASSIGNED
        ? t("Tu repartidor va al restaurante por tu pedido")
        : t("Este es el recorrido que hará tu pedido");

  const showMap = !failed && branchCoords != null && hasDest;

  return (
    <div
      ref={cardRef}
      className="mt-4 overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_2px_16px_rgba(0,0,0,0.06)]"
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3.5">
        <p className="font-bold leading-snug">{t("Mapa de tu entrega")}</p>
        {enCamino ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-black/85 px-3 py-1.5 text-xs font-bold text-white">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#06c167]" />
            {t("En vivo")}
          </span>
        ) : null}
      </div>
      {showMap ? (
        <div className="relative mt-3">
          <div
            ref={containerRef}
            className="h-60 w-full"
            role="img"
            aria-label={
              enCamino
                ? t("Mapa en vivo de tu entrega: restaurante, tu casa{c}{u}", {
                    c: hasCourier ? t(" y tu repartidor") : "",
                    u: order.courierLocationAt
                      ? t(", ubicación del repartidor reportada a las {time}", {
                          time: clockTime(order.courierLocationAt, lang),
                        })
                      : "",
                  })
                : t("Mapa del recorrido de tu entrega: restaurante y tu casa")
            }
          />
          {remainingLabel != null ? (
            <span className="absolute bottom-3 left-3 rounded-full bg-white/95 px-3 py-1.5 text-xs font-bold shadow">
              {t("A {label} de tu casa", { label: remainingLabel })}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="px-4 py-3.5">
        <p className="font-bold leading-snug">{statusLine}</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-[var(--dim)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#a31621]" />
            {t("Restaurante")}
          </span>
          {hasDest ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#111111]" />
              {t("Tu casa")}
            </span>
          ) : null}
          {enCamino ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#06c167]" />
              {t("Tu repartidor")}
            </span>
          ) : null}
        </div>
        <p className="mt-2 text-sm text-[var(--dim)]">
          {t("Destino: {address}", { address: order.deliveryAddress ?? "" })}
          {order.deliveryUnit
            ? t(" · Depto {unit}", { unit: order.deliveryUnit })
            : ""}
        </p>
        {hasCourier && order.courierLocationAt ? (
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {t("Ubicación actualizada {elapsed} ({time})", {
              elapsed: elapsedLabel(order.courierLocationAt, Date.now(), L),
              time: clockTime(order.courierLocationAt, lang),
            })}
          </p>
        ) : null}
        {remainingLabel != null && !showMap ? (
          <p className="mt-2 text-sm font-semibold">
            {t("Tu repartidor está a {label} de tu casa", {
              label: remainingLabel,
            })}
          </p>
        ) : null}
        {!hasDest || !branchCoords ? (
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {t("El mapa aparece en cuanto se confirma la dirección de entrega; el estado de tu pedido se sigue actualizando aquí.")}
          </p>
        ) : null}
        {failed ? (
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {t("En este dispositivo el mapa en vivo no se puede mostrar; el estado de tu entrega, la distancia y la última ubicación se siguen actualizando aquí.")}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export const STAFF_GC_TIME = 30 * 60 * 1000;
const STAFF_STALE_TIME = 45 * 1000;
export const STAFF_CACHE = {
  gcTime: STAFF_GC_TIME,
  staleTime: STAFF_STALE_TIME,
} as const;

// Barra suave de un esqueleto de carga (decorativa: no anuncia
// nada a lectores de pantalla porque la vista real llega enseguida).
export function SkeletonBar({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={
        "skeleton-pulse rounded-lg bg-[var(--space-surface-alt)] " +
        (className ?? "")
      }
    />
  );
}

// Filas de esqueleto para las listas del Portal y de Repartidor.
export function SkeletonRows({
  count = 4,
  className = "",
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={"space-y-3 " + className}>
      {Array.from({ length: count }, (_, index) => (
        <SkeletonBar key={index} className="h-16 w-full rounded-xl" />
      ))}
    </div>
  );
}

// ---- Esqueletos cálidos de las vistas del cliente ----
// Mientras algo del cliente carga (el menú, el seguimiento, el
// crédito, la billetera), la espera se ve con bloques crema con
// la forma del contenido real que laten suave — nunca un texto
// «Cargando…» pelón ni un hueco blanco o oscuro. Los tonos son
// los de la app: la crema de las fotos (#f7f5f1) y un crema más
// hondo para las barras.
export function CreamBar({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={"skeleton-pulse rounded-lg bg-[#efe6d4] " + (className ?? "")}
    />
  );
}

export function CreamRows({
  count = 3,
  className = "",
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={"space-y-3 " + className}>
      {Array.from({ length: count }, (_, index) => (
        <CreamBar key={index} className="h-16 w-full rounded-xl" />
      ))}
    </div>
  );
}

// Esqueleto del menú en su primera carga: la fila de categorías
// (círculos) y la cuadrícula de tarjetas con su foto cuadrada,
// su nombre y su precio, como las de verdad.
export function MenuSkeleton() {
  return (
    <div aria-hidden="true" className="menu-skeleton py-2">
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="flex w-16 shrink-0 flex-col items-center gap-1.5">
            <div className="skeleton-pulse h-16 w-16 rounded-full bg-[#f6efe1]" />
            <div className="skeleton-pulse h-2.5 w-10 rounded bg-[#efe6d4]" />
          </div>
        ))}
      </div>
      <div className="-mx-1 mt-6 grid grid-cols-2 gap-x-3 gap-y-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index}>
            <div className="skeleton-pulse aspect-square w-full rounded-[14px] bg-[#f6efe1]" />
            <div className="skeleton-pulse mt-3 h-3.5 w-4/5 rounded bg-[#efe6d4]" />
            <div className="skeleton-pulse mt-1.5 h-3.5 w-2/5 rounded bg-[#efe6d4]" />
          </div>
        ))}
      </div>
    </div>
  );
}

// Esqueleto del seguimiento: la tarjeta de la mascota y las
// líneas del estado, mientras llega el pedido consultado.
export function TrackingSkeleton() {
  return (
    <div aria-hidden="true" className="tracking-skeleton mt-4">
      <div className="skeleton-pulse h-44 w-full rounded-2xl bg-[#f6efe1]" />
      <CreamBar className="mt-4 h-4 w-2/3" />
      <CreamBar className="mt-2 h-4 w-1/2" />
      <CreamBar className="mt-2 h-4 w-3/5" />
    </div>
  );
}

// ---- El platillo que vuela a la bolsa ----
// Al agregar desde la ficha, un clon chico de la foto del
// platillo vuela en arco hasta el botón de la bolsa del
// encabezado y la bolsa rebota al aterrizar. Es puro adorno:
// el agregado ya ocurrió y nada espera a la animación. Con
// movimiento reducido no vuela nada (el padre ni lo lanza).
export type BagFlight = {
  id: number;
  photo: string;
  initial: string;
  from: { x: number; y: number; size: number };
};

export function FlyToBagClone({
  flight,
  onLand,
}: {
  flight: BagFlight;
  onLand: (id: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const target = document.getElementById("cart-bag-button");
    if (!el || !target) {
      onLand(flight.id);
      return;
    }
    const targetRect = target.getBoundingClientRect();
    const dx =
      targetRect.x + targetRect.width / 2 - (flight.from.x + flight.from.size / 2);
    const dy =
      targetRect.y + targetRect.height / 2 - (flight.from.y + flight.from.size / 2);
    const dist = Math.hypot(dx, dy);
    const arc = Math.min(140, 60 + dist * 0.18);
    let done = false;
    const land = () => {
      if (done) return;
      done = true;
      onLand(flight.id);
    };
    const anim = el.animate(
      [
        { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
        {
          transform:
            "translate(" + dx * 0.5 + "px, " + (dy * 0.5 - arc) + "px) scale(0.55)",
          opacity: 1,
          offset: 0.55,
        },
        {
          transform: "translate(" + dx + "px, " + dy + "px) scale(0.1)",
          opacity: 0.3,
        },
      ],
      { duration: 620, easing: "cubic-bezier(.25,.7,.35,1)", fill: "forwards" },
    );
    anim.onfinish = land;
    const fallback = window.setTimeout(land, 950);
    return () => {
      window.clearTimeout(fallback);
      anim.onfinish = null;
      anim.cancel();
    };
    // Solo al montar: el vuelo es de una sola vez por clon.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="fly-clone"
      style={{
        left: flight.from.x,
        top: flight.from.y,
        width: flight.from.size,
        height: flight.from.size,
      }}
    >
      {flight.photo ? (
        <img src={flight.photo} alt="" />
      ) : (
        <span className="flex h-full w-full items-center justify-center bg-[var(--accent)] text-2xl font-extrabold text-white">
          {flight.initial}
        </span>
      )}
    </div>
  );
}

// ---- La foto que se expande a la ficha ----
// Al abrir un platillo desde su foto (tarjeta del menú, favoritos
// o la héroe de Inicio), un clon de esa foto se expande hasta el
// rectángulo de la foto de la cabecera de la ficha y se desvanece
// sobre ella: la apertura se siente un solo gesto, no un cambio
// de página. Es puro adorno: la ficha ya abrió y nada espera a la
// animación. Con movimiento reducido el padre ni lo lanza, y la
// ficha conserva su entrada de siempre.
export type DishFlight = {
  id: number;
  photo: string;
  from: { x: number; y: number; w: number; h: number };
};

export function DishExpandClone({
  flight,
  onDone,
}: {
  flight: DishFlight;
  onDone: (id: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const target = document.querySelector('[data-sheet-photo="main"]');
    if (!el || !target) {
      onDone(flight.id);
      return;
    }
    const t = target.getBoundingClientRect();
    if (t.width === 0 || flight.from.w === 0) {
      onDone(flight.id);
      return;
    }
    const dx = t.x - flight.from.x;
    const dy = t.y - flight.from.y;
    const sx = t.width / flight.from.w;
    const sy = t.height / flight.from.h;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onDone(flight.id);
    };
    const anim = el.animate(
      [
        {
          transform: "translate(0px, 0px) scale(1, 1)",
          borderRadius: "14px",
          opacity: 1,
        },
        {
          transform:
            "translate(" + dx + "px, " + dy + "px) scale(" + sx + ", " + sy + ")",
          borderRadius: "0px",
          opacity: 1,
          offset: 0.82,
        },
        {
          transform:
            "translate(" + dx + "px, " + dy + "px) scale(" + sx + ", " + sy + ")",
          borderRadius: "0px",
          opacity: 0,
        },
      ],
      { duration: 340, easing: "cubic-bezier(.25,.7,.35,1)", fill: "forwards" },
    );
    anim.onfinish = finish;
    const fallback = window.setTimeout(finish, 600);
    return () => {
      window.clearTimeout(fallback);
      anim.onfinish = null;
      anim.cancel();
    };
    // Solo al montar: la expansión es de una sola vez por clon.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="dish-expand-clone"
      style={{
        left: flight.from.x,
        top: flight.from.y,
        width: flight.from.w,
        height: flight.from.h,
      }}
    >
      <img src={flight.photo} alt="" />
    </div>
  );
}

// Las etapas del tablero de cocina: las tres de trabajo (Nuevos,
// En preparación, Listos para recoger) forman las columnas y las
// pestañas del teléfono; «Recogidos» vive aparte, al final del
// tablero, a un toque. Las usan el tablero (en ./staff-views) y
// su esqueleto aquí.
export const KITCHEN_COLUMNS = [
  { stage: 0, title: "Nuevos" },
  { stage: 1, title: "En preparación" },
  { stage: 2, title: "Listos para recoger" },
  { stage: 3, title: "Recogidos" },
] as const;

// Esqueleto del tablero de cocina: las tres columnas de trabajo
// con sus tarjetas de pedido, en la misma rejilla de la vista
// real.
export function KitchenSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-3 lg:gap-4"
    >
      {KITCHEN_COLUMNS.slice(0, 3).map((column) => (
        <div key={column.stage}>
          <SkeletonBar className="h-6 w-28" />
          <div className="mt-3 space-y-3">
            <SkeletonBar className="h-32 w-full rounded-2xl" />
            <SkeletonBar className="h-32 w-full rounded-2xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

// Esqueleto completo de una vista del personal mientras el candado
// valida la sesión guardada: el título pinta al instante y solo el
// contenido espera, con la forma de cada vista. Nunca se muestra el
// formulario de acceso a quien trae una sesión válida, y ningún
// dato protegido se pinta antes de que la sesión se valide.
export function StaffViewSkeleton({
  area,
  title,
}: {
  area: StaffArea;
  title: string;
}) {
  return (
    <main className="mt-5" aria-busy="true">
      <h2 className="text-3xl font-extrabold tracking-tight">{title}</h2>
      {area === "cocina" ? (
        <KitchenSkeleton />
      ) : (
        <SkeletonRows className="mt-5" count={5} />
      )}
    </main>
  );
}

// Repartidor elegido en este teléfono (el mismo dato que lee la
// vista de Repartidor): sirve para precargar SUS entregas.
export function loadSavedCourierId(): number | null {
  try {
    const saved = localStorage.getItem(COURIER_STORAGE_KEY);
    const parsed = saved ? Number(saved) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

// Precarga de un área del personal: calienta el candado (acceso y,
// si este dispositivo guarda una sesión del área, su validación) y
// las consultas principales de la vista, con las MISMAS claves y
// funciones que usan los componentes. Se llama al tocar la pestaña
// (onPointerDown, antes del clic) y al abrir la app para cada área
// con sesión guardada. Precargar no concede nada: el candado sigue
// validando la sesión antes de pintar cualquier dato.
function prefetchStaffArea(
  queryClient: QueryClient,
  area: StaffArea,
  branch: Branch,
): void {
  // El código de las vistas del personal viaja en el mismo gesto:
  // al volver a entrar, la vista abre al instante, sin descargas.
  void import("./staff-views");
  void queryClient.prefetchQuery({
    queryKey: ["staff-access"],
    queryFn: () => api.getStaffAccess({}),
    ...STAFF_CACHE,
  });
  const token = loadStaffToken(area);
  if (token) {
    void queryClient.prefetchQuery({
      queryKey: ["staff-session", area, token],
      queryFn: () => api.getStaffSession({ token }),
      ...STAFF_CACHE,
    });
  }
  const staffToken = token ?? undefined;
  if (area === "cocina") {
    void queryClient.prefetchQuery({
      queryKey: ["kitchen", branch],
      queryFn: () => api.listKitchenOrders({ staffToken, branch, limit: 100 }),
      ...STAFF_CACHE,
    });
    void queryClient.prefetchQuery({
      queryKey: ["couriers"],
      queryFn: () => api.listCouriers({ staffToken }),
      ...STAFF_CACHE,
    });
  } else if (area === "repartidor") {
    void queryClient.prefetchQuery({
      queryKey: ["couriers"],
      queryFn: () => api.listCouriers({ staffToken }),
      ...STAFF_CACHE,
    });
    const courierId = loadSavedCourierId();
    if (courierId != null) {
      void queryClient.prefetchQuery({
        queryKey: ["available-deliveries"],
        queryFn: () => api.listAvailableDeliveries({ staffToken }),
        ...STAFF_CACHE,
      });
      void queryClient.prefetchQuery({
        queryKey: ["courier-deliveries", courierId],
        queryFn: () => api.listCourierDeliveries({ staffToken, courierId }),
        ...STAFF_CACHE,
      });
    }
  } else {
    void queryClient.prefetchQuery({
      queryKey: ["branch-settings"],
      queryFn: () => api.getBranchSettings({}),
      ...STAFF_CACHE,
    });
  }
}

// Candado de área del personal: cuando el dueño ya creó la cuenta
// de un área (o la de admin), la vista pide ese usuario y
// contraseña antes de mostrarse — la tablet de cocina con la cuenta
// de cocina, los repartidores con la suya y el Portal con la de
// admin. La sesión (token) vive en el dispositivo; el servidor solo
// guarda su hash. Mientras el área no tenga cuenta (arranque), la
// vista queda abierta como antes y el Portal muestra el paso para
// crear las cuentas.
export const COURIER_STORAGE_KEY = "mariachi.courierId";

// Estado del compartir ubicación del repartidor: lo produce la
// vigilancia a nivel app (CourierLocationSharer) y la vista
// Repartidor solo lo muestra en su aviso. (El repartidor elegido
// se lee con loadSavedCourierId, definido más arriba.)
function CourierLocationSharer({
  onStatusChange,
}: {
  onStatusChange: (status: CourierSharingState) => void;
}) {
  // La sesión puede aparecer o cambiar con la app abierta (el
  // repartidor inicia sesión o elige su nombre): se relee de
  // localStorage cada pocos segundos y al volver a primer plano.
  const [session, setSession] = useState(() => ({
    token: loadStaffToken("repartidor") ?? undefined,
    courierId: loadSavedCourierId(),
  }));
  useEffect(() => {
    const sync = () => {
      const next = {
        token: loadStaffToken("repartidor") ?? undefined,
        courierId: loadSavedCourierId(),
      };
      setSession((current) =>
        current.token === next.token && current.courierId === next.courierId
          ? current
          : next,
      );
    };
    const timer = setInterval(sync, 3000);
    window.addEventListener("storage", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  // La misma consulta que pinta la vista Repartidor (misma clave:
  // React Query la comparte, un solo sondeo para las dos).
  const mineQuery = useQuery({
    queryKey: ["courier-deliveries", session.courierId],
    queryFn: () =>
      api.listCourierDeliveries({
        staffToken: session.token,
        courierId: session.courierId ?? 0,
      }),
    enabled: session.courierId != null,
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
    ...STAFF_CACHE,
    placeholderData: keepPreviousData,
  });
  const mine =
    session.courierId != null ? (mineQuery.data?.orders ?? []) : [];
  const enCamino = mine.filter(
    (order) => order.courierStatus === COURIER_STATUS.PICKED_UP,
  );
  const enCaminoIds = enCamino.map((order) => order.id).join(",");
  const enCaminoRef = useRef<Order[]>([]);
  enCaminoRef.current = enCamino;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const statusRef = useRef<CourierSharingState>("off");
  const reportStatus = (status: CourierSharingState) => {
    if (statusRef.current === status) return;
    statusRef.current = status;
    onStatusChange(status);
  };

  // Vigilancia de la posición mientras alguna entrega va en
  // camino; al entregar la última, se apaga sola. Si el permiso se
  // niega o el teléfono no tiene ubicación, la entrega sigue
  // igual y la vista Repartidor lo dice.
  useEffect(() => {
    if (!enCaminoIds) {
      reportStatus("off");
      return;
    }
    if (!("geolocation" in navigator)) {
      reportStatus("denied");
      return;
    }
    let lastSentAt = 0;
    let watchId: number | null = null;
    const post = (lat: number, lng: number) => {
      const current = sessionRef.current;
      if (current.courierId == null) return;
      for (const order of enCaminoRef.current) {
        void api
          .updateCourierLocation({
            staffToken: current.token,
            orderId: order.id,
            courierId: current.courierId,
            lat,
            lng,
          })
          .catch(() => {
            // Un reporte fallido no molesta: el siguiente llega en segundos.
          });
      }
    };
    const onPosition = (position: GeolocationPosition) => {
      reportStatus("on");
      const nowMs = Date.now();
      if (nowMs - lastSentAt < 15000) return;
      lastSentAt = nowMs;
      post(position.coords.latitude, position.coords.longitude);
    };
    const start = () => {
      if (watchId != null) return;
      watchId = navigator.geolocation.watchPosition(
        onPosition,
        () => reportStatus("denied"),
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
      );
    };
    const stop = () => {
      if (watchId == null) return;
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    };
    // iOS pausa la geolocalización con la página oculta: al
    // volver a mostrarla se rearranca la vigilancia y se manda la
    // posición actual sin esperar al siguiente ciclo de 15 s.
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      stop();
      start();
      navigator.geolocation.getCurrentPosition(
        (position) => {
          reportStatus("on");
          lastSentAt = Date.now();
          post(position.coords.latitude, position.coords.longitude);
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
      );
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [enCaminoIds]);

  // Pantalla encendida mientras va en camino (Screen Wake Lock,
  // el mismo patrón del tablero de cocina): el teléfono del
  // repartidor no se duerme a mitad de ruta. El sistema suelta el
  // bloqueo al ocultar la página; al volver se pide otra vez. Sin
  // soporte del navegador, la entrega sigue igual.
  useEffect(() => {
    if (!enCaminoIds) return;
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
      } catch {
        // Sin bloqueo disponible: la entrega sigue igual.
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
  }, [enCaminoIds]);

  return null;
}

function MenuRow({
  name,
  meta,
  price,
  oldPrice,
  badge,
  photo,
  photoAlt,
  onOpen,
  isFavorite,
  onToggleFavorite,
  onShare,
}: {
  name: string;
  meta: string;
  price: string;
  // Precio normal tachado y la insignia de la promoción («-25%»)
  // cuando una promoción de porcentaje cubre este platillo: el
  // cliente ve el precio rebajado EN el platillo, como en las apps
  // grandes, no solo en el total del carrito.
  oldPrice?: string;
  badge?: string;
  photo: string;
  photoAlt: string;
  onOpen: () => void;
  // «Me encanta» y compartir: el corazón guarda el platillo en Mis
  // favoritos de este dispositivo y el icono de compartir abre la
  // hoja para recomendarlo a los amigos.
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onShare?: () => void;
}) {
  const { t, tx } = useLang();
  return (
    <article className="card-press flex w-full items-stretch gap-4 py-4 text-left">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("Ver {name}", { name: tx(name) })}
        className="min-w-0 flex-1 cursor-pointer text-left"
      >
        <h3 className="font-semibold leading-snug">{tx(name)}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className={oldPrice ? "font-extrabold" : "font-medium"}>
            {price}
          </span>
          {oldPrice ? (
            <span className="font-medium text-[var(--dim)] line-through">
              {oldPrice}
            </span>
          ) : null}
          {badge ? (
            <span className="rounded-full bg-[#a31621] px-2 py-0.5 text-xs font-extrabold text-white">
              {badge}
            </span>
          ) : null}
        </p>
        <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-[var(--dim)]">{meta}</p>
      </button>
      <div className="relative shrink-0 self-start">
        <img src={photo} alt={photoAlt} loading="lazy" decoding="async" className="h-24 w-24 rounded-xl object-cover sm:h-28 sm:w-28" />
        {onShare ? (
          <button
            type="button"
            aria-label={t("Compartir {name}", { name: tx(name) })}
            onClick={onShare}
            className="absolute left-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 shadow-md ring-1 ring-black/5"
          >
            <ShareGlyph className="h-4 w-4" />
          </button>
        ) : null}
        {onToggleFavorite ? (
          <button
            type="button"
            aria-pressed={!!isFavorite}
            aria-label={
              isFavorite
                ? t("Quitar {name} de Mis favoritos", { name: tx(name) })
                : t("Guardar {name} en Mis favoritos", { name: tx(name) })
            }
            onClick={onToggleFavorite}
            className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 shadow-md ring-1 ring-black/5"
          >
            <HeartGlyph filled={!!isFavorite} className="h-5 w-5" />
          </button>
        ) : null}
        <button
          type="button"
          aria-label={t("Agregar {name}", { name: tx(name) })}
          onClick={onOpen}
          className="absolute -bottom-2 left-1/2 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full bg-white shadow-md ring-1 ring-black/5"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>
    </article>
  );
}

// Tarjeta del menú estilo «app grande» (la que pidió el dueño con
// las capturas de McDonald's de referencia): la foto manda. Cuadro
// cuadrado con esquinas redondeadas y la foto LLENANDO el cuadro
// (object-cover centrado: todas las tarjetas se ven del mismo
// tamaño, sin franjas; el dueño aceptó el recorte centrado de las
// fotos que no son cuadradas y diseñará sus fotos a 1200 × 1200),
// un solo botón sobre la
// imagen — el «+» negro en círculo blanco en la esquina inferior
// derecha, montado sobre el borde — y bajo la foto solo el nombre
// (hasta dos líneas, con su alto reservado para que la fila quede
// pareja) y el precio. La descripción, el «Me encanta» y el
// compartir viven en la ficha del platillo (BuilderDialog), que se
// abre al tocar la tarjeta o el «+»; en platillos con opciones el
// «+» abre esa misma ficha-configurador, como antes.
function MenuCard({
  name,
  price,
  oldPrice,
  badge,
  menuName,
  photo,
  photoAlt,
  onOpen,
  compact = false,
}: {
  name: string;
  price: string;
  // Precio normal tachado cuando una promoción de porcentaje cubre
  // el platillo; la insignia («-25%») va sobre la foto, como en las
  // tarjetas de «Los favoritos».
  oldPrice?: string;
  badge?: string;
  // Nombre del menú programado en ventana al que pertenece el
  // platillo (Etapa 5): se pinta como una etiqueta discreta bajo
  // el precio, para que el cliente distinga los platillos del
  // menú especial («Menú de noche») de los del principal.
  menuName?: string;
  photo: string;
  photoAlt: string;
  // Al abrir, la tarjeta entrega su foto: el padre la usa como
  // origen de la expansión foto→ficha (continuidad al abrir el
  // platillo). Quien no la necesita la ignora.
  onOpen: (sourceImg: HTMLImageElement | null) => void;
  // Versión compacta (la vitrina de «Los favoritos» de Inicio):
  // misma tarjeta, más chica — botón «+» y letra menores.
  compact?: boolean;
}) {
  const { t, tx } = useLang();
  const imgRef = useRef<HTMLImageElement | null>(null);
  const open = () => onOpen(imgRef.current);
  return (
    <article className="card-press min-w-0">
      <div className="relative">
        <button
          type="button"
          onClick={open}
          aria-label={t("Ver {name}", { name: tx(name) })}
          className="block w-full cursor-pointer"
        >
          <span className="relative block aspect-square overflow-hidden rounded-[14px] bg-[#f7f5f1] ring-1 ring-black/5">
            <img
              ref={imgRef}
              src={photo}
              alt={photoAlt}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover object-center"
            />
            {badge ? (
              <span
                className={
                  "absolute rounded-full bg-[#a31621] font-extrabold text-white " +
                  (compact
                    ? "left-1.5 top-1.5 px-1.5 py-0.5 text-[10px]"
                    : "left-2 top-2 px-2 py-0.5 text-xs")
                }
              >
                {badge}
              </span>
            ) : null}
          </span>
        </button>
        <button
          type="button"
          aria-label={t("Agregar {name}", { name: tx(name) })}
          onClick={open}
          className={
            "absolute flex items-center justify-center rounded-full bg-white text-black shadow-md ring-1 ring-black/10 " +
            (compact ? "-bottom-3 right-1.5 h-10 w-10" : "-bottom-4 right-2.5 h-11 w-11")
          }
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className={compact ? "h-4 w-4" : "h-5 w-5"} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>
      <button
        type="button"
        onClick={open}
        aria-label={t("Ver {name}", { name: tx(name) })}
        className={
          "block w-full cursor-pointer text-left " + (compact ? "mt-4" : "mt-5")
        }
      >
        <h3
          className={
            "line-clamp-2 font-semibold leading-snug " +
            (compact ? "min-h-[2.3rem] text-[13px]" : "min-h-[2.75rem]")
          }
        >
          {tx(name)}
        </h3>
        <p className={"mt-0.5 flex flex-wrap items-baseline gap-x-1.5 " + (compact ? "text-[13px]" : "")}>
          <span className={oldPrice ? "font-extrabold" : "font-semibold"}>
            {price}
          </span>
          {oldPrice ? (
            <span
              className={
                "font-medium text-[var(--dim)] line-through " +
                (compact ? "text-xs" : "text-sm")
              }
            >
              {oldPrice}
            </span>
          ) : null}
        </p>
        {menuName ? (
          <p className="mt-1">
            <span className="inline-block rounded-full bg-[#fdf3e3] px-2 py-0.5 text-[11px] font-bold text-[#8a5a00]">
              {tx(menuName)}
            </span>
          </p>
        ) : null}
      </button>
    </article>
  );
}

// ---------- Portal del restaurante ----------
//
// El portal se ve como el panel de Uber Eats Manager: un menú lateral
// con iconos y secciones — «Inicio» con el resumen de las sucursales,
// «Restaurantes» desplegable con las tres sucursales (cada una abre su
// estado y horarios), «Pedidos» (lleva al tablero de Cocina) y «Menú» —
// en vez de mostrar todo en una sola página larga. En el teléfono el
// menú lateral es un cajón que se abre con el botón ☰, como en la
// captura del dueño; en pantallas anchas queda fijo a la izquierda.
// Estado y horarios: interruptor de activa, pausa
// «cerrada por el momento» y horario de apertura/cierre por día de ESA
// sucursal (acciones getBranchSettings / updateBranchSettings); el
// estado se aplica al momento a los pedidos nuevos. Menú: nombre,
// descripción y precio de cada platillo, su foto propia, si está
// disponible o oculto, y puede agregar platillos nuevos o eliminar los
// que agregó. El menú es uno solo para las tres sucursales (la tabla
// menu_items no es por sucursal), así que la sección «Menú» del menú
// lateral edita ese mismo menú y lo dice en pantalla. Cada cambio se
// guarda en el servidor (acciones updateMenuItem, createMenuItem,
// deleteMenuItem, setMenuItemPhoto) y la consulta ["menu"] se
// invalida, así el menú del cliente se actualiza solo.

export const BRANCH_STATE_LABELS: Record<string, string> = {
  abierta: "Abierta ahora",
  pausada: "Cerrada por el momento",
  desactivada: "Desactivada",
  "fuera-de-horario": "Fuera de horario",
};

// Insignia con el estado actual de una sucursal; la usan la tarjeta de
// la sucursal y el resumen de «Inicio» del portal.
export function BranchStatusBadge({ state }: { state: string }) {
  const { t } = useLang();
  return (
    <span
      className={
        "shrink-0 rounded-full px-3 py-1 text-xs font-bold " +
        (state === "abierta"
          ? "bg-[#e8f7ee] text-[#0d6e35]"
          : state === "fuera-de-horario"
            ? "bg-[#fdf3e3] text-[#8a5a00]"
            : "bg-[#fdecea] text-[#a31621]")
      }
    >
      {t(BRANCH_STATE_LABELS[state] ?? state)}
    </span>
  );
}

// Toast flotante del aviso de ubicación: cuando el cliente fija su
// ubicación y la app lo cambia a su sucursal más cercana, el aviso
// aparece como una tarjeta blanca flotante en la parte baja de la
// pantalla (siempre sobre el grupo flotante inferior — la pastilla
// del total vive dentro de ese mismo grupo, así que basta UNA sola
// altura), se queda ~4 segundos y se desvanece
// SOLO, sin que el contenido de la página se mueva. Antes era un
// letrero verde fijo dentro del Inicio que había que quitar con un
// tache y afeaba la vista. La × queda solo como atajo para cerrarlo
// antes de tiempo. El componente vive en la raíz y no se monta
// mientras la hoja de «Direcciones» está abierta: la hoja muestra
// su propia línea de estado con el mismo texto, y al cerrarla el
// toast arranca su ciclo completo.
function LocationToast({
  text,
  onClose,
}: {
  text: string;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [leaving, setLeaving] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setLeaving(true), 4000);
    const removeTimer = window.setTimeout(() => onCloseRef.current(), 4350);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(removeTimer);
    };
  }, [text]);
  const dismiss = () => {
    setLeaving(true);
    window.setTimeout(() => onCloseRef.current(), 180);
  };
  return (
    <div
      role="status"
      data-location-toast=""
      className={
        "location-toast pointer-events-none fixed inset-x-0 z-40 px-4" +
        (leaving ? " location-toast-leaving" : "")
      }
      style={{
        // Sobre el grupo flotante inferior: su borde superior queda
        // a 4.5rem + el área segura desde abajo (el grupo mide
        // 3.25rem y respira 0.625rem sobre el indicador de inicio),
        // haya o no artículos en el carrito.
        bottom: "calc(4.5rem + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="pointer-events-auto mx-auto flex w-full max-w-3xl items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 shadow-[0_10px_30px_rgba(0,0,0,0.16)]">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[#a31621]" fill="currentColor" stroke="none">
          <path d="M12 22s-7-5.8-7-11a7 7 0 0 1 14 0c0 5.2-7 11-7 11z" />
          <circle cx="12" cy="11" r="2.6" fill="#fff" />
        </svg>
        <p className="min-w-0 flex-1 text-sm font-semibold">{text}</p>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("Cerrar el aviso")}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--dim)]"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function LocationSheet({
  myLocation,
  savedAddresses,
  currentBranch,
  query,
  onQueryChange,
  suggestions,
  onPickSuggestion,
  busy,
  error,
  notice,
  onUseCurrentLocation,
  onSelectBranch,
  onApplySaved,
  onRemoveSaved,
  onClearLocation,
  onClose,
}: {
  myLocation: CustomerLocation | null;
  savedAddresses: CustomerLocation[];
  currentBranch: Branch;
  query: string;
  onQueryChange: (value: string) => void;
  suggestions: AddressSuggestion[];
  onPickSuggestion: (suggestion: AddressSuggestion) => void;
  busy: boolean;
  error: string;
  notice: string;
  onUseCurrentLocation: () => void;
  onSelectBranch: (branch: Branch) => void;
  onApplySaved: (location: CustomerLocation) => void;
  onRemoveSaved: (location: CustomerLocation) => void;
  onClearLocation: () => void;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const formatKm = (km: number): string =>
    new Intl.NumberFormat(localeFor(lang), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(km);
  const orderedBranches: { branch: Branch; km: number | null }[] = myLocation
    ? branchesByDistance(myLocation.lat, myLocation.lng)
    : BRANCHES.map((branch) => ({ branch, km: null }));
  const locationTitle = (location: CustomerLocation): string =>
    location.source === "gps"
      ? t("Mi ubicación actual")
      : location.streetAddress || location.label;
  const locationDetail = (location: CustomerLocation): string =>
    location.source === "gps"
      ? t("La ubicación de tu teléfono")
      : [location.city, location.postalCode].filter(Boolean).join(", ");
  return (
    <div
      className="backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      style={{ "--backdrop-bg": "rgba(0, 0, 0, 0.5)" } as React.CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-sheet-title"
      onClick={onClose}
    >
      <div
        className="sheet-in max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Cerrar")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <h2 id="location-sheet-title" className="flex-1 text-center text-xl font-bold">
            {t("Direcciones")}
          </h2>
          <span className="w-9 shrink-0" aria-hidden="true" />
        </div>
        <p className="mt-2 text-sm text-[var(--dim)]">
          {t("Pon tu ubicación y te cambiamos solo a tu sucursal más cercana.")}
        </p>
        <div className="relative mt-3">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--dim)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.8-3.8" />
          </svg>
          <label htmlFor="location-search" className="sr-only">
            {t("Busca una dirección")}
          </label>
          <input
            id="location-search"
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t("Busca una dirección")}
            className="min-h-12 w-full rounded-full bg-[var(--space-surface-alt)] py-2 pl-11 pr-4 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
          />
        </div>
        {suggestions.length > 0 ? (
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {suggestions.map((suggestion) => (
              <li key={suggestion.placeId}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPickSuggestion(suggestion)}
                  className="flex w-full items-center gap-3 px-3 py-3 text-left disabled:opacity-50"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-[var(--dim)]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 21s-6.5-5.4-6.5-10.4a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21z" />
                    <circle cx="12" cy="10.5" r="2.3" />
                  </svg>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {suggestion.streetAddress}
                    </span>
                    <span className="block truncate text-sm text-[var(--dim)]">
                      {suggestion.city}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <button
          type="button"
          disabled={busy}
          onClick={onUseCurrentLocation}
          className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-4 font-semibold disabled:opacity-50"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
            <circle cx="12" cy="12" r="6.5" />
            <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
            <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
          </svg>
          {busy ? t("Buscando tu ubicación…") : t("Usar mi ubicación actual")}
        </button>
        {error ? (
          <p role="alert" className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="mt-3 rounded-lg bg-[#e7f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
            {notice}
          </p>
        ) : null}
        {myLocation ? (
          <div className="mt-4 flex items-center gap-3 rounded-xl bg-[var(--space-surface-alt)] px-3 py-3">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[#a31621]" fill="currentColor" stroke="none">
              <path d="M12 22s-7-5.8-7-11a7 7 0 0 1 14 0c0 5.2-7 11-7 11z" />
              <circle cx="12" cy="11" r="2.6" fill="#fff" />
            </svg>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">
                {locationTitle(myLocation)}
              </span>
              <span className="block truncate text-sm text-[var(--dim)]">
                {locationDetail(myLocation)}
              </span>
            </span>
            <button
              type="button"
              onClick={onClearLocation}
              className="shrink-0 text-sm font-semibold underline"
            >
              {t("Quitar")}
            </button>
          </div>
        ) : null}
        <h3 className="mt-5 text-lg font-bold">{t("Explorar cerca de ti")}</h3>
        <ul className="mt-1 divide-y divide-[var(--border)]">
          {orderedBranches.map(({ branch: option, km }, index) => (
            <li key={option}>
              <button
                type="button"
                onClick={() => onSelectBranch(option)}
                aria-label={t("Elegir la sucursal {branch}", { branch: option })}
                className="flex w-full items-center gap-3 py-3 text-left"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill={index === 0 && km !== null ? "#a31621" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 21s-6.5-5.4-6.5-10.4a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21z" />
                  <circle cx="12" cy="10.5" r="2.3" />
                </svg>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{option}</span>
                  <span className="block truncate text-sm text-[var(--dim)]">
                    {BRANCH_CITY_LINES[option]}
                  </span>
                </span>
                {km !== null ? (
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold">
                      {t("a {km} km", { km: formatKm(km) })}
                    </span>
                    {index === 0 ? (
                      <span className="mt-0.5 inline-block rounded-full bg-[#e7f7ee] px-2 py-0.5 text-xs font-bold text-[#0a6b38]">
                        {t("La más cercana")}
                      </span>
                    ) : null}
                  </span>
                ) : null}
                {option === currentBranch ? (
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4.5 12.5l5 5 10-11" />
                  </svg>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
        {savedAddresses.length > 0 ? (
          <>
            <h3 className="mt-4 text-lg font-bold">{t("Direcciones guardadas")}</h3>
            <ul className="mt-1 divide-y divide-[var(--border)]">
              {savedAddresses.map((saved) => (
                <li
                  key={saved.streetAddress + "|" + saved.postalCode}
                  className="flex items-center gap-1 py-1"
                >
                  <button
                    type="button"
                    onClick={() => onApplySaved(saved)}
                    className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[var(--dim)]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 21s-6.5-5.4-6.5-10.4a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21z" />
                      <circle cx="12" cy="10.5" r="2.3" />
                    </svg>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">
                        {locationTitle(saved)}
                      </span>
                      <span className="block truncate text-sm text-[var(--dim)]">
                        {locationDetail(saved)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveSaved(saved)}
                    aria-label={t("Quitar la dirección guardada {label}", {
                      label: locationTitle(saved),
                    })}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}

// Lleva la página al título de la sección del menú, justo debajo
// del buscador y de la barra de categorías fijos. Las barras se
// miden en vivo porque la fila crece cuando una etiqueta larga
// parte en dos líneas: el margen fijo de 172 px que había antes
// dejaba el título 7 px tapado en francés, donde juntas miden 179.
// Va en el fotograma siguiente a propósito, para que el render del
// toque (la categoría nueva, o las portadas que regresan al limpiar
// una búsqueda) ya haya puesto todo en su sitio antes de medir.
function scrollToInicioMenu() {
  requestAnimationFrame(() => {
    const categories = document.getElementById("inicio-categorias");
    const search =
      document.getElementById("search")?.closest<HTMLElement>(".sticky") ??
      null;
    scrollBelowStickyBars(
      document.getElementById("inicio-menu"),
      stickyBarsHeight(search, categories),
    );
  });
}

// Carrusel de portadas de Inicio: varias fotos que el cliente
// arrastra (tacto o ratón), con puntos, flechas y avance automático
// cada 6 s (se pausa al tocar y vuelve a los 10 s sin tocar nada).
// La primera portada es la que se ve al abrir la app. Sin portadas
// todavía, un degradado rojo de la marca — nunca negro, nunca la
// foto de tacos de la app.
function HeroCarousel({
  slides,
  availableItems,
  menu,
  openDish,
  paused = false,
}: {
  slides: HeroSlideData[] | null;
  availableItems: MenuItemData[];
  menu: { variants: Record<string, number> }[];
  openDish: (product: number, variant?: string) => void;
  // Con Inicio estacionado junto al Market el avance automático se
  // pausa del todo, y a mitad del gesto el temporizador se salta su
  // turno: la superficie que no se ve (o que va de salida) no debe
  // gastar batería ni meter tirones en la hoja que se mueve.
  paused?: boolean;
}) {
  const { t } = useLang();
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  const lastTouchRef = useRef(0);
  const dragRef = useRef<{
    startX: number;
    startScroll: number;
  } | null>(null);

  const count = slides?.length ?? 0;

  const goTo = (index: number) => {
    const track = trackRef.current;
    if (!track || count === 0) return;
    const next = ((index % count) + count) % count;
    track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
  };

  const markInteraction = () => {
    lastTouchRef.current = Date.now();
  };

  // Avance automático cada 6 s; se pausa al tocar/arrastrar y vuelve
  // a los 10 s sin tocar nada, y no avanza con la pestaña oculta.
  useEffect(() => {
    if (count <= 1 || paused) return;
    const timer = window.setInterval(() => {
      if (Date.now() - lastTouchRef.current < 10000) return;
      if (document.hidden) return;
      // A mitad del gesto Inicio ↔ Market tampoco: el gesto ya no
      // pasa por React, así que la pausa de esos ~600 ms se pregunta
      // al DOM en vez de venir por una prop que repintaría la App.
      if (document.querySelector("[data-sheet-transition]")) return;
      goTo(activeRef.current + 1);
    }, 6000);
    return () => window.clearInterval(timer);
    // goTo lee el carrusel por ref; mandan el número de portadas y
    // la pausa del gesto entre superficies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, paused]);

  const onScroll = () => {
    const track = trackRef.current;
    if (!track || count === 0) return;
    const index = Math.round(track.scrollLeft / track.clientWidth);
    const clamped = Math.max(0, Math.min(count - 1, index));
    if (clamped !== activeRef.current) {
      activeRef.current = clamped;
      setActive(clamped);
    }
  };

  // Arrastre con el ratón (en el teléfono manda el deslizamiento
  // nativo del navegador, que ya trae el arrastre táctil).
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    markInteraction();
    if (event.pointerType !== "mouse") return;
    const track = trackRef.current;
    if (!track) return;
    dragRef.current = {
      startX: event.clientX,
      startScroll: track.scrollLeft,
    };
    track.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const track = trackRef.current;
    if (!drag || !track) return;
    track.scrollLeft = drag.startScroll - (event.clientX - drag.startX);
  };
  const endDrag = () => {
    dragRef.current = null;
  };

  const scrollToMenu = scrollToInicioMenu;

  // Sin portadas todavía (primera visita, cargando): degradado rojo
  // de la marca con el título de siempre. Nunca negro.
  if (!slides || slides.length === 0) {
    return (
      <section
        aria-label={t("Portada")}
        className="relative mt-4 overflow-hidden rounded-3xl bg-gradient-to-br from-[#a31621] via-[#8c1d18] to-[#5c1210]"
      >
        <div aria-hidden="true" className="h-64 w-full sm:h-72" />
        <div className="absolute inset-x-0 bottom-0 p-5 text-white">
          <h1 className="max-w-lg text-3xl font-extrabold leading-tight sm:text-4xl">
            {t("Combo de 6 tacos + bebida")}
          </h1>
          <p className="mt-1 max-w-md text-sm text-white/85 sm:text-base">
            {t("Arma tu combo con tus carnes favoritas.")}
          </p>
          <button
            type="button"
            onClick={scrollToMenu}
            className="mt-3 min-h-11 rounded-full bg-white px-5 font-semibold text-black"
          >
            {t("Ver el menú")}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label={t("Portada")} className="relative mt-4">
      <div
        ref={trackRef}
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={markInteraction}
        onTouchStart={markInteraction}
        role="region"
        aria-roledescription={t("Carrusel")}
        aria-label={t("Portadas")}
        className="flex snap-x snap-mandatory overflow-x-auto rounded-3xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((slide, index) => {
          const itemIndex = slide.itemKey
            ? availableItems.findIndex((item) => item.key === slide.itemKey)
            : -1;
          const item = itemIndex >= 0 ? menu[itemIndex] ?? null : null;
          const priceText = (() => {
            if (!item) return "";
            const comboPrice = item.variants["6 tacos + bebida"];
            if (comboPrice != null) return " · " + money(comboPrice);
            const values = Object.values(item.variants);
            if (values.length === 1)
              return " · " + money(values[0] ?? 0);
            if (values.length > 1)
              return (
                " · " +
                t("desde {price}", {
                  price: money(Math.min(...values)),
                })
              );
            return "";
          })();
          return (
            <article
              key={slide.id}
              aria-label={slide.title}
              className="relative w-full shrink-0 snap-center overflow-hidden bg-gradient-to-br from-[#a31621] via-[#8c1d18] to-[#5c1210] select-none"
            >
              {slide.imageUrl ? (
                <img
                  src={slide.imageUrl}
                  alt=""
                  draggable={false}
                  fetchPriority={index === 0 ? "high" : undefined}
                  loading="eager"
                  className="h-64 w-full object-cover sm:h-72"
                />
              ) : (
                <div aria-hidden="true" className="h-64 w-full sm:h-72" />
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                <h1 className="max-w-lg text-3xl font-extrabold leading-tight sm:text-4xl">
                  {slide.title}
                </h1>
                <p className="mt-1 max-w-md text-sm text-white/85 sm:text-base">
                  {slide.subtitle}
                  {priceText}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (item && itemIndex >= 0) {
                      openDish(
                        itemIndex,
                        item.variants["6 tacos + bebida"] != null
                          ? "6 tacos + bebida"
                          : undefined,
                      );
                    } else {
                      scrollToMenu();
                    }
                  }}
                  className="mt-3 min-h-11 rounded-full bg-white px-5 font-semibold text-black"
                >
                  {item ? t("Pedir ahora") : t("Ver el menú")}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {count > 1 ? (
        <>
          <button
            type="button"
            aria-label={t("Portada anterior")}
            onClick={() => {
              markInteraction();
              goTo(active - 1);
            }}
            className="absolute left-2 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-lg font-bold text-white"
          >
            ‹
          </button>
          <button
            type="button"
            aria-label={t("Portada siguiente")}
            onClick={() => {
              markInteraction();
              goTo(active + 1);
            }}
            className="absolute right-2 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-lg font-bold text-white"
          >
            ›
          </button>
          <div className="mt-2 flex items-center justify-center gap-2">
            {slides.map((slide, index) => (
              <button
                key={slide.id}
                type="button"
                aria-label={t("Ver la portada {n}", { n: index + 1 })}
                aria-current={index === active}
                onClick={() => {
                  markInteraction();
                  goTo(index);
                }}
                className={
                  "h-2 rounded-full transition-[width,background-color] " +
                  (index === active
                    ? "w-6 bg-[#a31621]"
                    : "w-2 bg-[#c9c9c9]")
                }
              />
            ))}
            <span className="ml-1 text-xs text-[var(--dim)]">
              {t("Desliza para ver más")}
            </span>
          </div>
        </>
      ) : null}
    </section>
  );
}

// Tarjeta héroe de Inicio: UN platillo grande con su foto
// dominando la tarjeta, su nombre en grande y el botón rojo de la
// marca, justo bajo las historias y antes del menú. El platillo
// sale del catálogo real de la sucursal (el pozole; si no hay, el
// primer favorito del dueño) y el botón — y la foto — abren su
// ficha normal, con la expansión foto→ficha desde esta misma
// foto. Sin platillo disponible no se pinta nada. Es una tarjeta
// insertada: ninguna sección de Inicio se quita ni se mueve por
// ella.
function HeroDishCard({
  name,
  description,
  price,
  oldPrice,
  badge,
  photo,
  photoAlt,
  onOpen,
}: {
  name: string;
  description?: string;
  price: string;
  oldPrice?: string;
  badge?: string;
  photo: string;
  photoAlt: string;
  onOpen: (sourceImg: HTMLImageElement | null) => void;
}) {
  const { t, tx } = useLang();
  const imgRef = useRef<HTMLImageElement | null>(null);
  const open = () => onOpen(imgRef.current);
  return (
    <section aria-label={t("Platillo destacado")} className="mt-5">
      <article className="card-press relative overflow-hidden rounded-3xl bg-[#f7f5f1] ring-1 ring-black/5">
        <button
          type="button"
          onClick={open}
          aria-label={t("Ver {name}", { name: tx(name) })}
          className="block w-full cursor-pointer"
        >
          <img
            ref={imgRef}
            src={photo}
            alt={photoAlt}
            loading="eager"
            decoding="async"
            className="h-72 w-full object-cover object-center sm:h-80"
          />
        </button>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent"
        />
        {badge ? (
          <span className="absolute left-4 top-4 rounded-full bg-[#a31621] px-2.5 py-1 text-xs font-extrabold text-white">
            {badge}
          </span>
        ) : null}
        <div className="absolute inset-x-0 bottom-0 p-5 text-white">
          <h2 className="max-w-lg text-3xl font-extrabold leading-tight">
            {tx(name)}
          </h2>
          {description ? (
            <p className="mt-1 line-clamp-2 max-w-md text-sm text-white/85">
              {tx(description)}
            </p>
          ) : null}
          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              onClick={open}
              className="min-h-12 rounded-full bg-[#a31621] px-6 font-bold text-white shadow-lg"
            >
              {t("Pedir ahora")}
            </button>
            <p className="flex items-baseline gap-1.5">
              <span className="text-lg font-extrabold">{price}</span>
              {oldPrice ? (
                <span className="text-sm font-medium text-white/70 line-through">
                  {oldPrice}
                </span>
              ) : null}
            </p>
          </div>
        </div>
      </article>
    </section>
  );
}

// Fila de historias de promos de Inicio: círculos con foto bajo el
// carrusel de portadas, discretos como en las apps grandes. El aro
// es rojo de la marca solo en las historias SIN ver; al verlas se
// apaga a gris. Sin historias públicas la fila NO se pinta (Inicio
// queda como siempre) y mientras cargan salen círculos esqueleto
// en el tono crema del sistema, sin texto «Cargando…».
function PromoStoriesRow({
  stories,
  availableItems,
  menu,
  openDish,
}: {
  stories: PromoStoryData[] | null;
  availableItems: MenuItemData[];
  menu: { variants: Record<string, number> }[];
  openDish: (product: number, variant?: string) => void;
}) {
  const { t } = useLang();
  const [seenIds, setSeenIds] = useState<number[]>(() => readSeenStoryIds());
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const markSeen = (id: number) => {
    setSeenIds((current) => {
      if (current.includes(id)) return current;
      const next = [...current, id];
      saveSeenStoryIds(next);
      return next;
    });
  };

  // Cargando (sin caché todavía): círculos esqueleto en crema.
  if (stories === null) {
    return (
      <div aria-hidden="true" className="mt-4 flex gap-4 overflow-hidden">
        {Array.from({ length: 5 }, (_, index) => (
          <div
            key={index}
            className="flex w-[62px] shrink-0 flex-col items-center gap-1.5"
          >
            <div className="skeleton-pulse h-[54px] w-[54px] rounded-full bg-[#f6efe1]" />
            <div className="skeleton-pulse h-2.5 w-10 rounded bg-[#efe6d4]" />
          </div>
        ))}
      </div>
    );
  }
  if (stories.length === 0) return null;

  return (
    <>
      <div
        className="-mx-4 mt-4 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="group"
        aria-label={t("Historias")}
      >
        <div className="flex gap-4">
          {stories.map((story, index) => {
            const seen = seenIds.includes(story.id);
            return (
              <button
                key={story.id}
                type="button"
                data-promo-story={story.id}
                data-story-seen={seen ? "1" : undefined}
                aria-label={t("Ver la historia {title}", {
                  title: story.title,
                })}
                onClick={() => setViewerIndex(index)}
                className="flex w-[70px] shrink-0 flex-col items-center gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className="block rounded-full border-2 p-[2px]"
                  style={{
                    borderColor: seen ? "var(--border)" : "var(--accent)",
                  }}
                >
                  {story.imageUrl ? (
                    <img
                      src={story.imageUrl}
                      alt=""
                      draggable={false}
                      className="block h-[54px] w-[54px] rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-[54px] w-[54px] items-center justify-center rounded-full bg-gradient-to-br from-[#a31621] via-[#8c1d18] to-[#5c1210] text-lg font-extrabold text-white">
                      {story.title.trim().charAt(0).toUpperCase()}
                    </span>
                  )}
                </span>
                <span className="w-full truncate text-center text-[11px] leading-tight text-[var(--dim)]">
                  {story.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {viewerIndex !== null ? (
        <PromoStoryViewer
          stories={stories}
          startIndex={viewerIndex}
          availableItems={availableItems}
          menu={menu}
          openDish={openDish}
          onSeen={markSeen}
          onClose={() => setViewerIndex(null)}
        />
      ) : null}
    </>
  );
}

const STORY_DURATION_MS = 5000;

// Visor de historias a pantalla completa: la foto lo cubre todo,
// los segmentos de arriba se llenan solos (~5 s por historia y se
// pasa a la siguiente; al terminar la última, se cierra), tocar a
// la derecha/izquierda navega y mantener presionado pausa. El
// botón «Pedir ahora» — solo si la historia trae platillo — cierra
// el visor y abre la ficha de ese platillo, como el de las
// portadas.
function PromoStoryViewer({
  stories,
  startIndex,
  availableItems,
  menu,
  openDish,
  onSeen,
  onClose,
}: {
  stories: PromoStoryData[];
  startIndex: number;
  availableItems: MenuItemData[];
  menu: { variants: Record<string, number> }[];
  openDish: (product: number, variant?: string) => void;
  onSeen: (id: number) => void;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [index, setIndex] = useState(startIndex);
  const [elapsed, setElapsed] = useState(0);
  const pausedRef = useRef(false);
  const downRef = useRef<{ x: number; at: number } | null>(null);
  const story = stories[index] ?? stories[0]!;

  const goTo = (next: number) => {
    if (next < 0) {
      setElapsed(0);
      return;
    }
    if (next >= stories.length) {
      onClose();
      return;
    }
    setIndex(next);
    setElapsed(0);
  };

  // La historia en pantalla se marca vista al abrirse.
  useEffect(() => {
    onSeen(story.id);
    // onSeen es estable por identidad de la historia en pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story.id]);

  // El reloj de la historia: avanza solo, se detiene en pausa y
  // con la pestaña oculta.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (pausedRef.current || document.hidden) return;
      setElapsed((current) => {
        const next = current + 50;
        if (next >= STORY_DURATION_MS) {
          window.setTimeout(() => goTo(index + 1), 0);
          return STORY_DURATION_MS;
        }
        return next;
      });
    }, 50);
    return () => window.clearInterval(timer);
    // goTo lee el índice vigente; el reloj se recrea por historia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, stories.length]);

  // Escape cierra; las flechas navegan.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") goTo(index + 1);
      if (event.key === "ArrowLeft") goTo(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, stories.length]);

  const itemIndex = story.itemKey
    ? availableItems.findIndex((item) => item.key === story.itemKey)
    : -1;
  const item = itemIndex >= 0 ? (menu[itemIndex] ?? null) : null;

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    pausedRef.current = true;
    downRef.current = { x: event.clientX, at: Date.now() };
  };
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    pausedRef.current = false;
    const down = downRef.current;
    downRef.current = null;
    if (!down) return;
    // Solo navega el toque corto; la presión larga solo pausaba.
    if (Date.now() - down.at > 300) return;
    const width = event.currentTarget.clientWidth || 1;
    const x = event.clientX;
    if (x < width / 3) goTo(index - 1);
    else if (x > (width * 2) / 3) goTo(index + 1);
  };

  return (
    <div
      className="sheet-in fixed inset-0 z-40 bg-black"
      role="dialog"
      aria-modal="true"
      aria-label={t("Historia {n} de {total}", {
        n: index + 1,
        total: stories.length,
      })}
      data-promo-story-viewer={story.id}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={() => {
        pausedRef.current = false;
        downRef.current = null;
      }}
    >
      {story.imageUrl ? (
        <img
          key={story.id}
          src={story.imageUrl}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#a31621] via-[#8c1d18] to-[#5c1210]"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/50 to-transparent"
      />
      <div className="absolute inset-x-0 top-0 flex gap-1 px-3 pt-3">
        {stories.map((segment, segmentIndex) => (
          <div
            key={segment.id}
            aria-hidden="true"
            className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35"
          >
            <div
              className="h-full rounded-full bg-white"
              style={{
                width:
                  segmentIndex < index
                    ? "100%"
                    : segmentIndex > index
                      ? "0%"
                      : Math.min(100, (elapsed / STORY_DURATION_MS) * 100) +
                        "%",
              }}
            />
          </div>
        ))}
      </div>
      <button
        type="button"
        aria-label={t("Cerrar la historia")}
        onClick={onClose}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerUp={(event) => event.stopPropagation()}
        className="absolute right-3 top-8 flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        >
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={t("Historia anterior")}
        onClick={() => goTo(index - 1)}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerUp={(event) => event.stopPropagation()}
        className="absolute left-1 top-1/2 flex h-10 w-8 -translate-y-1/2 items-center justify-center text-lg font-bold text-white/70"
      >
        ‹
      </button>
      <button
        type="button"
        aria-label={t("Historia siguiente")}
        onClick={() => goTo(index + 1)}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerUp={(event) => event.stopPropagation()}
        className="absolute right-1 top-1/2 flex h-10 w-8 -translate-y-1/2 items-center justify-center text-lg font-bold text-white/70"
      >
        ›
      </button>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-5 pb-8 text-white">
        <h2 className="max-w-lg text-2xl font-extrabold leading-tight">
          {story.title}
        </h2>
        {story.text ? (
          <p className="mt-1 max-w-md text-sm text-white/85">{story.text}</p>
        ) : null}
        {item ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              openDish(
                itemIndex,
                item.variants["6 tacos + bebida"] != null
                  ? "6 tacos + bebida"
                  : undefined,
              );
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onPointerUp={(event) => event.stopPropagation()}
            className="pointer-events-auto mt-3 min-h-11 rounded-full bg-[var(--accent)] px-5 font-semibold text-white"
          >
            {t("Pedir ahora")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

// Saludo personal de Inicio según la hora del día del teléfono del
// cliente: devuelve la CLAVE en español del saludo que toca (las
// traducciones viven en la tabla compartida). El francés saluda
// «Bonjour» mañana y tarde y «Bonsoir» al caer el día (desde las
// 18:00); el inglés separa mañana, tarde y noche; el español da las
// buenas noches desde las 20:00. Antes de las 5:00 es de noche en
// los tres idiomas.
function greetingKeyFor(lang: Lang, hour: number): string {
  if (lang === "fr") {
    return hour >= 18 || hour < 5
      ? "Buenas noches, {name}"
      : "Buenos días, {name}";
  }
  if (lang === "en") {
    if (hour >= 5 && hour < 12) return "Buenos días, {name}";
    if (hour >= 12 && hour < 18) return "Buenas tardes, {name}";
    return "Buenas noches, {name}";
  }
  if (hour >= 5 && hour < 12) return "Buenos días, {name}";
  if (hour >= 12 && hour < 20) return "Buenas tardes, {name}";
  return "Buenas noches, {name}";
}


// ---------- Pantalla «Haciendo tu pedido…» ----------
// Resumen congelado del pedido que se está confirmando: se arma en
// submitOrder ANTES de despachar la mutación, porque el éxito limpia
// el carrito detrás de la pantalla.
interface OrderFlowSummary {
  placeLine: string;
  placeNote: string | null;
  timeLine: string;
  items: { count: number; name: string }[];
  extraCount: number;
  payLine: string;
}

interface OrderFlowState {
  phase: "processing" | "confirmed";
  startedAt: number;
  confirmedAt: number | null;
  summary: OrderFlowSummary;
}

// Pantalla completa de marca que cubre el tramo entre «Ordenar
// ahora» y el seguimiento (motion design: mascota que entra con
// resorte suave, tarjeta que sube, filas en secuencia corta, botón
// que se llena con el estado REAL de la petición). No decide nada:
// la confirmación la marca el App cuando la mutación de siempre
// navega al seguimiento, y el error la retira sin tocar el checkout.
// Con movimiento reducido todo es estático (las clases de theme.css
// solo animan bajo `prefers-reduced-motion: no-preference` y el
// llenado salta a su valor).
function OrderFlowOverlay({
  flow,
  onDone,
  screen,
}: {
  flow: OrderFlowState;
  onDone: () => void;
  // Fondo y muñeco de temporada que el dueño haya puesto en
  // Portal → Marketing → «Pantalla de pedido» (vía getSiteContent);
  // null en cada campo = el defecto de la app (crema / mascota).
  screen: { bgUrl: string | null; mascotUrl: string | null } | null;
}) {
  const { t } = useLang();
  const { summary, phase } = flow;
  const confirmed = phase === "confirmed";
  const [reducedMotion] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  // Llenado del botón: mientras la petición espera, avanza de forma
  // asintótica hacia ~92 % (nunca finge el 100 %); al confirmarse el
  // pedido de verdad, se completa.
  const [fill, setFill] = useState(0);
  useEffect(() => {
    if (confirmed) {
      setFill(1);
      return;
    }
    if (reducedMotion) {
      setFill(0.92);
      return;
    }
    let raf = 0;
    const tick = () => {
      const elapsed = Date.now() - flow.startedAt;
      setFill(0.92 * (1 - Math.exp(-elapsed / 1300)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [confirmed, reducedMotion, flow.startedAt]);

  const iconProps = {
    "aria-hidden": true,
    viewBox: "0 0 24 24",
    className: "h-6 w-6 shrink-0 text-neutral-500",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  const rows: { key: string; icon: ReactNode; main: string; sub?: string | null }[] = [
    {
      key: "place",
      icon: (
        <svg {...iconProps}>
          <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11z" />
          <circle cx="12" cy="10" r="2.6" />
        </svg>
      ),
      main: summary.placeLine,
      sub: summary.placeNote,
    },
    {
      key: "time",
      icon: (
        <svg {...iconProps}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
      ),
      main: summary.timeLine,
    },
    ...summary.items.map((item, i) => ({
      key: `item-${i}`,
      icon:
        i === 0 ? (
          <svg {...iconProps}>
            <path d="M5.5 8h13l-1.2 12a2 2 0 0 1-2 1.8H8.7a2 2 0 0 1-2-1.8L5.5 8z" />
            <path d="M9 10V6a3 3 0 0 1 6 0v4" />
          </svg>
        ) : (
          <span className="h-6 w-6 shrink-0" />
        ),
      main: `${item.count} × ${item.name}`,
    })),
    ...(summary.extraCount > 0
      ? [
          {
            key: "extra",
            icon: <span className="h-6 w-6 shrink-0" />,
            main: t(
              summary.extraCount === 1
                ? "+{n} artículo más"
                : "+{n} artículos más",
              { n: summary.extraCount },
            ),
          },
        ]
      : []),
    {
      key: "pay",
      icon: (
        <svg {...iconProps}>
          <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
          <path d="M3 10h18" />
        </svg>
      ),
      main: summary.payLine,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-live="polite"
      aria-label={confirmed ? t("¡Pedido confirmado!") : t("Haciendo tu pedido…")}
      data-order-flow={phase}
      data-order-flow-bg={screen?.bgUrl ? "custom" : "default"}
      className="fixed inset-0 z-[110] flex flex-col bg-[#fdf6ec]"
    >
      {screen?.bgUrl ? (
        <img
          src={screen.bgUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
      <div className="relative flex flex-1 items-center justify-center px-8 pt-10">
        <div
          className={
            screen?.bgUrl
              ? "order-flow-hero flex items-center justify-center px-8 py-4"
              : "order-flow-hero flex items-center justify-center rounded-[32px] border border-[var(--border)] bg-white px-8 py-4 shadow-[0_2px_16px_rgba(0,0,0,0.06)]"
          }
        >
          <img
            src={screen?.mascotUrl ?? chefRecibidoImg}
            alt=""
            draggable={false}
            data-order-flow-mascot={screen?.mascotUrl ? "custom" : "default"}
            className="mascot-img-bob h-44 w-auto max-w-full object-contain"
          />
        </div>
      </div>
      <div className="order-flow-card relative rounded-t-[28px] border-t border-[var(--border)] bg-white px-6 pb-8 pt-6 shadow-[0_-8px_30px_rgba(0,0,0,0.08)]">
        <div className="flex items-center gap-3">
          {confirmed ? (
            <span
              aria-hidden="true"
              className="order-flow-check flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--green)] text-white"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4.5 12.5l5 5L19.5 7" />
              </svg>
            </span>
          ) : null}
          <h2 className="text-2xl font-extrabold leading-tight text-[var(--text)]">
            {confirmed ? t("¡Pedido confirmado!") : t("Haciendo tu pedido…")}
          </h2>
        </div>
        <div className="mt-2">
          {rows.map((row, i) => (
            <div
              key={row.key}
              className="order-flow-row flex items-center gap-4 border-b border-[var(--border)] py-3.5 last:border-b-0"
              style={{ animationDelay: `${120 + i * 60}ms` }}
            >
              {row.icon}
              <div className="min-w-0">
                <p className="truncate text-[17px] font-semibold text-[var(--text)]">
                  {row.main}
                </p>
                {row.sub ? (
                  <p className="truncate text-[15px] text-[var(--dim)]">
                    {row.sub}
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          disabled={!confirmed}
          onClick={onDone}
          data-order-flow-button={confirmed ? "ready" : "busy"}
          className="relative mt-5 flex min-h-14 w-full items-center justify-center overflow-hidden rounded-2xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:cursor-default"
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 bg-black/25"
            style={{
              width: `${Math.round(fill * 100)}%`,
              transition: confirmed ? "width 350ms ease-out" : undefined,
            }}
          />
          <span className="relative">
            {confirmed ? t("Ver mi pedido") : t("Confirmando…")}
          </span>
        </button>
      </div>
    </div>
  );
}

// Aviso de horarios especiales en Inicio: las fechas especiales de
// la sucursal elegida que vienen dentro de la ventana de aviso (hoy
// incluido, ver SPECIAL_HOURS_NOTICE_DAYS), cada una con su día en
// el idioma del cliente y si cierra o a qué hora abre y cierra. Sin
// fechas que vengan no pinta nada: Inicio queda exactamente como
// estaba. Es solo el aviso — el pedido mismo ya lo frena el
// servidor, que resuelve hoy contra estas mismas fechas.
export function SpecialHoursNotice({
  settings,
}: {
  settings: BranchSettingsData | null;
}) {
  const { t, lang } = useLang();
  const upcoming = useMemo(
    () => (settings ? upcomingSpecialHours(settings.specialHours) : []),
    [settings],
  );
  if (upcoming.length === 0) return null;
  const todayStr = torontoParts(new Date()).dateStr;
  const dateLabel = (dateStr: string) => {
    const label = new Date(dateStr + "T12:00:00Z").toLocaleDateString(
      localeFor(lang),
      { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" },
    );
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  return (
    <section
      data-special-hours="1"
      aria-label={t("Horarios especiales que vienen")}
      className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
    >
      <h2 className="text-sm font-bold text-[#a31621]">
        {t("Horarios especiales que vienen")}
      </h2>
      <ul className="mt-1.5 divide-y divide-[var(--border)]">
        {upcoming.map((special) => (
          <li
            key={special.date}
            className="flex items-baseline justify-between gap-3 py-1.5 text-sm"
          >
            <span className="font-semibold">
              {special.date === todayStr
                ? t("Hoy, {date}", { date: dateLabel(special.date) })
                : dateLabel(special.date)}
            </span>
            <span
              className={
                special.closed
                  ? "shrink-0 font-bold text-[#a31621]"
                  : "shrink-0 font-semibold text-[var(--dim)]"
              }
            >
              {special.closed
                ? t("Cerrado")
                : special.open + "–" + special.close}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function App() {
  // Páginas legales públicas (/privacidad y /terminos): documentos
  // sueltos que se sirven sin cuenta y sin la app — Meta pide la
  // URL pública de la política de privacidad para publicar la app
  // de desarrollador. La ruta no cambia sin recargar la página, así
  // que este retorno temprano es estable. El servidor ya entrega la
  // app en cualquier ruta (SPA), así que aquí solo se elige qué
  // pintar según la ruta.
  const legalPath = window.location.pathname.replace(/\/+$/, "");
  if (legalPath === "/privacidad") return <LegalPage which="privacy" />;
  if (legalPath === "/terminos") return <LegalPage which="terms" />;
  const queryClient = useQueryClient();
  // Pantalla de bienvenida animada al abrir la app desde el ícono de
  // inicio: el logotipo aparece con un zoom suave (94 % → 100 %) y el
  // velo blanco se desvanece en ~1 s. Solo en el primer arranque de
  // la sesión (sessionStorage, marcado de inmediato en el primer
  // montaje): al volver del carrito, de Stripe o de WhatsApp no vuelve
  // a aparecer ni reinicia nada. Es solo un velo visual sobre la app:
  // el menú y los demás datos empiezan a cargar en este mismo montaje,
  // sin esperar al splash.
  const [showSplash, setShowSplash] = useState(() => {
    try {
      if (sessionStorage.getItem("mariachi-splash-shown")) return false;
      sessionStorage.setItem("mariachi-splash-shown", "1");
      return true;
    } catch {
      return true;
    }
  });
  const [splashFading, setSplashFading] = useState(false);
  useEffect(() => {
    if (!showSplash) return;
    const fadeTimer = window.setTimeout(() => setSplashFading(true), 700);
    const doneTimer = window.setTimeout(() => setShowSplash(false), 1050);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [showSplash]);
  // Idioma de todo el sistema (cliente, cocina, repartidor y Portal):
  // se guarda en el dispositivo y viaja en cada pedido.
  const [lang, setLangState] = useState<Lang>(() => initialLang());
  const changeLang = (next: Lang) => {
    setLangState(next);
    persistLang(next);
  };
  // El idioma va memorizado por lengua: con un objeto nuevo en cada
  // render, el contexto cambiaba siempre y ninguna vista memorizada
  // de abajo (la vitrina del Market, que ahora se queda montada
  // estacionada junto a Inicio) podía saltarse un repintado.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const L = useMemo(() => makeLangApi(lang, changeLang), [lang]);
  const { t, tx, terr } = L;
  // Sonido de cocina: la app arma el contexto de audio compartido
  // con cualquier toque o tecla en cualquier pantalla y al volver a
  // verse la página (ver installKitchenAudioArming): los navegadores
  // exigen un gesto previo para dejar sonar una página, y en iPhone
  // el sistema además INTERRUMPE el contexto al bloquear la tablet o
  // recibir una llamada — sin reintento, la cocina quedaba en
  // silencio aunque el aviso visual saliera. Con el armado global,
  // abrir «Cocina» ya deja el timbre listo y cualquier toque lo
  // recupera.
  useEffect(() => {
    installKitchenAudioArming();
  }, []);
  const [view, setView] = useState<View>("menu");
  // ---- Separación cliente / personal ----
  // La tienda pública es solo del cliente: la barra inferior
  // enseña Inicio y Pedidos, y NADA del personal. Las áreas del
  // personal (Cocina, Portal, Repartidor) solo aparecen en la
  // navegación de un dispositivo que YA guarda una sesión del
  // personal vigente — la tablet de cocina con su sesión entra
  // como siempre; el teléfono de un cliente jamás las ve. La
  // entrada del personal es su propia puerta (vista «equipo»,
  // ?vista=equipo): ahí se entra una vez y la app lleva a cada
  // quien a su área. Esto es presentación: el candado de cada
  // vista y el servidor siguen validando la sesión igual que
  // siempre antes de pintar cualquier dato.
  const [staffTokens, setStaffTokens] = useState(() => ({
    admin: loadStaffToken("admin"),
    cocina: loadStaffToken("cocina"),
    repartidor: loadStaffToken("repartidor"),
  }));
  useEffect(() => {
    const refresh = () =>
      setStaffTokens({
        admin: loadStaffToken("admin"),
        cocina: loadStaffToken("cocina"),
        repartidor: loadStaffToken("repartidor"),
      });
    window.addEventListener(STAFF_SESSION_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(STAFF_SESSION_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  // Validación de las sesiones guardadas, con las MISMAS claves de
  // consulta que usan los candados de las vistas: un solo sondeo
  // compartido para la cáscara y para cada área.
  const staffSessionAdmin = useQuery({
    queryKey: ["staff-session", "admin", staffTokens.admin],
    queryFn: () => api.getStaffSession({ token: staffTokens.admin ?? "" }),
    enabled: staffTokens.admin != null,
    ...STAFF_CACHE,
  });
  const staffSessionCocina = useQuery({
    queryKey: ["staff-session", "cocina", staffTokens.cocina],
    queryFn: () => api.getStaffSession({ token: staffTokens.cocina ?? "" }),
    enabled: staffTokens.cocina != null,
    ...STAFF_CACHE,
  });
  const staffSessionRepartidor = useQuery({
    queryKey: ["staff-session", "repartidor", staffTokens.repartidor],
    queryFn: () =>
      api.getStaffSession({ token: staffTokens.repartidor ?? "" }),
    enabled: staffTokens.repartidor != null,
    ...STAFF_CACHE,
  });
  // Token que el servidor ya no reconoce (la cuenta se desactivó
  // o la sesión se cerró en otro lado): se retira del dispositivo
  // y su entrada desaparece sola, sin dejar una pestaña fantasma
  // que solo llevaría al formulario de acceso.
  useEffect(() => {
    const checks = [
      ["admin", staffTokens.admin, staffSessionAdmin.data],
      ["cocina", staffTokens.cocina, staffSessionCocina.data],
      ["repartidor", staffTokens.repartidor, staffSessionRepartidor.data],
    ] as const;
    for (const [area, token, data] of checks) {
      if (token && data && data.session === null) {
        saveStaffToken(area, null);
      }
    }
  }, [
    staffTokens,
    staffSessionAdmin.data,
    staffSessionCocina.data,
    staffSessionRepartidor.data,
  ]);
  // Rol que aporta cada sesión guardada. Mientras la validación
  // está en curso se confía en el área donde se guardó el token
  // (la tablet de cocina ve su Cocina al instante, sin parpadeo);
  // cuando el servidor responde, manda el rol verdadero — una
  // sesión de admin guardada bajo otra área abre las tres.
  const staffRoleOf = (
    area: StaffArea,
    token: string | null,
    data: { session: { role: string } | null } | undefined,
  ): string | null => {
    if (!token) return null;
    if (data?.session) return data.session.role;
    if (data && data.session === null) return null;
    return area;
  };
  const staffRoles = new Set(
    [
      staffRoleOf("admin", staffTokens.admin, staffSessionAdmin.data),
      staffRoleOf("cocina", staffTokens.cocina, staffSessionCocina.data),
      staffRoleOf(
        "repartidor",
        staffTokens.repartidor,
        staffSessionRepartidor.data,
      ),
    ].filter((role): role is string => role != null),
  );
  const canCocina = staffRoles.has("admin") || staffRoles.has("cocina");
  // Token del personal para la VISTA PREVIA del Market (Etapa 7):
  // con el flag apagado, las acciones públicas del Market solo
  // responden a una sesión del personal vigente; se usa la primera
  // que haya en el dispositivo.
  const marketStaffToken =
    staffTokens.admin ?? staffTokens.cocina ?? staffTokens.repartidor ?? undefined;
  const canPortal = staffRoles.has("admin");
  const canRepartidor =
    staffRoles.has("admin") || staffRoles.has("repartidor");
  // De dónde se abrió la pantalla «Crédito Mariachi»: su «Volver»
  // regresa a esa vista (Inicio desde la pastilla del encabezado;
  // Perfil desde su bloque de crédito).
  const [creditOrigin, setCreditOrigin] = useState<View>("menu");
  const openCredit = (from: View) => {
    setCreditOrigin(from);
    setView("credito");
  };
  // De dónde se abrió «Invita a un amigo» (Crédito o Perfil): su
  // «Volver» regresa a esa vista.
  const [invitaOrigin, setInvitaOrigin] = useState<View>("credito");
  const openReferral = (from: View) => {
    setInvitaOrigin(from);
    setView("invita");
  };
  // Registro completo («Crear cuenta»): de dónde se abrió (al
  // terminar o cancelar se regresa ahí), si venía del carrito (al
  // regresar, el carrito se reabre con todo intacto), los datos
  // que el cliente ya había escrito (del pedido, para no
  // preguntarle dos veces) y el pedido de invitado que se liga
  // solo cuando la cuenta nace desde la oferta tras comprar.
  const [registroOrigin, setRegistroOrigin] = useState<View>("perfil");
  const [registroFromCart, setRegistroFromCart] = useState(false);
  const [registroPrefill, setRegistroPrefill] = useState<{
    name?: string;
    phone?: string;
    email?: string;
  }>({});
  const [registroLinkOrderKey, setRegistroLinkOrderKey] = useState<
    string | null
  >(null);
  const openRegister = (
    from: View,
    opts?: {
      fromCart?: boolean;
      prefill?: { name?: string; phone?: string; email?: string };
      linkOrderKey?: string;
    },
  ) => {
    setRegistroOrigin(from);
    setRegistroFromCart(opts?.fromCart ?? false);
    setRegistroPrefill(opts?.prefill ?? {});
    setRegistroLinkOrderKey(opts?.linkOrderKey ?? null);
    if (opts?.fromCart) setCartOpen(false);
    setView("registro");
  };
  const closeRegister = () => {
    setView(registroOrigin);
    if (registroFromCart) setCartOpen(true);
    setRegistroFromCart(false);
    setRegistroLinkOrderKey(null);
    setRegistroPrefill({});
  };
  // El código de la tarjeta de regalo que trajo el enlace
  // ?regalo=<code> (o el que el cliente escribió en su pantalla de
  // Crédito): la vista de canje lo abre directo.
  const [giftCode, setGiftCode] = useState("");
  // Estado del compartir ubicación del repartidor: lo alimenta la
  // vigilancia a nivel app (CourierLocationSharer, montada abajo
  // sin importar la pestaña) y lo muestra la vista Repartidor.
  const [courierSharing, setCourierSharing] =
    useState<CourierSharingState>("off");
  // Al volver de guardar una tarjeta en Stripe (la página de retorno
  // trae ?billetera=…), la app abre en el Perfil y refresca la
  // billetera para que el cliente vea su tarjeta ya guardada.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      // Aviso push del personal tocado (?vista=cocina o
      // ?vista=repartidor): la app abre directo en esa área, igual
      // que el service worker le pide al hacer clic en la
      // notificación con la pantalla bloqueada. La puerta del
      // personal (?vista=equipo) abre su pantalla de acceso — o
      // lleva directo al área si este dispositivo ya trae sesión.
      const targetView = params.get("vista");
      if (
        targetView === "cocina" ||
        targetView === "repartidor" ||
        targetView === "pantalla" ||
        targetView === "equipo"
      ) {
        setView(targetView);
      }
      // La notificación del dueño trae la sucursal del pedido
      // (?vista=cocina&sucursal=…): el tablero abre en ESA
      // sucursal, no en la última que la tienda tuviera elegida,
      // que es todo el punto de tocar el aviso. Una cuenta de
      // cocina atada a su sucursal sigue mandando sobre esto en
      // el tablero, como siempre.
      const pushBranch = params.get("sucursal");
      if (
        targetView === "cocina" &&
        pushBranch &&
        (BRANCHES as readonly string[]).includes(pushBranch)
      ) {
        changeBranch(pushBranch as Branch);
      }
      if (params.has("billetera")) {
        setView("perfil");
        void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      }
      // Abrir el seguimiento de un pedido por su clave: la clave ES
      // el acceso — se suma al historial del dispositivo y la app
      // abre en el seguimiento de ese pedido.
      const openSharedOrder = (sharedKey: string) => {
        setOrderKeys((current) => {
          if (current.includes(sharedKey)) return current;
          const next = [sharedKey, ...current].slice(0, MAX_DEVICE_ORDERS);
          persistOrderKeys(next);
          return next;
        });
        setTrackingKey(sharedKey);
        try {
          window.localStorage.setItem("mariachi.tracking", sharedKey);
        } catch {
          // Sin almacenamiento: el seguimiento igual se abre.
        }
        setView("pedido");
      };
      // Enlace privado de un pedido (?pedido=clave): además de
      // abrirlo, la clave queda en sessionStorage — al recargar
      // dentro de la misma sesión el seguimiento se reabre aunque
      // la URL ya quedó limpia (abajo).
      // Enlace de una tarjeta de regalo (?regalo=<code>): abre la
      // pantalla de canje con el código ya puesto.
      const regaloCode = params.get("regalo");
      if (regaloCode && regaloCode.trim().length >= 4) {
        setGiftCode(regaloCode.trim().toUpperCase());
        setView("regalo");
      }
      // Enlace de invitación (?invita=<code>): para un visitante se
      // guarda en el dispositivo y liga cuando su cuenta nazca en
      // el registro; para una cuenta que YA existe no se guarda
      // nada — solo se le avisa que la invitación es para clientes
      // nuevos.
      const invitaCode = params.get("invita");
      if (invitaCode && invitaCode.trim().length >= 4) {
        const cleanInvite = invitaCode.trim().toUpperCase();
        if (loadAccountToken()) {
          setInvitaExistingNotice(true);
        } else {
          persistPendingInviteCode(cleanInvite);
          setPendingInviteCode(cleanInvite);
        }
      }
      // Entrada por el QR del restaurante (?sucursal=<dirección
      // completa>&local=1): la sucursal del QR queda elegida, el
      // modo local prende para esta sesión y la elección arranca
      // en «Comer aquí», «Lo antes posible». Sin una sucursal
      // válida no hay modo local: el enlace roto se ignora entero.
      const qrBranch = params.get("sucursal");
      if (
        params.get("local") === "1" &&
        qrBranch &&
        (BRANCHES as readonly string[]).includes(qrBranch)
      ) {
        persistLocalMode();
        setLocalMode(true);
        changeBranch(qrBranch as Branch);
        prefsTouchedRef.current.fulfillment = true;
        setFulfillment("sala");
        setPickupTime(PICKUP_ASAP);
      }
      const sharedKey = params.get("pedido");
      if (sharedKey && sharedKey.length >= 8) {
        try {
          window.sessionStorage.setItem(SESSION_ORDER_KEY, sharedKey);
        } catch {
          // Sin almacenamiento de sesión: el enlace igual abre.
        }
        openSharedOrder(sharedKey);
      } else if (
        targetView !== "cocina" &&
        targetView !== "repartidor" &&
        targetView !== "pantalla" &&
        targetView !== "equipo" &&
        !params.has("billetera") &&
        !regaloCode &&
        !invitaCode &&
        !params.has("sucursal")
      ) {
        // Misma sesión, URL ya limpia (p. ej. el cliente recargó
        // mientras veía su pedido): se reabre el seguimiento del
        // enlace privado que trajo a esta sesión. Una sesión nueva
        // (sessionStorage vacío) siempre abre en Inicio.
        let sessionKey: string | null = null;
        try {
          sessionKey = window.sessionStorage.getItem(SESSION_ORDER_KEY);
        } catch {
          sessionKey = null;
        }
        if (sessionKey && sessionKey.length >= 8) {
          openSharedOrder(sessionKey);
        }
      }
      // Higiene de enlaces: los parámetros ya se consumieron; se
      // retiran de la barra de direcciones sin recargar, para que
      // copiar «el enlace del sitio» nunca copie sin querer el
      // enlace privado de un pedido (ni el área del personal, ni el
      // retorno de la billetera). Excepción: la pantalla de TV no
      // guarda ningún dato privado y SÍ debe sobrevivir a una
      // recarga del navegador del televisor, así que su parámetro
      // se conserva.
      if (window.location.search) {
        window.history.replaceState(
          null,
          "",
          targetView === "pantalla"
            ? "/?vista=pantalla"
            : window.location.pathname,
        );
      }
    } catch {
      // Sin URL legible: la app abre en Inicio, como siempre.
    }
    // Solo al abrir la app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Al abrir la app, las áreas del personal con sesión guardada en
  // este dispositivo empiezan a cargar en segundo plano: cuando el
  // dueño toque su pestaña, la vista ya trae los datos. Sin sesión
  // guardada no se pide nada.
  useEffect(() => {
    for (const area of ["admin", "cocina", "repartidor"] as const) {
      if (loadStaffToken(area)) prefetchStaffArea(queryClient, area, branch);
    }
    // Solo al abrir la app, con la sucursal inicial.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El código del personal NO se precarga en reposo (auditoría
  // 2026-12-14, REN-1): el trozo de Cocina, Portal y Repartidor se
  // descarga SOLO cuando alguien entra al área del personal (la
  // puerta ?vista=equipo, su pestaña o una sesión guardada que se
  // retoma arriba), vía los import() dinámicos y prefetchStaffArea.
  // El teléfono del cliente jamás paga esa descarga.
  // La app abre en la sucursal favorita del cliente si guardó una
  // (Perfil → Configuración); si no, en la más cercana a la
  // ubicación que fijó en este dispositivo.
  const [branch, setBranch] = useState<Branch>(() => {
    const pref = initialDevicePrefs().prefBranch;
    if (pref && (BRANCHES as readonly string[]).includes(pref)) {
      return pref as Branch;
    }
    const saved = initialLocation();
    if (saved) {
      const nearest = branchesByDistance(saved.lat, saved.lng)[0];
      if (nearest) return nearest.branch;
    }
    return PILOT_BRANCH;
  });
  const [category, setCategory] = useState("Tacos");
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<LineInput[]>([]);
  // Carrito de Mariachi Market: desde la FUSIÓN (2026-12-17) es
  // parte del carrito ÚNICO — sus líneas se guardan aparte en el
  // dispositivo (con su clase fiscal y unidad para pintar el
  // mismo desglose que cobra el servidor), pero al ordenar viajan
  // con el pedido del restaurante (marketItems) y entran a la
  // misma orden y al mismo total.
  const [marketCart, setMarketCart] = useState<MarketCartLine[]>(() => {
    try {
      const raw = window.localStorage.getItem("mariachi.marketCart.v1");
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (line): line is MarketCartLine =>
            typeof line === "object" &&
            line != null &&
            typeof (line as MarketCartLine).productId === "number" &&
            typeof (line as MarketCartLine).qty === "number" &&
            typeof (line as MarketCartLine).priceCents === "number" &&
            typeof (line as MarketCartLine).maxQty === "number",
        )
        .map((line) => ({
          ...line,
          // Las líneas guardadas antes de la fusión no traen
          // clase fiscal ni unidad: se leen «gravada»/«pieza»
          // (el servidor recalcula todo desde su catálogo al
          // ordenar; esto solo pinta el desglose del carrito).
          taxClass: line.taxClass ?? "gravada",
          unit: line.unit ?? "pieza",
        }));
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "mariachi.marketCart.v1",
        JSON.stringify(marketCart),
      );
    } catch {
      // Sin almacenamiento disponible: el carrito Market vive solo
      // en esta sesión.
    }
  }, [marketCart]);
  // Estables a propósito: la vitrina se queda montada estacionada y
  // va memorizada, así que una función nueva por render la repintaría
  // entera con cada tecla del buscador de Inicio. Lo que usan por
  // dentro (el estado del carrito por función y el vuelo a la bolsa,
  // que solo toca refs y estado por función) no envejece.
  const addMarketLine = useCallback((
    product: MarketProduct,
    qty: number,
    flight?: MarketAddFlight,
  ) => {
    const maxQty = Math.max(
      0,
      Math.min(product.stockQty, product.orderLimit ?? product.stockQty),
    );
    if (maxQty <= 0 || qty <= 0) return;
    // El mismo vuelo a la bolsa que los platillos: la foto del
    // producto vuela desde su tarjeta/ficha y la bolsa rebota al
    // aterrizar (launchBagFlight ya respeta «movimiento
    // reducido» y la existencia del botón de la bolsa).
    if (flight) {
      launchBagFlight(
        flight.photo,
        flight.rect,
        (product.name ?? "•").trim().charAt(0).toUpperCase() || "•",
      );
    }
    setMarketCart((prev) => {
      const existing = prev.find((line) => line.productId === product.id);
      if (existing) {
        return prev.map((line) =>
          line.productId === product.id
            ? {
                ...line,
                maxQty,
                priceCents: product.effectivePriceCents,
                taxClass: product.taxClass,
                unit: product.unit,
                qty: Math.min(maxQty, line.qty + qty),
              }
            : line,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          presentation: product.presentation,
          priceCents: product.effectivePriceCents,
          photoUrl: product.cardPhotoUrl ?? product.photoUrl,
          qty: Math.min(maxQty, qty),
          maxQty,
          taxClass: product.taxClass,
          unit: product.unit,
        },
      ];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setMarketQty = useCallback((productId: number, qty: number) => {
    setMarketCart((prev) =>
      qty <= 0
        ? prev.filter((line) => line.productId !== productId)
        : prev.map((line) =>
            line.productId === productId
              ? { ...line, qty: Math.min(qty, line.maxQty) }
              : line,
          ),
    );
  }, []);
  const removeMarketLine = (productId: number) => {
    setMarketCart((prev) =>
      prev.filter((line) => line.productId !== productId),
    );
  };
  const [cartOpen, setCartOpen] = useState(false);
  // Pantalla «Haciendo tu pedido…»: cubre el tramo entre el toque en
  // «Ordenar ahora» y la llegada al seguimiento. Es SOLO presentación:
  // las mutaciones de pedido/pago siguen haciendo exactamente lo de
  // siempre (crear, cobrar, limpiar el carrito, navegar); esta capa
  // observa el resultado — si la app navega al seguimiento, la
  // pantalla pasa a «confirmado» y se retira sola (o con el toque en
  // «Ver mi pedido»); si la mutación falla, se retira y el checkout
  // muestra el error de siempre. El resumen se congela al enviar,
  // porque el éxito limpia el carrito detrás de la pantalla.
  const [orderFlow, setOrderFlow] = useState<OrderFlowState | null>(null);
  const orderFlowSummaryRef = useRef<OrderFlowSummary | null>(null);
  const beginOrderFlow = (summary: OrderFlowSummary) => {
    orderFlowSummaryRef.current = summary;
    setOrderFlow({
      phase: "processing",
      startedAt: Date.now(),
      confirmedAt: null,
      summary,
    });
  };
  const endOrderFlow = () => setOrderFlow(null);
  // La confirmación REAL es la navegación al seguimiento que hacen
  // los onSuccess de siempre: al verla, la pantalla cambia a
  // «¡Pedido confirmado!» — nunca antes.
  useEffect(() => {
    if (orderFlow?.phase === "processing" && view === "pedido") {
      setOrderFlow({ ...orderFlow, phase: "confirmed", confirmedAt: Date.now() });
    }
  }, [view, orderFlow]);
  // Retiro automático tras confirmar: la pantalla se sostiene al
  // menos ~900 ms en total (para que la animación se lea) y ~1.4 s
  // en el estado confirmado; el toque en «Ver mi pedido» la retira
  // al momento. El seguimiento ya está montado detrás.
  useEffect(() => {
    if (orderFlow?.phase !== "confirmed" || orderFlow.confirmedAt === null) {
      return;
    }
    const wait = Math.max(
      900 - (Date.now() - orderFlow.startedAt),
      1400 - (Date.now() - orderFlow.confirmedAt),
      0,
    );
    const id = window.setTimeout(() => setOrderFlow(null), wait);
    return () => window.clearTimeout(id);
  }, [orderFlow]);
  const [draft, setDraft] = useState<LineInput | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pickupTime, setPickupTime] = useState<string>(PICKUP_ASAP);
  const [tipPercent, setTipPercent] = useState<number>(0);
  const [fulfillment, setFulfillment] = useState<Fulfillment>("recoger");
  // Modo local (entró por el QR del restaurante): la elección es
  // «Comer aquí» / «Para llevar» y la entrega a domicilio no
  // existe — el cliente ya está en la sucursal.
  const [localMode, setLocalMode] = useState<boolean>(() => loadLocalMode());
  // Preferencias del cliente (Perfil → Configuración): el espejo
  // local y la marca de qué valores ya eligió A MANO en esta
  // sesión. Las preferencias solo abren un carrito nuevo con sus
  // valores; lo que el cliente toque después (cambiar de sucursal,
  // volver a pedir, «Lo de siempre») manda siempre sobre ellas.
  const [devicePrefs, setDevicePrefsState] =
    useState<DevicePrefs>(initialDevicePrefs);
  const prefsTouchedRef = useRef({
    branch: false,
    fulfillment: false,
    tip: false,
  });
  const chooseFulfillment = (next: Fulfillment) => {
    prefsTouchedRef.current.fulfillment = true;
    setFulfillment(next);
  };
  const chooseTipPercent = (next: number) => {
    prefsTouchedRef.current.tip = true;
    setTipPercent(next);
  };
  // Guardas del modo local y de «Comer aquí»: en modo local la
  // entrega a domicilio no existe (si una preferencia o una
  // repetición la dejara puesta, cae a «Para llevar»), y «Comer
  // aquí» es siempre «Lo antes posible» (sin hora programada).
  useEffect(() => {
    if (localMode && fulfillment === "entrega") {
      setFulfillment("recoger");
    }
  }, [localMode, fulfillment]);
  useEffect(() => {
    if (fulfillment === "sala" && pickupTime !== PICKUP_ASAP) {
      setPickupTime(PICKUP_ASAP);
    }
  }, [fulfillment, pickupTime]);
  // Modo de la entrega: básico (repartidores propios) o exprés
  // (socio externo). Solo aplica si la cotización ofrece exprés y
  // la entrega es «Lo antes posible»; el carrito lo devuelve solo
  // a básico cuando deja de aplicar.
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("basico");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryPostal, setDeliveryPostal] = useState("");
  // Buscador predictivo de direcciones: mientras el cliente escribe, la
  // app pide sugerencias reales y al tocar una se llena la dirección y
  // el código postal solos. `pickedAddressRef` guarda la última
  // dirección elegida de la lista para no volver a buscarla (ya está
  // completa).
  const [addressSuggestions, setAddressSuggestions] = useState<
    AddressSuggestion[]
  >([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const pickedAddressRef = useRef<string | null>(null);
  // Google Places no trae el código postal en la predicción: al tocar
  // una sugerencia se pide el detalle del lugar y el código postal se
  // llena solo cuando llega. `pickedPlaceRef` guarda el lugar elegido
  // para ignorar una respuesta que llegue tarde, y `resolvePlaceRef`
  // conecta esta función con la mutación definida más abajo.
  const pickedPlaceRef = useRef<string | null>(null);
  const resolvePlaceRef = useRef<((placeId: string) => void) | null>(null);
  const pickAddress = (suggestion: AddressSuggestion) => {
    pickedAddressRef.current = suggestion.streetAddress;
    pickedPlaceRef.current = suggestion.placeId;
    setDeliveryAddress(suggestion.streetAddress);
    if (suggestion.postalCode) setDeliveryPostal(suggestion.postalCode);
    setAddressSuggestions([]);
    setSuggestionsOpen(false);
    resolvePlaceRef.current?.(suggestion.placeId);
  };
  // Detalles de la entrega (departamento, entrega en puerta o en
  // persona, clave de acceso y notas): no afectan la cotización del
  // envío, así que cambiarlos no la descarta.
  const [deliveryUnit, setDeliveryUnit] = useState("");
  const [deliveryHandoff, setDeliveryHandoff] = useState<Handoff>(HANDOFF_DOOR);
  const [deliveryAccessCode, setDeliveryAccessCode] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  // Cotización de envío automática: en cuanto la dirección y el código
  // postal están completos, la app cotiza sola (sin botón) y muestra el
  // costo. `quoteFor` guarda la firma (sucursal|dirección|código postal)
  // de los datos cotizados; si el cliente cambia cualquiera de ellos, la
  // cotización queda vieja y se vuelve a cotizar automáticamente.
  const [deliveryQuote, setDeliveryQuote] = useState<DeliveryQuote | null>(null);
  const [quoteFor, setQuoteFor] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<{
    signature: string;
    message: string;
  } | null>(null);
  const quoteAttemptedRef = useRef<string | null>(null);
  const resetQuote = () => {
    setDeliveryQuote(null);
    setQuoteFor(null);
    setQuoteError(null);
    quoteAttemptedRef.current = null;
  };
  const deliveryPostalClean = deliveryPostal.trim().toUpperCase();
  const quoteSignature =
    branch + "|" + deliveryAddress.trim() + "|" + deliveryPostalClean;
  const addressReady =
    deliveryAddress.trim().length >= 8 &&
    /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/.test(deliveryPostalClean);
  const activeQuote =
    deliveryQuote && quoteFor === quoteSignature ? deliveryQuote : null;
  // Costo de envío vigente según el modo elegido (para el total del
  // botón flotante del carrito): el exprés solo cuenta si la
  // cotización lo ofrece y la entrega es «Lo antes posible».
  const selectedDeliveryFee =
    fulfillment === "entrega" && activeQuote
      ? deliveryMode === "expres" &&
        activeQuote.express &&
        pickupTime === PICKUP_ASAP
        ? activeQuote.express.fee
        : activeQuote.fee
      : 0;
  // ¿El envío vigente es el exprés? Su tarifa se suma como traspaso
  // en el total del botón flotante, con la misma regla del checkout
  // y del servidor (la tarifa fuera de la base de impuestos).
  const selectedExpress =
    fulfillment === "entrega" &&
    activeQuote != null &&
    deliveryMode === "expres" &&
    activeQuote.express != null &&
    pickupTime === PICKUP_ASAP;
  const currentQuoteError =
    quoteError && quoteError.signature === quoteSignature
      ? quoteError.message
      : null;
  const quoteSignatureRef = useRef(quoteSignature);
  useEffect(() => {
    quoteSignatureRef.current = quoteSignature;
  }, [quoteSignature]);
  const [cartMessage, setCartMessage] = useState("");
  // Problemas de disponibilidad del carrito en la sucursal elegida,
  // detectados con el menú FRESCO justo antes de pagar: una opción
  // (o el platillo) que se agotó desde que se armó el carrito. El
  // cliente elige otra opción (o quita el artículo) y recién
  // entonces puede pagar; el servidor lo vuelve a exigir al crear
  // el pedido. El menú fresco del último chequeo queda en el ref
  // para recalcular tras cada corrección sin volver a pedirlo.
  const [cartProblems, setCartProblems] = useState<CartProblem[]>([]);
  const freshMenuRef = useRef<MenuEntry[] | null>(null);

  const computeCartProblems = (
    lines: LineInput[],
    freshMenu: MenuEntry[],
  ): CartProblem[] => {
    const problems: CartProblem[] = [];
    lines.forEach((line, lineIndex) => {
      const currentEntry = menu[line.product];
      const freshEntry = currentEntry
        ? freshMenu.find((entry) => entry.key === currentEntry.key)
        : undefined;
      if (!freshEntry) {
        problems.push({
          lineIndex,
          type: "dish",
          dishName: currentEntry?.name ?? "",
          alternatives: [],
        });
        return;
      }
      const selections = selectionsForLine(freshEntry, line);
      for (const selection of selections) {
        if (!isOptionUnavailable(freshEntry, selection.group, selection.option)) {
          continue;
        }
        const groupOptions =
          selection.group === VARIANT_OPTION_GROUP
            ? Object.keys(freshEntry.variants)
            : (optionGroupsFor(freshEntry)[selection.group] ??
              freshEntry.choices[selection.group] ??
              []);
        problems.push({
          lineIndex,
          type: "option",
          dishName: freshEntry.name,
          group: selection.group,
          option: selection.option,
          selectionIndex: selection.index,
          alternatives: groupOptions.filter(
            (option) =>
              option !== selection.option &&
              !isOptionUnavailable(freshEntry, selection.group, option) &&
              // En un grupo de VARIAS, una alternativa que el cliente
              // ya trae marcada en ese grupo no sirve de reemplazo
              // (quedaría repetida y el servidor la rechaza).
              !(
                line.picks &&
                (line.picks[selection.group] ?? []).includes(option)
              ),
          ),
        });
        break;
      }
    });
    return problems;
  };

  const fixCartProblem = (
    problem: CartProblem,
    alternative: string | null,
  ) => {
    let next: LineInput[];
    if (problem.type === "dish" || alternative === null) {
      next = cart.filter((_, index) => index !== problem.lineIndex);
    } else {
      next = cart.map((line, index) => {
        if (index !== problem.lineIndex) return line;
        if (problem.selectionIndex === -1) {
          return { ...line, variant: alternative };
        }
        // Línea EXTENDIDA: el reemplazo va dentro de las elecciones
        // de SU grupo y la lista aplanada se reconstruye desde ahí.
        if (line.picks && problem.group) {
          const picks = {
            ...line.picks,
            [problem.group]: (line.picks[problem.group] ?? []).map(
              (option) => (option === problem.option ? alternative : option),
            ),
          };
          const entry = menu[line.product];
          return {
            ...line,
            picks,
            options: entry?.choiceDefs
              ? flattenPicks(entry.choiceDefs, picks)
              : line.options,
          };
        }
        const options = [...line.options];
        if (problem.selectionIndex != null) {
          options[problem.selectionIndex] = alternative;
        }
        return { ...line, options };
      });
    }
    setCart(next);
    const freshMenu = freshMenuRef.current;
    const remaining = freshMenu ? computeCartProblems(next, freshMenu) : [];
    setCartProblems(remaining);
    if (remaining.length === 0) setCartMessage("");
  };

  // Al cambiar de sucursal, los problemas de disponibilidad de la
  // anterior ya no aplican: el próximo intento de pago re-chequea.
  useEffect(() => {
    setCartProblems([]);
  }, [branch]);
  // «Me encanta»: claves de los platillos que el cliente guardó en
  // este dispositivo (localStorage). Sin cuentas de cliente, los
  // favoritos viven en el teléfono y se quedan aunque cierre la app.
  const [favoriteKeys, setFavoriteKeys] = useState<string[]>(() =>
    initialFavorites(),
  );
  const toggleFavorite = (key: string) => {
    if (!key) return;
    setFavoriteKeys((current) => {
      const next = current.includes(key)
        ? current.filter((saved) => saved !== key)
        : [...current, key];
      persistFavorites(next);
      return next;
    });
  };
  // Ubicación del cliente y sus direcciones guardadas (este
  // dispositivo). Al fijarla, la app cambia sola a la sucursal más
  // cercana (applyLocation, más abajo junto a changeBranch).
  const [myLocation, setMyLocation] = useState<CustomerLocation | null>(
    () => initialLocation(),
  );
  const [savedAddresses, setSavedAddresses] = useState<CustomerLocation[]>(
    () => initialSavedAddresses(),
  );
  const [locationOpen, setLocationOpen] = useState(false);
  const [locationNotice, setLocationNotice] = useState("");
  // Número de serie del aviso de ubicación: cada vez que se fija una
  // ubicación sube, y el toast flotante de Inicio usa ese número como
  // llave para reiniciar su entrada y su temporizador de desvanecido
  // aunque el texto nuevo sea idéntico al anterior.
  const [locationNoticeSeq, setLocationNoticeSeq] = useState(0);
  // Buscador de la hoja de «Direcciones»: su propio texto y su propia
  // lista de sugerencias, separados de los del carrito.
  const [locQuery, setLocQuery] = useState("");
  const [locSuggestions, setLocSuggestions] = useState<AddressSuggestion[]>(
    [],
  );
  const [locError, setLocError] = useState("");
  const [locBusy, setLocBusy] = useState(false);
  const locQueryRef = useRef("");
  const locPickRef = useRef<AddressSuggestion | null>(null);
  const formatKm = (km: number): string =>
    new Intl.NumberFormat(localeFor(lang), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(km);
  // La sucursal más cercana a la ubicación fijada (para el renglón
  // de ubicación del encabezado).
  const myNearest = myLocation
    ? (branchesByDistance(myLocation.lat, myLocation.lng)[0] ?? null)
    : null;
  // Hoja de compartir un platillo: guarda el nombre ya traducido y el
  // texto completo de la recomendación (también en el idioma del
  // cliente), listo para el menú Compartir, WhatsApp o copiar.
  const [shareTarget, setShareTarget] = useState<{
    name: string;
    text: string;
  } | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const openShare = (dish: {
    name: string;
    description: string;
    priceText: string;
  }) => {
    setShareCopied(false);
    setShareTarget({
      name: dish.name,
      text: t(
        "Te recomiendo {name} de El Mariachi (Montréal) — {price}. {description}",
        {
          name: dish.name,
          price: dish.priceText,
          description: dish.description,
        },
      ),
    });
  };
  const [payMethod, setPayMethod] = useState<PayMethod>("recoger");
  // La entrega a domicilio se paga solo con tarjeta: al cambiar a
  // entrega, la forma de pago queda forzada a «Tarjeta en línea» (el
  // carrito ni siquiera ofrece pagar al recibir). Al volver a recogida
  // se conserva la elección que el cliente ya tenía.
  useEffect(() => {
    if (fulfillment === "entrega") setPayMethod("tarjeta");
  }, [fulfillment]);
  // Enlace de pago de Stripe ya creado en el servidor. Se muestra como un
  // botón-enlace que el cliente toca: dentro de la app, abrir la página de
  // pago por código (window.open) queda bloqueado tras el aviso de permiso
  // y Stripe nunca abre; un toque directo sobre un enlace sí funciona.
  const [checkoutLink, setCheckoutLink] = useState<{
    url: string;
    livemode: boolean;
  } | null>(null);
  // Cuando paga con su tarjeta guardada y el banco pide verificación
  // (3-D Secure), el enlace del banco se ofrece como botón, igual que
  // el de Stripe: el cliente lo toca, confirma y vuelve; el
  // seguimiento marca el pedido pagado solo.
  const [bankRedirect, setBankRedirect] = useState<{ url: string } | null>(
    null,
  );
  // Pago incrustado con tarjeta (Payment Element): el formulario
  // vive en el panel de pago y registra aquí su función de pago;
  // la fase (cargando/listo/procesando/confirmando) la refleja el
  // botón principal. Si Stripe.js no carga en este teléfono, la
  // sección avisa y el pago vuelve a ser el de siempre (la página
  // de Stripe) sin que el cliente pierda nada.
  const embeddedPayRef = useRef<EmbeddedPayFn | null>(null);
  const embeddedKeyRef = useRef<string | null>(null);
  const lastCardArgsRef = useRef<CardPaymentArgs | null>(null);
  // Carrera real del pago incrustado: al crear el intento, el
  // guardado silencioso del perfil refresca la billetera y la
  // elección automática de tarjeta podía voltear a la tarjeta
  // predeterminada A MITAD del pago — y como la sección incrustada
  // solo vive cuando no hay tarjeta elegida, el formulario se
  // desmontaba con el cargo en vuelo. Dos cerrojos: (1) mientras
  // la fase sea «processing»/«verifying» hay un pago en curso y la
  // elección automática no toca nada; (2) el guardado del perfil
  // de un intento incrustado se DIFIERE hasta que el pago se
  // resuelve (pagado, respaldo o cierre del carrito).
  const embeddedInFlightRef = useRef(false);
  const pendingProfileSaveRef = useRef<{
    name: string;
    phone: string;
    email?: string;
  } | null>(null);
  const [embeddedPhase, setEmbeddedPhase] =
    useState<EmbeddedPhase>("loading");
  const [embeddedUnavailable, setEmbeddedUnavailable] = useState(false);
  // Permiso del cliente con cuenta para guardar la tarjeta que use
  // en el pago incrustado (la crea su billetera para la próxima).
  const [saveCard, setSaveCard] = useState(false);
  // La fase manda sobre el cerrojo de la carrera: «processing» y
  // «verifying» = hay un cargo en vuelo dentro del formulario
  // incrustado; cualquier otra fase lo libera.
  useEffect(() => {
    embeddedInFlightRef.current =
      embeddedPhase === "processing" || embeddedPhase === "verifying";
  }, [embeddedPhase]);
  const [trackingKey, setTrackingKey] = useState<string | null>(() =>
    typeof localStorage !== "undefined"
      ? localStorage.getItem("mariachi.tracking")
      : null,
  );
  // Historial de este dispositivo: las claves de sus pedidos (de la
  // más nueva a la más vieja) y la foto del carrito de cada uno para
  // «Volver a pedir». Viven en el teléfono, como los favoritos.
  const [orderKeys, setOrderKeys] = useState<string[]>(() =>
    initialOrderKeys(),
  );
  const [reorders, setReorders] = useState<
    Record<string, ReorderSnapshot>
  >(() => initialReorders());
  // Pedido del historial desplegado en la pestaña «Pedidos» (la lista
  // es compacta: solo uno muestra su detalle a la vez).
  const [expandedOrderId, setExpandedOrderId] = useState<number | null>(
    null,
  );
  // Aviso de «Volver a pedir» (qué se agregó al carrito y qué ya no
  // está disponible), visible sobre la pestaña «Pedidos».
  const [reorderNotice, setReorderNotice] = useState("");
  const [requestKey, setRequestKey] = useState<CheckoutRequestKey | null>(
    () => initialCheckoutRequestKey(),
  );
  // La clave se guarda en el aparato en cuanto cambia: una recarga
  // o el regreso de Stripe la encuentran puesta.
  useEffect(() => {
    persistCheckoutRequestKey(requestKey);
  }, [requestKey]);

  useLockPageScroll(
    draft !== null || cartOpen || checkoutLink !== null || bankRedirect !== null || shareTarget !== null,
  );

  const tracking = useQuery({
    queryKey: ["order-status", trackingKey],
    queryFn: () => api.getOrderStatus({ key: trackingKey ?? "" }),
    enabled: trackingKey != null,
    refetchInterval: 4000,
  });
  const trackedOrder = tracking.data?.order ?? null;
  const trackedIsDelivery = trackedOrder?.fulfillment === "entrega";
  const trackedStages = TRACKING_STAGES_I18N[lang].map((stage) => stage.title);
  const trackedDelivered = trackedOrder
    ? isOrderDelivered(trackedOrder)
    : false;
  const trackedHeadline =
    trackedOrder && trackedIsDelivery
      ? deliveryHeadline(trackedOrder, L)
      : null;
  // La clave de idempotencia se limpia cuando su pedido se
  // completa, lo confirme quien lo confirme (la página de Stripe,
  // el banco o el webhook): el seguimiento ya sondea el pedido,
  // así que aquí se entera sin pedir nada más. Un pedido anulado
  // también la suelta, para que el cliente pueda pedir lo mismo
  // de cero.
  useEffect(() => {
    if (!trackedOrder || !requestKey || requestKey.key !== trackingKey) return;
    if (trackedOrder.paymentStatus !== "procesando" || trackedOrder.cancelledAt) {
      setRequestKey(null);
    }
  }, [trackedOrder, requestKey, trackingKey]);
  // El recuadro del inicio solo vive mientras el pedido sigue activo:
  // en recogida, hasta «Listo para recoger»; en entrega, hasta que el
  // repartidor lo entrega de verdad (sigue visible en «Listo» y en
  // «En camino», que es cuando el cliente más lo necesita).
  const showTrackedBanner =
    trackedOrder != null &&
    trackedOrder.cancelledAt == null &&
    (trackedIsDelivery ? !trackedDelivered : trackedOrder.stage < 2);
  // La barra por segmentos (pieza 2 de motion design) vive en
  // client/src/tracking-progress.tsx: 5 tramos en entrega
  // (Recibido → Preparación → Listo → En camino → Entregado) y
  // 4 en recogida, llenados solo según el estado real.

  const stripeStatus = useQuery({
    queryKey: ["stripe-status"],
    queryFn: () => api.getStripeStatus({}),
    staleTime: 60000,
  });
  // Precarga de Stripe.js en cuanto se conoce la clave publicable
  // (al abrir la app, mucho antes del carrito): cuando el cliente
  // elige «Tarjeta en línea», el formulario incrustado ya viene
  // caliente y solo espera su sesión, en vez de cargar todo frío.
  useEffect(() => {
    const key = stripeStatus.data?.publishableKey;
    if (key) preloadEmbeddedStripe(key);
  }, [stripeStatus.data?.publishableKey]);
  // El pago incrustado está disponible cuando Stripe está conectado
  // y el servidor ya tiene su clave publicable; si Stripe.js falló
  // al cargar en este teléfono, se apaga y manda el pago de siempre.
  const embeddedAvailable =
    !!stripeStatus.data?.connected &&
    !!stripeStatus.data?.publishableKey &&
    !embeddedUnavailable;

  // Perfil y billetera del cliente de este dispositivo: sus datos
  // guardados llenan solos el nombre y el teléfono del pedido, y sus
  // tarjetas guardadas se ofrecen en el carrito para pagar sin salir
  // de la app. La clave de perfil vive en el teléfono.
  const [profileKey, setProfileKeyState] = useState<string>(() =>
    initialProfileKey(),
  );
  // Al entrar con su cuenta, el cliente adopta la clave de perfil
  // DE LA CUENTA: su perfil, su billetera y sus tarjetas lo siguen
  // a este teléfono (y quedan guardados para la próxima visita).
  const adoptProfileKey = (key: string) => {
    persistProfileKey(key);
    setProfileKeyState(key);
  };
  // Sesión de la cuenta (token de 90 días): vive en la App para que
  // el Perfil, el pago y la oferta tras comprar compartan la misma
  // entrada. Entrar a mitad de un pedido NO toca el carrito ni los
  // datos escritos: solo cambia este token y la clave de perfil.
  const [accountToken, setAccountToken] = useState<string | null>(() =>
    loadAccountToken(),
  );
  // «Invita a un amigo»: el código de invitación pendiente en este
  // dispositivo (llegó por enlace y liga cuando la cuenta nazca) y
  // el aviso para una cuenta que ya existía cuando abrió el enlace
  // (la invitación es solo para clientes nuevos).
  const [pendingInviteCode, setPendingInviteCode] = useState<string>(() =>
    loadPendingInviteCode(),
  );
  const [invitaExistingNotice, setInvitaExistingNotice] = useState(false);
  // Claves de los pedidos enviados DURANTE esta sesión con la cuenta
  // abierta: son pedidos DE LA CUENTA aunque su consulta aún no los
  // haya devuelto cuando el cliente cierra sesión — al salir, salen
  // del dispositivo igual que los que la consulta sí alcanzó a traer.
  const sessionAccountKeysRef = useRef<Set<string>>(new Set());
  const changeAccountToken = (next: string | null) => {
    if (next != null) {
      // Sesión nueva: las claves «de la sesión» empiezan de cero.
      sessionAccountKeysRef.current = new Set();
    } else if (accountToken != null) {
      // Cerrar sesión (o un token que el servidor ya no reconoce):
      // la cuenta se va DE ESTE DISPOSITIVO. Sus claves salen del
      // historial guardado, el seguimiento se suelta si el pedido
      // seguido era suyo y su caché se borra entero: lo que queda
      // es un invitado con solo los pedidos que este teléfono hizo
      // sin cuenta, como debe ser.
      const lastAccount = queryClient.getQueryData<{
        orders: MyOrderData[];
        keys: string[];
      }>(["account-orders", accountToken]);
      const accountKeySet = new Set<string>([
        ...(lastAccount?.keys ?? []),
        ...sessionAccountKeysRef.current,
      ]);
      if (accountKeySet.size > 0) {
        setOrderKeys((current) => {
          if (!current.some((key) => accountKeySet.has(key))) return current;
          const kept = current.filter((key) => !accountKeySet.has(key));
          persistOrderKeys(kept);
          return kept;
        });
        if (trackingKey != null && accountKeySet.has(trackingKey)) {
          setTrackingKey(null);
          try {
            window.localStorage.removeItem("mariachi.tracking");
            window.sessionStorage.removeItem(SESSION_ORDER_KEY);
          } catch {
            // Sin almacenamiento: el estado en memoria ya se soltó.
          }
        }
      }
      sessionAccountKeysRef.current = new Set();
      queryClient.removeQueries({ queryKey: ["account-orders"] });
      queryClient.removeQueries({ queryKey: ["my-credit"] });
      queryClient.removeQueries({ queryKey: ["my-account"] });
      queryClient.removeQueries({ queryKey: ["wallet"] });
      queryClient.removeQueries({ queryKey: ["my-preferences"] });
      // Las preferencias NO se borran: viven en la fila del perfil
      // de este dispositivo (la misma que guarda su billetera, que
      // también se queda tras cerrar sesión) y la consulta se
      // refresca sola con la identidad de invitado.
    }
    saveAccountToken(next);
    setAccountToken(next);
  };
  // Preferencias del servidor: la misma fila manda para la cuenta
  // (con token) y para el invitado (su perfil de dispositivo). Al
  // cargar, el espejo local se iguala con el servidor; al entrar
  // con su cuenta, sus preferencias lo siguen a este teléfono.
  const prefsQuery = useQuery({
    queryKey: ["my-preferences", accountToken, profileKey],
    queryFn: () =>
      api.getMyPreferences({
        token: accountToken ?? undefined,
        profileKey,
      }),
  });
  const serverPrefs = prefsQuery.data?.preferences ?? null;
  useEffect(() => {
    if (!serverPrefs) return;
    const parsed = parseDevicePrefs(serverPrefs);
    setDevicePrefsState((current) => {
      const same =
        current.notifyOrdersSms === parsed.notifyOrdersSms &&
        current.marketingConsent === parsed.marketingConsent &&
        current.prefBranch === parsed.prefBranch &&
        current.prefFulfillment === parsed.prefFulfillment &&
        current.prefTipPercent === parsed.prefTipPercent;
      if (same) return current;
      persistDevicePrefs(parsed);
      return parsed;
    });
    // Aplicar a un carrito NUEVO lo que el cliente no haya tocado
    // a mano en esta sesión: su modo y su propina entran solos; su
    // sucursal favorita solo si el carrito va vacío (una
    // preferencia jamás vacía un carrito a mitad de un pedido).
    if (
      parsed.prefFulfillment &&
      !prefsTouchedRef.current.fulfillment
    ) {
      setFulfillment(parsed.prefFulfillment);
    }
    if (parsed.prefTipPercent != null && !prefsTouchedRef.current.tip) {
      setTipPercent(parsed.prefTipPercent);
    }
    if (
      parsed.prefBranch &&
      !prefsTouchedRef.current.branch &&
      cart.length === 0 &&
      (BRANCHES as readonly string[]).includes(parsed.prefBranch) &&
      parsed.prefBranch !== branch
    ) {
      setBranch(parsed.prefBranch as Branch);
      resetQuote();
    }
    // Solo al llegar datos nuevos del servidor (entrar, cargar la
    // app): los cambios del cliente van por saveDevicePrefs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverPrefs]);
  // Guardar preferencias desde el Perfil → Configuración: el
  // espejo local se mueve al momento y el servidor queda igual en
  // cuanto responde; si la red falla, el espejo manda en este
  // dispositivo y se reintenta en la próxima carga.
  const saveDevicePrefs = (partial: Partial<DevicePrefs>) => {
    const next = { ...devicePrefs, ...partial };
    setDevicePrefsState(next);
    persistDevicePrefs(next);
    void api
      .updateMyPreferences({
        token: accountToken ?? undefined,
        profileKey,
        notifyOrdersSms: partial.notifyOrdersSms,
        marketingConsent: partial.marketingConsent,
        prefBranch: partial.prefBranch,
        prefFulfillment: partial.prefFulfillment,
        prefTipPercent: partial.prefTipPercent,
      })
      .then((data) => {
        queryClient.setQueryData(
          ["my-preferences", accountToken, profileKey],
          data,
        );
        if (partial.marketingConsent !== undefined) {
          void queryClient.invalidateQueries({ queryKey: ["my-account"] });
        }
      })
      .catch(() => {
        // El espejo local ya guardó el cambio en este dispositivo.
      });
  };
  // Crédito Mariachi al pagar: la elección del cliente (nada, todo
  // o un monto) vive aquí porque el envío del pedido también vive
  // aquí; el panel del carrito la muestra y calcula el resumen con
  // la misma cuenta de la sesión (la consulta «my-account» es la
  // misma del Perfil y del carrito: caché compartida).
  const [creditChoice, setCreditChoice] = useState<
    "none" | "all" | "custom"
  >("none");
  const [creditCustom, setCreditCustom] = useState("");
  const appAccountQuery = useQuery({
    queryKey: ["my-account", accountToken],
    queryFn: () => api.getMyAccount({ token: accountToken ?? "" }),
    enabled: accountToken != null,
  });
  const appAccount = appAccountQuery.data?.account ?? null;
  // Adopción también al RESTAURAR la sesión: si este teléfono trae
  // una clave de perfil distinta de la de la cuenta (entró en otro
  // teléfono, la clave se recreó, la sesión sobrevivió a un cambio
  // de clave), se adopta la de la cuenta apenas la sesión responde.
  // Sin esto, el teléfono seguía pidiendo con su clave vieja y los
  // pedidos nuevos no nacían ligados a la cuenta: no aparecían en
  // su historial. (El servidor además liga por el token de sesión,
  // así que esto es convergencia, no la única defensa.)
  useEffect(() => {
    if (appAccount && appAccount.profileKey !== profileKey) {
      adoptProfileKey(appAccount.profileKey);
    }
    // adoptProfileKey es estable (solo escribe estado y storage).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appAccount?.profileKey, profileKey]);
  // El Crédito Mariachi a nivel App: la MISMA consulta que pintan
  // el bloque del Perfil y la pantalla del crédito (clave
  // compartida), aquí para la pastilla del encabezado. Vive en la
  // raíz para que el saldo enseñe siempre el último valor conocido
  // y nunca un $0.00 falso mientras una recarga está en curso.
  const headerCreditQuery = useQuery({
    queryKey: ["my-credit", accountToken],
    queryFn: () => api.getMyCredit({ token: accountToken ?? "" }),
    enabled: accountToken != null,
  });
  const headerCredit = headerCreditQuery.data?.credit ?? null;
  // Total ganado histórico del libro (solo movimientos «earn»): es
  // la señal de la celebración — sube únicamente cuando el 3% cae,
  // aunque al mismo tiempo se asiente el gasto del pedido — y la
  // que distingue a quien NUNCA ha ganado (pastilla de invitación
  // «Gana 3%») de quien ya ganó y se lo gastó todo (su $0.00 es
  // veraz y se muestra tal cual).
  const headerCreditEarnedTotal = headerCredit
    ? headerCredit.movements
        .filter((movement) => movement.type === "earn")
        .reduce((sum, movement) => sum + movement.amount, 0)
    : null;
  // Celebración de la pastilla: cuando el total ganado SUBE con la
  // app abierta, la pastilla pulsa y una insignia «+$X.XX» flota
  // una sola vez por aumento. La primera carga solo siembra el
  // valor conocido (nunca celebra lo que ya estaba), una bajada
  // jamás celebra y el mismo aumento no se repite: el valor visto
  // vive en una referencia, no en almacenamiento.
  const [creditCelebration, setCreditCelebration] = useState<{
    amount: number;
    seq: number;
  } | null>(null);
  const prevEarnedRef = useRef<{ token: string; total: number } | null>(null);
  const celebrationTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (accountToken == null) {
      prevEarnedRef.current = null;
      setCreditCelebration(null);
      return;
    }
    if (headerCreditEarnedTotal == null) return;
    const prev = prevEarnedRef.current;
    prevEarnedRef.current = {
      token: accountToken,
      total: headerCreditEarnedTotal,
    };
    // Primera vista de esta cuenta (o cambio de cuenta): solo se
    // siembra el valor; celebrar exige ver el aumento en vivo.
    if (prev == null || prev.token !== accountToken) return;
    if (headerCreditEarnedTotal <= prev.total) return;
    setCreditCelebration({
      amount: headerCreditEarnedTotal - prev.total,
      seq: Date.now(),
    });
    if (celebrationTimerRef.current != null) {
      window.clearTimeout(celebrationTimerRef.current);
    }
    celebrationTimerRef.current = window.setTimeout(
      () => setCreditCelebration(null),
      2600,
    );
  }, [headerCreditEarnedTotal, accountToken]);
  useEffect(
    () => () => {
      if (celebrationTimerRef.current != null) {
        window.clearTimeout(celebrationTimerRef.current);
      }
    },
    [],
  );
  // Refrescar el crédito = invalidar su consulta y la de la cuenta
  // (que lleva el disponible que usa el carrito al pagar).
  const refreshCredit = () => {
    void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
    void queryClient.invalidateQueries({ queryKey: ["my-account"] });
  };
  // Al volver a Inicio, el saldo se pide de nuevo: si un pedido se
  // completó mientras el cliente estaba en otra vista, la pastilla
  // ya trae el crédito recién ganado.
  useEffect(() => {
    if (view === "menu" && accountToken != null) refreshCredit();
    // Solo al entrar a Inicio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  // Al enviarse un pedido nuevo (la lista de claves crece), el
  // disponible puede bajar por la reserva: se pide de nuevo.
  useEffect(() => {
    if (accountToken != null) refreshCredit();
    // Solo cuando cambia la lista de pedidos del dispositivo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderKeys]);
  // Cuando el pedido seguido se completa (recogido o entregado),
  // el 3% cae en ese momento: la pastilla lo refleja sin que el
  // cliente tenga que recargar nada.
  const trackedCompleted = trackedOrder
    ? isOrderDelivered(trackedOrder) || isOrderPickedUp(trackedOrder)
    : false;
  const prevTrackedCompleted = useRef(false);
  useEffect(() => {
    if (trackedCompleted && !prevTrackedCompleted.current) refreshCredit();
    prevTrackedCompleted.current = trackedCompleted;
    // Solo en la transición a completado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackedCompleted]);
  const creditRequestedApp =
    !appAccount || appAccount.creditAvailable <= 0
      ? 0
      : creditChoice === "all"
        ? appAccount.creditAvailable
        : creditChoice === "custom"
          ? Math.max(
              0,
              Math.round(
                (Number.parseFloat(creditCustom.replace(",", ".")) || 0) *
                  100,
              ),
            )
          : 0;
  // Al vaciarse el carrito (pedido enviado o limpieza manual), la
  // elección de crédito vuelve a «nada» para el próximo pedido.
  useEffect(() => {
    if (cart.length === 0) {
      setCreditChoice("none");
      setCreditCustom("");
    }
  }, [cart.length]);
  // Correo opcional del invitado al pagar: guarda el enlace de su
  // pedido y sirve para crear su cuenta después de comprar.
  const [guestEmail, setGuestEmail] = useState<string>(() => {
    try {
      return window.localStorage.getItem("mariachi.guestEmail") ?? "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("mariachi.guestEmail", guestEmail);
    } catch {
      // Sin almacenamiento no pasa nada: el correo es opcional.
    }
  }, [guestEmail]);
  // Errores junto a cada campo del pago (además del aviso general).
  const [cartFieldErrors, setCartFieldErrors] = useState<{
    name?: string;
    phone?: string;
    address?: string;
  }>({});
  const clearCartFieldError = (field: "name" | "phone" | "address") => {
    setCartFieldErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
  };
  const wallet = useQuery({
    queryKey: ["wallet", profileKey],
    queryFn: () => api.getWallet({ profileKey }),
    staleTime: 30000,
  });
  const walletCards = wallet.data?.cards ?? [];
  // Tarjeta guardada elegida para pagar este pedido; null = «Otra
  // tarjeta» (la página de Stripe). Al cargar la billetera se elige
  // sola la predeterminada.
  const [selectedCardId, setSelectedCardId] = useState<string | null>(
    null,
  );
  useEffect(() => {
    if (!wallet.data) return;
    // Con un pago incrustado en vuelo, la elección automática se
    // queda quieta: voltearla desmontaría el formulario a mitad
    // del cargo (la sección solo vive sin tarjeta elegida). Al
    // resolverse el pago, la app ya navega al seguimiento.
    if (embeddedInFlightRef.current) return;
    setSelectedCardId((current) => {
      if (current && wallet.data.cards.some((card) => card.id === current)) {
        return current;
      }
      return (
        wallet.data.cards.find((card) => card.isDefault)?.id ??
        wallet.data.cards[0]?.id ??
        null
      );
    });
  }, [wallet.data]);
  // Los datos del perfil llenan el formulario del pedido la primera
  // vez que cargan (sin pisar lo que el cliente ya escribió).
  const profilePrefilledRef = useRef(false);
  useEffect(() => {
    if (!wallet.data || profilePrefilledRef.current) return;
    profilePrefilledRef.current = true;
    if (wallet.data.name) setName((current) => current || wallet.data.name);
    if (wallet.data.phone) {
      setPhone((current) => current || wallet.data.phone);
    }
  }, [wallet.data]);
  // Checkout de una pantalla: al abrir el carrito, el cliente con
  // sesión ve su dirección guardada más reciente YA escrita en el
  // bloque de entrega (y puede cambiarla ahí mismo), para no
  // escribirla en cada pedido. Solo llena los huecos: nunca pisa lo
  // que el cliente ya escribió, ni la dirección que trajo un
  // «Volver a pedir» o un borrador restaurado.
  const cartAddressPrefilledRef = useRef(false);
  useEffect(() => {
    if (!cartOpen) {
      cartAddressPrefilledRef.current = false;
      return;
    }
    if (cartAddressPrefilledRef.current) return;
    cartAddressPrefilledRef.current = true;
    if (!accountToken) return;
    // Manda su dirección predeterminada (Perfil → Direcciones);
    // sin ninguna marcada, la más reciente, como antes.
    const saved =
      savedAddresses.find((address) => address.isDefault) ??
      savedAddresses[0];
    if (!saved?.streetAddress) return;
    setDeliveryAddress((current) => {
      if (current.trim()) return current;
      pickedAddressRef.current = saved.streetAddress;
      return saved.streetAddress;
    });
    if (saved.postalCode) {
      setDeliveryPostal((current) =>
        current.trim() ? current : saved.postalCode,
      );
    }
  }, [cartOpen, accountToken, savedAddresses]);
  // Guarda los datos del perfil tras cada pedido (sin bloquear nada):
  // así el nombre y el teléfono con los que pide quedan registrados
  // para la próxima, como pidió el dueño.
  const saveProfileSilently = (contact: {
    name: string;
    phone: string;
    // Correo opcional del invitado: se guarda SOLO sin sesión (con
    // sesión, el correo de la fila ES el de la cuenta y no se toca).
    email?: string;
  }) => {
    if (!contact.name || !contact.phone) return;
    const email =
      accountToken == null && contact.email?.trim()
        ? contact.email.trim()
        : undefined;
    if (
      wallet.data &&
      wallet.data.name === contact.name &&
      wallet.data.phone === contact.phone &&
      (email == null || wallet.data.email === email)
    ) {
      return;
    }
    void api
      .saveCustomerProfile({
        profileKey,
        name: contact.name,
        phone: contact.phone,
        email,
      })
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      })
      .catch(() => {
        // El perfil se puede guardar a mano en la pestaña Perfil.
      });
  };

  // El guardado diferido del pago incrustado (ver la nota de la
  // carrera junto a embeddedInFlightRef): se suelta cuando el pago
  // ya se resolvió — pagado, respaldo o cierre del carrito — y el
  // refresco de la billetera ya no puede desmontar nada.
  const flushPendingProfileSave = () => {
    const pending = pendingProfileSaveRef.current;
    if (!pending) return;
    pendingProfileSaveRef.current = null;
    saveProfileSilently(pending);
  };

  // Contenido de Marketing tal como el dueño lo dejó en el Portal:
  // el logotipo del encabezado, el banner grande de portada (foto,
  // título y subtítulo), los favoritos destacados, el banner de
  // oferta y los cupones vigentes. Manda en la parte alta de Inicio.
  const siteContent = useQuery({
    queryKey: ["site-content", lang],
    queryFn: () => api.getSiteContent({ lang }),
    staleTime: 30000,
  });
  const content = siteContent.data?.content ?? null;
  // Precarga del Market en tiempo ocioso: la vitrina vive en su
  // propio trozo (fuera de la carga inicial), así que sin esto el
  // primer toque en la pestaña pagaría el trozo MÁS sus dos
  // lecturas en serie con la red. Un respiro después de que Inicio
  // ya pintó, se piden el trozo y los datos de la portada de la
  // sucursal elegida — las mismas claves de React Query que usa la
  // vista — y entrar al Market sale de la caché. Solo cuando la
  // pestaña existe (flag encendido o sesión del personal).
  const marketAvailable =
    content?.marketEnabled === true || staffRoles.size > 0;
  // Gesto casi invisible Inicio ↔ Market: el controlador de la hoja
  // vive aquí porque es quien puede montar la superficie entrante
  // pegada a la activa durante el gesto y cambiar `view` al
  // asentarse. El gesto y la pista usan el MISMO candado que la
  // pestaña (marketAvailable: flag encendido o vista previa del
  // personal), así que sin Market no existen.
  const swipe = useSurfaceSwipe({
    view,
    enabled: marketAvailable,
    onNavigate: (target) => setView(target),
  });
  // La separación de la barra de categorías de Inicio ya pegada
  // (categorias-fijas.ts): su centinela queda a 44 px cuando ella se
  // pega, que es su top-16 (64, lo que mide el buscador) menos su
  // mt-5. La barra en sí ya era sticky y no cambia.
  const menuCategoriesBar = useStickyCategoryBar(44);
  // La pista de regreso va memorizada por lo mismo que los callbacks
  // del carrito: es una prop de la vitrina memorizada y un elemento
  // nuevo por render la repintaría entera sin que nada hubiera
  // cambiado. Que sea interactiva o no lo decide el panel: el
  // estacionado va inerte y fuera de los lectores, pista incluida.
  const marketSurfaceHint = useMemo(
    () =>
      marketAvailable ? (
        <SurfaceHint
          direction="to-menu"
          label={t("Volver al restaurante")}
          onNavigate={() => swipe.navigateAnimated("to-menu")}
        />
      ) : null,
    // `t` cambia solo con la lengua (el idioma va memorizado arriba).
    [marketAvailable, t, swipe.navigateAnimated],
  );
  useEffect(() => {
    if (!marketAvailable) return;
    const timer = window.setTimeout(() => {
      void import("./market-view");
      const tokenArg = marketStaffToken
        ? { staffToken: marketStaffToken }
        : {};
      void queryClient.prefetchQuery({
        queryKey: ["market-home", branch, marketStaffToken ?? ""],
        queryFn: () => api.marketHome({ branch, ...tokenArg }),
        staleTime: 30000,
      });
      void queryClient.prefetchQuery({
        queryKey: [
          "market-storefront",
          branch,
          marketStaffToken ?? "",
          "home",
          0,
          "",
          1,
        ],
        queryFn: () =>
          api.marketStorefront({
            branch,
            page: 1,
            pageSize: 24,
            includeCategories: false,
            ...tokenArg,
          }),
        staleTime: 30000,
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [marketAvailable, branch, marketStaffToken, queryClient]);
  // Portadas del carrusel de Inicio: la lista guardada en el
  // dispositivo sale en la primera pintura y la fresca la reemplaza
  // al llegar, así la portada no tarda ni parpadea.
  const heroSlidesQuery = useQuery({
    queryKey: ["hero-slides", lang],
    queryFn: () => api.listHeroSlides({ lang }),
    placeholderData: () => {
      const cached = readCachedHeroSlides(lang);
      return cached ? { slides: cached } : undefined;
    },
    staleTime: 30000,
  });
  const heroSlides = heroSlidesQuery.data?.slides ?? null;
  useEffect(() => {
    if (heroSlidesQuery.data) {
      saveCachedHeroSlides(lang, heroSlidesQuery.data.slides);
    }
  }, [heroSlidesQuery.data, lang]);
  // Historias de promos: la fila de círculos bajo las portadas.
  // También salen al instante desde la caché del dispositivo.
  const promoStoriesQuery = useQuery({
    queryKey: ["promo-stories"],
    queryFn: () => api.listPromoStories({}),
    placeholderData: () => {
      const cached = readCachedPromoStories();
      return cached ? { stories: cached } : undefined;
    },
  });
  const promoStories = promoStoriesQuery.data?.stories ?? null;
  useEffect(() => {
    if (promoStoriesQuery.data) {
      saveCachedPromoStories(promoStoriesQuery.data.stories);
    }
  }, [promoStoriesQuery.data]);
  // Cupón de Marketing aplicado en este carrito: lo valida el
  // servidor (desde el carrito o tocando una promoción en Inicio) y
  // al enviar el pedido viaja solo su código.
  const [appliedPromo, setAppliedPromo] =
    useState<PublicPromotionData | null>(null);

  // Estado y horario de las sucursales, tal como los dejó el dueño en
  // el portal: manda en lo que el cliente puede pedir (sucursal
  // desactivada o en pausa no recibe pedidos; fuera de horario solo se
  // puede programar la recogida). Se revisa cada minuto y el servidor
  // vuelve a validar todo al crear el pedido.
  const branchSettingsQuery = useQuery({
    queryKey: ["branch-settings"],
    queryFn: () => api.getBranchSettings({}),
    refetchInterval: 60000,
    gcTime: STAFF_GC_TIME,
  });
  const currentBranchSettings = useMemo(
    () =>
      branchSettingsQuery.data?.branches.find(
        (settings) => settings.branch === branch,
      ) ?? null,
    [branchSettingsQuery.data, branch],
  );
  const branchStatus = useMemo(
    () =>
      currentBranchSettings
        ? branchStatusAt(currentBranchSettings)
        : null,
    [currentBranchSettings],
  );
  // Horas de recogida de hoy según el horario de la sucursal elegida.
  const branchSlots = useMemo(
    () =>
      branchStatus ? pickupSlotsForHours(branchStatus.today) : [],
    [branchStatus],
  );
  // Aviso corto del estado de la sucursal para el cliente (menú,
  // carrito y cocina). «Abierta» no necesita aviso.
  const branchNotice = useMemo(() => {
    if (!branchStatus) return null;
    if (branchStatus.state === "pausada") {
      return t("Esta sucursal está cerrada por el momento.");
    }
    if (branchStatus.state === "desactivada") {
      return t("Esta sucursal no está recibiendo pedidos por ahora.");
    }
    if (branchStatus.state === "fuera-de-horario") {
      return branchStatus.today.closed
        ? t("Hoy esta sucursal está cerrada.")
        : t("Esta sucursal está fuera de su horario ahora (hoy abre {open}–{close}).", {
            open: branchStatus.today.open,
            close: branchStatus.today.close,
          });
    }
    return null;
  }, [branchStatus, t]);

  // Tiempo real de cocina (acción getKitchenEstimates): el dueño
  // lo quiere en DOS lugares (decisión del 2026-12-03): la notita
  // pequeña de Inicio junto a la etiqueta de la sucursal («Listo
  // en ~N min» en recogida, «Preparación ~N min» en entrega, o el
  // estado sin número si la cocina está en pausa o cerrada) y, con
  // el pedido ya hecho, la tarjeta de su seguimiento. En la hoja
  // de sucursales y en el checkout NO se muestra. Por eso la
  // consulta se enciende en Inicio y cuando hay un pedido en
  // seguimiento que la necesita: «lo antes posible», sin promesa
  // de la cocina todavía y con la comida aún en preparación.
  const trackedNeedsEstimate =
    trackedOrder != null &&
    trackedOrder.cancelledAt == null &&
    trackedOrder.pickupTime === PICKUP_ASAP &&
    !trackedOrder.promisedAt &&
    trackedOrder.stage < 2 &&
    !(trackedIsDelivery && trackedOrder.deliveryMode === "expres");
  const kitchenEstimatesQuery = useQuery({
    queryKey: ["kitchen-estimates"],
    queryFn: () => api.getKitchenEstimates({}),
    enabled: trackedNeedsEstimate || view === "menu",
    refetchInterval: 60000,
    gcTime: STAFF_GC_TIME,
  });
  const kitchenEstimates = useMemo(
    () => kitchenEstimatesQuery.data?.estimates ?? null,
    [kitchenEstimatesQuery.data],
  );
  // La estimación de la sucursal elegida, para la notita de
  // Inicio: el número en rojo de marca junto a la etiqueta, o el
  // estado («Cerrada por el momento») sin número cuando la cocina
  // no está abierta — jamás un tiempo inventado.
  const homeKitchenEstimate = useMemo(
    () =>
      kitchenEstimates?.find((estimate) => estimate.branch === branch) ??
      null,
    [kitchenEstimates, branch],
  );
  // La notita de Inicio en dos formas: sin minutos (pausa,
  // cierre o fuera de horario) sigue siendo el texto plano de
  // siempre, «Cerrada por el momento»; con la cocina abierta es
  // la pastilla «Limpio» aprobada por el dueño (2026-12-13):
  // punto de color y etiqueta del estado VIVO de la cocina —
  // derivado solo de busy/activeOrders que ya trae la
  // estimación, sin tocar el cálculo del servidor — y la frase
  // de tiempo de siempre partida en prefijo y minutos, con los
  // minutos en rojo de marca.
  const homeEstimate = useMemo(() => {
    if (!homeKitchenEstimate) return null;
    if (homeKitchenEstimate.minutes == null) {
      return { kind: "cerrada" as const, text: t("Cerrada por el momento") };
    }
    const { busy, activeOrders, minutes } = homeKitchenEstimate;
    const estado =
      busy || activeOrders >= 5
        ? { key: "llena", label: t("Cocina llena"), dot: "#a31621" }
        : activeOrders >= 3
          ? {
              key: "movimiento",
              label: t("Cocina en movimiento"),
              dot: "#e8a13a",
            }
          : { key: "tranquila", label: t("Cocina tranquila"), dot: "#2e9e4f" };
    return {
      kind: "chip" as const,
      estado,
      prefix: fulfillment === "entrega" ? t("Preparación") : t("Listo en"),
      minutesText: t("~{min} min", { min: minutes }),
    };
  }, [homeKitchenEstimate, fulfillment, t]);
  const trackedKitchenEstimate = useMemo(
    () =>
      trackedOrder
        ? (kitchenEstimates?.find(
            (estimate) => estimate.branch === trackedOrder.branch,
          ) ?? null)
        : null,
    [kitchenEstimates, trackedOrder],
  );
  // El texto de la tarjeta del tiempo en el seguimiento: la
  // promesa de la cocina cuando ya la fijó («Listo hacia las …»,
  // la misma frase del detalle); mientras tanto, la estimación
  // viva de la sucursal del pedido («Listo en ~N min» en recogida,
  // «Comida lista en ~N min» en Delivery básico). Solo pedidos
  // «lo antes posible» que no sean Exprés; con hora programada
  // manda la hora elegida. Sin promesa y sin estimación (cocina
  // en pausa o cerrada) no hay tarjeta: jamás un número inventado.
  const trackedTimeText = (() => {
    if (!trackedOrder) return null;
    if (trackedOrder.pickupTime !== PICKUP_ASAP) return null;
    if (trackedIsDelivery && trackedOrder.deliveryMode === "expres")
      return null;
    if (trackedOrder.promisedAt) {
      const visible = trackedIsDelivery
        ? !trackedOrder.deliveredAt
        : trackedOrder.stage < 2;
      if (!visible) return null;
      return (
        t(trackedIsDelivery ? "Comida lista hacia las" : "Listo hacia las") +
        " " +
        clockTime(trackedOrder.promisedAt, lang)
      );
    }
    if (trackedOrder.stage >= 2) return null;
    const minutes = trackedKitchenEstimate?.minutes;
    if (minutes == null) return null;
    return trackedIsDelivery
      ? t("Comida lista en ~{min} min", { min: minutes })
      : t("Listo en ~{min} min", { min: minutes });
  })();

  // Menú vigente: lo sirve el servidor desde la base de datos, tal como
  // el dueño lo dejó en el portal del restaurante. La vista del cliente
  // y la cotización del carrito usan este menú; el servidor recalcula
  // cada pedido con el mismo. Los platillos ocultos no se ofrecen, y
  // tampoco los marcados no disponibles solo en la sucursal elegida:
  // cada sucursal vende su propio menú.
  const menuQuery = useQuery({
    queryKey: ["menu"],
    queryFn: () => api.getMenu({}),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  const menuItems = useMemo(
    () => menuQuery.data?.items ?? [],
    [menuQuery.data],
  );
  // Secciones del menú según el Portal (orden y visibilidad): las
  // manda getMenu desde la tabla de secciones del dueño.
  const menuSections = menuQuery.data?.categories;
  // Menús programados encendidos (Etapa 5) con sus sucursales y
  // su horario: getMenu solo manda los activos, así que aquí se
  // les pone el interruptor en la forma que resuelve catalog.ts.
  const scheduledMenuDefs = useMemo<ScheduledMenuDef[]>(
    () =>
      (menuQuery.data?.scheduledMenus ?? []).map((menu) => ({
        ...menu,
        active: true,
      })),
    [menuQuery.data],
  );
  const availableItems = useMemo(
    () =>
      menuItems.filter((item) => {
        if (!item.available) return false;
        if (item.unavailableBranches.includes(branch)) return false;
        // Auto-inhabilitación (Etapa 6): si una selección
        // obligatoria del platillo se quedó sin opciones en esta
        // sucursal (se acabó el ingrediente), el platillo no se
        // puede pedir aquí y sale de la oferta, igual que lo
        // filtra el servidor al cotizar.
        if ((item.autoDisabledBranches ?? []).includes(branch)) return false;
        // Menú programado (Etapa 5): el platillo marcado «solo en
        // este menú» solo se ofrece mientras alguno de sus menús
        // esté en ventana en esta sucursal; fuera de ventana
        // desaparece de la oferta, igual que lo filtra el
        // servidor al cotizar.
        if (
          !itemOrderableViaMenus(item, scheduledMenuDefs, branch, new Date())
        ) {
          return false;
        }
        // Sección oculta en el Portal: el platillo no se muestra ni
        // se vende solo si TODAS sus secciones están ocultas (un
        // platillo puede repetirse en varias, migración 0055). Una
        // categoría que NO esté en la tabla de secciones sí se
        // muestra (va al final): ninguna comida desaparece por
        // accidente.
        const names = item.categories ?? [item.category];
        const anyVisible = names.some((name) => {
          const section = menuSections?.find(
            (candidate) => candidate.name === name,
          );
          return !section || section.visible;
        });
        return anyVisible;
      }),
    [menuItems, branch, menuSections, scheduledMenuDefs],
  );
  // Aviso cuando cambiar de sucursal vacía el carrito (ver changeBranch).
  const [menuNotice, setMenuNotice] = useState("");
  // Cambiar de sucursal cambia el menú (cada una puede tener platillos
  // distintos disponibles) y las líneas del carrito apuntan a posiciones
  // de ese menú: si el menú de la sucursal nueva no es el mismo, el
  // carrito se vacía para no cobrar un platillo por otro, y se avisa.
  const changeBranch = (next: Branch) => {
    // Elegir sucursal a mano manda sobre su sucursal favorita: las
    // preferencias ya no se vuelven a aplicar en esta sesión.
    prefsTouchedRef.current.branch = true;
    if (next !== branch && cart.length > 0) {
      // La firma incluye también las opciones apagadas en cada
      // sucursal: si en la nueva sucursal falta una carne que el
      // carrito ya trae, el carrito se vacía igual que si faltara el
      // platillo, para no cobrar una selección que ahí no se puede
      // pedir.
      const keysAt = (target: Branch) =>
        menuItems
          .filter(
            (item) =>
              item.available &&
              !item.unavailableBranches.includes(target) &&
              !(item.autoDisabledBranches ?? []).includes(target) &&
              // La ventana de los menús programados también es por
              // sucursal (Etapa 5): si en la nueva sucursal un
              // platillo «solo en este menú» no está en ventana, el
              // carrito se vacía igual que si no se vendiera ahí.
              itemOrderableViaMenus(
                item,
                scheduledMenuDefs,
                target,
                new Date(),
              ),
          )
          .map(
            (item) =>
              item.key +
              "[" +
              (item.unavailableOptions ?? [])
                .filter(
                  (unavailableOption) => unavailableOption.branch === target,
                )
                .map(
                  (unavailableOption) =>
                    unavailableOption.group + ":" + unavailableOption.option,
                )
                .sort()
                .join(",") +
              "]",
          )
          .join(",");
      if (keysAt(branch) !== keysAt(next)) {
        setCart([]);
        setMarketCart([]);
        setDraft(null);
        setCartOpen(false);
        setMenuNotice(
          t("Cambiaste de sucursal y el carrito se vació: esta sucursal tiene otros platillos u otras opciones disponibles."),
        );
      }
    }
    setBranch(next);
    resetQuote();
  };
  // Fija la ubicación del cliente: la guarda en el dispositivo, la
  // suma a las direcciones guardadas (si es una dirección), llena
  // sola la dirección de entrega cuando viene completa y — lo
  // importante — cambia la sucursal a la más cercana a ese punto,
  // avisando qué pasó. Si ya era la más cercana, también avisa.
  const applyLocation = (location: CustomerLocation) => {
    setMyLocation(location);
    persistLocation(location);
    if (location.source === "address") {
      setSavedAddresses((current) => {
        // Si la dirección ya estaba guardada, conserva su etiqueta
        // (Casa/Trabajo) y su marca de predeterminada: volver a
        // fijarla no le quita lo que el cliente organizó en su
        // Perfil.
        const existing = current.find(
          (saved) =>
            saved.streetAddress === location.streetAddress &&
            saved.postalCode === location.postalCode,
        );
        const merged: CustomerLocation = existing
          ? {
              ...location,
              kind: existing.kind,
              isDefault: existing.isDefault,
            }
          : location;
        const next = [
          merged,
          ...current.filter(
            (saved) =>
              saved.streetAddress !== location.streetAddress ||
              saved.postalCode !== location.postalCode,
          ),
        ].slice(0, MAX_SAVED_ADDRESSES);
        persistSavedAddresses(next);
        return next;
      });
      if (location.streetAddress && location.postalCode) {
        pickedAddressRef.current = location.streetAddress;
        setDeliveryAddress(location.streetAddress);
        setDeliveryPostal(location.postalCode);
      }
    }
    const nearest = branchesByDistance(location.lat, location.lng)[0];
    if (!nearest) return;
    // El aviso usa el nombre CORTO de la sucursal: es el texto del
    // toast flotante de Inicio (y de la línea de estado de la hoja).
    if (nearest.branch !== branch) {
      changeBranch(nearest.branch);
      setLocationNotice(
        t("Sucursal cambiada a tu más cercana: {branch} · a {km} km de ti", {
          branch: shortBranchName(nearest.branch),
          km: formatKm(nearest.km),
        }),
      );
    } else {
      setLocationNotice(
        t("Ya estás en tu sucursal más cercana: {branch} · a {km} km de ti", {
          branch: shortBranchName(nearest.branch),
          km: formatKm(nearest.km),
        }),
      );
    }
    setLocationNoticeSeq((seq) => seq + 1);
  };
  // Quita la ubicación vigente (las direcciones guardadas se quedan).
  const clearLocation = () => {
    setMyLocation(null);
    persistLocation(null);
    setLocationNotice("");
  };
  const removeSavedAddress = (target: CustomerLocation) => {
    setSavedAddresses((current) => {
      const next = current.filter(
        (saved) =>
          saved.streetAddress !== target.streetAddress ||
          saved.postalCode !== target.postalCode,
      );
      persistSavedAddresses(next);
      return next;
    });
  };
  // El Perfil → Direcciones organiza la lista (etiqueta Casa/
  // Trabajo y cuál es la predeterminada): la lista entera se
  // reemplaza y se guarda en el dispositivo, igual que siempre.
  const changeSavedAddresses = (next: CustomerLocation[]) => {
    setSavedAddresses(next);
    persistSavedAddresses(next);
  };
  // Buscador predictivo de la hoja de «Direcciones» (el mismo de
  // Google Places que usa el carrito, con su propio estado).
  const locSuggest = useMutation({
    mutationFn: (query: string) => api.suggestAddresses({ query }),
    onSuccess: (data, query) => {
      if (locQueryRef.current !== query) return;
      setLocSuggestions(data.suggestions);
    },
    onError: (_error, query) => {
      if (locQueryRef.current !== query) return;
      setLocSuggestions([]);
    },
  });
  const locSuggestMutate = locSuggest.mutate;
  useEffect(() => {
    if (!locationOpen) return;
    const typed = locQuery.trim();
    locQueryRef.current = typed;
    if (typed.length < 3) {
      setLocSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      locSuggestMutate(typed);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [locationOpen, locQuery, locSuggestMutate]);
  // Al tocar una sugerencia se pide el detalle del lugar: trae el
  // código postal y las coordenadas con las que se fija la ubicación.
  const locResolve = useMutation({
    mutationFn: (placeId: string) => api.resolveAddress({ placeId }),
    onSuccess: (data) => {
      const picked = locPickRef.current;
      locPickRef.current = null;
      setLocBusy(false);
      if (!picked) return;
      if (data.lat === null || data.lng === null) {
        setLocError(
          t("No pudimos ubicar esa dirección. Prueba de nuevo o usa tu ubicación actual."),
        );
        return;
      }
      applyLocation({
        source: "address",
        label: data.label || picked.label,
        streetAddress: data.streetAddress || picked.streetAddress,
        city: data.city || picked.city,
        postalCode: data.postalCode || picked.postalCode,
        lat: data.lat,
        lng: data.lng,
      });
      setLocQuery("");
      setLocSuggestions([]);
      setLocError("");
    },
    onError: () => {
      locPickRef.current = null;
      setLocBusy(false);
      setLocError(
        t("No pudimos ubicar esa dirección. Prueba de nuevo o usa tu ubicación actual."),
      );
    },
  });
  const pickLocSuggestion = (suggestion: AddressSuggestion) => {
    locPickRef.current = suggestion;
    setLocBusy(true);
    setLocError("");
    locResolve.mutate(suggestion.placeId);
  };
  // «Usar mi ubicación actual»: el teléfono comparte sus coordenadas
  // (con su permiso) y la app cambia a la sucursal más cercana.
  const useCurrentLocation = () => {
    setLocError("");
    if (!("geolocation" in navigator)) {
      setLocError(
        t("Este dispositivo no puede compartir tu ubicación. Busca tu dirección."),
      );
      return;
    }
    setLocBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocBusy(false);
        applyLocation({
          source: "gps",
          label: "",
          streetAddress: "",
          city: "",
          postalCode: "",
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
      },
      () => {
        setLocBusy(false);
        setLocError(
          t("No pudimos obtener tu ubicación. Revisa el permiso de ubicación de tu teléfono o busca tu dirección."),
        );
      },
      { timeout: 12000, maximumAge: 60000 },
    );
  };
  const menu = useMemo(
    () =>
      availableItems.map((item) =>
        toMenuEntry(item, branch, priceModeForFulfillment(fulfillment)),
      ),
    [availableItems, branch, fulfillment],
  );
  // Las categorías se muestran en el orden que el dueño dejó en el
  // Portal (la tabla de secciones que manda getMenu): así reordenar
  // u ocultar secciones se aplica solo. Una categoría con platillos
  // que no esté en la tabla va después, en el orden en que aparezca.
  // Sin la tabla (respuesta anterior en caché), se usa el orden fijo
  // del catálogo de siempre.
  const categories = useMemo(() => {
    // Las secciones presentes salen de las MEMBRESÍAS de los
    // platillos (un platillo repetido hace presente a cada sección
    // suya, migración 0055).
    const present = [
      ...new Set(
        availableItems.flatMap((item) => item.categories ?? [item.category]),
      ),
    ];
    if (menuSections) {
      const ordered = menuSections
        .filter((section) => section.visible)
        .map((section) => section.name);
      return [
        ...ordered.filter((name) => present.includes(name)),
        ...present.filter((name) => !ordered.includes(name)),
      ];
    }
    return [
      ...CATEGORIES.filter((name) => present.includes(name)),
      ...present.filter((name) => !CATEGORIES.includes(name)),
    ];
  }, [availableItems, menuSections]);
  // Si el dueño oculta todos los platillos de la categoría abierta (o la
  // renombra), la vista cae en la primera categoría con platillos.
  useEffect(() => {
    if (categories.length > 0 && !categories.includes(category)) {
      setCategory(categories[0] ?? "Tacos");
    }
  }, [categories, category]);

  // Mientras el pago en línea está en proceso, la app le pregunta a Stripe
  // cada pocos segundos si el cargo ya pasó y actualiza el seguimiento.
  const paymentPending = trackedOrder?.paymentStatus === "procesando";
  const confirmPayment = useQuery({
    queryKey: ["confirm-payment", trackingKey],
    queryFn: () => api.confirmCardPayment({ key: trackingKey ?? "" }),
    enabled: trackingKey != null && paymentPending,
    refetchInterval: paymentPending ? 5000 : false,
  });
  useEffect(() => {
    const status = confirmPayment.data?.order?.paymentStatus;
    if (status && status !== "procesando") {
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    }
  }, [confirmPayment.data, queryClient]);
  // Lo mismo para un pago con tarjeta guardada que quedó esperando
  // la verificación del banco: se le pregunta a Stripe hasta que el
  // cobro pasa o el banco lo rechaza.
  const confirmSavedPayment = useQuery({
    queryKey: ["confirm-saved-payment", trackingKey],
    queryFn: () => api.confirmSavedCardPayment({ key: trackingKey ?? "" }),
    enabled: trackingKey != null && paymentPending,
    refetchInterval: paymentPending ? 5000 : false,
  });
  useEffect(() => {
    const status = confirmSavedPayment.data?.order?.paymentStatus;
    if (status && status !== "procesando") {
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    }
  }, [confirmSavedPayment.data, queryClient]);
  // Lo mismo para un pago incrustado que quedó en proceso (el
  // banco tardó en verificarlo o el cliente volvió de su página):
  // se le pregunta a Stripe hasta que el cobro pasa o se cae.
  const confirmEmbeddedPayment = useQuery({
    queryKey: ["confirm-embedded-payment", trackingKey],
    queryFn: () => api.confirmEmbeddedCardPayment({ key: trackingKey ?? "" }),
    enabled: trackingKey != null && paymentPending,
    refetchInterval: paymentPending ? 5000 : false,
  });
  useEffect(() => {
    const status = confirmEmbeddedPayment.data?.order?.paymentStatus;
    if (status && status !== "procesando") {
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    }
  }, [confirmEmbeddedPayment.data, queryClient]);

  // Sugerencias predictivas: se piden mientras el cliente escribe su
  // dirección (con una pausa breve tras la última tecla). Una respuesta
  // vieja (de un texto que ya cambió) se ignora comparando la consulta.
  const suggestQueryRef = useRef("");
  const suggestAddresses = useMutation({
    mutationFn: (query: string) => api.suggestAddresses({ query }),
    onSuccess: (data, query) => {
      if (suggestQueryRef.current !== query) return;
      setAddressSuggestions(data.suggestions);
      setSuggestionsOpen(data.suggestions.length > 0);
    },
    onError: (_error, query) => {
      if (suggestQueryRef.current !== query) return;
      setAddressSuggestions([]);
      setSuggestionsOpen(false);
    },
  });
  const suggestMutate = suggestAddresses.mutate;

  // Detalle del lugar elegido en Google Places: trae el código postal
  // (y la dirección ya formateada) para llenarlos solos. Si el cliente
  // ya eligió otra cosa o siguió escribiendo, la respuesta se ignora.
  const resolveAddress = useMutation({
    mutationFn: (placeId: string) => api.resolveAddress({ placeId }),
    onSuccess: (data, placeId) => {
      if (pickedPlaceRef.current !== placeId) return;
      if (data.streetAddress) {
        pickedAddressRef.current = data.streetAddress;
        setDeliveryAddress(data.streetAddress);
      }
      if (data.postalCode) setDeliveryPostal(data.postalCode);
    },
  });
  const resolveMutate = resolveAddress.mutate;
  useEffect(() => {
    resolvePlaceRef.current = resolveMutate;
  }, [resolveMutate]);

  useEffect(() => {
    if (!cartOpen || fulfillment !== "entrega") return;
    const typed = deliveryAddress.trim();
    suggestQueryRef.current = typed;
    if (typed.length < 3 || pickedAddressRef.current === typed) {
      setAddressSuggestions([]);
      setSuggestionsOpen(false);
      return;
    }
    const timer = window.setTimeout(() => {
      suggestMutate(typed);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [cartOpen, fulfillment, deliveryAddress, suggestMutate]);

  const quoteDelivery = useMutation({
    mutationFn: (args: {
      branch: Branch;
      address: string;
      postalCode: string;
      phone?: string;
    }) => api.quoteDelivery(args),
    onSuccess: (data, variables) => {
      // Solo se aplica si el cliente no cambió la dirección mientras se
      // cotizaba; una respuesta vieja se ignora y el efecto vuelve a
      // cotizar con los datos actuales.
      const signature =
        variables.branch + "|" + variables.address + "|" + variables.postalCode;
      if (quoteSignatureRef.current !== signature) return;
      setDeliveryQuote({
        km: data.distanceKm,
        fee: data.feeCents,
        express: data.express
          ? {
              fee: data.express.feeCents,
              feeWithTaxes: data.express.feeWithTaxesCents,
              etaMinutes: data.express.etaMinutes,
            }
          : null,
      });
      setQuoteFor(signature);
      setQuoteError(null);
    },
    onError: (error, variables) => {
      const signature =
        variables.branch + "|" + variables.address + "|" + variables.postalCode;
      if (quoteSignatureRef.current !== signature) return;
      setQuoteError({
        signature,
        message:
          error instanceof Error
            ? error.message
            : t("No se pudo calcular el envío. Revisa la dirección."),
      });
    },
  });

  // Cotización automática: con la dirección y el código postal completos,
  // se espera una pausa breve tras la última tecla y se cotiza solo, sin
  // que el cliente toque ningún botón. El costo siempre se muestra en el
  // carrito antes de enviar el pedido.
  const quoteMutate = quoteDelivery.mutate;
  const quoteInFlight = quoteDelivery.isPending;
  useEffect(() => {
    if (!cartOpen || fulfillment !== "entrega" || !addressReady) return;
    if (quoteFor === quoteSignature) return;
    if (quoteAttemptedRef.current === quoteSignature) return;
    if (quoteInFlight) return;
    const timer = window.setTimeout(() => {
      quoteAttemptedRef.current = quoteSignature;
      quoteMutate({
        branch,
        address: deliveryAddress.trim(),
        postalCode: deliveryPostalClean,
        // El teléfono que el cliente ya escribió: el socio exprés
        // lo pide para cotizar (sin él se cotiza igual, con el
        // teléfono del negocio).
        phone: phone.replace(/[^0-9]/g, "") || undefined,
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [
    cartOpen,
    fulfillment,
    addressReady,
    quoteFor,
    quoteSignature,
    quoteInFlight,
    quoteMutate,
    branch,
    deliveryAddress,
    deliveryPostalClean,
    phone,
  ]);

  // «Calculando…» mientras la cotización automática está en curso o a
  // punto de salir (dirección completa, sin costo vigente ni error).
  const quoteBusy =
    quoteInFlight ||
    (fulfillment === "entrega" &&
      addressReady &&
      !activeQuote &&
      !currentQuoteError);

  // Historial del dispositivo: el servidor devuelve los pedidos de
  // las claves guardadas, con la clave de cada uno en el mismo orden.
  // Se revisa cada 15 s para que el estado de cada fila (en
  // preparación, listo, entregado) se mantenga al día.
  const myOrders = useQuery({
    queryKey: ["my-orders", orderKeys],
    queryFn: () => api.getMyOrders({ keys: orderKeys }),
    enabled: orderKeys.length > 0,
    refetchInterval: 15000,
  });
  // Pedidos ligados a la CUENTA (customerId): se piden con el token
  // y viven SOLO en memoria mientras hay sesión — la misma forma
  // que getMyOrders, para que el historial siga a la cuenta entre
  // dispositivos (incluido un pedido de invitado convertido). Sus
  // claves JAMÁS se guardan en el historial del dispositivo: la
  // cuenta sigue a la persona, no al teléfono.
  const accountOrders = useQuery({
    queryKey: ["account-orders", accountToken],
    queryFn: () => api.getAccountOrders({ token: accountToken ?? "" }),
    enabled: accountToken != null,
  });
  // LIMPIEZA: cada vez que la cuenta devuelve sus claves, cualquiera
  // de ellas que esté en el historial del dispositivo SALE de ahí
  // (memoria y localStorage). Así se curan solos los teléfonos que
  // la versión anterior dejó mezclados — al entrar una vez, la lista
  // guardada vuelve a ser solo de invitado — y un pedido convertido
  // al registrarse pasa a vivir solo del lado de la cuenta.
  useEffect(() => {
    const keys = accountOrders.data?.keys ?? [];
    if (keys.length === 0) return;
    const accountKeySet = new Set(keys);
    setOrderKeys((current) => {
      if (!current.some((key) => accountKeySet.has(key))) return current;
      const next = current.filter((key) => !accountKeySet.has(key));
      persistOrderKeys(next);
      return next;
    });
  }, [accountOrders.data]);
  const deviceOrdersList = useMemo(
    () => myOrders.data?.orders ?? [],
    [myOrders.data],
  );
  const accountOrdersList = useMemo(
    () => (accountToken != null ? (accountOrders.data?.orders ?? []) : []),
    [accountOrders.data, accountToken],
  );
  // La lista visible de «Pedidos»: la UNIÓN en memoria de los dos
  // historiales (primero los del dispositivo, luego los de la cuenta
  // que no estén ya, sin duplicar por id). Sin sesión, la cuenta no
  // aporta nada y quedan solo los del dispositivo. La unión se
  // ORDENA una sola vez aquí, global, del más nuevo al más viejo:
  // sin esta ordenación los dos bloques quedaban pegados y los
  // pedidos recientes de la cuenta salían DEBAJO de los viejos del
  // dispositivo (auditoría 2026-12-03). Todo lo que consume esta
  // lista — el historial, «Volver a pedir» y los recientes del
  // Perfil — hereda el orden correcto. Los `createdAt` son ISO en
  // UTC (`toISOString()`), comparables como texto sin riesgo; el
  // desempate es el id, también descendente.
  const myOrdersList = useMemo(() => {
    const seen = new Set<number>();
    const union: MyOrderData[] = [];
    for (const order of [...deviceOrdersList, ...accountOrdersList]) {
      if (seen.has(order.id)) continue;
      seen.add(order.id);
      union.push(order);
    }
    union.sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id,
    );
    return union;
  }, [deviceOrdersList, accountOrdersList]);
  // Saludo personal de Inicio: solo con sesión y nombre conocido
  // («Buenas tardes, Mariana»); el invitado conserva el saludo
  // genérico de siempre y no ve ningún cambio.
  const accountFirstName =
    appAccount?.name?.trim().split(/\s+/)[0] ?? "";
  const homeGreeting = accountFirstName
    ? t(greetingKeyFor(lang, new Date().getHours()), {
        name: accountFirstName,
      })
    : "";
  const keyByOrderId = useMemo(() => {
    const map = new Map<number, string>();
    const deviceKeys = myOrders.data?.keys ?? [];
    deviceOrdersList.forEach((order, index) => {
      const key = deviceKeys[index];
      if (key) map.set(order.id, key);
    });
    const accountKeys = accountOrders.data?.keys ?? [];
    accountOrdersList.forEach((order, index) => {
      const key = accountKeys[index];
      if (key) map.set(order.id, key);
    });
    return map;
  }, [myOrders.data, deviceOrdersList, accountOrders.data, accountOrdersList]);
  // El pedido en seguimiento se muestra aparte (grande, en vivo)
  // mientras sigue activo; cuando termina pasa a la lista compacta.
  const trackedFinished = trackedOrder
    ? trackedIsDelivery
      ? trackedDelivered
      : trackedOrder.stage >= 2
    : false;
  // ¿El pedido seguido es DE la cuenta con sesión? Solo a su dueño
  // se le enseña «Tu saldo ahora es…» bajo el aviso de crédito
  // ganado: el enlace privado lo puede abrir cualquiera.
  const trackedIsAccountOrder =
    trackedOrder != null &&
    (accountOrders.data?.orders ?? []).some(
      (order) => order.id === trackedOrder.id,
    );
  const historyOrders = useMemo(
    () =>
      trackedOrder && !trackedFinished
        ? myOrdersList.filter((order) => order.id !== trackedOrder.id)
        : myOrdersList,
    [myOrdersList, trackedOrder, trackedFinished],
  );

  // Al enviarse un pedido, su clave entra al historial del
  // dispositivo y su carrito queda guardado para «Volver a pedir».
  const rememberOrder = (variables: {
    key: string;
    branch: Branch;
    items: LineInput[];
    tipPercent: number;
    fulfillment: Fulfillment;
    deliveryAddress?: string;
    deliveryPostalCode?: string;
    deliveryUnit?: string;
    deliveryHandoff: Handoff;
    deliveryAccessCode?: string;
    deliveryNotes?: string;
  }) => {
    // Con la sesión abierta, este pedido es DE LA CUENTA: su clave
    // se anota aparte para que al cerrar sesión salga del
    // dispositivo aunque la consulta de la cuenta aún no lo traiga.
    if (accountToken != null) {
      sessionAccountKeysRef.current.add(variables.key);
    }
    setOrderKeys((current) => {
      const next = [
        variables.key,
        ...current.filter((saved) => saved !== variables.key),
      ].slice(0, MAX_DEVICE_ORDERS);
      persistOrderKeys(next);
      return next;
    });
    const snapshotItems: ReorderItem[] = [];
    for (const item of variables.items) {
      const entry = menu[item.product];
      if (!entry) continue;
      try {
        snapshotItems.push({
          key: entry.key,
          label: priceLine(item, menu).label,
          variant: item.variant,
          options: item.options,
          count: item.count,
          custom: item.custom,
          ...(item.picks ? { picks: item.picks } : {}),
        });
      } catch {
        // Una línea que ya no cotiza no entra a la foto del carrito.
      }
    }
    if (snapshotItems.length > 0) {
      setReorders((current) => {
        const next: Record<string, ReorderSnapshot> = {
          ...current,
          [variables.key]: {
            branch: variables.branch,
            fulfillment: variables.fulfillment,
            tipPercent: variables.tipPercent,
            deliveryAddress: variables.deliveryAddress,
            deliveryPostalCode: variables.deliveryPostalCode,
            deliveryUnit: variables.deliveryUnit,
            deliveryHandoff: variables.deliveryHandoff,
            deliveryAccessCode: variables.deliveryAccessCode,
            deliveryNotes: variables.deliveryNotes,
            items: snapshotItems,
          },
        };
        // Solo se conservan las fotos de los pedidos visibles: los
        // del historial del dispositivo Y los de la cuenta (su foto
        // vive en el dispositivo aunque su clave no: «Volver a
        // pedir» la usa igual cuando la cuenta está abierta).
        const kept: Record<string, ReorderSnapshot> = {};
        for (const key of [
          variables.key,
          ...orderKeys.filter((saved) => saved !== variables.key),
          ...(accountOrders.data?.keys ?? []),
        ].slice(0, MAX_DEVICE_ORDERS)) {
          const saved = next[key];
          if (saved) kept[key] = saved;
        }
        persistReorders(kept);
        return kept;
      });
    }
    // Con sesión, la cuenta vuelve a pedir SUS pedidos: el recién
    // enviado entra por esa vía y, al llegar la respuesta, la
    // limpieza de arriba retira su clave del historial guardado.
    if (accountToken != null) {
      void queryClient.invalidateQueries({ queryKey: ["account-orders"] });
    }
  };

  // Menú vigente de una sucursal para revalidar pedidos
  // anteriores: los platillos que hoy se venden ahí, convertidos a
  // entradas de catálogo con las opciones apagadas de esa sucursal.
  const targetMenuFor = (target: Branch): MenuEntry[] =>
    menuItems
      .filter(
        (item) =>
          item.available &&
          !item.unavailableBranches.includes(target) &&
          !(item.autoDisabledBranches ?? []).includes(target),
      )
      .map((item) =>
        toMenuEntry(item, target, priceModeForFulfillment(fulfillment)),
      );

  // Aviso de «Lo de siempre» cuando parte del pedido de siempre ya
  // no se puede servir hoy: NOMBRA los platillos que quedaron
  // fuera (por el nombre de su etiqueta guardada, traducido como
  // en el historial), para que el cliente vea qué cambió antes de
  // ordenar — nunca se le cambia su pedido en silencio.
  const skippedNotice = (labels: string[]): string => {
    const names = [
      ...new Set(
        labels.map((label) =>
          translateTicketPart(lang, "dish", ticketLine({ label }).dish),
        ),
      ),
    ];
    return names.length === 1
      ? t("{name} no está disponible hoy y no se agregó a tu pedido.", {
          name: names[0] ?? "",
        })
      : t("{names} no están disponibles hoy y no se agregaron a tu pedido.", {
          names: names.join(", "),
        });
  };

  // «Volver a pedir»: reconstruye el carrito de un pedido anterior y
  // abre el carrito para que el cliente solo revise y confirme. Cada
  // línea se busca por la clave estable de su platillo en el menú
  // vigente de la sucursal de ese pedido y se vuelve a cotizar: solo
  // entra si la etiqueta coincide con la que se guardó al pedirla.
  // Con `namedNotice` («Lo de siempre») el aviso del carrito nombra
  // los platillos que quedaron fuera; sin él, el aviso genérico de
  // siempre del historial.
  const reorderFromSnapshot = (
    orderKey: string,
    opts?: { namedNotice?: boolean },
  ) => {
    const snapshot = reorders[orderKey];
    if (!snapshot) return;
    const targetBranch = snapshot.branch as Branch;
    const targetMenu = targetMenuFor(targetBranch);
    const { lines, skippedLabels } = buildLinesFromSnapshot(
      snapshot,
      targetMenu,
    );
    const skipped = skippedLabels.length;
    if (lines.length === 0) {
      setReorderNotice(
        t("Ese pedido ya no se puede repetir: sus platillos ya no están disponibles. Revisa el menú y arma uno nuevo."),
      );
      return;
    }
    // Repetir un pedido manda sobre las preferencias: son la
    // elección explícita de esta sesión.
    prefsTouchedRef.current = { branch: true, fulfillment: true, tip: true };
    setBranch(targetBranch);
    setFulfillment(
      snapshot.fulfillment === "entrega" ? "entrega" : "recoger",
    );
    if (snapshot.fulfillment === "entrega") {
      setDeliveryAddress(snapshot.deliveryAddress ?? "");
      setDeliveryPostal(snapshot.deliveryPostalCode ?? "");
      setDeliveryUnit(snapshot.deliveryUnit ?? "");
      setDeliveryHandoff(
        snapshot.deliveryHandoff === "persona" ? "persona" : "puerta",
      );
      setDeliveryAccessCode(snapshot.deliveryAccessCode ?? "");
      setDeliveryNotes(snapshot.deliveryNotes ?? "");
    }
    resetQuote();
    setTipPercent(snapshot.tipPercent);
    setAppliedPromo(null);
    setCart(lines);
    setCartMessage(
      skipped > 0
        ? opts?.namedNotice
          ? skippedNotice(skippedLabels)
          : t("Algunos platillos de ese pedido ya no están disponibles y no se agregaron al carrito.")
        : "",
    );
    setReorderNotice("");
    setView("menu");
    setCartOpen(true);
  };

  // «Volver a pedir» para los pedidos hechos antes de que se guardara
  // la foto del carrito en el dispositivo: se reconstruye el carrito
  // desde las líneas ya cotizadas que el servidor guardó en el pedido
  // (lineInputFromSavedLine las desarma contra el menú vigente de la
  // sucursal del pedido y solo acepta las que vuelven a cotizar con
  // la misma etiqueta), y la sucursal, la forma de entrega, el
  // domicilio y la propina salen de los datos guardados del propio
  // pedido. Abre el carrito igual que la foto: el cliente solo revisa
  // y confirma.
  const reorderFromOrder = (
    order: MyOrderData,
    opts?: { namedNotice?: boolean },
  ) => {
    const targetBranch = order.branch as Branch;
    const targetMenu = targetMenuFor(targetBranch);
    const { lines, skippedLabels } = buildLinesFromOrder(order, targetMenu);
    const skipped = skippedLabels.length;
    if (lines.length === 0) {
      setReorderNotice(
        t("Ese pedido ya no se puede repetir: sus platillos ya no están disponibles. Revisa el menú y arma uno nuevo."),
      );
      return;
    }
    // Igual que la foto del carrito: repetir manda sobre las
    // preferencias en esta sesión.
    prefsTouchedRef.current = { branch: true, fulfillment: true, tip: true };
    setBranch(targetBranch);
    const isDelivery = order.fulfillment === "entrega";
    setFulfillment(isDelivery ? "entrega" : "recoger");
    if (isDelivery) {
      // La dirección guardada del pedido trae «calle, Montréal,
      // código postal» al final: se separan la calle y el código
      // postal para que el carrito cotice el envío como siempre.
      const savedAddress = order.deliveryAddress ?? "";
      const postalMatch =
        /([A-Za-z]\d[A-Za-z]\s?\d[A-Za-z]\d)\s*$/.exec(savedAddress);
      const street = postalMatch
        ? savedAddress
            .slice(0, postalMatch.index)
            .replace(/,?\s*Montréal,?\s*$/, "")
            .replace(/,\s*$/, "")
        : savedAddress;
      setDeliveryAddress(street);
      setDeliveryPostal((postalMatch?.[1] ?? "").toUpperCase());
      setDeliveryUnit(order.deliveryUnit ?? "");
      setDeliveryHandoff(
        order.deliveryHandoff === "persona" ? "persona" : "puerta",
      );
      setDeliveryAccessCode(order.deliveryAccessCode ?? "");
      setDeliveryNotes(order.deliveryNotes ?? "");
    }
    resetQuote();
    // La propina guardada es en centavos: se recupera el porcentaje
    // que la produce sobre el subtotal del pedido (0, 10, 15 o 20%).
    const tipPercent =
      TIP_PERCENTS.find((percent) => {
        try {
          return tipCentsFor(order.subtotal, percent) === order.tip;
        } catch {
          return false;
        }
      }) ?? 0;
    setTipPercent(tipPercent);
    setAppliedPromo(null);
    setCart(lines);
    setCartMessage(
      skipped > 0
        ? opts?.namedNotice
          ? skippedNotice(skippedLabels)
          : t("Algunos platillos de ese pedido ya no están disponibles y no se agregaron al carrito.")
        : "",
    );
    setReorderNotice("");
    setView("menu");
    setCartOpen(true);
  };

  // «Volver a pedir» de un pedido del historial: con foto del carrito
  // guardada se usa la foto; sin foto (pedidos de antes de esa
  // función) se reconstruye desde las líneas guardadas del pedido.
  const reorderOrder = (
    order: MyOrderData,
    opts?: { namedNotice?: boolean },
  ) => {
    const orderKey = keyByOrderId.get(order.id);
    if (orderKey != null && reorders[orderKey]) {
      reorderFromSnapshot(orderKey, opts);
      return;
    }
    reorderFromOrder(order, opts);
  };

  // «Lo de siempre»: el último pedido TERMINADO del cliente — ni
  // cancelado ni de prueba; recogido si era para recoger, entregado
  // si era a domicilio — revalidado contra el menú de HOY de su
  // sucursal con la misma revalidación de «Volver a pedir». El
  // panel solo existe si al menos una línea sigue pudiéndose
  // servir hoy: muestra esas líneas (foto, nombre, cantidad, precio
  // actual) y el total a precios de hoy, que es el mismo que el
  // carrito cobra al tocar «Pedir lo de siempre» porque ambos
  // salen de la misma revalidación. Sin pedidos terminados, no hay
  // panel. Vive solo en el área de Pedidos: en Inicio no va
  // ninguna tarjeta de repetición (decisión del dueño, 2026-12-01).
  const usual = useMemo(() => {
    const completed = historyOrders
      .filter(
        (order) =>
          !order.cancelledAt &&
          !order.isTest &&
          (order.fulfillment === "entrega"
            ? isOrderDelivered(order)
            : isOrderPickedUp(order)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const order = completed[0];
    if (!order) return null;
    const targetMenu = targetMenuFor(order.branch as Branch);
    const orderKey = keyByOrderId.get(order.id);
    const snapshot = orderKey != null ? reorders[orderKey] : undefined;
    const build = snapshot
      ? buildLinesFromSnapshot(snapshot, targetMenu)
      : buildLinesFromOrder(order, targetMenu);
    if (build.lines.length === 0) return null;
    // La propina del pedido original: la de su foto si la hay; si
    // no, el porcentaje que produce la propina guardada del pedido
    // (la misma recuperación que hace «Volver a pedir»).
    const tipPercent = snapshot
      ? snapshot.tipPercent
      : (TIP_PERCENTS.find((percent) => {
          try {
            return tipCentsFor(order.subtotal, percent) === order.tip;
          } catch {
            return false;
          }
        }) ?? 0);
    const rows = build.lines.map((line) => {
      const priced = priceLine(line, targetMenu);
      const entry = targetMenu[line.product];
      const itemData = entry
        ? menuItems.find((item) => item.key === entry.key)
        : undefined;
      return {
        name: translateTicketPart(lang, "dish", ticketLine(priced).dish),
        count: line.count,
        cents: priced.cents * line.count,
        photo: ownLinePhoto(itemData, line.variant),
        category: entry?.category ?? "",
      };
    });
    const subtotal = rows.reduce((sum, row) => sum + row.cents, 0);
    let tip = 0;
    try {
      tip = tipCentsFor(subtotal, tipPercent);
    } catch {
      tip = 0;
    }
    return {
      order,
      rows,
      // A domicilio el envío se cotiza al abrir el carrito (según
      // la dirección y el modo): el panel promete los productos
      // con sus impuestos y la propina, y el envío va aparte.
      total: orderTotals(subtotal, tip, 0).total,
      isDelivery: order.fulfillment === "entrega",
    };
    // targetMenuFor se deriva de menuItems (ya en las dependencias).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyOrders, keyByOrderId, reorders, menuItems, lang]);

  const createOrder = useMutation({
    mutationFn: (args: {
      key: string;
      branch: Branch;
      name: string;
      phone: string;
      items: LineInput[];
      marketItems?: { productId: number; qty: number }[];
      pickupTime: string;
      tipPercent: number;
      fulfillment: Fulfillment;
      deliveryMode?: DeliveryMode;
      deliveryAddress?: string;
      deliveryPostalCode?: string;
      deliveryUnit?: string;
      deliveryHandoff: Handoff;
      deliveryAccessCode?: string;
      deliveryNotes?: string;
      couponCode?: string;
      creditToUse?: number;
      lang: Lang;
      profileKey?: string;
      accountToken?: string;
    }) => api.createOrder(args),
    onSuccess: (_data, variables) => {
      // Pedido confirmado por el servidor (se paga al recoger o
      // al recibir): suena el tintineo de compra, una sola vez.
      playPurchaseSuccessChimeOnce(variables.key);
      rememberOrder(variables);
      saveProfileSilently({
        name: variables.name,
        phone: variables.phone,
        email: guestEmail,
      });
      setTrackingKey(variables.key);
      localStorage.setItem("mariachi.tracking", variables.key);
      setCart([]);
      setMarketCart([]);
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      setRequestKey(null);
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      void queryClient.invalidateQueries({ queryKey: ["my-account"] });
    },
    onError: (error) => {
      // La pantalla «Haciendo tu pedido…» se retira: el checkout
      // muestra el error de siempre y el cliente reintenta ahí.
      endOrderFlow();
      setCartMessage(
        error instanceof Error
          ? terr(error.message)
          : t("No se confirmó el envío. Reintenta con el mismo pedido."),
      );
    },
  });

  const startCardPayment = useMutation({
    mutationFn: (args: {
      key: string;
      branch: Branch;
      name: string;
      phone: string;
      items: LineInput[];
      marketItems?: { productId: number; qty: number }[];
      pickupTime: string;
      tipPercent: number;
      fulfillment: Fulfillment;
      deliveryMode?: DeliveryMode;
      deliveryAddress?: string;
      deliveryPostalCode?: string;
      deliveryUnit?: string;
      deliveryHandoff: Handoff;
      deliveryAccessCode?: string;
      deliveryNotes?: string;
      couponCode?: string;
      creditToUse?: number;
      lang: Lang;
      profileKey?: string;
      accountToken?: string;
    }) => api.startCardPayment(args),
    onSuccess: (data, variables) => {
      // El pedido ya existe con el pago en proceso (a Cocina entra
      // cuando Stripe confirme). El enlace de
      // Stripe se ofrece como botón para que el cliente lo toque: nada de
      // window.open, que la app bloquea tras su aviso de «Permitir».
      if (data.checkoutUrl) {
        setCheckoutLink({ url: data.checkoutUrl, livemode: data.livemode });
      }
      rememberOrder(variables);
      saveProfileSilently({
        name: variables.name,
        phone: variables.phone,
        email: guestEmail,
      });
      setTrackingKey(variables.key);
      localStorage.setItem("mariachi.tracking", variables.key);
      setCart([]);
      setMarketCart([]);
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      // La clave de idempotencia se queda mientras el pago sigue
      // en proceso: volver de Stripe o recargar y reintentar el
      // mismo pedido reutiliza ESTE pedido. Se limpia al
      // completarse (aquí, si nació pagado; si no, el seguimiento
      // la limpia cuando el pago se confirma).
      if (data.order.paymentStatus !== "procesando") setRequestKey(null);
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    },
    onError: (error, variables) => {
      endOrderFlow();
      setCartMessage(
        error instanceof Error
          ? terr(error.message)
          : variables.fulfillment === "entrega"
            ? t("No se pudo abrir el pago con tarjeta. Vuelve a intentarlo: la entrega se paga solo en línea.")
            : t("No se pudo abrir el pago con tarjeta. Reintenta o paga al recoger."),
      );
    },
  });

  // Pago con una tarjeta guardada de la billetera: el servidor cobra
  // sin salir de la app. Si el cobro pasa, el pedido entra pagado; si
  // el banco pide verificación, el pedido entra y el enlace del banco
  // se ofrece como botón (como el de Stripe).
  const payWithSavedCard = useMutation({
    mutationFn: (args: {
      key: string;
      branch: Branch;
      name: string;
      phone: string;
      items: LineInput[];
      marketItems?: { productId: number; qty: number }[];
      pickupTime: string;
      tipPercent: number;
      fulfillment: Fulfillment;
      deliveryMode?: DeliveryMode;
      deliveryAddress?: string;
      deliveryPostalCode?: string;
      deliveryUnit?: string;
      deliveryHandoff: Handoff;
      deliveryAccessCode?: string;
      deliveryNotes?: string;
      couponCode?: string;
      creditToUse?: number;
      lang: Lang;
      profileKey: string;
      accountToken?: string;
      paymentMethodId: string;
    }) => api.payWithSavedCard(args),
    onSuccess: (data, variables) => {
      if (data.outcome === "requires_action" && data.redirectUrl) {
        setBankRedirect({ url: data.redirectUrl });
      }
      // Cobro confirmado («paid»): tintineo de compra. Si el banco
      // aún pide verificación («requires_action») el pago no está
      // cerrado y no suena nada.
      if (data.outcome === "paid") {
        playPurchaseSuccessChimeOnce(variables.key);
      }
      rememberOrder(variables);
      saveProfileSilently({
        name: variables.name,
        phone: variables.phone,
        email: guestEmail,
      });
      setTrackingKey(variables.key);
      localStorage.setItem("mariachi.tracking", variables.key);
      setCart([]);
      setMarketCart([]);
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      if (data.outcome === "paid") setRequestKey(null);
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["my-account"] });
    },
    onError: (error) => {
      endOrderFlow();
      setCartMessage(
        error instanceof Error
          ? terr(error.message)
          : t("Tu tarjeta fue rechazada o el banco no aceptó el cobro. No se hizo ningún cargo: elige otra tarjeta o paga con una tarjeta nueva."),
      );
    },
  });

  // Pago incrustado: crea el pedido y su intento de Stripe; el
  // formulario del panel lo confirma sin salir de la app. El pedido
  // queda en el historial y en seguimiento desde ya (en proceso de
  // pago), pero el carrito solo se limpia cuando el cargo pasa.
  const startEmbeddedCardPayment = useMutation({
    mutationFn: (args: {
      key: string;
      branch: Branch;
      name: string;
      phone: string;
      items: LineInput[];
      marketItems?: { productId: number; qty: number }[];
      pickupTime: string;
      tipPercent: number;
      fulfillment: Fulfillment;
      deliveryMode?: DeliveryMode;
      deliveryAddress?: string;
      deliveryPostalCode?: string;
      deliveryUnit?: string;
      deliveryHandoff: Handoff;
      deliveryAccessCode?: string;
      deliveryNotes?: string;
      couponCode?: string;
      creditToUse?: number;
      lang: Lang;
      profileKey?: string;
      accountToken?: string;
      saveCard: boolean;
    }) => api.startEmbeddedCardPayment(args),
    onSuccess: (data, variables) => {
      embeddedKeyRef.current = variables.key;
      rememberOrder(variables);
      // Si el pago sigue en el formulario incrustado (hay secreto y
      // no hay página de Stripe esperando), el guardado del perfil
      // se DIFIERE: su refresco de billetera a mitad del cargo era
      // la mitad de la carrera que desmontaba el formulario. Se
      // suelta al resolverse el pago (onEmbeddedPaid, el respaldo
      // o el cierre del carrito). En los demás desenlaces (pedido
      // nacido pagado o página de Stripe) se guarda como siempre.
      if (!data.checkoutUrl && data.clientSecret) {
        // El pago sigue en el formulario incrustado del panel: la
        // pantalla «Haciendo tu pedido…» se retira en silencio y el
        // cliente continúa ahí; volverá a salir cuando el cargo se
        // confirme en el formulario (onEmbeddedPaid).
        endOrderFlow();
        pendingProfileSaveRef.current = {
          name: variables.name,
          phone: variables.phone,
          email: guestEmail,
        };
      } else {
        saveProfileSilently({
          name: variables.name,
          phone: variables.phone,
          email: guestEmail,
        });
      }
      setTrackingKey(variables.key);
      localStorage.setItem("mariachi.tracking", variables.key);
      if (data.checkoutUrl) {
        // El pedido ya traía su página de Stripe (nació en otro
        // intento): se ofrece el botón de siempre y se va al
        // seguimiento, igual que en el pago con página.
        setCheckoutLink({ url: data.checkoutUrl, livemode: data.livemode });
        setCart([]);
        setMarketCart([]);
        setAppliedPromo(null);
        setTipPercent(0);
        resetQuote();
        // Sigue en proceso: la clave se queda (ver arriba).
        setCartMessage("");
        setCartOpen(false);
        setView("pedido");
        void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      } else if (!data.clientSecret && data.order.paymentStatus === "pagado") {
        // El Crédito Mariachi cubrió todo el pedido: nació pagado
        // sin intento de Stripe. Se va al seguimiento como con
        // cualquier pago confirmado.
        playPurchaseSuccessChimeOnce(variables.key);
        setCart([]);
        setMarketCart([]);
        setAppliedPromo(null);
        setTipPercent(0);
        resetQuote();
        setRequestKey(null);
        setCartMessage("");
        setCartOpen(false);
        setView("pedido");
        void queryClient.invalidateQueries({ queryKey: ["order-status"] });
        void queryClient.invalidateQueries({ queryKey: ["my-account"] });
      }
    },
    onError: (error, variables) => {
      endOrderFlow();
      setCartMessage(
        error instanceof Error
          ? terr(error.message)
          : variables.fulfillment === "entrega"
            ? t("No se pudo abrir el pago con tarjeta. Vuelve a intentarlo: la entrega se paga solo en línea.")
            : t("No se pudo abrir el pago con tarjeta. Reintenta o paga al recoger."),
      );
    },
  });

  // Confirmación del pago incrustado en el servidor: el cargo ya
  // pasó en Stripe.js y aquí el servidor lo verifica contra Stripe
  // antes de marcar el pedido pagado. Pase lo que pase con la
  // respuesta, el cliente va a su seguimiento: si algo quedó en
  // proceso, el seguimiento y el webhook lo terminan de confirmar.
  const confirmEmbeddedCardPayment = useMutation({
    mutationFn: (args: { key: string }) =>
      api.confirmEmbeddedCardPayment(args),
    onSuccess: (data) => {
      setCart([]);
      setMarketCart([]);
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      if (data.order && data.order.paymentStatus !== "procesando") {
        setRequestKey(null);
      }
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    },
    onError: () => {
      setCart([]);
      setMarketCart([]);
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      // Sin respuesta no se sabe si el cargo cerró: la clave se
      // queda y el seguimiento la limpia cuando el pedido se
      // confirme.
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    },
  });

  // La bolsa cuenta TODO el carrito único: platillos + productos
  // del Market (por peso, la línea cuenta como un artículo).
  const cartQuantity =
    cart.reduce((sum, line) => sum + line.count, 0) +
    marketCart.reduce(
      (sum, line) => sum + (line.unit === "peso" ? 1 : line.qty),
      0,
    );
  const cartSubtotal = useMemo(
    () =>
      cart.reduce((sum, line) => {
        try {
          return sum + priceLine(line, menu).cents * line.count;
        } catch {
          return sum;
        }
      }, 0),
    [cart, menu],
  );
  // La parte Market del carrito, con la fórmula del servidor.
  const marketTotals = useMemo(
    () => marketCartTotals(marketCart),
    [marketCart],
  );
  // Contador de «latido» del carrito: cada vez que cambia la cantidad
  // o el subtotal, el distintivo y la pastilla del total del grupo
  // flotante se remontan con este número como llave y laten una
  // sola vez (.cart-pop), sin mover el desplazamiento de la página.
  const [cartPopKey, setCartPopKey] = useState(0);
  const cartPopSeen = useRef<string>("");
  useEffect(() => {
    const signature = `${cartQuantity}:${cartSubtotal}:${marketTotals.subtotal}`;
    if (cartPopSeen.current === "") {
      cartPopSeen.current = signature;
      return;
    }
    if (cartPopSeen.current !== signature) {
      cartPopSeen.current = signature;
      setCartPopKey((value) => value + 1);
    }
  }, [cartQuantity, cartSubtotal, marketTotals.subtotal]);

  // Los vuelos del platillo a la bolsa: a lo más DOS clones en el
  // aire (un agregado rápido tras otro descarta el más viejo, que
  // desaparece sin más) y la bolsa rebota cuando uno aterriza.
  // Con movimiento reducido no se lanza ninguno: el distintivo
  // sigue marcando la cantidad como siempre.
  const [bagFlights, setBagFlights] = useState<BagFlight[]>([]);
  const [bagBouncing, setBagBouncing] = useState(false);
  const bagFlightSeq = useRef(0);
  const launchBagFlight = (photo: string, fromRect: DOMRect, initial: string) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!document.getElementById("cart-bag-button")) return;
    const size = 64;
    const id = ++bagFlightSeq.current;
    setBagFlights((prev) => [
      ...prev.slice(-1),
      {
        id,
        photo,
        initial,
        from: {
          x: fromRect.x + fromRect.width / 2 - size / 2,
          y: fromRect.y + fromRect.height / 2 - size / 2,
          size,
        },
      },
    ]);
  };
  const landBagFlight = (id: number) => {
    setBagFlights((prev) => prev.filter((flight) => flight.id !== id));
    setBagBouncing(true);
  };

  // La expansión foto→ficha: a lo más UN clon en el aire (abrir
  // otro platillo descarta el anterior) y solo cuando la apertura
  // vino de una foto visible. Mientras vuela, la ficha no hace su
  // entrada sheet-in: su foto queda quieta bajo el clon y este se
  // desvanece sobre ella. Con movimiento reducido no se lanza
  // nada y la ficha entra como siempre.
  const [dishFlight, setDishFlight] = useState<DishFlight | null>(null);
  const [dishEnteredViaPhoto, setDishEnteredViaPhoto] = useState(false);
  const dishFlightSeq = useRef(0);
  // Al cerrarse la ficha (agregar o salir), la próxima apertura
  // vuelve a entrar como siempre si no trae foto.
  useEffect(() => {
    if (!draft) setDishEnteredViaPhoto(false);
  }, [draft]);

  const openDish = (
    product: number,
    variant?: string,
    sourceImg?: HTMLImageElement | null,
  ) => {
    let viaPhoto = false;
    if (
      sourceImg &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const rect = sourceImg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const photo = sourceImg.currentSrc || sourceImg.src;
        if (photo) {
          setDishFlight({
            id: ++dishFlightSeq.current,
            photo,
            from: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
          });
          viaPhoto = true;
        }
      }
    }
    if (!viaPhoto) setDishFlight(null);
    setDishEnteredViaPhoto(viaPhoto);
    setDraft(freshDraft(product, menu, variant));
  };

  const addDraftToCart = () => {
    if (!draft) return;
    // Límite de unidades del platillo por pedido (Etapa 3): lo
    // que el carrito ya trae de este platillo cuenta contra el
    // mismo límite; si ya está lleno, se avisa y no se agrega.
    const limit = menu[draft.product]?.orderLimit ?? null;
    let draftToAdd = draft;
    if (limit != null) {
      const inCart = cart.reduce(
        (sum, line) =>
          line.product === draft.product ? sum + line.count : sum,
        0,
      );
      const room = limit - inCart;
      if (room <= 0) {
        setCartMessage(
          t("De «{name}» puedes pedir hasta {limit} por pedido.", {
            name: tx(menu[draft.product]?.name ?? ""),
            limit,
          }),
        );
        setDraft(null);
        return;
      }
      if (draft.count > room) draftToAdd = { ...draft, count: room };
    }
    const match = cart.find(
      (line) =>
        line.product === draftToAdd.product &&
        line.variant === draftToAdd.variant &&
        JSON.stringify(line.options) === JSON.stringify(draftToAdd.options) &&
        JSON.stringify(line.custom) === JSON.stringify(draftToAdd.custom) &&
        JSON.stringify(line.picks ?? null) ===
          JSON.stringify(draftToAdd.picks ?? null),
    );
    if (match) {
      setCart(
        cart.map((line) =>
          line === match ? { ...line, count: Math.min(99, line.count + draftToAdd.count) } : line,
        ),
      );
    } else if (cart.length < 100) {
      setCart([...cart, draftToAdd]);
    }
    setCartMessage("");
    setDraft(null);
  };

  const submitOrder = async () => {
    // El toque en «Ordenar ahora» ES el gesto que iOS exige para
    // el audio: el contexto compartido se crea/reanuda aquí mismo,
    // dentro de la cadena del toque, para que el tintineo de
    // compra confirmada pueda sonar cuando el éxito llegue,
    // segundos después (el armado global también lo hace con
    // cualquier toque; esto es la garantía directa en el botón).
    unlockKitchenAudio();
    // Disponibilidad fresca ANTES de pagar: si algo del carrito se
    // agotó en esta sucursal desde que se armó (una guarnición, una
    // carne o el platillo completo), el pago se detiene y el
    // cliente elige otra opción en el propio carrito. El servidor
    // lo vuelve a exigir al crear el pedido (priceLine rechaza la
    // opción agotada), así que esto es la versión amable de esa
    // misma regla. Sin conexión, el chequeo se salta y manda el
    // servidor.
    if (cart.length > 0) {
      try {
        const fresh = await queryClient.fetchQuery({
          queryKey: ["menu"],
          queryFn: () => api.getMenu({}),
          staleTime: 0,
        });
        const freshMenu = (fresh.items ?? [])
          .filter(
            (item) =>
              item.available &&
              !item.unavailableBranches.includes(branch) &&
              !(item.autoDisabledBranches ?? []).includes(branch),
          )
          .map((item) =>
            toMenuEntry(item, branch, priceModeForFulfillment(fulfillment)),
          );
        freshMenuRef.current = freshMenu;
        const problems = computeCartProblems(cart, freshMenu);
        setCartProblems(problems);
        if (problems.length > 0) {
          setCartMessage(
            t(
              "Algo de tu carrito se acaba de agotar en esta sucursal. Elige otra opción para continuar.",
            ),
          );
          jumpToCheckoutAnchor(CHECKOUT_ANCHORS.problems);
          return;
        }
      } catch {
        // Sin conexión para refrescar el menú: se sigue y el
        // servidor valida la disponibilidad al crear el pedido.
      }
    }
    if (createOrder.isPending || startCardPayment.isPending || payWithSavedCard.isPending || startEmbeddedCardPayment.isPending || confirmEmbeddedCardPayment.isPending || (cart.length === 0 && marketCart.length === 0)) return;
    const isDelivery = fulfillment === "entrega";
    // Estado de la sucursal según el portal: en pausa o desactivada no
    // recibe pedidos; hoy cerrada tampoco; y fuera de horario solo
    // salen pedidos programados (recogida o entrega) a una hora dentro
    // del horario. El servidor valida lo mismo.
    // Validaciones del formulario: se revisan TODAS antes de
    // volver, para poder llevar al cliente al PRIMER campo que
    // falta EN EL ORDEN DE LA PÁGINA (la dirección va arriba del
    // nombre, aunque aquí se revise después). El aviso que se
    // muestra sigue siendo el de la primera validación que falla
    // en el orden de siempre: sucursal, nombre/teléfono, dirección.
    let firstBlockMessage: string | null = null;
    const failedAnchors: string[] = [];
    const noteBlock = (message: string, anchor: string) => {
      if (firstBlockMessage === null) firstBlockMessage = message;
      failedAnchors.push(anchor);
    };
    if (branchStatus) {
      const hoursText = t(" (hoy abre {open}–{close})", {
        open: branchStatus.today.open,
        close: branchStatus.today.close,
      });
      if (branchStatus.state === "pausada") {
        noteBlock(
          t("Esta sucursal está cerrada por el momento. Elige otra sucursal o vuelve más tarde."),
          CHECKOUT_ANCHORS.fulfillment,
        );
      }
      if (branchStatus.state === "desactivada") {
        noteBlock(
          t("Esta sucursal está desactivada y no está recibiendo pedidos. Elige otra sucursal."),
          CHECKOUT_ANCHORS.fulfillment,
        );
      }
      if (branchStatus.today.closed) {
        noteBlock(
          t("Hoy esta sucursal está cerrada. Elige otra sucursal o vuelve otro día."),
          CHECKOUT_ANCHORS.fulfillment,
        );
      }
      if (branchStatus.state === "fuera-de-horario") {
        if (isDelivery) {
          if (pickupTime === PICKUP_ASAP) {
            noteBlock(
              t("Esta sucursal está fuera de su horario ahora{hours} y no puede preparar tu entrega. Elige otra sucursal o vuelve dentro del horario.", {
                hours: hoursText,
              }),
              CHECKOUT_ANCHORS.time,
            );
          }
        } else if (pickupTime === PICKUP_ASAP) {
          noteBlock(
            t("Esta sucursal está fuera de su horario ahora{hours}. Elige una hora de recogida dentro del horario.", {
              hours: hoursText,
            }),
            CHECKOUT_ANCHORS.time,
          );
        }
      }
    }
    const cleanName = name.trim();
    const digits = phone.replace(/[^0-9]/g, "");
    const phoneOk = isValidPhoneValue(phone);
    const newFieldErrors: {
      name?: string;
      phone?: string;
      address?: string;
    } = {};
    if (!cleanName || !phoneOk) {
      // Error junto a cada campo que falta, además del aviso general.
      newFieldErrors.name = !cleanName
        ? t("Escribe tu nombre.")
        : undefined;
      newFieldErrors.phone = !phoneOk
        ? t("Escribe un teléfono válido con su código de país.")
        : undefined;
      noteBlock(
        t("Escribe un nombre y un teléfono válido con su código de país."),
        !cleanName ? CHECKOUT_ANCHORS.name : CHECKOUT_ANCHORS.phone,
      );
    }
    if (isDelivery && !activeQuote) {
      if (!deliveryAddress.trim() || !deliveryPostal.trim()) {
        newFieldErrors.address = t(
          "Escribe tu dirección de entrega y tu código postal: el costo de envío se calcula solo.",
        );
      }
      noteBlock(
        currentQuoteError ??
          (quoteBusy
            ? t("Espera un momento: el costo de envío se está calculando.")
            : t("Escribe tu dirección de entrega y tu código postal: el costo de envío se calcula solo.")),
        !deliveryAddress.trim()
          ? CHECKOUT_ANCHORS.address
          : CHECKOUT_ANCHORS.postal,
      );
    }
    if (firstBlockMessage !== null) {
      if (
        newFieldErrors.name !== undefined ||
        newFieldErrors.phone !== undefined ||
        newFieldErrors.address !== undefined
      ) {
        setCartFieldErrors(newFieldErrors);
      }
      setCartMessage(firstBlockMessage);
      const target = firstCheckoutAnchorInPageOrder(failedAnchors);
      if (target) jumpToCheckoutAnchor(target);
      return;
    }
    const details = {
      items: cart,
      branch,
      name: cleanName,
      phone: digits,
      // La hora programada viaja igual en recogida (la hora a la que
      // el cliente pasa por su pedido) y en entrega (la hora a la que
      // quiere que llegue a su domicilio).
      pickupTime,
      tipPercent,
      fulfillment,
      // Modo de entrega elegido (solo aplica en entrega; con hora
      // programada el servidor solo acepta el básico).
      deliveryMode: isDelivery ? deliveryMode : "basico",
      deliveryAddress: isDelivery ? deliveryAddress.trim() : undefined,
      deliveryPostalCode: isDelivery
        ? deliveryPostal.trim().toUpperCase()
        : undefined,
      deliveryUnit: isDelivery ? deliveryUnit.trim() || undefined : undefined,
      deliveryHandoff,
      deliveryAccessCode: isDelivery
        ? deliveryAccessCode.trim() || undefined
        : undefined,
      deliveryNotes: isDelivery
        ? deliveryNotes.trim() || undefined
        : undefined,
      // Cupón de Marketing aplicado en el carrito: viaja solo el
      // código; el servidor lo valida y calcula el descuento. El
      // cupón SOLO descuenta platillos: en un pedido solo del
      // Market no viaja (el Market no entra a cupones en esta
      // versión).
      couponCode: cart.length > 0 ? appliedPromo?.code : undefined,
      // Productos de Mariachi Market del carrito único (fusión):
      // viajan producto y cantidad; el servidor cotiza precio,
      // clase fiscal y existencia desde su catálogo.
      marketItems:
        marketCart.length > 0
          ? marketCart.map((line) => ({
              productId: line.productId,
              qty: line.qty,
            }))
          : undefined,
      // Crédito Mariachi elegido (solo cuentas con saldo): viaja
      // el monto que el cliente pidió usar; el servidor lo recorta
      // a su disponible real y a lo útil del pedido.
      creditToUse: creditRequestedApp > 0 ? creditRequestedApp : undefined,
      // El idioma elegido: los SMS y la página de pago salen en él.
      lang,
    };
    const signature = checkoutSignature(details);
    // La misma firma dentro de su vigencia reutiliza la clave —
    // venga de esta sesión, de una recarga o del regreso de
    // Stripe — y el servidor devuelve el pedido que ya existe en
    // vez de crear un duplicado. Otra firma (otro carrito) o una
    // clave vencida parten con clave nueva.
    const reusable =
      requestKey?.signature === signature &&
      Date.now() - requestKey.savedAt <= CHECKOUT_KEY_TTL_MS
        ? requestKey
        : null;
    const key = reusable ? reusable.key : newKey();
    if (!reusable) {
      const fresh = { signature, key, savedAt: Date.now() };
      setRequestKey(fresh);
      // También directo al almacenamiento, sin esperar al efecto:
      // el salto a Stripe puede pasar antes del siguiente pintado.
      persistCheckoutRequestKey(fresh);
    }
    // Con la sesión abierta viaja también su token: el servidor
    // liga el pedido a la cuenta dueña del token aunque la clave
    // de perfil de este teléfono sea otra (historial garantizado).
    const args = {
      key,
      ...details,
      accountToken: accountToken ?? undefined,
    };
    // Resumen congelado para la pantalla «Haciendo tu pedido…»:
    // se arma con el carrito y el formulario TAL como se envían,
    // antes de despachar, porque el éxito limpia el carrito detrás
    // de la pantalla. La línea de pago refleja el camino elegido.
    const flowCard = selectedCardId
      ? walletCards.find((card) => card.id === selectedCardId)
      : undefined;
    const flowSummary: OrderFlowSummary = {
      placeLine: isDelivery
        ? deliveryAddress.trim()
        : shortBranchName(branch),
      placeNote: isDelivery
        ? deliveryNotes.trim() || null
        : t("Recogida en sucursal"),
      timeLine:
        pickupTime === PICKUP_ASAP
          ? t("Lo antes posible")
          : t("Hoy a las {time}", { time: pickupTime }),
      items: [
        ...cart.slice(0, 3).map((line) => ({
          count: line.count,
          name: tx(menu[line.product]?.name ?? ""),
        })),
        ...marketCart
          .slice(0, Math.max(0, 3 - cart.length))
          .map((line) => ({ count: line.qty, name: line.name })),
      ],
      extraCount: Math.max(0, cart.length + marketCart.length - 3),
      payLine:
        isDelivery || payMethod === "tarjeta"
          ? flowCard
            ? `${cardBrandLabel(flowCard.brand)} •••• ${flowCard.last4}`
            : t("Tarjeta")
          : t("Paga al recoger"),
    };
    // Si el crédito cubre todo el pedido, el servidor lo nace
    // «pagado» sin abrir ningún cobro en cualquiera de estos
    // caminos (no hay cargos de $0 en Stripe).
    // Entrega = solo tarjeta, aunque el estado dijera otra cosa; el
    // servidor además rechaza entregas sin pago en línea.
    if (isDelivery || payMethod === "tarjeta") {
      // Con una tarjeta guardada elegida, el cobro va directo a su
      // billetera sin salir de la app; con «Otra tarjeta» (o sin
      // billetera), la página de Stripe de siempre, a nombre de su
      // perfil para que le ofrezca sus tarjetas guardadas.
      if (selectedCardId) {
        beginOrderFlow(flowSummary);
        payWithSavedCard.mutate({
          ...args,
          profileKey,
          paymentMethodId: selectedCardId,
        });
      } else if (embeddedAvailable && embeddedPayRef.current) {
        // Pago incrustado: el formulario del panel confirma el
        // cargo sin salir de la app. Los datos del pedido viajan al
        // creador del intento; si el formulario falla, quedan
        // guardados para la salida de respaldo (la página de
        // Stripe con el mismo pedido).
        lastCardArgsRef.current = { ...args, profileKey };
        beginOrderFlow(flowSummary);
        const payEmbedded = embeddedPayRef.current;
        void payEmbedded(async () => {
          const data = await startEmbeddedCardPayment.mutateAsync({
            ...args,
            profileKey,
            saveCard,
          });
          return { clientSecret: data.clientSecret };
        });
      } else {
        beginOrderFlow(flowSummary);
        startCardPayment.mutate({ ...args, profileKey });
      }
    } else {
      beginOrderFlow(flowSummary);
      createOrder.mutate({ ...args, profileKey });
    }
  };

  const searching = query.trim().length > 0;
  const visibleProducts = menu.map((entry, index) => ({ entry, index })).filter(
    ({ entry }) => {
      if (searching) {
        const q = simplify(query);
        return (
          simplify(entry.name).includes(q) ||
          (entry.categories ?? [entry.category]).some((name) =>
            simplify(name).includes(q),
          )
        );
      }
      // El platillo se pinta en CADA sección suya (membresías).
      return (entry.categories ?? [entry.category]).includes(category);
    },
  );

  // «Los favoritos» de Inicio, estilo las apps grandes de delivery:
  // los platillos que el dueño destacó en Marketing; si no destacó
  // ninguno, los favoritos de siempre que se vendan en esta sucursal.
  // El índice es el del menú de la sucursal (el que usa openDish).
  const popularPicks = useMemo(() => {
    const keys =
      content && content.popularKeys.length > 0
        ? content.popularKeys
        : ["tacos", "5-quesabirrias-bebida", "pozole-de-puerco", "huarache"];
    const picks: { item: MenuItemData; index: number }[] = [];
    for (const key of keys) {
      const index = availableItems.findIndex((item) => item.key === key);
      const item = index >= 0 ? availableItems[index] : undefined;
      if (item) picks.push({ item, index });
    }
    return picks.slice(0, 6);
  }, [availableItems, content]);
  // El platillo de la tarjeta héroe de Inicio: el pozole del
  // catálogo real de esta sucursal (la casa es una pozolería);
  // si aquí no se vende pozole, el primer favorito del dueño;
  // si tampoco hay, la héroe no sale. El índice es el del menú
  // de la sucursal (el que usa openDish).
  const heroPick = useMemo(() => {
    const pozoleIndex = availableItems.findIndex(
      (_item, i) => menu[i]?.kind === "pozole",
    );
    if (pozoleIndex >= 0) {
      const item = availableItems[pozoleIndex];
      if (item) return { item, index: pozoleIndex };
    }
    return popularPicks[0] ?? null;
  }, [availableItems, menu, popularPicks]);
  // Cupón 2×1 vigente de un platillo, para anunciarlo en su tarjeta.
  const bogoPromoFor = (itemKey: string): PublicPromotionData | null =>
    content?.promotions.find(
      (promo) => promo.kind === PROMO_KIND_BOGO && promo.itemKey === itemKey,
    ) ?? null;
  // Promoción de porcentaje vigente que cubre un platillo: sin
  // platillos elegidos cubre todo el menú; con platillos elegidos,
  // solo esos. Si varias lo cubren, manda la de mayor descuento.
  // Con ella el platillo muestra su precio ya rebajado en el menú,
  // en «Los favoritos» y en el constructor, como en las apps
  // grandes: el descuento se ve en el platillo, no solo al pagar.
  const percentPromoFor = (itemKey: string): PublicPromotionData | null => {
    const covering = (content?.promotions ?? []).filter(
      (promo) =>
        promo.kind === PROMO_KIND_PERCENT &&
        promo.percent > 0 &&
        (promo.itemKeys.length === 0 || promo.itemKeys.includes(itemKey)),
    );
    covering.sort((a, b) => b.percent - a.percent);
    return covering[0] ?? null;
  };
  // Abre la hoja de compartir para un platillo del menú de la
  // sucursal: la recomendación lleva el nombre, la descripción y el
  // precio (el mínimo, con «Desde», cuando hay presentaciones).
  const shareDishFor = (item: MenuItemData, index: number) => {
    const entry = menu[index];
    if (!entry) return;
    const prices = Object.values(entry.variants);
    const minPrice = Math.min(...prices);
    openShare({
      name: tx(item.name),
      description: tx(
        item.description ||
          describeDish(entry, Object.keys(entry.variants)[0] ?? ""),
      ),
      priceText:
        prices.length > 1
          ? t("Desde {price}", { price: money(minPrice) })
          : money(minPrice),
    });
  };
  // «Mis favoritos» del cliente: sus platillos guardados con «Me
  // encanta» que se venden en la sucursal elegida, en el orden en
  // que los guardó. El índice es el del menú de la sucursal (el que
  // usa openDish).
  const myFavorites = useMemo(() => {
    const picks: { item: MenuItemData; index: number }[] = [];
    for (const key of favoriteKeys) {
      const index = availableItems.findIndex((item) => item.key === key);
      const item = index >= 0 ? availableItems[index] : undefined;
      if (item) picks.push({ item, index });
    }
    return picks;
  }, [favoriteKeys, availableItems]);
  const allNavItems: { value: View; label: string; icon: ReactNode }[] = [
    {
      value: "menu",
      label: "Inicio",
      icon: (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5.5 9.5V21h13V9.5" />
          <path d="M9.5 21v-6h5v6" />
        </svg>
      ),
    },
    {
      value: "market",
      label: "Market",
      icon: (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7l1.2-3.5h13.6L20 7a2.8 2.8 0 0 1-5.3 1.2A2.9 2.9 0 0 1 12 9.5a2.9 2.9 0 0 1-2.7-1.3A2.8 2.8 0 0 1 4 7z" />
          <path d="M5.5 10.5V20h13v-9.5" />
          <path d="M8.5 15.5h7" />
        </svg>
      ),
    },
    {
      value: "pedido",
      label: "Pedidos",
      icon: (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21z" />
          <path d="M9 8h6M9 12h6" />
        </svg>
      ),
    },
    {
      value: "cocina",
      label: "Cocina",
      icon: (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 13.5A5 5 0 0 1 12 3a5 5 0 0 1 5 10.5" />
          <path d="M3 17.5h18M4 21h16" />
        </svg>
      ),
    },
    {
      value: "portal",
      label: "Portal",
      icon: (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7l1.2-3.5h13.6L20 7a2.8 2.8 0 0 1-5.3 1.2A2.9 2.9 0 0 1 12 9.5a2.9 2.9 0 0 1-2.7-1.3A2.8 2.8 0 0 1 4 7z" />
          <path d="M5.5 10.5V20h13v-9.5" />
          <path d="M9.5 20v-5h5v5" />
        </svg>
      ),
    },
    {
      value: "repartidor",
      label: "Repartidor",
      icon: (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="5.5" cy="17" r="3.5" />
          <circle cx="18.5" cy="17" r="3.5" />
          <path d="M5.5 17L9 9h6l3.5 8" />
          <path d="M9 9L7.5 5.5H5" />
          <path d="M12.5 5.5h3L18.5 17" />
          <path d="M9 9h6.5" />
        </svg>
      ),
    },
  ];
  // Separación cliente / personal: la barra del cliente trae solo
  // Inicio y Pedidos. Cocina, Portal y Repartidor se suman SOLO en
  // un dispositivo con sesión del personal vigente para esa área
  // (ver la presencia calculada arriba): para cualquier cliente o
  // invitado, esas pestañas sencillamente no existen.
  const navItems = allNavItems.filter((item) => {
    // Mariachi Market (Etapa 7): la pestaña existe para el cliente
    // solo con el flag encendido; el personal la ve siempre (entra
    // en vista previa con su sesión).
    if (item.value === "market")
      return content?.marketEnabled === true || staffRoles.size > 0;
    if (item.value === "cocina") return canCocina;
    if (item.value === "portal") return canPortal;
    if (item.value === "repartidor") return canRepartidor;
    return true;
  });

  // Grupo flotante inferior: la pastilla roja del total se ve con
  // las mismas condiciones con las que antes salía la barra «Ver
  // el carrito» (hay artículos, ni el carrito ni la ficha están
  // abiertos). La etiqueta de cada sección se achica al crecer la
  // pastilla (con las tres áreas del personal, «Repartidor» solo
  // cabe en letra pequeña) y, si además la pastilla del total está
  // presente, las etiquetas se retiran salvo la de la sección
  // activa: quedan los iconos, que es lo que el ojo reconoce.
  const cartTotalVisible = cartQuantity > 0 && !cartOpen && !draft;
  // El total de la pastilla de la bolsa: el del restaurante con
  // la regla de siempre MÁS la parte Market con la suya (un solo
  // total del carrito único).
  const bagTotalCents =
    orderTotals(
      cartSubtotal,
      0,
      selectedDeliveryFee,
      0,
      0,
      selectedExpress,
    ).total +
    marketTotals.subtotal +
    marketTotals.tps +
    marketTotals.tvq;
  const compactNavLabels = navItems.length >= 4 && cartTotalVisible;
  const navLabelSizeClass =
    navItems.length >= 5
      ? "text-[9px]"
      : navItems.length === 4
        ? "text-[10px]"
        : "text-[11px]";

  // La pantalla «Ahora sirviendo» (la TV del restaurante) vive
  // sola, a pantalla completa y sin la cáscara de la tienda: ni
  // encabezado, ni barra de navegación, ni vigilante del
  // repartidor. Solo códigos, en grande.
  if (view === "pantalla") {
    return (
      <LangContext.Provider value={L}>
        <Suspense fallback={null}>
          <ServingBoardArea />
        </Suspense>
      </LangContext.Provider>
    );
  }

  return (
    <LangContext.Provider value={L}>
    <div
      data-sheet-settled={swipe.settled ? "" : undefined}
      className="min-h-screen bg-[var(--bg)] font-[family-name:var(--font-sans)] text-[var(--text)]"
    >
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div
        className={
          "mx-auto w-full px-4 pb-40 " +
          (view === "cocina" ? "max-w-6xl" : "max-w-3xl")
        }
      >
        {/* El encabezado común de las dos superficies: no se clona ni
            viaja con la hoja del gesto. Va opaco, a todo lo ancho y
            por encima de ella, para que el contenido entrante que
            asoma por arriba (cuando la otra superficie quedó a otra
            profundidad) quede detrás y nunca se le encima. No es
            una barra permanente: en scroll normal se va como hoy. */}
        {/* El área del repartidor NO hereda esta cabecera (decisión
            de Brian, 2026-12-17: «sin cabecera de cliente»): abrirla
            enseñaba la tienda — recogida o entrega, sucursal, chip
            de cocina y «Pon tu ubicación» — y en la primera pantalla
            de su iPhone no se veía ni un solo pedido. Esa área trae
            la suya, con su saludo y su punto de avisos. Es la única
            vista que se sale: Cocina, Portal y la tienda conservan
            esta cabecera exactamente como estaba, y el gesto
            Inicio ↔ Market solo vive en esas dos superficies, así
            que su referencia al encabezado simplemente queda vacía
            mientras el repartidor mira lo suyo. */}
        {view !== "repartidor" ? (
        <header
          ref={swipe.headerRef}
          className="relative z-20 -mx-4 bg-[var(--bg)] px-4 pt-4"
        >
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Selector real de recogida o entrega: antes era solo una
                etiqueta que parecía botón y al tocarla no pasaba nada;
                ahora cambia el modo del pedido igual que el selector
                del carrito. Todo vive en UN solo renglón, como pidió el
                dueño: selector y pastilla de idioma (el perfil y el
                carrito bajaron al grupo flotante inferior). Para que en francés («À récupérer» /
                «Livraison») nada se corte en pantallas de 360 px, la
                letra del selector y del idioma va un poco más chica y
                los rellenos más justos; el selector se reparte el
                espacio sobrante (flex-1) a mitades iguales y lo demás
                no se encoge. Desde sm el resto se agrupa a la derecha
                (ml-auto en el idioma). */}
            <div
              role="group"
              aria-label={t("Entrega o recogida")}
              className="flex min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--space-surface-alt)] text-[12.5px] font-semibold sm:flex-none sm:text-sm"
            >
              {localMode ? (
                <>
                  {/* Modo local (entró por el QR del restaurante):
                      la elección es «Comer aquí» o «Para llevar»;
                      la entrega a domicilio no existe, el cliente
                      ya está en la sucursal. */}
                  <button
                    type="button"
                    aria-pressed={fulfillment === "sala"}
                    onClick={() => chooseFulfillment("sala")}
                    className={
                      "min-h-9 min-w-0 flex-1 whitespace-nowrap px-1.5 sm:flex-none sm:px-4 " +
                      (fulfillment === "sala"
                        ? "bg-black text-white"
                        : "text-[var(--dim)]")
                    }
                  >
                    {t("Comer aquí")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={fulfillment === "recoger"}
                    onClick={() => chooseFulfillment("recoger")}
                    className={
                      "min-h-9 min-w-0 flex-1 whitespace-nowrap px-1.5 sm:flex-none sm:px-4 " +
                      (fulfillment === "recoger"
                        ? "bg-black text-white"
                        : "text-[var(--dim)]")
                    }
                  >
                    {t("Para llevar")}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    aria-pressed={fulfillment === "recoger"}
                    onClick={() => chooseFulfillment("recoger")}
                    className={
                      "min-h-9 min-w-0 flex-1 whitespace-nowrap px-1.5 sm:flex-none sm:px-4 " +
                      (fulfillment === "recoger"
                        ? "bg-black text-white"
                        : "text-[var(--dim)]")
                    }
                  >
                    {t("Recoger")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={fulfillment === "entrega"}
                    onClick={() => chooseFulfillment("entrega")}
                    className={
                      "min-h-9 min-w-0 flex-1 whitespace-nowrap px-1.5 sm:flex-none sm:px-4 " +
                      (fulfillment === "entrega"
                        ? "bg-black text-white"
                        : "text-[var(--dim)]")
                    }
                  >
                    {t("Entrega")}
                  </button>
                </>
              )}
            </div>
            <div
              role="group"
              aria-label={t("Idioma")}
              className="flex shrink-0 overflow-hidden rounded-full bg-[var(--space-surface-alt)] text-xs font-bold sm:ml-auto"
            >
              {(["fr", "en", "es"] as Lang[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={lang === option}
                  onClick={() => changeLang(option)}
                  className={
                    "min-h-9 px-1 uppercase sm:px-2.5 " +
                    (lang === option
                      ? "bg-black text-white"
                      : "text-[var(--dim)]")
                  }
                >
                  {option}
                </button>
              ))}
            </div>
            <p className="hidden text-sm font-semibold sm:block">
              El Mariachi <span className="font-normal text-[var(--dim)]">· Montréal</span>
            </p>
            {/* El Perfil y el carrito ya NO viven en este renglón:
                bajaron al grupo flotante inferior (el círculo de
                perfil a la izquierda y el de la bolsa a la derecha
                de la pastilla de navegación, estilo Uber Eats). El
                renglón conserva solo el selector de recogida o
                entrega, la pastilla de idioma y el nombre; sin los
                dos iconos sobra aire y nada se aprieta en francés
                a 360 px. */}
          </div>
          {/* Sucursal y vitrina del crédito en UN solo renglón:
              comparten la fila (la sucursal a la izquierda, la
              pastilla a la derecha) para aprovechar el ancho y que
              el logotipo no baje tanto. El selector muestra el
              nombre CORTO de la sucursal (jamás se envuelve ni se
              corta) con su pin y la flecha pegada al texto. El chip
              del tiempo de cocina ya NO vive en este bloque: bajó a
              su propio renglón bajo esta fila, porque la pastilla
              del Crédito se le encimaba. La dirección completa vive
              en la hoja de sucursales. */}
          <div className="mt-3 flex items-center justify-between gap-x-3">
            <div className="min-w-0 shrink">
              <label htmlFor="branch" className="sr-only">
                {t("Sucursal")}
              </label>
              <div className="relative max-w-full rounded-lg focus-within:ring-2 focus-within:ring-black/30">
                {/* El nombre visible se pinta aparte porque el texto
                    de un <select> cerrado no puede envolverse: el
                    navegador lo recorta. El select nativo va
                    invisible encima de todo el bloque y sigue siendo
                    el control real (abre el selector del sistema,
                    conserva su etiqueta y su foco). */}
                <span aria-hidden="true" className="block whitespace-nowrap py-0.5">
                  <span className="flex items-center gap-1">
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 21s-7-5.4-7-11a7 7 0 0 1 14 0c0 5.6-7 11-7 11z" />
                      <circle cx="12" cy="10" r="2.6" />
                    </svg>
                    <span data-branch-name="1" className="text-[15px] font-bold leading-tight">
                      {shortBranchName(branch)}
                    </span>
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-[var(--dim)]" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </span>
                </span>
                <select
                  id="branch"
                  value={branch}
                  onChange={(event) => {
                    changeBranch(event.target.value as Branch);
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
                >
                  {BRANCHES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {/* La vitrina del Crédito Mariachi, junto a la sucursal:
                con sesión, la pastilla roja (abre la pantalla del
                crédito): con el disponible si ya ganó alguna vez, o
                la invitación «Gana 3%» si nunca ha ganado — un $0.00
                sin historia no motiva a nadie — y celebra con pulso
                e insignia «+$X.XX» cuando el 3% cae con la app
                abierta. Sin sesión, el anuncio que invita a crear la
                cuenta. Mientras el saldo carga la primera vez no se
                pinta nada: jamás un $0.00 falso ni el anuncio de
                invitado para quien sí tiene cuenta. */}
            {view === "menu" || view === "pedido" || view === "perfil" || view === "market" ? (
              headerCredit ? (
                <button
                  type="button"
                  onClick={() => openCredit(view)}
                  aria-label={t("Ver mi Crédito Mariachi")}
                  className={
                    "relative ml-auto flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] py-2 pl-3 pr-2.5 text-[13px] font-bold text-white shadow-sm" +
                    (creditCelebration ? " credit-chip-celebrate" : "")
                  }
                >
                  <CreditCoinGlyph className="h-5 w-5" />
                  <span className="whitespace-nowrap tabular-nums">
                    {t("Crédito")} ·{" "}
                    {headerCreditEarnedTotal === 0
                      ? t("Gana 3%")
                      : money(Math.max(0, headerCredit.available))}
                  </span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                  {creditCelebration ? (
                    <span
                      key={creditCelebration.seq}
                      aria-hidden="true"
                      className="credit-earn-badge pointer-events-none absolute -top-3.5 right-1 rounded-full bg-white px-2 py-0.5 text-xs font-bold tabular-nums text-[var(--accent)] shadow-md"
                    >
                      +{money(creditCelebration.amount)}
                    </span>
                  ) : null}
                </button>
              ) : accountToken == null || headerCreditQuery.isSuccess ? (
                <button
                  type="button"
                  onClick={() => {
                    setView("perfil");
                    window.setTimeout(() => {
                      document
                        .getElementById("perfil-cuenta")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 350);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-1 rounded-full border border-[var(--accent)] bg-[var(--surface)] px-3 py-2 text-[13px] font-bold text-[var(--accent)]"
                >
                  <span className="min-w-0 text-center leading-snug">
                    {t("Gana 3% en cada pedido")} · {t("Crea tu cuenta")}
                  </span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </button>
              ) : null
            ) : null}
          </div>
          {/* El chip del tiempo real de cocina en su PROPIO
              renglón, a ancho completo, debajo de la fila de la
              sucursal y el Crédito: cuando vivía dentro del bloque
              de la sucursal, la pastilla del Crédito se le encimaba
              en pantallas de teléfono y tapaba los minutos
              (captura de Brian, 2026-12-13). Mismo chip y misma
              nota de siempre, solo cambia el renglón. */}
          {homeEstimate ? (
            <div className="mt-2">
              {homeEstimate.kind === "chip" ? (
                <span
                  data-branch-note="1"
                  data-kitchen-state={homeEstimate.estado.key}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold leading-tight text-[var(--text)]"
                >
                  <span
                    data-chip-dot="1"
                    aria-hidden="true"
                    className="h-[9px] w-[9px] shrink-0 rounded-full"
                    style={{ backgroundColor: homeEstimate.estado.dot }}
                  />
                  <span>{homeEstimate.estado.label}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {homeEstimate.prefix}{" "}
                    <span data-chip-minutes="1" className="font-bold text-[var(--accent)]">
                      {homeEstimate.minutesText}
                    </span>
                  </span>
                </span>
              ) : (
                <span data-branch-note="1" className="mt-0.5 block pl-[22px] text-xs font-semibold leading-tight text-[var(--accent)]">
                  {homeEstimate.text}
                </span>
              )}
            </div>
          ) : null}
          {/* Ubicación del cliente: al tocarla se abre la hoja de
              «Direcciones»; al fijar su ubicación, la app cambia
              sola a la sucursal más cercana. */}
          <button
            type="button"
            onClick={() => {
              setLocError("");
              setLocationOpen(true);
            }}
            aria-label={t("Poner tu ubicación y cambiar a tu sucursal más cercana")}
            className="mt-2 flex w-full items-center gap-2.5 text-left"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[#a31621]" fill="currentColor" stroke="none">
              <path d="M12 22s-7-5.8-7-11a7 7 0 0 1 14 0c0 5.2-7 11-7 11z" />
              <circle cx="12" cy="11" r="2.6" fill="#fff" />
            </svg>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">
                {myLocation
                  ? myLocation.source === "gps"
                    ? t("Mi ubicación actual")
                    : myLocation.streetAddress || myLocation.label
                  : t("Pon tu ubicación")}
              </span>
              <span className="block truncate text-xs text-[var(--dim)]">
                {myLocation && myNearest
                  ? t("Tu sucursal más cercana: {branch} · a {km} km", {
                      branch: myNearest.branch,
                      km: formatKm(myNearest.km),
                    })
                  : t("Te cambiamos solo a tu sucursal más cercana")}
              </span>
            </span>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-[var(--dim)]" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </header>
        ) : null}

        {/* La hoja continua Inicio ↔ Market. La ventana recorta a lo
            ancho con overflow-x: clip (en theme.css), que a
            diferencia de hidden no crea contenedor de scroll y por
            eso los buscadores sticky de cada superficie se siguen
            pegando a la página. Dentro, los paneles van pegados por
            su borde — mismo ancho, mismo origen vertical, Inicio a
            la izquierda y Market a la derecha — y un único
            translateX mueve la hoja 1:1 con el dedo.

            La superficie activa es la única que vive en el flujo, y
            por eso manda ella sola el alto de la página, el scroll y
            los sticky, igual que cuando era la única montada. La otra
            se calienta en tiempo ocioso y espera estacionada fuera
            del flujo, a un ancho exacto del lado que le toca —
            Inicio a la izquierda, Market a la derecha, bordes pegados
            al píxel —, inerte y fuera de los lectores. Así el gesto
            no paga ningún montaje, que era el tirón que Brian sentía
            (la medición va en market-gesto.tsx), y al asentarse las
            dos solo intercambian su sitio. Sin Market no se calienta
            nada: el candado de la pestaña también cubre esto. */}
        {view === "menu" || view === "market" ? (
          <div className="surface-viewport -mx-4">
            <div
              ref={swipe.sheetRef}
              data-surface-sheet=""
              className={
                "relative flex items-stretch" +
                (marketAvailable ? " surface-sheet-gesture" : "")
              }
              {...swipe.sheetHandlers}
            >
        {view === "menu" || (swipe.warmed && marketAvailable) ? (
          <div
            data-surface="menu"
            aria-hidden={view !== "menu" || undefined}
            inert={view !== "menu" || undefined}
            className={
              "surface-panel" +
              (view !== "menu" ? " surface-panel-parked" : "")
            }
          >
            <div>
          <main className="customer-main">
            {/* Encabezado de marca estilo app internacional: el
                saludo, el logotipo grande de la empresa (el que el
                dueño entregó para la app; si sube otro en Marketing,
                ese manda) y la línea de la casa bajo el logotipo. */}
            <div className="pt-1 text-center">
              <p className="text-sm font-semibold text-[var(--dim)]">
                {homeGreeting || t("¡Hola! ¿Qué se te antoja hoy?")}
              </p>
              <img
                src={content?.logoUrl ?? logoImg}
                alt={t("Logotipo de El Mariachi")}
                className="mx-auto mt-2 h-16 w-auto max-w-[88%] object-contain sm:h-20"
              />
              <p className="mt-1.5 text-xs font-bold uppercase tracking-[0.24em] text-[#a31621]">
                Livraison • Delivery
              </p>
            </div>
            {/* La pista casi invisible a la tienda: justo debajo del
                logotipo, antes de los avisos y del buscador. Solo
                existe con el Market habilitado para quien mira; el
                gesto vive en la superficie entera y tocarla hace el
                mismo viaje rápido. */}
            {marketAvailable ? (
              <SurfaceHint
                direction="to-market"
                label={t("Visita nuestra tienda")}
                onNavigate={() => swipe.navigateAnimated("to-market")}
              />
            ) : null}
            {menuNotice ? (
              <p
                role="status"
                className="mt-4 flex items-start justify-between gap-3 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]"
              >
                <span>{menuNotice}</span>
                <button
                  type="button"
                  onClick={() => setMenuNotice("")}
                  aria-label={t("Cerrar el aviso")}
                  className="shrink-0 font-bold"
                >
                  ✕
                </button>
              </p>
            ) : null}
            {/* Invitación de un amigo: el visitante que llegó por el
                enlace ve quién lo invitó y el camino a su cuenta; la
                cuenta que ya existía ve el aviso de que la invitación
                es solo para clientes nuevos. */}
            {!accountToken && pendingInviteCode ? (
              <InviteLandingBanner
                code={pendingInviteCode}
                onCreateAccount={() => openRegister("menu")}
                onInvalid={() => {
                  clearPendingInviteCode();
                  setPendingInviteCode("");
                }}
              />
            ) : null}
            {invitaExistingNotice ? (
              <p
                role="status"
                className="mt-4 flex items-start justify-between gap-3 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]"
              >
                <span>
                  {t(
                    "Este enlace de invitación es para clientes nuevos: tu cuenta ya existe, así que no se aplicó ninguna invitación.",
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setInvitaExistingNotice(false)}
                  aria-label={t("Cerrar el aviso")}
                  className="shrink-0 font-bold"
                >
                  ✕
                </button>
              </p>
            ) : null}
            {/* El aviso de ubicación ya NO vive aquí en flujo (era
                un letrero verde fijo que había que quitar con un
                tache): ahora es el toast flotante LocationToast,
                junto a la navegación inferior, que se desvanece
                solo. La hoja de «Direcciones» conserva su propia
                línea de estado con el mismo texto. */}
            {branchNotice ? (
              <p
                role="status"
                className={
                  "mt-4 rounded-lg px-4 py-3 text-sm font-semibold " +
                  (branchStatus?.state === "fuera-de-horario"
                    ? "bg-[#fdf3e3] text-[#8a5a00]"
                    : "bg-[#fdecea] text-[#a31621]")
                }
              >
                {branchNotice}{" "}
                {branchStatus?.state === "fuera-de-horario" &&
                !branchStatus.today.closed
                  ? t("Puedes programar tu recogida o tu entrega dentro del horario.")
                  : branchStatus?.today.closed &&
                      (branchSettingsQuery.data?.branches ?? []).length > 0 &&
                      (branchSettingsQuery.data?.branches ?? []).every(
                        (settings) => branchStatusAt(settings).today.closed,
                      )
                    ? t("Las tres sucursales cierran hoy; vuelve otro día.")
                    : t("Prueba con otra sucursal.")}
              </p>
            ) : null}
            <SpecialHoursNotice settings={currentBranchSettings} />
            {menuQuery.isError ? (
              <p className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#a31621]" role="alert">
                {t("No se pudo cargar el menú.")}{" "}
                <button type="button" className="underline" onClick={() => void menuQuery.refetch()}>
                  {t("Reintentar")}
                </button>
              </p>
            ) : null}
            <div className="sticky top-0 z-30 -mx-4 mt-3 bg-[var(--bg)] px-4 py-2">
              <div className="relative">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--dim)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.8-3.8" />
                </svg>
                <label htmlFor="search" className="sr-only">
                  {t("Buscar en El Mariachi")}
                </label>
                <input
                  id="search"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("Buscar en El Mariachi")}
                  className="min-h-12 w-full rounded-full bg-[var(--space-surface-alt)] py-2 pl-11 pr-4 outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-black"
                />
              </div>
            </div>

            {/* La tarjeta del pedido en curso solo se muestra mientras
                el pedido sigue activo. En recogida desaparece al llegar
                a «Listo para recoger»; en entrega se queda visible en
                «Listo» y en «En camino» y desaparece solo cuando el
                repartidor lo entrega. El detalle queda en «Pedidos».
                Es una tarjeta BLANCA del mismo lenguaje visual de la
                app (antes era un rectángulo negro que chocaba con el
                diseño claro): pastilla roja con el estado, el código
                discreto, la hora en grande y la sucursal con el total
                en letra tranquila; la flecha roja sustituye al «Ver»
                subrayado. En el hueco a la derecha de la hora va el
                mismo chef del seguimiento en chiquito (MascotMini en
                client/src/mascot.tsx), con la pose y el floteo suave
                del estado real del pedido. Tocar la tarjeta abre el
                seguimiento. */}
            {showTrackedBanner && trackedOrder ? (
              <button
                type="button"
                data-active-order-banner="1"
                onClick={() => setView("pedido")}
                className="card-press mt-3 flex w-full items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left shadow-[0_2px_16px_rgba(0,0,0,0.06)]"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold text-white">
                      {trackedIsDelivery
                        ? (trackedHeadline?.title ?? t("Recibido"))
                        : (trackedStages[trackedOrder.stage] ?? t("Recibido"))}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--dim)]">
                      {t("Pedido {code}", { code: orderCodeLabel(trackedOrder) })}
                    </span>
                  </span>
                  <span className="mt-1.5 block truncate text-base font-bold leading-snug">
                    {trackedTimeText ??
                      (trackedIsDelivery
                        ? (trackedHeadline?.detail ?? "")
                        : trackedOrder.pickupTime === PICKUP_ASAP
                          ? t("Lo antes posible")
                          : t("Recoger a las {time}", {
                              time: trackedOrder.pickupTime ?? "",
                            }))}
                  </span>
                  <span className="block truncate text-[13px] text-[var(--dim)]">
                    {trackedIsDelivery && trackedTimeText
                      ? (trackedHeadline?.detail ?? "") +
                        " · " +
                        money(trackedOrder.total)
                      : trackedOrder.branch +
                        " · " +
                        money(trackedOrder.total)}
                  </span>
                  {/* Barra por segmentos en miniatura (pieza 2):
                      la misma barra del seguimiento, sin
                      etiquetas, llenada solo por el estado real. */}
                  <span className="mt-2 block">
                    <SegmentedTrackingBar
                      order={trackedOrder}
                      compact
                      ariaLabel={t("Estado: {state}", {
                        state: trackedIsDelivery
                          ? (trackedHeadline?.title ?? t("Recibido"))
                          : (trackedStages[trackedOrder.stage] ??
                            t("Recibido")),
                      })}
                    />
                  </span>
                </span>
                <MascotMini order={trackedOrder} />
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            ) : null}

            {/* Carrusel de portadas: lo manda Marketing (varias fotos
                con título, subtítulo y platillo). Se arrastra, avanza
                solo y la primera sale al instante desde la caché. */}
            {!searching ? (
              <HeroCarousel
                slides={heroSlides}
                availableItems={availableItems}
                menu={menu}
                openDish={openDish}
                paused={view !== "menu"}
              />
            ) : null}

            {/* Historias de promos: fila de círculos bajo las
                portadas que el dueño manda en Marketing. Sin
                historias vigentes no se pinta nada. */}
            {!searching ? (
              <PromoStoriesRow
                stories={promoStories}
                availableItems={availableItems}
                menu={menu}
                openDish={openDish}
              />
            ) : null}

            {/* Tarjeta héroe: un platillo grande bajo las
                historias y antes del menú, con su foto, su
                nombre y el botón «Pedir ahora», que abre su
                ficha normal. Inserción pura: no quita ni mueve
                ninguna sección. Sin platillo, no se pinta. */}
            {!searching && heroPick
              ? (() => {
                  const { item, index } = heroPick;
                  const entry = menu[index];
                  if (!entry) return null;
                  const prices = Object.values(entry.variants);
                  const minPrice = Math.min(...prices);
                  const percentPromo = percentPromoFor(item.key);
                  const articleStrike = percentPromo
                    ? null
                    : articlePromoRegularCents(item, branch, fulfillment);
                  return (
                    <HeroDishCard
                      name={storedItemName(item, lang) ?? item.name}
                      description={item.description || undefined}
                      price={
                        prices.length > 1
                          ? t("Desde {price}", {
                              price: money(
                                percentPromo
                                  ? discountedCents(
                                      minPrice,
                                      percentPromo.percent,
                                    )
                                  : minPrice,
                              ),
                            })
                          : money(
                              percentPromo
                                ? discountedCents(
                                    minPrice,
                                    percentPromo.percent,
                                  )
                                : minPrice,
                            )
                      }
                      oldPrice={
                        percentPromo
                          ? prices.length > 1
                            ? t("Desde {price}", { price: money(minPrice) })
                            : money(minPrice)
                          : articleStrike != null
                            ? prices.length > 1
                              ? t("Desde {price}", {
                                  price: money(articleStrike),
                                })
                              : money(articleStrike)
                            : undefined
                      }
                      badge={
                        percentPromo
                          ? "-" + percentPromo.percent + "%"
                          : articleStrike != null
                            ? t("Promo")
                            : undefined
                      }
                      photo={productPhoto(item)}
                      photoAlt={t("Foto de {name}", {
                        name: tx(item.name),
                      })}
                      onOpen={(img) => openDish(index, undefined, img)}
                    />
                  );
                })()
              : null}

            {/* Cupones vigentes de Marketing: tocar uno lo aplica al
                carrito (el descuento se ve antes de pagar y el
                servidor lo valida al enviar el pedido). */}
            {!searching && content && content.promotions.length > 0 ? (
              <section aria-label={t("Promociones vigentes")} className="mt-5">
                <h2 className="text-lg font-bold">{t("Promociones para ti")}</h2>
                <p className="text-sm text-[var(--dim)]">
                  {t("Toca una promoción para aplicarla en tu carrito.")}
                </p>
                <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
                  {content.promotions.map((promo) => {
                    const applied = appliedPromo?.code === promo.code;
                    return (
                      <button
                        key={promo.code}
                        type="button"
                        disabled={applied}
                        aria-pressed={applied}
                        aria-label={t("Aplicar el cupón {code}: {description}", {
                          code: promo.code,
                          description: promo.description,
                        })}
                        onClick={() => setAppliedPromo(promo)}
                        className={
                          "w-64 shrink-0 rounded-2xl border p-3.5 text-left " +
                          (applied
                            ? "border-[#06c167] bg-[#e8f7ee]"
                            : "border-[var(--border)] bg-[var(--surface)]")
                        }
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-[#a31621] px-2.5 py-1 text-xs font-extrabold text-white">
                            {promo.kind === PROMO_KIND_PERCENT
                              ? promo.percent + "% OFF"
                              : promo.buyQty + promo.getQty + "×" + promo.buyQty}
                          </span>
                          <span className="text-sm font-extrabold tracking-wide">
                            {promo.code}
                          </span>
                        </span>
                        <span className="mt-2 block text-sm leading-snug text-[var(--dim)]">
                          {applied
                            ? t("Aplicado: se verá en tu carrito.")
                            : promo.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Fila de categorías flotante: al bajar por la página se
                queda pegada bajo el buscador, para que el cliente
                cambie de categoría sin volver arriba. Al tocar una
                categoría, la página baja sola hasta el menú. */}
            <div ref={menuCategoriesBar.sentinelRef} aria-hidden="true" className="-mb-px h-px" />
            <div
              id="inicio-categorias"
              ref={menuCategoriesBar.barRef}
              data-categorias-fijas="menu"
              className="sticky top-16 z-20 -mx-4 mt-5 border-b border-[var(--border)] bg-[var(--bg)] px-4 pb-2 pt-1"
            >
              <div
                className="flex gap-4 overflow-x-auto [scrollbar-width:none]"
                role="group"
                aria-label={t("Categorías")}
              >
              {categories.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={!searching && category === name}
                  onClick={(event) => {
                    setQuery("");
                    setCategory(name);
                    // Baja hasta el encabezado del menú para ver los
                    // platillos de la categoría elegida, con las
                    // barras fijas medidas en vivo para que el título
                    // no quede tapado debajo de ellas.
                    scrollToInicioMenu();
                    // Centra el botón elegido dentro de la fila, por
                    // si quedó fuera de la pantalla a un lado.
                    centerCategoryInRow(event.currentTarget);
                  }}
                  className="flex w-16 shrink-0 flex-col items-center gap-1.5"
                >
                  <span
                    className={
                      "flex h-16 w-16 items-center justify-center rounded-full border transition-colors " +
                      (!searching && category === name
                        ? "border-transparent bg-[#a31621] text-white shadow-md"
                        : "border-[var(--border)] bg-white text-neutral-800 shadow-sm")
                    }
                  >
                    <CategoryIcon name={name} />
                  </span>
                  <span
                    className={
                      "text-xs " +
                      (!searching && category === name
                        ? "font-bold text-[var(--text)]"
                        : "font-medium text-[var(--dim)]")
                    }
                  >
                    {tx(name)}
                  </span>
                </button>
              ))}
              </div>
            </div>

            {/* Los favoritos: vitrina compacta en UNA fila que se
                desliza hacia los lados, con tarjetas chicas (foto,
                nombre y precio, como las del menú pero más
                pequeñas). Las elige el dueño en Marketing; la
                calificación que se muestra es el promedio real de
                las opiniones de los clientes. */}
            {!searching && popularPicks.length > 0 ? (
              <section aria-label={t("Los favoritos")} className="mt-6">
                <div className="flex items-end justify-between gap-3">
                  <h2 className="text-2xl font-bold">{t("Los favoritos")}</h2>
                  {content && content.rating.count > 0 ? (
                    <p
                      className="flex shrink-0 items-center gap-1.5 text-sm font-bold"
                      aria-label={t("Calificación de los clientes: {avg} de 5, con {n} opiniones", {
                        avg: content.rating.average,
                        n: content.rating.count,
                      })}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        className="h-5 w-5 fill-[#e8a33d]"
                      >
                        <path d="M12 3.6l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.6l-5.2 2.9L8 13.7 3.6 9.7l5.9-.7z" />
                      </svg>
                      {content.rating.average.toFixed(1).replace(".", ",")}
                      <span className="font-medium text-[var(--dim)]">
                        ({content.rating.count}{" "}
                        {content.rating.count === 1
                          ? t("opinión")
                          : t("opiniones")}
                        )
                      </span>
                    </p>
                  ) : null}
                </div>
                <div className="-mx-4 mt-3 flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {popularPicks.map(({ item, index }) => {
                    const entry = menu[index];
                    if (!entry) return null;
                    const prices = Object.values(entry.variants);
                    const minPrice = Math.min(...prices);
                    const promo = bogoPromoFor(item.key);
                    const percentPromo = percentPromoFor(item.key);
                    const articleStrike = percentPromo
                      ? null
                      : articlePromoRegularCents(item, branch, fulfillment);
                    return (
                      <div key={item.key} className="w-[115px] shrink-0">
                      <MenuCard
                        compact
                        menuName={
                          activeScheduledMenuNames(
                            item,
                            scheduledMenuDefs,
                            branch,
                            new Date(),
                          )[0]
                        }
                        name={storedItemName(item, lang) ?? item.name}
                        price={
                          prices.length > 1
                            ? t("Desde {price}", {
                                price: money(
                                  percentPromo
                                    ? discountedCents(
                                        minPrice,
                                        percentPromo.percent,
                                      )
                                    : minPrice,
                                ),
                              })
                            : money(
                                percentPromo
                                  ? discountedCents(
                                      minPrice,
                                      percentPromo.percent,
                                    )
                                  : minPrice,
                              )
                        }
                        oldPrice={
                          percentPromo
                            ? prices.length > 1
                              ? t("Desde {price}", { price: money(minPrice) })
                              : money(minPrice)
                            : articleStrike != null
                              ? prices.length > 1
                                ? t("Desde {price}", {
                                    price: money(articleStrike),
                                  })
                                : money(articleStrike)
                              : undefined
                        }
                        badge={
                          percentPromo
                            ? "-" + percentPromo.percent + "%"
                            : promo
                              ? promo.buyQty + promo.getQty + "×" + promo.buyQty
                              : articleStrike != null
                                ? t("Promo")
                                : undefined
                        }
                        photo={productPhoto(item)}
                        photoAlt={t("Foto de {name}", {
                          name: tx(item.name),
                        })}
                        onOpen={(img) => openDish(index, undefined, img)}
                      />
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Mis favoritos del cliente: los platillos que guardó
                con «Me encanta» en este dispositivo, para pedirlos
                rápido sin buscarlos. Sin favoritos guardados (o si
                ninguno se vende en esta sucursal), no se muestra. */}
            {!searching && myFavorites.length > 0 ? (
              <section aria-label={t("Mis favoritos")} className="mt-6">
                <h2 className="flex items-center gap-2 text-2xl font-bold">
                  <HeartGlyph filled className="h-6 w-6" />
                  {t("Mis favoritos")}
                </h2>
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  {t("Los platillos que te encantaron, guardados en este dispositivo para pedirlos rápido.")}
                </p>
                <div className="-mx-1 mt-3 grid grid-cols-2 gap-x-3 gap-y-6">
                  {myFavorites.map(({ item, index }) => {
                    const entry = menu[index];
                    if (!entry) return null;
                    const prices = Object.values(entry.variants);
                    const minPrice = Math.min(...prices);
                    const percentPromo = percentPromoFor(item.key);
                    const articleStrike = percentPromo
                      ? null
                      : articlePromoRegularCents(item, branch, fulfillment);
                    return (
                      <MenuCard
                        key={item.key}
                        menuName={
                          activeScheduledMenuNames(
                            item,
                            scheduledMenuDefs,
                            branch,
                            new Date(),
                          )[0]
                        }
                        name={storedItemName(item, lang) ?? item.name}
                        price={
                          prices.length > 1
                            ? t("Desde {price}", {
                                price: money(
                                  percentPromo
                                    ? discountedCents(
                                        minPrice,
                                        percentPromo.percent,
                                      )
                                    : minPrice,
                                ),
                              })
                            : money(
                                percentPromo
                                  ? discountedCents(
                                      minPrice,
                                      percentPromo.percent,
                                    )
                                  : minPrice,
                              )
                        }
                        oldPrice={
                          percentPromo
                            ? prices.length > 1
                              ? t("Desde {price}", { price: money(minPrice) })
                              : money(minPrice)
                            : articleStrike != null
                              ? prices.length > 1
                                ? t("Desde {price}", {
                                    price: money(articleStrike),
                                  })
                                : money(articleStrike)
                              : undefined
                        }
                        badge={
                          percentPromo
                            ? "-" + percentPromo.percent + "%"
                            : articleStrike != null
                              ? t("Promo")
                              : undefined
                        }
                        photo={productPhoto(item)}
                        photoAlt={t("Foto de {name}", {
                          name: tx(item.name),
                        })}
                        onOpen={(img) => openDish(index, undefined, img)}
                      />
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Destino del desplazamiento al elegir categoría. El
                salto mide las barras en vivo (scrollToInicioMenu);
                este margen solo es el respaldo de un salto del
                navegador, y cubre el caso alto en francés (179 px
                entre buscador y categorías, más el respiro). */}
            <h2 id="inicio-menu" className="mt-6 scroll-mt-[188px] text-2xl font-bold">
              {searching ? t("Resultados") : tx(category)}
            </h2>

            {visibleProducts.length > 0 ? (
              <div
                key={searching ? "__resultados" : category}
                className="grid-in -mx-1 mt-3 grid grid-cols-2 gap-x-3 gap-y-6"
              >
                {visibleProducts.flatMap(({ entry, index }) => {
                  const itemData = availableItems[index];
                  const percentPromo = percentPromoFor(entry.key);
                  if (entry.kind === "tacos" && !searching) {
                    return Object.entries(entry.variants).map(([variant, price]) => {
                      const variantStrike =
                        percentPromo || !itemData
                          ? null
                          : articlePromoRegularCents(
                              itemData,
                              branch,
                              fulfillment,
                              variant,
                            );
                      return (
                      <MenuCard
                        key={variant}
                        menuName={
                          itemData
                            ? activeScheduledMenuNames(
                                itemData,
                                scheduledMenuDefs,
                                branch,
                                new Date(),
                              )[0]
                            : undefined
                        }
                        name={
                          variant === "1 taco"
                            ? tx("1 taco")
                            : t("Combo {variant}", { variant: tx(variant) })
                        }
                        price={
                          percentPromo
                            ? money(discountedCents(price, percentPromo.percent))
                            : money(price)
                        }
                        oldPrice={
                          percentPromo
                            ? money(price)
                            : variantStrike != null
                              ? money(variantStrike)
                              : undefined
                        }
                        badge={
                          percentPromo
                            ? "-" + percentPromo.percent + "%"
                            : variantStrike != null
                              ? t("Promo")
                              : undefined
                        }
                        photo={itemData ? variantPhoto(itemData, variant) : tacosImg}
                        photoAlt={t("Tacos con cilantro, cebolla y limón")}
                        onOpen={(img) => openDish(index, variant, img)}
                      />
                      );
                    });
                  }
                  const prices = Object.values(entry.variants);
                  const minPrice = Math.min(...prices);
                  const articleStrike =
                    percentPromo || !itemData
                      ? null
                      : articlePromoRegularCents(itemData, branch, fulfillment);
                  return [
                    <MenuCard
                      key={entry.key}
                      menuName={
                        itemData
                          ? activeScheduledMenuNames(
                              itemData,
                              scheduledMenuDefs,
                              branch,
                              new Date(),
                            )[0]
                          : undefined
                      }
                      name={
                        (itemData ? storedItemName(itemData, lang) : null) ??
                        entry.name
                      }
                      price={
                        prices.length > 1
                          ? t("Desde {price}", {
                              price: money(
                                percentPromo
                                  ? discountedCents(minPrice, percentPromo.percent)
                                  : minPrice,
                              ),
                            })
                          : money(
                              percentPromo
                                ? discountedCents(minPrice, percentPromo.percent)
                                : minPrice,
                            )
                      }
                      oldPrice={
                        percentPromo
                          ? prices.length > 1
                            ? t("Desde {price}", { price: money(minPrice) })
                            : money(minPrice)
                          : articleStrike != null
                            ? prices.length > 1
                              ? t("Desde {price}", {
                                  price: money(articleStrike),
                                })
                              : money(articleStrike)
                            : undefined
                      }
                      badge={
                        percentPromo
                          ? "-" + percentPromo.percent + "%"
                          : articleStrike != null
                            ? t("Promo")
                            : undefined
                      }
                      photo={itemData ? productPhoto(itemData) : tacosImg}
                      photoAlt={t("Foto de {name}", { name: tx(entry.name) })}
                      onOpen={(img) => openDish(index, undefined, img)}
                    />,
                  ];
                })}
              </div>
            ) : menuQuery.isPending ? (
              <MenuSkeleton />
            ) : (
              <p className="py-6 text-[var(--dim)]">
                {searching
                  ? t("Nada coincide con tu búsqueda. Prueba con «tacos», «pozole» o «flan».")
                  : t("En esta sucursal no hay platillos de esta categoría por ahora. Prueba con otra categoría u otra sucursal.")}
              </p>
            )}

            {/* Banner de oferta de Marketing al final de Inicio: el
                dueño escribe la insignia, el título y el texto, y
                puede enlazarlo a un platillo. Sin título en
                Marketing, no se muestra. */}
            {!searching && content?.offer ? (
              <section
                aria-label={t("Oferta: {title}", { title: content.offer.title })}
                className="mt-6 flex items-center gap-4 rounded-3xl bg-[#fdf3e3] p-5"
              >
                <div className="min-w-0 flex-1">
                  <h2 className="text-2xl font-extrabold leading-tight text-[#5c3a00]">
                    {content.offer.title}
                  </h2>
                  {content.offer.text ? (
                    <p className="mt-1 text-sm leading-relaxed text-[#7a5a1e]">
                      {content.offer.text}
                    </p>
                  ) : null}
                  {(() => {
                    const offerIndex = content.offer.itemKey
                      ? availableItems.findIndex(
                          (item) => item.key === content.offer?.itemKey,
                        )
                      : -1;
                    return offerIndex >= 0 ? (
                      <button
                        type="button"
                        onClick={() => openDish(offerIndex)}
                        className="mt-3 min-h-11 rounded-full bg-black px-5 font-semibold text-white"
                      >
                        {t("Pedir ahora")}
                      </button>
                    ) : null;
                  })()}
                </div>
                {content.offer.badge ? (
                  <span
                    aria-hidden="true"
                    className="flex h-20 w-20 shrink-0 rotate-6 items-center justify-center rounded-full bg-[#a31621] px-2 text-center text-lg font-extrabold leading-tight text-white"
                  >
                    {content.offer.badge}
                  </span>
                ) : null}
              </section>
            ) : null}
          </main>
            </div>
          </div>
        ) : null}
        {view === "market" || (swipe.warmed && marketAvailable) ? (
          <div
            data-surface="market"
            aria-hidden={view !== "market" || undefined}
            inert={view !== "market" || undefined}
            className={
              "surface-panel" +
              (view !== "market" ? " surface-panel-parked" : "")
            }
          >
            <div>
            <Suspense fallback={null}>
              <MarketView
                branch={branch}
                staffToken={marketStaffToken}
                preview={!(content?.marketEnabled) && staffRoles.size > 0}
                cartLines={marketCart}
                onAddLine={addMarketLine}
                onSetQty={setMarketQty}
                surfaceHint={marketSurfaceHint}
              />
            </Suspense>
            </div>
          </div>
        ) : null}
            </div>
          </div>
        ) : null}

        {view === "pedido" ? (
          <main className="customer-main mt-5">
            <h2 className="text-2xl font-bold">{t("Pedidos")}</h2>
            {reorderNotice ? (
              <div className="mt-3 flex items-start gap-3 rounded-xl bg-[var(--space-surface-alt)] px-4 py-3">
                <p className="flex-1 text-sm">{reorderNotice}</p>
                <button
                  type="button"
                  onClick={() => setReorderNotice("")}
                  aria-label={t("Cerrar aviso")}
                  className="shrink-0 font-bold text-[var(--dim)]"
                >
                  ✕
                </button>
              </div>
            ) : null}
            {trackingKey && tracking.isPending && !trackedOrder ? (
              <TrackingSkeleton />
            ) : null}
            {/* Animación de la mascota: sigue el estado real del
                pedido (client/src/mascot.tsx); todo el seguimiento
                de siempre queda intacto debajo. Se muestra también
                con el pedido ya cerrado, para que la escena final
                («¡Buen provecho!») se alcance a ver. En pedidos
                cancelados NO se monta: su recuadro de cancelación
                se queda solo. */}
            {trackedOrder && !trackedOrder.cancelledAt ? (
              <MascotTracking order={trackedOrder} />
            ) : null}
            {/* La celebración del 3% en el seguimiento: al
                completarse el pedido (recogido o entregado), si el
                pedido ganó Crédito Mariachi se anuncia en grande,
                y a su dueño con sesión se le dice su saldo nuevo.
                Los pedidos de invitado nunca ganan (su earned es 0)
                y no enseñan nada. */}
            {trackedOrder &&
            !trackedOrder.cancelledAt &&
            trackedOrder.creditEarned > 0 &&
            (isOrderPickedUp(trackedOrder) ||
              isOrderDelivered(trackedOrder)) ? (
              <section
                aria-label={t("Crédito Mariachi")}
                className="mt-4 rounded-2xl bg-[var(--accent)] px-5 py-4 text-white"
              >
                <p className="flex items-center gap-2 font-bold">
                  <CreditCoinGlyph className="h-5 w-5" />
                  {t("¡Ganaste {amount} de Crédito Mariachi con este pedido!", {
                    amount: money(trackedOrder.creditEarned),
                  })}
                </p>
                {trackedIsAccountOrder && headerCredit ? (
                  <p className="mt-1 text-sm text-white/90">
                    {t("Tu saldo ahora es {amount}", {
                      amount: money(headerCredit.balance),
                    })}
                  </p>
                ) : null}
              </section>
            ) : null}
            {trackedOrder && trackedOrder.cancelledAt ? (
              <section className="mt-4">
                <p className="text-sm font-medium text-[var(--dim)]">
                  {t("Recibimos tu pedido")}
                </p>
                <h3 className="mt-1 text-3xl font-bold">
                  {t("Pedido cancelado")}
                </h3>
                <OrderCancelControl
                  order={trackedOrder}
                  orderKey={trackingKey ?? ""}
                />
                <h4 className="mt-6 text-base font-bold">{t("Recibo detallado")}</h4>
                <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-4">
                  {trackedOrder.lines.filter((line) => line.kind !== "market").map((line, i) => {
                    const { dish, details } = ticketLine(line);
                    return (
                      <div key={i} className="flex gap-3 text-sm">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--space-surface-alt)] font-bold">
                          {line.count}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex items-baseline justify-between gap-3">
                            <b>{translateTicketPart(lang, "dish", dish)}</b>
                            <span className="shrink-0">{money(line.cents * line.count)}</span>
                          </p>
                          <p className="mt-0.5 text-[var(--dim)]">
                            {details
                              .map(
                                ([f, v]) =>
                                  translateTicketPart(lang, "field", f) +
                                  ": " +
                                  translateTicketPart(lang, "value", v),
                              )
                              .join(" · ")}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <MarketOrderLines lines={trackedOrder.lines} />
                <div className="mt-4 border-t border-[var(--border)] pt-4">
                  <ReceiptBreakdown
                    subtotal={trackedOrder.subtotal - trackedOrder.marketSubtotal}
                    marketSubtotal={trackedOrder.marketSubtotal}
                    discount={trackedOrder.discount}
                    couponCode={trackedOrder.couponCode}
                    discountSource={trackedOrder.discountSource}
                    deliveryFee={trackedOrder.deliveryFee}
                    expressPassThrough={orderExpressPassThrough(trackedOrder)}
                    deliveryKm={trackedOrder.deliveryKm}
                    showDelivery={trackedOrder.deliveryFee > 0}
                    tps={trackedOrder.tps}
                    tvq={trackedOrder.tvq}
                    tip={trackedOrder.tip}
                    total={trackedOrder.total}
                    itemRemovals={trackedOrder.itemRemovals}
                    creditUsed={trackedOrder.creditUsed}
                    creditEarned={trackedOrder.creditEarned}
                  />
                </div>
              </section>
            ) : null}
            {trackedOrder && trackedFinished && !trackedOrder.cancelledAt ? (
              <section className="mt-4">
                <div
                  data-tracking-card="1"
                  className="tracking-card-in rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-5 py-5 shadow-[0_8px_32px_rgba(0,0,0,0.08)]"
                >
                  <p className="text-sm font-medium text-[var(--dim)]">
                    {trackedIsDelivery
                      ? (trackedHeadline?.detail ??
                        t("¡Tu pedido fue entregado!"))
                      : trackedOrder.stage >= 3
                        ? t("¡Buen provecho! Gracias por pedir en El Mariachi")
                        : t("¡Tu pedido está listo!")}
                  </p>
                  <h3 className="mt-1 text-3xl font-bold tracking-tight">
                    {trackedIsDelivery
                      ? (trackedHeadline?.title ?? t("Entregado"))
                      : (trackedStages[trackedOrder.stage] ?? t("Recibido"))}
                  </h3>
                  <div className="mt-4">
                    <SegmentedTrackingBar
                      order={trackedOrder}
                      ariaLabel={t("Estado: {state}", {
                        state: trackedIsDelivery
                          ? (trackedHeadline?.title ?? t("Entregado"))
                          : (trackedStages[trackedOrder.stage] ??
                            t("Recibido")),
                      })}
                    />
                  </div>
                </div>
              </section>
            ) : null}
            {trackedOrder && !trackedFinished && !trackedOrder.cancelledAt ? (
              <section className="mt-4">
                {/* Tarjeta de seguimiento (motion design, pieza 2):
                    titular del estado real, barra por segmentos
                    animada y la hora estimada, en una sola tarjeta
                    blanca flotante estilo Uber Eats con identidad
                    El Mariachi. La barra se llena solo con el
                    estado real del servidor
                    (client/src/tracking-progress.tsx). */}
                <div
                  data-tracking-card="1"
                  className="tracking-card-in rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-5 py-5 shadow-[0_8px_32px_rgba(0,0,0,0.08)]"
                >
                  <p className="text-sm font-medium text-[var(--dim)]">
                    {trackedIsDelivery
                      ? trackedDelivered
                        ? t("¡Tu pedido fue entregado!")
                        : (trackedHeadline?.detail ?? t("Recibimos tu pedido"))
                      : trackedOrder.stage === 2
                        ? t("¡Tu pedido está listo!")
                        : trackedOrder.stage === 1
                          ? t("Estamos preparando tu pedido")
                          : t("Recibimos tu pedido")}
                  </p>
                  <h3 className="mt-1 text-3xl font-bold tracking-tight">
                    {trackedIsDelivery
                      ? (trackedHeadline?.title ?? t("Recibido"))
                      : (trackedStages[trackedOrder.stage] ?? t("Recibido"))}
                  </h3>
                  <div className="mt-4">
                    <SegmentedTrackingBar
                      order={trackedOrder}
                      ariaLabel={t("Estado: {state}", {
                        state: trackedIsDelivery
                          ? (trackedHeadline?.title ?? t("Recibido"))
                          : (trackedStages[trackedOrder.stage] ??
                            t("Recibido")),
                      })}
                    />
                  </div>
                  {/* La hora del pedido, bien visible: la promesa de
                      la cocina o, mientras la fija, la estimación viva
                      de su sucursal. Es el ÚNICO lugar donde el
                      cliente ve un tiempo de cocina: antes de pedir no
                      aparece en ninguna parte. */}
                  {trackedTimeText ? (
                    <div
                      data-tracking-time="1"
                      className="mt-4 flex items-center gap-3 rounded-2xl bg-[var(--space-surface-alt)] px-4 py-3.5"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[#a31621]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="8.5" />
                        <path d="M12 7.5V12l3 2" />
                      </svg>
                      <p className="text-xl font-bold leading-snug">
                        {trackedTimeText}
                      </p>
                    </div>
                  ) : null}
                </div>
                {/* Cambio de artículo ofrecido por la cocina: la
                    tarjeta para responder va aquí, bien visible,
                    antes del detalle del pedido. */}
                <OrderSwapCards
                  order={trackedOrder}
                  orderKey={trackingKey ?? ""}
                />
                <dl className="mt-5 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--dim)]">{t("Pedido")}</dt>
                    <dd className="font-semibold">
                      {orderCodeLabel(trackedOrder)}
                    </dd>
                  </div>
                  {trackedIsDelivery ? (
                    <>
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--dim)]">{t("Entrega")}</dt>
                        <dd className="font-semibold">{t("A domicilio")}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--dim)]">{t("Hora de entrega")}</dt>
                        <dd className="text-right font-semibold">
                          {trackedOrder.pickupTime === PICKUP_ASAP
                            ? t("Lo antes posible")
                            : t("Hoy a las {time}", {
                                time: trackedOrder.pickupTime ?? "",
                              })}
                        </dd>
                      </div>
                      {trackedOrder.promisedAt &&
                      trackedOrder.pickupTime === PICKUP_ASAP &&
                      trackedOrder.deliveryMode !== "expres" &&
                      !trackedOrder.deliveredAt ? (
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--dim)]">{t("Comida lista hacia las")}</dt>
                          <dd className="text-right font-semibold">
                            {clockTime(trackedOrder.promisedAt, lang)}
                          </dd>
                        </div>
                      ) : null}
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--dim)]">{t("Dirección")}</dt>
                        <dd className="text-right font-semibold">
                          {trackedOrder.deliveryAddress ?? ""}
                          {trackedOrder.deliveryUnit
                            ? t(" · Depto {unit}", {
                                unit: trackedOrder.deliveryUnit,
                              })
                            : ""}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--dim)]">{t("Modo de entrega")}</dt>
                        <dd className="text-right font-semibold">
                          {trackedOrder.deliveryHandoff
                            ? (HANDOFF_LABELS_I18N[lang][trackedOrder.deliveryHandoff] ??
                              trackedOrder.deliveryHandoff)
                            : HANDOFF_LABELS_I18N[lang][HANDOFF_DOOR]}
                        </dd>
                      </div>
                      {trackedOrder.deliveryAccessCode ? (
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--dim)]">{t("Clave de acceso")}</dt>
                          <dd className="text-right font-semibold">
                            {trackedOrder.deliveryAccessCode}
                          </dd>
                        </div>
                      ) : null}
                      {trackedOrder.deliveryNotes ? (
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--dim)]">{t("Notas al repartidor")}</dt>
                          <dd className="text-right font-semibold">
                            {trackedOrder.deliveryNotes}
                          </dd>
                        </div>
                      ) : null}
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--dim)]">{t("Sale de")}</dt>
                        <dd className="text-right font-semibold">{trackedOrder.branch}</dd>
                      </div>
                      {trackedOrder.courierName ? (
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--dim)]">{t("Repartidor")}</dt>
                          <dd className="text-right font-semibold">
                            {trackedOrder.courierName}
                          </dd>
                        </div>
                      ) : null}
                      {trackedOrder.courierStatus ===
                        COURIER_STATUS.PICKED_UP &&
                      trackedOrder.courierLocationAt ? (
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--dim)]">{t("Última ubicación")}</dt>
                          <dd className="text-right font-semibold">
                            {t("Reportada a las {time}", {
                              time: clockTime(trackedOrder.courierLocationAt, lang),
                            })}
                          </dd>
                        </div>
                      ) : null}
                      {trackedOrder.deliveredAt ? (
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--dim)]">{t("Entregado")}</dt>
                          <dd className="text-right font-semibold">
                            {new Date(
                              trackedOrder.deliveredAt,
                            ).toLocaleString(localeFor(lang), {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </dd>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--dim)]">
                          {trackedOrder.fulfillment === "sala"
                            ? t("Comer aquí")
                            : t("Recoger en")}
                        </dt>
                        <dd className="text-right font-semibold">{trackedOrder.branch}</dd>
                      </div>
                      {trackedOrder.fulfillment === "sala" ? null : (
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--dim)]">{t("Hora de recogida")}</dt>
                        <dd className="text-right font-semibold">
                          {trackedOrder.pickupTime === PICKUP_ASAP
                            ? t("Lo antes posible")
                            : t("Hoy a las {time}", {
                                time: trackedOrder.pickupTime ?? "",
                              })}
                        </dd>
                      </div>
                      )}
                      {trackedOrder.promisedAt &&
                      trackedOrder.pickupTime === PICKUP_ASAP &&
                      trackedOrder.stage < 2 ? (
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--dim)]">{t("Listo hacia las")}</dt>
                          <dd className="text-right font-semibold">
                            {clockTime(trackedOrder.promisedAt, lang)}
                          </dd>
                        </div>
                      ) : null}
                    </>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--dim)]">{t("Pago")}</dt>
                    <dd className="font-semibold">
                      {trackedOrder.paymentStatus === "pagado"
                        ? t("Pagado en línea")
                        : trackedOrder.paymentStatus === "reembolsado"
                          ? t("Reembolsado")
                          : trackedOrder.paymentStatus === "procesando"
                            ? t("Pago en línea en proceso")
                            : trackedIsDelivery
                              ? t("Pagar al recibir")
                              : trackedOrder.fulfillment === "sala"
                                ? t("Pagar en el restaurante")
                                : t("Pagar al recoger")}
                    </dd>
                  </div>
                </dl>
                {trackedIsDelivery ? (
                  <DeliveryTrackingMap order={trackedOrder} />
                ) : null}
                {trackedIsDelivery &&
                trackedOrder.deliveryMode === "expres" ? (
                  <div className="mt-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 shadow-[0_2px_16px_rgba(0,0,0,0.06)]">
                    <p className="font-bold leading-snug">
                      {t("Entrega exprés")}
                    </p>
                    <p className="mt-1 text-sm text-[var(--dim)]">
                      {t("Un repartidor exprés lleva tu pedido: sigue su recorrido en vivo con el enlace de seguimiento.")}
                    </p>
                    {trackedOrder.expressTrackingUrl ? (
                      <a
                        href={trackedOrder.expressTrackingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-3 flex min-h-11 items-center justify-center rounded-lg bg-black px-4 font-semibold text-white"
                      >
                        {t("Seguir mi entrega")}
                      </a>
                    ) : (
                      <p className="mt-2 text-sm text-[var(--dim)]">
                        {t("El enlace de seguimiento aparece en cuanto tu repartidor exprés salga por tu pedido.")}
                      </p>
                    )}
                  </div>
                ) : null}
                {trackedIsDelivery && trackedOrder.deliveryPhotoUrl ? (
                  <figure className="mt-4">
                    <img
                      src={trackedOrder.deliveryPhotoUrl}
                      alt={t("Foto de confirmación de la entrega tomada por el repartidor al entregar tu pedido")}
                      className="w-full rounded-3xl border border-[var(--border)] object-cover"
                    />
                    <figcaption className="mt-1.5 text-sm text-[var(--dim)]">
                      {t("Foto de confirmación de la entrega")}
                      {trackedOrder.deliveryPhotoAt
                        ? t(", tomada a las {time}", {
                            time: clockTime(trackedOrder.deliveryPhotoAt, lang),
                          })
                        : ""}
                      {trackedOrder.courierName
                        ? t(" por {name}", { name: trackedOrder.courierName })
                        : ""}
                      .
                    </figcaption>
                  </figure>
                ) : null}
                {trackedOrder.paymentStatus === "procesando" ? (
                  <div className="mt-4 rounded-xl bg-[var(--space-surface-alt)] px-4 py-3">
                    <p className="text-sm">
                      <b>{t("Tu pago está en proceso.")}</b>{" "}
                      <span className="text-[var(--dim)]">
                        {t("Completa el pago en la página de Stripe; esta pantalla se actualiza sola cuando el cargo se confirma.")}{" "}
                        {trackedIsDelivery
                          ? t("La entrega a domicilio se paga solo con tarjeta: sin el pago confirmado, tu pedido no sale a entrega.")
                          : t("Si no completas el pago, tu pedido queda como «pagar al recoger».")}
                      </span>
                    </p>
                    {trackedOrder.checkoutUrl ? (
                      <a
                        href={trackedOrder.checkoutUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-3 flex min-h-11 items-center justify-center rounded-lg bg-black px-4 font-semibold text-white"
                      >
                        {t("Completar el pago en Stripe")}
                      </a>
                    ) : null}
                  </div>
                ) : null}
                {(() => {
                  const branchWa =
                    branchSettingsQuery.data?.branches.find(
                      (settings) => settings.branch === trackedOrder.branch,
                    )?.whatsappPhone ?? "";
                  const waUrl = whatsappLink(
                    branchWa,
                    customerWhatsAppNotice(trackedOrder, L),
                  );
                  if (!waUrl) return null;
                  return (
                    <div className="mt-5">
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={t("Avisar al restaurante por WhatsApp de tu pedido {code}: se abre WhatsApp con el resumen ya escrito", {
                          code: orderCodeLabel(trackedOrder),
                        })}
                        className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-xl bg-[#25d366] px-4 text-base font-bold text-[#06351d]"
                      >
                        <WhatsAppGlyph className="h-6 w-6 shrink-0" />
                        {t("Avisar al restaurante por WhatsApp")}
                      </a>
                      <p className="mt-1.5 text-center text-xs text-[var(--dim)]">
                        {t("Abre WhatsApp con el resumen de tu pedido ya escrito, dirigido a esta sucursal; solo falta tocar enviar.")}
                      </p>
                    </div>
                  );
                })()}
                <h4 className="mt-6 text-base font-bold">{t("Recibo detallado")}</h4>
                <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-4">
                  {trackedOrder.lines.filter((line) => line.kind !== "market").map((line, i) => {
                    const { dish, details } = ticketLine(line);
                    return (
                      <div key={i} className="flex gap-3 text-sm">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--space-surface-alt)] font-bold">
                          {line.count}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex items-baseline justify-between gap-3">
                            <b>{translateTicketPart(lang, "dish", dish)}</b>
                            <span className="shrink-0">{money(line.cents * line.count)}</span>
                          </p>
                          <p className="mt-0.5 text-[var(--dim)]">
                            {details
                              .map(
                                ([f, v]) =>
                                  translateTicketPart(lang, "field", f) +
                                  ": " +
                                  translateTicketPart(lang, "value", v),
                              )
                              .join(" · ")}
                          </p>
                          <p className="mt-0.5 text-xs text-[var(--dim)]">
                            {t("{count} × {price} c/u", {
                              count: line.count,
                              price: money(line.cents),
                            })}
                          </p>
                          <LineSwapNote line={line} />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <MarketOrderLines lines={trackedOrder.lines} />
                <div className="mt-4 border-t border-[var(--border)] pt-4">
                  <ReceiptBreakdown
                    subtotal={trackedOrder.subtotal - trackedOrder.marketSubtotal}
                    marketSubtotal={trackedOrder.marketSubtotal}
                    discount={trackedOrder.discount}
                    couponCode={trackedOrder.couponCode}
                    discountSource={trackedOrder.discountSource}
                    deliveryFee={trackedOrder.deliveryFee}
                    expressPassThrough={orderExpressPassThrough(trackedOrder)}
                    deliveryKm={trackedOrder.deliveryKm}
                    showDelivery={trackedOrder.deliveryFee > 0}
                    tps={trackedOrder.tps}
                    tvq={trackedOrder.tvq}
                    tip={trackedOrder.tip}
                    total={trackedOrder.total}
                    itemRemovals={trackedOrder.itemRemovals}
                    creditUsed={trackedOrder.creditUsed}
                    creditEarned={trackedOrder.creditEarned}
                  />
                </div>
                <OrderCancelControl
                  order={trackedOrder}
                  orderKey={trackingKey ?? ""}
                />
                <OrderHelpCard
                  orderKey={trackingKey ?? ""}
                  order={trackedOrder}
                  isDelivery={trackedIsDelivery}
                />
                <OrderPrivateLinkCard orderKey={trackingKey ?? ""} />
                {!accountToken ? (
                  <GuestAccountOffer
                    order={trackedOrder}
                    orderKey={trackingKey ?? ""}
                    profileKey={profileKey}
                    onAdoptProfileKey={adoptProfileKey}
                    guestEmail={guestEmail}
                    onAccountSession={changeAccountToken}
                    onOpenRegister={() =>
                      openRegister("pedido", {
                        prefill: {
                          name: trackedOrder.name,
                          phone: trackedOrder.phone,
                          email: guestEmail || undefined,
                        },
                        linkOrderKey: trackingKey ?? undefined,
                      })
                    }
                  />
                ) : null}
              </section>
            ) : null}

            {/* «Lo de siempre»: el último pedido terminado del
                cliente, repetible en dos toques — este botón lo
                carga en el carrito a precios de hoy (nombrando en
                el carrito lo que hoy ya no se puede servir) y
                «Ordenar ahora» lo envía. Vive solo aquí, arriba
                del historial; en Inicio no va ninguna tarjeta de
                repetición (decisión del dueño, 2026-12-01). */}
            {usual ? (
              <section
                aria-label={t("Lo de siempre")}
                data-usual-panel=""
                className="mt-8 rounded-2xl border border-[var(--border)] p-4"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-xl font-bold">{t("Lo de siempre")}</h3>
                  <span className="shrink-0 text-sm text-[var(--dim)]">
                    {shortBranchName(usual.order.branch)}
                    {" · "}
                    {usual.isDelivery
                      ? t("A domicilio")
                      : usual.order.fulfillment === "sala"
                        ? t("Comer aquí")
                        : t("Para recoger")}
                  </span>
                </div>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {t("Tu último pedido terminado, a precios de hoy: un toque lo carga y solo te queda confirmar.")}
                </p>
                <div className="mt-3 space-y-2.5">
                  {usual.rows.slice(0, 4).map((row, i) => (
                    <div key={i} className="flex items-center gap-3">
                      {row.photo ? (
                        <img
                          src={row.photo}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-black/5"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--space-surface-alt)] text-[var(--dim)] [&>svg]:h-5 [&>svg]:w-5"
                        >
                          <CategoryIcon name={row.category} />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate text-sm">
                        <b>{row.count} ×</b> {row.name}
                      </span>
                      <span className="shrink-0 text-sm font-semibold">
                        {money(row.cents)}
                      </span>
                    </div>
                  ))}
                  {usual.rows.length > 4 ? (
                    <p className="text-sm text-[var(--dim)]">
                      {t("y {n} platillos más", {
                        n: usual.rows.length - 4,
                      })}
                    </p>
                  ) : null}
                </div>
                <div className="mt-3 flex items-baseline justify-between border-t border-[var(--border)] pt-3">
                  <span className="text-sm font-semibold">{t("Total")}</span>
                  <span className="text-lg font-bold">
                    {money(usual.total)}
                    {usual.isDelivery ? (
                      <span className="ml-1 text-sm font-normal text-[var(--dim)]">
                        {t("+ envío")}
                      </span>
                    ) : null}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    reorderOrder(usual.order, { namedNotice: true })
                  }
                  className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 font-bold text-white"
                >
                  {t("Pedir lo de siempre")}
                </button>
              </section>
            ) : null}

            {/* «Volver a pedir»: los pedidos anteriores de este
                dispositivo, listos para repetirse en un toque. Los
                nuevos usan la foto de su carrito guardada en el
                dispositivo; los de antes de esa función se
                reconstruyen desde las líneas guardadas del pedido. */}
            {(() => {
              const cards = historyOrders.slice(0, 3);
              if (cards.length === 0) return null;
              return (
                <section className="mt-8">
                  <h3 className="text-xl font-bold">{t("Volver a pedir")}</h3>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    {t("Lo que ya pediste y te gustó, otra vez en un toque: se carga en tu carrito tal como lo pediste.")}
                  </p>
                  <div className="mt-3 space-y-3">
                    {cards.map((order) => {
                      const summary = order.lines
                        .map(
                          (line) =>
                            line.count +
                            " × " +
                            translateTicketPart(
                              lang,
                              "dish",
                              ticketLine(line).dish,
                            ),
                        )
                        .join(" · ");
                      return (
                        <article
                          key={order.id}
                          className="rounded-2xl border border-[var(--border)] p-4"
                        >
                          <p className="line-clamp-2 font-semibold">
                            {summary}
                          </p>
                          <p className="mt-1 text-sm text-[var(--dim)]">
                            {new Date(order.createdAt).toLocaleString(
                              localeFor(lang),
                              {
                                day: "numeric",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit",
                              },
                            )}
                            {" · "}
                            {money(order.total)}
                          </p>
                          <button
                            type="button"
                            onClick={() => reorderOrder(order)}
                            aria-label={t("Volver a pedir el pedido {code}: se carga en tu carrito tal como lo pediste", {
                              code: orderCodeLabel(order),
                            })}
                            className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-black px-4 font-bold text-white"
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              className="h-5 w-5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M3 12a9 9 0 1 0 2.6-6.4" />
                              <path d="M3 4v5h5" />
                            </svg>
                            {t("Volver a pedir")}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })()}

            {/* Historial compacto: cada pedido es una fila; al
                tocarla se despliega el detalle completo de la
                compra. */}
            {historyOrders.length > 0 ? (
              <section className="mt-8">
                <h3 className="text-xl font-bold">{t("Tus pedidos")}</h3>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {t("Toca un pedido para ver todos los detalles de tu compra.")}
                </p>
                <div className="mt-3 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)]">
                  {historyOrders.map((order) => {
                    const orderKey = keyByOrderId.get(order.id);
                    const isDelivery = order.fulfillment === "entrega";
                    const delivered = isOrderDelivered(order);
                    const finished = isDelivery
                      ? delivered
                      : order.stage >= 2;
                    const statusLabel = order.cancelledAt
                      ? t("Cancelado")
                      : isDelivery
                        ? deliveryHeadline(order, L).title
                        : (TRACKING_STAGES_I18N[lang][order.stage]?.title ??
                          t("Recibido"));
                    const summary = order.lines
                      .map(
                        (line) =>
                          line.count +
                          " × " +
                          translateTicketPart(
                            lang,
                            "dish",
                            ticketLine(line).dish,
                          ),
                      )
                      .join(" · ");
                    const open = expandedOrderId === order.id;
                    return (
                      <div key={order.id}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedOrderId(open ? null : order.id)
                          }
                          aria-expanded={open}
                          aria-label={
                            open
                              ? t("Ocultar los detalles del pedido {code}", {
                                  code: orderCodeLabel(order),
                                })
                              : t("Ver los detalles del pedido {code}", {
                                  code: orderCodeLabel(order),
                                })
                          }
                          className="flex w-full items-center gap-3 px-4 py-3 text-left"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">
                              {summary}
                            </span>
                            <span className="mt-0.5 block text-sm text-[var(--dim)]">
                              {t("Pedido {code}", {
                                code: orderCodeLabel(order),
                              })}
                              {" · "}
                              {new Date(order.createdAt).toLocaleString(
                                localeFor(lang),
                                {
                                  day: "numeric",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )}
                              {" · "}
                              {isDelivery
                                ? t("A domicilio")
                                : order.fulfillment === "sala"
                                  ? t("Comer aquí")
                                  : t("Para recoger")}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="block font-bold">
                              {money(order.total)}
                            </span>
                            <span
                              className={
                                "mt-0.5 inline-block rounded-full px-2 py-0.5 text-xs font-semibold " +
                                (finished
                                  ? "bg-[var(--space-surface-alt)] text-[var(--dim)]"
                                  : "bg-[#e6f7ee] text-[#067647]")
                              }
                            >
                              {statusLabel}
                            </span>
                          </span>
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            className={
                              "h-5 w-5 shrink-0 text-[var(--dim)] transition-transform duration-300 " +
                              (open ? "rotate-180" : "")
                            }
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="m6 9 6 6 6-6" />
                          </svg>
                        </button>
                        <div
                          className={
                            "grid transition-[grid-template-rows,opacity] duration-300 ease-in-out " +
                            (open
                              ? "grid-rows-[1fr] opacity-100"
                              : "grid-rows-[0fr] opacity-0")
                          }
                        >
                          <div className="overflow-hidden">
                            <div className="border-t border-[var(--border)] px-4 py-4">
                              <div className="space-y-3">
                                {order.lines.filter((line) => line.kind !== "market").map((line, i) => {
                                  const { dish, details } = ticketLine(line);
                                  return (
                                    <div key={i} className="flex gap-3 text-sm">
                                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--space-surface-alt)] font-bold">
                                        {line.count}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <p className="flex items-baseline justify-between gap-3">
                                          <b>
                                            {translateTicketPart(
                                              lang,
                                              "dish",
                                              dish,
                                            )}
                                          </b>
                                          <span className="shrink-0">
                                            {money(line.cents * line.count)}
                                          </span>
                                        </p>
                                        {details.length > 0 ? (
                                          <p className="mt-0.5 text-[var(--dim)]">
                                            {details
                                              .map(
                                                ([f, v]) =>
                                                  translateTicketPart(
                                                    lang,
                                                    "field",
                                                    f,
                                                  ) +
                                                  ": " +
                                                  translateTicketPart(
                                                    lang,
                                                    "value",
                                                    v,
                                                  ),
                                              )
                                              .join(" · ")}
                                          </p>
                                        ) : null}
                                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                                          {t("{count} × {price} c/u", {
                                            count: line.count,
                                            price: money(line.cents),
                                          })}
                                        </p>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                              <MarketOrderLines lines={order.lines} />
                              <div className="mt-4 border-t border-[var(--border)] pt-4">
                                <ReceiptBreakdown
                                  subtotal={order.subtotal - order.marketSubtotal}
                                  marketSubtotal={order.marketSubtotal}
                                  discount={order.discount}
                                  couponCode={order.couponCode}
                                  discountSource={order.discountSource}
                                  deliveryFee={order.deliveryFee}
                                  expressPassThrough={orderExpressPassThrough(order)}
                                  deliveryKm={order.deliveryKm}
                                  showDelivery={order.deliveryFee > 0}
                                  tps={order.tps}
                                  tvq={order.tvq}
                                  tip={order.tip}
                                  total={order.total}
                                  creditUsed={order.creditUsed}
                                  creditEarned={order.creditEarned}
                                />
                              </div>
                              <dl className="mt-4 space-y-2 border-t border-[var(--border)] pt-4 text-sm">
                                <div className="flex justify-between gap-3">
                                  <dt className="text-[var(--dim)]">
                                    {isDelivery ? t("Sale de") : t("Recoger en")}
                                  </dt>
                                  <dd className="text-right font-semibold">
                                    {order.branch}
                                  </dd>
                                </div>
                                {isDelivery && order.deliveryAddress ? (
                                  <div className="flex justify-between gap-3">
                                    <dt className="text-[var(--dim)]">
                                      {t("Dirección")}
                                    </dt>
                                    <dd className="text-right font-semibold">
                                      {order.deliveryAddress}
                                      {order.deliveryUnit
                                        ? t(" · Depto {unit}", {
                                            unit: order.deliveryUnit,
                                          })
                                        : ""}
                                    </dd>
                                  </div>
                                ) : null}
                                <div className="flex justify-between gap-3">
                                  <dt className="text-[var(--dim)]">{t("Pago")}</dt>
                                  <dd className="font-semibold">
                                    {order.paymentStatus === "pagado"
                                      ? t("Pagado en línea")
                                      : order.paymentStatus === "reembolsado"
                                        ? t("Reembolsado")
                                        : order.paymentStatus === "procesando"
                                          ? t("Pago en línea en proceso")
                                          : isDelivery
                                            ? t("Pagar al recibir")
                                            : t("Pagar al recoger")}
                                  </dd>
                                </div>
                              </dl>
                              {isDelivery && order.deliveryPhotoUrl ? (
                                <figure className="mt-4">
                                  <img
                                    src={order.deliveryPhotoUrl}
                                    alt={t("Foto de confirmación de la entrega tomada por el repartidor al entregar tu pedido")}
                                    className="w-full rounded-2xl border border-[var(--border)] object-cover"
                                  />
                                  <figcaption className="mt-1.5 text-sm text-[var(--dim)]">
                                    {t("Foto de confirmación de la entrega")}
                                    {order.deliveryPhotoAt
                                      ? t(", tomada a las {time}", {
                                          time: clockTime(
                                            order.deliveryPhotoAt,
                                            lang,
                                          ),
                                        })
                                      : ""}
                                    {order.courierName
                                      ? t(" por {name}", {
                                          name: order.courierName,
                                        })
                                      : ""}
                                    .
                                  </figcaption>
                                </figure>
                              ) : null}
                              {orderKey ? (
                                <button
                                  type="button"
                                  onClick={() => reorderOrder(order)}
                                  aria-label={t("Volver a pedir el pedido {code}: se carga en tu carrito tal como lo pediste", {
                                    code: orderCodeLabel(order),
                                  })}
                                  className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-black px-4 font-bold text-white"
                                >
                                  <svg
                                    aria-hidden="true"
                                    viewBox="0 0 24 24"
                                    className="h-5 w-5"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  >
                                    <path d="M3 12a9 9 0 1 0 2.6-6.4" />
                                    <path d="M3 4v5h5" />
                                  </svg>
                                  {t("Volver a pedir")}
                                </button>
                              ) : null}
                              {orderKey ? (
                                <OrderCancelControl
                                  order={order}
                                  orderKey={orderKey}
                                />
                              ) : null}
                              {finished && orderKey ? (
                                <div className="mt-4">
                                  <OrderFeedbackCard
                                    orderKey={orderKey}
                                    isDelivery={isDelivery}
                                  />
                                </div>
                              ) : null}
                              <OrderHelpCard
                                orderKey={orderKey ?? ""}
                                order={order}
                                isDelivery={isDelivery}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : !trackingKey && myOrdersList.length === 0 ? (
              <p className="mt-3 text-[var(--dim)]">
                {t("Todavía no haces un pedido desde este dispositivo. Cuando envíes uno, aquí verás si ya está en preparación o listo para recoger.")}
              </p>
            ) : trackedOrder == null &&
              !tracking.isPending &&
              myOrdersList.length === 0 ? (
              <p className="mt-3 text-[var(--dim)]">
                {t("No encontramos ese pedido. Si acabas de enviarlo, espera unos segundos y vuelve a abrir esta pestaña.")}
              </p>
            ) : null}
          </main>
        ) : null}

        {view === "cocina" ? (
          <Suspense
            fallback={<StaffViewSkeleton area="cocina" title={t("Cocina")} />}
          >
            <KitchenArea branch={branch} branchNotice={branchNotice} />
          </Suspense>
        ) : null}

        {view === "portal" ? (
          <Suspense
            fallback={<StaffViewSkeleton area="admin" title={t("Portal")} />}
          >
            <PortalArea
              items={menuItems}
              loading={menuQuery.isPending}
              error={menuQuery.isError}
              onRetry={() => void menuQuery.refetch()}
              onOpenOrders={() => setView("cocina")}
            />
          </Suspense>
        ) : null}

        {view === "repartidor" ? (
          <Suspense
            fallback={
              <StaffViewSkeleton area="repartidor" title={t("Repartidor")} />
            }
          >
            <CourierArea sharing={courierSharing} />
          </Suspense>
        ) : null}

        {view === "equipo" ? (
          <Suspense
            fallback={<StaffViewSkeleton area="admin" title={t("Equipo")} />}
          >
            <EquipoArea onNavigate={(target) => setView(target)} />
          </Suspense>
        ) : null}

        {view === "perfil" ? (
          <ProfileView
            profileKey={profileKey}
            accountToken={accountToken}
            onAccountTokenChange={changeAccountToken}
            onOpenCredit={() => openCredit("perfil")}
            onOpenReferral={() => openReferral("perfil")}
            onOpenRegister={() => openRegister("perfil")}
            wallet={wallet.data ?? null}
            walletLoading={wallet.isPending}
            favorites={myFavorites}
            menu={menu}
            percentPromoFor={percentPromoFor}
            onOpenDish={(index) => {
              setView("menu");
              openDish(index);
            }}
            onToggleFavorite={toggleFavorite}
            onShareDish={shareDishFor}
            onOpenOrders={() => setView("pedido")}
            savedAddresses={savedAddresses}
            onManageAddresses={() => setLocationOpen(true)}
            onSavedAddressesChange={changeSavedAddresses}
            onRemoveSavedAddress={removeSavedAddress}
            branch={branch}
            fulfillment={fulfillment}
            prefs={devicePrefs}
            onPrefsChange={saveDevicePrefs}
            branches={BRANCHES}
            onAdoptProfileKey={adoptProfileKey}
          />
        ) : null}

        {view === "credito" && accountToken ? (
          <CreditScreenView
            token={accountToken}
            profileKey={profileKey}
            items={availableItems}
            onBack={() => setView(creditOrigin)}
            onOrderNow={() => setView("menu")}
            onGift={() => setView("regalar")}
            onClaim={(code) => {
              setGiftCode(code.toUpperCase());
              setView("regalo");
            }}
            onInvite={() => openReferral("credito")}
          />
        ) : null}

        {view === "invita" && accountToken ? (
          <ReferralScreenView
            token={accountToken}
            onBack={() => setView(invitaOrigin)}
          />
        ) : null}

        {view === "regalar" ? (
          <GiftPurchaseView
            token={accountToken}
            profileKey={profileKey}
            publishableKey={
              embeddedAvailable
                ? (stripeStatus.data?.publishableKey ?? null)
                : null
            }
            returnBaseUrl={stripeStatus.data?.appUrl || null}
            onEmbeddedUnavailable={() => setEmbeddedUnavailable(true)}
            onBack={() => setView(accountToken ? "credito" : "menu")}
            onDone={() => setView(accountToken ? "credito" : "menu")}
          />
        ) : null}

        {view === "regalo" ? (
          <GiftClaimView
            initialCode={giftCode}
            token={accountToken}
            profileKey={profileKey}
            onAdoptProfileKey={adoptProfileKey}
            onAuthenticated={(newToken) => changeAccountToken(newToken)}
            onBack={() => setView(accountToken ? "credito" : "menu")}
            onGoCredit={() => openCredit("menu")}
            onGoMenu={() => setView("menu")}
          />
        ) : null}

        {view === "registro" ? (
          <RegisterView
            profileKey={profileKey}
            onAdoptProfileKey={adoptProfileKey}
            prefillName={registroPrefill.name}
            prefillPhone={registroPrefill.phone}
            prefillEmail={registroPrefill.email}
            savedAddresses={savedAddresses}
            onSavedAddressesChange={changeSavedAddresses}
            publishableKey={
              stripeStatus.data?.connected &&
              stripeStatus.data.publishableKey
                ? stripeStatus.data.publishableKey
                : null
            }
            returnBaseUrl={stripeStatus.data?.appUrl || null}
            hasOrderToLink={registroLinkOrderKey != null}
            onSession={(newToken) => {
              changeAccountToken(newToken);
              // La oferta tras comprar como invitado: su pedido se
              // liga solo a la cuenta que acaba de nacer/entrar.
              if (registroLinkOrderKey) {
                const orderKeyToLink = registroLinkOrderKey;
                void api
                  .linkGuestOrder({ token: newToken, orderKey: orderKeyToLink })
                  .then(() => {
                    void queryClient.invalidateQueries({
                      queryKey: ["account-orders"],
                    });
                    void queryClient.invalidateQueries({
                      queryKey: ["my-orders"],
                    });
                  })
                  .catch(() => {
                    // El pedido sigue consultable con su enlace
                    // privado; la liga se puede hacer a mano.
                  });
              }
            }}
            onFinish={closeRegister}
            onCancel={closeRegister}
          />
        ) : null}

      </div>

      {/* Vigilancia de ubicación del repartidor: vive en la raíz
          para seguir reportando aunque se cambie de pestaña. */}
      <CourierLocationSharer onStatusChange={setCourierSharing} />

      {/* Toast flotante del aviso de ubicación: aparece cuando la
          app cambia sola a la sucursal más cercana y se desvanece
          solo a los ~4 segundos. No se monta mientras la hoja de
          «Direcciones» está abierta (ella muestra el mismo aviso
          en su línea de estado); la llave por serie reinicia su
          ciclo si el cliente fija otra ubicación enseguida. */}
      {locationNotice && !locationOpen ? (
        <LocationToast
          key={locationNoticeSeq}
          text={locationNotice}
          onClose={() => setLocationNotice("")}
        />
      ) : null}


      {/* Grupo flotante inferior (estilo Uber Eats, pedido del dueño
          el 2026-12-05): un círculo de perfil a la izquierda, la
          pastilla de navegación al centro y el círculo del carrito
          a la derecha, flotando sobre el contenido con sombra suave
          y despegados del indicador de inicio del iPhone. Reemplaza
          a la antigua barra inferior pegada y a la barra «Ver el
          carrito»: con artículos, junto al círculo aparece la
          pastilla roja con el total, que abre el carrito igual que
          aquella. La pastilla central ES la navegación principal
          (conserva su nombre accesible y las reglas de la
          separación: sin sesión del personal solo trae Inicio y
          Pedidos; las áreas del personal se suman solo con su
          sesión vigente). El círculo del carrito conserva el id
          «cart-bag-button»: es el destino del vuelo del platillo
          de Movimiento pro y quien rebota cuando aterriza. */}
      <div
        data-floating-cluster=""
        className="fixed inset-x-0 bottom-0 z-30 px-3"
        style={{
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.625rem)",
        }}
      >
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2">
          <button
            type="button"
            data-cluster-profile=""
            onClick={() => setView("perfil")}
            aria-label={t("Ir a tu perfil")}
            aria-pressed={view === "perfil"}
            aria-current={view === "perfil" ? "page" : undefined}
            className={
              "flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.18)] ring-1 ring-black/5 " +
              (view === "perfil"
                ? "bg-black text-white"
                : "bg-[var(--surface)] text-[var(--text)]")
            }
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="8" r="4" />
              <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
            </svg>
          </button>
          <nav
            aria-label={t("Navegación principal")}
            className="flex h-[52px] min-w-0 flex-1 items-stretch gap-0.5 rounded-full bg-[var(--surface)] px-1.5 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.18)] ring-1 ring-black/5"
          >
            {navItems.map((item) => {
              const itemActive = view === item.value;
              // Con las tres áreas del personal Y la pastilla del
              // total a la vez, la pastilla no da para todas las
              // etiquetas: quedan solo los iconos y la etiqueta de
              // la sección activa (su nombre accesible no cambia).
              const itemShowLabel = !compactNavLabels || itemActive;
              // Market en vista previa (flag apagado, sesión del
              // personal): un punto ámbar discreto sobre la pestaña
              // avisa que el cliente todavía no la ve.
              const itemMarketPreview =
                item.value === "market" &&
                !(content?.marketEnabled) &&
                staffRoles.size > 0;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={itemActive}
                  aria-current={itemActive ? "page" : undefined}
                  aria-label={t(item.label)}
                  onPointerDown={() => {
                    // La precarga arranca al tocar la pestaña, antes
                    // del clic: la vista del personal abre ya con datos.
                    if (item.value === "cocina")
                      prefetchStaffArea(queryClient, "cocina", branch);
                    else if (item.value === "portal")
                      prefetchStaffArea(queryClient, "admin", branch);
                    else if (item.value === "repartidor")
                      prefetchStaffArea(queryClient, "repartidor", branch);
                  }}
                  onClick={() => setView(item.value)}
                  className={
                    "flex min-w-0 flex-1 flex-col items-center justify-center gap-0 rounded-full px-1 " +
                    (item.value === "market" ? "relative " : "") +
                    (itemActive
                      ? "bg-black font-bold text-white"
                      : "font-medium text-[var(--dim)]")
                  }
                >
                  {itemMarketPreview ? (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-white"
                    />
                  ) : null}
                  {item.icon}
                  {itemShowLabel ? (
                    <span className={navLabelSizeClass + " leading-none"}>
                      {t(item.label)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
          {cartTotalVisible ? (
            <button
              key={cartPopKey}
              type="button"
              data-cart-total-pill=""
              onClick={() => setCartOpen(true)}
              aria-label={t("Ver el carrito, {n} artículos, total {total}", {
                n: cartQuantity,
                total: money(bagTotalCents),
              })}
              className="cart-pop flex h-[52px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 font-bold text-white shadow-[0_8px_24px_rgba(0,0,0,0.18)]"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 7h16l-1.2 12.2a1.8 1.8 0 0 1-1.8 1.6H7a1.8 1.8 0 0 1-1.8-1.6L4 7z" />
                <path d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10" />
              </svg>
              <span className="whitespace-nowrap text-[15px] tabular-nums">
                {money(bagTotalCents)}
              </span>
            </button>
          ) : null}
          <button
            type="button"
            id="cart-bag-button"
            data-cluster-cart=""
            onClick={() => setCartOpen(true)}
            onAnimationEnd={(event) => {
              // Solo el rebote del propio botón lo apaga (el pop
              // del distintivo de adentro también burbujea).
              if (event.target === event.currentTarget) setBagBouncing(false);
            }}
            aria-label={
              cartQuantity > 0
                ? t("Abrir el carrito, {n} artículos", { n: cartQuantity })
                : t("Abrir el carrito")
            }
            className={
              "relative flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.18)] ring-1 ring-black/5 " +
              (cartQuantity > 0
                ? "bg-[var(--accent)] text-white"
                : "bg-[var(--surface)] text-[var(--text)]") +
              (bagBouncing ? " bag-bounce" : "")
            }
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h16l-1.2 12.2a1.8 1.8 0 0 1-1.8 1.6H7a1.8 1.8 0 0 1-1.8-1.6L4 7z" />
              <path d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10" />
            </svg>
            {cartQuantity > 0 ? (
              <span
                key={cartPopKey}
                className="cart-pop absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-xs font-bold tabular-nums text-[var(--accent)] ring-1 ring-black/10"
              >
                {cartQuantity}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* La ficha del platillo (BuilderDialog) se pinta DESPUÉS del
          panel del carrito, más abajo en este mismo árbol: ambos
          viven en z-40 y, con el mismo nivel, manda el orden del
          documento. Antes la ficha quedaba DEBAJO del carrito y
          abrir un platillo desde «Completa tu pedido» o desde el
          menú completo del carrito la dejaba invisible. */}
      {cartOpen ? (
        <CartPanel
          cart={cart}
          setCart={setCart}
          menu={menu}
          menuItems={menuItems}
          categories={categories}
          onOpenDish={openDish}
          branch={branch}
          name={name}
          setName={setName}
          phone={phone}
          setPhone={setPhone}
          pickupTime={pickupTime}
          setPickupTime={setPickupTime}
          tipPercent={tipPercent}
          setTipPercent={chooseTipPercent}
          fulfillment={fulfillment}
          setFulfillment={chooseFulfillment}
          localMode={localMode}
          deliveryMode={deliveryMode}
          setDeliveryMode={setDeliveryMode}
          deliveryAddress={deliveryAddress}
          setDeliveryAddress={(value) => {
            setDeliveryAddress(value);
            resetQuote();
          }}
          addressSuggestions={addressSuggestions}
          suggestionsOpen={suggestionsOpen}
          setSuggestionsOpen={setSuggestionsOpen}
          onPickAddress={pickAddress}
          deliveryPostal={deliveryPostal}
          setDeliveryPostal={(value) => {
            setDeliveryPostal(value);
            resetQuote();
          }}
          deliveryUnit={deliveryUnit}
          setDeliveryUnit={setDeliveryUnit}
          deliveryHandoff={deliveryHandoff}
          setDeliveryHandoff={setDeliveryHandoff}
          deliveryAccessCode={deliveryAccessCode}
          setDeliveryAccessCode={setDeliveryAccessCode}
          deliveryNotes={deliveryNotes}
          setDeliveryNotes={setDeliveryNotes}
          deliveryQuote={activeQuote}
          quoteBusy={quoteBusy}
          quoteError={currentQuoteError}
          slots={branchSlots}
          branchNotice={branchNotice}
          message={cartMessage}
          cartProblems={cartProblems}
          onFixCartProblem={fixCartProblem}
          busy={createOrder.isPending || startCardPayment.isPending || payWithSavedCard.isPending || startEmbeddedCardPayment.isPending || confirmEmbeddedCardPayment.isPending}
          embeddedPublishableKey={
            embeddedAvailable
              ? (stripeStatus.data?.publishableKey ?? null)
              : null
          }
          embeddedReturnBaseUrl={stripeStatus.data?.appUrl || null}
          embeddedPayRef={embeddedPayRef}
          embeddedPhase={embeddedPhase}
          onEmbeddedPhase={setEmbeddedPhase}
          onEmbeddedPaid={(status) => {
            const key = embeddedKeyRef.current;
            if (key) {
              // Stripe.js ya confirmó el cargo en el propio panel:
              // si el cargo pasó («succeeded» o «processing») suena
              // el tintineo de compra, una vez por pedido. Si el
              // banco aún pide su verificación («requires_action»)
              // el pago no está cerrado y no suena nada. La
              // confirmación del servidor va detrás en todos los
              // casos, sin repetir el sonido.
              if (status === "succeeded" || status === "processing") {
                playPurchaseSuccessChimeOnce(key);
              }
              // La pantalla «Haciendo tu pedido…» vuelve a salir
              // mientras el servidor confirma el cargo; al navegar
              // al seguimiento pasa a «confirmado» y se retira.
              if (orderFlowSummaryRef.current) {
                beginOrderFlow(orderFlowSummaryRef.current);
              }
              confirmEmbeddedCardPayment.mutate({ key });
            }
            // El cargo ya se resolvió en el formulario: el
            // guardado diferido del perfil se suelta ahora, cuando
            // su refresco de billetera ya no desmonta nada.
            flushPendingProfileSave();
          }}
          onEmbeddedUnavailable={() => setEmbeddedUnavailable(true)}
          onEmbeddedFallback={() => {
            // El camino incrustado se abandona: el guardado
            // diferido se suelta antes de seguir por el respaldo
            // (cuyos propios desenlaces guardan el perfil otra
            // vez; el guardado se salta solo si nada cambió).
            flushPendingProfileSave();
            const cardArgs = lastCardArgsRef.current;
            if (cardArgs) {
              // El pedido ya nació en el intento incrustado: la
              // sesión de Stripe se crea sobre ese mismo pedido.
              if (orderFlowSummaryRef.current) {
                beginOrderFlow(orderFlowSummaryRef.current);
              }
              startCardPayment.mutate(cardArgs);
            } else {
              // El formulario ni siquiera cargó (aún no hay datos
              // de un intento): se apaga el modo incrustado y el
              // envío normal del pedido cae solo al pago de
              // siempre, porque la función incrustada ya se
              // desregistró al fallar la carga.
              setEmbeddedUnavailable(true);
              submitOrder();
            }
          }}
          saveCard={saveCard}
          onSaveCardChange={setSaveCard}
          payMethod={payMethod}
          setPayMethod={setPayMethod}
          walletCards={walletCards}
          selectedCardId={selectedCardId}
          onSelectCard={setSelectedCardId}
          payingWithSavedCard={payWithSavedCard.isPending}
          stripe={stripeStatus.data ?? null}
          appliedPromo={appliedPromo}
          onApplyPromo={setAppliedPromo}
          onRemovePromo={() => setAppliedPromo(null)}
          onClose={() => {
            // Cerrar el carrito también suelta el guardado
            // diferido: el cliente se fue sin pagar en el panel y
            // sus datos igual quedan para la próxima.
            flushPendingProfileSave();
            setCartOpen(false);
          }}
          onSubmit={submitOrder}
          creditChoice={creditChoice}
          setCreditChoice={setCreditChoice}
          creditCustom={creditCustom}
          setCreditCustom={setCreditCustom}
          profileKey={profileKey}
          onAdoptProfileKey={adoptProfileKey}
          accountToken={accountToken}
          onAccountSession={changeAccountToken}
          onOpenRegister={(prefill) =>
            openRegister("menu", { fromCart: true, prefill })
          }
          guestEmail={guestEmail}
          setGuestEmail={setGuestEmail}
          fieldErrors={cartFieldErrors}
          clearFieldError={clearCartFieldError}
          marketLines={marketCart}
          onMarketQty={setMarketQty}
          onMarketRemove={removeMarketLine}
        />
      ) : null}
      {draft ? (
        <BuilderDialog
          draft={draft}
          setDraft={setDraft}
          menu={menu}
          items={availableItems}
          scheduledMenus={scheduledMenuDefs}
          branch={branch}
          fulfillment={fulfillment}
          promo={percentPromoFor(menu[draft.product]?.key ?? "")}
          promoApplied={
            appliedPromo != null &&
            percentPromoFor(menu[draft.product]?.key ?? "")?.code ===
              appliedPromo.code
          }
          onApplyPromo={setAppliedPromo}
          onClose={() => setDraft(null)}
          onAdd={addDraftToCart}
          enteredViaPhoto={dishEnteredViaPhoto}
          onAddFlight={(photo, rect) =>
            launchBagFlight(
              photo,
              rect,
              (menu[draft.product]?.name ?? "•").trim().charAt(0).toUpperCase() || "•",
            )
          }
          isFavorite={favoriteKeys.includes(menu[draft.product]?.key ?? "")}
          onToggleFavorite={() =>
            toggleFavorite(menu[draft.product]?.key ?? "")
          }
          onShare={() => {
            const entry = menu[draft.product];
            const itemData = availableItems[draft.product];
            if (!entry) return;
            openShare({
              name: tx(entry.name),
              description: tx(
                itemData?.description ||
                  describeDish(entry, draft.variant),
              ),
              priceText: money(entry.variants[draft.variant] ?? 0),
            });
          }}
        />
      ) : null}
      {/* Los platillos volando a la bolsa: clones fijos sobre
          todo (z-90), sin recibir toques; al aterrizar, la bolsa
          del encabezado rebota. */}
      {bagFlights.map((flight) => (
        <FlyToBagClone key={flight.id} flight={flight} onLand={landBagFlight} />
      ))}
      {/* La foto expandiéndose a la ficha: un solo clon fijo
          (z-70, bajo los vuelos a la bolsa), sin recibir toques;
          al terminar se desvanece sobre la foto de la cabecera. */}
      {dishFlight ? (
        <DishExpandClone
          key={dishFlight.id}
          flight={dishFlight}
          onDone={(id) =>
            setDishFlight((prev) => (prev && prev.id === id ? null : prev))
          }
        />
      ) : null}
      {checkoutLink ? (
        <div
          className="backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          style={{ "--backdrop-bg": "rgba(0, 0, 0, 0.5)" } as React.CSSProperties}
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-link-title"
        >
          <div className="sheet-in w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
            <h2 id="checkout-link-title" className="text-xl font-bold">
              {t("Tu pedido ya entró a cocina")}
            </h2>
            <p className="mt-2 text-sm text-[var(--dim)]">
              {t("Falta el pago. Toca el botón para abrir la página segura de Stripe y pagar con tu tarjeta; al terminar, vuelve aquí y tu pedido se marca como pagado solo.")}
              {!checkoutLink.livemode
                ? t(" La cuenta está en modo de prueba: usa la tarjeta 4242 4242 4242 4242, cualquier fecha futura y cualquier CVC; ningún cargo es real.")
                : ""}
            </p>
            <a
              href={checkoutLink.url}
              target="_blank"
              rel="noreferrer"
              className="mt-4 flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 font-semibold text-white"
            >
              {t("Ir a pagar a Stripe")}
            </a>
            <button
              type="button"
              onClick={() => setCheckoutLink(null)}
              className="mt-2 flex min-h-11 w-full items-center justify-center rounded-lg px-4 font-semibold"
            >
              {t("Pagar después · Ver mi pedido")}
            </button>
            <p className="mt-1 text-center text-xs text-[var(--dim)]">
              {fulfillment === "entrega"
                ? t("La entrega a domicilio se paga solo con tarjeta: sin el pago confirmado, tu pedido no sale a entrega. El enlace también queda en tu seguimiento.")
                : t("Si no completas el pago, tu pedido queda como «pagar al recoger»; el enlace también queda en tu seguimiento.")}
            </p>
          </div>
        </div>
      ) : null}
      {bankRedirect ? (
        <div
          className="backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          style={{ "--backdrop-bg": "rgba(0, 0, 0, 0.5)" } as React.CSSProperties}
          role="dialog"
          aria-modal="true"
          aria-labelledby="bank-redirect-title"
        >
          <div className="sheet-in w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
            <h2 id="bank-redirect-title" className="text-xl font-bold">
              {t("Tu banco pide confirmar el pago")}
            </h2>
            <p className="mt-2 text-sm text-[var(--dim)]">
              {t("Tu pedido ya entró. Tu banco quiere confirmar que eres tú: toca el botón para ir a su página segura y confirmar; al terminar, vuelve aquí y tu pedido se marca como pagado solo.")}
            </p>
            <a
              href={bankRedirect.url}
              target="_blank"
              rel="noreferrer"
              className="mt-4 flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 font-semibold text-white"
            >
              {t("Ir a confirmar con mi banco")}
            </a>
            <button
              type="button"
              onClick={() => setBankRedirect(null)}
              className="mt-2 flex min-h-11 w-full items-center justify-center rounded-lg px-4 font-semibold"
            >
              {t("Confirmar después · Ver mi pedido")}
            </button>
            <p className="mt-1 text-center text-xs text-[var(--dim)]">
              {t("Si no completas la confirmación, tu pedido no queda pagado: en recogida puedes pagar al recoger, y en entrega tendrás que pedir de nuevo con otra forma de pago.")}
            </p>
          </div>
        </div>
      ) : null}
      {locationOpen ? (
        <LocationSheet
          myLocation={myLocation}
          savedAddresses={savedAddresses}
          currentBranch={branch}
          query={locQuery}
          onQueryChange={setLocQuery}
          suggestions={locSuggestions}
          onPickSuggestion={pickLocSuggestion}
          busy={locBusy}
          error={locError}
          notice={locationNotice}
          onUseCurrentLocation={useCurrentLocation}
          onSelectBranch={(next) => {
            changeBranch(next);
            setLocationOpen(false);
          }}
          onApplySaved={applyLocation}
          onRemoveSaved={removeSavedAddress}
          onClearLocation={clearLocation}
          onClose={() => setLocationOpen(false)}
        />
      ) : null}
      {shareTarget ? (
        <div
          className="backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          style={{ "--backdrop-bg": "rgba(0, 0, 0, 0.5)" } as React.CSSProperties}
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-dish-title"
          onClick={() => setShareTarget(null)}
        >
          <div
            className="sheet-in w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="share-dish-title" className="text-xl font-bold">
                {t("Compartir este platillo")}
              </h2>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                aria-label={t("Cerrar")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <p className="mt-1 font-bold">{shareTarget.name}</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
              {shareTarget.text}
            </p>
            {typeof navigator !== "undefined" && "share" in navigator ? (
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    try {
                      await navigator.share({
                        title: "El Mariachi",
                        text: shareTarget.text,
                      });
                      setShareTarget(null);
                    } catch {
                      // El cliente cerró el menú Compartir del
                      // sistema: la hoja sigue abierta con las demás
                      // opciones.
                    }
                  })();
                }}
                className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-black px-4 font-semibold text-white"
              >
                <ShareGlyph className="h-5 w-5" />
                {t("Más opciones para compartir")}
              </button>
            ) : null}
            <a
              href={
                "https://wa.me/?text=" + encodeURIComponent(shareTarget.text)
              }
              target="_blank"
              rel="noreferrer"
              aria-label={t("Compartir {name} por WhatsApp", {
                name: shareTarget.name,
              })}
              className="mt-2 flex min-h-12 w-full items-center justify-center gap-2.5 rounded-lg bg-[#25d366] px-4 font-bold text-[#06351d]"
            >
              <WhatsAppGlyph className="h-6 w-6 shrink-0" />
              {t("Compartir por WhatsApp")}
            </a>
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const text = shareTarget.text;
                  try {
                    await navigator.clipboard.writeText(text);
                    setShareCopied(true);
                    return;
                  } catch {
                    // El portapapeles del sistema no siempre está
                    // disponible dentro de la app: se intenta con el
                    // método clásico de seleccionar un texto oculto.
                  }
                  try {
                    const area = document.createElement("textarea");
                    area.value = text;
                    area.style.position = "fixed";
                    area.style.opacity = "0";
                    document.body.appendChild(area);
                    area.select();
                    document.execCommand("copy");
                    document.body.removeChild(area);
                    setShareCopied(true);
                  } catch {
                    setShareCopied(false);
                  }
                })();
              }}
              className="mt-2 flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--space-surface-alt)] px-4 font-semibold"
            >
              {shareCopied
                ? t("¡Copiado! Pégalo donde quieras.")
                : t("Copiar la recomendación")}
            </button>
          </div>
        </div>
      ) : null}
      {orderFlow ? (
        <OrderFlowOverlay
          flow={orderFlow}
          onDone={() => setOrderFlow(null)}
          screen={content?.orderScreen ?? null}
        />
      ) : null}
      {showSplash ? (
        <div
          role="presentation"
          aria-hidden="true"
          className="splash-overlay fixed inset-0 z-[100] flex items-center justify-center bg-white"
          style={{ pointerEvents: splashFading ? "none" : "auto" }}
        >
          <img
            src={logoImg}
            alt=""
            draggable={false}
            className="splash-logo h-auto w-[72%] max-w-[340px]"
          />
        </div>
      ) : null}
    </div>
    </LangContext.Provider>
  );
}
