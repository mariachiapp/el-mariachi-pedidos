// Pago incrustado con tarjeta (Stripe Payment Element): el
// formulario vive DENTRO del panel de pago de la app — el cliente
// nunca sale a la página de Stripe — pero los datos de su tarjeta
// solo viajan a Stripe (sus iframes seguros; la app jamás los
// toca ni los ve). El formulario se monta en cuanto el cliente
// elige «Tarjeta en línea» (modo diferido de Elements: el intento
// de pago se crea en el servidor recién al tocar el botón de
// pagar, con el total que el servidor mismo calcula), así aparece
// al instante, con su espacio ya reservado y un esqueleto cálido
// con la forma del formulario mientras Stripe.js llega. El botón
// de pagar sigue siendo el de la app (grande, rojo de la marca,
// con el total): al tocarlo, esta sección valida el formulario,
// pide el intento al servidor y confirma el pago aquí mismo; si
// el banco pide verificación 3-D Secure, Stripe la muestra en su
// ventana dentro de la misma página. Si Stripe.js no carga, la
// sección avisa y la app sigue con el pago de siempre (la página
// de Stripe): nunca es un callejón sin salida.

import { useEffect, useState } from "react";
import type { MutableRefObject } from "react";
import { loadStripe } from "@stripe/stripe-js";
import type { Appearance } from "@stripe/stripe-js";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { useLang, type Lang } from "./i18n";

// Fases del pago incrustado: la App las refleja en su botón
// principal (deshabilitado mientras carga/procesa, con su texto).
export type EmbeddedPhase =
  | "loading"
  | "ready"
  | "processing"
  | "verifying"
  | "unavailable";

// Lo que la App devuelve cuando el cliente toca «Pagar»: el
// secreto del intento creado en el servidor, o null cuando el
// camino que quedó es la página de Stripe (la App ya la abrió).
export interface EmbeddedCreateResult {
  clientSecret: string | null;
}

// La función de pago que el formulario registra para la App: el
// botón principal la llama con el creador del intento (que trae
// los datos del pedido ya armados por la App).
export type EmbeddedPayFn = (
  createPayment: () => Promise<EmbeddedCreateResult>,
) => Promise<void>;

// Apariencia del elemento: que se sienta parte de la app, no un
// widget ajeno — rojo de la marca como color primario, la fuente
// Archivo de la app, radios de 12px como los campos del pago y los
// mismos bordes claros del tema.
const EMBEDDED_APPEARANCE: Appearance = {
  theme: "stripe",
  variables: {
    colorPrimary: "#a31621",
    colorBackground: "#ffffff",
    colorText: "#111111",
    colorTextSecondary: "#6b6b6b",
    colorDanger: "#b02a12",
    fontFamily:
      'Archivo, system-ui, -apple-system, "Segoe UI", sans-serif',
    fontSizeBase: "16px",
    borderRadius: "12px",
    spacingUnit: "4px",
  },
  rules: {
    ".Input": {
      border: "1px solid #e7e7e7",
      boxShadow: "none",
    },
    ".Input:focus": {
      border: "1px solid #a31621",
      boxShadow: "0 0 0 3px rgba(163, 22, 33, 0.14)",
    },
    ".Label": {
      fontWeight: "600",
      color: "#111111",
    },
    ".Tab": {
      border: "1px solid #e7e7e7",
      borderRadius: "12px",
      boxShadow: "none",
    },
    ".Tab:hover": {
      borderColor: "#c9c2bd",
    },
    ".Tab--selected": {
      borderColor: "#a31621",
      boxShadow: "0 0 0 1px #a31621",
    },
    ".Error": {
      color: "#b02a12",
    },
  },
};

// Esqueleto cálido con la forma del formulario mientras Stripe.js
// y el elemento llegan: barras claras en los tonos del tema, sin
// texto de «Cargando…» y sin fondos oscuros.
function EmbeddedSkeleton() {
  return (
    <div aria-hidden className="skeleton-pulse space-y-3">
      <div className="h-5 w-36 rounded bg-[#f3e9e7]" />
      <div className="flex gap-3">
        <div className="h-12 flex-1 rounded-xl bg-[#f7efed]" />
        <div className="h-12 flex-1 rounded-xl bg-[#f7efed]" />
      </div>
      <div className="h-12 rounded-xl bg-[#f7efed]" />
      <div className="h-12 rounded-xl bg-[#f7efed]" />
      <div className="flex gap-3">
        <div className="h-12 flex-1 rounded-xl bg-[#f7efed]" />
        <div className="h-12 flex-1 rounded-xl bg-[#f7efed]" />
      </div>
    </div>
  );
}

function EmbeddedForm(props: {
  amountCents: number;
  payRef: MutableRefObject<EmbeddedPayFn | null>;
  onPaid: () => void;
  onPhase: (phase: EmbeddedPhase) => void;
  onFallback: () => void;
}) {
  const { t } = useLang();
  const stripe = useStripe();
  const elements = useElements();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { onPhase, onPaid, payRef } = props;

  // El monto del elemento sigue al total del carrito mientras el
  // cliente aún edita su pedido (el cobro real lo fija el servidor
  // al crear el intento: este monto solo alimenta la vista previa
  // del elemento, p. ej. la hoja de Apple Pay).
  useEffect(() => {
    if (elements && props.amountCents >= 1) {
      elements.update({ amount: props.amountCents });
    }
  }, [elements, props.amountCents]);

  // La función de pago que usa el botón principal de la app.
  useEffect(() => {
    if (!stripe || !elements) {
      payRef.current = null;
      return;
    }
    payRef.current = async (createPayment) => {
      setError(null);
      onPhase("processing");
      const submitResult = await elements.submit();
      if (submitResult.error) {
        setError(
          submitResult.error.message ??
            t(
              "No se pudo completar el pago. Revisa los datos de tu tarjeta o inténtalo de nuevo.",
            ),
        );
        onPhase("ready");
        return;
      }
      let created: EmbeddedCreateResult;
      try {
        created = await createPayment();
      } catch {
        // La App ya mostró el motivo en su aviso del carrito.
        onPhase("ready");
        return;
      }
      if (!created.clientSecret) {
        // Sin secreto: el pedido ya quedó pagado o su camino es la
        // página de Stripe, que la App ya ofreció.
        onPhase("ready");
        return;
      }
      const result = await stripe.confirmPayment({
        elements,
        clientSecret: created.clientSecret,
        redirect: "if_required",
        confirmParams: {
          // Solo se usa si el banco exige salir a su página: al
          // volver, el seguimiento confirma el pago solo.
          return_url:
            window.location.origin +
            window.location.pathname +
            "?pago=verificado",
        },
      });
      if (result.error) {
        setError(
          result.error.message ??
            t(
              "No se pudo completar el pago. Revisa los datos de tu tarjeta o inténtalo de nuevo.",
            ),
        );
        onPhase("ready");
        return;
      }
      const status = result.paymentIntent?.status;
      if (
        status === "succeeded" ||
        status === "processing" ||
        status === "requires_action"
      ) {
        // El cargo pasó (o el banco lo está terminando de
        // verificar): la App lo confirma en el servidor y va al
        // seguimiento, como en los demás pagos.
        onPhase("verifying");
        onPaid();
        return;
      }
      onPhase("ready");
    };
    return () => {
      payRef.current = null;
    };
  }, [stripe, elements, payRef, onPhase, onPaid, t]);

  return (
    <div>
      <div className="relative min-h-[290px]">
        <div
          className={
            "transition-opacity duration-200 " +
            (ready ? "opacity-100" : "pointer-events-none opacity-0")
          }
        >
          <PaymentElement
            options={{
              layout: { type: "tabs", defaultCollapsed: false },
            }}
            onReady={() => {
              setReady(true);
              onPhase("ready");
            }}
          />
        </div>
        {!ready ? (
          <div className="absolute inset-0">
            <EmbeddedSkeleton />
          </div>
        ) : null}
      </div>
      {error ? (
        <div className="mt-3">
          <p
            role="alert"
            className="rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
          >
            {error}
          </p>
          <button
            type="button"
            onClick={props.onFallback}
            className="mt-2 min-h-11 w-full rounded-lg border border-[var(--border)] bg-white px-4 text-sm font-semibold text-[var(--text)]"
          >
            {t("Pagar en la página segura de Stripe")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function EmbeddedPaymentSection(props: {
  publishableKey: string;
  amountCents: number;
  lang: Lang;
  payRef: MutableRefObject<EmbeddedPayFn | null>;
  onPaid: () => void;
  onPhase: (phase: EmbeddedPhase) => void;
  onUnavailable: () => void;
  onFallback: () => void;
}) {
  const { onUnavailable, onPhase } = props;
  // Stripe.js se pide una sola vez por clave: la sección monta en
  // cuanto el cliente elige pagar con tarjeta, así que para cuando
  // termina de revisar su pedido el formulario ya está listo.
  const [stripePromise] = useState(() => {
    const promise = loadStripe(props.publishableKey);
    promise
      .then((stripe) => {
        if (!stripe) onUnavailable();
      })
      .catch(() => onUnavailable());
    return promise;
  });
  useEffect(() => {
    onPhase("loading");
  }, [onPhase]);

  return (
    <div className="embedded-payment-in">
      <Elements
        stripe={stripePromise}
        options={{
          mode: "payment",
          amount: Math.max(1, props.amountCents),
          currency: "cad",
          locale: props.lang,
          appearance: EMBEDDED_APPEARANCE,
        }}
      >
        <EmbeddedForm
          amountCents={props.amountCents}
          payRef={props.payRef}
          onPaid={props.onPaid}
          onPhase={props.onPhase}
          onFallback={props.onFallback}
        />
      </Elements>
    </div>
  );
}
