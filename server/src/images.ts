// Versiones de EXHIBICIÓN de las fotos que ve el cliente.
//
// El ORIGINAL que sube el dueño se guarda intacto, como siempre
// (es el que el Portal sigue sirviendo y el que queda de
// respaldo). Para la app del cliente se genera UNA versión de
// exhibición: máximo 1200 px por lado, WebP calidad 85 — a los
// tamaños de un teléfono (mosaicos de ~400 px, ficha a 390 px) se
// ve igual que el original y pesa una fracción (una foto típica
// de 3.5 MB baja a ~300 KB). Se genera al subir la foto y, para
// las fotos que ya existían, la primera vez que un cliente la
// pide (queda guardada junto al original y no se repite).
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

const inFlight = new Map<string, Promise<string>>();

// Genera (una sola vez, con deduplicación en proceso) la versión
// de exhibición de una foto y devuelve la clave que se debe
// servir: la de exhibición si se pudo generar, la original si no.
async function ensureDisplayKey(ctx: Ctx, key: string): Promise<string> {
  const displayKey = displayBlobKey(key);
  try {
    if (await ctx.blobs.exists(displayKey)) return displayKey;
  } catch {
    // Sin comprobación posible: se intenta generar igual.
  }
  let pending = inFlight.get(key);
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
            width: 1200,
            height: 1200,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 85 })
          .toBuffer();
        await ctx.blobs.put(displayKey, output, {
          contentType: "image/webp",
        });
        return displayKey;
      } catch {
        return key;
      } finally {
        inFlight.delete(key);
      }
    })();
    inFlight.set(key, pending);
  }
  return pending;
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

// Al subir una foto se genera su versión de exhibición de una
// vez, para que el primer cliente no pague la espera. Nunca lanza.
export async function warmDisplayVersion(ctx: Ctx, key: string): Promise<void> {
  try {
    await ensureDisplayKey(ctx, key);
  } catch {
    // La generación perezosa al primer pedido lo vuelve a intentar.
  }
}
