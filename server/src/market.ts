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
export type MarketSlideRow = typeof schema.marketSlides.$inferSelect;

export const MARKET_CATEGORY_ICONS = [
  "despensa",
  "salsas",
  "bebidas",
  "botanas",
  "lacteos",
  "frutas",
  "congelados",
  "limpieza",
  "personal",
  "tienda",
] as const;

export const MARKET_UNITS = ["pieza", "peso"] as const;
export const MARKET_TAX_CLASSES = ["gravada", "tasa_cero"] as const;
// Tipos de movimiento que el Portal escribe: los de captura de
// inventario (Etapas 3 a 5) y las transferencias entre sucursales
// (Etapa 6). Los demás (venta, reserva, liberacion) quedan
// definidos en el libro para la Fase C.
export const MARKET_MOVEMENT_KINDS_WRITTEN = [
  "recepcion",
  "ajuste",
  "merma",
  "conteo",
  "transferencia_salida",
  "transferencia_entrada",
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
  // Apartado por transferencias pendientes/en tránsito en esa
  // sucursal (Etapa 6): lo disponible es qty − reserved.
  reserved: number;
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
  featured: boolean;
  offerPriceCents: number | null;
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
  featured: boolean;
  offerPriceCents: number | null;
  effectivePriceCents: number;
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

// Oferta real: hay precio de oferta guardado y es menor que el
// precio normal. Una oferta inválida (>= precio) se expone como
// null y no cambia el precio efectivo.
export function marketOfferPriceCents(row: {
  priceCents: number;
  offerPriceCents: number | null;
}): number | null {
  return row.offerPriceCents != null && row.offerPriceCents < row.priceCents
    ? row.offerPriceCents
    : null;
}

export function toMarketProductAdmin(
  row: MarketProductRow,
  stock: MarketStockView[],
): MarketProductAdminView {
  const offerPriceCents = marketOfferPriceCents(row);
  return {
    id: row.id,
    sku: row.sku,
    barcode: row.barcode,
    brand: row.brand,
    name: row.name,
    presentation: row.presentation,
    unit: row.unit,
    priceCents: row.priceCents,
    featured: row.featured === 1,
    offerPriceCents,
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
    list.push({ branch: row.branch, qty: row.qty, reserved: row.reserved });
    result.set(row.productId, list);
  }
  // Cada producto conoce sus tres sucursales, aunque nunca haya
  // tenido existencias en alguna (saldo 0 sin fila).
  for (const id of productIds) {
    const list = result.get(id) ?? [];
    for (const branch of BRANCHES) {
      if (!list.some((entry) => entry.branch === branch)) {
        list.push({ branch, qty: 0, reserved: 0 });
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
    // Clase fiscal elegida en el control «Sin impuesto / Con
    // impuesto» de la captura rápida (orden del dueño,
    // 2026-12-17): el formulario la preselecciona en «Sin
    // impuesto» (tasa_cero). Sin valor, nace tasa_cero.
    taxClass?: string;
  },
): { product: MarketProductRow; balance: number } {
  const taxClass = (MARKET_TAX_CLASSES as readonly string[]).includes(
    input.taxClass ?? "",
  )
    ? (input.taxClass as string)
    : "tasa_cero";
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
        taxClass,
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


// ---------- Etapa 6: órdenes de transferencia entre sucursales ----------
//
// Bélanger es el ÚNICO almacén físico del Market: las demás
// sucursales venden usando las existencias centrales, sin
// duplicar inventario. Transferir es una herramienta OPCIONAL
// de crecimiento, con ciclo de vida completo:
//
//   pendiente → en_transito → recibido
//   cancelado (SOLO desde pendiente)
//
// Una orden en tránsito ya salió físicamente y NO se puede
// cancelar: se resuelve recibiéndola en el destino, con
// diferencias si falta mercancía. Cada transición relee el
// estado DENTRO de su transacción y solo avanza desde el estado
// esperado: imposible recibir dos veces, imposible duplicar
// movimientos, imposible operar sobre una orden cerrada.
//
// Al crearla (pendiente), cada línea APARTA su cantidad en el
// origen (market_stock.reserved): lo disponible es siempre
// qty − reserved y ninguna línea puede apartar más que eso
// (prevención de inventario negativo). La reserva NO es un
// movimiento del libro físico: vive en la columna `reserved` y
// en las líneas de la orden. Al recibirse, por línea: el origen
// libera la reserva y baja su saldo con la salida (lo recibido)
// y la merma (la diferencia, con su motivo); el destino sube su
// saldo con la entrada. Salida, entrada y merma llevan el folio
// de la orden en su nota: el libro y la orden se enlazan solos.
// Cancelar desde pendiente solo libera reservas, sin escribir
// ningún movimiento.

export type MarketTransferRow = typeof schema.marketTransfers.$inferSelect;
export type MarketTransferLineRow =
  typeof schema.marketTransferLines.$inferSelect;

export const MARKET_TRANSFER_STATUSES = [
  "pendiente",
  "en_transito",
  "recibido",
  "cancelado",
] as const;

// El folio de una orden: «TR-0001», «TR-0002», … secuencial
// sobre los folios que ya existen en market_transfers.
export function nextMarketTransferFolio(existingFolios: string[]): string {
  let max = 0;
  for (const folio of existingFolios) {
    const match = /^TR-(\d+)$/.exec(folio);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return "TR-" + String(max + 1).padStart(4, "0");
}

// El valor económico de una orden, valuado al COSTO privado
// (la foto del costo guardada en cada línea al crearla): lo
// pedido y, tras la recepción, lo efectivamente recibido. Un
// producto sin costo capturado vale 0 en la suma.
export function marketTransferOrderedValueCents(
  lines: MarketTransferLineRow[],
): number {
  return lines.reduce(
    (sum, line) => sum + line.qty * (line.unitCostCents ?? 0),
    0,
  );
}

export function marketTransferReceivedValueCents(
  lines: MarketTransferLineRow[],
): number {
  return lines.reduce(
    (sum, line) => sum + (line.receivedQty ?? 0) * (line.unitCostCents ?? 0),
    0,
  );
}

type MarketTx = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

// Aplica un delta al saldo de (producto, sucursal) DENTRO de la
// transacción abierta del llamador y devuelve el saldo
// resultante. Es la mitad «saldo» del patrón del libro (la mitad
// «movimiento» la escribe cada operación con su kind y su nota).
function txApplyMarketStockDelta(
  tx: MarketTx,
  productId: number,
  branch: string,
  delta: number,
): number {
  tx.insert(schema.marketStock)
    .values({ productId, branch, qty: delta, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [schema.marketStock.productId, schema.marketStock.branch],
      set: {
        qty: sql`${schema.marketStock.qty} + ${delta}`,
        updatedAt: new Date(),
      },
    })
    .run();
  const rows = tx
    .select({ qty: schema.marketStock.qty })
    .from(schema.marketStock)
    .where(
      and(
        eq(schema.marketStock.productId, productId),
        eq(schema.marketStock.branch, branch),
      ),
    )
    .all();
  return rows[0]?.qty ?? 0;
}

// Ajusta lo APARTADO (reserved) de (producto, sucursal) dentro
// de la transacción: nace la fila de stock si aún no existe.
function txAdjustMarketReserved(
  tx: MarketTx,
  productId: number,
  branch: string,
  delta: number,
): void {
  tx.insert(schema.marketStock)
    .values({ productId, branch, qty: 0, reserved: delta, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [schema.marketStock.productId, schema.marketStock.branch],
      set: {
        reserved: sql`${schema.marketStock.reserved} + ${delta}`,
        updatedAt: new Date(),
      },
    })
    .run();
}

function txMarketStockPosition(
  tx: MarketTx,
  productId: number,
  branch: string,
): { qty: number; reserved: number } {
  const rows = tx
    .select({
      qty: schema.marketStock.qty,
      reserved: schema.marketStock.reserved,
    })
    .from(schema.marketStock)
    .where(
      and(
        eq(schema.marketStock.productId, productId),
        eq(schema.marketStock.branch, branch),
      ),
    )
    .all();
  return { qty: rows[0]?.qty ?? 0, reserved: rows[0]?.reserved ?? 0 };
}

function txInsertMarketMovement(
  tx: MarketTx,
  input: {
    productId: number;
    branch: string;
    kind: string;
    delta: number;
    staffUserId?: number | null;
    note?: string;
    // Orden del restaurante a la que pertenece el movimiento
    // (la «venta» y la «devolucion» de la fusión del carrito);
    // null en los movimientos de administración y transferencias.
    orderId?: number | null;
  },
): void {
  tx.insert(schema.marketStockMovements)
    .values({
      productId: input.productId,
      branch: input.branch,
      kind: input.kind,
      qty: input.delta,
      unitCostCents: null,
      orderId: input.orderId ?? null,
      staffUserId: input.staffUserId ?? null,
      note: input.note ?? "",
    })
    .run();
}

function txLoadMarketTransfer(
  tx: MarketTx,
  transferId: number,
): MarketTransferRow {
  const rows = tx
    .select()
    .from(schema.marketTransfers)
    .where(eq(schema.marketTransfers.id, transferId))
    .all();
  const transfer = rows[0];
  if (!transfer) throw new Error("Esa transferencia ya no existe.");
  return transfer;
}

function txLoadMarketTransferLines(
  tx: MarketTx,
  transferId: number,
): MarketTransferLineRow[] {
  return tx
    .select()
    .from(schema.marketTransferLines)
    .where(eq(schema.marketTransferLines.transferId, transferId))
    .orderBy(asc(schema.marketTransferLines.id))
    .all();
}

// Crea la orden en UNA transacción: encabezado (folio
// secuencial, estado pendiente), sus líneas con la foto del
// costo vigente de cada producto y el apartado de cada cantidad
// en el origen. Si alguna línea pide más que lo disponible
// (saldo − apartado), TODO se deshace: no nace media orden ni
// queda medio apartado. Las líneas repetidas del mismo producto
// se fusionan sumando (una línea por producto, como manda el
// índice único).
export function createMarketTransfer(
  db: AppDatabase,
  input: {
    fromBranch: string;
    toBranch: string;
    lines: { productId: number; qty: number }[];
    note?: string;
    staffUserId?: number | null;
  },
): MarketTransferRow {
  let result: MarketTransferRow | null = null;
  db.transaction((tx) => {
    assertMarketBranch(input.fromBranch);
    assertMarketBranch(input.toBranch);
    if (input.fromBranch === input.toBranch) {
      throw new Error(
        "El origen y el destino deben ser sucursales distintas.",
      );
    }
    const merged = new Map<number, number>();
    for (const line of input.lines) {
      if (!Number.isInteger(line.qty) || line.qty <= 0) {
        throw new Error(
          "Cada línea debe pedir una cantidad mayor que cero.",
        );
      }
      merged.set(
        line.productId,
        (merged.get(line.productId) ?? 0) + line.qty,
      );
    }
    if (merged.size === 0) {
      throw new Error("La transferencia necesita al menos un producto.");
    }
    const folioRows = tx
      .select({ folio: schema.marketTransfers.folio })
      .from(schema.marketTransfers)
      .all();
    const folio = nextMarketTransferFolio(folioRows.map((row) => row.folio));
    tx.insert(schema.marketTransfers)
      .values({
        folio,
        fromBranch: input.fromBranch,
        toBranch: input.toBranch,
        status: "pendiente",
        note: input.note ?? "",
        createdBy: input.staffUserId ?? null,
      })
      .run();
    const transfer = txLoadMarketTransferByFolio(tx, folio);
    for (const [productId, qty] of merged) {
      const products = tx
        .select()
        .from(schema.marketProducts)
        .where(eq(schema.marketProducts.id, productId))
        .all();
      const product = products[0];
      if (!product) throw new Error("Uno de los productos ya no existe.");
      if (product.active !== 1) {
        throw new Error(
          `«${product.name}» está inactivo: actívalo en el catálogo para transferirlo.`,
        );
      }
      const position = txMarketStockPosition(
        tx,
        productId,
        input.fromBranch,
      );
      const available = position.qty - position.reserved;
      if (qty > available) {
        throw new Error(
          `No hay disponible suficiente de «${product.name}» en el origen: quedan ${available} libres (saldo ${position.qty}, apartado ${position.reserved}) y se pidieron ${qty}.`,
        );
      }
      tx.insert(schema.marketTransferLines)
        .values({
          transferId: transfer.id,
          productId,
          qty,
          receivedQty: null,
          diffReason: "",
          unitCostCents: product.costCents,
        })
        .run();
      txAdjustMarketReserved(tx, productId, input.fromBranch, qty);
    }
    result = transfer;
  });
  if (!result) throw new Error("No se pudo crear la transferencia.");
  return result;
}

function txLoadMarketTransferByFolio(
  tx: MarketTx,
  folio: string,
): MarketTransferRow {
  const rows = tx
    .select()
    .from(schema.marketTransfers)
    .where(eq(schema.marketTransfers.folio, folio))
    .all();
  const transfer = rows[0];
  if (!transfer) throw new Error("No se pudo crear la transferencia.");
  return transfer;
}

// Envío: pendiente → en_transito, con responsable y fecha. La
// mercancía sigue apartada en el origen (su saldo aún no baja:
// baja al recibirse).
export function sendMarketTransfer(
  db: AppDatabase,
  input: { transferId: number; staffUserId?: number | null },
): MarketTransferRow {
  let result: MarketTransferRow | null = null;
  db.transaction((tx) => {
    const transfer = txLoadMarketTransfer(tx, input.transferId);
    if (transfer.status === "en_transito") {
      throw new Error("Esa transferencia ya está en tránsito.");
    }
    if (transfer.status === "recibido") {
      throw new Error("Esa transferencia ya fue recibida.");
    }
    if (transfer.status === "cancelado") {
      throw new Error("Esa transferencia está cancelada.");
    }
    tx.update(schema.marketTransfers)
      .set({
        status: "en_transito",
        sentBy: input.staffUserId ?? null,
        sentAt: new Date(),
      })
      .where(eq(schema.marketTransfers.id, transfer.id))
      .run();
    result = txLoadMarketTransfer(tx, transfer.id);
  });
  if (!result) throw new Error("No se pudo enviar la transferencia.");
  return result;
}

// Recepción: en_transito → recibido, confirmando POR LÍNEA lo
// que llegó. Todo en una transacción y validado completo antes
// de escribir: la confirmación debe cubrir TODAS las líneas,
// ninguna recibida puede superar lo pedido, y toda diferencia
// (recibido < pedido) exige su motivo. Por línea: el origen
// libera la reserva completa y baja su saldo por lo pedido
// entero — asentado como salida por lo recibido y merma por la
// diferencia, con el folio en ambas notas — y el destino sube
// su saldo con la entrada por lo recibido. Si la orden ya no
// está en tránsito, no se escribe nada: recibir dos veces es
// imposible.
export function receiveMarketTransfer(
  db: AppDatabase,
  input: {
    transferId: number;
    lines: { lineId: number; receivedQty: number; diffReason?: string }[];
    staffUserId?: number | null;
  },
): MarketTransferRow {
  let result: MarketTransferRow | null = null;
  db.transaction((tx) => {
    const transfer = txLoadMarketTransfer(tx, input.transferId);
    if (transfer.status === "recibido") {
      throw new Error("Esa transferencia ya fue recibida.");
    }
    if (transfer.status === "cancelado") {
      throw new Error("Esa transferencia está cancelada.");
    }
    if (transfer.status !== "en_transito") {
      throw new Error(
        "Solo se puede recibir una transferencia en tránsito: primero hay que enviarla.",
      );
    }
    const lines = txLoadMarketTransferLines(tx, transfer.id);
    const provided = new Map(
      input.lines.map((entry) => [entry.lineId, entry]),
    );
    if (
      provided.size !== lines.length ||
      lines.some((line) => !provided.has(line.id))
    ) {
      throw new Error(
        "Confirma todas las líneas de la transferencia, sin repetir ninguna.",
      );
    }
    // Validación completa ANTES de escribir un solo movimiento.
    for (const line of lines) {
      const entry = provided.get(line.id);
      if (!entry) continue;
      if (
        !Number.isInteger(entry.receivedQty) ||
        entry.receivedQty < 0 ||
        entry.receivedQty > line.qty
      ) {
        throw new Error(
          "Lo recibido en cada línea debe estar entre 0 y lo pedido.",
        );
      }
      const diff = line.qty - entry.receivedQty;
      if (diff > 0 && !(entry.diffReason ?? "").trim()) {
        throw new Error(
          "Cada diferencia pide su motivo: escribe qué pasó con lo que falta.",
        );
      }
    }
    for (const line of lines) {
      const entry = provided.get(line.id);
      if (!entry) continue;
      const received = entry.receivedQty;
      const diff = line.qty - received;
      const reason = diff > 0 ? (entry.diffReason ?? "").trim() : "";
      if (received > 0) {
        txInsertMarketMovement(tx, {
          productId: line.productId,
          branch: transfer.fromBranch,
          kind: "transferencia_salida",
          delta: -received,
          staffUserId: input.staffUserId,
          note: `Transferencia ${transfer.folio} · a ${transfer.toBranch}`,
        });
        txInsertMarketMovement(tx, {
          productId: line.productId,
          branch: transfer.toBranch,
          kind: "transferencia_entrada",
          delta: received,
          staffUserId: input.staffUserId,
          note: `Transferencia ${transfer.folio} · desde ${transfer.fromBranch}`,
        });
        txApplyMarketStockDelta(
          tx,
          line.productId,
          transfer.toBranch,
          received,
        );
      }
      if (diff > 0) {
        txInsertMarketMovement(tx, {
          productId: line.productId,
          branch: transfer.fromBranch,
          kind: "merma",
          delta: -diff,
          staffUserId: input.staffUserId,
          note: `Transferencia ${transfer.folio} · diferencia: ${reason}`,
        });
      }
      // El origen baja por lo PEDIDO entero (salida + merma) y
      // libera la reserva completa de la línea.
      txApplyMarketStockDelta(
        tx,
        line.productId,
        transfer.fromBranch,
        -line.qty,
      );
      txAdjustMarketReserved(
        tx,
        line.productId,
        transfer.fromBranch,
        -line.qty,
      );
      tx.update(schema.marketTransferLines)
        .set({ receivedQty: received, diffReason: reason })
        .where(eq(schema.marketTransferLines.id, line.id))
        .run();
    }
    tx.update(schema.marketTransfers)
      .set({
        status: "recibido",
        receivedBy: input.staffUserId ?? null,
        receivedAt: new Date(),
      })
      .where(eq(schema.marketTransfers.id, transfer.id))
      .run();
    result = txLoadMarketTransfer(tx, transfer.id);
  });
  if (!result) throw new Error("No se pudo recibir la transferencia.");
  return result;
}

// Cancelación: SOLO desde pendiente. Libera las reservas de
// todas las líneas y no escribe ningún movimiento (la mercancía
// nunca se movió). Desde en_transito NO se cancela: la orden se
// resuelve recibiéndola, con diferencias si falta mercancía.
export function cancelMarketTransfer(
  db: AppDatabase,
  input: { transferId: number; staffUserId?: number | null },
): MarketTransferRow {
  let result: MarketTransferRow | null = null;
  db.transaction((tx) => {
    const transfer = txLoadMarketTransfer(tx, input.transferId);
    if (transfer.status === "en_transito") {
      throw new Error(
        "Una transferencia en tránsito no se puede cancelar: se resuelve recibiéndola en el destino, con diferencias si falta mercancía.",
      );
    }
    if (transfer.status === "recibido") {
      throw new Error("Esa transferencia ya fue recibida.");
    }
    if (transfer.status === "cancelado") {
      throw new Error("Esa transferencia ya está cancelada.");
    }
    const lines = txLoadMarketTransferLines(tx, transfer.id);
    for (const line of lines) {
      txAdjustMarketReserved(
        tx,
        line.productId,
        transfer.fromBranch,
        -line.qty,
      );
    }
    tx.update(schema.marketTransfers)
      .set({
        status: "cancelado",
        cancelledBy: input.staffUserId ?? null,
        cancelledAt: new Date(),
      })
      .where(eq(schema.marketTransfers.id, transfer.id))
      .run();
    result = txLoadMarketTransfer(tx, transfer.id);
  });
  if (!result) throw new Error("No se pudo cancelar la transferencia.");
  return result;
}

// ---------- Venta y devolución de una orden (fusión del carrito) ----------
//
// La orden del restaurante consume el inventario del Market AL
// CREARSE, dentro de la MISMA transacción que la inserta: si
// alguna línea no alcanza, la excepción deshace todo y no nace
// ni la orden ni medio movimiento. El pool vendible es el de la
// vitrina de la Etapa 7: lo vendible de la sucursal del pedido
// (saldo − apartados de transferencias) MÁS lo vendible de la
// bodega central Bélanger. El consumo se cobra primero de la
// sucursal del pedido y el resto de Bélanger, y cada movimiento
// «venta» guarda la sucursal de la que salió, para que la
// devolución regrese cada pieza a SU sucursal.
export function txConsumeMarketStockForOrder(
  tx: MarketTx,
  input: {
    orderId: number;
    orderBranch: string;
    lines: { productId: number; qty: number; name: string }[];
  },
): void {
  for (const line of input.lines) {
    if (!Number.isInteger(line.qty) || line.qty <= 0) continue;
    const branches =
      input.orderBranch === MARKET_CENTRAL_BRANCH
        ? [MARKET_CENTRAL_BRANCH]
        : [input.orderBranch, MARKET_CENTRAL_BRANCH];
    let remaining = line.qty;
    for (const branch of branches) {
      if (remaining <= 0) break;
      const position = txMarketStockPosition(tx, line.productId, branch);
      const sellable = Math.max(0, position.qty - position.reserved);
      const draw = Math.min(remaining, sellable);
      if (draw <= 0) continue;
      txApplyMarketStockDelta(tx, line.productId, branch, -draw);
      txInsertMarketMovement(tx, {
        productId: line.productId,
        branch,
        kind: "venta",
        delta: -draw,
        orderId: input.orderId,
        note: `Venta · Pedido ${input.orderId}`,
      });
      remaining -= draw;
    }
    if (remaining > 0) {
      throw new Error(
        `No hay existencia suficiente de «${line.name}» en Mariachi Market. Quita ese producto o baja la cantidad y vuelve a intentarlo.`,
      );
    }
  }
}

// La devolución de una orden anulada o reembolsada: por cada
// movimiento «venta» de la orden sin su «devolucion», regresa la
// cantidad a la MISMA sucursal de la que salió y asienta la
// devolución enlazada a la orden. Idempotente: correrla dos
// veces no duplica nada (la segunda no encuentra ventas sin
// devolver). Corre en su propia transacción; quien la llama la
// envuelve en try/catch para que un fallo del libro jamás
// bloquee la anulación misma.
export function returnMarketStockForOrder(
  db: AppDatabase,
  orderId: number,
): void {
  db.transaction((tx) => {
    const sales = tx
      .select()
      .from(schema.marketStockMovements)
      .where(
        and(
          eq(schema.marketStockMovements.orderId, orderId),
          eq(schema.marketStockMovements.kind, "venta"),
        ),
      )
      .all();
    if (sales.length === 0) return;
    const returns = tx
      .select()
      .from(schema.marketStockMovements)
      .where(
        and(
          eq(schema.marketStockMovements.orderId, orderId),
          eq(schema.marketStockMovements.kind, "devolucion"),
        ),
      )
      .all();
    const returnedKeys = new Set(
      returns.map((row) => `${row.productId}|${row.branch}`),
    );
    for (const sale of sales) {
      const key = `${sale.productId}|${sale.branch}`;
      if (returnedKeys.has(key)) continue;
      const back = -sale.qty;
      if (back <= 0) continue;
      txApplyMarketStockDelta(tx, sale.productId, sale.branch, back);
      txInsertMarketMovement(tx, {
        productId: sale.productId,
        branch: sale.branch,
        kind: "devolucion",
        delta: back,
        orderId,
        note: `Devolución por anulación · Pedido ${orderId}`,
      });
      returnedKeys.add(key);
    }
  });
}
