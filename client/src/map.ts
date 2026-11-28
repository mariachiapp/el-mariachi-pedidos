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
