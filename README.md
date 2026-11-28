# El Mariachi Pedidos — publicación en Render

Esta carpeta es el código de la app adaptado para correr fuera de
Muse, en un servidor público (Render, plan Standard ~$26/mes:
$25 el servidor siempre encendido + ~$1 el disco). Los clientes
abren la página con un enlace y pueden agregarla a su pantalla de
inicio como si fuera una app (no hace falta App Store ni Google Play).

## Qué cambió respecto a la app de Muse

- **Servidor propio (Bun):** un solo proceso sirve la página, atiende
  los pedidos (`POST /actions`), sirve las fotos (`/files/*`) y
  recibe el webhook de Stripe (`POST /webhooks/stripe`).
- **Base de datos SQLite** en el disco persistente (`/data/app.db`):
  las migraciones corren solas al arrancar. La BD real (con tus
  pedidos, clientes y la clave de Twilio) se copia aparte, nunca en
  este código.
- **Stripe con el SDK oficial** y la clave secreta (`STRIPE_SECRET_KEY`):
  el modo (prueba/vivo) sale del prefijo de la clave. El retorno
  después del pago ya apunta a la dirección pública de la app
  (`APP_URL`), no al sitio de prueba viejo.
- **Google Places por fetch directo** (clave en `GOOGLE_PLACES_API_KEY`,
  solo en la cabecera, nunca en la URL).
- **Mapa en vivo con MapLibre + CARTO** (teselas abiertas, gratis con
  atribución). El botón del repartidor sigue abriendo Google Maps.
- **Cliente compilado con Bun.build + Tailwind** (antes lo compilaba
  Muse) y manifest PWA para «Agregar a pantalla de inicio».

Lo que NO cambió: el menú, los precios, TPS/TVQ, la entrega a
$1.49/km, los SMS automáticos de Twilio, las cuentas de clientes y
del personal, las promociones, los reportes PDF ni las quejas.

## Publicar (paso a paso, todo desde el navegador)

### 1. Subir el código a GitHub
1. Crea una cuenta en **github.com** con tu correo
   (bryanknapp1997@gmail.com) y crea un repositorio nuevo
   (p. ej. `el-mariachi-pedidos`, privado).
2. Sube el contenido de ESTA carpeta con el botón **«Add file →
   Upload files»** (arrastra todos los archivos y carpetas).
   No subas `node_modules`, `client/dist`, `data` ni ningún `.env`:
   no vienen en el zip y `.gitignore` los excluye si usas git.

### 2. Conectar Render
1. Crea una cuenta en **render.com** con el mismo correo y tu
   tarjeta (plan Standard: $25/mes + disco ~$0.25/GB).
2. **New → Web Service → Build and deploy from a Git repository**,
   elige el repositorio. Render lee `render.yaml` solo y crea el
   servicio con su disco persistente en `/data`.
3. En **Environment** pon las variables (las que dicen `sync: false`
   en `render.yaml` no vienen solas):
   - `APP_URL`: la dirección que Render te dé, p. ej.
     `https://el-mariachi-pedidos.onrender.com` (sin `/` al final).
     **Ojo:** ponla antes del primer despliegue y, si Render te da
     otra dirección, corrígela aquí y vuelve a desplegar.
   - `STRIPE_SECRET_KEY`: tu clave secreta de Stripe. Para probar,
     la de prueba (`sk_test_…`); para cobrar de verdad, la viva
     (`sk_live_…`). Nunca la pegues en el chat ni en GitHub.
   - `STRIPE_WEBHOOK_SECRET`: se crea en el paso 4.
   - `GOOGLE_PLACES_API_KEY`: tu clave de Google Places (la misma
     que usa la app hoy).
   - `SESSION_SECRET`: Render la genera sola (render.yaml).
4. Despliega (**Deploy**). El primer despliegue tarda unos minutos
   (instala dependencias y compila el cliente). Si falla, revisa
   los **Logs** del servicio.

### 3. Copiar la base de datos real (app.db)
La app publicada arranca con la BD vacía (solo el menú y las
sucursales). Tus pedidos de prueba, clientes y la configuración de
Twilio viven en la `app.db` de Muse. Para llevarla a Render:
1. Pídeme el archivo `app.db` (te lo paso por un canal seguro,
   nunca por el chat ni en el zip).
2. En Render, abre el servicio → **Shell** y sube el archivo a
   `/data/app.db` (p. ej. con `scp` o desde el panel de disco).
   Hazlo con el servicio parado o antes del primer pedido: si la
   BD ya tiene tablas, las migraciones la reconocen y no la tocan.
3. Vuelve a desplegar o reinicia el servicio.

Sin este paso la app funciona igual, pero vacía: habría que volver
a crear las cuentas del personal y a pegar las claves de Twilio en
Portal → Avisos SMS.

### 4. Stripe en vivo + webhook
1. En el **Dashboard de Stripe** (stripe.com), activa el modo vivo
   y copia la clave secreta viva (`sk_live_…`) a Render →
   Environment → `STRIPE_SECRET_KEY` (y vuelve a desplegar).
2. En Stripe → **Developers → Webhooks → Add endpoint**:
   URL `https://TU-DIRECCION.onrender.com/webhooks/stripe`,
   eventos `checkout.session.completed` y
   `payment_intent.succeeded`. Copia el **Signing secret**
   (`whsec_…`) a Render → `STRIPE_WEBHOOK_SECRET`.
3. En la app (Portal → Avisos SMS) escribe la **dirección pública
   de la app** (la misma `APP_URL`): sin ella, Twilio no puede
   descargar las imágenes de los envíos masivos.

### 5. Prueba de $1 de punta a punta
1. Abre la dirección pública en tu teléfono, pide algo a domicilio
   con tu tarjeta real por $1 (o un pedido pequeño) y verifica:
   llega el SMS de «recibido», suena la cocina, el repartidor lo
   toma, llega el SMS de «entregado» y el pedido sale en Reportes.
2. Reembolsa el $1 en Stripe → Payments → Refund.
3. Anuncia el enlace: QR en el restaurante y en redes. Los
   clientes lo abren y lo agregan a su pantalla de inicio.

## Actualizar la app después (cómo lo hacemos tú y yo)

Cada vez que yo haga un cambio en la app de Muse, te paso el código
actualizado y tú lo subes a GitHub (igual que en el paso 1: «Upload
files», reemplazando los archivos). **Render detecta el cambio y
despliega solo en unos minutos**, sin que toques nada más. Los
pedidos, el menú, los clientes y la configuración viven en el disco
(`/data/app.db`) y **no se tocan** con las actualizaciones de código:
solo cambia el programa, no tus datos. No hay que pasar por ninguna
tienda ni esperar revisión.

## Probar en local (opcional)

```bash
bun install
cp .env.example .env   # y llena tus claves de prueba
bun run start          # http://localhost:3000
```

La primera vez crea `./data/app.db` vacía con las migraciones (el
menú y las sucursales se siembran solos). Nunca uses la `app.db`
real en local salvo para pruebas: es la que tiene los teléfonos de
los clientes y el token de Twilio.

## Respaldo

La BD vive en un solo archivo (`/data/app.db`). Haz una copia
periódica: en Render → Shell, `cp /data/app.db /data/respaldo-AAAAMMDD.db`
o descarga el disco. Si el disco se pierde, se pierden los pedidos
y los clientes.

## Archivos

- `server/src/server.ts` — servidor Bun (estáticos, /actions, /files/*, webhook).
- `server/src/sdk.ts` — sustituto local del SDK de Muse (defineAction, Ctx, contratos).
- `server/src/db.ts` — SQLite (drizzle/bun-sqlite) en el disco persistente.
- `server/src/blobs.ts` — archivos subidos en disco, servidos como /files/<clave>.
- `server/src/migrate.ts` — migraciones drizzle/*.sql al arrancar (+ línea base si la BD ya existe).
- `server/src/stripe.ts` — SDK oficial de Stripe + APP_URL.
- `server/src/places.ts` — Google Places API (New) por fetch directo.
- `server/src/privileged.ts` — handlers privilegiados (Stripe SDK, Places, PDF, SMS).
- `client/src/sdk-client.ts` — cliente RPC local (createActionClient, QueryClient, SafeAreaTopScrim).
- `client/src/map.ts` — mapa en vivo (MapLibre + CARTO) y enlace a Google Maps.
- `client/build.mjs` — compilación del cliente (Bun.build + Tailwind).
- `scripts/gen-fields.ts` — genera client/src/fields.ts desde los esquemas zod.
- `render.yaml`, `Dockerfile` — despliegue en Render.
