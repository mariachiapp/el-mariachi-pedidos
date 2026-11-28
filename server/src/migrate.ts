// Aplica drizzle/*.sql en orden al arrancar, llevando registro en la
// tabla _migrations. Cada archivo se divide por el separador de drizzle
// ("--> statement-breakpoint") y se ejecuta dentro de una transacción.
//
// Si la BD ya tiene el esquema (copia de la app.db real, cuyas
// migraciones aplicó el runtime de Muse) pero no tiene _migrations, se
// marca todo como ya aplicado en vez de re-ejecutar los CREATE TABLE.

import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getDb, getSqlite } from "./db";

const MIGRATIONS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

export async function migrate(): Promise<void> {
  getDb();
  const sqlite = getSqlite();
  sqlite.exec(
    "CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));",
  );
  const applied = new Set<string>(
    (
      sqlite.query("SELECT id FROM _migrations").all() as Array<{
        id: string;
      }>
    ).map((row) => row.id),
  );
  const files = (await readdir(MIGRATIONS_DIR))
    .filter((file) => /^\d+.*\.sql$/.test(file))
    .sort();
  const pending = files.filter((file) => !applied.has(file));
  if (pending.length === 0) return;

  // Línea base: la BD ya tiene las tablas (viene de la app live) pero
  // nunca se registró ninguna migración. No se re-ejecuta nada.
  const hasSchema =
    sqlite
      .query(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'orders'",
      )
      .get() !== null;
  if (hasSchema && applied.size === 0) {
    const insert = sqlite.query("INSERT INTO _migrations (id) VALUES (?)");
    for (const file of files) insert.run(file);
    return;
  }

  for (const file of pending) {
    const sql = await readFile(join(MIGRATIONS_DIR, file), "utf8");
    const statements = sql
      .split("--> statement-breakpoint")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    sqlite.exec("BEGIN;");
    try {
      for (const statement of statements) sqlite.exec(statement);
      sqlite.query("INSERT INTO _migrations (id) VALUES (?)").run(file);
      sqlite.exec("COMMIT;");
    } catch (error) {
      sqlite.exec("ROLLBACK;");
      throw new Error(
        `La migración ${file} falló: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
