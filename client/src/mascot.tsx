// ============================================================
// Animación de la mascota de El Mariachi en el seguimiento del
// pedido (client/src/mascot.tsx).
//
// Una sola mascota (el mismo chef de bigote 3D en las seis
// poses, colores de la marca) como IMÁGENES generadas incluidas
// en la app (client/src/assets/mascot-*.webp), con el fondo
// llevado a blanco puro al procesarlas: sobre la tarjeta blanca
// del seguimiento el personaje se ve flotando, sin fondo ni
// recuadro. El movimiento lo pone la app con CSS
// (transform/opacity) desde theme.css, todo bajo
// `@media (prefers-reduced-motion: no-preference)`: con
// movimiento reducido cada escena se ve como una pose estática.
//
// Las escenas siguen el estado REAL del pedido (getOrderStatus):
//   stage 0 «Recibido»        → chef leyendo la comanda
//   stage 1 «En preparación»  → escena 1: arma un taco, vapor
//   stage 2 «Listo»           → escena 2: presenta la bolsa
//                               cerrada de El Mariachi
//   recogida confirmada       → escena 3: TRANSFORMACIÓN chef →
//                               repartidor (una sola vez, solo si
//                               la vista ya estaba abierta) y luego…
//   en camino                 → escena 4: maneja el auto rojo
//   entregado                 → escena 5: saludo «¡Buen provecho!»
// La recogida que dispara la transformación es, según el modo:
//   - Entrega básica (repartidor propio): courierStatus 3
//     (COURIER_STATUS.PICKED_UP, el repartidor marcó «Recogí el
//     pedido»).
//   - Entrega exprés (socio externo): el servidor sincroniza la
//     recogida del socio en el pedido (syncExpressDeliveryStatus
//     en server/src/actions.ts guarda la hora en courierPickedUpAt
//     cuando el socio reporta pickup_complete/dropoff; en exprés
//     ese campo no lo usa ningún repartidor propio).
// Los pedidos de recogida nunca ven el auto ni la transformación:
// su cierre muestra al chef presentando la bolsa (la entrega en
// el mostrador) con el mismo saludo. Los pedidos cancelados no
// montan esta tarjeta (App.tsx no la renderiza si cancelledAt).
// ============================================================

import { useEffect, useRef, useState } from "react";
import { api, type ApiResponse } from "./api";
import {
COURIER_STATUS,
PICKUP_ASAP,
isOrderDelivered,
isOrderPickedUp,
} from "../../server/src/catalog";
import { useLang } from "./i18n";
import recibidoImg from "./assets/mascot-recibido.webp";
import preparandoImg from "./assets/mascot-preparando.webp";
import listoImg from "./assets/mascot-listo.webp";
import recogidoImg from "./assets/mascot-recogido.webp";
import caminoImg from "./assets/mascot-camino.webp";
import entregadoImg from "./assets/mascot-entregado.webp";

const MASCOT_IMAGES = [
  recibidoImg,
  preparandoImg,
  listoImg,
  recogidoImg,
  caminoImg,
  entregadoImg,
];

type Order = ApiResponse<typeof api, "createOrder">["order"];

type SceneKey =
  | "received"
  | "preparing"
  | "ready"
  | "transform"
  | "onway"
  | "delivered"
  | "pickedup";

// Escena que manda el estado real del pedido. Valores exactos:
// orders.stage 0/1/2/3 (0 Recibido, 1 En preparación, 2 Listo,
// 3 cierre) y orders.courier_status 0–4 (3 = recogió / en camino,
// 4 = entregado), con fulfillment "recoger" | "entrega" y
// deliveryMode "basico" | "expres". En exprés no hay repartidor
// propio (courierStatus queda en 0): la recogida del socio se
// reconoce por courierPickedUpAt, que el servidor sincroniza
// desde el estado del socio (pickup_complete/dropoff).
function realSceneFor(order: Order): Exclude<SceneKey, "transform"> {
  if (order.fulfillment === "entrega") {
    if (isOrderDelivered(order)) return "delivered";
    if (order.courierStatus === COURIER_STATUS.PICKED_UP) return "onway";
    if (order.deliveryMode === "expres" && order.courierPickedUpAt != null) {
      return "onway";
    }
    if (order.stage === 1) return "preparing";
    if (order.stage >= 2) return "ready";
    return "received";
  }
  if (isOrderPickedUp(order)) return "pickedup";
  if (order.stage === 1) return "preparing";
  if (order.stage >= 2) return "ready";
  return "received";
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

// Distancia restante repartidor → domicilio, la misma cuenta que
// hace el mapa en vivo del seguimiento (CourierMap en App.tsx):
// es el «ETA» que la vista ya muestra («A {label} de tu casa»).
// Solo aplica al repartidor propio; en exprés el pedido público
// no trae una ETA viva del socio, así que no se muestra ninguna
// (salvo la hora programada, si el pedido la trae).
function haversineKm(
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

function remainingLabelFor(order: Order): string | null {
  if (
    order.courierLat == null ||
    order.courierLng == null ||
    order.deliveryDestLat == null ||
    order.deliveryDestLng == null
  ) {
    return null;
  }
  const km = haversineKm(
    order.courierLat,
    order.courierLng,
    order.deliveryDestLat,
    order.deliveryDestLng,
  );
  return km < 1
    ? Math.max(50, Math.round((km * 1000) / 50) * 50) + " m"
    : km.toFixed(1) + " km";
}

// ---------- Escenas con la imagen de la mascota ----------

// Pose del personaje a todo lo alto del escenario (~216 px),
// centrada, flotando sobre el blanco de la tarjeta. `animClass`
// es la clase de movimiento de theme.css (mascot-img-*); con
// movimiento reducido ninguna clase anima y la pose es estática.
function CharacterStage({
  src,
  animClass,
}: {
  src: string;
  animClass: string;
}) {
  return (
    <div className="flex h-[216px] items-center justify-center">
      <img
        src={src}
        alt=""
        draggable={false}
        className={`h-[216px] w-auto max-w-full object-contain ${animClass}`}
      />
    </div>
  );
}

// Escena 4 — En camino: el auto rojo avanza sobre un caminito
// mínimo de guiones que se mueven (sin edificios ni escenario).
function SceneOnWayImage() {
  return (
    <div className="flex h-[216px] flex-col items-center justify-center">
      <img
        src={caminoImg}
        alt=""
        draggable={false}
        className="mascot-img-drive h-auto object-contain"
        style={{ width: "min(92%, 340px)" }}
      />
      <div className="mascot-road mt-1.5" aria-hidden="true" />
    </div>
  );
}

// Escena 3 — LA TRANSFORMACIÓN (versión con imágenes). Fases con
// temporizadores (solo con movimiento permitido), total ≈ 2.9 s:
// giro alegre de la pose «Listo» con destellos → fundido a la
// pose de repartidor → camina a la derecha con la bolsa → sale
// y el auto entra desde la izquierda. Al terminar llama onDone
// una sola vez. Con movimiento reducido el padre ni siquiera
// monta esta escena: el cambio de uniforme es instantáneo.
function SceneTransform({
  reduced,
  onDone,
}: {
  reduced: boolean;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState(0);
  const doneRef = useRef(false);
  useEffect(() => {
    if (reduced) return;
    const timers = [
      window.setTimeout(() => setPhase(1), 900),
      window.setTimeout(() => setPhase(2), 1350),
      window.setTimeout(() => setPhase(3), 2150),
      window.setTimeout(() => {
        if (!doneRef.current) {
          doneRef.current = true;
          onDone();
        }
      }, 2900),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [reduced, onDone]);

  if (reduced) {
    return <CharacterStage src={recogidoImg} animClass="" />;
  }

  return (
    <div className="relative h-[216px]">
      {/* Fase 0: la pose «Listo» gira una vuelta alegre, con un
          anillo suave y cuatro destellos ✦ alrededor. */}
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{
          opacity: phase === 0 ? 1 : 0,
          transition: "opacity 350ms ease",
        }}
      >
        <img
          src={listoImg}
          alt=""
          draggable={false}
          className={`h-[216px] w-auto max-w-full object-contain ${
            phase === 0 ? "mascot-img-spin" : ""
          }`}
        />
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          style={{
            opacity: phase === 0 ? 1 : 0,
            transition: "opacity 300ms ease",
          }}
          aria-hidden="true"
        >
          <span className="mascot-sparkle-ring" />
          <span
            className="mascot-sparkle"
            style={{ top: "16%", left: "24%", animationDelay: "0.05s" }}
          >
            ✦
          </span>
          <span
            className="mascot-sparkle"
            style={{ top: "10%", right: "22%", animationDelay: "0.2s" }}
          >
            ✦
          </span>
          <span
            className="mascot-sparkle"
            style={{ bottom: "18%", left: "18%", animationDelay: "0.35s" }}
          >
            ✦
          </span>
          <span
            className="mascot-sparkle"
            style={{ bottom: "24%", right: "18%", animationDelay: "0.5s" }}
          >
            ✦
          </span>
        </div>
      </div>
      {/* Fases 1–2: la pose de repartidor aparece en fundido y
          camina a la derecha con la bolsa (boteo de pasos). */}
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{
          opacity: phase >= 1 && phase < 3 ? 1 : 0,
          transform:
            phase >= 2 ? "translateX(56px)" : "translateX(0px)",
          transition:
            "opacity 400ms ease, transform 800ms ease-in-out",
        }}
      >
        <img
          src={recogidoImg}
          alt=""
          draggable={false}
          className={`h-[216px] w-auto max-w-full object-contain ${
            phase === 2 ? "mascot-walk-bob" : ""
          }`}
        />
      </div>
      {/* Fase 3: el repartidor se desvanece y el auto entra desde
          la izquierda y se acomoda al centro. */}
      <div
        className="absolute inset-0 flex flex-col items-center justify-center"
        style={{
          opacity: phase >= 3 ? 1 : 0,
          transform:
            phase >= 3 ? "translateX(0px)" : "translateX(-48px)",
          transition: "opacity 600ms ease, transform 600ms ease",
        }}
      >
        <img
          src={caminoImg}
          alt=""
          draggable={false}
          className="h-auto object-contain"
          style={{ width: "min(92%, 340px)" }}
        />
        <div className="mascot-road mt-1.5" aria-hidden="true" />
      </div>
    </div>
  );
}

// ---------- Miniatura para la tarjeta del pedido en curso ----------

// Pose y movimiento de cada escena: EL MISMO mapeo que usa
// MascotTracking en sus escenas (la escena la decide
// realSceneFor, compartida por ambas vistas). La escena
// «transform» no existe fuera del seguimiento: la tarjeta
// muestra siempre la escena real del pedido.
function mascotPoseFor(scene: Exclude<SceneKey, "transform">): {
  src: string;
  animClass: string;
} {
  switch (scene) {
    case "received":
      return { src: recibidoImg, animClass: "mascot-img-bob" };
    case "preparing":
      return { src: preparandoImg, animClass: "mascot-img-prep" };
    case "ready":
      return { src: listoImg, animClass: "mascot-img-bob-slow" };
    case "onway":
      return { src: caminoImg, animClass: "mascot-img-drive" };
    case "delivered":
      return { src: entregadoImg, animClass: "mascot-img-wave" };
    case "pickedup":
      return { src: listoImg, animClass: "mascot-img-bob-slow" };
  }
}

// El mismo chef del seguimiento, en chiquito y elegante, para
// la tarjeta del pedido en curso en Inicio: ocupa el hueco a
// la derecha de la hora, antes de la flecha. La pose sigue el
// estado real del pedido y se mueve con la misma clase CSS
// del seguimiento (floteo suave; theme.css solo anima esas
// clases si el sistema NO pide movimiento reducido, así que
// con movimiento reducido la pose se ve estática). Es
// decorativa: el texto de la tarjeta ya anuncia el estado,
// así que va oculta a los lectores de pantalla.
export function MascotMini({ order }: { order: Order }) {
  const { src, animClass } = mascotPoseFor(realSceneFor(order));
  return (
    <span
      aria-hidden="true"
      className="flex h-[56px] w-16 shrink-0 items-center justify-center"
    >
      <img
        src={src}
        alt=""
        draggable={false}
        data-active-order-mascot="1"
        className={`max-h-[56px] w-auto max-w-full object-contain ${animClass}`}
      />
    </span>
  );
}

// ---------- Componente principal ----------

export function MascotTracking({ order }: { order: Order }) {
  const { t } = useLang();
  const reducedMotion = usePrefersReducedMotion();
  const realScene = realSceneFor(order);

  // Precarga de las seis poses al abrir el seguimiento: los
  // cambios de escena y la transformación nunca parpadean en
  // blanco esperando a que baje una imagen.
  useEffect(() => {
    for (const src of MASCOT_IMAGES) {
      const img = new Image();
      img.src = src;
    }
  }, []);

  // La transformación solo se reproduce si la vista YA estaba
  // abierta cuando se confirmó la recogida (del repartidor
  // propio o del socio exprés): si el cliente abre el
  // seguimiento con el pedido ya en camino, ve directo la
  // escena del auto.
  const firstSceneRef = useRef(realScene);
  const prevSceneRef = useRef(realScene);
  const [transforming, setTransforming] = useState(false);
  useEffect(() => {
    const prev = prevSceneRef.current;
    prevSceneRef.current = realScene;
    if (realScene !== "onway") {
      setTransforming(false);
      return;
    }
    if (
      prev !== "onway" &&
      firstSceneRef.current !== "onway" &&
      !reducedMotion
    ) {
      setTransforming(true);
    }
  }, [realScene, reducedMotion]);

  const scene: SceneKey = transforming ? "transform" : realScene;

  const sceneAria =
    scene === "received"
      ? t("Animación: el chef recibió tu pedido y sostiene la comanda")
      : scene === "preparing"
        ? t("Animación: el chef prepara tus tacos; sale vapor de la olla")
        : scene === "ready"
          ? t("Animación: tu pedido está empacado en la bolsa de El Mariachi sobre el mostrador")
          : scene === "transform"
            ? t("Animación: el chef se transforma en repartidor, toma la bolsa y se sube al auto")
            : scene === "onway"
              ? t("Animación: el auto de El Mariachi avanza por la ciudad con tu pedido")
              : scene === "delivered"
                ? t("Animación: el repartidor llegó a tu casa con la bolsa y saluda")
                : t("Animación: el chef te entrega la bolsa en el mostrador y saluda");

  // ETA de la escena del auto: la distancia que ya calcula el
  // seguimiento para el repartidor propio (o la hora programada
  // del pedido); si no hay ninguna, no se muestra línea de ETA.
  const etaText =
    scene !== "onway"
      ? null
      : (() => {
          const label = remainingLabelFor(order);
          if (label) return t("A {label} de tu casa", { label });
          if (order.pickupTime !== PICKUP_ASAP) {
            return t("Hoy a las {time}", { time: order.pickupTime });
          }
          return null;
        })();

  return (
    <div className="mt-4">
      <section
        aria-label={t("Animación del seguimiento de tu pedido")}
        className="relative overflow-hidden rounded-3xl border border-[var(--border)] bg-white shadow-[0_2px_16px_rgba(0,0,0,0.06)]"
      >
        <div key={scene} className="mascot-scene-in" role="img" aria-label={sceneAria}>
          {scene === "received" ? (
            <CharacterStage src={recibidoImg} animClass="mascot-img-bob" />
          ) : null}
          {scene === "preparing" ? (
            <CharacterStage src={preparandoImg} animClass="mascot-img-prep" />
          ) : null}
          {scene === "ready" ? (
            <CharacterStage src={listoImg} animClass="mascot-img-bob-slow" />
          ) : null}
          {scene === "transform" ? (
            <SceneTransform
              reduced={reducedMotion}
              onDone={() => setTransforming(false)}
            />
          ) : null}
          {scene === "onway" ? <SceneOnWayImage /> : null}
          {scene === "delivered" ? (
            <CharacterStage src={entregadoImg} animClass="mascot-img-wave" />
          ) : null}
          {scene === "pickedup" ? (
            <CharacterStage src={listoImg} animClass="mascot-img-bob-slow" />
          ) : null}
        </div>
        {scene === "onway" ? (
          <span className="absolute left-3 top-3 rounded-full bg-black/80 px-3 py-1.5 text-xs font-bold text-white">
            {t("Animación del pedido")}
          </span>
        ) : null}
        {scene === "onway" ? (
          <div className="px-4 pb-4 pt-1 text-center">
            <p className="text-base font-extrabold text-[var(--text)]">
              {t("¡Tu pedido va en camino!")}
            </p>
            {etaText ? (
              <p className="mt-0.5 text-sm font-semibold text-[var(--dim)]">
                {etaText}
              </p>
            ) : null}
          </div>
        ) : null}
        {scene === "delivered" || scene === "pickedup" ? (
          <div className="px-4 pb-4 pt-1 text-center">
            <p className="text-base font-extrabold text-[var(--text)]">
              {t("¡Buen provecho! Gracias por pedir en El Mariachi")}
            </p>
          </div>
        ) : null}
      </section>
    </div>
  );
}
