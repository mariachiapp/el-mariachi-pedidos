// El Mariachi Pedidos — app de pedidos para recoger o a domicilio con
// interfaz estilo app internacional de delivery: menú en filas con foto,
// constructor a pantalla completa con opciones en lista, carrito
// flotante y navegación inferior. Los precios se muestran desde el
// catálogo compartido, pero el servidor siempre recalcula al ordenar
// (incluido el envío: $1.49/km desde la sucursal elegida).

import {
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
import {
  fetchRouteGeometry,
  mapsDirectionsUrl,
  mountTrackingMap,
  type TrackingMapHandle,
} from "./map";
import { api, type ApiRequest, type ApiResponse } from "./api";
import { MascotTracking } from "./mascot";
import { ExpressAnnouncementTracker } from "./express-announce";
import { PhoneInput, isValidPhoneValue } from "./phone-input";
import {
  EmbeddedPaymentSection,
  preloadEmbeddedStripe,
  type EmbeddedPayFn,
  type EmbeddedPhase,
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
choiceGroups,
describeDish,
discountedCents,
isCustomKind,
isOrderDelivered,
isOrderPickedUp,
isMeatVariantKind,
isOptionUnavailable,
modifiersFor,
optionGroupLabel,
orderTotals,
pickupSlotsForHours,
priceLine,
promoDiscountCents,
tacoCount,
ticketLine,
tipCentsFor,
type Branch,
type CustomSelection,
type DayHours,
type LineInput,
type MenuEntry,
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
import {
COMPLAINT_ISSUES_I18N,
COMPLAINT_WISHES_I18N,
DAY_NAMES_I18N,
FEEDBACK_ISSUES_I18N,
FEEDBACK_RATING_LABELS_I18N,
HANDOFF_LABELS_I18N,
TRACKING_STAGES_I18N,
complaintIssueLabel,
complaintWishLabel,
feedbackIssueLabel,
localeFor,
translateTicketPart,
} from "../../server/src/i18n";
import logoImg from "./assets/logo-wordmark.jpg";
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

type Order = ApiResponse<typeof api, "createOrder">["order"];
type CourierData = ApiResponse<typeof api, "listCouriers">["couriers"][number];
type FeedbackData = NonNullable<
  ApiResponse<typeof api, "getOrderFeedback">["feedback"]
>;
type FeedbackEntryData = ApiResponse<
  typeof api,
  "listOrderFeedback"
>["entries"][number];
type ComplaintData = NonNullable<
  ApiResponse<typeof api, "getOrderComplaint">["complaint"]
>;
type ComplaintEntryData = ApiResponse<
  typeof api,
  "listOrderComplaints"
>["entries"][number];
// Contenido de Marketing (portada, logo, destacados, oferta y
// cupones vigentes) tal como lo devuelve el servidor.
type SiteContentData = ApiResponse<typeof api, "getSiteContent">["content"];
type PublicPromotionData = SiteContentData["promotions"][number];
type AdminPromotionData = ApiResponse<
  typeof api,
  "listPromotions"
>["promotions"][number];
type View = "menu" | "pedido" | "cocina" | "portal" | "repartidor" | "perfil";

const money = (cents: number) => "$" + (cents / 100).toFixed(2);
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
function whatsappLink(phone: string, message: string): string | null {
  const digits = whatsappDigits(phone);
  if (digits.length < 11 || digits.length > 15) return null;
  return "https://wa.me/" + digits + "?text=" + encodeURIComponent(message);
}

// El aviso que la cocina le manda AL CLIENTE según el momento del
// pedido: qué dice el botón y el mensaje completo que se abre en
// WhatsApp dirigido al teléfono que el cliente dejó al pedir. Sale
// en el idioma que la cocina está viendo (el del selector ES/FR/EN).
function kitchenWhatsAppNotice(
  order: Order,
  L: LangApi,
): { hint: string; message: string } {
  const { t } = L;
  const firstName = order.name.trim().split(/\s+/)[0] ?? "";
  const head = t(
    "Hola{first}, te escribimos de Pozolería El Mariachi ({branch}) por tu pedido #{id}: ",
    {
      first: firstName ? " " + firstName : "",
      branch: order.branch,
      id: order.id,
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
      "Hola, soy {name}. Hice el pedido #{id} en la app de Pozolería El Mariachi ({branch}):\n{lines}\nTotal: {total}",
      { name: order.name, id: order.id, branch: order.branch, lines, total: money(order.total) },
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
function WhatsAppGlyph({ className }: { className?: string }) {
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
      aria-label={t("Llamar a El Mariachi al {phone} por tu pedido #{id}", {
        phone: phone.display,
        id: order.id,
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
        <p className="mt-3 text-sm text-[var(--dim)]">
          {t("Cargando tu queja…")}
        </p>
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
              <span className="rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-semibold text-[#b02a12]">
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
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-4 grid gap-2">
        <button
          type="button"
          onClick={send}
          disabled={submit.isPending}
          aria-label={t("Enviar mi queja al restaurante por mi pedido #{id}", {
            id: order.id,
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
        className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl border border-[#d92d20] px-4 font-bold text-[#b02a12]"
      >
        {t("Cancelar pedido")}
      </button>
      {sheetOpen ? (
        <CancelOrderSheet
          title={t("Cancelar el pedido #{id}", { id: order.id })}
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
              <p className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 font-bold text-[#b02a12]">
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-order-title"
    >
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <h3 id="cancel-order-title" className="text-xl font-extrabold">
          {title}
        </h3>
        {children}
        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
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
              className="flex min-h-14 w-full items-center justify-center rounded-xl bg-[#b02a12] px-4 text-base font-bold text-white disabled:opacity-60"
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
function useLockPageScroll(locked: boolean) {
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
type MenuItemData = ApiResponse<typeof api, "getMenu">["items"][number];

// Una portada del carrusel de Inicio (acción listHeroSlides).
type HeroSlideData = ApiResponse<
  typeof api,
  "listHeroSlides"
>["slides"][number];

// Las portadas se guardan en el dispositivo para que la primera
// portada salga en la primera pintura al volver a abrir la app,
// mientras llega la lista fresca del servidor. La foto misma la
// guarda el navegador (el servidor la sirve con caché inmutable).
const HERO_SLIDES_CACHE_KEY = "mariachi-hero-slides-v1";

function readCachedHeroSlides(): HeroSlideData[] | null {
  try {
    const raw = window.localStorage.getItem(HERO_SLIDES_CACHE_KEY);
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

function saveCachedHeroSlides(slides: HeroSlideData[]): void {
  try {
    window.localStorage.setItem(
      HERO_SLIDES_CACHE_KEY,
      JSON.stringify(slides),
    );
  } catch {
    // Sin almacenamiento: la app sigue igual, solo sin caché.
  }
}

// Un pedido del historial tal como lo devuelve el servidor (acción
// getMyOrders): trae sus líneas ya cotizadas y guardadas, su sucursal,
// su forma de entrega, su domicilio y su propina — todo lo que
// «Volver a pedir» necesita para reconstruir el carrito de los
// pedidos hechos antes de que se guardara la foto del carrito.
type MyOrderData = ApiResponse<typeof api, "getMyOrders">["orders"][number];

// Estado y horario de una sucursal tal como los devuelve el servidor
// (acción getBranchSettings): lo que el dueño dejó en el portal.
type BranchSettingsData =
  ApiResponse<typeof api, "getBranchSettings">["branches"][number];

// Convierte el platillo del servidor a la entrada de catálogo que usan
// el constructor y la cotización del cliente, para la sucursal
// elegida: las opciones (carnes y demás) marcadas no disponibles solo
// en esa sucursal viajan en la entrada, para que el constructor las
// deshabilite y priceLine las rechace igual que el servidor.
function toMenuEntry(item: MenuItemData, branch?: string): MenuEntry {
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
  if (base?.meat) entry.meat = base.meat;
  return entry;
}

// Grupos de opciones que el dueño puede apagar por sucursal en un
// platillo del portal: sus grupos de elección más, si la presentación
// es la carne, el grupo de presentaciones con su nombre visible.
interface OptionGroupDef {
  group: string;
  label: string;
  options: string[];
}

function optionGroupsForItem(item: MenuItemData): OptionGroupDef[] {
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
function isOptionOffAt(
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
function productPhoto(item: MenuItemData): string {
  return item.photoUrl ?? DISH_PHOTOS[item.key] ?? CATEGORY_PHOTOS[item.category] ?? tacosImg;
}

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "pedido-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e9).toString(36);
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
type StaffArea = "cocina" | "repartidor" | "admin";

function staffTokenStorage(area: StaffArea): string {
  return "mariachi.staffToken." + area;
}

function loadStaffToken(area: StaffArea): string | null {
  try {
    const saved = window.localStorage.getItem(staffTokenStorage(area));
    return saved && saved.length >= 16 ? saved : null;
  } catch {
    return null;
  }
}

function saveStaffToken(area: StaffArea, token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(staffTokenStorage(area), token);
    } else {
      window.localStorage.removeItem(staffTokenStorage(area));
    }
  } catch {
    // Sin almacenamiento: la sesión vale mientras la app esté abierta.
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
          <span className="block text-sm font-semibold text-[#b02a12]">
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
  children,
}: {
  title: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  const { t } = useLang();
  return (
    <section className="mt-7">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold">{title}</h3>
        {required ? (
          <span className="shrink-0 rounded-full bg-[var(--space-surface-alt)] px-2.5 py-1 text-xs font-semibold text-[var(--dim)]">
            {t("Obligatorio")}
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
  promo,
  promoApplied,
  onApplyPromo,
  onClose,
  onAdd,
  isFavorite,
  onToggleFavorite,
  onShare,
}: {
  draft: LineInput;
  setDraft: (draft: LineInput) => void;
  menu: MenuEntry[];
  items: MenuItemData[];
  // Promoción de porcentaje vigente que cubre este platillo (la de
  // mayor descuento): el constructor muestra el precio ya rebajado
  // y deja aplicar el cupón sin salir al carrito.
  promo: PublicPromotionData | null;
  promoApplied: boolean;
  onApplyPromo: (promo: PublicPromotionData) => void;
  onClose: () => void;
  onAdd: () => void;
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
  const variantKeys = Object.keys(entry.variants);
  const title =
    entry.kind === "pozole"
      ? "Pozole"
      : entry.kind === "tacos"
        ? tx(draft.variant)
        : tx(entry.name);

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
    <div className="fixed inset-0 z-40 bg-[var(--surface)]" role="dialog" aria-modal="true" aria-label={title}>
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col">
        <div className="relative shrink-0">
          <img
            src={itemData ? productPhoto(itemData) : tacosImg}
            alt={t("Foto de {name}", { name: tx(entry.name) })}
            className="h-52 w-full object-cover sm:h-64"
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
          ) : (
            <p className="mt-1 font-medium text-[var(--dim)]">
              {money(entry.variants[draft.variant] ?? 0)}
            </p>
          )}
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
            {tx(itemData?.description || describeDish(entry, draft.variant))}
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
                  pozole.category === "Pozole" ? (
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
                          <span className="block text-sm font-semibold text-[#b02a12]">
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
              disabled={draft.count >= 99}
              onClick={() => setDraft({ ...draft, count: draft.count + 1 })}
              className="flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold disabled:opacity-40"
            >
              +
            </button>
          </div>
          <button
            type="button"
            disabled={!status.valid}
            onClick={onAdd}
            className="flex min-h-14 flex-1 items-center justify-between rounded-lg bg-[var(--accent)] px-4 text-base font-semibold text-white disabled:opacity-40"
          >
            <span>{status.hint}</span>
            <span>{money(status.cents * draft.count)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

type PayMethod = "recoger" | "tarjeta";
type Fulfillment = "recoger" | "entrega";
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
function ReceiptBreakdown({
  subtotal,
  discount = 0,
  couponCode = null,
  discountSource = null,
  deliveryFee = 0,
  deliveryKm = null,
  showDelivery = false,
  deliveryFeeNode = null,
  tps,
  tvq,
  tip = 0,
  tipPercent = null,
  total,
  print = false,
}: {
  subtotal: number;
  discount?: number;
  couponCode?: string | null;
  // "welcome" cuando el descuento es el 30% de bienvenida del
  // primer pedido: su renglón se nombra como tal, no como cupón.
  discountSource?: string | null;
  deliveryFee?: number;
  deliveryKm?: number | null;
  showDelivery?: boolean;
  deliveryFeeNode?: ReactNode;
  tps: number;
  tvq: number;
  tip?: number;
  tipPercent?: number | null;
  total: number;
  print?: boolean;
}) {
  const { t } = useLang();
  const taxable = subtotal - discount + deliveryFee;
  const rows: { label: string; value: ReactNode; strong?: boolean; isTotal?: boolean }[] = [
    { label: t("Subtotal"), value: money(subtotal) },
  ];
  if (discount > 0) {
    rows.push({
      label:
        discountSource === "welcome"
          ? t("Descuento de bienvenida · Primer pedido −30%")
          : t("Descuento") +
            (couponCode ? t(" (cupón {code})", { code: couponCode }) : ""),
      value: "−" + money(discount),
    });
  }
  if (showDelivery) {
    rows.push({
      label:
        t("Envío a domicilio") +
        (deliveryKm != null ? " (" + deliveryKm.toFixed(1) + " km)" : ""),
      value: deliveryFeeNode ?? money(deliveryFee),
    });
  }
  if (deliveryFee > 0 || discount > 0) {
    rows.push({
      label: t("Base de impuestos (subtotal{d}{e})", {
        d: discount > 0 ? t(" − descuento") : "",
        e: deliveryFee > 0 ? t(" + envío") : "",
      }),
      value: money(taxable),
    });
  }
  rows.push({ label: t("TPS (5%)"), value: money(tps) });
  rows.push({ label: t("TVQ (9.975%)"), value: money(tvq) });
  rows.push({
    label: t("Total de impuestos (TPS + TVQ)"),
    value: money(tps + tvq),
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
    });
  }
  rows.push({ label: t("Total"), value: money(total), isTotal: true });
  const taxNote = t(
    "Impuestos calculados sobre {money} (subtotal{d}{e}). La propina no lleva impuestos.",
    {
      money: money(taxable),
      d: discount > 0 ? t(" − descuento") : "",
      e: deliveryFee > 0 ? t(" + envío") : "",
    },
  );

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
            <dd className="shrink-0 text-right">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-[var(--dim)]">{taxNote}</p>
    </div>
  );
}

// ---------- Opiniones del cliente (calificar y reportar) ----------

// Fila de estrellas de solo lectura: doradas hasta la calificación y
// grises después. La usa el resumen de la opinión del cliente y la
// sección «Opiniones» del Portal.
function FeedbackStars({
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
            (star <= value ? " text-[var(--gold)]" : " text-[#d8d8d8]")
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
    return (
      <p className="mt-6 text-sm text-[var(--dim)]">
        {t("Cargando tu opinión…")}
      </p>
    );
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
                className="rounded-full bg-[#fdecea] px-2.5 py-1 text-xs font-semibold text-[#b02a12]"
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
                (star <= rating ? "text-[var(--gold)]" : "text-[#d8d8d8]")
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
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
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
// ---------- Términos y Política de privacidad ----------
//
// Los textos legales que el cliente acepta al registrarse (versión
// 2026-11-27, la misma que el servidor guarda con su aceptación).
// Son los textos reales del restaurante: qué datos se guardan, para
// qué se usan y qué derechos tiene el cliente en Québec. Lo que el
// cliente lee aquí es exactamente lo que acepta con la casilla del
// registro.
const LEGAL_VERSION_LABEL = "2026-11-27";

const LEGAL_TEXT: Record<
  Lang,
  {
    terms: { h: string; p: string }[];
    privacy: { h: string; p: string }[];
  }
> = {
  es: {
    terms: [
      {
        h: "1. El servicio",
        p: "El Mariachi Pedidos es el servicio de pedidos en línea de Pozoleria El Mariachi (Montréal, Québec, Canadá). Con la app puedes pedir para recoger en nuestras sucursales (8390 boulevard St Michel, 2021 rue Frontenac y 4565 rue Bélanger) o recibir a domicilio en nuestra zona de entrega.",
      },
      {
        h: "2. Tu cuenta",
        p: "Para crear una cuenta necesitas un correo válido, tu nombre, tu teléfono y una contraseña de al menos 8 caracteres. Tus datos deben ser verdaderos y eres responsable de mantener tu contraseña en secreto y de todo lo que se haga con tu cuenta. La cuenta se activa cuando la verificas con el código que te mandamos por SMS.",
      },
      {
        h: "3. Pedidos y precios",
        p: "Todos los precios están en dólares canadienses (CAD) e incluyen el detalle de TPS (5%) y TVQ (9.975%) antes de pagar. El costo de envío a domicilio se calcula por kilómetro y se muestra antes de confirmar. Un pedido se confirma cuando el restaurante lo acepta en cocina; si no podemos prepararlo, te avisamos y no se te cobra (o se te devuelve el cobro).",
      },
      {
        h: "4. Pagos",
        p: "Los pagos con tarjeta los procesa Stripe; nosotros no guardamos el número completo de tu tarjeta. En recogida puedes pagar en línea o al recoger; la entrega a domicilio se paga solo con tarjeta en línea. Las propinas son voluntarias y van sin impuestos.",
      },
      {
        h: "5. Entregas",
        p: "Los tiempos de entrega son estimados. El repartidor puede tomar una foto de la entrega en tu puerta como confirmación. Si algo llega mal o falta algo, puedes reportarlo desde tu pedido en la app y lo resolvemos (reembolso, crédito o envío de lo faltante, según el caso).",
      },
      {
        h: "6. Uso aceptable",
        p: "No puedes usar la app para pedidos falsos o fraudulentos, ni intentar entrar a las áreas del personal (cocina, repartidores, portal), que tienen su propio usuario y contraseña. Podemos suspender una cuenta que incumpla estos términos.",
      },
      {
        h: "7. Responsabilidad y cambios",
        p: "Hacemos lo posible para que la app funcione sin interrupciones, pero no garantizamos que nunca falle. Podemos actualizar estos términos; la versión vigente siempre está en la app y los cambios importantes se avisan. Estos términos se rigen por las leyes de Québec y de Canadá. Contacto: pozoleriaelmariachi@gmail.com, (438) 229-5158 o (514) 979-5528.",
      },
    ],
    privacy: [
      {
        h: "1. Qué datos guardamos",
        p: "Al registrarte y pedir guardamos: tu nombre, correo, teléfono, las direcciones que usas para entrega, tu historial de pedidos y si aceptaste recibir promociones. Tu contraseña se guarda cifrada (nunca en texto claro). Los datos de tu tarjeta los guarda Stripe: nosotros solo vemos la marca y los últimos 4 dígitos.",
      },
      {
        h: "2. Para qué los usamos",
        p: "Usamos tus datos para preparar y entregar tus pedidos, avisarte por SMS cómo va tu pedido, verificar tu cuenta y atender tus quejas. Solo si aceptaste la casilla de promociones, también te mandamos promociones y recordatorios por SMS o correo. Nada más.",
      },
      {
        h: "3. Qué no hacemos",
        p: "No vendemos tus datos ni los compartimos con fines de publicidad de terceros. Solo los reciben quienes hacen funcionar el servicio: Stripe (pagos), Twilio (los SMS) y el personal y el repartidor de tu pedido, que ven tu nombre, teléfono y dirección únicamente para completar esa entrega.",
      },
      {
        h: "4. Tus derechos",
        p: "Puedes ver y corregir tus datos en tu Perfil cuando quieras, retirar tu consentimiento de promociones ahí mismo (con eso sales de los envíos masivos) y pedirnos que borremos tu cuenta y tus datos escribiendo a pozoleriaelmariachi@gmail.com. Atendemos estas solicitudes conforme a la Ley 25 de Québec.",
      },
      {
        h: "5. Seguridad y conservación",
        p: "Las contraseñas y los códigos de verificación se guardan con hash criptográfico y las sesiones vencen solas. Conservamos tu cuenta y tu historial mientras la cuenta exista; si pides borrarla, eliminamos tus datos personales salvo lo que la ley nos obligue a guardar de las ventas (facturación e impuestos).",
      },
      {
        h: "6. Responsable de la privacidad",
        p: "El responsable de tus datos personales es Pozoleria El Mariachi, Montréal, Québec. Escríbenos a pozoleriaelmariachi@gmail.com o llama al (438) 229-5158 para cualquier pregunta sobre tu privacidad.",
      },
    ],
  },
  fr: {
    terms: [
      {
        h: "1. Le service",
        p: "El Mariachi Pedidos est le service de commande en ligne de Pozoleria El Mariachi (Montréal, Québec, Canada). Avec l'app, tu peux commander à récupérer dans nos succursales (8390, boulevard St Michel, 2021, rue Frontenac et 4565, rue Bélanger) ou te faire livrer dans notre zone de livraison.",
      },
      {
        h: "2. Ton compte",
        p: "Pour créer un compte, il te faut un courriel valide, ton nom, ton téléphone et un mot de passe d'au moins 8 caractères. Tes données doivent être vraies et tu es responsable de garder ton mot de passe secret et de tout ce qui se fait avec ton compte. Le compte s'active quand tu le vérifies avec le code envoyé par texto.",
      },
      {
        h: "3. Commandes et prix",
        p: "Tous les prix sont en dollars canadiens (CAD) et montrent le détail de la TPS (5 %) et de la TVQ (9,975 %) avant le paiement. Les frais de livraison se calculent au kilomètre et s'affichent avant la confirmation. Une commande est confirmée quand le restaurant l'accepte en cuisine ; si on ne peut pas la préparer, on t'avertit et on ne te facture pas (ou on te rembourse).",
      },
      {
        h: "4. Paiements",
        p: "Les paiements par carte sont traités par Stripe ; nous ne gardons pas le numéro complet de ta carte. À récupérer, tu peux payer en ligne ou sur place ; la livraison se paie seulement par carte en ligne. Les pourboires sont volontaires et sans taxes.",
      },
      {
        h: "5. Livraisons",
        p: "Les délais de livraison sont des estimations. Le livreur peut prendre une photo de la livraison à ta porte comme confirmation. Si quelque chose arrive mal ou manque, tu peux le signaler depuis ta commande dans l'app et on règle ça (remboursement, crédit ou envoi de ce qui manque, selon le cas).",
      },
      {
        h: "6. Usage acceptable",
        p: "Tu ne peux pas utiliser l'app pour des commandes fausses ou frauduleuses, ni essayer d'entrer dans les sections du personnel (cuisine, livreurs, portail), qui ont leur propre nom d'utilisateur et mot de passe. On peut suspendre un compte qui ne respecte pas ces conditions.",
      },
      {
        h: "7. Responsabilité et changements",
        p: "On fait de notre mieux pour que l'app fonctionne sans interruption, mais on ne garantit pas qu'elle ne tombera jamais en panne. On peut mettre à jour ces conditions ; la version en vigueur est toujours dans l'app et les changements importants sont annoncés. Ces conditions sont régies par les lois du Québec et du Canada. Contact : pozoleriaelmariachi@gmail.com, (438) 229-5158 ou (514) 979-5528.",
      },
    ],
    privacy: [
      {
        h: "1. Quelles données on garde",
        p: "Quand tu t'inscris et commandes, on garde : ton nom, ton courriel, ton téléphone, les adresses que tu utilises pour la livraison, ton historique de commandes et si tu as accepté les promotions. Ton mot de passe est gardé chiffré (jamais en texte clair). Les données de ta carte sont gardées par Stripe : on voit seulement la marque et les 4 derniers chiffres.",
      },
      {
        h: "2. Pourquoi on les utilise",
        p: "On utilise tes données pour préparer et livrer tes commandes, t'aviser par texto de l'état de ta commande, vérifier ton compte et traiter tes plaintes. Seulement si tu as coché la case des promotions, on t'envoie aussi des promotions et des rappels par texto ou courriel. Rien d'autre.",
      },
      {
        h: "3. Ce qu'on ne fait pas",
        p: "On ne vend pas tes données et on ne les partage pas pour la publicité de tiers. Elles sont reçues seulement par ceux qui font fonctionner le service : Stripe (paiements), Twilio (les textos) et le personnel et le livreur de ta commande, qui voient ton nom, ton téléphone et ton adresse uniquement pour compléter cette livraison.",
      },
      {
        h: "4. Tes droits",
        p: "Tu peux voir et corriger tes données dans ton Profil quand tu veux, retirer ton consentement aux promotions au même endroit (tu sors alors des envois massifs) et nous demander de supprimer ton compte et tes données en écrivant à pozoleriaelmariachi@gmail.com. On traite ces demandes selon la Loi 25 du Québec.",
      },
      {
        h: "5. Sécurité et conservation",
        p: "Les mots de passe et les codes de vérification sont gardés avec un hachage cryptographique et les sessions expirent toutes seules. On garde ton compte et ton historique tant que le compte existe ; si tu demandes sa suppression, on efface tes données personnelles sauf ce que la loi nous oblige à garder des ventes (facturation et taxes).",
      },
      {
        h: "6. Responsable de la vie privée",
        p: "Le responsable de tes données personnelles est Pozoleria El Mariachi, Montréal, Québec. Écris-nous à pozoleriaelmariachi@gmail.com ou appelle le (438) 229-5158 pour toute question sur ta vie privée.",
      },
    ],
  },
  en: {
    terms: [
      {
        h: "1. The service",
        p: "El Mariachi Pedidos is the online ordering service of Pozoleria El Mariachi (Montréal, Québec, Canada). With the app you can order for pickup at our branches (8390 boulevard St Michel, 2021 rue Frontenac and 4565 rue Bélanger) or get delivery within our delivery zone.",
      },
      {
        h: "2. Your account",
        p: "To create an account you need a valid email, your name, your phone and a password of at least 8 characters. Your details must be truthful, and you are responsible for keeping your password secret and for everything done with your account. The account activates when you verify it with the code we send you by SMS.",
      },
      {
        h: "3. Orders and prices",
        p: "All prices are in Canadian dollars (CAD) and show the GST (5%) and QST (9.975%) breakdown before you pay. The delivery fee is calculated per kilometre and shown before you confirm. An order is confirmed when the restaurant accepts it in the kitchen; if we can't prepare it, we'll let you know and you won't be charged (or you'll be refunded).",
      },
      {
        h: "4. Payments",
        p: "Card payments are processed by Stripe; we never store your full card number. For pickup you can pay online or at the store; delivery is paid online by card only. Tips are voluntary and untaxed.",
      },
      {
        h: "5. Deliveries",
        p: "Delivery times are estimates. The courier may take a photo of the delivery at your door as confirmation. If something arrives wrong or missing, you can report it from your order in the app and we'll make it right (a refund, a credit, or sending what was missing, as the case may be).",
      },
      {
        h: "6. Acceptable use",
        p: "You may not use the app for fake or fraudulent orders, or try to enter the staff areas (kitchen, couriers, portal), which have their own username and password. We may suspend an account that breaks these terms.",
      },
      {
        h: "7. Liability and changes",
        p: "We do our best to keep the app running without interruptions, but we don't guarantee it will never fail. We may update these terms; the current version is always in the app and important changes will be announced. These terms are governed by the laws of Québec and Canada. Contact: pozoleriaelmariachi@gmail.com, (438) 229-5158 or (514) 979-5528.",
      },
    ],
    privacy: [
      {
        h: "1. What data we keep",
        p: "When you register and order we keep: your name, email, phone, the addresses you use for delivery, your order history, and whether you accepted promotions. Your password is stored hashed (never in plain text). Your card details are kept by Stripe: we only see the brand and the last 4 digits.",
      },
      {
        h: "2. What we use it for",
        p: "We use your data to prepare and deliver your orders, text you updates about your order, verify your account, and handle your complaints. Only if you checked the promotions box do we also send you promotions and reminders by SMS or email. Nothing else.",
      },
      {
        h: "3. What we don't do",
        p: "We don't sell your data or share it for third-party advertising. It only reaches the parties that run the service: Stripe (payments), Twilio (the SMS messages), and the staff and the courier for your order, who see your name, phone and address only to complete that delivery.",
      },
      {
        h: "4. Your rights",
        p: "You can view and correct your details in your Profile anytime, withdraw your promotions consent right there (which removes you from mass mailings), and ask us to delete your account and your data by writing to pozoleriaelmariachi@gmail.com. We handle these requests under Québec's Law 25.",
      },
      {
        h: "5. Security and retention",
        p: "Passwords and verification codes are stored with cryptographic hashing and sessions expire on their own. We keep your account and history while the account exists; if you ask us to delete it, we erase your personal data except what the law requires us to keep from sales (invoicing and taxes).",
      },
      {
        h: "6. Privacy officer",
        p: "The party responsible for your personal data is Pozoleria El Mariachi, Montréal, Québec. Write to pozoleriaelmariachi@gmail.com or call (438) 229-5158 with any privacy question.",
      },
    ],
  },
};

// Hoja con los Términos y la Política de privacidad completos: el
// cliente la abre desde el registro (antes de aceptar) y desde su
// Perfil cuando quiera volver a leerlos.
function LegalSheet({ onClose }: { onClose: () => void }) {
  const { t, lang } = useLang();
  const [tab, setTab] = useState<"terms" | "privacy">("terms");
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
        className="absolute inset-0 h-full w-full cursor-default bg-black/40"
      />
      <div className="relative flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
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
          className="mb-3 rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#b02a12]"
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
              placeholder="tucorreo@ejemplo.com"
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

// Panel «Mi cuenta» del Perfil: entrada con código por correo (sin
// contraseñas) y, ya dentro, los datos guardados de la cuenta. La
// sesión es el token de 90 días que vive en la App.
function AccountPanel({
  profileKey,
  onAdoptProfileKey,
  token,
  onTokenChange,
}: {
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  token: string | null;
  onTokenChange: (token: string | null) => void;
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
          className="mt-3 rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#b02a12]"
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
                {t("Tu primer pedido tiene 30% de descuento")}
              </p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {t(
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
              <p role="alert" className="rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#b02a12]">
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
          className="mt-2 text-sm font-semibold text-[#b02a12]"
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
}: {
  order: { name: string; phone: string };
  orderKey: string;
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  guestEmail: string;
  onAccountSession: (token: string | null) => void;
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
          className="mt-2 text-sm font-semibold text-[#b02a12]"
        >
          {linkError}
        </p>
      ) : null}
    </section>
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
  orders,
  onOpenOrders,
  onReorder,
  savedAddresses,
  onManageAddresses,
  onAdoptProfileKey,
  accountToken,
  onAccountTokenChange,
}: {
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  accountToken: string | null;
  onAccountTokenChange: (token: string | null) => void;
  wallet: WalletData | null;
  walletLoading: boolean;
  favorites: { item: MenuItemData; index: number }[];
  menu: MenuEntry[];
  percentPromoFor: (itemKey: string) => PublicPromotionData | null;
  onOpenDish: (index: number) => void;
  onToggleFavorite: (key: string) => void;
  onShareDish: (item: MenuItemData, index: number) => void;
  orders: MyOrderData[];
  onOpenOrders: () => void;
  onReorder: (order: MyOrderData) => void;
  savedAddresses: CustomerLocation[];
  onManageAddresses: () => void;
}) {
  const { t, tx, tlabel, terr, lang, setLang } = useLang();
  const queryClient = useQueryClient();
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

  // El formulario se llena con los datos guardados en cuanto la
  // billetera carga; después manda lo que el cliente escriba.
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

  const scrollToSection = (id: string) => {
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const cards = wallet?.cards ?? [];
  const walletBusy =
    addCard.isPending || removeCard.isPending || makeDefault.isPending;

  const tileClass =
    "flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl bg-[var(--space-surface-alt)] px-2 py-4 text-center";
  const sectionTitle = "text-xl font-bold";

  return (
    <main className="mt-5">
      {/* Encabezado: con sesión, su foto (o su inicial), su nombre y
          su correo; sin sesión, el estado «Invitado» dicho en claro.
          El nombre y el teléfono que el dispositivo guardó para
          llenar pedidos NO se presentan como si fueran una cuenta. */}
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
              {setPhoto.isPending ? t("Subiendo foto…") : t("Editar foto")}
            </button>
          ) : null}
        </div>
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
      </div>
      {photoError ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdeceb] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {photoError}
        </p>
      ) : null}
      {photoNotice ? (
        <p className="mt-3 rounded-lg bg-[#e6f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]">
          {photoNotice}
        </p>
      ) : null}

      {/* Sin sesión: el botón grande de entrada, en el rojo de la
          marca, lleva al bloque «Mi cuenta» de aquí abajo. */}
      {!account && !sessionChecking ? (
        <button
          type="button"
          onClick={() => scrollToSection("perfil-cuenta")}
          className="mt-5 min-h-12 w-full rounded-full bg-[var(--accent)] px-4 font-semibold text-white"
        >
          {t("Iniciar sesión / Crear cuenta")}
        </button>
      ) : null}

      {/* Tu cuenta: entrada con código por correo y, ya dentro, los
          datos de la cuenta, su tarjeta de bienvenida y «Cerrar
          sesión» al final. Vive ARRIBA, justo bajo el encabezado:
          ya no queda enterrada en medio del perfil del dispositivo. */}
      <div id="perfil-cuenta" className="mt-6 scroll-mt-4">
        <AccountPanel
          profileKey={profileKey}
          onAdoptProfileKey={onAdoptProfileKey}
          token={accountToken}
          onTokenChange={onAccountTokenChange}
        />
      </div>

      {/* Accesos rápidos, como en el ejemplo: Favoritos, Billetera y Pedidos. */}
      <div className="mt-5 grid grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => scrollToSection("perfil-favoritos")}
          className={tileClass}
        >
          <HeartGlyph filled={false} className="h-7 w-7" />
          <span className="text-sm font-semibold">{t("Favoritos")}</span>
        </button>
        <button
          type="button"
          onClick={() => scrollToSection("perfil-billetera")}
          className={tileClass}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" />
            <path d="M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z" />
            <circle cx="16.5" cy="14" r="1.3" fill="currentColor" stroke="none" />
          </svg>
          <span className="text-sm font-semibold">{t("Billetera")}</span>
        </button>
        <button type="button" onClick={onOpenOrders} className={tileClass}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21z" />
            <path d="M9 8h6M9 12h6" />
          </svg>
          <span className="text-sm font-semibold">{t("Pedidos")}</span>
        </button>
      </div>

      {/* Tus datos: nombre, teléfono y correo que llenan sus pedidos. */}
      <section aria-labelledby="perfil-datos" className="mt-8">
        <h3 id="perfil-datos" className={sectionTitle}>
          {t("Tus datos")}
        </h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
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
              className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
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
              className="mt-1 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none focus:ring-2 focus:ring-black"
            />
          </div>
        </div>
        {profileError ? (
          <p role="alert" className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]">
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
      </section>

      {/* Billetera: las tarjetas guardadas en Stripe. */}
      <section
        id="perfil-billetera"
        aria-labelledby="perfil-billetera-titulo"
        className="mt-10 scroll-mt-4"
      >
        <h3 id="perfil-billetera-titulo" className={sectionTitle}>
          {t("Billetera")}
        </h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {t("Paga sin volver a escribir tu tarjeta: eliges tu tarjeta guardada al pagar y tu pedido entra pagado, sin salir de la app.")}
        </p>
        {wallet && !wallet.stripeConnected ? (
          <p className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm">
            {t("La billetera se activa cuando el restaurante conecte su cuenta de Stripe.")}
          </p>
        ) : (
          <>
            {cards.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--dim)]">
                {walletLoading
                  ? t("Cargando…")
                  : t("Todavía no tienes tarjetas guardadas. Agrega una y paga tus próximos pedidos sin escribirla cada vez.")}
              </p>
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
                            className="min-h-11 flex-1 rounded-full bg-[#b02a12] px-4 font-semibold text-white disabled:opacity-50"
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
                          className="min-h-10 flex-1 rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold text-[#b02a12] disabled:opacity-50"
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
              <p role="alert" className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]">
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
      </section>

      {/* Mis favoritos: los platillos que guardó con «Me encanta». */}
      <section
        id="perfil-favoritos"
        aria-labelledby="perfil-favoritos-titulo"
        className="mt-10 scroll-mt-4"
      >
        <h3 id="perfil-favoritos-titulo" className={sectionTitle}>
          {t("Mis favoritos")}
        </h3>
        {favorites.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">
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
              return (
                <MenuRow
                  key={item.key}
                  name={item.name}
                  meta={tx(
                    item.description ||
                      describeDish(
                        entry,
                        Object.keys(entry.variants)[0] ?? "",
                      ),
                  )}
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
                      : undefined
                  }
                  badge={
                    percentPromo ? "-" + percentPromo.percent + "%" : undefined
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
      </section>

      {/* Historial de pedidos de este dispositivo (resumen; el detalle
          completo vive en la pestaña Pedidos). */}
      <section aria-labelledby="perfil-historial" className="mt-10">
        <h3 id="perfil-historial" className={sectionTitle}>
          {t("Historial de pedidos")}
        </h3>
        {orders.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">
            {t("Todavía no tienes pedidos en este dispositivo.")}
          </p>
        ) : (
          <>
            <ul className="mt-3 space-y-3">
              {orders.slice(0, 5).map((order) => {
                const firstLine = order.lines[0];
                const summary = firstLine
                  ? tlabel(firstLine.label) +
                    (order.lines.length > 1
                      ? " +" + (order.lines.length - 1)
                      : "")
                  : "";
                return (
                  <li
                    key={order.id}
                    className="rounded-2xl border border-[var(--border)] px-4 py-3"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="font-semibold">
                        {t("Pedido")} #{order.id}
                      </p>
                      <p className="font-semibold">{money(order.total)}</p>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-[var(--dim)]">
                      {summary}
                    </p>
                    <p className="text-sm text-[var(--dim)]">
                      {new Date(order.createdAt).toLocaleString(
                        localeFor(lang),
                        {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        },
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => onReorder(order)}
                      className="mt-2 min-h-10 w-full rounded-full bg-[var(--space-surface-alt)] px-3 text-sm font-semibold"
                    >
                      {t("Volver a pedir")}
                    </button>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              onClick={onOpenOrders}
              className="mt-3 min-h-12 w-full rounded-full bg-black px-4 font-semibold text-white"
            >
              {t("Ver todos mis pedidos")}
            </button>
          </>
        )}
      </section>

      {/* Direcciones guardadas en este dispositivo. */}
      <section aria-labelledby="perfil-direcciones" className="mt-10">
        <h3 id="perfil-direcciones" className={sectionTitle}>
          {t("Direcciones guardadas")}
        </h3>
        {savedAddresses.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">
            {t("Sin direcciones guardadas todavía. Fija tu ubicación desde Inicio y queda guardada aquí.")}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {savedAddresses.map((address) => (
              <li key={address.label} className="py-2.5">
                <p className="font-medium">{address.label}</p>
                {address.postalCode ? (
                  <p className="text-sm text-[var(--dim)]">
                    {address.postalCode}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={onManageAddresses}
          className="mt-2 min-h-11 w-full rounded-full bg-[var(--space-surface-alt)] px-4 font-semibold"
        >
          {t("Administrar direcciones")}
        </button>
      </section>

      {/* Configuración: el idioma de todo el sistema. */}
      <section aria-labelledby="perfil-config" className="mt-10">
        <h3 id="perfil-config" className={sectionTitle}>
          {t("Configuración")}
        </h3>
        <p className="mt-2 text-sm font-semibold">{t("Idioma")}</p>
        <div
          className="mt-1 grid grid-cols-3 gap-1 rounded-full bg-[var(--space-surface-alt)] p-1"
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
        <p className="mt-5 text-xs text-[var(--dim)]">
          {t("Tu perfil, tus favoritos y tu historial viven en este dispositivo; tus tarjetas las guarda Stripe de forma segura.")}
        </p>
      </section>

      {/* Descarga la app: agregarla a la pantalla de inicio. */}
      <InstallAppCard />
    </main>
  );
}

function CartPanel({
  cart,
  setCart,
  menu,
  menuItems,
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
  busy,
  embeddedPublishableKey,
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
  profileKey,
  onAdoptProfileKey,
  accountToken,
  onAccountSession,
  guestEmail,
  setGuestEmail,
  fieldErrors,
  clearFieldError,
}: {
  cart: LineInput[];
  setCart: (cart: LineInput[]) => void;
  menu: MenuEntry[];
  // Platillos tal como los devolvió getMenu (con su foto) para las
  // tarjetas de sugerencia; el menú de trabajo (`menu`) no trae foto.
  menuItems: MenuItemData[];
  // Abre el constructor de un platillo (para las sugerencias que
  // necesitan elegir carne u opciones antes de entrar al carrito).
  onOpenDish: (product: number) => void;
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
  busy: boolean;
  // Pago incrustado (Payment Element): clave publicable de Stripe
  // cuando está disponible (null = pago con la página de Stripe de
  // siempre), la función de pago que registra el formulario, su
  // fase para el botón principal y el permiso de guardar tarjeta.
  embeddedPublishableKey: string | null;
  embeddedPayRef: React.MutableRefObject<EmbeddedPayFn | null>;
  embeddedPhase: EmbeddedPhase;
  onEmbeddedPhase: (phase: EmbeddedPhase) => void;
  onEmbeddedPaid: () => void;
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
  // Entrada con código por correo a mitad del pago: la sesión vive
  // en la App; entrar aquí NO reinicia el carrito ni los datos.
  profileKey: string;
  onAdoptProfileKey: (key: string) => void;
  accountToken: string | null;
  onAccountSession: (token: string | null) => void;
  // Correo opcional del invitado y errores junto a cada campo.
  guestEmail: string;
  setGuestEmail: (value: string) => void;
  fieldErrors: { name?: string; phone?: string; address?: string };
  clearFieldError: (field: "name" | "phone" | "address") => void;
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
  // Propina sobre el subtotal, antes de impuestos; el servidor la
  // recalcula igual y la valida contra las opciones ofrecidas.
  const tip = tipCentsFor(subtotal, tipPercent);
  // Envío cotizado por el servidor ($1.49/km desde la sucursal). Sin
  // cotización vigente el total no lo incluye y el envío no se puede
  // completar; al enviar, el servidor recalcula el costo.
  const isDelivery = fulfillment === "entrega";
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
    mutationFn: (code: string) => api.validateCoupon({ code, subtotal, lang }),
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
  const promoBelowMinimum =
    appliedPromo != null && appliedPromo.minSubtotal > subtotal;
  // Líneas válidas ya cotizadas, compartidas por el cálculo del
  // cupón y el de la bienvenida.
  const validLines: { label: string; count: number; cents: number }[] = [];
  const validKeys: (string | null)[] = [];
  priced.forEach((line, index) => {
    if (!line) return;
    validLines.push(line);
    validKeys.push(menu[cart[index]?.product ?? -1]?.key ?? null);
  });
  const couponDiscount =
    !appliedPromo || promoBelowMinimum
      ? 0
      : promoDiscountCents(appliedPromo, validLines, validKeys);
  // Descuento de bienvenida: 30% del subtotal en el primer pedido
  // de una cuenta recién registrada (el servidor decide la
  // elegibilidad y lo recalcula igual al crear el pedido). Si el
  // cliente también trae un cupón, se muestra y se cobra SOLO el
  // mayor de los dos, como hace el servidor.
  const welcomeDiscount = checkoutAccount?.welcomeEligible
    ? promoDiscountCents(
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
      )
    : 0;
  const discount = Math.max(couponDiscount, welcomeDiscount);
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
  const totals = orderTotals(subtotal, tip, deliveryFee, discount);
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
  // menos el total sin envío (la diferencia es el envío más sus
  // TPS/TVQ, con la misma regla de orderTotals que usa el servidor).
  const shippingAllIn = (fee: number): number =>
    orderTotals(subtotal, tip, fee, discount).total -
    orderTotals(subtotal, tip, 0, discount).total;
  // La tarjeta guardada elegida para pagar sin salir de la app (si
  // eligió una en la sección de pago).
  const selectedCard =
    walletCards.find((card) => card.id === selectedCardId) ?? null;

  return (
    <div className="fixed inset-0 z-40 bg-[var(--surface)]" role="dialog" aria-modal="true" aria-label={t("Tu pedido")}>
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
              <p className="mt-0.5 text-sm font-semibold text-[#b02a12]">
                {terr(branchNotice)}
              </p>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
          {cart.length === 0 ? (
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
          ) : (
            <>
              <fieldset className="mt-5">
                <legend className="text-base font-bold">{t("Entrega o recogida")}</legend>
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
                        className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
                      />
                      {fieldErrors.address ? (
                        <p
                          role="alert"
                          className="mt-1 text-sm font-semibold text-[#b02a12]"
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
                        className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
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
                        className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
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
                        className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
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
                        className="mt-1.5 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2.5 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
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
                                {money(shippingAllIn(expressQuote.fee))}
                              </b>
                            </label>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-[var(--dim)]">
                          {t("Precios de envío con impuestos incluidos. Si cambias la dirección o la sucursal, se actualizan solos.")}
                        </p>
                      </fieldset>
                    ) : quoteError ? (
                      <p className="rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]" role="alert">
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

              <div className="divide-y divide-[var(--border)]">
                {cart.map((line, index) => {
                  const pricedLine = priced[index];
                  if (!pricedLine) return null;
                  const { dish, details } = ticketLine(pricedLine);
                  const dishText = translateTicketPart(lang, "dish", dish);
                  const lineDiscount = lineDiscountAt(index);
                  const lineTotal = pricedLine.cents * line.count;
                  return (
                    <section key={index} className="py-4">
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
                            disabled={busy || line.count >= 99}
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
                    </section>
                  );
                })}
              </div>

              {suggestionKeys.length > 0 ? (
                <section
                  className="mt-6"
                  aria-label={t("Completa tu pedido")}
                >
                  <h3 className="text-base font-bold">
                    {t("Completa tu pedido")}
                  </h3>
                  <div className="mt-3 flex gap-3 overflow-x-auto pb-1">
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
                      return (
                        <article
                          key={key}
                          className="w-36 shrink-0 overflow-hidden rounded-xl bg-[var(--space-surface-alt)]"
                        >
                          <img
                            src={productPhoto(item)}
                            alt={t("Foto de {name}", {
                              name: tx(item.name),
                            })}
                            className="h-20 w-full object-cover"
                          />
                          <div className="p-2.5">
                            <p className="line-clamp-2 min-h-10 text-sm font-bold leading-snug">
                              {tx(item.name)}
                            </p>
                            <p className="mt-0.5 text-sm">
                              {prices.length > 1
                                ? t("Desde {price}", {
                                    price: money(minPrice),
                                  })
                                : money(minPrice)}
                            </p>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => addSuggestion(key)}
                              className="mt-2 min-h-10 w-full rounded-full bg-black px-3 text-sm font-semibold text-white disabled:opacity-40"
                            >
                              {t("Agregar")}
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ) : null}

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
                                amount: money(tipCentsFor(subtotal, percent)),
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
                            {money(tipCentsFor(subtotal, percent))}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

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
                        className="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 font-semibold uppercase outline-none placeholder:font-normal placeholder:normal-case placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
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
                        className="mt-2 text-sm font-semibold text-[#b02a12]"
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
                    {t(
                      "Tu descuento de bienvenida del 30% ya va aplicado en este primer pedido.",
                    )}
                  </p>
                ) : null}
                <div className="mt-3">
                  <ReceiptBreakdown
                  subtotal={totals.subtotal}
                  discount={totals.discount}
                  couponCode={discountIsWelcome ? null : (appliedPromo?.code ?? null)}
                  discountSource={discountIsWelcome ? "welcome" : null}
                  deliveryFee={totals.deliveryFee}
                  deliveryKm={deliveryQuote ? deliveryQuote.km : null}
                  showDelivery={isDelivery}
                  deliveryFeeNode={
                    deliveryQuote
                      ? undefined
                      : quoteBusy
                        ? t("Calculando…")
                        : t("Por calcular")
                  }
                  tps={totals.tps}
                  tvq={totals.tvq}
                  tip={totals.tip}
                  tipPercent={tipPercent}
                  total={totals.total}
                />
                </div>
              </div>

              <div className="mt-6 space-y-4">
                <div>
                  <label htmlFor="pickup-name" className="text-sm font-semibold">
                    {isDelivery ? t("Nombre") : t("Nombre para recoger")}
                  </label>
                  <input
                    id="pickup-name"
                    aria-label={isDelivery ? t("Nombre") : t("Nombre para recoger")}
                    {...FIELDS.createOrder.name}
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      clearFieldError("name");
                    }}
                    autoComplete="name"
                    placeholder={t("Tu nombre")}
                    className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
                  />
                  {fieldErrors.name ? (
                    <p
                      role="alert"
                      className="mt-1 text-sm font-semibold text-[#b02a12]"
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
                    inputClassName="min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
                  />
                  {fieldErrors.phone ? (
                    <p
                      role="alert"
                      className="mt-1 text-sm font-semibold text-[#b02a12]"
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
                      placeholder="tucorreo@ejemplo.com"
                      className="mt-1.5 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
                    />
                    <p className="mt-1 text-xs text-[var(--dim)]">
                      {t(
                        "Para enviarte el enlace de tu pedido y guardar tus datos",
                      )}
                    </p>
                  </div>
                ) : null}
              </div>

              <fieldset className="mt-7">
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
                        <b className="text-base">{t("Pagar al recoger")}</b>
                        <span className="block text-[var(--dim)]">
                          {t("Efectivo o tarjeta en caja al recoger tu pedido.")}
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
                  <div className="mt-4">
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
                        amountCents={totals.total}
                        lang={lang}
                        payRef={embeddedPayRef}
                        onPaid={onEmbeddedPaid}
                        onPhase={onEmbeddedPhase}
                        onUnavailable={onEmbeddedUnavailable}
                        onFallback={onEmbeddedFallback}
                      />
                    </div>
                  </div>
                ) : null}
              </fieldset>

              {message ? (
                <p className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]" role="alert">
                  {terr(message)}
                </p>
              ) : null}
            </>
          )}
        </div>

        {cart.length > 0 ? (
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
                      : payMethod === "tarjeta" && selectedCard
                        ? t("Pagar con {brand} •••• {last4}", {
                            brand: cardBrandLabel(selectedCard.brand),
                            last4: selectedCard.last4,
                          })
                        : payMethod === "tarjeta"
                          ? t("Pagar con tarjeta")
                          : t("Enviar pedido")}
              </span>
              <span className="tabular-nums">{money(totals.total)}</span>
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
                      : t("Pagas al recoger en {branch}.", { branch })}
            </p>
          </div>
        ) : null}
      </div>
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
function minutesSince(iso: string, now: number): number {
  const elapsed = Math.floor((now - new Date(iso).getTime()) / 60000);
  return Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
}

function elapsedLabel(iso: string, now: number, L: LangApi): string {
  const minutes = minutesSince(iso, now);
  if (minutes < 1) return L.t("ahora mismo");
  if (minutes < 60) return L.t("hace {n} min", { n: minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0
    ? L.t("hace {h} h {rest} min", { h: hours, rest })
    : L.t("hace {h} h", { h: hours });
}

function clockTime(iso: string, lang: Lang): string {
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
let sharedKitchenAudio: AudioContext | null = null;

// Forma mínima del bloqueo de vigilia de pantalla (Screen Wake Lock)
// que usa el tablero de cocina; se declara aquí en vez de depender
// de que la lib DOM del compilador lo incluya.
interface WakeLockSentinelLike {
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
}

function unlockKitchenAudio(): AudioContext | null {
  try {
    if (!sharedKitchenAudio) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (Ctor) sharedKitchenAudio = new Ctor();
    }
    if (sharedKitchenAudio && sharedKitchenAudio.state === "suspended") {
      void sharedKitchenAudio.resume();
    }
    return sharedKitchenAudio;
  } catch {
    return sharedKitchenAudio;
  }
}

// ¿El sonido de cocina ya puede sonar? (contexto creado y corriendo).
function kitchenAudioReady(): boolean {
  return sharedKitchenAudio != null && sharedKitchenAudio.state === "running";
}

function playKitchenChime(audio: AudioContext) {
  try {
    if (audio.state === "suspended") void audio.resume();
    // Con el contexto aún suspendido (nadie ha tocado la pantalla en
    // esta sesión) no se programa nada: los tonos quedarían en cola y
    // sonarían todos juntos al desbloquear. El ciclo del aviso lo
    // reintenta cada pocos segundos.
    if (audio.state !== "running") return;
    const start = audio.currentTime;
    [1046, 1046, 1318].forEach((frequency, index) => {
      const offset = index * 0.22;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.22, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.18);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.2);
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
function playCourierChime(audio: AudioContext) {
  try {
    if (audio.state === "suspended") void audio.resume();
    if (audio.state !== "running") return;
    const start = audio.currentTime;
    [784, 988, 1175].forEach((frequency, index) => {
      const offset = index * 0.18;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.22, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.16);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.18);
    });
  } catch {
    // Sin sonido disponible: el aviso visual verde sigue funcionando.
  }
}

// Voz de la cocina para los avisos de entregas exprés («ya viene
// el repartidor», «el repartidor canceló…»): habla con la síntesis
// de voz del propio aparato, en el idioma de la app. Un aviso
// nuevo CORTA el anterior (nada de colas de voz), y si el aparato
// no tiene voz disponible, el timbre y el aviso visual siguen.
function speakKitchenAnnouncement(text: string, lang: Lang) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = localeFor(lang);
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
  if (order.courierStatus === COURIER_STATUS.PICKED_UP) {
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

  // Montaje único del mapa, ya visible: con la ruta por calles si ya
  // llegó; si no, con la recta (se mejora sola cuando llega).
  useEffect(() => {
    if (!visible || failed || handleRef.current) return;
    if (!branchCoords || !hasDest) return;
    const el = containerRef.current;
    if (!el) return;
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
    // El mapa se monta una sola vez por pedido; las novedades
    // llegan por los efectos de ruta y de carrito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, failed, branchCoords, hasDest, destLat, destLng]);

  // La ruta mejora (OSRM) y el carrito se mueve sin remontar el mapa.
  useEffect(() => {
    if (route) handleRef.current?.setRoute(route);
  }, [route]);
  useEffect(() => {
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

function KitchenTicket({
  order,
  now,
  busy,
  couriers,
  onAccept,
  onReady,
  onPickedUp,
  onPrint,
  onAssign,
}: {
  order: Order;
  now: number;
  busy: boolean;
  couriers: CourierData[];
  onAccept: (order: Order) => void;
  onReady: (order: Order) => void;
  onPickedUp: (order: Order) => void;
  onPrint: (order: Order) => void;
  onAssign: (order: Order, courierId: number) => void;
}) {
  const L = useLang();
  const { t, lang } = L;
  const isDelivery = order.fulfillment === "entrega";
  // Repartidor elegido en el selector de la tarjeta; null = el que
  // ya trae el pedido (o el primer repartidor activo).
  const [assignCourierId, setAssignCourierId] = useState<number | null>(null);
  // Si el pedido cambia de repartidor desde otra pantalla, el
  // selector vuelve a seguir al pedido.
  useEffect(() => {
    setAssignCourierId(null);
  }, [order.courierId]);
  // Tarjeta comprimida: los pedidos ya listos (columna «Listos»,
  // incluidas las entregas ya entregadas) y los recogidos se ven
  // resumidos — número, cliente, artículos, total y estado — para
  // que el tablero se vea limpio y quepan muchos de un vistazo; al
  // tocar «Ver detalles» se despliega la comanda completa con todos
  // los botones, como siempre. Los pedidos por preparar y en
  // preparación se ven completos desde el principio: son los que la
  // cocina está trabajando. El botón «Marcar recogido» queda visible
  // también en la vista comprimida: es el toque que más se usa con
  // un pedido listo de recogida.
  const compactable = order.stage >= 2;
  const [expanded, setExpanded] = useState(false);
  const showDetails = !compactable || expanded;
  const itemCount = order.lines.reduce((sum, line) => sum + line.count, 0);
  // ¿La franja de botones lleva algo? En la vista comprimida solo
  // queda «Marcar recogido» (recogida lista); sin ese botón y sin
  // detalles no se pinta la franja vacía.
  const hasActions =
    showDetails || order.stage < 2 || (!isDelivery && order.stage === 2);
  const scheduledPickup = !isDelivery && order.pickupTime !== PICKUP_ASAP;
  const scheduledDelivery = isDelivery && order.pickupTime !== PICKUP_ASAP;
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
            "Hola {name}, te escribo de la cocina de Pozolería El Mariachi ({branch}): el pedido #{id} ya está listo y te está esperando en la sucursal para entregarlo en {address}. ¿Ya vienes en camino?",
            {
              name:
                assignedCourier.name.trim().split(/\s+/)[0] ??
                assignedCourier.name,
              branch: order.branch,
              id: order.id,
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
          #{order.id}
        </p>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span
            className={
              "rounded-full px-3 py-1.5 text-sm font-bold " +
              (isDelivery
                ? "bg-[var(--accent)] text-white"
                : "bg-black text-white")
            }
          >
            {isDelivery ? t("Entrega a domicilio") : t("Para recoger")}
          </span>
          {isDelivery && order.deliveryMode === "expres" ? (
            <span className="rounded-full bg-[#8a5a00] px-3 py-1.5 text-sm font-bold text-white">
              {t("Exprés")}
            </span>
          ) : null}
          {compactable ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={t(
                expanded
                  ? "Ocultar la información del pedido #{id}"
                  : "Ver toda la información del pedido #{id}",
                { id: order.id },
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
      <h3
        className={
          "mt-2 font-bold leading-tight " +
          (showDetails ? "text-xl" : "text-lg")
        }
      >
        {order.name}
      </h3>
      {compactable && !expanded ? (
        <>
          <p className="mt-1 text-sm font-medium text-[var(--dim)]">
            {itemCount === 1
              ? t("1 artículo")
              : t("{n} artículos", { n: itemCount })}
            {" · "}
            {t("Total")}{" "}
            <b className="text-[var(--text)]">{money(order.total)}</b>
            {" · "}
            {paymentLabel}
          </p>
          {statusLine}
        </>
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
      <div className="mt-3 space-y-3">
        {order.lines.map((line, index) => {
          const { dish, details } = ticketLine(line);
          return (
            <section key={index} className="border-t border-dashed border-[var(--border)] pt-2">
              <h4 className="text-base font-bold">
                <span className="mr-2">{line.count} ×</span>
                {translateTicketPart(lang, "dish", dish)}
              </h4>
              <dl className="mt-1 space-y-0.5 pl-4 text-sm">
                {details.map(([field, value]) => (
                  <div key={field} className="flex gap-2">
                    <dt className="shrink-0 font-semibold text-[var(--dim)]">
                      {translateTicketPart(lang, "field", field)}:
                    </dt>
                    <dd>{translateTicketPart(lang, "value", value)}</dd>
                  </div>
                ))}
              </dl>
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
            alt={t("Foto de confirmación de la entrega del pedido #{id}", {
              id: order.id,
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
        <p className="mt-2 rounded-lg bg-[var(--space-surface-alt)] px-3 py-2 text-sm font-medium text-[var(--dim)]">
          {t("Entrega exprés: la recoge un repartidor externo en cuanto el pedido esté listo. No se asigna repartidor propio.")}
        </p>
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
                aria-label={t("Repartidor para el pedido #{id}", { id: order.id })}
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
          <button
            type="button"
            disabled={busy}
            onClick={() => onAccept(order)}
            className="min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
          >
            {t("Aceptar pedido")}
          </button>
        ) : null}
        {order.stage === 1 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onReady(order)}
            className="min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
          >
            {t("Marcar como listo")}
          </button>
        ) : null}
        {!isDelivery && order.stage === 2 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onPickedUp(order)}
            className="min-h-14 w-full rounded-xl bg-[var(--accent)] px-4 text-lg font-bold text-white disabled:opacity-50"
          >
            {t("Marcar recogido")}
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
        {waCustomerUrl ? (
          <a
            href={waCustomerUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={t(
              "Avisar por WhatsApp a {name} (pedido #{id}): {hint}. Se abre WhatsApp con el mensaje ya escrito.",
              {
                name: order.name,
                id: order.id,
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
                  "Llamar al repartidor {name} al {phone} por el pedido #{id}",
                  {
                    name: assignedCourier.name,
                    phone: assignedCourier.phone,
                    id: order.id,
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
                    "Escribir por WhatsApp al repartidor {name} por el pedido #{id}: se abre WhatsApp con el mensaje ya escrito.",
                    { name: assignedCourier.name, id: order.id },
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
            #{order.id}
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
              {isDelivery ? t("ENTREGA A DOMICILIO") : t("PARA RECOGER")}
              {scheduled
                ? t(" · a las {time}", { time: order.pickupTime ?? "" })
                : t(" · lo antes posible")}
            </p>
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
              const { dish, details } = ticketLine(line);
              return (
                <div key={index}>
                  <p className="text-lg font-bold">
                    {line.count} × {translateTicketPart(lang, "dish", dish)}
                  </p>
                  {details.map(([field, value]) => (
                    <p key={field} className="pl-4 text-base">
                      {translateTicketPart(lang, "field", field)}:{" "}
                      {translateTicketPart(lang, "value", value)}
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
            />
            <p className="mt-2 text-base">
              {order.paymentStatus === "pagado"
                ? t("Pagado en línea")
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

const KITCHEN_COLUMNS = [
  { stage: 0, title: "Nuevos" },
  { stage: 1, title: "En preparación" },
  { stage: 2, title: "Listos" },
  { stage: 3, title: "Recogidos" },
] as const;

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
const STAFF_GC_TIME = 30 * 60 * 1000;
const STAFF_STALE_TIME = 45 * 1000;
const STAFF_CACHE = {
  gcTime: STAFF_GC_TIME,
  staleTime: STAFF_STALE_TIME,
} as const;

// Barra suave de un esqueleto de carga (decorativa: no anuncia
// nada a lectores de pantalla porque la vista real llega enseguida).
function SkeletonBar({ className }: { className?: string }) {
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
function SkeletonRows({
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

// Esqueleto del tablero de cocina: las cuatro columnas con sus
// tarjetas de pedido, en la misma rejilla de la vista real.
function KitchenSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2 lg:gap-4 xl:grid-cols-4"
    >
      {KITCHEN_COLUMNS.map((column) => (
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
function StaffViewSkeleton({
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
function loadSavedCourierId(): number | null {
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
  // Panel «Disponibilidad de platillos» del tablero: normalmente va
  // cerrado para no estorbar entre pedidos; el personal lo abre
  // cuando algo se acaba en esta sucursal. `notice` muestra el
  // resultado de cada cambio de disponibilidad (lo pone el propio
  // panel al guardar).
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [notice, setNotice] = useState("");
  // Avisos hablados de entregas exprés: el rastreador anota el
  // estado exprés de cada pedido entre un refresco del tablero y
  // el siguiente, y solo avisa en los CAMBIOS (ya viene el
  // repartidor / el socio canceló y se busca otro). El aviso suena,
  // se dice en voz alta y queda unos segundos en una banda
  // visible (`expressBanner`).
  const expressTrackerRef = useRef<ExpressAnnouncementTracker | null>(null);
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
    queryKey: ["kitchen", branch],
    queryFn: () => api.listKitchenOrders({ staffToken, branch, limit: 100 }),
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
  // El menú vigente, para el panel de disponibilidad de ESTA
  // sucursal: si algo se acaba aquí, el personal lo apaga desde el
  // propio tablero sin esperar al encargado del portal. Es la misma
  // consulta «menu» que usa el resto de la app (caché compartida).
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
  // Cuántos platillos están marcados no disponibles SOLO en esta
  // sucursal: la insignia del botón del panel, para que el personal
  // vea de un vistazo si hay algo apagado aquí.
  const offHereCount = useMemo(
    () =>
      menuItems.filter((item) =>
        item.unavailableBranches.includes(branch),
      ).length,
    [menuItems, branch],
  );
  const orders = useMemo(
    () => kitchen.data?.orders ?? [],
    [kitchen.data],
  );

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
      const text =
        kind === "courier_coming"
          ? t("Ya viene el repartidor del pedido número {n}", {
              n: order.id,
            })
          : kind === "another_courier_coming"
            ? t("Ya viene otro repartidor del pedido número {n}", {
                n: order.id,
              })
            : t(
                "El repartidor canceló el pedido número {n}, buscando otro repartidor",
                { n: order.id },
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
        speakKitchenAnnouncement(text, lang);
      }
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

  // El timbre se repite mientras haya un aviso sin atender.
  const alertActive = alertOrders.length > 0;
  useEffect(() => {
    if (!alertActive || !soundOn) return;
    const audio = unlockKitchenAudio();
    if (!audio) return;
    playKitchenChime(audio);
    try {
      navigator.vibrate?.([220, 110, 220]);
    } catch {
      // Sin vibración disponible: el timbre y el aviso visual siguen.
    }
    const timer = setInterval(() => {
      const current = unlockKitchenAudio();
      if (current) playKitchenChime(current);
    }, 4000);
    return () => clearInterval(timer);
  }, [alertActive, soundOn, audioReady]);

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
    mutationFn: (order: Order) => api.acceptOrder({ staffToken, id: order.id }),
    onSuccess: (_data, order) => {
      setError("");
      setAlertOrders((previous) =>
        previous.filter((alert) => alert.id !== order.id),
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

  const markPickedUp = useMutation({
    mutationFn: (order: Order) => api.markOrderPickedUp({ staffToken, id: order.id }),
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
    markPickedUp.isPending ||
    assign.isPending;
  const alertHeadline = alertOrders[alertOrders.length - 1];

  return (
    <main className="mt-5" onPointerDown={unlockAudio}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-extrabold tracking-tight">{t("Cocina")}</h2>
          <p className="mt-0.5 text-sm font-medium text-[var(--dim)]">
            {branch}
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
      {soundOn && !audioReady ? (
        <p className="mt-3 rounded-lg bg-[var(--space-surface-alt)] px-4 py-3 text-sm font-semibold">
          {t("Toca la pantalla una vez para activar el sonido: cuando entre un pedido nuevo, la cocina suena hasta que lo atiendan.")}
        </p>
      ) : null}
      {wakeLockOn ? (
        <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-[var(--dim)]">
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-[#06c167]"
            aria-hidden="true"
          />
          {t("Pantalla siempre encendida mientras Cocina está abierta")}
        </p>
      ) : null}
      {branchNotice ? (
        <p className="mt-3 rounded-lg bg-[#fdf3e3] px-4 py-3 text-sm font-semibold text-[#8a5a00]">
          {t("{notice} Los pedidos nuevos quedan rechazados hasta que la sucursal vuelva a estar abierta en el portal.", {
            notice: terr(branchNotice),
          })}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]" role="alert">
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
      <div className="mt-4 rounded-2xl border border-[var(--border)]">
        <button
          type="button"
          aria-expanded={availabilityOpen}
          onClick={() => setAvailabilityOpen((open) => !open)}
          className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span className="text-lg font-extrabold">
            {t("Disponibilidad de platillos")}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {offHereCount > 0 ? (
              <span className="rounded-full bg-[#fdecea] px-2.5 py-0.5 text-sm font-bold text-[#b02a12]">
                {offHereCount === 1
                  ? t("1 platillo no disponible aquí")
                  : t("{n} platillos no disponibles aquí", {
                      n: offHereCount,
                    })}
              </span>
            ) : null}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className={
                "h-5 w-5 transition-transform " +
                (availabilityOpen ? "rotate-180" : "")
              }
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
        </button>
        {availabilityOpen ? (
          <div className="border-t border-[var(--border)] px-4 pb-5">
            <AdminBranchAvailability
              branch={branch}
              items={menuItems}
              loading={menuQuery.isPending}
              error={menuQuery.isError}
              onRetry={() => void menuQuery.refetch()}
              onNotice={setNotice}
            />
          </div>
        ) : null}
      </div>
      {kitchen.isPending ? (
        <KitchenSkeleton />
      ) : kitchen.isError ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("Sin conexión con cocina.")}{" "}
          <button type="button" className="font-bold underline" onClick={() => void kitchen.refetch()}>
            {t("Reintentar")}
          </button>
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2 lg:gap-4 xl:grid-cols-4">
          {KITCHEN_COLUMNS.map((column) => {
            // Dentro de cada columna: primero los «lo antes posible» y
            // luego los programados por su hora (de recogida o de
            // entrega, según el pedido).
            const columnOrders = orders
              // La columna «Listos» también muestra las entregas ya
              // entregadas por el repartidor (etapa final 3): para la
              // cocina, las dos son pedidos terminados de preparar.
              // Los de recogida ya recogidos (también etapa 3) salen
              // de «Listos» y viven en su propia columna «Recogidos».
              .filter((order) =>
                column.stage === 3
                  ? isOrderPickedUp(order)
                  : column.stage === 2
                    ? order.stage >= 2 && !isOrderPickedUp(order)
                    : order.stage === column.stage,
              )
              .filter(
                (order) =>
                  column.stage !== 2 && column.stage !== 3
                    ? true
                    : now -
                        new Date(
                          (column.stage === 3
                            ? (order.pickedUpAt ?? order.readyAt)
                            : order.readyAt) ?? order.createdAt,
                        ).getTime() <
                      KITCHEN_READY_WINDOW_MS,
              )
              .sort((a, b) => {
                const rank = (order: Order) =>
                  order.pickupTime === PICKUP_ASAP ? "" : order.pickupTime;
                return rank(a).localeCompare(rank(b)) || a.id - b.id;
              });
            if (column.stage === 2 || column.stage === 3)
              columnOrders.reverse();
            const hiddenReady =
              column.stage === 2
                ? orders.filter(
                    (order) =>
                      order.stage >= 2 &&
                      !isOrderPickedUp(order) &&
                      now -
                        new Date(order.readyAt ?? order.createdAt).getTime() >=
                        KITCHEN_READY_WINDOW_MS,
                  ).length
                : 0;
            const hiddenPickedUp =
              column.stage === 3
                ? orders.filter(
                    (order) =>
                      isOrderPickedUp(order) &&
                      now -
                        new Date(
                          order.pickedUpAt ??
                            order.readyAt ??
                            order.createdAt,
                        ).getTime() >=
                        KITCHEN_READY_WINDOW_MS,
                  ).length
                : 0;
            return (
              <section key={column.stage} aria-label={t(column.title)}>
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
                    columnOrders.map((order) => (
                      <KitchenTicket
                        key={order.id}
                        order={order}
                        now={now}
                        busy={actionBusy}
                        couriers={couriers}
                        onAccept={(o) => accept.mutate(o)}
                        onReady={(o) => markReady.mutate(o)}
                        onPickedUp={(o) => markPickedUp.mutate(o)}
                        onPrint={openPrint}
                        onAssign={(o, courierId) =>
                          assign.mutate({ order: o, courierId })
                        }
                      />
                    ))
                  ) : (
                    <p className="text-sm text-[var(--dim)]">{t("Sin pedidos")}</p>
                  )}
                  {hiddenReady > 0 ? (
                    <p className="text-xs text-[var(--dim)]">
                      {hiddenReady === 1
                        ? t("{n} pedido listo de hace más de 12 horas no se muestra.", {
                            n: hiddenReady,
                          })
                        : t("{n} pedidos listos de hace más de 12 horas no se muestran.", {
                            n: hiddenReady,
                          })}
                    </p>
                  ) : null}
                  {hiddenPickedUp > 0 ? (
                    <p className="text-xs text-[var(--dim)]">
                      {hiddenPickedUp === 1
                        ? t("{n} pedido recogido de hace más de 12 horas no se muestra.", {
                            n: hiddenPickedUp,
                          })
                        : t("{n} pedidos recogidos de hace más de 12 horas no se muestran.", {
                            n: hiddenPickedUp,
                          })}
                    </p>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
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
                <span className="font-extrabold">#{order.id}</span>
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

      {alertActive && alertHeadline ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#b02a12] p-5"
          role="alertdialog"
          aria-modal="true"
          aria-label={t("Pedido nuevo")}
        >
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              setAlertOrders([]);
            }}
            className="w-full max-w-lg rounded-3xl bg-white p-6 text-center shadow-2xl motion-safe:animate-pulse"
          >
            <p className="text-lg font-bold uppercase tracking-widest text-[#b02a12]">
              {alertOrders.length > 1
                ? t("¡{n} pedidos nuevos!", { n: alertOrders.length })
                : t("¡Pedido nuevo!")}
            </p>
            <p className="mt-3 text-6xl font-extrabold">#{alertHeadline.id}</p>
            <p className="mt-2 text-2xl font-bold">{alertHeadline.name}</p>
            <p className="mt-1 font-medium text-[var(--dim)]">
              {alertHeadline.fulfillment === "entrega"
                ? alertHeadline.pickupTime !== PICKUP_ASAP
                  ? t("Entrega a domicilio a las {time}", {
                      time: alertHeadline.pickupTime ?? "",
                    })
                  : t("Entrega a domicilio")
                : alertHeadline.pickupTime !== PICKUP_ASAP
                  ? t("Para recoger a las {time}", {
                      time: alertHeadline.pickupTime ?? "",
                    })
                  : t("Para recoger · lo antes posible")}
              {" · "}
              {money(alertHeadline.total)}
            </p>
            <p className="mt-5 rounded-xl bg-[var(--accent)] px-4 py-3.5 text-lg font-bold text-white">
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

const COURIER_STORAGE_KEY = "mariachi.courierId";

// Estado del compartir ubicación del repartidor: lo produce la
// vigilancia a nivel app (CourierLocationSharer) y la vista
// Repartidor solo lo muestra en su aviso. (El repartidor elegido
// se lee con loadSavedCourierId, definido más arriba.)
type CourierSharingState = "off" | "on" | "denied";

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
          #{order.id}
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
                  ? "Ocultar la información del pedido #{id}"
                  : "Ver toda la información del pedido #{id}",
                { id: order.id },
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
          aria-label={t("Abrir en Google Maps la ruta a la dirección del pedido #{id}", {
            id: order.id,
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
                alt={t("Foto de confirmación de la entrega del pedido #{id}", {
                  id: order.id,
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
                  aria-label={t("Avisar por SMS que ya llegué al domicilio del pedido #{id}", {
                    id: order.id,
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
                      alt={t("Foto de confirmación de la entrega del pedido #{id}", {
                        id: order.id,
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
                  aria-label={t("{action} de confirmación de la entrega del pedido #{id}", {
                    action: hasPhoto ? t("Cambiar la foto") : t("Tomar la foto"),
                    id: order.id,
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
                  aria-label={t("Elegir la foto de confirmación de la entrega del pedido #{id}", {
                    id: order.id,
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
    <article className="flex w-full items-stretch gap-4 py-4 text-left">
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
        <img src={photo} alt={photoAlt} className="h-24 w-24 rounded-xl object-cover sm:h-28 sm:w-28" />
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

// Orden en que se muestra la semana en el portal: lunes primero. El
// arreglo de horarios guarda el índice 0 = domingo … 6 = sábado.
const PORTAL_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const BRANCH_STATE_LABELS: Record<string, string> = {
  abierta: "Abierta ahora",
  pausada: "Cerrada por el momento",
  desactivada: "Desactivada",
  "fuera-de-horario": "Fuera de horario",
};

// Insignia con el estado actual de una sucursal; la usan la tarjeta de
// la sucursal y el resumen de «Inicio» del portal.
function BranchStatusBadge({ state }: { state: string }) {
  const { t } = useLang();
  return (
    <span
      className={
        "shrink-0 rounded-full px-3 py-1 text-xs font-bold " +
        (state === "abierta"
          ? "bg-[#e8f7ee] text-[#0d6e35]"
          : state === "fuera-de-horario"
            ? "bg-[#fdf3e3] text-[#8a5a00]"
            : "bg-[#fdecea] text-[#b02a12]")
      }
    >
      {t(BRANCH_STATE_LABELS[state] ?? state)}
    </span>
  );
}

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
                                const optionOff = isOptionOffAt(
                                  item,
                                  branch,
                                  groupDef.group,
                                  option,
                                );
                                return (
                                  <AdminSwitchRow
                                    key={groupDef.group + ":" + option}
                                    label={tx(option)}
                                    sub={
                                      optionOff
                                        ? t("No disponible en esta sucursal")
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

function AdminReports() {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, lang, terr } = useLang();
  const [period, setPeriod] = useState<ReportPeriodUi>("dia");
  const [anchor, setAnchor] = useState<string>(() => torontoTodayString());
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
  const visibleOrders = report ? report.orders.slice(0, 200) : [];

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
              </p>
            </>
          )}

          <p className="mt-3 text-xs text-[var(--dim)]">
            {t("Incluye los pedidos pagados en línea y los de pagar al recoger. Los pagos en línea que nunca se confirmaron no cuentan como ventas. El TPS y la TVQ son los de cada pedido, ya redondeados al cobrar.")}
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
                {t("Pedidos del periodo ({n})", { n: report.orders.length })}
              </h4>
              <ul className="mt-2 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {visibleOrders.map((order) => (
                  <li key={order.id} className="py-2.5">
                    <div className="flex items-baseline gap-2">
                      <span className="font-bold">#{order.id}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-[var(--dim)]">
                        {order.date} · {order.time} ·{" "}
                        {branchShortName(order.branch)} ·{" "}
                        {order.fulfillment === "entrega"
                          ? t("A domicilio")
                          : t("Para recoger")}{" "}
                        ·{" "}
                        {order.cancelled
                          ? t("Cancelado · Cobrado (Exprés)")
                          : order.paymentStatus === "pagado"
                            ? t("Pagado en línea")
                            : t("Pagar al recoger")}
                      </span>
                      <span className="font-bold">{money(order.total)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      {t("Subtotal {amount}", { amount: money(order.subtotal) })}
                      {order.discount > 0
                        ? order.discountSource === "welcome"
                          ? t(" · Descuento de bienvenida −{amount}", {
                              amount: money(order.discount),
                            })
                          : t(" · Descuento −{amount}", {
                              amount: money(order.discount),
                            })
                        : ""}
                      {order.deliveryFee > 0
                        ? t(" · Envío {amount}", {
                            amount: money(order.deliveryFee),
                          })
                        : ""}
                      {t(" · TPS {tps} · TVQ {tvq}", {
                        tps: money(order.tps),
                        tvq: money(order.tvq),
                      })}
                      {order.tip > 0
                        ? t(" · Propina {amount}", { amount: money(order.tip) })
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
              {report.orders.length > visibleOrders.length ? (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  {t("…y {n} pedidos más: todos vienen en el PDF.", {
                    n: report.orders.length - visibleOrders.length,
                  })}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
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
                      {t("Pedido #{id}", { id: entry.orderId })} ·{" "}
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
                      {t("Pedido #{id}", { id: entry.orderId })} ·{" "}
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
  const log = smsQuery.data?.log ?? [];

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
                          ? t(" · Pedido #{id}", { id: entry.orderId })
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

const PORTAL_ICON_MEGAPHONE = (
  <>
    <path d="M3 11v3l3 .5V10.5L3 11z" />
    <path d="M6 10.5L18 5v14l-12-4.5" />
    <path d="M18 8.5a4 4 0 0 1 0 7" />
    <path d="M8.5 15.5V19a1.8 1.8 0 0 0 3.6 0v-2.6" />
  </>
);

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
        {t("Aquí se guardan solos los clientes que se registran con su cuenta: nombre, correo y teléfono, para tus promociones y recordatorios. Sin contraseñas (van cifradas) y sin datos de tarjetas (viven en Stripe).")}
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
                {t("En la audiencia")}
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

function AdminItemEditor({
  item,
  categories,
  onClose,
  onNotice,
}: {
  item: MenuItemData;
  categories: string[];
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
  // Sucursales donde el platillo está apagado solo ahí; se guarda al
  // momento con su propio interruptor, sin esperar a «Guardar cambios».
  const [branchOff, setBranchOff] = useState<string[]>(item.unavailableBranches);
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
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const invalidateMenu = () =>
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
  const showError = (err: unknown, fallback: string) =>
    setError(err instanceof Error ? terr(err.message) : fallback);

  const save = useMutation({
    mutationFn: (args: {
      id: number;
      name: string;
      description: string;
      category: string;
      available: boolean;
      variants: { label: string; cents: number }[];
    }) => api.updateMenuItem({ ...args, staffToken }),
    onSuccess: () => {
      invalidateMenu();
      onNotice(
        t("«{name}» quedó guardado: el menú de los clientes ya muestra el cambio.", {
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
        id: item.id,
        image: { dataBase64, mimeType },
      });
    },
    onSuccess: () => {
      invalidateMenu();
      setError("");
      onNotice(t("Foto actualizada: ya es la que ven los clientes en «{name}».", { name: item.name }));
    },
    onError: (err) => showError(err, t("No se pudo subir la foto. Inténtalo de nuevo.")),
  });

  const removePhoto = useMutation({
    mutationFn: () => api.removeMenuItemPhoto({ staffToken, id: item.id }),
    onSuccess: () => {
      invalidateMenu();
      onNotice(t("Foto quitada: «{name}» vuelve a la foto de referencia.", { name: item.name }));
    },
    onError: (err) => showError(err, t("No se pudo quitar la foto. Inténtalo de nuevo.")),
  });

  const removeItem = useMutation({
    mutationFn: () => api.deleteMenuItem({ staffToken, id: item.id }),
    onSuccess: () => {
      invalidateMenu();
      onNotice(t("«{name}» se eliminó del menú.", { name: item.name }));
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
    setError("");
    save.mutate({
      id: item.id,
      name: name.trim(),
      description: description.trim(),
      category: category.trim(),
      available,
      variants,
    });
  };

  const busy =
    save.isPending ||
    uploadPhoto.isPending ||
    removePhoto.isPending ||
    removeItem.isPending ||
    setBranchAvailability.isPending ||
    setOptionAvailability.isPending;

  return (
    <div className="mt-3 rounded-xl border border-[var(--border)] p-4">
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
              if (file) uploadPhoto.mutate(file);
            }}
          />
        </div>
      </div>

      <label htmlFor={"admin-name-" + item.id} className="mt-4 block text-sm font-semibold">
        {t("Nombre")}
      </label>
      <input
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
        <div className="mt-1 space-y-2">
          {item.variants.map((variant) => (
            <div key={variant.label} className="flex items-center justify-between gap-3">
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
          ))}
        </div>
        <p className="mt-1 text-xs text-[var(--dim)]">
          {t("Las presentaciones no cambian desde aquí, solo sus precios.")}
        </p>
      </div>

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
                disabled={!available || setBranchAvailability.isPending}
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
                        const optionOffHere = optionOff.some(
                          (unavailableOption) =>
                            unavailableOption.branch === branchName &&
                            unavailableOption.group === groupDef.group &&
                            unavailableOption.option === option,
                        );
                        const optionDisabled =
                          !available ||
                          dishOffHere ||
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
                                    ? t("No disponible en esta sucursal.")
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
    </div>
  );
}

function AdminNewItem({
  categories,
  initialCategory,
  onClose,
  onNotice,
}: {
  categories: string[];
  // Categoría con la que nace el formulario («Combos» desde el botón
  // «+ Combo» del portal); sin ella, la primera categoría de la lista.
  initialCategory?: string;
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
  const [error, setError] = useState("");

  const create = useMutation({
    mutationFn: (args: {
      name: string;
      category: string;
      description: string;
      variants: { label: string; cents: number }[];
    }) => api.createMenuItem({ ...args, staffToken }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["menu"] });
      onNotice(
        t("«{name}» ya está en el menú y los clientes lo pueden pedir. Si tienes su foto, súbela desde Editar.", {
          name: data.item.name,
        }),
      );
      onClose();
    },
    onError: (err) =>
      setError(err instanceof Error ? terr(err.message) : t("No se pudo agregar el platillo.")),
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
    setError("");
    create.mutate({
      name: name.trim(),
      category: category.trim(),
      description: description.trim(),
      variants,
    });
  };

  return (
    <div className="mt-4 rounded-xl border border-[var(--border)] p-4">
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

function AdminMenuSections({
  sections,
  loading,
  error,
  onRetry,
  onNotice,
}: {
  sections: MenuSectionData[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onNotice: (message: string) => void;
}) {
  const staffToken = loadStaffToken("admin") ?? undefined;
  const { t, tx, terr } = useLang();
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [failure, setFailure] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["menu-categories"] });
    void queryClient.invalidateQueries({ queryKey: ["menu"] });
  };
  const showError = (err: unknown) =>
    setFailure(
      err instanceof Error
        ? terr(err.message)
        : t("No se pudo guardar la sección. Inténtalo de nuevo."),
    );

  const create = useMutation({
    mutationFn: (name: string) =>
      api.createMenuCategory({ staffToken, name }),
    onSuccess: (_data, name) => {
      setFailure("");
      setNewName("");
      invalidate();
      onNotice(
        t("Sección «{name}» creada: aparece al final de Inicio. Para llenarla, edita un platillo y elige esta sección.", {
          name,
        }),
      );
    },
    onError: showError,
  });

  const rename = useMutation({
    mutationFn: (args: { from: string; to: string }) =>
      api.renameMenuCategory({ staffToken, ...args }),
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
      api.moveMenuCategory({ staffToken, ...args }),
    onSuccess: () => {
      setFailure("");
      invalidate();
      onNotice(t("El orden de las secciones se actualizó."));
    },
    onError: showError,
  });

  const setVisible = useMutation({
    mutationFn: (args: { name: string; visible: boolean }) =>
      api.setMenuCategoryVisible({ staffToken, ...args }),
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
      api.deleteMenuCategory({ staffToken, name }),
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
  // Las secciones oficiales del menú: las manda la tabla que el
  // dueño administra aquí mismo («Secciones del menú»). La lista de
  // categorías para agrupar y para los selectores de categoría sale
  // de ahí, en su orden; una categoría con platillos que no esté en
  // la tabla va al final, para que ningún platillo se pierda.
  const sectionsQuery = useQuery({
    queryKey: ["menu-categories"],
    queryFn: () => api.listMenuCategories({ staffToken }),
    staleTime: 30000,
    gcTime: STAFF_GC_TIME,
  });
  const sections = useMemo(
    () => sectionsQuery.data?.categories ?? [],
    [sectionsQuery.data],
  );
  const categories = useMemo(() => {
    const fromSections = sections.map((section) => section.name);
    const extras = [...new Set(items.map((item) => item.category))].filter(
      (name) => !fromSections.includes(name),
    );
    if (fromSections.length > 0) return [...fromSections, ...extras];
    // Sin la tabla (aún cargando o respuesta anterior): las del
    // catálogo más las que ya tengan platillos, como antes.
    return [...new Set([...CATEGORIES, ...items.map((item) => item.category)])];
  }, [sections, items]);
  const groups = useMemo(() => {
    const map = new Map<string, MenuItemData[]>();
    for (const item of items) {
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
  }, [items, categories]);

  return (
    <div className="mt-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-[var(--dim)]">
            {t("Los precios, las descripciones y las fotos son los mismos para las tres sucursales, pero la disponibilidad no tiene que serlo: en cada platillo puedes apagarlo solo en la sucursal donde no haya, o apagar solo una carne u opción donde se haya acabado, y también desde la página de cada sucursal en «Restaurantes». Todo se aplica al momento en el menú que ven los clientes.")}
          </p>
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

      <AdminMenuSections
        sections={sections}
        loading={sectionsQuery.isPending}
        error={sectionsQuery.isError}
        onRetry={() => void sectionsQuery.refetch()}
        onNotice={setNotice}
      />

      {adding ? (
        <AdminNewItem
          categories={categories}
          initialCategory={addingCategory}
          onClose={() => setAdding(false)}
          onNotice={setNotice}
        />
      ) : null}

      {loading ? (
        <SkeletonRows className="mt-4" count={5} />
      ) : error ? (
        <p className="mt-4 text-[var(--dim)]">
          {t("No se pudo cargar el menú.")}{" "}
          <button type="button" className="font-bold underline" onClick={onRetry}>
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
                        onClose={() => setEditingId(null)}
                        onNotice={setNotice}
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-sheet-title"
      onClick={onClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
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
          <p role="alert" className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]">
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
}: {
  slides: HeroSlideData[] | null;
  availableItems: MenuItemData[];
  menu: { variants: Record<string, number> }[];
  openDish: (product: number, variant?: string) => void;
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
    if (count <= 1) return;
    const timer = window.setInterval(() => {
      if (Date.now() - lastTouchRef.current < 10000) return;
      if (document.hidden) return;
      goTo(activeRef.current + 1);
    }, 6000);
    return () => window.clearInterval(timer);
    // goTo lee el carrusel por ref; solo el número de portadas manda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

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

  const scrollToMenu = () => {
    document
      .getElementById("inicio-menu")
      ?.scrollIntoView({ behavior: "smooth" });
  };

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
                  "h-2 rounded-full transition-all " +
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

export function App() {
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
  const L = makeLangApi(lang, changeLang);
  const { t, tx, terr } = L;
  // Sonido de cocina: cualquier toque en cualquier parte de la app
  // crea y reanuda el contexto de audio compartido del timbre de
  // pedido nuevo. Los navegadores exigen un toque previo para dejar
  // sonar una página; si el desbloqueo dependiera de tocar dentro
  // del tablero, el primer pedido tras abrir la app llegaría en
  // silencio. Con este toque global, abrir «Cocina» ya deja el
  // timbre listo.
  useEffect(() => {
    const onPointerDown = () => {
      unlockKitchenAudio();
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, []);
  const [view, setView] = useState<View>("menu");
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
      if (params.has("billetera")) {
        setView("perfil");
        void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      }
      // Enlace privado de un pedido (?pedido=clave): la clave ES el
      // acceso — se suma al historial del dispositivo y la app abre
      // en el seguimiento de ese pedido.
      const sharedKey = params.get("pedido");
      if (sharedKey && sharedKey.length >= 8) {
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
  // Si el cliente ya fijó su ubicación en este dispositivo, la app
  // abre directamente en su sucursal más cercana.
  const [branch, setBranch] = useState<Branch>(() => {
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
  const [cartOpen, setCartOpen] = useState(false);
  const [draft, setDraft] = useState<LineInput | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pickupTime, setPickupTime] = useState<string>(PICKUP_ASAP);
  const [tipPercent, setTipPercent] = useState<number>(0);
  const [fulfillment, setFulfillment] = useState<Fulfillment>("recoger");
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
  const currentQuoteError =
    quoteError && quoteError.signature === quoteSignature
      ? quoteError.message
      : null;
  const quoteSignatureRef = useRef(quoteSignature);
  useEffect(() => {
    quoteSignatureRef.current = quoteSignature;
  }, [quoteSignature]);
  const [cartMessage, setCartMessage] = useState("");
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
  const [embeddedPhase, setEmbeddedPhase] =
    useState<EmbeddedPhase>("loading");
  const [embeddedUnavailable, setEmbeddedUnavailable] = useState(false);
  // Permiso del cliente con cuenta para guardar la tarjeta que use
  // en el pago incrustado (la crea su billetera para la próxima).
  const [saveCard, setSaveCard] = useState(false);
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
  const [requestKey, setRequestKey] = useState<{ signature: string; key: string } | null>(null);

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
  // El recuadro del inicio solo vive mientras el pedido sigue activo:
  // en recogida, hasta «Listo para recoger»; en entrega, hasta que el
  // repartidor lo entrega de verdad (sigue visible en «Listo» y en
  // «En camino», que es cuando el cliente más lo necesita).
  const showTrackedBanner =
    trackedOrder != null &&
    trackedOrder.cancelledAt == null &&
    (trackedIsDelivery ? !trackedDelivered : trackedOrder.stage < 2);
  // Barra de progreso de la entrega: cuatro pasos; el tercero («En
  // camino») cubre listo, repartidor asignado y en camino.
  const deliveryProgressIndex = !trackedOrder
    ? 0
    : trackedDelivered
      ? 3
      : trackedOrder.stage === 0
        ? 0
        : trackedOrder.stage === 1
          ? 1
          : 2;
  const DELIVERY_PROGRESS_STEPS = [
    t("Recibido"),
    t("En preparación"),
    t("En camino"),
    t("Entregado"),
  ];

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
  const changeAccountToken = (next: string | null) => {
    saveAccountToken(next);
    setAccountToken(next);
  };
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
  // Portadas del carrusel de Inicio: la lista guardada en el
  // dispositivo sale en la primera pintura y la fresca la reemplaza
  // al llegar, así la portada no tarda ni parpadea.
  const heroSlidesQuery = useQuery({
    queryKey: ["hero-slides"],
    queryFn: () => api.listHeroSlides({}),
    placeholderData: () => {
      const cached = readCachedHeroSlides();
      return cached ? { slides: cached } : undefined;
    },
    staleTime: 30000,
  });
  const heroSlides = heroSlidesQuery.data?.slides ?? null;
  useEffect(() => {
    if (heroSlidesQuery.data) {
      saveCachedHeroSlides(heroSlidesQuery.data.slides);
    }
  }, [heroSlidesQuery.data]);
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
  const availableItems = useMemo(
    () =>
      menuItems.filter((item) => {
        if (!item.available) return false;
        if (item.unavailableBranches.includes(branch)) return false;
        // Sección oculta en el Portal: sus platillos no se muestran
        // ni se venden. Una categoría que NO esté en la tabla de
        // secciones sí se muestra (va al final): ninguna comida
        // desaparece por accidente.
        const section = menuSections?.find(
          (candidate) => candidate.name === item.category,
        );
        if (section && !section.visible) return false;
        return true;
      }),
    [menuItems, branch, menuSections],
  );
  // Aviso cuando cambiar de sucursal vacía el carrito (ver changeBranch).
  const [menuNotice, setMenuNotice] = useState("");
  // Cambiar de sucursal cambia el menú (cada una puede tener platillos
  // distintos disponibles) y las líneas del carrito apuntan a posiciones
  // de ese menú: si el menú de la sucursal nueva no es el mismo, el
  // carrito se vacía para no cobrar un platillo por otro, y se avisa.
  const changeBranch = (next: Branch) => {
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
              item.available && !item.unavailableBranches.includes(target),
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
        const next = [
          location,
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
    if (nearest.branch !== branch) {
      changeBranch(nearest.branch);
      setLocationNotice(
        t("Cambiamos a tu sucursal más cercana: {branch}, a {km} km de ti.", {
          branch: nearest.branch,
          km: formatKm(nearest.km),
        }),
      );
    } else {
      setLocationNotice(
        t("Ya estás en tu sucursal más cercana: {branch}, a {km} km de ti.", {
          branch: nearest.branch,
          km: formatKm(nearest.km),
        }),
      );
    }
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
    () => availableItems.map((item) => toMenuEntry(item, branch)),
    [availableItems, branch],
  );
  // Las categorías se muestran en el orden que el dueño dejó en el
  // Portal (la tabla de secciones que manda getMenu): así reordenar
  // u ocultar secciones se aplica solo. Una categoría con platillos
  // que no esté en la tabla va después, en el orden en que aparezca.
  // Sin la tabla (respuesta anterior en caché), se usa el orden fijo
  // del catálogo de siempre.
  const categories = useMemo(() => {
    const present = [...new Set(availableItems.map((item) => item.category))];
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
  // Pedidos ligados a la CUENTA (customerId): al entrar, sus claves
  // se suman a las del dispositivo para que el historial la siga a
  // cualquier teléfono — incluido un pedido de invitado convertido.
  const accountOrders = useQuery({
    queryKey: ["account-orders", accountToken],
    queryFn: () => api.getAccountOrders({ token: accountToken ?? "" }),
    enabled: accountToken != null,
  });
  useEffect(() => {
    const keys = accountOrders.data?.keys ?? [];
    if (keys.length === 0) return;
    setOrderKeys((current) => {
      const missing = keys.filter((key) => !current.includes(key));
      if (missing.length === 0) return current;
      const next = [...current, ...missing].slice(0, MAX_DEVICE_ORDERS);
      persistOrderKeys(next);
      return next;
    });
  }, [accountOrders.data]);
  const myOrdersList = useMemo(
    () => myOrders.data?.orders ?? [],
    [myOrders.data],
  );
  const keyByOrderId = useMemo(() => {
    const map = new Map<number, string>();
    const keys = myOrders.data?.keys ?? [];
    myOrdersList.forEach((order, index) => {
      const key = keys[index];
      if (key) map.set(order.id, key);
    });
    return map;
  }, [myOrders.data, myOrdersList]);
  // El pedido en seguimiento se muestra aparte (grande, en vivo)
  // mientras sigue activo; cuando termina pasa a la lista compacta.
  const trackedFinished = trackedOrder
    ? trackedIsDelivery
      ? trackedDelivered
      : trackedOrder.stage >= 2
    : false;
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
        // Solo se conservan las fotos de los pedidos del historial.
        const kept: Record<string, ReorderSnapshot> = {};
        for (const key of [
          variables.key,
          ...orderKeys.filter((saved) => saved !== variables.key),
        ].slice(0, MAX_DEVICE_ORDERS)) {
          const saved = next[key];
          if (saved) kept[key] = saved;
        }
        persistReorders(kept);
        return kept;
      });
    }
  };

  // «Volver a pedir»: reconstruye el carrito de un pedido anterior y
  // abre el carrito para que el cliente solo revise y confirme. Cada
  // línea se busca por la clave estable de su platillo en el menú
  // vigente de la sucursal de ese pedido y se vuelve a cotizar: solo
  // entra si la etiqueta coincide con la que se guardó al pedirla.
  const reorderFromSnapshot = (orderKey: string) => {
    const snapshot = reorders[orderKey];
    if (!snapshot) return;
    const targetBranch = snapshot.branch as Branch;
    const targetMenu = menuItems
      .filter(
        (item) =>
          item.available && !item.unavailableBranches.includes(targetBranch),
      )
      .map((item) => toMenuEntry(item, targetBranch));
    const lines: LineInput[] = [];
    let skipped = 0;
    for (const saved of snapshot.items) {
      const product = targetMenu.findIndex(
        (entry) => entry.key === saved.key,
      );
      if (product < 0) {
        skipped += 1;
        continue;
      }
      const candidate: LineInput = {
        product,
        variant: saved.variant,
        options: saved.options,
        count: saved.count,
        custom: saved.custom,
      };
      try {
        if (priceLine(candidate, targetMenu).label !== saved.label) {
          skipped += 1;
          continue;
        }
        lines.push(candidate);
      } catch {
        skipped += 1;
      }
    }
    if (lines.length === 0) {
      setReorderNotice(
        t("Ese pedido ya no se puede repetir: sus platillos ya no están disponibles. Revisa el menú y arma uno nuevo."),
      );
      return;
    }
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
        ? t("Algunos platillos de ese pedido ya no están disponibles y no se agregaron al carrito.")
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
  const reorderFromOrder = (order: MyOrderData) => {
    const targetBranch = order.branch as Branch;
    const targetMenu = menuItems
      .filter(
        (item) =>
          item.available && !item.unavailableBranches.includes(targetBranch),
      )
      .map((item) => toMenuEntry(item, targetBranch));
    const lines: LineInput[] = [];
    let skipped = 0;
    for (const saved of order.lines) {
      const rebuilt = lineInputFromSavedLine(
        saved.label,
        saved.count,
        targetMenu,
      );
      if (rebuilt) {
        lines.push(rebuilt);
      } else {
        skipped += 1;
      }
    }
    if (lines.length === 0) {
      setReorderNotice(
        t("Ese pedido ya no se puede repetir: sus platillos ya no están disponibles. Revisa el menú y arma uno nuevo."),
      );
      return;
    }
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
        ? t("Algunos platillos de ese pedido ya no están disponibles y no se agregaron al carrito.")
        : "",
    );
    setReorderNotice("");
    setView("menu");
    setCartOpen(true);
  };

  // «Volver a pedir» de un pedido del historial: con foto del carrito
  // guardada se usa la foto; sin foto (pedidos de antes de esa
  // función) se reconstruye desde las líneas guardadas del pedido.
  const reorderOrder = (order: MyOrderData) => {
    const orderKey = keyByOrderId.get(order.id);
    if (orderKey != null && reorders[orderKey]) {
      reorderFromSnapshot(orderKey);
      return;
    }
    reorderFromOrder(order);
  };

  const createOrder = useMutation({
    mutationFn: (args: {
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
    }) => api.createOrder(args),
    onSuccess: (_data, variables) => {
      rememberOrder(variables);
      saveProfileSilently({
        name: variables.name,
        phone: variables.phone,
        email: guestEmail,
      });
      setTrackingKey(variables.key);
      localStorage.setItem("mariachi.tracking", variables.key);
      setCart([]);
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      setRequestKey(null);
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    },
    onError: (error) => {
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
    }) => api.startCardPayment(args),
    onSuccess: (data, variables) => {
      // El pedido ya existe en cocina con el pago en proceso. El enlace de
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
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      setRequestKey(null);
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    },
    onError: (error, variables) => {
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
      profileKey: string;
      paymentMethodId: string;
    }) => api.payWithSavedCard(args),
    onSuccess: (data, variables) => {
      if (data.outcome === "requires_action" && data.redirectUrl) {
        setBankRedirect({ url: data.redirectUrl });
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
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      setRequestKey(null);
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    },
    onError: (error) => {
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
      saveCard: boolean;
    }) => api.startEmbeddedCardPayment(args),
    onSuccess: (data, variables) => {
      embeddedKeyRef.current = variables.key;
      rememberOrder(variables);
      saveProfileSilently({
        name: variables.name,
        phone: variables.phone,
        email: guestEmail,
      });
      setTrackingKey(variables.key);
      localStorage.setItem("mariachi.tracking", variables.key);
      if (data.checkoutUrl) {
        // El pedido ya traía su página de Stripe (nació en otro
        // intento): se ofrece el botón de siempre y se va al
        // seguimiento, igual que en el pago con página.
        setCheckoutLink({ url: data.checkoutUrl, livemode: data.livemode });
        setCart([]);
        setAppliedPromo(null);
        setTipPercent(0);
        resetQuote();
        setRequestKey(null);
        setCartMessage("");
        setCartOpen(false);
        setView("pedido");
        void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      }
    },
    onError: (error, variables) => {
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
    onSuccess: () => {
      setCart([]);
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      setRequestKey(null);
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    },
    onError: () => {
      setCart([]);
      setAppliedPromo(null);
      setTipPercent(0);
      resetQuote();
      setRequestKey(null);
      setCartMessage("");
      setCartOpen(false);
      setView("pedido");
      void queryClient.invalidateQueries({ queryKey: ["order-status"] });
    },
  });

  const cartQuantity = cart.reduce((sum, line) => sum + line.count, 0);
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
  // Contador de «latido» del carrito: cada vez que cambia la cantidad
  // o el subtotal, el distintivo y la barra «Ver el carrito» se
  // remontan con este número como llave y laten una sola vez
  // (.cart-pop), sin mover el desplazamiento de la página.
  const [cartPopKey, setCartPopKey] = useState(0);
  const cartPopSeen = useRef<string>("");
  useEffect(() => {
    const signature = `${cartQuantity}:${cartSubtotal}`;
    if (cartPopSeen.current === "") {
      cartPopSeen.current = signature;
      return;
    }
    if (cartPopSeen.current !== signature) {
      cartPopSeen.current = signature;
      setCartPopKey((value) => value + 1);
    }
  }, [cartQuantity, cartSubtotal]);

  const openDish = (product: number, variant?: string) => {
    setDraft(freshDraft(product, menu, variant));
  };

  const addDraftToCart = () => {
    if (!draft) return;
    const match = cart.find(
      (line) =>
        line.product === draft.product &&
        line.variant === draft.variant &&
        JSON.stringify(line.options) === JSON.stringify(draft.options) &&
        JSON.stringify(line.custom) === JSON.stringify(draft.custom),
    );
    if (match) {
      setCart(
        cart.map((line) =>
          line === match ? { ...line, count: Math.min(99, line.count + draft.count) } : line,
        ),
      );
    } else if (cart.length < 100) {
      setCart([...cart, draft]);
    }
    setCartMessage("");
    setDraft(null);
  };

  const submitOrder = () => {
    if (createOrder.isPending || startCardPayment.isPending || payWithSavedCard.isPending || startEmbeddedCardPayment.isPending || confirmEmbeddedCardPayment.isPending || !cart.length) return;
    const isDelivery = fulfillment === "entrega";
    // Estado de la sucursal según el portal: en pausa o desactivada no
    // recibe pedidos; hoy cerrada tampoco; y fuera de horario solo
    // salen pedidos programados (recogida o entrega) a una hora dentro
    // del horario. El servidor valida lo mismo.
    if (branchStatus) {
      const hoursText = t(" (hoy abre {open}–{close})", {
        open: branchStatus.today.open,
        close: branchStatus.today.close,
      });
      if (branchStatus.state === "pausada") {
        setCartMessage(
          t("Esta sucursal está cerrada por el momento. Elige otra sucursal o vuelve más tarde."),
        );
        return;
      }
      if (branchStatus.state === "desactivada") {
        setCartMessage(
          t("Esta sucursal está desactivada y no está recibiendo pedidos. Elige otra sucursal."),
        );
        return;
      }
      if (branchStatus.today.closed) {
        setCartMessage(
          t("Hoy esta sucursal está cerrada. Elige otra sucursal o vuelve otro día."),
        );
        return;
      }
      if (branchStatus.state === "fuera-de-horario") {
        if (isDelivery) {
          if (pickupTime === PICKUP_ASAP) {
            setCartMessage(
              t("Esta sucursal está fuera de su horario ahora{hours} y no puede preparar tu entrega. Elige otra sucursal o vuelve dentro del horario.", {
                hours: hoursText,
              }),
            );
            return;
          }
        } else if (pickupTime === PICKUP_ASAP) {
          setCartMessage(
            t("Esta sucursal está fuera de su horario ahora{hours}. Elige una hora de recogida dentro del horario.", {
              hours: hoursText,
            }),
          );
          return;
        }
      }
    }
    const cleanName = name.trim();
    const digits = phone.replace(/[^0-9]/g, "");
    const phoneOk = isValidPhoneValue(phone);
    if (!cleanName || !phoneOk) {
      // Error junto a cada campo que falta, además del aviso general.
      setCartFieldErrors({
        name: !cleanName ? t("Escribe tu nombre.") : undefined,
        phone: !phoneOk
          ? t("Escribe un teléfono válido con su código de país.")
          : undefined,
      });
      setCartMessage(
        t("Escribe un nombre y un teléfono válido con su código de país."),
      );
      return;
    }
    if (isDelivery && !activeQuote) {
      if (!deliveryAddress.trim() || !deliveryPostal.trim()) {
        setCartFieldErrors((current) => ({
          ...current,
          address: t(
            "Escribe tu dirección de entrega y tu código postal: el costo de envío se calcula solo.",
          ),
        }));
      }
      setCartMessage(
        currentQuoteError ??
          (quoteBusy
            ? t("Espera un momento: el costo de envío se está calculando.")
            : t("Escribe tu dirección de entrega y tu código postal: el costo de envío se calcula solo.")),
      );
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
      // código; el servidor lo valida y calcula el descuento.
      couponCode: appliedPromo?.code,
      // El idioma elegido: los SMS y la página de pago salen en él.
      lang,
    };
    const signature = JSON.stringify(details);
    const key =
      requestKey?.signature === signature ? requestKey.key : newKey();
    if (requestKey?.signature !== signature) setRequestKey({ signature, key });
    const args = { key, ...details };
    // Entrega = solo tarjeta, aunque el estado dijera otra cosa; el
    // servidor además rechaza entregas sin pago en línea.
    if (isDelivery || payMethod === "tarjeta") {
      // Con una tarjeta guardada elegida, el cobro va directo a su
      // billetera sin salir de la app; con «Otra tarjeta» (o sin
      // billetera), la página de Stripe de siempre, a nombre de su
      // perfil para que le ofrezca sus tarjetas guardadas.
      if (selectedCardId) {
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
        startCardPayment.mutate({ ...args, profileKey });
      }
    } else {
      createOrder.mutate(args);
    }
  };

  const searching = query.trim().length > 0;
  const visibleProducts = menu.map((entry, index) => ({ entry, index })).filter(
    ({ entry }) => {
      if (searching) {
        const q = simplify(query);
        return (
          simplify(entry.name).includes(q) || simplify(entry.category).includes(q)
        );
      }
      return entry.category === category;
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
  const navItems: { value: View; label: string; icon: ReactNode }[] = [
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

  return (
    <LangContext.Provider value={L}>
    <div className="min-h-screen bg-[var(--bg)] font-[family-name:var(--font-sans)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div
        className={
          "mx-auto w-full px-4 pb-40 " +
          (view === "cocina" ? "max-w-6xl" : "max-w-3xl")
        }
      >
        <header className="pt-4">
          <div className="flex items-center justify-between gap-2">
            {/* Selector real de recogida o entrega: antes era solo una
                etiqueta que parecía botón y al tocarla no pasaba nada;
                ahora cambia el modo del pedido igual que el selector
                del carrito. En teléfono todo el renglón va junto
                (espacios y rellenos cortos, letra un punto menor) para
                que el carrito nunca se salga de la pantalla; el grupo
                de la derecha no se encoge y este selector es el que
                cede el espacio que falte. */}
            <div
              role="group"
              aria-label={t("Entrega o recogida")}
              className="flex min-w-0 overflow-hidden rounded-full bg-[var(--space-surface-alt)] text-[13px] font-semibold sm:text-sm"
            >
              <button
                type="button"
                aria-pressed={fulfillment === "recoger"}
                onClick={() => setFulfillment("recoger")}
                className={
                  "min-h-9 whitespace-nowrap px-2.5 sm:px-4 " +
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
                onClick={() => setFulfillment("entrega")}
                className={
                  "min-h-9 whitespace-nowrap px-2.5 sm:px-4 " +
                  (fulfillment === "entrega"
                    ? "bg-black text-white"
                    : "text-[var(--dim)]")
                }
              >
                {t("Entrega")}
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div
                role="group"
                aria-label={t("Idioma")}
                className="flex overflow-hidden rounded-full bg-[var(--space-surface-alt)] text-xs font-bold"
              >
                {(["fr", "en", "es"] as Lang[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={lang === option}
                    onClick={() => changeLang(option)}
                    className={
                      "min-h-8 px-2 uppercase sm:px-2.5 " +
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
              {/* El Perfil vive aquí arriba, justo al lado del carrito
                  (antes era una pestaña más de la barra de abajo): un
                  solo toque lleva a la vista de perfil del cliente. */}
              <button
                type="button"
                onClick={() => setView("perfil")}
                aria-label={t("Ir a tu perfil")}
                aria-pressed={view === "perfil"}
                aria-current={view === "perfil" ? "page" : undefined}
                className={
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full sm:h-10 sm:w-10 " +
                  (view === "perfil"
                    ? "bg-black text-white"
                    : "bg-[var(--space-surface-alt)]")
                }
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={
                  cartQuantity > 0
                    ? t("Abrir el carrito, {n} artículos", { n: cartQuantity })
                    : t("Abrir el carrito")
                }
                className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)] sm:h-10 sm:w-10"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 7h16l-1.2 12.2a1.8 1.8 0 0 1-1.8 1.6H7a1.8 1.8 0 0 1-1.8-1.6L4 7z" />
                  <path d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10" />
                </svg>
                {cartQuantity > 0 ? (
                  <span
                    key={cartPopKey}
                    className="cart-pop absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-xs font-bold tabular-nums text-white"
                  >
                    {cartQuantity}
                  </span>
                ) : null}
              </button>
            </div>
          </div>
          <div className="mt-3">
            <label htmlFor="branch" className="block text-xs font-medium text-[var(--dim)]">
              {fulfillment === "entrega" ? t("Tu pedido sale de") : t("Recoger en")}
            </label>
            <div className="relative mt-0.5 inline-flex max-w-full items-center">
              <select
                id="branch"
                value={branch}
                onChange={(event) => {
                  changeBranch(event.target.value as Branch);
                }}
                className="max-w-full cursor-pointer appearance-none bg-transparent pr-6 text-base font-semibold"
              >
                {BRANCHES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute right-0 h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </div>
          </div>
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

        {view === "menu" ? (
          <main>
            {/* Encabezado de marca estilo app internacional: el
                saludo, el logotipo grande de la empresa (el que el
                dueño entregó para la app; si sube otro en Marketing,
                ese manda) y la línea de la casa bajo el logotipo. */}
            <div className="pt-1 text-center">
              <p className="text-sm font-semibold text-[var(--dim)]">
                {t("¡Hola! ¿Qué se te antoja hoy?")}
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
            {locationNotice ? (
              <p
                role="status"
                className="mt-4 flex items-start justify-between gap-3 rounded-lg bg-[#e7f7ee] px-4 py-3 text-sm font-semibold text-[#0a6b38]"
              >
                <span>{locationNotice}</span>
                <button
                  type="button"
                  onClick={() => setLocationNotice("")}
                  aria-label={t("Cerrar el aviso")}
                  className="shrink-0 font-bold"
                >
                  ✕
                </button>
              </p>
            ) : null}
            {branchNotice ? (
              <p
                role="status"
                className={
                  "mt-4 rounded-lg px-4 py-3 text-sm font-semibold " +
                  (branchStatus?.state === "fuera-de-horario"
                    ? "bg-[#fdf3e3] text-[#8a5a00]"
                    : "bg-[#fdecea] text-[#b02a12]")
                }
              >
                {branchNotice}{" "}
                {branchStatus?.state === "fuera-de-horario" &&
                !branchStatus.today.closed
                  ? t("Puedes programar tu recogida o tu entrega dentro del horario.")
                  : t("Prueba con otra sucursal.")}
              </p>
            ) : null}
            {menuQuery.isPending && menuItems.length === 0 ? (
              <p className="mt-4 text-[var(--dim)]">{t("Cargando el menú…")}</p>
            ) : null}
            {menuQuery.isError ? (
              <p className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]" role="alert">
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

            {/* El recuadro del pedido en curso solo se muestra mientras
                el pedido sigue activo. En recogida desaparece al llegar
                a «Listo para recoger»; en entrega se queda visible en
                «Listo» y en «En camino» y desaparece solo cuando el
                repartidor lo entrega. El detalle queda en «Pedidos». */}
            {showTrackedBanner && trackedOrder ? (
              <button
                type="button"
                onClick={() => setView("pedido")}
                className="mt-3 flex w-full items-center justify-between gap-3 rounded-xl bg-black px-4 py-3 text-left text-white"
              >
                <span className="text-sm">
                  <b>{t("Pedido #{id}", { id: trackedOrder.id })}</b> ·{" "}
                  {trackedIsDelivery
                    ? (trackedHeadline?.title ?? t("Recibido"))
                    : (trackedStages[trackedOrder.stage] ?? t("Recibido"))}
                  <span className="block text-white/70">
                    {trackedOrder.fulfillment === "entrega"
                      ? (trackedHeadline?.detail ?? "") +
                        " · " +
                        money(trackedOrder.total)
                      : trackedOrder.branch +
                        " · " +
                        money(trackedOrder.total) +
                        " · " +
                        (trackedOrder.pickupTime === PICKUP_ASAP
                          ? t("Lo antes posible")
                          : t("Recoger a las {time}", {
                              time: trackedOrder.pickupTime ?? "",
                            }))}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold underline underline-offset-2">
                  {t("Ver")}
                </span>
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
              />
            ) : null}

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
            <div
              id="inicio-categorias"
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
                    // platillos de la categoría elegida; la fila de
                    // categorías queda flotando arriba.
                    document
                      .getElementById("inicio-menu")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    // Centra el botón elegido dentro de la fila, por
                    // si quedó fuera de la pantalla a un lado.
                    const button = event.currentTarget;
                    const row = button.parentElement;
                    if (row) {
                      const rowRect = row.getBoundingClientRect();
                      const btnRect = button.getBoundingClientRect();
                      row.scrollBy({
                        left:
                          btnRect.left -
                          rowRect.left -
                          (rowRect.width - btnRect.width) / 2,
                        behavior: "smooth",
                      });
                    }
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

            {/* Los favoritos: tarjetas grandes con foto, como los
                «Popular Picks» de las apps grandes. Las elige el
                dueño en Marketing; la calificación que se muestra es
                el promedio real de las opiniones de los clientes. */}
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
                <div className="-mx-4 mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
                  {popularPicks.map(({ item, index }) => {
                    const entry = menu[index];
                    if (!entry) return null;
                    const prices = Object.values(entry.variants);
                    const minPrice = Math.min(...prices);
                    const promo = bogoPromoFor(item.key);
                    const percentPromo = percentPromoFor(item.key);
                    return (
                      <article
                        key={item.key}
                        className="relative w-44 shrink-0 snap-start overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)]"
                      >
                        <button
                          type="button"
                          onClick={() => openDish(index)}
                          aria-label={t("Ver {name}", { name: tx(item.name) })}
                          className="block w-full text-left"
                        >
                          <span className="relative block">
                            <img
                              src={productPhoto(item)}
                              alt={t("Foto de {name}", { name: tx(item.name) })}
                              className="h-28 w-full object-cover"
                            />
                            {percentPromo ? (
                              <span className="absolute left-2 top-2 rounded-full bg-[#a31621] px-2.5 py-1 text-xs font-extrabold text-white">
                                {t("-{p}% en este platillo", {
                                  p: percentPromo.percent,
                                })}
                              </span>
                            ) : promo ? (
                              <span className="absolute left-2 top-2 rounded-full bg-[#a31621] px-2.5 py-1 text-xs font-extrabold text-white">
                                {t("{badge} en este platillo", {
                                  badge:
                                    promo.buyQty + promo.getQty + "×" + promo.buyQty,
                                })}
                              </span>
                            ) : null}
                          </span>
                          <span className="block p-3">
                            <span className="block font-bold leading-snug">
                              {tx(item.name)}
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-[var(--dim)]">
                              {tx(
                                item.description ||
                                  describeDish(
                                    entry,
                                    Object.keys(entry.variants)[0] ?? "",
                                  ),
                              )}
                            </span>
                            <span className="mt-2 flex items-center justify-between gap-2">
                              <span>
                                <span className="font-bold">
                                  {prices.length > 1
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
                                      )}
                                </span>
                                {percentPromo ? (
                                  <span className="ml-1.5 text-sm font-medium text-[var(--dim)] line-through">
                                    {money(minPrice)}
                                  </span>
                                ) : null}
                              </span>
                              <span
                                aria-hidden="true"
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white"
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  className="h-5 w-5"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                >
                                  <path d="M12 5v14M5 12h14" />
                                </svg>
                              </span>
                            </span>
                          </span>
                        </button>
                        <span className="absolute right-2 top-[4.5rem] flex gap-1.5">
                          <button
                            type="button"
                            aria-label={t("Compartir {name}", {
                              name: tx(item.name),
                            })}
                            onClick={() => shareDishFor(item, index)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/95 shadow-md ring-1 ring-black/5"
                          >
                            <ShareGlyph className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-pressed={favoriteKeys.includes(item.key)}
                            aria-label={
                              favoriteKeys.includes(item.key)
                                ? t("Quitar {name} de Mis favoritos", {
                                    name: tx(item.name),
                                  })
                                : t("Guardar {name} en Mis favoritos", {
                                    name: tx(item.name),
                                  })
                            }
                            onClick={() => toggleFavorite(item.key)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/95 shadow-md ring-1 ring-black/5"
                          >
                            <HeartGlyph
                              filled={favoriteKeys.includes(item.key)}
                              className="h-5 w-5"
                            />
                          </button>
                        </span>
                      </article>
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
                <div className="mt-1 divide-y divide-[var(--border)]">
                  {myFavorites.map(({ item, index }) => {
                    const entry = menu[index];
                    if (!entry) return null;
                    const prices = Object.values(entry.variants);
                    const minPrice = Math.min(...prices);
                    const percentPromo = percentPromoFor(item.key);
                    return (
                      <MenuRow
                        key={item.key}
                        name={item.name}
                        meta={tx(
                          item.description ||
                            describeDish(
                              entry,
                              Object.keys(entry.variants)[0] ?? "",
                            ),
                        )}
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
                            : undefined
                        }
                        badge={
                          percentPromo
                            ? "-" + percentPromo.percent + "%"
                            : undefined
                        }
                        photo={productPhoto(item)}
                        photoAlt={t("Foto de {name}", {
                          name: tx(item.name),
                        })}
                        onOpen={() => openDish(index)}
                        isFavorite
                        onToggleFavorite={() => toggleFavorite(item.key)}
                        onShare={() => shareDishFor(item, index)}
                      />
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Destino del desplazamiento al elegir categoría: el
                margen superior deja sitio para el buscador fijo y la
                fila de categorías flotante (64 + 104 px). */}
            <h2 id="inicio-menu" className="mt-6 scroll-mt-[172px] text-2xl font-bold">
              {searching ? t("Resultados") : tx(category)}
            </h2>

            <div className="mt-1 divide-y divide-[var(--border)]">
              {visibleProducts.flatMap(({ entry, index }) => {
                const itemData = availableItems[index];
                const percentPromo = percentPromoFor(entry.key);
                if (entry.kind === "tacos" && !searching) {
                  return Object.entries(entry.variants).map(([variant, price]) => (
                    <MenuRow
                      key={variant}
                      name={
                        variant === "1 taco"
                          ? tx("1 taco")
                          : t("Combo {variant}", { variant: tx(variant) })
                      }
                      meta={tx(
                        itemData?.description || describeDish(entry, variant),
                      )}
                      price={
                        percentPromo
                          ? money(discountedCents(price, percentPromo.percent))
                          : money(price)
                      }
                      oldPrice={percentPromo ? money(price) : undefined}
                      badge={
                        percentPromo ? "-" + percentPromo.percent + "%" : undefined
                      }
                      photo={itemData ? productPhoto(itemData) : tacosImg}
                      photoAlt={t("Tacos con cilantro, cebolla y limón")}
                      onOpen={() => openDish(index, variant)}
                      isFavorite={favoriteKeys.includes(entry.key)}
                      onToggleFavorite={() => toggleFavorite(entry.key)}
                      onShare={() =>
                        openShare({
                          name:
                            variant === "1 taco"
                              ? tx("1 taco")
                              : t("Combo {variant}", {
                                  variant: tx(variant),
                                }),
                          description: tx(
                            itemData?.description ||
                              describeDish(entry, variant),
                          ),
                          priceText: money(price),
                        })
                      }
                    />
                  ));
                }
                const prices = Object.values(entry.variants);
                const minPrice = Math.min(...prices);
                return [
                  <MenuRow
                    key={entry.key}
                    name={entry.name}
                    meta={tx(
                      itemData?.description ||
                        describeDish(entry, Object.keys(entry.variants)[0] ?? ""),
                    )}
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
                        : undefined
                    }
                    badge={
                      percentPromo ? "-" + percentPromo.percent + "%" : undefined
                    }
                    photo={itemData ? productPhoto(itemData) : tacosImg}
                    photoAlt={t("Foto de {name}", { name: tx(entry.name) })}
                    onOpen={() => openDish(index)}
                    isFavorite={favoriteKeys.includes(entry.key)}
                    onToggleFavorite={() => toggleFavorite(entry.key)}
                    onShare={() =>
                      itemData ? shareDishFor(itemData, index) : undefined
                    }
                  />,
                ];
              })}
              {visibleProducts.length === 0 && !menuQuery.isPending ? (
                <p className="py-6 text-[var(--dim)]">
                  {searching
                    ? t("Nada coincide con tu búsqueda. Prueba con «tacos», «pozole» o «flan».")
                    : t("En esta sucursal no hay platillos de esta categoría por ahora. Prueba con otra categoría u otra sucursal.")}
                </p>
              ) : null}
            </div>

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
        ) : null}

        {view === "pedido" ? (
          <main className="mt-5">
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
              <p className="mt-3 text-[var(--dim)]">{t("Consultando el estado de tu pedido…")}</p>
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
                  {trackedOrder.lines.map((line, i) => {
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
                <div className="mt-4 border-t border-[var(--border)] pt-4">
                  <ReceiptBreakdown
                    subtotal={trackedOrder.subtotal}
                    discount={trackedOrder.discount}
                    couponCode={trackedOrder.couponCode}
                    discountSource={trackedOrder.discountSource}
                    deliveryFee={trackedOrder.deliveryFee}
                    deliveryKm={trackedOrder.deliveryKm}
                    showDelivery={trackedOrder.deliveryFee > 0}
                    tps={trackedOrder.tps}
                    tvq={trackedOrder.tvq}
                    tip={trackedOrder.tip}
                    total={trackedOrder.total}
                  />
                </div>
              </section>
            ) : null}
            {trackedOrder && !trackedFinished && !trackedOrder.cancelledAt ? (
              <section className="mt-4">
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
                <h3 className="mt-1 text-3xl font-bold">
                  {trackedIsDelivery
                    ? (trackedHeadline?.title ?? t("Recibido"))
                    : (trackedStages[trackedOrder.stage] ?? t("Recibido"))}
                </h3>
                {trackedIsDelivery ? (
                  <div
                    className="mt-4 flex gap-1.5"
                    role="img"
                    aria-label={t("Estado: {state}", {
                      state: trackedHeadline?.title ?? t("Recibido"),
                    })}
                  >
                    {DELIVERY_PROGRESS_STEPS.map((stageName, i) => (
                      <span
                        key={stageName}
                        className={
                          "h-1.5 flex-1 rounded-full " +
                          (i <= deliveryProgressIndex
                            ? "bg-[var(--accent)]"
                            : "bg-[var(--border)]")
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div
                    className="mt-4 flex gap-1.5"
                    role="img"
                    aria-label={t("Estado: {state}", {
                      state: trackedStages[trackedOrder.stage] ?? t("Recibido"),
                    })}
                  >
                    {trackedStages.map((stageName, i) => (
                      <span
                        key={stageName}
                        className={
                          "h-1.5 flex-1 rounded-full " +
                          (i <= trackedOrder.stage ? "bg-[var(--accent)]" : "bg-[var(--border)]")
                        }
                      />
                    ))}
                  </div>
                )}
                <dl className="mt-5 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--dim)]">{t("Pedido")}</dt>
                    <dd className="font-semibold">#{trackedOrder.id}</dd>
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
                        <dt className="text-[var(--dim)]">{t("Recoger en")}</dt>
                        <dd className="text-right font-semibold">{trackedOrder.branch}</dd>
                      </div>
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
                        aria-label={t("Avisar al restaurante por WhatsApp de tu pedido #{id}: se abre WhatsApp con el resumen ya escrito", {
                          id: trackedOrder.id,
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
                  {trackedOrder.lines.map((line, i) => {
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
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4 border-t border-[var(--border)] pt-4">
                  <ReceiptBreakdown
                    subtotal={trackedOrder.subtotal}
                    discount={trackedOrder.discount}
                    couponCode={trackedOrder.couponCode}
                    discountSource={trackedOrder.discountSource}
                    deliveryFee={trackedOrder.deliveryFee}
                    deliveryKm={trackedOrder.deliveryKm}
                    showDelivery={trackedOrder.deliveryFee > 0}
                    tps={trackedOrder.tps}
                    tvq={trackedOrder.tvq}
                    tip={trackedOrder.tip}
                    total={trackedOrder.total}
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
                  />
                ) : null}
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
                            aria-label={t("Volver a pedir el pedido #{id}: se carga en tu carrito tal como lo pediste", {
                              id: order.id,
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
                              ? t("Ocultar los detalles del pedido #{id}", {
                                  id: order.id,
                                })
                              : t("Ver los detalles del pedido #{id}", {
                                  id: order.id,
                                })
                          }
                          className="flex w-full items-center gap-3 px-4 py-3 text-left"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">
                              {summary}
                            </span>
                            <span className="mt-0.5 block text-sm text-[var(--dim)]">
                              {"#" + order.id}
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
                              {isDelivery ? t("A domicilio") : t("Para recoger")}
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
                            "grid transition-all duration-300 ease-in-out " +
                            (open
                              ? "grid-rows-[1fr] opacity-100"
                              : "grid-rows-[0fr] opacity-0")
                          }
                        >
                          <div className="overflow-hidden">
                            <div className="border-t border-[var(--border)] px-4 py-4">
                              <div className="space-y-3">
                                {order.lines.map((line, i) => {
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
                              <div className="mt-4 border-t border-[var(--border)] pt-4">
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
                                  aria-label={t("Volver a pedir el pedido #{id}: se carga en tu carrito tal como lo pediste", {
                                    id: order.id,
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
            ) : !trackingKey && orderKeys.length === 0 ? (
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
          <StaffGate area="cocina" title={t("Cocina")}>
            <KitchenDisplay branch={branch} branchNotice={branchNotice} />
          </StaffGate>
        ) : null}

        {view === "portal" ? (
          <StaffGate area="admin" title={t("Portal")}>
            <AdminPortal
              items={menuItems}
              loading={menuQuery.isPending}
              error={menuQuery.isError}
              onRetry={() => void menuQuery.refetch()}
              onOpenOrders={() => setView("cocina")}
            />
          </StaffGate>
        ) : null}

        {view === "repartidor" ? (
          <StaffGate area="repartidor" title={t("Repartidor")}>
            <CourierDisplay sharing={courierSharing} />
          </StaffGate>
        ) : null}

        {view === "perfil" ? (
          <ProfileView
            profileKey={profileKey}
            accountToken={accountToken}
            onAccountTokenChange={changeAccountToken}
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
            orders={myOrdersList}
            onOpenOrders={() => setView("pedido")}
            onReorder={reorderOrder}
            savedAddresses={savedAddresses}
            onManageAddresses={() => setLocationOpen(true)}
            onAdoptProfileKey={adoptProfileKey}
          />
        ) : null}
      </div>

      {/* Vigilancia de ubicación del repartidor: vive en la raíz
          para seguir reportando aunque se cambie de pestaña. */}
      <CourierLocationSharer onStatusChange={setCourierSharing} />

      {cartQuantity > 0 && !cartOpen && !draft ? (
        <div
          className="fixed inset-x-0 z-40 px-4"
          style={{
            bottom:
              "calc(3.5rem + env(safe-area-inset-bottom, 0px) + 0.75rem)",
          }}
        >
          <div className="mx-auto w-full max-w-3xl">
            <button
              key={cartPopKey}
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={t("Ver el carrito, {n} artículos, total {total}", {
                n: cartQuantity,
                total: money(
                  orderTotals(
                    cartSubtotal,
                    0,
                    selectedDeliveryFee,
                  ).total,
                ),
              })}
              className="cart-pop flex min-h-14 w-full items-center justify-between rounded-lg bg-[var(--accent)] px-4 font-semibold text-white shadow-lg"
            >
              <span className="flex h-6 min-w-6 items-center justify-center rounded bg-white/25 px-1 text-sm tabular-nums">
                {cartQuantity}
              </span>
              <span>{t("Ver el carrito")}</span>
              <span className="tabular-nums">
                {money(
                  orderTotals(
                    cartSubtotal,
                    0,
                    selectedDeliveryFee,
                  ).total,
                )}
              </span>
            </button>
          </div>
        </div>
      ) : null}

      <nav
        aria-label={t("Navegación principal")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto grid w-full max-w-3xl grid-cols-5">
          {navItems.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={view === item.value}
              aria-current={view === item.value ? "page" : undefined}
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
                "flex min-h-14 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] " +
                (view === item.value
                  ? "font-bold text-[var(--text)]"
                  : "font-medium text-[var(--dim)]")
              }
            >
              {item.icon}
              {t(item.label)}
            </button>
          ))}
        </div>
      </nav>

      {draft ? (
        <BuilderDialog
          draft={draft}
          setDraft={setDraft}
          menu={menu}
          items={availableItems}
          promo={percentPromoFor(menu[draft.product]?.key ?? "")}
          promoApplied={
            appliedPromo != null &&
            percentPromoFor(menu[draft.product]?.key ?? "")?.code ===
              appliedPromo.code
          }
          onApplyPromo={setAppliedPromo}
          onClose={() => setDraft(null)}
          onAdd={addDraftToCart}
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
      {cartOpen ? (
        <CartPanel
          cart={cart}
          setCart={setCart}
          menu={menu}
          menuItems={menuItems}
          onOpenDish={openDish}
          branch={branch}
          name={name}
          setName={setName}
          phone={phone}
          setPhone={setPhone}
          pickupTime={pickupTime}
          setPickupTime={setPickupTime}
          tipPercent={tipPercent}
          setTipPercent={setTipPercent}
          fulfillment={fulfillment}
          setFulfillment={setFulfillment}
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
          busy={createOrder.isPending || startCardPayment.isPending || payWithSavedCard.isPending || startEmbeddedCardPayment.isPending || confirmEmbeddedCardPayment.isPending}
          embeddedPublishableKey={
            embeddedAvailable
              ? (stripeStatus.data?.publishableKey ?? null)
              : null
          }
          embeddedPayRef={embeddedPayRef}
          embeddedPhase={embeddedPhase}
          onEmbeddedPhase={setEmbeddedPhase}
          onEmbeddedPaid={() => {
            const key = embeddedKeyRef.current;
            if (key) confirmEmbeddedCardPayment.mutate({ key });
          }}
          onEmbeddedUnavailable={() => setEmbeddedUnavailable(true)}
          onEmbeddedFallback={() => {
            const cardArgs = lastCardArgsRef.current;
            if (cardArgs) {
              // El pedido ya nació en el intento incrustado: la
              // sesión de Stripe se crea sobre ese mismo pedido.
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
          onClose={() => setCartOpen(false)}
          onSubmit={submitOrder}
          profileKey={profileKey}
          onAdoptProfileKey={adoptProfileKey}
          accountToken={accountToken}
          onAccountSession={changeAccountToken}
          guestEmail={guestEmail}
          setGuestEmail={setGuestEmail}
          fieldErrors={cartFieldErrors}
          clearFieldError={clearCartFieldError}
        />
      ) : null}
      {checkoutLink ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-link-title"
        >
          <div className="w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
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
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bank-redirect-title"
        >
          <div className="w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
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
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-dish-title"
          onClick={() => setShareTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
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
