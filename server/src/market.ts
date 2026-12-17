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

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { AppDatabase } from "./db";
import * as schema from "./schema";
import { BRANCHES } from "./catalog";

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

// =====================================================================
// Etapas 3 a 5: catálogo e inventario (migración 0069).
//
// Todo lo de abajo asume que el llamador YA pasó el candado
// (assertMarketEnabled) y, en las escrituras, el candado de
// administrador: este módulo no vuelve a verificar sesiones, solo
// aplica las reglas del dominio. Las vistas PÚBLICAS se arman
// con toMarketProductPublic, que jamás incluye el costo; las de
// administración con toMarketProductAdmin (el costo solo vive en
// el Portal, como en el menú).
// =====================================================================

export type MarketCategoryRow = typeof schema.marketCategories.$inferSelect;
export type MarketProductRow = typeof schema.marketProducts.$inferSelect;
export type MarketStockRow = typeof schema.marketStock.$inferSelect;
export type MarketMovementRow = typeof schema.marketStockMovements.$inferSelect;
export type MarketAvailabilityRow = typeof schema.marketAvailability.$inferSelect;

export const MARKET_UNITS = ["pieza", "peso"] as const;
export const MARKET_TAX_CLASSES = ["gravada", "tasa_cero"] as const;
// Tipos de movimiento que ESTA entrega escribe desde el Portal.
// Los demás (venta, reserva, liberacion, transferencia_*) quedan
// definidos en el libro para la Fase C y la Etapa 6.
export const MARKET_MOVEMENT_KINDS_WRITTEN = [
  "recepcion",
  "ajuste",
  "merma",
  "conteo",
] as const;
export type MarketMovementKindWritten =
  (typeof MARKET_MOVEMENT_KINDS_WRITTEN)[number];

// Nombre para búsqueda: minúsculas, sin acentos y con los
// espacios colapsados — el mismo criterio del `simplify` del
// cliente, para que «jalapeño» encuentre «Jalapeños» escribiéndolo
// como sea.
export function normalizeMarketText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export function isMarketBranch(value: string): boolean {
  return (BRANCHES as readonly string[]).includes(value);
}

export function assertMarketBranch(value: string): void {
  if (!isMarketBranch(value)) {
    throw new Error("Esa sucursal no existe.");
  }
}

// La próxima medianoche de Toronto como instante UTC: el
// vencimiento de un «agotado por hoy» del Market, con la misma
// doble pasada anti-cambio-de-horario que usa el resto del
// sistema para sus fechas de Toronto.
export function nextTorontoMidnight(date: Date): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  const y = Number(byType.get("year"));
  const m = Number(byType.get("month"));
  const d = Number(byType.get("day"));
  // El día siguiente a las 00:00 «de pared» en Toronto.
  const wall = Date.UTC(y, m - 1, d + 1, 0, 0, 0);
  const offsetAt = (utcMs: number): number => {
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utcMs));
    const by = new Map(p.map((part) => [part.type, part.value]));
    const asUtc = Date.UTC(
      Number(by.get("year")),
      Number(by.get("month")) - 1,
      Number(by.get("day")),
      Number(by.get("hour")),
      Number(by.get("minute")),
      Number(by.get("second")),
    );
    return asUtc - utcMs;
  };
  const firstPass = wall - offsetAt(wall);
  return new Date(wall - offsetAt(firstPass));
}

// ¿Sigue vigente un apagado manual? Espejo de soldOutStillActive
// del menú: el modo 'until' (o una fila sin modo) no vence solo;
// los modos con vencimiento ('today') dejan de mandar cuando su
// instante ya pasó.
export function marketSoldOutStillActive(
  row: { mode: string | null; expiresAt: Date | null },
  nowMs: number,
): boolean {
  if (row.expiresAt && row.mode !== "until") {
    return row.expiresAt.getTime() > nowMs;
  }
  return true;
}

// ---------- Categorías ----------

export async function listMarketCategories(
  db: AppDatabase,
): Promise<MarketCategoryRow[]> {
  return db
    .select()
    .from(schema.marketCategories)
    .orderBy(
      asc(schema.marketCategories.sortOrder),
      asc(schema.marketCategories.id),
    );
}

// Conteo de productos por categoría (todos, activos o no): el
// gestor del Portal lo muestra para que borrar/mover se piense.
export async function marketCategoryProductCounts(
  db: AppDatabase,
): Promise<Map<number, number>> {
  const rows = await db
    .select({
      categoryId: schema.marketProducts.categoryId,
      n: sql<number>`count(*)`,
    })
    .from(schema.marketProducts)
    .groupBy(schema.marketProducts.categoryId);
  const counts = new Map<number, number>();
  for (const row of rows) {
    if (row.categoryId != null) counts.set(row.categoryId, Number(row.n));
  }
  return counts;
}

// ¿La categoría `candidateId` cuelga de `ancestorId` (o ES
// `ancestorId`)? Para impedir ciclos al elegir padre.
export function marketCategoryIsDescendant(
  categories: MarketCategoryRow[],
  candidateId: number,
  ancestorId: number,
): boolean {
  let current: number | null = candidateId;
  const seen = new Set<number>();
  while (current != null && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current =
      categories.find((c) => c.id === current)?.parentId ?? null;
  }
  return false;
}

// El conjunto de categorías visibles incluyendo ascendientes:
// una categoría visible bajo un padre oculto tampoco se muestra
// (el árbol público se corta en el primer ancestro oculto).
export function marketVisibleCategoryIds(
  categories: MarketCategoryRow[],
): Set<number> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const visible = new Set<number>();
  for (const category of categories) {
    let current: MarketCategoryRow | undefined = category;
    let ok = true;
    const seen = new Set<number>();
    while (current) {
      if (current.visible !== 1 || seen.has(current.id)) {
        ok = false;
        break;
      }
      seen.add(current.id);
      current =
        current.parentId != null ? byId.get(current.parentId) : undefined;
    }
    if (ok) visible.add(category.id);
  }
  return visible;
}

// ---------- Productos: vistas ----------

export interface MarketStockView {
  branch: string;
  qty: number;
}

export interface MarketProductAdminView {
  id: number;
  sku: string;
  barcode: string | null;
  brand: string;
  name: string;
  presentation: string;
  unit: string;
  priceCents: number;
  taxClass: string;
  // SOLO administración: el costo jamás viaja en la vista pública.
  costCents: number | null;
  photoBlobKey: string | null;
  categoryId: number | null;
  active: boolean;
  orderLimit: number | null;
  createdAt: string;
  stock: MarketStockView[];
}

export interface MarketProductPublicView {
  id: number;
  sku: string;
  brand: string;
  name: string;
  presentation: string;
  unit: string;
  priceCents: number;
  taxClass: string;
  photoUrl: string | null;
  cardPhotoUrl: string | null;
  categoryId: number | null;
  orderLimit: number | null;
  // Existencias en la sucursal pedida y si se puede vender ahí
  // (stock > 0 y sin agotado manual vigente).
  stockQty: number;
  sellable: boolean;
  soldOutManual: boolean;
}

export function toMarketProductAdmin(
  row: MarketProductRow,
  stock: MarketStockView[],
): MarketProductAdminView {
  return {
    id: row.id,
    sku: row.sku,
    barcode: row.barcode,
    brand: row.brand,
    name: row.name,
    presentation: row.presentation,
    unit: row.unit,
    priceCents: row.priceCents,
    taxClass: row.taxClass,
    costCents: row.costCents,
    photoBlobKey: row.photoBlobKey,
    categoryId: row.categoryId,
    active: row.active === 1,
    orderLimit: row.orderLimit,
    createdAt: row.createdAt.toISOString(),
    stock,
  };
}

// ---------- Stock y disponibilidad ----------

export async function marketStockByProduct(
  db: AppDatabase,
  productIds: number[],
): Promise<Map<number, MarketStockView[]>> {
  const result = new Map<number, MarketStockView[]>();
  if (productIds.length === 0) return result;
  const rows = await db
    .select()
    .from(schema.marketStock)
    .where(inArray(schema.marketStock.productId, productIds));
  for (const row of rows) {
    const list = result.get(row.productId) ?? [];
    list.push({ branch: row.branch, qty: row.qty });
    result.set(row.productId, list);
  }
  // Cada producto conoce sus tres sucursales, aunque nunca haya
  // tenido existencias en alguna (saldo 0 sin fila).
  for (const id of productIds) {
    const list = result.get(id) ?? [];
    for (const branch of BRANCHES) {
      if (!list.some((entry) => entry.branch === branch)) {
        list.push({ branch, qty: 0 });
      }
    }
    list.sort(
      (a, b) => BRANCHES.indexOf(a.branch as never) - BRANCHES.indexOf(b.branch as never),
    );
    result.set(id, list);
  }
  return result;
}

export async function marketAvailabilityByProduct(
  db: AppDatabase,
  productIds: number[],
  branch: string,
): Promise<Map<number, MarketAvailabilityRow>> {
  const result = new Map<number, MarketAvailabilityRow>();
  if (productIds.length === 0) return result;
  const rows = await db
    .select()
    .from(schema.marketAvailability)
    .where(
      and(
        inArray(schema.marketAvailability.productId, productIds),
        eq(schema.marketAvailability.branch, branch),
      ),
    );
  for (const row of rows) result.set(row.productId, row);
  return result;
}

// ¿Este producto está en agotado MANUAL vigente en la sucursal?
export function marketIsSoldOutManual(
  availability: MarketAvailabilityRow | undefined,
  nowMs: number,
): boolean {
  if (!availability || availability.available !== 0) return false;
  return marketSoldOutStillActive(availability, nowMs);
}

// Asienta UN movimiento y actualiza el saldo en la MISMA
// transacción (el patrón del libro de crédito): o quedan los dos
// o no queda ninguno, así el saldo siempre es la suma del libro.
// `delta` es el cambio CON SIGNO que se aplica al saldo; en
// 'conteo' el llamador pasa la diferencia contra el saldo actual
// para fijarlo. Devuelve el saldo resultante.
export function applyMarketStockMovement(
  db: AppDatabase,
  input: {
    productId: number;
    branch: string;
    kind: string;
    delta: number;
    unitCostCents?: number | null;
    orderId?: number | null;
    staffUserId?: number | null;
    note?: string;
  },
): number {
  let balance = 0;
  db.transaction((tx) => {
    tx.insert(schema.marketStockMovements)
      .values({
        productId: input.productId,
        branch: input.branch,
        kind: input.kind,
        qty: input.delta,
        unitCostCents: input.unitCostCents ?? null,
        orderId: input.orderId ?? null,
        staffUserId: input.staffUserId ?? null,
        note: input.note ?? "",
      })
      .run();
    tx.insert(schema.marketStock)
      .values({
        productId: input.productId,
        branch: input.branch,
        qty: input.delta,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [schema.marketStock.productId, schema.marketStock.branch],
        set: {
          qty: sql`${schema.marketStock.qty} + ${input.delta}`,
          updatedAt: new Date(),
        },
      })
      .run();
    const rows = tx
      .select({ qty: schema.marketStock.qty })
      .from(schema.marketStock)
      .where(
        and(
          eq(schema.marketStock.productId, input.productId),
          eq(schema.marketStock.branch, input.branch),
        ),
      )
      .all();
    balance = rows[0]?.qty ?? 0;
  });
  return balance;
}

export async function marketCurrentStock(
  db: AppDatabase,
  productId: number,
  branch: string,
): Promise<number> {
  const rows = await db
    .select({ qty: schema.marketStock.qty })
    .from(schema.marketStock)
    .where(
      and(
        eq(schema.marketStock.productId, productId),
        eq(schema.marketStock.branch, branch),
      ),
    )
    .limit(1);
  return rows[0]?.qty ?? 0;
}

// ---------- Captura rápida del Portal ----------

// La bodega central del Market: Bélanger. La recepción inicial de
// la captura rápida cae siempre aquí (el stock de las demás
// sucursales nace con las transferencias, Etapa 6).
export const MARKET_CENTRAL_BRANCH: string =
  BRANCHES.find((branch) => branch.includes("Bélanger")) ?? BRANCHES[0];

// El siguiente SKU automático de la captura rápida: «MM-0001»,
// «MM-0002», … — secuencial sobre los SKU con ese patrón que ya
// existan. Los SKU escritos a mano en el editor completo no
// cuentan ni se pisan: la unicidad la sigue mandando el índice.
export function nextMarketSku(existingSkus: string[]): string {
  let max = 0;
  for (const sku of existingSkus) {
    const match = /^MM-(\d+)$/.exec(sku);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return "MM-" + String(max + 1).padStart(4, "0");
}

// La captura rápida en UNA operación atómica: crea el producto
// con lo mínimo (nombre, categoría, precio y los defectos
// sensatos: sin código de barras ni marca ni presentación,
// unidad «pieza», clase fiscal «gravada» — editable después en
// el editor completo —, activo y sin límite por pedido) y, si la
// cantidad inicial es mayor que cero, asienta su recepción en
// Bélanger con el mismo patrón del libro (movimiento y saldo en
// la misma transacción). Con cantidad 0 no se escribe ningún
// movimiento. La foto, si viene, ya quedó guardada como blob
// antes de llamar aquí (su clave llega en `photoBlobKey`).
export function quickCreateMarketProduct(
  db: AppDatabase,
  input: {
    name: string;
    categoryId: number;
    priceCents: number;
    qty: number;
    photoBlobKey: string | null;
    staffUserId: number | null;
  },
): { product: MarketProductRow; balance: number } {
  let result: { product: MarketProductRow; balance: number } | null = null;
  db.transaction((tx) => {
    const skuRows = tx
      .select({ sku: schema.marketProducts.sku })
      .from(schema.marketProducts)
      .all();
    const sku = nextMarketSku(skuRows.map((row) => row.sku));
    tx.insert(schema.marketProducts)
      .values({
        sku,
        barcode: null,
        brand: "",
        name: input.name,
        nameNormalized: normalizeMarketText(input.name),
        presentation: "",
        unit: "pieza",
        priceCents: input.priceCents,
        taxClass: "gravada",
        costCents: null,
        photoBlobKey: input.photoBlobKey,
        categoryId: input.categoryId,
        active: 1,
        orderLimit: null,
      })
      .run();
    const created = tx
      .select()
      .from(schema.marketProducts)
      .where(eq(schema.marketProducts.sku, sku))
      .all();
    const product = created[0];
    if (!product) throw new Error("No se pudo crear el producto.");
    let balance = 0;
    if (input.qty > 0) {
      tx.insert(schema.marketStockMovements)
        .values({
          productId: product.id,
          branch: MARKET_CENTRAL_BRANCH,
          kind: "recepcion",
          qty: input.qty,
          unitCostCents: null,
          orderId: null,
          staffUserId: input.staffUserId,
          note: "Recepción inicial (captura rápida)",
        })
        .run();
      tx.insert(schema.marketStock)
        .values({
          productId: product.id,
          branch: MARKET_CENTRAL_BRANCH,
          qty: input.qty,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [schema.marketStock.productId, schema.marketStock.branch],
          set: {
            qty: sql`${schema.marketStock.qty} + ${input.qty}`,
            updatedAt: new Date(),
          },
        })
        .run();
      const stockRows = tx
        .select({ qty: schema.marketStock.qty })
        .from(schema.marketStock)
        .where(
          and(
            eq(schema.marketStock.productId, product.id),
            eq(schema.marketStock.branch, MARKET_CENTRAL_BRANCH),
          ),
        )
        .all();
      balance = stockRows[0]?.qty ?? 0;
    }
    result = { product, balance };
  });
  if (!result) throw new Error("No se pudo crear el producto.");
  return result;
}
