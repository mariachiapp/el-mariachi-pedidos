// Mapa en vivo (seguimiento de entrega) con MapLibre GL y teselas
// abiertas de CARTO (Positron, gratis con atribución). Mismas firmas
// que el módulo de mapas de Muse (mountMap / mapsDirectionsUrl), para
// que App.tsx no cambie más que el import.
//
// Los datos de Google Maps NO son posibles aquí: la clave de Google
// Places solo sirve para Places (cabecera X-Goog-Api-Key). La ruta
// para el repartidor sí abre Google Maps (enlace externo, sin clave).

import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

export type MapPlace = {
  label: string;
  lat: number;
  lng: number;
  address?: string;
};

export type MountMapOptions = {
  places: MapPlace[];
  baseStyle?: string;
};

const CARTO_STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

const PIN_COLORS = ["#000000", "#d92b2b", "#0b6e4f", "#1d4ed8"];

function pinElement(index: number): HTMLDivElement {
  const el = document.createElement("div");
  el.style.width = "28px";
  el.style.height = "28px";
  el.style.borderRadius = "50%";
  el.style.background = PIN_COLORS[index % PIN_COLORS.length] ?? "#000000";
  el.style.color = "#ffffff";
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.fontSize = "13px";
  el.style.fontWeight = "700";
  el.style.border = "2px solid #ffffff";
  el.style.boxShadow = "0 2px 8px rgba(0, 0, 0, 0.35)";
  el.textContent = String(index + 1);
  return el;
}

export function mountMap(
  container: HTMLElement,
  options: unknown,
  onUnavailable: () => void,
): unknown {
  try {
    const opts = options as MountMapOptions | null | undefined;
    const places = Array.isArray(opts?.places) ? opts.places : [];
    if (places.length === 0) {
      onUnavailable();
      return null;
    }
    const style =
      opts?.baseStyle === "dark" ? CARTO_STYLES.dark : CARTO_STYLES.light;
    const bounds = new maplibregl.LngLatBounds();
    for (const place of places) bounds.extend([place.lng, place.lat]);
    const center = bounds.getCenter();
    const map = new maplibregl.Map({
      container,
      style,
      center,
      zoom: 13,
      // Gestos cooperativos: el mapa no se traga el scroll de la página
      // en el teléfono (hay que usar dos dedos para moverlo).
      cooperativeGestures: true,
    });
    map.on("load", () => {
      places.forEach((place, index) => {
        const marker = new maplibregl.Marker({
          element: pinElement(index),
        })
          .setLngLat([place.lng, place.lat])
          .addTo(map);
        const popupText = place.address
          ? `${place.label} — ${place.address}`
          : place.label;
        marker.setPopup(
          new maplibregl.Popup({ offset: 18 }).setText(popupText),
        );
      });
      map.fitBounds(bounds, { padding: 40, maxZoom: 15 });
    });
    return map;
  } catch {
    onUnavailable();
    return null;
  }
}

export function mapsDirectionsUrl(
  destination: { lat?: number; lng?: number; address?: string },
  options?: { travelmode?: string },
): string | null {
  const hasPin =
    typeof destination.lat === "number" &&
    typeof destination.lng === "number";
  const value = hasPin
    ? `${destination.lat},${destination.lng}`
    : (destination.address ?? "").trim();
  if (!value) return null;
  const params = new URLSearchParams({ api: "1", destination: value });
  if (options?.travelmode) params.set("travelmode", options.travelmode);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

// ---------- Mapa del seguimiento del cliente (ruta + carrito) ----------
//
// Mapa de la vista «Mi pedido»: restaurante y casa del cliente con la
// línea del recorrido, y — solo en entregas básicas ya recogidas —
// el carrito del repartidor propio moviéndose con su GPS. A
// diferencia de mountMap (que se remonta entero en cada cambio), este
// mapa se crea una vez y se actualiza por su manejador: la ruta y el
// carrito se mueven sin perder el zoom ni parpadear.

export type TrackingMapPoint = { lat: number; lng: number };

export type MountTrackingMapOptions = {
  restaurant: TrackingMapPoint & { label: string };
  home: TrackingMapPoint & { label: string; address?: string };
  route: [number, number][];
  courier?: (TrackingMapPoint & { label: string }) | null;
  baseStyle?: string;
};

export interface TrackingMapHandle {
  setCourier(point: TrackingMapPoint | null): void;
  setRoute(coords: [number, number][]): void;
  destroy(): void;
}

const BRAND_RED = "#a31621";
const COURIER_GREEN = "#06c167";

// Insignia circular con un glifo blanco sencillo (SVG en línea, sin
// imágenes externas): restaurante = campana de servicio, casa =
// casa, repartidor = carrito.
function glyphBadge(
  background: string,
  path: string,
  size: number,
): HTMLDivElement {
  const el = document.createElement("div");
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.borderRadius = "50%";
  el.style.background = background;
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.border = "2px solid #ffffff";
  el.style.boxShadow = "0 2px 8px rgba(0, 0, 0, 0.35)";
  const glyph = Math.round(size * 0.58);
  el.innerHTML =
    `<svg width="${glyph}" height="${glyph}" viewBox="0 0 24 24" fill="#ffffff" aria-hidden="true"><path d="${path}"/></svg>`;
  return el;
}

const RESTAURANT_GLYPH =
  "M12 3.5c.83 0 1.5.67 1.5 1.5h-3c0-.83.67-1.5 1.5-1.5zM12 6.5c4.7 0 8.5 3.8 8.5 8.5h-17C3.5 10.3 7.3 6.5 12 6.5zM2.5 17h19v2h-19v-2z";
const HOME_GLYPH = "M12 3l9 8h-3v9a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-9H3l9-8z";
const CAR_GLYPH =
  "M5.04 10.9l1.3-4.1A2 2 0 0 1 8.25 5.4h7.5a2 2 0 0 1 1.91 1.4l1.3 4.1c.94.33 1.54 1.13 1.54 2.14V17a1.5 1.5 0 0 1-1.5 1.5h-.4A1.5 1.5 0 0 1 17.1 17v-.9H6.9V17A1.5 1.5 0 0 1 5.4 18.5H5A1.5 1.5 0 0 1 3.5 17v-3.96c0-1.01.6-1.81 1.54-2.14zM8.25 7.4l-.93 2.9h9.36l-.93-2.9H8.25zM7.3 14.6a1.35 1.35 0 1 0 0-2.7 1.35 1.35 0 0 0 0 2.7zm9.4 0a1.35 1.35 0 1 0 0-2.7 1.35 1.35 0 0 0 0 2.7z";

function lineFeature(coords: [number, number][]) {
  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "LineString" as const, coordinates: coords },
  };
}

export function mountTrackingMap(
  container: HTMLElement,
  options: unknown,
  onUnavailable: () => void,
): TrackingMapHandle | null {
  try {
    const opts = options as MountTrackingMapOptions | null | undefined;
    if (!opts?.restaurant || !opts?.home) {
      onUnavailable();
      return null;
    }
    const style =
      opts.baseStyle === "dark" ? CARTO_STYLES.dark : CARTO_STYLES.light;
    const map = new maplibregl.Map({
      container,
      style,
      center: [opts.restaurant.lng, opts.restaurant.lat],
      zoom: 13,
      cooperativeGestures: true,
    });
    // Estado vigente: los setters pueden llegar antes de que el
    // estilo cargue; al cargar se aplica lo último que se pidió.
    let loaded = false;
    let destroyed = false;
    let routeCoords: [number, number][] = opts.route;
    let courierPoint: TrackingMapPoint | null = opts.courier ?? null;
    let courierMarker: maplibregl.Marker | null = null;

    const applyRoute = () => {
      const source = map.getSource(
        "tracking-route",
      ) as maplibregl.GeoJSONSource | undefined;
      if (source) source.setData(lineFeature(routeCoords));
    };
    const applyCourier = () => {
      if (!courierPoint) {
        courierMarker?.remove();
        courierMarker = null;
        return;
      }
      if (!courierMarker) {
        courierMarker = new maplibregl.Marker({
          element: glyphBadge(COURIER_GREEN, CAR_GLYPH, 36),
        })
          .setLngLat([courierPoint.lng, courierPoint.lat])
          .addTo(map);
        const label = opts.courier?.label;
        if (label) {
          courierMarker.setPopup(
            new maplibregl.Popup({ offset: 20 }).setText(label),
          );
        }
      } else {
        courierMarker.setLngLat([courierPoint.lng, courierPoint.lat]);
      }
    };

    map.on("load", () => {
      if (destroyed) return;
      loaded = true;
      map.addSource("tracking-route", {
        type: "geojson",
        data: lineFeature(routeCoords),
      });
      map.addLayer({
        id: "tracking-route-casing",
        type: "line",
        source: "tracking-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.75 },
      });
      map.addLayer({
        id: "tracking-route-line",
        type: "line",
        source: "tracking-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": BRAND_RED, "line-width": 4, "line-opacity": 0.9 },
      });
      const restaurantMarker = new maplibregl.Marker({
        element: glyphBadge(BRAND_RED, RESTAURANT_GLYPH, 34),
      })
        .setLngLat([opts.restaurant.lng, opts.restaurant.lat])
        .addTo(map);
      restaurantMarker.setPopup(
        new maplibregl.Popup({ offset: 19 }).setText(opts.restaurant.label),
      );
      const homeMarker = new maplibregl.Marker({
        element: glyphBadge("#111111", HOME_GLYPH, 34),
      })
        .setLngLat([opts.home.lng, opts.home.lat])
        .addTo(map);
      homeMarker.setPopup(
        new maplibregl.Popup({ offset: 19 }).setText(
          opts.home.address
            ? `${opts.home.label} — ${opts.home.address}`
            : opts.home.label,
        ),
      );
      applyCourier();
      const bounds = new maplibregl.LngLatBounds();
      bounds.extend([opts.restaurant.lng, opts.restaurant.lat]);
      bounds.extend([opts.home.lng, opts.home.lat]);
      if (courierPoint) bounds.extend([courierPoint.lng, courierPoint.lat]);
      map.fitBounds(bounds, { padding: 44, maxZoom: 15 });
    });

    return {
      setCourier(point) {
        courierPoint = point;
        if (loaded && !destroyed) applyCourier();
      },
      setRoute(coords) {
        routeCoords = coords;
        if (loaded && !destroyed) applyRoute();
      },
      destroy() {
        destroyed = true;
        try {
          map.remove();
        } catch {
          // El mapa ya no estaba: nada que limpiar.
        }
      },
    };
  } catch {
    onUnavailable();
    return null;
  }
}

// Geometría real del recorrido por calles, con el mismo OSRM
// público que la cotización usa en el servidor. Devuelve null si el
// servicio no responde: el mapa cae a la línea recta entre puntos.
const OSRM_ROUTE_URL = "https://router.project-osrm.org/route/v1/driving";

export async function fetchRouteGeometry(
  points: TrackingMapPoint[],
): Promise<[number, number][] | null> {
  if (points.length < 2) return null;
  const path = points.map((point) => `${point.lng},${point.lat}`).join(";");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let response: Response;
    try {
      response = await fetch(
        `${OSRM_ROUTE_URL}/${path}?overview=full&geometries=geojson`,
        { signal: controller.signal },
      );
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) return null;
    const data = (await response.json()) as {
      routes?: { geometry?: { coordinates?: [number, number][] } }[];
    };
    const coords = data.routes?.[0]?.geometry?.coordinates;
    return Array.isArray(coords) && coords.length >= 2 ? coords : null;
  } catch {
    return null;
  }
}
