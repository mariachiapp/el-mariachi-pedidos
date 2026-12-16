# App de tienda — Mariachi Delivery (envoltorio Capacitor)

Estado al 2026-12-15: **preparación técnica lista en esta copia; nada
publicado, nada subido a tiendas.** La web no cambió de
comportamiento: el envoltorio es aditivo (dependencias,
configuración, proyectos nativos y flujos de CI) más dos ajustes
mínimos y documentados para la cáscara (base de la API en el cliente
y CORS acotado en el servidor).

## Cómo funciona

- Capacitor 7 (core/cli/android/ios 7.6.11 · app 7.1.2 ·
  splash-screen 7.0.5 · status-bar 7.0.6 · assets 3.0.5).
- `client/capacitor.config.ts`: appId `ca.mariachidelivery.app`,
  appName **«Mariachi Delivery»**.
- **Arquitectura (corregida por Brian el 2026-12-15): la interfaz
  React va COMPILADA DENTRO del paquete** (`webDir` = el dist del
  cliente; NO hay `server.url`). La cáscara trae su propia interfaz
  — la versión que la tienda aprobó — y se conecta al servidor solo
  por su API para productos, cuentas, pagos y pedidos.
- **Base de la API según el entorno** (`apiBaseOrigin` en
  `client/src/sdk-client.ts`, el punto único donde el cliente
  construye sus llamadas): en la web todo sigue relativo
  (`./actions`), sin cambios; bajo la cáscara — detección por
  plataforma/protocolo nativo (puente de Capacitor, `capacitor://`
  en iOS, `https://localhost` en Android), nunca por user-agent —
  la base es absoluta: **https://mariachidelivery.ca**. Las
  direcciones de fotos que el servidor devuelve relativas
  (`./files/<clave>`) se resuelven contra esa base en el mismo
  punto. Stripe.js, Places (proxyado por el servidor) y el resto de
  flujos usan esa misma base.
- **CORS del servidor** (`server/src/shell-cors.ts`, aplicado por
  `server.ts`): la web nunca lo
  necesitó (mismo origen) y para orígenes web ajenos sigue cerrado.
  Solo los orígenes de la cáscara (`capacitor://localhost` y
  `https://localhost`) reciben CORS, y solo en `POST /actions` y
  `GET /files/` (API pública o con token en los argumentos; fotos
  públicas, con sus prefijos privados bloqueados igual que hoy).
- Los enlaces externos (WhatsApp, Google Maps) se abren fuera de la
  app, en el navegador/mapas del sistema, como hoy en la web.
- **La rama NO lleva `client/ios/` ni `client/android/`**: los
  proyectos nativos se regeneran en CI desde la configuración
  (`cap add` → iconos/splash → `cap sync`, deterministas). En esta
  copia local existen porque se generaron para verificar el sync;
  están excluidos de la lista de archivos de la rama (al final).

## Qué quedó listo

- Dependencias Capacitor en el `package.json` raíz y manifiesto
  mínimo en `client/package.json` (la CLI y CI trabajan desde
  `client/`; las dependencias reales se instalan desde la raíz).
- Proyectos nativos generados en esta copia: `client/ios/` y
  `client/android/`, sincronizados con `cap sync` en verde en
  ambas plataformas (en la rama se regeneran en CI, no viajan).
- Identidad visual nativa generada con `@capacitor/assets` desde
  `client/assets/` (fuentes) con el script
  `client/scripts/generar-iconos-tienda.mjs`:
  - Icono: la mascota (chef) sobre el crema de la casa `#fdf6ec`, en
    todos los tamaños iOS y Android (incl. adaptativos). La mascota
    fuente es de 768×768 con fondo blanco: el script le retira el
    fondo por inundación y la escala a 1024×1024 — es la mejor
    resolución disponible hoy; si un día hay una mascota en mayor
    resolución, se regenera todo corriendo el mismo script.
  - Splash: mascota + wordmark «MARIACHI» sobre crema, ambos sistemas.
- Flujos de compilación en la nube, listos y con sintaxis validada
  (solo se lanzan a mano, `workflow_dispatch`; no publican nada).
  Como la rama no lleva las carpetas nativas, cada flujo las
  regenera: build web → `cap add` → `@capacitor/assets generate`
  (iconos/splash desde `client/assets/`) → `cap sync`:
  - `.github/workflows/app-ios.yml`: runner macOS y
    `xcodebuild archive` **sin firma** (prueba de compilación).
    Job opcional `simulador-ios` (input `con_simulador`): compila
    para simulador, arranca el primer iPhone disponible de la
    imagen, instala, lanza la app y captura el Inicio (la app lee
    el menú de la API pública en vivo, solo lectura). Va separado y
    no bloquea el archive, porque los simuladores disponibles
    cambian entre imágenes del runner — se resuelve el UDID en
    tiempo de ejecución.
  - `.github/workflows/app-android.yml`: runner Ubuntu + Java 17 y
    `gradlew assembleRelease` **sin firma**
    (`app-release-unsigned.apk`, prueba de compilación). Sin
    emulador.
  - Aquí no hay JDK/Android SDK/Xcode: la compilación real de los
    binarios se probará en CI el día que este cambio se suba al repo.

## Verificación hecha en esta copia (2026-12-15)

- Build web + typecheck sin errores; `cap sync` en verde tras la
  adaptación (la config nativa sincronizada ya no trae `server.url`).
- **Control de horario del arnés**: la batería del sandbox siembra
  el horario de todo el día en `branch_settings` tras cada arranque
  (`seed-allday.ts` desde `run-app-compilada.sh`), así las suites
  de pedidos inmediatos pasan a cualquier hora real y no rebotan
  por el cierre de las 22:00.
- **Modo compilado** (`run-app-compilada-bundled.sh` en el
  sandbox): el dist compilado se sirve desde
  `https://localhost:3443` (el origen de la cáscara) contra el
  servidor sandbox en otro origen — CORS, menú, inicio de sesión,
  carrito, pago con tarjeta guardada, regreso al seguimiento y el
  Payment Element con el Stripe.js real (relé CONNECT), cada flujo
  con su veredicto en `bundled-test.log`. Resultado final:
  **TODO OK — 21/21**: preflights iOS/Android 204 con su origen,
  origen ajeno 403 sin cabeceras, `/actions` y `/files/` con
  cabecera solo desde la cáscara, y el pedido de prueba pagado con
  la tarjeta guardada visible en su seguimiento. El arnés aplica
  la CORS con el mismo módulo que producción
  (`server/src/shell-cors.ts`, importado por server.ts y por el
  arnés), así que lo probado es el código que corre.

## Qué falta y de quién depende

### Apple (App Store)
1. **Inscripción al Apple Developer Program como organización** —
   depende de Apple: caso **103034153011** (cambio del correo de
   inscripción a info@mariachidelivery.ca y desbloqueo de la
   verificación; el correo original no tiene MX). Sin respuesta aún.
2. Pago de la membresía **US$99/año** — Brian, con su tarjeta, al
   completarse la verificación.
3. Certificados de firma y perfil de aprovisionamiento (se generan
   con la cuenta ya activa; se guardan como secretos de CI).
4. Compilación firmada en CI → **TestFlight** → prueba en el iPhone
   de Brian → envío a revisión de Apple.

### Google Play
1. Cuenta de desarrollador **de organización** verificada con el
   D-U-N-S **203862044** (Restaurant Pozoleria El Mariachi Inc.) —
   Brian crea la cuenta.
2. Pago único de **US$25** — Brian.
3. Llave de subida (upload key) generada y registrada; firma del
   AAB en CI con esa llave como secreto.
4. Ficha de la tienda (textos, capturas, política de privacidad — ya
   existe en la web) → **prueba cerrada** → producción.

## Riesgo conocido: regla 4.2 de Apple (funcionalidad mínima)

Apple puede rechazar apps que sean «solo un sitio web envuelto».
La interfaz va compilada dentro del paquete (no es una ventana al
sitio en vivo), lo que reduce el riesgo, pero no lo elimina: la app
sigue siendo el mismo sistema de pedidos presentado en nativo.
Mitigaciones previstas para una etapa posterior
(antes del primer envío a revisión; **no** construidas ahora):

- Notificaciones push **nativas** (APNs/FCM) para el estado del
  pedido, en vez de depender solo del push web.
- Splash nativo (ya), icono y nombre propios (ya), y comportamiento
  nativo donde aporte: barra de estado, botón atrás de Android,
  enlaces profundos (el enlace privado del pedido abriendo la app).
- La app ya es un sistema completo de pedidos con cuentas, pagos y
  seguimiento en vivo — no una página informativa; eso juega a favor
  en la revisión, pero no elimina el riesgo 4.2.

## Archivos de la rama (fuentes y config; sin nativos generados)

La rama separada lleva solo esto — `client/ios/` y
`client/android/` NO viajan: se regeneran en CI con `cap add`:

- `package.json` y `bun.lock` (solo dependencias Capacitor añadidas)
- `client/package.json` (nuevo, manifiesto mínimo)
- `client/capacitor.config.ts` (nuevo; sin `server.url`, `webDir` =
  dist compilado)
- `client/src/sdk-client.ts` (base de la API según el entorno)
- `server/src/server.ts` (CORS solo para los orígenes de la cáscara)
- `server/src/shell-cors.ts` (nuevo: las funciones CORS de la
  cáscara, compartidas por server.ts y por el arnés de verificación)
- `client/assets/` (nuevo: fuentes de icono/splash)
- `client/scripts/generar-iconos-tienda.mjs` (nuevo)
- `.github/workflows/app-ios.yml` y `.github/workflows/app-android.yml`
- Este documento (`APP-TIENDA.md`)

Sin cambios en la lógica de negocio, las pantallas ni los textos
del cliente o del servidor.
