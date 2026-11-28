// SQLite con drizzle-orm/bun-sqlite. La BD vive en el disco persistente
// (DATABASE_PATH, por defecto ./data/app.db). La instancia se crea de
// forma perezosa para que importar el módulo (p. ej. para generar los
// campos del cliente) no toque el sistema de archivos.

import { Database } from "bun:sqlite";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema";

export type AppDatabase = BunSQLiteDatabase<typeof schema> & {
  // Compatibilidad con el `db.batch([...])` que usaba el runtime de
  // Muse (LibSQL): ejecuta las sentencias en orden, una por una.
  batch: (statements: Array<PromiseLike<unknown>>) => Promise<void>;
};

let db: AppDatabase | null = null;
let sqlite: Database | null = null;

export function databasePath(): string {
  return process.env.DATABASE_PATH ?? "./data/app.db";
}

export function getDb(): AppDatabase {
  if (!db) {
    sqlite = new Database(databasePath());
    sqlite.exec("PRAGMA journal_mode = WAL;");
    sqlite.exec("PRAGMA foreign_keys = ON;");
    const base = drizzle(sqlite, { schema });
    db = Object.assign(base, {
      async batch(statements: Array<PromiseLike<unknown>>) {
        for (const statement of statements) {
          await statement;
        }
      },
    }) as AppDatabase;
  }
  return db;
}

// Acceso al cliente SQLite crudo (lo usa migrate.ts para las
// sentencias DDL y la tabla _migrations).
export function getSqlite(): Database {
  getDb();
  if (!sqlite) throw new Error("La base de datos no está abierta.");
  return sqlite;
}
