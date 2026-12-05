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
//
// FALLO REAL QUE MOTIVÓ LA RED DE SEGURIDAD (2026-11-29): en el
// teléfono del dueño el esqueleto se quedó para siempre. Con
// Stripe.js real se probó la causa: la sesión diferida de
// Elements contra api.stripe.com devolvió 401 y el elemento
// disparó su evento «loaderror»… que nadie escuchaba — el
// formulario solo esperaba «ready», así que un formulario que no
// puede nacer dejaba la pantalla muda y el botón apagado. Por
// eso ahora: (1) el elemento reporta también «loaderror» y ese
// error muestra el aviso con el botón de respaldo, (2) un
// temporizador duro de 10 s convierte CUALQUIER espera sin
// «ready» (red lenta, Stripe.js colgado, sesión rechazada) en
// ese mismo aviso — el esqueleto infinito es imposible — y
// (3) Stripe.js se precarga en cuanto la app conoce la clave
// publicable (preloadEmbeddedStripe), para que al elegir
// «Tarjeta en línea» el formulario ya venga caliente.

import { Component, useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject, ReactNode } from "react";
import { loadStripe } from "@stripe/stripe-js";
import type { Appearance, Stripe } from "@stripe/stripe-js";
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
  | "failed"
  | "unavailable";

// Tiempo máximo que el formulario puede tardar en estar listo
// antes de ofrecer el respaldo (la página de Stripe). Con
// Stripe.js precargado, un «ready» sano tarda 1–3 s aun en móvil;
// 10 s deja margen de sobra para redes lentas sin convertir la
// espera en un callejón: pasado el límite, el cliente ve el
// aviso y el botón de respaldo, nunca un esqueleto eterno.
export const EMBEDDED_LOAD_TIMEOUT_MS = 10_000;

// La promesa de Stripe.js se comparte por clave en todo el app:
// la precarga y la sección usan LA MISMA carga (loadStripe ya
// deduplica por dentro; este caché hace explícito el compartir y
// da un solo lugar donde anotar el fallo de la precarga).
const stripePromiseCache = new Map<string, Promise<Stripe | null>>();
function stripePromiseFor(publishableKey: string): Promise<Stripe | null> {
  const cached = stripePromiseCache.get(publishableKey);
  if (cached) return cached;
  const promise = loadStripe(publishableKey);
  stripePromiseCache.set(publishableKey, promise);
  return promise;
}

// Precarga de Stripe.js: la App la llama en cuanto conoce la
// clave publicable (al cargar el estado de Stripe), mucho antes
// de que el cliente abra el carrito. Así, cuando elige «Tarjeta
// en línea», Stripe.js y su controlador ya llegaron y el
// formulario solo espera su sesión. Es de mejor esfuerzo: si la
// precarga falla, la sección lo detecta al montar y ofrece el
// respaldo de siempre; aquí solo se anota en consola.
export function preloadEmbeddedStripe(publishableKey: string): void {
  stripePromiseFor(publishableKey)
    .then((stripe) => {
      if (!stripe) {
        console.warn("[pago incrustado] La precarga de Stripe.js no devolvió Stripe.");
      }
    })
    .catch((error) => {
      console.warn("[pago incrustado] La precarga de Stripe.js falló:", error);
    });
}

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
  // Base oficial de la URL de retorno (APP_URL del servidor, vía
  // getStripeStatus): si el banco saca al cliente a su página, el
  // regreso cae en la dirección pública de la app, no en el origen
  // que el navegador traiga puesto. Sin base (el servidor no la
  // mandó), se usa el origen actual, como antes.
  returnBaseUrl?: string;
  payRef: MutableRefObject<EmbeddedPayFn | null>;
  // El estado final del PaymentIntent al confirmar («succeeded»,
  // «processing» o «requires_action»): la App decide con él, p.
  // ej. el tintineo de compra solo suena si el cargo ya pasó.
  onPaid: (status: string) => void;
  onPhase: (phase: EmbeddedPhase) => void;
  onFallback: () => void;
  onValidationError?: () => void;
}) {
  const { t } = useLang();
  const stripe = useStripe();
  const elements = useElements();
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { onPhase, onPaid, payRef } = props;
  // Espejos en refs para el temporizador y los eventos del
  // elemento: sus cierres no deben depender del render en curso.
  const readyRef = useRef(false);
  const failedRef = useRef(false);

  // El formulario no pudo nacer (Stripe rechazó su sesión, el
  // elemento avisó «loaderror», o pasó el tiempo límite sin
  // «ready»): se apaga el esqueleto, se desregistra la función de
  // pago (el botón principal cae entonces al pago de respaldo) y
  // se muestra el aviso con el botón «Pagar en la página segura
  // de Stripe». El motivo técnico de Stripe va a la consola, no
  // a la cara del cliente.
  const failLoad = useCallback(
    (stripeMessage?: string) => {
      if (readyRef.current || failedRef.current) return;
      failedRef.current = true;
      if (stripeMessage) {
        console.warn("[pago incrustado] El elemento no cargó:", stripeMessage);
      }
      setLoadFailed(true);
      setError(
        t(
          "El formulario de pago no cargó bien. Puedes pagar en la página segura de Stripe, sin perder tu pedido.",
        ),
      );
      payRef.current = null;
      onPhase("failed");
    },
    [onPhase, payRef, t],
  );

  // Temporizador duro: si a los 10 s el elemento no ha dicho
  // «ready», la espera termina en el respaldo. Cubre lo que
  // ningún evento cubre: Stripe.js que nunca resuelve, una red
  // que deja la sesión colgada, un iframe bloqueado en silencio.
  useEffect(() => {
    const timer = setTimeout(() => failLoad(), EMBEDDED_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [failLoad]);

  // El elemento por fin cargó: si había saltado el respaldo por
  // el temporizador y el cliente aún no lo tocó, el formulario
  // vuelve a mandar y el aviso se retira.
  const handleReady = useCallback(() => {
    readyRef.current = true;
    setReady(true);
    if (failedRef.current) {
      failedRef.current = false;
      setLoadFailed(false);
      setError(null);
    }
    onPhase("ready");
  }, [onPhase]);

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
    if (!stripe || !elements || loadFailed) {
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
        // La App lleva la vista hasta el formulario: el error de
        // Stripe se lee aquí, no junto al botón de pagar.
        props.onValidationError?.();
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
          // volver, el seguimiento confirma el pago solo. La base
          // es la dirección pública oficial (APP_URL): el regreso
          // no depende del origen desde el que se abrió la app.
          return_url:
            (props.returnBaseUrl
              ? props.returnBaseUrl.replace(/\/+$/, "") + "/"
              : window.location.origin + window.location.pathname) +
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
        props.onValidationError?.();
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
        onPaid(status);
        return;
      }
      onPhase("ready");
    };
    return () => {
      payRef.current = null;
    };
  }, [stripe, elements, payRef, onPhase, onPaid, t, loadFailed]);

  return (
    <div>
      <div className={"relative " + (loadFailed ? "" : "min-h-[290px]")}>
        <div
          className={
            loadFailed
              ? "hidden"
              : "transition-opacity duration-200 " +
                (ready ? "opacity-100" : "pointer-events-none opacity-0")
          }
        >
          <PaymentElement
            options={{
              layout: { type: "tabs", defaultCollapsed: false },
            }}
            onReady={handleReady}
            onLoadError={(event) => failLoad(event.error.message)}
          />
        </div>
        {!ready && !loadFailed ? (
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

// Aviso + botón de respaldo cuando ni siquiera se pudo montar
// Elements (la frontera de error lo muestra): el mismo escape de
// siempre, la página segura de Stripe con el mismo pedido.
function EmbeddedMountFallback(props: {
  onPhase: (phase: EmbeddedPhase) => void;
  onFallback: () => void;
}) {
  const { t } = useLang();
  const { onPhase } = props;
  useEffect(() => {
    onPhase("failed");
  }, [onPhase]);
  return (
    <div>
      <p
        role="alert"
        className="rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
      >
        {t(
          "El formulario de pago no cargó bien. Puedes pagar en la página segura de Stripe, sin perder tu pedido.",
        )}
      </p>
      <button
        type="button"
        onClick={props.onFallback}
        className="mt-2 min-h-11 w-full rounded-lg border border-[var(--border)] bg-white px-4 text-sm font-semibold text-[var(--text)]"
      >
        {t("Pagar en la página segura de Stripe")}
      </button>
    </div>
  );
}

// Frontera de error del montaje: si Elements o el elemento
// lanzan al renderizar (opciones, iframe bloqueado de raíz…), la
// pantalla no se cae: queda el aviso con el respaldo.
class EmbeddedErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { hasError: boolean }
> {
  override state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  override componentDidCatch(error: unknown) {
    console.warn("[pago incrustado] Error al montar el pago:", error);
  }
  override render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

// ---------- Guardar una tarjeta (SetupIntent incrustado) ----------
//
// El paso «Pago» del registro completo (y cualquier guardado de
// tarjeta sin salir de la app): el mismo Payment Element del pago,
// pero en modo «setup» — no cobra nada, solo deja la tarjeta
// adjunta al cliente de Stripe del cliente para sus próximos
// pedidos. Como el pago, trabaja en modo diferido: el formulario
// monta al instante y el SetupIntent se crea en el servidor recién
// cuando el cliente toca «Guardar tarjeta» (la función que la
// vista registra en saveRef recibe el creador del intento). Las
// mismas redes de seguridad del pago aplican: «loaderror»
// escuchado, temporizador duro de 10 s y, si Stripe.js no llega,
// la vista ofrece seguir sin tarjeta — guardar una tarjeta NUNCA
// es un callejón sin salida.

// Lo que la vista devuelve cuando el cliente toca «Guardar
// tarjeta»: el secreto del SetupIntent creado en el servidor.
export interface SetupCreateResult {
  clientSecret: string;
}

// La función de guardado que el formulario registra para la
// vista: el botón de la vista la llama con el creador del intento.
export type SetupSaveFn = (
  createSetup: () => Promise<SetupCreateResult>,
) => Promise<void>;

function SetupCardForm(props: {
  returnBaseUrl?: string;
  saveRef: MutableRefObject<SetupSaveFn | null>;
  // Stripe confirmó el guardado («succeeded»): la vista lo
  // verifica en el servidor y enseña la tarjeta.
  onSaved: () => void;
  // El banco dejó el guardado en proceso (sin error): la vista
  // ofrece «Revisar mi tarjeta» para confirmarlo en el servidor.
  onPending: () => void;
  onPhase: (phase: EmbeddedPhase) => void;
}) {
  const { t } = useLang();
  const stripe = useStripe();
  const elements = useElements();
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { onPhase, onSaved, onPending, saveRef } = props;
  const readyRef = useRef(false);
  const failedRef = useRef(false);

  const failLoad = useCallback(
    (stripeMessage?: string) => {
      if (readyRef.current || failedRef.current) return;
      failedRef.current = true;
      if (stripeMessage) {
        console.warn("[tarjeta incrustada] El elemento no cargó:", stripeMessage);
      }
      setLoadFailed(true);
      setError(
        t(
          "El formulario de la tarjeta no cargó bien. Puedes seguir sin guardar una tarjeta y agregarla después en tu Billetera.",
        ),
      );
      saveRef.current = null;
      onPhase("failed");
    },
    [onPhase, saveRef, t],
  );

  useEffect(() => {
    const timer = setTimeout(() => failLoad(), EMBEDDED_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [failLoad]);

  const handleReady = useCallback(() => {
    readyRef.current = true;
    setReady(true);
    if (failedRef.current) {
      failedRef.current = false;
      setLoadFailed(false);
      setError(null);
    }
    onPhase("ready");
  }, [onPhase]);

  useEffect(() => {
    if (!stripe || !elements || loadFailed) {
      saveRef.current = null;
      return;
    }
    saveRef.current = async (createSetup) => {
      setError(null);
      onPhase("processing");
      const submitResult = await elements.submit();
      if (submitResult.error) {
        setError(
          submitResult.error.message ??
            t(
              "No se pudo guardar la tarjeta. Revisa los datos o inténtalo de nuevo.",
            ),
        );
        onPhase("ready");
        return;
      }
      let created: SetupCreateResult;
      try {
        created = await createSetup();
      } catch {
        // La vista ya mostró el motivo junto a su botón.
        onPhase("ready");
        return;
      }
      const result = await stripe.confirmSetup({
        elements,
        clientSecret: created.clientSecret,
        redirect: "if_required",
        confirmParams: {
          // Solo se usa si el banco saca al cliente a su página:
          // al volver, la app abre el Perfil con la billetera
          // refrescada, como en el guardado de siempre.
          return_url:
            (props.returnBaseUrl
              ? props.returnBaseUrl.replace(/\/+$/, "") + "/"
              : window.location.origin + window.location.pathname) +
            "?billetera=guardada",
        },
      });
      if (result.error) {
        setError(
          result.error.message ??
            t(
              "No se pudo guardar la tarjeta. Revisa los datos o inténtalo de nuevo.",
            ),
        );
        onPhase("ready");
        return;
      }
      const status = result.setupIntent?.status;
      if (status === "succeeded") {
        onPhase("verifying");
        onSaved();
        return;
      }
      // «processing» o una verificación que no redirigió: el
      // servidor manda al revisar — la vista ofrece el botón.
      onPhase("ready");
      onPending();
    };
    return () => {
      saveRef.current = null;
    };
  }, [stripe, elements, saveRef, onPhase, onSaved, onPending, t, loadFailed]);

  return (
    <div>
      <div className={"relative " + (loadFailed ? "" : "min-h-[290px]")}>
        <div
          className={
            loadFailed
              ? "hidden"
              : "transition-opacity duration-200 " +
                (ready ? "opacity-100" : "pointer-events-none opacity-0")
          }
        >
          <PaymentElement
            options={{
              layout: { type: "tabs", defaultCollapsed: false },
            }}
            onReady={handleReady}
            onLoadError={(event) => failLoad(event.error.message)}
          />
        </div>
        {!ready && !loadFailed ? (
          <div className="absolute inset-0">
            <EmbeddedSkeleton />
          </div>
        ) : null}
      </div>
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

// Aviso cuando ni siquiera se pudo montar Elements para el
// guardado: la vista sigue sin tarjeta (nunca es un callejón).
function SetupMountFallback(props: {
  onPhase: (phase: EmbeddedPhase) => void;
}) {
  const { t } = useLang();
  const { onPhase } = props;
  useEffect(() => {
    onPhase("failed");
  }, [onPhase]);
  return (
    <p
      role="alert"
      className="rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#b02a12]"
    >
      {t(
        "El formulario de la tarjeta no cargó bien. Puedes seguir sin guardar una tarjeta y agregarla después en tu Billetera.",
      )}
    </p>
  );
}

export function WalletCardSetupSection(props: {
  publishableKey: string;
  returnBaseUrl?: string;
  lang: Lang;
  saveRef: MutableRefObject<SetupSaveFn | null>;
  onSaved: () => void;
  onPending: () => void;
  onPhase: (phase: EmbeddedPhase) => void;
  onUnavailable: () => void;
}) {
  const { onUnavailable, onPhase } = props;
  const [stripePromise] = useState(() => {
    const promise = stripePromiseFor(props.publishableKey);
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
      <EmbeddedErrorBoundary
        fallback={<SetupMountFallback onPhase={props.onPhase} />}
      >
        <Elements
          stripe={stripePromise}
          options={{
            mode: "setup",
            currency: "cad",
            locale: props.lang,
            appearance: EMBEDDED_APPEARANCE,
          }}
        >
          <SetupCardForm
            returnBaseUrl={props.returnBaseUrl}
            saveRef={props.saveRef}
            onSaved={props.onSaved}
            onPending={props.onPending}
            onPhase={props.onPhase}
          />
        </Elements>
      </EmbeddedErrorBoundary>
    </div>
  );
}

export function EmbeddedPaymentSection(props: {
  publishableKey: string;
  amountCents: number;
  // Base oficial (APP_URL) para la URL de retorno del banco;
  // ver EmbeddedForm. Opcional: sin ella se usa el origen actual.
  returnBaseUrl?: string;
  lang: Lang;
  payRef: MutableRefObject<EmbeddedPayFn | null>;
  onPaid: (status: string) => void;
  onPhase: (phase: EmbeddedPhase) => void;
  onUnavailable: () => void;
  onFallback: () => void;
  // Stripe rechazó los datos de la tarjeta al enviar: la App
  // lleva la vista hasta este formulario para que el cliente
  // lea el error donde está el campo.
  onValidationError?: () => void;
}) {
  const { onUnavailable, onPhase } = props;
  // Stripe.js se pide una sola vez por clave (la misma promesa
  // que calienta la precarga de la App): la sección monta en
  // cuanto el cliente elige pagar con tarjeta, así que para
  // cuando termina de revisar su pedido el formulario ya está
  // listo. Si Stripe.js no llega (script bloqueado o rechazado),
  // la app apaga el modo incrustado y manda el pago de siempre.
  const [stripePromise] = useState(() => {
    const promise = stripePromiseFor(props.publishableKey);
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
      <EmbeddedErrorBoundary
        fallback={
          <EmbeddedMountFallback
            onPhase={props.onPhase}
            onFallback={props.onFallback}
          />
        }
      >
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
            returnBaseUrl={props.returnBaseUrl}
            payRef={props.payRef}
            onPaid={props.onPaid}
            onPhase={props.onPhase}
            onFallback={props.onFallback}
            onValidationError={props.onValidationError}
          />
        </Elements>
      </EmbeddedErrorBoundary>
    </div>
  );
}
