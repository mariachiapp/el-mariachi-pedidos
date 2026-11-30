// Piezas de mapas SIN MapLibre: viven aparte de ./map para que el
// cliente las importe sin arrastrar la librería de mapas (~1 MB) a
// la carga inicial. El mapa en sí (./map) se pide perezosamente
// solo cuando una vista de seguimiento con mapa se abre de verdad.

export type TrackingMapPoint = { lat: number; lng: number };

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
