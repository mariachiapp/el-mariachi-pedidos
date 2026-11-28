// Google Places API (New) por fetch directo. La clave vive en
// GOOGLE_PLACES_API_KEY y viaja solo en la cabecera X-Goog-Api-Key
// (nunca en la URL). Devuelve la misma forma que devolvía el helper
// del conector, para que los handlers no cambien: autocompletado en
// francés, región Canadá, con sesgo hacia Montréal.

const PLACES_BASE = "https://places.googleapis.com/v1";
const MONTREAL_LAT = 45.55;
const MONTREAL_LNG = -73.66;
const BIAS_RADIUS_METERS = 30000;

function placesApiKey(): string {
  const key = (process.env.GOOGLE_PLACES_API_KEY ?? "").trim();
  if (!key) throw new Error("Google Places no respondió.");
  return key;
}

async function placesRequest(
  path: string,
  init: RequestInit,
  fieldMask: string,
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(PLACES_BASE + path, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": placesApiKey(),
        "X-Goog-FieldMask": fieldMask,
      },
    });
    if (!response.ok) throw new Error("Google Places no respondió.");
    return (await response.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

export type PlaceSuggestion = {
  place_id: string;
  text: string;
  main_text: string;
  secondary_text: string;
  types: string[];
};

export async function placesAutocomplete(
  input: string,
): Promise<{ suggestions: PlaceSuggestion[] }> {
  const data = await placesRequest(
    "/places:autocomplete",
    {
      method: "POST",
      body: JSON.stringify({
        input,
        languageCode: "fr",
        regionCode: "CA",
        locationBias: {
          circle: {
            center: { latitude: MONTREAL_LAT, longitude: MONTREAL_LNG },
            radius: BIAS_RADIUS_METERS,
          },
        },
      }),
    },
    "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.types",
  );
  const suggestions: PlaceSuggestion[] = [];
  const raw = Array.isArray(data.suggestions) ? data.suggestions : [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const pred = ((item as Record<string, unknown>).placePrediction ??
      {}) as Record<string, unknown>;
    const text = (pred.text ?? {}) as Record<string, unknown>;
    const structured = (pred.structuredFormat ?? {}) as Record<
      string,
      unknown
    >;
    const mainText = (structured.mainText ?? {}) as Record<string, unknown>;
    const secondaryText = (structured.secondaryText ?? {}) as Record<
      string,
      unknown
    >;
    suggestions.push({
      place_id: typeof pred.placeId === "string" ? pred.placeId : "",
      text: typeof text.text === "string" ? text.text : "",
      main_text: typeof mainText.text === "string" ? mainText.text : "",
      secondary_text:
        typeof secondaryText.text === "string" ? secondaryText.text : "",
      types: Array.isArray(pred.types) ? (pred.types as string[]) : [],
    });
  }
  return { suggestions };
}

export type PlaceDetails = {
  place_id: string;
  formatted_address: string;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  address_components: Array<{ long_name: string; types: string[] }>;
};

export async function placesDetails(placeId: string): Promise<PlaceDetails> {
  const data = await placesRequest(
    "/places/" + encodeURIComponent(placeId),
    { method: "GET" },
    "formattedAddress,addressComponents,location",
  );
  let postalCode = "";
  const components: Array<{ long_name: string; types: string[] }> = [];
  const rawComponents = Array.isArray(data.addressComponents)
    ? data.addressComponents
    : [];
  for (const comp of rawComponents) {
    if (typeof comp !== "object" || comp === null) continue;
    const record = comp as Record<string, unknown>;
    const types = Array.isArray(record.types)
      ? (record.types as string[])
      : [];
    components.push({
      long_name: typeof record.longText === "string" ? record.longText : "",
      types,
    });
    if (types.includes("postal_code") && typeof record.longText === "string") {
      postalCode = record.longText;
    }
  }
  const location = (data.location ?? {}) as Record<string, unknown>;
  return {
    place_id: placeId,
    formatted_address:
      typeof data.formattedAddress === "string" ? data.formattedAddress : "",
    postal_code: postalCode,
    latitude:
      typeof location.latitude === "number" ? location.latitude : null,
    longitude:
      typeof location.longitude === "number" ? location.longitude : null,
    address_components: components,
  };
}
