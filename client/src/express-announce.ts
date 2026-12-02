// Avisos hablados de la cocina para las entregas exprés: qué
// anunciar cuando el estado exprés de un pedido CAMBIA entre un
// refresco del tablero y el siguiente.
//
// La lógica vive aparte y sin tocar el DOM para poder probarla
// sola: el tablero le pasa, en cada sondeo, el estado exprés de
// cada pedido (el normalizado que manda el servidor: «searching»,
// «courier_coming», «picked_up», «delivered», «canceled» o null
// mientras la entrega no se crea) y el rastreador devuelve el
// aviso que toca — o null si no hay nada que anunciar.
//
// Reglas:
// - La PRIMERA vez que el tablero ve un pedido no se anuncia
//   nada: ya estaba en ese estado cuando la cocina abrió (si al
//   abrirlo su entrega ya venía cancelada, sí se anota, para que
//   el siguiente repartidor se anuncie como «otro»).
// - «courier_coming» nuevo = ya viene el repartidor; si antes
//   hubo una cancelación del socio en ese pedido, es OTRO
//   repartidor y el aviso lo dice.
// - Pasar de «searching» o «courier_coming» a «canceled» = el
//   repartidor canceló y la app busca otro (el servidor recrea la
//   entrega solo; el aviso lo explica).
// - Cada cambio se anuncia UNA sola vez: sin cambio, sin aviso.

export type ExpressAnnouncementKind =
  | "courier_coming"
  | "courier_canceled"
  | "another_courier_coming";

export class ExpressAnnouncementTracker {
  private previous = new Map<number, string | null>();
  private cancelledBefore = new Set<number>();

  observe(
    orderId: number,
    status: string | null,
  ): ExpressAnnouncementKind | null {
    const firstSeen = !this.previous.has(orderId);
    const prev = this.previous.get(orderId) ?? null;
    this.previous.set(orderId, status);
    if (firstSeen) {
      if (status === "canceled") this.cancelledBefore.add(orderId);
      return null;
    }
    if (
      status === "canceled" &&
      (prev === "searching" || prev === "courier_coming")
    ) {
      this.cancelledBefore.add(orderId);
      return "courier_canceled";
    }
    if (status === "courier_coming" && prev !== "courier_coming") {
      return this.cancelledBefore.has(orderId)
        ? "another_courier_coming"
        : "courier_coming";
    }
    return null;
  }
}

// Aviso de llegada del repartidor exprés A LA SUCURSAL: el socio
// marca «inminente» cuando el repartidor está a ~1 min / ~80 m
// del punto de recogida (señal GPS suya; no expone un estado
// «llegó» separado). El tablero observa, en cada sondeo, si el
// tramo inminente del viaje es el de recogida y este rastreador
// devuelve true UNA sola vez por viaje (por id de entrega):
// - La primera vez que el tablero ve el viaje no avisa: si al
//   abrir la cocina el repartidor ya estaba llegando, no suena
//   un aviso «nuevo» por algo que ya pasó.
// - La inminencia del tramo de ENTREGA (dropoff) nunca avisa:
//   eso es el cliente, no la sucursal.
// - Un cambio de repartidor o una entrega recreada trae un id
//   de viaje nuevo: si ese viaje también se marca inminente en
//   recogida, avisa de nuevo — es otra llegada.
export class ExpressImminentTracker {
  private seen = new Set<string>();
  private alerted = new Set<string>();

  // Devuelve true solo en la transición a «inminente en
  // recogida» de un viaje ya conocido y aún no avisado.
  observe(
    deliveryId: string | null,
    imminentLeg: string | null,
  ): boolean {
    if (!deliveryId) return false;
    const firstSeen = !this.seen.has(deliveryId);
    this.seen.add(deliveryId);
    if (firstSeen) {
      if (imminentLeg === "pickup") this.alerted.add(deliveryId);
      return false;
    }
    if (imminentLeg === "pickup" && !this.alerted.has(deliveryId)) {
      this.alerted.add(deliveryId);
      return true;
    }
    return false;
  }
}
