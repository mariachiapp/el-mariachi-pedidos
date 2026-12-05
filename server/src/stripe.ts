// Stripe con el SDK oficial. La cuenta la define la clave secreta
// (STRIPE_SECRET_KEY); el modo (vivo/prueba) sale del prefijo de la
// clave: sk_live_… o rk_live_… es vivo, sk_test_… o rk_test_… es
// prueba. Las claves restringidas usan el prefijo rk_, así que hay
// que aceptarlas también: si no, una clave restringida en vivo se
// leería como modo de prueba. El cliente se crea de forma perezosa
// para que importar el módulo no exija la clave.

import Stripe from "stripe";

export function appUrl(): string {
  const url = appUrlOrEmpty();
  if (!url) {
    throw new Error("Falta la variable de entorno APP_URL.");
  }
  return url;
}

// La misma dirección pública sin lanzar cuando falta: para
// exponerla al cliente (p. ej. la base de las URL de retorno de
// Stripe), donde un hueco debe degradar al origen del navegador y
// no tumbar la pantalla que la pide.
export function appUrlOrEmpty(): string {
  return (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
}

export function isLiveKey(): boolean {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  return key.startsWith("sk_live_") || key.startsWith("rk_live_");
}

// Clave PUBLICABLE de Stripe (pk_live_… / pk_test_…): la necesita el
// navegador para montar el formulario de pago incrustado (Payment
// Element) con Stripe.js. No es secreta — está hecha para viajar al
// cliente — pero vive en una variable de entorno propia
// (STRIPE_PUBLISHABLE_KEY) para no mezclarla con la secreta. Vacía
// si el dueño aún no la puso: en ese caso la app sigue con el pago
// de siempre (la página de Stripe Checkout).
export function stripePublishableKey(): string {
  return (process.env.STRIPE_PUBLISHABLE_KEY ?? "").trim();
}

let stripe: Stripe | null = null;

export function getStripe(): Stripe {
  if (stripe) return stripe;
  const key = (process.env.STRIPE_SECRET_KEY ?? "").trim();
  if (!key) {
    throw new Error("La cuenta de Stripe no está conectada.");
  }
  stripe = new Stripe(key);
  return stripe;
}

export function getStripeOrNull(): Stripe | null {
  try {
    return getStripe();
  } catch {
    return null;
  }
}
