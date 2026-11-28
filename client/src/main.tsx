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
