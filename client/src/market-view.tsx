// Mariachi Market (Etapa 7) — la vista del CLIENTE del
// supermercado dentro de El Mariachi Pedidos: portada con logotipo
// propio, buscador, carrusel de láminas, círculos de categorías,
// «Los más vendidos», «Ofertas de la semana» y la rejilla general
// en dos columnas, todo espejando el lenguaje de Inicio (fondo
// blanco, rojo var(--accent), tarjetas limpias).
//
// El carrito del Market es el MISMO carrito del restaurante
// desde la fusión (orden del dueño, 2026-12-17): las líneas
// viven en la App (localStorage) marcadas como Market, entran a
// la misma orden y al mismo total, y el servidor las separa por
// dentro (impuestos por línea, inventario y reportes). Los
// nombres de productos y categorías son DATOS del dueño: se
// pintan tal cual, sin traducir; todo texto de interfaz pasa
// por useLang().t.

import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { useLang } from "./i18n";

// ---------- Contrato con el servidor (Etapa 7) ----------
//
// Las acciones públicas marketHome / marketStorefront /
// marketGetProduct las implementa el frente de servidor en
// paralelo contra este mismo contrato; aquí se tipan tal cual y se
// consume `api` a través de esta fachada para no depender de que
// ya estén en el tipo Actions mientras ambos frentes aterrizan.

export interface MarketProduct {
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
  stockQty: number;
  sellable: boolean;
  soldOutManual: boolean;
  featured: boolean;
  offerPriceCents: number | null;
  effectivePriceCents: number;
}

export interface MarketCategory {
  id: number;
  parentId: number | null;
  name: string;
  sortOrder: number;
  icon: string;
}

export interface MarketSlide {
  id: number;
  title: string;
  imageUrl: string | null;
  linkType: string | null;
  linkId: number | null;
}

interface MarketHomeData {
  preview: boolean;
  categories: MarketCategory[];
  slides: MarketSlide[];
  featured: MarketProduct[];
  offers: MarketProduct[];
}

interface MarketStorefrontData {
  preview: boolean;
  categories: MarketCategory[];
  products: MarketProduct[];
  total: number;
  page: number;
  pageSize: number;
}

const marketApi = api as unknown as {
  marketHome: (args: {
    branch: string;
    staffToken?: string;
  }) => Promise<MarketHomeData>;
  marketStorefront: (args: {
    branch: string;
    categoryId?: number;
    query?: string;
    page?: number;
    pageSize?: number;
    staffToken?: string;
  }) => Promise<MarketStorefrontData>;
  marketGetProduct: (args: {
    branch: string;
    productId: number;
    staffToken?: string;
  }) => Promise<{ preview: boolean; product: MarketProduct }>;
};

const PAGE_SIZE = 24;

export interface MarketCartLine {
  productId: number;
  name: string;
  presentation: string;
  priceCents: number;
  photoUrl: string | null;
  qty: number;
  maxQty: number;
  // Clase fiscal del producto («gravada» | «tasa_cero») y su
  // unidad («pieza» | «peso»): el carrito las usa para mostrar el
  // mismo desglose que el servidor cobra (el servidor recalcula
  // todo desde su catálogo al crear la orden; esto es solo la
  // vista). Las líneas guardadas en el aparato antes de la
  // fusión no las traen: la App las lee con «gravada»/«pieza»
  // por defecto.
  taxClass: string;
  unit: string;
}

// El vuelo de la foto a la bolsa al agregar (el mismo efecto de
// los platillos): la tarjeta o la ficha pasan la foto y el recto
// de su imagen y la App lanza el clon hacia la bolsa.
export interface MarketAddFlight {
  photo: string;
  rect: DOMRect;
}

export type MarketOnAdd = (
  product: MarketProduct,
  qty: number,
  flight?: MarketAddFlight,
) => void;

// El total de UNA línea del carrito Market: por pieza es
// precio × cantidad; por PESO, el precio es por kilo y la
// cantidad son gramos (round(precio × gramos / 1000)), igual
// que el servidor.
export function marketLineTotalCents(line: MarketCartLine): number {
  return line.unit === "peso"
    ? Math.round((line.priceCents * line.qty) / 1000)
    : line.priceCents * line.qty;
}

// Los totales de la parte Market del carrito, con la MISMA
// fórmula del servidor: la cubeta gravada paga TPS = round(5%) y
// TVQ = round(9.975%); la tasa_cero aporta $0.
export function marketCartTotals(lines: MarketCartLine[]): {
  subtotal: number;
  gravada: number;
  tps: number;
  tvq: number;
} {
  let subtotal = 0;
  let gravada = 0;
  for (const line of lines) {
    const total = marketLineTotalCents(line);
    subtotal += total;
    if (line.taxClass === "gravada") gravada += total;
  }
  return {
    subtotal,
    gravada,
    tps: Math.round(gravada / 20),
    tvq: Math.round((gravada * 399) / 4000),
  };
}

const money = (cents: number) => "$" + (cents / 100).toFixed(2);

// Tope comprable de un producto: el menor entre el stock vendible
// y su límite por pedido (si el dueño le puso uno).
function maxQtyFor(product: MarketProduct): number {
  return Math.max(
    0,
    Math.min(product.stockQty, product.orderLimit ?? product.stockQty),
  );
}

// ---------- Iconos de categoría ----------
//
// SVG en línea, trazo currentColor, mismo estilo que los iconos de
// navegación de App.tsx (viewBox 24, strokeWidth 1.9). La clave es
// la que el dueño elige en el Portal para cada categoría raíz.

const CATEGORY_ICONS: Record<string, ReactNode> = {
  // Despensa: frasco con tapa.
  despensa: (
    <>
      <path d="M9 3h6" />
      <path d="M10 3v2.1c-1 .5-1.7 1.4-1.7 2.7V19a2.2 2.2 0 0 0 2.2 2.2h3a2.2 2.2 0 0 0 2.2-2.2V7.8c0-1.3-.7-2.2-1.7-2.7V3" />
      <path d="M8.3 12h7.4" />
    </>
  ),
  // Salsas: botella con un chile dentro.
  salsas: (
    <>
      <path d="M10 2.8h4" />
      <path d="M10.8 2.8v2.9L9.6 8.1V20a1.9 1.9 0 0 0 1.9 1.9h1a1.9 1.9 0 0 0 1.9-1.9V8.1l-1.2-2.4V2.8" />
      <path d="M12 12.2c1.1 1 1.1 2.7 0 3.9-1.1-1.2-1.1-2.9 0-3.9z" />
    </>
  ),
  // Bebidas: botella de refresco con burbujas.
  bebidas: (
    <>
      <path d="M10.2 2.8h3.6" />
      <path d="M10.9 2.8v3L9.7 8.2V20a1.9 1.9 0 0 0 1.9 1.9h.8a1.9 1.9 0 0 0 1.9-1.9V8.2l-1.2-2.4v-3" />
      <circle cx="11.2" cy="13.5" r="0.4" />
      <circle cx="12.9" cy="16.5" r="0.4" />
      <circle cx="11.4" cy="18.6" r="0.4" />
    </>
  ),
  // Botanas: bolsa de botana con el borde ondulado.
  botanas: (
    <>
      <path d="M6.2 4.6h11.6l-.9 14.8a2 2 0 0 1-2 1.9H9.1a2 2 0 0 1-2-1.9z" />
      <path d="M6.4 4.6c1.1 1 2.3 1 3.4 0 1.1 1 2.3 1 3.4 0 1.1 1 2.3 1 3.4 0" />
      <rect x="9.6" y="11" width="4.8" height="4" rx="1" />
    </>
  ),
  // Lácteos: huevo con su yema.
  lacteos: (
    <>
      <path d="M12 3.4c2.9 0 5.6 5.1 5.6 9.5a5.6 5.6 0 1 1-11.2 0C6.4 8.5 9.1 3.4 12 3.4z" />
      <circle cx="12" cy="13.6" r="2.1" />
    </>
  ),
  // Frutas: manzana con hoja.
  frutas: (
    <>
      <path d="M12 7.6c.9-2.1 2.7-3.2 4.6-3-.1 2-1.4 3.5-3.3 3.9" />
      <path d="M12 8.2c-1.2-1-3-1.2-4.4-.3C5.5 9.3 5.1 12 6.3 15.3c.9 2.5 2.4 4.7 3.9 4.7 1 0 1.3-.4 1.8-.4s.8.4 1.8.4c1.5 0 3-2.2 3.9-4.7 1.2-3.3.8-6-1.3-7.4-1.4-.9-3.2-.7-4.4.3z" />
    </>
  ),
  // Congelados: copo de nieve.
  congelados: (
    <>
      <path d="M12 3v18" />
      <path d="M5.2 6.8l13.6 10.4" />
      <path d="M18.8 6.8L5.2 17.2" />
      <path d="M12 3l-2 2.2M12 3l2 2.2M12 21l-2-2.2M12 21l2-2.2" />
    </>
  ),
  // Limpieza: atomizador.
  limpieza: (
    <>
      <path d="M10.2 9.2h4.6V20a1.9 1.9 0 0 1-1.9 1.9h-.8a1.9 1.9 0 0 1-1.9-1.9z" />
      <path d="M10.2 9.2V6.8h4.6v2.4" />
      <path d="M12.5 6.8V4.4h5.6l1.1 2.4h-3.9" />
      <path d="M20.2 10.5h.01M19.4 13h.01M20.4 15.6h.01" />
    </>
  ),
  // Cuidado personal: botella con dosificador.
  personal: (
    <>
      <path d="M9.6 10.2h5.8V20a1.9 1.9 0 0 1-1.9 1.9h-2A1.9 1.9 0 0 1 9.6 20z" />
      <path d="M11.1 10.2V7.2h2.8v3" />
      <path d="M12.5 7.2V4.6h5.6" />
    </>
  ),
  // Tienda: fachada con toldo.
  tienda: (
    <>
      <path d="M4.5 9.6L6.1 4.2h11.8l1.6 5.4a2.7 2.7 0 0 1-5.2.8 2.8 2.8 0 0 1-4.6 0 2.7 2.7 0 0 1-5.2-.8z" />
      <path d="M6 12.6V20h12v-7.4" />
      <path d="M9.6 20v-4.6h4.8V20" />
    </>
  ),
  // Por defecto: cuadrícula de cuatro.
  default: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.6" />
      <rect x="13" y="4" width="7" height="7" rx="1.6" />
      <rect x="4" y="13" width="7" height="7" rx="1.6" />
      <rect x="13" y="13" width="7" height="7" rx="1.6" />
    </>
  ),
};

function CategoryGlyph({
  icon,
  className,
}: {
  icon: string;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className ?? "h-6 w-6"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {CATEGORY_ICONS[icon] ?? CATEGORY_ICONS.default}
    </svg>
  );
}

// ---------- Tarjeta de producto ----------

function ProductCard({
  product,
  line,
  onAdd,
  onSetQty,
  onOpen,
}: {
  product: MarketProduct;
  line: MarketCartLine | undefined;
  onAdd: MarketOnAdd;
  onSetQty: (productId: number, qty: number) => void;
  onOpen: (product: MarketProduct) => void;
}) {
  const { t } = useLang();
  const hasOffer = product.offerPriceCents != null;
  const photo = product.cardPhotoUrl ?? product.photoUrl;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(product)}
      onKeyDown={(event) => {
        if (event.key === "Enter") onOpen(product);
      }}
      className="cursor-pointer overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5"
    >
      <div className="relative aspect-square">
        {photo ? (
          <img
            src={photo}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-contain p-3"
          />
        ) : null}
        {hasOffer ? (
          <span className="absolute left-2 top-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold text-white">
            {t("Oferta")}
          </span>
        ) : null}
        {!product.sellable ? (
          <>
            <span className="absolute inset-0 bg-white/60" />
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black px-3 py-1 text-xs font-bold text-white">
              {t("Agotado")}
            </span>
          </>
        ) : line ? (
          <span
            className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black px-1.5 py-1 text-white shadow-md"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              aria-label={t("Quitar uno")}
              onClick={() => onSetQty(product.id, line.qty - 1)}
              className="flex h-7 w-7 items-center justify-center rounded-full text-lg font-bold leading-none"
            >
              −
            </button>
            <span className="min-w-5 text-center text-sm font-bold tabular-nums">
              {line.qty}
            </span>
            <button
              type="button"
              aria-label={t("Agregar uno")}
              disabled={line.qty >= line.maxQty}
              onClick={() => onSetQty(product.id, line.qty + 1)}
              className="flex h-7 w-7 items-center justify-center rounded-full text-lg font-bold leading-none disabled:opacity-40"
            >
              +
            </button>
          </span>
        ) : (
          <button
            type="button"
            aria-label={t("Agregar al carrito")}
            onClick={(event) => {
              event.stopPropagation();
              // La foto del producto vuela a la bolsa, como la de
              // los platillos: el clon sale del recto de la imagen
              // de ESTA tarjeta (o del botón si no hay foto).
              const card = event.currentTarget.closest("div");
              const img = card?.parentElement?.querySelector("img");
              const rect = (img ?? event.currentTarget).getBoundingClientRect();
              onAdd(product, 1, {
                photo: product.cardPhotoUrl ?? product.photoUrl ?? "",
                rect,
              });
            }}
            className="absolute bottom-2 right-2 flex h-10 w-10 items-center justify-center rounded-full bg-black text-xl font-bold text-white shadow-md"
          >
            +
          </button>
        )}
      </div>
      <div className="px-3 pb-3">
        <p className="line-clamp-2 text-sm font-semibold leading-snug">
          {product.name}
        </p>
        {product.presentation ? (
          <p className="mt-0.5 truncate text-sm text-[var(--dim)]">
            {product.presentation}
          </p>
        ) : null}
        <p className="mt-1 flex items-baseline gap-1.5">
          <span
            className={
              "font-bold tabular-nums " +
              (hasOffer ? "text-[var(--accent)]" : "")
            }
          >
            {money(product.effectivePriceCents)}
            {product.unit === "peso" ? " / kg" : ""}
          </span>
          {hasOffer ? (
            <span className="text-sm tabular-nums text-[var(--dim)] line-through">
              {money(product.priceCents)}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
}

function ProductGrid({
  products,
  cartById,
  onAdd,
  onSetQty,
  onOpen,
}: {
  products: MarketProduct[];
  cartById: Map<number, MarketCartLine>;
  onAdd: MarketOnAdd;
  onSetQty: (productId: number, qty: number) => void;
  onOpen: (product: MarketProduct) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {products.map((product) => (
        <ProductCard
          key={product.id}
          product={product}
          line={cartById.get(product.id)}
          onAdd={onAdd}
          onSetQty={onSetQty}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

// ---------- Ficha de producto ----------

function ProductSheet({
  branch,
  staffToken,
  fallback,
  productId,
  onAdd,
  onClose,
}: {
  branch: string;
  staffToken?: string;
  fallback: MarketProduct | null;
  productId: number;
  onAdd: MarketOnAdd;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [qty, setQty] = useState(1);
  const fresh = useQuery({
    queryKey: ["market-product", branch, productId, staffToken ?? ""],
    queryFn: () =>
      marketApi.marketGetProduct({
        branch,
        productId,
        ...(staffToken ? { staffToken } : {}),
      }),
  });
  const product = fresh.data?.product ?? fallback;
  if (!product) {
    return (
      <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
        <div
          className="w-full rounded-t-3xl bg-[var(--surface)] p-6"
          onClick={(event) => event.stopPropagation()}
        >
          <p className="text-center text-sm text-[var(--dim)]">…</p>
        </div>
      </div>
    );
  }
  const hasOffer = product.offerPriceCents != null;
  const maxQty = maxQtyFor(product);
  const clampedQty = Math.min(Math.max(1, qty), Math.max(1, maxQty));
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={product.name}
        className="max-h-[88vh] w-full overflow-y-auto rounded-t-3xl bg-[var(--surface)] px-5 pb-8 pt-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold leading-snug">{product.name}</h3>
            {product.presentation ? (
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {product.presentation}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Cerrar")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--space-surface-alt)]"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {product.photoUrl ? (
          <img
            src={product.photoUrl}
            alt={product.name}
            className="mx-auto mt-3 max-h-64 w-full object-contain"
          />
        ) : null}
        <p className="mt-3 flex items-baseline gap-2">
          <span
            className={
              "text-xl font-bold tabular-nums " +
              (hasOffer ? "text-[var(--accent)]" : "")
            }
          >
            {money(product.effectivePriceCents)}
            {product.unit === "peso" ? " / kg" : ""}
          </span>
          {hasOffer ? (
            <span className="tabular-nums text-[var(--dim)] line-through">
              {money(product.priceCents)}
            </span>
          ) : null}
          {hasOffer ? (
            <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold text-white">
              {t("Oferta")}
            </span>
          ) : null}
        </p>
        {!product.sellable ? (
          <p className="mt-4 rounded-full bg-black px-3 py-1.5 text-center text-sm font-bold text-white">
            {t("Agotado")}
          </p>
        ) : (
          <>
            {product.stockQty <= 5 ? (
              <p className="mt-2 text-sm font-semibold text-[var(--accent)]">
                {t("Solo quedan {n}", { n: product.stockQty })}
              </p>
            ) : null}
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                aria-label={t("Quitar uno")}
                disabled={clampedQty <= 1}
                onClick={() => setQty(clampedQty - 1)}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-xl font-bold disabled:opacity-40"
              >
                −
              </button>
              <span className="min-w-8 text-center text-lg font-bold tabular-nums">
                {clampedQty}
              </span>
              <button
                type="button"
                aria-label={t("Agregar uno")}
                disabled={clampedQty >= maxQty}
                onClick={() => setQty(clampedQty + 1)}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--space-surface-alt)] text-xl font-bold disabled:opacity-40"
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={(event) => {
                // El vuelo a la bolsa sale de la foto de la ficha.
                const dialog = event.currentTarget.closest("[role='dialog']");
                const img = dialog?.querySelector("img");
                const rect = (img ?? event.currentTarget).getBoundingClientRect();
                onAdd(product, clampedQty, {
                  photo: product.photoUrl ?? "",
                  rect,
                });
                onClose();
              }}
              className="mt-5 min-h-12 w-full rounded-full bg-black font-bold text-white"
            >
              {t("Agregar al carrito")} ·{" "}
              {money(
                product.unit === "peso"
                  ? Math.round(
                      (product.effectivePriceCents * clampedQty) / 1000,
                    )
                  : product.effectivePriceCents * clampedQty,
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Vista principal ----------

type MarketMode = "home" | "categoria" | "busqueda";

export function MarketView(props: {
  branch: string;
  staffToken?: string;
  preview: boolean;
  cartLines: MarketCartLine[];
  onAddLine: MarketOnAdd;
  onSetQty: (productId: number, qty: number) => void;
}) {
  const { t } = useLang();
  const { branch, staffToken } = props;
  const tokenArg = staffToken ? { staffToken } : {};

  const [mode, setMode] = useState<MarketMode>("home");
  const [rootId, setRootId] = useState<number | null>(null);
  const [childId, setChildId] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<MarketProduct[]>([]);
  const [sheet, setSheet] = useState<{
    productId: number;
    fallback: MarketProduct | null;
  } | null>(null);

  const home = useQuery({
    queryKey: ["market-home", branch, staffToken ?? ""],
    queryFn: () => marketApi.marketHome({ branch, ...tokenArg }),
  });
  const categories = useMemo(
    () => home.data?.categories ?? [],
    [home.data],
  );
  const roots = useMemo(
    () =>
      categories
        .filter((category) => category.parentId == null)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories],
  );
  const children = useMemo(
    () =>
      rootId == null
        ? []
        : categories
            .filter((category) => category.parentId === rootId)
            .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories, rootId],
  );

  const effectiveCategoryId =
    mode === "categoria" ? (childId ?? rootId ?? undefined) : undefined;
  const effectiveQuery = mode === "busqueda" ? query : undefined;

  const storefront = useQuery({
    queryKey: [
      "market-storefront",
      branch,
      staffToken ?? "",
      mode,
      effectiveCategoryId ?? 0,
      effectiveQuery ?? "",
      page,
    ],
    queryFn: () =>
      marketApi.marketStorefront({
        branch,
        ...(effectiveCategoryId != null
          ? { categoryId: effectiveCategoryId }
          : {}),
        ...(effectiveQuery ? { query: effectiveQuery } : {}),
        page,
        pageSize: PAGE_SIZE,
        ...tokenArg,
      }),
  });

  // Acumulado paginado: la página 1 reemplaza; las siguientes se
  // anexan sin duplicar (por si el catálogo se mueve entre páginas).
  useEffect(() => {
    const data = storefront.data;
    if (!data) return;
    setItems((prev) => {
      if (data.page <= 1) return data.products;
      const seen = new Set(prev.map((product) => product.id));
      return [
        ...prev,
        ...data.products.filter((product) => !seen.has(product.id)),
      ];
    });
  }, [storefront.data]);

  const resetList = () => {
    setPage(1);
    setItems([]);
  };
  const goHome = () => {
    setMode("home");
    setRootId(null);
    setChildId(null);
    resetList();
  };
  const selectCategory = (category: MarketCategory) => {
    if (category.parentId == null) {
      setRootId(category.id);
      setChildId(null);
    } else {
      setRootId(category.parentId);
      setChildId(category.id);
    }
    setMode("categoria");
    resetList();
  };
  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const value = searchInput.trim();
    if (!value) return;
    setQuery(value);
    setMode("busqueda");
    resetList();
  };
  const clearSearch = () => {
    setSearchInput("");
    setQuery("");
    goHome();
  };

  const cartById = useMemo(() => {
    const map = new Map<number, MarketCartLine>();
    for (const line of props.cartLines) map.set(line.productId, line);
    return map;
  }, [props.cartLines]);

  const openProduct = (product: MarketProduct) =>
    setSheet({ productId: product.id, fallback: product });

  const total = storefront.data?.total ?? 0;
  const selectedCategory =
    categories.find((category) => category.id === (childId ?? rootId)) ??
    null;

  const gridProps = {
    cartById,
    onAdd: props.onAddLine,
    onSetQty: props.onSetQty,
    onOpen: openProduct,
  };

  return (
    // pb-28 EXTRA al final: la barra flotante (Inicio · Market ·
    // Pedidos + bolsa) es fija y la última fila de productos debe
    // poder subir hasta quedar ENTERA por encima de ella — sin
    // este colchón, los precios y los botones «+» de la última
    // fila quedaban debajo de la barra (captura de Brian).
    <main className="customer-main pb-28">
      {/* La sucursal, la ubicación y el Crédito viven en el
          encabezado COMPARTIDO de la app (el mismo de Inicio):
          aquí NO se repiten. La fila propia que el Market traía
          (ubicación + Crédito) se le encimaba a ese encabezado y
          apretaba todo el bloque superior (captura de Brian,
          2026-12-17): se quitó, y el encabezado compartido ahora
          muestra su pastilla de Crédito también en esta vista. */}
      {props.preview ? (
        <p className="mt-2">
          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
            {t("Vista previa")}
          </span>
        </p>
      ) : null}

      {/* Logotipo del Market. */}
      <div className="mt-4 text-center">
        <p className="font-serif text-3xl font-bold tracking-wide text-black">
          MARIACHI
        </p>
        <p className="text-sm font-bold tracking-[0.55em] text-[var(--accent)]">
          M A R K E T
        </p>
      </div>

      {/* Buscador propio del Market. */}
      <form
        onSubmit={submitSearch}
        className="mt-4 flex items-center gap-2 rounded-full bg-[var(--space-surface-alt)] px-4 py-2.5"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-[var(--dim)]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="M20.5 20.5L16.7 16.7" />
        </svg>
        <input
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder={t("Buscar en Mariachi Market")}
          aria-label={t("Buscar en Mariachi Market")}
          className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--dim)]"
        />
        {searchInput || mode === "busqueda" ? (
          <button
            type="button"
            onClick={clearSearch}
            aria-label={t("Cerrar")}
            className="shrink-0 font-bold text-[var(--dim)]"
          >
            ✕
          </button>
        ) : null}
      </form>

      {/* Carrusel de láminas. */}
      {mode === "home" && home.data && home.data.slides.length > 0 ? (
        <div className="mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1">
          {home.data.slides.map((slide) => (
            <button
              key={slide.id}
              type="button"
              onClick={() => {
                if (slide.linkType === "categoria" && slide.linkId != null) {
                  const category = categories.find(
                    (candidate) => candidate.id === slide.linkId,
                  );
                  if (category) selectCategory(category);
                } else if (
                  slide.linkType === "producto" &&
                  slide.linkId != null
                ) {
                  setSheet({ productId: slide.linkId, fallback: null });
                }
              }}
              className="relative w-[86%] shrink-0 snap-center overflow-hidden rounded-3xl"
            >
              {slide.imageUrl ? (
                <img
                  src={slide.imageUrl}
                  alt={slide.title}
                  className="aspect-[2.6/1] w-full object-cover"
                />
              ) : (
                <span className="block aspect-[2.6/1] w-full bg-[var(--space-surface-alt)]" />
              )}
              {slide.title ? (
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-4 pb-3 pt-8 text-left text-base font-bold text-white">
                  {slide.title}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {/* Círculos de categorías. */}
      <div className="mt-4 flex gap-3 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={goHome}
          className="flex w-16 shrink-0 flex-col items-center gap-1.5"
        >
          <span
            className={
              "flex h-14 w-14 items-center justify-center rounded-full " +
              (mode === "home"
                ? "bg-[var(--accent)] text-white"
                : "bg-white text-[var(--text)] shadow-md ring-1 ring-black/5")
            }
          >
            <CategoryGlyph icon="default" />
          </span>
          <span className="w-full truncate text-center text-xs font-medium">
            {t("Todo")}
          </span>
        </button>
        {roots.map((category) => {
          const selected =
            mode === "categoria" && rootId === category.id;
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => selectCategory(category)}
              className="flex w-16 shrink-0 flex-col items-center gap-1.5"
            >
              <span
                className={
                  "flex h-14 w-14 items-center justify-center rounded-full " +
                  (selected
                    ? "bg-[var(--accent)] text-white"
                    : "bg-white text-[var(--text)] shadow-md ring-1 ring-black/5")
                }
              >
                <CategoryGlyph icon={category.icon} />
              </span>
              <span className="w-full truncate text-center text-xs font-medium">
                {category.name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Chips de subcategorías de la raíz elegida. */}
      {mode === "categoria" && children.length > 0 ? (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => {
              setChildId(null);
              resetList();
            }}
            className={
              "shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold " +
              (childId == null
                ? "bg-black text-white"
                : "bg-[var(--space-surface-alt)] text-[var(--text)]")
            }
          >
            {t("Todo")}
          </button>
          {children.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => {
                setChildId(category.id);
                resetList();
              }}
              className={
                "shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold " +
                (childId === category.id
                  ? "bg-black text-white"
                  : "bg-[var(--space-surface-alt)] text-[var(--text)]")
              }
            >
              {category.name}
            </button>
          ))}
        </div>
      ) : null}

      {/* Secciones según el modo. */}
      {mode === "home" ? (
        <>
          {home.data && home.data.featured.length > 0 ? (
            <section className="mt-6">
              <h2 className="mb-3 text-lg font-bold">
                {t("Los más vendidos")}
              </h2>
              <ProductGrid products={home.data.featured} {...gridProps} />
            </section>
          ) : null}
          {home.data && home.data.offers.length > 0 ? (
            <section className="mt-6">
              <h2 className="mb-3 text-lg font-bold">
                {t("Ofertas de la semana")}
              </h2>
              <ProductGrid products={home.data.offers} {...gridProps} />
            </section>
          ) : null}
          <section className="mt-6">
            <h2 className="mb-3 text-lg font-bold">{t("Todo el Market")}</h2>
            <ProductGrid products={items} {...gridProps} />
          </section>
        </>
      ) : mode === "categoria" ? (
        <section className="mt-6">
          <h2 className="mb-3 text-lg font-bold">
            {selectedCategory?.name ?? ""}
          </h2>
          <ProductGrid products={items} {...gridProps} />
        </section>
      ) : (
        <section className="mt-6">
          <h2 className="mb-3 text-lg font-bold">
            {t("Resultados para «{query}»", { query })}
          </h2>
          {!storefront.isPending && items.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--dim)]">
              {t("Sin resultados para «{query}»", { query })}
            </p>
          ) : (
            <ProductGrid products={items} {...gridProps} />
          )}
        </section>
      )}

      {items.length < total ? (
        <div className="mt-5 text-center">
          <button
            type="button"
            disabled={storefront.isFetching}
            onClick={() => setPage((current) => current + 1)}
            className="min-h-11 rounded-full bg-[var(--space-surface-alt)] px-6 font-semibold disabled:opacity-50"
          >
            {t("Cargar más")}
          </button>
        </div>
      ) : null}

      {sheet ? (
        <ProductSheet
          key={sheet.productId}
          branch={branch}
          staffToken={staffToken}
          fallback={sheet.fallback}
          productId={sheet.productId}
          onAdd={props.onAddLine}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </main>
  );
}

// ---------- Sección del Market dentro del carrito ----------
//
// Pinta las líneas del Market del carrito ÚNICO (fusión): se
// suman al mismo pedido y a su total (el desglose del cajón las
// integra); aquí se ajustan cantidades como cualquier línea.
// Sin líneas, no pinta nada.

export function MarketCartSection(props: {
  lines: MarketCartLine[];
  onSetQty: (productId: number, qty: number) => void;
  onRemove: (productId: number) => void;
}) {
  const { t } = useLang();
  if (props.lines.length === 0) return null;
  const subtotal = props.lines.reduce(
    (sum, line) => sum + marketLineTotalCents(line),
    0,
  );
  return (
    <section className="mb-5">
      <h3 className="text-base font-bold">Mariachi Market</h3>
      <div className="mt-2 divide-y divide-[var(--border)]">
        {props.lines.map((line) => (
          <div key={line.productId} className="flex items-center gap-3 py-3">
            {line.photoUrl ? (
              <img
                src={line.photoUrl}
                alt={line.name}
                className="h-12 w-12 shrink-0 rounded-xl object-contain"
              />
            ) : (
              <span className="h-12 w-12 shrink-0 rounded-xl bg-[var(--space-surface-alt)]" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{line.name}</p>
              {line.presentation ? (
                <p className="truncate text-xs text-[var(--dim)]">
                  {line.presentation}
                </p>
              ) : null}
              <p className="text-sm tabular-nums text-[var(--dim)]">
                {line.unit === "peso"
                  ? money(line.priceCents) + " / kg"
                  : money(line.priceCents)}
              </p>
            </div>
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--space-surface-alt)] px-1.5 py-1">
              <button
                type="button"
                aria-label={t("Quitar uno")}
                onClick={() => props.onSetQty(line.productId, line.qty - 1)}
                className="flex h-7 w-7 items-center justify-center rounded-full font-bold leading-none"
              >
                −
              </button>
              <span className="min-w-5 text-center text-sm font-bold tabular-nums">
                {line.unit === "peso" ? line.qty + " g" : line.qty}
              </span>
              <button
                type="button"
                aria-label={t("Agregar uno")}
                disabled={line.qty >= line.maxQty}
                onClick={() => props.onSetQty(line.productId, line.qty + 1)}
                className="flex h-7 w-7 items-center justify-center rounded-full font-bold leading-none disabled:opacity-40"
              >
                +
              </button>
            </span>
            <button
              type="button"
              aria-label={t("Quitar")}
              onClick={() => props.onRemove(line.productId)}
              className="shrink-0 font-bold text-[var(--dim)]"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between py-2 text-sm font-bold">
        <span>{t("Subtotal Market")}</span>
        <span className="tabular-nums">{money(subtotal)}</span>
      </div>
    </section>
  );
}
