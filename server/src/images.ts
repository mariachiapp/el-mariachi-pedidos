// Versiones de EXHIBICIÓN de las fotos que ve el cliente.
//
// El ORIGINAL que sube el dueño se guarda intacto, como siempre
// (es el que el Portal sigue sirviendo y el que queda de
// respaldo). Para la app del cliente se generan DOS versiones de
// exhibición, ambas WebP calidad 85:
//
// - EXHIBICIÓN (`.display.webp`, máximo 1200 px por lado): la de
//   la ficha del platillo, las portadas y las historias, donde la
//   foto se ve grande. A los tamaños de un teléfono (ficha a
//   390 px) se ve igual que el original y pesa una fracción (una
//   foto típica de 3.5 MB baja a ~300 KB).
// - TARJETA (`.card.webp`, máximo 600 px por lado): la de las
//   tarjetas del menú, que se pintan a ~180 px en la rejilla de 2
//   columnas (auditoría 2026-12-14, REN-2). Mismo encuadre, mitad
//   de lado y una fracción del peso de la de exhibición.
//
// Cada versión se genera al subir la foto y, para las fotos que
// ya existían, la primera vez que un cliente la pide (queda
// guardada junto al original y no se repite).
//
// Todo es «si se puede»: si sharp no está disponible o la imagen
// no se deja procesar, se sirve el original y la app sigue
// funcionando igual. La compresión NUNCA puede tumbar una subida
// ni una lectura del menú.

import type { Ctx } from "./sdk";

type SharpFactory = (
  input: Uint8Array,
) => {
  rotate: () => {
    resize: (options: {
      width: number;
      height: number;
      fit: "inside";
      withoutEnlargement: boolean;
    }) => {
      webp: (options: { quality: number }) => {
        toBuffer: () => Promise<Buffer>;
      };
    };
  };
};

let sharpFactory: SharpFactory | null | undefined;

async function getSharp(): Promise<SharpFactory | null> {
  if (sharpFactory !== undefined) return sharpFactory;
  try {
    const mod = (await import("sharp")) as unknown as {
      default?: unknown;
    };
    const candidate = (mod.default ?? mod) as SharpFactory;
    sharpFactory = typeof candidate === "function" ? candidate : null;
  } catch {
    sharpFactory = null;
  }
  return sharpFactory;
}

// La clave de la versión de exhibición de una foto: la del
// original con un sufijo propio (el original nunca se toca).
export function displayBlobKey(key: string): string {
  return key + ".display.webp";
}

// La clave de la versión de TARJETA (600 px) de una foto.
export function cardBlobKey(key: string): string {
  return key + ".card.webp";
}

type VariantKind = "display" | "card";

const VARIANT_SPEC: Record<
  VariantKind,
  { suffix: string; maxSide: number }
> = {
  display: { suffix: ".display.webp", maxSide: 1200 },
  card: { suffix: ".card.webp", maxSide: 600 },
};

const inFlight = new Map<string, Promise<string>>();

// Genera (una sola vez por variante, con deduplicación en
// proceso) la versión pedida de una foto y devuelve la clave que
// se debe servir: la de la variante si se pudo generar, la
// original si no.
async function ensureVariantKey(
  ctx: Ctx,
  key: string,
  kind: VariantKind,
): Promise<string> {
  const spec = VARIANT_SPEC[kind];
  const variantKey = key + spec.suffix;
  try {
    if (await ctx.blobs.exists(variantKey)) return variantKey;
  } catch {
    // Sin comprobación posible: se intenta generar igual.
  }
  const flightKey = kind + ":" + key;
  let pending = inFlight.get(flightKey);
  if (!pending) {
    pending = (async () => {
      try {
        const original = await ctx.blobs.read(key);
        if (!original) return key;
        const sharp = await getSharp();
        if (!sharp) return key;
        const output = await sharp(original.bytes)
          .rotate()
          .resize({
            width: spec.maxSide,
            height: spec.maxSide,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 85 })
          .toBuffer();
        await ctx.blobs.put(variantKey, output, {
          contentType: "image/webp",
        });
        return variantKey;
      } catch {
        return key;
      } finally {
        inFlight.delete(flightKey);
      }
    })();
    inFlight.set(flightKey, pending);
  }
  return pending;
}

async function ensureDisplayKey(ctx: Ctx, key: string): Promise<string> {
  return ensureVariantKey(ctx, key, "display");
}

// La dirección pública que la app del cliente debe cargar para
// una foto: la versión de exhibición (generándola si es la
// primera vez). Nunca lanza.
export async function customerPhotoUrl(
  ctx: Ctx,
  key: string | null | undefined,
): Promise<string | null> {
  if (!key) return null;
  const resolved = await ensureDisplayKey(ctx, key);
  return ctx.blobs.getUrl(resolved);
}

// La dirección de la versión de TARJETA (600 px) de una foto,
// para las tarjetas del menú del cliente (generándola si es la
// primera vez). Nunca lanza.
export async function customerCardPhotoUrl(
  ctx: Ctx,
  key: string | null | undefined,
): Promise<string | null> {
  if (!key) return null;
  const resolved = await ensureVariantKey(ctx, key, "card");
  return ctx.blobs.getUrl(resolved);
}

// Al subir una foto se generan sus versiones de exhibición y de
// tarjeta de una vez, para que el primer cliente no pague la
// espera. Nunca lanza.
export async function warmDisplayVersion(ctx: Ctx, key: string): Promise<void> {
  try {
    await ensureDisplayKey(ctx, key);
  } catch {
    // La generación perezosa al primer pedido lo vuelve a intentar.
  }
  try {
    await ensureVariantKey(ctx, key, "card");
  } catch {
    // La generación perezosa al primer pedido lo vuelve a intentar.
  }
}
