// ============================================================
// Barra de progreso por segmentos del seguimiento (motion
// design, pieza 2 — estilo tarjeta flotante de Uber Eats con
// identidad El Mariachi).
//
// Solo presentación: el llenado sigue EXACTAMENTE el estado
// real que ya devuelve el servidor (getOrderStatus), sin
// temporizadores que avancen la barra por su cuenta:
//
//   Entrega (5 tramos): Recibido → Preparación → Listo →
//     En camino → Entregado.
//     - «Listo» = stage 2 (incluye repartidor asignado o ya en
//       el restaurante: el titular sigue diciendo «Repartidor
//       asignado»; el tramo «En camino» NO se llena hasta que
//       el pedido sale de verdad).
//     - «En camino» = courierStatus PICKED_UP (repartidor
//       propio) o, en exprés, courierPickedUpAt sincronizado
//       del socio — el mismo criterio que la mascota
//       (client/src/mascot.tsx). Nunca se inventa posición ni
//       repartidor.
//     - «Entregado» = isOrderDelivered (stage 3 / courier
//       DELIVERED / deliveredAt).
//   Recogida (4 tramos): Recibido → Preparación → Listo →
//     Recogido, directo de orders.stage 0–3.
//
// Movimiento (skill de animaciones de Emil Kowalski): propósito
// = indicación de estado; transición CSS interrumpible sobre
// transform scaleX con origen a la izquierda (nunca width),
// curva ease-out fuerte, cascada corta al entrar. Con
// prefers-reduced-motion no hay transición: el tramo aparece
// lleno al instante y el estado se lee igual (theme.css).
// ============================================================

import { useEffect, useState } from "react";
import type { api, ApiResponse } from "./api";
import {
  COURIER_STATUS,
  isOrderDelivered,
} from "../../server/src/catalog";
import { useLang } from "./i18n";

type Order = ApiResponse<typeof api, "createOrder">["order"];

export type TrackingStepKey =
  | "recibido"
  | "preparacion"
  | "listo"
  | "en-camino"
  | "entregado"
  | "recogido";

// Tramos e índice actual según el estado real del pedido. El
// índice es el tramo EN CURSO (o el final ya alcanzado): se
// llenan ese tramo y todos los anteriores, ninguno más.
export function trackingProgressFor(order: Order): {
  steps: TrackingStepKey[];
  index: number;
} {
  if (order.fulfillment === "entrega") {
    const steps: TrackingStepKey[] = [
      "recibido",
      "preparacion",
      "listo",
      "en-camino",
      "entregado",
    ];
    if (isOrderDelivered(order)) return { steps, index: 4 };
    if (
      order.courierStatus === COURIER_STATUS.PICKED_UP ||
      (order.deliveryMode === "expres" && order.courierPickedUpAt != null)
    ) {
      return { steps, index: 3 };
    }
    if (order.stage >= 2) return { steps, index: 2 };
    if (order.stage === 1) return { steps, index: 1 };
    return { steps, index: 0 };
  }
  const steps: TrackingStepKey[] = [
    "recibido",
    "preparacion",
    "listo",
    "recogido",
  ];
  const index = Math.min(3, Math.max(0, order.stage));
  return { steps, index };
}

// Etiquetas cortas de cada tramo (claves i18n ya existentes en
// server/src/i18n.ts; ES/FR/EN).
const STEP_LABEL_KEYS: Record<TrackingStepKey, string> = {
  recibido: "Recibido",
  preparacion: "Preparación",
  listo: "Listo",
  "en-camino": "En camino",
  entregado: "Entregado",
  recogido: "Recogido",
};

export function SegmentedTrackingBar({
  order,
  ariaLabel,
  compact = false,
}: {
  order: Order;
  ariaLabel: string;
  // Compacta = tarjeta flotante de Inicio: solo los tramos, sin
  // etiquetas (el estado ya va en la pastilla roja de arriba).
  compact?: boolean;
}) {
  const { t } = useLang();
  const { steps, index } = trackingProgressFor(order);
  // Al montar, los tramos ya alcanzados se llenan en cascada
  // corta; después, cada cambio de estado real llena solo el
  // tramo nuevo (la transición CSS retoma desde el valor
  // actual si el estado cambia a mitad de camino).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      data-tracking-progress="1"
      data-step-index={index}
      data-step-count={steps.length}
      data-compact={compact ? "1" : "0"}
    >
      <div className="flex gap-1.5" role="img" aria-label={ariaLabel}>
        {steps.map((step, i) => (
          <span
            key={step}
            data-tracking-segment={step}
            data-filled={mounted && i <= index ? "1" : "0"}
            className={
              "relative flex-1 overflow-hidden rounded-full bg-[var(--border)] " +
              (compact ? "h-1" : "h-1.5")
            }
          >
            <span
              aria-hidden="true"
              className="tracking-seg-fill absolute inset-0 rounded-full bg-[var(--accent)]"
              data-filled={mounted && i <= index ? "1" : "0"}
              style={{ transitionDelay: `${i * 70}ms` }}
            />
          </span>
        ))}
      </div>
      {compact ? null : (
        <div aria-hidden="true" className="mt-2 flex gap-1.5">
          {steps.map((step, i) => (
            <span
              key={step}
              data-tracking-step-label={step}
              data-current={i === index ? "1" : "0"}
              className={
                "tracking-step-label min-w-0 flex-1 text-[10px] leading-tight " +
                (i === 0
                  ? "text-left "
                  : i === steps.length - 1
                    ? "text-right "
                    : "text-center ") +
                (i === index
                  ? "font-extrabold text-[var(--accent)]"
                  : i < index
                    ? "font-semibold text-[var(--text)]"
                    : "font-medium text-[var(--dim)]")
              }
            >
              {t(STEP_LABEL_KEYS[step])}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
