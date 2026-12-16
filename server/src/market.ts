// Mariachi Market: el candado del feature flag (Etapa 2).
//
// El interruptor vive en la fila única de `site_settings`
// (columna `market_enabled`, migración 0068) y lo cambia solo el
// administrador desde Portal → Marketing (acción setMarketEnabled
// en actions.ts). Este módulo es la mitad del servidor que hace
// al flag REAL y no cosmético: TODAS las acciones `market*` —
// incluidas las de administración de catálogo y stock — deben
// pasar por assertMarketEnabled al entrar, para que apagar el
// Market sea apagarlo de verdad, sin desplegar ni tocar la BD.
//
// Con la fila de ajustes aún sin crear (antes de la primera
// lectura de contenido) el flag se lee como apagado: el defecto
// seguro es siempre «apagado».

import type { AppDatabase } from "./db";
import * as schema from "./schema";

export async function isMarketEnabled(db: AppDatabase): Promise<boolean> {
  const rows = await db
    .select({ marketEnabled: schema.siteSettings.marketEnabled })
    .from(schema.siteSettings)
    .limit(1);
  return rows[0]?.marketEnabled === 1;
}

export async function assertMarketEnabled(db: AppDatabase): Promise<void> {
  if (!(await isMarketEnabled(db))) {
    throw new Error("Mariachi Market no está disponible.");
  }
}
