// Service worker de Mariachi Delivery: SOLO avisos push del
// personal (cocina y repartidores). No guarda caché ni intercepta
// peticiones: la velocidad de la app sigue dependiendo de los
// archivos con huella y su caché HTTP de siempre, como hasta hoy.
//
// El aviso push es lo único que suena con la pantalla del aparato
// bloqueada: el sonido de la página se congela al bloquearse, pero
// el sistema sí muestra y suena la notificación que llega aquí.

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const title = payload.title || "Mariachi Delivery";
  const options = {
    body: payload.body || "",
    tag: payload.tag || undefined,
    renotify: Boolean(payload.tag),
    icon: "/icon-192.webp",
    badge: "/icon-192.webp",
    vibrate: [220, 110, 220, 110, 220],
    requireInteraction: true,
    data: { url: payload.url || "/" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target =
    (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        try {
          const url = new URL(client.url);
          if (url.origin !== self.location.origin) continue;
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(target);
            } catch {
              // Sin navegación posible: la ventana ya quedó al
              // frente con la app abierta.
            }
          }
          return;
        } catch {
          // Ventana no aprovechable: se prueba la siguiente.
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(target);
      }
    })(),
  );
});
