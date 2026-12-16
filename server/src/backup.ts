// Respaldo automático externo (Mariachi Market, Etapa 2; informe
// de la Etapa 1 §2.4 y §7.7): copia programada de la base de datos
// y del directorio de archivos (blobs) FUERA del disco del
// servidor, con retención y libro de corridas (tabla backup_runs,
// migración 0068).
//
// Destino: cualquier almacenamiento compatible con S3 (en
// producción será Cloudflare R2 de la cuenta del restaurante,
// tier gratuito), configurado SOLO por variables de entorno:
//
//   BACKUP_S3_BUCKET            (obligatoria)
//   BACKUP_S3_ACCESS_KEY_ID     (obligatoria)
//   BACKUP_S3_SECRET_ACCESS_KEY (obligatoria)
//   BACKUP_S3_ENDPOINT          (opcional; sin ella, AWS S3)
//   BACKUP_S3_REGION            (opcional; defecto us-east-1,
//                                en R2 se usa "auto")
//   BACKUP_S3_PREFIX            (opcional; defecto
//                                "el-mariachi-backups")
//
// SIN esas variables el respaldo queda DORMIDO Y EN SILENCIO: no
// se crea ninguna fila, no se intenta ninguna conexión y el
// restaurante ni se entera (el Portal muestra «respaldo no
// configurado»). Las credenciales jamás viven en el código ni en
// la base de datos: solo en el entorno del servidor.
//
// Para pruebas locales existe además el destino «archivo»
// (BACKUP_FILE_DIR=<carpeta>): escribe la misma estructura en una
// carpeta. Es el destino que usa la batería del sandbox; en
// producción no se usa.
//
// Forma del respaldo en el destino (un «día» por fecha de
// Toronto):
//   <prefijo>/diario/<AAAA-MM-DD>/app.db         (snapshot SQLite)
//   <prefijo>/diario/<AAAA-MM-DD>/blobs.tar     (archivos, tar)
//   <prefijo>/diario/<AAAA-MM-DD>/manifest.json (qué y cuánto)
// RETENCIÓN: se conservan los 14 días más recientes; al terminar
// cada corrida se borran los días más viejos que eso.
//
// El snapshot de la BD se hace con VACUUM INTO (copia consistente
// en línea, segura con WAL y con el servidor escribiendo): nunca
// se copia el archivo en caliente a pelo. La firma S3 es SigV4
// mínima propia (WebCrypto): el proyecto no gana ninguna
// dependencia por este módulo.
//
// Restaurar = descargar app.db y blobs.tar del día elegido,
// poner app.db en DATABASE_PATH, descomprimir blobs.tar en
// BLOBS_DIR y arrancar. La prueba de restauración de la Etapa 2
// hace exactamente eso en el sandbox.

import { createHash, createHmac } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { blobsDir } from "./blobs";
import { getSqlite, type AppDatabase } from "./db";
import * as schema from "./schema";

// Regla de retención: últimos 14 respaldos diarios.
export const BACKUP_RETENTION_DAYS = 14;
// Hora baja de Toronto a partir de la cual el barrido diario
// puede correr (el barrido por horas del servidor lo intenta y
// este módulo decide: una sola corrida programada por día).
export const BACKUP_DAILY_HOUR_TORONTO = 3;

export type BackupConfig =
  | {
      kind: "s3";
      endpoint: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey: string;
      region: string;
      prefix: string;
    }
  | { kind: "file"; dir: string; prefix: string };

// Lee la configuración del entorno EN CADA LLAMADA (nada se
// cachea: cambiar las variables y reiniciar basta, y las pruebas
// pueden voltear el entorno entre llamadas).
export function backupConfig(): BackupConfig | null {
  const prefix = (
    process.env.BACKUP_S3_PREFIX ??
    process.env.BACKUP_PREFIX ??
    "el-mariachi-backups"
  )
    .trim()
    .replace(/^\/+|\/+$/g, "");
  const fileDir = (process.env.BACKUP_FILE_DIR ?? "").trim();
  if (fileDir) return { kind: "file", dir: fileDir, prefix };
  const bucket = (process.env.BACKUP_S3_BUCKET ?? "").trim();
  const accessKeyId = (process.env.BACKUP_S3_ACCESS_KEY_ID ?? "").trim();
  const secretAccessKey = (
    process.env.BACKUP_S3_SECRET_ACCESS_KEY ?? ""
  ).trim();
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  const region = (process.env.BACKUP_S3_REGION ?? "us-east-1").trim();
  const endpoint = (
    process.env.BACKUP_S3_ENDPOINT ?? `https://s3.${region}.amazonaws.com`
  )
    .trim()
    .replace(/\/+$/g, "");
  return {
    kind: "s3",
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region,
    prefix,
  };
}

function destinationLabel(config: BackupConfig): string {
  return config.kind === "s3" ? "S3" : "archivo local";
}

// ---------- Fecha y hora de Toronto ----------

export function torontoParts(date: Date): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  return {
    date: `${byType.get("year")}-${byType.get("month")}-${byType.get("day")}`,
    hour: Number(byType.get("hour") ?? "0"),
  };
}

export function torontoDateString(date: Date): string {
  return torontoParts(date).date;
}

// ---------- Destinos ----------

interface BackupDestination {
  put(key: string, bytes: Uint8Array): Promise<void>;
  list(prefix: string): Promise<string[]>;
  delete(key: string): Promise<void>;
}

function fileDestination(dir: string): BackupDestination {
  const full = (key: string) => join(dir, ...key.split("/"));
  return {
    async put(key, bytes) {
      const path = full(key);
      await mkdir(join(path, ".."), { recursive: true });
      await writeFile(path, bytes);
    },
    async list(prefix) {
      const clean = prefix.replace(/\/+$/g, "");
      const base = full(clean);
      const found: string[] = [];
      const walk = async (current: string, rel: string): Promise<void> => {
        let entries;
        try {
          entries = await readdir(current, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          const childRel = rel ? rel + "/" + entry.name : entry.name;
          if (entry.isDirectory()) {
            await walk(join(current, entry.name), childRel);
          } else if (entry.isFile()) {
            found.push(clean + "/" + childRel);
          }
        }
      };
      await walk(base, "");
      return found.sort();
    },
    async delete(key) {
      const path = full(key);
      await rm(path, { force: true });
      // Como en un almacén de objetos (S3), la «carpeta» de un
      // día no existe por sí misma: si el directorio quedó vacío
      // tras borrar su último archivo, se retira también.
      await rmdir(join(path, "..")).catch(() => undefined);
    },
  };
}

// ----- S3 con firma SigV4 mínima (sin dependencias) -----

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Uint8Array | string, message: string): Buffer {
  return createHmac("sha256", key).update(message, "utf8").digest();
}

async function s3Request(
  config: Extract<BackupConfig, { kind: "s3" }>,
  method: "GET" | "PUT" | "DELETE",
  key: string | null,
  query: Record<string, string> | null,
  body: Uint8Array | null,
): Promise<{ status: number; text: string }> {
  const encodedKey = key
    ? key.split("/").map(encodeURIComponent).join("/")
    : "";
  const path = "/" + config.bucket + (encodedKey ? "/" + encodedKey : "");
  const canonicalQuery = query
    ? Object.keys(query)
        .sort()
        .map((name) => `${encodeURIComponent(name)}=${encodeURIComponent(query[name] ?? "")}`)
        .join("&")
    : "";
  const url =
    config.endpoint +
    path +
    (canonicalQuery ? "?" + canonicalQuery : "");
  const host = new URL(url).host;
  const now = new Date();
  const amzDate =
    now.toISOString().replace(/[:-]|\.\d{3}/g, "").slice(0, 15) + "Z";
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body ?? new Uint8Array(0));
  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers)
    .sort()
    .map((name) => `${name}:${headers[name]}\n`)
    .join("");
  const canonicalRequest = [
    method,
    path,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const kDate = hmacSha256("AWS4" + config.secretAccessKey, dateStamp);
  const kRegion = hmacSha256(kDate, config.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");
  headers["authorization"] =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const response = await fetch(url, {
    method,
    headers,
    body: body ? Buffer.from(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `El destino S3 respondió ${response.status}: ${text.slice(0, 300)}`,
    );
  }
  return { status: response.status, text };
}

function xmlUnescape(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function s3Destination(
  config: Extract<BackupConfig, { kind: "s3" }>,
): BackupDestination {
  return {
    async put(key, bytes) {
      await s3Request(config, "PUT", key, null, bytes);
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | null = null;
      for (;;) {
        const query: Record<string, string> = {
          "list-type": "2",
          prefix,
        };
        if (token) query["continuation-token"] = token;
        const { text } = await s3Request(config, "GET", null, query, null);
        for (const match of text.matchAll(/<Key>([^<]*)<\/Key>/g)) {
          keys.push(xmlUnescape(match[1] ?? ""));
        }
        const truncated = /<IsTruncated>true<\/IsTruncated>/.test(text);
        const next = text.match(
          /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/,
        );
        if (!truncated || !next) break;
        token = xmlUnescape(next[1] ?? "");
      }
      return keys.sort();
    },
    async delete(key) {
      await s3Request(config, "DELETE", key, null, null);
    },
  };
}

function destinationFor(config: BackupConfig): BackupDestination {
  return config.kind === "file"
    ? fileDestination(config.dir)
    : s3Destination(config);
}

// ---------- Tar (ustar) mínimo del directorio de archivos ----------
//
// Formato POSIX ustar clásico, suficiente para que cualquier
// `tar -xf` del mundo lo lea. Solo archivos (las carpetas se
// deducen de las rutas), entradas ordenadas por nombre para que
// el archivo sea determinista entre corridas con el mismo
// contenido.

function tarOctal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, "0") + "\0";
}

function tarHeader(name: string, size: number, mtimeSeconds: number): Buffer {
  let fileName = name;
  let prefix = "";
  if (name.length > 100) {
    // Busca el corte que deja nombre ≤100 y prefijo ≤155.
    let idx = name.lastIndexOf("/");
    while (idx > 0) {
      const tail = name.slice(idx + 1);
      const head = name.slice(0, idx);
      if (tail.length <= 100 && head.length <= 155) {
        fileName = tail;
        prefix = head;
        break;
      }
      idx = name.lastIndexOf("/", idx - 1);
    }
    if (!prefix) {
      throw new Error(`Nombre demasiado largo para el respaldo: ${name}`);
    }
  }
  const header = Buffer.alloc(512, 0);
  header.write(fileName, 0, 100, "utf8");
  header.write(tarOctal(0o644, 8), 100, 8, "ascii");
  header.write(tarOctal(0, 8), 108, 8, "ascii");
  header.write(tarOctal(0, 8), 116, 8, "ascii");
  header.write(tarOctal(size, 12), 124, 12, "ascii");
  header.write(tarOctal(mtimeSeconds, 12), 136, 12, "ascii");
  header.write("        ", 148, 8, "ascii"); // checksum: espacios al sumar
  header.write("0", 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  if (prefix) header.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
  return header;
}

export async function buildBlobsTar(dir: string): Promise<Uint8Array> {
  const files: Array<{ rel: string; path: string; size: number; mtime: number }> =
    [];
  const walk = async (current: string, rel: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return; // Sin directorio de archivos: tar vacío.
    }
    for (const entry of entries) {
      const childRel = rel ? rel + "/" + entry.name : entry.name;
      const childPath = join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(childPath, childRel);
      } else if (entry.isFile()) {
        const info = await stat(childPath);
        files.push({
          rel: childRel,
          path: childPath,
          size: info.size,
          mtime: Math.floor(info.mtimeMs / 1000),
        });
      }
    }
  };
  await walk(dir, "");
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const chunks: Buffer[] = [];
  for (const file of files) {
    chunks.push(tarHeader(file.rel, file.size, file.mtime));
    const bytes = await readFile(file.path);
    chunks.push(Buffer.from(bytes));
    const rest = file.size % 512;
    if (rest !== 0) chunks.push(Buffer.alloc(512 - rest, 0));
  }
  chunks.push(Buffer.alloc(1024, 0)); // Dos bloques cero: fin del tar.
  return new Uint8Array(Buffer.concat(chunks));
}

// ---------- La corrida de respaldo ----------

export interface BackupRunOutcome {
  ran: boolean;
  status: "ok" | "error" | "no_configurado";
  runId: number | null;
  error: string;
}

async function applyRetention(
  destination: BackupDestination,
  prefix: string,
): Promise<void> {
  const keys = await destination.list(`${prefix}/diario/`);
  const dayOf = (key: string): string | null => {
    // <prefijo>/diario/<día>/<archivo> (segmentos vacíos fuera).
    const parts = key
      .slice(prefix.length)
      .split("/")
      .filter((part) => part.length > 0);
    return parts[0] === "diario" && parts[1] ? parts[1] : null;
  };
  const days = new Set<string>();
  for (const key of keys) {
    const day = dayOf(key);
    if (day) days.add(day);
  }
  const sorted = [...days].sort().reverse(); // ISO: orden = cronología
  const keep = new Set(sorted.slice(0, BACKUP_RETENTION_DAYS));
  for (const key of keys) {
    const day = dayOf(key);
    if (day && !keep.has(day)) await destination.delete(key);
  }
}

export async function runBackup(
  db: AppDatabase,
  kind: "programado" | "manual",
  now: Date = new Date(),
): Promise<BackupRunOutcome> {
  const config = backupConfig();
  if (!config) {
    // Dormido y en silencio: sin fila, sin conexión, sin ruido.
    return { ran: false, status: "no_configurado", runId: null, error: "" };
  }
  const label = destinationLabel(config);
  const inserted = await db
    .insert(schema.backupRuns)
    .values({
      startedAt: now,
      kind,
      status: "en_curso",
      destination: label,
    })
    .returning({ id: schema.backupRuns.id });
  const runId = inserted[0]?.id ?? null;
  const finish = async (
    status: "ok" | "error",
    fields: { dbBytes?: number; blobsBytes?: number; error?: string },
  ) => {
    if (runId !== null) {
      await db
        .update(schema.backupRuns)
        .set({
          status,
          finishedAt: new Date(),
          dbBytes: fields.dbBytes ?? 0,
          blobsBytes: fields.blobsBytes ?? 0,
          error: fields.error ?? "",
        })
        .where(eq(schema.backupRuns.id, runId));
    }
  };
  let tmp: string | null = null;
  try {
    tmp = await mkdtemp(join(tmpdir(), "mariachi-respaldo-"));
    const snapshotPath = join(tmp, "app.db");
    // Snapshot consistente en línea (seguro con WAL y con el
    // servidor escribiendo): jamás copiar el archivo en caliente.
    getSqlite().exec(
      `VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`,
    );
    const dbBytes = new Uint8Array(await readFile(snapshotPath));
    const tarBytes = await buildBlobsTar(blobsDir());
    const day = torontoDateString(now);
    const base = `${config.prefix}/diario/${day}`;
    const destination = destinationFor(config);
    await destination.put(`${base}/app.db`, dbBytes);
    await destination.put(`${base}/blobs.tar`, tarBytes);
    const manifest = {
      app: "el-mariachi-pedidos",
      formato: 1,
      creadoEn: now.toISOString(),
      diaToronto: day,
      tipo: kind,
      dbBytes: dbBytes.byteLength,
      blobsBytes: tarBytes.byteLength,
    };
    await destination.put(
      `${base}/manifest.json`,
      new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
    );
    await applyRetention(destination, config.prefix);
    await finish("ok", {
      dbBytes: dbBytes.byteLength,
      blobsBytes: tarBytes.byteLength,
    });
    return { ran: true, status: "ok", runId, error: "" };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Error desconocido.";
    await finish("error", { error: message.slice(0, 500) }).catch(
      () => undefined,
    );
    return { ran: true, status: "error", runId, error: message };
  } finally {
    if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}

// Barrido diario: lo llama el barrido por horas del servidor. Sin
// configuración devuelve false sin hacer nada (dormido). Con
// configuración, corre UNA corrida programada por día de Toronto,
// a partir de la hora baja (03:00). Nunca lanza.
export async function maybeRunScheduledBackup(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<boolean> {
  try {
    if (!backupConfig()) return false;
    const parts = torontoParts(now);
    if (parts.hour < BACKUP_DAILY_HOUR_TORONTO) return false;
    const last = await db
      .select()
      .from(schema.backupRuns)
      .where(
        and(
          eq(schema.backupRuns.kind, "programado"),
          eq(schema.backupRuns.status, "ok"),
        ),
      )
      .orderBy(desc(schema.backupRuns.id))
      .limit(1);
    const lastRow = last[0];
    if (lastRow && torontoDateString(lastRow.startedAt) === parts.date) {
      return false; // Hoy ya se respaldó.
    }
    const outcome = await runBackup(db, "programado", now);
    return outcome.ran;
  } catch {
    return false;
  }
}

// ---------- Estado para el Portal ----------

export interface BackupStatusInfo {
  configured: boolean;
  destination: string | null;
  retentionDays: number;
  lastRun: {
    id: number;
    kind: string;
    status: string;
    startedAt: Date;
    finishedAt: Date | null;
    dbBytes: number;
    blobsBytes: number;
    destination: string;
    error: string;
  } | null;
}

export async function getBackupStatusInfo(
  db: AppDatabase,
): Promise<BackupStatusInfo> {
  const config = backupConfig();
  const rows = await db
    .select()
    .from(schema.backupRuns)
    .orderBy(desc(schema.backupRuns.id))
    .limit(1);
  const row = rows[0];
  return {
    configured: config !== null,
    destination: config ? destinationLabel(config) : null,
    retentionDays: BACKUP_RETENTION_DAYS,
    lastRun: row
      ? {
          id: row.id,
          kind: row.kind,
          status: row.status,
          startedAt: row.startedAt,
          finishedAt: row.finishedAt,
          dbBytes: row.dbBytes,
          blobsBytes: row.blobsBytes,
          destination: row.destination,
          error: row.error,
        }
      : null,
  };
}
