import { spaceQueryClient } from "./sdk-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing root element");
}

// `spaceQueryClient` es el cliente compartido de React Query de la
// app (ver ./sdk-client): reintentos, caché y avisos de fallo de
// guardado en un solo lugar.
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);

// Service worker de los avisos push del personal (client/public/
// sw.js): solo atiende las notificaciones que llegan con la
// pantalla bloqueada; no guarda caché ni toca las peticiones, así
// que la apertura de la app no cambia. Se registra sin esperar a
// la primera pintura y cualquier fallo es silencioso: sin service
// worker, la app funciona igual que siempre.
if ("serviceWorker" in navigator) {
  try {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  } catch {
    // Navegador sin service workers útiles: la app sigue igual.
  }
}
