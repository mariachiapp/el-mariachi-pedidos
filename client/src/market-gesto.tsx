// Gesto casi invisible Inicio ↔ Mariachi Market (opción A
// aprobada por Brian el 2026-12-17, contra el mockup de
// mockup-slider-market.md). Sustituye por completo al slider de la
// PR #100, que Brian probó en su iPhone y rechazó: la capa entrante
// traía su propio encabezado clonado, la saliente se retiraba con
// parallax y escala, y nada quedaba alineado en la costura.
//
// Aquí no hay control que arrastrar. Las dos superficies forman
// UNA sola hoja continua debajo del encabezado compartido — Inicio
// a la izquierda, Market a la derecha, mismo ancho, mismo origen
// vertical, bordes pegados al píxel — y un único translateX la
// mueve 1:1 con el dedo: sin parallax, sin escala, sin sombra ni
// esquinas redondeadas en la costura. El encabezado común no se
// clona ni viaja con la hoja; la barra inferior y el carrito son
// cromo fijo fuera de ella, y solo cambia la pestaña activa al
// asentarse la superficie.
//
// LA DIRECCIÓN MANDA y es la de Brian: de Inicio al Market se jala
// de DERECHA A IZQUIERDA (el Market entra desde la derecha), y el
// regreso va de IZQUIERDA A DERECHA. Nunca al revés. Un flick
// corto basta — la decisión es por velocidad o por distancia
// corta, con un cierre de ~330 ms sin rebote — y tocar la pista
// tipográfica navega con la misma transición rápida.
//
// Cómo se reparte el trabajo:
// - SurfaceHint es la pista: un chevron fino en rojo corporativo,
//   el icono de la superficie destino, el texto en gris cálido y
//   dos puntos de página. Sin fondo ni borde, no compite con el
//   logotipo ni con el buscador.
// - useSurfaceSwipe vive en la App, porque es quien puede montar
//   la superficie entrante junto a la activa y cambiar `view` al
//   asentarse. En reposo solo existe la superficie activa: montar
//   las dos para siempre pagaría el menú entero más la vitrina en
//   cada teléfono, duplicaría controles para los lectores de
//   pantalla y no compraría nada, porque la precarga de la PR #98
//   ya deja código y datos en la caché. La entrante se monta cuando
//   el gesto ya se bloqueó en horizontal, inerte y aria-hidden
//   mientras dura, y se queda montada como superficie activa si el
//   gesto llega — no hay segundo montaje ni lecturas de red nuevas.
//
// El arbitraje, sin maquillaje: «en cualquier píxel, sin
// excepción» no existe en una pantalla con gestos horizontales
// propios. La superficie acepta el swipe salvo en sus controles
// horizontales e interactivos — carrusel de portadas, historias,
// categorías, cualquier fila que de verdad se pueda desplazar a lo
// ancho, campos y hojas modales — y respetando el borde de Safari.
// El eje se bloquea a los pocos píxeles (un gesto que nace vertical
// sigue siendo scroll, con touch-action: pan-y del lado del
// navegador) y el clic que sigue a un arrastre se cancela, para
// que jalar sobre una tarjeta no abra el platillo.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

export type SurfaceView = "menu" | "market";
export type SurfaceDirection = "to-market" | "to-menu";

// Decisión del gesto: distancia corta (la referencia del mockup es
// un flick de ~76 px) o velocidad clara en el sentido del viaje.
// Nada de arrastrar al 65 % como en el slider viejo.
const COMMIT_DISTANCE_PX = 76;
const COMMIT_VELOCITY = 0.3; // px/ms hacia la superficie destino
const FLICK_MIN_PX = 20;
// Bloqueo de eje a los pocos píxeles y borde de Safari: los toques
// que nacen pegados al borde son del navegador (volver atrás en
// iOS), no nuestros.
const AXIS_LOCK_PX = 8;
const EDGE_GUARD_PX = 20;

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

// ----------------------------------------------------------------
// La pista tipográfica (opción A)
// ----------------------------------------------------------------

export function SurfaceHint({
  direction,
  label,
  interactive = true,
  onNavigate,
}: {
  direction: SurfaceDirection;
  label: string;
  // La pista de la superficie entrante es solo pintura mientras
  // dura el gesto: su panel entero va inerte, y esto además la
  // saca del orden de foco si algún navegador no respeta inert.
  interactive?: boolean;
  onNavigate: () => void;
}) {
  const toMarket = direction === "to-market";
  const chevron = (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0 text-[#a31621]"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Apunta adonde va el dedo: a la izquierda yendo a la
          tienda, a la derecha de regreso. */}
      <path d={toMarket ? "M14.5 5.5L8 12l6.5 6.5" : "M9.5 5.5L16 12l-6.5 6.5"} />
    </svg>
  );
  return (
    <button
      type="button"
      data-surface-hint={direction}
      tabIndex={interactive ? 0 : -1}
      aria-hidden={interactive ? undefined : true}
      onClick={onNavigate}
      // ~40 px de pista (44 de blanco táctil, el mínimo de la casa),
      // sin fondo ni borde. El encogido global de botones se apaga
      // en theme.css: la pista es tipografía, no una tecla.
      className="surface-hint mt-1 flex h-11 w-full cursor-pointer flex-col items-center justify-center gap-[5px] select-none"
      style={{ WebkitTapHighlightColor: "transparent" }}
    >
      <span className="flex items-center gap-1.5">
        {toMarket ? chevron : null}
        {/* El icono de la superficie destino, el mismo SVG de su
            pestaña, en gris cálido. */}
        {toMarket ? (
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[17px] w-[17px] shrink-0 text-[#8a7f78]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7l1.2-3.5h13.6L20 7a2.8 2.8 0 0 1-5.3 1.2A2.9 2.9 0 0 1 12 9.5a2.9 2.9 0 0 1-2.7-1.3A2.8 2.8 0 0 1 4 7z" />
            <path d="M5.5 10.5V20h13v-9.5" />
            <path d="M8.5 15.5h7" />
          </svg>
        ) : (
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[17px] w-[17px] shrink-0 text-[#8a7f78]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5.5 9.5V21h13V9.5" />
            <path d="M9.5 21v-6h5v6" />
          </svg>
        )}
        <span
          data-surface-hint-label=""
          className="text-[14px] leading-none font-medium tracking-[-0.005em] text-[#6f6660]"
        >
          {label}
        </span>
        {toMarket ? null : chevron}
      </span>
      {/* Dos puntos de página: Inicio a la izquierda y Market a la
          derecha, como en la hoja; la superficie activa es la
          rayita roja de 16 px. */}
      <span aria-hidden="true" className="flex items-center gap-1.5">
        <span
          data-surface-dot="menu"
          className={
            "h-[5px] rounded-full " +
            (toMarket ? "w-4 bg-[#a31621]" : "w-[5px] bg-[#ddd3cf]")
          }
        />
        <span
          data-surface-dot="market"
          className={
            "h-[5px] rounded-full " +
            (toMarket ? "w-[5px] bg-[#ddd3cf]" : "w-4 bg-[#a31621]")
          }
        />
      </span>
    </button>
  );
}

// ----------------------------------------------------------------
// El controlador de la hoja (vive en la App)
// ----------------------------------------------------------------

export interface SurfaceTransition {
  from: SurfaceView;
  to: SurfaceView;
  // translateX de la hoja en el fotograma en que se monta la
  // entrante: 0 yendo al Market (Inicio ya está en su sitio) y
  // -ancho de regreso, porque la hoja siempre ordena Inicio a la
  // izquierda y Market a la derecha. Se pinta en el DOM antes del
  // render que monta la entrante, así nunca hay un fotograma con
  // la superficie equivocada en pantalla; después el gesto pinta
  // directo, sin re-render por fotograma.
  initialOffset: number;
  // Desplazamiento vertical del CONTENIDO entrante (no de su
  // panel, que conserva el mismo origen que el activo): es la
  // diferencia de scroll entre las dos superficies, para que la
  // entrante aparezca exactamente donde el cliente la dejó y al
  // asentarse no se mueva ni un píxel. Va como margen y no como
  // transform a propósito: con transform, el buscador sticky de la
  // entrante dejaría de pegarse durante el gesto.
  incomingShift: number;
  targetScroll: number;
  fromScroll: number;
}

// ¿El toque nació en un control con gesto propio? Se pregunta al
// DOM en vez de mantener una lista de clases: cualquier ancestro
// que de verdad se pueda desplazar a lo ancho (carrusel, historias,
// categorías, filas del Market) se queda su gesto, igual que los
// campos y las hojas modales que flotan sobre la superficie.
function hasOwnGesture(target: EventTarget | null, sheet: HTMLElement) {
  let el = target instanceof Element ? target : null;
  if (el?.closest('input, textarea, select, [contenteditable], [role="dialog"]'))
    return true;
  while (el && el !== sheet) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 4) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function useSurfaceSwipe({
  view,
  enabled,
  onNavigate,
}: {
  view: string;
  // El mismo candado que la pestaña: flag encendido o vista previa
  // del personal. Sin Market no hay gesto ni pista.
  enabled: boolean;
  onNavigate: (view: SurfaceView) => void;
}) {
  const [transition, setTransition] = useState<SurfaceTransition | null>(null);
  const [settled, setSettled] = useState(false);
  const transitionRef = useRef<SurfaceTransition | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const scrolls = useRef<Record<SurfaceView, number>>({ menu: 0, market: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const navigateRef = useRef(onNavigate);
  navigateRef.current = onNavigate;
  const animation = useRef<number | null>(null);
  const busy = useRef(false);
  const gesture = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    axis: "none" | "horizontal" | "vertical";
    width: number;
    // Recorrido en el sentido del viaje (positivo = hacia la otra
    // superficie; negativo = jalar contra la pared).
    distance: number;
    points: { x: number; at: number }[];
    reduced: boolean;
  } | null>(null);
  // El clic que el navegador emite tras un arrastre no debe abrir
  // la tarjeta que quedó bajo el dedo ni navegar por la pista.
  const suppressClick = useRef(false);

  // Posición de cada superficie, al día mientras el cliente se
  // mueve por ella (venga del gesto o de la pestaña inferior).
  useEffect(() => {
    const onScroll = () => {
      const current = viewRef.current;
      if (!transitionRef.current && (current === "menu" || current === "market"))
        scrolls.current[current] = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (view !== "menu" && view !== "market") setSettled(false);
  }, [view]);

  const paint = useCallback((offset: number) => {
    const sheet = sheetRef.current;
    if (sheet) {
      sheet.style.transform = offset
        ? `translate3d(${offset}px, 0, 0)`
        : "";
      sheet.dataset.sheetOffset = String(Math.round(offset));
    }
  }, []);

  // Monta la superficie entrante pegada a la activa (idempotente).
  // El scroll de la página no se toca: el encabezado se queda donde
  // estaba y la hoja nace debajo de él, así que en el fotograma del
  // montaje no se mueve nada de lo que el cliente está viendo.
  const mountIncoming = useCallback(
    (from: SurfaceView, to: SurfaceView, width: number) => {
      if (transitionRef.current) return transitionRef.current;
      scrolls.current[from] = window.scrollY;
      const next: SurfaceTransition = {
        from,
        to,
        initialOffset: from === "market" ? -width : 0,
        incomingShift: scrolls.current[from] - scrolls.current[to],
        targetScroll: scrolls.current[to],
        fromScroll: scrolls.current[from],
      };
      transitionRef.current = next;
      paint(next.initialOffset);
      setTransition(next);
      return next;
    },
    [paint],
  );

  const finish = useCallback(
    (commit: boolean, to: SurfaceView, targetScroll: number) => {
      transitionRef.current = null;
      busy.current = false;
      if (headerRef.current) headerRef.current.style.transform = "";
      if (!commit) {
        setTransition(null);
        paint(0);
        return;
      }
      // La hoja ya dejó la superficie destino cubriendo la
      // pantalla: se cambia la vista, se retira la saliente y se
      // fija el scroll de destino en el mismo paso, así no hay
      // salto ni blanco. La pestaña inferior lee `view`, o sea que
      // se actualiza sola; carrito, sucursal, idioma, dirección y
      // sesión son el mismo estado y no se tocan.
      setSettled(true);
      setTransition(null);
      navigateRef.current(to);
      paint(0);
      window.scrollTo(0, targetScroll);
      requestAnimationFrame(() => window.scrollTo(0, targetScroll));
      // `settled` NO se apaga con un temporizador: al quitar el
      // atributo, el fundido de entrada del <main> se reactivaba
      // solo y la superficie daba un saltito de 8 px medio segundo
      // después de asentarse (lo cachó la suite midiendo el
      // buscador sticky). Se limpia al salir de las dos
      // superficies, en el efecto de abajo.
    },
    [paint],
  );

  // Cierre rápido y sin rebote: la hoja termina su viaje en ~330 ms
  // desde un flick corto (menos si el dedo ya la dejó cerca o si el
  // flick traía velocidad), con una salida suave tipo iOS. Si el
  // gesto no alcanzó, el regreso es corto y limpio.
  //
  // El encabezado: quieto mientras el dedo manda, y durante el
  // cierre se acomoda en vertical a donde le toca con el scroll de
  // destino. Solo se mueve si las dos superficies estaban a
  // profundidades distintas cerca de arriba — con las dos arriba,
  // o con el encabezado ya fuera de pantalla en ambas, no se mueve
  // ni un píxel — y nunca se convierte en barra permanente: en
  // scroll normal se comporta como hoy.
  const animateTo = useCallback(
    (
      current: SurfaceTransition,
      fromOffset: number,
      commit: boolean,
      velocity = 0,
    ) => {
      if (animation.current != null) cancelAnimationFrame(animation.current);
      busy.current = true;
      const width = Math.abs(current.initialOffset) ||
        sheetRef.current?.clientWidth || window.innerWidth;
      const target = commit
        ? current.to === "market"
          ? -width
          : 0
        : current.initialOffset;
      const remaining = Math.abs(target - fromOffset);
      const duration = commit
        ? clamp(remaining / (0.95 + Math.max(0, velocity) * 0.9), 190, 340)
        : clamp(120 + remaining * 0.7, 150, 260);
      const header = headerRef.current;
      const headerHeight = header?.offsetHeight ?? 0;
      // Posición del encabezado en pantalla, acotada a «justo fuera»
      // para que un salto de scroll profundo no lo haga volar
      // cientos de píxeles invisibles antes de asomar.
      const headerFrom = clamp(-current.fromScroll, -headerHeight, 0);
      const headerTo = commit
        ? clamp(-current.targetScroll, -headerHeight, 0)
        : headerFrom;
      const start = performance.now();
      const step = (now: number) => {
        const t = clamp((now - start) / duration, 0, 1);
        const eased = 1 - Math.pow(1 - t, 4);
        paint(fromOffset + (target - fromOffset) * eased);
        if (header && headerTo !== headerFrom) {
          const top = headerFrom + (headerTo - headerFrom) * eased;
          header.style.transform = `translate3d(0, ${top + current.fromScroll}px, 0)`;
        }
        if (t < 1) {
          animation.current = requestAnimationFrame(step);
          return;
        }
        animation.current = null;
        finish(commit, current.to, current.targetScroll);
      };
      animation.current = requestAnimationFrame(step);
    },
    [finish, paint],
  );

  // Navegación por toque en la pista (o por teclado): la misma
  // transición rápida del gesto, sin dedo de por medio.
  const navigateAnimated = useCallback(
    (direction: SurfaceDirection) => {
      const from: SurfaceView = direction === "to-market" ? "menu" : "market";
      const to: SurfaceView = direction === "to-market" ? "market" : "menu";
      if (busy.current || gesture.current || viewRef.current !== from) return;
      scrolls.current[from] = window.scrollY;
      if (reducedMotion()) {
        // Movimiento reducido: cambio directo, sin viaje ni hoja.
        finish(true, to, scrolls.current[to]);
        return;
      }
      const width = sheetRef.current?.clientWidth || window.innerWidth;
      const current = mountIncoming(from, to, width);
      // Un fotograma para que la entrante exista en el DOM antes de
      // que la hoja se mueva; sale de la caché de la precarga, así
      // que no hay espera de red que esconder.
      busy.current = true;
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          animateTo(current, current.initialOffset, true),
        ),
      );
    },
    [animateTo, finish, mountIncoming],
  );

  // ---------- El gesto sobre la superficie ----------

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!enabledRef.current || busy.current || gesture.current) return;
    const current = viewRef.current;
    if (current !== "menu" && current !== "market") return;
    // Dedo y pluma; con ratón la superficie se sigue pudiendo
    // seleccionar y la pista (un botón de verdad) hace el viaje.
    if (event.pointerType === "mouse") return;
    if (!event.isPrimary) return;
    if (
      event.clientX < EDGE_GUARD_PX ||
      event.clientX > window.innerWidth - EDGE_GUARD_PX
    )
      return;
    const sheet = sheetRef.current;
    if (!sheet || hasOwnGesture(event.target, sheet)) return;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      axis: "none",
      width: sheet.clientWidth || window.innerWidth,
      distance: 0,
      points: [{ x: event.clientX, at: performance.now() }],
      reduced: reducedMotion(),
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId || busy.current) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (g.axis === "none") {
      if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
      // Bloqueo de eje: si el gesto nace vertical es scroll y este
      // controlador no se mete (con touch-action: pan-y el
      // navegador suele reclamarlo él mismo con un pointercancel;
      // esto cubre cualquier navegador que no lo haga).
      if (Math.abs(dy) >= Math.abs(dx)) {
        g.axis = "vertical";
        return;
      }
      g.axis = "horizontal";
      suppressClick.current = true;
      // La captura mantiene el gesto aunque el dedo se salga de la
      // hoja o pase sobre un carrusel a mitad de camino.
      try {
        sheetRef.current?.setPointerCapture(event.pointerId);
      } catch {
        // Sin captura el gesto sigue: solo se perdería si el dedo
        // sale de la ventana.
      }
    }
    if (g.axis !== "horizontal") return;
    g.points.push({ x: event.clientX, at: performance.now() });
    if (g.points.length > 12) g.points.shift();
    const from = viewRef.current as SurfaceView;
    // Inicio → Market jala a la izquierda; el regreso, a la derecha.
    const sign = from === "menu" ? -1 : 1;
    g.distance = sign * dx;
    if (g.reduced) return; // sin viaje: solo se mide la intención
    if (g.distance > 0 && !transitionRef.current)
      mountIncoming(from, from === "menu" ? "market" : "menu", g.width);
    const base = transitionRef.current?.initialOffset ?? 0;
    if (g.distance >= 0) {
      // 1:1 con el dedo, sin pasarse de la otra superficie.
      paint(base + sign * Math.min(g.distance, g.width));
    } else {
      // Contra la pared no hay superficie: una goma corta y con
      // resistencia, para que se sienta el tope sin abrir un hueco.
      const pull = -g.distance;
      paint(base - sign * (pull * 28) / (pull + 28));
    }
  };

  const endGesture = (
    event: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (g.axis !== "horizontal") return;
    const from = viewRef.current as SurfaceView;
    const to: SurfaceView = from === "menu" ? "market" : "menu";
    const sign = from === "menu" ? -1 : 1;
    // Velocidad de los últimos ~120 ms, en el sentido del viaje:
    // un flick corto y decidido navega aunque no llegue lejos, y
    // jalar de vuelta con fuerza cancela aunque el dedo haya ido
    // lejos.
    const now = performance.now();
    const recent = g.points.filter((point) => now - point.at <= 120);
    const first = recent[0];
    const last = recent[recent.length - 1];
    // Dedo quieto antes de soltar = sin velocidad, aunque el viaje
    // de antes haya sido rápido.
    const velocity =
      first && last && last.at > first.at
        ? (sign * (last.x - first.x)) / (last.at - first.at)
        : 0;
    const commit =
      !cancelled &&
      g.distance > 0 &&
      (velocity <= -0.35 && g.distance < g.width * 0.6
        ? false
        : g.distance >= COMMIT_DISTANCE_PX ||
          (velocity >= COMMIT_VELOCITY && g.distance >= FLICK_MIN_PX));
    if (g.reduced) {
      scrolls.current[from] = window.scrollY;
      if (commit) finish(true, to, scrolls.current[to]);
      return;
    }
    const current = transitionRef.current;
    if (!current) {
      // Solo fue la goma contra la pared: regreso corto sin montar
      // nada.
      const sheet = sheetRef.current;
      const offset = Number(sheet?.dataset.sheetOffset ?? 0);
      if (!offset) return;
      busy.current = true;
      const start = performance.now();
      const step = (at: number) => {
        const t = clamp((at - start) / 220, 0, 1);
        paint(offset * (1 - (1 - Math.pow(1 - t, 3))));
        if (t < 1) animation.current = requestAnimationFrame(step);
        else {
          animation.current = null;
          busy.current = false;
          paint(0);
        }
      };
      animation.current = requestAnimationFrame(step);
      return;
    }
    if (commit) {
      // Háptica real donde existe: Android/Chrome vibra un tick al
      // decidirse el viaje. Safari en iPhone nunca implementó
      // navigator.vibrate y no se finge con sustitutos.
      navigator.vibrate?.(8);
    }
    const base = current.initialOffset;
    const offset =
      g.distance >= 0
        ? base + sign * Math.min(g.distance, g.width)
        : base - sign * ((-g.distance * 28) / (-g.distance + 28));
    animateTo(current, offset, commit, velocity);
  };

  // El clic tras arrastrar se cancela en captura, antes de que
  // llegue a la tarjeta o a la pista. La bandera se limpia sola si
  // el navegador no emite clic (pasa con captura de puntero), para
  // no comerse el toque siguiente.
  const onClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };
  useEffect(() => {
    const clear = () => {
      window.setTimeout(() => (suppressClick.current = false), 350);
    };
    window.addEventListener("pointerup", clear);
    window.addEventListener("pointercancel", clear);
    return () => {
      window.removeEventListener("pointerup", clear);
      window.removeEventListener("pointercancel", clear);
    };
  }, []);

  useEffect(
    () => () => {
      if (animation.current != null) cancelAnimationFrame(animation.current);
    },
    [],
  );

  return {
    transition,
    settled,
    sheetRef,
    headerRef,
    navigateAnimated,
    sheetHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) =>
        endGesture(event, false),
      onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) =>
        endGesture(event, true),
      onClickCapture,
      onDragStart: (event: React.DragEvent) => {
        if (gesture.current) event.preventDefault();
      },
    },
  };
}
