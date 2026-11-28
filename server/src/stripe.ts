// Stripe con el SDK oficial. La cuenta la define la clave secreta
// (STRIPE_SECRET_KEY); el modo (vivo/prueba) sale del prefijo de la
// clave: sk_live_… es vivo, sk_test_… es prueba. El cliente se crea de
// forma perezosa para que importar el módulo no exija la clave.

import Stripe from "stripe";

export function appUrl(): string {
  const url = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  if (!url) {
    throw new Error("Falta la variable de entorno APP_URL.");
  }
  return url;
}

export function isLiveKey(): boolean {
  return (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_");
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
