// Deslizamiento premium Inicio ↔ Mariachi Market (diseño v4
// aprobado por Brian el 2026-12-17, contra el mockup
// mockup-slider-market.md).
//
// LA DIRECCIÓN MANDA, y Brian la corrigió dos veces: es el modelo
// swipe-entre-pestañas de TikTok/Instagram, el dedo jala el
// contenido. De Inicio al Market el botón parte a la DERECHA y se
// arrastra hacia la IZQUIERDA (relleno rojo creciendo desde la
// derecha detrás de él, chevrones apuntando a la izquierda, Inicio
// saliendo hacia la izquierda con el dedo y el Market entrando
// desde la derecha); para volver, espejo exacto. En ambos sentidos
// botón y relleno siguen al dedo 1:1, la pantalla nueva apenas se
// asoma durante el arrastre y el viaje completo lo hace un spring
// amortiguado al cruzar el 65 % (si se suelta antes, todo regresa
// con spring); el toque simple también navega con la misma
// transición.
//
// Cómo se reparte el trabajo:
// - MarketSliderBar es la píldora de 62 px y dueña del gesto: eje,
//   umbral, spring e invitación. Pinta botón/relleno/texto con refs
//   y transform/opacity, sin re-renderizar React por fotograma.
// - useMarketSlider vive en la App: monta la vista entrante como
//   capa SOLO durante el gesto o la transición, mueve las capas por
//   DOM (parallax corto, escala leve, sombra y esquina redondeada
//   que se apagan al asentarse) y al final cambia la vista de
//   verdad, así la pestaña inferior se actualiza sola y carrito,
//   dirección, idioma, sucursal y sesión no se tocan (es el mismo
//   estado; no hay recarga).
//
// El toque no dispara lecturas de red: la vista entrante ni
// siquiera se monta al apoyar el dedo, se monta cuando el gesto ya
// se bloqueó en horizontal (o al navegar por toque), y entra con
// los datos que la precarga de la mejora de velocidad ya dejó en la
// caché de React Query.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

export type SliderView = "menu" | "market";
export type SliderDirection = "to-market" | "to-menu";

// Umbral del mockup v4: al cruzarlo la transición se completa sola.
const COMMIT_THRESHOLD = 0.65;
// Durante el arrastre la pantalla nueva apenas se asoma: al 65 %
// del recorrido del botón solo ha entrado ~21 % del ancho. Las
// versiones anteriores la hacían viajar de más y el ojo leía el
// gesto al revés, que fue justo lo que Brian corrigió.
const DRAG_SCREEN_RATIO = 0.32;
// Recorrido de la invitación sutil al entrar (mockup: ~13 px).
const INVITE_PX = 13;

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

// ----------------------------------------------------------------
// La píldora
// ----------------------------------------------------------------

export interface SliderBarCallbacks {
  // Monta la vista entrante como capa (idempotente). Se llama al
  // bloquearse el eje horizontal o al navegar por toque, nunca al
  // simple apoyo del dedo.
  onMountIncoming: () => void;
  // Un fotograma del gesto o del spring: p = recorrido del botón
  // (0..1), s = recorrido de las pantallas (0..1).
  onFrame: (p: number, s: number) => void;
  // Fin de verdad: true = llegó (cambia la vista), false = regresó.
  onFinish: (commit: boolean) => void;
}

export function MarketSliderBar({
  direction,
  label,
  interactive = true,
  callbacks,
}: {
  direction: SliderDirection;
  label: string;
  // La barra de la capa entrante es solo pintura durante la
  // transición: ni gesto ni invitación (la suya suena al llegar,
  // cuando la vista ya vive en el flujo normal).
  interactive?: boolean;
  callbacks: SliderBarCallbacks;
}) {
  const toMarket = direction === "to-market";
  // Sentido del dedo: Inicio→Market jala a la izquierda (-1),
  // Market→restaurante jala a la derecha (+1).
  const sign = toMarket ? -1 : 1;

  const pillRef = useRef<HTMLButtonElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const chevronsRef = useRef<HTMLDivElement | null>(null);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const gesture = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    axis: "none" | "horizontal" | "vertical";
    p: number;
    travel: number;
    crossed: boolean;
  } | null>(null);
  const animation = useRef<number | null>(null);
  const busy = useRef(false);
  // El click que el navegador emite tras un gesto de puntero no
  // debe navegar por su cuenta (el gesto ya decidió); el click de
  // teclado, que no trae puntero, sí.
  const suppressClick = useRef(false);

  const travelPx = useCallback(() => {
    const width = pillRef.current?.clientWidth ?? 358;
    // 52 px de botón + 5 px de aire por lado.
    return Math.max(1, width - 62);
  }, []);

  // Pinta la píldora para un recorrido p. Solo transform/opacity:
  // el relleno crece con scaleX desde el lado de partida del botón
  // (la derecha yendo al Market), el texto se desvanece cuando el
  // relleno se le acerca y los chevrones se apagan antes, como en
  // los fotogramas del mockup v4.
  const paint = useCallback(
    (p: number, chevronWave?: number) => {
      const pill = pillRef.current;
      if (!pill) return;
      const travel = travelPx();
      const dx = p * travel;
      const width = pill.clientWidth || 358;
      if (knobRef.current)
        knobRef.current.style.transform = `translate3d(${sign * dx}px, 0, 0)`;
      if (fillRef.current)
        fillRef.current.style.transform = `scaleX(${
          p <= 0 ? 0 : (57 + dx) / width
        })`;
      if (textRef.current)
        textRef.current.style.opacity = String(
          clamp01(1 - Math.max(0, p - 0.08) / 0.3),
        );
      const chevrons = chevronsRef.current;
      if (chevrons) {
        const base = clamp01(1 - p / 0.22);
        chevrons.style.opacity = String(base);
        // La ola de la invitación: cada chevrón se enciende por
        // turnos en el sentido del gesto y luego todo vuelve a su
        // cascada de reposo.
        const paths = chevrons.querySelectorAll<SVGElement>("[data-chevron]");
        paths.forEach((path, index) => {
          const rest = [1, 0.55, 0.3][index] ?? 0.3;
          if (chevronWave == null) {
            path.style.opacity = String(rest);
          } else {
            const phase = chevronWave * 1.6 - (2 - index) * 0.35;
            const glow =
              phase > 0 && phase < 1 ? Math.sin(phase * Math.PI) : 0;
            path.style.opacity = String(Math.min(1, rest + glow * 0.7));
          }
        });
      }
      pill.dataset.sliderProgress = p.toFixed(3);
    },
    [sign, travelPx],
  );

  const stopAnimation = useCallback(() => {
    if (animation.current != null) cancelAnimationFrame(animation.current);
    animation.current = null;
  }, []);

  // Spring amortiguado de verdad (integrado por fotograma, no una
  // curva CSS): el botón llega un poco antes que la pantalla y el
  // rebote es apenas perceptible, como la coreografía del mockup.
  const springTo = useCallback(
    (fromP: number, fromS: number, commit: boolean) => {
      stopAnimation();
      busy.current = true;
      const target = commit ? 1 : 0;
      let p = fromP;
      let s = fromS;
      let vp = 0;
      let vs = 0;
      let last = performance.now();
      const step = (now: number) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000));
        last = now;
        // Subpasos fijos: el spring se siente igual a 60 o 120 Hz.
        const steps = Math.max(1, Math.round(dt / 0.004));
        const h = dt / steps;
        for (let i = 0; i < steps; i++) {
          vp += (300 * (target - p) - 30 * vp) * h;
          p += vp * h;
          vs += (175 * (target - s) - 24.5 * vs) * h;
          s += vs * h;
        }
        const done =
          Math.abs(target - s) < 0.0012 &&
          Math.abs(vs) < 0.02 &&
          Math.abs(target - p) < 0.002;
        if (done) {
          p = target;
          s = target;
        }
        paint(p);
        callbacksRef.current.onFrame(p, s);
        if (done) {
          animation.current = null;
          busy.current = false;
          callbacksRef.current.onFinish(commit);
          if (!commit) paint(0);
          return;
        }
        animation.current = requestAnimationFrame(step);
      };
      animation.current = requestAnimationFrame(step);
    },
    [paint, stopAnimation],
  );

  const commit = useCallback(
    (fromP: number, fromS: number) => {
      if (reducedMotion()) {
        // Movimiento reducido: sin parallax ni spring, cambio
        // directo. Ni capa hace falta.
        callbacksRef.current.onFinish(true);
        return;
      }
      callbacksRef.current.onMountIncoming();
      springTo(fromP, fromS, true);
    },
    [springTo],
  );

  // Invitación sutil al entrar, una vez por montaje: un respiro
  // después de aparecer, el botón se asoma ~13 px en el sentido
  // correcto con la ola de los chevrones y regresa suave. Si el
  // dedo llega antes, se cancela sin pelear con el gesto.
  useEffect(() => {
    paint(0);
    if (!interactive || reducedMotion()) return;
    let raf: number | null = null;
    const timer = window.setTimeout(() => {
      if (busy.current || gesture.current) return;
      const start = performance.now();
      const duration = 950;
      const step = (now: number) => {
        if (busy.current || gesture.current) {
          paint(0);
          return;
        }
        const t = Math.min(1, (now - start) / duration);
        // Sale con freno suave, se queda un instante y regresa.
        const eased =
          t < 0.42
            ? 1 - Math.pow(1 - t / 0.42, 3)
            : t < 0.58
              ? 1
              : Math.pow(1 - (t - 0.58) / 0.42, 2) *
                  (1 + 0.12 * Math.sin(((t - 0.58) / 0.42) * Math.PI));
        paint((INVITE_PX * Math.max(0, eased)) / travelPx(), t);
        if (t < 1) raf = requestAnimationFrame(step);
        else paint(0);
      };
      raf = requestAnimationFrame(step);
    }, 550);
    return () => {
      window.clearTimeout(timer);
      if (raf != null) cancelAnimationFrame(raf);
    };
    // Solo al montar: la invitación es de llegada, no de cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => stopAnimation, [stopAnimation]);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!interactive || busy.current || gesture.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    stopAnimation();
    paint(0);
    suppressClick.current = true;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      axis: "none",
      p: 0,
      travel: travelPx(),
      crossed: false,
    };
    // La captura mantiene el arrastre aunque el dedo se salga de la
    // píldora. touch-action: pan-y (en la clase) deja que el
    // navegador se quede el gesto vertical para el scroll.
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId || busy.current) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (g.axis === "none") {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      // Bloqueo de eje: si el gesto nace vertical es scroll, y este
      // control no se mete. Con touch-action: pan-y el navegador
      // suele reclamarlo él mismo (pointercancel); esto cubre el
      // ratón y cualquier navegador que no lo haga.
      if (Math.abs(dy) > Math.abs(dx)) {
        g.axis = "vertical";
        return;
      }
      g.axis = "horizontal";
      if (!reducedMotion()) callbacksRef.current.onMountIncoming();
    }
    if (g.axis !== "horizontal") return;
    // 1:1 con el dedo, solo en el sentido de la navegación: jalar
    // al lado contrario no mueve nada.
    g.p = clamp01((sign * dx) / g.travel);
    paint(g.p);
    if (!reducedMotion())
      callbacksRef.current.onFrame(g.p, g.p * DRAG_SCREEN_RATIO);
    if (g.p >= COMMIT_THRESHOLD && !g.crossed) {
      g.crossed = true;
      // Háptica real donde existe: Android/Chrome vibra un tick al
      // cruzar el umbral. Safari en iPhone nunca implementó
      // navigator.vibrate y no se finge con sustitutos; ahí la
      // sensación la cargan el spring y la sombra.
      navigator.vibrate?.(12);
      const p = g.p;
      gesture.current = null;
      commit(p, p * DRAG_SCREEN_RATIO);
    }
  };

  const endGesture = (event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (busy.current) return;
    if (!cancelled && g.axis === "none") {
      // Toque simple: navega con la misma transición completa.
      commit(0, 0);
      return;
    }
    if (g.axis === "horizontal" && g.p > 0) {
      if (reducedMotion()) {
        paint(0);
        callbacksRef.current.onFinish(false);
      } else {
        // Se soltó antes del umbral: botón, relleno y capas
        // regresan juntos con spring.
        springTo(g.p, g.p * DRAG_SCREEN_RATIO, false);
      }
      return;
    }
    paint(0);
  };

  const onClick = () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (interactive && !busy.current) commit(0, 0);
  };

  return (
    <button
      type="button"
      ref={pillRef}
      data-market-slider={direction}
      data-slider-progress="0.000"
      tabIndex={interactive ? 0 : -1}
      aria-label={label}
      aria-hidden={interactive ? undefined : true}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endGesture(event, false)}
      onPointerCancel={(event) => endGesture(event, true)}
      onClick={onClick}
      className="market-slider-pill relative mt-3.5 h-[62px] w-full cursor-pointer select-none overflow-hidden rounded-full"
      style={{ touchAction: "pan-y", WebkitTapHighlightColor: "transparent" }}
    >
      {/* Relleno rojo progresivo: crece desde el lado donde partió
          el botón, detrás de él. */}
      <div
        ref={fillRef}
        data-slider-fill=""
        aria-hidden="true"
        className="market-slider-fill absolute inset-0 rounded-full"
        style={{
          transform: "scaleX(0)",
          transformOrigin: toMarket ? "100% 50%" : "0% 50%",
        }}
      />
      {/* Chevrones en el extremo de destino, apuntando adonde va el
          dedo, con cascada de opacidad (el más lejano manda). */}
      <div
        ref={chevronsRef}
        data-slider-chevrons=""
        aria-hidden="true"
        className={
          "pointer-events-none absolute top-1/2 flex -translate-y-1/2 items-center " +
          (toMarket ? "left-5" : "right-5")
        }
      >
        {[0, 1, 2].map((index) => (
          <svg
            key={index}
            data-chevron=""
            viewBox="0 0 24 24"
            className="-mx-[5px] h-[22px] w-[22px] text-[#a31621]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              opacity: [1, 0.55, 0.3][index],
              // El orden visual espeja la dirección: yendo al
              // Market el chevrón fuerte es el de más a la izquierda.
              order: toMarket ? index : 2 - index,
            }}
          >
            <path d={toMarket ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
          </svg>
        ))}
      </div>
      <span
        ref={textRef}
        data-slider-label=""
        className="pointer-events-none absolute inset-0 flex items-center justify-center px-16 text-center text-[16.5px] font-semibold tracking-[-0.01em] text-[#2b2422]"
      >
        {label}
      </span>
      {/* El botón: círculo rojo corporativo de 52 px con anillo
          blanco fino y sombra roja suave. El icono es el SVG exacto
          de la pestaña destino (tienda de Market / casa de Accueil). */}
      <div
        ref={knobRef}
        data-slider-knob=""
        aria-hidden="true"
        className={
          "market-slider-knob pointer-events-none absolute top-[5px] flex h-[52px] w-[52px] items-center justify-center rounded-full text-white " +
          (toMarket ? "right-[5px]" : "left-[5px]")
        }
      >
        {toMarket ? (
          <svg viewBox="0 0 24 24" className="h-[26px] w-[26px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7l1.2-3.5h13.6L20 7a2.8 2.8 0 0 1-5.3 1.2A2.9 2.9 0 0 1 12 9.5a2.9 2.9 0 0 1-2.7-1.3A2.8 2.8 0 0 1 4 7z" />
            <path d="M5.5 10.5V20h13v-9.5" />
            <path d="M8.5 15.5h7" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-[26px] w-[26px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5.5 9.5V21h13V9.5" />
            <path d="M9.5 21v-6h5v6" />
          </svg>
        )}
      </div>
    </button>
  );
}

// ----------------------------------------------------------------
// El controlador de capas (vive en la App)
// ----------------------------------------------------------------

export interface SliderTransition {
  from: SliderView;
  to: SliderView;
  // El encabezado compartido, clonado en el momento del gesto: la
  // capa entrante lo trae puesto para que la pantalla completa viaje
  // como en el mockup, sin duplicar el encabezado real ni sus
  // controles (el clon va sin ids, aria-hidden y sin puntero).
  headerHtml: string;
  // Dónde estaba el cliente en la vista destino: la capa entra ya
  // en esa posición y al asentarse el scroll de la página la toma.
  targetScroll: number;
}

export function useMarketSlider({
  view,
  onNavigate,
}: {
  view: string;
  onNavigate: (view: SliderView) => void;
}) {
  const [transition, setTransition] = useState<SliderTransition | null>(null);
  const [settled, setSettled] = useState(false);
  const transitionRef = useRef<SliderTransition | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const scrolls = useRef<Record<SliderView, number>>({ menu: 0, market: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const navigateRef = useRef(onNavigate);
  navigateRef.current = onNavigate;

  // Posición de cada vista, al día mientras el cliente se mueve por
  // ella (venga del slider o de la pestaña inferior).
  useEffect(() => {
    const onScroll = () => {
      const current = viewRef.current;
      if (!transitionRef.current && (current === "menu" || current === "market"))
        scrolls.current[current] = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const clearLayerStyles = useCallback(() => {
    const header = headerRef.current;
    if (header) {
      header.style.transform = "";
      header.style.transformOrigin = "";
      header.style.willChange = "";
    }
    document
      .querySelectorAll<HTMLElement>("[data-slider-view]")
      .forEach((el) => {
        if (el.dataset.sliderIncoming == null) {
          el.style.transform = "";
          el.style.transformOrigin = "";
          el.style.willChange = "";
        }
      });
  }, []);

  const callbacksFor = useCallback(
    (direction: SliderDirection): SliderBarCallbacks => {
      const from: SliderView = direction === "to-market" ? "menu" : "market";
      const to: SliderView = direction === "to-market" ? "market" : "menu";
      return {
        onMountIncoming: () => {
          if (transitionRef.current) return;
          scrolls.current[from] = window.scrollY;
          // Clon del encabezado sin ids (el select de sucursal y su
          // etiqueta no se duplican en el documento).
          let headerHtml = "";
          const header = headerRef.current;
          if (header) {
            const clone = header.cloneNode(true) as HTMLElement;
            clone.removeAttribute("style");
            clone
              .querySelectorAll("[id]")
              .forEach((el) => el.removeAttribute("id"));
            clone
              .querySelectorAll("[for]")
              .forEach((el) => el.removeAttribute("for"));
            headerHtml = clone.outerHTML;
            // Origen común de la escala: encabezado y vista saliente
            // reciben el MISMO transform con el origen en el mismo
            // punto de la pantalla, así viajan como una sola pieza
            // sin abrirse una costura entre ellos.
            const originY = window.scrollY + window.innerHeight / 2;
            const setOrigin = (el: HTMLElement) => {
              const rect = el.getBoundingClientRect();
              el.style.transformOrigin = `50% ${originY - (rect.top + window.scrollY)}px`;
              el.style.willChange = "transform";
            };
            setOrigin(header);
            const outgoing = document.querySelector<HTMLElement>(
              `[data-slider-view="${from}"]`,
            );
            if (outgoing) setOrigin(outgoing);
          }
          const next: SliderTransition = {
            from,
            to,
            headerHtml,
            targetScroll: scrolls.current[to],
          };
          transitionRef.current = next;
          setTransition(next);
        },
        onFrame: (_p, s) => {
          const current = transitionRef.current;
          if (!current) return;
          const width = window.innerWidth;
          // to-market: la entrante viene de la derecha (+1) y la
          // saliente se retira a la izquierda. El regreso, espejo.
          const incomingSign = current.to === "market" ? 1 : -1;
          const clamped = clamp01(s);
          const outgoingTransform = `translate3d(${
            -incomingSign * s * 0.24 * width
          }px, 0, 0) scale(${1 - 0.016 * clamped})`;
          if (headerRef.current)
            headerRef.current.style.transform = outgoingTransform;
          const outgoing = document.querySelector<HTMLElement>(
            `[data-slider-view="${current.from}"]:not([data-slider-incoming])`,
          );
          if (outgoing) outgoing.style.transform = outgoingTransform;
          const veil = document.querySelector<HTMLElement>("[data-slider-veil]");
          if (veil) veil.style.opacity = String(0.09 * clamped);
          const incoming = document.querySelector<HTMLElement>(
            "[data-slider-incoming]",
          );
          if (incoming) {
            incoming.style.transform = `translate3d(${
              incomingSign * (1 - s) * width
            }px, 0, 0)`;
            // Esquina redondeada y sombra del borde que entra, que se
            // apagan al asentarse (a s=1 la capa ES la pantalla).
            const radius = 28 * (1 - clamped);
            incoming.style.borderRadius =
              incomingSign > 0
                ? `${radius}px 0 0 ${radius}px`
                : `0 ${radius}px ${radius}px 0`;
            incoming.style.boxShadow = `${-incomingSign * 18}px 0 45px rgba(35, 12, 12, ${
              0.2 * (1 - clamped)
            })`;
            incoming.dataset.screenProgress = s.toFixed(3);
          }
        },
        onFinish: (commit) => {
          const current = transitionRef.current;
          transitionRef.current = null;
          clearLayerStyles();
          if (!commit) {
            setTransition(null);
            return;
          }
          const target = current?.targetScroll ?? scrolls.current[to];
          // La capa ya cubre la pantalla entera: se fija el scroll
          // de destino y se cambia la vista en el mismo render en
          // que la capa se retira, así no hay salto ni blanco. La
          // pestaña inferior lee `view`, o sea que se actualiza sola.
          setSettled(true);
          setTransition(null);
          navigateRef.current(to);
          window.scrollTo(0, target);
          requestAnimationFrame(() => window.scrollTo(0, target));
          window.setTimeout(() => setSettled(false), 500);
        },
      };
    },
    [clearLayerStyles],
  );

  return { transition, settled, headerRef, callbacksFor };
}
