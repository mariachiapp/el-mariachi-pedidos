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
//   la otra superficie junto a la activa y cambiar `view` al
//   asentarse.
//
// LA FLUIDEZ (Brian, 2026-12-17: «se traba al deslizar muy feo»).
// La primera versión montaba la superficie entrante cuando el gesto
// ya se había bloqueado en horizontal, con el dedo ya jalando, y la
// medición lo dejó sin discusión: a 390 px con la CPU frenada 6x, el
// peor fotograma del arranque costaba 79–208 ms yendo al Market y
// 89–133 ms de regreso (el panel aparecía a los ~80 ms del bloqueo),
// la primera ida sumaba otro fotograma de 105 ms a mitad de arrastre
// con las fotos de la vitrina decodificando al asomar, y el
// asentamiento — desmontar la saliente y repintar la App — otros
// 33–55 ms. El arrastre sostenido y el cierre, en cambio, ya iban a
// 17 ms por fotograma: el transform directo nunca fue el problema.
// La precarga de la PR #98 dejaba código y JSON, no píxeles, y el
// razonamiento de entonces («montar las dos no compraría nada») era
// justo el error.
//
// Ahora el gesto no paga ningún montaje. La otra superficie se
// calienta en tiempo ocioso tras la precarga y queda estacionada
// fuera del flujo, en su sitio exacto de la hoja: inerte, fuera de
// los lectores, con las animaciones pausadas, sus fotos visibles ya
// decodificadas y sin estirar el alto de la página (el alto lo manda
// solo la superficie activa, como antes). El gesto entero — arranque,
// arrastre y cierre — va por DOM imperativo y no pasa por React; la
// App se entera una sola vez, al asentarse, y ahí tampoco se desmonta
// nada: las dos superficies intercambian su sitio y la que sale se
// queda caliente para el regreso. Si el cliente jala antes de que el
// tiempo ocioso alcance, el montaje de entonces sigue existiendo como
// respaldo. Y el candado cubre también el calentamiento: sin Market
// no hay gesto, ni pista, ni superficie escondida.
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
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { flushSync } from "react-dom";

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

interface SurfaceTransition {
  from: SurfaceView;
  to: SurfaceView;
  width: number;
  targetScroll: number;
  fromScroll: number;
}

// Tiempo ocioso de verdad donde existe, y un temporizador tranquilo
// donde no: Safari en iPhone, que es justo el teléfono que manda
// aquí, no tiene requestIdleCallback. El respaldo espera lo bastante
// para no competir con la primera pintura y con la precarga de la
// PR #98 (900 ms), y aun así llega mucho antes de que nadie lea
// Inicio y decida jalar.
function scheduleIdle(callback: () => void, delayMs: number) {
  let idle: number | null = null;
  const timer = window.setTimeout(() => {
    const ric = (
      window as unknown as {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout: number },
        ) => number;
      }
    ).requestIdleCallback;
    if (ric) idle = ric(callback, { timeout: 2500 });
    else callback();
  }, delayMs);
  return () => {
    window.clearTimeout(timer);
    if (idle != null)
      (
        window as unknown as { cancelIdleCallback?: (id: number) => void }
      ).cancelIdleCallback?.(idle);
  };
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
  // `warmed` es el ÚNICO estado de React que toca la hoja además de
  // `view`: si la otra superficie ya está montada y estacionada. La
  // transición misma vive en una ref y se pinta en el DOM, así que
  // jalar no repinta la App ni una vez (antes, el setTransition del
  // bloqueo de eje repintaba la App entera, menú en línea incluido).
  const [warmed, setWarmed] = useState(false);
  const warmedRef = useRef(false);
  warmedRef.current = warmed;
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
  // El dedo, coalescido a un transform por fotograma: el iPhone de
  // Brian entrega toques a 120 Hz y escribir el transform en cada
  // pointermove paga recálculos de estilo que nadie llega a ver.
  const fingerFrame = useRef<number | null>(null);
  const fingerOffset = useRef(0);
  const paintedOffset = useRef(0);
  const busy = useRef(false);
  // El asentamiento en curso, entre que la hoja llega y que React
  // termina de cambiar la vista (ver finish).
  const pendingSettle = useRef<{
    from: SurfaceView;
    to: SurfaceView;
    targetScroll: number;
    fromScroll: number;
  } | null>(null);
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

  const panelOf = useCallback(
    (which: SurfaceView) =>
      sheetRef.current?.querySelector<HTMLElement>(
        `[data-surface="${which}"]`,
      ) ?? null,
    [],
  );
  // El contenido de cada panel va en un envoltorio propio: es el que
  // lleva el desplazamiento vertical entre profundidades (ver
  // syncParked), para que el panel conserve el mismo origen que el
  // activo y la costura no se mueva.
  const innerOf = useCallback(
    (which: SurfaceView) =>
      (panelOf(which)?.firstElementChild as HTMLElement | null) ?? null,
    [panelOf],
  );
  const setShift = useCallback((el: HTMLElement | null, px: number) => {
    if (!el) return;
    const next = px ? `${Math.round(px)}px` : "";
    if (el.style.marginTop !== next) el.style.marginTop = next;
  }, []);

  // La superficie estacionada, siempre en el sitio exacto donde
  // aparecería si el cliente jalara ahora mismo. Su contenido se
  // desplaza por la diferencia de scroll entre las dos — como margen
  // y no como transform, para que su buscador sticky se siga pegando
  // durante el gesto — y eso se hace cuando el scroll se aquieta, no
  // al arrancar el gesto: cambiar un margen de un subárbol largo
  // cuesta layout, y pagarlo con el dedo ya en marcha era parte del
  // tirón. En el caso común (las dos arriba) el margen es cero y aquí
  // no se toca nada.
  const syncParked = useCallback(() => {
    const current = viewRef.current;
    if (current !== "menu" && current !== "market") return;
    if (transitionRef.current) return;
    const other: SurfaceView = current === "menu" ? "market" : "menu";
    setShift(innerOf(current), 0);
    setShift(
      innerOf(other),
      scrolls.current[current] - scrolls.current[other],
    );
  }, [innerOf, setShift]);

  // Las fotos de la superficie estacionada que se verían al jalar, ya
  // cargadas y decodificadas antes de que hagan falta. Esto es la
  // otra mitad del tirón medido: la precarga de la PR #98 deja código
  // y JSON, pero una superficie que no existía no tiene píxeles, y
  // las fotos perezosas recortadas fuera de pantalla tampoco se
  // cargan solas en Safari — decodificaban justo al asomar por la
  // costura. Solo se pide lo que está cerca de la ventana en vertical
  // (el margen de arriba ya pone el contenido donde aparecería); el
  // resto del catálogo sigue perezoso, que en datos móviles también
  // importa.
  const decodeParkedImages = useCallback(() => {
    const sheet = sheetRef.current;
    const parked = sheet?.querySelector<HTMLElement>(".surface-panel-parked");
    if (!parked) return;
    parked.querySelectorAll("img").forEach((img) => {
      if (img.complete && img.naturalWidth > 0) return;
      const rect = img.getBoundingClientRect();
      if (rect.bottom < -500 || rect.top > window.innerHeight + 1300) return;
      img.loading = "eager";
      void img.decode().catch(() => {
        // Una foto que no llega se queda perezosa, como hoy.
      });
    });
  }, []);

  // Posición de cada superficie, al día mientras el cliente se
  // mueve por ella (venga del gesto o de la pestaña inferior). Al
  // aquietarse el scroll se recoloca la estacionada, para que el
  // gesto que venga no pague ni ese layout.
  useEffect(() => {
    let quiet: number | null = null;
    const onScroll = () => {
      const current = viewRef.current;
      if (!transitionRef.current && (current === "menu" || current === "market"))
        scrolls.current[current] = window.scrollY;
      if (quiet != null) window.clearTimeout(quiet);
      quiet = window.setTimeout(syncParked, 180);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (quiet != null) window.clearTimeout(quiet);
    };
  }, [syncParked]);

  // El calentamiento. Mismo candado que la pestaña y la pista: sin
  // Market no se calienta nada, y en vista previa del personal
  // funciona igual. Al salir de las dos superficies (Pedidos, el
  // Portal) la hoja se desmonta de todos modos, así que el estado se
  // limpia y al volver se calienta otra vez en ocioso, en vez de
  // pagar las dos superficies en el toque que regresa a Inicio.
  useEffect(() => {
    if (view !== "menu" && view !== "market") {
      setSettled(false);
      setWarmed(false);
      return;
    }
    if (!enabled) {
      setWarmed(false);
      return;
    }
    if (warmed) return;
    return scheduleIdle(() => setWarmed(true), 1200);
  }, [view, enabled, warmed]);

  // Recién estacionada, su contenido todavía puede estar llegando
  // (el trozo de la vitrina, sus dos lecturas, la rejilla que se
  // llena en un efecto). Tres pasadas tranquilas de decodificación
  // cubren eso sin vigilar el DOM para siempre.
  useEffect(() => {
    if (!warmed) return;
    syncParked();
    const cancels = [0, 700, 2200].map((delay) =>
      scheduleIdle(decodeParkedImages, delay),
    );
    return () => cancels.forEach((cancel) => cancel());
  }, [warmed, syncParked, decodeParkedImages]);

  const paint = useCallback((offset: number) => {
    paintedOffset.current = offset;
    const sheet = sheetRef.current;
    if (sheet)
      sheet.style.transform = offset ? `translate3d(${offset}px, 0, 0)` : "";
  }, []);
  // Un transform por fotograma, con la última posición del dedo. El
  // dataset que la versión anterior escribía en cada pointermove se
  // fue: no pintaba nada y la suite ahora lee el transform real.
  const queuePaint = useCallback(
    (offset: number) => {
      fingerOffset.current = offset;
      if (fingerFrame.current != null) return;
      fingerFrame.current = requestAnimationFrame(() => {
        fingerFrame.current = null;
        paint(fingerOffset.current);
      });
    },
    [paint],
  );
  const cancelQueuedPaint = useCallback(() => {
    if (fingerFrame.current != null) cancelAnimationFrame(fingerFrame.current);
    fingerFrame.current = null;
  }, []);

  // Arranca la transición (idempotente). En el camino normal esto no
  // monta ni repinta nada: la entrante ya estaba estacionada en su
  // sitio, así que solo se marca la hoja — su propia capa mientras
  // dura el gesto — y la entrante. La hoja siempre parte de cero,
  // porque la superficie activa es la que vive en el flujo y la otra
  // espera fuera, a un ancho exacto del lado que le toca.
  const beginTransition = useCallback(
    (from: SurfaceView, to: SurfaceView, width: number) => {
      if (transitionRef.current) return transitionRef.current;
      scrolls.current[from] = window.scrollY;
      if (!warmedRef.current) {
        // Respaldo: el cliente jaló antes de que el tiempo ocioso
        // alcanzara (o la vista acaba de volver de Pedidos). Se
        // monta ahora, como antes, y en síncrono para que el resto
        // del gesto la encuentre ya en el DOM.
        flushSync(() => setWarmed(true));
      }
      const next: SurfaceTransition = {
        from,
        to,
        width,
        targetScroll: scrolls.current[to],
        fromScroll: scrolls.current[from],
      };
      transitionRef.current = next;
      // Normalmente el margen ya quedó puesto cuando el scroll se
      // aquietó y esto no toca el DOM; solo corrige el caso de jalar
      // justo después de un scroll todavía vivo.
      setShift(innerOf(to), next.fromScroll - next.targetScroll);
      const sheet = sheetRef.current;
      if (sheet) sheet.dataset.sheetTransition = "";
      const incoming = panelOf(to);
      if (incoming) incoming.dataset.surfaceIncoming = "";
      return next;
    },
    [innerOf, panelOf, setShift],
  );

  const clearTransitionMarks = useCallback(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    delete sheet.dataset.sheetTransition;
    delete sheet.dataset.sheetArmed;
    sheet
      .querySelectorAll<HTMLElement>("[data-surface-incoming]")
      .forEach((panel) => delete panel.dataset.surfaceIncoming);
  }, []);

  const finish = useCallback(
    (commit: boolean, to: SurfaceView, targetScroll: number) => {
      const current = transitionRef.current;
      transitionRef.current = null;
      busy.current = false;
      cancelQueuedPaint();
      if (!commit) {
        if (headerRef.current) headerRef.current.style.transform = "";
        paint(0);
        clearTransitionMarks();
        return;
      }
      // La hoja ya dejó la superficie destino cubriendo la pantalla,
      // y eso es lo que permite que el cambio de vista no se sienta:
      // va como transición de React, con la hoja todavía en su sitio
      // final, así que repintar la App puede ceder fotogramas en vez
      // de comerse uno entero (medido: en síncrono eran 67–83 ms de
      // fotograma con la CPU frenada, peor que el asentamiento de
      // antes). Lo que el cliente ve mientras tanto es ya la
      // superficie destino, quieta. Cuando React confirma, el efecto
      // de layout de abajo intercambia márgenes, pone el transform a
      // cero y fija el scroll antes de la pintura, así que no hay
      // fotograma intermedio con la superficie equivocada ni salto.
      // La que sale no se desmonta — se estaciona caliente, ya
      // recolocada para el regreso — y la pestaña inferior lee
      // `view`, o sea que se actualiza sola; carrito, sucursal,
      // idioma, dirección y sesión son el mismo estado y no se tocan.
      const from: SurfaceView =
        current?.from ?? (to === "market" ? "menu" : "market");
      if (!current) {
        // Movimiento reducido: no hay viaje que tape el cambio, así
        // que se hace directo y en síncrono, como siempre.
        flushSync(() => {
          setSettled(true);
          navigateRef.current(to);
        });
        setShift(innerOf(to), 0);
        setShift(innerOf(from), targetScroll - scrolls.current[from]);
        paint(0);
        clearTransitionMarks();
        window.scrollTo(0, targetScroll);
        requestAnimationFrame(() => window.scrollTo(0, targetScroll));
        return;
      }
      busy.current = true;
      pendingSettle.current = {
        from,
        to,
        targetScroll,
        fromScroll: current.fromScroll,
      };
      startTransition(() => {
        setSettled(true);
        navigateRef.current(to);
      });
      // `settled` NO se apaga con un temporizador: al quitar el
      // atributo, el fundido de entrada del <main> se reactivaba
      // solo y la superficie daba un saltito de 8 px medio segundo
      // después de asentarse (lo cachó la suite midiendo el
      // buscador sticky). Se limpia al salir de las dos superficies.
    },
    [cancelQueuedPaint, clearTransitionMarks, innerOf, paint, setShift],
  );

  // La otra mitad del asentamiento: React ya intercambió los sitios
  // de las dos superficies y esto corre antes de que el navegador
  // pinte ese cambio.
  useLayoutEffect(() => {
    const pending = pendingSettle.current;
    if (!pending || view !== pending.to) return;
    pendingSettle.current = null;
    busy.current = false;
    if (headerRef.current) headerRef.current.style.transform = "";
    setShift(innerOf(pending.to), 0);
    setShift(innerOf(pending.from), pending.targetScroll - pending.fromScroll);
    paint(0);
    clearTransitionMarks();
    window.scrollTo(0, pending.targetScroll);
    requestAnimationFrame(() => window.scrollTo(0, pending.targetScroll));
  }, [view, clearTransitionMarks, innerOf, paint, setShift]);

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
      const width = current.width || window.innerWidth;
      const target = commit ? (current.to === "market" ? -width : width) : 0;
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
      const current = beginTransition(from, to, width);
      // Un fotograma para que la capa de la hoja exista antes de
      // moverla; la entrante ya estaba montada y decodificada, así
      // que no hay montaje ni espera de red que esconder.
      busy.current = true;
      requestAnimationFrame(() => animateTo(current, 0, true));
    },
    [animateTo, beginTransition, finish],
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
    // Con una ficha abierta (la del producto vive dentro de la
    // vitrina) el fondo atenuado no es superficie: jalar sobre él
    // dejaría la ficha flotando sobre la otra pantalla ahora que la
    // vitrina ya no se desmonta al salir.
    if (sheet.querySelector('[role="dialog"]')) return;
    fingerOffset.current = 0;
    // La capa de la hoja se arma al APOYAR el dedo, no al bloquearse
    // el eje: promover una hoja de dos superficies largas cuesta su
    // rasterizado, y con el dedo quieto ese costo no se ve, mientras
    // que a mitad del primer movimiento era el fotograma más largo
    // que quedaba en el arranque (41–51 ms frenados, contra 25–29
    // armándola aquí). Un toque o un scroll la desarman al soltar.
    sheet.dataset.sheetArmed = "";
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
      beginTransition(from, from === "menu" ? "market" : "menu", g.width);
    if (g.distance >= 0) {
      // 1:1 con el dedo, sin pasarse de la otra superficie.
      queuePaint(sign * Math.min(g.distance, g.width));
    } else {
      // Contra la pared no hay superficie: una goma corta y con
      // resistencia, para que se sienta el tope sin abrir un hueco.
      const pull = -g.distance;
      queuePaint(-sign * (pull * 28) / (pull + 28));
    }
  };

  const endGesture = (
    event: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (g.axis !== "horizontal") {
      if (sheetRef.current) delete sheetRef.current.dataset.sheetArmed;
      return;
    }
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
      else if (sheetRef.current)
        delete sheetRef.current.dataset.sheetArmed;
      return;
    }
    cancelQueuedPaint();
    const current = transitionRef.current;
    if (!current) {
      // Solo fue la goma contra la pared: regreso corto, sin que la
      // otra superficie se entere de nada.
      const offset = fingerOffset.current;
      if (!offset) {
        if (sheetRef.current) delete sheetRef.current.dataset.sheetArmed;
        return;
      }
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
          if (sheetRef.current) delete sheetRef.current.dataset.sheetArmed;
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
    const offset =
      g.distance >= 0
        ? sign * Math.min(g.distance, g.width)
        : -sign * ((-g.distance * 28) / (-g.distance + 28));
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
      if (fingerFrame.current != null)
        cancelAnimationFrame(fingerFrame.current);
    },
    [],
  );

  return {
    warmed,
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
