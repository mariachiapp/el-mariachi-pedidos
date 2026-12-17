// Piezas LIGERAS de Mariachi Market que la cáscara de la app sí
// necesita desde el arranque: los tipos del producto y de la línea
// del carrito único, la matemática de sus totales y la sección
// Market del cajón del carrito. Viven aparte de market-view.tsx a
// propósito: cuando App.tsx importaba estas piezas desde la vista,
// el empaquetador metía TODA la vitrina (buscador, tarjetas, ficha)
// en el paquete inicial y el trozo perezoso quedaba en 115 bytes.
// Con esta separación, la vitrina viaja en su propio trozo y se
// precarga en tiempo ocioso cuando el Market está disponible.

import { useLang } from "./i18n";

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

export const marketMoney = (cents: number) => "$" + (cents / 100).toFixed(2);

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
                  ? marketMoney(line.priceCents) + " / kg"
                  : marketMoney(line.priceCents)}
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
        <span className="tabular-nums">{marketMoney(subtotal)}</span>
      </div>
    </section>
  );
}
