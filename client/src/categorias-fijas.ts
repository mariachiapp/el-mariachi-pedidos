// Barra de categorías fija al bajar, en las dos superficies.
//
// Lo que pasaba (medido a 390 px antes de tocar nada): en la comida
// la fila ya era sticky bajo el buscador (buscador en 0, categorías
// en 64 incluso al final de la página), pero el Market nunca lo
// fue — su fila de círculos era un bloque normal y a 900 px de
// scroll ya iba en −443, comida por el buscador fijo, tal como lo
// vio Brian. La comida traía además un defecto chico: el destino
// al tocar una categoría dejaba 172 px de margen fijo cuando las
// barras juntas miden 179 en francés (la etiqueta larga parte en
// dos líneas), así que el título de la sección quedaba 7 px
// escondido debajo de la barra.
//
// El mecanismo es el mismo que ya pegaba los buscadores: CSS sticky
// a la página, que la ventana de la hoja continua recorta con
// overflow-x: clip y por eso no crea contenedor de scroll. No hay
// JavaScript por fotograma de scroll: lo único que necesita saber
// que la barra ya se pegó es su sombra de separación, y eso lo
// avisa un IntersectionObserver sobre un centinela sin alto, que
// escribe un atributo directo en el DOM en vez de pasar por React
// (un estado aquí repintaría la App entera justo a mitad de un
// scroll). La barra pegada mide exactamente lo mismo que en
// reposo a propósito: compactarla al pegarse le quitaría alto al
// flujo en ese instante y el contenido daría un brinco hacia
// arriba, que es justo el tipo de traba que Brian ya rechazó en el
// gesto. La vitrina que él aprobó no cambia ni un píxel en reposo.

import { useCallback, useRef } from "react";

// Marca la barra con data-pegada mientras está pegada arriba, para
// que theme.css le ponga la separación sutil (hairline y sombra muy
// leve) solo en ese estado. `sentinelTopPx` es dónde queda el
// centinela en pantalla justo cuando la barra se pega: el `top` del
// sticky menos el margen superior de la barra, porque el centinela
// vive en el flujo, pegado antes de ella.
//
// El rootMargin se abre 2000 px a los lados porque la otra
// superficie espera estacionada fuera de la ventana en horizontal
// (market-gesto.tsx): sin eso, su centinela nunca intersectaría y
// la barra llegaría del gesto con la sombra del viaje anterior.
export function useStickyCategoryBar(sentinelTopPx: number) {
  const bar = useRef<HTMLElement | null>(null);
  const observer = useRef<IntersectionObserver | null>(null);
  const barRef = useCallback((element: HTMLElement | null) => {
    bar.current = element;
  }, []);
  const sentinelRef = useCallback(
    (element: HTMLElement | null) => {
      observer.current?.disconnect();
      observer.current = null;
      if (!element || typeof IntersectionObserver === "undefined") return;
      const io = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (!entry || !bar.current) return;
          if (entry.boundingClientRect.top < sentinelTopPx)
            bar.current.dataset.pegada = "";
          else delete bar.current.dataset.pegada;
        },
        {
          rootMargin: `-${sentinelTopPx}px 2000px 0px 2000px`,
          // 0 y 1, no solo 0: un salto puede dejar el centinela de
          // 1 px a medias en el umbral (medido: 63,6 con el umbral
          // en 64), y de ahí a verse entero arriba del todo no se
          // cruza el 0, así que el observer no volvía a avisar y la
          // sombra se quedaba puesta en reposo.
          threshold: [0, 1],
        },
      );
      io.observe(element);
      observer.current = io;
    },
    [sentinelTopPx],
  );
  return { barRef, sentinelRef, bar };
}

// Lo que miden juntas las barras fijas de una superficie, medido en
// vivo y no supuesto: la fila de la comida crece cuando una
// etiqueta larga parte en dos líneas («Petits plats mexicains»), y
// un número fijo fue justo lo que dejó el título tapado.
export function stickyBarsHeight(
  search: HTMLElement | null,
  categories: HTMLElement | null,
): number {
  return (search?.offsetHeight ?? 0) + (categories?.offsetHeight ?? 0);
}

// Lleva un destino a quedar justo debajo de las barras fijas, con
// un respiro, para que el título de la sección y su primer
// producto no queden escondidos. Con `onlyIfNeeded` no mueve la
// página cuando el destino ya se ve cómodo — tocar una categoría
// estando arriba del todo no tiene por qué bajarle la pantalla al
// cliente; estando abajo, en cambio, la sección nueva siempre
// empieza arriba de donde estaba mirando y hay que llevarlo.
export function scrollBelowStickyBars(
  target: HTMLElement | null,
  barsHeight: number,
  options?: { onlyIfNeeded?: boolean; gap?: number },
): boolean {
  if (!target) return false;
  const gap = options?.gap ?? 8;
  const rect = target.getBoundingClientRect();
  if (
    options?.onlyIfNeeded &&
    rect.top >= barsHeight + 4 &&
    rect.top <= window.innerHeight - 140
  )
    return false;
  const reduced = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  window.scrollTo({
    top: Math.max(0, rect.top + window.scrollY - barsHeight - gap),
    behavior: reduced ? "auto" : "smooth",
  });
  return true;
}

// Centra la categoría elegida dentro de su fila horizontal, por si
// quedó cortada a un lado. Es el gesto propio de la fila: el
// arbitraje del gesto entre superficies ya se lo cede porque la
// fila de verdad se desplaza a lo ancho.
export function centerCategoryInRow(button: HTMLElement) {
  const row = button.parentElement;
  if (!row) return;
  const rowRect = row.getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
  row.scrollBy({
    left:
      buttonRect.left -
      rowRect.left -
      (rowRect.width - buttonRect.width) / 2,
    behavior: "smooth",
  });
}
