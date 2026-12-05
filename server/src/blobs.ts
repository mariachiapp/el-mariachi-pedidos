// Sustituto mínimo de ctx.blobs: los archivos viven en el disco
// persistente (BLOBS_DIR) y se sirven como /files/<clave>. El tipo de
// contenido se guarda en un archivo .meta.json junto a cada blob.

import { join } from "node:path";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";

export type BlobPutData = string | ArrayBuffer | ArrayBufferView | Blob;

export function blobsDir(): string {
  return process.env.BLOBS_DIR ?? "./data/blobs";
}

function safeKey(key: string): string {
  // Sin ".." ni barras iniciales: la clave nunca sale del directorio.
  const parts = key
    .split("/")
    .filter((part) => part !== "" && part !== "." && part !== "..");
  if (parts.length === 0) throw new Error("Clave de archivo inválida.");
  return parts.join("/");
}

function encodeKey(key: string): string {
  return safeKey(key)
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function toBytes(data: BlobPutData): Promise<Uint8Array> {
  if (typeof data === "string") {
    return Promise.resolve(new TextEncoder().encode(data));
  }
  if (data instanceof Blob) {
    return data.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  if (data instanceof ArrayBuffer) {
    return Promise.resolve(new Uint8Array(data));
  }
  return Promise.resolve(
    new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  );
}

export const blobs = {
  async put(
    key: string,
    data: BlobPutData,
    options?: { contentType?: string },
  ): Promise<void> {
    const safe = safeKey(key);
    const path = join(blobsDir(), safe);
    await mkdir(join(blobsDir(), safe.split("/").slice(0, -1).join("/")), {
      recursive: true,
    });
    const bytes = await toBytes(data);
    await writeFile(path, bytes);
    await writeFile(
      path + ".meta.json",
      JSON.stringify({
        contentType: options?.contentType ?? "application/octet-stream",
      }),
    );
  },

  // Igual que el runtime de Muse: devuelve "./files/<clave>", de modo
  // que el código que arma direcciones públicas (envíos masivos con
  // imagen) sigue funcionando sin cambios.
  async getUrl(key: string): Promise<string> {
    return "./files/" + encodeKey(key);
  },

  // Existencia sin leer el contenido (la versión de exhibición de
  // una foto se genera una sola vez y luego solo se comprueba).
  async exists(key: string): Promise<boolean> {
    try {
      await access(join(blobsDir(), safeKey(key)));
      return true;
    } catch {
      return false;
    }
  },

  async read(
    key: string,
  ): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    const safe = safeKey(key);
    const path = join(blobsDir(), safe);
    let bytes: Uint8Array;
    try {
      bytes = await readFile(path);
    } catch {
      return null;
    }
    let contentType = "application/octet-stream";
    try {
      const meta = JSON.parse(
        await readFile(path + ".meta.json", "utf8"),
      ) as { contentType?: string };
      if (typeof meta.contentType === "string" && meta.contentType) {
        contentType = meta.contentType;
      }
    } catch {
      // Sin metadatos: se sirve como binario genérico.
    }
    return { bytes, contentType };
  },
};
