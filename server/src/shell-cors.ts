// CORS solo para la app de tienda (Capacitor): los únicos orígenes
// que reciben cabeceras y las dos únicas rutas que las llevan viven
// en este módulo, compartido por el servidor real (server.ts) y por
// el arnés de verificación en modo compilado del sandbox, para que
// lo probado sea exactamente lo que corre en producción.

// ---------- CORS solo para la app de tienda (Capacitor) ----------
//
// La web y la API comparten origen: nunca hizo falta CORS y para
// cualquier origen web ajeno sigue sin haberlo. La app de tienda
// lleva la interfaz compilada dentro del paquete y la sirve desde
// el origen propio de la cáscara, así que SOLO estos orígenes
// reciben cabeceras CORS:
// - capacitor://localhost — la cáscara de iOS.
// - https://localhost (con o sin puerto explícito) — la cáscara de
//   Android sirve el paquete desde https://localhost; el puerto
//   solo aparece en el arnés local de verificación.
// Y solo en dos rutas: POST /actions (la API: pública o con el
// token dentro de los args, como siempre) y GET /files/ (las fotos
// públicas; sus prefijos privados se siguen bloqueando dentro de
// handleFiles, CORS o no). Ningún otro origen ni ruta gana acceso.
export function shellCorsOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  if (origin === "capacitor://localhost") return origin;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === "https:" && parsed.hostname === "localhost") {
      return origin;
    }
  } catch {
    // Origen ilegible: no es de la cáscara.
  }
  return null;
}

export function withShellCors(request: Request, response: Response): Response {
  const origin = shellCorsOrigin(request);
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.append("vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function shellPreflight(request: Request, pathname: string): Response {
  const origin = shellCorsOrigin(request);
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-methods":
        pathname === "/actions" ? "POST, OPTIONS" : "GET, OPTIONS",
      "access-control-allow-headers": "content-type, x-request-id",
      "access-control-max-age": "86400",
      vary: "Origin",
    },
  });
}

