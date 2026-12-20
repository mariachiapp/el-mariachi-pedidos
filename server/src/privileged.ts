// Funciones privilegiadas: hablan con Stripe a través del SDK oficial
// (clave secreta STRIPE_SECRET_KEY, nunca en el código), cotizan la
// entrega a domicilio con los servicios públicos de OpenStreetMap
// (Nominatim + OSRM) y predicen direcciones con Google Places API (New)
// por fetch directo (clave GOOGLE_PLACES_API_KEY, solo en la cabecera).
// Las acciones solo ven los contratos generados; la implementación vive
// aquí, en el host.

import {
createHash,
randomBytes,
randomInt,
scryptSync,
timingSafeEqual,
} from "node:crypto";
import { deflateRawSync } from "node:zlib";
import {
definePrivilegedContracts,
definePrivilegedHandlers,
z,
} from "./sdk";
import type Stripe from "stripe";
import {
appUrl,
getStripe,
getStripeOrNull,
isLiveKey,
stripePublishableKey,
} from "./stripe";
import { placesAutocomplete, placesDetails } from "./places";
import {
PDFDocument,
StandardFonts,
rgb,
type PDFFont,
} from "pdf-lib";

// Color RGB de pdf-lib (la librería no exporta el tipo por nombre).
type PdfColor = ReturnType<typeof rgb>;

// Forma de los totales de un reporte de ventas (centavos CAD), tal
// como los suma la acción `getSalesReport`/`downloadSalesReportPdf`.
const pdfReportTotalsShape = z.object({
  orderCount: z.number().int().nonnegative(),
  subtotal: z.number().int(),
  discounts: z.number().int(),
  deliveryFees: z.number().int(),
  tps: z.number().int(),
  tvq: z.number().int(),
  tips: z.number().int(),
  total: z.number().int(),
});
type PdfReportTotals = z.infer<typeof pdfReportTotalsShape>;

export const privileged = definePrivilegedContracts({
  stripeStatus: {
    request: z.object({}),
    response: z.object({
      connected: z.boolean(),
      livemode: z.boolean(),
      accountName: z.string(),
      // Clave publicable (pk_…): el cliente la usa para montar el
      // pago incrustado con Stripe.js. Vacía si el dueño aún no la
      // puso en el servidor: el cliente cae al pago de siempre.
      publishableKey: z.string(),
    }),
    timeoutMs: 30000,
  },
  stripeCreateCheckout: {
    request: z.object({
      orderKey: z.string().min(1).max(80),
      lines: z
        .array(
          z.object({
            name: z.string().min(1).max(250),
            unitAmount: z.number().int().positive(),
            quantity: z.number().int().min(1).max(99),
          }),
        )
        .min(1)
        .max(120),
      // Descuento de un cupón de Marketing (centavos): el handler lo
      // aplica como cupón de Stripe por el monto exacto para que el
      // total de la página de pago sea el de la app.
      discountCents: z.number().int().min(0).max(10000000).default(0),
      discountLabel: z.string().min(1).max(60).default("Descuento"),
      // Idioma del cliente: la página de pago de Stripe sale en ese
      // idioma (Stripe acepta "es", "fr" y "en" como locale).
      lang: z.enum(["es", "fr", "en"]).default("fr"),
      // Cliente de Stripe del perfil del comprador (cus_…), cuando
      // pide con su billetera: la página de pago le muestra sus
      // tarjetas guardadas sin volver a escribirlas y la tarjeta que
      // use queda guardada para la próxima. Null = pago de invitado,
      // como siempre.
      customerId: z.string().max(120).nullable().default(null),
      // Descripción del cobro («Pedido El Mariachi NM2BW · 8390
      // boulevard St Michel»): viaja al PaymentIntent que la
      // sesión cree, para que el dashboard se lea sin adivinar.
      description: z.string().max(200).default(""),
      successUrl: z.string().url().max(500),
      cancelUrl: z.string().url().max(500),
    }),
    response: z.object({
      sessionId: z.string(),
      url: z.string(),
      livemode: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  // Billetera del cliente: su cliente de Stripe se crea o se actualiza
  // con los datos de su perfil (nombre, teléfono y correo). Las
  // tarjetas viven en Stripe, adjuntas a ese cliente; la app solo
  // guarda marca, últimos 4 y vencimiento para mostrarlas.
  stripeUpsertCustomer: {
    request: z.object({
      // cus_… existente a actualizar; null = crear uno nuevo.
      customerId: z.string().max(120).nullable().default(null),
      name: z.string().max(120).default(""),
      phone: z.string().max(40).default(""),
      email: z.string().max(160).nullable().default(null),
    }),
    response: z.object({
      customerId: z.string(),
      livemode: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  stripeListPaymentMethods: {
    request: z.object({ customerId: z.string().min(1).max(120) }),
    response: z.object({
      cards: z.array(
        z.object({
          id: z.string(),
          brand: z.string(),
          last4: z.string(),
          expMonth: z.number().int(),
          expYear: z.number().int(),
        }),
      ),
      // PaymentMethod predeterminado del cliente en Stripe
      // (invoice_settings.default_payment_method), si tiene uno.
      defaultPaymentMethodId: z.string().nullable(),
      livemode: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  stripeCreateSetupCheckout: {
    request: z.object({
      customerId: z.string().min(1).max(120),
      lang: z.enum(["es", "fr", "en"]).default("fr"),
      successUrl: z.string().url().max(500),
      cancelUrl: z.string().url().max(500),
    }),
    response: z.object({
      sessionId: z.string(),
      url: z.string(),
      livemode: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  // Guardar una tarjeta SIN salir de la app (registro completo y
  // billetera): el SetupIntent nace sin confirmar y el cliente lo
  // confirma desde el Payment Element incrustado con Stripe.js; la
  // tarjeta queda adjunta a su cliente de Stripe, igual que con la
  // página de Checkout en modo setup, pero sin abandonar el flujo.
  stripeCreateSetupIntent: {
    request: z.object({
      customerId: z.string().min(1).max(120),
    }),
    response: z.object({
      setupIntentId: z.string(),
      clientSecret: z.string(),
      status: z.string(),
      livemode: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  stripeGetSetupIntent: {
    request: z.object({
      setupIntentId: z.string().min(1).max(120),
    }),
    response: z.object({
      status: z.string(),
      // Tarjeta que quedó guardada (pm_…); null si el intento aún
      // no guarda ninguna.
      paymentMethodId: z.string().nullable(),
      // Cliente dueño del intento (cus_…); null si no trae.
      customerId: z.string().nullable(),
      livemode: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  stripeDetachPaymentMethod: {
    request: z.object({ paymentMethodId: z.string().min(1).max(120) }),
    response: z.object({ ok: z.literal(true) }),
    timeoutMs: 30000,
  },
  stripeSetDefaultPaymentMethod: {
    request: z.object({
      customerId: z.string().min(1).max(120),
      paymentMethodId: z.string().min(1).max(120),
    }),
    response: z.object({ ok: z.literal(true) }),
    timeoutMs: 30000,
  },
  // Cobro directo con una tarjeta guardada: crea el PaymentIntent ya
  // confirmado contra el cliente y su tarjeta. Devuelve el estado
  // final: "succeeded" (cobrado), "requires_action" (el banco pide
  // verificación 3-D Secure: trae la URL a la que el cliente debe ir)
  // u otro estado de Stripe tal cual, para que la acción decida.
  stripePayWithSavedCard: {
    request: z.object({
      customerId: z.string().min(1).max(120),
      paymentMethodId: z.string().min(1).max(120),
      amountCents: z.number().int().positive().max(10000000),
      orderKey: z.string().min(1).max(80),
      description: z.string().min(1).max(200),
    }),
    response: z.object({
      paymentIntentId: z.string(),
      status: z.string(),
      redirectUrl: z.string().nullable(),
      livemode: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  // Crea el PaymentIntent del pago incrustado (Payment Element):
  // el intento nace SIN confirmar — el cliente lo confirma desde el
  // formulario montado en la app con Stripe.js — y trae los métodos
  // automáticos de Stripe (tarjeta y, donde el teléfono y la cuenta
  // lo permitan, Apple Pay / Google Pay dentro del mismo elemento).
  // Con cliente de billetera y su permiso (saveCard), la tarjeta
  // usada queda guardada para la próxima (setup_future_usage).
  stripeCreatePaymentIntent: {
    request: z.object({
      amountCents: z.number().int().positive().max(10000000),
      orderKey: z.string().min(1).max(80),
      // cus_… del perfil del comprador, cuando pide con su
      // billetera; null = invitado (sin guardar tarjeta).
      customerId: z.string().max(120).nullable().default(null),
      saveCard: z.boolean().default(false),
      description: z.string().min(1).max(200),
    }),
    response: z.object({
      paymentIntentId: z.string(),
      clientSecret: z.string(),
      status: z.string(),
      livemode: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  stripeGetPaymentIntent: {
    request: z.object({ paymentIntentId: z.string().min(1).max(120) }),
    response: z.object({
      status: z.string(),
      amountReceived: z.number().int(),
      // Monto del intento y su secreto de cliente: el secreto sirve
      // para retomar un pago incrustado a medias (el cliente vuelve
      // a montar el formulario con el mismo intento); el monto, para
      // comprobar que el intento es por el total del pedido.
      amount: z.number().int(),
      clientSecret: z.string().nullable(),
    }),
    timeoutMs: 30000,
  },
  stripeGetCheckout: {
    request: z.object({ sessionId: z.string().min(1).max(120) }),
    response: z.object({
      status: z.string(),
      paymentStatus: z.string(),
      amountTotal: z.number(),
      // PaymentIntent del cargo (pi_…): con él se hace el reembolso
      // cuando el cliente cancela un pedido pagado con Checkout
      // dentro de la ventana permitida. Null si la sesión aún no
      // crea el intento (pago sin completar).
      paymentIntentId: z.string().nullable(),
    }),
    timeoutMs: 30000,
  },
  // Expira una sesión de Checkout abierta: el enlace de pago deja
  // de servir al momento. Se usa cuando el cliente cancela un
  // pedido cuyo pago en línea quedó en proceso.
  stripeExpireCheckout: {
    request: z.object({ sessionId: z.string().min(1).max(120) }),
    response: z.object({ expired: z.boolean() }),
    timeoutMs: 30000,
  },
  // Reembolso de un cargo por su PaymentIntent: sin monto = se
  // devuelve todo lo cobrado (la cancelación de pedidos); con
  // amountCents = reembolso parcial de ese importe (el reembolso de
  // un artículo no disponible que ofrece la cocina).
  stripeRefundPayment: {
    request: z.object({
      paymentIntentId: z.string().min(1).max(120),
      amountCents: z.number().int().positive().optional(),
      // Clave de idempotencia: si el llamador reintenta el MISMO
      // reembolso lógico (misma clave y mismos parámetros), Stripe
      // devuelve el reembolso original en vez de crear otro. Sin
      // ella, un reembolso que sí se creó pero cuya respuesta se
      // perdió en la red se duplicaba al reintentar (auditoría
      // 2026-12-04).
      idempotencyKey: z.string().min(1).max(160).optional(),
    }),
    response: z.object({
      refundId: z.string(),
      status: z.string(),
    }),
    timeoutMs: 30000,
  },
  deliveryQuote: {
    request: z.object({
      branchLat: z.number().min(-90).max(90),
      branchLon: z.number().min(-180).max(180),
      address: z.string().min(5).max(300),
    }),
    response: z.object({
      distanceKm: z.number(),
      feeCents: z.number().int().nonnegative(),
      resolvedAddress: z.string(),
    }),
    timeoutMs: 30000,
  },
  addressSuggest: {
    request: z.object({
      query: z.string().min(3).max(120),
    }),
    response: z.object({
      suggestions: z
        .array(
          z.object({
            placeId: z.string(),
            streetAddress: z.string(),
            city: z.string(),
            postalCode: z.string(),
            label: z.string(),
          }),
        )
        .max(6),
    }),
    timeoutMs: 20000,
  },
  addressDetails: {
    request: z.object({
      placeId: z.string().min(1).max(300),
    }),
    response: z.object({
      streetAddress: z.string(),
      city: z.string(),
      postalCode: z.string(),
      label: z.string(),
      // Coordenadas del lugar según Google Places: el cliente las usa
      // para calcular su sucursal más cercana. Null si Google no las
      // devolvió.
      lat: z.number().nullable(),
      lng: z.number().nullable(),
    }),
    timeoutMs: 20000,
  },
  geocodeAddress: {
    request: z.object({
      address: z.string().min(5).max(300),
    }),
    response: z.object({
      lat: z.number().nullable(),
      lng: z.number().nullable(),
    }),
    timeoutMs: 20000,
  },
  // Manda UN mensaje de texto (SMS) con la API REST de Twilio:
  // POST https://api.twilio.com/2010-04-01/Accounts/{SID}/Messages.json
  // con autenticación básica (Account SID : Auth Token) y el cuerpo
  // en formulario (To, From, Body). Con `mediaUrl` el mensaje sale
  // como MMS (texto + imagen): es la dirección PÚBLICA de la imagen
  // promocional de un envío masivo, que Twilio descarga por su
  // cuenta; sin mediaUrl sale el SMS de siempre. Las credenciales
  // son las del dueño (las guardó él en Portal → Avisos SMS y viven
  // en la tabla sms_settings del servidor); viajan solo de la
  // acción a este handler y de aquí a Twilio, nunca al cliente. Un
  // rechazo de Twilio NO es una excepción: vuelve como
  // { ok: false, error } con el motivo, para que el flujo del
  // pedido nunca se caiga por un SMS.
  twilioSendSms: {
    request: z.object({
      accountSid: z.string().min(1).max(60),
      authToken: z.string().min(1).max(80),
      fromNumber: z.string().min(1).max(20),
      to: z.string().min(1).max(20),
      body: z.string().min(1).max(700),
      mediaUrl: z.string().url().max(2000).optional(),
    }),
    response: z.object({
      ok: z.boolean(),
      messageSid: z.string(),
      status: z.string(),
      error: z.string(),
    }),
    timeoutMs: 20000,
  },
  // Criptografía de las cuentas (clientes registrados y usuarios
  // del personal): vive aquí porque usa node:crypto del host. Las
  // contraseñas se guardan con scrypt y sal aleatoria por cuenta
  // (formato «scrypt$sal$hash» en hexadecimal); la comparación es de
  // tiempo constante. Los tokens de sesión y los códigos de
  // verificación salen del generador aleatorio del sistema, y de
  // ellos solo se guarda el hash SHA-256: el valor en claro viaja
  // una sola vez en la respuesta (al teléfono del cliente por SMS o
  // a su dispositivo al entrar) y nunca toca la base de datos.
  authHashPassword: {
    request: z.object({ password: z.string().min(1).max(200) }),
    response: z.object({ hash: z.string() }),
    timeoutMs: 10000,
  },
  authVerifyPassword: {
    request: z.object({
      password: z.string().min(1).max(200),
      hash: z.string().min(1).max(300),
    }),
    response: z.object({ ok: z.boolean() }),
    timeoutMs: 10000,
  },
  authRandomToken: {
    request: z.object({}),
    response: z.object({ token: z.string() }),
    timeoutMs: 10000,
  },
  authRandomCode: {
    request: z.object({}),
    response: z.object({ code: z.string() }),
    timeoutMs: 10000,
  },
  authHashValue: {
    request: z.object({ value: z.string().min(1).max(200) }),
    response: z.object({ hash: z.string() }),
    timeoutMs: 10000,
  },
  // Dibuja el reporte de ventas (día, semana o mes) como PDF para la
  // contadora con pdf-lib: resumen con el desglose de TPS/TVQ, tablas
  // por sucursal, por día y por pedido. Recibe los montos ya sumados
  // por la acción (centavos CAD) y devuelve el PDF en base64; la
  // acción lo guarda como blob propio y entrega el enlace.
  renderSalesReportPdf: {
    request: z.object({
      generatedLabel: z.string().min(1).max(120),
      // Idioma del reporte: todos los textos fijos del PDF salen en
      // ese idioma (las etiquetas de periodo ya llegan traducidas).
      lang: z.enum(["es", "fr", "en"]).default("fr"),
      report: z.object({
        period: z.string().max(10),
        startDate: z.string().max(10),
        endDate: z.string().max(10),
        label: z.string().max(120),
        totals: z.object({
          orderCount: z.number().int().nonnegative(),
          subtotal: z.number().int(),
          discounts: z.number().int(),
          deliveryFees: z.number().int(),
          tps: z.number().int(),
          tvq: z.number().int(),
          tips: z.number().int(),
          total: z.number().int(),
        }),
        paidOnlineCount: z.number().int().nonnegative(),
        paidOnlineTotal: z.number().int(),
        payAtPickupCount: z.number().int().nonnegative(),
        payAtPickupTotal: z.number().int(),
        pickupCount: z.number().int().nonnegative(),
        deliveryCount: z.number().int().nonnegative(),
        // «Comer aquí» contado aparte (auditoría 2026-12-04);
        // optional para no romper llamadores viejos del PDF.
        salaCount: z.number().int().nonnegative().optional(),
        days: z.array(
          z.object({
            orderCount: z.number().int().nonnegative(),
            subtotal: z.number().int(),
            discounts: z.number().int(),
            deliveryFees: z.number().int(),
            tps: z.number().int(),
            tvq: z.number().int(),
            tips: z.number().int(),
            total: z.number().int(),
            date: z.string().max(10),
            label: z.string().max(80),
          }),
        ),
        branches: z.array(
          z.object({
            orderCount: z.number().int().nonnegative(),
            subtotal: z.number().int(),
            discounts: z.number().int(),
            deliveryFees: z.number().int(),
            tps: z.number().int(),
            tvq: z.number().int(),
            tips: z.number().int(),
            total: z.number().int(),
            branch: z.string().max(120),
          }),
        ),
        orders: z.array(
          z.object({
            id: z.number().int().positive(),
            date: z.string().max(10),
            time: z.string().max(5),
            branch: z.string().max(120),
            fulfillment: z.string().max(20),
            paymentStatus: z.string().max(20),
            cancelled: z.boolean().default(false),
            subtotal: z.number().int(),
            discount: z.number().int(),
            deliveryFee: z.number().int(),
            tps: z.number().int(),
            tvq: z.number().int(),
            tip: z.number().int(),
            total: z.number().int(),
            // Reembolsos parciales por artículo no disponible del
            // pedido (centavos devueltos tras la venta).
            itemRefunds: z.number().int().nonnegative().default(0),
            // Devuelto por diferencias de precio de cambios
            // aceptados (centavos) y diferencias absorbidas por la
            // casa (centavos, costo asumido, no devolución).
            swapDiffRefunds: z.number().int().nonnegative().default(0),
            swapAbsorbed: z.number().int().nonnegative().default(0),
            // Crédito Mariachi del pedido (centavos): lo pagado con
            // crédito (el total ya lo trae restado) y lo ganado al
            // completarse.
            creditUsed: z.number().int().nonnegative().default(0),
            creditEarned: z.number().int().nonnegative().default(0),
          }),
        ),
      }),
    }),
    response: z.object({ base64: z.string() }),
    timeoutMs: 30000,
  },
  // Dibuja las tarjetas de un lote de publicidad impresa (carta
  // vertical, 8 por página en rejilla 2×4 con espacio para recortar):
  // cada tarjeta lleva el nombre del restaurante, la frase del lote,
  // el código único en letras grandes y la línea de la página, con la
  // fecha de vencimiento cuando el lote la tiene. Los textos llegan
  // ya formados desde la acción; aquí solo se dibuja. Devuelve el
  // PDF en base64.
  renderPromoCardsPdf: {
    request: z.object({
      cardText: z.string().min(1).max(200),
      siteLine: z.string().min(1).max(120),
      // «Válido hasta el …» ya formado, o "" si el lote no vence.
      validUntil: z.string().max(80).default(""),
      codes: z.array(z.string().min(1).max(30)).min(1).max(500),
    }),
    response: z.object({ base64: z.string() }),
    timeoutMs: 30000,
  },
  // Comisión REAL de Stripe de un cobro: PaymentIntent (o sesión
  // de Checkout, de la que sale el intento) → cargo → transacción
  // de balance → su `fee`. Devuelve null si Stripe no está
  // conectado o la comisión no se puede recuperar. Desde el
  // formato v2 del relevé mensual (2026-12-02) el relevé ya NO la
  // usa (el dueño pidió la comisión fuera del documento); el
  // handler queda disponible, sin llamadores por ahora.
  stripeGetChargeFee: {
    request: z.object({
      paymentIntentId: z.string().min(1).max(200).nullable(),
      sessionId: z.string().min(1).max(200).nullable(),
    }),
    response: z.object({
      feeCents: z.number().int().nonnegative().nullable(),
    }),
    timeoutMs: 20000,
  },
  // Dibuja el relevé mensual de UNA sucursal (o el consolidado)
  // como PDF en francés, estilo el relevé de Uber Eats y la misma
  // familia visual del reporte de ventas: encabezado con el número
  // de relevé y el periodo, las líneas del mes (ventes brutes,
  // ventes, TPS y TVQ por separado, remises, remboursements, la
  // livraison Exprés facturée a título informativo y el total net),
  // la tabla día por día y las notas de definición. Formato v2:
  // sin comisión de Stripe y sin costo Exprés deducido (la entrega
  // Exprés la paga el cliente y Uber Direct factura aparte). Todas
  // las cifras llegan ya sumadas desde la acción (centavos CAD);
  // aquí solo se dibuja.
  renderMonthlyStatementPdf: {
    request: z.object({
      restaurantName: z.string().min(1).max(120),
      branchTitle: z.string().min(1).max(160),
      branchAddressLine: z.string().min(1).max(200),
      statementNumber: z.string().min(1).max(40),
      periodLabel: z.string().min(1).max(120),
      generatedLabel: z.string().min(1).max(120),
      figures: z.object({
        orderCount: z.number().int().nonnegative(),
        ventesBrutes: z.number().int(),
        ventes: z.number().int(),
        tps: z.number().int(),
        tvq: z.number().int(),
        pourboires: z.number().int(),
        livraisonFacturee: z.number().int(),
        remisesCoupons: z.number().int(),
        remisesBienvenue: z.number().int(),
        remisesAutres: z.number().int(),
        creditUtilise: z.number().int(),
        creditGagne: z.number().int(),
        remboursementsArticles: z.number().int(),
        remboursementsDifferences: z.number().int(),
        remboursementsComplets: z.number().int(),
        remboursementsCompletsCount: z.number().int().nonnegative(),
        differencesAbsorbees: z.number().int(),
        livraisonExpresFacturee: z.number().int(),
        livraisonExpresCommandes: z.number().int().nonnegative(),
        marketVentes: z.number().int(),
        marketTps: z.number().int(),
        marketTvq: z.number().int(),
        marketRemises: z.number().int().default(0),
        marketCreditUtilise: z.number().int().default(0),
        marketCreditGagne: z.number().int().default(0),
        creditUtiliseProduits: z.number().int().default(0),
        marketCommandes: z.number().int().nonnegative(),
        totalNet: z.number().int(),
      }),
      days: z.array(
        z.object({
          date: z.string().max(10),
          label: z.string().max(80),
          commandes: z.number().int().nonnegative(),
          brutes: z.number().int(),
          net: z.number().int(),
        }),
      ),
      notes: z.array(z.string().min(1).max(600)).max(8),
    }),
    response: z.object({ base64: z.string() }),
    timeoutMs: 30000,
  },
  // Liquidación de UN cobro para el cierre mensual: del intento
  // de pago (directo o por su sesión de Checkout) salen el cargo,
  // su comisión real y su fecha. Es la versión con cargo de
  // stripeGetChargeFee (que sigue existiendo para el relevé).
  // Todo null si Stripe no está conectado o el cobro no se puede
  // resolver: el cierre anota la comisión como pendiente, nunca
  // la estima.
  stripeGetChargeSettlement: {
    request: z.object({
      paymentIntentId: z.string().min(1).max(200).nullable(),
      sessionId: z.string().min(1).max(200).nullable(),
    }),
    response: z.object({
      feeCents: z.number().int().nonnegative().nullable(),
      chargeId: z.string().nullable(),
      chargeCreatedTs: z.number().int().nullable(),
    }),
    timeoutMs: 20000,
  },
  // Transferencias (payouts) de Stripe que tocan una ventana,
  // con sus transacciones de balance: cada transacción trae el
  // id de su origen (cargo o reembolso), su comisión y su neto,
  // para vincular cada cobro con la transferencia que lo pagó.
  // available = false si Stripe no está conectado: el cierre
  // muestra «Non disponible» y cuenta lo pendiente, sin inventar.
  stripeListPayouts: {
    request: z.object({
      startTs: z.number().int().nonnegative(),
      endTs: z.number().int().nonnegative(),
    }),
    response: z.object({
      available: z.boolean(),
      payouts: z.array(
        z.object({
          id: z.string(),
          amountCents: z.number().int(),
          status: z.string(),
          createdTs: z.number().int(),
          arrivalTs: z.number().int(),
          transactions: z.array(
            z.object({
              id: z.string(),
              type: z.string(),
              sourceId: z.string().nullable(),
              chargeId: z.string().nullable(),
              amountCents: z.number().int(),
              feeCents: z.number().int(),
              netCents: z.number().int(),
              createdTs: z.number().int(),
            }),
          ),
        }),
      ),
    }),
    timeoutMs: 60000,
  },
  // Dibuja el PDF del CIERRE mensual (en francés): primera página
  // con el resumen completo por secciones y los pendientes a la
  // vista (nunca escondidos al final), el gran total con su
  // nombre completo «Total facturé aux clients» (el rótulo
  // ambiguo TOTAL NET no existe en este documento) y el detalle
  // día por día. Las secciones llegan como filas ya decididas
  // desde la acción (etiqueta + centavos o texto); aquí se dibuja.
  renderClosingPdf: {
    request: z.object({
      companyName: z.string().min(1).max(160),
      branchTitle: z.string().min(1).max(160),
      branchAddressLine: z.string().min(1).max(220),
      taxLines: z.array(z.string().max(120)).max(4),
      closingNumber: z.string().min(1).max(60),
      versionLabel: z.string().min(1).max(60),
      statusLabel: z.string().min(1).max(80),
      periodLabel: z.string().min(1).max(120),
      generatedLabel: z.string().min(1).max(120),
      criterionLabel: z.string().min(1).max(200),
      provisional: z.boolean(),
      pendingLines: z.array(z.string().max(300)).max(12),
      sections: z.array(
        z.object({
          title: z.string().min(1).max(80),
          rows: z.array(
            z.object({
              label: z.string().min(1).max(140),
              cents: z.number().int().nullable(),
              text: z.string().max(80).nullable(),
              bold: z.boolean(),
              dim: z.boolean(),
              indent: z.boolean(),
            }),
          ).max(30),
        }),
      ).max(12),
      totalFactureCents: z.number().int(),
      days: z.array(
        z.object({
          label: z.string().max(80),
          commandes: z.number().int().nonnegative(),
          facture: z.number().int(),
          remboursements: z.number().int(),
          net: z.number().int(),
        }),
      ).max(31),
      notes: z.array(z.string().min(1).max(700)).max(10),
    }),
    response: z.object({ base64: z.string() }),
    timeoutMs: 30000,
  },
  // Arma el Excel (.xlsx) del cierre mensual: un libro con las
  // pestañas que pide la contadora (Résumé, Commandes,
  // Livraisons, Remboursements et ajustements, Encaissements et
  // dépôts, Crédits Mariachi, À réviser). Las celdas llegan como
  // texto o número (los importes en dólares, para que Excel sume)
  // y aquí se escribe un XLSX válido sin librerías externas
  // (zip + XML, con zlib del sistema).
  renderClosingWorkbook: {
    request: z.object({
      sheets: z.array(
        z.object({
          name: z.string().min(1).max(31),
          rows: z.array(
            z.array(
              z.union([z.string().max(400), z.number(), z.null()]),
            ).max(30),
          ).max(5000),
        }),
      ).min(1).max(10),
    }),
    response: z.object({ base64: z.string() }),
    timeoutMs: 30000,
  },
});

type StripeAccount = { context: string; livemode: boolean; name: string };

// Stripe con el SDK oficial: la clave secreta (STRIPE_SECRET_KEY) define
// la cuenta y el modo (sk_live_… = vivo, sk_test_… = prueba). Los
// handlers llaman a la herramienta de la CLI por su nombre de operación
// de API (`stripe_api_operation_id`); aquí cada operación se traduce a
// la llamada equivalente del SDK, con los mismos parámetros.
async function callStripeTool(
  _name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const stripe = getStripe(); // Lanza si no hay clave: "La cuenta de Stripe no está conectada."
  const operation = args.stripe_api_operation_id;
  const params = (args.parameters ?? {}) as Record<string, unknown>;
  let result: unknown;
  try {
    switch (operation) {
      case "PostCoupons":
        result = await stripe.coupons.create(
          params as Stripe.CouponCreateParams,
        );
        break;
      case "PostCheckoutSessions":
        result = await stripe.checkout.sessions.create(
          params as Stripe.Checkout.SessionCreateParams,
        );
        break;
      case "GetCheckoutSessionsSession":
        result = await stripe.checkout.sessions.retrieve(String(params.id));
        break;
      case "PostCheckoutSessionsSessionExpire":
        result = await stripe.checkout.sessions.expire(String(params.id));
        break;
      case "PostRefunds": {
        const idempotencyKey = args.idempotency_key;
        result = await stripe.refunds.create(
          params as Stripe.RefundCreateParams,
          typeof idempotencyKey === "string" && idempotencyKey
            ? { idempotencyKey }
            : undefined,
        );
        break;
      }
      case "PostCustomers":
        result = await stripe.customers.create(
          params as Stripe.CustomerCreateParams,
        );
        break;
      case "PostCustomersCustomer": {
        const { id, ...rest } = params;
        result = await stripe.customers.update(
          String(id),
          rest as Stripe.CustomerUpdateParams,
        );
        break;
      }
      case "GetCustomersCustomerPaymentMethods":
        result = await stripe.paymentMethods.list({
          customer: String(params.id),
          type: "card",
          limit: Number(params.limit ?? 20),
        });
        break;
      case "GetCustomersCustomer":
        result = await stripe.customers.retrieve(String(params.id));
        break;
      case "PostPaymentMethodsPaymentMethodDetach":
        result = await stripe.paymentMethods.detach(String(params.id));
        break;
      case "PostPaymentIntents":
        result = await stripe.paymentIntents.create(
          params as unknown as Stripe.PaymentIntentCreateParams,
        );
        break;
      case "GetPaymentIntentsIntent":
        result = await stripe.paymentIntents.retrieve(String(params.id));
        break;
      case "PostSetupIntents":
        result = await stripe.setupIntents.create(
          params as unknown as Stripe.SetupIntentCreateParams,
        );
        break;
      case "GetSetupIntentsIntent":
        result = await stripe.setupIntents.retrieve(String(params.id));
        break;
      default:
        throw new Error(
          "Operación de Stripe no soportada: " + String(operation),
        );
    }
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error("Stripe no respondió. Inténtalo de nuevo.");
  }
  return JSON.parse(JSON.stringify(result)) as Record<string, unknown>;
}

// La cuenta la define la clave secreta: nunca se pide ni se guarda un
// acct_…. El nombre se cachea en memoria (la cuenta no cambia).
let cachedAccountName: string | null = null;

async function resolveAccount(): Promise<StripeAccount | null> {
  const stripe = getStripeOrNull();
  if (!stripe) return null;
  if (cachedAccountName === null) {
    try {
      const account = await stripe.accounts.retrieve();
      cachedAccountName =
        account.settings?.dashboard?.display_name ||
        account.business_profile?.name ||
        account.email ||
        account.id;
    } catch {
      cachedAccountName = "";
    }
  }
  return { context: "", livemode: isLiveKey(), name: cachedAccountName };
}

// Cotización de entrega: geocodifica la dirección del cliente con
// Nominatim (OpenStreetMap) y pide la distancia por carretera a OSRM.
// Sin claves: ambos servicios son públicos y de uso ligero. Si OSRM no
// responde, se estima con la distancia en línea recta × 1.3 (factor
// típico de calles urbanas). La tarifa es $1.49/km, la misma regla de
// DELIVERY_CENTS_PER_KM en catalog.ts.
const GEOCODER_URL = "https://nominatim.openstreetmap.org/search";
const ROUTER_URL = "https://router.project-osrm.org/route/v1/driving";
// Buscador predictivo de direcciones: Google Places (API New) por fetch
// directo (ver ./places). El autocompletado busca en francés, región
// Canadá, con sesgo hacia Montréal; el detalle del lugar elegido trae la
// dirección formateada y el código postal.
const GEO_USER_AGENT = "ElMariachiPedidos/1.0 (cotizacion de entrega)";
// Zona de entrega: isla de Montréal y alrededores cercanos.
const DELIVERY_ZONE = { minLat: 45.4, maxLat: 45.75, minLon: -73.95, maxLon: -73.45 };

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": GEO_USER_AGENT, Accept: "application/json" },
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}


function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Centavos CAD → «$1,234.56» para el PDF del reporte de ventas.
function formatPdfMoney(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  const grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return sign + "$" + grouped + "." + rest;
}

// Nombre corto de una sucursal para las tablas del PDF:
// «8390 boulevard St Michel» → «St Michel» (la misma regla del portal).
function shortPdfBranchName(branch: string): string {
  return branch.replace(/^\d+\s+(boulevard|rue|avenue|chemin)\s+/i, "");
}

// Textos fijos del PDF del reporte de ventas en los tres idiomas del
// sistema. Helvetica (WinAnsi) cubre los acentos de los tres.
const PDF_TEXT: Record<
  "es" | "fr" | "en",
  Record<string, string>
> = {
  es: {
    title: "Reporte de ventas",
    dayLine: "Día {date} · Hora de Montréal",
    rangeLine: "Del {start} al {end} · Hora de Montréal",
    generated: " · Generado el {label}",
    summary: "Resumen",
    ordersInPeriod: "Pedidos en el periodo",
    salesSubtotal: "Ventas (subtotal de los pedidos)",
    discounts: "Descuentos por cupones de Marketing",
    deliveryFees: "Envíos a domicilio",
    taxBase: "Base de impuestos (ventas - descuentos + envíos)",
    tps: "TPS (5%)",
    tvq: "TVQ (9.975%)",
    taxTotal: "Total de impuestos (TPS + TVQ)",
    tips: "Propinas (sin impuestos)",
    itemRefunds: "Reembolso por artículo no disponible (devuelto)",
    swapDiffRefunds: "Reembolso por diferencia de cambio (devuelto)",
    swapAbsorbed: "Diferencia absorbida por la casa",
    creditUsed: "Crédito Mariachi usado (pagado con crédito)",
    creditEarned: "Crédito Mariachi ganado por los clientes",
    periodTotal: "TOTAL DEL PERIODO",
    paidOnline: "Pagados en línea con tarjeta ({n} pedidos)",
    payAtPickup: "Por cobrar al recoger ({n} pedidos)",
    pickupDeliveryCounts: "{p} pedidos para recoger · {d} pedidos a domicilio",
    colOrders: "Pedidos",
    colSales: "Ventas",
    colDelivery: "Envíos",
    colTps: "TPS",
    colTvq: "TVQ",
    colTips: "Propinas",
    colTotal: "Total",
    byBranch: "Ventas por sucursal",
    colBranch: "Sucursal",
    byDay: "Ventas por día",
    colDate: "Fecha",
    ordersSection: "Pedidos del periodo",
    colTime: "Hora",
    colType: "Tipo",
    colPayment: "Pago",
    colSubtotal: "Subtotal",
    colDiscount: "Desc.",
    colDeliveryFee: "Envío",
    colTip: "Propina",
    noOrders: "No hubo pedidos en este periodo.",
    delivery: "A domicilio",
    pickup: "Para recoger",
    dineIn: "En el local",
    salaCountLine: "{s} en el local",
    online: "En línea",
    atPickup: "Al recoger",
    cancelledKept: "En línea · Cancelado",
    ordersCount: "{n} pedidos",
    notesTitle: "Notas para la contabilidad",
    note1:
      "Los impuestos (TPS 5% y TVQ 9.975%) se calcularon y redondearon en cada pedido sobre las ventas más el envío, menos el descuento de cupón cuando el pedido llevó uno; las propinas no llevan impuestos.",
    note2:
      "No se incluyen los pedidos cuyo pago en línea quedó sin confirmar en Stripe: nunca se cobraron y no son ventas.",
    note3:
      "Los pedidos «al recoger» se cobran en tienda al entregar; los pedidos «en línea» ya están pagados con tarjeta.",
    footer:
      "Pozoleria El Mariachi · Reporte de ventas · Montos en dólares canadienses (CAD)",
    page: "Página {n} de {total}",
  },
  fr: {
    title: "Rapport de ventes",
    dayLine: "Jour {date} · Heure de Montréal",
    rangeLine: "Du {start} au {end} · Heure de Montréal",
    generated: " · Généré le {label}",
    summary: "Résumé",
    ordersInPeriod: "Commandes dans la période",
    salesSubtotal: "Ventes (sous-total des commandes)",
    discounts: "Réductions des codes Marketing",
    deliveryFees: "Livraisons",
    taxBase: "Base de taxes (ventes - réductions + livraisons)",
    tps: "TPS (5 %)",
    tvq: "TVQ (9,975 %)",
    taxTotal: "Total des taxes (TPS + TVQ)",
    tips: "Pourboires (sans taxes)",
    itemRefunds: "Remboursement pour article non disponible (retourné)",
    swapDiffRefunds: "Remboursement pour différence de changement (retourné)",
    swapAbsorbed: "Différence absorbée par la maison",
    creditUsed: "Crédit Mariachi utilisé (payé avec le crédit)",
    creditEarned: "Crédit Mariachi gagné par les clients",
    periodTotal: "TOTAL DE LA PÉRIODE",
    paidOnline: "Payées en ligne par carte ({n} commandes)",
    payAtPickup: "À percevoir à la récupération ({n} commandes)",
    pickupDeliveryCounts: "{p} commandes à récupérer · {d} commandes en livraison",
    colOrders: "Commandes",
    colSales: "Ventes",
    colDelivery: "Livraisons",
    colTps: "TPS",
    colTvq: "TVQ",
    colTips: "Pourboires",
    colTotal: "Total",
    byBranch: "Ventes par succursale",
    colBranch: "Succursale",
    byDay: "Ventes par jour",
    colDate: "Date",
    ordersSection: "Commandes de la période",
    colTime: "Heure",
    colType: "Type",
    colPayment: "Paiement",
    colSubtotal: "Sous-total",
    colDiscount: "Réd.",
    colDeliveryFee: "Livr.",
    colTip: "Pourb.",
    noOrders: "Il n'y a eu aucune commande dans cette période.",
    delivery: "Livraison",
    pickup: "À récupérer",
    dineIn: "Sur place",
    salaCountLine: "{s} sur place",
    online: "En ligne",
    atPickup: "À la récupération",
    cancelledKept: "En ligne · Annulée",
    ordersCount: "{n} commandes",
    notesTitle: "Notes pour la comptabilité",
    note1:
      "Les taxes (TPS 5 % et TVQ 9,975 %) ont été calculées et arrondies sur chaque commande, sur les ventes plus la livraison, moins la réduction du code quand la commande en avait un ; les pourboires ne sont pas taxés.",
    note2:
      "Les commandes dont le paiement en ligne n'a jamais été confirmé dans Stripe ne sont pas incluses : elles n'ont jamais été facturées et ne sont pas des ventes.",
    note3:
      "Les commandes « à la récupération » sont payées en magasin à la remise ; les commandes « en ligne » sont déjà payées par carte.",
    footer:
      "Pozoleria El Mariachi · Rapport de ventes · Montants en dollars canadiens (CAD)",
    page: "Page {n} sur {total}",
  },
  en: {
    title: "Sales report",
    dayLine: "Day {date} · Montréal time",
    rangeLine: "From {start} to {end} · Montréal time",
    generated: " · Generated on {label}",
    summary: "Summary",
    ordersInPeriod: "Orders in the period",
    salesSubtotal: "Sales (orders subtotal)",
    discounts: "Marketing coupon discounts",
    deliveryFees: "Home deliveries",
    taxBase: "Tax base (sales - discounts + deliveries)",
    tps: "GST (5%)",
    tvq: "QST (9.975%)",
    taxTotal: "Total taxes (GST + QST)",
    tips: "Tips (untaxed)",
    itemRefunds: "Refund for unavailable item (returned)",
    swapDiffRefunds: "Swap difference refund (returned)",
    swapAbsorbed: "Difference absorbed by the house",
    creditUsed: "Crédito Mariachi used (paid with credit)",
    creditEarned: "Crédito Mariachi earned by customers",
    periodTotal: "PERIOD TOTAL",
    paidOnline: "Paid online by card ({n} orders)",
    payAtPickup: "To collect at pickup ({n} orders)",
    pickupDeliveryCounts: "{p} pickup orders · {d} delivery orders",
    colOrders: "Orders",
    colSales: "Sales",
    colDelivery: "Delivery",
    colTps: "GST",
    colTvq: "QST",
    colTips: "Tips",
    colTotal: "Total",
    byBranch: "Sales by branch",
    colBranch: "Branch",
    byDay: "Sales by day",
    colDate: "Date",
    ordersSection: "Orders in the period",
    colTime: "Time",
    colType: "Type",
    colPayment: "Payment",
    colSubtotal: "Subtotal",
    colDiscount: "Disc.",
    colDeliveryFee: "Delivery",
    colTip: "Tip",
    noOrders: "There were no orders in this period.",
    delivery: "Delivery",
    pickup: "Pickup",
    dineIn: "Dine-in",
    salaCountLine: "{s} dine-in",
    online: "Online",
    atPickup: "At pickup",
    cancelledKept: "Online · Cancelled",
    ordersCount: "{n} orders",
    notesTitle: "Notes for accounting",
    note1:
      "Taxes (GST 5% and QST 9.975%) were calculated and rounded on each order on sales plus delivery, minus the coupon discount when the order had one; tips are not taxed.",
    note2:
      "Orders whose online payment was never confirmed in Stripe are not included: they were never charged and are not sales.",
    note3:
      "“At pickup” orders are charged in store at handover; “online” orders are already paid by card.",
    footer:
      "Pozoleria El Mariachi · Sales report · Amounts in Canadian dollars (CAD)",
    page: "Page {n} of {total}",
  },
};

function pdfText(
  lang: "es" | "fr" | "en",
  key: string,
  vars?: Record<string, string | number>,
): string {
  let value = PDF_TEXT[lang][key] ?? PDF_TEXT.es[key] ?? key;
  if (vars) {
    for (const [name, replacement] of Object.entries(vars)) {
      value = value.replaceAll("{" + name + "}", String(replacement));
    }
  }
  return value;
}

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  async stripeStatus() {
    const publishableKey = stripePublishableKey();
    try {
      const account = await resolveAccount();
      if (!account) {
        return {
          connected: false,
          livemode: false,
          accountName: "",
          publishableKey,
        };
      }
      return {
        connected: true,
        livemode: account.livemode,
        accountName: account.name,
        publishableKey,
      };
    } catch {
      return {
        connected: false,
        livemode: false,
        accountName: "",
        publishableKey,
      };
    }
  },

  async stripeCreateCheckout(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    // Descuento de cupón de Marketing: se crea un cupón de Stripe de
    // un solo uso por el monto exacto y se aplica a la sesión, para
    // que el total de la página de pago sea el de la app y el cliente
    // vea su descuento con nombre. Si Stripe rechaza el cupón, el
    // descuento se reparte entre las líneas (proporcional, con el
    // resto en la línea mayor) para que el total siga cuadrando.
    let lines = args.lines.map((line) => ({ ...line }));
    let discounts: { coupon: string }[] | undefined;
    if (args.discountCents > 0) {
      try {
        const coupon = await callStripeTool("stripe_api_write", {
          stripe_api_operation_id: "PostCoupons",
          stripe_context: account.context,
          livemode: account.livemode,
          parameters: {
            amount_off: args.discountCents,
            currency: "cad",
            duration: "once",
            name: args.discountLabel.slice(0, 40),
          },
        });
        if (typeof coupon.id !== "string") {
          throw new Error("Stripe no devolvió el cupón.");
        }
        discounts = [{ coupon: coupon.id }];
      } catch {
        const totalCents = lines.reduce(
          (sum, line) => sum + line.unitAmount * line.quantity,
          0,
        );
        const target = totalCents - args.discountCents;
        if (target > 0) {
          const scaled = lines.map((line) => {
            const lineTotal = line.unitAmount * line.quantity;
            return {
              ...line,
              quantity: 1,
              unitAmount: Math.max(
                1,
                Math.round((lineTotal * target) / totalCents),
              ),
            };
          });
          let scaledTotal = scaled.reduce(
            (sum, line) => sum + line.unitAmount,
            0,
          );
          // La suma escalada tiene que ser EXACTAMENTE el objetivo:
          // antes, un resto negativo grande (muchas líneas con el
          // piso de 1¢ y un objetivo de pocos centavos, p. ej. un
          // pedido casi cubierto por crédito) se DESCARTABA y la
          // página de Stripe cobraba más que el total del pedido
          // (auditoría 2026-12-04). Ahora el exceso se rebaja de
          // las líneas mayores (sin bajar de 1¢) y, si ni así
          // alcanza porque el objetivo es menor que el número de
          // líneas, se retiran las líneas menores (su valor ya es
          // 1¢) hasta cuadrar.
          while (scaledTotal > target) {
            let largestIdx = -1;
            scaled.forEach((line, index) => {
              if (
                line.unitAmount > 1 &&
                (largestIdx === -1 ||
                  line.unitAmount > (scaled[largestIdx]?.unitAmount ?? 0))
              ) {
                largestIdx = index;
              }
            });
            if (largestIdx === -1) break;
            const line = scaled[largestIdx];
            if (!line) break;
            const cut = Math.min(line.unitAmount - 1, scaledTotal - target);
            line.unitAmount -= cut;
            scaledTotal -= cut;
          }
          while (scaledTotal > target && scaled.length > 1) {
            let smallestIdx = 0;
            scaled.forEach((line, index) => {
              if (
                line.unitAmount < (scaled[smallestIdx]?.unitAmount ?? 0)
              ) {
                smallestIdx = index;
              }
            });
            const removed = scaled.splice(smallestIdx, 1)[0];
            if (!removed) break;
            scaledTotal -= removed.unitAmount;
          }
          const remainder = target - scaledTotal;
          if (remainder > 0) {
            let largest = 0;
            scaled.forEach((line, index) => {
              if (line.unitAmount > (scaled[largest]?.unitAmount ?? 0)) {
                largest = index;
              }
            });
            const biggest = scaled[largest];
            if (biggest) biggest.unitAmount += remainder;
          }
          lines = scaled;
        }
      }
    }
    const session = await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostCheckoutSessions",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: {
        mode: "payment",
        locale: args.lang,
        success_url: args.successUrl,
        cancel_url: args.cancelUrl,
        ...(discounts ? { discounts } : {}),
        line_items: lines.map((line) => ({
          quantity: line.quantity,
          price_data: {
            currency: "cad",
            unit_amount: line.unitAmount,
            product_data: { name: line.name },
          },
        })),
        metadata: { app: "el-mariachi-pedidos", order_key: args.orderKey },
        // Con el cliente de su billetera, la página le ofrece sus
        // tarjetas guardadas y la que use queda guardada en su
        // billetera para la próxima (setup_future_usage).
        ...(args.customerId ? { customer: args.customerId } : {}),
        payment_intent_data: {
          ...(args.description ? { description: args.description } : {}),
          metadata: { app: "el-mariachi-pedidos", order_key: args.orderKey },
          ...(args.customerId
            ? { setup_future_usage: "off_session" }
            : {}),
        },
      },
    });
    if (typeof session.id !== "string" || typeof session.url !== "string") {
      throw new Error("Stripe no devolvió la página de pago.");
    }
    return {
      sessionId: session.id,
      url: session.url,
      livemode: account.livemode,
    };
  },

  async deliveryQuote(args) {
    const query = new URLSearchParams({
      format: "jsonv2",
      limit: "1",
      countrycodes: "ca",
      q: args.address,
    });
    let geo: unknown;
    try {
      geo = await fetchJson(GEOCODER_URL + "?" + query.toString(), 12000);
    } catch {
      throw new Error(
        "No se pudo buscar la dirección de entrega. Revisa la dirección e inténtalo de nuevo.",
      );
    }
    const first = Array.isArray(geo) ? geo[0] : undefined;
    const record =
      typeof first === "object" && first !== null
        ? (first as Record<string, unknown>)
        : {};
    const lat = Number(record.lat);
    const lon = Number(record.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(
        "No encontramos esa dirección. Escríbela con número, calle y código postal.",
      );
    }
    if (
      lat < DELIVERY_ZONE.minLat ||
      lat > DELIVERY_ZONE.maxLat ||
      lon < DELIVERY_ZONE.minLon ||
      lon > DELIVERY_ZONE.maxLon
    ) {
      throw new Error(
        "Esa dirección está fuera de la zona de entrega (Montréal y alrededores).",
      );
    }
    let distanceKm: number | null = null;
    try {
      const routeData = (await fetchJson(
        ROUTER_URL +
          "/" +
          args.branchLon +
          "," +
          args.branchLat +
          ";" +
          lon +
          "," +
          lat +
          "?overview=false",
        12000,
      )) as { routes?: { distance?: unknown }[] };
      const meters = routeData.routes?.[0]?.distance;
      if (typeof meters === "number" && Number.isFinite(meters) && meters > 0) {
        distanceKm = meters / 1000;
      }
    } catch {
      distanceKm = null;
    }
    if (distanceKm === null) {
      distanceKm =
        haversineKm(args.branchLat, args.branchLon, lat, lon) * 1.3;
    }
    const roundedKm = Math.round(distanceKm * 100) / 100;
    return {
      distanceKm: roundedKm,
      feeCents: Math.round(roundedKm * 149),
      resolvedAddress:
        typeof record.display_name === "string"
          ? record.display_name.slice(0, 300)
          : "",
    };
  },

  async addressSuggest(args) {
    let data: Record<string, unknown>;
    try {
      data = await placesAutocomplete(args.query);
    } catch {
      // Sin sugerencias no se bloquea nada: el cliente puede escribir la
      // dirección a mano como antes.
      return { suggestions: [] };
    }
    const raw = data.suggestions;
    if (!Array.isArray(raw)) return { suggestions: [] };
    const seen = new Set<string>();
    const suggestions: {
      placeId: string;
      streetAddress: string;
      city: string;
      postalCode: string;
      label: string;
    }[] = [];
    for (const item of raw) {
      if (suggestions.length >= 6) break;
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      const placeId =
        typeof record.place_id === "string" ? record.place_id : "";
      const mainText =
        typeof record.main_text === "string" ? record.main_text.trim() : "";
      const secondaryText =
        typeof record.secondary_text === "string"
          ? record.secondary_text.trim()
          : "";
      const fullText =
        typeof record.text === "string" ? record.text.trim() : "";
      if (!placeId || !mainText) continue;
      if (seen.has(placeId)) continue;
      seen.add(placeId);
      // El texto secundario trae «Ciudad, QC»: la ciudad es la primera parte.
      const city = (secondaryText.split(",")[0] ?? "").trim() || "Montréal";
      suggestions.push({
        placeId,
        streetAddress: mainText.slice(0, 160),
        city,
        // El autocompletado de Google no trae el código postal: se
        // resuelve con addressDetails cuando el cliente elige la suya.
        postalCode: "",
        label: (fullText || mainText + ", " + city).slice(0, 200),
      });
    }
    return { suggestions };
  },

  async addressDetails(args) {
    // Mejor esfuerzo: si Google no responde, se devuelven los campos
    // vacíos y el cliente conserva lo que traía la sugerencia (y puede
    // escribir el código postal a mano).
    const empty = {
      streetAddress: "",
      city: "",
      postalCode: "",
      label: "",
      lat: null,
      lng: null,
    };
    let data: Record<string, unknown>;
    try {
      data = await placesDetails(args.placeId);
    } catch {
      return empty;
    }
    const components = Array.isArray(data.address_components)
      ? data.address_components
      : [];
    const byType = (type: string): string => {
      for (const comp of components) {
        if (typeof comp !== "object" || comp === null) continue;
        const record = comp as Record<string, unknown>;
        const types = Array.isArray(record.types) ? record.types : [];
        if (types.includes(type) && typeof record.long_name === "string") {
          return record.long_name.trim();
        }
      }
      return "";
    };
    const streetNumber = byType("street_number");
    const route = byType("route");
    const streetAddress = (streetNumber + " " + route).trim().slice(0, 160);
    const city = byType("locality") || "Montréal";
    const postalCode =
      typeof data.postal_code === "string"
        ? data.postal_code.trim().toUpperCase().slice(0, 7)
        : "";
    const formatted =
      typeof data.formatted_address === "string"
        ? data.formatted_address.trim()
        : "";
    const lat = Number(data.latitude);
    const lng = Number(data.longitude);
    return {
      streetAddress,
      city,
      postalCode,
      label: formatted.slice(0, 200),
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
    };
  },

  // Geocodifica el domicilio de entrega de un pedido para el mapa
  // del seguimiento del cliente (pin de destino). Mejor esfuerzo con
  // el mismo Nominatim de la cotización: si la dirección no se
  // encuentra o el servicio no responde, devuelve null y el
  // seguimiento muestra el estado y la dirección sin mapa.
  async geocodeAddress(args) {
    const empty: { lat: number | null; lng: number | null } = {
      lat: null,
      lng: null,
    };
    const query = new URLSearchParams({
      format: "jsonv2",
      limit: "1",
      countrycodes: "ca",
      q: args.address,
    });
    let geo: unknown;
    try {
      geo = await fetchJson(GEOCODER_URL + "?" + query.toString(), 12000);
    } catch {
      return empty;
    }
    const first = Array.isArray(geo) ? geo[0] : undefined;
    const record =
      typeof first === "object" && first !== null
        ? (first as Record<string, unknown>)
        : {};
    const lat = Number(record.lat);
    const lon = Number(record.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return empty;
    if (
      lat < DELIVERY_ZONE.minLat ||
      lat > DELIVERY_ZONE.maxLat ||
      lon < DELIVERY_ZONE.minLon ||
      lon > DELIVERY_ZONE.maxLon
    ) {
      return empty;
    }
    return { lat, lng: lon };
  },

  // Manda un SMS por la API REST de Twilio con las credenciales del
  // dueño. Twilio responde 201 con el mensaje creado (sid y status
  // «queued») o un error JSON con code y message (credenciales
  // malas, número que no es de Twilio, destino inválido, cuenta de
  // prueba con destinos no verificados, etc.). Todo eso vuelve como
  // datos, nunca como excepción, para que el pedido siga su curso.
  async authHashPassword(args) {
    const salt = randomBytes(16);
    const derived = scryptSync(args.password, salt, 64);
    return {
      hash:
        "scrypt$" + salt.toString("hex") + "$" + derived.toString("hex"),
    };
  },

  async authVerifyPassword(args) {
    const parts = args.hash.split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return { ok: false };
    const salt = Buffer.from(parts[1] ?? "", "hex");
    const expected = Buffer.from(parts[2] ?? "", "hex");
    if (salt.length === 0 || expected.length === 0) return { ok: false };
    const derived = scryptSync(args.password, salt, expected.length);
    return { ok: timingSafeEqual(derived, expected) };
  },

  async authRandomToken() {
    return { token: randomBytes(32).toString("hex") };
  },

  async authRandomCode() {
    return { code: String(randomInt(0, 1000000)).padStart(6, "0") };
  },

  async authHashValue(args) {
    return {
      hash: createHash("sha256").update(args.value, "utf8").digest("hex"),
    };
  },

  async twilioSendSms(args) {
    const url =
      "https://api.twilio.com/2010-04-01/Accounts/" +
      encodeURIComponent(args.accountSid) +
      "/Messages.json";
    const form = new URLSearchParams({
      To: args.to,
      From: args.fromNumber,
      Body: args.body,
    });
    if (args.mediaUrl) {
      form.set("MediaUrl", args.mediaUrl);
    }
    const authorization =
      "Basic " +
      Buffer.from(args.accountSid + ":" + args.authToken, "utf8").toString(
        "base64",
      );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let response: Response;
    let parsed: unknown;
    try {
      response = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: authorization,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
      });
      parsed = (await response.json().catch(() => null)) as unknown;
    } catch {
      return {
        ok: false,
        messageSid: "",
        status: "",
        error: "Twilio no respondió. Revisa la conexión e inténtalo de nuevo.",
      };
    } finally {
      clearTimeout(timer);
    }
    const record =
      typeof parsed === "object" && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    if (response.ok) {
      return {
        ok: true,
        messageSid: typeof record.sid === "string" ? record.sid : "",
        status: typeof record.status === "string" ? record.status : "",
        error: "",
      };
    }
    const message =
      typeof record.message === "string" && record.message
        ? record.message
        : "Twilio rechazó el mensaje (HTTP " + response.status + ").";
    const code = typeof record.code === "number" ? record.code : null;
    return {
      ok: false,
      messageSid: "",
      status: "",
      error: code != null ? message + " (código " + code + ")" : message,
    };
  },

  async stripeGetCheckout(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const session = await callStripeTool("stripe_api_read", {
      stripe_api_operation_id: "GetCheckoutSessionsSession",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: { id: args.sessionId },
    });
    // El PaymentIntent puede venir como id («pi_…») o expandido
    // como objeto con su id, según la respuesta de Stripe.
    const rawIntent = session.payment_intent;
    const paymentIntentId =
      typeof rawIntent === "string"
        ? rawIntent
        : typeof rawIntent === "object" &&
            rawIntent !== null &&
            typeof (rawIntent as { id?: unknown }).id === "string"
          ? ((rawIntent as { id: string }).id as string)
          : null;
    return {
      status: typeof session.status === "string" ? session.status : "",
      paymentStatus:
        typeof session.payment_status === "string"
          ? session.payment_status
          : "",
      amountTotal:
        typeof session.amount_total === "number" ? session.amount_total : 0,
      paymentIntentId,
    };
  },

  // Expira la sesión de Checkout de un pedido cancelado sin pagar:
  // el enlace que el cliente tenía abierto deja de poder cobrar.
  async stripeExpireCheckout(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const session = await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostCheckoutSessionsSessionExpire",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: { id: args.sessionId },
    });
    return { expired: session.status === "expired" };
  },

  // Reembolso de un cargo: sin monto, Stripe devuelve el total
  // cobrado en ese PaymentIntent; con amountCents devuelve solo ese
  // importe parcial. Si el cargo ya se reembolsó o no existe, Stripe
  // responde con error y el handler lo propaga: quien llama decide
  // (la cancelación NO se completa sin reembolso).
  async stripeRefundPayment(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const parameters: Record<string, unknown> = {
      payment_intent: args.paymentIntentId,
    };
    if (args.amountCents && args.amountCents > 0) {
      parameters.amount = Math.round(args.amountCents);
    }
    const refund = await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostRefunds",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters,
      ...(args.idempotencyKey
        ? { idempotency_key: args.idempotencyKey }
        : {}),
    });
    if (typeof refund.id !== "string") {
      throw new Error("Stripe no devolvió el reembolso.");
    }
    return {
      refundId: refund.id,
      status: typeof refund.status === "string" ? refund.status : "",
    };
  },

  // Crea el cliente de Stripe del perfil (o actualiza el existente
  // con los datos nuevos del perfil). Los datos de contacto ayudan a
  // identificar al cliente en el panel de Stripe; las tarjetas se le
  // adjuntan a este cliente.
  async stripeUpsertCustomer(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const parameters: Record<string, unknown> = {
      metadata: { app: "el-mariachi-pedidos" },
    };
    if (args.name.trim()) parameters.name = args.name.trim();
    if (args.phone.trim()) parameters.phone = args.phone.trim();
    if (args.email && args.email.trim()) {
      parameters.email = args.email.trim();
    }
    const customer = await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: args.customerId
        ? "PostCustomersCustomer"
        : "PostCustomers",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: args.customerId
        ? { id: args.customerId, ...parameters }
        : parameters,
    });
    if (typeof customer.id !== "string") {
      throw new Error("Stripe no devolvió el cliente.");
    }
    return { customerId: customer.id, livemode: account.livemode };
  },

  // Las tarjetas guardadas del cliente, tal como viven en Stripe:
  // esta lista manda sobre la copia local de la billetera.
  async stripeListPaymentMethods(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const list = await callStripeTool("stripe_api_read", {
      stripe_api_operation_id: "GetCustomersCustomerPaymentMethods",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: { id: args.customerId, type: "card", limit: 20 },
    });
    const data = Array.isArray(list.data) ? list.data : [];
    const cards: {
      id: string;
      brand: string;
      last4: string;
      expMonth: number;
      expYear: number;
    }[] = [];
    for (const entry of data) {
      if (typeof entry !== "object" || entry === null) continue;
      const pm = entry as Record<string, unknown>;
      const card =
        typeof pm.card === "object" && pm.card !== null
          ? (pm.card as Record<string, unknown>)
          : {};
      if (typeof pm.id !== "string") continue;
      cards.push({
        id: pm.id,
        brand: typeof card.brand === "string" ? card.brand : "card",
        last4: typeof card.last4 === "string" ? card.last4 : "",
        expMonth: typeof card.exp_month === "number" ? card.exp_month : 0,
        expYear: typeof card.exp_year === "number" ? card.exp_year : 0,
      });
    }
    const customer = await callStripeTool("stripe_api_read", {
      stripe_api_operation_id: "GetCustomersCustomer",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: { id: args.customerId },
    });
    const invoiceSettings =
      typeof customer.invoice_settings === "object" &&
      customer.invoice_settings !== null
        ? (customer.invoice_settings as Record<string, unknown>)
        : {};
    return {
      cards,
      defaultPaymentMethodId:
        typeof invoiceSettings.default_payment_method === "string"
          ? invoiceSettings.default_payment_method
          : null,
      livemode: account.livemode,
    };
  },

  // Página segura de Stripe para GUARDAR una tarjeta sin comprar
  // nada (Checkout en modo setup): el cliente escribe su tarjeta en
  // Stripe, queda adjunta a su cliente y vuelve a la app.
  async stripeCreateSetupCheckout(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const session = await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostCheckoutSessions",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: {
        mode: "setup",
        customer: args.customerId,
        currency: "cad",
        locale: args.lang,
        success_url: args.successUrl,
        cancel_url: args.cancelUrl,
        metadata: { app: "el-mariachi-pedidos", purpose: "wallet" },
      },
    });
    if (typeof session.id !== "string" || typeof session.url !== "string") {
      throw new Error("Stripe no devolvió la página para guardar la tarjeta.");
    }
    return {
      sessionId: session.id,
      url: session.url,
      livemode: account.livemode,
    };
  },

  // El SetupIntent del guardado incrustado de tarjeta: nace sin
  // confirmar, adjunto al cliente de Stripe del perfil; el cliente
  // lo confirma desde el Payment Element de la app y la tarjeta
  // queda guardada para cobros futuros (usage off_session).
  async stripeCreateSetupIntent(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const intent = await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostSetupIntents",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: {
        customer: args.customerId,
        payment_method_types: ["card"],
        usage: "off_session",
        metadata: { app: "el-mariachi-pedidos", purpose: "wallet" },
      },
    });
    if (
      typeof intent.id !== "string" ||
      typeof intent.client_secret !== "string"
    ) {
      throw new Error("Stripe no devolvió el guardado de la tarjeta.");
    }
    return {
      setupIntentId: intent.id,
      clientSecret: intent.client_secret,
      status: typeof intent.status === "string" ? intent.status : "",
      livemode: account.livemode,
    };
  },

  async stripeGetSetupIntent(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const intent = await callStripeTool("stripe_api_read", {
      stripe_api_operation_id: "GetSetupIntentsIntent",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: { id: args.setupIntentId },
    });
    const paymentMethod = intent.payment_method;
    const paymentMethodId =
      typeof paymentMethod === "string"
        ? paymentMethod
        : typeof paymentMethod === "object" && paymentMethod !== null
          ? String(
              (paymentMethod as Record<string, unknown>).id ?? "",
            ) || null
          : null;
    return {
      status: typeof intent.status === "string" ? intent.status : "",
      paymentMethodId,
      customerId:
        typeof intent.customer === "string" ? intent.customer : null,
      livemode: account.livemode,
    };
  },

  async stripeDetachPaymentMethod(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostPaymentMethodsPaymentMethodDetach",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: { id: args.paymentMethodId },
    });
    const doneResponse = { ok: true as const };
    return doneResponse;
  },

  async stripeSetDefaultPaymentMethod(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostCustomersCustomer",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: {
        id: args.customerId,
        invoice_settings: { default_payment_method: args.paymentMethodId },
      },
    });
    const doneResponse = { ok: true as const };
    return doneResponse;
  },

  // Cobro con la tarjeta guardada elegida: PaymentIntent creado y
  // confirmado en la misma llamada, a nombre del cliente de Stripe
  // del perfil. Si el banco pide verificación (3-D Secure), el
  // estado llega "requires_action" con la URL del banco.
  async stripePayWithSavedCard(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const intent = await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostPaymentIntents",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: {
        amount: args.amountCents,
        currency: "cad",
        customer: args.customerId,
        payment_method: args.paymentMethodId,
        confirm: true,
        // Sin página propia a la que volver: si el banco pide
        // verificación, la acción le enseña al cliente el enlace del
        // banco y el seguimiento confirma el pago cuando termina.
        return_url: appUrl() + "/?pago=verificado",
        description: args.description,
        metadata: { app: "el-mariachi-pedidos", order_key: args.orderKey },
      },
    });
    if (typeof intent.id !== "string" || typeof intent.status !== "string") {
      throw new Error("Stripe no devolvió el cobro.");
    }
    let redirectUrl: string | null = null;
    const nextAction =
      typeof intent.next_action === "object" && intent.next_action !== null
        ? (intent.next_action as Record<string, unknown>)
        : {};
    const redirect =
      typeof nextAction.redirect_to_url === "object" &&
      nextAction.redirect_to_url !== null
        ? (nextAction.redirect_to_url as Record<string, unknown>)
        : {};
    if (typeof redirect.url === "string") redirectUrl = redirect.url;
    return {
      paymentIntentId: intent.id,
      status: intent.status,
      redirectUrl,
      livemode: account.livemode,
    };
  },

  // El PaymentIntent del pago incrustado: nace sin confirmar, a
  // nombre del cliente de Stripe del perfil cuando lo hay. La
  // metadata lleva la clave del pedido: el webhook de Stripe
  // (payment_intent.succeeded) encuentra el pedido por ella, igual
  // que con los pagos de Checkout y de tarjeta guardada.
  async stripeCreatePaymentIntent(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const intent = await callStripeTool("stripe_api_write", {
      stripe_api_operation_id: "PostPaymentIntents",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: {
        amount: args.amountCents,
        currency: "cad",
        // Tarjeta y billeteras (Apple Pay / Google Pay) según lo
        // que la cuenta y el teléfono del cliente permitan: el
        // Payment Element los muestra dentro del mismo formulario.
        automatic_payment_methods: { enabled: true },
        description: args.description,
        metadata: { app: "el-mariachi-pedidos", order_key: args.orderKey },
        ...(args.customerId ? { customer: args.customerId } : {}),
        // Solo con cliente y con su permiso expreso en el pago: la
        // tarjeta que use queda guardada en su billetera.
        ...(args.customerId && args.saveCard
          ? { setup_future_usage: "off_session" }
          : {}),
      },
    });
    if (
      typeof intent.id !== "string" ||
      typeof intent.client_secret !== "string"
    ) {
      throw new Error("Stripe no devolvió el pago.");
    }
    return {
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      status: typeof intent.status === "string" ? intent.status : "",
      livemode: account.livemode,
    };
  },

  async stripeGetPaymentIntent(args) {
    const account = await resolveAccount();
    if (!account) {
      throw new Error("La cuenta de Stripe no está conectada.");
    }
    const intent = await callStripeTool("stripe_api_read", {
      stripe_api_operation_id: "GetPaymentIntentsIntent",
      stripe_context: account.context,
      livemode: account.livemode,
      parameters: { id: args.paymentIntentId },
    });
    return {
      status: typeof intent.status === "string" ? intent.status : "",
      amountReceived:
        typeof intent.amount_received === "number"
          ? intent.amount_received
          : 0,
      amount: typeof intent.amount === "number" ? intent.amount : 0,
      clientSecret:
        typeof intent.client_secret === "string"
          ? intent.client_secret
          : null,
    };
  },

  // Dibuja el PDF del reporte de ventas (carta horizontal): título y
  // periodo, resumen con el desglose de impuestos, tablas por
  // sucursal y por día, y la lista de pedidos con su propio desglose.
  // Los montos llegan ya sumados desde la acción; aquí solo se
  // presentan. Devuelve el PDF en base64.
  async renderSalesReportPdf(args) {
    const report = args.report;
    const totals = report.totals;
    const pt = (key: string, vars?: Record<string, string | number>) =>
      pdfText(args.lang, key, vars);
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const PAGE_W = 792;
    const PAGE_H = 612;
    const MARGIN = 44;
    const RIGHT = PAGE_W - MARGIN;
    const BOTTOM = MARGIN + 24;
    const INK: PdfColor = rgb(0.08, 0.08, 0.08);
    const DIM: PdfColor = rgb(0.4, 0.4, 0.4);
    const LINE: PdfColor = rgb(0.82, 0.82, 0.82);
    const GREEN: PdfColor = rgb(0.024, 0.757, 0.404);

    let page = doc.addPage([PAGE_W, PAGE_H]);
    let y = PAGE_H - MARGIN;

    const addPage = () => {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
    };
    const ensure = (space: number) => {
      if (y - space < BOTTOM) addPage();
    };
    const drawText = (
      value: string,
      x: number,
      size: number,
      f: PDFFont,
      color: PdfColor,
    ) => {
      page.drawText(value, { x, y, size, font: f, color });
    };
    const drawRight = (
      value: string,
      rightX: number,
      size: number,
      f: PDFFont,
      color: PdfColor,
    ) => {
      page.drawText(value, {
        x: rightX - f.widthOfTextAtSize(value, size),
        y,
        size,
        font: f,
        color,
      });
    };
    const drawRule = (atY: number, color: PdfColor = LINE) => {
      page.drawLine({
        start: { x: MARGIN, y: atY },
        end: { x: RIGHT, y: atY },
        thickness: 0.7,
        color,
      });
    };
    const section = (title: string) => {
      ensure(36);
      drawText(title, MARGIN, 13, bold, INK);
      y -= 8;
      drawRule(y);
      y -= 17;
    };

    // Encabezado del documento.
    drawText(pt("title"), MARGIN, 21, bold, INK);
    y -= 18;
    drawText(
      "Pozoleria El Mariachi · Montréal, Québec",
      MARGIN,
      10.5,
      font,
      DIM,
    );
    y -= 25;
    drawText(report.label, MARGIN, 13.5, bold, INK);
    y -= 15;
    const periodLine =
      report.startDate === report.endDate
        ? pt("dayLine", { date: report.startDate })
        : pt("rangeLine", { start: report.startDate, end: report.endDate });
    drawText(
      periodLine + pt("generated", { label: args.generatedLabel }),
      MARGIN,
      9.5,
      font,
      DIM,
    );
    y -= 10;
    drawRule(y, GREEN);
    y -= 24;

    // Resumen del periodo con el desglose de impuestos.
    section(pt("summary"));
    const summaryRow = (
      label: string,
      value: string,
      dim = false,
    ) => {
      ensure(15);
      drawText(label, MARGIN, 9.5, font, dim ? DIM : INK);
      drawRight(value, RIGHT, 9.5, font, INK);
      y -= 15;
    };
    summaryRow(pt("ordersInPeriod"), String(totals.orderCount));
    summaryRow(pt("salesSubtotal"), formatPdfMoney(totals.subtotal));
    if (totals.discounts > 0) {
      summaryRow(pt("discounts"), formatPdfMoney(-totals.discounts));
    }
    summaryRow(pt("deliveryFees"), formatPdfMoney(totals.deliveryFees));
    summaryRow(
      pt("taxBase"),
      formatPdfMoney(totals.subtotal - totals.discounts + totals.deliveryFees),
    );
    summaryRow(pt("tps"), formatPdfMoney(totals.tps));
    summaryRow(pt("tvq"), formatPdfMoney(totals.tvq));
    summaryRow(pt("taxTotal"), formatPdfMoney(totals.tps + totals.tvq));
    summaryRow(pt("tips"), formatPdfMoney(totals.tips));
    // Reembolsos parciales por artículo no disponible: dinero que se
    // devolvió DESPUÉS de la venta (no cambia el total cobrado; se
    // anota para que el contador lo vea junto a los impuestos).
    const itemRefundsTotal = report.orders.reduce(
      (sum, order) => sum + (order.itemRefunds ?? 0),
      0,
    );
    if (itemRefundsTotal > 0) {
      summaryRow(pt("itemRefunds"), formatPdfMoney(-itemRefundsTotal));
    }
    // Diferencias de precio de cambios aceptados: lo devuelto al
    // cliente porque eligió una alternativa más barata, y lo que la
    // casa absorbió cuando eligió una más cara (costo asumido, no
    // devolución). Cada una en su propia fila, sin tocar el total.
    const swapDiffRefundsTotal = report.orders.reduce(
      (sum, order) => sum + (order.swapDiffRefunds ?? 0),
      0,
    );
    if (swapDiffRefundsTotal > 0) {
      summaryRow(pt("swapDiffRefunds"), formatPdfMoney(-swapDiffRefundsTotal));
    }
    const swapAbsorbedTotal = report.orders.reduce(
      (sum, order) => sum + (order.swapAbsorbed ?? 0),
      0,
    );
    if (swapAbsorbedTotal > 0) {
      summaryRow(pt("swapAbsorbed"), formatPdfMoney(-swapAbsorbedTotal));
    }
    // Crédito Mariachi: lo que los clientes pagaron con su crédito
    // (el total del periodo es lo cobrado en dinero: el crédito va
    // en su propia fila, en negativo como los descuentos) y lo que
    // ganaron al completarse sus pedidos (cifra informativa: es
    // crédito que volverá como descuento, no dinero cobrado).
    const creditUsedTotal = report.orders.reduce(
      (sum, order) => sum + (order.creditUsed ?? 0),
      0,
    );
    if (creditUsedTotal > 0) {
      summaryRow(pt("creditUsed"), formatPdfMoney(-creditUsedTotal));
    }
    const creditEarnedTotal = report.orders.reduce(
      (sum, order) => sum + (order.creditEarned ?? 0),
      0,
    );
    if (creditEarnedTotal > 0) {
      summaryRow(pt("creditEarned"), formatPdfMoney(creditEarnedTotal), true);
    }
    ensure(19);
    drawRule(y + 11);
    drawText(pt("periodTotal"), MARGIN, 10.5, bold, INK);
    drawRight(formatPdfMoney(totals.total), RIGHT, 10.5, bold, INK);
    y -= 20;
    summaryRow(
      pt("paidOnline", { n: report.paidOnlineCount }),
      formatPdfMoney(report.paidOnlineTotal),
      true,
    );
    summaryRow(
      pt("payAtPickup", { n: report.payAtPickupCount }),
      formatPdfMoney(report.payAtPickupTotal),
      true,
    );
    ensure(14);
    drawText(
      pt("pickupDeliveryCounts", {
        p: report.pickupCount,
        d: report.deliveryCount,
      }),
      MARGIN,
      9,
      font,
      DIM,
    );
    if ((report.salaCount ?? 0) > 0) {
      // Los «Comer aquí» van en su propia línea: ya no se esconden
      // dentro del conteo de recogida (auditoría 2026-12-04).
      y -= 12;
      drawText(
        pt("salaCountLine", { s: report.salaCount ?? 0 }),
        MARGIN,
        9,
        font,
        DIM,
      );
      y -= 10;
    } else {
      y -= 22;
    }

    // Tablas con columnas de montos: encabezado con regla, filas y
    // fila de total; el encabezado se repite si la tabla salta de
    // página.
    type PdfCol = { label: string; x: number; align: "left" | "right" };
    const tableHeader = (cols: PdfCol[]) => {
      for (const col of cols) {
        if (col.align === "right") drawRight(col.label, col.x, 8.5, bold, DIM);
        else drawText(col.label, col.x, 8.5, bold, DIM);
      }
      y -= 5;
      drawRule(y);
      y -= 14;
    };
    const tableRow = (cols: PdfCol[], values: string[], rowBold = false) => {
      const f = rowBold ? bold : font;
      cols.forEach((col, index) => {
        const value = values[index] ?? "";
        if (col.align === "right") drawRight(value, col.x, 8.5, f, INK);
        else drawText(value, col.x, 8.5, f, INK);
      });
      y -= 13;
    };
    const drawTable = (
      cols: PdfCol[],
      rows: string[][],
      totalRow: string[],
    ) => {
      ensure(32);
      tableHeader(cols);
      for (const row of rows) {
        if (y - 13 < BOTTOM) {
          addPage();
          tableHeader(cols);
        }
        tableRow(cols, row);
      }
      if (y - 16 < BOTTOM) {
        addPage();
        tableHeader(cols);
      }
      drawRule(y + 10);
      tableRow(cols, totalRow, true);
      y -= 8;
    };

    const totalsCols = (firstLabel: string): PdfCol[] => [
      { label: firstLabel, x: MARGIN, align: "left" },
      { label: pt("colOrders"), x: 330, align: "right" },
      { label: pt("colSales"), x: 420, align: "right" },
      { label: pt("colDelivery"), x: 490, align: "right" },
      { label: pt("colTps"), x: 552, align: "right" },
      { label: pt("colTvq"), x: 618, align: "right" },
      { label: pt("colTips"), x: 684, align: "right" },
      { label: pt("colTotal"), x: RIGHT, align: "right" },
    ];
    const totalsValues = (label: string, t: PdfReportTotals): string[] => [
      label,
      String(t.orderCount),
      formatPdfMoney(t.subtotal),
      formatPdfMoney(t.deliveryFees),
      formatPdfMoney(t.tps),
      formatPdfMoney(t.tvq),
      formatPdfMoney(t.tips),
      formatPdfMoney(t.total),
    ];

    section(pt("byBranch"));
    drawTable(
      totalsCols(pt("colBranch")),
      report.branches.map((branchRow) =>
        totalsValues(shortPdfBranchName(branchRow.branch), branchRow),
      ),
      totalsValues(pt("colTotal"), totals),
    );

    section(pt("byDay"));
    drawTable(
      totalsCols(pt("colDate")),
      report.days.map((dayRow) => totalsValues(dayRow.label, dayRow)),
      totalsValues(pt("colTotal"), totals),
    );

    section(pt("ordersSection"));
    const orderCols: PdfCol[] = [
      { label: "#", x: MARGIN, align: "left" },
      { label: pt("colDate"), x: 78, align: "left" },
      { label: pt("colTime"), x: 140, align: "left" },
      { label: pt("colBranch"), x: 180, align: "left" },
      { label: pt("colType"), x: 264, align: "left" },
      { label: pt("colPayment"), x: 330, align: "left" },
      { label: pt("colSubtotal"), x: 428, align: "right" },
      { label: pt("colDiscount"), x: 478, align: "right" },
      { label: pt("colDeliveryFee"), x: 526, align: "right" },
      { label: pt("colTps"), x: 574, align: "right" },
      { label: pt("colTvq"), x: 624, align: "right" },
      { label: pt("colTip"), x: 682, align: "right" },
      { label: pt("colTotal"), x: RIGHT, align: "right" },
    ];
    if (report.orders.length === 0) {
      ensure(15);
      drawText(pt("noOrders"), MARGIN, 9.5, font, DIM);
      y -= 15;
    } else {
      drawTable(
        orderCols,
        report.orders.map((order) => [
          "#" + order.id,
          order.date,
          order.time,
          shortPdfBranchName(order.branch),
          order.fulfillment === "entrega"
            ? pt("delivery")
            : order.fulfillment === "sala"
              ? pt("dineIn")
              : pt("pickup"),
          order.paymentStatus === "pagado"
            ? order.cancelled
              ? pt("cancelledKept")
              : pt("online")
            : pt("atPickup"),
          formatPdfMoney(order.subtotal),
          formatPdfMoney(-order.discount),
          formatPdfMoney(order.deliveryFee),
          formatPdfMoney(order.tps),
          formatPdfMoney(order.tvq),
          formatPdfMoney(order.tip),
          formatPdfMoney(order.total),
        ]),
        [
          pt("colTotal"),
          "",
          "",
          pt("ordersCount", { n: totals.orderCount }),
          "",
          "",
          formatPdfMoney(totals.subtotal),
          formatPdfMoney(-totals.discounts),
          formatPdfMoney(totals.deliveryFees),
          formatPdfMoney(totals.tps),
          formatPdfMoney(totals.tvq),
          formatPdfMoney(totals.tips),
          formatPdfMoney(totals.total),
        ],
      );
    }

    // Notas de contabilidad al final del documento.
    y -= 4;
    ensure(52);
    drawText(pt("notesTitle"), MARGIN, 10.5, bold, INK);
    y -= 14;
    const notes = [pt("note1"), pt("note2"), pt("note3")];
    for (const note of notes) {
      ensure(12);
      drawText(note, MARGIN, 8.5, font, DIM);
      y -= 12;
    }

    // Pie de página con numeración en todas las páginas.
    const pages = doc.getPages();
    const footerLeft = pt("footer");
    pages.forEach((pdfPage, index) => {
      pdfPage.drawText(footerLeft, {
        x: MARGIN,
        y: 24,
        size: 8,
        font,
        color: DIM,
      });
      const pageLabel = pt("page", { n: index + 1, total: pages.length });
      pdfPage.drawText(pageLabel, {
        x: RIGHT - font.widthOfTextAtSize(pageLabel, 8),
        y: 24,
        size: 8,
        font,
        color: DIM,
      });
    });

    const bytes = await doc.save();
    return { base64: Buffer.from(bytes).toString("base64") };
  },

  // Dibuja las tarjetas imprimibles de un lote de publicidad
  // impresa: páginas tamaño carta en vertical con 8 tarjetas por
  // página (2 columnas × 4 filas), separadas para poder recortarlas.
  // Cada tarjeta: «EL MARIACHI» en negrita, la frase del lote, el
  // código único grande y la línea «Pide en: …», más el vencimiento
  // cuando el lote lo tiene.
  async renderPromoCardsPdf(args) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const PAGE_W = 612;
    const PAGE_H = 792;
    const MARGIN = 36;
    const GAP = 12;
    const COLS = 2;
    const ROWS = 4;
    const CARD_W = (PAGE_W - MARGIN * 2 - GAP * (COLS - 1)) / COLS;
    const CARD_H = (PAGE_H - MARGIN * 2 - GAP * (ROWS - 1)) / ROWS;
    const INK: PdfColor = rgb(0.08, 0.08, 0.08);
    const DIM: PdfColor = rgb(0.4, 0.4, 0.4);
    const BORDER: PdfColor = rgb(0.78, 0.78, 0.78);
    const BRAND: PdfColor = rgb(0.639, 0.086, 0.129);

    const centered = (
      page: ReturnType<typeof doc.addPage>,
      value: string,
      cx: number,
      y: number,
      size: number,
      f: PDFFont,
      color: PdfColor,
    ) => {
      page.drawText(value, {
        x: cx - f.widthOfTextAtSize(value, size) / 2,
        y,
        size,
        font: f,
        color,
      });
    };
    // Parte un texto en líneas que quepan en el ancho dado.
    const wrap = (value: string, f: PDFFont, size: number, maxW: number) => {
      const words = value.split(/\s+/).filter(Boolean);
      const lines: string[] = [];
      let current = "";
      for (const word of words) {
        const next = current ? current + " " + word : word;
        if (f.widthOfTextAtSize(next, size) <= maxW || !current) {
          current = next;
        } else {
          lines.push(current);
          current = word;
        }
      }
      if (current) lines.push(current);
      return lines;
    };

    let page: ReturnType<typeof doc.addPage> | null = null;
    args.codes.forEach((code, index) => {
      const slot = index % (COLS * ROWS);
      if (slot === 0 || !page) {
        page = doc.addPage([PAGE_W, PAGE_H]);
      }
      const col = slot % COLS;
      const row = Math.floor(slot / COLS);
      const x = MARGIN + col * (CARD_W + GAP);
      // pdf-lib dibuja desde abajo: la fila 0 va arriba de la página.
      const top = PAGE_H - MARGIN - row * (CARD_H + GAP);
      const yBottom = top - CARD_H;
      const cx = x + CARD_W / 2;
      page.drawRectangle({
        x,
        y: yBottom,
        width: CARD_W,
        height: CARD_H,
        borderColor: BORDER,
        borderWidth: 0.8,
      });
      // Banda superior de marca.
      page.drawRectangle({
        x,
        y: top - 6,
        width: CARD_W,
        height: 6,
        color: BRAND,
      });
      let ty = top - 34;
      centered(page, "EL MARIACHI", cx, ty, 15, bold, INK);
      ty -= 24;
      const textLines = wrap(args.cardText, font, 11, CARD_W - 28).slice(0, 3);
      for (const line of textLines) {
        centered(page, line, cx, ty, 11, font, DIM);
        ty -= 14;
      }
      ty -= 10;
      centered(page, code, cx, ty, 21, bold, BRAND);
      ty -= 26;
      centered(page, args.siteLine, cx, ty, 9.5, font, DIM);
      if (args.validUntil) {
        ty -= 14;
        centered(page, args.validUntil, cx, ty, 9, font, DIM);
      }
    });

    const bytes = await doc.save();
    return { base64: Buffer.from(bytes).toString("base64") };
  },

  // Comisión real de Stripe de un cobro (relevé mensual): del
  // PaymentIntent (directo o a través de su sesión de Checkout) se
  // llega al cargo y a su transacción de balance, cuyo `fee` es la
  // comisión que Stripe cobró. Cualquier problema (sin clave, cobro
  // sin transacción, error de red) devuelve null: el relevé muestra
  // la comisión solo cuando es real, nunca una estimación.
  async stripeGetChargeFee(args) {
    const stripe = getStripeOrNull();
    if (!stripe) return { feeCents: null };
    try {
      let paymentIntentId = args.paymentIntentId;
      if (!paymentIntentId && args.sessionId) {
        const session = await stripe.checkout.sessions.retrieve(
          args.sessionId,
        );
        const raw = session.payment_intent;
        paymentIntentId =
          typeof raw === "string"
            ? raw
            : raw && typeof raw === "object"
              ? (raw as { id?: string }).id ?? null
              : null;
      }
      if (!paymentIntentId) return { feeCents: null };
      const intent = await stripe.paymentIntents.retrieve(
        paymentIntentId,
        { expand: ["latest_charge.balance_transaction"] },
      );
      const charge = intent.latest_charge;
      if (!charge || typeof charge === "string") return { feeCents: null };
      const balanceTransaction = charge.balance_transaction;
      if (!balanceTransaction || typeof balanceTransaction === "string") {
        return { feeCents: null };
      }
      const fee = (balanceTransaction as { fee?: unknown }).fee;
      return {
        feeCents:
          typeof fee === "number" && Number.isFinite(fee) && fee >= 0
            ? Math.round(fee)
            : null,
      };
    } catch (error) {
      console.error(
        "[releve] No se pudo recuperar la comisión de Stripe:",
        error instanceof Error ? error.message : error,
      );
      return { feeCents: null };
    }
  },

  // Dibuja el relevé mensual (en francés) de una sucursal o del
  // consolidado: misma familia visual que el reporte de ventas
  // (carta horizontal, Helvetica, regla verde de marca), con las
  // líneas estilo Uber Eats y la tabla día por día. Las cifras
  // llegan sumadas desde la acción; aquí solo se dibuja.
  async renderMonthlyStatementPdf(args) {
    const figures = args.figures;
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const PAGE_W = 792;
    const PAGE_H = 612;
    const MARGIN = 44;
    const RIGHT = PAGE_W - MARGIN;
    const BOTTOM = MARGIN + 30;
    const INK: PdfColor = rgb(0.08, 0.08, 0.08);
    const DIM: PdfColor = rgb(0.4, 0.4, 0.4);
    const LINE: PdfColor = rgb(0.82, 0.82, 0.82);
    const GREEN: PdfColor = rgb(0.024, 0.757, 0.404);

    const pages: ReturnType<typeof doc.addPage>[] = [];
    let page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    let y = PAGE_H - MARGIN;

    const addPage = () => {
      page = doc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      y = PAGE_H - MARGIN;
    };
    const ensure = (space: number) => {
      if (y - space < BOTTOM) addPage();
    };
    const drawText = (
      value: string,
      x: number,
      size: number,
      f: PDFFont,
      color: PdfColor,
    ) => {
      page.drawText(value, { x, y, size, font: f, color });
    };
    const drawRight = (
      value: string,
      rightX: number,
      size: number,
      f: PDFFont,
      color: PdfColor,
    ) => {
      page.drawText(value, {
        x: rightX - f.widthOfTextAtSize(value, size),
        y,
        size,
        font: f,
        color,
      });
    };
    const drawRule = (atY: number, color: PdfColor = LINE) => {
      page.drawLine({
        start: { x: MARGIN, y: atY },
        end: { x: RIGHT, y: atY },
        thickness: 0.7,
        color,
      });
    };
    const section = (title: string) => {
      ensure(36);
      drawText(title, MARGIN, 13, bold, INK);
      y -= 8;
      drawRule(y);
      y -= 17;
    };
    const row = (
      label: string,
      value: string,
      opts: { dim?: boolean; bold?: boolean; indent?: boolean } = {},
    ) => {
      ensure(15);
      drawText(
        label,
        MARGIN + (opts.indent ? 16 : 0),
        9.5,
        opts.bold ? bold : font,
        opts.dim ? DIM : INK,
      );
      drawRight(value, RIGHT, 9.5, opts.bold ? bold : font, INK);
      y -= 15;
    };
    const money = (cents: number) => formatPdfMoney(cents);

    // Encabezado del documento, como el relevé de Uber: comercio,
    // dirección, número de relevé y periodo.
    drawText("Récapitulatif mensuel", MARGIN, 21, bold, INK);
    y -= 18;
    drawText(args.branchTitle, MARGIN, 11.5, bold, INK);
    y -= 14;
    drawText(args.branchAddressLine, MARGIN, 10, font, DIM);
    y -= 14;
    drawText(
      "Numéro de relevé : " + args.statementNumber,
      MARGIN,
      10,
      font,
      DIM,
    );
    y -= 14;
    drawText("Période : " + args.periodLabel, MARGIN, 10, font, DIM);
    y -= 14;
    drawText("Généré le " + args.generatedLabel, MARGIN, 10, font, DIM);
    y -= 10;
    drawRule(y, GREEN);
    y -= 24;

    // Las líneas del mes.
    section("Résumé du mois");
    row("Ventes brutes", money(figures.ventesBrutes), { bold: true });
    row(
      "Ventes (" + figures.orderCount + " commandes)",
      money(figures.ventes),
      { indent: true },
    );
    row("TPS (5 %)", money(figures.tps), { indent: true });
    row("TVQ (9,975 %)", money(figures.tvq), { indent: true });
    row("Pourboires", money(figures.pourboires), { indent: true });
    row(
      "Livraison facturée aux clients",
      money(figures.livraisonFacturee),
      { indent: true },
    );
    if (figures.creditUtilise > 0) {
      row(
        "Crédit Mariachi utilisé",
        money(-figures.creditUtilise),
        { indent: true },
      );
    }
    y -= 4;
    // Mariachi Market (fusión del carrito): la separación
    // restaurante / Market del mes, solo cuando hubo ventas del
    // Market. Las cifras de arriba INCLUYEN las dos partes; aquí
    // se reparte cada una (la del restaurante es la resta).
    if ((figures.marketCommandes ?? 0) > 0) {
      section("Répartition restaurant / Mariachi Market");
      row(
        "Ventes — restaurant",
        money(figures.ventes - ((figures.marketVentes ?? 0) - (figures.marketRemises ?? 0))),
        { indent: true },
      );
      row(
        "Ventes — Mariachi Market (" +
          figures.marketCommandes +
          " commandes)",
        money((figures.marketVentes ?? 0) - (figures.marketRemises ?? 0)),
        { indent: true },
      );
      if ((figures.marketRemises ?? 0) > 0) {
        row("Remises — Mariachi Market", money(-figures.marketRemises), { indent: true });
        row("Remises — restaurant", money(-(figures.remisesCoupons + figures.remisesBienvenue + figures.remisesAutres - figures.marketRemises)), { indent: true });
      }
      if ((figures.marketCreditUtilise ?? 0) > 0) {
        row("Crédit utilisé sur les produits — Mariachi Market", money(-figures.marketCreditUtilise), { indent: true });
        row("Crédit utilisé sur les produits — restaurant", money(-Math.max(0, figures.creditUtiliseProduits - figures.marketCreditUtilise)), { indent: true });
      }
      if ((figures.marketCreditGagne ?? 0) > 0) {
        row("Crédit gagné — Mariachi Market (informatif)", money(figures.marketCreditGagne), { indent: true, dim: true });
        row("Crédit gagné — restaurant (informatif)", money(figures.creditGagne - figures.marketCreditGagne), { indent: true, dim: true });
      }
      row("TPS — restaurant", money(figures.tps - (figures.marketTps ?? 0)), {
        indent: true,
      });
      row("TPS — Mariachi Market", money(figures.marketTps ?? 0), {
        indent: true,
      });
      row("TVQ — restaurant", money(figures.tvq - (figures.marketTvq ?? 0)), {
        indent: true,
      });
      row("TVQ — Mariachi Market", money(figures.marketTvq ?? 0), {
        indent: true,
      });
      y -= 4;
    }
    section("Remises");
    row("Codes promotionnels", money(-figures.remisesCoupons), {
      indent: true,
    });
    row("Bienvenue 30 % (premier achat)", money(-figures.remisesBienvenue), {
      indent: true,
    });
    if (figures.remisesAutres > 0) {
      row("Autres remises", money(-figures.remisesAutres), { indent: true });
    }
    if (figures.creditGagne > 0) {
      row(
        "Crédit Mariachi gagné par les clients (informatif)",
        money(figures.creditGagne),
        { indent: true, dim: true },
      );
    }
    y -= 4;
    section("Remboursements");
    row("Remboursements pour article non disponible", money(-figures.remboursementsArticles), {
      indent: true,
    });
    row("Remboursements de différence (changements)", money(-figures.remboursementsDifferences), {
      indent: true,
    });
    row(
      "Remboursements complets (" +
        figures.remboursementsCompletsCount +
        " commandes annulées)",
      money(-figures.remboursementsComplets),
      { indent: true },
    );
    if (figures.differencesAbsorbees > 0) {
      row(
        "Différences absorbées par la maison (informatif)",
        money(figures.differencesAbsorbees),
        { indent: true, dim: true },
      );
    }
    // Traspaso informativo (formato v2): lo que los clientes
    // pagaron de entrega Exprés — ya está dentro de la livraison
    // facturée — se muestra solo para cruzarlo con la factura que
    // Uber Direct le expide a la casa. No se deduce de nada y la
    // comisión de Stripe ya no aparece en el documento.
    if (figures.livraisonExpresFacturee > 0) {
      y -= 4;
      section("Informations");
      row(
        "Livraison Exprés refacturée par Uber Direct (facture distincte)",
        money(figures.livraisonExpresFacturee),
        { indent: true, dim: true },
      );
    }
    ensure(22);
    drawRule(y + 11);
    drawText("TOTAL NET", MARGIN, 11.5, bold, INK);
    drawRight(money(figures.totalNet), RIGHT, 11.5, bold, INK);
    y -= 26;

    // Tabla día por día: fecha, commandes, ventes brutes, total net.
    section("Détail par jour");
    const colDate = MARGIN;
    const colCommandes = MARGIN + 300;
    const colBrutes = MARGIN + 470;
    const tableHeader = () => {
      ensure(30);
      drawText("Date", colDate, 9, bold, DIM);
      drawRight("Commandes", colCommandes + 70, 9, bold, DIM);
      drawRight("Ventes brutes", colBrutes + 110, 9, bold, DIM);
      drawRight("Total net", RIGHT, 9, bold, DIM);
      y -= 7;
      drawRule(y);
      y -= 15;
    };
    tableHeader();
    for (const day of args.days) {
      if (y - 15 < BOTTOM) {
        addPage();
        tableHeader();
      }
      drawText(day.label, colDate, 9.5, font, INK);
      drawRight(String(day.commandes), colCommandes + 70, 9.5, font, INK);
      drawRight(money(day.brutes), colBrutes + 110, 9.5, font, INK);
      drawRight(money(day.net), RIGHT, 9.5, font, INK);
      y -= 15;
    }
    ensure(19);
    drawRule(y + 11);
    drawText("Total du mois", MARGIN, 10, bold, INK);
    drawRight(String(figures.orderCount), colCommandes + 70, 10, bold, INK);
    drawRight(money(figures.ventesBrutes), colBrutes + 110, 10, bold, INK);
    drawRight(money(figures.totalNet), RIGHT, 10, bold, INK);
    y -= 24;

    // Notas de definición (llegan formadas desde la acción).
    if (args.notes.length > 0) {
      section("Notes");
      const wrapNote = (value: string): string[] => {
        const words = value.split(/\s+/);
        const lines: string[] = [];
        let current = "";
        for (const word of words) {
          const next = current ? current + " " + word : word;
          if (font.widthOfTextAtSize(next, 9) > RIGHT - MARGIN) {
            if (current) lines.push(current);
            current = word;
          } else {
            current = next;
          }
        }
        if (current) lines.push(current);
        return lines;
      };
      for (const note of args.notes) {
        for (const line of wrapNote(note)) {
          ensure(13);
          drawText(line, MARGIN, 9, font, DIM);
          y -= 13;
        }
        y -= 5;
      }
    }

    // Pie de página en todas las páginas.
    const footer =
      args.restaurantName +
      " · Relevé mensuel " +
      args.statementNumber +
      " · Montants en dollars canadiens (CAD)";
    pages.forEach((pg, index) => {
      pg.drawText(footer, {
        x: MARGIN,
        y: 20,
        size: 8,
        font,
        color: DIM,
      });
      const pageLabel =
        "Page " + (index + 1) + " sur " + pages.length;
      pg.drawText(pageLabel, {
        x: RIGHT - font.widthOfTextAtSize(pageLabel, 8),
        y: 20,
        size: 8,
        font,
        color: DIM,
      });
    });

    const bytes = await doc.save();
    return { base64: Buffer.from(bytes).toString("base64") };
  },

  // Liquidación de un cobro para el cierre mensual: cargo,
  // comisión real y fecha del cargo. El cierre la usa para
  // cachear la comisión en el pedido y para vincular el cobro
  // con su transferencia (por el id del cargo). Null en todo si
  // no se puede resolver: nunca se estima una comisión.
  async stripeGetChargeSettlement(args) {
    const stripe = getStripeOrNull();
    if (!stripe) {
      return { feeCents: null, chargeId: null, chargeCreatedTs: null };
    }
    try {
      let paymentIntentId = args.paymentIntentId;
      if (!paymentIntentId && args.sessionId) {
        const session = await stripe.checkout.sessions.retrieve(
          args.sessionId,
        );
        const raw = session.payment_intent;
        paymentIntentId =
          typeof raw === "string"
            ? raw
            : raw && typeof raw === "object"
              ? (raw as { id?: string }).id ?? null
              : null;
      }
      if (!paymentIntentId) {
        return { feeCents: null, chargeId: null, chargeCreatedTs: null };
      }
      const intent = await stripe.paymentIntents.retrieve(
        paymentIntentId,
        { expand: ["latest_charge.balance_transaction"] },
      );
      const charge = intent.latest_charge;
      if (!charge || typeof charge === "string") {
        return { feeCents: null, chargeId: null, chargeCreatedTs: null };
      }
      const balanceTransaction = charge.balance_transaction;
      const fee =
        balanceTransaction && typeof balanceTransaction !== "string"
          ? (balanceTransaction as { fee?: unknown }).fee
          : null;
      return {
        feeCents:
          typeof fee === "number" && Number.isFinite(fee) && fee >= 0
            ? Math.round(fee)
            : null,
        chargeId: charge.id,
        chargeCreatedTs:
          typeof charge.created === "number" ? charge.created : null,
      };
    } catch (error) {
      console.error(
        "[cierre] No se pudo recuperar la liquidación de Stripe:",
        error instanceof Error ? error.message : error,
      );
      return { feeCents: null, chargeId: null, chargeCreatedTs: null };
    }
  },

  // Transferencias de Stripe de una ventana con sus
  // transacciones de balance: con ellas el cierre vincula cada
  // cobro y reembolso con la transferencia que lo movió y sabe
  // cuánto se envió y cuándo llegaría al banco. Sin clave o con
  // error, available = false y el cierre lo dice («Non
  // disponible») en vez de inventar movimientos.
  async stripeListPayouts(args) {
    const stripe = getStripeOrNull();
    if (!stripe) return { available: false, payouts: [] };
    try {
      const payouts: {
        id: string;
        amountCents: number;
        status: string;
        createdTs: number;
        arrivalTs: number;
        transactions: {
          id: string;
          type: string;
          sourceId: string | null;
          chargeId: string | null;
          amountCents: number;
          feeCents: number;
          netCents: number;
          createdTs: number;
        }[];
      }[] = [];
      const list = await stripe.payouts.list({
        created: { gte: args.startTs, lte: args.endTs },
        limit: 100,
      });
      for (const payout of list.data) {
        const transactions: (typeof payouts)[number]["transactions"] = [];
        const txList = await stripe.balanceTransactions.list({
          payout: payout.id,
          limit: 100,
        });
        for (const tx of txList.data) {
          const sourceId =
            typeof tx.source === "string"
              ? tx.source
              : tx.source && typeof tx.source === "object"
                ? (tx.source as { id?: string }).id ?? null
                : null;
          // El cargo detrás del movimiento: para cobros es el
          // propio origen; para reembolsos hay que abrir el
          // reembolso (su origen es el id del reembolso, no el
          // del cargo) para poder ligarlo a su pedido.
          let chargeId: string | null = null;
          if (tx.type === "charge" || tx.type === "payment") {
            chargeId = sourceId;
          } else if (tx.type === "refund" && sourceId) {
            try {
              const refund = await stripe.refunds.retrieve(sourceId);
              chargeId =
                typeof refund.charge === "string"
                  ? refund.charge
                  : refund.charge && typeof refund.charge === "object"
                    ? (refund.charge as { id?: string }).id ?? null
                    : null;
            } catch {
              chargeId = null;
            }
          }
          transactions.push({
            id: tx.id,
            type: tx.type,
            sourceId,
            chargeId,
            amountCents: tx.amount,
            feeCents: tx.fee,
            netCents: tx.net,
            createdTs: tx.created,
          });
        }
        payouts.push({
          id: payout.id,
          amountCents: payout.amount,
          status: payout.status,
          createdTs: payout.created,
          arrivalTs: payout.arrival_date,
          transactions,
        });
      }
      return { available: true, payouts };
    } catch (error) {
      console.error(
        "[cierre] No se pudieron leer las transferencias de Stripe:",
        error instanceof Error ? error.message : error,
      );
      return { available: false, payouts: [] };
    }
  },

  // Dibuja el PDF del cierre mensual (en francés): la primera
  // página trae el resumen por secciones, los pendientes a la
  // vista y el «Total facturé aux clients» con su nombre
  // completo; el detalle día por día y las notas van después.
  async renderClosingPdf(args) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const PAGE_W = 792;
    const PAGE_H = 612;
    const MARGIN = 44;
    const RIGHT = PAGE_W - MARGIN;
    const BOTTOM = MARGIN + 30;
    const INK: PdfColor = rgb(0.08, 0.08, 0.08);
    const DIM: PdfColor = rgb(0.4, 0.4, 0.4);
    const LINE: PdfColor = rgb(0.82, 0.82, 0.82);
    const GREEN: PdfColor = rgb(0.024, 0.757, 0.404);
    const RED: PdfColor = rgb(0.69, 0.09, 0.09);

    const pages: ReturnType<typeof doc.addPage>[] = [];
    let page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    let y = PAGE_H - MARGIN;
    const addPage = () => {
      page = doc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      y = PAGE_H - MARGIN;
    };
    const ensure = (space: number) => {
      if (y - space < BOTTOM) addPage();
    };
    const drawText = (
      value: string,
      x: number,
      size: number,
      f: PDFFont,
      color: PdfColor,
    ) => {
      page.drawText(value, { x, y, size, font: f, color });
    };
    const drawRight = (
      value: string,
      rightX: number,
      size: number,
      f: PDFFont,
      color: PdfColor,
    ) => {
      page.drawText(value, {
        x: rightX - f.widthOfTextAtSize(value, size),
        y,
        size,
        font: f,
        color,
      });
    };
    const drawRule = (atY: number, color: PdfColor = LINE) => {
      page.drawLine({
        start: { x: MARGIN, y: atY },
        end: { x: RIGHT, y: atY },
        thickness: 0.7,
        color,
      });
    };
    const wrapText = (value: string, size: number): string[] => {
      const words = value.split(/\s+/);
      const lines: string[] = [];
      let current = "";
      for (const word of words) {
        const next = current ? current + " " + word : word;
        if (font.widthOfTextAtSize(next, size) > RIGHT - MARGIN) {
          if (current) lines.push(current);
          current = word;
        } else {
          current = next;
        }
      }
      if (current) lines.push(current);
      return lines;
    };
    const section = (title: string) => {
      ensure(36);
      drawText(title, MARGIN, 13, bold, INK);
      y -= 8;
      drawRule(y);
      y -= 17;
    };
    const row = (
      label: string,
      cents: number | null,
      text: string | null,
      opts: { bold?: boolean; dim?: boolean; indent?: boolean } = {},
    ) => {
      ensure(15);
      drawText(
        label,
        MARGIN + (opts.indent ? 16 : 0),
        9.5,
        opts.bold ? bold : font,
        opts.dim ? DIM : INK,
      );
      const value = cents != null ? formatPdfMoney(cents) : (text ?? "");
      drawRight(value, RIGHT, 9.5, opts.bold ? bold : font, INK);
      y -= 15;
    };

    // Encabezado: empresa, sucursal, números de impuestos tal
    // como están configurados y la identidad del documento.
    drawText("Clôture mensuelle", MARGIN, 21, bold, INK);
    if (args.provisional) {
      drawRight("Provisoire", RIGHT, 16, bold, RED);
    }
    y -= 18;
    drawText(args.companyName, MARGIN, 11.5, bold, INK);
    y -= 14;
    drawText(args.branchTitle, MARGIN, 10.5, bold, INK);
    y -= 14;
    drawText(args.branchAddressLine, MARGIN, 10, font, DIM);
    y -= 14;
    for (const line of args.taxLines) {
      drawText(line, MARGIN, 10, font, DIM);
      y -= 14;
    }
    drawText(
      "Numéro de clôture : " +
        args.closingNumber +
        " · " +
        args.versionLabel +
        " · " +
        args.statusLabel,
      MARGIN,
      10,
      font,
      DIM,
    );
    y -= 14;
    drawText("Période : " + args.periodLabel, MARGIN, 10, font, DIM);
    y -= 14;
    drawText("Généré le " + args.generatedLabel, MARGIN, 10, font, DIM);
    y -= 14;
    drawText(args.criterionLabel, MARGIN, 9, font, DIM);
    y -= 10;
    drawRule(y, GREEN);
    y -= 24;

    // Pendientes EN la primera página: cuántos pagos, comisiones
    // y costos faltan, sin tener que buscar al final.
    if (args.pendingLines.length > 0) {
      section("À vérifier — éléments en attente");
      for (const line of args.pendingLines) {
        for (const wrapped of wrapText(line, 9.5)) {
          ensure(14);
          drawText(wrapped, MARGIN + 16, 9.5, font, INK);
          y -= 14;
        }
      }
      y -= 6;
    }

    for (const sec of args.sections) {
      section(sec.title);
      for (const r of sec.rows) {
        row(r.label, r.cents, r.text, {
          bold: r.bold,
          dim: r.dim,
          indent: r.indent,
        });
      }
      y -= 4;
    }

    ensure(26);
    drawRule(y + 12);
    drawText("Total facturé aux clients", MARGIN, 12.5, bold, INK);
    drawRight(
      formatPdfMoney(args.totalFactureCents),
      RIGHT,
      12.5,
      bold,
      INK,
    );
    y -= 28;

    // Detalle día por día, después del resumen.
    section("Détail par jour");
    const colDate = MARGIN;
    const colCommandes = MARGIN + 300;
    const colFacture = MARGIN + 440;
    const tableHeader = () => {
      ensure(30);
      drawText("Date", colDate, 9, bold, DIM);
      drawRight("Commandes", colCommandes + 70, 9, bold, DIM);
      drawRight("Facturé", colFacture + 90, 9, bold, DIM);
      drawRight("Remboursements", RIGHT - 110, 9, bold, DIM);
      drawRight("Facturé net", RIGHT, 9, bold, DIM);
      y -= 7;
      drawRule(y);
      y -= 15;
    };
    tableHeader();
    let totalCommandes = 0;
    let totalFacture = 0;
    let totalRemb = 0;
    for (const day of args.days) {
      if (y - 15 < BOTTOM) {
        addPage();
        tableHeader();
      }
      drawText(day.label, colDate, 9.5, font, INK);
      drawRight(String(day.commandes), colCommandes + 70, 9.5, font, INK);
      drawRight(formatPdfMoney(day.facture), colFacture + 90, 9.5, font, INK);
      drawRight(formatPdfMoney(-day.remboursements), RIGHT - 110, 9.5, font, INK);
      drawRight(formatPdfMoney(day.net), RIGHT, 9.5, font, INK);
      y -= 15;
      totalCommandes += day.commandes;
      totalFacture += day.facture;
      totalRemb += day.remboursements;
    }
    ensure(19);
    drawRule(y + 11);
    drawText("Total du mois", MARGIN, 10, bold, INK);
    drawRight(String(totalCommandes), colCommandes + 70, 10, bold, INK);
    drawRight(formatPdfMoney(totalFacture), colFacture + 90, 10, bold, INK);
    drawRight(formatPdfMoney(-totalRemb), RIGHT - 110, 10, bold, INK);
    drawRight(
      formatPdfMoney(totalFacture - totalRemb),
      RIGHT,
      10,
      bold,
      INK,
    );
    y -= 24;

    if (args.notes.length > 0) {
      section("Notes");
      for (const note of args.notes) {
        for (const line of wrapText(note, 9)) {
          ensure(13);
          drawText(line, MARGIN, 9, font, DIM);
          y -= 13;
        }
        y -= 5;
      }
    }

    const footer =
      args.companyName +
      " · Clôture mensuelle " +
      args.closingNumber +
      " · Montants en dollars canadiens (CAD)";
    pages.forEach((pg, index) => {
      pg.drawText(footer, { x: MARGIN, y: 20, size: 8, font, color: DIM });
      const pageLabel = "Page " + (index + 1) + " sur " + pages.length;
      pg.drawText(pageLabel, {
        x: RIGHT - font.widthOfTextAtSize(pageLabel, 8),
        y: 20,
        size: 8,
        font,
        color: DIM,
      });
    });

    const bytes = await doc.save();
    return { base64: Buffer.from(bytes).toString("base64") };
  },

  // Arma el .xlsx del cierre sin librerías externas: un XLSX es
  // un zip de XML; se escribe con el deflate de zlib y un CRC32
  // propio. Celdas de texto en línea (inlineStr) y números como
  // valores, para que la contadora pueda sumar en Excel. La
  // primera fila de cada pestaña sale en negrita (las acciones
  // la usan como encabezado).
  async renderClosingWorkbook(args) {
    const esc = (value: string): string =>
      value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const colName = (index: number): string => {
      let n = index + 1;
      let name = "";
      while (n > 0) {
        const rem = (n - 1) % 26;
        name = String.fromCharCode(65 + rem) + name;
        n = Math.floor((n - 1) / 26);
      }
      return name;
    };
    const sheetXml = (
      rows: (string | number | null)[][],
    ): string => {
      const body = rows
        .map((cells, r) => {
          const rendered = cells
            .map((cell, c) => {
              if (cell === null || cell === undefined || cell === "") {
                return "";
              }
              const ref = colName(c) + (r + 1);
              const style = r === 0 ? ' s="1"' : "";
              if (typeof cell === "number" && Number.isFinite(cell)) {
                return (
                  '<c r="' + ref + '"' + style + "><v>" +
                  String(cell) +
                  "</v></c>"
                );
              }
              return (
                '<c r="' + ref + '" t="inlineStr"' + style + '><is><t xml:space="preserve">' +
                esc(String(cell)) +
                "</t></is></c>"
              );
            })
            .join("");
          return '<row r="' + (r + 1) + '">' + rendered + "</row>";
        })
        .join("");
      return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        "<sheetData>" +
        body +
        "</sheetData></worksheet>"
      );
    };
    const files = new Map<string, string>();
    files.set(
      "[Content_Types].xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        args.sheets
          .map(
            (_sheet, i) =>
              '<Override PartName="/xl/worksheets/sheet' +
              (i + 1) +
              '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
          )
          .join("") +
        "</Types>",
    );
    files.set(
      "_rels/.rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>",
    );
    files.set(
      "xl/workbook.xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        "<sheets>" +
        args.sheets
          .map(
            (sheet, i) =>
              '<sheet name="' +
              esc(sheet.name) +
              '" sheetId="' +
              (i + 1) +
              '" r:id="rId' +
              (i + 1) +
              '"/>',
          )
          .join("") +
        "</sheets></workbook>",
    );
    files.set(
      "xl/_rels/workbook.xml.rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        args.sheets
          .map(
            (_sheet, i) =>
              '<Relationship Id="rId' +
              (i + 1) +
              '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' +
              (i + 1) +
              '.xml"/>',
          )
          .join("") +
        '<Relationship Id="rId' +
        (args.sheets.length + 1) +
        '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        "</Relationships>",
    );
    files.set(
      "xl/styles.xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
        '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill>' +
        '<fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        "</styleSheet>",
    );
    args.sheets.forEach((sheet, i) => {
      files.set(
        "xl/worksheets/sheet" + (i + 1) + ".xml",
        sheetXml(sheet.rows),
      );
    });

    // Zip: encabezados locales + directorio central, con
    // deflate crudo y CRC32 calculado a mano.
    const crcTable: number[] = [];
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
    const crc32 = (buf: Buffer): number => {
      let crc = 0xffffffff;
      for (const byte of buf) {
        crc = (crcTable[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
      }
      return (crc ^ 0xffffffff) >>> 0;
    };
    const chunks: Buffer[] = [];
    const central: Buffer[] = [];
    let offset = 0;
    for (const [name, content] of files) {
      const raw = Buffer.from(content, "utf8");
      const compressed = deflateRawSync(raw);
      const crc = crc32(raw);
      const nameBuf = Buffer.from(name, "utf8");
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6); // UTF-8
      local.writeUInt16LE(8, 8); // deflate
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(compressed.length, 18);
      local.writeUInt32LE(raw.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      chunks.push(local, nameBuf, compressed);
      const entry = Buffer.alloc(46);
      entry.writeUInt32LE(0x02014b50, 0);
      entry.writeUInt16LE(20, 4);
      entry.writeUInt16LE(20, 6);
      entry.writeUInt16LE(0x0800, 8);
      entry.writeUInt16LE(8, 10);
      entry.writeUInt32LE(crc, 16);
      entry.writeUInt32LE(compressed.length, 20);
      entry.writeUInt32LE(raw.length, 24);
      entry.writeUInt16LE(nameBuf.length, 28);
      entry.writeUInt32LE(offset, 42);
      central.push(entry, nameBuf);
      offset += 30 + nameBuf.length + compressed.length;
    }
    const centralSize = central.reduce((sum, buf) => sum + buf.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(files.size, 8);
    end.writeUInt16LE(files.size, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    const zip = Buffer.concat([...chunks, ...central, end]);
    return { base64: zip.toString("base64") };
  },
});
