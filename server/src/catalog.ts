// Catálogo de El Mariachi: menú, precios (centavos CAD), reglas de
// preparación y descripciones. Portado del proyecto original del cliente
// (catalog.mjs / descriptions.mjs / totals.mjs / kitchen.mjs).
// Este catálogo es el menú inicial: la tabla `menu_items` se siembra
// desde aquí una sola vez y desde entonces el menú vigente es el de la
// base de datos (editable en el portal del restaurante). El servidor
// recalcula cada línea con priceLine contra ese menú y nunca acepta
// precios del cliente.

export type DishKind =
  | "plain"
  | "tacos"
  | "pozole"
  | "quesabirrias"
  | "antojito"
  | "flautas"
  | "specialty";

export interface UnavailableOption {
  group: string;
  option: string;
}

// Una opción de un grupo de elección EXTENDIDO (modelo del editor
// del portal desde la ampliación 2026-12-10): su nombre y el recargo
// que suma al precio de la línea cuando el cliente la elige (0 = va
// incluida, como siempre).
export interface ChoiceOptionDef {
  name: string;
  cents: number;
}

// Un grupo de elección EXTENDIDO: además de sus opciones, si el
// cliente DEBE elegir algo (required: sin esto, el grupo se puede
// dejar vacío) y si puede marcar VARIAS opciones a la vez (multi:
// casillas) o solo una (multi = false: círculos, como siempre).
//
// Atributos de la Etapa 1 del administrador profesional (2026-12-10,
// el «motor de modificadores»): todos OPCIONALES — un grupo sin
// ninguno se comporta exactamente como el modelo v2.
// - min / max: cuántas selecciones (UNIDADES: una opción repetida
//   cuenta por cada vez que se pide) debe y puede marcar el
//   cliente en un grupo de VARIAS. En los grupos de una sola manda
//   el comportamiento de siempre (obligatorio = exactamente una;
//   opcional = cero o una) y estos campos no se usan.
// - repeat / maxPerOption: el grupo permite pedir la MISMA opción
//   varias veces (las elecciones viajan repetidas en `picks`), con
//   un tope de cantidad por opción. Solo en grupos de varias.
// - defaults: las selecciones con las que ARRANCA la ficha. Sin
//   este campo manda el arranque de siempre (obligatorio de una:
//   su primera opción disponible; los demás, vacíos). Con el
//   campo, arranca con estas (las no disponibles en la sucursal se
//   saltan); una lista VACÍA significa «ninguna marcada».
// - freeIncluded: las primeras N unidades del grupo NO cobran su
//   recargo (las más baratas primero: el descuento del grupo es la
//   suma de los N recargos más baratos elegidos); de la N+1 en
//   adelante cada unidad cobra el suyo.
export interface ChoiceGroupDef {
  group: string;
  required: boolean;
  multi: boolean;
  options: ChoiceOptionDef[];
  min?: number;
  max?: number;
  repeat?: boolean;
  maxPerOption?: number;
  defaults?: string[];
  freeIncluded?: number;
}

// El mínimo de unidades que el cliente debe marcar en el grupo:
// en los de varias, el `min` configurado con piso de 1 si el grupo
// es obligatorio; en los de una, el obligatorio de siempre.
export function choiceGroupMin(def: ChoiceGroupDef): number {
  if (!def.multi) return def.required ? 1 : 0;
  return Math.max(def.min ?? 0, def.required ? 1 : 0);
}

// El máximo de unidades que el cliente puede marcar en el grupo
// (Infinity = sin tope configurado; en los de una, una).
export function choiceGroupMax(def: ChoiceGroupDef): number {
  if (!def.multi) return 1;
  return def.max ?? Number.POSITIVE_INFINITY;
}

// El tope de cantidad de UNA misma opción cuando el grupo permite
// repetir (sin tope configurado, el tope sano de cualquier línea).
export function choiceOptionMaxQty(def: ChoiceGroupDef): number {
  return def.maxPerOption ?? 99;
}

// Las unidades elegidas de un grupo, cada una con el recargo de su
// definición, en el orden en que el cliente las fue marcando (una
// opción repetida aparece una vez por porción pedida).
export function groupUnits(
  def: ChoiceGroupDef,
  chosen: string[],
): { name: string; cents: number }[] {
  return chosen.map((name) => ({ name, cents: choiceOptionCents(def, name) }));
}

// Cuántas unidades de cada opción van INCLUIDAS (sin recargo) por
// el `freeIncluded` del grupo: las unidades más baratas de la
// elección completa van primero, sin importar el orden en que se
// marcaron — la regla es la misma en la ficha y en el servidor.
export function groupFreeUnitCounts(
  def: ChoiceGroupDef,
  chosen: string[],
): Record<string, number> {
  const free = Math.max(0, Math.floor(def.freeIncluded ?? 0));
  const counts: Record<string, number> = {};
  if (free === 0 || chosen.length === 0) return counts;
  const units = groupUnits(def, chosen)
    .map((unit, index) => ({ ...unit, index }))
    .sort((a, b) => a.cents - b.cents || a.index - b.index);
  for (const unit of units.slice(0, free)) {
    counts[unit.name] = (counts[unit.name] ?? 0) + 1;
  }
  return counts;
}

// El recargo TOTAL de un grupo por las elecciones del cliente:
// la suma de sus unidades menos las incluidas gratis del grupo.
export function groupPicksCents(
  def: ChoiceGroupDef,
  chosen: string[],
): number {
  const freeCounts = groupFreeUnitCounts(def, chosen);
  let cents = 0;
  const spent: Record<string, number> = {};
  for (const unit of groupUnits(def, chosen)) {
    const freeForThis = freeCounts[unit.name] ?? 0;
    const used = spent[unit.name] ?? 0;
    if (used < freeForThis) {
      spent[unit.name] = used + 1;
    } else {
      cents += unit.cents;
    }
  }
  return cents;
}

// La forma canónica de los grupos de un platillo a partir del mapa
// de siempre ({grupo: [nombres]}): cada grupo obligatorio, de una
// sola elección y sin recargos — el comportamiento histórico exacto.
export function choiceDefsFromMap(
  map: Record<string, string[]>,
): ChoiceGroupDef[] {
  return Object.entries(map).map(([group, options]) => ({
    group,
    required: true,
    multi: false,
    options: (Array.isArray(options) ? options : []).map((name) => ({
      name: String(name),
      cents: 0,
    })),
  }));
}

// El mapa {grupo: [nombres]} que consume el resto del sistema
// (disponibilidad por opción, fotos, flujos guiados) a partir de la
// forma canónica: solo los nombres, en el mismo orden.
export function choiceMapFromDefs(
  defs: ChoiceGroupDef[],
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const def of defs) map[def.group] = def.options.map((o) => o.name);
  return map;
}

// ¿Algún grupo se sale del comportamiento de siempre (opcional,
// varias a la vez, alguna opción con recargo o algún atributo del
// motor de modificadores: mínimo/máximo, repetición, selecciones
// predeterminadas o incluidas gratis)? Solo entonces el platillo
// usa el modelo extendido al cotizar y se guarda en la forma v2/v3.
export function choiceDefsExtended(defs: ChoiceGroupDef[]): boolean {
  return defs.some(
    (def) =>
      !def.required ||
      def.multi ||
      def.min !== undefined ||
      def.max !== undefined ||
      def.repeat === true ||
      def.maxPerOption !== undefined ||
      def.defaults !== undefined ||
      (def.freeIncluded ?? 0) > 0 ||
      def.options.some((option) => option.cents > 0),
  );
}

// El recargo de UNA opción dentro de su grupo extendido (0 si la
// opción no está o va incluida).
export function choiceOptionCents(
  def: ChoiceGroupDef,
  option: string,
): number {
  return def.options.find((candidate) => candidate.name === option)?.cents ?? 0;
}

// Las opciones elegidas de un platillo extendido, aplanadas en el
// orden de los grupos: la forma que viaja en `options` de la línea
// (la estructura por grupo viaja en `picks`).
export function flattenPicks(
  defs: ChoiceGroupDef[],
  picks: Record<string, string[]>,
): string[] {
  return defs.flatMap((def) => [...(picks[def.group] ?? [])]);
}

export interface MenuEntry {
  // Clave estable del platillo: lo identifica aunque el dueño le cambie
  // el nombre en el portal del restaurante.
  key: string;
  // Categoría primaria del platillo.
  category: string;
  // TODAS las secciones del platillo (migración 0055): puede estar
  // repetido en varias y se pinta en cada una. Si falta, manda solo
  // `category` (catálogos fijos y respuestas en caché).
  categories?: string[];
  name: string;
  kind: DishKind;
  variants: Record<string, number>;
  choices: Record<string, string[]>;
  // Grupos de elección en su forma EXTENDIDA (con opcional/varias/
  // recargo por opción), SOLO cuando el platillo se guardó con ese
  // modelo en choices_json. Sin este campo, los grupos son los de
  // siempre (obligatorios, de una elección, sin recargo) y choices
  // manda. Los flujos guiados (tacos y similares) nunca lo miran:
  // su preparación se valida contra sus listas fijas como siempre.
  choiceDefs?: ChoiceGroupDef[];
  meat?: string;
  // Opciones marcadas NO disponibles en el contexto (sucursal) para el
  // que se cargó este menú: el servidor las adjunta al cargar el menú
  // de una sucursal y el cliente al convertir el platillo para la
  // sucursal elegida. priceLine las rechaza, así la regla no se puede
  // saltar desde el cliente. Sin este campo, todo está disponible.
  unavailableOptions?: UnavailableOption[];
  // Capas de precio avanzadas (Etapa 3, migración 0060). Todas
  // opcionales: sin ninguna, el precio es el de `variants` como
  // siempre. La resolución vive en resolveEntryPrices: el precio
  // vigente se hornea en `variants` ANTES de cotizar, así que
  // priceLine y todo lo demás (descuentos, Crédito, reembolsos)
  // consumen el precio ya resuelto sin saber que existen capas.
  // Precio por sucursal: {sucursal: {presentación: centavos}}.
  branchPrices?: Record<string, Record<string, number>>;
  // Precio por modalidad: {"pickup": {...}, "delivery": {...}}.
  fulfillmentPrices?: {
    pickup?: Record<string, number>;
    delivery?: Record<string, number>;
  };
  // Precio promocional con vigencia (instantes UTC en ms).
  promoPrice?: PromoPriceDef;
  // Límite de unidades de este platillo por pedido; el servidor lo
  // valida al cotizar el pedido completo (priceOrderLines).
  orderLimit?: number;
}

// Precio promocional de un artículo con su ventana de vigencia
// (Etapa 3): dentro de la ventana manda sobre los demás precios;
// fuera, como si no existiera.
export interface PromoPriceDef {
  variants: Record<string, number>;
  // Instante UTC (ms) desde el que la promoción está vigente.
  startsAt: number;
  // Instante UTC (ms) en que deja de estar vigente (exclusivo).
  endsAt: number;
}

// Modalidad de precio según cómo se cumple el pedido: solo la
// entrega a domicilio es "delivery"; recoger y comer en el local
// comparten el precio de recogida.
export type PriceMode = "pickup" | "delivery";

export function priceModeForFulfillment(
  fulfillment?: string | null,
): PriceMode {
  return fulfillment === FULFILLMENT_DELIVERY ? "delivery" : "pickup";
}

// Contexto contra el que se resuelve el precio vigente de un
// platillo: la sucursal del pedido, su modalidad y el instante
// (para la ventana promocional).
export interface PriceContext {
  branch?: string;
  mode?: PriceMode;
  nowMs?: number;
}

// ¿El platillo trae alguna capa de precio avanzada? Sin capas, la
// resolución es la identidad y el platillo se comporta como hoy.
export function entryHasPriceLayers(entry: MenuEntry): boolean {
  return Boolean(
    entry.promoPrice ||
      (entry.branchPrices && Object.keys(entry.branchPrices).length > 0) ||
      (entry.fulfillmentPrices &&
        ((entry.fulfillmentPrices.pickup &&
          Object.keys(entry.fulfillmentPrices.pickup).length > 0) ||
          (entry.fulfillmentPrices.delivery &&
            Object.keys(entry.fulfillmentPrices.delivery).length > 0))),
  );
}

// Precio vigente de UNA presentación, con la precedencia de la
// Etapa 3: promocional vigente > sucursal > modalidad > base.
// Una capa solo manda para las presentaciones que define; las
// demás caen a la siguiente capa. La promoción solo existe
// dentro de su ventana [startsAt, endsAt).
export function resolveVariantPrice(
  entry: MenuEntry,
  variant: string,
  ctx: PriceContext = {},
): number {
  const nowMs = ctx.nowMs ?? Date.now();
  const promo = entry.promoPrice;
  if (promo && nowMs >= promo.startsAt && nowMs < promo.endsAt) {
    const promoPrice = promo.variants[variant];
    if (promoPrice != null) return promoPrice;
  }
  if (ctx.branch && entry.branchPrices) {
    const byBranch = entry.branchPrices[ctx.branch]?.[variant];
    if (byBranch != null) return byBranch;
  }
  if (ctx.mode && entry.fulfillmentPrices) {
    const byMode = entry.fulfillmentPrices[ctx.mode]?.[variant];
    if (byMode != null) return byMode;
  }
  return entry.variants[variant] ?? 0;
}

// Devuelve el platillo con los precios YA resueltos en `variants`
// para el contexto dado. Sin capas devuelve la MISMA referencia
// (cero costo y cero cambio de comportamiento); con capas, una
// copia con las presentaciones sustituidas por su precio vigente.
export function resolveEntryPrices(
  entry: MenuEntry,
  ctx: PriceContext = {},
): MenuEntry {
  if (!entryHasPriceLayers(entry)) return entry;
  const variants: Record<string, number> = {};
  for (const label of Object.keys(entry.variants)) {
    variants[label] = resolveVariantPrice(entry, label, ctx);
  }
  return { ...entry, variants };
}

// Grupo bajo el que se guarda la disponibilidad de la presentación
// cuando la presentación ES la carne (Enchiladas, Chilaquiles,
// Enmoladas, flautas y quesabirrias): en el portal se muestra como
// «Elige tu carne» pero por dentro no se confunde con un grupo de
// choices_json.
export const VARIANT_OPTION_GROUP = "__variant__";

// ¿La presentación de este platillo es su carne? En esos platillos la
// disponibilidad por opción también aplica a las presentaciones.
export function isMeatVariantKind(kind: DishKind): boolean {
  return kind === "specialty" || kind === "flautas" || kind === "quesabirrias";
}

// Todos los grupos de opciones que el dueño puede apagar por
// sucursal en un platillo: sus grupos de elección (choices) más, si
// la presentación es la carne, el grupo de presentaciones.
export function optionGroupsFor(
  entry: Pick<MenuEntry, "kind" | "variants" | "choices">,
): Record<string, string[]> {
  const groups: Record<string, string[]> = { ...entry.choices };
  if (isMeatVariantKind(entry.kind as DishKind)) {
    groups[VARIANT_OPTION_GROUP] = Object.keys(entry.variants);
  }
  return groups;
}

// Nombre visible de un grupo de opciones en el portal y en el
// constructor: el grupo de presentaciones-carne se llama como lo ve
// el cliente («Elige tu carne» / «Elige una carne»).
export function optionGroupLabel(group: string, kind?: string): string {
  if (group === VARIANT_OPTION_GROUP) {
    return kind === "specialty" ? "Elige tu carne" : "Elige una carne";
  }
  return group;
}

export function isOptionUnavailable(
  entry: MenuEntry,
  group: string,
  option: string,
): boolean {
  return (entry.unavailableOptions ?? []).some(
    (unavailable) =>
      unavailable.group === group && unavailable.option === option,
  );
}

// Auto-inhabilitación por grupo imposible (Etapa 6 del
// administrador profesional de menús): si en el contexto de la
// entrada (sus unavailableOptions YA vienen filtrados a una
// sucursal, vengan del apagado por platillo o del compartido por
// ingrediente) una selección OBLIGATORIA se queda sin ninguna
// opción elegible, el platillo NO se puede pedir en esa sucursal
// — cualquier línea que el cliente arme sería rechazada por
// priceLine — y esta función devuelve el grupo que lo imposibilita
// (o el grupo de presentaciones «__variant__» si la carne-
// presentación se agotó entera). Con todo elegible, devuelve null.
//
// «Obligatoria» se mide EXACTAMENTE como la mide priceLine:
// - la presentación-carne: hace falta al menos una presentación
//   elegible;
// - un grupo extendido: su mínimo exigible (choiceGroupMin: el
//   mínimo configurado, o 1 si es obligatorio) debe caber en las
//   unidades que aún se pueden marcar con las opciones vivas (con
//   repetición, cada opción viva aporta hasta su tope por opción,
//   sin pasar el máximo del grupo);
// - un grupo del mapa de siempre (y los grupos posicionales de
//   los flujos guiados antojito/especialidad, que priceLine
//   valida posición por posición): obligatorio y de una, hace
//   falta al menos una opción viva.
// Un grupo opcional o con mínimo 0 NUNCA inhabilita el platillo:
// se sigue pidiendo sin esa selección, como valida priceLine.
export function entryAutoDisabledGroup(entry: MenuEntry): string | null {
  if (isMeatVariantKind(entry.kind)) {
    const labels = Object.keys(entry.variants);
    if (
      labels.length > 0 &&
      labels.every((label) =>
        isOptionUnavailable(entry, VARIANT_OPTION_GROUP, label),
      )
    ) {
      return VARIANT_OPTION_GROUP;
    }
  }
  // Los flujos guiados con validación posicional (antojito y
  // especialidad) ignoran las banderas de los grupos extendidos al
  // cotizar: sus grupos de choices son todos obligatorios de una.
  const guidedPositional =
    entry.kind === "antojito" || entry.kind === "specialty";
  if (entry.choiceDefs && !guidedPositional) {
    for (const def of entry.choiceDefs) {
      const min = choiceGroupMin(def);
      if (min <= 0) continue;
      const alive = def.options.filter(
        (option) => !isOptionUnavailable(entry, def.group, option.name),
      );
      let capacity: number;
      if (!def.multi) {
        capacity = alive.length > 0 ? 1 : 0;
      } else if (def.repeat) {
        capacity = Math.min(
          alive.length * choiceOptionMaxQty(def),
          choiceGroupMax(def),
        );
      } else {
        capacity = alive.length;
      }
      if (capacity < min) return def.group;
    }
    return null;
  }
  for (const [group, options] of Object.entries(entry.choices)) {
    if (
      options.length > 0 &&
      options.every((option) => isOptionUnavailable(entry, group, option))
    ) {
      return group;
    }
  }
  return null;
}

function unavailableOptionError(option: string): Error {
  return new Error(
    "La opción «" +
      option +
      "» no está disponible en esta sucursal. Elige otra opción.",
  );
}

// Clave de un platillo a partir de su nombre ("Pozole de puerco" →
// "pozole-de-puerco", "5 quesabirrias + bebida" → "5-quesabirrias-bebida").
export function menuKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface CustomSelection {
  salsa: string[];
  toppings: string[];
  extras: string[];
  drink?: string;
  cheese?: string;
}

export interface LineInput {
  product: number;
  variant: string;
  options: string[];
  count: number;
  custom?: CustomSelection;
  // Elecciones por grupo de un platillo con grupos EXTENDIDOS
  // (choiceDefs): {grupo: [opciones elegidas]} — vacío o ausente el
  // grupo opcional que el cliente dejó sin elegir. Es la fuente de
  // verdad al cotizar esos platillos; `options` viaja aplanado en
  // el orden de los grupos para las pantallas que leen la línea
  // como siempre (y el servidor lo reconstruye desde picks al
  // guardar el pedido, nunca al revés).
  picks?: Record<string, string[]>;
}

export interface PricedLine {
  label: string;
  count: number;
  cents: number;
  // Foto de la línea que el servidor guarda en el pedido (la llena
  // priceOrderLines en actions.ts, no priceLine): la clave del
  // platillo, la entrada original del cliente y las opciones
  // elegidas ya mapeadas a su grupo. Con eso la cocina puede
  // ofrecer un cambio de opción sobre un pedido activo (pagado en
  // línea o por pagar en tienda) y el servidor puede re-cotizar la
  // línea con la opción nueva.
  itemKey?: string;
  input?: LineInput;
  selections?: LineSelection[];
  // Cambio de artículo ofrecido por la cocina (migración 0038): el
  // estado vive en el JSON de la línea, junto a la foto.
  swap?: LineSwap;
  // Línea de Mariachi Market dentro de la MISMA orden (fusión
  // del carrito): `kind` la distingue de los platillos en la
  // orden guardada (cocina, Portal, comanda y seguimiento la
  // pintan en su propia sección), `marketProductId` la enlaza al
  // producto y `taxClass` congela la clase fiscal con la que se
  // cobró («gravada» | «tasa_cero»). Las líneas del restaurante
  // no traen ninguno de los tres campos: su lectura no cambia.
  kind?: "market";
  marketProductId?: number;
  taxClass?: string;
  // Total EXACTO de la línea en centavos cuando no es
  // cents × count: los productos del Market por PESO guardan en
  // `count` los gramos y en `cents` el precio por kilo; su total
  // es round(cents × gramos / 1000). Las líneas por pieza y las
  // del restaurante no lo traen (su total es cents × count).
  totalCents?: number;
}

// El total de UNA línea ya cotizada, en centavos exactos: el
// total guardado si la línea lo trae (peso del Market) o
// cents × count como siempre.
export function pricedLineTotalCents(line: PricedLine): number {
  return line.totalCents ?? line.cents * line.count;
}

// Los impuestos de la parte GRAVADA del Market, a centavos
// exactos con la misma fórmula del restaurante: TPS = 5% y
// TVQ = 9.975% redondeados al centavo. La parte «tasa_cero» no
// entra aquí: aporta $0. El redondeo es por CUBETA (todo lo
// gravado del Market junto), igual que el restaurante redondea
// sobre su base completa — así una orden mixta cuadra al centavo
// con la suma de sus dos motores.
export function marketTaxesCents(gravadaCents: number): {
  tps: number;
  tvq: number;
} {
  const base = Math.max(0, Math.round(gravadaCents));
  return {
    tps: Math.round(base / 20),
    tvq: Math.round((base * 399) / 4000),
  };
}

// Una opción elegida de una línea, con su grupo. `index` es la
// posición dentro de input.options; -1 = la presentación
// (input.variant), cuyo grupo es VARIANT_OPTION_GROUP.
export interface LineSelection {
  index: number;
  group: string;
  option: string;
}

// (El grupo sintético de la presentación es VARIANT_OPTION_GROUP,
// declarado arriba: la única «opción» con precio propio en el
// catálogo, por eso el cambio la trata como un grupo más.)

// Estado de un cambio de artículo ofrecido por la cocina.
// - offered: esperando la respuesta del cliente.
// - accepted: el cliente eligió una alternativa (chosenOption); la
//   línea ya se re-etiquetó y re-cotizó con ella.
// - rejected: el cliente pidió ayuda o reembolso.
// - refunded: la cocina reembolsó el artículo (Stripe o a mano).
// - prepared: sin respuesta a los 10 minutos, la cocina decidió
//   preparar con la primera alternativa ofrecida.
// resolution guarda el texto corto de cómo terminó («aceptado»,
// «reembolso», «preparar-primera», «manual»…) para el historial.
export interface LineSwap {
  state: "offered" | "accepted" | "rejected" | "refunded" | "prepared";
  group: string;
  index: number;
  fromOption: string;
  offeredOptions: string[];
  chosenOption?: string;
  offeredAt: number;
  reminderSent?: boolean;
  // La cocina eligió «seguir esperando» tras el aviso de los 10
  // minutos: no volver a mostrar el aviso hasta este instante.
  snoozedUntil?: number;
  resolution?: string;
  refundCents?: number;
  // Sin pago en línea no hay nada que devolver por Stripe: el
  // artículo se retira del cobro en tienda y este es el monto
  // (línea + su parte proporcional de impuestos) que se descuenta
  // de lo que el cliente todavía debe pagar al recoger o recibir.
  removedCents?: number;
  refundId?: string;
  decidedAt?: number;
  // Liquidación por DIFERENCIA de precio al aceptar una alternativa
  // de otro precio (la regla ya no es solo igual precio):
  // - diffRefundCents: pagado en línea y alternativa más barata →
  //   la diferencia (con su parte proporcional de impuestos) se
  //   devuelve por Stripe; diffRefundId es su comprobante.
  // - diffRemovedCents: sin pagar y más barata → la diferencia (con
  //   impuestos) se descuenta de lo por cobrar en tienda.
  // - diffAbsorbedCents: alternativa más cara → la casa absorbe la
  //   diferencia (con impuestos); es solo registro para el reporte
  //   de ventas, nadie cobra ni devuelve nada.
  diffRefundCents?: number;
  diffRefundId?: string;
  diffRemovedCents?: number;
  diffAbsorbedCents?: number;
  // Dinero ya liquidado por cambios ANTERIORES de esta misma línea:
  // al ofrecer un cambio nuevo sobre una línea ya aceptada o
  // preparada, la foto del cambio se reemplaza, y estos acumulados
  // conservan lo ya devuelto, descontado y absorbido para que los
  // topes de reembolso y el reporte de ventas no lo pierdan.
  settledRefundCents?: number;
  settledRemovedCents?: number;
  settledAbsorbedCents?: number;
  // Crédito Mariachi y las devoluciones de dinero de esta línea
  // (reembolso del artículo o diferencia de un cambio): cuando un
  // pedido pagó en parte con crédito, cada devolución se reparte en
  // la misma proporción — la parte de tarjeta vuelve por Stripe (o
  // se descuenta de lo por cobrar) y la parte de crédito vuelve al
  // saldo del cliente: creditReturnCents es esa parte de crédito
  // (con impuestos, como el resto de montos del cambio).
  // productReturnedCents es la parte de PRODUCTO (sin impuestos) de
  // TODO lo devuelto por la línea: la que sale de la base elegible
  // del crédito ganado (al completarse, o como retiro si el
  // reembolso llega después). settledCreditReturnCents /
  // settledProductReturnedCents conservan lo ya devuelto cuando un
  // cambio nuevo reemplaza la foto, igual que los demás settled*.
  creditReturnCents?: number;
  productReturnedCents?: number;
  settledCreditReturnCents?: number;
  settledProductReturnedCents?: number;
  // Retiro del crédito ganado (earn_clawback) ya aplicado por el
  // reembolso de ESTA línea tras completarse el pedido: el candado
  // para no retirar dos veces lo mismo por la misma línea.
  creditClawbackCents?: number;
}

// Las opciones elegidas de una línea, mapeadas a su grupo, con la
// misma lógica con la que priceLine las valida: la presentación
// primero (grupo __variant__), luego las opciones posicionales
// según el tipo de platillo.
export function selectionsForLine(
  entry: MenuEntry,
  input: LineInput,
): LineSelection[] {
  const selections: LineSelection[] = [
    { index: -1, group: VARIANT_OPTION_GROUP, option: input.variant },
  ];
  // Platillo con grupos EXTENDIDOS: cada opción elegida es una
  // selección de SU grupo, con el índice que ocupa en la lista
  // aplanada (`options`), en el orden de los grupos. Los flujos
  // guiados nunca traen picks, así que su mapeo de abajo no cambia.
  if (input.picks && entry.choiceDefs) {
    let index = 0;
    for (const def of entry.choiceDefs) {
      for (const option of input.picks[def.group] ?? []) {
        selections.push({ index, group: def.group, option });
        index += 1;
      }
    }
    return selections;
  }
  if (isMeatVariantKind(entry.kind)) return selections;
  if (entry.kind === "tacos") {
    // Los rellenos de los tacos comparten el único grupo «Relleno».
    const group = Object.keys(entry.choices)[0] ?? "Relleno";
    input.options.forEach((option, index) => {
      selections.push({ index, group, option });
    });
    return selections;
  }
  if (entry.kind === "antojito" || entry.kind === "specialty") {
    const groups = Object.keys(entry.choices);
    input.options.forEach((option, index) => {
      const group = groups[index];
      if (group) selections.push({ index, group, option });
    });
    return selections;
  }
  if (entry.kind === "pozole" || entry.kind === "flautas") return selections;
  const groupsMap = choiceGroups(entry, input.variant);
  const groupNames = Object.keys(groupsMap);
  input.options.forEach((option, index) => {
    const rawGroup = groupNames[index] ?? "";
    const group = /^Taco \d+$/.test(rawGroup) ? "Relleno" : rawGroup;
    if (group) selections.push({ index, group, option });
  });
  return selections;
}

// Cuánto suma UNA opción al precio de la línea, en centavos. Solo
// dos cosas tienen precio propio: la presentación (cada variante
// trae su precio) y la opción pagada del grupo «Huevo» (+EXTRA). Las
// demás opciones de grupo son gratis: por eso un cambio entre
// opciones del mismo grupo casi siempre es de igual precio, y con
// esta función la cocina calcula la DIFERENCIA de precio de un
// cambio (las carnes de las quesabirrias sí cuestan distinto).
export function optionPriceDelta(
  entry: MenuEntry,
  group: string,
  option: string,
): number {
  if (group === VARIANT_OPTION_GROUP) return entry.variants[option] ?? 0;
  // En un platillo LIBRE con grupos EXTENDIDOS (plain, o tacos sin
  // tamaño guiado: los que cotiza la rama extendida de priceLine),
  // el recargo de cada opción es el que el dueño puso en el editor.
  // Los flujos guiados conservan sus reglas de siempre (la
  // presentación y el «Huevo» de las especialidades), para que la
  // diferencia que esta función adelanta en pantalla sea la misma
  // que priceLine cobra en esos platillos.
  const def =
    entry.kind === "plain" || entry.kind === "tacos"
      ? entry.choiceDefs?.find((candidate) => candidate.group === group)
      : undefined;
  if (def) return choiceOptionCents(def, option);
  if (group === "Huevo") {
    const options = entry.choices["Huevo"] ?? [];
    return option === (options[1] ?? "") ? EXTRA_CENTS : 0;
  }
  return 0;
}

export const MEATS = ["Pastor", "Steak", "Chorizo", "Campechano", "Pollo", "Vegetariano"];
export const EXTRA_CENTS = 199;

const menu: MenuEntry[] = [];
function item(
  category: string,
  name: string,
  kind: DishKind,
  variants: Record<string, number>,
  choices: Record<string, string[]> = {},
  meat?: string,
) {
  const entry: MenuEntry = { key: menuKey(name), category, name, kind, variants, choices };
  if (meat) entry.meat = meat;
  menu.push(entry);
  return entry;
}
function single(category: string, name: string, cents: number) {
  item(category, name, "plain", { "Porción": cents });
}

single("Entradas", "Guacamole con totopos", 999);
single("Entradas", "Pico de gallo con totopos", 499);
single("Entradas", "Papas El Mariachi con salsa fuego", 699);
item("Tacos", "Tacos", "tacos", {
  "1 taco": 599,
  "3 tacos + bebida": 1589,
  "6 tacos + bebida": 2499,
}, { Relleno: [...MEATS] });
for (const [meat, small, large] of [
  ["Puerco", 1250, 2250],
  ["Pollo", 1350, 2350],
  ["Mixto", 1399, 2399],
] as const) {
  item("Pozole", "Pozole de " + meat.toLowerCase(), "pozole", { Chico: small, Grande: large }, {}, meat);
}
// Quesabirrias y flautas viven en la sección «Tacos» desde la
// migración 0033 (decisión del dueño: Tacos reúne tacos,
// quesabirrias y flautas); en las BD que ya existían, la migración
// mueve los renglones, y aquí nacen ya en su sección para que una
// BD nueva siembre el mismo menú.
item("Tacos", "5 quesabirrias + bebida", "quesabirrias", { Cerdo: 2250, Pollo: 2399, Res: 2499 });
const antojitoChoices: Record<string, string[]> = {
  Mozzarella: ["Con queso mozzarella", "Sin queso mozzarella"],
  "Elige tu carne": [...MEATS],
};
item("Antojitos", "Huarache", "antojito", { "1 pieza": 1799 }, antojitoChoices);
for (const name of ["Empanadas", "Sopes"]) {
  item("Antojitos", name, "antojito", { "1 pieza": 799, "3 piezas": 2199 }, antojitoChoices);
}
item("Tacos", "5 flautas + bebida", "flautas", { Pollo: 2199, Puerco: 1999, Res: 2250 });
const dairyChoices: Record<string, string[]> = {
  Queso: ["Con queso", "Sin queso"],
  Crema: ["Sin crema", "Con crema"],
};
item("Especialidades", "Enchiladas", "specialty", {
  Pollo: 2250, Steak: 2299, Chorizo: 2199, Campechano: 2299, Pastor: 2199, "Sin carne": 1799,
}, {
  ...dairyChoices,
  Huevo: ["Sin huevo extra", "Con huevo (+$1.99)"],
  // Grupo «Salsa» (pedido del dueño, 2026-12-04): obligatorio, una
  // sola opción, SIN diferencia de precio. Va AL FINAL de los
  // grupos para no mover las posiciones de Queso/Crema/Huevo que
  // ya guardan los pedidos anteriores. Cada opción puede llevar
  // su foto (choice_photos_json, migración 0057): al elegirla en
  // la ficha, el cliente ve la foto de esa salsa.
  Salsa: ["Rojas", "Verdes"],
});
item("Especialidades", "Chilaquiles", "specialty", {
  Pollo: 2250, Steak: 2299, Chorizo: 2199, Campechano: 2299, Pastor: 2199, "Sin carne": 1799,
}, { ...dairyChoices, Huevo: ["Sin huevo extra", "Con huevo (+$1.99)"] });
item("Especialidades", "Enmoladas", "specialty",
  Object.fromEntries(MEATS.map((meat) => [meat, 1999])), dairyChoices);
for (const name of ["Horchata", "Jamaica", "Tamarindo"]) {
  item("Bebidas", name, "plain", {
    Chica: 299,
    Grande: name === "Horchata" ? 799 : 699,
    Jarra: name === "Horchata" ? 1399 : 1299,
  });
}
for (const name of ["Coca-Cola", "Coca-Cola Zero", "Coca-Cola Dieta", "Fanta fresa", "Fanta piña", "Fanta naranja", "Sprite", "Canada Dry", "Fuze Tea"]) {
  single("Bebidas", name, 199);
}
single("Postres", "Arroz con leche", 399);
single("Postres", "Carlota de limón", 399);
single("Postres", "Flan", 499);

export const MENU = menu;
// Orden en que se muestran las categorías en Inicio y en el Portal.
// «Combos» va segunda a propósito: no trae platillos del catálogo
// original — es la categoría que el dueño llena desde el Portal con
// los combos que tenga (el primero, el Gran Combo El Mariachi, lo
// siembra la migración 0025 como platillo suyo, editable y
// eliminable, no como parte de este catálogo).
export const CATEGORIES = [
  "Tacos",
  "Combos",
  ...new Set(
    menu
      .filter((x) => x.category !== "Tacos" && x.category !== "Combos")
      .map((x) => x.category),
  ),
];
export const POZOLES = menu.filter((entry) => entry.category === "Pozole");

export const CHEESE_OPTIONS = ["Con queso", "Sin queso"];

export interface ModifierSet {
  salsa: string[];
  toppings: string[];
  extras: string[];
  drink?: string[];
}
export const TACO_OPTIONS: ModifierSet = {
  salsa: ["Verde jalapeño", "Roja extra picante"],
  toppings: ["Cilantro", "Cebolla", "Limones"],
  drink: ["Coca-Cola", "7UP", "Sprite", "Canada Dry", "Fanta", "Nestea"],
  extras: ["Salsa verde extra", "Salsa roja extra", "Cilantro extra", "Cebolla extra", "Limones extra"],
};
export const ANTOJITO_OPTIONS: ModifierSet = {
  toppings: ["Lechuga", "Crema", "Queso"],
  salsa: ["Roja", "Verde"],
  extras: ["Limones", "Salsa roja", "Salsa verde", "Lechuga", "Crema", "Queso"],
};
export const SPECIALTY_OPTIONS: ModifierSet = {
  salsa: ["Roja", "Verde"],
  toppings: ["Cebolla", "Cilantro"],
  extras: ["Crema", "Queso", "Cebolla"],
};
export const FLAUTA_OPTIONS: ModifierSet = {
  toppings: ["Lechuga", "Tomate", "Crema", "Queso"],
  salsa: ANTOJITO_OPTIONS.salsa,
  drink: TACO_OPTIONS.drink,
  extras: ["Lechuga", "Crema", "Queso", "Salsa roja", "Salsa verde"],
};
export const POZOLE_OPTIONS: ModifierSet = {
  salsa: ["Salsa macha", "Salsa de árbol extra picante"],
  toppings: ["Lechuga", "Rábanos", "Cebolla", "Crema", "Limones", "Tostadas", "Orégano"],
  drink: TACO_OPTIONS.drink,
  extras: ["Tostadas (3 piezas)", "Crema", "Limones", "Lechuga", "Rábanos", "Cebolla"],
};

export function modifiersFor(entry: MenuEntry): ModifierSet {
  switch (entry.kind) {
    case "specialty": return SPECIALTY_OPTIONS;
    case "flautas": return FLAUTA_OPTIONS;
    case "antojito": return ANTOJITO_OPTIONS;
    case "pozole": return POZOLE_OPTIONS;
    default: return TACO_OPTIONS;
  }
}

export function isCustomKind(entry: MenuEntry, variant: string): boolean {
  return (
    entry.kind === "specialty" ||
    entry.kind === "flautas" ||
    entry.kind === "antojito" ||
    entry.kind === "pozole" ||
    entry.kind === "quesabirrias" ||
    (entry.kind === "tacos" && tacoCount(variant) > 0)
  );
}

export function tacoCount(variant: string): number {
  return ({ "3 tacos + bebida": 3, "6 tacos + bebida": 6 } as Record<string, number>)[variant] || 0;
}

export function choiceGroups(entry: MenuEntry, variant: string): Record<string, string[]> {
  if (entry.name === "Tacos" && variant === "6 tacos + bebida") {
    const fillings = entry.choices["Relleno"] ?? [];
    return Object.fromEntries(
      Array.from({ length: 6 }, (_, i) => ["Taco " + (i + 1), fillings]),
    );
  }
  return entry.choices;
}

// Cotiza la línea de un platillo con grupos EXTENDIDOS (los del
// editor del portal: opcionales, de varias a la vez, con recargo
// por opción y, desde la Etapa 1 del administrador profesional,
// con mínimo/máximo, repetición con cantidad e incluidas gratis).
// Las elecciones viajan en `picks` ({grupo: [opciones]}) y se
// validan SIEMPRE contra la definición vigente del platillo:
// el recargo sale de la definición, nunca del cliente. La etiqueta
// nombra cada grupo con lo elegido («Verdura: Cebolla, Cilantro»;
// una opción repetida va junta: «Queso extra ×2») para que la
// cocina lo lea sin ambigüedad; el grupo opcional que quedó vacío
// no aparece. El precio de la línea (presentación + recargos) es
// el que entra al subtotal, a los impuestos, al crédito y al
// prorrateo de reembolsos, como cualquier línea.
function priceExtendedLine(
  entry: MenuEntry,
  input: LineInput,
  defs: ChoiceGroupDef[],
  variantPrice: number,
): PricedLine {
  const picks = input.picks;
  if (!picks || typeof picks !== "object" || Array.isArray(picks)) {
    throw new Error("Selección de preparación inválida");
  }
  for (const key of Object.keys(picks)) {
    if (!defs.some((def) => def.group === key)) {
      throw new Error("Opción inválida");
    }
  }
  let cents = variantPrice;
  const parts: string[] = [entry.name, input.variant];
  for (const def of defs) {
    const chosen = picks[def.group] ?? [];
    if (
      !Array.isArray(chosen) ||
      chosen.some((option) => typeof option !== "string")
    ) {
      throw new Error("Opción inválida");
    }
    const names = def.options.map((option) => option.name);
    if (chosen.some((option) => !names.includes(option))) {
      throw new Error("Opción inválida");
    }
    // Cantidad pedida de cada opción (más de 1 solo cuando el
    // grupo permite repetir).
    const counts = new Map<string, number>();
    for (const option of chosen) {
      counts.set(option, (counts.get(option) ?? 0) + 1);
    }
    if (!def.multi && chosen.length > 1) {
      throw new Error("Opción inválida");
    }
    if (def.multi && !def.repeat && counts.size !== chosen.length) {
      throw new Error("Opción inválida");
    }
    if (def.multi && def.repeat) {
      const cap = choiceOptionMaxQty(def);
      for (const [option, qty] of counts) {
        if (qty > cap) {
          throw new Error(
            "De «" +
              option +
              "» puedes pedir hasta " +
              cap +
              (cap === 1 ? " porción." : " porciones."),
          );
        }
      }
    }
    const min = choiceGroupMin(def);
    if (chosen.length < min) {
      throw new Error(
        min === 1
          ? def.multi
            ? "Elige al menos una opción del grupo «" + def.group + "»."
            : "Elige una opción del grupo «" + def.group + "»."
          : "Elige al menos " +
            min +
            " opciones del grupo «" +
            def.group +
            "».",
      );
    }
    const max = choiceGroupMax(def);
    if (chosen.length > max) {
      throw new Error(
        "En el grupo «" +
          def.group +
          "» puedes elegir hasta " +
          max +
          (max === 1 ? " opción." : " opciones."),
      );
    }
    for (const option of counts.keys()) {
      if (isOptionUnavailable(entry, def.group, option)) {
        throw unavailableOptionError(option);
      }
    }
    cents += groupPicksCents(def, chosen);
    if (chosen.length > 0) {
      // La etiqueta junta las porciones de una opción repetida
      // («Queso extra ×2») para que la comanda se lea de un
      // vistazo; sin repeticiones es la lista de siempre.
      const labelParts: string[] = [];
      for (const [option, qty] of counts) {
        labelParts.push(qty > 1 ? option + " ×" + qty : option);
      }
      parts.push(def.group + ": " + labelParts.join(", "));
    }
  }
  return { label: parts.join(" · "), count: input.count, cents };
}

// Cotiza una línea contra un menú dado. Sin menú usa el catálogo
// original; el servidor pasa el menú vigente de la base de datos (el
// que el dueño dejó en el portal) y el cliente pasa el mismo menú que
// está mostrando, así los precios nunca vienen del cliente.
export function priceLine(input: LineInput, menu: MenuEntry[] = MENU): PricedLine {
  const entry = menu[input.product];
  if (
    !entry ||
    !Number.isInteger(input.product) ||
    !Object.hasOwn(entry.variants, input.variant) ||
    !Number.isInteger(input.count) ||
    input.count < 1 ||
    input.count > 99 ||
    !Array.isArray(input.options)
  ) {
    throw new Error("Selección inválida");
  }
  const variantPrice = entry.variants[input.variant] ?? 0;
  // Disponibilidad por opción en esta sucursal: si la presentación es
  // la carne y esa carne está apagada aquí, la línea no se puede pedir.
  if (
    isMeatVariantKind(entry.kind) &&
    isOptionUnavailable(entry, VARIANT_OPTION_GROUP, input.variant)
  ) {
    throw unavailableOptionError(input.variant);
  }
  const size = entry.kind === "tacos" ? tacoCount(input.variant) : 0;
  const quesabirrias = entry.kind === "quesabirrias";
  const pozole = entry.kind === "pozole";
  const antojito = entry.kind === "antojito";
  const flautas = entry.kind === "flautas";
  const specialty = entry.kind === "specialty";
  if (size || quesabirrias || pozole || antojito || flautas || specialty) {
    const custom = input.custom;
    const modifiers = modifiersFor(entry);
    if (antojito || specialty) {
      const groups = Object.values(entry.choices);
      if (
        !custom ||
        input.options.length !== groups.length ||
        groups.some((values, i) => !values.includes(input.options[i] ?? ""))
      ) {
        throw new Error("Selección de preparación inválida");
      }
      // Cada opción elegida debe estar disponible en esta sucursal.
      const groupNames = Object.keys(entry.choices);
      for (let i = 0; i < groupNames.length; i += 1) {
        const groupName = groupNames[i] ?? "";
        const chosen = input.options[i] ?? "";
        if (isOptionUnavailable(entry, groupName, chosen)) {
          throw unavailableOptionError(chosen);
        }
      }
    } else if (
      !custom ||
      input.options.length !== (size || 0) ||
      input.options.some((x) => !MEATS.includes(x))
    ) {
      throw new Error("Completa la carne de cada taco");
    } else if (size) {
      // La carne de cada taco (grupo «Relleno») debe estar disponible
      // en esta sucursal.
      for (const chosen of input.options) {
        if (isOptionUnavailable(entry, "Relleno", chosen)) {
          throw unavailableOptionError(chosen);
        }
      }
    }
    if (!custom) throw new Error("Selección de preparación inválida");
    if (
      !custom.salsa?.length ||
      (pozole && custom.salsa.length !== 1) ||
      (modifiers.drink && !modifiers.drink.includes(custom.drink ?? ""))
    ) {
      throw new Error("Elige salsa y bebida");
    }
    for (const field of ["salsa", "toppings", "extras"] as const) {
      const chosen = custom[field];
      const allowed: string[] = modifiers[field];
      if (
        !Array.isArray(chosen) ||
        new Set(chosen).size !== chosen.length ||
        chosen.some((x) => !allowed.includes(x))
      ) {
        throw new Error("Opción inválida");
      }
    }
    const portions = MEATS.filter((x) => input.options.includes(x)).map(
      (x) => input.options.filter((y) => y === x).length + " de " + x,
    );
    const cheese = custom.cheese ?? CHEESE_OPTIONS[0] ?? "";
    if (quesabirrias && !CHEESE_OPTIONS.includes(cheese)) {
      throw new Error("Elige una opción de queso");
    }
    // La etiqueta de una especialidad nombra cada grupo de
    // elección con su opción («Queso: … · Crema: … · Salsa: …»),
    // en el orden de los grupos: así un grupo nuevo (la «Salsa»
    // de las Enchiladas) llega solo a la comanda, al detalle del
    // Portal y al ticket impreso, sin tocar este código. El grupo
    // «Huevo» no va aquí: su opción pagada se nombra abajo como
    // «Extra: Huevo», como siempre.
    const specialtyDish = (): string[] => {
      const parts = [entry.name, "Carne: " + input.variant];
      Object.keys(entry.choices).forEach((group, index) => {
        if (group === "Huevo") return;
        parts.push(group + ": " + (input.options[index] ?? ""));
      });
      return parts;
    };
    const dish: string[] = specialty
      ? specialtyDish()
      : flautas
        ? ["5 flautas de " + input.variant.toLowerCase() + " + bebida"]
        : antojito
          ? [entry.name, input.variant, ...input.options]
          : pozole
            ? [entry.name, input.variant]
            : quesabirrias
              ? ["5 quesabirrias de " + input.variant.toLowerCase() + " + bebida", cheese]
              : [input.variant, portions.join(", ")];
    const huevoOptions = entry.choices["Huevo"];
    const egg = Boolean(
      specialty && huevoOptions && input.options.includes(huevoOptions[1] ?? ""),
    );
    if (egg) dish.push("Extra: Huevo");
    const label = [
      ...dish,
      "Salsas: " + custom.salsa.join(", "),
      "Guarniciones: " + (custom.toppings.join(", ") || "ninguna"),
      ...(modifiers.drink ? ["Lata: " + (custom.drink ?? "")] : []),
      ...custom.extras.map((extra) =>
        specialty || pozole || antojito || flautas ? "Extra: " + extra : extra,
      ),
    ].join(" · ");
    return {
      label,
      count: input.count,
      cents: variantPrice + EXTRA_CENTS * (custom.extras.length + (egg ? 1 : 0)),
    };
  }
  // Platillo con grupos EXTENDIDOS (choiceDefs): cotiza desde
  // `picks` contra la definición. Los platillos de siempre no traen
  // choiceDefs y siguen por la validación posicional de abajo, sin
  // cambiar ni un centavo.
  if (entry.choiceDefs) {
    return priceExtendedLine(entry, input, entry.choiceDefs, variantPrice);
  }
  const groupsMap = choiceGroups(entry, input.variant);
  const groups = Object.values(groupsMap);
  if (
    input.options.length !== groups.length ||
    groups.some((values, i) => !values.includes(input.options[i] ?? ""))
  ) {
    throw new Error("Opción inválida");
  }
  // Cada opción elegida debe estar disponible en esta sucursal. En el
  // caso especial de 6 tacos por grupo («Taco 1»…«Taco 6»), el grupo
  // real es «Relleno».
  {
    const groupNames = Object.keys(groupsMap);
    for (let i = 0; i < groupNames.length; i += 1) {
      const rawGroup = groupNames[i] ?? "";
      const groupName = /^Taco \d+$/.test(rawGroup) ? "Relleno" : rawGroup;
      const chosen = input.options[i] ?? "";
      if (isOptionUnavailable(entry, groupName, chosen)) {
        throw unavailableOptionError(chosen);
      }
    }
  }
  const huevoOptions = entry.choices["Huevo"];
  const cents =
    variantPrice +
    (huevoOptions && input.options.includes(huevoOptions[1] ?? "") ? EXTRA_CENTS : 0);
  const fillings =
    input.options.length === 6
      ? [...new Set(input.options)].map(
          (name) => input.options.filter((value) => value === name).length + " de " + name,
        )
      : input.options;
  return { label: [entry.name, input.variant, ...fillings].join(" · "), count: input.count, cents };
}

// Propina: el cliente elige un porcentaje del subtotal (antes de
// impuestos) entre las opciones ofrecidas, o ninguno. La propina no
// lleva TPS/TVQ: se suma al total después de los impuestos.
export const TIP_PERCENTS = [0, 10, 15, 20] as const;

export function tipCentsFor(subtotal: number, percent: number): number {
  if (!TIP_PERCENTS.includes(percent as (typeof TIP_PERCENTS)[number])) {
    throw new Error("Propina inválida");
  }
  return Math.round((subtotal * percent) / 100);
}

// TPS 5% y TVQ 9.975%, cada impuesto redondeado una sola vez por pedido.
// El costo de envío es parte de la venta, así que lleva los mismos
// impuestos que la comida; la propina sigue sin impuestos y se suma al
// final. Sin entrega (deliveryFee = 0) el cálculo es el de siempre.
// Un descuento de cupón (Marketing) reduce la base de impuestos: los
// impuestos se calculan sobre (subtotal − descuento + envío), y el
// descuento nunca supera el subtotal. Sin descuento (discount = 0) el
// cálculo es exactamente el de siempre.
//
// EXCEPCIÓN exprés (expressDelivery, decisión del dueño 2026-12-10):
// la tarifa del socio NO entra en la base de TPS/TVQ del pedido. El
// socio factura ESA entrega al negocio con sus impuestos ya
// desglosados (tarifa + TPS + TVQ en su propia factura), así que el
// impuesto de la tarifa no es un impuesto cobrado por el negocio ni
// debe aparecer en sus renglones de TPS/TVQ ni en sus reportes. El
// cliente SÍ paga la tarifa completa con sus impuestos — es el
// precio Exprés que eligió — pero ese impuesto se suma al total
// como TRASPASO (deliveryTaxPassThrough), fuera de tps/tvq: el
// cliente absorbe el costo completo del socio y el negocio no
// absorbe ni un centavo ni remite un impuesto que no es suyo.
//
// Crédito Mariachi (creditUsed, 5.º parámetro opcional): el crédito
// funciona como un descuento sobre los PRODUCTOS para los impuestos:
// la base gravable de productos es max(0, subtotal − descuento −
// crédito) y el envío básico se sigue gravando completo (en exprés
// la tarifa nunca entra en la base: ver la excepción de arriba). Si
// el crédito supera los productos, el excedente paga
// envío/impuestos/propina sin cambiar ya ningún impuesto (solo baja
// el monto a pagar, 1 a 1).
// El crédito aplicado nunca supera el monto que deja el total en 0
// (maxUsefulCreditCents): nadie gasta más crédito del necesario.
// Sin crédito (creditUsed = 0) el resultado es idéntico al de
// siempre, centavo a centavo.
// Los impuestos (TPS 5% + TVQ 9.975%, cada uno redondeado una sola
// vez, igual que en orderTotals) que el socio de entrega exprés
// cobra sobre SU tarifa en su factura al negocio. El cliente los
// reembolsa como parte del precio Exprés (traspaso): nunca son
// impuestos del negocio ni entran en sus renglones de TPS/TVQ.
export function deliveryTaxPassThroughCents(feeCents: number): number {
  if (feeCents <= 0) return 0;
  return Math.round(feeCents / 20) + Math.round((feeCents * 399) / 4000);
}

export function orderTotals(
  subtotal: number,
  tip = 0,
  deliveryFee = 0,
  discount = 0,
  creditUsed = 0,
  expressDelivery = false,
) {
  const appliedDiscount = Math.min(Math.max(discount, 0), subtotal);
  const productBase = subtotal - appliedDiscount;
  const requestedCredit = Math.max(creditUsed, 0);
  const creditApplied = Math.min(
    requestedCredit,
    maxUsefulCreditCents(subtotal, tip, deliveryFee, appliedDiscount, expressDelivery),
  );
  const creditOnProducts = Math.min(creditApplied, productBase);
  const taxable =
    productBase - creditOnProducts + (expressDelivery ? 0 : deliveryFee);
  const tps = Math.round(taxable / 20);
  const tvq = Math.round((taxable * 399) / 4000);
  const deliveryTaxPassThrough = expressDelivery
    ? deliveryTaxPassThroughCents(deliveryFee)
    : 0;
  const totalBeforeCredit =
    productBase + tps + tvq + tip + deliveryFee + deliveryTaxPassThrough;
  return {
    subtotal,
    discount: appliedDiscount,
    tps,
    tvq,
    tip,
    deliveryFee,
    deliveryTaxPassThrough,
    creditApplied,
    creditOnProducts,
    totalBeforeCredit,
    total: Math.max(0, totalBeforeCredit - creditApplied),
  };
}

// El mayor crédito útil para un pedido: el monto que deja el total
// exactamente en 0. Como el crédito también baja los impuestos al
// comerse los productos, no es una fórmula cerrada: se busca por
// bisección sobre orderTotals (el total baja de forma monótona con
// el crédito). Sin crédito útil (pedido en 0) devuelve 0.
export function maxUsefulCreditCents(
  subtotal: number,
  tip = 0,
  deliveryFee = 0,
  discount = 0,
  expressDelivery = false,
): number {
  const appliedDiscount = Math.min(Math.max(discount, 0), subtotal);
  const productBase = subtotal - appliedDiscount;
  const dueAt = (credit: number) => {
    const taxable =
      Math.max(0, productBase - credit) + (expressDelivery ? 0 : deliveryFee);
    const tps = Math.round(taxable / 20);
    const tvq = Math.round((taxable * 399) / 4000);
    const passThrough = expressDelivery
      ? deliveryTaxPassThroughCents(deliveryFee)
      : 0;
    return productBase + tps + tvq + tip + deliveryFee + passThrough - credit;
  };
  if (dueAt(0) <= 0) return 0;
  let lo = 0;
  let hi = dueAt(0);
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (dueAt(mid) <= 0) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// ---------- Cupones de Marketing ----------
//
// Tipos de cupón que el dueño crea en la sección «Promociones» del
// Portal: porcentaje sobre el subtotal (o solo sobre los platillos
// que el dueño elija), o «compra X y llévate Y gratis» sobre un
// platillo (el 2×1 es compra 1 y llévate 1). El
// cálculo del descuento vive aquí para que el carrito del cliente
// muestre la misma cifra que el servidor cobra al crear el pedido;
// el servidor siempre recalcula con las líneas que él mismo cotizó.
export const PROMO_KIND_PERCENT = "percent";
export const PROMO_KIND_BOGO = "bogo";

export interface PromoRule {
  kind: string;
  percent: number;
  itemKey: string | null;
  // Platillos a los que aplica el porcentaje (claves del menú).
  // Vacío = todo el pedido, el comportamiento de siempre.
  itemKeys: string[];
  buyQty: number;
  getQty: number;
}

// Precio de un platillo con un porcentaje de descuento aplicado,
// redondeado como el descuento de una línea: es el precio rebajado
// que el cliente ve en el menú, en el constructor y en el carrito
// cuando una promoción de porcentaje cubre ese platillo.
export function discountedCents(cents: number, percent: number): number {
  const pct = Math.min(Math.max(percent, 0), 90);
  return cents - Math.round((cents * pct) / 100);
}

// Descuento en centavos de un cupón sobre las líneas ya cotizadas.
// `lineKeys[i]` es la clave del platillo de la línea i. Porcentaje:
// porcentaje del subtotal, redondeado; si la promoción lleva
// platillos elegidos (`itemKeys`), el porcentaje solo se aplica a
// la suma de las líneas de esos platillos — el descuento nace en el
// platillo, como en las apps grandes. Compra X llévate Y: por cada
// grupo completo de (buyQty + getQty) piezas del platillo en una
// línea, getQty piezas salen gratis a su precio.
export function promoDiscountCents(
  rule: PromoRule,
  lines: PricedLine[],
  lineKeys: (string | null)[],
): number {
  const subtotal = lines.reduce(
    (sum, line) => sum + line.cents * line.count,
    0,
  );
  if (rule.kind === PROMO_KIND_PERCENT) {
    const percent = Math.min(Math.max(rule.percent, 0), 90);
    const scoped = (rule.itemKeys ?? []).filter(Boolean);
    const base =
      scoped.length === 0
        ? subtotal
        : lines.reduce(
            (sum, line, index) =>
              lineKeys[index] != null && scoped.includes(lineKeys[index])
                ? sum + line.cents * line.count
                : sum,
            0,
          );
    return Math.round((base * percent) / 100);
  }
  if (rule.kind === PROMO_KIND_BOGO && rule.itemKey) {
    const groupSize = rule.buyQty + rule.getQty;
    if (groupSize <= 0 || rule.getQty <= 0 || rule.buyQty <= 0) return 0;
    let discount = 0;
    lines.forEach((line, index) => {
      if (lineKeys[index] !== rule.itemKey) return;
      const freeUnits = Math.floor(line.count / groupSize) * rule.getQty;
      discount += freeUnits * line.cents;
    });
    return discount;
  }
  return 0;
}


// ---------- Beneficios unificados restaurante + Mariachi Market ----------
//
// Orden del dueño (2026-12-17): cupones, bienvenida y Crédito
// Mariachi funcionan igual en toda la app. Estas funciones puras
// viven en el catálogo compartido para que checkout y servidor
// cobren exactamente los mismos centavos. Un descuento general se
// calcula UNA vez sobre su base elegible completa (el redondeo de
// siempre) y después se atribuye a restaurante / Market gravada /
// Market tasa cero por mayor resto; así la suma atribuida es el
// descuento cobrado y la tasa cero nunca crea impuestos. Los
// alcances que nombran platillos (porcentaje con itemKeys y 2×1)
// siguen significando esos platillos: no se disfrazan como
// descuentos generales.
export interface BenefitDiscountAllocation {
  discount: number;
  restaurant: number;
  market: number;
  marketGravada: number;
}

export const NO_BENEFIT_DISCOUNT: BenefitDiscountAllocation = {
  discount: 0,
  restaurant: 0,
  market: 0,
  marketGravada: 0,
};

export function allocateCentsProportionally(
  amount: number,
  weights: number[],
): number[] {
  const clean = weights.map((w) => Math.max(0, Math.round(w)));
  const totalWeight = clean.reduce((a, b) => a + b, 0);
  const cleanAmount = Math.max(0, Math.min(Math.round(amount), totalWeight));
  if (cleanAmount <= 0 || totalWeight <= 0) return clean.map(() => 0);
  const quotas = clean.map((w) => (cleanAmount * w) / totalWeight);
  const result = quotas.map((q, i) => Math.min(clean[i]!, Math.floor(q)));
  let remaining = cleanAmount - result.reduce((a, b) => a + b, 0);
  const order = quotas
    .map((q, i) => ({ i, frac: q - Math.floor(q) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remaining <= 0) break;
    if (result[i]! < clean[i]!) {
      result[i]! += 1;
      remaining -= 1;
    }
  }
  return result;
}

export function unifiedPromoDiscount(
  rule: PromoRule,
  restaurantLines: PricedLine[],
  lineKeys: (string | null)[],
  marketGravada = 0,
  marketCero = 0,
): BenefitDiscountAllocation {
  const restaurant = restaurantLines.reduce(
    (sum, line) => sum + line.cents * line.count,
    0,
  );
  const scoped = (rule.itemKeys ?? []).filter(Boolean);
  if (
    rule.kind !== PROMO_KIND_PERCENT ||
    scoped.length > 0 ||
    marketGravada + marketCero <= 0
  ) {
    const discount = promoDiscountCents(rule, restaurantLines, lineKeys);
    return { discount, restaurant: discount, market: 0, marketGravada: 0 };
  }
  const percent = Math.min(Math.max(rule.percent, 0), 90);
  const discount = Math.round(
    ((restaurant + marketGravada + marketCero) * percent) / 100,
  );
  const [rest, gravada, cero] = allocateCentsProportionally(discount, [
    restaurant,
    marketGravada,
    marketCero,
  ]) as [number, number, number];
  return {
    discount,
    restaurant: rest,
    market: gravada + cero,
    marketGravada: gravada,
  };
}

export interface UnifiedOrderTotals extends ReturnType<typeof orderTotals> {
  marketTps: number;
  marketTvq: number;
  marketDiscount: number;
  marketCreditUsed: number;
  restaurantCreditUsed: number;
  maxUsefulCredit: number;
}

export function unifiedOrderTotals(input: {
  restaurantSubtotal: number;
  marketGravada?: number;
  marketCero?: number;
  tip?: number;
  deliveryFee?: number;
  discount?: BenefitDiscountAllocation;
  creditUsed?: number;
  expressDelivery?: boolean;
}): UnifiedOrderTotals {
  const marketGravada = Math.max(0, input.marketGravada ?? 0);
  const marketCero = Math.max(0, input.marketCero ?? 0);
  const discount = input.discount ?? NO_BENEFIT_DISCOUNT;
  const tip = input.tip ?? 0;
  const deliveryFee = input.deliveryFee ?? 0;
  const express = input.expressDelivery ?? false;
  if (marketGravada + marketCero <= 0) {
    const totals = orderTotals(
      input.restaurantSubtotal,
      tip,
      deliveryFee,
      discount.discount,
      input.creditUsed ?? 0,
      express,
    );
    return {
      ...totals,
      marketTps: 0,
      marketTvq: 0,
      marketDiscount: 0,
      marketCreditUsed: 0,
      restaurantCreditUsed: totals.creditOnProducts,
      maxUsefulCredit: maxUsefulCreditCents(input.restaurantSubtotal, tip, deliveryFee, discount.discount, express),
    };
  }
  const restaurantNet = Math.max(
    0,
    input.restaurantSubtotal - discount.restaurant,
  );
  const gravadaNet = Math.max(0, marketGravada - discount.marketGravada);
  const ceroNet = Math.max(
    0,
    marketCero - (discount.market - discount.marketGravada),
  );
  const productBase = restaurantNet + gravadaNet + ceroNet;
  const passThrough = express ? deliveryTaxPassThroughCents(deliveryFee) : 0;
  const atCredit = (credit: number) => {
    const creditOnProducts = Math.min(Math.max(0, credit), productBase);
    const [restCredit, gravadaCredit, ceroCredit] =
      allocateCentsProportionally(creditOnProducts, [
        restaurantNet,
        gravadaNet,
        ceroNet,
      ]) as [number, number, number];
    const restaurantTaxable =
      restaurantNet - restCredit + (express ? 0 : deliveryFee);
    const restTps = Math.round(restaurantTaxable / 20);
    const restTvq = Math.round((restaurantTaxable * 399) / 4000);
    const marketTaxes = marketTaxesCents(gravadaNet - gravadaCredit);
    const totalBeforeCredit =
      productBase +
      restTps +
      restTvq +
      marketTaxes.tps +
      marketTaxes.tvq +
      tip +
      deliveryFee +
      passThrough;
    return {
      creditOnProducts,
      restCredit,
      marketCredit: gravadaCredit + ceroCredit,
      restTps,
      restTvq,
      marketTaxes,
      totalBeforeCredit,
      due: totalBeforeCredit - credit,
    };
  };
  const dueZero = atCredit(0).due;
  let maxUseful = 0;
  if (dueZero > 0) {
    let lo = 0;
    let hi = dueZero;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (atCredit(mid).due <= 0) hi = mid;
      else lo = mid + 1;
    }
    maxUseful = lo;
    while (maxUseful > 0 && atCredit(maxUseful - 1).due <= 0) maxUseful -= 1;
    while (atCredit(maxUseful).due > 0) maxUseful += 1;
  }
  const creditApplied = Math.min(Math.max(0, input.creditUsed ?? 0), maxUseful);
  const priced = atCredit(creditApplied);
  return {
    subtotal: input.restaurantSubtotal + marketGravada + marketCero,
    discount: discount.discount,
    tps: priced.restTps + priced.marketTaxes.tps,
    tvq: priced.restTvq + priced.marketTaxes.tvq,
    tip,
    deliveryFee,
    deliveryTaxPassThrough: passThrough,
    creditApplied,
    creditOnProducts: priced.creditOnProducts,
    totalBeforeCredit: priced.totalBeforeCredit,
    total: Math.max(0, priced.due),
    marketTps: priced.marketTaxes.tps,
    marketTvq: priced.marketTaxes.tvq,
    marketDiscount: discount.market,
    marketCreditUsed: priced.marketCredit,
    restaurantCreditUsed: priced.restCredit,
    maxUsefulCredit: maxUseful,
  };
}

const DESCRIPTIONS: Record<string, string> = {
  "Guacamole con totopos": "Aguacate fresco preparado con tomate, cebolla, cilantro y jugo de limón. Se sirve con totopos, triángulos crujientes de tortilla de maíz.",
  "Pico de gallo con totopos": "Salsa fresca de tomate, cebolla, cilantro y jalapeño picados, con un toque de limón. Se acompaña con totopos de maíz.",
  "Papas El Mariachi con salsa fuego": "Papas fritas doradas y crujientes, acompañadas de nuestra salsa Fuego de la casa, de picor intenso.",
  "5 quesabirrias + bebida": "Cinco tortillas de maíz doradas a la plancha, rellenas de carne de cocción lenta y, si lo prefieres, queso fundido. Se sirven con consomé para mojar cada bocado y una bebida a elegir.",
  Huarache: "Base alargada de masa de maíz hecha a mano, cubierta con frijoles refritos y el relleno de tu elección. Puedes añadir mozzarella, lechuga, crema, queso y salsa al gusto.",
  Empanadas: "Piezas de masa de maíz hecha a mano, dobladas alrededor del relleno que elijas. Se preparan con o sin mozzarella y se sirven con las guarniciones y salsas que prefieras.",
  Sopes: "Pequeñas bases redondas de masa de maíz, de borde levantado, que sostienen una capa de frijoles refritos y el relleno de tu elección. Puedes terminarlas con mozzarella, guarniciones y salsa.",
  "5 flautas + bebida": "Cinco tortillas de maíz enrolladas alrededor de un relleno de pollo, puerco o res y doradas hasta quedar crujientes. Se sirven con las guarniciones y salsas que elijas, más un refresco.",
  Enchiladas: "Tortillas de maíz bañadas en salsa roja, verde o ambas. Elige tu relleno y termina el plato con queso, crema, cebolla y cilantro a tu gusto.",
  Chilaquiles: "Totopos de maíz bañados en salsa roja o verde, o una combinación de las dos. Acompáñalos con la carne que prefieras y elige tus guarniciones.",
  Enmoladas: "Tortillas de maíz rellenas de la carne que elijas y cubiertas con mole tradicional. Personaliza el queso, la crema, las salsas y las guarniciones.",
  Horchata: "Agua fresca de arroz con leche condensada y evaporada, perfumada con canela y vainilla.",
  Jamaica: "Agua fresca preparada con flores de jamaica. Tiene un sabor floral y ligeramente ácido.",
  Tamarindo: "Agua fresca de tamarindo que combina el dulzor de la bebida con la acidez característica de la fruta.",
  "Coca-Cola": "Refresco de cola clásico con gas.",
  "Coca-Cola Zero": "Refresco de cola sin azúcar, de la línea Coca-Cola Zero.",
  "Coca-Cola Dieta": "Refresco de cola de la línea Diet Coke, con su característico sabor ligero.",
  "Fanta fresa": "Refresco con gas sabor fresa.",
  "Fanta piña": "Refresco con gas sabor piña.",
  "Fanta naranja": "Refresco con gas sabor naranja.",
  Sprite: "Refresco con gas sabor lima-limón.",
  "Canada Dry": "Ginger ale con gas y un suave sabor a jengibre.",
  "Fuze Tea": "Té frío de la línea Fuze Tea.",
  "Arroz con leche": "Arroz cocido lentamente en leche con canela y un toque de vainilla, hasta alcanzar una textura suave y cremosa.",
  "Carlota de limón": "Postre frío mexicano de capas de galleta y crema de limón. La galleta se suaviza entre las capas y contrasta con la acidez del cítrico.",
  Flan: "Postre de vainilla de textura suave y cremosa, bañado en caramelo dorado.",
};

export function describeDish(entry: MenuEntry, variant: string): string {
  if (entry.category === "Pozole") {
    return "Sopa tradicional mexicana de granos de maíz pozolero en caldo de chiles rojos y especias. Elige puerco, pollo o mixto y acompáñalo con rábanos, orégano, tostadas y las demás guarniciones que prefieras.";
  }
  if (entry.name === "Tacos") {
    if (variant === "1 taco") {
      return "Una tortilla servida con el relleno que elijas. Entre las opciones están el pastor, de puerco marinado con chiles y especias, y el campechano, que combina steak y chorizo.";
    }
    const quantity = variant === "3 tacos + bebida" ? "Tres" : "Seis";
    return quantity + " tacos con un refresco incluido. Puedes combinar carnes en la misma orden, desde pastor marinado hasta campechano de steak y chorizo, y elegir tus salsas y guarniciones.";
  }
  return DESCRIPTIONS[entry.name] ?? "";
}

export const BRANCHES = [
  "8390 boulevard St Michel",
  "2021 rue Frontenac",
  "4565 rue Bélanger",
] as const;
export type Branch = (typeof BRANCHES)[number];
// Sucursal con la que abre la app cuando el cliente aún no fijó su
// ubicación (si ya la fijó, abre en su sucursal más cercana). Las tres
// sucursales aceptan recogida en tienda y entrega a domicilio.
export const PILOT_BRANCH: Branch = BRANCHES[0];

// Hora de recogida. El cliente elige «Lo antes posible» (ASAP) o una
// hora de hoy en intervalos de 15 minutos dentro del horario de la
// sucursal (11:00–22:00), con al menos 20 minutos de anticipación. Las
// horas se calculan y validan en la zona de Montréal (America/Toronto).
export const PICKUP_ASAP = "ASAP";
export const PICKUP_TIMEZONE = "America/Toronto";
export const PICKUP_OPEN_MINUTES = 11 * 60;
export const PICKUP_LAST_SLOT_MINUTES = 22 * 60;
export const PICKUP_LEAD_MINUTES = 20;
export const PICKUP_STEP_MINUTES = 15;

export function minutesToHHMM(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}

// Minutos del día (0–1439) de un instante, en hora de Montréal.
export function torontoMinutesOfDay(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PICKUP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return (hour % 24) * 60 + minute;
}

// Horas de recogida disponibles hoy ("HH:MM"): desde ahora + 20 minutos
// redondeado hacia arriba al siguiente cuarto de hora, sin bajar de la
// apertura (11:00) y sin pasar de las 22:00. Vacío si ya no queda
// ninguna hora para hoy.
export function pickupSlots(now: Date = new Date()): string[] {
  const earliest = Math.max(
    PICKUP_OPEN_MINUTES,
    Math.ceil(
      (torontoMinutesOfDay(now) + PICKUP_LEAD_MINUTES) / PICKUP_STEP_MINUTES,
    ) * PICKUP_STEP_MINUTES,
  );
  const slots: string[] = [];
  for (let m = earliest; m <= PICKUP_LAST_SLOT_MINUTES; m += PICKUP_STEP_MINUTES) {
    slots.push(minutesToHHMM(m));
  }
  return slots;
}

// Valida el valor que llega del cliente: ASAP o una hora "HH:MM" de hoy
// dentro del horario y con la anticipación mínima. Devuelve el valor a
// guardar o null si no es válido.
export function validatePickupTime(
  value: string,
  now: Date = new Date(),
): string | null {
  return validatePickupTimeFor(value, DEFAULT_DAY_HOURS, now);
}

// ---------- Sucursales: horarios y estado (portal del restaurante) ----------
//
// Cada sucursal tiene un interruptor de activa, una pausa («cerrada
// por el momento», estilo Uber Eats) y un horario por día de la semana
// que el dueño edita en el portal. La configuración vive en la tabla
// `branch_settings`; aquí viven solo las reglas compartidas: el
// horario por defecto (todos los días 11:00–22:00, el de siempre), el
// cálculo del estado a una hora dada y las horas de recogida según el
// horario del día. El índice del arreglo es el día de la semana en
// hora de Montréal: 0 = domingo … 6 = sábado.

export interface DayHours {
  open: string;
  close: string;
  closed: boolean;
  // true = la sucursal abre las 24 horas ese día: no manda la
  // apertura/cierre guardados (se conservan para cuando el dueño
  // quite el modo 24 horas) y el día nunca queda «fuera de horario».
  allDay: boolean;
}

export type WeekHours = DayHours[];

export const DAY_NAMES = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
] as const;

export const DEFAULT_DAY_HOURS: DayHours = {
  open: "11:00",
  close: "22:00",
  closed: false,
  allDay: false,
};

export function defaultWeekHours(): WeekHours {
  return DAY_NAMES.map(() => ({ ...DEFAULT_DAY_HOURS }));
}

// "HH:MM" → minutos del día; NaN si el formato no es válido.
export function hhmmToMinutes(value: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

// Día de la semana (0 = domingo … 6 = sábado) de un instante, en hora
// de Montréal.
export function torontoDayIndex(date: Date): number {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: PICKUP_TIMEZONE,
    weekday: "long",
  }).format(date);
  const index = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ].indexOf(weekday);
  return index >= 0 ? index : 0;
}

// Horas de recogida disponibles hoy según el horario del día: desde
// ahora + anticipación mínima (o la apertura, si es más tarde) hasta
// la hora de cierre, cada 15 minutos. Vacío si hoy la sucursal no abre
// o ya no queda ninguna hora.
export function pickupSlotsForHours(
  hours: DayHours,
  now: Date = new Date(),
): string[] {
  if (hours.closed) return [];
  // Día de 24 horas: se puede recoger desde la anticipación mínima
  // hasta el último cuarto de hora del día.
  const open = hours.allDay ? 0 : hhmmToMinutes(hours.open);
  const close = hours.allDay ? 24 * 60 - 1 : hhmmToMinutes(hours.close);
  if (!Number.isFinite(open) || !Number.isFinite(close)) return [];
  const earliest = Math.max(
    open,
    Math.ceil(
      (torontoMinutesOfDay(now) + PICKUP_LEAD_MINUTES) / PICKUP_STEP_MINUTES,
    ) * PICKUP_STEP_MINUTES,
  );
  const slots: string[] = [];
  for (let m = earliest; m <= close; m += PICKUP_STEP_MINUTES) {
    slots.push(minutesToHHMM(m));
  }
  return slots;
}

// Igual que validatePickupTime pero contra el horario del día que el
// dueño dejó en el portal: si hoy la sucursal no abre, nada es válido.
export function validatePickupTimeFor(
  value: string,
  hours: DayHours,
  now: Date = new Date(),
): string | null {
  if (hours.closed) return null;
  if (value === PICKUP_ASAP) return PICKUP_ASAP;
  if (!/^\d{2}:\d{2}$/.test(value)) return null;
  const minutes = hhmmToMinutes(value);
  const open = hours.allDay ? 0 : hhmmToMinutes(hours.open);
  const close = hours.allDay ? 24 * 60 - 1 : hhmmToMinutes(hours.close);
  if (!Number.isFinite(minutes) || !Number.isFinite(open) || !Number.isFinite(close)) {
    return null;
  }
  if ((minutes - open) % PICKUP_STEP_MINUTES !== 0) return null;
  if (minutes < open || minutes > close) return null;
  if (minutes < torontoMinutesOfDay(now) + PICKUP_LEAD_MINUTES) return null;
  return value;
}

// Horario especial de UNA fecha concreta de Montréal (feriado,
// Navidad, Año Nuevo…), por sucursal y editable desde el Portal
// sin tocar código. Cuando una fecha trae horario especial, ESE
// manda entero sobre el día de la semana: `closed` cierra el día
// completo y, si no, la sucursal abre de `open` a `close` aunque
// su semana diga otra cosa (incluido el modo 24 horas: un recorte
// de feriado recorta también una sucursal 24 horas).
export interface SpecialDayHours {
  // Fecha de Montréal "YYYY-MM-DD".
  date: string;
  closed: boolean;
  // "HH:MM"; se conservan aunque el día esté cerrado, para que
  // reabrir la fecha en el Portal no pierda lo capturado.
  open: string;
  close: string;
}

// Cuántos días antes empieza el cliente a ver el aviso de los
// horarios especiales que vienen (hoy incluido).
export const SPECIAL_HOURS_NOTICE_DAYS = 14;

// El horario con el que una sucursal corre en una fecha de
// Montréal: el especial de esa fecha si existe, o el de su día de
// la semana. Cliente y servidor comparten ESTA resolución.
export function branchHoursForDate(
  settings: { hours: WeekHours; specialHours?: SpecialDayHours[] },
  dateStr: string,
  dayIndex: number,
): { hours: DayHours; special: SpecialDayHours | null } {
  const special =
    settings.specialHours?.find((candidate) => candidate.date === dateStr) ??
    null;
  if (special) {
    return {
      hours: {
        open: special.open,
        close: special.close,
        closed: special.closed,
        allDay: false,
      },
      special,
    };
  }
  return { hours: settings.hours[dayIndex] ?? DEFAULT_DAY_HOURS, special: null };
}

// Los horarios especiales que el cliente debe ver avisados: los de
// hoy (fecha de Montréal) en adelante dentro de la ventana de
// aviso, en orden de fecha. La distancia se cuenta con aritmética
// de calendario, no restando instantes (los días de cambio de hora
// duran 23 o 25 horas).
export function upcomingSpecialHours(
  specialHours: SpecialDayHours[] | undefined,
  now: Date = new Date(),
  withinDays: number = SPECIAL_HOURS_NOTICE_DAYS,
): SpecialDayHours[] {
  if (!specialHours || specialHours.length === 0) return [];
  const dayNumber = (dateStr: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    if (!match) return NaN;
    return (
      Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) /
      86400000
    );
  };
  const today = dayNumber(torontoParts(now).dateStr);
  return specialHours
    .filter((special) => {
      const distance = dayNumber(special.date) - today;
      return Number.isFinite(distance) && distance >= 0 && distance <= withinDays;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type BranchState =
  | "abierta"
  | "pausada"
  | "desactivada"
  | "fuera-de-horario";

export interface BranchStatus {
  state: BranchState;
  // Horario de hoy según el portal (para mensajes y horas de recogida):
  // el especial de la fecha si hoy trae uno, o el de la semana.
  today: DayHours;
  // El horario especial de hoy, si hoy es una fecha especial.
  special: SpecialDayHours | null;
}

// Estado de una sucursal en un instante: desactivada y en pausa mandan
// sobre el horario; si está activa y sin pausa, manda el horario de
// hoy (día cerrado o fuera de la apertura–cierre = fuera de horario).
// El horario de hoy ya viene resuelto contra las fechas especiales,
// así que TODO lo que cuelga de aquí —«lo antes posible», las horas
// programadas de recogida y entrega (que en esta app son siempre de
// hoy), «comer aquí», Exprés y la estimación de cocina— respeta el
// cierre o el recorte del feriado sin reglas aparte.
export function branchStatusAt(
  settings: {
    active: boolean;
    paused: boolean;
    hours: WeekHours;
    specialHours?: SpecialDayHours[];
  },
  now: Date = new Date(),
): BranchStatus {
  const { dateStr, dayIndex, minutes } = torontoParts(now);
  const { hours: today, special } = branchHoursForDate(settings, dateStr, dayIndex);
  if (!settings.active) return { state: "desactivada", today, special };
  if (settings.paused) return { state: "pausada", today, special };
  if (today.closed) return { state: "fuera-de-horario", today, special };
  if (today.allDay) return { state: "abierta", today, special };
  const open = hhmmToMinutes(today.open);
  const close = hhmmToMinutes(today.close);
  if (
    !Number.isFinite(open) ||
    !Number.isFinite(close) ||
    minutes < open ||
    minutes >= close
  ) {
    return { state: "fuera-de-horario", today, special };
  }
  return { state: "abierta", today, special };
}

// ---------- Menús programados con horario (Etapa 5) ----------
//
// Administrador profesional de menús, Etapa 5: además del MENÚ
// PRINCIPAL (el menú de siempre, activo siempre, sin horario), el
// dueño puede crear MENÚS PROGRAMADOS que COEXISTEN con él
// (decisión 1 del plan): cada menú programado tiene sus sucursales
// y su horario propio, y durante su ventana sus platillos se
// SUMAN a la oferta. Un platillo marcado «solo en este menú» en un
// menú programado deja de pertenecer al principal: fuera de la
// ventana de todos sus menús no se puede pedir.
//
// Las definiciones de los menús (composición y horarios) son
// configuración OPERATIVA: se editan en el Portal y se aplican EN
// VIVO, como los horarios de sucursal — NO pasan por el borrador
// de la Etapa 4, y publicar un borrador no las toca. Los platillos
// mismos (nombre, precio, grupos) siguen su flujo normal.
//
// El horario de un menú: bandas por día de la semana (varias por
// día), bandas que CRUZAN la medianoche (el cierre es menor que
// la apertura: la banda sigue viva pasada las 00:00) y excepciones
// por fecha concreta (ese día el menú no corre, o corre con otras
// bandas). Todo se resuelve en hora de Montréal (America/Toronto)
// con los mismos ayudantes `toronto*` de los horarios de sucursal:
// el DST lo absorbe Intl al pasar del instante a la hora local,
// así que una banda se lee siempre en hora de pared de Montréal.
// Cliente y servidor comparten ESTA resolución: el cliente pinta
// la oferta y el servidor rechaza al cotizar lo que no esté en
// ventana — la palabra final es siempre la del servidor.

export interface MenuTimeBand {
  // "HH:MM" en hora de Montréal.
  start: string;
  end: string;
}

export interface MenuScheduleException {
  // Fecha de Montréal "YYYY-MM-DD" a la que aplica la excepción.
  date: string;
  // true = el menú NO corre en esa fecha (ni siquiera lo que
  // cruzaría desde la víspera). false = ese día corre con las
  // bandas de la excepción en vez de las del día de la semana.
  off: boolean;
  bands: MenuTimeBand[];
}

export interface MenuSchedule {
  // Bandas por día de la semana en hora de Montréal: el índice es
  // el mismo de WeekHours (0 = domingo … 6 = sábado).
  days: MenuTimeBand[][];
  exceptions: MenuScheduleException[];
}

export function emptyMenuSchedule(): MenuSchedule {
  return { days: DAY_NAMES.map(() => []), exceptions: [] };
}

// Las piezas de un instante en hora de Montréal que necesita la
// resolución: su fecha "YYYY-MM-DD", su día de la semana (0 =
// domingo) y sus minutos del día. Una sola pasada de Intl.
export function torontoParts(date: Date): {
  dateStr: string;
  dayIndex: number;
  minutes: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PICKUP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const dateStr =
    get("year") + "-" + get("month") + "-" + get("day");
  return {
    dateStr,
    dayIndex: torontoDayIndex(date),
    minutes:
      (Number(get("hour")) % 24) * 60 + Number(get("minute")),
  };
}

// La fecha "YYYY-MM-DD" anterior a otra, con aritmética de
// calendario (no restando 24 h al instante: los días de cambio de
// hora de Montréal duran 23 o 25 horas y la resta fallaría justo
// en los bordes del DST).
export function previousDateString(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const prev = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 1),
  );
  return prev.toISOString().slice(0, 10);
}

// Las bandas con las que un menú corre en una fecha de Montréal:
// las de su excepción si la fecha tiene una (con `off`, ninguna),
// o las del día de la semana si no.
export function menuBandsForDate(
  schedule: MenuSchedule,
  dateStr: string,
  dayIndex: number,
): MenuTimeBand[] {
  const exception = schedule.exceptions.find(
    (candidate) => candidate.date === dateStr,
  );
  if (exception) return exception.off ? [] : exception.bands;
  return schedule.days[dayIndex] ?? [];
}

// ¿Una banda cubre el minuto del día saliendo de SU fecha? La
// parte de la MISMA fecha: en una banda normal (cierre mayor que
// apertura), de la apertura al cierre; en una que cruza la
// medianoche (cierre menor o igual que la apertura), de la
// apertura hasta el fin del día — el resto cae en la fecha
// siguiente y lo detecta menuScheduleActiveAt como derrame.
function menuBandCoversOwnDate(band: MenuTimeBand, minutes: number): boolean {
  const start = hhmmToMinutes(band.start);
  const end = hhmmToMinutes(band.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) {
    return false;
  }
  if (end > start) return minutes >= start && minutes < end;
  return minutes >= start;
}

// ¿El horario de un menú está EN VENTANA en un instante? Suma dos
// caminos: una banda de HOY que cubra el minuto (incluida la
// primera mitad de una que cruza la medianoche) y el DERRAME de
// una banda de AYER que cruza la medianoche y aún no cierra hoy.
// Una excepción de HOY en «no corre» apaga todo el día, derrame
// incluido: es la forma de cancelar una noche concreta.
export function menuScheduleActiveAt(
  schedule: MenuSchedule,
  date: Date,
): boolean {
  const { dateStr, dayIndex, minutes } = torontoParts(date);
  const todayException = schedule.exceptions.find(
    (candidate) => candidate.date === dateStr,
  );
  if (todayException?.off) return false;
  const todayBands = menuBandsForDate(schedule, dateStr, dayIndex);
  if (todayBands.some((band) => menuBandCoversOwnDate(band, minutes))) {
    return true;
  }
  const yesterdayStr = previousDateString(dateStr);
  const yesterdayIndex = (dayIndex + 6) % 7;
  const yesterdayBands = menuBandsForDate(
    schedule,
    yesterdayStr,
    yesterdayIndex,
  );
  return yesterdayBands.some((band) => {
    const start = hhmmToMinutes(band.start);
    const end = hhmmToMinutes(band.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) {
      return false;
    }
    // Solo derrama una banda que cruza la medianoche, y solo
    // hasta su cierre de hoy.
    return end < start && minutes < end;
  });
}

// Un menú programado tal como viaja entre servidor y cliente para
// resolver ventanas: su interruptor, sus sucursales (vacío = las
// tres) y su horario.
export interface ScheduledMenuDef {
  id: number;
  name: string;
  active: boolean;
  branches: string[];
  schedule: MenuSchedule;
}

// ¿Un menú programado está ofreciendo en una sucursal en un
// instante? Exige el interruptor encendido, que la sucursal sea
// de las suyas y que su horario esté en ventana.
export function scheduledMenuActiveAt(
  menu: ScheduledMenuDef,
  branch: string,
  date: Date,
): boolean {
  if (!menu.active) return false;
  if (menu.branches.length > 0 && !menu.branches.includes(branch)) {
    return false;
  }
  return menuScheduleActiveAt(menu.schedule, date);
}

// Entrega a domicilio. El cliente elige recoger en tienda o entrega; en
// entrega escribe su dirección y el costo de envío es $1.49 CAD por
// kilómetro de carretera desde la sucursal elegida. La distancia la
// calcula el servidor al cotizar y la recalcula al crear el pedido
// (geocodificación y ruta en server/src/privileged.ts): el cliente
// nunca pone el costo. La recogida en tienda y la entrega salen de
// cualquiera de las tres sucursales.
export const FULFILLMENT_PICKUP = "recoger";
export const FULFILLMENT_DELIVERY = "entrega";
// Fulfillment histórico «sala» (migración 0051): la función de
// reservas se retiró y ya no se crean pedidos así; el valor se
// conserva solo para reconocer y mostrar correctamente en
// Cocina/Portal un pedido de sala convertido antes del retiro.
export const FULFILLMENT_DINE_IN = "sala";
export const DELIVERY_CENTS_PER_KM = 149;

// Cómo recibe el cliente su entrega a domicilio, estilo Uber Eats:
// dejar el pedido en la puerta o entregarlo en persona. El cliente
// también puede indicar su departamento, la clave de acceso del
// edificio y notas para el repartidor; esos datos viajan en el pedido
// para que cocina y el repartidor los vean.
export const HANDOFF_DOOR = "puerta";
export const HANDOFF_IN_PERSON = "persona";
export const HANDOFF_OPTIONS = [HANDOFF_DOOR, HANDOFF_IN_PERSON] as const;
export const HANDOFF_LABELS: Record<string, string> = {
  [HANDOFF_DOOR]: "Dejar en la puerta",
  [HANDOFF_IN_PERSON]: "Entregar en persona",
};

// Coordenadas de cada sucursal, geocodificadas desde su dirección
// postal (ver DATA-PLAN.md). Son el origen de la ruta de entrega.
export const BRANCH_COORDS: Record<Branch, { lat: number; lon: number }> = {
  "8390 boulevard St Michel": { lat: 45.56572, lon: -73.61465 },
  "2021 rue Frontenac": { lat: 45.53344, lon: -73.55317 },
  "4565 rue Bélanger": { lat: 45.56976, lon: -73.58346 },
};

// Línea de ciudad y código postal de cada sucursal, para mostrarla
// bajo su dirección (hoja de «Direcciones» del cliente). Son los
// códigos postales de las propias direcciones de las sucursales.
export const BRANCH_CITY_LINES: Record<Branch, string> = {
  "8390 boulevard St Michel": "Montréal, QC H1Z 3E2",
  "2021 rue Frontenac": "Montréal, QC H2K 2Z2",
  "4565 rue Bélanger": "Montréal, QC H1T 1B8",
};

// Costo de envío en centavos para una distancia en kilómetros:
// $1.49/km redondeado al centavo (2.5 km → $3.73).
export function deliveryFeeCents(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error("Distancia de entrega inválida");
  }
  return Math.round(distanceKm * DELIVERY_CENTS_PER_KM);
}

export const STAGES = [
  { name: "Por preparar", action: "Empezar a preparar" },
  { name: "En preparación", action: "Marcar como listo" },
  { name: "Listos / entregados", action: "" },
] as const;

export const TRACKING_STAGES = ["Recibido", "En preparación", "Listo para recoger"];

export const DELIVERY_TRACKING_STAGES = ["Recibido", "En preparación", "Entregado"];

// ---------- Portal del repartidor (paso 3) ----------
//
// Las entregas a domicilio las llevan los repartidores propios del
// restaurante (tabla `drivers`, creados por el dueño en el Portal).
// Cuando la cocina deja un pedido de entrega listo (etapa 2) y el
// pago en línea está confirmado, el pedido aparece en «Entregas
// disponibles» del portal del repartidor; el primero que lo toma
// queda asignado (orders.courier_id) y solo él avanza su estado:
// asignado → llegó al restaurante → recogió (en camino) → entregado.
// Al entregar, el pedido pasa a su etapa final (3). Mientras va en
// camino, el teléfono del repartidor reporta su ubicación y el
// cliente la ve en el mapa de su seguimiento.
export const COURIER_STATUS = {
  UNASSIGNED: 0,
  ASSIGNED: 1,
  ARRIVED: 2,
  PICKED_UP: 3,
  DELIVERED: 4,
} as const;

// Etapa final de un pedido de entrega: la pone el repartidor al
// marcar «Entregado». La recogida en tienda comparte la misma etapa
// final (3) con su propio nombre, «Recogido»: la pone la cocina al
// entregar el pedido al cliente en el mostrador.
export const DELIVERY_FINAL_STAGE = 3;

// Etapa en que un pedido de recogida queda «Recogido»: la misma
// etapa final (3) que «Entregado» en las entregas.
export const PICKED_UP_STAGE = 3;

// ---------- Opiniones y reportes del cliente ----------
//
// Cuando el cliente ya recibió su pedido (entrega entregada o
// recogida lista), la vista de seguimiento le ofrece calificarlo con
// estrellas y, si algo salió mal, reportar qué fue — como en Uber
// Eats — para que sienta que el restaurante lo escucha. La opinión se
// guarda en la tabla `order_feedback` (una por pedido) y el dueño la
// ve en la sección «Opiniones» del Portal, donde puede marcarla como
// atendida. Estas son las opciones de problema que el cliente puede
// marcar; el servidor solo acepta estos códigos.
export const FEEDBACK_ISSUES = [
  { code: "falto-articulo", label: "Faltó un artículo" },
  { code: "pedido-equivocado", label: "Llegó un pedido equivocado" },
  { code: "comida-fria", label: "La comida llegó fría" },
  { code: "llego-tarde", label: "Llegó tarde" },
  { code: "danado", label: "Llegó dañado o derramado" },
  { code: "sabor", label: "El sabor no fue el esperado" },
  { code: "repartidor", label: "Problema con el repartidor" },
  { code: "otro", label: "Otro problema" },
] as const;

export const FEEDBACK_ISSUE_CODES: string[] = FEEDBACK_ISSUES.map(
  (issue) => issue.code,
);

export const FEEDBACK_ISSUE_LABELS: Record<string, string> =
  Object.fromEntries(FEEDBACK_ISSUES.map((issue) => [issue.code, issue.label]));

// ---------- Quejas del cliente (ayuda con un pedido) ----------
//
// La tarjeta «¿Problemas con tu pedido?» de la pestaña «Pedidos»
// deja que el cliente se queje DESDE la propia app (antes salía por
// correo y el dueño pidió que no saliera de la app): marca qué pasó
// y qué pide para resolverlo, escribe los detalles y la queja se
// guarda en la tabla `order_complaints` (una por pedido), que el
// dueño atiende en la sección «Quejas» del Portal. Estas son las
// opciones que el cliente puede marcar; el servidor solo acepta
// estos códigos. La opción del repartidor solo se ofrece en
// entregas a domicilio (la tarjeta la filtra en el cliente).
export const COMPLAINT_ISSUES = [
  { code: "cocina", label: "La comida no llegó bien" },
  { code: "falto", label: "Me faltó algo del pedido" },
  { code: "repartidor", label: "El repartidor no entregó lo indicado" },
  { code: "otro", label: "Otro problema" },
] as const;

export const COMPLAINT_ISSUE_CODES: string[] = COMPLAINT_ISSUES.map(
  (issue) => issue.code,
);

export const COMPLAINT_ISSUE_LABELS: Record<string, string> =
  Object.fromEntries(COMPLAINT_ISSUES.map((issue) => [issue.code, issue.label]));

// Lo que el cliente puede pedir para resolver su queja.
export const COMPLAINT_WISHES = [
  { code: "reembolso", label: "Un reembolso" },
  { code: "credito", label: "Un crédito para otra compra" },
  { code: "reenvio", label: "Que me envíen lo que faltó" },
] as const;

export const COMPLAINT_WISH_CODES: string[] = COMPLAINT_WISHES.map(
  (wish) => wish.code,
);

export const COMPLAINT_WISH_LABELS: Record<string, string> =
  Object.fromEntries(COMPLAINT_WISHES.map((wish) => [wish.code, wish.label]));

// Texto de cada calificación con estrellas, para la vista del cliente.
export const FEEDBACK_RATING_LABELS: Record<number, string> = {
  1: "Muy mal",
  2: "Mal",
  3: "Regular",
  4: "Bien",
  5: "Excelente",
};

// ¿Este pedido de entrega ya se entregó al cliente?
export function isOrderDelivered(order: {
  stage: number;
  courierStatus?: number | null;
  deliveredAt?: string | null;
}): boolean {
  return (
    order.stage >= DELIVERY_FINAL_STAGE ||
    order.courierStatus === COURIER_STATUS.DELIVERED ||
    Boolean(order.deliveredAt)
  );
}

// ¿Este pedido de recogida ya lo recogió el cliente en tienda?
// (Las entregas a domicilio no se «recogen»: se entregan, ver
// isOrderDelivered.)
export function isOrderPickedUp(order: {
  stage: number;
  fulfillment?: string | null;
  pickedUpAt?: string | null;
}): boolean {
  return (
    (order.fulfillment ?? FULFILLMENT_PICKUP) !== FULFILLMENT_DELIVERY &&
    order.stage >= PICKED_UP_STAGE
  );
}

export function ticketLine(line: { label: string }): {
  dish: string;
  details: [string, string][];
} {
  const [dish = "", ...parts] = line.label.split(" · ");
  const details: [string, string][] = [];
  const extras: string[] = [];
  for (const part of parts) {
    if (part.startsWith("Extra: ")) {
      extras.push(part.replace(/^Extra: /, ""));
      continue;
    }
    // Un segmento «Campo: valor» manda como campo SIEMPRE (las
    // salsas, la carne, la lata y — desde la ampliación de opciones
    // de 2026-12-10 — los grupos extendidos, cuyo valor puede
    // terminar en «extra»: «Extras: Queso extra» es el grupo
    // «Extras» con su elección, no un extra suelto). La regla de
    // «termina en extra» solo recoge los extras SUELTOS de los
    // flujos guiados, que nunca traen «: ».
    const separator = part.indexOf(": ");
    if (separator >= 0) {
      const field = part.slice(0, separator);
      details.push([field === "Lata" ? "Bebida" : field, part.slice(separator + 2)]);
    } else if (/ extra$/i.test(part)) {
      extras.push(part.replace(/ extra$/i, ""));
      continue;
    } else {
      const field = /^(Con|Sin) queso/i.test(part)
        ? "Queso"
        : /^(Chico|Grande|Chica|Jarra|\d+ piezas?)$/i.test(part)
          ? "Presentación"
          : /^(\d+ de |Pollo$|Pastor$|Puerco$|Res$|Steak$|Chorizo$|Campechano$|Vegetariano$|Sin carne$)/i.test(part)
            ? "Relleno"
            : "Preparación";
      details.push([field, part]);
    }
  }
  if (extras.length) details.push(["Extras", extras.join(", ")]);
  return { dish, details };
}
