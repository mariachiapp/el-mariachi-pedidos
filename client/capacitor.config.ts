import type { CapacitorConfig } from "@capacitor/cli";

// Envoltorio de tienda (app nativa) de El Mariachi Pedidos —
// arquitectura pedida por Brian el 2026-12-15: la interfaz React va
// COMPILADA DENTRO del paquete (webDir = el dist del cliente) y la
// cáscara se conecta al servidor solo por su API (POST /actions y
// /files/<clave>) contra https://mariachidelivery.ca. NO hay
// server.url: la app no carga el sitio en vivo, trae su propia
// interfaz — la versión que la tienda aprobó — y habla con el
// servidor únicamente para productos, cuentas, pagos y pedidos.
//
// Cómo resuelve el cliente la base de la API según el entorno está
// en client/src/sdk-client.ts (apiBaseOrigin): en la web todo sigue
// relativo como siempre; bajo la cáscara (detección por plataforma/
// protocolo nativo) la base es absoluta. El servidor, por su parte,
// solo abre CORS a los orígenes de la cáscara (server/src/shell-cors.ts).
//
// Los enlaces externos (wa.me, Google Maps) se abren fuera de la
// app, en el navegador/mapas del sistema, como hoy en la web.
const config: CapacitorConfig = {
  appId: "ca.mariachidelivery.app",
  appName: "Mariachi Delivery",
  webDir: "dist",
  backgroundColor: "#fdf6ec",
  plugins: {
    SplashScreen: {
      launchShowDuration: 500,
      launchAutoHide: true,
      backgroundColor: "#fdf6ec",
      showSpinner: false,
    },
  },
};

export default config;
