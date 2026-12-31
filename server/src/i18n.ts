// Sistema de idiomas de El Mariachi Pedidos: español (el idioma en
// que están escritos los textos fuente), francés e inglés.
//
// Todo el sistema se puede ver en los tres idiomas: la interfaz del
// cliente, el constructor, el carrito, el seguimiento, la cocina, el
// repartidor y el portal usan `translate` (textos de interfaz, con la
// clave = el texto en español) y `menuText` (nombres de platillos,
// descripciones, presentaciones, grupos y opciones del menú, también
// con la clave = el texto en español). El servidor usa las mismas
// tablas para los SMS al cliente (en el idioma que el cliente eligió
// al pedir, guardado en el pedido), las descripciones de las
// promociones, las fechas de los reportes y la página de pago de
// Stripe.
//
// Lo que el dueño escribe (nombres que él pone a un platillo nuevo,
// sus descripciones, los textos de Marketing) NO se traduce: se
// muestra tal como lo escribió. Solo se traduce el vocabulario fijo
// del sistema y del catálogo original.

export type Lang = "es" | "fr" | "en";
export const LANGS: Lang[] = ["fr", "en", "es"];

export function isLang(value: unknown): value is Lang {
  return value === "es" || value === "fr" || value === "en";
}

export function localeFor(lang: Lang): string {
  return lang === "fr" ? "fr-CA" : lang === "en" ? "en-CA" : "es-CA";
}

type Pair = { fr: string; en: string };

// Sustituye {nombre} por vars[nombre]; lo que no venga queda igual.
function fill(
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars[name] != null ? String(vars[name]) : match,
  );
}

// Traduce un texto de interfaz. La clave es el texto en español tal
// como está escrito en el código; en español se devuelve tal cual.
export function translate(
  lang: Lang,
  spanish: string,
  vars?: Record<string, string | number>,
): string {
  if (lang === "es") return fill(spanish, vars);
  const entry = STRINGS[spanish];
  return fill(entry ? entry[lang] : spanish, vars);
}

// Traduce un texto del menú (platillo, descripción, presentación,
// grupo, opción, modificador, categoría). Sin traducción conocida se
// devuelve el texto tal cual (platillos que el dueño agregó o
// renombró en el portal: su texto manda).
export function menuText(lang: Lang, spanish: string): string {
  if (lang === "es") return spanish;
  const entry = MENU_TEXT[spanish];
  return entry ? entry[lang] : spanish;
}

// ---------- Vocabulario del menú ----------

export const MENU_TEXT: Record<string, Pair> = {
  // Categorías
  Combos: { fr: "Combos", en: "Combos" },
  Entradas: { fr: "Entrées", en: "Starters" },
  Antojitos: { fr: "Petits plats mexicains", en: "Mexican snacks" },
  Especialidades: { fr: "Spécialités", en: "Specialties" },
  Bebidas: { fr: "Boissons", en: "Drinks" },
  Postres: { fr: "Desserts", en: "Desserts" },
  // Platillos
  "Guacamole con totopos": {
    fr: "Guacamole et totopos",
    en: "Guacamole with totopos",
  },
  "Pico de gallo con totopos": {
    fr: "Pico de gallo et totopos",
    en: "Pico de gallo with totopos",
  },
  "Papas El Mariachi con salsa fuego": {
    fr: "Frites El Mariachi, sauce fuego",
    en: "El Mariachi fries with fuego sauce",
  },
  "Pozole de puerco": { fr: "Pozole au porc", en: "Pork pozole" },
  "Pozole de pollo": { fr: "Pozole au poulet", en: "Chicken pozole" },
  "Pozole de mixto": { fr: "Pozole mixte", en: "Mixed pozole" },
  "5 quesabirrias + bebida": {
    fr: "5 quesabirrias + boisson",
    en: "5 quesabirrias + drink",
  },
  "5 flautas + bebida": {
    fr: "5 flautas + boisson",
    en: "5 flautas + drink",
  },
  "Arroz con leche": { fr: "Riz au lait", en: "Rice pudding" },
  "Carlota de limón": {
    fr: "Carlota au citron vert",
    en: "Lime carlota",
  },
  Jamaica: { fr: "Jamaïque (hibiscus)", en: "Jamaica (hibiscus)" },
  Tamarindo: { fr: "Tamarin", en: "Tamarind" },
  "Coca-Cola Dieta": { fr: "Coca-Cola Diète", en: "Diet Coke" },
  "Fanta fresa": { fr: "Fanta fraise", en: "Strawberry Fanta" },
  "Fanta piña": { fr: "Fanta ananas", en: "Pineapple Fanta" },
  "Fanta naranja": { fr: "Fanta orange", en: "Orange Fanta" },
  // Presentaciones
  Porción: { fr: "Portion", en: "Serving" },
  "3 tacos + bebida": { fr: "3 tacos + boisson", en: "3 tacos + drink" },
  "6 tacos + bebida": { fr: "6 tacos + boisson", en: "6 tacos + drink" },
  Chico: { fr: "Petit", en: "Small" },
  Grande: { fr: "Grand", en: "Large" },
  Chica: { fr: "Petite", en: "Small" },
  Jarra: { fr: "Pichet", en: "Pitcher" },
  "1 pieza": { fr: "1 pièce", en: "1 piece" },
  "3 piezas": { fr: "3 pièces", en: "3 pieces" },
  // Carnes y rellenos
  Pastor: { fr: "Porc pastor", en: "Pastor pork" },
  Steak: { fr: "Steak (bœuf)", en: "Steak" },
  Chorizo: { fr: "Chorizo", en: "Chorizo" },
  Campechano: {
    fr: "Campechano (steak + chorizo)",
    en: "Campechano (steak + chorizo)",
  },
  Pollo: { fr: "Poulet", en: "Chicken" },
  Puerco: { fr: "Porc", en: "Pork" },
  Cerdo: { fr: "Porc", en: "Pork" },
  Res: { fr: "Bœuf", en: "Beef" },
  Mixto: { fr: "Mixte", en: "Mixed" },
  Vegetariano: { fr: "Végétarien", en: "Vegetarian" },
  "Sin carne": { fr: "Sans viande", en: "No meat" },
  // Grupos de elección
  Relleno: { fr: "Garniture", en: "Filling" },
  "Elige tu carne": { fr: "Choisis ta viande", en: "Choose your meat" },
  "Elige una carne": { fr: "Choisis une viande", en: "Choose a meat" },
  Queso: { fr: "Fromage", en: "Cheese" },
  Crema: { fr: "Crème", en: "Cream" },
  Huevo: { fr: "Œuf", en: "Egg" },
  // Opciones de los grupos
  "Con queso mozzarella": {
    fr: "Avec mozzarella",
    en: "With mozzarella cheese",
  },
  "Sin queso mozzarella": { fr: "Sans mozzarella", en: "No mozzarella" },
  "Con queso": { fr: "Avec fromage", en: "With cheese" },
  "Sin queso": { fr: "Sans fromage", en: "No cheese" },
  "Con crema": { fr: "Avec crème", en: "With cream" },
  "Sin crema": { fr: "Sans crème", en: "No cream" },
  "Sin huevo extra": { fr: "Sans œuf extra", en: "No extra egg" },
  "Con huevo (+$1.99)": { fr: "Avec œuf (+1,99 $)", en: "With egg (+$1.99)" },
  // Salsas, guarniciones y extras (modificadores)
  "Verde jalapeño": { fr: "Verte jalapeño", en: "Green jalapeño" },
  "Roja extra picante": { fr: "Rouge extra piquante", en: "Extra spicy red" },
  Roja: { fr: "Rouge", en: "Red" },
  Verde: { fr: "Verte", en: "Green" },
  "Salsa macha": { fr: "Sauce macha", en: "Salsa macha" },
  "Salsa de árbol extra picante": {
    fr: "Sauce de árbol extra piquante",
    en: "Extra spicy árbol sauce",
  },
  "Salsa roja": { fr: "Sauce rouge", en: "Red sauce" },
  "Salsa verde": { fr: "Sauce verte", en: "Green sauce" },
  "Salsa roja extra": { fr: "Sauce rouge extra", en: "Extra red sauce" },
  "Salsa verde extra": { fr: "Sauce verte extra", en: "Extra green sauce" },
  Cilantro: { fr: "Coriandre", en: "Cilantro" },
  "Cilantro extra": { fr: "Coriandre extra", en: "Extra cilantro" },
  Cebolla: { fr: "Oignon", en: "Onion" },
  "Cebolla extra": { fr: "Oignon extra", en: "Extra onion" },
  Limones: { fr: "Citrons verts", en: "Limes" },
  "Limones extra": { fr: "Citrons verts extra", en: "Extra limes" },
  Lechuga: { fr: "Laitue", en: "Lettuce" },
  Tomate: { fr: "Tomate", en: "Tomato" },
  Rábanos: { fr: "Radis", en: "Radishes" },
  Tostadas: { fr: "Tostadas", en: "Tostadas" },
  "Tostadas (3 piezas)": {
    fr: "Tostadas (3 pièces)",
    en: "Tostadas (3 pieces)",
  },
  Orégano: { fr: "Origan", en: "Oregano" },
  ninguna: { fr: "aucune", en: "none" },
  // Campos de la línea del pedido (ticketLine)
  Bebida: { fr: "Boisson", en: "Drink" },
  Presentación: { fr: "Présentation", en: "Size" },
  Preparación: { fr: "Préparation", en: "Preparation" },
  Extras: { fr: "Extras", en: "Extras" },
  Salsas: { fr: "Sauces", en: "Salsas" },
  Guarniciones: { fr: "Garnitures", en: "Toppings" },
  Carne: { fr: "Viande", en: "Meat" },
  // Descripciones del catálogo (describeDish / DESCRIPTIONS)
  "Aguacate fresco preparado con tomate, cebolla, cilantro y jugo de limón. Se sirve con totopos, triángulos crujientes de tortilla de maíz.":
    {
      fr: "Avocat frais préparé avec tomate, oignon, coriandre et jus de citron vert. Servi avec des totopos, des triangles croustillants de tortilla de maïs.",
      en: "Fresh avocado prepared with tomato, onion, cilantro and lime juice. Served with totopos, crispy corn tortilla triangles.",
    },
  "Salsa fresca de tomate, cebolla, cilantro y jalapeño picados, con un toque de limón. Se acompaña con totopos de maíz.":
    {
      fr: "Sauce fraîche de tomate, oignon, coriandre et jalapeño hachés, avec une touche de citron vert. Accompagnée de totopos de maïs.",
      en: "Fresh salsa of chopped tomato, onion, cilantro and jalapeño, with a touch of lime. Served with corn totopos.",
    },
  "Papas fritas doradas y crujientes, acompañadas de nuestra salsa Fuego de la casa, de picor intenso.":
    {
      fr: "Frites dorées et croustillantes, accompagnées de notre sauce Fuego maison, bien piquante.",
      en: "Golden, crispy fries served with our house Fuego sauce, intensely spicy.",
    },
  "Cinco tortillas de maíz doradas a la plancha, rellenas de carne de cocción lenta y, si lo prefieres, queso fundido. Se sirven con consomé para mojar cada bocado y una bebida a elegir.":
    {
      fr: "Cinq tortillas de maïs dorées à la plancha, garnies de viande mijotée et, si tu veux, de fromage fondu. Servies avec un consommé pour tremper chaque bouchée et une boisson au choix.",
      en: "Five corn tortillas grilled golden, filled with slow-cooked meat and, if you like, melted cheese. Served with consommé for dipping every bite and a drink of your choice.",
    },
  "Base alargada de masa de maíz hecha a mano, cubierta con frijoles refritos y el relleno de tu elección. Puedes añadir mozzarella, lechuga, crema, queso y salsa al gusto.":
    {
      fr: "Base allongée de pâte de maïs faite à la main, couverte de haricots frits et de la garniture de ton choix. Tu peux ajouter mozzarella, laitue, crème, fromage et sauce au goût.",
      en: "Handmade elongated corn masa base topped with refried beans and the filling of your choice. You can add mozzarella, lettuce, cream, cheese and sauce to taste.",
    },
  "Piezas de masa de maíz hecha a mano, dobladas alrededor del relleno que elijas. Se preparan con o sin mozzarella y se sirven con las guarniciones y salsas que prefieras.":
    {
      fr: "Pièces de pâte de maïs faite à la main, pliées autour de la garniture de ton choix. Préparées avec ou sans mozzarella et servies avec les garnitures et sauces que tu préfères.",
      en: "Handmade corn masa pieces folded around the filling you choose. Made with or without mozzarella and served with the toppings and salsas you prefer.",
    },
  "Pequeñas bases redondas de masa de maíz, de borde levantado, que sostienen una capa de frijoles refritos y el relleno de tu elección. Puedes terminarlas con mozzarella, guarniciones y salsa.":
    {
      fr: "Petites bases rondes de pâte de maïs, au bord relevé, qui portent une couche de haricots frits et la garniture de ton choix. Tu peux les finir avec mozzarella, garnitures et sauce.",
      en: "Small round corn masa bases with a raised edge, holding a layer of refried beans and the filling of your choice. Finish them with mozzarella, toppings and sauce.",
    },
  "Cinco tortillas de maíz enrolladas alrededor de un relleno de pollo, puerco o res y doradas hasta quedar crujientes. Se sirven con las guarniciones y salsas que elijas, más un refresco.":
    {
      fr: "Cinq tortillas de maïs enroulées autour d'une garniture de poulet, de porc ou de bœuf et dorées jusqu'à devenir croustillantes. Servies avec les garnitures et sauces de ton choix, plus une boisson gazeuse.",
      en: "Five corn tortillas rolled around a chicken, pork or beef filling and fried until crispy. Served with the toppings and salsas you choose, plus a soda.",
    },
  "Tortillas de maíz bañadas en salsa roja, verde o ambas. Elige tu relleno y termina el plato con queso, crema, cebolla y cilantro a tu gusto.":
    {
      fr: "Tortillas de maïs nappées de sauce rouge, verte ou les deux. Choisis ta garniture et finis le plat avec fromage, crème, oignon et coriandre à ton goût.",
      en: "Corn tortillas bathed in red sauce, green sauce or both. Choose your filling and finish the dish with cheese, cream, onion and cilantro to taste.",
    },
  "Totopos de maíz bañados en salsa roja o verde, o una combinación de las dos. Acompáñalos con la carne que prefieras y elige tus guarniciones.":
    {
      fr: "Totopos de maïs nappés de sauce rouge ou verte, ou d'une combinaison des deux. Accompagne-les de la viande que tu préfères et choisis tes garnitures.",
      en: "Corn totopos bathed in red or green sauce, or a combination of both. Pair them with the meat you prefer and choose your toppings.",
    },
  "Tortillas de maíz rellenas de la carne que elijas y cubiertas con mole tradicional. Personaliza el queso, la crema, las salsas y las guarniciones.":
    {
      fr: "Tortillas de maïs garnies de la viande de ton choix et couvertes de mole traditionnel. Personnalise le fromage, la crème, les sauces et les garnitures.",
      en: "Corn tortillas filled with the meat you choose and covered with traditional mole. Customize the cheese, cream, salsas and toppings.",
    },
  "Agua fresca de arroz con leche condensada y evaporada, perfumada con canela y vainilla.":
    {
      fr: "Eau fraîche de riz au lait condensé et évaporé, parfumée à la cannelle et à la vanille.",
      en: "Rice agua fresca with condensed and evaporated milk, scented with cinnamon and vanilla.",
    },
  "Agua fresca preparada con flores de jamaica. Tiene un sabor floral y ligeramente ácido.":
    {
      fr: "Eau fraîche préparée avec des fleurs d'hibiscus. Son goût est floral et légèrement acidulé.",
      en: "Agua fresca made with hibiscus flowers. It has a floral, slightly tart flavour.",
    },
  "Agua fresca de tamarindo que combina el dulzor de la bebida con la acidez característica de la fruta.":
    {
      fr: "Eau fraîche de tamarin qui combine la douceur de la boisson avec l'acidité caractéristique du fruit.",
      en: "Tamarind agua fresca that combines the drink's sweetness with the fruit's characteristic tartness.",
    },
  "Refresco de cola clásico con gas.": {
    fr: "Boisson gazeuse au cola classique.",
    en: "Classic fizzy cola soda.",
  },
  "Refresco de cola sin azúcar, de la línea Coca-Cola Zero.": {
    fr: "Boisson gazeuse au cola sans sucre, de la gamme Coca-Cola Zero.",
    en: "Sugar-free cola soda, from the Coca-Cola Zero line.",
  },
  "Refresco de cola de la línea Diet Coke, con su característico sabor ligero.":
    {
      fr: "Boisson gazeuse au cola de la gamme Diet Coke, avec son goût léger caractéristique.",
      en: "Cola soda from the Diet Coke line, with its characteristic light taste.",
    },
  "Refresco con gas sabor fresa.": {
    fr: "Boisson gazeuse à la fraise.",
    en: "Fizzy strawberry soda.",
  },
  "Refresco con gas sabor piña.": {
    fr: "Boisson gazeuse à l'ananas.",
    en: "Fizzy pineapple soda.",
  },
  "Refresco con gas sabor naranja.": {
    fr: "Boisson gazeuse à l'orange.",
    en: "Fizzy orange soda.",
  },
  "Refresco con gas sabor lima-limón.": {
    fr: "Boisson gazeuse lime-citron.",
    en: "Fizzy lemon-lime soda.",
  },
  "Ginger ale con gas y un suave sabor a jengibre.": {
    fr: "Soda au gingembre pétillant, au goût de gingembre doux.",
    en: "Fizzy ginger ale with a mild ginger flavour.",
  },
  "Té frío de la línea Fuze Tea.": {
    fr: "Thé glacé de la gamme Fuze Tea.",
    en: "Iced tea from the Fuze Tea line.",
  },
  "Arroz cocido lentamente en leche con canela y un toque de vainilla, hasta alcanzar una textura suave y cremosa.":
    {
      fr: "Riz cuit lentement dans le lait avec cannelle et une touche de vanille, jusqu'à une texture douce et crémeuse.",
      en: "Rice slowly cooked in milk with cinnamon and a touch of vanilla, until smooth and creamy.",
    },
  "Postre frío mexicano de capas de galleta y crema de limón. La galleta se suaviza entre las capas y contrasta con la acidez del cítrico.":
    {
      fr: "Dessert froid mexicain de couches de biscuits et de crème au citron vert. Le biscuit ramollit entre les couches et contraste avec l'acidité de l'agrume.",
      en: "Cold Mexican dessert of cookie and lime cream layers. The cookie softens between the layers and contrasts with the citrus tartness.",
    },
  "Postre de vainilla de textura suave y cremosa, bañado en caramelo dorado.":
    {
      fr: "Dessert à la vanille, à la texture douce et crémeuse, nappé de caramel doré.",
      en: "Vanilla dessert with a smooth, creamy texture, bathed in golden caramel.",
    },
  "Sopa tradicional mexicana de granos de maíz pozolero en caldo de chiles rojos y especias. Elige puerco, pollo o mixto y acompáñalo con rábanos, orégano, tostadas y las demás guarniciones que prefieras.":
    {
      fr: "Soupe traditionnelle mexicaine de grains de maïs pozolero dans un bouillon de piments rouges et d'épices. Choisis porc, poulet ou mixte et accompagne-la de radis, origan, tostadas et des autres garnitures que tu préfères.",
      en: "Traditional Mexican soup of pozole corn kernels in a broth of red chiles and spices. Choose pork, chicken or mixed and pair it with radishes, oregano, tostadas and the other toppings you prefer.",
    },
  "Una tortilla servida con el relleno que elijas. Entre las opciones están el pastor, de puerco marinado con chiles y especias, y el campechano, que combina steak y chorizo.":
    {
      fr: "Une tortilla servie avec la garniture de ton choix. Parmi les options : le pastor, du porc mariné aux piments et aux épices, et le campechano, qui combine steak et chorizo.",
      en: "One tortilla served with the filling you choose. Options include pastor, pork marinated with chiles and spices, and campechano, which combines steak and chorizo.",
    },
  "Tres tacos con un refresco incluido. Puedes combinar carnes en la misma orden, desde pastor marinado hasta campechano de steak y chorizo, y elegir tus salsas y guarniciones.":
    {
      fr: "Trois tacos avec une boisson gazeuse incluse. Tu peux combiner les viandes dans la même commande, du pastor mariné au campechano de steak et chorizo, et choisir tes sauces et garnitures.",
      en: "Three tacos with a soda included. You can mix meats in the same order, from marinated pastor to steak-and-chorizo campechano, and choose your salsas and toppings.",
    },
  "Seis tacos con un refresco incluido. Puedes combinar carnes en la misma orden, desde pastor marinado hasta campechano de steak y chorizo, y elegir tus salsas y guarniciones.":
    {
      fr: "Six tacos avec une boisson gazeuse incluse. Tu peux combiner les viandes dans la même commande, du pastor mariné au campechano de steak et chorizo, et choisir tes sauces et garnitures.",
      en: "Six tacos with a soda included. You can mix meats in the same order, from marinated pastor to steak-and-chorizo campechano, and choose your salsas and toppings.",
    },
};

// ---------- Etiquetas de las líneas del pedido ----------

// Traduce una porción de tacos/antojitos («3 de Pastor») o el nombre
// compuesto de flautas/quesabirrias («5 flautas de pollo + bebida»).
function dishLabel(lang: Lang, label: string): string {
  if (lang === "es") return label;
  const exact = MENU_TEXT[label];
  if (exact) return exact[lang];
  const portion = label.match(/^(\d+) de (.+)$/);
  if (portion) {
    return lang === "fr"
      ? `${portion[1]} × ${menuText(lang, portion[2] ?? "")}`
      : `${portion[1]} × ${menuText(lang, portion[2] ?? "")}`;
  }
  const combo = label.match(/^5 (flautas|quesabirrias) de (\w+) \+ bebida$/);
  if (combo) {
    const meat = menuText(lang, combo[2] ?? "");
    return lang === "fr"
      ? `5 ${combo[1]} (${meat.toLowerCase()}) + boisson`
      : `5 ${combo[1]} (${meat.toLowerCase()}) + drink`;
  }
  return label;
}

// Traduce la etiqueta completa que guarda el servidor en la línea
// («Tacos · 3 de Pastor · Salsas: Verde jalapeño · Lata: Coca-Cola»)
// separando por « · » y traduciendo cada parte: el platillo, los
// campos («Salsas:», «Guarniciones:», «Lata:», «Extra:») y los
// valores (opciones, carnes, porciones «N de X»).
export function translateLabelText(lang: Lang, label: string): string {
  if (lang === "es") return label;
  const parts = label.split(" · ").map((part, index) => {
    if (index === 0) return dishLabel(lang, part);
    const field = part.match(/^(Salsas|Guarniciones|Lata|Extra): (.+)$/);
    if (field) {
      const fieldName =
        field[1] === "Lata"
          ? lang === "fr"
            ? "Canette"
            : "Can"
          : field[1] === "Extra"
            ? "Extra"
            : menuText(lang, field[1] ?? "");
      const value = (field[2] ?? "")
        .split(", ")
        .map((token) => {
          const portion = token.match(/^(\d+) de (.+)$/);
          if (portion) {
            return `${portion[1]} × ${menuText(lang, portion[2] ?? "")}`;
          }
          return menuText(lang, token);
        })
        .join(", ");
      return `${fieldName}: ${value}`;
    }
    return menuText(lang, part);
  });
  return parts.join(" · ");
}

// Traduce una parte ya separada de la comanda (ticketLine): el
// platillo, los nombres de campo y sus valores.
export function translateTicketPart(
  lang: Lang,
  kind: "dish" | "field" | "value",
  text: string,
): string {
  if (lang === "es") return text;
  if (kind === "dish") return dishLabel(lang, text);
  if (kind === "field") return menuText(lang, text);
  return text
    .split(", ")
    .map((token) => {
      const portion = token.match(/^(\d+) de (.+)$/);
      if (portion) return `${portion[1]} × ${menuText(lang, portion[2] ?? "")}`;
      return menuText(lang, token);
    })
    .join(", ");
}

// ---------- Días, etapas, problemas y entrega ----------

export const DAY_NAMES_I18N: Record<Lang, string[]> = {
  es: ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"],
  fr: ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

export const MONTH_NAMES_I18N: Record<Lang, string[]> = {
  es: [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
  ],
  fr: [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
  ],
  en: [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ],
};

export const WEEKDAY_NAMES_I18N: Record<Lang, string[]> = {
  es: [
    "domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado",
  ],
  fr: [
    "dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi",
  ],
  en: [
    "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  ],
};

// «martes 4 de noviembre de 2026» en el idioma elegido, a partir de
// una fecha "YYYY-MM-DD" de Montréal (para los reportes).
export function longDate(lang: Lang, dateStr: string): string {
  const parts = dateStr.split("-").map(Number);
  const year = parts[0] ?? 0;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  const weekday =
    WEEKDAY_NAMES_I18N[lang][
      new Date(Date.UTC(year, month - 1, day)).getUTCDay()
    ] ?? "";
  const monthName = MONTH_NAMES_I18N[lang][month - 1] ?? "";
  if (lang === "fr") return `${weekday} ${day} ${monthName} ${year}`;
  if (lang === "en") return `${weekday}, ${monthName} ${day}, ${year}`;
  return `${weekday} ${day} de ${monthName} de ${year}`;
}

export const TRACKING_STAGES_I18N: Record<Lang, { title: string; note: string }[]> = {
  es: [
    {
      title: "Recibido",
      note: "El restaurante recibió tu pedido y lo está revisando.",
    },
    {
      title: "En preparación",
      note: "Ya estamos preparando tu pedido en la cocina.",
    },
    { title: "Listo para recoger", note: "Tu pedido está listo. ¡Buen provecho!" },
    {
      title: "Recogido",
      note: "Ya recogiste tu pedido en el restaurante. ¡Buen provecho!",
    },
  ],
  fr: [
    {
      title: "Reçue",
      note: "Le restaurant a reçu ta commande et la vérifie.",
    },
    {
      title: "En préparation",
      note: "On prépare déjà ta commande en cuisine.",
    },
    { title: "Prête à récupérer", note: "Ta commande est prête. Bon appétit !" },
    {
      title: "Récupérée",
      note: "Tu as récupéré ta commande au restaurant. Bon appétit !",
    },
  ],
  en: [
    {
      title: "Received",
      note: "The restaurant received your order and is reviewing it.",
    },
    {
      title: "Being prepared",
      note: "We're already preparing your order in the kitchen.",
    },
    { title: "Ready for pickup", note: "Your order is ready. Enjoy!" },
    {
      title: "Picked up",
      note: "You picked up your order at the restaurant. Enjoy!",
    },
  ],
};

// Los mismos códigos de problema del catálogo (FEEDBACK_ISSUES),
// con su etiqueta en cada idioma.
export const FEEDBACK_ISSUES_I18N: Record<
  Lang,
  { code: string; label: string }[]
> = {
  es: [
    { code: "falto-articulo", label: "Faltó un artículo" },
    { code: "pedido-equivocado", label: "Llegó un pedido equivocado" },
    { code: "comida-fria", label: "La comida llegó fría" },
    { code: "llego-tarde", label: "Llegó tarde" },
    { code: "danado", label: "Llegó dañado o derramado" },
    { code: "sabor", label: "El sabor no fue el esperado" },
    { code: "repartidor", label: "Problema con el repartidor" },
    { code: "otro", label: "Otro problema" },
  ],
  fr: [
    { code: "falto-articulo", label: "Il manquait un article" },
    { code: "pedido-equivocado", label: "Mauvaise commande reçue" },
    { code: "comida-fria", label: "La nourriture est arrivée froide" },
    { code: "llego-tarde", label: "Arrivée en retard" },
    { code: "danado", label: "Arrivé endommagé ou renversé" },
    { code: "sabor", label: "Le goût n'était pas celui attendu" },
    { code: "repartidor", label: "Problème avec le livreur" },
    { code: "otro", label: "Autre problème" },
  ],
  en: [
    { code: "falto-articulo", label: "An item was missing" },
    { code: "pedido-equivocado", label: "I got the wrong order" },
    { code: "comida-fria", label: "The food arrived cold" },
    { code: "llego-tarde", label: "It arrived late" },
    { code: "danado", label: "It arrived damaged or spilled" },
    { code: "sabor", label: "The taste wasn't as expected" },
    { code: "repartidor", label: "Problem with the courier" },
    { code: "otro", label: "Another problem" },
  ],
};

export function feedbackIssueLabel(lang: Lang, code: string): string {
  return (
    FEEDBACK_ISSUES_I18N[lang].find((issue) => issue.code === code)?.label ??
    FEEDBACK_ISSUES_I18N.es.find((issue) => issue.code === code)?.label ??
    code
  );
}

export const FEEDBACK_RATING_LABELS_I18N: Record<Lang, string[]> = {
  es: ["", "Muy mal", "Mal", "Regular", "Bien", "Excelente"],
  fr: ["", "Très mauvais", "Mauvais", "Moyen", "Bien", "Excellent"],
  en: ["", "Very bad", "Bad", "Okay", "Good", "Excellent"],
};

// Las opciones de la tarjeta de ayuda «¿Problemas con tu pedido?»
// (los mismos códigos de COMPLAINT_ISSUES y COMPLAINT_WISHES del
// catálogo), con su etiqueta en cada idioma: qué pasó y qué pide el
// cliente para resolverlo.
export const COMPLAINT_ISSUES_I18N: Record<
  Lang,
  { code: string; label: string }[]
> = {
  es: [
    { code: "cocina", label: "La comida no llegó bien" },
    { code: "falto", label: "Me faltó algo del pedido" },
    { code: "repartidor", label: "El repartidor no entregó lo indicado" },
    { code: "otro", label: "Otro problema" },
  ],
  fr: [
    { code: "cocina", label: "La nourriture n'est pas bien arrivée" },
    { code: "falto", label: "Il manquait quelque chose dans ma commande" },
    {
      code: "repartidor",
      label: "Le livreur n'a pas livré ce qui était indiqué",
    },
    { code: "otro", label: "Autre problème" },
  ],
  en: [
    { code: "cocina", label: "The food didn't arrive well" },
    { code: "falto", label: "Something was missing from my order" },
    {
      code: "repartidor",
      label: "The courier didn't deliver what was indicated",
    },
    { code: "otro", label: "Another problem" },
  ],
};

export function complaintIssueLabel(lang: Lang, code: string): string {
  return (
    COMPLAINT_ISSUES_I18N[lang].find((issue) => issue.code === code)?.label ??
    COMPLAINT_ISSUES_I18N.es.find((issue) => issue.code === code)?.label ??
    code
  );
}

export const COMPLAINT_WISHES_I18N: Record<
  Lang,
  { code: string; label: string }[]
> = {
  es: [
    { code: "reembolso", label: "Un reembolso" },
    { code: "credito", label: "Un crédito para otra compra" },
    { code: "reenvio", label: "Que me envíen lo que faltó" },
  ],
  fr: [
    { code: "reembolso", label: "Un remboursement" },
    { code: "credito", label: "Un crédit pour un autre achat" },
    { code: "reenvio", label: "Qu'on m'envoie ce qui manquait" },
  ],
  en: [
    { code: "reembolso", label: "A refund" },
    { code: "credito", label: "A credit toward another purchase" },
    { code: "reenvio", label: "Send me what was missing" },
  ],
};

export function complaintWishLabel(lang: Lang, code: string): string {
  return (
    COMPLAINT_WISHES_I18N[lang].find((wish) => wish.code === code)?.label ??
    COMPLAINT_WISHES_I18N.es.find((wish) => wish.code === code)?.label ??
    code
  );
}

export const HANDOFF_LABELS_I18N: Record<Lang, Record<string, string>> = {
  es: {
    puerta: "Dejar en la puerta",
    persona: "Entregar en persona",
  },
  fr: {
    puerta: "Laisser à la porte",
    persona: "Remettre en personne",
  },
  en: {
    puerta: "Leave at the door",
    persona: "Hand it to me",
  },
};

// ---------- Promociones ----------

// Nombres de platillos entre comillas para textos cortos:
// «"Tacos"», «"Tacos" y "Flan"», «"Tacos", "Flan" y 2 platillos más»,
// con la conjunción y las comillas del idioma elegido.
export function dishNamesTextI18n(lang: Lang, names: string[]): string {
  const localized = names.map((name) => menuText(lang, name));
  const quoted = localized.map((name) =>
    lang === "en" ? `“${name}”` : `«${name}»`,
  );
  if (quoted.length === 0) return "";
  if (quoted.length === 1) return quoted[0] ?? "";
  const andWord = lang === "fr" ? " et " : lang === "en" ? " and " : " y ";
  if (quoted.length === 2) return quoted[0] + andWord + quoted[1];
  if (quoted.length === 3) {
    return quoted[0] + ", " + quoted[1] + andWord + quoted[2];
  }
  const more =
    lang === "fr"
      ? `${names.length - 2} plats de plus`
      : lang === "en"
        ? `${names.length - 2} more dishes`
        : `${names.length - 2} platillos más`;
  return (quoted[0] ?? "") + ", " + (quoted[1] ?? "") + andWord + more;
}

// La descripción de una promoción en el idioma elegido: reproduce el
// texto español histórico («25% de descuento en «"Tacos"» · en
// pedidos desde $20.00») y lo traduce para francés e inglés.
// `money` formatea centavos (lo pasa el servidor, que ya lo hace).
export function promotionDescription(
  lang: Lang,
  promo: {
    kind: string;
    percent: number;
    buyQty: number;
    getQty: number;
    minSubtotal: number;
  },
  itemName: string | null,
  scopedNames: string[],
  money: (cents: number) => string,
): string {
  let base: string;
  if (promo.kind === "percent") {
    base =
      scopedNames.length > 0
        ? translate(lang, "{percent}% de descuento en {dishes}", {
            percent: promo.percent,
            dishes: dishNamesTextI18n(lang, scopedNames),
          })
        : translate(lang, "{percent}% de descuento en todo tu pedido", {
            percent: promo.percent,
          });
  } else {
    const name = itemName
      ? menuText(lang, itemName)
      : translate(lang, "un platillo");
    const quoted = lang === "en" ? `“${name}”` : `«${name}»`;
    base = translate(
      lang,
      "Compra {buy} y llévate {get} gratis en {dish}",
      { buy: promo.buyQty, get: promo.getQty, dish: quoted },
    );
  }
  return promo.minSubtotal > 0
    ? base +
        translate(lang, " · en pedidos desde {min}", {
          min: money(promo.minSubtotal),
        })
    : base;
}

// ---------- SMS al cliente (Twilio) ----------

export type SmsEvent =
  | "recibido"
  | "preparacion"
  | "listo"
  | "en-camino"
  | "llego"
  | "entregado"
  // Anulación automática: la cocina no aceptó el pedido en 2
  // horas y el sistema lo anuló solo (el cliente no canceló).
  | "anulado";

// El texto del SMS de cada momento del pedido, en el idioma que el
// cliente eligió al pedir. En español reproduce palabra por palabra
// los mensajes que ya salían; en francés e inglés dice lo mismo.
export interface SmsBodyData {
  // Identificador del pedido que lee el cliente: su código
  // público («C9D8E») — los textos lo imprimen como «pedido
  // #C9D8E» — o el número consecutivo si el pedido aún no tiene
  // código asignado.
  id: string;
  firstName: string;
  branch: string;
  total: string;
  pickupTime: string | null;
  isDelivery: boolean;
  courierName: string | null;
  address: string | null;
  // Solo para el evento «anulado»: cómo quedó el dinero —
  // "not-charged" = nunca se cobró (pagar al recoger o pago en
  // línea sin completar, o el crédito volvió al saldo),
  // "refunded" = el cobro volvió completo a la tarjeta (también
  // en la exprés: anulada por el sistema, se devuelve completa
  // por decisión del dueño, 2026-12-07). Sin valor =
  // "not-charged".
  moneyOutcome?: "not-charged" | "refunded";
}

export function smsBodyForLang(
  lang: Lang,
  event: SmsEvent,
  data: SmsBodyData,
): string {
  const home =
    data.address ??
    (lang === "fr" ? "chez toi" : lang === "en" ? "your home" : "tu domicilio");
  switch (lang) {
    case "fr":
      switch (event) {
        case "recibido":
          return data.isDelivery
            ? `El Mariachi : Bonjour ${data.firstName}, on a reçu ta commande #${data.id} pour livraison. Total : ${data.total}.` +
                (data.pickupTime
                  ? ` Ton heure de livraison : ${data.pickupTime}.`
                  : "") +
                " On te préviendra par SMS quand elle sera en route."
            : `El Mariachi : Bonjour ${data.firstName}, on a reçu ta commande #${data.id} à ${data.branch}. Total : ${data.total}.` +
                (data.pickupTime
                  ? ` Ton heure de récupération : ${data.pickupTime}.`
                  : "") +
                " On te préviendra par SMS quand elle sera prête à récupérer.";
        case "preparacion":
          return `El Mariachi : Ta commande #${data.id} est déjà en préparation à ${data.branch}.`;
        case "listo":
          return data.isDelivery
            ? `El Mariachi : Ta commande #${data.id} est prête et attend le livreur. On te préviendra quand elle sera en route vers chez toi.`
            : `El Mariachi : Ta commande #${data.id} est prête à récupérer à ${data.branch} ! On t'attend.`;
        case "en-camino":
          return (
            `El Mariachi : Ta commande #${data.id} est en route` +
            (data.courierName ? ` avec ${data.courierName}` : "") +
            `. Direction : ${home}.`
          );
        case "llego":
          return `El Mariachi : Ton livreur est arrivé chez toi avec la commande #${data.id}. Viens la recevoir, s'il te plaît.`;
        case "entregado":
          return `El Mariachi : Ta commande #${data.id} a été livrée. Bon appétit et merci d'avoir commandé chez Pozoleria El Mariachi !`;
        case "anulado":
          return data.moneyOutcome === "refunded"
            ? `El Mariachi : Désolé ${data.firstName}, ta commande #${data.id} a été annulée parce que la cuisine n'a pas pu l'accepter à temps. On t'a remboursé le total (${data.total}) sur ta carte. Tu peux commander de nouveau quand tu veux.`
            : `El Mariachi : Désolé ${data.firstName}, ta commande #${data.id} a été annulée parce que la cuisine n'a pas pu l'accepter à temps. Aucun frais ne t'a été chargé. Tu peux commander de nouveau quand tu veux.`;
      }
      break;
    case "en":
      switch (event) {
        case "recibido":
          return data.isDelivery
            ? `El Mariachi: Hi ${data.firstName}, we received your delivery order #${data.id}. Total: ${data.total}.` +
                (data.pickupTime
                  ? ` Your delivery time: ${data.pickupTime}.`
                  : "") +
                " We'll text you when it's on its way."
            : `El Mariachi: Hi ${data.firstName}, we received your order #${data.id} at ${data.branch}. Total: ${data.total}.` +
                (data.pickupTime
                  ? ` Your pickup time: ${data.pickupTime}.`
                  : "") +
                " We'll text you when it's ready for pickup.";
        case "preparacion":
          return `El Mariachi: Your order #${data.id} is now being prepared at ${data.branch}.`;
        case "listo":
          return data.isDelivery
            ? `El Mariachi: Your order #${data.id} is ready and waiting for the courier. We'll let you know when it's on its way to your home.`
            : `El Mariachi: Your order #${data.id} is ready for pickup at ${data.branch}! See you soon.`;
        case "en-camino":
          return (
            `El Mariachi: Your order #${data.id} is on its way` +
            (data.courierName ? ` with ${data.courierName}` : "") +
            `. Heading to ${home}.`
          );
        case "llego":
          return `El Mariachi: Your courier has arrived at your home with order #${data.id}. Please come out to meet them.`;
        case "entregado":
          return `El Mariachi: Your order #${data.id} was delivered. Enjoy, and thanks for ordering from Pozoleria El Mariachi!`;
        case "anulado":
          return data.moneyOutcome === "refunded"
            ? `El Mariachi: Sorry ${data.firstName}, your order #${data.id} was cancelled because the kitchen couldn't accept it in time. We refunded the full total (${data.total}) to your card. Feel free to order again anytime.`
            : `El Mariachi: Sorry ${data.firstName}, your order #${data.id} was cancelled because the kitchen couldn't accept it in time. You were not charged. Feel free to order again anytime.`;
      }
      break;
    default:
      switch (event) {
        case "recibido":
          return data.isDelivery
            ? "El Mariachi: Hola " +
                data.firstName +
                ", recibimos tu pedido #" +
                data.id +
                " de entrega a domicilio. Total: " +
                data.total +
                "." +
                (data.pickupTime
                  ? " Tu hora de entrega: " + data.pickupTime + "."
                  : "") +
                " Te avisaremos por SMS cuando vaya en camino."
            : "El Mariachi: Hola " +
                data.firstName +
                ", recibimos tu pedido #" +
                data.id +
                " en " +
                data.branch +
                ". Total: " +
                data.total +
                "." +
                (data.pickupTime
                  ? " Tu hora de recogida: " + data.pickupTime + "."
                  : "") +
                " Te avisaremos por SMS cuando esté listo para recoger.";
        case "preparacion":
          return (
            "El Mariachi: Tu pedido #" +
            data.id +
            " ya está en preparación en " +
            data.branch +
            "."
          );
        case "listo":
          return data.isDelivery
            ? "El Mariachi: Tu pedido #" +
                data.id +
                " ya está listo y espera al repartidor. Te avisaremos cuando vaya en camino a tu domicilio."
            : "El Mariachi: ¡Tu pedido #" +
                data.id +
                " está listo para recoger en " +
                data.branch +
                "! Te esperamos.";
        case "en-camino":
          return (
            "El Mariachi: Tu pedido #" +
            data.id +
            " va en camino" +
            (data.courierName ? " con " + data.courierName : "") +
            ". Va para " +
            home +
            "."
          );
        case "llego":
          return (
            "El Mariachi: Tu repartidor ya llegó a tu domicilio con el pedido #" +
            data.id +
            ". Por favor sal a recibirlo."
          );
        case "entregado":
          return (
            "El Mariachi: Tu pedido #" +
            data.id +
            " fue entregado. ¡Buen provecho y gracias por pedir en Pozoleria El Mariachi!"
          );
        case "anulado":
          return data.moneyOutcome === "refunded"
            ? "El Mariachi: Lo sentimos " +
              data.firstName +
              ", tu pedido #" +
              data.id +
              " se anuló porque la cocina no alcanzó a aceptarlo a tiempo. Te reembolsamos el total (" +
              data.total +
              ") a tu tarjeta. Puedes pedir de nuevo cuando gustes."
            : "El Mariachi: Lo sentimos " +
              data.firstName +
              ", tu pedido #" +
              data.id +
              " se anuló porque la cocina no alcanzó a aceptarlo a tiempo. No se te hizo ningún cargo. Puedes pedir de nuevo cuando gustes.";
      }
  }
  return "";
}

export function testSmsBody(lang: Lang): string {
  return translate(
    lang,
    "El Mariachi: este es un mensaje de prueba de Pozoleria El Mariachi. Si te llegó, los avisos automáticos de pedidos por SMS ya funcionan.",
  );
}

// El SMS de entrega de una tarjeta de regalo: le llega al
// DESTINATARIO (que puede no ser cliente todavía) con quién se la
// manda, el monto, el mensaje personal si lo hay y el enlace de
// reclamo. Sale en el idioma que el comprador eligió al regalar.
// El enlace abre la app con ?regalo=<code>: el código es el acceso.
export interface GiftCardSmsData {
  buyerName: string;
  recipientName: string;
  amount: string;
  message: string | null;
  link: string;
}

export function giftCardSmsBody(lang: Lang, data: GiftCardSmsData): string {
  const firstName = data.recipientName.trim().split(/\s+/)[0] ?? "";
  const note = data.message?.trim()
    ? lang === "fr"
      ? ` Message de ${data.buyerName} : «${data.message.trim()}»`
      : lang === "en"
        ? ` Message from ${data.buyerName}: "${data.message.trim()}"`
        : ` Mensaje de ${data.buyerName}: «${data.message.trim()}»`
    : "";
  switch (lang) {
    case "fr":
      return (
        `El Mariachi : Bonjour ${firstName}, ${data.buyerName} t'offre une carte-cadeau de ${data.amount} en Crédit Mariachi !` +
        note +
        ` Échange-la ici : ${data.link} Elle n'expire jamais.`
      );
    case "en":
      return (
        `El Mariachi: Hi ${firstName}, ${data.buyerName} sent you a gift card of ${data.amount} in Mariachi Credit!` +
        note +
        ` Claim it here: ${data.link} It never expires.`
      );
    default:
      return (
        `El Mariachi: Hola ${firstName}, ${data.buyerName} te regaló una tarjeta de regalo de ${data.amount} en Crédito Mariachi.` +
        note +
        ` Canjéala aquí: ${data.link} No caduca nunca.`
      );
  }
}

// Mensajes del servidor que el cliente puede ver (errores del flujo
// de pedido): se traducen por coincidencia exacta o por patrón.
export function translateServerMessage(lang: Lang, message: string): string {
  if (lang === "es") return message;
  const cooldownMatch = message.match(
    /^Espera (\d+) segundos para pedir otro código\.$/,
  );
  if (cooldownMatch) {
    return translate(
      lang,
      "Espera {seconds} segundos para pedir otro código.",
      { seconds: cooldownMatch[1] ?? "" },
    );
  }
  const scheduledReadyMatch = message.match(
    /^Este pedido es programado: se puede marcar listo desde las (.+)\.$/,
  );
  if (scheduledReadyMatch) {
    return translate(
      lang,
      "Este pedido es programado: se puede marcar listo desde las {time}.",
      { time: scheduledReadyMatch[1] ?? "" },
    );
  }
  const optionMatch = message.match(
    /^La opción «(.+)» no está disponible en esta sucursal\. Elige otra opción\.$/,
  );
  if (optionMatch) {
    return translate(
      lang,
      "La opción «{option}» no está disponible en esta sucursal. Elige otra opción.",
      { option: menuText(lang, optionMatch[1] ?? "") },
    );
  }
  const orderLimitMatch = message.match(
    /^De «(.+)» puedes pedir hasta (\d+) por pedido\.$/,
  );
  if (orderLimitMatch) {
    return translate(
      lang,
      "De «{name}» puedes pedir hasta {limit} por pedido.",
      {
        name: menuText(lang, orderLimitMatch[1] ?? ""),
        limit: orderLimitMatch[2] ?? "",
      },
    );
  }
  const couponPatterns: [RegExp, string, string[]][] = [
    [
      /^El cupón «(.+)» no existe\. Revisa el código e inténtalo de nuevo\.$/,
      "El cupón «{code}» no existe. Revisa el código e inténtalo de nuevo.",
      ["code"],
    ],
    [
      /^El cupón «(.+)» no está activo ahora\.$/,
      "El cupón «{code}» no está activo ahora.",
      ["code"],
    ],
    [/^El cupón «(.+)» ya venció\.$/, "El cupón «{code}» ya venció.", ["code"]],
    [
      /^El cupón «(.+)» aplica en pedidos desde (.+) y tu subtotal es (.+)\.$/,
      "El cupón «{code}» aplica en pedidos desde {min} y tu subtotal es {subtotal}.",
      ["code", "min", "subtotal"],
    ],
    [
      /^El cupón «(.+)» todavía no empieza: estará vigente desde el (.+)\.$/,
      "El cupón «{code}» todavía no empieza: estará vigente desde el {date}.",
      ["code", "date"],
    ],
    [
      /^Cupón aplicado: (.+)\.$/,
      "Cupón aplicado: {description}.",
      ["description"],
    ],
  ];
  for (const [pattern, key, names] of couponPatterns) {
    const match = message.match(pattern);
    if (match) {
      const vars: Record<string, string> = {};
      names.forEach((name, index) => {
        vars[name] = match[index + 1] ?? "";
      });
      return translate(lang, key, vars);
    }
  }
  const sectionPatterns: [RegExp, string, string[]][] = [
    [
      /^Ya hay una sección llamada «(.+)»\.$/,
      "Ya hay una sección llamada «{name}».",
      ["name"],
    ],
    [
      /^La sección «(.+)» todavía tiene (\d+) platillos: muévelos a otra sección o elimínalos antes de borrarla\.$/,
      "La sección «{name}» todavía tiene {count} platillos: muévelos a otra sección o elimínalos antes de borrarla.",
      ["name", "count"],
    ],
  ];
  for (const [pattern, key, names] of sectionPatterns) {
    const match = message.match(pattern);
    if (match) {
      const vars: Record<string, string> = {};
      names.forEach((name, index) => {
        vars[name] = match[index + 1] ?? "";
      });
      return translate(lang, key, vars);
    }
  }
  // Patrones de la biblioteca de grupos (Etapa 2 del administrador
  // profesional): errores armados con el nombre interno del grupo,
  // el título o los platillos afectados.
  const libraryPatterns: [RegExp, string, string[]][] = [
    [
      /^Ya hay un grupo en la biblioteca con el nombre interno «(.+)»\.$/,
      "Ya hay un grupo en la biblioteca con el nombre interno «{name}».",
      ["name"],
    ],
    [
      /^No puedes ocultar todas las opciones del grupo «(.+)» en un platillo: deja al menos una visible o desvincula el grupo\.$/,
      "No puedes ocultar todas las opciones del grupo «{group}» en un platillo: deja al menos una visible o desvincula el grupo.",
      ["group"],
    ],
    [
      /^El platillo «(.+)» ya tiene un grupo llamado «(.+)»: cambia primero el título en ese platillo o en la biblioteca\.$/,
      "El platillo «{item}» ya tiene un grupo llamado «{group}»: cambia primero el título en ese platillo o en la biblioteca.",
      ["item", "group"],
    ],
    [
      /^No se puede eliminar «(.+)»: lo usa 1 platillo \((.+)\)\. Desvincúlalo primero de cada platillo\.$/,
      "No se puede eliminar «{name}»: lo usa 1 platillo ({items}). Desvincúlalo primero de cada platillo.",
      ["name", "items"],
    ],
    [
      /^No se puede eliminar «(.+)»: lo usan (\d+) platillos \((.+)\)\. Desvincúlalo primero de cada platillo\.$/,
      "No se puede eliminar «{name}»: lo usan {count} platillos ({items}). Desvincúlalo primero de cada platillo.",
      ["name", "count", "items"],
    ],
    [
      /^El grupo «(.+)» necesita al menos una opción\.$/,
      "El grupo «{name}» necesita al menos una opción.",
      ["name"],
    ],
  ];
  for (const [pattern, key, names] of libraryPatterns) {
    const match = message.match(pattern);
    if (match) {
      const vars: Record<string, string> = {};
      names.forEach((name, index) => {
        vars[name] = match[index + 1] ?? "";
      });
      return translate(lang, key, vars);
    }
  }
  // Patrones del pulido final (2026-12-04): mensajes armados con
  // valores (sucursales, horarios, códigos, grupos, correos) que
  // antes llegaban siempre en español. El grupo de una opción se
  // traduce como texto de menú, igual que en el patrón de la
  // opción no disponible.
  const polishPatterns: [RegExp, string, string[], boolean][] = [
    [
      /^Tu cuenta de cocina es de (.+): no puedes operar en (.+)\. Pide al encargado que te cambie de sucursal si es un error\.$/,
      "Tu cuenta de cocina es de {mine}: no puedes operar en {other}. Pide al encargado que te cambie de sucursal si es un error.",
      ["mine", "other"],
      false,
    ],
    [
      /^Esta sucursal está fuera de su horario ahora \(hoy abre (.+)–(.+)\) y no puede preparar tu entrega\. Elige otra sucursal o vuelve dentro del horario\.$/,
      "Esta sucursal está fuera de su horario ahora (hoy abre {open}–{close}) y no puede preparar tu entrega. Elige otra sucursal o vuelve dentro del horario.",
      ["open", "close"],
      false,
    ],
    [
      /^Esta sucursal está fuera de su horario ahora \(hoy abre (.+)–(.+)\)\. Elige una hora de recogida dentro del horario\.$/,
      "Esta sucursal está fuera de su horario ahora (hoy abre {open}–{close}). Elige una hora de recogida dentro del horario.",
      ["open", "close"],
      false,
    ],
    [
      /^Ya existe un cupón con el código «(.+)»\. Edítalo o usa otro código\.$/,
      "Ya existe un cupón con el código «{code}». Edítalo o usa otro código.",
      ["code"],
      false,
    ],
    [
      /^Ya existe otro cupón con el código «(.+)»\.$/,
      "Ya existe otro cupón con el código «{code}».",
      ["code"],
      false,
    ],
    [
      /^No puedes apagar la última opción de «(.+)» en esta sucursal: apaga el platillo completo en esta sucursal si ya no se vende ahí\.$/,
      "No puedes apagar la última opción de «{group}» en esta sucursal: apaga el platillo completo en esta sucursal si ya no se vende ahí.",
      ["group"],
      true,
    ],
    [
      /^No puedes apagar la última opción de «(.+)» en esta sucursal: apaga el platillo completo si ya no se vende ahí\.$/,
      "No puedes apagar la última opción de «{group}» en esta sucursal: apaga el platillo completo si ya no se vende ahí.",
      ["group"],
      true,
    ],
    [
      /^Hay un correo que no se ve válido: (.+)$/,
      "Hay un correo que no se ve válido: {email}",
      ["email"],
      false,
    ],
    [
      /^Operación de Stripe no soportada: (.+)$/,
      "Operación de Stripe no soportada: {op}",
      ["op"],
      false,
    ],
    [
      /^Crédito por invitar a (.+)$/,
      "Crédito por invitar a {name}",
      ["name"],
      false,
    ],
    [
      /^Tarjeta de regalo de (.+)$/,
      "Tarjeta de regalo de {buyer}",
      ["buyer"],
      false,
    ],
    [
      /^El grupo «(.+)» trae una opción repetida: cada opción va una sola vez\.$/,
      "El grupo «{group}» trae una opción repetida: cada opción va una sola vez.",
      ["group"],
      true,
    ],
    [
      /^Revisa las fechas especiales: «(.+)» no es una fecha real\.$/,
      "Revisa las fechas especiales: «{date}» no es una fecha real.",
      ["date"],
      false,
    ],
    [
      /^Revisa las fechas especiales: la fecha (.+) está repetida, deja una sola\.$/,
      "Revisa las fechas especiales: la fecha {date} está repetida, deja una sola.",
      ["date"],
      false,
    ],
    [
      /^Revisa las fechas especiales: la fecha (.+) trae una hora que no es real\.$/,
      "Revisa las fechas especiales: la fecha {date} trae una hora que no es real.",
      ["date"],
      false,
    ],
    [
      /^Revisa las fechas especiales: el (.+) el cierre debe ser después de la apertura, o marca el día cerrado\.$/,
      "Revisa las fechas especiales: el {date} el cierre debe ser después de la apertura, o marca el día cerrado.",
      ["date"],
      false,
    ],
  ];
  for (const [pattern, key, names, groupIsMenu] of polishPatterns) {
    const match = message.match(pattern);
    if (match) {
      const vars: Record<string, string> = {};
      names.forEach((name, index) => {
        const raw = match[index + 1] ?? "";
        vars[name] = groupIsMenu && name === "group" ? menuText(lang, raw) : raw;
      });
      return translate(lang, key, vars);
    }
  }
  return translate(lang, message);
}

// ---------- Textos de interfaz ----------
// Clave = texto en español tal como aparece en el código (con
// marcadores {nombre} donde el texto lleva valores). En español se
// devuelve la clave misma; por eso no hace falta columna "es".

export const STRINGS: Record<string, Pair> = {
  // Generales / encabezado / navegación
  "Idioma": { fr: "Langue", en: "Language" },
  "Elige tu sucursal": { fr: "Choisis ta succursale", en: "Choose your branch" },
  "Abierta": { fr: "Ouverte", en: "Open" },
  "Cerrada": { fr: "Fermée", en: "Closed" },
  "Abierta 24 horas": { fr: "Ouverte 24 heures", en: "Open 24 hours" },
  "Cerrada por el momento": {
    fr: "Fermée pour le moment",
    en: "Closed for now",
  },
  "Abre a las {time}": { fr: "Ouvre à {time}", en: "Opens at {time}" },
  "Cerró a las {time}": { fr: "A fermé à {time}", en: "Closed at {time}" },
  "Inicio": { fr: "Accueil", en: "Home" },
  "Pedidos": { fr: "Commandes", en: "Orders" },
  "Cocina": { fr: "Cuisine", en: "Kitchen" },
  "Portal": { fr: "Portail", en: "Portal" },
  "Repartidor": { fr: "Livreur", en: "Courier" },
  "Perfil": { fr: "Profil", en: "Profile" },
  "Ir a tu perfil": { fr: "Aller à ton profil", en: "Go to your profile" },
  // Perfil del cliente y su billetera
  "Mi cuenta": { fr: "Mon compte", en: "My account" },
  "Correo": { fr: "Courriel", en: "Email" },
  "Acepto los": { fr: "J'accepte les", en: "I accept the" },
  "Términos y la Política de privacidad": {
    fr: "Conditions et la Politique de confidentialité",
    en: "Terms and the Privacy Policy",
  },
  "Quiero recibir promociones por mensaje de texto (opcional).": {
    fr: "Je veux recevoir des promotions par texto (optionnel).",
    en: "I want to receive promotions by text message (optional).",
  },
  "Código de 6 dígitos": { fr: "Code à 6 chiffres", en: "6-digit code" },
  "El código vence en 10 minutos.": {
    fr: "Le code expire dans 10 minutes.",
    en: "The code expires in 10 minutes.",
  },
  "Cuenta verificada con tu correo.": {
    fr: "Compte vérifié avec ton courriel.",
    en: "Account verified with your email.",
  },
  "Cuenta sin verificar.": {
    fr: "Compte non vérifié.",
    en: "Unverified account.",
  },
  "Datos guardados.": { fr: "Coordonnées enregistrées.", en: "Details saved." },
  "Guardar datos": { fr: "Enregistrer", en: "Save" },
  "Datos personales": { fr: "Informations personnelles", en: "Personal details" },
  "Mis pedidos": { fr: "Mes commandes", en: "My orders" },
  "Ayuda": { fr: "Aide", en: "Help" },
  "Ayuda con un pedido": { fr: "Aide avec une commande", en: "Help with an order" },
  "Entra a tu pedido y toca «Ayuda con este pedido»: tu queja llega directo al restaurante.": {
    fr: "Ouvre ta commande et touche « Aide avec cette commande » : ta plainte arrive directement au restaurant.",
    en: "Open your order and tap “Help with this order”: your complaint goes straight to the restaurant.",
  },
  "Contacto": { fr: "Contact", en: "Contact" },
  "Términos": { fr: "Conditions", en: "Terms" },
  "Privacidad": { fr: "Confidentialité", en: "Privacy" },
  "Legal": { fr: "Légal", en: "Legal" },
  "Casa": { fr: "Maison", en: "Home" },
  "Trabajo": { fr: "Travail", en: "Work" },
  "Otra": { fr: "Autre", en: "Other" },
  "Etiqueta": { fr: "Étiquette", en: "Label" },
  "Usar como predeterminada": {
    fr: "Utiliser par défaut",
    en: "Use as default",
  },
  "Ponle nombre a cada dirección y elige la predeterminada: esa es la que tu pedido llena sola.": {
    fr: "Donne un nom à chaque adresse et choisis celle par défaut : c'est elle que ta commande remplit toute seule.",
    en: "Name each address and pick the default one: that is the one your order fills in by itself.",
  },
  "Avisos": { fr: "Notifications", en: "Notifications" },
  "SMS de mis pedidos": { fr: "Textos de mes commandes", en: "My order texts" },
  "Te avisamos por mensaje de texto cuando tu pedido se recibe, se prepara y está listo.": {
    fr: "On te texte quand ta commande est reçue, en préparation et prête.",
    en: "We text you when your order is received, being prepared and ready.",
  },
  "Promociones por SMS": { fr: "Promotions par texto", en: "Promotions by text" },
  "Ofertas y novedades del restaurante por mensaje de texto.": {
    fr: "Offres et nouveautés du restaurant par texto.",
    en: "Restaurant offers and news by text message.",
  },
  "Preferencias de pedido": {
    fr: "Préférences de commande",
    en: "Ordering preferences",
  },
  "Así abre un pedido nuevo para ti. Lo que cambies al pedir manda siempre sobre esto.": {
    fr: "C'est comme ça qu'une nouvelle commande s'ouvre pour toi. Ce que tu changes en commandant passe toujours avant.",
    en: "This is how a new order opens for you. Anything you change while ordering always wins over this.",
  },
  "Sucursal favorita": { fr: "Succursale préférée", en: "Favorite branch" },
  "Modo predeterminado": { fr: "Mode par défaut", en: "Default mode" },
  "Sin preferencia": { fr: "Aucune préférence", en: "No preference" },
  "Propina por defecto": { fr: "Pourboire par défaut", en: "Default tip" },
  "Ganas 3% en cada pedido completado": {
    fr: "Tu gagnes 3 % sur chaque commande terminée",
    en: "You earn 3% on every completed order",
  },
  "Eliminar mi cuenta": { fr: "Supprimer mon compte", en: "Delete my account" },
  "Se borran tu nombre, tu teléfono, tu correo, tu foto y tus tarjetas guardadas, y pierdes el Crédito Mariachi que tengas. Tus pedidos se quedan en los registros del restaurante, ya sin tu cuenta. Esto no se puede deshacer.": {
    fr: "Ton nom, ton téléphone, ton courriel, ta photo et tes cartes enregistrées sont effacés, et tu perds le Crédit Mariachi qu'il te reste. Tes commandes restent dans les registres du restaurant, sans ton compte. C'est irréversible.",
    en: "Your name, phone, email, photo and saved cards are erased, and you lose any Mariachi Credit you have. Your orders stay in the restaurant's records, without your account. This cannot be undone.",
  },
  "¿Seguro? Tu cuenta y tu Crédito Mariachi se pierden para siempre.": {
    fr: "Tu es sûr ? Ton compte et ton Crédit Mariachi seront perdus pour toujours.",
    en: "Are you sure? Your account and your Mariachi Credit will be lost forever.",
  },
  "Sí, eliminar mi cuenta": {
    fr: "Oui, supprimer mon compte",
    en: "Yes, delete my account",
  },
  "No se pudo eliminar tu cuenta. Inténtalo de nuevo.": {
    fr: "Impossible de supprimer ton compte. Réessaie.",
    en: "Your account could not be deleted. Try again.",
  },
  "Tu perfil": { fr: "Ton profil", en: "Your profile" },
  "Favoritos": { fr: "Favoris", en: "Favorites" },
  "Billetera": { fr: "Portefeuille", en: "Wallet" },
  "Tus datos": { fr: "Tes coordonnées", en: "Your details" },
  "Así te llenamos tus pedidos solos: ya no escribes tu nombre y tu teléfono en cada compra.": {
    fr: "Comme ça, tes commandes se remplissent toutes seules : tu n'as plus à écrire ton nom et ton téléphone à chaque achat.",
    en: "This is how we fill in your orders for you: you no longer type your name and phone on every purchase.",
  },
  "Nombre": { fr: "Nom", en: "Name" },
  "Teléfono": { fr: "Téléphone", en: "Phone" },
  "Correo electrónico (opcional)": {
    fr: "Courriel (optionnel)",
    en: "Email (optional)",
  },
  "Guardar mis datos": {
    fr: "Enregistrer mes coordonnées",
    en: "Save my details",
  },
  "Datos guardados. Tus próximos pedidos se llenan solos.": {
    fr: "Coordonnées enregistrées. Tes prochaines commandes se rempliront toutes seules.",
    en: "Details saved. Your next orders will be filled in for you.",
  },
  "No se pudieron guardar tus datos. Inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer tes coordonnées. Réessaie.",
    en: "Couldn't save your details. Try again.",
  },
  "Tarjetas guardadas": {
    fr: "Cartes enregistrées",
    en: "Saved cards",
  },
  "Paga sin volver a escribir tu tarjeta: eliges tu tarjeta guardada al pagar y tu pedido entra pagado, sin salir de la app.": {
    fr: "Paie sans réécrire ta carte : tu choisis ta carte enregistrée au paiement et ta commande entre déjà payée, sans quitter l'app.",
    en: "Pay without re-typing your card: pick your saved card at checkout and your order goes in already paid, without leaving the app.",
  },
  "Agregar tarjeta": { fr: "Ajouter une carte", en: "Add a card" },
  "Ir a guardar mi tarjeta en Stripe": {
    fr: "Aller enregistrer ma carte sur Stripe",
    en: "Go save my card on Stripe",
  },
  "Escribes tu tarjeta en la página segura de Stripe; al terminar, vuelve aquí y tu tarjeta aparece en tu billetera. La app nunca ve ni guarda el número completo.": {
    fr: "Tu écris ta carte sur la page sécurisée de Stripe; quand tu as fini, reviens ici et ta carte apparaîtra dans ton portefeuille. L'app ne voit ni ne garde jamais le numéro complet.",
    en: "You enter your card on Stripe's secure page; when you're done, come back here and your card will show in your wallet. The app never sees or stores the full number.",
  },
  "Modo de prueba: usa la tarjeta 4242 4242 4242 4242, cualquier fecha futura y cualquier CVC; ningún cargo es real.": {
    fr: "Mode test : utilise la carte 4242 4242 4242 4242, n'importe quelle date future et n'importe quel CVC; aucun frais n'est réel.",
    en: "Test mode: use card 4242 4242 4242 4242, any future date and any CVC; no charge is real.",
  },
  "Todavía no tienes tarjetas guardadas. Agrega una y paga tus próximos pedidos sin escribirla cada vez.": {
    fr: "Tu n'as pas encore de carte enregistrée. Ajoutes-en une et paie tes prochaines commandes sans la réécrire chaque fois.",
    en: "You don't have any saved cards yet. Add one and pay for your next orders without typing it every time.",
  },
  "Predeterminada": { fr: "Par défaut", en: "Default" },
  "Hacer predeterminada": {
    fr: "Définir par défaut",
    en: "Set as default",
  },
  "Quitar tarjeta": { fr: "Retirer la carte", en: "Remove card" },
  "¿Quitar tu tarjeta {brand} •••• {last4}? Ya no podrás pagar con ella.": {
    fr: "Retirer ta carte {brand} •••• {last4}? Tu ne pourras plus payer avec.",
    en: "Remove your {brand} •••• {last4} card? You won't be able to pay with it anymore.",
  },
  "Vence {month}/{year}": {
    fr: "Expire {month}/{year}",
    en: "Expires {month}/{year}",
  },
  "Tarjeta": { fr: "Carte", en: "Card" },
  "La billetera se activa cuando el restaurante conecte su cuenta de Stripe.": {
    fr: "Le portefeuille s'active quand le restaurant connectera son compte Stripe.",
    en: "The wallet turns on when the restaurant connects its Stripe account.",
  },
  "Otros modos de pago": {
    fr: "Autres moyens de paiement",
    en: "Other payment methods",
  },
  "En la página de pago de Stripe también puedes pagar con Apple Pay o Google Pay si tu teléfono los tiene. Al recoger, también puedes pagar en caja con efectivo o tarjeta.": {
    fr: "Sur la page de paiement de Stripe, tu peux aussi payer avec Apple Pay ou Google Pay si ton téléphone les a. À la cueillette, tu peux aussi payer à la caisse en espèces ou par carte.",
    en: "On Stripe's payment page you can also pay with Apple Pay or Google Pay if your phone has them. At pickup, you can also pay at the counter with cash or card.",
  },
  "Todavía no guardas ningún platillo. Toca el corazón de un platillo que te encante y queda guardado aquí.": {
    fr: "Tu n'as encore enregistré aucun plat. Touche le cœur d'un plat que tu adores et il restera ici.",
    en: "You haven't saved any dishes yet. Tap the heart on a dish you love and it will be saved here.",
  },
  "Historial de pedidos": {
    fr: "Historique des commandes",
    en: "Order history",
  },
  "Todavía no tienes pedidos en este dispositivo.": {
    fr: "Tu n'as pas encore de commandes sur cet appareil.",
    en: "You don't have any orders on this device yet.",
  },
  "Ver todos mis pedidos": {
    fr: "Voir toutes mes commandes",
    en: "See all my orders",
  },
  "Administrar direcciones": {
    fr: "Gérer les adresses",
    en: "Manage addresses",
  },
  "Sin direcciones guardadas todavía. Fija tu ubicación desde Inicio y queda guardada aquí.": {
    fr: "Aucune adresse enregistrée pour l'instant. Définis ton emplacement depuis l'accueil et il restera ici.",
    en: "No saved addresses yet. Set your location from Home and it will be saved here.",
  },
  "Configuración": { fr: "Réglages", en: "Settings" },
  "Tu perfil, tus favoritos y tu historial viven en este dispositivo; tus tarjetas las guarda Stripe de forma segura.": {
    fr: "Ton profil, tes favoris et ton historique vivent sur cet appareil; tes cartes sont gardées par Stripe en toute sécurité.",
    en: "Your profile, favorites and history live on this device; your cards are stored securely by Stripe.",
  },
  "Tarjeta guardada": { fr: "Carte enregistrée", en: "Saved card" },
  "Otra tarjeta": { fr: "Autre carte", en: "Another card" },
  "Pagar con {brand} •••• {last4}": {
    fr: "Payer avec {brand} •••• {last4}",
    en: "Pay with {brand} •••• {last4}",
  },
  "Cobrando tu tarjeta…": {
    fr: "Paiement de ta carte…",
    en: "Charging your card…",
  },
  "Al enviar, cobramos tu tarjeta guardada y tu pedido entra pagado, sin salir de la app. Si tu banco pide confirmación, te mostramos su enlace.": {
    fr: "En envoyant, on débite ta carte enregistrée et ta commande entre déjà payée, sans quitter l'app. Si ta banque demande une confirmation, on te montre son lien.",
    en: "When you send, we charge your saved card and your order goes in already paid, without leaving the app. If your bank asks for confirmation, we'll show you its link.",
  },
  "Tu tarjeta queda guardada en tu billetera para pagar más rápido la próxima vez.": {
    fr: "Ta carte reste dans ton portefeuille pour payer plus vite la prochaine fois.",
    en: "Your card is saved in your wallet so you can pay faster next time.",
  },
  "Tu banco pide confirmar el pago": {
    fr: "Ta banque demande de confirmer le paiement",
    en: "Your bank asks to confirm the payment",
  },
  "Tu pedido ya entró. Tu banco quiere confirmar que eres tú: toca el botón para ir a su página segura y confirmar; al terminar, vuelve aquí y tu pedido se marca como pagado solo.": {
    fr: "Ta commande est entrée. Ta banque veut confirmer que c'est bien toi : touche le bouton pour aller sur sa page sécurisée et confirmer; quand tu as fini, reviens ici et ta commande sera marquée payée toute seule.",
    en: "Your order is in. Your bank wants to confirm it's you: tap the button to go to its secure page and confirm; when you're done, come back here and your order will be marked as paid on its own.",
  },
  "Ir a confirmar con mi banco": {
    fr: "Aller confirmer avec ma banque",
    en: "Go confirm with my bank",
  },
  "Confirmar después · Ver mi pedido": {
    fr: "Confirmer plus tard · Voir ma commande",
    en: "Confirm later · See my order",
  },
  "Si no completas la confirmación, tu pedido no queda pagado: en recogida puedes pagar al recoger, y en entrega tendrás que pedir de nuevo con otra forma de pago.": {
    fr: "Si tu ne termines pas la confirmation, ta commande n'est pas payée : à la cueillette, tu peux payer en la ramassant, et en livraison il faudra recommander avec un autre moyen de paiement.",
    en: "If you don't finish the confirmation, your order isn't paid: at pickup you can pay when you pick it up, and for delivery you'll need to order again with another payment method.",
  },
  // Errores del servidor de la billetera (translateServerMessage)
  "El pago en línea todavía no está activo en el restaurante.": {
    fr: "Le paiement en ligne n'est pas encore actif au restaurant.",
    en: "Online payment isn't active at the restaurant yet.",
  },
  "No se pudo crear tu perfil.": {
    fr: "Impossible de créer ton profil.",
    en: "Couldn't create your profile.",
  },
  "Escribe un correo válido.": {
    fr: "Écris un courriel valide.",
    en: "Enter a valid email.",
  },
  "Este dispositivo todavía no tiene billetera.": {
    fr: "Cet appareil n'a pas encore de portefeuille.",
    en: "This device doesn't have a wallet yet.",
  },
  "Esa tarjeta no está en tu billetera.": {
    fr: "Cette carte n'est pas dans ton portefeuille.",
    en: "That card isn't in your wallet.",
  },
  "No encontramos tu billetera en este dispositivo. Revisa tus tarjetas en tu perfil.": {
    fr: "On n'a pas trouvé ton portefeuille sur cet appareil. Vérifie tes cartes dans ton profil.",
    en: "We couldn't find your wallet on this device. Check your cards in your profile.",
  },
  "Esa tarjeta ya no está en tu billetera. Elige otra forma de pago.": {
    fr: "Cette carte n'est plus dans ton portefeuille. Choisis un autre moyen de paiement.",
    en: "That card is no longer in your wallet. Choose another payment method.",
  },
  "No se pudo preparar tu billetera en Stripe.": {
    fr: "Impossible de préparer ton portefeuille sur Stripe.",
    en: "Couldn't get your wallet ready on Stripe.",
  },
  "Tu tarjeta fue rechazada o el banco no aceptó el cobro. No se hizo ningún cargo: elige otra tarjeta o paga con una tarjeta nueva.": {
    fr: "Ta carte a été refusée ou la banque n'a pas accepté le paiement. Aucuns frais n'ont été prélevés : choisis une autre carte ou paie avec une nouvelle carte.",
    en: "Your card was declined or the bank didn't accept the charge. Nothing was charged: pick another card or pay with a new card.",
  },
  "Pedido El Mariachi #{key}": {
    fr: "Commande El Mariachi #{key}",
    en: "El Mariachi order #{key}",
  },
  "Carrito": { fr: "Panier", en: "Cart" },
  "Completa tu pedido": {
    fr: "Complétez votre commande",
    en: "Complete your order",
  },
  "Ver carrito": { fr: "Voir le panier", en: "View cart" },
  "Volver": { fr: "Retour", en: "Back" },
  "Cerrar": { fr: "Fermer", en: "Close" },
  "Guardar": { fr: "Enregistrer", en: "Save" },
  "Cancelar": { fr: "Annuler", en: "Cancel" },
  "Quitar": { fr: "Retirer", en: "Remove" },
  "Agregar": { fr: "Ajouter", en: "Add" },
  "Editar": { fr: "Modifier", en: "Edit" },
  "Buscar": { fr: "Rechercher", en: "Search" },
  "Cargando…": { fr: "Chargement…", en: "Loading…" },
  "Reintentar": { fr: "Réessayer", en: "Try again" },
  "No se pudo cargar. Revisa tu conexión e inténtalo de nuevo.": {
    fr: "Impossible de charger. Vérifie ta connexion et réessaie.",
    en: "Couldn't load. Check your connection and try again.",
  },
  "No se pudo cargar el menú. Revisa tu conexión e inténtalo de nuevo.": {
    fr: "Impossible de charger le menu. Vérifie ta connexion et réessaie.",
    en: "Couldn't load the menu. Check your connection and try again.",
  },
  "sucursal": { fr: "succursale", en: "branch" },
  // Inicio
  "Los favoritos": { fr: "Les favoris", en: "Favourites" },
  "Pedir": { fr: "Commander", en: "Order" },
  "Nuestro menú": { fr: "Notre menu", en: "Our menu" },
  "Buscar platillos": { fr: "Rechercher des plats", en: "Search dishes" },
  "Sin resultados para «{query}»": {
    fr: "Aucun résultat pour « {query} »",
    en: "No results for “{query}”",
  },
  "No hay platillos disponibles en esta sucursal por el momento.": {
    fr: "Aucun plat disponible dans cette succursale pour le moment.",
    en: "No dishes available at this branch right now.",
  },
  "Agotado hoy": { fr: "Épuisé aujourd'hui", en: "Sold out today" },
  "desde": { fr: "à partir de", en: "from" },
  "El menú puede cambiar en el restaurante.": {
    fr: "Le menu peut changer au restaurant.",
    en: "The menu may change at the restaurant.",
  },
  // Constructor del platillo
  "Elige 1": { fr: "Choisis-en 1", en: "Choose 1" },
  "Elige hasta {max}": {
    fr: "Choisis jusqu'à {max}",
    en: "Choose up to {max}",
  },
  "Elige tu bebida": { fr: "Choisis ta boisson", en: "Choose your drink" },
  "Ya elegiste el máximo.": {
    fr: "Tu as déjà choisi le maximum.",
    en: "You've already picked the maximum.",
  },
  "Primero elige: {groups}": {
    fr: "Choisis d'abord : {groups}",
    en: "First choose: {groups}",
  },
  "Elige una opción de cada grupo para continuar.": {
    fr: "Choisis une option dans chaque groupe pour continuer.",
    en: "Choose one option in each group to continue.",
  },
  "Agregar al carrito · {price}": {
    fr: "Ajouter au panier · {price}",
    en: "Add to cart · {price}",
  },
  "Cantidad": { fr: "Quantité", en: "Quantity" },
  "Quitar uno": { fr: "En retirer un", en: "Remove one" },
  "Agregar uno": { fr: "En ajouter un", en: "Add one" },
  "No disponible": { fr: "Non disponible", en: "Unavailable" },
  "No disponible en esta sucursal": {
    fr: "Non disponible dans cette succursale",
    en: "Unavailable at this branch",
  },
  "Salsas": { fr: "Sauces", en: "Salsas" },
  "Guarniciones": { fr: "Garnitures", en: "Toppings" },
  "Extras": { fr: "Extras", en: "Extras" },
  "Lata:": { fr: "Canette :", en: "Can:" },
  "Extra:": { fr: "Extra :", en: "Extra:" },
  // Carrito y pago
  "Tu carrito está vacío": { fr: "Ton panier est vide", en: "Your cart is empty" },
  "Agrega platillos del menú para empezar tu pedido.": {
    fr: "Ajoute des plats du menu pour commencer ta commande.",
    en: "Add dishes from the menu to start your order.",
  },
  "Ver el menú": { fr: "Voir le menu", en: "View the menu" },
  "Ver todo el menú": { fr: "Voir tout le menu", en: "See the full menu" },
  "Menú completo": { fr: "Menu complet", en: "Full menu" },
  "Cerrar el menú": { fr: "Fermer le menu", en: "Close the menu" },
  "Ver mi pedido": { fr: "Voir ma commande", en: "View my order" },
  "Haciendo tu pedido…": {
    fr: "Commande en cours…",
    en: "Placing your order…",
  },
  "¡Pedido confirmado!": {
    fr: "Commande confirmée !",
    en: "Order confirmed!",
  },
  "Recogida en sucursal": {
    fr: "À récupérer en succursale",
    en: "Pickup at the branch",
  },
  "Entrega a domicilio · {address}": {
    fr: "Livraison · {address}",
    en: "Delivery · {address}",
  },
  "+{n} artículo más": { fr: "+{n} article de plus", en: "+{n} more item" },
  "+{n} artículos más": {
    fr: "+{n} articles de plus",
    en: "+{n} more items",
  },
  "¿Cómo quieres tu pedido?": {
    fr: "Comment veux-tu ta commande ?",
    en: "How do you want your order?",
  },
  "Recoger en tienda": { fr: "À récupérer", en: "Pickup" },
  "Entrega a domicilio": { fr: "Livraison", en: "Delivery" },
  "Sucursal": { fr: "Succursale", en: "Branch" },
  "Tu nombre": { fr: "Ton nom", en: "Your name" },
  "Ej.: María": { fr: "Ex. : Marie", en: "E.g.: Maria" },
  "Tu teléfono": { fr: "Ton téléphone", en: "Your phone" },
  "Para avisarte cuando esté listo": {
    fr: "Pour te prévenir quand ce sera prêt",
    en: "So we can let you know when it's ready",
  },
  "¿A qué hora lo recoges?": {
    fr: "À quelle heure tu le récupères ?",
    en: "What time will you pick it up?",
  },
  "Lo antes posible": { fr: "Dès que possible", en: "As soon as possible" },
  "Programar hora": { fr: "Choisir l'heure", en: "Schedule a time" },
  "Hora de recogida": { fr: "Heure de récupération", en: "Pickup time" },
  "Hoy la cocina abre a las {time}. Elige una hora a partir de esa.": {
    fr: "Aujourd'hui la cuisine ouvre à {time}. Choisis une heure à partir de là.",
    en: "Today the kitchen opens at {time}. Pick a time from then on.",
  },
  "Hoy la cocina cierra a las {time}. Elige una hora antes de esa.": {
    fr: "Aujourd'hui la cuisine ferme à {time}. Choisis une heure avant.",
    en: "Today the kitchen closes at {time}. Pick an earlier time.",
  },
  "Elige una hora entre las {open} y las {close}.": {
    fr: "Choisis une heure entre {open} et {close}.",
    en: "Pick a time between {open} and {close}.",
  },
  "La sucursal está cerrada ahora. Puedes pedir para recoger cuando abra.": {
    fr: "La succursale est fermée en ce moment. Tu peux commander pour récupérer à l'ouverture.",
    en: "The branch is closed right now. You can order for pickup when it opens.",
  },
  "Tu dirección": { fr: "Ton adresse", en: "Your address" },
  "Empieza a escribir tu dirección…": {
    fr: "Commence à écrire ton adresse…",
    en: "Start typing your address…",
  },
  "Dirección de entrega": { fr: "Adresse de livraison", en: "Delivery address" },
  "Departamento / apartamento (opcional)": {
    fr: "Appartement (optionnel)",
    en: "Apartment / unit (optional)",
  },
  "Ej.: Apto 305": { fr: "Ex. : app. 305", en: "E.g.: Apt 305" },
  "¿Cómo te entregamos?": {
    fr: "Comment on te livre ?",
    en: "How should we hand it over?",
  },
  "Dejar en la puerta": { fr: "Laisser à la porte", en: "Leave at the door" },
  "Entregar en persona": { fr: "Remettre en personne", en: "Hand it to me" },
  "Clave de acceso del edificio (opcional)": {
    fr: "Code d'accès de l'immeuble (optionnel)",
    en: "Building access code (optional)",
  },
  "Ej.: 4521#": { fr: "Ex. : 4521#", en: "E.g.: 4521#" },
  "Notas para el repartidor (opcional)": {
    fr: "Notes pour le livreur (optionnel)",
    en: "Notes for the courier (optional)",
  },
  "Ej.: Tocar el timbre dos veces": {
    fr: "Ex. : sonner deux fois",
    en: "E.g.: Ring the bell twice",
  },
  "Calculando el envío…": {
    fr: "Calcul du frais de livraison…",
    en: "Calculating delivery…",
  },
  "Envío a {km} km: {fee}": {
    fr: "Livraison à {km} km : {fee}",
    en: "Delivery to {km} km: {fee}",
  },
  "Escribe tu dirección completa para calcular el envío.": {
    fr: "Écris ton adresse complète pour calculer la livraison.",
    en: "Enter your full address to calculate delivery.",
  },
  "Código de descuento": { fr: "Code de réduction", en: "Discount code" },
  "Ej.: BIENVENIDA": { fr: "Ex. : BIENVENUE", en: "E.g.: WELCOME" },
  "Aplicar": { fr: "Appliquer", en: "Apply" },
  "Aplicando…": { fr: "Application…", en: "Applying…" },
  "Cupón aplicado: {description}": {
    fr: "Code appliqué : {description}",
    en: "Coupon applied: {description}",
  },
  "Propina para la cocina (opcional)": {
    fr: "Pourboire pour la cuisine (optionnel)",
    en: "Tip for the kitchen (optional)",
  },
  "Sin propina": { fr: "Sans pourboire", en: "No tip" },
  "¿Cómo quieres pagar?": {
    fr: "Comment veux-tu payer ?",
    en: "How do you want to pay?",
  },
  "Pagar al recoger": { fr: "Payer à la récupération", en: "Pay at pickup" },
  "Pagas en la sucursal cuando recojas tu pedido.": {
    fr: "Tu paies à la succursale quand tu récupères ta commande.",
    en: "You pay at the branch when you pick up your order.",
  },
  "Tarjeta en línea": { fr: "Carte en ligne", en: "Card online" },
  "Pago seguro con Stripe. Te llevamos a su página y vuelves aquí.": {
    fr: "Paiement sécurisé avec Stripe. On te mène à sa page et tu reviens ici.",
    en: "Secure payment with Stripe. We'll take you to their page and back here.",
  },
  "Las entregas a domicilio se pagan con tarjeta en línea.": {
    fr: "Les livraisons se paient par carte en ligne.",
    en: "Home deliveries are paid by card online.",
  },
  "Confirmar pedido · {total}": {
    fr: "Confirmer la commande · {total}",
    en: "Place order · {total}",
  },
  "Confirmando…": { fr: "Confirmation…", en: "Placing order…" },
  "Ir a pagar · {total}": {
    fr: "Aller payer · {total}",
    en: "Go to payment · {total}",
  },
  "Abriendo el pago…": { fr: "Ouverture du paiement…", en: "Opening payment…" },
  "Escribe tu nombre para poder llamarte al entregar.": {
    fr: "Écris ton nom pour qu'on puisse t'appeler à la livraison.",
    en: "Enter your name so we can call you at handover.",
  },
  "Escribe un teléfono válido de 10 dígitos para avisarte del pedido.": {
    fr: "Écris un numéro de téléphone valide de 10 chiffres pour les avis de commande.",
    en: "Enter a valid 10-digit phone number for order updates.",
  },
  "Escribe la dirección de entrega completa, con ciudad y código postal.": {
    fr: "Écris l'adresse de livraison complète, avec la ville et le code postal.",
    en: "Enter the full delivery address, with city and postal code.",
  },
  "Espera a que se calcule el costo de envío de tu dirección.": {
    fr: "Attends que le frais de livraison de ton adresse soit calculé.",
    en: "Wait for the delivery fee for your address to be calculated.",
  },
  "Subtotal": { fr: "Sous-total", en: "Subtotal" },
  "Descuento": { fr: "Réduction", en: "Discount" },
  "Descuentos (cupones y bienvenida)": {
    fr: "Remises (coupons et bienvenue)",
    en: "Discounts (coupons and welcome)",
  },
  " · Descuento de bienvenida −{amount}": {
    fr: " · Remise de bienvenue −{amount}",
    en: " · Welcome discount −{amount}",
  },
  "Descuento de bienvenida · Primer pedido −10%": {
    fr: "Remise de bienvenue · Première commande −10%",
    en: "Welcome discount · First order −10%",
  },
  "Revisando tu sesión…": {
    fr: "Vérification de ta session…",
    en: "Checking your session…",
  },
  "No se pudo revisar tu sesión. Revisa tu conexión e inténtalo de nuevo.": {
    fr: "Impossible de vérifier ta session. Vérifie ta connexion et réessaie.",
    en: "We couldn't check your session. Check your connection and try again.",
  },
  "Tu primer pedido tiene 10% de descuento": {
    fr: "Ta première commande a 10 % de rabais",
    en: "Your first order is 10% off",
  },
  "Como acabas de registrarte, tu primer pedido lleva 10% de descuento sobre el subtotal, automático y sin código: se aplica solo cuando pides.": {
    fr: "Tu viens de t'inscrire : ta première commande a 10 % de rabais sur le sous-total, automatique et sans code — il s'applique tout seul quand tu commandes.",
    en: "You just signed up, so your first order gets 10% off the subtotal, automatically and with no code: it applies on its own when you order.",
  },
  "Tu descuento de bienvenida del 10% ya va aplicado en este primer pedido.": {
    fr: "Ton rabais de bienvenue de 10 % est déjà appliqué à cette première commande.",
    en: "Your 10% welcome discount is already applied to this first order.",
  },
  "Envío": { fr: "Livraison", en: "Delivery" },
  "Propina ({percent}%)": {
    fr: "Pourboire ({percent} %)",
    en: "Tip ({percent}%)",
  },
  "Propina": { fr: "Pourboire", en: "Tip" },
  "Total": { fr: "Total", en: "Total" },
  "TPS (5%)": { fr: "TPS (5 %)", en: "GST (5%)" },
  "TVQ (9.975%)": { fr: "TVQ (9,975 %)", en: "QST (9.975%)" },
  "Impuestos incluidos en el total. El recibo muestra el detalle de TPS y TVQ.":
    {
      fr: "Taxes incluses dans le total. Le reçu montre le détail de la TPS et de la TVQ.",
      en: "Taxes included in the total. The receipt shows the GST and QST breakdown.",
    },
};
Object.assign(STRINGS, {
  // Cocina: disponibilidad del menú y cambios de artículo
  "Agotado por hoy": { fr: "Épuisé pour aujourd'hui", en: "Sold out for today" },
  "Agotado hasta reactivarlo": {
    fr: "Épuisé jusqu'à réactivation",
    en: "Sold out until reactivated",
  },
  // Tarjetas con foto de «Disponibilidad del menú» (2026-12-07):
  // el botón grande de reactivar, la insignia de agotado y el
  // desplegable discreto de los demás modos.
  "Volver a activar": {
    fr: "Remettre en vente",
    en: "Back on sale",
  },
  "Agotado": { fr: "Épuisé", en: "Sold out" },
  "Más opciones": { fr: "Plus d'options", en: "More options" },
  // Anulación automática por no aceptación (2026-12-07): la
  // insignia en el tablero y en el detalle, y la sección propia
  // del Historial de Cocina.
  "Anulado automático": {
    fr: "Annulé automatiquement",
    en: "Auto-cancelled",
  },
  "Anulados automáticamente": {
    fr: "Annulés automatiquement",
    en: "Auto-cancelled",
  },
  "Pedidos que la cocina no aceptó en 2 horas: se anularon solos y ya no están en el tablero.": {
    fr: "Commandes que la cuisine n'a pas acceptées en 2 heures : elles ont été annulées automatiquement et ne sont plus sur le tableau.",
    en: "Orders the kitchen didn't accept within 2 hours: they were cancelled automatically and are no longer on the board.",
  },
  "{name} está disponible otra vez en esta sucursal.": {
    fr: "{name} est de nouveau disponible dans cette succursale.",
    en: "{name} is available again at this branch.",
  },
  "{name}: agotado por hoy en esta sucursal.": {
    fr: "{name} : épuisé pour aujourd'hui dans cette succursale.",
    en: "{name}: sold out for today at this branch.",
  },
  "{name}: agotado en esta sucursal hasta reactivarlo.": {
    fr: "{name} : épuisé dans cette succursale jusqu'à réactivation.",
    en: "{name}: sold out at this branch until reactivated.",
  },
  "Buscar platillo, bebida u opción…": {
    fr: "Rechercher un plat, une boisson ou une option…",
    en: "Search a dish, drink or option…",
  },
  "Buscar en el menú": { fr: "Rechercher dans le menu", en: "Search the menu" },
  "Lo que marques agotado aquí deja de venderse en ESTA sucursal al momento. «Por hoy» se reactiva solo mañana.": {
    fr: "Ce que vous marquez épuisé ici cesse de se vendre dans CETTE succursale immédiatement. « Pour aujourd'hui » se réactive tout seul demain.",
    en: "Anything you mark sold out here stops selling at THIS branch right away. “For today” reactivates on its own tomorrow.",
  },
  "Nada en el menú coincide con tu búsqueda.": {
    fr: "Rien dans le menu ne correspond à votre recherche.",
    en: "Nothing on the menu matches your search.",
  },
  "Apagado en general (Portal)": {
    fr: "Désactivé partout (Portail)",
    en: "Turned off everywhere (Portal)",
  },
  "Ocultar opciones": { fr: "Masquer les options", en: "Hide options" },
  "Opciones ({n})": { fr: "Options ({n})", en: "Options ({n})" },
  "Reactivar": { fr: "Réactiver", en: "Reactivate" },
  "Secciones de la cocina": {
    fr: "Sections de la cuisine",
    en: "Kitchen sections",
  },
  "Disponibilidad del menú": {
    fr: "Disponibilité du menu",
    en: "Menu availability",
  },
  "Historial": { fr: "Historique", en: "History" },
  "Esta semana": { fr: "Cette semaine", en: "This week" },
  "Este mes": { fr: "Ce mois-ci", en: "This month" },
  "Personalizado": { fr: "Personnalisé", en: "Custom" },
  "Periodo del historial": {
    fr: "Période de l'historique",
    en: "History period",
  },
  "Total vendido": { fr: "Total vendu", en: "Total sold" },
  "Sin pedidos en este periodo.": {
    fr: "Aucune commande dans cette période.",
    en: "No orders in this period.",
  },
  "…y {n} pedidos más en este periodo.": {
    fr: "…et {n} commandes de plus dans cette période.",
    en: "…and {n} more orders in this period.",
  },
  "Los pedidos de esta sucursal en el periodo elegido, agrupados por día. Toca un pedido para ver su detalle.": {
    fr: "Les commandes de cette succursale dans la période choisie, regroupées par jour. Touchez une commande pour voir son détail.",
    en: "This branch's orders in the chosen period, grouped by day. Tap an order to see its detail.",
  },
  "Elige fechas válidas.": {
    fr: "Choisissez des dates valides.",
    en: "Choose valid dates.",
  },
  "La fecha final no puede ser anterior a la inicial.": {
    fr: "La date de fin ne peut pas être antérieure à la date de début.",
    en: "The end date cannot be before the start date.",
  },
  "El periodo es demasiado largo: elige como máximo un año.": {
    fr: "La période est trop longue : choisissez un an au maximum.",
    en: "The period is too long: choose at most one year.",
  },
  "El cliente aceptó el cambio del pedido número {n}": {
    fr: "Le client a accepté le changement de la commande numéro {n}",
    en: "The customer accepted the swap on order number {n}",
  },
  "El cliente pidió ayuda o reembolso en el pedido número {n}": {
    fr: "Le client a demandé de l'aide ou un remboursement pour la commande numéro {n}",
    en: "The customer asked for help or a refund on order number {n}",
  },
  "Esperando respuesta del cliente": {
    fr: "En attente de la réponse du client",
    en: "Waiting for the customer's answer",
  },
  "Cambio confirmado por el cliente · {dish} con {option}": {
    fr: "Changement confirmé par le client · {dish} avec {option}",
    en: "Swap confirmed by the customer · {dish} with {option}",
  },
  "Sin respuesta: se prepara con {option} (primera alternativa ofrecida)": {
    fr: "Sans réponse : on prépare avec {option} (première alternative offerte)",
    en: "No answer: preparing with {option} (first alternative offered)",
  },
  "El cliente pidió ayuda/reembolso": {
    fr: "Le client a demandé de l'aide/un remboursement",
    en: "The customer asked for help/a refund",
  },
  "Reembolsar artículo": { fr: "Rembourser l'article", en: "Refund item" },
  "Reembolso por artículo no disponible": {
    fr: "Remboursement pour article non disponible",
    en: "Refund for unavailable item",
  },
  // Crédito Mariachi (programa de recompensas)
  "Crédito Mariachi": { fr: "Crédit Mariachi", en: "Crédito Mariachi" },
  " − crédito": { fr: " − crédit", en: " − credit" },
  "Base de impuestos (subtotal{d}{c}{e})": {
    fr: "Base d'imposition (sous-total{d}{c}{e})",
    en: "Tax base (subtotal{d}{c}{e})",
  },
  "Impuestos calculados sobre {money} (subtotal{d}{c}{e}). La propina no lleva impuestos.": {
    fr: "Taxes calculées sur {money} (sous-total{d}{c}{e}). Le pourboire n'est pas taxé.",
    en: "Taxes calculated on {money} (subtotal{d}{c}{e}). The tip is not taxed.",
  },
  "Crédito Mariachi ganado con este pedido": {
    fr: "Crédit Mariachi gagné avec cette commande",
    en: "Crédito Mariachi earned with this order",
  },
  "Tienes {amount} CAD de Crédito Mariachi disponibles": {
    fr: "Tu as {amount} CAD de Crédit Mariachi disponibles",
    en: "You have {amount} CAD of Crédito Mariachi available",
  },
  "Usar mi crédito": { fr: "Utiliser mon crédit", en: "Use my credit" },
  "No usar mi crédito": {
    fr: "Ne pas utiliser mon crédit",
    en: "Don't use my credit",
  },
  "Usar todo mi crédito disponible": {
    fr: "Utiliser tout mon crédit disponible",
    en: "Use all my available credit",
  },
  "Escribir un monto": { fr: "Écrire un montant", en: "Enter an amount" },
  "No usar": { fr: "Ne pas utiliser", en: "Don't use" },
  "Usar todo": { fr: "Tout utiliser", en: "Use all" },
  "Otro monto": { fr: "Autre montant", en: "Other amount" },
  "disponibles": { fr: "disponibles", en: "available" },
  "Úsalo como dinero en este pedido": {
    fr: "Utilise-le comme de l'argent dans cette commande",
    en: "Use it like money on this order",
  },
  "En este pedido solo se aplican {amount} de crédito.": {
    fr: "Seulement {amount} de crédit s'appliquent à cette commande.",
    en: "Only {amount} of credit applies to this order.",
  },
  "Monto de crédito a usar": {
    fr: "Montant de crédit à utiliser",
    en: "Credit amount to use",
  },
  "Se aplican {amount} de tu crédito en este pedido.": {
    fr: "{amount} de ton crédit s'appliquent à cette commande.",
    en: "{amount} of your credit applies to this order.",
  },
  "Tu crédito cubre todo el pedido: no necesitas pagar nada más.": {
    fr: "Ton crédit couvre toute la commande : tu n'as rien d'autre à payer.",
    en: "Your credit covers the whole order: there's nothing else to pay.",
  },
  "Con este pedido ganarás {amount} CAD de Crédito Mariachi": {
    fr: "Avec cette commande, tu gagneras {amount} CAD de Crédit Mariachi",
    en: "With this order you'll earn {amount} CAD of Crédito Mariachi",
  },
  "Con este pedido ganarás {amount} CAD de Crédito Mariachi — tu compra de Mariachi Market también cuenta para tu 3%": {
    fr: "Avec cette commande, tu gagneras {amount} CAD de Crédit Mariachi — tes achats Mariachi Market comptent aussi pour ton 3 %",
    en: "With this order you'll earn {amount} CAD of Crédito Mariachi — your Mariachi Market purchase counts toward your 3% too",
  },
  "Mi Crédito Mariachi": { fr: "Mon Crédit Mariachi", en: "My Crédito Mariachi" },
  "Crédito": { fr: "Crédit", en: "Credit" },
  "Gana 3% en cada pedido": {
    fr: "Gagne 3 % à chaque commande",
    en: "Earn 3% on every order",
  },
  "Gana 3%": { fr: "Gagne 3 %", en: "Earn 3%" },
  "¡Ganaste {amount} de Crédito Mariachi con este pedido!": {
    fr: "Tu as gagné {amount} de Crédit Mariachi avec cette commande !",
    en: "You earned {amount} of Crédito Mariachi with this order!",
  },
  "Tu saldo ahora es {amount}": {
    fr: "Ton solde est maintenant de {amount}",
    en: "Your balance is now {amount}",
  },
  "Ya te alcanza para: {name} ({price})": {
    fr: "Tu as déjà de quoi te payer : {name} ({price})",
    en: "You already have enough for: {name} ({price})",
  },
  "Te faltan {missing} para: {name} ({price})": {
    fr: "Il te manque {missing} pour : {name} ({price})",
    en: "You're {missing} away from: {name} ({price})",
  },
  "Crea tu cuenta": { fr: "Crée ton compte", en: "Create your account" },
  "¿Cómo funciona el 3%?": {
    fr: "Comment fonctionne le 3 % ?",
    en: "How does the 3% work?",
  },
  "Pide como siempre y completa tu pedido, al recoger o a domicilio.": {
    fr: "Commande comme d'habitude et termine ta commande, à emporter ou en livraison.",
    en: "Order as usual and complete your order, for pickup or delivery.",
  },
  "Ganas el 3% de tus productos, directo a tu saldo, automáticamente.": {
    fr: "Tu gagnes 3 % de tes produits, directement dans ton solde, automatiquement.",
    en: "You earn 3% of your products, straight into your balance, automatically.",
  },
  // Tarjetas de regalo digitales (compra, canje y Portal).
  "Regala Crédito Mariachi": {
    fr: "Offre du Crédit Mariachi",
    en: "Gift Mariachi Credit",
  },
  "Tarjeta de regalo canjeada": {
    fr: "Carte-cadeau échangée",
    en: "Gift card claimed",
  },
  "Elige el monto": { fr: "Choisis le montant", en: "Choose the amount" },
  "Monto entre $10 y $250": {
    fr: "Montant entre 10 $ et 250 $",
    en: "Amount between $10 and $250",
  },
  "¿Para quién es?": { fr: "C'est pour qui ?", en: "Who is it for?" },
  "Nombre de quien recibe": {
    fr: "Nom de la personne qui reçoit",
    en: "Recipient's name",
  },
  "Tu nombre": { fr: "Ton nom", en: "Your name" },
  "¿Cómo lo entregamos?": {
    fr: "Comment on le livre ?",
    en: "How should we deliver it?",
  },
  "SMS al destinatario": { fr: "SMS au destinataire", en: "Text it to them" },
  "Le mandamos el enlace por mensaje de texto.": {
    fr: "On lui envoie le lien par texto.",
    en: "We'll text them the claim link.",
  },
  "Lo comparto yo": { fr: "Je le partage moi-même", en: "I'll share it myself" },
  "Te damos el código y el enlace para que lo pases tú.": {
    fr: "On te donne le code et le lien à transmettre toi-même.",
    en: "We give you the code and the link to pass along yourself.",
  },
  "Teléfono de quien recibe": {
    fr: "Téléphone de la personne qui reçoit",
    en: "Recipient's phone",
  },
  "Mensaje personal (opcional)": {
    fr: "Message personnel (optionnel)",
    en: "Personal message (optional)",
  },
  "Escribe un mensaje corto…": {
    fr: "Écris un court message…",
    en: "Write a short message…",
  },
  "Pagar y regalar {amount}": {
    fr: "Payer et offrir {amount}",
    en: "Pay and gift {amount}",
  },
  "Sin caducidad": { fr: "Sans expiration", en: "Never expires" },
  "Una tarjeta de regalo es Crédito Mariachi que otra persona usa como dinero en sus pedidos. Nunca caduca.": {
    fr: "Une carte-cadeau, c'est du Crédit Mariachi qu'une autre personne utilise comme de l'argent dans ses commandes. Elle n'expire jamais.",
    en: "A gift card is Mariachi Credit someone else spends like money on their orders. It never expires.",
  },
  "Tu tarjeta de regalo está lista": {
    fr: "Ta carte-cadeau est prête",
    en: "Your gift card is ready",
  },
  "Código de la tarjeta": { fr: "Code de la carte", en: "Card code" },
  "Copiar enlace": { fr: "Copier le lien", en: "Copy link" },
  "Enlace copiado": { fr: "Lien copié", en: "Link copied" },
  "Ya le mandamos el SMS a {name} con el enlace para canjearla.": {
    fr: "On a déjà envoyé le SMS à {name} avec le lien pour l'échanger.",
    en: "We already texted {name} the link to claim it.",
  },
  "Te regalo {amount} de Crédito Mariachi en El Mariachi. Canjéalo aquí: {link}": {
    fr: "Je t'offre {amount} de Crédit Mariachi chez El Mariachi. Échange-le ici : {link}",
    en: "I'm gifting you {amount} of Mariachi Credit at El Mariachi. Claim it here: {link}",
  },
  "Pásale el código o el enlace: con eso canjea su crédito.": {
    fr: "Transmets-lui le code ou le lien : c'est avec ça qu'il échange son crédit.",
    en: "Pass them the code or the link: that's how they claim their credit.",
  },
  "Volver a mi Crédito": { fr: "Retour à mon Crédit", en: "Back to my Credit" },
  "Estamos confirmando tu pago…": {
    fr: "On confirme ton paiement…",
    en: "We're confirming your payment…",
  },
  "Revisar de nuevo": { fr: "Vérifier à nouveau", en: "Check again" },
  "Canjear tarjeta de regalo": {
    fr: "Échanger une carte-cadeau",
    en: "Claim a gift card",
  },
  "Código de tu tarjeta": { fr: "Code de ta carte", en: "Your card code" },
  "Canjear": { fr: "Échanger", en: "Claim" },
  "¡Listo! {amount} se sumaron a tu Crédito Mariachi.": {
    fr: "C'est fait ! {amount} ont été ajoutés à ton Crédit Mariachi.",
    en: "Done! {amount} were added to your Mariachi Credit.",
  },
  "Tarjetas que regalé": { fr: "Cartes que j'ai offertes", en: "Gift cards I sent" },
  "Todavía no has regalado ninguna tarjeta.": {
    fr: "Tu n'as encore offert aucune carte.",
    en: "You haven't gifted any card yet.",
  },
  "Para {name}": { fr: "Pour {name}", en: "For {name}" },
  "Reenviar SMS": { fr: "Renvoyer le SMS", en: "Resend text" },
  "SMS reenviado": { fr: "SMS renvoyé", en: "Text resent" },
  "Activa": { fr: "Active", en: "Active" },
  "Canjeada": { fr: "Échangée", en: "Claimed" },
  "Anulada": { fr: "Annulée", en: "Voided" },
  "Pendiente de pago": { fr: "Paiement en attente", en: "Payment pending" },
  "Te regalaron Crédito Mariachi": {
    fr: "On t'a offert du Crédit Mariachi",
    en: "You got Mariachi Credit as a gift",
  },
  "De parte de {name}": { fr: "De la part de {name}", en: "From {name}" },
  "Mensaje de {name}": { fr: "Message de {name}", en: "Message from {name}" },
  "Canjear en mi cuenta": { fr: "Échanger dans mon compte", en: "Claim to my account" },
  "Para canjear necesitas una cuenta: tu crédito vive en ella. Entra o crea la tuya en un minuto.": {
    fr: "Pour l'échanger, il te faut un compte : ton crédit y vit. Connecte-toi ou crée le tien en une minute.",
    en: "To claim it you need an account: your credit lives there. Sign in or create yours in a minute.",
  },
  "Esta tarjeta ya fue canjeada.": {
    fr: "Cette carte a déjà été échangée.",
    en: "This card was already claimed.",
  },
  "Esta tarjeta fue anulada.": {
    fr: "Cette carte a été annulée.",
    en: "This card was voided.",
  },
  "Esta tarjeta todavía no está activa: su pago no se ha confirmado.": {
    fr: "Cette carte n'est pas encore active : son paiement n'a pas été confirmé.",
    en: "This card isn't active yet: its payment hasn't been confirmed.",
  },
  "No encontramos ninguna tarjeta con ese código.": {
    fr: "On n'a trouvé aucune carte avec ce code.",
    en: "We couldn't find any card with that code.",
  },
  "¡Ya es tuyo!": { fr: "Il est à toi !", en: "It's yours!" },
  "{amount} quedaron en tu Crédito Mariachi, listos para tu próximo pedido.": {
    fr: "{amount} sont dans ton Crédit Mariachi, prêts pour ta prochaine commande.",
    en: "{amount} are in your Mariachi Credit, ready for your next order.",
  },
  "Ver mi Crédito Mariachi": {
    fr: "Voir mon Crédit Mariachi",
    en: "See my Mariachi Credit",
  },
  "Ir a Inicio": { fr: "Aller à l'accueil", en: "Go to Home" },
  "Elige un monto entre $10 y $250.": {
    fr: "Choisis un montant entre 10 $ et 250 $.",
    en: "Choose an amount between $10 and $250.",
  },
  "Escribe el nombre de quien recibe.": {
    fr: "Écris le nom de la personne qui reçoit.",
    en: "Enter the recipient's name.",
  },
  "Escribe el teléfono de quien recibe.": {
    fr: "Écris le téléphone de la personne qui reçoit.",
    en: "Enter the recipient's phone.",
  },
  "No se pudo completar la compra. Inténtalo de nuevo.": {
    fr: "La compra no se pudo completar. Inténtalo de nuevo.",
    en: "The purchase couldn't be completed. Please try again.",
  },
  "El monto de la tarjeta debe estar entre $10 y $250.": {
    fr: "Le montant de la carte doit être entre 10 $ et 250 $.",
    en: "The card amount must be between $10 and $250.",
  },
  "Escribe el nombre de quien recibe el regalo.": {
    fr: "Écris le nom de la personne qui reçoit le cadeau.",
    en: "Enter the name of the person receiving the gift.",
  },
  "Escribe el teléfono de quien recibe: el enlace va por SMS.": {
    fr: "Écris le téléphone de la personne qui reçoit : le lien part par SMS.",
    en: "Enter the recipient's phone: the link goes by text.",
  },
  "Esa tarjeta todavía no está activa: su pago no se ha confirmado.": {
    fr: "Cette carte n'est pas encore active : son paiement n'a pas été confirmé.",
    en: "That card isn't active yet: its payment hasn't been confirmed.",
  },
  "Esa tarjeta ya fue canjeada.": {
    fr: "Cette carte a déjà été échangée.",
    en: "That card was already claimed.",
  },
  // Programa «Invita a un amigo» (pantalla del cliente, registro,
  // carrito y Portal).
  "Invita a un amigo": {
    fr: "Invite un ami",
    en: "Invite a friend",
  },
  "Crédito por invitar a un amigo": {
    fr: "Crédit pour avoir invité un ami",
    en: "Credit for inviting a friend",
  },
  "Tu amigo recibe 10% de descuento en su primera orden y tú ganas $5.00 de crédito cuando la complete.": {
    fr: "Ton ami reçoit 10 % de rabais sur sa première commande et tu gagnes 5,00 $ de crédit quand il la complète.",
    en: "Your friend gets 10% off their first order and you earn $5.00 of credit when they complete it.",
  },
  "Invitar a mis amigos": {
    fr: "Inviter mes amis",
    en: "Invite my friends",
  },
  "Comparte tu enlace o tu código: tu amigo crea su cuenta, su primer pedido lleva 10% de descuento y, cuando lo complete con $15 o más en productos, ganas $5.00 de Crédito Mariachi.": {
    fr: "Partage ton lien ou ton code : ton ami crée son compte, sa première commande a 10 % de rabais et, quand il la complète avec 15 $ ou plus de produits, tu gagnes 5,00 $ de Crédit Mariachi.",
    en: "Share your link or your code: your friend creates their account, their first order gets 10% off and, when they complete it with $15 or more in products, you earn $5.00 of Mariachi Credit.",
  },
  "Tu código de invitación": {
    fr: "Ton code d'invitation",
    en: "Your invitation code",
  },
  "Compartir por SMS": {
    fr: "Partager par SMS",
    en: "Share by text",
  },
  "Compartir por WhatsApp": {
    fr: "Partager par WhatsApp",
    en: "Share by WhatsApp",
  },
  "¡Enlace copiado!": { fr: "Lien copié !", en: "Link copied!" },
  "Te invito a El Mariachi: crea tu cuenta con mi enlace y tu primer pedido lleva 10% de descuento.": {
    fr: "Je t'invite chez El Mariachi : crée ton compte avec mon lien et ta première commande a 10 % de rabais.",
    en: "I'm inviting you to El Mariachi: create your account with my link and your first order gets 10% off.",
  },
  "Así funciona:": { fr: "Voici comment ça marche :", en: "How it works:" },
  "Comparte tu enlace o tu código con un amigo.": {
    fr: "Partage ton lien ou ton code avec un ami.",
    en: "Share your link or your code with a friend.",
  },
  "Tu amigo crea su cuenta y su primer pedido lleva 10% de descuento.": {
    fr: "Ton ami crée son compte et sa première commande a 10 % de rabais.",
    en: "Your friend creates their account and their first order gets 10% off.",
  },
  "Cuando su primer pedido de $15 o más en productos se completa, ganas $5.00 de crédito.": {
    fr: "Quand sa première commande de 15 $ ou plus de produits est complétée, tu gagnes 5,00 $ de crédit.",
    en: "When their first order of $15 or more in products is completed, you earn $5.00 of credit.",
  },
  "Amigos registrados": {
    fr: "Amis inscrits",
    en: "Friends signed up",
  },
  "Ya pidieron": { fr: "Ont déjà commandé", en: "Already ordered" },
  "Tus invitaciones": { fr: "Tes invitations", en: "Your invitations" },
  "Todavía no invitas a nadie. Comparte tu enlace y empieza a ganar.": {
    fr: "Tu n'as encore invité personne. Partage ton lien et commence à gagner.",
    en: "You haven't invited anyone yet. Share your link and start earning.",
  },
  "Se registró": { fr: "Inscrit", en: "Signed up" },
  "Ya pidió": { fr: "A déjà commandé", en: "Already ordered" },
  "Ganaste $5": { fr: "Tu as gagné 5 $", en: "You earned $5" },
  "Fuiste invitado por {name}": {
    fr: "Tu as été invité par {name}",
    en: "You were invited by {name}",
  },
  "Fuiste invitado por {name}: tu primer pedido tiene 10% de descuento": {
    fr: "Tu as été invité par {name} : ta première commande a 10 % de rabais",
    en: "You were invited by {name}: your first order gets 10% off",
  },
  "Es el regalo de tu amigo: 10% de descuento sobre el subtotal en tu primer pedido, automático y sin código: se aplica solo cuando pides.": {
    fr: "C'est le cadeau de ton ami : 10 % de rabais sur le sous-total de ta première commande, automatique et sans code : il s'applique tout seul quand tu commandes.",
    en: "It's your friend's gift: 10% off the subtotal of your first order, automatic and with no code: it applies on its own when you order.",
  },
  "{name} te invitó: tu descuento de bienvenida del 10% ya va aplicado en este primer pedido.": {
    fr: "{name} t'a invité : ton rabais de bienvenue de 10 % est déjà appliqué à cette première commande.",
    en: "{name} invited you: your 10% welcome discount is already applied to this first order.",
  },
  "{name} te invitó a El Mariachi": {
    fr: "{name} t'invite chez El Mariachi",
    en: "{name} invited you to El Mariachi",
  },
  "Crea tu cuenta y tu primer pedido lleva 10% de descuento.": {
    fr: "Crée ton compte et ta première commande a 10 % de rabais.",
    en: "Create your account and your first order gets 10% off.",
  },
  "Crear mi cuenta": { fr: "Créer mon compte", en: "Create my account" },
  "Este enlace de invitación es para clientes nuevos: tu cuenta ya existe, así que no se aplicó ninguna invitación.": {
    fr: "Ce lien d'invitation est pour les nouveaux clients : ton compte existe déjà, alors aucune invitation n'a été appliquée.",
    en: "This invitation link is for new customers: your account already exists, so no invitation was applied.",
  },
  "¿Tienes un código de invitación?": {
    fr: "Tu as un code d'invitation ?",
    en: "Do you have an invitation code?",
  },
  "Código de invitación (opcional)": {
    fr: "Code d'invitation (optionnel)",
    en: "Invitation code (optional)",
  },
  "Te invitó {name}": {
    fr: "{name} t'a invité",
    en: "{name} invited you",
  },
  "Ese código de invitación no existe. Revísalo o sigue sin código.": {
    fr: "Ce code d'invitation n'existe pas. Vérifie-le ou continue sans code.",
    en: "That invitation code doesn't exist. Check it or continue without a code.",
  },
  "Entra a tu cuenta para invitar a tus amigos.": {
    fr: "Connecte-toi à ton compte pour inviter tes amis.",
    en: "Sign in to your account to invite your friends.",
  },
  "No se pudo generar tu código de invitación.": {
    fr: "Ton code d'invitation n'a pas pu être généré.",
    en: "Your invitation code couldn't be generated.",
  },
  "Invitaciones": { fr: "Invitations", en: "Invitations" },
  "Quién invita": { fr: "Qui invite", en: "Inviter" },
  "Amigo": { fr: "Ami", en: "Friend" },
  "Se ligó": { fr: "Lié le", en: "Linked on" },
  "Primer pedido": { fr: "Première commande", en: "First order" },
  "Recompensa": { fr: "Récompense", en: "Reward" },
  "Pagada": { fr: "Payée", en: "Paid" },
  "Sin pagar": { fr: "Non payée", en: "Unpaid" },
  "Amigos que ya pidieron": {
    fr: "Amis qui ont déjà commandé",
    en: "Friends who already ordered",
  },
  "Recompensas pagadas": {
    fr: "Récompenses payées",
    en: "Rewards paid",
  },
  "Crédito pagado": { fr: "Crédit payé", en: "Credit paid" },
  "Todavía no hay invitaciones ligadas.": {
    fr: "Il n'y a encore aucune invitation liée.",
    en: "No invitations have been linked yet.",
  },
  "El programa «Invita a un amigo»: quién invitó a quién, si el amigo ya pidió y si la recompensa de $5 ya se pagó": {
    fr: "Le programme « Invite un ami » : qui a invité qui, si l'ami a déjà commandé et si la récompense de 5 $ a déjà été payée",
    en: "The “Invite a friend” program: who invited whom, whether the friend has ordered yet and whether the $5 reward has been paid",
  },
  "Esa tarjeta fue anulada.": {
    fr: "Cette carte a été annulée.",
    en: "That card was voided.",
  },
  "Para canjear la tarjeta entra primero a tu cuenta.": {
    fr: "Pour échanger la carte, connecte-toi d'abord à ton compte.",
    en: "To claim the card, sign in to your account first.",
  },
  "Solo quien compró la tarjeta puede reenviar su SMS.": {
    fr: "Seule la personne qui a acheté la carte peut renvoyer son SMS.",
    en: "Only the person who bought the card can resend its text.",
  },
  "Esa tarjeta no se entregó por SMS.": {
    fr: "Cette carte n'a pas été livrée par SMS.",
    en: "That card wasn't delivered by text.",
  },
  "Esa tarjeta ya no está activa.": {
    fr: "Cette carte n'est plus active.",
    en: "That card is no longer active.",
  },
  "Una tarjeta canjeada ya no se puede anular.": {
    fr: "Une carte échangée ne peut plus être annulée.",
    en: "A claimed card can no longer be voided.",
  },
  "Esa tarjeta ya está anulada.": {
    fr: "Cette carte est déjà annulée.",
    en: "That card is already voided.",
  },
  "No se pudo generar un código de tarjeta único.": {
    fr: "On n'a pas pu générer un code de carte unique.",
    en: "A unique card code couldn't be generated.",
  },
  "Tarjetas de regalo": { fr: "Cartes-cadeaux", en: "Gift cards" },
  // Pantalla «Ahora sirviendo» (la TV del restaurante), la entrada
  // por QR y el modo local «Comer aquí» / «Para llevar».
  "Ahora sirviendo": { fr: "Commandes en cours", en: "Now serving" },
  "Pantalla TV": { fr: "Écran TV", en: "TV display" },
  "Preparando": { fr: "En préparation", en: "Preparing" },
  "¡Listo para recoger!": {
    fr: "Prêt à ramasser !",
    en: "Ready for pickup!",
  },
  "Para llevar": { fr: "À emporter", en: "Takeout" },
  "Aquí": { fr: "Sur place", en: "Dine-in" },
  "Elige tu sucursal": {
    fr: "Choisis ta succursale",
    en: "Choose your branch",
  },
  "Cambiar sucursal": {
    fr: "Changer de succursale",
    en: "Change branch",
  },
  "Activar sonido": { fr: "Activer le son", en: "Turn on sound" },
  "Aún no hay pedidos en preparación.": {
    fr: "Aucune commande en préparation pour le moment.",
    en: "No orders being prepared yet.",
  },
  "Cuando un pedido esté listo, su código aparece aquí.": {
    fr: "Quand une commande est prête, son code apparaît ici.",
    en: "When an order is ready, its code shows up here.",
  },
  "Estás en el restaurante": {
    fr: "Tu es au restaurant",
    en: "You're at the restaurant",
  },
  "Pide desde tu mesa: cuando tu código salga en la pantalla, pasa al mostrador.": {
    fr: "Commande depuis ta table : quand ton code s'affiche à l'écran, passe au comptoir.",
    en: "Order from your table: when your code shows on the screen, come to the counter.",
  },
  "Para llevar a casa: pasa al mostrador cuando tu código salga en la pantalla.": {
    fr: "À emporter chez toi : passe au comptoir quand ton code s'affiche à l'écran.",
    en: "Taking it home: come to the counter when your code shows on the screen.",
  },
  "Pagar en el restaurante": {
    fr: "Payer au restaurant",
    en: "Pay at the restaurant",
  },
  "Efectivo o tarjeta en caja, cuando pases al mostrador.": {
    fr: "Comptant ou carte à la caisse, quand tu passes au comptoir.",
    en: "Cash or card at the register, when you come to the counter.",
  },
  "Pagas en el restaurante, en {branch}.": {
    fr: "Tu paies au restaurant, au {branch}.",
    en: "You pay at the restaurant, at {branch}.",
  },
  "Las tarjetas que los clientes han comprado para regalar: su estado, quién las canjeó y el saldo que sigue vivo.": {
    fr: "Les cartes-cadeaux que les clients ont achetées : leur état, qui les a échangées et le solde encore vivant.",
    en: "The gift cards customers have bought: their status, who claimed them and the balance still outstanding.",
  },
  "Buscar por código": { fr: "Chercher par code", en: "Search by code" },
  "Vendidas": { fr: "Vendues", en: "Sold" },
  "Saldo pendiente por canjear": {
    fr: "Solde en attente d'échange",
    en: "Balance waiting to be claimed",
  },
  "Comprador": { fr: "Acheteur", en: "Buyer" },
  "Anular y reembolsar": { fr: "Annuler et rembourser", en: "Void and refund" },
  "¿Anular y reembolsar esta tarjeta?": {
    fr: "Annuler et rembourser cette carte ?",
    en: "Void and refund this card?",
  },
  "Se devuelve el pago completo a la tarjeta del comprador.": {
    fr: "Le paiement complet est retourné sur la carte de l'acheteur.",
    en: "The full payment goes back to the buyer's card.",
  },
  "Tarjeta anulada y pago reembolsado.": {
    fr: "Carte annulée et paiement remboursé.",
    en: "Card voided and payment refunded.",
  },
  "Todavía no se ha vendido ninguna tarjeta de regalo.": {
    fr: "Aucune carte-cadeau n'a encore été vendue.",
    en: "No gift card has been sold yet.",
  },
  "No hay tarjetas con ese código.": {
    fr: "Aucune carte avec ce code.",
    en: "No cards with that code.",
  },
  "Úsalo como dinero en tu próximo pedido, todo o una parte.": {
    fr: "Utilise-le comme de l'argent à ta prochaine commande, en tout ou en partie.",
    en: "Spend it like money on your next order, all of it or just part.",
  },
  "Un pedido de $50 te deja $1.50 de crédito. Mientras más pides, más crece.": {
    fr: "Une commande de 50 $ te donne 1,50 $ de crédit. Plus tu commandes, plus il grandit.",
    en: "A $50 order earns you $1.50 of credit. The more you order, the more it grows.",
  },
  "Disponible para usar en tu próximo pedido": {
    fr: "Disponible à utiliser à ta prochaine commande",
    en: "Available to use on your next order",
  },
  "No vence": { fr: "N'expire jamais", en: "Never expires" },
  "Tu historial": { fr: "Ton historique", en: "Your history" },
  "Ver detalle": { fr: "Voir le détail", en: "View details" },
  "Ganas 3% de crédito en cada pedido que completes y lo usas como dinero en tus próximos pedidos. No vence.": {
    fr: "Tu gagnes 3 % de crédit à chaque commande terminée et tu l'utilises comme de l'argent sur tes prochaines commandes. Il n'expire pas.",
    en: "You earn 3% credit on every order you complete and spend it like money on your next orders. It never expires.",
  },
  "Tu saldo": { fr: "Ton solde", en: "Your balance" },
  "Disponible para usar": {
    fr: "Disponible à utiliser",
    en: "Available to use",
  },
  "Tienes un ajuste pendiente: un reembolso retiró crédito que ya habías usado. Tus próximas recompensas lo cubren primero; nunca se te cobra nada.": {
    fr: "Tu as un ajustement en attente : un remboursement a retiré du crédit que tu avais déjà utilisé. Tes prochaines récompenses le couvrent d'abord ; on ne te facture jamais rien.",
    en: "You have a pending adjustment: a refund took back credit you had already spent. Your next rewards cover it first; you're never charged anything.",
  },
  "Parte de tu saldo está apartado en un pedido en curso y se libera si el pedido se cancela.": {
    fr: "Une partie de ton solde est réservée pour une commande en cours et se libère si la commande est annulée.",
    en: "Part of your balance is held for an order in progress and is released if the order is cancelled.",
  },
  "Todavía no tienes movimientos. Tu primer crédito llega cuando completes un pedido.": {
    fr: "Tu n'as pas encore de mouvements. Ton premier crédit arrive quand tu termines une commande.",
    en: "You have no movements yet. Your first credit arrives when you complete an order.",
  },
  "Crédito ganado": { fr: "Crédit gagné", en: "Credit earned" },
  "Crédito usado": { fr: "Crédit utilisé", en: "Credit used" },
  "Crédito devuelto": { fr: "Crédit retourné", en: "Credit returned" },
  "Crédito retirado por reembolso": {
    fr: "Crédit retiré pour remboursement",
    en: "Credit taken back for a refund",
  },
  "Ajuste del restaurante": {
    fr: "Ajustement du restaurant",
    en: "Restaurant adjustment",
  },
  "Ajuste manual": { fr: "Ajustement manuel", en: "Manual adjustment" },
  " · Pedido #{id}": { fr: " · Commande #{id}", en: " · Order #{id}" },
  "No se pudo cargar tu crédito. Inténtalo de nuevo.": {
    fr: "Impossible de charger ton crédit. Réessaie.",
    en: "Your credit couldn't be loaded. Try again.",
  },
  "Pagado con Crédito Mariachi": {
    fr: "Payé avec le Crédit Mariachi",
    en: "Paid with Crédito Mariachi",
  },
  " · Pagado con Crédito Mariachi {amount}": {
    fr: " · Payé avec le Crédit Mariachi {amount}",
    en: " · Paid with Crédito Mariachi {amount}",
  },
  " · Crédito ganado {amount}": {
    fr: " · Crédit gagné {amount}",
    en: " · Credit earned {amount}",
  },
  "Crédito Mariachi usado": {
    fr: "Crédit Mariachi utilisé",
    en: "Crédito Mariachi used",
  },
  "Crédito Mariachi ganado": {
    fr: "Crédit Mariachi gagné",
    en: "Crédito Mariachi earned",
  },
  "Crédito Mariachi: {amount}": {
    fr: "Crédit Mariachi : {amount}",
    en: "Crédito Mariachi: {amount}",
  },
  "(ajuste pendiente)": {
    fr: "(ajustement en attente)",
    en: "(pending adjustment)",
  },
  "Ver crédito": { fr: "Voir le crédit", en: "View credit" },
  "Cerrar crédito": { fr: "Fermer le crédit", en: "Close credit" },
  "Saldo {amount}": { fr: "Solde {amount}", en: "Balance {amount}" },
  "Disponible {amount}": {
    fr: "Disponible {amount}",
    en: "Available {amount}",
  },
  "Saldo negativo: ajuste pendiente de un reembolso; sus próximas recompensas lo cubren.": {
    fr: "Solde négatif : ajustement en attente d'un remboursement ; ses prochaines récompenses le couvrent.",
    en: "Negative balance: pending adjustment from a refund; their next rewards cover it.",
  },
  "Sin movimientos de crédito todavía.": {
    fr: "Aucun mouvement de crédit pour le moment.",
    en: "No credit movements yet.",
  },
  " · por {actor}": { fr: " · par {actor}", en: " · by {actor}" },
  "Movimiento": { fr: "Mouvement", en: "Movement" },
  "Sumar crédito": { fr: "Ajouter du crédit", en: "Add credit" },
  "Restar crédito": { fr: "Retirer du crédit", en: "Subtract credit" },
  "Monto ($)": { fr: "Montant ($)", en: "Amount ($)" },
  "Motivo (obligatorio)": {
    fr: "Motif (obligatoire)",
    en: "Reason (required)",
  },
  "Ej. Compensación por un error en su pedido": {
    fr: "Ex. Compensation pour une erreur dans sa commande",
    en: "E.g. Compensation for a mistake in their order",
  },
  "Aplicar ajuste": { fr: "Appliquer l'ajustement", en: "Apply adjustment" },
  "Aplicando…": { fr: "Application…", en: "Applying…" },
  "Ajuste de crédito aplicado.": {
    fr: "Ajustement de crédit appliqué.",
    en: "Credit adjustment applied.",
  },
  "No se pudo cargar el crédito de este cliente.": {
    fr: "Impossible de charger le crédit de ce client.",
    en: "This customer's credit couldn't be loaded.",
  },
  "No se pudo aplicar el ajuste. Inténtalo de nuevo.": {
    fr: "Impossible d'appliquer l'ajustement. Réessaie.",
    en: "The adjustment couldn't be applied. Try again.",
  },
  "El ajuste debe ser mayor o menor que cero.": {
    fr: "L'ajustement doit être différent de zéro.",
    en: "The adjustment must be more or less than zero.",
  },
  "Escribe el motivo del ajuste: es obligatorio.": {
    fr: "Écris le motif de l'ajustement : il est obligatoire.",
    en: "Write the reason for the adjustment: it's required.",
  },
  "No encontramos esa cuenta de cliente.": {
    fr: "Nous n'avons pas trouvé ce compte client.",
    en: "We couldn't find that customer account.",
  },
  "No se pudo registrar el movimiento de crédito.": {
    fr: "Impossible d'enregistrer le mouvement de crédit.",
    en: "The credit movement couldn't be recorded.",
  },
  "marcado a mano (sin pago en línea)": {
    fr: "marqué à la main (sans paiement en ligne)",
    en: "marked manually (no online payment)",
  },
  "Ese pedido ya terminó: no se puede ofrecer un cambio.": {
    fr: "Cette commande est déjà terminée : impossible d'offrir un changement.",
    en: "That order is already finished: a swap can't be offered.",
  },
  "no se cobra {amount}": {
    fr: "non facturé : {amount}",
    en: "not charged: {amount}",
  },
  "Artículo no disponible (no se cobra)": {
    fr: "Article non disponible (non facturé)",
    en: "Unavailable item (not charged)",
  },
  "Artículo no disponible: se descuentan {amount} · A cobrar: {due}": {
    fr: "Article non disponible : {amount} en moins · À percevoir : {due}",
    en: "Unavailable item: {amount} off · To collect: {due}",
  },
  "El cliente no respondió en 10 minutos. ¿Qué hacemos con este artículo?": {
    fr: "Le client n'a pas répondu depuis 10 minutes. Que fait-on avec cet article ?",
    en: "The customer hasn't answered in 10 minutes. What should we do with this item?",
  },
  "Seguir esperando": { fr: "Continuer d'attendre", en: "Keep waiting" },
  "Preparar con la primera alternativa ofrecida": {
    fr: "Préparer avec la première alternative offerte",
    en: "Prepare with the first alternative offered",
  },
  "Reembolsar el artículo y completar sin él": {
    fr: "Rembourser l'article et terminer sans lui",
    en: "Refund the item and complete without it",
  },
  "Ofrecer cambio": { fr: "Offrir un changement", en: "Offer a swap" },
  "¿Qué se acabó en este artículo?": {
    fr: "Qu'est-ce qui est épuisé dans cet article ?",
    en: "What ran out in this item?",
  },
  "Alternativas del mismo precio para ofrecer": {
    fr: "Alternatives au même prix à offrir",
    en: "Same-price alternatives to offer",
  },
  "Alternativas para ofrecer": {
    fr: "Alternatives à offrir",
    en: "Alternatives to offer",
  },
  "No hay otra opción del mismo grupo disponible en esta sucursal.": {
    fr: "Aucune autre option du même groupe n'est disponible dans cette succursale.",
    en: "No other option in the same group is available at this branch.",
  },
  "mismo precio": { fr: "même prix", en: "same price" },
  "Las alternativas deben ser del mismo grupo y estar disponibles en esta sucursal.": {
    fr: "Les alternatives doivent être du même groupe et disponibles dans cette succursale.",
    en: "The alternatives must be in the same group and available at this branch.",
  },
  "Diferencia devuelta al cliente: {amount}": {
    fr: "Différence remboursée au client : {amount}",
    en: "Difference refunded to the customer: {amount}",
  },
  "Diferencia absorbida por la casa: {amount}": {
    fr: "Différence absorbée par la maison : {amount}",
    en: "Difference absorbed by the house: {amount}",
  },
  "Se descuentan {amount} de lo por cobrar por la diferencia": {
    fr: "{amount} en moins à percevoir pour la différence",
    en: "{amount} off the amount due for the difference",
  },
  "Se te devuelven {amount}": {
    fr: "On vous rembourse {amount}",
    en: "You get {amount} back",
  },
  "Sin costo extra para ti": {
    fr: "Sans frais supplémentaires pour vous",
    en: "No extra cost for you",
  },
  "Se te devolvieron {amount}": {
    fr: "On vous a remboursé {amount}",
    en: "You were refunded {amount}",
  },
  "Pagas {amount} menos por la diferencia": {
    fr: "Vous payez {amount} de moins pour la différence",
    en: "You pay {amount} less for the difference",
  },
  "No hay otra opción del mismo grupo y precio disponible en esta sucursal.": {
    fr: "Aucune autre option du même groupe et du même prix n'est disponible dans cette succursale.",
    en: "No other option in the same group at the same price is available at this branch.",
  },
  "Marcar «{option}» como agotado": {
    fr: "Marquer « {option} » comme épuisé",
    en: "Mark “{option}” as sold out",
  },
  "Enviar oferta al cliente": {
    fr: "Envoyer l'offre au client",
    en: "Send the offer to the customer",
  },
  "Al cliente le llega un SMS con su enlace de seguimiento para responder. El resto del pedido sigue su curso.": {
    fr: "Le client reçoit un SMS avec son lien de suivi pour répondre. Le reste de la commande suit son cours.",
    en: "The customer gets an SMS with their tracking link to answer. The rest of the order carries on as usual.",
  },
  // Cliente: tarjeta de cambio y notas del recibo
  "Cambio confirmado: ahora va con {option}": {
    fr: "Changement confirmé : maintenant avec {option}",
    en: "Swap confirmed: now with {option}",
  },
  "La cocina lo prepara con {option} (la primera alternativa ofrecida)": {
    fr: "La cuisine le prépare avec {option} (la première alternative offerte)",
    en: "The kitchen is preparing it with {option} (the first alternative offered)",
  },
  "Pediste ayuda o reembolso por este artículo": {
    fr: "Vous avez demandé de l'aide ou un remboursement pour cet article",
    en: "You asked for help or a refund for this item",
  },
  "La cocina te ofreció un cambio: respóndelo en la tarjeta de arriba": {
    fr: "La cuisine vous a offert un changement : répondez dans la carte ci-dessus",
    en: "The kitchen offered you a swap: answer in the card above",
  },
  "No se pudo guardar tu respuesta. Inténtalo de nuevo.": {
    fr: "Votre réponse n'a pas pu être enregistrée. Réessayez.",
    en: "Your answer couldn't be saved. Please try again.",
  },
  "Un cambio en tu pedido": {
    fr: "Un changement dans votre commande",
    en: "A change to your order",
  },
  "Se nos acabó un ingrediente": {
    fr: "Un ingrédient est épuisé",
    en: "We ran out of an ingredient",
  },
  "Tu {dish} lleva {from}, y se nos acabó en esta sucursal. Sin costo extra, ¿con qué lo preparamos?": {
    fr: "Votre {dish} vient avec {from}, et il est épuisé dans cette succursale. Sans frais supplémentaires, avec quoi le préparons-nous ?",
    en: "Your {dish} comes with {from}, and we ran out at this branch. At no extra cost, what should we make it with?",
  },
  "Con {option}": { fr: "Avec {option}", en: "With {option}" },
  "Ver otras opciones": { fr: "Voir d'autres options", en: "See other options" },
  "Ninguna me sirve — pedir ayuda o reembolso": {
    fr: "Aucune ne me convient — demander de l'aide ou un remboursement",
    en: "None of these work — ask for help or a refund",
  },
  // Cliente: carrito, elegir otra opción antes de pagar
  "Algo de tu carrito se acaba de agotar en esta sucursal. Elige otra opción para continuar.": {
    fr: "Un article de votre panier vient de s'épuiser dans cette succursale. Choisissez une autre option pour continuer.",
    en: "Something in your cart just sold out at this branch. Choose another option to continue.",
  },
  "Algo se agotó en esta sucursal": {
    fr: "Un article est épuisé dans cette succursale",
    en: "Something sold out at this branch",
  },
  "«{dish}» se agotó en esta sucursal.": {
    fr: "« {dish} » est épuisé dans cette succursale.",
    en: "“{dish}” sold out at this branch.",
  },
  "Quitar del carrito": { fr: "Retirer du panier", en: "Remove from cart" },
  "De tu «{dish}» se acabó «{option}». Elige otra opción:": {
    fr: "Dans votre « {dish} », « {option} » est épuisé. Choisissez une autre option :",
    en: "In your “{dish}”, “{option}” sold out. Choose another option:",
  },
  "No queda otra opción para este artículo.": {
    fr: "Il ne reste aucune autre option pour cet article.",
    en: "No other option is left for this item.",
  },
  // Portal: reporte de ventas
  " · Reembolso por artículo no disponible −{amount}": {
    fr: " · Remboursement pour article non disponible −{amount}",
    en: " · Refund for unavailable item −{amount}",
  },
  " · Reembolso por diferencia de cambio −{amount}": {
    fr: " · Remboursement pour différence de changement −{amount}",
    en: " · Swap difference refund −{amount}",
  },
  " · Diferencia absorbida por la casa {amount}": {
    fr: " · Différence absorbée par la maison {amount}",
    en: " · Difference absorbed by the house {amount}",
  },
  // SMS del cambio de artículo
  "El Mariachi: nos falta un ingrediente de tu pedido {code} ({dish}). Te ofrecemos un cambio sin costo: elige tu alternativa aquí: {link}": {
    fr: "El Mariachi : il nous manque un ingrédient de votre commande {code} ({dish}). Nous vous offrons un changement sans frais : choisissez votre alternative ici : {link}",
    en: "El Mariachi: we're missing an ingredient for your order {code} ({dish}). We offer you a free swap: choose your alternative here: {link}",
  },
  "El Mariachi: seguimos esperando tu elección para el cambio de tu pedido {code}. Elige tu alternativa aquí: {link}": {
    fr: "El Mariachi : nous attendons toujours votre choix pour le changement de votre commande {code}. Choisissez votre alternative ici : {link}",
    en: "El Mariachi: we're still waiting for your choice for the swap on your order {code}. Choose your alternative here: {link}",
  },
  "Esa opción ya no está disponible. Elige otra de las ofrecidas.": {
    fr: "Cette option n'est plus disponible. Choisissez-en une autre parmi celles offertes.",
    en: "That option is no longer available. Choose another one from those offered.",
  },
});
Object.assign(STRINGS, {
  // Cuentas de clientes, base de datos y accesos del personal
  "Hola {name}, tu código de El Mariachi es {code}. Vence en 15 minutos. Si no pediste este código, ignora este mensaje.":
    {
      fr: "Bonjour {name}, ton code El Mariachi est {code}. Il expire dans 15 minutes. Si tu n'as pas demandé ce code, ignore ce message.",
      en: "Hi {name}, your El Mariachi code is {code}. It expires in 15 minutes. If you didn't request this code, ignore this message.",
    },
  "Tu cuenta": { fr: "Ton compte", en: "Your account" },
  "Con tu cuenta entras con tu correo en cualquier teléfono y tu perfil, tu billetera y tus tarjetas te siguen.":
    {
      fr: "Avec ton compte, tu te connectes avec ton courriel sur n'importe quel téléphone et ton profil, ton portefeuille et tes cartes te suivent.",
      en: "With your account you sign in with your email on any phone, and your profile, wallet and cards follow you.",
    },
  "Iniciar sesión": { fr: "Se connecter", en: "Sign in" },
  "Crear cuenta": { fr: "Créer un compte", en: "Create account" },
  "Correo electrónico": { fr: "Courriel", en: "Email" },
  "Contraseña": { fr: "Mot de passe", en: "Password" },
  "Confirmar contraseña": {
    fr: "Confirmer le mot de passe",
    en: "Confirm password",
  },
  "Nombre completo": { fr: "Nom complet", en: "Full name" },
  "Acepto los Términos y condiciones y la Política de privacidad.":
    {
      fr: "J'accepte les Conditions d'utilisation et la Politique de confidentialité.",
      en: "I accept the Terms and Conditions and the Privacy Policy.",
    },
  "Quiero recibir promociones y recordatorios por SMS y correo.":
    {
      fr: "Je veux recevoir des promotions et des rappels par texto et courriel.",
      en: "I want to receive promotions and reminders by SMS and email.",
    },
  "Ver los términos y la política de privacidad": {
    fr: "Voir les conditions et la politique de confidentialité",
    en: "View the terms and privacy policy",
  },
  "Términos y condiciones": {
    fr: "Conditions d'utilisation",
    en: "Terms and Conditions",
  },
  "Política de privacidad": {
    fr: "Politique de confidentialité",
    en: "Privacy Policy",
  },
  "Las contraseñas no coinciden.": {
    fr: "Les mots de passe ne correspondent pas.",
    en: "The passwords don't match.",
  },
  "Acepta los Términos y la Política de privacidad para crear tu cuenta.":
    {
      fr: "Accepte les Conditions et la Politique de confidentialité pour créer ton compte.",
      en: "Accept the Terms and the Privacy Policy to create your account.",
    },
  "Te mandamos un código de 6 dígitos por SMS al teléfono que termina en {hint}.":
    {
      fr: "On t'a envoyé un code à 6 chiffres par texto au téléphone qui se termine par {hint}.",
      en: "We sent you a 6-digit code by SMS to the phone ending in {hint}.",
    },
  "No pudimos mandar el SMS con el código. Pide uno nuevo en unos minutos.":
    {
      fr: "On n'a pas pu envoyer le texto avec le code. Demandes-en un nouveau dans quelques minutes.",
      en: "We couldn't send the SMS with the code. Request a new one in a few minutes.",
    },
  "Verifica tu cuenta": { fr: "Vérifie ton compte", en: "Verify your account" },
  // Entrada con código por correo (sin contraseña) y compra como
  // invitado: textos de la interfaz nueva y errores del servidor.
  "Entra con tu correo": {
    fr: "Entre avec ton courriel",
    en: "Sign in with your email",
  },
  "Te mandamos un código de 6 dígitos a tu correo: sin contraseña, así de fácil. Si no tienes cuenta, se crea al verificarlo.":
    {
      fr: "On t'envoie un code à 6 chiffres par courriel : sans mot de passe, c'est aussi simple que ça. Si tu n'as pas de compte, il se crée quand tu le vérifies.",
      en: "We email you a 6-digit code: no password, it's that easy. If you don't have an account, it's created when you verify it.",
    },
  "Enviarme el código": {
    fr: "M'envoyer le code",
    en: "Email me the code",
  },
  "Enviando el código…": {
    fr: "Envoi du code…",
    en: "Sending the code…",
  },
  "Te mandamos un código de 6 dígitos a {email}.": {
    fr: "On a envoyé un code à 6 chiffres à {email}.",
    en: "We sent a 6-digit code to {email}.",
  },
  "Escribe el código de 6 dígitos que te mandamos por correo.": {
    fr: "Entre le code à 6 chiffres qu'on t'a envoyé par courriel.",
    en: "Enter the 6-digit code we emailed you.",
  },
  "Corregir el correo": {
    fr: "Corriger le courriel",
    en: "Fix the email",
  },
  "Reenviar en {seconds} s": {
    fr: "Renvoyer dans {seconds} s",
    en: "Resend in {seconds} s",
  },
  "Te mandamos un código nuevo por correo.": {
    fr: "On t'a envoyé un nouveau code par courriel.",
    en: "We emailed you a new code.",
  },
  "Verificando…": { fr: "Vérification…", en: "Verifying…" },
  "¡Ya entraste!": { fr: "Tu es entré!", en: "You're signed in!" },
  "¡Cuenta creada! Ya entraste.": {
    fr: "Compte créé! Tu es entré.",
    en: "Account created! You're signed in.",
  },
  "Solo falta un paso: ¿a qué nombre y teléfono preparamos tus pedidos?":
    {
      fr: "Il ne manque qu'une étape : à quel nom et quel téléphone on prépare tes commandes?",
      en: "Just one step left: what name and phone should we use for your orders?",
    },
  "Guardar y continuar": {
    fr: "Enregistrer et continuer",
    en: "Save and continue",
  },
  "No se pudo entrar con el código. Inténtalo de nuevo.": {
    fr: "Impossible d'entrer avec le code. Réessaie.",
    en: "We couldn't sign you in with the code. Try again.",
  },
  "No se pudo mandar el código. Inténtalo de nuevo.": {
    fr: "Impossible d'envoyer le code. Réessaie.",
    en: "We couldn't send the code. Try again.",
  },
  "¿Cómo quieres continuar?": {
    fr: "Comment veux-tu continuer?",
    en: "How do you want to continue?",
  },
  "Continuar como invitado": {
    fr: "Continuer comme invité",
    en: "Continue as guest",
  },
  "Sin cuenta: solo escribe tu nombre y tu teléfono en este pedido.": {
    fr: "Sans compte : écris seulement ton nom et ton téléphone pour cette commande.",
    en: "No account: just enter your name and phone for this order.",
  },
  "Con tu cuenta tus datos se llenan solos y tus pedidos quedan en tu historial.":
    {
      fr: "Avec ton compte, tes infos se remplissent toutes seules et tes commandes restent dans ton historique.",
      en: "With your account your details fill in automatically and your orders stay in your history.",
    },
  "Entraste como {name}": {
    fr: "Tu es entré comme {name}",
    en: "Signed in as {name}",
  },
  "Correo (opcional)": {
    fr: "Courriel (optionnel)",
    en: "Email (optional)",
  },
  "Para enviarte el enlace de tu pedido y guardar tus datos": {
    fr: "Pour t'envoyer le lien de ta commande et garder tes infos",
    en: "So we can send you your order link and save your details",
  },
  "Escribe tu nombre.": {
    fr: "Écris ton nom.",
    en: "Enter your name.",
  },
  "Escribe un teléfono de 10 u 11 dígitos.": {
    fr: "Écris un téléphone de 10 ou 11 chiffres.",
    en: "Enter a 10 or 11 digit phone number.",
  },
  "Escribe un teléfono válido con su código de país.": {
    fr: "Écris un numéro de téléphone valide avec l'indicatif de son pays.",
    en: "Enter a valid phone number with its country code.",
  },
  "Escribe un nombre y un teléfono válido con su código de país.": {
    fr: "Écris un nom et un numéro de téléphone valide avec l'indicatif de son pays.",
    en: "Enter a name and a valid phone number with its country code.",
  },
  "Elige el país de tu teléfono": {
    fr: "Choisis le pays de ton téléphone",
    en: "Choose your phone's country",
  },
  "Buscar país o lada": {
    fr: "Rechercher un pays ou un indicatif",
    en: "Search country or dial code",
  },
  "No se encontró ese país.": {
    fr: "Ce pays est introuvable.",
    en: "That country wasn't found.",
  },
  "Escribe tu dirección de entrega y tu código postal: el costo de envío se calcula solo.":
    {
      fr: "Écris ton adresse de livraison et ton code postal : le coût de livraison se calcule tout seul.",
      en: "Enter your delivery address and postal code: the delivery fee is calculated automatically.",
    },
  "Resumen de tu pedido": {
    fr: "Résumé de ta commande",
    en: "Your order summary",
  },
  "Recogida en {branch}": {
    fr: "À récupérer au {branch}",
    en: "Pickup at {branch}",
  },
  "Entrega en {address}": {
    fr: "Livraison au {address}",
    en: "Delivery to {address}",
  },
  "Guarda tu enlace privado": {
    fr: "Garde ton lien privé",
    en: "Save your private link",
  },
  "Con este enlace consultas tu pedido desde cualquier teléfono. Guárdalo o compártelo solo con quien tú quieras.":
    {
      fr: "Avec ce lien, tu consultes ta commande depuis n'importe quel téléphone. Garde-le ou partage-le seulement avec qui tu veux.",
      en: "With this link you can check your order from any phone. Keep it or share it only with people you trust.",
    },
  "Copiar mi enlace privado": {
    fr: "Copier mon lien privé",
    en: "Copy my private link",
  },
  "¡Enlace copiado!": {
    fr: "Lien copié!",
    en: "Link copied!",
  },
  "No se pudo copiar. Mantén presionado el enlace para copiarlo.": {
    fr: "Impossible de copier. Garde le lien enfoncé pour le copier.",
    en: "Couldn't copy. Press and hold the link to copy it.",
  },
  "Crea tu cuenta y guarda tus datos": {
    fr: "Crée ton compte et garde tes infos",
    en: "Create your account and save your details",
  },
  "Este pedido queda en tu historial y tus próximos pedidos se llenan solos: nombre, teléfono y dirección ya están escritos.":
    {
      fr: "Cette commande reste dans ton historique et tes prochaines commandes se remplissent toutes seules : nom, téléphone et adresse sont déjà écrits.",
      en: "This order stays in your history and your next orders fill in automatically: name, phone and address are already entered.",
    },
  "Crear mi cuenta": {
    fr: "Créer mon compte",
    en: "Create my account",
  },
  "¡Listo! Tu pedido ya está en tu historial.": {
    fr: "C'est fait! Ta commande est dans ton historique.",
    en: "Done! Your order is now in your history.",
  },
  "Tu código de El Mariachi es {code}": {
    fr: "Ton code El Mariachi est {code}",
    en: "Your El Mariachi code is {code}",
  },
  "Usa este código para entrar a tu cuenta de El Mariachi:": {
    fr: "Utilise ce code pour entrer dans ton compte El Mariachi :",
    en: "Use this code to sign in to your El Mariachi account:",
  },
  "El código vence en 10 minutos. Si no pediste este código, ignora este correo: nadie puede entrar a tu cuenta sin él.":
    {
      fr: "Le code expire dans 10 minutes. Si tu n'as pas demandé ce code, ignore ce courriel : personne ne peut entrer dans ton compte sans lui.",
      en: "The code expires in 10 minutes. If you didn't request this code, ignore this email: no one can sign in to your account without it.",
    },
  "No encontramos ese pedido.": {
    fr: "On n'a pas trouvé cette commande.",
    en: "We couldn't find that order.",
  },
  "El inicio de sesión por correo todavía no está configurado: falta conectar el servicio de correo (Brevo) en el servidor. Puedes seguir pidiendo como invitado.":
    {
      fr: "L'entrée par courriel n'est pas encore configurée : il manque de brancher le service de courriel (Brevo) sur le serveur. Tu peux continuer à commander comme invité.",
      en: "Email sign-in isn't set up yet: the email service (Brevo) still needs to be connected on the server. You can keep ordering as a guest.",
    },
  "Espera {seconds} segundos para pedir otro código.": {
    fr: "Attends {seconds} secondes pour demander un autre code.",
    en: "Wait {seconds} seconds to request another code.",
  },
  "Ya pediste varios códigos a este correo. Espera una hora e inténtalo de nuevo.":
    {
      fr: "Tu as déjà demandé plusieurs codes à ce courriel. Attends une heure et réessaie.",
      en: "You've already requested several codes for this email. Wait an hour and try again.",
    },
  "No pudimos enviar el correo con tu código. Revisa tu conexión e inténtalo de nuevo en unos minutos.":
    {
      fr: "On n'a pas pu envoyer le courriel avec ton code. Vérifie ta connexion et réessaie dans quelques minutes.",
      en: "We couldn't email your code. Check your connection and try again in a few minutes.",
    },
  "Ese código ya venció. Pide uno nuevo e inténtalo de nuevo.": {
    fr: "Ce code est expiré. Demandes-en un nouveau et réessaie.",
    en: "That code has expired. Request a new one and try again.",
  },
  "Ese código ya tuvo demasiados intentos. Pide uno nuevo e inténtalo de nuevo.":
    {
      fr: "Ce code a eu trop d'essais. Demandes-en un nouveau et réessaie.",
      en: "That code has had too many attempts. Request a new one and try again.",
    },
  "Ese pedido ya está ligado a otra cuenta.": {
    fr: "Cette commande est déjà liée à un autre compte.",
    en: "That order is already linked to another account.",
  },
  "Escribe el código de 6 dígitos que te mandamos por SMS.":
    {
      fr: "Entre le code à 6 chiffres qu'on t'a envoyé par texto.",
      en: "Enter the 6-digit code we sent you by SMS.",
    },
  "Código de verificación": {
    fr: "Code de vérification",
    en: "Verification code",
  },
  "Verificar": { fr: "Vérifier", en: "Verify" },
  "Reenviar código": { fr: "Renvoyer le code", en: "Resend code" },
  "Te mandamos un código nuevo por SMS.": {
    fr: "On t'a envoyé un nouveau code par texto.",
    en: "We sent you a new code by SMS.",
  },
  "¡Cuenta verificada! Ya entraste.": {
    fr: "Compte vérifié ! Tu es connecté.",
    en: "Account verified! You're signed in.",
  },
  "Hola, {name}": { fr: "Bonjour, {name}", en: "Hi, {name}" },
  "Cuenta verificada": { fr: "Compte vérifié", en: "Verified account" },
  "Sin verificar": { fr: "Non vérifié", en: "Not verified" },
  "Recibir promociones y recordatorios": {
    fr: "Recevoir des promotions et des rappels",
    en: "Receive promotions and reminders",
  },
  "Datos de la cuenta guardados.": {
    fr: "Données du compte enregistrées.",
    en: "Account details saved.",
  },
  "Cambiar contraseña": {
    fr: "Changer le mot de passe",
    en: "Change password",
  },
  "Contraseña actual": {
    fr: "Mot de passe actuel",
    en: "Current password",
  },
  "Contraseña nueva": {
    fr: "Nouveau mot de passe",
    en: "New password",
  },
  "Contraseña actualizada.": {
    fr: "Mot de passe mis à jour.",
    en: "Password updated.",
  },
  "Cerrar sesión": { fr: "Se déconnecter", en: "Sign out" },
  "Sesión cerrada.": { fr: "Session fermée.", en: "Signed out." },
  "¿Olvidaste tu contraseña?": {
    fr: "Mot de passe oublié ?",
    en: "Forgot your password?",
  },
  "Te mandamos un código por SMS para restablecerla.": {
    fr: "On t'envoie un code par texto pour le réinitialiser.",
    en: "We'll send you a code by SMS to reset it.",
  },
  "Restablecer contraseña": {
    fr: "Réinitialiser le mot de passe",
    en: "Reset password",
  },
  "Contraseña restablecida. Ya entraste.": {
    fr: "Mot de passe réinitialisé. Tu es connecté.",
    en: "Password reset. You're signed in.",
  },
  "Para crear tu cuenta acepta los Términos y la Política de privacidad.":
    {
      fr: "Pour créer ton compte, accepte les Conditions et la Politique de confidentialité.",
      en: "To create your account, accept the Terms and the Privacy Policy.",
    },
  "Ya hay una cuenta con ese correo. Inicia sesión o restablece tu contraseña.":
    {
      fr: "Il existe déjà un compte avec ce courriel. Connecte-toi ou réinitialise ton mot de passe.",
      en: "There's already an account with that email. Sign in or reset your password.",
    },
  "Este dispositivo ya tiene una cuenta. Inicia sesión con tu correo y contraseña.":
    {
      fr: "Cet appareil a déjà un compte. Connecte-toi avec ton courriel et ton mot de passe.",
      en: "This device already has an account. Sign in with your email and password.",
    },
  "No encontramos una cuenta con ese correo.": {
    fr: "On n'a trouvé aucun compte avec ce courriel.",
    en: "We couldn't find an account with that email.",
  },
  "Tu cuenta ya está verificada. Inicia sesión con tu correo y contraseña.":
    {
      fr: "Ton compte est déjà vérifié. Connecte-toi avec ton courriel et ton mot de passe.",
      en: "Your account is already verified. Sign in with your email and password.",
    },
  "Ese código no es correcto o ya venció. Pide uno nuevo e inténtalo de nuevo.":
    {
      fr: "Ce code n'est pas correct ou il a expiré. Demandes-en un nouveau et réessaie.",
      en: "That code isn't right or it expired. Request a new one and try again.",
    },
  "Correo o contraseña incorrectos.": {
    fr: "Courriel ou mot de passe incorrect.",
    en: "Incorrect email or password.",
  },
  "Tu sesión venció. Inicia sesión de nuevo.": {
    fr: "Ta session a expiré. Reconnecte-toi.",
    en: "Your session expired. Sign in again.",
  },
  "La contraseña actual no es correcta.": {
    fr: "Le mot de passe actuel n'est pas correct.",
    en: "The current password isn't correct.",
  },
  "Descarga la app": { fr: "Télécharge l'app", en: "Download the app" },
  "El Mariachi Pedidos es una app web: no necesitas tienda de aplicaciones. Agrégala a tu pantalla de inicio y se abre como una app, con su icono.":
    {
      fr: "El Mariachi Pedidos est une app web : pas besoin de boutique d'applications. Ajoute-la à ton écran d'accueil et elle s'ouvre comme une app, avec son icône.",
      en: "El Mariachi Pedidos is a web app: no app store needed. Add it to your home screen and it opens like an app, with its own icon.",
    },
  "Instalar la app": { fr: "Installer l'app", en: "Install the app" },
  "En iPhone: toca el botón Compartir de Safari y luego «Agregar a pantalla de inicio».":
    {
      fr: "Sur iPhone : touche le bouton Partager de Safari, puis « Sur l'écran d'accueil ».",
      en: "On iPhone: tap Safari's Share button, then “Add to Home Screen.”",
    },
  "En Android: toca el menú ⋮ de Chrome y luego «Instalar app» o «Agregar a pantalla de inicio».":
    {
      fr: "Sur Android : touche le menu ⋮ de Chrome, puis « Installer l'application » ou « Ajouter à l'écran d'accueil ».",
      en: "On Android: tap Chrome's ⋮ menu, then “Install app” or “Add to Home screen.”",
    },
  "En computadora: busca el icono de instalar en la barra de direcciones del navegador.":
    {
      fr: "Sur ordinateur : cherche l'icône d'installation dans la barre d'adresse du navigateur.",
      en: "On a computer: look for the install icon in the browser's address bar.",
    },
  "Acceso del personal": {
    fr: "Accès du personnel",
    en: "Staff access",
  },
  "Equipo": {
    fr: "Équipe",
    en: "Team",
  },
  "Entra con tu usuario y contraseña: llegas directo a tu área.": {
    fr: "Entre ton nom d'utilisateur et ton mot de passe : tu arrives directement dans ta section.",
    en: "Sign in with your username and password: you land right in your area.",
  },
  "Esta área pide usuario y contraseña.": {
    fr: "Cette section demande un nom d'utilisateur et un mot de passe.",
    en: "This area requires a username and password.",
  },
  "Usuario": { fr: "Nom d'utilisateur", en: "Username" },
  "Entrar": { fr: "Entrer", en: "Sign in" },
  "Sesión: {username} ({role})": {
    fr: "Session : {username} ({role})",
    en: "Signed in: {username} ({role})",
  },
  "Esta cuenta no tiene acceso a esta área.": {
    fr: "Ce compte n'a pas accès à cette section.",
    en: "This account doesn't have access to this area.",
  },
  "Usuario o contraseña incorrectos.": {
    fr: "Nom d'utilisateur ou mot de passe incorrect.",
    en: "Incorrect username or password.",
  },
  "Inicia sesión como administrador para hacer esto.": {
    fr: "Connecte-toi comme administrateur pour faire ça.",
    en: "Sign in as administrator to do this.",
  },
  "Base de datos de clientes": {
    fr: "Base de données de clients",
    en: "Customer database",
  },
  "Accesos del personal": {
    fr: "Accès du personnel",
    en: "Staff access",
  },
  "Aquí se guardan solos los clientes que se registran con su cuenta: nombre, correo y teléfono, para tus promociones y recordatorios. Sin contraseñas (van cifradas) y sin datos de tarjetas (viven en Stripe).":
    {
      fr: "Les clients qui s'inscrivent avec leur compte s'enregistrent ici tout seuls : nom, courriel et téléphone, pour tes promotions et rappels. Sans mots de passe (ils sont chiffrés) et sans données de carte (elles vivent dans Stripe).",
      en: "Customers who register with an account are saved here automatically: name, email and phone, for your promotions and reminders. No passwords (they're hashed) and no card data (it lives in Stripe).",
    },
  "Registrados": { fr: "Inscrits", en: "Registered" },
  "Verificados": { fr: "Vérifiés", en: "Verified" },
  "Aquí están TODOS los clientes que se registran con su cuenta, acepten o no las promociones: nombre, correo y teléfono. Desde aquí encuentras a cualquiera para ayudarlo — por ejemplo, darle Crédito Mariachi si algo salió mal con su pedido. Las promociones por SMS solo le llegan a la audiencia: los verificados que sí aceptaron recibirlas. Sin contraseñas (van cifradas) y sin datos de tarjetas (viven en Stripe).":
    {
      fr: "Voici TOUS les clients qui s'inscrivent avec leur compte, qu'ils acceptent ou non les promotions : nom, courriel et téléphone. D'ici, tu peux trouver n'importe qui pour l'aider — par exemple, lui donner du Crédit Mariachi si quelque chose s'est mal passé avec sa commande. Les promotions par SMS ne vont qu'à l'audience : les clients vérifiés qui ont accepté de les recevoir. Sans mots de passe (ils sont chiffrés) et sans données de carte (elles vivent dans Stripe).",
      en: "Here are ALL the customers who register with an account, whether or not they accept promotions: name, email and phone. From here you can find anyone to help them — for example, give them Mariachi Credit if something went wrong with their order. SMS promotions only go to the audience: verified customers who did agree to receive them. No passwords (they're hashed) and no card data (it lives in Stripe).",
    },
  "Audiencia de envíos": { fr: "Audience d'envois", en: "Broadcast audience" },
  "En la audiencia": { fr: "Dans l'audience", en: "In the audience" },
  "Buscar por nombre, correo o teléfono": {
    fr: "Chercher par nom, courriel ou téléphone",
    en: "Search by name, email or phone",
  },
  "Todavía no hay clientes registrados. Cuando un cliente cree su cuenta desde su Perfil, aparece aquí solo.":
    {
      fr: "Il n'y a pas encore de clients inscrits. Quand un client crée son compte depuis son Profil, il apparaît ici tout seul.",
      en: "There are no registered customers yet. When a customer creates their account from their Profile, they show up here automatically.",
    },
  "Ningún cliente coincide con tu búsqueda.": {
    fr: "Aucun client ne correspond à ta recherche.",
    en: "No customer matches your search.",
  },
  "{count} pedidos · {spent}": {
    fr: "{count} commandes · {spent}",
    en: "{count} orders · {spent}",
  },
  "Sin pedidos todavía": {
    fr: "Aucune commande encore",
    en: "No orders yet",
  },
  "Acepta promociones": {
    fr: "Accepte les promotions",
    en: "Accepts promotions",
  },
  "No acepta promociones": {
    fr: "N'accepte pas les promotions",
    en: "Doesn't accept promotions",
  },
  "Enviar promoción o recordatorio por SMS": {
    fr: "Envoyer une promotion ou un rappel par texto",
    en: "Send a promotion or reminder by SMS",
  },
  "El mensaje sale por SMS con tu conexión de Twilio, solo a la audiencia: clientes verificados que aceptaron recibir promociones ({count} ahora). Al frente va «El Mariachi:».":
    {
      fr: "Le message part par texto avec ta connexion Twilio, seulement à l'audience : clients vérifiés qui ont accepté les promotions ({count} en ce moment). « El Mariachi : » va devant.",
      en: "The message goes out by SMS with your Twilio connection, only to the audience: verified customers who accepted promotions ({count} right now). “El Mariachi:” goes in front.",
    },
  "Escribe tu mensaje… (ej. ¡Hoy 2×1 en tacos al pastor!)": {
    fr: "Écris ton message… (ex. Aujourd'hui, 2 pour 1 sur les tacos al pastor !)",
    en: "Write your message… (e.g. Today, 2-for-1 tacos al pastor!)",
  },
  "Enviar a {count} clientes": {
    fr: "Envoyer à {count} clients",
    en: "Send to {count} customers",
  },
  "¿Seguro? Se manda en este momento y Twilio cobra por mensaje.": {
    fr: "Tu es sûr ? Ça part tout de suite et Twilio facture chaque message.",
    en: "Are you sure? It sends right away and Twilio charges per message.",
  },
  "Sí, enviar ahora": { fr: "Oui, envoyer maintenant", en: "Yes, send now" },
  "Envío hecho: {sent} enviados, {failed} con error, de {audience} en la audiencia.":
    {
      fr: "Envoi fait : {sent} envoyés, {failed} en erreur, sur {audience} dans l'audience.",
      en: "Broadcast done: {sent} sent, {failed} failed, out of {audience} in the audience.",
    },
  "Envíos anteriores": { fr: "Envois précédents", en: "Previous broadcasts" },
  "{sent} de {audience} enviados": {
    fr: "{sent} sur {audience} envoyés",
    en: "{sent} of {audience} sent",
  },
  "Primero conecta Twilio en Portal → Avisos SMS: sin esa conexión no se puede enviar.":
    {
      fr: "Connecte d'abord Twilio dans Portail → Avis texto : sans cette connexion, on ne peut pas envoyer.",
      en: "Connect Twilio first in Portal → SMS notices: without that connection, nothing can be sent.",
    },
  "Todavía no hay clientes en la audiencia: se llena con cuentas verificadas que acepten recibir promociones.":
    {
      fr: "Il n'y a pas encore de clients dans l'audience : elle se remplit avec les comptes vérifiés qui acceptent les promotions.",
      en: "There are no customers in the audience yet: it fills with verified accounts that accept promotions.",
    },
  "Cada área entra con su propio usuario y contraseña: la tablet de cocina con el de cocina, los repartidores con el suyo, y el tuyo de administrador entra a todo y es el único que abre el Portal. Los cambios se guardan al momento.":
    {
      fr: "Chaque section entre avec son propre nom d'utilisateur et mot de passe : la tablette de cuisine avec celui de la cuisine, les livreurs avec le leur, et ton compte administrateur entre partout et c'est le seul qui ouvre le Portail. Les changements s'enregistrent tout de suite.",
      en: "Each area signs in with its own username and password: the kitchen tablet with the kitchen one, couriers with theirs, and your administrator account gets in everywhere and is the only one that opens the Portal. Changes save right away.",
    },
  "Crear usuario": { fr: "Créer un utilisateur", en: "Create user" },
  "Área": { fr: "Section", en: "Area" },
  "Administrador (tú)": { fr: "Administrateur (toi)", en: "Administrator (you)" },
  "Cocina (tablet)": { fr: "Cuisine (tablette)", en: "Kitchen (tablet)" },
  "Repartidores": { fr: "Livreurs", en: "Couriers" },
  "Usuario creado: {username} ({role}).": {
    fr: "Utilisateur créé : {username} ({role}).",
    en: "User created: {username} ({role}).",
  },
  "Ese usuario ya existe.": {
    fr: "Ce nom d'utilisateur existe déjà.",
    en: "That username already exists.",
  },
  "Usa solo letras, números, punto o guión en el usuario.": {
    fr: "Utilise seulement des lettres, des chiffres, un point ou un tiret dans le nom d'utilisateur.",
    en: "Use only letters, numbers, a dot or a dash in the username.",
  },
  "Activa": { fr: "Actif", en: "Active" },
  "Desactivada": { fr: "Désactivé", en: "Deactivated" },
  "Desactivar": { fr: "Désactiver", en: "Deactivate" },
  "Activar": { fr: "Activer", en: "Activate" },
  "Nueva contraseña": { fr: "Nouveau mot de passe", en: "New password" },
  "Cambiar": { fr: "Changer", en: "Change" },
  "Contraseña cambiada para {username}.": {
    fr: "Mot de passe changé pour {username}.",
    en: "Password changed for {username}.",
  },
  "Ese usuario ya no existe.": {
    fr: "Ce nom d'utilisateur n'existe plus.",
    en: "That user no longer exists.",
  },
  "La contraseña necesita al menos 6 caracteres.": {
    fr: "Le mot de passe a besoin d'au moins 6 caractères.",
    en: "The password needs at least 6 characters.",
  },
  "Todavía no hay usuarios del personal. Crea primero tu cuenta de administrador y luego la de cocina y la de repartidores: en cuanto existan, cada vista pedirá su usuario y contraseña.":
    {
      fr: "Il n'y a pas encore d'utilisateurs du personnel. Crée d'abord ton compte administrateur, puis celui de la cuisine et celui des livreurs : dès qu'ils existent, chaque vue demandera son nom d'utilisateur et son mot de passe.",
      en: "There are no staff users yet. Create your administrator account first, then the kitchen and courier ones: as soon as they exist, each view will ask for its username and password.",
    },
  "Cerrar": { fr: "Fermer", en: "Close" },
});
Object.assign(STRINGS, {
  // Mensajes de respaldo de cuentas, clientes y accesos
  "¡Hola de nuevo! Ya entraste.": {
    fr: "Bon retour ! Tu es connecté.",
    en: "Welcome back! You're signed in.",
  },
  "¡Listo! La app ya está en tu pantalla de inicio.": {
    fr: "C'est fait ! L'app est déjà sur ton écran d'accueil.",
    en: "Done! The app is already on your home screen.",
  },
  "No se pudo crear tu cuenta. Inténtalo de nuevo.": {
    fr: "On n'a pas pu créer ton compte. Réessaie.",
    en: "We couldn't create your account. Try again.",
  },
  "No se pudo verificar tu cuenta. Inténtalo de nuevo.": {
    fr: "On n'a pas pu vérifier ton compte. Réessaie.",
    en: "We couldn't verify your account. Try again.",
  },
  "No se pudo reenviar el código. Inténtalo de nuevo.": {
    fr: "On n'a pas pu renvoyer le code. Réessaie.",
    en: "We couldn't resend the code. Try again.",
  },
  "No se pudo iniciar sesión. Inténtalo de nuevo.": {
    fr: "On n'a pas pu ouvrir ta session. Réessaie.",
    en: "We couldn't sign you in. Try again.",
  },
  "No se pudo cambiar la contraseña. Inténtalo de nuevo.": {
    fr: "On n'a pas pu changer le mot de passe. Réessaie.",
    en: "We couldn't change the password. Try again.",
  },
  "No se pudo mandar el código. Inténtalo de nuevo.": {
    fr: "On n'a pas pu envoyer le code. Réessaie.",
    en: "We couldn't send the code. Try again.",
  },
  "No se pudo restablecer la contraseña. Inténtalo de nuevo.": {
    fr: "On n'a pas pu réinitialiser le mot de passe. Réessaie.",
    en: "We couldn't reset the password. Try again.",
  },
  "No se pudo hacer el envío. Inténtalo de nuevo.": {
    fr: "On n'a pas pu faire l'envoi. Réessaie.",
    en: "We couldn't send the broadcast. Try again.",
  },
  "No se pudo cargar la base de datos. Inténtalo de nuevo.": {
    fr: "On n'a pas pu charger la base de données. Réessaie.",
    en: "We couldn't load the database. Try again.",
  },
  "No se pudo guardar. Inténtalo de nuevo.": {
    fr: "On n'a pas pu enregistrer. Réessaie.",
    en: "We couldn't save. Try again.",
  },
  "No se pudieron cargar los usuarios. Inténtalo de nuevo.": {
    fr: "On n'a pas pu charger les utilisateurs. Réessaie.",
    en: "We couldn't load the users. Try again.",
  },
});
Object.assign(STRINGS, {
  // Seguimiento del pedido
  "Tu pedido": { fr: "Ta commande", en: "Your order" },
  "Pedido #{id}": { fr: "Commande #{id}", en: "Order #{id}" },
  "Recoger en": { fr: "À récupérer à", en: "Pickup at" },
  "Entrega a domicilio": { fr: "Livraison", en: "Delivery" },
  "Hora de recogida: {time}": {
    fr: "Heure de récupération : {time}",
    en: "Pickup time: {time}",
  },
  "Lo antes posible": { fr: "Dès que possible", en: "As soon as possible" },
  "Pagado con tarjeta": { fr: "Payé par carte", en: "Paid by card" },
  "Pago pendiente en Stripe": {
    fr: "Paiement en attente dans Stripe",
    en: "Payment pending in Stripe",
  },
  "Pagar al recoger": { fr: "Payer à la récupération", en: "Pay at pickup" },
  "Tu pago sigue pendiente. Puedes terminar de pagarlo ahora:": {
    fr: "Ton paiement est toujours en attente. Tu peux le terminer maintenant :",
    en: "Your payment is still pending. You can finish paying now:",
  },
  "Terminar de pagar": { fr: "Terminer le paiement", en: "Finish paying" },
  "Completar pago": { fr: "Compléter le paiement", en: "Complete payment" },
  "Seguir con otro pedido": {
    fr: "Continuer avec une autre commande",
    en: "Continue with another order",
  },
  "El restaurante no ha recibido este pedido todavía porque el pago no se completó.":
    {
      fr: "Le restaurant n'a pas encore reçu cette commande parce que le paiement n'est pas terminé.",
      en: "The restaurant hasn't received this order yet because the payment wasn't completed.",
    },
  "Recibo": { fr: "Reçu", en: "Receipt" },
  "Avisar al restaurante por WhatsApp": {
    fr: "Prévenir le restaurant par WhatsApp",
    en: "Message the restaurant on WhatsApp",
  },
  "Nuevo pedido": { fr: "Nouvelle commande", en: "New order" },
  "Hacer otro pedido": { fr: "Faire une autre commande", en: "Place another order" },
  "No encontramos ese pedido. Puede que se haya hecho desde otro teléfono o navegador.":
    {
      fr: "On ne trouve pas cette commande. Elle a peut-être été faite depuis un autre téléphone ou navigateur.",
      en: "We can't find that order. It may have been placed from another phone or browser.",
    },
  "Seguimiento de tu entrega": {
    fr: "Suivi de ta livraison",
    en: "Your delivery tracking",
  },
  "El repartidor va en camino": {
    fr: "Le livreur est en route",
    en: "The courier is on the way",
  },
  "Actualizado hace {seconds} s": {
    fr: "Mis à jour il y a {seconds} s",
    en: "Updated {seconds}s ago",
  },
  "Esperando la ubicación del repartidor…": {
    fr: "En attente de la position du livreur…",
    en: "Waiting for the courier's location…",
  },
  "Tu casa": { fr: "Chez toi", en: "Your home" },
  "Repartidor": { fr: "Livreur", en: "Courier" },
  "El restaurante": { fr: "Le restaurant", en: "The restaurant" },
  "Foto de tu entrega": { fr: "Photo de ta livraison", en: "Photo of your delivery" },
  "Así quedó tu pedido en la puerta.": {
    fr: "Voici ta commande laissée à la porte.",
    en: "Here's your order as it was left at the door.",
  },
  "Entregado": { fr: "Livrée", en: "Delivered" },
  "En camino": { fr: "En route", en: "On the way" },
  "El repartidor llegó al restaurante": {
    fr: "Le livreur est arrivé au restaurant",
    en: "The courier arrived at the restaurant",
  },
  "Repartidor asignado": { fr: "Livreur assigné", en: "Courier assigned" },
  "Buscando repartidor": { fr: "Recherche d'un livreur", en: "Looking for a courier" },
  "Tu pedido está listo y pagado. En cuanto un repartidor lo tome, sale hacia tu casa.":
    {
      fr: "Ta commande est prête et payée. Dès qu'un livreur la prend, elle part vers chez toi.",
      en: "Your order is ready and paid. As soon as a courier takes it, it heads to your home.",
    },
  "{name} tomó tu entrega y va al restaurante por tu pedido.": {
    fr: "{name} a pris ta livraison et s'en va au restaurant chercher ta commande.",
    en: "{name} took your delivery and is heading to the restaurant for your order.",
  },
  "{name} ya está en el restaurante recogiendo tu pedido.": {
    fr: "{name} est déjà au restaurant et récupère ta commande.",
    en: "{name} is at the restaurant picking up your order.",
  },
  "{name} recogió tu pedido y va en camino a tu casa.": {
    fr: "{name} a récupéré ta commande et est en route vers chez toi.",
    en: "{name} picked up your order and is on the way to your home.",
  },
  "Tu pedido fue entregado. ¡Buen provecho!": {
    fr: "Ta commande a été livrée. Bon appétit !",
    en: "Your order was delivered. Enjoy!",
  },
  "Mapa de tu entrega": { fr: "Carte de ta livraison", en: "Your delivery map" },
  // Opinión del cliente
  "¿Cómo estuvo tu pedido?": {
    fr: "Comment était ta commande ?",
    en: "How was your order?",
  },
  "Toca las estrellas para calificar": {
    fr: "Touche les étoiles pour noter",
    en: "Tap the stars to rate",
  },
  "estrellas": { fr: "étoiles", en: "stars" },
  "¿Qué salió mal? (opcional)": {
    fr: "Qu'est-ce qui n'allait pas ? (optionnel)",
    en: "What went wrong? (optional)",
  },
  "Cuéntanos más (opcional)": {
    fr: "Dis-nous en plus (optionnel)",
    en: "Tell us more (optional)",
  },
  "Ej.: El pozole llegó frío": {
    fr: "Ex. : le pozole est arrivé froid",
    en: "E.g.: The pozole arrived cold",
  },
  "Enviar mi opinión": { fr: "Envoyer mon avis", en: "Send my feedback" },
  "Enviando…": { fr: "Envoi…", en: "Sending…" },
  "¡Gracias por tu opinión!": {
    fr: "Merci pour ton avis !",
    en: "Thanks for your feedback!",
  },
  "El restaurante la va a revisar.": {
    fr: "Le restaurant va la regarder.",
    en: "The restaurant will review it.",
  },
  "Tu opinión": { fr: "Ton avis", en: "Your feedback" },
  "Editar mi opinión": { fr: "Modifier mon avis", en: "Edit my feedback" },
  "Toca una estrella para calificar tu pedido.": {
    fr: "Touche une étoile pour noter ta commande.",
    en: "Tap a star to rate your order.",
  },
  // Cocina
  "Pedidos de cocina": { fr: "Commandes de cuisine", en: "Kitchen orders" },
  "Nuevos": { fr: "Nouvelles", en: "New" },
  "En preparación": { fr: "En préparation", en: "Preparing" },
  "Listos": { fr: "Prêtes", en: "Ready" },
  "Todas las sucursales": { fr: "Toutes les succursales", en: "All branches" },
  "Sin pedidos nuevos.": { fr: "Aucune nouvelle commande.", en: "No new orders." },
  "Sin pedidos en preparación.": {
    fr: "Aucune commande en préparation.",
    en: "No orders being prepared.",
  },
  "Sin pedidos listos.": { fr: "Aucune commande prête.", en: "No ready orders." },
  "Aceptar": { fr: "Accepter", en: "Accept" },
  "Marcar listo": { fr: "Marquer prête", en: "Mark ready" },
  "Aceptando…": { fr: "Acceptation…", en: "Accepting…" },
  "Marcando…": { fr: "Marquage…", en: "Marking…" },
  "Imprimir comanda": { fr: "Imprimer le bon", en: "Print ticket" },
  "Imprimir": { fr: "Imprimer", en: "Print" },
  "Impresoras": { fr: "Imprimantes", en: "Printers" },
  "La impresora térmica Bluetooth se conecta en este aparato y las comandas salen en papel al entrar cada pedido.": {
    fr: "L'imprimante thermique Bluetooth se connecte sur cet appareil et les bons sortent sur papier à l'arrivée de chaque commande.",
    en: "The Bluetooth thermal printer connects on this device and tickets come out on paper as each order arrives.",
  },
  "Este navegador no puede hablar con impresoras Bluetooth: el Safari del iPhone y del iPad no trae esa función.": {
    fr: "Ce navigateur ne peut pas communiquer avec les imprimantes Bluetooth : le Safari de l'iPhone et de l'iPad n'offre pas cette fonction.",
    en: "This browser cannot talk to Bluetooth printers: Safari on iPhone and iPad does not offer that feature.",
  },
  "Para conectar la impresora, abre la cocina en la app Bluefy (en iPhone o iPad) o en un aparato Android con Chrome.": {
    fr: "Pour connecter l'imprimante, ouvrez la cuisine dans l'app Bluefy (sur iPhone ou iPad) ou sur un appareil Android avec Chrome.",
    en: "To connect the printer, open the kitchen in the Bluefy app (on iPhone or iPad) or on an Android device with Chrome.",
  },
  "Conectada": { fr: "Connectée", en: "Connected" },
  "Conectar impresora": { fr: "Connecter l'imprimante", en: "Connect printer" },
  "Desconectar": { fr: "Déconnecter", en: "Disconnect" },
  "Impresión de prueba": { fr: "Impression de test", en: "Test print" },
  "Si lees esto completo, la impresora quedó lista.": {
    fr: "Si vous lisez ceci au complet, l'imprimante est prête.",
    en: "If you can read all of this, the printer is ready.",
  },
  "Tamaños de letra de la comanda:": {
    fr: "Tailles de caractères du bon :",
    en: "Ticket text sizes:",
  },
  "Si algún acento sale raro, avísanos.": {
    fr: "Si un accent sort mal, dites-le-nous.",
    en: "If any accent looks wrong, let us know.",
  },
  "La impresión de prueba salió: revisa el papel.": {
    fr: "L'impression de test est sortie : vérifiez le papier.",
    en: "The test print came out: check the paper.",
  },
  "Imprimir comandas automáticamente": {
    fr: "Imprimer les bons automatiquement",
    en: "Print tickets automatically",
  },
  "Cada pedido nuevo de esta sucursal sale en papel al entrar, sin tocar nada.": {
    fr: "Chaque nouvelle commande de cette succursale sort sur papier à son arrivée, sans rien toucher.",
    en: "Every new order for this branch comes out on paper as it arrives, hands-free.",
  },
  "Ancho del papel": { fr: "Largeur du papier", en: "Paper width" },
  "La conexión queda guardada en este aparato: al volver a abrir Cocina, la app intenta reconectar sola.": {
    fr: "La connexion reste enregistrée sur cet appareil : en rouvrant la Cuisine, l'app essaie de se reconnecter toute seule.",
    en: "The connection stays saved on this device: when you reopen the Kitchen, the app tries to reconnect on its own.",
  },
  "Imprimir en la impresora": {
    fr: "Imprimer sur l'imprimante",
    en: "Print on the printer",
  },
  "No se pudo imprimir la comanda del pedido {code}.": {
    fr: "Impossible d'imprimer le bon de la commande {code}.",
    en: "The ticket for order {code} could not be printed.",
  },
  "Descartar": { fr: "Ignorer", en: "Dismiss" },
  "Delivery Exprés": { fr: "Livraison express", en: "Express delivery" },
  "NOTAS": { fr: "NOTES", en: "NOTES" },
  "Comanda": { fr: "Bon de cuisine", en: "Kitchen ticket" },
  "Recibido {time}": { fr: "Reçue {time}", en: "Received {time}" },
  "hace {minutes} min": { fr: "il y a {minutes} min", en: "{minutes} min ago" },
  "hace un momento": { fr: "à l'instant", en: "just now" },
  "Para recoger: {time}": {
    fr: "À récupérer : {time}",
    en: "Pickup: {time}",
  },
  "Para recoger lo antes posible": {
    fr: "À récupérer dès que possible",
    en: "Pickup as soon as possible",
  },
  "Entrega": { fr: "Livraison", en: "Delivery" },
  "Recogida": { fr: "À récupérer", en: "Pickup" },
  "Cliente": { fr: "Client", en: "Customer" },
  "Teléfono": { fr: "Téléphone", en: "Phone" },
  "Dirección": { fr: "Adresse", en: "Address" },
  "Departamento": { fr: "Appartement", en: "Unit" },
  "Entrega:": { fr: "Livraison :", en: "Handover:" },
  "Clave de acceso": { fr: "Code d'accès", en: "Access code" },
  "Notas": { fr: "Notes", en: "Notes" },
  "Pagado": { fr: "Payée", en: "Paid" },
  "Paga al recoger": { fr: "Paie à la récupération", en: "Pays at pickup" },
  "Pago pendiente": { fr: "Paiement en attente", en: "Payment pending" },
  "Avisar por WhatsApp": {
    fr: "Prévenir par WhatsApp",
    en: "Notify on WhatsApp",
  },
  "Repartidor:": { fr: "Livreur :", en: "Courier:" },
  "Asignar repartidor": { fr: "Assigner un livreur", en: "Assign a courier" },
  "Sin asignar": { fr: "Sans assignation", en: "Unassigned" },
  "Va al restaurante": { fr: "S'en va au restaurant", en: "Heading to the restaurant" },
  "En el restaurante": { fr: "Au restaurant", en: "At the restaurant" },
  "Va en camino": { fr: "En route", en: "On the way" },
  "Sonido de alerta": { fr: "Son d'alerte", en: "Alert sound" },
  "Activado": { fr: "Activé", en: "On" },
  "Silenciado": { fr: "Silencieux", en: "Muted" },
  "Toca la pantalla una vez para activar el sonido de pedidos nuevos.": {
    fr: "Touche l'écran une fois pour activer le son des nouvelles commandes.",
    en: "Tap the screen once to enable the new-order sound.",
  },
  // Repartidor (portal)
  "Portal del repartidor": {
    fr: "Portail du livreur",
    en: "Courier portal",
  },
  "¿Quién eres? Elige tu nombre para ver tus entregas.": {
    fr: "Qui es-tu ? Choisis ton nom pour voir tes livraisons.",
    en: "Who are you? Pick your name to see your deliveries.",
  },
  "Todavía no hay repartidores. El dueño los agrega en el Portal, en la sección Repartidores.":
    {
      fr: "Il n'y a pas encore de livreurs. Le propriétaire les ajoute dans le Portail, section Livreurs.",
      en: "There are no couriers yet. The owner adds them in the Portal, in the Couriers section.",
    },
  "Cambiar": { fr: "Changer", en: "Change" },
  "Entregas disponibles": { fr: "Livraisons disponibles", en: "Available deliveries" },
  "Mis entregas": { fr: "Mes livraisons", en: "My deliveries" },
  "No hay entregas listas esperando repartidor.": {
    fr: "Aucune livraison prête en attente d'un livreur.",
    en: "No ready deliveries waiting for a courier.",
  },
  "No tienes entregas en curso.": {
    fr: "Tu n'as aucune livraison en cours.",
    en: "You have no deliveries in progress.",
  },
  "Aceptar entrega": { fr: "Accepter la livraison", en: "Accept delivery" },
  "Llegué al restaurante": {
    fr: "Je suis arrivé au restaurant",
    en: "I arrived at the restaurant",
  },
  "Recogí el pedido": { fr: "J'ai récupéré la commande", en: "I picked up the order" },
  "Ya llegué: avisar al cliente por SMS": {
    fr: "Je suis arrivé : prévenir le client par SMS",
    en: "I'm here: text the customer",
  },
  "Aviso enviado": { fr: "Avis envoyé", en: "Notice sent" },
  "Marcar entregado": { fr: "Marquer livrée", en: "Mark delivered" },
  "Foto de la entrega": { fr: "Photo de la livraison", en: "Delivery photo" },
  "Toma una foto del pedido en la puerta para poder marcarlo entregado.": {
    fr: "Prends une photo de la commande à la porte pour pouvoir la marquer livrée.",
    en: "Take a photo of the order at the door to mark it delivered.",
  },
  "Tomar foto": { fr: "Prendre une photo", en: "Take photo" },
  "Subiendo foto…": { fr: "Envoi de la photo…", en: "Uploading photo…" },
  "Foto lista": { fr: "Photo prête", en: "Photo ready" },
  "Cambiar foto": { fr: "Changer la photo", en: "Change photo" },
  "Cómo llegar": { fr: "Itinéraire", en: "Directions" },
  "Ir a la dirección en Google Maps": {
    fr: "Aller à l'adresse dans Google Maps",
    en: "Go to the address in Google Maps",
  },
  "Abrir en Google Maps la ruta a la dirección del pedido #{id}": {
    fr: "Ouvrir dans Google Maps l'itinéraire vers l'adresse de la commande #{id}",
    en: "Open the route to order #{id}'s address in Google Maps",
  },
  "Llamar al cliente": { fr: "Appeler le client", en: "Call the customer" },
  "Distancia": { fr: "Distance", en: "Distance" },
  "Compartiendo tu ubicación con el cliente mientras vas en camino.": {
    fr: "Ta position est partagée avec le client pendant que tu es en route.",
    en: "Your location is shared with the customer while you're on the way.",
  },
  "Activa la ubicación de tu teléfono para compartir el recorrido.": {
    fr: "Active la localisation de ton téléphone pour partager le trajet.",
    en: "Turn on your phone's location to share the trip.",
  },
  "Destino": { fr: "Destination", en: "Destination" },
  "Dejar en la puerta": { fr: "Laisser à la porte", en: "Leave at the door" },
  "Entregar en persona": { fr: "Remettre en personne", en: "Hand it to the person" },
});
Object.assign(STRINGS, {
  // Portal: navegación y sucursales
  "Portal del restaurante": {
    fr: "Portail du restaurant",
    en: "Restaurant portal",
  },
  "Sucursales": { fr: "Succursales", en: "Branches" },
  "Menú": { fr: "Menu", en: "Menu" },
  "Repartidores": { fr: "Livreurs", en: "Couriers" },
  "Reportes": { fr: "Rapports", en: "Reports" },
  "Opiniones": { fr: "Avis", en: "Feedback" },
  "Promociones": { fr: "Promotions", en: "Promotions" },
  "Marketing": { fr: "Marketing", en: "Marketing" },
  "Avisos SMS": { fr: "Avis SMS", en: "SMS notices" },
  "Estado y horarios": { fr: "État et horaires", en: "Status and hours" },
  "Sucursal activa": { fr: "Succursale active", en: "Branch active" },
  "Recibe pedidos nuevos": {
    fr: "Reçoit de nouvelles commandes",
    en: "Accepts new orders",
  },
  "Cerrada por el momento (pausa)": {
    fr: "Fermée pour le moment (pause)",
    en: "Closed for now (paused)",
  },
  "Pausa temporal sin tocar el horario": {
    fr: "Pause temporaire sans toucher aux horaires",
    en: "Temporary pause without changing the hours",
  },
  "Abierto 24 horas": { fr: "Ouvert 24 heures", en: "Open 24 hours" },
  "Este día": { fr: "Ce jour-là", en: "This day" },
  "Cerrado este día": { fr: "Fermé ce jour-là", en: "Closed this day" },
  "Abre": { fr: "Ouvre", en: "Opens" },
  "Cierra": { fr: "Ferme", en: "Closes" },
  "WhatsApp para avisos": {
    fr: "WhatsApp pour les avis",
    en: "WhatsApp for notices",
  },
  "Número de WhatsApp de la sucursal (con código de país). El cliente lo usa desde su seguimiento para avisar al restaurante.":
    {
      fr: "Numéro WhatsApp de la succursale (avec l'indicatif du pays). Le client l'utilise depuis son suivi pour prévenir le restaurant.",
      en: "The branch's WhatsApp number (with country code). Customers use it from their tracking page to message the restaurant.",
    },
  "Ej.: 15145551234": { fr: "Ex. : 15145551234", en: "E.g.: 15145551234" },
  "Probar": { fr: "Tester", en: "Test" },
  "Guardado": { fr: "Enregistré", en: "Saved" },
  "Guardando…": { fr: "Enregistrement…", en: "Saving…" },
  "No se pudo guardar. Inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer. Réessaie.",
    en: "Couldn't save. Try again.",
  },
  "Disponibilidad por sucursal": {
    fr: "Disponibilité par succursale",
    en: "Availability by branch",
  },
  "Platillos que no se venden en esta sucursal": {
    fr: "Plats non vendus dans cette succursale",
    en: "Dishes not sold at this branch",
  },
  "Opciones que no se pueden elegir en esta sucursal": {
    fr: "Options impossibles à choisir dans cette succursale",
    en: "Options that can't be chosen at this branch",
  },
  "Disponible": { fr: "Disponible", en: "Available" },
  "No disponible": { fr: "Non disponible", en: "Unavailable" },
  // Portal: menú editable
  "Platillos": { fr: "Plats", en: "Dishes" },
  "Agregar platillo": { fr: "Ajouter un plat", en: "Add dish" },
  "Nombre": { fr: "Nom", en: "Name" },
  "Descripción": { fr: "Description", en: "Description" },
  "Categoría": { fr: "Catégorie", en: "Category" },
  "Precios por presentación": {
    fr: "Prix par présentation",
    en: "Prices by size",
  },
  "Presentación": { fr: "Présentation", en: "Size" },
  "Precio": { fr: "Prix", en: "Price" },
  "Foto": { fr: "Photo", en: "Photo" },
  "Subir foto": { fr: "Téléverser une photo", en: "Upload photo" },
  "Subiendo…": { fr: "Téléversement…", en: "Uploading…" },
  "Foto de referencia": { fr: "Photo de référence", en: "Reference photo" },
  "Sin foto": { fr: "Sans photo", en: "No photo" },
  "Visible para los clientes": {
    fr: "Visible pour les clients",
    en: "Visible to customers",
  },
  "Oculto": { fr: "Masqué", en: "Hidden" },
  "Nuevo platillo": { fr: "Nouveau plat", en: "New dish" },
  "Ej.: Sopes de tinga": { fr: "Ex. : sopes de tinga", en: "E.g.: Tinga sopes" },
  "Describe el platillo…": {
    fr: "Décris le plat…",
    en: "Describe the dish…",
  },
  "Crear platillo": { fr: "Créer le plat", en: "Create dish" },
  "Escribe el nombre del platillo.": {
    fr: "Écris le nom du plat.",
    en: "Enter the dish name.",
  },
  "Pon al menos una presentación con precio.": {
    fr: "Mets au moins une présentation avec un prix.",
    en: "Add at least one size with a price.",
  },
  "Quitar presentación": {
    fr: "Retirer la présentation",
    en: "Remove size",
  },
  "Agregar presentación": {
    fr: "Ajouter une présentation",
    en: "Add size",
  },
  "Ej.: Grande": { fr: "Ex. : Grand", en: "E.g.: Large" },
  // Portal: secciones del menú (administrables por el dueño)
  "Secciones del menú": { fr: "Sections du menu", en: "Menu sections" },
  "El orden y la visibilidad de las secciones que ven los clientes en Inicio. Al ocultar una sección, sus platillos dejan de verse y de pedirse hasta que la vuelvas a mostrar.": {
    fr: "L'ordre et la visibilité des sections que les clients voient à l'accueil. Si tu masques une section, ses plats ne s'affichent plus et ne peuvent plus être commandés jusqu'à ce que tu la montres de nouveau.",
    en: "The order and visibility of the sections customers see on Home. When you hide a section, its dishes stop showing and can't be ordered until you show it again.",
  },
  "No se pudieron cargar las secciones.": {
    fr: "Impossible de charger les sections.",
    en: "The sections couldn't be loaded.",
  },
  "Nombre de la sección nueva": {
    fr: "Nom de la nouvelle section",
    en: "New section name",
  },
  "Ej.: Mariscos": { fr: "Ex. : fruits de mer", en: "E.g.: Seafood" },
  "Agregar sección": { fr: "Ajouter une section", en: "Add section" },
  "1 platillo": { fr: "1 plat", en: "1 dish" },
  "{count} platillos": { fr: "{count} plats", en: "{count} dishes" },
  "Sin platillos": { fr: "Aucun plat", en: "No dishes" },
  "Visible en Inicio": { fr: "Visible à l'accueil", en: "Visible on Home" },
  "Oculta en Inicio": { fr: "Masquée à l'accueil", en: "Hidden on Home" },
  "Subir «{name}»": { fr: "Monter «{name}»", en: "Move “{name}” up" },
  "Bajar «{name}»": { fr: "Descendre «{name}»", en: "Move “{name}” down" },
  "Renombrar": { fr: "Renommer", en: "Rename" },
  "Nombre nuevo": { fr: "Nouveau nom", en: "New name" },
  "Borrar": { fr: "Supprimer", en: "Delete" },
  "Borrar sección": { fr: "Supprimer la section", en: "Delete section" },
  "¿Borrar la sección «{name}»? Ya no tiene platillos.": {
    fr: "Supprimer la section «{name}» ? Elle n'a plus de plats.",
    en: "Delete the section “{name}”? It has no dishes left.",
  },
  "Primero mueve o elimina sus platillos para poder borrar esta sección.": {
    fr: "Déplace ou supprime d'abord ses plats pour pouvoir supprimer cette section.",
    en: "Move or delete its dishes first to be able to delete this section.",
  },
  "Sección «{name}» creada: aparece al final de Inicio. Para llenarla, toca «Platillos» en su fila y marca los que quieras agregar.": {
    fr: "Section «{name}» créée : elle apparaît à la fin de l'accueil. Pour la remplir, touche «Plats» dans sa rangée et coche ceux que tu veux y ajouter.",
    en: "Section “{name}” created: it shows at the end of Home. To fill it, tap “Dishes” on its row and check the ones you want to add.",
  },
  "Agregar platillos": { fr: "Ajouter des plats", en: "Add dishes" },
  "Platillos de «{name}»": {
    fr: "Plats de «{name}»",
    en: "Dishes in “{name}”",
  },
  "Un platillo solo puede estar en una categoría; al marcarlo aquí se mueve desde donde esté.": {
    fr: "Un plat ne peut être que dans une seule catégorie ; en le cochant ici, il y est déplacé depuis celle où il se trouve.",
    en: "A dish can only be in one category; checking it here moves it from wherever it is.",
  },
  "Ya está aquí": { fr: "Déjà ici", en: "Already here" },
  "Mover a…": { fr: "Déplacer vers…", en: "Move to…" },
  "Mover 1 platillo aquí": {
    fr: "Déplacer 1 plat ici",
    en: "Move 1 dish here",
  },
  "Mover {count} platillos aquí": {
    fr: "Déplacer {count} plats ici",
    en: "Move {count} dishes here",
  },
  "Marca los platillos que quieras traer a esta sección.": {
    fr: "Coche les plats que tu veux amener dans cette section.",
    en: "Check the dishes you want to bring into this section.",
  },
  "Ningún platillo coincide con tu búsqueda.": {
    fr: "Aucun plat ne correspond à ta recherche.",
    en: "No dish matches your search.",
  },
  "1 platillo se movió a «{name}».": {
    fr: "1 plat a été déplacé dans «{name}».",
    en: "1 dish moved to “{name}”.",
  },
  "{count} platillos se movieron a «{name}».": {
    fr: "{count} plats ont été déplacés dans «{name}».",
    en: "{count} dishes moved to “{name}”.",
  },
  "«{dish}» se movió a «{name}».": {
    fr: "«{dish}» a été déplacé dans «{name}».",
    en: "“{dish}” moved to “{name}”.",
  },
  "Un platillo puede estar en varias categorías a la vez; marcarlo aquí NO lo quita de las demás.": {
    fr: "Un plat peut être dans plusieurs catégories à la fois ; le cocher ici ne le retire PAS des autres.",
    en: "A dish can be in several categories at once; checking it here does NOT remove it from the others.",
  },
  "También en: {names}": {
    fr: "Aussi dans : {names}",
    en: "Also in: {names}",
  },
  "Está en: {names}": {
    fr: "Actuellement dans : {names}",
    en: "Currently in: {names}",
  },
  "Agregar 1 platillo a esta sección": {
    fr: "Ajouter 1 plat à cette section",
    en: "Add 1 dish to this section",
  },
  "Agregar {count} platillos a esta sección": {
    fr: "Ajouter {count} plats à cette section",
    en: "Add {count} dishes to this section",
  },
  "Marca los platillos que quieras agregar a esta sección.": {
    fr: "Coche les plats que tu veux ajouter à cette section.",
    en: "Check the dishes you want to add to this section.",
  },
  "1 platillo se agregó a «{name}».": {
    fr: "1 plat a été ajouté à «{name}».",
    en: "1 dish was added to “{name}”.",
  },
  "{count} platillos se agregaron a «{name}».": {
    fr: "{count} plats ont été ajoutés à «{name}».",
    en: "{count} dishes were added to “{name}”.",
  },
  "«{dish}» ya no está en «{name}».": {
    fr: "«{dish}» n'est plus dans «{name}».",
    en: "“{dish}” is no longer in “{name}”.",
  },
  "No se pudieron guardar los platillos. Inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer les plats. Réessaie.",
    en: "The dishes couldn't be saved. Try again.",
  },
  "Un platillo debe estar en al menos una categoría.": {
    fr: "Un plat doit être dans au moins une catégorie.",
    en: "A dish must be in at least one category.",
  },
  "Ese platillo no está en esa sección.": {
    fr: "Ce plat n'est pas dans cette section.",
    en: "That dish is not in that section.",
  },
  "No se pudieron mover los platillos. Inténtalo de nuevo.": {
    fr: "Impossible de déplacer les plats. Réessaie.",
    en: "The dishes couldn't be moved. Try again.",
  },
  "Uno de los platillos ya no está en el menú.": {
    fr: "L'un des plats n'est plus dans le menu.",
    en: "One of the dishes is no longer on the menu.",
  },
  "La sección ahora se llama «{name}» y sus platillos se movieron con ella.": {
    fr: "La section s'appelle maintenant «{name}» et ses plats ont suivi.",
    en: "The section is now called “{name}” and its dishes moved with it.",
  },
  "Sección «{name}» oculta: sus platillos no se ven ni se pueden pedir.": {
    fr: "Section «{name}» masquée : ses plats ne s'affichent plus et ne peuvent plus être commandés.",
    en: "Section “{name}” hidden: its dishes no longer show and can't be ordered.",
  },
  "Sección «{name}» visible otra vez en Inicio.": {
    fr: "Section «{name}» de nouveau visible à l'accueil.",
    en: "Section “{name}” is visible on Home again.",
  },
  "Sección «{name}» borrada.": {
    fr: "Section «{name}» supprimée.",
    en: "Section “{name}” deleted.",
  },
  "El orden de las secciones se actualizó.": {
    fr: "L'ordre des sections a été mis à jour.",
    en: "The section order was updated.",
  },
  "No se pudo guardar la sección. Inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer la section. Réessaie.",
    en: "The section couldn't be saved. Try again.",
  },
  "Escribe el nombre de la sección.": {
    fr: "Écris le nom de la section.",
    en: "Enter the section name.",
  },
  "Escribe el nombre nuevo de la sección.": {
    fr: "Écris le nouveau nom de la section.",
    en: "Enter the section's new name.",
  },
  "Esa sección ya no está en el menú.": {
    fr: "Cette section n'est plus dans le menu.",
    en: "That section is no longer on the menu.",
  },
  "Ya hay una sección llamada «{name}».": {
    fr: "Il y a déjà une section appelée «{name}».",
    en: "There is already a section called “{name}”.",
  },
  "La sección «{name}» todavía tiene {count} platillos: muévelos a otra sección o elimínalos antes de borrarla.": {
    fr: "La section «{name}» a encore {count} plats : déplace-les dans une autre section ou supprime-les avant de la supprimer.",
    en: "The section “{name}” still has {count} dishes: move them to another section or delete them before deleting it.",
  },
  // Portal: repartidores
  "Agregar repartidor": { fr: "Ajouter un livreur", en: "Add courier" },
  "Nombre del repartidor": { fr: "Nom du livreur", en: "Courier name" },
  "Ej.: Juan Pérez": { fr: "Ex. : Jean Dupont", en: "E.g.: John Smith" },
  "Teléfono": { fr: "Téléphone", en: "Phone" },
  "Activo": { fr: "Actif", en: "Active" },
  "Desactivado": { fr: "Désactivé", en: "Deactivated" },
  "Desactivar": { fr: "Désactiver", en: "Deactivate" },
  "Activar": { fr: "Activer", en: "Activate" },
  "Sin repartidores todavía. Agrega el primero con el formulario.": {
    fr: "Pas encore de livreurs. Ajoute le premier avec le formulaire.",
    en: "No couriers yet. Add the first one with the form.",
  },
  "Escribe el nombre y el teléfono del repartidor.": {
    fr: "Écris le nom et le téléphone du livreur.",
    en: "Enter the courier's name and phone.",
  },
  // Portal: reportes
  "Reporte de ventas": { fr: "Rapport de ventes", en: "Sales report" },
  "Día": { fr: "Jour", en: "Day" },
  "Semana": { fr: "Semaine", en: "Week" },
  "Mes": { fr: "Mois", en: "Month" },
  "Fecha": { fr: "Date", en: "Date" },
  "Descargar PDF": { fr: "Télécharger le PDF", en: "Download PDF" },
  "Generando el PDF…": { fr: "Génération du PDF…", en: "Generating the PDF…" },
  "Pedidos": { fr: "Commandes", en: "Orders" },
  "Ventas por sucursal": { fr: "Ventes par succursale", en: "Sales by branch" },
  "Ventas por día": { fr: "Ventes par jour", en: "Sales by day" },
  "Pagados en línea": { fr: "Payées en ligne", en: "Paid online" },
  "Por pagar al recoger": {
    fr: "À payer à la récupération",
    en: "Pay at pickup",
  },
  "Para recoger": { fr: "À récupérer", en: "Pickup" },
  "A domicilio": { fr: "Livraison", en: "Delivery" },
  "Sin ventas en este periodo.": {
    fr: "Aucune vente dans cette période.",
    en: "No sales in this period.",
  },
  "Anterior": { fr: "Précédent", en: "Previous" },
  "Siguiente": { fr: "Suivant", en: "Next" },
  // Portal: opiniones
  "Opiniones de los clientes": {
    fr: "Avis des clients",
    en: "Customer feedback",
  },
  "Sin opiniones todavía.": { fr: "Pas encore d'avis.", en: "No feedback yet." },
  "Atendida": { fr: "Traitée", en: "Handled" },
  "Marcar atendida": { fr: "Marquer traitée", en: "Mark handled" },
  "Sin comentario": { fr: "Sans commentaire", en: "No comment" },
  "Problemas:": { fr: "Problèmes :", en: "Issues:" },
  // Portal: promociones
  "Nueva promoción": { fr: "Nouvelle promotion", en: "New promotion" },
  "Crear promoción": { fr: "Créer la promotion", en: "Create promotion" },
  "Tipo": { fr: "Type", en: "Type" },
  "Porcentaje de descuento": {
    fr: "Pourcentage de réduction",
    en: "Percentage discount",
  },
  "Compra X y llévate Y (2×1)": {
    fr: "Achète X et obtiens Y (2 pour 1)",
    en: "Buy X get Y (BOGO)",
  },
  "Código": { fr: "Code", en: "Code" },
  "Ej.: BIENVENIDA10": { fr: "Ex. : BIENVENUE10", en: "E.g.: WELCOME10" },
  "Porcentaje (1–90)": { fr: "Pourcentage (1–90)", en: "Percentage (1–90)" },
  "¿En qué aplica?": { fr: "Ça s'applique à quoi ?", en: "What does it apply to?" },
  "En todo el pedido": { fr: "À toute la commande", en: "The whole order" },
  "Solo en los platillos que elija": {
    fr: "Seulement aux plats choisis",
    en: "Only the dishes I pick",
  },
  "Elige los platillos": { fr: "Choisis les plats", en: "Pick the dishes" },
  "Platillo del 2×1": { fr: "Plat du 2 pour 1", en: "BOGO dish" },
  "Compra": { fr: "Achète", en: "Buy" },
  "Llévate": { fr: "Obtiens", en: "Get" },
  "Compra mínima (opcional)": {
    fr: "Achat minimum (optionnel)",
    en: "Minimum order (optional)",
  },
  "Sin mínimo": { fr: "Sans minimum", en: "No minimum" },
  "Desde (opcional)": { fr: "À partir de (optionnel)", en: "Starts (optional)" },
  "Hasta (opcional)": { fr: "Jusqu'à (optionnel)", en: "Ends (optional)" },
  "Activa": { fr: "Active", en: "Active" },
  "Apagada": { fr: "Éteinte", en: "Off" },
  "Sin promociones todavía. Crea la primera con el formulario.": {
    fr: "Pas encore de promotions. Crée la première avec le formulaire.",
    en: "No promotions yet. Create the first one with the form.",
  },
  "Escribe un código para la promoción.": {
    fr: "Écris un code pour la promotion.",
    en: "Enter a code for the promotion.",
  },
  "Elige al menos un platillo para el descuento.": {
    fr: "Choisis au moins un plat pour la réduction.",
    en: "Pick at least one dish for the discount.",
  },
  "Elige el platillo del 2×1.": {
    fr: "Choisis le plat du 2 pour 1.",
    en: "Pick the BOGO dish.",
  },
  "Resumen de campañas": { fr: "Résumé des campagnes", en: "Campaign summary" },
  "Campañas activas": { fr: "Campagnes actives", en: "Active campaigns" },
  "Campañas": { fr: "Campagnes", en: "Campaigns" },
  // Portal: marketing
  "Portada e identidad": { fr: "Accueil et identité", en: "Cover and branding" },
  "Título principal": { fr: "Titre principal", en: "Main headline" },
  "Subtítulo": { fr: "Sous-titre", en: "Subtitle" },
  "Platillo del botón de la portada": {
    fr: "Plat du bouton de l'accueil",
    en: "Cover button dish",
  },
  "Sin platillo (baja al menú)": {
    fr: "Aucun plat (descend au menu)",
    en: "No dish (scrolls to the menu)",
  },
  "Foto de fondo de la portada": {
    fr: "Photo de fond de l'accueil",
    en: "Cover background photo",
  },
  "Logotipo": { fr: "Logo", en: "Logo" },
  "Subir logotipo": { fr: "Téléverser le logo", en: "Upload logo" },
  "Platillos destacados («Los favoritos»)": {
    fr: "Plats en vedette (« Les favoris »)",
    en: "Featured dishes (“Favourites”)",
  },
  "Banner de oferta del final": {
    fr: "Bannière d'offre de la fin",
    en: "End-of-page offer banner",
  },
  "Insignia": { fr: "Badge", en: "Badge" },
  "Título de la oferta": { fr: "Titre de l'offre", en: "Offer title" },
  "Texto de la oferta": { fr: "Texte de l'offre", en: "Offer text" },
  "Platillo del botón de la oferta": {
    fr: "Plat du bouton de l'offre",
    en: "Offer button dish",
  },
  "Sin botón a un platillo": {
    fr: "Pas de bouton vers un plat",
    en: "No dish button",
  },
  "Si el título va vacío, el banner no se muestra.": {
    fr: "Si le titre est vide, la bannière ne s'affiche pas.",
    en: "If the title is empty, the banner isn't shown.",
  },
  // Portal: SMS
  "Conexión de Twilio": { fr: "Connexion Twilio", en: "Twilio connection" },
  "Avisos automáticos encendidos": {
    fr: "Avis automatiques activés",
    en: "Automatic notices on",
  },
  "Sin conectar": { fr: "Non connecté", en: "Not connected" },
  "Conectado": { fr: "Connecté", en: "Connected" },
  "Número de Twilio": { fr: "Numéro Twilio", en: "Twilio number" },
  "Ej.: +14505551234": { fr: "Ex. : +14505551234", en: "E.g.: +14505551234" },
  "Token guardado": { fr: "Jeton enregistré", en: "Token saved" },
  "Sin token guardado": { fr: "Aucun jeton enregistré", en: "No token saved" },
  "Pega un token nuevo solo si lo cambiaste en Twilio.": {
    fr: "Colle un nouveau jeton seulement si tu l'as changé dans Twilio.",
    en: "Paste a new token only if you changed it in Twilio.",
  },
  "¿Qué momentos se avisan?": {
    fr: "Quels moments sont annoncés ?",
    en: "Which moments send a notice?",
  },
  "Pedido recibido": { fr: "Commande reçue", en: "Order received" },
  "En preparación": { fr: "En préparation", en: "Being prepared" },
  "Listo para recoger": { fr: "Prête à récupérer", en: "Ready for pickup" },
  "En camino": { fr: "En route", en: "On the way" },
  "El repartidor llegó": { fr: "Le livreur est arrivé", en: "Courier arrived" },
  "Entregado": { fr: "Livrée", en: "Delivered" },
  "Enviar SMS de prueba": { fr: "Envoyer un SMS de test", en: "Send a test SMS" },
  "Teléfono para la prueba": {
    fr: "Téléphone pour le test",
    en: "Phone for the test",
  },
  "Enviando…": { fr: "Envoi…", en: "Sending…" },
  "Registro de avisos": { fr: "Registre des avis", en: "Notice log" },
  "Sin avisos todavía.": { fr: "Pas encore d'avis.", en: "No notices yet." },
  "Enviado": { fr: "Envoyé", en: "Sent" },
  "Error": { fr: "Erreur", en: "Error" },
  "Omitido": { fr: "Omis", en: "Skipped" },
  "Prueba": { fr: "Test", en: "Test" },
  // Textos del servidor reutilizados
  "2×1": { fr: "2 pour 1", en: "Buy one get one" },
  "Compra {buy} y llévate {get}": {
    fr: "Achète {buy} et obtiens {get}",
    en: "Buy {buy} get {get}",
  },
  "en": { fr: "sur", en: "on" },
  "{percent}% de descuento": {
    fr: "{percent} % de réduction",
    en: "{percent}% off",
  },
  "en todo el pedido": { fr: "sur toute la commande", en: "on the whole order" },
  "El Mariachi: este es un mensaje de prueba de Pozoleria El Mariachi. Si te llegó, los avisos automáticos de pedidos por SMS ya funcionan.":
    {
      fr: "El Mariachi : ceci est un message de test de Pozoleria El Mariachi. Si tu l'as reçu, les avis automatiques de commandes par SMS fonctionnent déjà.",
      en: "El Mariachi: this is a test message from Pozoleria El Mariachi. If you got it, the automatic order SMS notices are working.",
    },
  "Cupón aplicado: {description}.": {
    fr: "Code appliqué : {description}.",
    en: "Coupon applied: {description}.",
  },
  "El cupón «{code}» no existe. Revisa el código e inténtalo de nuevo.": {
    fr: "Le code « {code} » n'existe pas. Vérifie le code et réessaie.",
    en: "The coupon “{code}” doesn't exist. Check the code and try again.",
  },
  "El cupón «{code}» no está activo ahora.": {
    fr: "Le code « {code} » n'est pas actif en ce moment.",
    en: "The coupon “{code}” isn't active right now.",
  },
  "El cupón «{code}» ya venció.": {
    fr: "Le code « {code} » est expiré.",
    en: "The coupon “{code}” has expired.",
  },
  "El cupón «{code}» aplica en pedidos desde {min} y tu subtotal es {subtotal}.": {
    fr: "Le code « {code} » s'applique aux commandes dès {min} et ton sous-total est {subtotal}.",
    en: "The coupon “{code}” applies to orders from {min} and your subtotal is {subtotal}.",
  },
  "El cupón «{code}» todavía no empieza: estará vigente desde el {date}.": {
    fr: "Le code « {code} » n'a pas encore commencé : il sera valide à partir du {date}.",
    en: "The coupon “{code}” hasn't started yet: it will be valid from {date}.",
  },
  "Twilio aceptó el mensaje (estado: {status}). Revisa ese teléfono: debe llegar en segundos.":
    {
      fr: "Twilio a accepté le message (état : {status}). Vérifie ce téléphone : il doit arriver en quelques secondes.",
      en: "Twilio accepted the message (status: {status}). Check that phone: it should arrive in seconds.",
    },
  "Twilio no mandó el mensaje: {detail}": {
    fr: "Twilio n'a pas envoyé le message : {detail}",
    en: "Twilio didn't send the message: {detail}",
  },
  "Twilio no mandó el aviso: {detail}": {
    fr: "Twilio n'a pas envoyé l'avis : {detail}",
    en: "Twilio didn't send the notice: {detail}",
  },
  "Aviso enviado por SMS: el cliente sabe que ya llegaste.": {
    fr: "Avis envoyé par SMS : le client sait que tu es arrivé.",
    en: "Notice sent by SMS: the customer knows you've arrived.",
  },
  "Los avisos SMS están apagados en el Portal. Llama al cliente o avísale por WhatsApp.":
    {
      fr: "Les avis SMS sont éteints dans le Portail. Appelle le client ou préviens-le par WhatsApp.",
      en: "SMS notices are off in the Portal. Call the customer or message them on WhatsApp.",
    },
  "El aviso de «ya llegué» está apagado en el Portal. Llama al cliente o avísale por WhatsApp.":
    {
      fr: "L'avis « je suis arrivé » est éteint dans le Portail. Appelle le client ou préviens-le par WhatsApp.",
      en: "The “I'm here” notice is off in the Portal. Call the customer or message them on WhatsApp.",
    },
  "Falta conectar Twilio en el Portal: el aviso no salió. Llama al cliente.": {
    fr: "Il manque la connexion Twilio dans le Portail : l'avis n'est pas parti. Appelle le client.",
    en: "Twilio isn't connected in the Portal: the notice didn't go out. Call the customer.",
  },
  "El teléfono del cliente no sirve para SMS. Llama al cliente.": {
    fr: "Le téléphone du client ne sert pas pour les SMS. Appelle le client.",
    en: "The customer's phone can't receive SMS. Call the customer.",
  },
  "La opción «{option}» no está disponible en esta sucursal. Elige otra opción.":
    {
      fr: "L'option « {option} » n'est pas disponible dans cette succursale. Choisis-en une autre.",
      en: "The option “{option}” isn't available at this branch. Please choose another one.",
    },
  "Esa sucursal está desactivada y no recibe pedidos.": {
    fr: "Cette succursale est désactivée et ne reçoit pas de commandes.",
    en: "That branch is deactivated and isn't taking orders.",
  },
  "Esa sucursal está cerrada por el momento. Inténtalo más tarde.": {
    fr: "Cette succursale est fermée pour le moment. Réessaie plus tard.",
    en: "That branch is closed for now. Please try again later.",
  },
  "Esa sucursal está fuera de su horario. Ábrela o ajusta el horario en el portal si quieres recibir este pedido.":
    {
      fr: "Cette succursale est hors de ses heures d'ouverture. Ouvre-la ou ajuste les horaires dans le portail si tu veux recevoir cette commande.",
      en: "That branch is outside its opening hours. Open it or adjust the hours in the portal if you want to take this order.",
    },
  "Esa selección ya no está en el menú. Actualiza la página e inténtalo de nuevo.":
    {
      fr: "Cette sélection n'est plus au menu. Actualise la page et réessaie.",
      en: "That selection is no longer on the menu. Refresh the page and try again.",
    },
  "Ese platillo no se vende en esta sucursal. Elige otra sucursal o quítalo del pedido.":
    {
      fr: "Ce plat n'est pas vendu dans cette succursale. Choisis une autre succursale ou retire-le de la commande.",
      en: "That dish isn't sold at this branch. Choose another branch or remove it from the order.",
    },
  "Esa selección no es válida para este platillo.": {
    fr: "Cette sélection n'est pas valide pour ce plat.",
    en: "That selection isn't valid for this dish.",
  },
  "El cupón no existe o ya no está activo.": {
    fr: "Le code n'existe pas ou n'est plus actif.",
    en: "The coupon doesn't exist or is no longer active.",
  },
  "Ese cupón todavía no empieza.": {
    fr: "Ce code n'a pas encore commencé.",
    en: "That coupon hasn't started yet.",
  },
  "Ese cupón ya venció.": { fr: "Ce code est expiré.", en: "That coupon has expired." },
  "Ese cupón pide un pedido mínimo de {min}.": {
    fr: "Ce code demande une commande minimale de {min}.",
    en: "That coupon requires a minimum order of {min}.",
  },
  "Escribe el código del cupón.": {
    fr: "Écris le code du coupon.",
    en: "Enter the coupon code.",
  },
  // Mensajes de WhatsApp (plantillas)
  "Hola, soy {name}. Mi pedido #{id} de El Mariachi: {summary}.": {
    fr: "Bonjour, je suis {name}. Ma commande #{id} chez El Mariachi : {summary}.",
    en: "Hi, I'm {name}. My El Mariachi order #{id}: {summary}.",
  },
  "Total: {total}.": { fr: "Total : {total}.", en: "Total: {total}." },
  "Recibimos tu pedido": { fr: "On a reçu ta commande", en: "We received your order" },
  "Ya está en preparación": {
    fr: "Elle est déjà en préparation",
    en: "It's already being prepared",
  },
  "Ya está listo para recoger": {
    fr: "Elle est prête à récupérer",
    en: "It's ready for pickup",
  },
  "Ya va en camino": { fr: "Elle est en route", en: "It's on its way" },
  "Ya fue entregado": { fr: "Elle a été livrée", en: "It was delivered" },
  "Hola {name}, tu pedido #{id} de El Mariachi: {stage}.": {
    fr: "Bonjour {name}, ta commande #{id} chez El Mariachi : {stage}.",
    en: "Hi {name}, your El Mariachi order #{id}: {stage}.",
  },
});
Object.assign(STRINGS, {
  "{percent}% de descuento en {dishes}": {
    fr: "{percent} % de réduction sur {dishes}",
    en: "{percent}% off {dishes}",
  },
  "{percent}% de descuento en todo tu pedido": {
    fr: "{percent} % de réduction sur toute ta commande",
    en: "{percent}% off your whole order",
  },
  "Compra {buy} y llévate {get} gratis en {dish}": {
    fr: "Achète {buy} et obtiens {get} gratuit sur {dish}",
    en: "Buy {buy} get {get} free on {dish}",
  },
  "un platillo": { fr: "un plat", en: "a dish" },
  " · en pedidos desde {min}": {
    fr: " · pour les commandes dès {min}",
    en: " · on orders from {min}",
  },
});
Object.assign(STRINGS, {
  "Combo de 6 tacos + bebida": {
    fr: "Combo de 6 tacos + boisson",
    en: "6-taco combo + drink",
  },
  "Arma tu combo con tus carnes favoritas. El sabor de México en Montréal.":
    {
      fr: "Compose ton combo avec tes viandes préférées. Le goût du Mexique à Montréal.",
      en: "Build your combo with your favourite meats. The taste of Mexico in Montréal.",
    },
});
Object.assign(STRINGS, {
  "Cupón {code}": { fr: "Code {code}", en: "Coupon {code}" },
});
Object.assign(STRINGS, {
  // Avisos de WhatsApp (cocina → cliente)
  "Avisarle que ya se entregó": {
    fr: "Le prévenir que c'est livré",
    en: "Let them know it's delivered",
  },
  "Avisarle que va en camino": {
    fr: "Le prévenir que c'est en route",
    en: "Let them know it's on the way",
  },
  "Avisarle que está listo": {
    fr: "Le prévenir que c'est prêt",
    en: "Let them know it's ready",
  },
  "Avisarle que se está preparando": {
    fr: "Le prévenir que ça se prépare",
    en: "Let them know it's being prepared",
  },
  "Avisarle que lo recibimos": {
    fr: "Le prévenir qu'on l'a reçu",
    en: "Let them know we received it",
  },
  "Avisarle que está listo para recoger": {
    fr: "Le prévenir que c'est prêt à récupérer",
    en: "Let them know it's ready for pickup",
  },
  "Hola{first}, te escribimos de Pozolería El Mariachi ({branch}) por tu pedido {code}: ":
    {
      fr: "Bonjour{first}, on t'écrit de Pozolería El Mariachi ({branch}) pour ta commande {code} : ",
      en: "Hi{first}, we're writing from Pozolería El Mariachi ({branch}) about your order {code}: ",
    },
  "tu pedido ya fue entregado. ¡Gracias por tu compra! Esperamos que lo disfrutes.":
    {
      fr: "ta commande a déjà été livrée. Merci pour ton achat ! On espère que tu vas te régaler.",
      en: "your order has already been delivered. Thanks for your purchase! We hope you enjoy it.",
    },
  "tu pedido ya salió del restaurante y va en camino a {address}. Puedes seguirlo en vivo en la app, en «Mi pedido».":
    {
      fr: "ta commande a quitté le restaurant et est en route vers {address}. Tu peux la suivre en direct dans l'app, dans « Ma commande ».",
      en: "your order has left the restaurant and is on its way to {address}. You can follow it live in the app, under “My order”.",
    },
  "tu dirección": { fr: "ton adresse", en: "your address" },
  "tu pedido ya está listo en el restaurante y en cuanto salga el repartidor va en camino a {address}.":
    {
      fr: "ta commande est déjà prête au restaurant et dès que le livreur partira, elle sera en route vers {address}.",
      en: "your order is already ready at the restaurant and as soon as the courier leaves, it will be on its way to {address}.",
    },
  "ya estamos preparando tu pedido.": {
    fr: "on prépare déjà ta commande.",
    en: "we're already preparing your order.",
  },
  "recibimos tu pedido y lo empezamos a preparar. Total: {total}.": {
    fr: "on a reçu ta commande et on commence à la préparer. Total : {total}.",
    en: "we received your order and are starting to prepare it. Total: {total}.",
  },
  "¡tu pedido ya está listo para recoger! Te esperamos en {branch}.": {
    fr: "ta commande est prête à récupérer ! On t'attend à {branch}.",
    en: "your order is ready for pickup! We'll be waiting at {branch}.",
  },
  "ya estamos preparando tu pedido{when}.": {
    fr: "on prépare déjà ta commande{when}.",
    en: "we're already preparing your order{when}.",
  },
  " para recogerlo hoy a las {time}": {
    fr: " à récupérer aujourd'hui à {time}",
    en: " for pickup today at {time}",
  },
  "recibimos tu pedido{when}. Total: {total}{pay}.": {
    fr: "on a reçu ta commande{when}. Total : {total}{pay}.",
    en: "we received your order{when}. Total: {total}{pay}.",
  },
  " para recoger hoy a las {time}": {
    fr: " à récupérer aujourd'hui à {time}",
    en: " for pickup today at {time}",
  },
  " (pagado en línea)": { fr: " (payée en ligne)", en: " (paid online)" },
  " (se paga al recoger)": {
    fr: " (à payer à la récupération)",
    en: " (pay at pickup)",
  },
  // Aviso de WhatsApp (cliente → restaurante)
  "Hola, soy {name}. Hice el pedido {code} en la app de Pozolería El Mariachi ({branch}):\n{lines}\nTotal: {total}":
    {
      fr: "Bonjour, je suis {name}. J'ai fait la commande {code} dans l'app de Pozolería El Mariachi ({branch}) :\n{lines}\nTotal : {total}",
      en: "Hi, I'm {name}. I placed order {code} in the Pozolería El Mariachi app ({branch}):\n{lines}\nTotal: {total}",
    },
  "\nEntrega a domicilio: {address}": {
    fr: "\nLivraison : {address}",
    en: "\nHome delivery: {address}",
  },
  "\nPara recoger{when}": {
    fr: "\nÀ récupérer{when}",
    en: "\nFor pickup{when}",
  },
  " hoy a las {time}": { fr: " aujourd'hui à {time}", en: " today at {time}" },
  " lo antes posible": { fr: " dès que possible", en: " as soon as possible" },
  "\nEstado en la app: {state}.\nLes aviso por WhatsApp por si no lo vieron en cocina. ¡Gracias!":
    {
      fr: "\nÉtat dans l'app : {state}.\nJe vous préviens par WhatsApp au cas où vous ne l'auriez pas vue en cuisine. Merci !",
      en: "\nStatus in the app: {state}.\nI'm messaging on WhatsApp in case you didn't see it in the kitchen. Thanks!",
    },
  "Listo para recoger": { fr: "Prête à récupérer", en: "Ready for pickup" },
  "Recibido": { fr: "Reçue", en: "Received" },
});
Object.assign(STRINGS, {
  "Obligatorio": { fr: "Obligatoire", en: "Required" },
  "Selección inválida": { fr: "Sélection invalide", en: "Invalid selection" },
  "Agregar al pedido": { fr: "Ajouter à la commande", en: "Add to order" },
  "Completa tu selección": {
    fr: "Complète ta sélection",
    en: "Complete your selection",
  },
  "Elige {n} taco(s) más": {
    fr: "Choisis encore {n} taco(s)",
    en: "Choose {n} more taco(s)",
  },
  "Elige tu salsa": { fr: "Choisis ta sauce", en: "Choose your salsa" },
  "Elige una o dos salsas": {
    fr: "Choisis une ou deux sauces",
    en: "Choose one or two salsas",
  },
  "Elige tu refresco": {
    fr: "Choisis ta boisson gazeuse",
    en: "Choose your soda",
  },
  "Foto de {name}": { fr: "Photo de {name}", en: "Photo of {name}" },
  "Promoción en este platillo: {description}": {
    fr: "Promotion sur ce plat : {description}",
    en: "Promotion on this dish: {description}",
  },
  "El cupón «{code}» ya está aplicado: el descuento se verá en tu carrito.": {
    fr: "Le code « {code} » est déjà appliqué : la réduction apparaîtra dans ton panier.",
    en: "Coupon “{code}” is already applied: the discount will show in your cart.",
  },
  "Aplica el cupón «{code}» y el descuento se verá en tu carrito.": {
    fr: "Applique le code « {code} » et la réduction apparaîtra dans ton panier.",
    en: "Apply coupon “{code}” and the discount will show in your cart.",
  },
  "Aplicar el cupón {code}": {
    fr: "Appliquer le code {code}",
    en: "Apply coupon {code}",
  },
  "Elige tu tamaño": { fr: "Choisis ta taille", en: "Choose your size" },
  "Elige tu presentación": {
    fr: "Choisis ta présentation",
    en: "Choose your size",
  },
  "Elige tu combo": { fr: "Choisis ton combo", en: "Choose your combo" },
  "Elige una carne para las cinco piezas.": {
    fr: "Choisis une viande pour les cinq pièces.",
    en: "Choose one meat for all five pieces.",
  },
  "Elige tus carnes": { fr: "Choisis tes viandes", en: "Choose your meats" },
  "Reparte los {size} tacos como quieras. Puedes repetir carne.": {
    fr: "Répartis les {size} tacos comme tu veux. Tu peux répéter une viande.",
    en: "Split the {size} tacos however you like. You can repeat a meat.",
  },
  "{n} de {size} tacos elegidos": {
    fr: "{n} tacos sur {size} choisis",
    en: "{n} of {size} tacos chosen",
  },
  "Quitar un taco de {meat}": {
    fr: "Retirer un taco de {meat}",
    en: "Remove a {meat} taco",
  },
  "Agregar un taco de {meat}": {
    fr: "Ajouter un taco de {meat}",
    en: "Add a {meat} taco",
  },
  "¿Cómo quieres tus 5 quesabirrias?": {
    fr: "Comment veux-tu tes 5 quesabirrias ?",
    en: "How do you want your 5 quesabirrias?",
  },
  "Elige tus salsas": { fr: "Choisis tes sauces", en: "Choose your salsas" },
  "Una salsa incluida.": { fr: "Une sauce incluse.", en: "One salsa included." },
  "Incluidas. Elige una o las dos.": {
    fr: "Incluses. Choisis-en une ou les deux.",
    en: "Included. Choose one or both.",
  },
  "Elige tus guarniciones": {
    fr: "Choisis tes garnitures",
    en: "Choose your toppings",
  },
  "Incluidas. Marca todas las que quieras.": {
    fr: "Incluses. Coche toutes celles que tu veux.",
    en: "Included. Check all you want.",
  },
  "Una lata incluida.": { fr: "Une canette incluse.", en: "One can included." },
  "Agrega extras": { fr: "Ajoute des extras", en: "Add extras" },
  "Porciones adicionales.": {
    fr: "Portions supplémentaires.",
    en: "Extra servings.",
  },
  "Quitar una unidad": { fr: "Retirer une unité", en: "Remove one unit" },
  "Agregar una unidad": { fr: "Ajouter une unité", en: "Add one unit" },
});
Object.assign(STRINGS, {
  " (cupón {code})": { fr: " (code {code})", en: " (coupon {code})" },
  "Envío a domicilio": { fr: "Livraison", en: "Home delivery" },
  "Base de impuestos (subtotal{d}{e})": {
    fr: "Base de taxes (sous-total{d}{e})",
    en: "Tax base (subtotal{d}{e})",
  },
  " − descuento": { fr: " − réduction", en: " − discount" },
  " + envío": { fr: " + livraison", en: " + delivery" },
  "Total de impuestos (TPS + TVQ)": {
    fr: "Total des taxes (TPS + TVQ)",
    en: "Total taxes (GST + QST)",
  },
  " ({percent}% del subtotal)": {
    fr: " ({percent} % du sous-total)",
    en: " ({percent}% of the subtotal)",
  },
  "Impuestos calculados sobre {money} (subtotal{d}{e}). La propina no lleva impuestos.":
    {
      fr: "Taxes calculées sur {money} (sous-total{d}{e}). Le pourboire n'est pas taxé.",
      en: "Taxes calculated on {money} (subtotal{d}{e}). The tip is not taxed.",
    },
  "Calificación: {value} de 5 estrellas": {
    fr: "Note : {value} sur 5 étoiles",
    en: "Rating: {value} out of 5 stars",
  },
  "Cargando tu opinión…": {
    fr: "Chargement de ton avis…",
    en: "Loading your feedback…",
  },
  "Tu opinión sobre este pedido": {
    fr: "Ton avis sur cette commande",
    en: "Your feedback on this order",
  },
  "¡Gracias! Nos alegra que todo haya llegado bien": {
    fr: "Merci ! On est contents que tout soit bien arrivé",
    en: "Thanks! We're glad everything arrived well",
  },
  "Gracias por contarnos cómo llegó tu pedido": {
    fr: "Merci de nous dire comment ta commande est arrivée",
    en: "Thanks for telling us how your order arrived",
  },
  "Tu opinión ya llegó al restaurante.": {
    fr: "Ton avis est déjà arrivé au restaurant.",
    en: "Your feedback already reached the restaurant.",
  },
  "Tu reporte ya llegó al restaurante: el equipo lo revisa en su Portal.": {
    fr: "Ton rapport est déjà arrivé au restaurant : l'équipe le regarde dans son Portail.",
    en: "Your report already reached the restaurant: the team reviews it in their Portal.",
  },
  "Califica tu pedido y reporta cómo llegó": {
    fr: "Note ta commande et dis comment elle est arrivée",
    en: "Rate your order and report how it arrived",
  },
  "¿Cómo llegó tu pedido?": {
    fr: "Comment ta commande est-elle arrivée ?",
    en: "How did your order arrive?",
  },
  "Califícalo y, si algo salió mal, repórtalo aquí: tu opinión llega directo al restaurante.":
    {
      fr: "Note-la et, si quelque chose n'allait pas, signale-le ici : ton avis arrive directement au restaurant.",
      en: "Rate it and, if something went wrong, report it here: your feedback goes straight to the restaurant.",
    },
  "Tu calificación en estrellas": {
    fr: "Ta note en étoiles",
    en: "Your star rating",
  },
  "Dar {star} estrella: {label}": {
    fr: "Donner {star} étoile : {label}",
    en: "Give {star} star: {label}",
  },
  "Dar {star} estrellas: {label}": {
    fr: "Donner {star} étoiles : {label}",
    en: "Give {star} stars: {label}",
  },
  "¿Algo salió mal? Marca lo que pasó (opcional)": {
    fr: "Quelque chose n'allait pas ? Coche ce qui s'est passé (optionnel)",
    en: "Did something go wrong? Check what happened (optional)",
  },
  "Ej. Faltó la bebida de mi combo…": {
    fr: "Ex. Il manquait la boisson de mon combo…",
    en: "E.g. My combo's drink was missing…",
  },
  "No se pudo enviar tu opinión. Inténtalo de nuevo.": {
    fr: "Impossible d'envoyer ton avis. Réessaie.",
    en: "Couldn't send your feedback. Try again.",
  },
  "Elige una calificación de 1 a 5 estrellas.": {
    fr: "Choisis une note de 1 à 5 étoiles.",
    en: "Choose a rating from 1 to 5 stars.",
  },
});
Object.assign(STRINGS, {
  "Guardar mi opinión": { fr: "Enregistrer mon avis", en: "Save my feedback" },
  "Enviar opinión": { fr: "Envoyer l'avis", en: "Send feedback" },
});
Object.assign(STRINGS, {
  // Ayuda con un pedido: queja, reembolso o crédito. La queja se
  // envía desde la propia app (sin abrir el correo) y llega a la
  // sección «Quejas» del Portal; el teléfono queda como alternativa.
  "Ayuda con este pedido: quejas, reembolsos y crédito": {
    fr: "Aide pour cette commande : plaintes, remboursements et crédit",
    en: "Help with this order: complaints, refunds and credit",
  },
  "¿Problemas con tu pedido?": {
    fr: "Un problème avec ta commande ?",
    en: "Problems with your order?",
  },
  "Si algo salió mal con tu pedido — la comida no llegó bien o te faltó algo — cuéntanos aquí mismo y lo resolvemos: puedes pedir un reembolso, un crédito para tu próxima compra o que te enviemos lo que faltó. Tu queja llega directo al restaurante, sin salir de la app; si prefieres, también puedes llamarnos.":
    {
      fr: "Si quelque chose n'allait pas avec ta commande — la nourriture n'est pas bien arrivée ou il te manquait quelque chose — dis-le-nous ici même et on règle ça : tu peux demander un remboursement, un crédit pour ton prochain achat ou qu'on t'envoie ce qui manquait. Ta plainte arrive directement au restaurant, sans quitter l'application ; si tu préfères, tu peux aussi nous appeler.",
      en: "If something went wrong with your order — the food didn't arrive well or something was missing — tell us right here and we'll make it right: you can ask for a refund, a credit toward your next purchase, or for us to send what was missing. Your complaint goes straight to the restaurant, without leaving the app; if you prefer, you can also call us.",
    },
  "¿Qué pasó? (opcional)": {
    fr: "Qu'est-ce qui s'est passé ? (optionnel)",
    en: "What happened? (optional)",
  },
  "¿Qué te gustaría? (opcional)": {
    fr: "Qu'est-ce que tu aimerais ? (optionnel)",
    en: "What would you like? (optional)",
  },
  "La comida no llegó bien": {
    fr: "La nourriture n'est pas bien arrivée",
    en: "The food didn't arrive well",
  },
  "Me faltó algo del pedido": {
    fr: "Il manquait quelque chose dans ma commande",
    en: "Something was missing from my order",
  },
  "El repartidor no entregó lo indicado": {
    fr: "Le livreur n'a pas livré ce qui était indiqué",
    en: "The courier didn't deliver what was indicated",
  },
  "Otro problema": { fr: "Autre problème", en: "Another problem" },
  "Un reembolso": { fr: "Un remboursement", en: "A refund" },
  "Un crédito para otra compra": {
    fr: "Un crédit pour un autre achat",
    en: "A credit toward another purchase",
  },
  "Que me envíen lo que faltó": {
    fr: "Qu'on m'envoie ce qui manquait",
    en: "Send me what was missing",
  },
  "Llamar al {phone}": {
    fr: "Appeler le {phone}",
    en: "Call {phone}",
  },
  "Llamar a El Mariachi al {phone} por tu pedido #{id}": {
    fr: "Appeler El Mariachi au {phone} pour ta commande #{id}",
    en: "Call El Mariachi at {phone} about your order #{id}",
  },
  // Enviar la queja desde la propia tarjeta (sin abrir el correo):
  // el cliente escribe los detalles y la queja queda guardada en la
  // app, en la sección «Quejas» del Portal.
  "Cuéntanos los detalles": {
    fr: "Dis-nous les détails",
    en: "Tell us the details",
  },
  "Cuéntanos qué pasó en los detalles para poder ayudarte.": {
    fr: "Dis-nous ce qui s'est passé dans les détails pour qu'on puisse t'aider.",
    en: "Tell us what happened in the details so we can help you.",
  },
  "Enviar mi queja": { fr: "Envoyer ma plainte", en: "Send my complaint" },
  "Enviar mi queja al restaurante por mi pedido #{id}": {
    fr: "Envoyer ma plainte au restaurant pour ma commande #{id}",
    en: "Send my complaint to the restaurant about my order #{id}",
  },
  "Guardar mi queja": {
    fr: "Enregistrer ma plainte",
    en: "Save my complaint",
  },
  "Editar mi queja": { fr: "Modifier ma plainte", en: "Edit my complaint" },
  "No se pudo enviar tu queja. Inténtalo de nuevo.": {
    fr: "Impossible d'envoyer ta plainte. Réessaie.",
    en: "Couldn't send your complaint. Try again.",
  },
  "Tu queja ya llegó al restaurante": {
    fr: "Ta plainte est déjà arrivée au restaurant",
    en: "Your complaint already reached the restaurant",
  },
  "El equipo la revisa en su Portal y te contacta a tu teléfono {phone} si hace falta.":
    {
      fr: "L'équipe la consulte dans son portail et te contacte à ton numéro {phone} au besoin.",
      en: "The team reviews it in their Portal and will contact you at your phone {phone} if needed.",
    },
  "Cargando tu queja…": {
    fr: "Chargement de ta plainte…",
    en: "Loading your complaint…",
  },
  // Sección «Quejas» del Portal: las quejas que los clientes envían
  // desde la tarjeta de ayuda de su pedido.
  "Quejas": { fr: "Plaintes", en: "Complaints" },
  "Quejas de los clientes": {
    fr: "Plaintes des clients",
    en: "Customer complaints",
  },
  "Abrir Quejas: los problemas que los clientes reportan con sus pedidos y lo que piden para resolverlos":
    {
      fr: "Ouvrir Plaintes : les problèmes que les clients signalent avec leurs commandes et ce qu'ils demandent pour les régler",
      en: "Open Complaints: the problems customers report with their orders and what they ask for to make it right",
    },
  "Los problemas que los clientes reportan con sus pedidos y lo que piden para resolverlos":
    {
      fr: "Les problèmes que les clients signalent avec leurs commandes et ce qu'ils demandent pour les régler",
      en: "The problems customers report with their orders and what they ask for to make it right",
    },
  "Cuando un cliente reporta un problema con su pedido desde «Pedidos» — la comida no llegó bien, le faltó algo o el repartidor no entregó lo indicado — su queja llega aquí con lo que pide (reembolso, crédito o que le envíen lo que faltó), para que puedas atenderla.":
    {
      fr: "Quand un client signale un problème avec sa commande depuis « Commandes » — la nourriture n'est pas bien arrivée, il manquait quelque chose ou le livreur n'a pas livré ce qui était indiqué — sa plainte arrive ici avec ce qu'il demande (remboursement, crédit ou qu'on lui envoie ce qui manquait), pour que tu puisses la traiter.",
      en: "When a customer reports a problem with their order from “Orders” — the food didn't arrive well, something was missing, or the courier didn't deliver what was indicated — their complaint lands here with what they're asking for (a refund, a credit, or sending what was missing), so you can handle it.",
    },
  "Cargando quejas…": {
    fr: "Chargement des plaintes…",
    en: "Loading complaints…",
  },
  "No se pudieron cargar las quejas.": {
    fr: "Impossible de charger les plaintes.",
    en: "Couldn't load the complaints.",
  },
  "Todavía no hay quejas. Cuando un cliente reporte un problema con su pedido desde «Pedidos», su queja aparecerá aquí.":
    {
      fr: "Il n'y a pas encore de plaintes. Quand un client signalera un problème avec sa commande depuis « Commandes », sa plainte apparaîtra ici.",
      en: "No complaints yet. When a customer reports a problem with their order from “Orders”, their complaint will show up here.",
    },
  "Pide: {wish}": { fr: "Demande : {wish}", en: "Asking for: {wish}" },
  "Sin detallar qué pasó": {
    fr: "Sans préciser ce qui s'est passé",
    en: "Didn't say what happened",
  },
  "Marca cuando ya hayas atendido esta queja": {
    fr: "Coche quand tu as déjà traité cette plainte",
    en: "Check when you've already handled this complaint",
  },
  "Ya atendiste esta queja": {
    fr: "Tu as déjà traité cette plainte",
    en: "You've already handled this complaint",
  },
  "No se guardó el cambio. Inténtalo de nuevo.": {
    fr: "Le changement n'a pas été enregistré. Réessaie.",
    en: "Couldn't save the change. Try again.",
  },
  "Cuéntanos qué pasó con tu pedido para poder ayudarte.": {
    fr: "Dis-nous ce qui s'est passé avec ta commande pour qu'on puisse t'aider.",
    en: "Tell us what happened with your order so we can help you.",
  },
  "No se pudo guardar tu queja. Inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer ta plainte. Réessaie.",
    en: "Couldn't save your complaint. Try again.",
  },
  "Esa queja ya no existe.": {
    fr: "Cette plainte n'existe plus.",
    en: "That complaint no longer exists.",
  },
});
Object.assign(STRINGS, {
  // Carrito (segunda parte)
  "Cerrar el carrito": { fr: "Fermer le panier", en: "Close the cart" },
  "Cuando agregues platillos, aparecerán aquí.": {
    fr: "Quand tu ajouteras des plats, ils apparaîtront ici.",
    en: "When you add dishes, they'll show up here.",
  },
  "Entrega o recogida": { fr: "Livraison ou récupération", en: "Delivery or pickup" },
  "{branch}, Montréal · Sin costo": {
    fr: "{branch}, Montréal · Sans frais",
    en: "{branch}, Montréal · No fee",
  },
  "{price} por kilómetro desde la sucursal que elegiste.": {
    fr: "{price} par kilomètre depuis la succursale que tu as choisie.",
    en: "{price} per kilometre from the branch you chose.",
  },
  "Empieza a escribir y toca tu dirección en la lista: el código postal se llena solo.":
    {
      fr: "Commence à écrire et touche ton adresse dans la liste : le code postal se remplit tout seul.",
      en: "Start typing and tap your address in the list: the postal code fills in by itself.",
    },
  "Direcciones sugeridas": { fr: "Adresses suggérées", en: "Suggested addresses" },
  "Usar la dirección {label}": {
    fr: "Utiliser l'adresse {label}",
    en: "Use the address {label}",
  },
  ", código postal {code}": {
    fr: ", code postal {code}",
    en: ", postal code {code}",
  },
  "Código postal": { fr: "Code postal", en: "Postal code" },
  "Departamento / apartamento": { fr: "Appartement", en: "Unit / apartment" },
  "(opcional)": { fr: "(optionnel)", en: "(optional)" },
  "Departamento o apartamento": { fr: "Appartement", en: "Unit or apartment" },
  "Ej. Apto 4, piso 2": { fr: "Ex. App. 4, 2e étage", en: "E.g. Apt 4, 2nd floor" },
  "¿Cómo te entregamos el pedido?": {
    fr: "Comment on te livre la commande ?",
    en: "How should we hand over the order?",
  },
  "El repartidor deja tu pedido en la puerta y te avisa.": {
    fr: "Le livreur laisse ta commande à la porte et te prévient.",
    en: "The courier leaves your order at the door and lets you know.",
  },
  "El repartidor te lo entrega en la mano.": {
    fr: "Le livreur te la remet en main propre.",
    en: "The courier hands it to you in person.",
  },
  "Clave de acceso del edificio": {
    fr: "Code d'accès de l'immeuble",
    en: "Building access code",
  },
  "Ej. 4521# o timbre 204": {
    fr: "Ex. 4521# ou sonnette 204",
    en: "E.g. 4521# or buzzer 204",
  },
  "Instrucciones para el repartidor": {
    fr: "Instructions pour le livreur",
    en: "Instructions for the courier",
  },
  "Ej. Entrada por el costado, deja el pedido junto a la planta": {
    fr: "Ex. Entrée par le côté, laisse la commande près de la plante",
    en: "E.g. Side entrance, leave the order by the plant",
  },
  "Envío: {fee}": { fr: "Livraison : {fee}", en: "Delivery: {fee}" },
  "{km} km desde {branch} a {rate}/km. Se calcula solo: si cambias la dirección o la sucursal, se actualiza automáticamente.":
    {
      fr: "{km} km de {branch} à {rate}/km. Ça se calcule tout seul : si tu changes l'adresse ou la succursale, ça se met à jour automatiquement.",
      en: "{km} km from {branch} at {rate}/km. It's calculated automatically: if you change the address or the branch, it updates on its own.",
    },
  "El costo de envío se calcula solo en cuanto escribas tu dirección y tu código postal.":
    {
      fr: "Le frais de livraison se calcule tout seul dès que tu écris ton adresse et ton code postal.",
      en: "The delivery fee is calculated automatically as soon as you enter your address and postal code.",
    },
  "{count} × {price} c/u": {
    fr: "{count} × {price} ch.",
    en: "{count} × {price} ea.",
  },
  "Con el cupón {code}: te ahorras {amount} en este platillo": {
    fr: "Avec le code {code} : tu économises {amount} sur ce plat",
    en: "With coupon {code}: you save {amount} on this dish",
  },
  "Quitar una unidad de {dish}": {
    fr: "Retirer une unité de {dish}",
    en: "Remove one unit of {dish}",
  },
  "Agregar una unidad de {dish}": {
    fr: "Ajouter une unité de {dish}",
    en: "Add one unit of {dish}",
  },
  "No se pudo revisar el cupón. Inténtalo de nuevo.": {
    fr: "Impossible de vérifier le code. Réessaie.",
    en: "Couldn't check the coupon. Try again.",
  },
  "Eliminar": { fr: "Retirer", en: "Remove" },
  "Opcional, sobre el subtotal. Gracias por apoyar al equipo.": {
    fr: "Optionnel, sur le sous-total. Merci de soutenir l'équipe.",
    en: "Optional, on the subtotal. Thanks for supporting the team.",
  },
  "Elige tu propina": { fr: "Choisis ton pourboire", en: "Choose your tip" },
  "Propina del {percent}%: {amount}": {
    fr: "Pourboire de {percent} % : {amount}",
    en: "Tip of {percent}%: {amount}",
  },
  "Cupón de descuento": { fr: "Code de réduction", en: "Discount coupon" },
  " · Te ahorras {amount}": {
    fr: " · Tu économises {amount}",
    en: " · You save {amount}",
  },
  "Este cupón aplica en pedidos desde {min}: agrega {rest} más para usarlo.": {
    fr: "Ce code s'applique aux commandes dès {min} : ajoute encore {rest} pour l'utiliser.",
    en: "This coupon applies to orders from {min}: add {rest} more to use it.",
  },
  "Agrega al menos {n} piezas de «{name}» para que aplique la promoción.": {
    fr: "Ajoute au moins {n} pièces de « {name} » pour que la promotion s'applique.",
    en: "Add at least {n} pieces of “{name}” for the promotion to apply.",
  },
  "el platillo": { fr: "le plat", en: "the dish" },
  "Este cupón solo descuenta en los platillos de la promoción ({names}): agrega alguno para que aplique.":
    {
      fr: "Ce code ne réduit que les plats de la promotion ({names}) : ajoutes-en un pour qu'il s'applique.",
      en: "This coupon only discounts the promotion dishes ({names}): add one for it to apply.",
    },
  "Quitar el cupón {code}": {
    fr: "Retirer le code {code}",
    en: "Remove coupon {code}",
  },
  "Código del cupón": { fr: "Code du coupon", en: "Coupon code" },
  "Revisando…": { fr: "Vérification…", en: "Checking…" },
  "Si tienes un código de promoción, escríbelo y toca Aplicar: el descuento se ve en el recibo antes de pagar.":
    {
      fr: "Si tu as un code de promotion, écris-le et touche Appliquer : la réduction apparaît sur le reçu avant de payer.",
      en: "If you have a promo code, enter it and tap Apply: the discount shows on the receipt before you pay.",
    },
  "Calculando…": { fr: "Calcul…", en: "Calculating…" },
  "Por calcular": { fr: "À calculer", en: "To be calculated" },
  "Nombre": { fr: "Nom", en: "Name" },
  "Nombre para recoger": {
    fr: "Nom pour la récupération",
    en: "Name for pickup",
  },
  "Tu nombre": { fr: "Ton nom", en: "Your name" },
  "La cocina lo prepara en cuanto entra el pedido.": {
    fr: "La cuisine le prépare dès que la commande arrive.",
    en: "The kitchen prepares it as soon as the order comes in.",
  },
  "A una hora": { fr: "À une heure précise", en: "At a set time" },
  "Elige la hora de hoy a la que pasas por tu pedido.": {
    fr: "Choisis l'heure d'aujourd'hui à laquelle tu passes chercher ta commande.",
    en: "Pick today's time when you'll come for your order.",
  },
  "Hoy ya no quedan horas de recogida disponibles en esta sucursal.": {
    fr: "Il ne reste plus d'heures de récupération aujourd'hui dans cette succursale.",
    en: "There are no pickup times left today at this branch.",
  },
  "Hora de entrega": { fr: "Heure de livraison", en: "Delivery time" },
  "Elige la hora de hoy a la que quieres que llegue tu pedido.": {
    fr: "Choisis l'heure d'aujourd'hui à laquelle tu veux que ta commande arrive.",
    en: "Pick today's time when you want your order to arrive.",
  },
  "Hoy ya no quedan horas de entrega disponibles en esta sucursal.": {
    fr: "Il ne reste plus d'heures de livraison aujourd'hui dans cette succursale.",
    en: "There are no delivery times left today at this branch.",
  },
  "Esa hora de entrega ya no está disponible. Elige otra hora o «Lo antes posible».": {
    fr: "Cette heure de livraison n'est plus disponible. Choisis une autre heure ou « Dès que possible ».",
    en: "That delivery time is no longer available. Pick another time or “As soon as possible”.",
  },
  "Hoy a las {slot}": { fr: "Aujourd'hui à {slot}", en: "Today at {slot}" },
  "Pago": { fr: "Paiement", en: "Payment" },
  "La entrega a domicilio se paga solo con tarjeta en línea.": {
    fr: "La livraison se paie seulement par carte en ligne.",
    en: "Home delivery is paid only by card online.",
  },
  "Efectivo o tarjeta en caja al recoger tu pedido.": {
    fr: "Comptant ou carte à la caisse quand tu récupères ta commande.",
    en: "Cash or card at the till when you pick up your order.",
  },
  "Consultando Stripe…": {
    fr: "Vérification de Stripe…",
    en: "Checking Stripe…",
  },
  "Todavía no está activo: se habilita cuando el restaurante conecte su cuenta de Stripe.":
    {
      fr: "Pas encore actif : il s'activera quand le restaurant connectera son compte Stripe.",
      en: "Not active yet: it turns on when the restaurant connects its Stripe account.",
    },
  "Paga ahora en la página segura de Stripe y tu pedido entra a cocina ya pagado.":
    {
      fr: "Paie maintenant sur la page sécurisée de Stripe et ta commande entre en cuisine déjà payée.",
      en: "Pay now on Stripe's secure page and your order goes to the kitchen already paid.",
    },
  "Paga ahora en la página segura de Stripe. La cuenta está en modo de prueba: ningún cargo es real (tarjeta de prueba 4242 4242 4242 4242, cualquier fecha futura y CVC).":
    {
      fr: "Paie maintenant sur la page sécurisée de Stripe. Le compte est en mode test : aucun frais n'est réel (carte de test 4242 4242 4242 4242, n'importe quelle date future et CVC).",
      en: "Pay now on Stripe's secure page. The account is in test mode: no charge is real (test card 4242 4242 4242 4242, any future date and CVC).",
    },
  "Creando el pago…": { fr: "Création du paiement…", en: "Creating the payment…" },
  "Pagar con tarjeta": { fr: "Payer par carte", en: "Pay by card" },
  "Ordenar ahora": { fr: "Commander maintenant", en: "Order now" },
  "Enviar pedido": { fr: "Envoyer la commande", en: "Place order" },
  "Al enviar, aparece el botón para ir a la página segura de Stripe y pagar. Al terminar, vuelve aquí: tu pedido se confirma solo.":
    {
      fr: "En envoyant, le bouton pour aller à la page sécurisée de Stripe et payer apparaît. Quand tu auras fini, reviens ici : ta commande se confirme toute seule.",
      en: "When you submit, the button to go to Stripe's secure page and pay appears. When you're done, come back here: your order confirms itself.",
    },
  "Pagas al recibir tu pedido en tu dirección.": {
    fr: "Tu paies quand tu reçois ta commande à ton adresse.",
    en: "You pay when your order arrives at your address.",
  },
  "Pagas al recoger en {branch}.": {
    fr: "Tu paies à la récupération à {branch}.",
    en: "You pay at pickup at {branch}.",
  },
  // Titular del seguimiento de entrega
  "Entregado a las {time}": { fr: "Livrée à {time}", en: "Delivered at {time}" },
  "Tu pedido ya fue entregado": {
    fr: "Ta commande a déjà été livrée",
    en: "Your order has already been delivered",
  },
  "Tu repartidor {name} va en camino con tu pedido": {
    fr: "Ton livreur {name} est en route avec ta commande",
    en: "Your courier {name} is on the way with your order",
  },
  "Tu repartidor va en camino con tu pedido": {
    fr: "Ton livreur est en route avec ta commande",
    en: "Your courier is on the way with your order",
  },
  "Tu repartidor es {name}": {
    fr: "Ton livreur est {name}",
    en: "Your courier is {name}",
  },
  "Ya tienes repartidor asignado": {
    fr: "Tu as déjà un livreur assigné",
    en: "You already have a courier assigned",
  },
  "Listo · esperando repartidor": {
    fr: "Prête · en attente d'un livreur",
    en: "Ready · waiting for a courier",
  },
  "Tu pedido está listo en el restaurante y espera repartidor": {
    fr: "Ta commande est prête au restaurant et attend un livreur",
    en: "Your order is ready at the restaurant and is waiting for a courier",
  },
  "Estamos preparando tu pedido": {
    fr: "On prépare ta commande",
    en: "We're preparing your order",
  },
  "Recibimos tu pedido": {
    fr: "On a reçu ta commande",
    en: "We received your order",
  },
  // Mapa del seguimiento
  "Restaurante": { fr: "Restaurant", en: "Restaurant" },
  "Tu casa": { fr: "Chez toi", en: "Your home" },
  "Tu repartidor": { fr: "Ton livreur", en: "Your courier" },
  "Tu repartidor va en camino; su ubicación aparece en cuanto el teléfono la comparta":
    {
      fr: "Ton livreur est en route ; sa position apparaîtra dès que son téléphone la partagera",
      en: "Your courier is on the way; their location appears as soon as their phone shares it",
    },
  "Tu repartidor ya está en el restaurante recogiendo tu pedido": {
    fr: "Ton livreur est déjà au restaurant et récupère ta commande",
    en: "Your courier is already at the restaurant picking up your order",
  },
  "Tu repartidor va al restaurante por tu pedido": {
    fr: "Ton livreur s'en va au restaurant chercher ta commande",
    en: "Your courier is heading to the restaurant for your order",
  },
  "Mapa en vivo de tu entrega: restaurante, tu casa{c}{u}": {
    fr: "Carte en direct de ta livraison : restaurant, chez toi{c}{u}",
    en: "Live map of your delivery: restaurant, your home{c}{u}",
  },
  " y tu repartidor": { fr: " et ton livreur", en: " and your courier" },
  ", ubicación del repartidor reportada a las {time}": {
    fr: ", position du livreur signalée à {time}",
    en: ", courier location reported at {time}",
  },
  "En vivo": { fr: "En direct", en: "Live" },
  "Tu entrega": { fr: "Ta livraison", en: "Your delivery" },
  "Mapa de tu entrega": {
    fr: "Carte de ta livraison",
    en: "Your delivery map",
  },
  "Mapa del recorrido de tu entrega: restaurante y tu casa": {
    fr: "Carte du trajet de ta livraison : restaurant et chez toi",
    en: "Map of your delivery route: restaurant and your home",
  },
  "Este es el recorrido que hará tu pedido": {
    fr: "Voici le trajet que suivra ta commande",
    en: "This is the route your order will take",
  },
  "A {label} de tu casa": {
    fr: "À {label} de chez toi",
    en: "{label} from your home",
  },
  // Animación de la mascota en el seguimiento del pedido: textos
  // de las escenas (client/src/mascot.tsx).
  "Animación del seguimiento de tu pedido": {
    fr: "Animation du suivi de ta commande",
    en: "Your order tracking animation",
  },
  "Animación del pedido": {
    fr: "Animation de la commande",
    en: "Order animation",
  },
  "¡Tu pedido va en camino!": {
    fr: "Votre commande est en route !",
    en: "Your order is on its way!",
  },
  "¡Buen provecho! Gracias por pedir en El Mariachi": {
    fr: "Bon appétit ! Merci de commander chez El Mariachi",
    en: "Enjoy your meal! Thank you for ordering from El Mariachi",
  },
  "Animación: el chef recibió tu pedido y sostiene la comanda": {
    fr: "Animation : le chef a reçu ta commande et tient le bon",
    en: "Animation: the chef received your order and holds the ticket",
  },
  "Animación: el chef prepara tus tacos; sale vapor de la olla": {
    fr: "Animation : le chef prépare tes tacos ; de la vapeur sort de la marmite",
    en: "Animation: the chef is making your tacos; steam rises from the pot",
  },
  "Animación: tu pedido está empacado en la bolsa de El Mariachi sobre el mostrador": {
    fr: "Animation : ta commande est emballée dans le sac El Mariachi sur le comptoir",
    en: "Animation: your order is packed in the El Mariachi bag on the counter",
  },
  "Animación: el chef se transforma en repartidor, toma la bolsa y se sube al auto": {
    fr: "Animation : le chef devient livreur, prend le sac et monte dans l'auto",
    en: "Animation: the chef turns into the courier, takes the bag and gets in the car",
  },
  "Animación: el auto de El Mariachi avanza por la ciudad con tu pedido": {
    fr: "Animation : l'auto El Mariachi traverse la ville avec ta commande",
    en: "Animation: the El Mariachi car drives through the city with your order",
  },
  "Animación: el repartidor llegó a tu casa con la bolsa y saluda": {
    fr: "Animation : le livreur est arrivé chez toi avec le sac et te salue",
    en: "Animation: the courier arrived at your house with the bag and waves",
  },
  "Animación: el chef te entrega la bolsa en el mostrador y saluda": {
    fr: "Animation : le chef te remet le sac au comptoir et te salue",
    en: "Animation: the chef hands you the bag at the counter and waves",
  },
  "Destino: {address}": { fr: "Destination : {address}", en: "Destination: {address}" },
  " · Depto {unit}": { fr: " · App. {unit}", en: " · Unit {unit}" },
  "Ubicación actualizada {elapsed} ({time})": {
    fr: "Position mise à jour {elapsed} ({time})",
    en: "Location updated {elapsed} ({time})",
  },
  "Tu repartidor está a {label} de tu casa": {
    fr: "Ton livreur est à {label} de chez toi",
    en: "Your courier is {label} from your home",
  },
  "El mapa aparece en cuanto se confirma la dirección de entrega; el estado de tu pedido se sigue actualizando aquí.":
    {
      fr: "La carte apparaît dès que l'adresse de livraison est confirmée ; l'état de ta commande continue de se mettre à jour ici.",
      en: "The map appears as soon as the delivery address is confirmed; your order status keeps updating here.",
    },
  "En este dispositivo el mapa en vivo no se puede mostrar; el estado de tu entrega, la distancia y la última ubicación se siguen actualizando aquí.":
    {
      fr: "Sur cet appareil, la carte en direct ne peut pas s'afficher ; l'état de ta livraison, la distance et la dernière position continuent de se mettre à jour ici.",
      en: "On this device the live map can't be shown; your delivery status, distance and last location keep updating here.",
    },
  "ahora mismo": { fr: "à l'instant", en: "just now" },
  "hace {h} h": { fr: "il y a {h} h", en: "{h} h ago" },
  "hace {h} h {rest} min": {
    fr: "il y a {h} h {rest} min",
    en: "{h} h {rest} min ago",
  },
});
Object.assign(STRINGS, {
  "Calculando el envío…": {
    fr: "Calcul de la livraison…",
    en: "Calculating the delivery fee…",
  },
  "Enviando…": { fr: "Envoi…", en: "Sending…" },
  // Tarjeta de cocina
  "Depto:": { fr: "App. :", en: "Unit:" },
  "{km} km desde la sucursal · envío {fee}": {
    fr: "{km} km depuis la succursale · livraison {fee}",
    en: "{km} km from the branch · delivery {fee}",
  },
  "Recoger a las {time}": { fr: "À récupérer à {time}", en: "Pickup at {time}" },
  "Subtotal {amount}": { fr: "Sous-total {amount}", en: "Subtotal {amount}" },
  " · Descuento {code}−{amount}": {
    fr: " · Réduction {code}−{amount}",
    en: " · Discount {code}−{amount}",
  },
  " · Envío {amount}": { fr: " · Livraison {amount}", en: " · Delivery {amount}" },
  " · TPS {tps} · TVQ {tvq}": {
    fr: " · TPS {tps} · TVQ {tvq}",
    en: " · GST {tps} · QST {tvq}",
  },
  " · Propina {amount}": {
    fr: " · Pourboire {amount}",
    en: " · Tip {amount}",
  },
  "Entregado por {name}": { fr: "Livrée par {name}", en: "Delivered by {name}" },
  "Repartidor: {name} · En camino": {
    fr: "Livreur : {name} · En route",
    en: "Courier: {name} · On the way",
  },
  "Repartidor: {name} · Ya está en el restaurante": {
    fr: "Livreur : {name} · Déjà au restaurant",
    en: "Courier: {name} · Already at the restaurant",
  },
  "Repartidor: {name} · Asignado": {
    fr: "Livreur : {name} · Assigné",
    en: "Courier: {name} · Assigned",
  },
  "Sin repartidor asignado": {
    fr: "Aucun livreur assigné",
    en: "No courier assigned",
  },
  "Foto de confirmación de la entrega del pedido #{id}": {
    fr: "Photo de confirmation de la livraison de la commande #{id}",
    en: "Delivery confirmation photo for order #{id}",
  },
  "Foto de confirmación de la entrega": {
    fr: "Photo de confirmation de la livraison",
    en: "Delivery confirmation photo",
  },
  "El repartidor se asigna desde aquí en cuanto el pago con tarjeta quede confirmado: la entrega a domicilio solo sale pagada.":
    {
      fr: "Le livreur s'assigne d'ici dès que le paiement par carte est confirmé : la livraison ne part que payée.",
      en: "The courier is assigned from here as soon as the card payment is confirmed: home delivery only leaves once paid.",
    },
  "Para asignar un repartidor desde cocina, primero agrégalo en Portal → Repartidores.":
    {
      fr: "Pour assigner un livreur depuis la cuisine, ajoute-le d'abord dans Portail → Livreurs.",
      en: "To assign a courier from the kitchen, first add them in Portal → Couriers.",
    },
  "Todos los repartidores están desactivados: activa uno en Portal → Repartidores para poder asignar la entrega.":
    {
      fr: "Tous les livreurs sont désactivés : actives-en un dans Portail → Livreurs pour pouvoir assigner la livraison.",
      en: "All couriers are deactivated: activate one in Portal → Couriers to assign the delivery.",
    },
  "Cambiar repartidor": { fr: "Changer de livreur", en: "Change courier" },
  "Repartidor para el pedido #{id}": {
    fr: "Livreur pour la commande #{id}",
    en: "Courier for order #{id}",
  },
  " (desactivado)": { fr: " (désactivé)", en: " (deactivated)" },
  "Asignar": { fr: "Assigner", en: "Assign" },
  "La entrega pasa al repartidor elegido y su avance anterior se reinicia.": {
    fr: "La livraison passe au livreur choisi et son avancement précédent repart à zéro.",
    en: "The delivery moves to the chosen courier and its previous progress resets.",
  },
  "El repartidor elegido la ve en su pestaña «Repartidor» y la lleva paso a paso hasta entregarla.":
    {
      fr: "Le livreur choisi la voit dans son onglet « Livreur » et la mène étape par étape jusqu'à la livraison.",
      en: "The chosen courier sees it in their “Courier” tab and takes it step by step until delivered.",
    },
  "En camino con el repartidor": {
    fr: "En route avec le livreur",
    en: "On the way with the courier",
  },
  "Listo · repartidor asignado": {
    fr: "Prête · livreur assigné",
    en: "Ready · courier assigned",
  },
  "Aceptado a las {time}": { fr: "Acceptée à {time}", en: "Accepted at {time}" },
  "Aceptar pedido": { fr: "Accepter la commande", en: "Accept order" },
  "Marcar como listo": { fr: "Marquer comme prête", en: "Mark as ready" },
  "Marcar recogido": {
    fr: "Marquer comme récupérée",
    en: "Mark as picked up",
  },
  "Ver detalles": { fr: "Voir les détails", en: "View details" },
  "Ocultar detalles": { fr: "Masquer les détails", en: "Hide details" },
  "Ver toda la información del pedido #{id}": {
    fr: "Voir toutes les informations de la commande nº {id}",
    en: "View all information for order #{id}",
  },
  "Ocultar la información del pedido #{id}": {
    fr: "Masquer les informations de la commande nº {id}",
    en: "Hide information for order #{id}",
  },
  "1 artículo": { fr: "1 article", en: "1 item" },
  "{n} artículos": { fr: "{n} articles", en: "{n} items" },
  "Recogido": { fr: "Récupérée", en: "Picked up" },
  "Recogidos": { fr: "Récupérées", en: "Picked up" },
  "Avisarle que ya recogió su pedido": {
    fr: "Lui dire qu'elle a récupéré sa commande",
    en: "Tell them they already picked up their order",
  },
  "ya recogiste tu pedido. ¡Gracias por tu compra! Esperamos que lo disfrutes.":
    {
      fr: "tu as récupéré ta commande. Merci pour ton achat ! On espère que tu te régaleras.",
      en: "you picked up your order. Thanks for your purchase! We hope you enjoy it.",
    },
  "{n} pedido recogido de hace más de 12 horas no se muestra.": {
    fr: "{n} commande récupérée il y a plus de 12 heures n'est pas affichée.",
    en: "{n} picked-up order from over 12 hours ago isn't shown.",
  },
  "{n} pedidos recogidos de hace más de 12 horas no se muestran.": {
    fr: "{n} commandes récupérées il y a plus de 12 heures ne sont pas affichées.",
    en: "{n} picked-up orders from over 12 hours ago aren't shown.",
  },
  "Este pedido es de entrega a domicilio: lo cierra el repartidor al entregarlo.":
    {
      fr: "Cette commande est en livraison : c'est le livreur qui la ferme en la livrant.",
      en: "This is a delivery order: the courier closes it when they deliver it.",
    },
  "Este pedido todavía no está listo para recoger. Actualiza la cocina.": {
    fr: "Cette commande n'est pas encore prête à récupérer. Actualise la cuisine.",
    en: "This order isn't ready for pickup yet. Refresh the kitchen.",
  },
  "· impresa {time}": { fr: "· imprimé {time}", en: "· printed {time}" },
  "Avisar por WhatsApp a {name} (pedido #{id}): {hint}. Se abre WhatsApp con el mensaje ya escrito.":
    {
      fr: "Prévenir par WhatsApp {name} (commande #{id}) : {hint}. WhatsApp s'ouvre avec le message déjà écrit.",
      en: "Notify {name} on WhatsApp (order #{id}): {hint}. WhatsApp opens with the message already written.",
    },
  "llegó {elapsed}": { fr: "arrivée {elapsed}", en: "arrived {elapsed}" },
  // Comanda impresa
  "Comanda de cocina": { fr: "Bon de cuisine", en: "Kitchen ticket" },
  "ENTREGA A DOMICILIO": { fr: "LIVRAISON", en: "HOME DELIVERY" },
  "PARA RECOGER": { fr: "À RÉCUPÉRER", en: "PICKUP" },
  " · a las {time}": { fr: " · à {time}", en: " · at {time}" },
  " · lo antes posible": {
    fr: " · dès que possible",
    en: " · as soon as possible",
  },
  "{count} × {price} c/u = {total}": {
    fr: "{count} × {price} ch. = {total}",
    en: "{count} × {price} ea. = {total}",
  },
  "Pagar al recibir": { fr: "Payer à la réception", en: "Pay on delivery" },
  "Pagar al recoger": { fr: "Payer à la récupération", en: "Pay at pickup" },
  "Si la impresora no abre desde la app, abre esta página en el navegador de la tablet y vuelve a tocar «Imprimir».":
    {
      fr: "Si l'imprimante ne s'ouvre pas depuis l'app, ouvre cette page dans le navigateur de la tablette et touche « Imprimer » de nouveau.",
      en: "If the printer doesn't open from the app, open this page in the tablet's browser and tap “Print” again.",
    },
  // Tablero de cocina
  "No se guardó el cambio. Vuelve a intentarlo.": {
    fr: "Le changement n'a pas été enregistré. Réessaie.",
    en: "The change wasn't saved. Try again.",
  },
  "No se pudo asignar el repartidor. Vuelve a intentarlo.": {
    fr: "Impossible d'assigner le livreur. Réessaie.",
    en: "Couldn't assign the courier. Try again.",
  },
  "Sonido activado": { fr: "Son activé", en: "Sound on" },
  "Avisos con pantalla bloqueada": {
    fr: "Alertes écran verrouillé",
    en: "Locked-screen alerts",
  },
  "Avisos con pantalla bloqueada: activados": {
    fr: "Alertes écran verrouillé : activées",
    en: "Locked-screen alerts: on",
  },
  "Activar avisos": { fr: "Activer les alertes", en: "Turn on alerts" },
  "Desactivar": { fr: "Désactiver", en: "Turn off" },
  "Un momento…": { fr: "Un instant…", en: "One moment…" },
  "Activa los avisos para que esta tablet suene cuando entre un pedido nuevo, aunque la pantalla esté bloqueada o la app cerrada.": {
    fr: "Active les alertes pour que cette tablette sonne quand une nouvelle commande arrive, même si l'écran est verrouillé ou l'app fermée.",
    en: "Turn on alerts so this tablet rings when a new order arrives, even if the screen is locked or the app is closed.",
  },
  "Activa los avisos para que tu teléfono suene cuando una entrega esté lista o te la asignen, aunque la pantalla esté bloqueada o la app cerrada.": {
    fr: "Active les alertes pour que ton téléphone sonne quand une livraison est prête ou qu'on te l'assigne, même si l'écran est verrouillé ou l'app fermée.",
    en: "Turn on alerts so your phone rings when a delivery is ready or assigned to you, even if the screen is locked or the app is closed.",
  },
  "Para que este aparato suene con la pantalla bloqueada, agrega la app a la pantalla de inicio (Compartir y luego «Agregar a inicio») y ábrela desde ahí: iOS solo manda los avisos a la app instalada.": {
    fr: "Pour que cet appareil sonne avec l'écran verrouillé, ajoute l'app à l'écran d'accueil (Partager, puis « Ajouter à l'écran d'accueil ») et ouvre-la depuis là : iOS n'envoie les alertes qu'à l'app installée.",
    en: "For this device to ring with the screen locked, add the app to the home screen (Share, then “Add to Home Screen”) and open it from there: iOS only sends alerts to the installed app.",
  },
  "Los avisos con pantalla bloqueada aún no están encendidos en el servidor.": {
    fr: "Les alertes écran verrouillé ne sont pas encore activées sur le serveur.",
    en: "Locked-screen alerts are not switched on at the server yet.",
  },
  "Este navegador bloqueó los avisos. Actívalos en los ajustes del sitio para que el aparato suene con la pantalla bloqueada.": {
    fr: "Ce navigateur a bloqué les alertes. Active-les dans les réglages du site pour que l'appareil sonne avec l'écran verrouillé.",
    en: "This browser blocked the alerts. Turn them on in the site settings so the device rings with the screen locked.",
  },
  "No se pudieron activar los avisos. Revisa la conexión e inténtalo de nuevo.": {
    fr: "Impossible d'activer les alertes. Vérifie la connexion et réessaie.",
    en: "Couldn't turn on the alerts. Check the connection and try again.",
  },
  // Aviso del dueño (cada pedido de las tres sucursales)
  "Avisarme de cada pedido — todas las sucursales": {
    fr: "M'avertir de chaque commande — toutes les succursales",
    en: "Alert me about every order — all branches",
  },
  "Activar avisos de las 3 sucursales": {
    fr: "Activer les alertes des 3 succursales",
    en: "Turn on alerts for all 3 branches",
  },
  "Apagar este aviso": {
    fr: "Éteindre cette alerte",
    en: "Turn off this alert",
  },
  "En este aparato: no activo.": {
    fr: "Sur cet appareil : pas actif.",
    en: "On this device: not on.",
  },
  "Tu teléfono suena con cada pedido nuevo de St Michel, Frontenac y Bélanger, aunque la pantalla esté bloqueada o la app cerrada. La notificación dice el código del pedido, la sucursal, si es para recoger o entrega y el total; al tocarla se abre el tablero de esa sucursal.": {
    fr: "Ton téléphone sonne à chaque nouvelle commande de St Michel, Frontenac et Bélanger, même si l'écran est verrouillé ou l'app fermée. La notification dit le code de la commande, la succursale, si c'est pour emporter ou en livraison, et le total ; la toucher ouvre le tableau de cette succursale.",
    en: "Your phone rings with every new order from St Michel, Frontenac and Bélanger, even if the screen is locked or the app is closed. The notification shows the order code, the branch, whether it's pickup or delivery, and the total; tapping it opens that branch's board.",
  },
  "Activo en este aparato: suena con cada pedido nuevo de St Michel, Frontenac y Bélanger, aunque la pantalla esté bloqueada.": {
    fr: "Actif sur cet appareil : il sonne à chaque nouvelle commande de St Michel, Frontenac et Bélanger, même si l'écran est verrouillé.",
    en: "On for this device: it rings with every new order from St Michel, Frontenac and Bélanger, even if the screen is locked.",
  },
  "Agrega la app a tu pantalla de inicio para recibir avisos: iPhone solo manda los avisos a la app instalada, no a Safari.": {
    fr: "Ajoute l'app à ton écran d'accueil pour recevoir les alertes : l'iPhone n'envoie les alertes qu'à l'app installée, pas à Safari.",
    en: "Add the app to your home screen to get alerts: iPhone only sends alerts to the installed app, not to Safari.",
  },
  "Toca Compartir en Safari (el cuadro con la flecha hacia arriba).": {
    fr: "Touche Partager dans Safari (le carré avec la flèche vers le haut).",
    en: "Tap Share in Safari (the square with the arrow pointing up).",
  },
  "Elige «Agregar a pantalla de inicio» y toca Agregar.": {
    fr: "Choisis « Ajouter à l'écran d'accueil » et touche Ajouter.",
    en: "Choose “Add to Home Screen” and tap Add.",
  },
  "Abre la app desde el icono nuevo, entra al Portal y activa el aviso aquí.": {
    fr: "Ouvre l'app depuis la nouvelle icône, entre dans le Portail et active l'alerte ici.",
    en: "Open the app from the new icon, go to the Portal and turn the alert on here.",
  },
  "Los avisos están bloqueados en este aparato, así que la app no puede pedirlos otra vez. En iPhone, ve a Configuración → Notificaciones → Mariachi Delivery y permite las notificaciones; en otro navegador, permítelas en los ajustes del sitio. Después vuelve aquí y activa el aviso.": {
    fr: "Les alertes sont bloquées sur cet appareil, alors l'app ne peut pas les redemander. Sur iPhone, va dans Réglages → Notifications → Mariachi Delivery et autorise les notifications ; dans un autre navigateur, autorise-les dans les réglages du site. Reviens ensuite ici pour activer l'alerte.",
    en: "Alerts are blocked on this device, so the app can't ask for them again. On iPhone, go to Settings → Notifications → Mariachi Delivery and allow notifications; in another browser, allow them in the site settings. Then come back here and turn the alert on.",
  },
  "Este navegador no puede recibir avisos con la pantalla bloqueada. Ábrelo desde tu teléfono, con la app agregada a la pantalla de inicio, y actívalo ahí.": {
    fr: "Ce navigateur ne peut pas recevoir d'alertes avec l'écran verrouillé. Ouvre-le depuis ton téléphone, avec l'app ajoutée à l'écran d'accueil, et active-la là.",
    en: "This browser can't get locked-screen alerts. Open it on your phone, with the app added to the home screen, and turn it on there.",
  },
  "No se pudo comprobar el estado de los avisos en este aparato. Revisa la conexión.": {
    fr: "Impossible de vérifier l'état des alertes sur cet appareil. Vérifie la connexion.",
    en: "Couldn't check the alert status on this device. Check the connection.",
  },
  "No se pudo apagar el aviso. Revisa la conexión e inténtalo de nuevo.": {
    fr: "Impossible d'éteindre l'alerte. Vérifie la connexion et réessaie.",
    en: "Couldn't turn the alert off. Check the connection and try again.",
  },
  "Solo el administrador puede activar los avisos de todas las sucursales. Inicia sesión como administrador para hacerlo.": {
    fr: "Seul l'administrateur peut activer les alertes de toutes les succursales. Connecte-toi comme administrateur pour le faire.",
    en: "Only the administrator can turn on alerts for all branches. Sign in as the administrator to do it.",
  },
  "Pantalla siempre encendida mientras Cocina está abierta": {
    fr: "Écran toujours allumé pendant que la Cuisine est ouverte",
    en: "Screen stays on while the Kitchen board is open",
  },
  "Sonido silenciado": { fr: "Son coupé", en: "Sound muted" },
  "Toca la pantalla una vez para activar el sonido: cuando entre un pedido nuevo, la cocina suena hasta que lo atiendan.":
    {
      fr: "Touche l'écran une fois pour activer le son : quand une nouvelle commande arrive, la cuisine sonne jusqu'à ce qu'on s'en occupe.",
      en: "Tap the screen once to turn the sound on: when a new order comes in, the kitchen rings until someone takes it.",
    },
  "{notice} Los pedidos nuevos quedan rechazados hasta que la sucursal vuelva a estar abierta en el portal.":
    {
      fr: "{notice} Les nouvelles commandes sont refusées jusqu'à ce que la succursale soit rouverte dans le portail.",
      en: "{notice} New orders are rejected until the branch is open again in the portal.",
    },
  "Cargando pedidos…": { fr: "Chargement des commandes…", en: "Loading orders…" },
  "Sin conexión con cocina.": {
    fr: "Pas de connexion avec la cuisine.",
    en: "No connection to the kitchen.",
  },
  "Sin pedidos": { fr: "Aucune commande", en: "No orders" },
  "{n} pedido listo de hace más de 12 horas no se muestra.": {
    fr: "{n} commande prête de plus de 12 heures n'est pas affichée.",
    en: "{n} ready order older than 12 hours isn't shown.",
  },
  "{n} pedidos listos de hace más de 12 horas no se muestran.": {
    fr: "{n} commandes prêtes de plus de 12 heures ne sont pas affichées.",
    en: "{n} ready orders older than 12 hours aren't shown.",
  },
  "¡{n} pedidos nuevos!": {
    fr: "{n} nouvelles commandes !",
    en: "{n} new orders!",
  },
  "¡Pedido nuevo!": { fr: "Nouvelle commande !", en: "New order!" },
  "Para recoger a las {time}": {
    fr: "À récupérer à {time}",
    en: "Pickup at {time}",
  },
  "Para recoger · lo antes posible": {
    fr: "À récupérer · dès que possible",
    en: "Pickup · as soon as possible",
  },
  "Toca para ver el pedido": {
    fr: "Touche pour voir la commande",
    en: "Tap to see the order",
  },
  // Disponibilidad de platillos desde la propia cocina y contacto
  // con el repartidor cuando el pedido ya está listo y no llega.
  "Disponibilidad de platillos": {
    fr: "Disponibilité des plats",
    en: "Dish availability",
  },
  "1 platillo no disponible aquí": {
    fr: "1 plat indisponible ici",
    en: "1 dish unavailable here",
  },
  "{n} platillos no disponibles aquí": {
    fr: "{n} plats indisponibles ici",
    en: "{n} dishes unavailable here",
  },
  "¿El repartidor no llega?": {
    fr: "Le livreur n'arrive pas ?",
    en: "Courier running late?",
  },
  "El pedido ya está listo: llámalo o escríbele por WhatsApp para saber cómo va.":
    {
      fr: "La commande est déjà prête : appelle-le ou écris-lui sur WhatsApp pour savoir où il en est.",
      en: "The order is already ready: call him or message him on WhatsApp to see how he's doing.",
    },
  "Llamar a {name}": { fr: "Appeler {name}", en: "Call {name}" },
  "Llamar al repartidor {name} al {phone} por el pedido #{id}": {
    fr: "Appeler le livreur {name} au {phone} pour la commande #{id}",
    en: "Call courier {name} at {phone} about order #{id}",
  },
  "WhatsApp al repartidor": {
    fr: "WhatsApp au livreur",
    en: "WhatsApp the courier",
  },
  "Escribir por WhatsApp al repartidor {name} por el pedido #{id}: se abre WhatsApp con el mensaje ya escrito.":
    {
      fr: "Écrire sur WhatsApp au livreur {name} pour la commande #{id} : WhatsApp s'ouvre avec le message déjà écrit.",
      en: "Message courier {name} on WhatsApp about order #{id}: WhatsApp opens with the message already written.",
    },
  "Hola {name}, te escribo de la cocina de Pozolería El Mariachi ({branch}): el pedido #{id} ya está listo y te está esperando en la sucursal para entregarlo en {address}. ¿Ya vienes en camino?":
    {
      fr: "Bonjour {name}, je t'écris de la cuisine de Pozolería El Mariachi ({branch}) : la commande #{id} est prête et t'attend à la succursale pour la livrer à {address}. Es-tu déjà en route ?",
      en: "Hi {name}, this is the kitchen at Pozolería El Mariachi ({branch}): order #{id} is ready and waiting for you at the branch to deliver it to {address}. Are you on your way?",
    },
  // Alarma verde del repartidor (entrega nueva o asignada)
  "Entrega nueva": { fr: "Nouvelle livraison", en: "New delivery" },
  "¡Entrega nueva!": {
    fr: "Nouvelle livraison !",
    en: "New delivery!",
  },
  "¡{n} entregas nuevas!": {
    fr: "{n} nouvelles livraisons !",
    en: "{n} new deliveries!",
  },
  "¡Entrega asignada!": {
    fr: "Livraison assignée !",
    en: "Delivery assigned to you!",
  },
  "Hay una entrega lista esperando repartidor.": {
    fr: "Une livraison est prête et attend un livreur.",
    en: "A delivery is ready and waiting for a courier.",
  },
  "La cocina te asignó esta entrega: ve al restaurante por el pedido.": {
    fr: "La cuisine t'a assigné cette livraison : va chercher la commande au restaurant.",
    en: "The kitchen assigned this delivery to you: head to the restaurant to pick up the order.",
  },
  "Voy por el pedido": {
    fr: "Je vais chercher la commande",
    en: "I'm going to pick it up",
  },
  "Ver después": { fr: "Voir plus tard", en: "See it later" },
  "Toca la pantalla una vez para activar el sonido: cuando haya una entrega nueva, tu teléfono suena hasta que la aceptes.":
    {
      fr: "Touche l'écran une fois pour activer le son : quand une nouvelle livraison arrive, ton téléphone sonne jusqu'à ce que tu l'acceptes.",
      en: "Tap the screen once to turn the sound on: when a new delivery comes in, your phone rings until you accept it.",
    },
  "Pantalla siempre encendida mientras Repartidor está abierta": {
    fr: "Écran toujours allumé tant que Livreur est ouvert",
    en: "Screen stays on while Courier is open",
  },
  // Tarjeta del repartidor
  "Recoger en": { fr: "À récupérer à", en: "Pickup at" },
  " · listo {elapsed}": { fr: " · prête {elapsed}", en: " · ready {elapsed}" },
  "Total (ya pagado en línea)": {
    fr: "Total (déjà payé en ligne)",
    en: "Total (already paid online)",
  },
});
Object.assign(STRINGS, {
  // Tarjeta del repartidor (pasos)
  "Llegué al restaurante": {
    fr: "Je suis arrivé au restaurant",
    en: "I'm at the restaurant",
  },
  "Recogí el pedido": {
    fr: "J'ai récupéré la commande",
    en: "I picked up the order",
  },
  "Avisar por SMS que ya llegué al domicilio del pedido #{id}": {
    fr: "Prévenir par SMS que je suis arrivé au domicile de la commande #{id}",
    en: "Text the customer that I've arrived at the home for order #{id}",
  },
  "Enviando el aviso…": { fr: "Envoi de l'avis…", en: "Sending the notice…" },
  "Ya llegué: avisar al cliente por SMS": {
    fr: "Je suis arrivé : prévenir le client par SMS",
    en: "I've arrived: text the customer",
  },
  "Foto lista": { fr: "Photo prête", en: "Photo ready" },
  "Ya puedes marcar «Entregado».": {
    fr: "Tu peux maintenant marquer « Livrée ».",
    en: "You can now mark it “Delivered”.",
  },
  "Al llegar al domicilio, toma la foto del pedido entregado: es la confirmación de la entrega y sin ella no se puede cerrar.":
    {
      fr: "En arrivant au domicile, prends la photo de la commande livrée : c'est la confirmation de la livraison et sans elle on ne peut pas fermer.",
      en: "When you arrive at the home, take the photo of the delivered order: it's the delivery confirmation and without it you can't close it.",
    },
  "Cambiar la foto": { fr: "Changer la photo", en: "Change photo" },
  "Tomar la foto": { fr: "Prendre la photo", en: "Take the photo" },
  "{action} de confirmación de la entrega del pedido #{id}": {
    fr: "{action} de confirmation de la livraison de la commande #{id}",
    en: "{action} for the delivery confirmation of order #{id}",
  },
  "Elegir la foto de confirmación de la entrega del pedido #{id}": {
    fr: "Choisir la photo de confirmation de la livraison de la commande #{id}",
    en: "Choose the delivery confirmation photo for order #{id}",
  },
  "Subiendo la foto…": { fr: "Envoi de la photo…", en: "Uploading the photo…" },
  "Cambiar foto": { fr: "Changer la photo", en: "Change photo" },
  "Tomar foto de confirmación": {
    fr: "Prendre la photo de confirmation",
    en: "Take confirmation photo",
  },
  "Primero toma la foto de confirmación para poder marcar «Entregado».": {
    fr: "Prends d'abord la photo de confirmation pour pouvoir marquer « Livrée ».",
    en: "First take the confirmation photo to be able to mark it “Delivered”.",
  },
  "Entregada": { fr: "Livrée", en: "Delivered" },
  "Entregada a las {time}": { fr: "Livrée à {time}", en: "Delivered at {time}" },
  "No se pudo mandar el aviso. Llama al cliente.": {
    fr: "Impossible d'envoyer l'avis. Appelle le client.",
    en: "Couldn't send the notice. Call the customer.",
  },
});
Object.assign(STRINGS, {
  // Vista Repartidor
  "Compartiendo tu ubicación: el cliente ve dónde va su pedido.": {
    fr: "Partage de ta position : le client voit où s'en va sa commande.",
    en: "Sharing your location: the customer sees where their order is.",
  },
  "Tu ubicación no se está compartiendo: el cliente no verá el mapa. Revisa el permiso de ubicación de tu teléfono; la entrega sigue normal.":
    {
      fr: "Ta position n'est pas partagée : le client ne verra pas la carte. Vérifie l'autorisation de localisation de ton téléphone ; la livraison continue normalement.",
      en: "Your location isn't being shared: the customer won't see the map. Check your phone's location permission; the delivery continues as normal.",
    },
  "Activando la ubicación…": {
    fr: "Activation de la localisation…",
    en: "Turning on location…",
  },
  "Cargando repartidores…": {
    fr: "Chargement des livreurs…",
    en: "Loading couriers…",
  },
  "No se pudo cargar la lista de repartidores.": {
    fr: "Impossible de charger la liste des livreurs.",
    en: "Couldn't load the courier list.",
  },
  "Todavía no hay repartidores registrados. El dueño los agrega en Portal → Repartidores con su nombre y teléfono; en cuanto haya uno, aquí podrá elegir su nombre y empezar a entregar.":
    {
      fr: "Il n'y a pas encore de livreurs enregistrés. Le propriétaire les ajoute dans Portail → Livreurs avec leur nom et téléphone ; dès qu'il y en aura un, il pourra choisir son nom ici et commencer à livrer.",
      en: "There are no couriers registered yet. The owner adds them in Portal → Couriers with their name and phone; as soon as there's one, they can pick their name here and start delivering.",
    },
  "Elegir repartidor": { fr: "Choisir le livreur", en: "Choose courier" },
  "¿Quién eres?": { fr: "Qui es-tu ?", en: "Who are you?" },
  "Elige tu nombre para ver las entregas. Tu elección se guarda en este teléfono.":
    {
      fr: "Choisis ton nom pour voir les livraisons. Ton choix est gardé sur ce téléphone.",
      en: "Pick your name to see the deliveries. Your choice is saved on this phone.",
    },
  "Soy {name}": { fr: "Je suis {name}", en: "I'm {name}" },
  "Desactivado": { fr: "Désactivé", en: "Deactivated" },
  "Hola, {name}": { fr: "Salut, {name}", en: "Hi, {name}" },
  "Estás desactivado: no puedes tomar entregas nuevas. El dueño puede activarte en Portal → Repartidores.":
    {
      fr: "Tu es désactivé : tu ne peux pas prendre de nouvelles livraisons. Le propriétaire peut te réactiver dans Portail → Livreurs.",
      en: "You're deactivated: you can't take new deliveries. The owner can reactivate you in Portal → Couriers.",
    },
  "Entregas disponibles": {
    fr: "Livraisons disponibles",
    en: "Available deliveries",
  },
  "Buscando entregas…": {
    fr: "Recherche de livraisons…",
    en: "Looking for deliveries…",
  },
  "No hay entregas listas esperando repartidor ahora. Esta lista se actualiza sola cada pocos segundos.":
    {
      fr: "Il n'y a aucune livraison prête en attente d'un livreur en ce moment. Cette liste se met à jour toute seule toutes les quelques secondes.",
      en: "There are no ready deliveries waiting for a courier right now. This list updates itself every few seconds.",
    },
  "Mis entregas": { fr: "Mes livraisons", en: "My deliveries" },
  "Cargando tus entregas…": {
    fr: "Chargement de tes livraisons…",
    en: "Loading your deliveries…",
  },
  "No tienes entregas en curso. Toma una de «Entregas disponibles» cuando haya.":
    {
      fr: "Tu n'as aucune livraison en cours. Prends-en une dans « Livraisons disponibles » quand il y en aura.",
      en: "You have no deliveries in progress. Take one from “Available deliveries” when there is one.",
    },
  "Entregadas hoy": { fr: "Livrées aujourd'hui", en: "Delivered today" },
  // Fila del menú
  "Ver {name}": { fr: "Voir {name}", en: "View {name}" },
  "Agregar {name}": { fr: "Ajouter {name}", en: "Add {name}" },
});
Object.assign(STRINGS, {
  // Portal: estados de sucursal
  "Abierta ahora": { fr: "Ouverte maintenant", en: "Open now" },
  "Cerrada por el momento": {
    fr: "Fermée pour le moment",
    en: "Closed for now",
  },
  "Desactivada": { fr: "Désactivée", en: "Deactivated" },
  "Fuera de horario": { fr: "Hors horaire", en: "Outside hours" },
  // Portal: tarjeta de sucursal
  "Sucursal {branch}": { fr: "Succursale {branch}", en: "Branch {branch}" },
  "Sucursal activa": { fr: "Succursale active", en: "Active branch" },
  "Si la apagas, esta sucursal deja de recibir pedidos de todo tipo hasta que la vuelvas a activar.":
    {
      fr: "Si tu l'éteins, cette succursale arrête de recevoir des commandes de tout type jusqu'à ce que tu la réactives.",
      en: "If you turn it off, this branch stops receiving orders of any kind until you turn it back on.",
    },
  "Sucursal activa: {branch}": {
    fr: "Succursale active : {branch}",
    en: "Active branch: {branch}",
  },
  "Pausa temporal, como en Uber Eats: no entran pedidos nuevos pero el horario se queda como está, y reabres con el mismo interruptor.":
    {
      fr: "Pause temporaire, comme sur Uber Eats : aucune nouvelle commande n'entre mais l'horaire reste tel quel, et tu rouvres avec le même interrupteur.",
      en: "Temporary pause, like on Uber Eats: no new orders come in but the hours stay as they are, and you reopen with the same switch.",
    },
  "Cerrada por el momento: {branch}": {
    fr: "Fermée pour le moment : {branch}",
    en: "Closed for now: {branch}",
  },
  "Abierto 24 horas": { fr: "Ouvert 24 heures", en: "Open 24 hours" },
  "La sucursal recibe pedidos a cualquier hora, todos los días, sin tener que poner el horario día por día. Al apagarlo, cada día vuelve a su hora de apertura y cierre de abajo.":
    {
      fr: "La succursale reçoit des commandes à toute heure, tous les jours, sans avoir à mettre l'horaire jour par jour. En l'éteignant, chaque jour revient à ses heures d'ouverture et de fermeture ci-dessous.",
      en: "The branch takes orders at any time, every day, without setting the hours day by day. When you turn it off, each day goes back to the opening and closing times below.",
    },
  "Abierto 24 horas: {branch}": {
    fr: "Ouvert 24 heures : {branch}",
    en: "Open 24 hours: {branch}",
  },
  "WhatsApp para avisos": {
    fr: "WhatsApp pour les avis",
    en: "WhatsApp for notices",
  },
  "El número de WhatsApp de esta sucursal. Con él, el cliente ve en su seguimiento el botón «Avisar al restaurante por WhatsApp» y te llega su pedido con el resumen ya escrito, por si no lo viste en cocina. Al personal no le hace falta: en Cocina cada pedido ya trae su propio botón para avisarle al cliente por WhatsApp cuando está listo. Si lo dejas vacío, el botón del cliente no aparece en esta sucursal.":
    {
      fr: "Le numéro WhatsApp de cette succursale. Avec lui, le client voit dans son suivi le bouton « Prévenir le restaurant par WhatsApp » et tu reçois sa commande avec le résumé déjà écrit, au cas où tu ne l'aurais pas vue en cuisine. Le personnel n'en a pas besoin : en Cuisine, chaque commande a déjà son propre bouton pour prévenir le client par WhatsApp quand elle est prête. Si tu le laisses vide, le bouton du client n'apparaît pas dans cette succursale.",
      en: "This branch's WhatsApp number. With it, the customer sees the “Notify the restaurant on WhatsApp” button in their tracking and you get their order with the summary already written, in case you missed it in the kitchen. Staff don't need it: in the Kitchen each order already has its own button to notify the customer on WhatsApp when it's ready. If you leave it empty, the customer's button doesn't appear at this branch.",
    },
  "Con código de país si no es de Canadá o EE. UU. (ej. 52 para México). Se guarda en solo dígitos.":
    {
      fr: "Avec l'indicatif du pays si ce n'est pas le Canada ou les É.-U. (ex. 52 pour le Mexique). Il est gardé en chiffres seulement.",
      en: "With the country code if it's not Canada or the US (e.g. 52 for Mexico). It's saved as digits only.",
    },
  "Hola, esta es una prueba del aviso por WhatsApp de Pozolería El Mariachi ({branch}).":
    {
      fr: "Bonjour, ceci est un test de l'avis WhatsApp de Pozolería El Mariachi ({branch}).",
      en: "Hi, this is a test of the WhatsApp notice from Pozolería El Mariachi ({branch}).",
    },
  "Probar este WhatsApp": {
    fr: "Tester ce WhatsApp",
    en: "Test this WhatsApp",
  },
  "Horario de la semana": {
    fr: "Horaire de la semaine",
    en: "Weekly hours",
  },
  "Fuera de este horario no entran pedidos «lo antes posible» ni entregas; el cliente solo puede programar su recogida dentro del horario.":
    {
      fr: "En dehors de cet horaire, aucune commande « dès que possible » ni livraison n'entre ; le client peut seulement programmer sa récupération dans l'horaire.",
      en: "Outside these hours, no “as soon as possible” orders or deliveries come in; the customer can only schedule their pickup within the hours.",
    },
  "Cerrado el {day}": { fr: "Fermé le {day}", en: "Closed on {day}" },
  "Cerrado": { fr: "Fermé", en: "Closed" },
  "Apertura del {day}": { fr: "Ouverture du {day}", en: "Opening on {day}" },
  "Cierre del {day}": { fr: "Fermeture du {day}", en: "Closing on {day}" },
  "«{branch}» quedó guardada: {detail}": {
    fr: "« {branch} » enregistrée : {detail}",
    en: "“{branch}” saved: {detail}",
  },
  "la sucursal está desactivada y no recibe pedidos.": {
    fr: "la succursale est désactivée et ne reçoit pas de commandes.",
    en: "the branch is deactivated and isn't taking orders.",
  },
  "la sucursal quedó marcada como cerrada por el momento.": {
    fr: "la succursale est marquée fermée pour le moment.",
    en: "the branch is marked closed for now.",
  },
  "la sucursal quedó activa con su horario actualizado.": {
    fr: "la succursale est active avec son horaire mis à jour.",
    en: "the branch is active with its hours updated.",
  },
  "No se guardó la sucursal. Inténtalo de nuevo.": {
    fr: "La succursale n'a pas été enregistrée. Réessaie.",
    en: "The branch wasn't saved. Try again.",
  },
  "Guardando…": { fr: "Enregistrement…", en: "Saving…" },
  "Guardar sucursal": {
    fr: "Enregistrer la succursale",
    en: "Save branch",
  },
  // Portal: disponibilidad por sucursal
  "«{name}» ya se vende otra vez en {branch}.": {
    fr: "« {name} » se vend de nouveau à {branch}.",
    en: "“{name}” is on sale again at {branch}.",
  },
  "«{name}» quedó no disponible solo en {branch}: en las demás sucursales se sigue vendiendo.":
    {
      fr: "« {name} » est maintenant indisponible seulement à {branch} : il continue de se vendre dans les autres succursales.",
      en: "“{name}” is now unavailable only at {branch}: it keeps selling at the other branches.",
    },
  "La opción «{option}» de «{name}» ya se puede elegir otra vez en {branch}.": {
    fr: "L'option « {option} » de « {name} » peut de nouveau se choisir à {branch}.",
    en: "The “{option}” option of “{name}” can be chosen again at {branch}.",
  },
  "La opción «{option}» de «{name}» quedó no disponible solo en {branch}: el platillo se sigue vendiendo ahí con las demás opciones.":
    {
      fr: "L'option « {option} » de « {name} » est maintenant indisponible seulement à {branch} : le plat continue de s'y vendre avec les autres options.",
      en: "The “{option}” option of “{name}” is now unavailable only at {branch}: the dish keeps selling there with the other options.",
    },
  "No se guardó el cambio. Inténtalo de nuevo.": {
    fr: "Le changement n'a pas été enregistré. Réessaie.",
    en: "The change wasn't saved. Try again.",
  },
  "Platillos en esta sucursal": {
    fr: "Plats dans cette succursale",
    en: "Dishes at this branch",
  },
  "Si algo se acaba solo aquí, apágalo en esta lista: desaparece del menú de esta sucursal y en las demás se sigue vendiendo. Y si lo que se acabó es solo una carne, apágala bajo su platillo: el platillo se sigue vendiendo aquí con las demás carnes. Todo se guarda al momento.":
    {
      fr: "Si quelque chose manque seulement ici, éteins-le dans cette liste : il disparaît du menu de cette succursale et continue de se vendre dans les autres. Et si ce qui manque est seulement une viande, éteins-la sous son plat : le plat continue de se vendre ici avec les autres viandes. Tout s'enregistre tout de suite.",
      en: "If something runs out only here, turn it off in this list: it disappears from this branch's menu and keeps selling at the others. And if what ran out is just one meat, turn it off under its dish: the dish keeps selling here with the other meats. Everything saves right away.",
    },
  "Cargando los platillos…": {
    fr: "Chargement des plats…",
    en: "Loading the dishes…",
  },
  "No se pudieron cargar los platillos.": {
    fr: "Impossible de charger les plats.",
    en: "Couldn't load the dishes.",
  },
  "Oculto en todas las sucursales (se enciende en «Menú»)": {
    fr: "Masqué dans toutes les succursales (il s'allume dans « Menu »)",
    en: "Hidden at all branches (turn it on in “Menu”)",
  },
  "No disponible en esta sucursal": {
    fr: "Indisponible dans cette succursale",
    en: "Unavailable at this branch",
  },
  "Se vende en esta sucursal": {
    fr: "Se vend dans cette succursale",
    en: "On sale at this branch",
  },
  "Se puede elegir en esta sucursal": {
    fr: "Peut se choisir dans cette succursale",
    en: "Can be chosen at this branch",
  },
  // Portal: repartidores
  "Repartidores": { fr: "Livreurs", en: "Couriers" },
  "Son tus repartidores: cada uno abre la pestaña «Repartidor» en su teléfono, elige su nombre de esta lista y toma las entregas listas. Desactiva a quien ya no reparta para que no pueda tomar entregas nuevas.":
    {
      fr: "Ce sont tes livreurs : chacun ouvre l'onglet « Livreur » sur son téléphone, choisit son nom dans cette liste et prend les livraisons prêtes. Désactive celui qui ne livre plus pour qu'il ne puisse plus prendre de nouvelles livraisons.",
      en: "These are your couriers: each one opens the “Courier” tab on their phone, picks their name from this list and takes the ready deliveries. Deactivate anyone who no longer delivers so they can't take new deliveries.",
    },
  "Agregar repartidor": { fr: "Ajouter un livreur", en: "Add courier" },
  "Agregando…": { fr: "Ajout…", en: "Adding…" },
  "No se pudieron cargar los repartidores.": {
    fr: "Impossible de charger les livreurs.",
    en: "Couldn't load the couriers.",
  },
  "Todavía no hay repartidores. Agrega el primero con el formulario de arriba: en cuanto exista, podrá elegir su nombre en la pestaña «Repartidor» y tomar entregas.":
    {
      fr: "Il n'y a pas encore de livreurs. Ajoute le premier avec le formulaire ci-dessus : dès qu'il existera, il pourra choisir son nom dans l'onglet « Livreur » et prendre des livraisons.",
      en: "There are no couriers yet. Add the first one with the form above: as soon as they exist, they can pick their name in the “Courier” tab and take deliveries.",
    },
  "{phone} · Activo: puede tomar entregas": {
    fr: "{phone} · Actif : peut prendre des livraisons",
    en: "{phone} · Active: can take deliveries",
  },
  "{phone} · Desactivado: no puede tomar entregas": {
    fr: "{phone} · Désactivé : ne peut pas prendre de livraisons",
    en: "{phone} · Deactivated: can't take deliveries",
  },
  "«{name}» ya es repartidor: puede elegir su nombre en la pestaña «Repartidor» y tomar entregas.":
    {
      fr: "« {name} » est maintenant livreur : il peut choisir son nom dans l'onglet « Livreur » et prendre des livraisons.",
      en: "“{name}” is now a courier: they can pick their name in the “Courier” tab and take deliveries.",
    },
  "«{name}» quedó activo: ya puede tomar entregas.": {
    fr: "« {name} » est actif : il peut prendre des livraisons.",
    en: "“{name}” is active: they can take deliveries.",
  },
  "«{name}» quedó desactivado: ya no puede tomar entregas nuevas.": {
    fr: "« {name} » est désactivé : il ne peut plus prendre de nouvelles livraisons.",
    en: "“{name}” is deactivated: they can't take new deliveries anymore.",
  },
  "No se pudo agregar al repartidor. Inténtalo de nuevo.": {
    fr: "Impossible d'ajouter le livreur. Réessaie.",
    en: "Couldn't add the courier. Try again.",
  },
  "Escribe el nombre del repartidor.": {
    fr: "Écris le nom du livreur.",
    en: "Enter the courier's name.",
  },
  "Escribe un teléfono de 10 u 11 dígitos.": {
    fr: "Écris un téléphone de 10 ou 11 chiffres.",
    en: "Enter a 10- or 11-digit phone number.",
  },
});
Object.assign(STRINGS, {
  // Portal: relevé mensual (estado de cuenta por restaurante)
  "Relevé mensual": { fr: "Relevé mensuel", en: "Monthly statement" },
  // Portal: cierre mensual (sucesor del relevé, por empresa)
  "Cierre mensual": { fr: "Clôture mensuelle", en: "Monthly closing" },
  "Marcar como prueba": { fr: "Marquer comme test", en: "Mark as test" },
  "También registrado en Clover": { fr: "Aussi enregistré dans Clover", en: "Also recorded in Clover" },
  "El cierre lo excluye de las ventas y lo cuenta como excluido; no se borra.":
    { fr: "La clôture l'exclut des ventes et le compte comme exclu ; il n'est pas supprimé.", en: "The closing excludes it from sales and counts it as excluded; it is not deleted." },
  "Marca manual (no hay conexión con Clover): el cierre cuenta la venta una sola vez.":
    { fr: "Marque manuelle (aucune connexion Clover) : la clôture compte la vente une seule fois.", en: "Manual flag (there is no Clover connection): the closing counts the sale only once." },
  "El cierre completo para la contadora, por empresa y sucursal: cuánto se vendió, cuánto se cobró, cuánto costó la entrega y qué falta por revisar. El relevé sigue existiendo aparte; esto no lo reemplaza.":
    { fr: "La clôture complète pour la comptable, par entreprise et succursale : combien a été vendu, combien a été encaissé, combien la livraison a coûté et ce qui reste à réviser. Le relevé continue d'exister à part ; ceci ne le remplace pas.", en: "The full closing for your accountant, by company and branch: how much was sold, how much was collected, what delivery cost and what still needs review. The statement still exists separately; this does not replace it." },
  "Empresa (razón social)": { fr: "Entreprise (raison sociale)", en: "Company (legal name)" },
  "Total facturé aux clients": { fr: "Total facturé aux clients", en: "Total billed to customers" },
  "Encaissement net": { fr: "Encaissement net", en: "Net collected" },
  "Pendientes:": { fr: "En attente :", en: "Pending:" },
  "pagos sin confirmar": { fr: "paiements non confirmés", en: "unconfirmed payments" },
  "costos Exprés": { fr: "coûts Exprés", en: "Exprés costs" },
  "facturas por revisar": { fr: "factures à réviser", en: "invoices to review" },
  "pruebas excluidas": { fr: "tests exclus", en: "excluded tests" },
  "números de empresa incompletos": { fr: "numéros d'entreprise incomplets", en: "incomplete company numbers" },
  "À réviser": { fr: "À réviser", en: "To review" },
  "Provisoire": { fr: "Provisoire", en: "Provisional" },
  "Motivo (solo si ya hay una versión aprobada)": { fr: "Motif (seulement si une version approuvée existe déjà)", en: "Reason (only if an approved version already exists)" },
  "Generar y guardar el cierre (todas las sucursales)": { fr: "Générer et enregistrer la clôture (toutes les succursales)", en: "Generate and save the closing (all branches)" },
  "Comprobantes": { fr: "Justificatifs", en: "Receipts" },
  "Todavía no hay comprobantes guardados para este cierre: se adjuntan con cada factura de Uber y con cada nómina de reparto.":
    { fr: "Aucun justificatif enregistré pour cette clôture : ils s'ajoutent avec chaque facture Uber et chaque paie des livreurs.", en: "No receipts saved for this closing yet: they are attached with each Uber invoice and each delivery payroll entry." },
  "Versiones guardadas": { fr: "Versions enregistrées", en: "Saved versions" },
  "Aún no se ha guardado ninguna versión. El día 1 se genera sola la del mes anterior como borrador.":
    { fr: "Aucune version enregistrée. Le 1er du mois, celle du mois précédent se génère seule comme brouillon.", en: "No version saved yet. On the 1st, last month's is generated automatically as a draft." },
  "Aprobado": { fr: "Approuvé", en: "Approved" },
  "Borrador": { fr: "Brouillon", en: "Draft" },
  "Aprobar": { fr: "Approuver", en: "Approve" },
  "Ajuste:": { fr: "Ajustement :", en: "Adjustment:" },
  "Transferencias de Stripe del mes": { fr: "Transferts Stripe du mois", en: "Stripe payouts this month" },
  "Sin transferencias registradas en este mes (se llenan al generar o previsualizar el cierre con Stripe conectado).":
    { fr: "Aucun transfert enregistré ce mois-ci (ils se remplissent en générant ou prévisualisant la clôture avec Stripe connecté).", en: "No payouts recorded this month (they fill in when generating or previewing the closing with Stripe connected)." },
  "Depósito confirmado": { fr: "Dépôt confirmé", en: "Deposit confirmed" },
  "Transfert envoyé (sin confirmar en el banco)": { fr: "Transfert envoyé (non confirmé à la banque)", en: "Payout sent (not bank-confirmed)" },
  "Confirmar depósito": { fr: "Confirmer le dépôt", en: "Confirm deposit" },
  "Facturas de Uber Direct": { fr: "Factures Uber Direct", en: "Uber Direct invoices" },
  "Referencia de la factura": { fr: "Référence de la facture", en: "Invoice reference" },
  "Nombre en la factura (razón social)": { fr: "Nom sur la facture (raison sociale)", en: "Name on the invoice (legal name)" },
  "Adjuntar factura (archivo)": { fr: "Joindre la facture (fichier)", en: "Attach invoice (file)" },
  "Guardar sin archivo": { fr: "Enregistrer sans fichier", en: "Save without file" },
  "Importar CSV de Uber": { fr: "Importer le CSV Uber", en: "Import Uber CSV" },
  "sin pedido ligado": { fr: "sans commande liée", en: "no order linked" },
  "Código del pedido": { fr: "Code de la commande", en: "Order code" },
  "Ligar": { fr: "Lier", en: "Link" },
  "Nómina de reparto propio": { fr: "Paie des livreurs propres", en: "Own-delivery payroll" },
  "Los repartidores cobran $17/h: registra la nómina del período UNA vez por sucursal. La repartición por pedido del Excel es solo «estimé» y nunca duplica este gasto.":
    { fr: "Les livreurs sont payés 17 $/h : enregistre la paie de la période UNE fois par succursale. La répartition par commande dans Excel est seulement « estimé » et ne double jamais cette dépense.", en: "Couriers are paid $17/h: record the period payroll ONCE per branch. The per-order split in Excel is only an estimate and never double-counts this expense." },
  "Guardar nómina sin comprobante": { fr: "Enregistrer la paie sans justificatif", en: "Save payroll without receipt" },
  "Guardar con comprobante": { fr: "Enregistrer avec justificatif", en: "Save with receipt" },
  "con comprobante": { fr: "avec justificatif", en: "with receipt" },
  "Empresas (razones sociales)": { fr: "Entreprises (raisons sociales)", en: "Companies (legal names)" },
  "Los pedidos no guardan la razón social: el cierre la toma de esta configuración y así lo declara en el documento. Los números vacíos salen como «Non configuré» y cuentan como pendiente: nunca se inventan.":
    { fr: "Les commandes ne conservent pas la raison sociale : la clôture la prend de cette configuration et le déclare dans le document. Les numéros vides sortent comme « Non configuré » et comptent comme en attente : ils ne sont jamais inventés.", en: "Orders do not store the legal name: the closing takes it from this configuration and states so in the document. Empty numbers show as “Non configuré” and count as pending: they are never made up." },
  "Nombre legal": { fr: "Nom légal", en: "Legal name" },
  "Número TPS": { fr: "Numéro de TPS", en: "GST number" },
  "Número TVQ": { fr: "Numéro de TVQ", en: "QST number" },
  "Guardar empresa": { fr: "Enregistrer l'entreprise", en: "Save company" },
  "Nueva empresa": { fr: "Nouvelle entreprise", en: "New company" },
  "Borrar empresa": { fr: "Supprimer l'entreprise", en: "Delete company" },
  "El estado de cuenta de cada restaurante para tu contadora, estilo el relevé de Uber Eats: ventas brutas, TPS y TVQ por separado, remises, reembolsos y el total neto (ventas brutas menos los reembolsos), con el detalle día por día. La entrega Exprés que pagan los clientes sale solo como dato informativo: Uber Direct te expide su propia factura por ella. El documento sale en francés.":
    {
      fr: "L'état de compte de chaque restaurant pour ta comptable, dans le style du relevé Uber Eats : ventes brutes, TPS et TVQ séparées, remises, remboursements et le total net (ventes brutes moins les remboursements), avec le détail jour par jour. La livraison Exprés payée par les clients n'y figure qu'à titre informatif : Uber Direct t'émet sa propre facture pour elle. Le document est en français.",
      en: "Each restaurant's statement for your accountant, Uber Eats statement style: gross sales, GST and QST listed separately, discounts, refunds and the net total (gross sales minus refunds), with the day-by-day detail. The Exprés delivery customers pay appears only as information: Uber Direct issues you its own invoice for it. The document is in French.",
    },
  "Formato": { fr: "Format", en: "Format" },
  "Mes del relevé": { fr: "Mois du relevé", en: "Statement month" },
  "Consolidado (las tres sucursales)": {
    fr: "Consolidé (les trois succursales)",
    en: "Consolidated (all three branches)",
  },
  "Descargar el relevé en PDF": {
    fr: "Télécharger le relevé en PDF",
    en: "Download the statement PDF",
  },
  "Ventas brutas": { fr: "Ventes brutes", en: "Gross sales" },
  "Total neto": { fr: "Total net", en: "Net total" },
  "Relevés ya emitidos": {
    fr: "Relevés déjà émis",
    en: "Statements already issued",
  },
  "Cada día 1 se generan solos los del mes anterior y se mandan por correo. Aquí quedan guardados tal como se emitieron: aunque después se edite un pedido, el relevé no cambia.":
    {
      fr: "Le 1er de chaque mois, ceux du mois précédent sont générés tout seuls et envoyés par courriel. Ils restent ici tels qu'ils ont été émis : même si une commande est modifiée ensuite, le relevé ne change pas.",
      en: "On the 1st of each month, the previous month's statements are generated automatically and emailed. They stay here exactly as issued: even if an order is edited later, the statement does not change.",
    },
  "Todavía no hay relevés emitidos. El primero se genera solo el día 1, o puedes generarlo ahora con el botón de generar.":
    {
      fr: "Aucun relevé émis pour le moment. Le premier sera généré tout seul le 1er, ou tu peux le générer maintenant avec le bouton de génération.",
      en: "No statements issued yet. The first one is generated automatically on the 1st, or you can generate it now with the generate button.",
    },
  "Generar los relevés del mes elegido": {
    fr: "Générer les relevés du mois choisi",
    en: "Generate the selected month's statements",
  },
  "Se generaron o reemitieron {n} relevés.": {
    fr: "{n} relevés générés ou réémis.",
    en: "{n} statements generated or re-issued.",
  },
  "Ese mes ya tenía sus relevés: no se duplicó nada.": {
    fr: "Ce mois avait déjà ses relevés : rien n'a été dupliqué.",
    en: "That month already had its statements: nothing was duplicated.",
  },
  "No se pudo cargar la lista de relevés.": {
    fr: "Impossible de charger la liste des relevés.",
    en: "The statement list could not be loaded.",
  },
  "Correo enviado a {detail}": {
    fr: "Courriel envoyé à {detail}",
    en: "Email sent to {detail}",
  },
  "Correo no enviado: {detail}": {
    fr: "Courriel non envoyé : {detail}",
    en: "Email not sent: {detail}",
  },
  "Correo pendiente": {
    fr: "Courriel en attente",
    en: "Email pending",
  },
  "Correo para los relevés automáticos": {
    fr: "Courriel pour les relevés automatiques",
    en: "Email for the automatic statements",
  },
  "Correos que reciben los relevés cada mes, separados por comas (el tuyo y el de tu contadora, por ejemplo).":
    {
      fr: "Courriels qui reçoivent les relevés chaque mois, séparés par des virgules (le tien et celui de ta comptable, par exemple).",
      en: "Emails that receive the statements every month, separated by commas (yours and your accountant's, for example).",
    },
  "Guardar correos": {
    fr: "Enregistrer les courriels",
    en: "Save emails",
  },
  "Correos guardados.": {
    fr: "Courriels enregistrés.",
    en: "Emails saved.",
  },
  // Portal: reportes de ventas
  "Reportes de ventas": { fr: "Rapports de ventes", en: "Sales reports" },
  "Las ventas de tus restaurantes con el desglose de impuestos, listas para tu contadora. Elige el periodo y la fecha, revisa el resumen y descarga el PDF.":
    {
      fr: "Les ventes de tes restaurants avec le détail des taxes, prêtes pour ta comptable. Choisis la période et la date, regarde le résumé et télécharge le PDF.",
      en: "Your restaurants' sales with the tax breakdown, ready for your accountant. Pick the period and date, check the summary and download the PDF.",
    },
  "Periodo del reporte": { fr: "Période du rapport", en: "Report period" },
  "Día": { fr: "Jour", en: "Day" },
  "Semana": { fr: "Semaine", en: "Week" },
  "Mes": { fr: "Mois", en: "Month" },
  "día": { fr: "jour", en: "day" },
  "semana": { fr: "semaine", en: "week" },
  "mes": { fr: "mois", en: "month" },
  "Anterior {step}": { fr: "Précédent : {step}", en: "Previous {step}" },
  "Siguiente {step}": { fr: "Suivant : {step}", en: "Next {step}" },
  "Fecha del reporte": { fr: "Date du rapport", en: "Report date" },
  "Hoy": { fr: "Aujourd'hui", en: "Today" },
  "Cargando el reporte…": {
    fr: "Chargement du rapport…",
    en: "Loading the report…",
  },
  "No se pudo cargar el reporte.": {
    fr: "Impossible de charger le rapport.",
    en: "Couldn't load the report.",
  },
  "Del {start} al {end}": { fr: "Du {start} au {end}", en: "From {start} to {end}" },
  " · Hora de Montréal": {
    fr: " · Heure de Montréal",
    en: " · Montréal time",
  },
  "Generando el PDF…": { fr: "Génération du PDF…", en: "Generating the PDF…" },
  "Descargar PDF para la contadora": {
    fr: "Télécharger le PDF pour la comptable",
    en: "Download PDF for the accountant",
  },
  "No se pudo preparar el PDF. Inténtalo de nuevo.": {
    fr: "Impossible de préparer le PDF. Réessaie.",
    en: "Couldn't prepare the PDF. Try again.",
  },
  "No se pudo generar el PDF. Inténtalo de nuevo.": {
    fr: "Impossible de générer le PDF. Réessaie.",
    en: "Couldn't generate the PDF. Try again.",
  },
  "PDF listo: {name}": { fr: "PDF prêt : {name}", en: "PDF ready: {name}" },
  "Guardar o compartir el PDF": {
    fr: "Enregistrer ou partager le PDF",
    en: "Save or share the PDF",
  },
  "Descargar el archivo": {
    fr: "Télécharger le fichier",
    en: "Download the file",
  },
  "Con «Guardar o compartir» lo guardas en tus Archivos o se lo mandas a tu contadora.":
    {
      fr: "Avec « Enregistrer ou partager », tu le gardes dans tes Fichiers ou tu l'envoies à ta comptable.",
      en: "With “Save or share” you keep it in your Files or send it to your accountant.",
    },
  "No hay pedidos en este periodo. El PDF se puede descargar igual: saldrá con los totales en cero.":
    {
      fr: "Il n'y a aucune commande dans cette période. Le PDF peut se télécharger quand même : il sortira avec des totaux à zéro.",
      en: "There are no orders in this period. The PDF can still be downloaded: it will come out with zero totals.",
    },
  "Pedidos": { fr: "Commandes", en: "Orders" },
  "Ventas (subtotal)": { fr: "Ventes (sous-total)", en: "Sales (subtotal)" },
  "Descuentos por cupones": {
    fr: "Réductions par codes",
    en: "Coupon discounts",
  },
  "Envíos": { fr: "Livraisons", en: "Delivery fees" },
  "Propinas": { fr: "Pourboires", en: "Tips" },
  "Total del periodo": { fr: "Total de la période", en: "Period total" },
  "{a} pagados en línea ({ta}) · {b} por cobrar al recoger ({tb})": {
    fr: "{a} payées en ligne ({ta}) · {b} à percevoir à la récupération ({tb})",
    en: "{a} paid online ({ta}) · {b} to collect at pickup ({tb})",
  },
  "{a} para recoger · {b} a domicilio": {
    fr: "{a} à récupérer · {b} en livraison",
    en: "{a} for pickup · {b} for delivery",
  },
  "· {c} en el local": {
    fr: "· {c} sur place",
    en: "· {c} dine-in",
  },
  "Incluye los pedidos pagados en línea y los de pagar al recoger. Los pagos en línea que nunca se confirmaron no cuentan como ventas. El TPS y la TVQ son los de cada pedido, ya redondeados al cobrar.":
    {
      fr: "Inclut les commandes payées en ligne et celles à payer à la récupération. Les paiements en ligne jamais confirmés ne comptent pas comme des ventes. La TPS et la TVQ sont celles de chaque commande, déjà arrondies à l'encaissement.",
      en: "Includes orders paid online and pay-at-pickup ones. Online payments that were never confirmed don't count as sales. The GST and QST are each order's own, already rounded when charged.",
    },
  "Por sucursal": { fr: "Par succursale", en: "By branch" },
  "{n} pedidos · TPS {tps} · TVQ {tvq}": {
    fr: "{n} commandes · TPS {tps} · TVQ {tvq}",
    en: "{n} orders · GST {tps} · QST {tvq}",
  },
  "Por día": { fr: "Par jour", en: "By day" },
  "Pedidos del periodo ({n})": {
    fr: "Commandes de la période ({n})",
    en: "Orders in the period ({n})",
  },
  "A domicilio": { fr: "En livraison", en: "Delivery" },
  " · Descuento −{amount}": {
    fr: " · Réduction −{amount}",
    en: " · Discount −{amount}",
  },
  "…y {n} pedidos más: todos vienen en el PDF.": {
    fr: "…et {n} commandes de plus : elles sont toutes dans le PDF.",
    en: "…and {n} more orders: they're all in the PDF.",
  },
});
Object.assign(STRINGS, {
  // Portal: opiniones
  "Opiniones de los clientes": { fr: "Avis des clients", en: "Customer reviews" },
  "Cuando un cliente recibe su pedido, puede calificarlo y reportar si algo salió mal desde su seguimiento. Aquí ves esas opiniones para atender cada reporte y cuidar la confianza de tus clientes.":
    {
      fr: "Quand un client reçoit sa commande, il peut la noter et signaler si quelque chose n'allait pas depuis son suivi. Ici tu vois ces avis pour traiter chaque signalement et garder la confiance de tes clients.",
      en: "When a customer receives their order, they can rate it and report if something went wrong from their tracking. Here you see those reviews to handle each report and keep your customers' trust.",
    },
  "Cargando opiniones…": { fr: "Chargement des avis…", en: "Loading reviews…" },
  "No se pudieron cargar las opiniones.": {
    fr: "Impossible de charger les avis.",
    en: "Couldn't load the reviews.",
  },
  "Todavía no hay opiniones. Cuando un cliente reciba su pedido y lo califique desde «Pedidos», su opinión aparecerá aquí.":
    {
      fr: "Il n'y a pas encore d'avis. Quand un client recevra sa commande et la notera depuis « Commandes », son avis apparaîtra ici.",
      en: "There are no reviews yet. When a customer receives their order and rates it from “Orders”, their review will appear here.",
    },
  "Promedio": { fr: "Moyenne", en: "Average" },
  "Opiniones": { fr: "Avis", en: "Reviews" },
  "Con problema": { fr: "Avec problème", en: "With an issue" },
  " · {n} sin atender": {
    fr: " · {n} sans traiter",
    en: " · {n} unhandled",
  },
  "Pedido #{id}": { fr: "Commande #{id}", en: "Order #{id}" },
  "Atendida": { fr: "Traitée", en: "Handled" },
  "Sin atender": { fr: "Sans traiter", en: "Unhandled" },
  "Todo bien": { fr: "Tout va bien", en: "All good" },
  "Teléfono del cliente:": {
    fr: "Téléphone du client :",
    en: "Customer phone:",
  },
  "· Total del pedido {total}": {
    fr: "· Total de la commande {total}",
    en: "· Order total {total}",
  },
  "Ya revisaste esta opinión": {
    fr: "Tu as déjà vu cet avis",
    en: "You've already reviewed this one",
  },
  "Marca cuando ya hayas revisado este reporte": {
    fr: "Marque-le quand tu auras traité ce signalement",
    en: "Mark it when you've handled this report",
  },
});
Object.assign(STRINGS, {
  // Portal: Marketing
  "Aquí controlas la cara de tu app: tu logotipo en grande, la portada con la promoción del momento, los favoritos y el banner de oferta. Lo que guardes aquí se ve en Inicio al momento. Los descuentos y el 2×1 se crean en la sección «Promociones».":
    {
      fr: "Ici tu contrôles le visage de ton app : ton logotype en grand, la couverture avec la promotion du moment, les favoris et la bannière d'offre. Ce que tu enregistres ici se voit sur l'Accueil tout de suite. Les réductions et le 2×1 se créent dans la section « Promotions ».",
      en: "Here you control your app's face: your logo big, the cover with the current promotion, the favorites and the offer banner. What you save here shows on Home right away. Discounts and the 2-for-1 are created in the “Promotions” section.",
    },
  "Cargando el contenido…": {
    fr: "Chargement du contenu…",
    en: "Loading the content…",
  },
  "No se pudo cargar el contenido de Marketing.": {
    fr: "Impossible de charger le contenu de Marketing.",
    en: "Couldn't load the Marketing content.",
  },
  "Logotipo actualizado: ya es el que se ve en grande en Inicio.": {
    fr: "Logotype mis à jour : c'est celui qu'on voit en grand sur l'Accueil.",
    en: "Logo updated: it's now the one shown big on Home.",
  },
  "No se pudo subir el logotipo.": {
    fr: "Impossible d'envoyer le logotype.",
    en: "Couldn't upload the logo.",
  },
  "Logotipo quitado: Inicio vuelve al logotipo incluido en la app.": {
    fr: "Logotype retiré : l'Accueil revient au logotype inclus dans l'app.",
    en: "Logo removed: Home goes back to the logo included in the app.",
  },
  "No se pudo quitar el logotipo.": {
    fr: "Impossible de retirer le logotype.",
    en: "Couldn't remove the logo.",
  },
  "Foto de portada actualizada: ya es la del banner grande de Inicio.": {
    fr: "Photo de couverture mise à jour : c'est celle de la grande bannière de l'Accueil.",
    en: "Cover photo updated: it's now the one in Home's big banner.",
  },
  "No se pudo subir la foto de portada.": {
    fr: "Impossible d'envoyer la photo de couverture.",
    en: "Couldn't upload the cover photo.",
  },
  "Foto de portada quitada: el banner vuelve a la foto de tacos de la app.": {
    fr: "Photo de couverture retirée : la bannière revient à la photo de tacos de l'app.",
    en: "Cover photo removed: the banner goes back to the app's tacos photo.",
  },
  "No se pudo quitar la foto de portada.": {
    fr: "Impossible de retirer la photo de couverture.",
    en: "Couldn't remove the cover photo.",
  },
  "Logotipo y foto de portada": {
    fr: "Logotype et photo de couverture",
    en: "Logo and cover photo",
  },
  "Tu logotipo": { fr: "Ton logotype", en: "Your logo" },
  "Es el que se ve en grande en el encabezado de Inicio, como el de las cadenas internacionales. El de ahora es el que entregaste para la app; si subes otro, el nuevo lo reemplaza.":
    {
      fr: "C'est celui qu'on voit en grand dans l'en-tête de l'Accueil, comme celui des chaînes internationales. Celui de maintenant est celui que tu as remis pour l'app ; si tu en envoies un autre, le nouveau le remplace.",
      en: "It's the one shown big in Home's header, like the international chains'. The current one is the one you handed over for the app; if you upload another, the new one replaces it.",
    },
  "Logotipo actual de El Mariachi": {
    fr: "Logotype actuel d'El Mariachi",
    en: "Current El Mariachi logo",
  },
  "Elegir la imagen del logotipo": {
    fr: "Choisir l'image du logotype",
    en: "Choose the logo image",
  },
  "Subiendo…": { fr: "Envoi…", en: "Uploading…" },
  "Cambiar logotipo": { fr: "Changer le logotype", en: "Change logo" },
  "Subir otro logotipo": {
    fr: "Envoyer un autre logotype",
    en: "Upload another logo",
  },
  "Volver al logotipo de la app": {
    fr: "Revenir au logotype de l'app",
    en: "Back to the app's logo",
  },
  // Pantalla de pedido (fondo y muñeco de temporada)
  "Pantalla de pedido": { fr: "Écran de commande", en: "Order screen" },
  "Es la pantalla que ve el cliente mientras se confirma su pedido («Haciendo tu pedido…»). Aquí cambias su imagen de fondo y su muñeco cuando quieras, por ejemplo en Navidad: sin fechas ni programación, el cambio se ve en cuanto lo subes y quitarlo vuelve a lo de siempre.":
    {
      fr: "C'est l'écran que le client voit pendant la confirmation de sa commande (« Commande en cours… »). Ici, tu changes son image de fond et son personnage quand tu veux, par exemple à Noël : sans dates ni programmation, le changement se voit dès l'envoi et le retirer ramène l'écran habituel.",
      en: "This is the screen the customer sees while their order is being confirmed (“Placing your order…”). Here you change its background image and its character whenever you like, for example at Christmas: no dates or scheduling, the change shows as soon as you upload it, and removing it brings back the usual screen.",
    },
  "Imagen de fondo": { fr: "Image de fond", en: "Background image" },
  "Cubre toda la pantalla detrás del cocinero y de la tarjeta del pedido. Sin imagen, la pantalla usa su fondo crema de siempre.":
    {
      fr: "Elle couvre tout l'écran derrière le cuisinier et la carte de la commande. Sans image, l'écran utilise son fond crème habituel.",
      en: "It covers the whole screen behind the cook and the order card. With no image, the screen uses its usual cream background.",
    },
  "Fondo actual de la pantalla de pedido": {
    fr: "Fond actuel de l'écran de commande",
    en: "Current order screen background",
  },
  "Sin imagen: fondo crema de la app": {
    fr: "Sans image : fond crème de l'app",
    en: "No image: the app's cream background",
  },
  "Elegir la imagen de fondo": {
    fr: "Choisir l'image de fond",
    en: "Choose the background image",
  },
  "Cambiar fondo": { fr: "Changer le fond", en: "Change background" },
  "Subir imagen de fondo": {
    fr: "Envoyer une image de fond",
    en: "Upload a background image",
  },
  "Volver al fondo crema": {
    fr: "Revenir au fond crème",
    en: "Back to the cream background",
  },
  "Muñeco de temporada": { fr: "Personnage de saison", en: "Seasonal character" },
  "Reemplaza al cocinero solo en esta pantalla: el mismo muñeco con su traje de la temporada (gorro de Santa en Navidad, por ejemplo). En el resto de la app sigue la mascota de siempre.":
    {
      fr: "Il remplace le cuisinier seulement sur cet écran : le même personnage avec son costume de saison (bonnet de père Noël à Noël, par exemple). Dans le reste de l'app, la mascotte habituelle demeure.",
      en: "It replaces the cook only on this screen: the same character in its seasonal outfit (a Santa hat at Christmas, for example). Everywhere else in the app, the usual mascot stays.",
    },
  "Muñeco actual de la pantalla de pedido": {
    fr: "Personnage actuel de l'écran de commande",
    en: "Current order screen character",
  },
  "Sin muñeco de temporada: se ve la mascota de siempre": {
    fr: "Sans personnage de saison : la mascotte habituelle s'affiche",
    en: "No seasonal character: the usual mascot shows",
  },
  "Elegir la imagen del muñeco": {
    fr: "Choisir l'image du personnage",
    en: "Choose the character image",
  },
  "Cambiar muñeco": { fr: "Changer le personnage", en: "Change character" },
  "Subir muñeco de temporada": {
    fr: "Envoyer un personnage de saison",
    en: "Upload a seasonal character",
  },
  "Volver a la mascota de siempre": {
    fr: "Revenir à la mascotte habituelle",
    en: "Back to the usual mascot",
  },
  "Fondo actualizado: es el que se ve detrás del cocinero al hacer un pedido.":
    {
      fr: "Fond mis à jour : c'est celui qu'on voit derrière le cuisinier lors d'une commande.",
      en: "Background updated: it's the one shown behind the cook when ordering.",
    },
  "No se pudo subir la imagen de fondo.": {
    fr: "Impossible d'envoyer l'image de fond.",
    en: "The background image couldn't be uploaded.",
  },
  "Fondo quitado: la pantalla del pedido vuelve a su fondo crema.": {
    fr: "Fond retiré : l'écran de commande revient à son fond crème.",
    en: "Background removed: the order screen is back to its cream background.",
  },
  "No se pudo quitar la imagen de fondo.": {
    fr: "Impossible de retirer l'image de fond.",
    en: "The background image couldn't be removed.",
  },
  "Muñeco actualizado: es el que se ve al hacer un pedido.": {
    fr: "Personnage mis à jour : c'est celui qu'on voit lors d'une commande.",
    en: "Character updated: it's the one shown when ordering.",
  },
  "No se pudo subir el muñeco.": {
    fr: "Impossible d'envoyer le personnage.",
    en: "The character couldn't be uploaded.",
  },
  "Muñeco quitado: la pantalla del pedido vuelve a la mascota de siempre.": {
    fr: "Personnage retiré : l'écran de commande revient à la mascotte habituelle.",
    en: "Character removed: the order screen is back to the usual mascot.",
  },
  "No se pudo quitar el muñeco.": {
    fr: "Impossible de retirer le personnage.",
    en: "The character couldn't be removed.",
  },
  "Foto de la portada": { fr: "Photo de la couverture", en: "Cover photo" },
  // Carrusel de portadas de Inicio
  "Portadas": { fr: "Couvertures", en: "Covers" },
  "Las portadas que ve el cliente al abrir Inicio: arrastra o usa las flechas para cambiar de portada. La primera es la que se ve al abrir la app.":
    {
      fr: "Les couvertures que le client voit en ouvrant l'Accueil : glisse ou utilise les flèches pour changer de couverture. La première est celle qu'on voit en ouvrant l'app.",
      en: "The covers the customer sees when opening Home: swipe or use the arrows to change covers. The first one is what shows when opening the app.",
    },
  "Portada anterior": { fr: "Couverture précédente", en: "Previous cover" },
  "Portada siguiente": { fr: "Couverture suivante", en: "Next cover" },
  "Desliza para ver más": { fr: "Glisse pour voir plus", en: "Swipe to see more" },
  "Agregar portada": { fr: "Ajouter une couverture", en: "Add cover" },
  "Nueva portada": { fr: "Nouvelle couverture", en: "New cover" },
  "Editar portada": { fr: "Modifier la couverture", en: "Edit cover" },
  "Guardar portada": { fr: "Enregistrer la couverture", en: "Save cover" },
  "Eliminar portada": { fr: "Supprimer la couverture", en: "Delete cover" },
  "¿Eliminar esta portada?": {
    fr: "Supprimer cette couverture ?",
    en: "Delete this cover?",
  },
  "Título": { fr: "Titre", en: "Title" },
  "Título de la portada": { fr: "Titre de la couverture", en: "Cover title" },
  "Textos por idioma (opcional)": {
    fr: "Textes par langue (facultatif)",
    en: "Texts by language (optional)",
  },
  "Si un idioma queda vacío, se usa el francés; si tampoco hay, el texto general.": {
    fr: "Si une langue reste vide, le français est utilisé; sinon, le texte général.",
    en: "If a language is left empty, French is used; if there is none either, the general text.",
  },
  "Título en francés": { fr: "Titre en français", en: "Title in French" },
  "Subtítulo en francés": {
    fr: "Sous-titre en français",
    en: "Subtitle in French",
  },
  "Título en español": { fr: "Titre en espagnol", en: "Title in Spanish" },
  "Subtítulo en español": {
    fr: "Sous-titre en espagnol",
    en: "Subtitle in Spanish",
  },
  "Título en inglés": { fr: "Titre en anglais", en: "Title in English" },
  "Subtítulo en inglés": {
    fr: "Sous-titre en anglais",
    en: "Subtitle in English",
  },
  "El botón de esta portada abre": {
    fr: "Le bouton de cette couverture ouvre",
    en: "This cover's button opens",
  },
  "Cargando las portadas…": {
    fr: "Chargement des couvertures…",
    en: "Loading covers…",
  },
  "No se pudieron cargar las portadas.": {
    fr: "Impossible de charger les couvertures.",
    en: "Could not load the covers.",
  },
  "Portada guardada.": { fr: "Couverture enregistrée.", en: "Cover saved." },
  "Portada eliminada.": { fr: "Couverture supprimée.", en: "Cover deleted." },
  "No se pudo guardar la portada.": {
    fr: "Impossible d'enregistrer la couverture.",
    en: "Could not save the cover.",
  },
  "Escribe el título de la portada.": {
    fr: "Écris le titre de la couverture.",
    en: "Write the cover title.",
  },
  "Mover arriba": { fr: "Monter", en: "Move up" },
  "Mover abajo": { fr: "Descendre", en: "Move down" },
  "Oculta": { fr: "Masquée", en: "Hidden" },
  "Mostrar": { fr: "Afficher", en: "Show" },
  "Ocultar": { fr: "Masquer", en: "Hide" },
  "Favoritos y banner de oferta": {
    fr: "Favoris et bannière d'offre",
    en: "Favorites and offer banner",
  },
  "Carrusel": { fr: "Carrousel", en: "Carousel" },
  "Ver la portada {n}": { fr: "Voir la couverture {n}", en: "See cover {n}" },
  // Historias de promos de Inicio
  "Historias": { fr: "Histoires", en: "Stories" },
  "Las historias que ve el cliente en Inicio, bajo las portadas: círculos con foto que abren a pantalla completa. La primera es la que sale primero.":
    {
      fr: "Les histoires que le client voit sur l'Accueil, sous les couvertures : des cercles avec photo qui s'ouvrent en plein écran. La première sort en premier.",
      en: "The stories the customer sees on Home, under the covers: photo circles that open full screen. The first one shows first.",
    },
  "Agregar historia": { fr: "Ajouter une histoire", en: "Add story" },
  "Editar historia": { fr: "Modifier l'histoire", en: "Edit story" },
  "Guardar historia": { fr: "Enregistrer l'histoire", en: "Save story" },
  "Eliminar historia": { fr: "Supprimer l'histoire", en: "Delete story" },
  "¿Eliminar esta historia?": {
    fr: "Supprimer cette histoire ?",
    en: "Delete this story?",
  },
  "Título de la historia": { fr: "Titre de l'histoire", en: "Story title" },
  "Texto de la historia": { fr: "Texte de l'histoire", en: "Story text" },
  "Ej. Gran Combo": { fr: "Ex. Grand Combo", en: "E.g. Gran Combo" },
  "Ej. Para compartir: tacos, quesabirrias y pozole.":
    {
      fr: "Ex. À partager : tacos, quesabirrias et pozole.",
      en: "E.g. Made to share: tacos, quesabirrias and pozole.",
    },
  "El botón de esta historia abre": {
    fr: "Le bouton de cette histoire ouvre",
    en: "This story's button opens",
  },
  "Sin platillo: la historia no lleva botón": {
    fr: "Sans plat : l'histoire n'a pas de bouton",
    en: "No dish: the story has no button",
  },
  "Sin foto propia: se usa la foto del platillo elegido.":
    {
      fr: "Sans photo propre : on utilise la photo du plat choisi.",
      en: "No photo of its own: the chosen dish's photo is used.",
    },
  "Foto quitada: la historia usa la foto de su platillo.": {
    fr: "Photo retirée : l'histoire utilise la photo de son plat.",
    en: "Photo removed: the story uses its dish's photo.",
  },
  "Vigencia (opcional)": { fr: "Validité (optionnel)", en: "Schedule (optional)" },
  "Desde": { fr: "Du", en: "From" },
  "Hasta": { fr: "Au", en: "Until" },
  "Historia guardada.": { fr: "Histoire enregistrée.", en: "Story saved." },
  "Historia eliminada.": { fr: "Histoire supprimée.", en: "Story deleted." },
  "No se pudo guardar la historia.": {
    fr: "Impossible d'enregistrer l'histoire.",
    en: "Could not save the story.",
  },
  "No se pudo eliminar la historia.": {
    fr: "Impossible de supprimer l'histoire.",
    en: "Could not delete the story.",
  },
  "No se pudo cambiar la historia.": {
    fr: "Impossible de modifier l'histoire.",
    en: "Could not update the story.",
  },
  "No se pudo reordenar las historias.": {
    fr: "Impossible de réordonner les histoires.",
    en: "Could not reorder the stories.",
  },
  "No se pudieron cargar las historias.": {
    fr: "Impossible de charger les histoires.",
    en: "Could not load the stories.",
  },
  "Escribe el título de la historia.": {
    fr: "Écris le titre de l'histoire.",
    en: "Write the story title.",
  },
  "La fecha de fin debe ser después de la de inicio.": {
    fr: "La date de fin doit être après celle du début.",
    en: "The end date must be after the start date.",
  },
  "Ver la historia {title}": {
    fr: "Voir l'histoire {title}",
    en: "View the story {title}",
  },
  "Historia {n} de {total}": {
    fr: "Histoire {n} sur {total}",
    en: "Story {n} of {total}",
  },
  "Historia anterior": { fr: "Histoire précédente", en: "Previous story" },
  "Historia siguiente": { fr: "Histoire suivante", en: "Next story" },
  "Cerrar la historia": { fr: "Fermer l'histoire", en: "Close the story" },
  "Elegir la foto de la historia": {
    fr: "Choisir la photo de l'histoire",
    en: "Choose the story photo",
  },
  "Sin foto: la portada se muestra sobre el rojo de la marca.": {
    fr: "Sans photo : la couverture s'affiche sur le rouge de la marque.",
    en: "Without a photo: the cover shows on the brand's red.",
  },
  "Foto quitada: la portada se muestra sobre el rojo de la marca.": {
    fr: "Photo retirée : la couverture s'affiche sur le rouge de la marque.",
    en: "Photo removed: the cover shows on the brand's red.",
  },
  "Quitar la foto": { fr: "Retirer la photo", en: "Remove photo" },
  "Quitando…": { fr: "Retrait…", en: "Removing…" },
  "No se pudo quitar la foto.": {
    fr: "Impossible de retirer la photo.",
    en: "Could not remove the photo.",
  },
  "Guardado: Inicio ya muestra tus favoritos y tu banner de oferta.": {
    fr: "Enregistré : l'Accueil montre déjà tes favoris et ta bannière d'offre.",
    en: "Saved: Home already shows your favorites and your offer banner.",
  },
  "La foto grande del banner de Inicio, detrás del título de tu promoción. Sin foto propia se usa la de tacos de la app.":
    {
      fr: "La grande photo de la bannière de l'Accueil, derrière le titre de ta promotion. Sans photo propre, on utilise celle de tacos de l'app.",
      en: "The big photo in Home's banner, behind your promotion's title. Without your own photo, the app's tacos photo is used.",
    },
  "Foto actual de la portada de Inicio": {
    fr: "Photo actuelle de la couverture de l'Accueil",
    en: "Current Home cover photo",
  },
  "Elegir la foto de la portada": {
    fr: "Choisir la photo de la couverture",
    en: "Choose the cover photo",
  },
  "Subir la foto de la promoción": {
    fr: "Envoyer la photo de la promotion",
    en: "Upload the promotion photo",
  },
  "Volver a la foto de tacos": {
    fr: "Revenir à la photo de tacos",
    en: "Back to the tacos photo",
  },
  "Portada guardada: Inicio ya muestra tu título, tus favoritos y tu banner de oferta.":
    {
      fr: "Couverture enregistrée : l'Accueil montre déjà ton titre, tes favoris et ta bannière d'offre.",
      en: "Cover saved: Home now shows your title, your favorites and your offer banner.",
    },
  "No se guardó la portada.": {
    fr: "La couverture n'a pas été enregistrée.",
    en: "The cover wasn't saved.",
  },
  "Escribe el título grande de la portada.": {
    fr: "Écris le grand titre de la couverture.",
    en: "Enter the cover's big title.",
  },
  "Portada, favoritos y banner de oferta": {
    fr: "Couverture, favoris et bannière d'offre",
    en: "Cover, favorites and offer banner",
  },
  "Portada de Inicio": { fr: "Couverture de l'Accueil", en: "Home cover" },
  "El título y el subtítulo van en grande sobre la foto de la portada, para atrapar al cliente en cuanto abre la app.":
    {
      fr: "Le titre et le sous-titre vont en grand sur la photo de la couverture, pour accrocher le client dès qu'il ouvre l'app.",
      en: "The title and subtitle go big over the cover photo, to catch the customer as soon as they open the app.",
    },
  "Título grande de la portada": {
    fr: "Grand titre de la couverture",
    en: "Cover's big title",
  },
  "Ej. ¡2×1 en quesabirrias toda la semana!": {
    fr: "Ex. 2×1 sur les quesabirrias toute la semaine !",
    en: "E.g. 2-for-1 quesabirrias all week!",
  },
  "Subtítulo de la portada": {
    fr: "Sous-titre de la couverture",
    en: "Cover subtitle",
  },
  "Ej. Hechas al momento, con consomé para mojar.": {
    fr: "Ex. Faites sur le moment, avec le consommé pour tremper.",
    en: "E.g. Made fresh, with consommé for dipping.",
  },
  "El botón «Pedir ahora» de la portada abre": {
    fr: "Le bouton « Commander » de la couverture ouvre",
    en: "The cover's “Order now” button opens",
  },
  "Platillo que abre el botón de la portada": {
    fr: "Plat qu'ouvre le bouton de la couverture",
    en: "Dish the cover button opens",
  },
  "Sin platillo: el botón solo baja al menú": {
    fr: "Sans plat : le bouton descend seulement au menu",
    en: "No dish: the button just scrolls to the menu",
  },
  "Los favoritos de Inicio": {
    fr: "Les favoris de l'Accueil",
    en: "Home favorites",
  },
  "Elige hasta 6 platillos para la fila de tarjetas grandes de Inicio, en el orden en que los tocas. Si no eliges ninguno, Inicio muestra los de siempre: tacos, quesabirrias, pozole y huarache.":
    {
      fr: "Choisis jusqu'à 6 plats pour la rangée de grandes cartes de l'Accueil, dans l'ordre où tu les touches. Si tu n'en choisis aucun, l'Accueil montre ceux de toujours : tacos, quesabirrias, pozole et huarache.",
      en: "Pick up to 6 dishes for Home's row of big cards, in the order you tap them. If you pick none, Home shows the usual ones: tacos, quesabirrias, pozole and huarache.",
    },
  "Cargando el menú…": { fr: "Chargement du menu…", en: "Loading the menu…" },
  "Destacar «{name}» en Los favoritos de Inicio": {
    fr: "Mettre « {name} » dans Les favoris de l'Accueil",
    en: "Feature “{name}” in Home favorites",
  },
  " · oculto en el menú": {
    fr: " · masqué dans le menu",
    en: " · hidden in the menu",
  },
  "Banner de oferta": { fr: "Bannière d'offre", en: "Offer banner" },
  "El banner que cierra Inicio, bajo el menú. Con el título vacío no se muestra; úsalo para la oferta fuerte del momento.":
    {
      fr: "La bannière qui ferme l'Accueil, sous le menu. Avec le titre vide, elle ne s'affiche pas ; utilise-la pour l'offre forte du moment.",
      en: "The banner that closes Home, below the menu. With an empty title it isn't shown; use it for the moment's big offer.",
    },
  "Insignia (el círculo de la oferta)": {
    fr: "Badge (le cercle de l'offre)",
    en: "Badge (the offer's circle)",
  },
  "Insignia del banner de oferta": {
    fr: "Badge de la bannière d'offre",
    en: "Offer banner badge",
  },
  "Título de la oferta": { fr: "Titre de l'offre", en: "Offer title" },
  "Título del banner de oferta": {
    fr: "Titre de la bannière d'offre",
    en: "Offer banner title",
  },
  "Ej. Martes de tacos: 2×1 en la orden de 6": {
    fr: "Ex. Mardi tacos : 2×1 sur la commande de 6",
    en: "E.g. Taco Tuesday: 2-for-1 on the order of 6",
  },
  "Texto de la oferta": { fr: "Texte de l'offre", en: "Offer text" },
  "Texto del banner de oferta": {
    fr: "Texte de la bannière d'offre",
    en: "Offer banner text",
  },
  "Ej. Solo en St-Michel, para recoger. Menciona el cupón MARTES2X1.": {
    fr: "Ex. Seulement à St-Michel, à récupérer. Mentionne le code MARTES2X1.",
    en: "E.g. St-Michel only, pickup. Mention coupon MARTES2X1.",
  },
  "El botón de la oferta abre": {
    fr: "Le bouton de l'offre ouvre",
    en: "The offer button opens",
  },
  "Platillo que abre el botón del banner de oferta": {
    fr: "Plat qu'ouvre le bouton de la bannière d'offre",
    en: "Dish the offer banner button opens",
  },
  "Sin botón (solo el anuncio)": {
    fr: "Sans bouton (seulement l'annonce)",
    en: "No button (announcement only)",
  },
  "Guardar la portada": {
    fr: "Enregistrer la couverture",
    en: "Save the cover",
  },
});
Object.assign(STRINGS, {
  // Portal: promociones
  "Promoción creada y activa: el precio rebajado ya se ve en los platillos y los clientes pueden usar el código.":
    {
      fr: "Promotion créée et active : le prix réduit se voit déjà sur les plats et les clients peuvent utiliser le code.",
      en: "Promotion created and active: the discounted price already shows on the dishes and customers can use the code.",
    },
  "No se pudo crear la promoción.": {
    fr: "Impossible de créer la promotion.",
    en: "Couldn't create the promotion.",
  },
  "Promoción guardada: el cambio ya aplica en los pedidos nuevos.": {
    fr: "Promotion enregistrée : le changement s'applique déjà aux nouvelles commandes.",
    en: "Promotion saved: the change already applies to new orders.",
  },
  "No se pudo guardar la promoción.": {
    fr: "Impossible d'enregistrer la promotion.",
    en: "Couldn't save the promotion.",
  },
  "La promoción «{code}» quedó apagada: ya no aplica en pedidos nuevos.": {
    fr: "La promotion « {code} » est éteinte : elle ne s'applique plus aux nouvelles commandes.",
    en: "Promotion “{code}” is off: it no longer applies to new orders.",
  },
  "La promoción «{code}» quedó activa otra vez.": {
    fr: "La promotion « {code} » est de nouveau active.",
    en: "Promotion “{code}” is active again.",
  },
  "No se pudo cambiar la promoción.": {
    fr: "Impossible de modifier la promotion.",
    en: "Couldn't change the promotion.",
  },
  "Promoción eliminada: ya no aplica en pedidos nuevos.": {
    fr: "Promotion supprimée : elle ne s'applique plus aux nouvelles commandes.",
    en: "Promotion deleted: it no longer applies to new orders.",
  },
  "No se pudo eliminar la promoción.": {
    fr: "Impossible de supprimer la promotion.",
    en: "Couldn't delete the promotion.",
  },
  "Escribe el código de la promoción (mínimo 3 caracteres, sin espacios).": {
    fr: "Écris le code de la promotion (minimum 3 caractères, sans espaces).",
    en: "Enter the promotion code (at least 3 characters, no spaces).",
  },
  "Escribe el porcentaje de descuento (1 a 90%).": {
    fr: "Écris le pourcentage de réduction (1 à 90 %).",
    en: "Enter the discount percentage (1 to 90%).",
  },
  "Marca al menos un platillo para el descuento, o elige «En todo el pedido».": {
    fr: "Marque au moins un plat pour la réduction, ou choisis « Sur toute la commande ».",
    en: "Mark at least one dish for the discount, or choose “On the whole order”.",
  },
  "Elige el platillo del 2×1.": {
    fr: "Choisis le plat du 2×1.",
    en: "Choose the 2-for-1 dish.",
  },
  "Revisa el subtotal mínimo: escribe un monto como 30.00 o déjalo vacío.": {
    fr: "Vérifie le sous-total minimum : écris un montant comme 30.00 ou laisse-le vide.",
    en: "Check the minimum subtotal: enter an amount like 30.00 or leave it empty.",
  },
  "Desde el {date}": { fr: "Depuis le {date}", en: "From {date}" },
  "Hasta el {date}": { fr: "Jusqu'au {date}", en: "Until {date}" },
  "Sin fecha límite": { fr: "Sans date limite", en: "No end date" },
  "Apagada": { fr: "Éteinte", en: "Off" },
  "Programada": { fr: "Programmée", en: "Scheduled" },
  "Vencida": { fr: "Expirée", en: "Expired" },
  "Activa ahora": { fr: "Active maintenant", en: "Active now" },
  "Las campañas de descuento de tu restaurante. Cuando una promoción de porcentaje está activa, el precio rebajado se ve en el platillo mismo — en el menú, en «Los favoritos» y en el carrito — y el cliente aplica el código tocando la promoción en Inicio o escribiéndolo en su carrito.":
    {
      fr: "Les campagnes de réduction de ton restaurant. Quand une promotion en pourcentage est active, le prix réduit se voit sur le plat même — dans le menu, dans « Les favoris » et dans le panier — et le client applique le code en touchant la promotion sur l'Accueil ou en l'écrivant dans son panier.",
      en: "Your restaurant's discount campaigns. When a percent promotion is active, the discounted price shows on the dish itself — in the menu, in “Favorites” and in the cart — and the customer applies the code by tapping the promotion on Home or typing it in their cart.",
    },
  "Cargando las promociones…": {
    fr: "Chargement des promotions…",
    en: "Loading the promotions…",
  },
  "No se pudieron cargar las promociones.": {
    fr: "Impossible de charger les promotions.",
    en: "Couldn't load the promotions.",
  },
  "Promociones": { fr: "Promotions", en: "Promotions" },
  "Activas ahora": { fr: "Actives maintenant", en: "Active now" },
  "Apagadas o vencidas": {
    fr: "Éteintes ou expirées",
    en: "Off or expired",
  },
  "Todavía no hay promociones. Crea la primera aquí abajo: por ejemplo un 25% en los tacos y las quesabirrias, o un 2×1 en quesabirrias.":
    {
      fr: "Il n'y a pas encore de promotions. Crée la première ici-bas : par exemple un 25 % sur les tacos et les quesabirrias, ou un 2×1 sur les quesabirrias.",
      en: "There are no promotions yet. Create the first one below: for example 25% off tacos and quesabirrias, or a 2-for-1 on quesabirrias.",
    },
  "Promoción activa": { fr: "Promotion active", en: "Active promotion" },
  "Promoción apagada": { fr: "Promotion éteinte", en: "Promotion off" },
  "Los clientes la pueden usar ahora.": {
    fr: "Les clients peuvent l'utiliser maintenant.",
    en: "Customers can use it now.",
  },
  "Nadie la puede usar mientras esté apagada.": {
    fr: "Personne ne peut l'utiliser tant qu'elle est éteinte.",
    en: "Nobody can use it while it's off.",
  },
  "Editar": { fr: "Modifier", en: "Edit" },
  "¿Eliminar esta promoción?": {
    fr: "Supprimer cette promotion ?",
    en: "Delete this promotion?",
  },
  "Sí, eliminar": { fr: "Oui, supprimer", en: "Yes, delete" },
  "No": { fr: "Non", en: "No" },
  "Editar la promoción": {
    fr: "Modifier la promotion",
    en: "Edit the promotion",
  },
  "Crear una promoción": {
    fr: "Créer une promotion",
    en: "Create a promotion",
  },
  "Tipo de promoción": { fr: "Type de promotion", en: "Promotion type" },
  "Elige cómo descuenta.": {
    fr: "Choisis comment elle réduit.",
    en: "Choose how it discounts.",
  },
  "Porcentaje de descuento": {
    fr: "Pourcentage de réduction",
    en: "Discount percentage",
  },
  "Un % que baja el precio de los platillos que elijas (o de todo el pedido).": {
    fr: "Un % qui baisse le prix des plats que tu choisis (ou de toute la commande).",
    en: "A % that lowers the price of the dishes you choose (or the whole order).",
  },
  "Compra X y llévate Y gratis": {
    fr: "Achète X et reçois Y gratuit",
    en: "Buy X, get Y free",
  },
  "El clásico 2×1: compra 1 y llévate 1 gratis en un platillo.": {
    fr: "Le classique 2×1 : achète 1 et reçois 1 gratuit sur un plat.",
    en: "The classic 2-for-1: buy 1 and get 1 free on one dish.",
  },
  "El descuento y sus platillos": {
    fr: "La réduction et ses plats",
    en: "The discount and its dishes",
  },
  "El platillo de la promoción": {
    fr: "Le plat de la promotion",
    en: "The promotion dish",
  },
  "El precio de esos platillos baja en el menú en cuanto la promoción esté activa.":
    {
      fr: "Le prix de ces plats baisse dans le menu dès que la promotion est active.",
      en: "Those dishes' price drops in the menu as soon as the promotion is active.",
    },
  "Las piezas gratis se calculan por cada grupo completo en el pedido.": {
    fr: "Les pièces gratuites se calculent par groupe complet dans la commande.",
    en: "The free pieces are calculated per complete group in the order.",
  },
  "% de descuento": { fr: "% de réduction", en: "% off" },
  "¿En qué aplica el descuento?": {
    fr: "À quoi s'applique la réduction ?",
    en: "What does the discount apply to?",
  },
  "Solo en los platillos que elija": {
    fr: "Seulement sur les plats que je choisis",
    en: "Only on the dishes I choose",
  },
  "Su precio baja en el menú; lo demás se cobra normal.": {
    fr: "Leur prix baisse dans le menu ; le reste se paie normalement.",
    en: "Their price drops in the menu; everything else is charged normally.",
  },
  "En todo el pedido": {
    fr: "Sur toute la commande",
    en: "On the whole order",
  },
  "El % se aplica al subtotal completo del pedido.": {
    fr: "Le % s'applique au sous-total complet de la commande.",
    en: "The % applies to the order's full subtotal.",
  },
  "Ningún platillo elegido todavía": {
    fr: "Aucun plat choisi pour l'instant",
    en: "No dish chosen yet",
  },
  "{n} platillo elegido": { fr: "{n} plat choisi", en: "{n} dish chosen" },
  "{n} platillos elegidos": {
    fr: "{n} plats choisis",
    en: "{n} dishes chosen",
  },
  "Elegir todos": { fr: "Tout choisir", en: "Select all" },
  "Quitar todos": { fr: "Tout retirer", en: "Clear all" },
  "Aplicar el descuento en {name}": {
    fr: "Appliquer la réduction à {name}",
    en: "Apply the discount to {name}",
  },
  " (oculto en el menú)": {
    fr: " (masqué dans le menu)",
    en: " (hidden in the menu)",
  },
  "Desde {price}": { fr: "Dès {price}", en: "From {price}" },
  " → {price} con la promoción": {
    fr: " → {price} avec la promotion",
    en: " → {price} with the promotion",
  },
  "El menú todavía no cargó: espera un momento y vuelve a abrir esta sección.":
    {
      fr: "Le menu n'a pas encore chargé : attends un moment et rouvre cette section.",
      en: "The menu hasn't loaded yet: wait a moment and reopen this section.",
    },
  "Platillo de la promoción": {
    fr: "Plat de la promotion",
    en: "Promotion dish",
  },
  "Elige el platillo…": { fr: "Choisis le plat…", en: "Choose the dish…" },
  "El cliente paga": { fr: "Le client paie", en: "The customer pays" },
  "Piezas que el cliente paga": {
    fr: "Pièces que le client paie",
    en: "Pieces the customer pays",
  },
  "Y se lleva gratis": {
    fr: "Et reçoit gratuitement",
    en: "And gets free",
  },
  "Piezas gratis": { fr: "Pièces gratuites", en: "Free pieces" },
  "Para el 2×1 clásico: paga 1 y se lleva 1 gratis. El descuento se calcula por cada grupo completo de piezas del platillo en el pedido.":
    {
      fr: "Pour le 2×1 classique : paie 1 et reçois 1 gratuit. La réduction se calcule par groupe complet de pièces du plat dans la commande.",
      en: "For the classic 2-for-1: pay 1 and get 1 free. The discount is calculated per complete group of the dish's pieces in the order.",
    },
  "Código y condiciones": { fr: "Code et conditions", en: "Code and conditions" },
  "El código que el cliente toca en Inicio o escribe en su carrito.": {
    fr: "Le code que le client touche sur l'Accueil ou écrit dans son panier.",
    en: "The code the customer taps on Home or types in their cart.",
  },
  "Código de la promoción": {
    fr: "Code de la promotion",
    en: "Promotion code",
  },
  "Subtotal mínimo para que aplique": {
    fr: "Sous-total minimum pour qu'elle s'applique",
    en: "Minimum subtotal for it to apply",
  },
  "Subtotal mínimo en dólares": {
    fr: "Sous-total minimum en dollars",
    en: "Minimum subtotal in dollars",
  },
  "Sin mínimo": { fr: "Sans minimum", en: "No minimum" },
  "Vigente desde": { fr: "Valide depuis", en: "Valid from" },
  "Fecha de inicio de la promoción": {
    fr: "Date de début de la promotion",
    en: "Promotion start date",
  },
  "Hasta": { fr: "Jusqu'à", en: "Until" },
  "Fecha de fin de la promoción": {
    fr: "Date de fin de la promotion",
    en: "Promotion end date",
  },
  "Apagada, ningún cliente la puede usar.": {
    fr: "Éteinte, aucun client ne peut l'utiliser.",
    en: "Off, no customer can use it.",
  },
  "Vista previa de la promoción": {
    fr: "Aperçu de la promotion",
    en: "Promotion preview",
  },
  "Vista previa · así lo ve el cliente": {
    fr: "Aperçu · voici ce que voit le client",
    en: "Preview · what the customer sees",
  },
  "{p}% de descuento en {names}": {
    fr: "{p} % de réduction sur {names}",
    en: "{p}% off {names}",
  },
  "{p}% de descuento en los platillos que elijas": {
    fr: "{p} % de réduction sur les plats que tu choisis",
    en: "{p}% off the dishes you choose",
  },
  "{p}% de descuento en todo el pedido": {
    fr: "{p} % de réduction sur toute la commande",
    en: "{p}% off the whole order",
  },
  " y {n} más": { fr: " et {n} de plus", en: " and {n} more" },
  "Compra {buy} y llévate {get} gratis{suffix}": {
    fr: "Achète {buy} et reçois {get} gratuit{suffix}",
    en: "Buy {buy} and get {get} free{suffix}",
  },
  " en «{name}»": { fr: " sur « {name} »", en: " on “{name}”" },
  " con el código {code}": {
    fr: " avec le code {code}",
    en: " with the code {code}",
  },
  " con el código que escribas": {
    fr: " avec le code que tu écriras",
    en: " with the code you enter",
  },
  " · en pedidos desde ${min}": {
    fr: " · sur les commandes dès ${min}",
    en: " · on orders from ${min}",
  },
  "En cuanto la promoción esté activa, el precio rebajado se anuncia en el menú y en «Los favoritos», y el descuento se aplica antes de los impuestos.":
    {
      fr: "Dès que la promotion est active, le prix réduit s'annonce dans le menu et dans « Les favoris », et la réduction s'applique avant les taxes.",
      en: "As soon as the promotion is active, the discounted price is shown in the menu and in “Favorites”, and the discount applies before taxes.",
    },
  "Guardar la promoción": {
    fr: "Enregistrer la promotion",
    en: "Save the promotion",
  },
  "Crear la promoción": {
    fr: "Créer la promotion",
    en: "Create the promotion",
  },
  "Cancelar la edición": {
    fr: "Annuler la modification",
    en: "Cancel editing",
  },
});

Object.assign(STRINGS, {
  // Portal: WhatsApp oficial (AdminWhatsappConnect)
  "WhatsApp oficial": {
    fr: "WhatsApp officiel",
    en: "Official WhatsApp",
  },
  "WhatsApp oficial (Meta)": {
    fr: "WhatsApp officiel (Meta)",
    en: "Official WhatsApp (Meta)",
  },
  "Conecta tu número de siempre a la plataforma oficial de WhatsApp sin dejar tu app: tus clientes, tu catálogo y tus chats se quedan en tu app WhatsApp Business, y esta app podrá mandar los avisos de pedido también por WhatsApp. La conexión se hace una sola vez, con el registro oficial de Meta, y se confirma dentro de tu app de WhatsApp.":
    {
      fr: "Connectez votre numéro habituel à la plateforme officielle WhatsApp sans quitter votre application : vos clients, votre catalogue et vos discussions restent dans votre application WhatsApp Business, et cette application pourra aussi envoyer les avis de commande par WhatsApp. La connexion se fait une seule fois, avec l'inscription officielle de Meta, et se confirme dans votre application WhatsApp.",
      en: "Connect your usual number to the official WhatsApp platform without leaving your app: your customers, your catalog and your chats stay in your WhatsApp Business app, and this app will also be able to send order notices over WhatsApp. The connection is made once, with Meta's official signup, and is confirmed inside your WhatsApp app.",
    },
  "Cargando la conexión de WhatsApp…": {
    fr: "Chargement de la connexion WhatsApp…",
    en: "Loading the WhatsApp connection…",
  },
  "No se pudo cargar la conexión de WhatsApp.": {
    fr: "Impossible de charger la connexion WhatsApp.",
    en: "The WhatsApp connection could not be loaded.",
  },
  "Conectado": { fr: "Connecté", en: "Connected" },
  "Conexión pendiente: Meta ya confirmó tu número, pero falta terminar el paso final en el servidor. Avísale a Muse.":
    {
      fr: "Connexion en attente : Meta a déjà confirmé votre numéro, mais il reste l'étape finale à terminer sur le serveur. Prévenez Muse.",
      en: "Connection pending: Meta already confirmed your number, but the final step still needs to be finished on the server. Let Muse know.",
    },
  "Todavía no está conectado.": {
    fr: "Pas encore connecté.",
    en: "Not connected yet.",
  },
  "Falta la configuración de Meta: todavía no está creada la configuración de registro de la app «Mariachi Delivery» en el panel de Meta, así que el botón de conexión no puede abrirse aún. Avísale a Muse para prepararla.":
    {
      fr: "Il manque la configuration de Meta : la configuration d'inscription de l'application « Mariachi Delivery » n'est pas encore créée dans le panneau de Meta, donc le bouton de connexion ne peut pas encore s'ouvrir. Prévenez Muse pour la préparer.",
      en: "Meta configuration missing: the signup configuration for the “Mariachi Delivery” app has not been created in Meta's panel yet, so the connect button cannot open yet. Let Muse know so it can be prepared.",
    },
  "Conectar mi número de WhatsApp": {
    fr: "Connecter mon numéro WhatsApp",
    en: "Connect my WhatsApp number",
  },
  "Volver a conectar mi número de WhatsApp": {
    fr: "Reconnecter mon numéro WhatsApp",
    en: "Reconnect my WhatsApp number",
  },
  "Conectando…": { fr: "Connexion…", en: "Connecting…" },
  "Abriendo el registro de Meta…": {
    fr: "Ouverture de l'inscription Meta…",
    en: "Opening Meta's signup…",
  },
  "Meta confirmó tu número. Terminando la conexión…": {
    fr: "Meta a confirmé votre numéro. Fin de la connexion…",
    en: "Meta confirmed your number. Finishing the connection…",
  },
  "¡Listo! Tu número de WhatsApp quedó conectado a la plataforma de Meta y tu app de WhatsApp sigue igual que siempre.":
    {
      fr: "C'est fait ! Votre numéro WhatsApp est connecté à la plateforme de Meta et votre application WhatsApp reste exactement comme avant.",
      en: "Done! Your WhatsApp number is now connected to Meta's platform and your WhatsApp app stays just as it always was.",
    },
  "WhatsApp oficial conectado.": {
    fr: "WhatsApp officiel connecté.",
    en: "Official WhatsApp connected.",
  },
  "Meta confirmó tu número, pero falta un paso en el servidor: todavía no está guardado el secreto de la app de Meta, así que la conexión quedó pendiente. Avísale a Muse para terminarla.":
    {
      fr: "Meta a confirmé votre numéro, mais il manque une étape sur le serveur : le secret de l'application Meta n'est pas encore enregistré, donc la connexion reste en attente. Prévenez Muse pour la terminer.",
      en: "Meta confirmed your number, but a server step is missing: the Meta app secret is not saved yet, so the connection is left pending. Let Muse know to finish it.",
    },
  "Meta confirmó tu número, pero el intercambio final falló. La conexión quedó pendiente: inténtalo de nuevo en un momento.":
    {
      fr: "Meta a confirmé votre numéro, mais l'échange final a échoué. La connexion reste en attente : réessayez dans un moment.",
      en: "Meta confirmed your number, but the final exchange failed. The connection is left pending: try again in a moment.",
    },
  "Meta confirmó tu registro, pero no pudimos encontrar tu número dentro de tu cuenta de Meta, así que la conexión quedó pendiente y no se guardó ninguna otra cuenta. Avísale a Muse.":
    {
      fr: "Meta a confirmé votre inscription, mais nous n'avons pas trouvé votre numéro dans votre compte Meta, donc la connexion reste en attente et aucun autre compte n'a été enregistré. Prévenez Muse.",
      en: "Meta confirmed your signup, but we could not find your number inside your Meta account, so the connection is left pending and no other account was saved. Let Muse know.",
    },
  "No se pudo terminar la conexión: ": {
    fr: "Impossible de terminer la connexion : ",
    en: "The connection could not be finished: ",
  },
  "Cancelaste el registro en Meta. Tu WhatsApp no cambió en nada; puedes intentarlo cuando quieras.":
    {
      fr: "Vous avez annulé l'inscription dans Meta. Votre WhatsApp n'a pas changé du tout ; vous pouvez réessayer quand vous voulez.",
      en: "You cancelled the signup in Meta. Your WhatsApp did not change at all; you can try again whenever you like.",
    },
  "Meta devolvió un error en el registro: ": {
    fr: "Meta a renvoyé une erreur dans l'inscription : ",
    en: "Meta returned an error in the signup: ",
  },
  "error desconocido.": {
    fr: "erreur inconnue.",
    en: "unknown error.",
  },
  "El registro de Meta se cerró sin terminar. Tu WhatsApp no cambió en nada.":
    {
      fr: "L'inscription Meta s'est fermée sans se terminer. Votre WhatsApp n'a pas changé du tout.",
      en: "Meta's signup closed without finishing. Your WhatsApp did not change at all.",
    },
  "No se pudo cargar el registro de Meta. Revisa tu conexión a internet e inténtalo de nuevo.":
    {
      fr: "Impossible de charger l'inscription Meta. Vérifiez votre connexion Internet et réessayez.",
      en: "Meta's signup could not be loaded. Check your internet connection and try again.",
    },
  // Portal: Avisos SMS (AdminSms)
  "Avisos SMS automáticos": {
    fr: "Avis SMS automatiques",
    en: "Automatic SMS notices",
  },
  "Avisos SMS automáticos (Twilio)": {
    fr: "Avis SMS automatiques (Twilio)",
    en: "Automatic SMS notices (Twilio)",
  },
  "Como en Uber Eats: el cliente recibe un mensaje de texto solo, sin que nadie toque nada, cuando su pedido se recibe, está en preparación, está listo, va en camino y se entrega — y el repartidor puede avisar «ya llegué a tu domicilio» con un botón. Los manda Twilio con tu cuenta: Twilio cobra centavos por cada mensaje que sale, y ese cobro es de tu cuenta de Twilio, no de esta app. Sin pedidos no salen mensajes y no hay cobro.":
    {
      fr: "Comme sur Uber Eats : le client reçoit un texto tout seul, sans que personne touche à rien, quand sa commande est reçue, en préparation, prête, en route et livrée — et le livreur peut annoncer « je suis arrivé chez toi » avec un bouton. C'est Twilio qui les envoie avec ton compte : Twilio facture quelques cents par message envoyé, et ces frais sont sur ton compte Twilio, pas sur cette app. Sans commandes, aucun message ne part et il n'y a aucuns frais.",
      en: "Like Uber Eats: the customer gets a text message on its own, with nobody touching anything, when their order is received, being prepared, ready, on the way and delivered — and the courier can announce “I've arrived at your home” with a button. Twilio sends them with your account: Twilio charges a few cents for each message that goes out, and that charge is on your Twilio account, not this app. With no orders, no messages go out and there's no charge.",
    },
  "Cargando la conexión de SMS…": {
    fr: "Chargement de la connexion SMS…",
    en: "Loading the SMS connection…",
  },
  "No se pudo cargar la conexión de SMS.": {
    fr: "Impossible de charger la connexion SMS.",
    en: "Couldn't load the SMS connection.",
  },
  "Sin conectar: ningún SMS sale": {
    fr: "Non connecté : aucun SMS ne part",
    en: "Not connected: no SMS goes out",
  },
  "Avisos encendidos": {
    fr: "Avis activés",
    en: "Notices on",
  },
  "Conectado · avisos apagados": {
    fr: "Connecté · avis éteints",
    en: "Connected · notices off",
  },
  "Tu conexión de Twilio": {
    fr: "Ta connexion Twilio",
    en: "Your Twilio connection",
  },
  "Crea tu cuenta en twilio.com (o inicia sesión).": {
    fr: "Crée ton compte sur twilio.com (ou connecte-toi).",
    en: "Create your account at twilio.com (or sign in).",
  },
  "Compra un número de Twilio con SMS (Phone Numbers → Buy a number): ese número es el que manda los avisos.":
    {
      fr: "Achète un numéro Twilio avec SMS (Phone Numbers → Buy a number) : c'est ce numéro qui envoie les avis.",
      en: "Buy a Twilio number with SMS (Phone Numbers → Buy a number): that number is the one that sends the notices.",
    },
  "En la consola de Twilio (Console Dashboard) copia tu Account SID y tu Auth Token.":
    {
      fr: "Dans la console Twilio (Console Dashboard), copie ton Account SID et ton Auth Token.",
      en: "In the Twilio console (Console Dashboard), copy your Account SID and your Auth Token.",
    },
  "Pégalos aquí con tu número de Twilio y guarda.": {
    fr: "Colle-les ici avec ton numéro Twilio et enregistre.",
    en: "Paste them here with your Twilio number and save.",
  },
  "Guardado — déjalo vacío para no cambiarlo": {
    fr: "Enregistré — laisse-le vide pour ne pas le changer",
    en: "Saved — leave it empty to keep it unchanged",
  },
  "Pega tu Auth Token de Twilio": {
    fr: "Colle ton Auth Token Twilio",
    en: "Paste your Twilio Auth Token",
  },
  "Es la llave secreta de tu cuenta de Twilio: se guarda solo en el servidor y nunca se muestra. No la mandes por chat ni por correo.":
    {
      fr: "C'est la clé secrète de ton compte Twilio : elle est gardée seulement sur le serveur et n'est jamais affichée. Ne l'envoie pas par clavardage ni par courriel.",
      en: "It's the secret key of your Twilio account: it's stored only on the server and never shown. Don't send it by chat or email.",
    },
  "Quitar el Auth Token guardado": {
    fr: "Retirer l'Auth Token enregistré",
    en: "Remove the saved Auth Token",
  },
  "Tu número de Twilio": {
    fr: "Ton numéro Twilio",
    en: "Your Twilio number",
  },
  "El número que compraste en Twilio, con código de país. Es el número que el cliente verá como remitente.":
    {
      fr: "Le numéro que tu as acheté chez Twilio, avec l'indicatif du pays. C'est le numéro que le client verra comme expéditeur.",
      en: "The number you bought from Twilio, with country code. It's the number the customer will see as the sender.",
    },
  "Encendido: cada momento encendido de un pedido manda un SMS al cliente, solo.":
    {
      fr: "Activé : chaque moment activé d'une commande envoie un SMS au client, tout seul.",
      en: "On: each enabled moment of an order sends an SMS to the customer, on its own.",
    },
  "Qué momentos avisan": {
    fr: "Quels moments envoient un avis",
    en: "Which moments send a notice",
  },
  "Cada momento encendido es un mensaje por pedido: apaga los que no quieras pagar.":
    {
      fr: "Chaque moment activé est un message par commande : éteins ceux que tu ne veux pas payer.",
      en: "Each enabled moment is one message per order: turn off the ones you don't want to pay for.",
    },
  "Cuando el pedido entra. Si paga con tarjeta, el aviso sale cuando el pago se confirma.":
    {
      fr: "Quand la commande arrive. Si le client paie par carte, l'avis part quand le paiement est confirmé.",
      en: "When the order comes in. If they pay by card, the notice goes out when the payment is confirmed.",
    },
  "Cuando la cocina acepta el pedido.": {
    fr: "Quand la cuisine accepte la commande.",
    en: "When the kitchen accepts the order.",
  },
  "Listo para recoger; en entrega, listo esperando al repartidor.": {
    fr: "Prête à récupérer ; en livraison, prête en attendant le livreur.",
    en: "Ready for pickup; for delivery, ready and waiting for the courier.",
  },
  "Cuando el repartidor recoge el pedido y sale hacia el domicilio.": {
    fr: "Quand le livreur récupère la commande et part vers le domicile.",
    en: "When the courier picks up the order and heads to the home.",
  },
  "Cuando el repartidor toca «Ya llegué a tu domicilio» en su pestaña.": {
    fr: "Quand le livreur touche « Je suis arrivé chez toi » dans son onglet.",
    en: "When the courier taps “I've arrived at your home” in their tab.",
  },
  "Cuando el repartidor marca la entrega como entregada.": {
    fr: "Quand le livreur marque la livraison comme livrée.",
    en: "When the courier marks the delivery as delivered.",
  },
  "Repartidor llegó": {
    fr: "Le livreur est arrivé",
    en: "Courier arrived",
  },
  "Repartidor llegó al domicilio": {
    fr: "Le livreur est arrivé au domicile",
    en: "Courier arrived at the home",
  },
  "Listo": { fr: "Prête", en: "Ready" },
  "SMS de prueba": { fr: "SMS de test", en: "Test SMS" },
  "Guardar la conexión de SMS": {
    fr: "Enregistrer la connexion SMS",
    en: "Save the SMS connection",
  },
  "Avisos SMS encendidos: el cliente recibirá un mensaje de texto en cada momento encendido de su pedido.":
    {
      fr: "Avis SMS activés : le client recevra un texto à chaque moment activé de sa commande.",
      en: "SMS notices on: the customer will get a text message at each enabled moment of their order.",
    },
  "Conexión de Twilio guardada. Los avisos automáticos están apagados.": {
    fr: "Connexion Twilio enregistrée. Les avis automatiques sont éteints.",
    en: "Twilio connection saved. The automatic notices are off.",
  },
  "No se guardó la conexión. Inténtalo de nuevo.": {
    fr: "La connexion n'a pas été enregistrée. Réessaie.",
    en: "The connection wasn't saved. Try again.",
  },
  "No se pudo mandar la prueba. Inténtalo de nuevo.": {
    fr: "Impossible d'envoyer le test. Réessaie.",
    en: "Couldn't send the test. Try again.",
  },
  "Para encender los avisos escribe tu Account SID de Twilio (está en tu consola de Twilio).":
    {
      fr: "Pour activer les avis, écris ton Account SID Twilio (il est dans ta console Twilio).",
      en: "To turn the notices on, enter your Twilio Account SID (it's in your Twilio console).",
    },
  "Para encender los avisos escribe tu número de Twilio: el número que compraste para mandar los SMS.":
    {
      fr: "Pour activer les avis, écris ton numéro Twilio : le numéro que tu as acheté pour envoyer les SMS.",
      en: "To turn the notices on, enter your Twilio number: the number you bought to send the SMS.",
    },
  "Marcaste quitar el Auth Token guardado: escribe el nuevo o desmarca la casilla para poder encender los avisos.":
    {
      fr: "Tu as coché de retirer l'Auth Token enregistré : écris le nouveau ou décoche la case pour pouvoir activer les avis.",
      en: "You checked removing the saved Auth Token: enter the new one or uncheck the box to turn the notices on.",
    },
  "Para encender los avisos escribe tu Auth Token de Twilio (está en tu consola, junto al Account SID).":
    {
      fr: "Pour activer les avis, écris ton Auth Token Twilio (il est dans ta console, à côté de l'Account SID).",
      en: "To turn the notices on, enter your Twilio Auth Token (it's in your console, next to the Account SID).",
    },
  "Manda una prueba con la conexión guardada a tu propio teléfono, para comprobar que todo funciona antes de que salga un aviso de verdad. Funciona aunque los avisos automáticos estén apagados.":
    {
      fr: "Envoie un test avec la connexion enregistrée à ton propre téléphone, pour vérifier que tout fonctionne avant qu'un vrai avis parte. Ça fonctionne même si les avis automatiques sont éteints.",
      en: "Send a test with the saved connection to your own phone, to check everything works before a real notice goes out. It works even if the automatic notices are off.",
    },
  "Escribe el teléfono al que quieres mandar la prueba.": {
    fr: "Écris le téléphone auquel tu veux envoyer le test.",
    en: "Enter the phone you want to send the test to.",
  },
  "Primero guarda la conexión completa (Account SID, Auth Token y número de Twilio).":
    {
      fr: "Enregistre d'abord la connexion complète (Account SID, Auth Token et numéro Twilio).",
      en: "First save the full connection (Account SID, Auth Token and Twilio number).",
    },
  "Últimos SMS": { fr: "Derniers SMS", en: "Latest SMS" },
  "Mostrando {a} de {b} SMS del historial.": {
    fr: "Affichage de {a} sur {b} SMS de l'historique.",
    en: "Showing {a} of {b} SMS in the history.",
  },
  "Ver más SMS": { fr: "Voir plus de SMS", en: "Show more SMS" },
  "Todavía no se ha intentado mandar ningún SMS. Cuando entre un pedido con los avisos encendidos, o mandes una prueba, cada intento aparecerá aquí con su resultado.":
    {
      fr: "Aucun SMS n'a encore été tenté. Quand une commande entrera avec les avis activés, ou que tu enverras un test, chaque tentative apparaîtra ici avec son résultat.",
      en: "No SMS has been attempted yet. When an order comes in with the notices on, or you send a test, each attempt will appear here with its result.",
    },
  " · Pedido #{id}": {
    fr: " · Commande nº {id}",
    en: " · Order #{id}",
  },
  "No salió": { fr: "Pas parti", en: "Didn't go out" },
});

Object.assign(STRINGS, {
  // Portal: navegación e inicio (AdminPortal)
  "Restaurantes": { fr: "Restaurants", en: "Restaurants" },
  "Secciones del portal": {
    fr: "Sections du portail",
    en: "Portal sections",
  },
  "Menú del portal": { fr: "Menu du portail", en: "Portal menu" },
  "Cerrar el menú del portal": {
    fr: "Fermer le menu du portail",
    en: "Close the portal menu",
  },
  "Abrir el menú del portal": {
    fr: "Ouvrir le menu du portail",
    en: "Open the portal menu",
  },
  // Cocina: navegación por secciones (menú lateral como el Portal)
  "Sonido y avisos": { fr: "Son et avis", en: "Sound & alerts" },
  "Menú de la cocina": { fr: "Menu de la cuisine", en: "Kitchen menu" },
  "Cerrar el menú de la cocina": {
    fr: "Fermer le menu de la cuisine",
    en: "Close the kitchen menu",
  },
  "Abrir el menú de la cocina": {
    fr: "Ouvrir le menu de la cuisine",
    en: "Open the kitchen menu",
  },
  "{branch}. Estado: {state}": {
    fr: "{branch}. État : {state}",
    en: "{branch}. Status: {state}",
  },
  "El estado de tus restaurantes en este momento.": {
    fr: "L'état de tes restaurants en ce moment.",
    en: "The status of your restaurants right now.",
  },
  "Cargando las sucursales…": {
    fr: "Chargement des succursales…",
    en: "Loading the branches…",
  },
  "No se pudieron cargar las sucursales.": {
    fr: "Impossible de charger les succursales.",
    en: "Couldn't load the branches.",
  },
  "Abrir {branch}: estado y horarios. Estado actual: {state}": {
    fr: "Ouvrir {branch} : état et horaires. État actuel : {state}",
    en: "Open {branch}: status and hours. Current status: {state}",
  },
  "Hoy no abre": { fr: "Fermé aujourd'hui", en: "Closed today" },
  "Hoy abierto 24 horas": {
    fr: "Ouvert 24 heures aujourd'hui",
    en: "Open 24 hours today",
  },
  "Hoy {open}–{close}": {
    fr: "Aujourd'hui {open}–{close}",
    en: "Today {open}–{close}",
  },
  "Abrir el menú: precios, fotos y descripciones": {
    fr: "Ouvrir le menu : prix, photos et descriptions",
    en: "Open the menu: prices, photos and descriptions",
  },
  "{n} platillos visibles": {
    fr: "{n} plats visibles",
    en: "{n} dishes visible",
  },
  " · {n} ocultos": {
    fr: " · {n} cachés",
    en: " · {n} hidden",
  },
  "Abrir Pedidos: el tablero de cocina": {
    fr: "Ouvrir Commandes : le tableau de cuisine",
    en: "Open Orders: the kitchen board",
  },
  "El tablero de cocina: por preparar, en preparación y listos": {
    fr: "Le tableau de cuisine : à préparer, en préparation et prêts",
    en: "The kitchen board: to prepare, being prepared and ready",
  },
  "Abrir Repartidores: dar de alta y activar repartidores": {
    fr: "Ouvrir Livreurs : ajouter et activer des livreurs",
    en: "Open Couriers: add and activate couriers",
  },
  "Tus repartidores: dar de alta, activar y desactivar": {
    fr: "Tes livreurs : ajouter, activer et désactiver",
    en: "Your couriers: add, activate and deactivate",
  },
  "Abrir Reportes: ventas por día, semana y mes con el desglose de impuestos, en PDF para la contadora": {
    fr: "Ouvrir Rapports : ventes par jour, semaine et mois avec le détail des taxes, en PDF pour la comptable",
    en: "Open Reports: sales by day, week and month with the tax breakdown, in PDF for the accountant",
  },
  "Ventas por día, semana y mes con TPS y TVQ, en PDF para tu contadora": {
    fr: "Ventes par jour, semaine et mois avec TPS et TVQ, en PDF pour ta comptable",
    en: "Sales by day, week and month with GST and QST, in PDF for your accountant",
  },
  "Abrir Opiniones: calificaciones y reportes de los clientes al recibir su pedido": {
    fr: "Ouvrir Avis : notes et signalements des clients à la réception de leur commande",
    en: "Open Reviews: ratings and reports from customers when they receive their order",
  },
  "Calificaciones y reportes de los clientes al recibir su pedido": {
    fr: "Notes et signalements des clients à la réception de leur commande",
    en: "Ratings and reports from customers when they receive their order",
  },
  "Abrir Promociones: descuentos por porcentaje en los platillos que elijas y 2×1": {
    fr: "Ouvrir Promotions : réductions en pourcentage sur les plats que tu choisis et 2 pour 1",
    en: "Open Promotions: percentage discounts on the dishes you choose and buy-one-get-one",
  },
  "Descuentos por porcentaje en los platillos que elijas y 2×1, con su vigencia": {
    fr: "Réductions en pourcentage sur les plats que tu choisis et 2 pour 1, avec leur validité",
    en: "Percentage discounts on the dishes you choose and buy-one-get-one, with their validity",
  },
  "Abrir Marketing: logotipo, portada de Inicio, favoritos y banner de oferta": {
    fr: "Ouvrir Marketing : logo, page d'accueil, favoris et bannière d'offre",
    en: "Open Marketing: logo, home cover, favorites and offer banner",
  },
  "Logotipo, portada de Inicio, favoritos y banner de oferta": {
    fr: "Logo, page d'accueil, favoris et bannière d'offre",
    en: "Logo, home cover, favorites and offer banner",
  },
  "Abrir Avisos SMS: mensajes de texto automáticos al cliente en cada momento de su pedido, con Twilio": {
    fr: "Ouvrir Avis SMS : textos automatiques au client à chaque moment de sa commande, avec Twilio",
    en: "Open SMS notices: automatic text messages to the customer at each moment of their order, with Twilio",
  },
  "Mensajes de texto automáticos al cliente en cada momento de su pedido, con tu cuenta de Twilio": {
    fr: "Textos automatiques au client à chaque moment de sa commande, avec ton compte Twilio",
    en: "Automatic text messages to the customer at each moment of their order, with your Twilio account",
  },
  "Cargando la sucursal…": {
    fr: "Chargement de la succursale…",
    en: "Loading the branch…",
  },
  "No se pudo cargar esta sucursal.": {
    fr: "Impossible de charger cette succursale.",
    en: "Couldn't load this branch.",
  },
  "Elige una sucursal en «Restaurantes» del menú lateral.": {
    fr: "Choisis une succursale dans « Restaurants » du menu latéral.",
    en: "Pick a branch under “Restaurants” in the side menu.",
  },
});

Object.assign(STRINGS, {
  // Portal: editor de platillos (AdminItemEditor / AdminNewItem / AdminMenu)
  "Guardar cambios": {
    fr: "Enregistrer les changements",
    en: "Save changes",
  },
  "«{name}» quedó guardado: el menú de los clientes ya muestra el cambio.": {
    fr: "« {name} » est enregistré : le menu des clients montre déjà le changement.",
    en: "“{name}” is saved: the customers' menu already shows the change.",
  },
  "No se guardó el cambio. Inténtalo de nuevo.": {
    fr: "Le changement n'a pas été enregistré. Réessaie.",
    en: "The change wasn't saved. Try again.",
  },
  "«{name}» ya se vende otra vez en {branch}.": {
    fr: "« {name} » se vend de nouveau à {branch}.",
    en: "“{name}” is sold again at {branch}.",
  },
  "«{name}» quedó no disponible solo en {branch}: en las demás sucursales se sigue vendiendo.":
    {
      fr: "« {name} » est maintenant non disponible seulement à {branch} : il continue de se vendre dans les autres succursales.",
      en: "“{name}” is now unavailable only at {branch}: it keeps selling at the other branches.",
    },
  "No se guardó la disponibilidad. Inténtalo de nuevo.": {
    fr: "La disponibilité n'a pas été enregistrée. Réessaie.",
    en: "The availability wasn't saved. Try again.",
  },
  "La opción «{option}» de «{name}» ya se puede elegir otra vez en {branch}.": {
    fr: "L'option « {option} » de « {name} » peut de nouveau être choisie à {branch}.",
    en: "The “{option}” option of “{name}” can be chosen again at {branch}.",
  },
  "La opción «{option}» de «{name}» quedó no disponible solo en {branch}: el platillo se sigue vendiendo ahí con las demás opciones.":
    {
      fr: "L'option « {option} » de « {name} » est maintenant non disponible seulement à {branch} : le plat continue de se vendre là avec les autres options.",
      en: "The “{option}” option of “{name}” is now unavailable only at {branch}: the dish keeps selling there with the other options.",
    },
  "No se guardó la opción. Inténtalo de nuevo.": {
    fr: "L'option n'a pas été enregistrée. Réessaie.",
    en: "The option wasn't saved. Try again.",
  },
  "Foto actualizada: ya es la que ven los clientes en «{name}».": {
    fr: "Photo mise à jour : c'est déjà celle que les clients voient sur « {name} ».",
    en: "Photo updated: it's already the one customers see on “{name}”.",
  },
  "No se pudo subir la foto. Inténtalo de nuevo.": {
    fr: "Impossible de téléverser la photo. Réessaie.",
    en: "Couldn't upload the photo. Try again.",
  },
  "Foto quitada: «{name}» vuelve a la foto de referencia.": {
    fr: "Photo retirée : « {name} » revient à la photo de référence.",
    en: "Photo removed: “{name}” goes back to the reference photo.",
  },
  "No se pudo quitar la foto. Inténtalo de nuevo.": {
    fr: "Impossible de retirer la photo. Réessaie.",
    en: "Couldn't remove the photo. Try again.",
  },
  "«{name}» se eliminó del menú.": {
    fr: "« {name} » a été retiré du menu.",
    en: "“{name}” was removed from the menu.",
  },
  "No se pudo eliminar el platillo.": {
    fr: "Impossible de supprimer le plat.",
    en: "Couldn't delete the dish.",
  },
  "Escribe el nombre del platillo.": {
    fr: "Écris le nom du plat.",
    en: "Enter the dish name.",
  },
  "Escribe la categoría del platillo.": {
    fr: "Écris la catégorie du plat.",
    en: "Enter the dish category.",
  },
  "Revisa el precio de «{label}»: escribe un monto como 12.50.": {
    fr: "Vérifie le prix de « {label} » : écris un montant comme 12.50.",
    en: "Check the price of “{label}”: enter an amount like 12.50.",
  },
  "Foto actual de {name}": {
    fr: "Photo actuelle de {name}",
    en: "Current photo of {name}",
  },
  "Foto del platillo": { fr: "Photo du plat", en: "Dish photo" },
  "Es tu foto propia, la que ven los clientes.": {
    fr: "C'est ta propre photo, celle que les clients voient.",
    en: "It's your own photo, the one customers see.",
  },
  "Por ahora se ve la foto de referencia. Sube la tuya cuando la tengas.": {
    fr: "Pour l'instant, on voit la photo de référence. Téléverse la tienne quand tu l'auras.",
    en: "For now the reference photo is shown. Upload yours when you have it.",
  },
  "Foto cuadrada: 1200 × 1200 px (mínimo 800 × 800). Platillo centrado ocupando casi todo el cuadro; deja libre la esquina inferior derecha, ahí va el botón +. Formato JPG o WebP.": {
    fr: "Photo carrée : 1200 × 1200 px (minimum 800 × 800). Plat centré, occupant presque tout le cadre ; laissez le coin inférieur droit libre, c'est là que va le bouton +. JPG ou WebP.",
    en: "Square photo: 1200 × 1200 px (minimum 800 × 800). Dish centered, filling most of the frame; keep the bottom-right corner free — the + button sits there. JPG or WebP.",
  },
  "Foto panorámica de portada: se guarda COMPLETA, sin recorte, tal como la subas. En la ficha del platillo se verá entera, a todo el ancho; en la lista se verá centrada en el cuadro. Formato JPG, PNG o WebP (máximo 4 MB).": {
    fr: "Photo panoramique de couverture : elle est enregistrée ENTIÈRE, sans recadrage, telle que téléversée. Sur la fiche du plat, elle s'affichera au complet, sur toute la largeur ; dans la liste, elle apparaîtra centrée dans le cadre. JPG, PNG ou WebP (4 Mo maximum).",
    en: "Wide cover photo: it is saved WHOLE, un-cropped, exactly as uploaded. On the dish page it shows in full, edge to edge; in the list it appears centered in the square frame. JPG, PNG or WebP (max 4 MB).",
  },
  "Cada presentación puede llevar su propia foto; sin foto propia se ve la foto del platillo.": {
    fr: "Chaque présentation peut avoir sa propre photo ; sans photo propre, on voit celle du plat.",
    en: "Each serving size can have its own photo; without one, the dish photo is shown.",
  },
  "Foto propia de esta presentación.": {
    fr: "Photo propre à cette présentation.",
    en: "This serving size has its own photo.",
  },
  "Sin foto propia: se ve la foto del platillo.": {
    fr: "Aucune photo propre : on voit la photo du plat.",
    en: "No own photo: the dish photo is shown.",
  },
  "Subir foto": { fr: "Téléverser la photo", en: "Upload photo" },
  "Foto de «{label}» actualizada: ya es la que ven los clientes en esa presentación.": {
    fr: "Photo de «{label}» mise à jour : c'est celle que les clients voient pour cette présentation.",
    en: "Photo for “{label}” updated: it's now the one customers see for that serving size.",
  },
  "Foto de «{label}» quitada: esa presentación vuelve a la foto del platillo.": {
    fr: "Photo de «{label}» retirée : cette présentation revoit la photo du plat.",
    en: "Photo for “{label}” removed: that serving size shows the dish photo again.",
  },
  "Elegir la foto de la presentación {label}": {
    fr: "Choisir la photo de la présentation {label}",
    en: "Choose the photo for the serving size {label}",
  },
  "Cambiar foto": { fr: "Changer la photo", en: "Change photo" },
  "Subir mi foto": { fr: "Téléverser ma photo", en: "Upload my photo" },
  "Quitar foto": { fr: "Retirer la photo", en: "Remove photo" },
  "Elegir la foto de {name}": {
    fr: "Choisir la photo de {name}",
    en: "Choose the photo of {name}",
  },
  "Precios por presentación": {
    fr: "Prix par présentation",
    en: "Prices per serving size",
  },
  "Las presentaciones no cambian desde aquí, solo sus precios.": {
    fr: "Les présentations ne changent pas d'ici, seulement leurs prix.",
    en: "Serving sizes can't be changed here, only their prices.",
  },
  "Disponible para pedir": {
    fr: "Disponible à commander",
    en: "Available to order",
  },
  "Encendido: se vende en las sucursales marcadas abajo.": {
    fr: "Activé : il se vend dans les succursales marquées ci-dessous.",
    en: "On: it's sold at the branches marked below.",
  },
  "Apagado: no se vende en NINGUNA sucursal.": {
    fr: "Éteint : il ne se vend dans AUCUNE succursale.",
    en: "Off: it's not sold at ANY branch.",
  },
  "Disponibilidad por sucursal": {
    fr: "Disponibilité par succursale",
    en: "Availability by branch",
  },
  "Apaga el platillo solo donde no haya: en las demás sucursales se sigue vendiendo. Cada interruptor se guarda al momento, sin tocar «Guardar cambios».":
    {
      fr: "Éteins le plat seulement là où il n'y en a pas : il continue de se vendre dans les autres succursales. Chaque interrupteur s'enregistre tout de suite, sans toucher « Enregistrer les changements ».",
      en: "Turn the dish off only where it's out: it keeps selling at the other branches. Each switch saves right away, without touching “Save changes”.",
    },
  "El platillo está apagado en todas las sucursales.": {
    fr: "Le plat est éteint dans toutes les succursales.",
    en: "The dish is off at all branches.",
  },
  "No disponible en esta sucursal.": {
    fr: "Non disponible dans cette succursale.",
    en: "Not available at this branch.",
  },
  "Se vende en esta sucursal.": {
    fr: "Il se vend dans cette succursale.",
    en: "It's sold at this branch.",
  },
  "Carnes y opciones por sucursal": {
    fr: "Viandes et options par succursale",
    en: "Meats and options by branch",
  },
  "Si en una sucursal se acaba una carne, apágala solo ahí: el platillo se sigue vendiendo en esa sucursal con las demás opciones, y en las demás sucursales no cambia nada. Cada interruptor se guarda al momento.":
    {
      fr: "Si une viande vient à manquer dans une succursale, éteins-la seulement là : le plat continue de se vendre dans cette succursale avec les autres options, et rien ne change dans les autres succursales. Chaque interrupteur s'enregistre tout de suite.",
      en: "If a branch runs out of a meat, turn it off only there: the dish keeps selling at that branch with the other options, and nothing changes at the other branches. Each switch saves right away.",
    },
  "El platillo no se vende en esta sucursal.": {
    fr: "Le plat ne se vend pas dans cette succursale.",
    en: "The dish isn't sold at this branch.",
  },
  "Se puede elegir en esta sucursal.": {
    fr: "On peut la choisir dans cette succursale.",
    en: "It can be chosen at this branch.",
  },
  "¿Eliminar «{name}» del menú? No se puede deshacer.": {
    fr: "Supprimer « {name} » du menu ? C'est irréversible.",
    en: "Remove “{name}” from the menu? This can't be undone.",
  },
  "Eliminando…": { fr: "Suppression…", en: "Deleting…" },
  "Eliminar platillo": { fr: "Supprimer le plat", en: "Delete dish" },
  "Es un platillo del menú original: para quitarlo de la venta, apaga «Disponible para pedir», o apágalo solo en la sucursal donde no haya, en «Disponibilidad por sucursal».":
    {
      fr: "C'est un plat du menu original : pour le retirer de la vente, éteins « Disponible à commander », ou éteins-le seulement dans la succursale où il n'y en a pas, dans « Disponibilité par succursale ».",
      en: "It's a dish from the original menu: to take it off sale, turn off “Available to order”, or turn it off only at the branch that's out, under “Availability by branch”.",
    },
  "«{name}» ya está en el menú y los clientes lo pueden pedir. Si tienes su foto, súbela desde Editar.":
    {
      fr: "« {name} » est déjà dans le menu et les clients peuvent le commander. Si tu as sa photo, téléverse-la depuis Modifier.",
      en: "“{name}” is already on the menu and customers can order it. If you have its photo, upload it from Edit.",
    },
  "No se pudo agregar el platillo.": {
    fr: "Impossible d'ajouter le plat.",
    en: "Couldn't add the dish.",
  },
  "Cada presentación necesita un nombre, como «Porción» o «Grande».": {
    fr: "Chaque présentation a besoin d'un nom, comme « Portion » ou « Grande ».",
    en: "Each serving size needs a name, like “Serving” or “Large”.",
  },
  "Platillo nuevo": { fr: "Nouveau plat", en: "New dish" },
  "Combo nuevo": { fr: "Nouveau combo", en: "New combo" },
  "Es un platillo sencillo: el cliente lo agrega tal cual, sin preparación guiada.":
    {
      fr: "C'est un plat simple : le client l'ajoute tel quel, sans préparation guidée.",
      en: "It's a simple dish: the customer adds it as is, with no guided preparation.",
    },
  "Es un combo sencillo: el cliente lo agrega tal cual, sin preparación guiada.":
    {
      fr: "C'est un combo simple : le client l'ajoute tel quel, sans préparation guidée.",
      en: "It's a simple combo: the customer adds it as is, with no guided preparation.",
    },
  "Ej. Agua de pepino": {
    fr: "Ex. Eau de concombre",
    en: "E.g. Cucumber water",
  },
  "Ej. Gran Combo El Mariachi": {
    fr: "Ex. Gran Combo El Mariachi",
    en: "E.g. Gran Combo El Mariachi",
  },
  "Presentaciones y precios": {
    fr: "Présentations et prix",
    en: "Serving sizes and prices",
  },
  "Nombre de la presentación {n}": {
    fr: "Nom de la présentation {n}",
    en: "Name of serving size {n}",
  },
  "Precio de la presentación {n}": {
    fr: "Prix de la présentation {n}",
    en: "Price of serving size {n}",
  },
  "Quitar la presentación {label}": {
    fr: "Retirer la présentation {label}",
    en: "Remove serving size {label}",
  },
  "+ Otra presentación": {
    fr: "+ Autre présentation",
    en: "+ Another serving size",
  },
  "Agregando…": { fr: "Ajout…", en: "Adding…" },
  "Agregar al menú": { fr: "Ajouter au menu", en: "Add to the menu" },
  "Los precios, las descripciones y las fotos son los mismos para las tres sucursales, pero la disponibilidad no tiene que serlo: en cada platillo puedes apagarlo solo en la sucursal donde no haya, o apagar solo una carne u opción donde se haya acabado, y también desde la página de cada sucursal en «Restaurantes». Todo se aplica al momento en el menú que ven los clientes.":
    {
      fr: "Les prix, les descriptions et les photos sont les mêmes pour les trois succursales, mais la disponibilité n'a pas à l'être : sur chaque plat, tu peux l'éteindre seulement dans la succursale où il n'y en a pas, ou éteindre seulement une viande ou une option là où elle est épuisée, et aussi depuis la page de chaque succursale dans « Restaurants ». Tout s'applique tout de suite dans le menu que voient les clients.",
      en: "Prices, descriptions and photos are the same for all three branches, but availability doesn't have to be: on each dish you can turn it off only at the branch that's out, or turn off just one meat or option where it ran out, and also from each branch's page under “Restaurants”. Everything applies right away in the menu customers see.",
    },
  "+ Platillo": { fr: "+ Plat", en: "+ Dish" },
  "+ Combo": { fr: "+ Combo", en: "+ Combo" },
  "No se pudo cargar el menú.": {
    fr: "Impossible de charger le menu.",
    en: "Couldn't load the menu.",
  },
  " · Agregado por ti": { fr: " · Ajouté par toi", en: " · Added by you" },
  " · Oculto en todas las sucursales": {
    fr: " · Caché dans toutes les succursales",
    en: " · Hidden at all branches",
  },
  " · No disponible en {branches}": {
    fr: " · Non disponible à {branches}",
    en: " · Not available at {branches}",
  },
  " · Sin {list}": { fr: " · Sans {list}", en: " · Out of {list}" },
  "{option} en {branch}": {
    fr: "{option} à {branch}",
    en: "{option} at {branch}",
  },
});

Object.assign(STRINGS, {
  // App principal: encabezado, inicio y seguimiento
  "Recoger": { fr: "À récupérer", en: "Pickup" },
  "Pedir ahora": { fr: "Commander", en: "Order now" },
  "Resultados": { fr: "Résultats", en: "Results" },
  "Mi pedido": { fr: "Ma commande", en: "My order" },
  "Ver el carrito": { fr: "Voir le panier", en: "View cart" },
  "Navegación principal": {
    fr: "Navigation principale",
    en: "Main navigation",
  },
  "Categorías": { fr: "Catégories", en: "Categories" },
  "Promociones para ti": {
    fr: "Promotions pour toi",
    en: "Promotions for you",
  },
  "desde {price}": { fr: "dès {price}", en: "from {price}" },
  "A domicilio · ${price}/km": {
    fr: "À domicile · {price} $/km",
    en: "Delivery · ${price}/km",
  },
  "Recogida y entrega a domicilio": {
    fr: "Récupération et livraison à domicile",
    en: "Pickup and home delivery",
  },
  "Tu pedido sale de": {
    fr: "Ta commande part de",
    en: "Your order leaves from",
  },
  "Abrir el carrito": { fr: "Ouvrir le panier", en: "Open the cart" },
  "Abrir el carrito, {n} artículos": {
    fr: "Ouvrir le panier, {n} articles",
    en: "Open the cart, {n} items",
  },
  "¡Hola! ¿Qué se te antoja hoy?": {
    fr: "Salut ! De quoi as-tu envie aujourd'hui ?",
    en: "Hi! What are you craving today?",
  },
  "Logotipo de El Mariachi": {
    fr: "Logo de El Mariachi",
    en: "El Mariachi logo",
  },
  "Cerrar el aviso": { fr: "Fermer l'avis", en: "Close the notice" },
  "Esta sucursal está cerrada por el momento.": {
    fr: "Cette succursale est fermée pour le moment.",
    en: "This branch is closed for now.",
  },
  "Esta sucursal no está recibiendo pedidos por ahora.": {
    fr: "Cette succursale ne reçoit pas de commandes pour l'instant.",
    en: "This branch isn't taking orders right now.",
  },
  "Hoy esta sucursal está cerrada.": {
    fr: "Cette succursale est fermée aujourd'hui.",
    en: "This branch is closed today.",
  },
  "Esta sucursal está fuera de su horario ahora (hoy abre {open}–{close}).": {
    fr: "Cette succursale est hors de ses heures en ce moment (aujourd'hui elle ouvre {open}–{close}).",
    en: "This branch is outside its hours right now (today it opens {open}–{close}).",
  },
  "Puedes programar tu recogida dentro del horario.": {
    fr: "Tu peux programmer ta récupération pendant les heures d'ouverture.",
    en: "You can schedule your pickup within opening hours.",
  },
  "Puedes programar tu recogida o tu entrega dentro del horario.": {
    fr: "Tu peux programmer ta récupération ou ta livraison pendant les heures d'ouverture.",
    en: "You can schedule your pickup or your delivery within opening hours.",
  },
  "Entrega a las {time}": {
    fr: "Livraison à {time}",
    en: "Delivery at {time}",
  },
  "Entrega a domicilio a las {time}": {
    fr: "Livraison à {time}",
    en: "Delivery at {time}",
  },
  "Entrega programada para hoy a las {time}": {
    fr: "Livraison prévue aujourd'hui à {time}",
    en: "Delivery scheduled for today at {time}",
  },
  "Prueba con otra sucursal.": {
    fr: "Essaie une autre succursale.",
    en: "Try another branch.",
  },
  "Buscar en El Mariachi": {
    fr: "Rechercher chez El Mariachi",
    en: "Search El Mariachi",
  },
  "Pedido #{id}": { fr: "Commande nº {id}", en: "Order #{id}" },
  "Ver": { fr: "Voir", en: "View" },
  "Recoger a las {time}": {
    fr: "Récupération à {time}",
    en: "Pickup at {time}",
  },
  "Promociones vigentes": {
    fr: "Promotions en cours",
    en: "Current promotions",
  },
  "Toca una promoción para aplicarla en tu carrito.": {
    fr: "Touche une promotion pour l'appliquer à ton panier.",
    en: "Tap a promotion to apply it to your cart.",
  },
  "Aplicar el cupón {code}: {description}": {
    fr: "Appliquer le code {code} : {description}",
    en: "Apply coupon {code}: {description}",
  },
  "Aplicado: se verá en tu carrito.": {
    fr: "Appliqué : ça se verra dans ton panier.",
    en: "Applied: you'll see it in your cart.",
  },
  "Calificación de los clientes: {avg} de 5, con {n} opiniones": {
    fr: "Note des clients : {avg} sur 5, avec {n} avis",
    en: "Customer rating: {avg} out of 5, with {n} reviews",
  },
  "opinión": { fr: "avis", en: "review" },
  "opiniones": { fr: "avis", en: "reviews" },
  "Ver {name}": { fr: "Voir {name}", en: "View {name}" },
  "Foto de {name}": { fr: "Photo de {name}", en: "Photo of {name}" },
  "-{p}% en este platillo": {
    fr: "-{p} % sur ce plat",
    en: "-{p}% on this dish",
  },
  "{badge} en este platillo": {
    fr: "{badge} sur ce plat",
    en: "{badge} on this dish",
  },
  "Combo {variant}": { fr: "Combo {variant}", en: "Combo {variant}" },
  "Tacos con cilantro, cebolla y limón": {
    fr: "Tacos avec coriandre, oignon et citron vert",
    en: "Tacos with cilantro, onion and lime",
  },
  "Nada coincide con tu búsqueda. Prueba con «tacos», «pozole» o «flan».": {
    fr: "Rien ne correspond à ta recherche. Essaie « tacos », « pozole » ou « flan ».",
    en: "Nothing matches your search. Try “tacos”, “pozole” or “flan”.",
  },
  "En esta sucursal no hay platillos de esta categoría por ahora. Prueba con otra categoría u otra sucursal.":
    {
      fr: "Cette succursale n'a pas de plats de cette catégorie pour l'instant. Essaie une autre catégorie ou une autre succursale.",
      en: "This branch has no dishes in this category right now. Try another category or another branch.",
    },
  "Portada": { fr: "Page d'accueil", en: "Cover" },
  "Oferta: {title}": { fr: "Offre : {title}", en: "Offer: {title}" },
  "Todavía no haces un pedido desde este dispositivo. Cuando envíes uno, aquí verás si ya está en preparación o listo para recoger.":
    {
      fr: "Tu n'as pas encore commandé depuis cet appareil. Quand tu en enverras une, tu verras ici si elle est en préparation ou prête à récupérer.",
      en: "You haven't ordered from this device yet. When you place one, you'll see here whether it's being prepared or ready for pickup.",
    },
  "Consultando el estado de tu pedido…": {
    fr: "Vérification de l'état de ta commande…",
    en: "Checking your order status…",
  },
  "¡Tu pedido fue entregado!": {
    fr: "Ta commande a été livrée !",
    en: "Your order was delivered!",
  },
  "Recibimos tu pedido": {
    fr: "On a reçu ta commande",
    en: "We received your order",
  },
  "¡Tu pedido está listo!": {
    fr: "Ta commande est prête !",
    en: "Your order is ready!",
  },
  "Estamos preparando tu pedido": {
    fr: "On prépare ta commande",
    en: "We're preparing your order",
  },
  "Estado: {state}": { fr: "État : {state}", en: "Status: {state}" },
  "Pedido": { fr: "Commande", en: "Order" },
  " · Depto {unit}": { fr: " · App. {unit}", en: " · Unit {unit}" },
  "Modo de entrega": { fr: "Mode de livraison", en: "Delivery method" },
  "Notas al repartidor": {
    fr: "Notes pour le livreur",
    en: "Notes for the courier",
  },
  "Sale de": { fr: "Part de", en: "Leaves from" },
  "Última ubicación": { fr: "Dernière position", en: "Last location" },
  "Reportada a las {time}": {
    fr: "Signalée à {time}",
    en: "Reported at {time}",
  },
  "Hora de recogida": { fr: "Heure de récupération", en: "Pickup time" },
  "Hoy a las {time}": { fr: "Aujourd'hui à {time}", en: "Today at {time}" },
  "Foto de confirmación de la entrega tomada por el repartidor al entregar tu pedido":
    {
      fr: "Photo de confirmation de la livraison prise par le livreur en livrant ta commande",
      en: "Delivery confirmation photo taken by the courier when delivering your order",
    },
  ", tomada a las {time}": {
    fr: ", prise à {time}",
    en: ", taken at {time}",
  },
  " por {name}": { fr: " par {name}", en: " by {name}" },
  "Tu pago está en proceso.": {
    fr: "Ton paiement est en cours.",
    en: "Your payment is being processed.",
  },
  "Completa el pago en la página de Stripe; esta pantalla se actualiza sola cuando el cargo se confirma.": {
    fr: "Termine le paiement sur la page de Stripe ; cet écran se met à jour tout seul quand le paiement est confirmé.",
    en: "Complete the payment on the Stripe page; this screen updates on its own when the charge is confirmed.",
  },
  "La entrega a domicilio se paga solo con tarjeta: sin el pago confirmado, tu pedido no sale a entrega.":
    {
      fr: "La livraison à domicile se paie seulement par carte : sans le paiement confirmé, ta commande ne part pas en livraison.",
      en: "Home delivery is card-only: without a confirmed payment, your order doesn't go out for delivery.",
    },
  "Si no completas el pago, tu pedido queda como «pagar al recoger».": {
    fr: "Si tu ne termines pas le paiement, ta commande reste en « payer à la récupération ».",
    en: "If you don't complete the payment, your order stays as “pay at pickup”.",
  },
  "Completar el pago en Stripe": {
    fr: "Terminer le paiement sur Stripe",
    en: "Complete the payment on Stripe",
  },
  "Avisar al restaurante por WhatsApp de tu pedido #{id}: se abre WhatsApp con el resumen ya escrito":
    {
      fr: "Prévenir le restaurant par WhatsApp de ta commande nº {id} : WhatsApp s'ouvre avec le résumé déjà écrit",
      en: "Message the restaurant on WhatsApp about your order #{id}: WhatsApp opens with the summary already written",
    },
  "Avisar al restaurante por WhatsApp": {
    fr: "Prévenir le restaurant par WhatsApp",
    en: "Message the restaurant on WhatsApp",
  },
  "Abre WhatsApp con el resumen de tu pedido ya escrito, dirigido a esta sucursal; solo falta tocar enviar.":
    {
      fr: "Ouvre WhatsApp avec le résumé de ta commande déjà écrit, adressé à cette succursale ; il ne reste qu'à toucher envoyer.",
      en: "Opens WhatsApp with your order summary already written, addressed to this branch; you just tap send.",
    },
  "Recibo detallado": { fr: "Reçu détaillé", en: "Detailed receipt" },
  "No encontramos ese pedido. Si acabas de enviarlo, espera unos segundos y vuelve a abrir esta pestaña.":
    {
      fr: "On n'a pas trouvé cette commande. Si tu viens de l'envoyer, attends quelques secondes et rouvre cet onglet.",
      en: "We couldn't find that order. If you just sent it, wait a few seconds and reopen this tab.",
    },
  "Ver el carrito, {n} artículos, total {total}": {
    fr: "Voir le panier, {n} articles, total {total}",
    en: "View cart, {n} items, total {total}",
  },
  "Tu pedido ya entró a cocina": {
    fr: "Ta commande est déjà en cuisine",
    en: "Your order is already in the kitchen",
  },
  "Falta el pago. Toca el botón para abrir la página segura de Stripe y pagar con tu tarjeta; al terminar, vuelve aquí y tu pedido se marca como pagado solo.":
    {
      fr: "Il manque le paiement. Touche le bouton pour ouvrir la page sécurisée de Stripe et payer avec ta carte ; quand tu auras fini, reviens ici et ta commande se marquera payée toute seule.",
      en: "Payment is still missing. Tap the button to open the secure Stripe page and pay with your card; when you're done, come back here and your order will be marked as paid on its own.",
    },
  " La cuenta está en modo de prueba: usa la tarjeta 4242 4242 4242 4242, cualquier fecha futura y cualquier CVC; ningún cargo es real.":
    {
      fr: " Le compte est en mode test : utilise la carte 4242 4242 4242 4242, n'importe quelle date future et n'importe quel CVC ; aucun frais n'est réel.",
      en: " The account is in test mode: use card 4242 4242 4242 4242, any future date and any CVC; no charge is real.",
    },
  "Ir a pagar a Stripe": {
    fr: "Aller payer sur Stripe",
    en: "Go pay on Stripe",
  },
  "Pagar después · Ver mi pedido": {
    fr: "Payer plus tard · Voir ma commande",
    en: "Pay later · View my order",
  },
  "La entrega a domicilio se paga solo con tarjeta: sin el pago confirmado, tu pedido no sale a entrega. El enlace también queda en tu seguimiento.":
    {
      fr: "La livraison à domicile se paie seulement par carte : sans le paiement confirmé, ta commande ne part pas en livraison. Le lien reste aussi dans ton suivi.",
      en: "Home delivery is card-only: without a confirmed payment, your order doesn't go out for delivery. The link also stays in your tracking.",
    },
  "Si no completas el pago, tu pedido queda como «pagar al recoger»; el enlace también queda en tu seguimiento.":
    {
      fr: "Si tu ne termines pas le paiement, ta commande reste en « payer à la récupération » ; le lien reste aussi dans ton suivi.",
      en: "If you don't complete the payment, your order stays as “pay at pickup”; the link also stays in your tracking.",
    },
  // App principal: mensajes al enviar el pedido
  "Cambiaste de sucursal y el carrito se vació: esta sucursal tiene otros platillos u otras opciones disponibles.":
    {
      fr: "Tu as changé de succursale et le panier s'est vidé : cette succursale a d'autres plats ou d'autres options disponibles.",
      en: "You switched branches and the cart was emptied: this branch has other dishes or other options available.",
    },
  "No se pudo calcular el envío. Revisa la dirección.": {
    fr: "Impossible de calculer la livraison. Vérifie l'adresse.",
    en: "Couldn't calculate delivery. Check the address.",
  },
  "No se confirmó el envío. Reintenta con el mismo pedido.": {
    fr: "L'envoi n'a pas été confirmé. Réessaie avec la même commande.",
    en: "The order wasn't confirmed. Try again with the same order.",
  },
  "No se pudo abrir el pago con tarjeta. Vuelve a intentarlo: la entrega se paga solo en línea.":
    {
      fr: "Impossible d'ouvrir le paiement par carte. Réessaie : la livraison se paie seulement en ligne.",
      en: "Couldn't open card payment. Try again: delivery is paid online only.",
    },
  "No se pudo abrir el pago con tarjeta. Reintenta o paga al recoger.": {
    fr: "Impossible d'ouvrir le paiement par carte. Réessaie ou paie à la récupération.",
    en: "Couldn't open card payment. Try again or pay at pickup.",
  },
  "Esta sucursal está cerrada por el momento. Elige otra sucursal o vuelve más tarde.":
    {
      fr: "Cette succursale est fermée pour le moment. Choisis une autre succursale ou reviens plus tard.",
      en: "This branch is closed for now. Pick another branch or come back later.",
    },
  "Esta sucursal está desactivada y no está recibiendo pedidos. Elige otra sucursal.":
    {
      fr: "Cette succursale est désactivée et ne reçoit pas de commandes. Choisis une autre succursale.",
      en: "This branch is deactivated and isn't taking orders. Pick another branch.",
    },
  "Hoy esta sucursal está cerrada. Elige otra sucursal o vuelve otro día.": {
    fr: "Cette succursale est fermée aujourd'hui. Choisis une autre succursale ou reviens un autre jour.",
    en: "This branch is closed today. Pick another branch or come back another day.",
  },
  " (hoy abre {open}–{close})": {
    fr: " (aujourd'hui elle ouvre {open}–{close})",
    en: " (today it opens {open}–{close})",
  },
  "Esta sucursal está fuera de su horario ahora{hours} y no puede preparar tu entrega. Elige otra sucursal o vuelve dentro del horario.":
    {
      fr: "Cette succursale est hors de ses heures en ce moment{hours} et ne peut pas préparer ta livraison. Choisis une autre succursale ou reviens pendant les heures d'ouverture.",
      en: "This branch is outside its hours right now{hours} and can't prepare your delivery. Pick another branch or come back during opening hours.",
    },
  "Esta sucursal está fuera de su horario ahora{hours}. Elige una hora de recogida dentro del horario.":
    {
      fr: "Cette succursale est hors de ses heures en ce moment{hours}. Choisis une heure de récupération pendant les heures d'ouverture.",
      en: "This branch is outside its hours right now{hours}. Pick a pickup time within opening hours.",
    },
  "Escribe un nombre y un teléfono de 10 u 11 dígitos.": {
    fr: "Écris un nom et un téléphone de 10 ou 11 chiffres.",
    en: "Enter a name and a 10- or 11-digit phone number.",
  },
  "Espera un momento: el costo de envío se está calculando.": {
    fr: "Attends un moment : le coût de livraison est en train de se calculer.",
    en: "Wait a moment: the delivery cost is being calculated.",
  },
  "Escribe tu dirección de entrega y tu código postal: el costo de envío se calcula solo.":
    {
      fr: "Écris ton adresse de livraison et ton code postal : le coût de livraison se calcule tout seul.",
      en: "Enter your delivery address and postal code: the delivery cost is calculated automatically.",
    },
});

Object.assign(STRINGS, {
  "Combo de 6 tacos + bebida": {
    fr: "Combo de 6 tacos + boisson",
    en: "6-taco combo + drink",
  },
  "Arma tu combo con tus carnes favoritas.": {
    fr: "Compose ton combo avec tes viandes préférées.",
    en: "Build your combo with your favorite meats.",
  },
});

Object.assign(STRINGS, {
  "Revisa el WhatsApp para avisos: debe tener entre 10 y 15 dígitos, con código de país (ej. 514 555 1234), o ir vacío.":
    {
      fr: "Vérifie le WhatsApp pour les avis : il doit avoir entre 10 et 15 chiffres, avec l'indicatif du pays (ex. 514 555 1234), ou être vide.",
      en: "Check the WhatsApp for notices: it must have between 10 and 15 digits, with country code (e.g. 514 555 1234), or be empty.",
    },
  "Revisa el horario de {day}: elige la hora de apertura y la de cierre.": {
    fr: "Vérifie l'horaire de {day} : choisis l'heure d'ouverture et celle de fermeture.",
    en: "Check the hours for {day}: pick the opening and closing times.",
  },
  "Revisa el horario de {day}: la hora de cierre debe ser después de la de apertura.":
    {
      fr: "Vérifie l'horaire de {day} : l'heure de fermeture doit être après celle d'ouverture.",
      en: "Check the hours for {day}: the closing time must be after the opening time.",
    },
});

Object.assign(STRINGS, {
  "Ej. Juan Pérez": { fr: "Ex. Juan Pérez", en: "E.g. Juan Pérez" },
  "Ej. 2×1 o −25%": { fr: "Ex. 2 pour 1 ou −25 %", en: "E.g. BOGO or −25%" },
});

Object.assign(STRINGS, {
  "El cupón «{code}» no existe. Revisa el código o quítalo para continuar.": {
    fr: "Le code « {code} » n'existe pas. Vérifie le code ou retire-le pour continuer.",
    en: "The coupon “{code}” doesn't exist. Check the code or remove it to continue.",
  },
  "El cupón «{code}» es compra {buy} y llévate {get} gratis en «{name}»: agrega al menos {n} piezas de ese platillo para que aplique.":
    {
      fr: "Le code « {code} » est achète {buy} et obtiens {get} gratuit sur « {name} » : ajoute au moins {n} pièces de ce plat pour qu'il s'applique.",
      en: "The coupon “{code}” is buy {buy} get {get} free on “{name}”: add at least {n} pieces of that dish for it to apply.",
    },
  "El cupón «{code}» solo descuenta en {names}. Agrega alguno de esos platillos para que aplique.":
    {
      fr: "Le code « {code} » ne réduit que sur {names}. Ajoute un de ces plats pour qu'il s'applique.",
      en: "The coupon “{code}” only discounts {names}. Add one of those dishes for it to apply.",
    },
  "los platillos de la promoción": {
    fr: "les plats de la promotion",
    en: "the promotion's dishes",
  },
  "el platillo de la promoción": {
    fr: "le plat de la promotion",
    en: "the promotion's dish",
  },
  "El cupón «{code}» no descuenta nada en este pedido.": {
    fr: "Le code « {code} » ne réduit rien sur cette commande.",
    en: "The coupon “{code}” doesn't discount anything on this order.",
  },
});

Object.assign(MENU_TEXT, {
  "1 taco": { fr: "1 taco", en: "1 taco" },
});

Object.assign(STRINGS, {
  "Pagado en línea": { fr: "Payée en ligne", en: "Paid online" },
  "Pago en línea sin confirmar · Completado": {
    fr: "Paiement en ligne non confirmé · Terminée",
    en: "Online payment unconfirmed · Completed",
  },
  "Todas las sucursales": {
    fr: "Toutes les succursales",
    en: "All locations",
  },
  "Incluye los pedidos pagados en línea y los de pagar al recoger. Los pagos en línea que nunca se confirmaron no cuentan como ventas, salvo que la cocina haya completado el pedido: ese sí cuenta, marcado «sin confirmar». El TPS y la TVQ son los de cada pedido, ya redondeados al cobrar.": {
    fr: "Comprend les commandes payées en ligne et celles à payer au comptoir. Les paiements en ligne jamais confirmés ne comptent pas comme des ventes, sauf si la cuisine a terminé la commande : celle-là compte, marquée « non confirmé ». La TPS et la TVQ sont celles de chaque commande, déjà arrondies à l'encaissement.",
    en: "Includes orders paid online and pay-at-pickup orders. Online payments that were never confirmed do not count as sales, unless the kitchen completed the order: that one counts, marked “unconfirmed”. GST and QST are each order's own, already rounded when charged.",
  },
  "Pago al recibir": {
    fr: "Payer à la livraison",
    en: "Pay on delivery",
  },
  "Pago en línea en proceso": {
    fr: "Paiement en ligne en cours",
    en: "Online payment in progress",
  },
  "Pedido nuevo": { fr: "Nouvelle commande", en: "New order" },
  "hace {n} min": { fr: "il y a {n} min", en: "{n} min ago" },
});

Object.assign(STRINGS, {
  "Ej. 2X1QUESABIRRIA": {
    fr: "Ex. 2X1QUESABIRRIA",
    en: "E.g. 2X1QUESABIRRIA",
  },
});

// Compartir un platillo y «Me encanta» / Mis favoritos (cliente).
Object.assign(STRINGS, {
  "Mis favoritos": { fr: "Mes favoris", en: "My favorites" },
  "Los platillos que te encantaron, guardados en este dispositivo para pedirlos rápido.": {
    fr: "Les plats que tu as adorés, enregistrés sur cet appareil pour les commander vite.",
    en: "The dishes you loved, saved on this device so you can order them fast.",
  },
  "Me encanta": { fr: "J'adore", en: "Love it" },
  "Guardar {name} en Mis favoritos": {
    fr: "Enregistrer {name} dans Mes favoris",
    en: "Save {name} to My favorites",
  },
  "Quitar {name} de Mis favoritos": {
    fr: "Retirer {name} de Mes favoris",
    en: "Remove {name} from My favorites",
  },
  "Guardado en Mis favoritos": {
    fr: "Enregistré dans Mes favoris",
    en: "Saved to My favorites",
  },
  "Compartir": { fr: "Partager", en: "Share" },
  "Compartir {name}": { fr: "Partager {name}", en: "Share {name}" },
  "Compartir este platillo": {
    fr: "Partager ce plat",
    en: "Share this dish",
  },
  "Te recomiendo {name} de El Mariachi (Montréal) — {price}. {description}": {
    fr: "Je te recommande {name} chez El Mariachi (Montréal) — {price}. {description}",
    en: "I recommend {name} from El Mariachi (Montréal) — {price}. {description}",
  },
  "Compartir por WhatsApp": {
    fr: "Partager par WhatsApp",
    en: "Share via WhatsApp",
  },
  "Compartir {name} por WhatsApp": {
    fr: "Partager {name} par WhatsApp",
    en: "Share {name} via WhatsApp",
  },
  "Copiar la recomendación": {
    fr: "Copier la recommandation",
    en: "Copy the recommendation",
  },
  "¡Copiado! Pégalo donde quieras.": {
    fr: "Copié ! Colle-le où tu veux.",
    en: "Copied! Paste it wherever you like.",
  },
  "Más opciones para compartir": {
    fr: "Plus d'options de partage",
    en: "More sharing options",
  },
});

// Historial compacto de «Pedidos» y «Volver a pedir» (edit 2026-11-27:
// el cliente repite en un toque un pedido que ya le gustó, y cada
// pedido de la lista se despliega al tocarlo con el detalle completo
// de su compra).
Object.assign(STRINGS, {
  "Volver a pedir": {
    fr: "Commander à nouveau",
    en: "Order again",
  },
  // «Pide de nuevo» de Inicio: el saludo personal por hora del día
  // y la tarjeta con el último pedido terminado del cliente. El
  // francés usa «Bonjour» mañana y tarde y «Bonsoir» al caer el
  // día; las claves en español fijan los tres momentos.
  "Pide de nuevo": {
    fr: "Commander à nouveau",
    en: "Order again",
  },
  "Pedir de nuevo": {
    fr: "Commander à nouveau",
    en: "Order again",
  },
  "Buenos días, {name}": {
    fr: "Bonjour, {name}",
    en: "Good morning, {name}",
  },
  "Buenas tardes, {name}": {
    fr: "Bonjour, {name}",
    en: "Good afternoon, {name}",
  },
  "Buenas noches, {name}": {
    fr: "Bonsoir, {name}",
    en: "Good evening, {name}",
  },
  "Tu último pedido": {
    fr: "Ta dernière commande",
    en: "Your last order",
  },
  "Tu bolsa ya tiene artículos. ¿Reemplazarlos con este pedido?": {
    fr: "Ton sac contient déjà des articles. Veux-tu le remplacer par cette commande ?",
    en: "Your bag already has items. Replace them with this order?",
  },
  "Sí, reemplazar": {
    fr: "Oui, remplacer",
    en: "Yes, replace",
  },
  "Lo que ya pediste y te gustó, otra vez en un toque: se carga en tu carrito tal como lo pediste.": {
    fr: "Ce que tu as déjà commandé et aimé, encore en un toucher : tout se charge dans ton panier exactement comme tu l'avais commandé.",
    en: "What you already ordered and loved, again in one tap: it loads into your cart exactly as you ordered it.",
  },
  "Volver a pedir el pedido #{id}: se carga en tu carrito tal como lo pediste": {
    fr: "Commander à nouveau la commande n° {id} : elle se charge dans ton panier exactement comme tu l'avais commandée",
    en: "Order order #{id} again: it loads into your cart exactly as you ordered it",
  },
  "Tus pedidos": {
    fr: "Tes commandes",
    en: "Your orders",
  },
  "Toca un pedido para ver todos los detalles de tu compra.": {
    fr: "Touche une commande pour voir tous les détails de ton achat.",
    en: "Tap an order to see all the details of your purchase.",
  },
  "Ver los detalles del pedido #{id}": {
    fr: "Voir les détails de la commande n° {id}",
    en: "See the details of order #{id}",
  },
  "Ocultar los detalles del pedido #{id}": {
    fr: "Masquer les détails de la commande n° {id}",
    en: "Hide the details of order #{id}",
  },
  "Cerrar aviso": {
    fr: "Fermer l'avis",
    en: "Dismiss notice",
  },
  "Ese pedido ya no se puede repetir: sus platillos ya no están disponibles. Revisa el menú y arma uno nuevo.": {
    fr: "Cette commande ne peut plus être répétée : ses plats ne sont plus disponibles. Consulte le menu et compose-en une nouvelle.",
    en: "That order can't be repeated anymore: its dishes are no longer available. Check the menu and build a new one.",
  },
  "Algunos platillos de ese pedido ya no están disponibles y no se agregaron al carrito.": {
    fr: "Certains plats de cette commande ne sont plus disponibles et n'ont pas été ajoutés au panier.",
    en: "Some dishes from that order are no longer available and weren't added to your cart.",
  },
});
// «Lo de siempre» (2026-12-03): el último pedido terminado del
// cliente, repetible en dos toques desde el área de Pedidos (el
// botón lo carga a precios de hoy y «Ordenar ahora» lo envía).
// Vive SOLO en Pedidos: en Inicio no va ninguna tarjeta de
// repetición (decisión del dueño, 2026-12-01).
Object.assign(STRINGS, {
  "Lo de siempre": {
    fr: "Comme d'habitude",
    en: "The usual",
  },
  "Pedir lo de siempre": {
    fr: "Commander comme d'habitude",
    en: "Order the usual",
  },
  "Tu último pedido terminado, a precios de hoy: un toque lo carga y solo te queda confirmar.": {
    fr: "Ta dernière commande terminée, aux prix du jour : un toucher la charge et il ne te reste qu'à confirmer.",
    en: "Your last finished order, at today's prices: one tap loads it and you just confirm.",
  },
  "{name} no está disponible hoy y no se agregó a tu pedido.": {
    fr: "{name} n'est pas disponible aujourd'hui et n'a pas été ajouté à ta commande.",
    en: "{name} isn't available today and wasn't added to your order.",
  },
  "{names} no están disponibles hoy y no se agregaron a tu pedido.": {
    fr: "{names} ne sont pas disponibles aujourd'hui et n'ont pas été ajoutés à ta commande.",
    en: "{names} aren't available today and weren't added to your order.",
  },
  "+ envío": {
    fr: "+ livraison",
    en: "+ delivery",
  },
  "y {n} platillos más": {
    fr: "et {n} plats de plus",
    en: "and {n} more dishes",
  },
});
Object.assign(STRINGS, {
  // Ubicación del cliente y sucursal más cercana (hoja de «Direcciones»)
  "Direcciones": { fr: "Adresses", en: "Addresses" },
  "Pon tu ubicación y te cambiamos solo a tu sucursal más cercana.": {
    fr: "Ajoute ton adresse et on te bascule automatiquement vers ta succursale la plus proche.",
    en: "Add your location and we'll switch you to your nearest branch automatically.",
  },
  "Busca una dirección": {
    fr: "Recherche une adresse",
    en: "Search an address",
  },
  "Usar mi ubicación actual": {
    fr: "Utiliser ma position actuelle",
    en: "Use my current location",
  },
  "Buscando tu ubicación…": {
    fr: "Recherche de ta position…",
    en: "Finding your location…",
  },
  "Mi ubicación actual": {
    fr: "Ma position actuelle",
    en: "My current location",
  },
  "La ubicación de tu teléfono": {
    fr: "La position de ton téléphone",
    en: "Your phone's location",
  },
  "Explorar cerca de ti": {
    fr: "Explorer près de chez toi",
    en: "Explore near you",
  },
  "a {km} km": { fr: "à {km} km", en: "{km} km away" },
  "La más cercana": { fr: "La plus proche", en: "Nearest" },
  "Elegir la sucursal {branch}": {
    fr: "Choisir la succursale {branch}",
    en: "Choose the {branch} branch",
  },
  "Direcciones guardadas": {
    fr: "Adresses enregistrées",
    en: "Saved addresses",
  },
  "Quitar la dirección guardada {label}": {
    fr: "Retirer l'adresse enregistrée {label}",
    en: "Remove the saved address {label}",
  },
  "Pon tu ubicación": {
    fr: "Ajoute ton adresse",
    en: "Add your location",
  },
  "Te cambiamos solo a tu sucursal más cercana": {
    fr: "On te bascule vers ta succursale la plus proche",
    en: "We switch you to your nearest branch",
  },
  "Tu sucursal más cercana: {branch} · a {km} km": {
    fr: "Ta succursale la plus proche : {branch} · à {km} km",
    en: "Your nearest branch: {branch} · {km} km away",
  },
  "Poner tu ubicación y cambiar a tu sucursal más cercana": {
    fr: "Ajouter ton adresse et passer à ta succursale la plus proche",
    en: "Add your location and switch to your nearest branch",
  },
  "Cambiamos a tu sucursal más cercana: {branch}, a {km} km de ti.": {
    fr: "On t'a basculé vers ta succursale la plus proche : {branch}, à {km} km de chez toi.",
    en: "We switched you to your nearest branch: {branch}, {km} km from you.",
  },
  "Ya estás en tu sucursal más cercana: {branch}, a {km} km de ti.": {
    fr: "Tu es déjà à ta succursale la plus proche : {branch}, à {km} km de chez toi.",
    en: "You're already at your nearest branch: {branch}, {km} km from you.",
  },
  // Versión breve del aviso de ubicación, con el nombre CORTO de la
  // sucursal: es el texto del toast flotante de Inicio (y de la línea
  // de estado dentro de la hoja de «Direcciones»).
  "Sucursal cambiada a tu más cercana: {branch} · a {km} km de ti": {
    fr: "Succursale changée pour la plus proche : {branch} · à {km} km de chez toi",
    en: "Switched to your nearest branch: {branch} · {km} km from you",
  },
  "Ya estás en tu sucursal más cercana: {branch} · a {km} km de ti": {
    fr: "Tu es déjà à ta succursale la plus proche : {branch} · à {km} km de chez toi",
    en: "You're already at your nearest branch: {branch} · {km} km from you",
  },
  "No pudimos ubicar esa dirección. Prueba de nuevo o usa tu ubicación actual.": {
    fr: "Impossible de localiser cette adresse. Réessaie ou utilise ta position actuelle.",
    en: "We couldn't locate that address. Try again or use your current location.",
  },
  "Este dispositivo no puede compartir tu ubicación. Busca tu dirección.": {
    fr: "Cet appareil ne peut pas partager ta position. Recherche ton adresse.",
    en: "This device can't share your location. Search for your address.",
  },
  "No pudimos obtener tu ubicación. Revisa el permiso de ubicación de tu teléfono o busca tu dirección.": {
    fr: "Impossible d'obtenir ta position. Vérifie l'autorisation de localisation de ton téléphone ou recherche ton adresse.",
    en: "We couldn't get your location. Check your phone's location permission or search for your address.",
  },
});

// Envíos masivos con imagen promocional (MMS) y la dirección pública
// de la app en Avisos SMS.
Object.assign(STRINGS, {
  "Imagen promocional (opcional)": {
    fr: "Image promotionnelle (optionnel)",
    en: "Promotional image (optional)",
  },
  "Con imagen, el mensaje sale como MMS: a cada cliente le llega el texto con la foto junta. Cuesta un poco más por mensaje que el SMS solo.":
    {
      fr: "Avec une image, le message part en MMS : chaque client reçoit le texte avec la photo ensemble. Ça coûte un peu plus par message que le texto seul.",
      en: "With an image, the message goes out as MMS: each customer gets the text with the photo together. It costs a bit more per message than SMS alone.",
    },
  "Elegir la imagen promocional del envío": {
    fr: "Choisir l'image promotionnelle de l'envoi",
    en: "Choose the broadcast's promotional image",
  },
  "Imagen promocional elegida para el envío": {
    fr: "Image promotionnelle choisie pour l'envoi",
    en: "Promotional image chosen for the broadcast",
  },
  "Cambiar imagen": { fr: "Changer l'image", en: "Change image" },
  "Quitar imagen": { fr: "Retirer l'image", en: "Remove image" },
  "Agregar imagen": { fr: "Ajouter une image", en: "Add image" },
  "¿Seguro? Se manda en este momento, con la imagen (MMS), y Twilio cobra por mensaje.":
    {
      fr: "Tu es sûr ? Ça part tout de suite, avec l'image (MMS), et Twilio facture chaque message.",
      en: "Are you sure? It sends right away, with the image (MMS), and Twilio charges per message.",
    },
  "Imagen promocional de este envío": {
    fr: "Image promotionnelle de cet envoi",
    en: "Promotional image of this broadcast",
  },
  "Dirección pública de la app": {
    fr: "Adresse publique de l'app",
    en: "The app's public address",
  },
  "La dirección de tu página cuando esté publicada. Twilio la necesita para descargar la imagen de los envíos masivos con foto (MMS): sin ella, un envío con imagen no puede salir. Los avisos de pedidos no la usan.":
    {
      fr: "L'adresse de ta page quand elle sera publiée. Twilio en a besoin pour télécharger l'image des envois massifs avec photo (MMS) : sans elle, un envoi avec image ne peut pas partir. Les avis de commandes ne l'utilisent pas.",
      en: "Your page's address once it's published. Twilio needs it to download the image of photo broadcasts (MMS): without it, a broadcast with an image can't go out. Order notices don't use it.",
    },
  "Para enviar la imagen falta la dirección pública de la app: escríbela en Portal → Avisos SMS (es la dirección de tu página cuando esté publicada) y vuelve a intentar el envío.":
    {
      fr: "Pour envoyer l'image, il manque l'adresse publique de l'app : écris-la dans Portail → Avis texto (c'est l'adresse de ta page quand elle sera publiée) et réessaie l'envoi.",
      en: "To send the image, the app's public address is missing: enter it in Portal → SMS notices (it's your page's address once published) and try the broadcast again.",
    },
  "Revisa la dirección pública de la app: debe ser la dirección completa de tu página, como https://tudominio.com.":
    {
      fr: "Vérifie l'adresse publique de l'app : ça doit être l'adresse complète de ta page, comme https://tudomaine.com.",
      en: "Check the app's public address: it must be your page's full address, like https://yourdomain.com.",
    },
  "Esa imagen no sirve: usa una foto JPG, PNG o WebP.": {
    fr: "Cette image ne marche pas : utilise une photo JPG, PNG ou WebP.",
    en: "That image doesn't work: use a JPG, PNG or WebP photo.",
  },
  "No se pudo leer esa imagen. Elige otra foto.": {
    fr: "Impossible de lire cette image. Choisis une autre photo.",
    en: "That image couldn't be read. Pick another photo.",
  },
  "La imagen es demasiado grande: usa una de menos de 4 MB.": {
    fr: "L'image est trop grande : utilises-en une de moins de 4 Mo.",
    en: "The image is too large: use one under 4 MB.",
  },
});
Object.assign(STRINGS, {
  // Entrega exprés (socio externo) junto al «Delivery básico»
  "Delivery básico": { fr: "Livraison de base", en: "Basic delivery" },
  "Exprés": { fr: "Express", en: "Express" },
  "Entrega exprés": { fr: "Livraison express", en: "Express delivery" },
  "Tipo de entrega": {
    fr: "Type de livraison",
    en: "Delivery type",
  },
  "Con nuestro repartidor · {km} km": {
    fr: "Avec notre livreur · {km} km",
    en: "With our own courier · {km} km",
  },
  "El tiempo puede ser de 45 a 80 minutos": {
    fr: "Le délai peut être de 45 à 80 minutes",
    en: "Delivery time can be 45 to 80 minutes",
  },
  "El tiempo puede ser de {low} a {high} minutos": {
    fr: "Le délai peut être de {low} à {high} minutes",
    en: "Delivery time can be {low} to {high} minutes",
  },
  "Listo en ~{min} min": {
    fr: "Prêt dans ~{min} min",
    en: "Ready in ~{min} min",
  },
  "Comida lista en ~{min} min": {
    fr: "Repas prêt dans ~{min} min",
    en: "Food ready in ~{min} min",
  },
  "Preparación ~{min} min": {
    fr: "Préparation ~{min} min",
    en: "Prep ~{min} min",
  },
  "Cocina tranquila": {
    fr: "Cuisine calme",
    en: "Kitchen calm",
  },
  "Cocina en movimiento": {
    fr: "Cuisine active",
    en: "Kitchen busy",
  },
  "Cocina llena": {
    fr: "Cuisine très occupée",
    en: "Kitchen very busy",
  },
  "Listo en": {
    fr: "Prêt dans",
    en: "Ready in",
  },
  "Preparación": {
    fr: "Préparation",
    en: "Prep",
  },
  "~{min} min": {
    fr: "~{min} min",
    en: "~{min} min",
  },
  "Llega en ~{min} min": {
    fr: "Arrivée dans ~{min} min",
    en: "Arrives in ~{min} min",
  },
  "La opción rápida, con un repartidor externo": {
    fr: "L'option rapide, avec un livreur externe",
    en: "The fast option, with an external courier",
  },
  "Precios de envío con impuestos incluidos. Si cambias la dirección o la sucursal, se actualizan solos.": {
    fr: "Prix de livraison taxes incluses. Si tu changes l'adresse ou la succursale, ils se mettent à jour tout seuls.",
    en: "Delivery prices with taxes included. If you change the address or the branch, they update on their own.",
  },
  "Seguir mi entrega": {
    fr: "Suivre ma livraison",
    en: "Track my delivery",
  },
  "Un repartidor exprés lleva tu pedido: sigue su recorrido en vivo con el enlace de seguimiento.": {
    fr: "Un livreur express apporte ta commande : suis son trajet en direct avec le lien de suivi.",
    en: "An express courier is bringing your order: follow the trip live with the tracking link.",
  },
  "El enlace de seguimiento aparece en cuanto tu repartidor exprés salga por tu pedido.": {
    fr: "Le lien de suivi apparaît dès que ton livreur express part chercher ta commande.",
    en: "The tracking link appears as soon as your express courier heads out for your order.",
  },
  "Entrega exprés: la recoge un repartidor externo en cuanto el pedido esté listo. No se asigna repartidor propio.": {
    fr: "Livraison express : un livreur externe vient la chercher dès que la commande est prête. On n'assigne pas de livreur maison.",
    en: "Express delivery: an external courier picks it up as soon as the order is ready. No in-house courier is assigned.",
  },
  "Entrega exprés (repartidor externo)": {
    fr: "Livraison express (livreur externe)",
    en: "Express delivery (external courier)",
  },
  "⚠ Entrega exprés sin repartidor: la app está reintentando": {
    fr: "⚠ Livraison express sans livreur : l'appli réessaie de créer la livraison",
    en: "⚠ Express delivery with no courier yet: the app is retrying",
  },
  "Ya viene el repartidor del pedido número {n}": {
    fr: "Le livreur de la commande numéro {n} est en route",
    en: "The courier for order number {n} is on the way",
  },
  "Ya viene otro repartidor del pedido número {n}": {
    fr: "Un autre livreur est en route pour la commande numéro {n}",
    en: "Another courier is on the way for order number {n}",
  },
  "El repartidor canceló el pedido número {n}, buscando otro repartidor": {
    fr: "Le livreur a annulé la commande numéro {n} : on cherche un autre livreur",
    en: "The courier cancelled order number {n}: looking for another courier",
  },
  "La entrega exprés solo está disponible para «Lo antes posible». Elige esa opción o cambia a «Delivery básico».": {
    fr: "La livraison express n'est offerte que pour « Le plus tôt possible ». Choisis cette option ou passe à la « Livraison de base ».",
    en: "Express delivery is only available for “As soon as possible”. Pick that option or switch to “Basic delivery”.",
  },
  "La entrega exprés no está disponible para esta dirección en este momento. Elige «Delivery básico» para completar tu pedido.": {
    fr: "La livraison express n'est pas offerte pour cette adresse en ce moment. Choisis la « Livraison de base » pour terminer ta commande.",
    en: "Express delivery isn't available for this address right now. Choose “Basic delivery” to complete your order.",
  },
});

// Campañas SMS inteligentes: segmentos de la audiencia, plantillas
// de mensaje y cupón medible en el compositor de envíos masivos.
Object.assign(STRINGS, {
  "Segmento": { fr: "Segment", en: "Segment" },
  "¿A quién le llega?": {
    fr: "Qui le reçoit ?",
    en: "Who gets it?",
  },
  "Todos los de la audiencia": {
    fr: "Tous ceux de l'audience",
    en: "Everyone in the audience",
  },
  "Dormidos: último pedido hace 21 días o más": {
    fr: "Dormants : dernière commande il y a 21 jours ou plus",
    en: "Dormant: last order 21+ days ago",
  },
  "Frecuentes: 3 pedidos o más": {
    fr: "Fidèles : 3 commandes ou plus",
    en: "Frequent: 3 or more orders",
  },
  "Nuevos: cuenta de 3 días o más, sin pedidos": {
    fr: "Nouveaux : compte de 3 jours ou plus, sans commande",
    en: "New: account 3+ days old, no orders yet",
  },
  "{count} clientes en este segmento": {
    fr: "{count} clients dans ce segment",
    en: "{count} customers in this segment",
  },
  "Calculando el segmento…": {
    fr: "Calcul du segment…",
    en: "Working out the segment…",
  },
  "Plantillas de mensaje": {
    fr: "Modèles de message",
    en: "Message templates",
  },
  "Sin plantilla (escribo el mío)": {
    fr: "Sans modèle (j'écris le mien)",
    en: "No template (I'll write my own)",
  },
  "Regreso: para clientes dormidos": {
    fr: "Retour : pour les clients dormants",
    en: "Win-back: for dormant customers",
  },
  "Gracias: para clientes frecuentes": {
    fr: "Merci : pour les clients fidèles",
    en: "Thank-you: for frequent customers",
  },
  "Bienvenida: para clientes nuevos": {
    fr: "Bienvenue : pour les nouveaux clients",
    en: "Welcome: for new customers",
  },
  "Fin de semana: Gran Combo para todos": {
    fr: "Fin de semaine : Gran Combo pour tous",
    en: "Weekend: Gran Combo for everyone",
  },
  "¡Te extrañamos! Tus tacos favoritos te esperan en El Mariachi.": {
    fr: "Tu nous manques ! Tes tacos préférés t'attendent chez El Mariachi.",
    en: "We miss you! Your favourite tacos are waiting at El Mariachi.",
  },
  "¡Gracias por ser de nuestros clientes más fieles! Este detalle es para ti.": {
    fr: "Merci d'être parmi nos clients les plus fidèles ! Ce petit cadeau est pour toi.",
    en: "Thank you for being one of our most loyal customers! This treat is for you.",
  },
  "¡Bienvenido a El Mariachi! Gracias por crear tu cuenta: tu primer pedido te espera.": {
    fr: "Bienvenue chez El Mariachi ! Merci d'avoir créé ton compte : ta première commande t'attend.",
    en: "Welcome to El Mariachi! Thanks for creating your account: your first order is waiting.",
  },
  "Usa el cupón {CUPON} en tu próximo pedido.": {
    fr: "Utilise le coupon {CUPON} sur ta prochaine commande.",
    en: "Use coupon {CUPON} on your next order.",
  },
  "Pide aquí: {link}": {
    fr: "Commande ici : {link}",
    en: "Order here: {link}",
  },
  "¡Este fin de semana se antoja el Gran Combo El Mariachi! 6 tacos, 6 quesabirrias, huarache gigante, pozole y horchata para compartir por $99. Pide aquí: {link}": {
    fr: "Cette fin de semaine, craque pour le Gran Combo El Mariachi ! 6 tacos, 6 quesabirrias, huarache géant, pozole et horchata à partager pour 99 $. Commande ici : {link}",
    en: "This weekend calls for the Gran Combo El Mariachi! 6 tacos, 6 quesabirrias, a giant huarache, pozole and horchata to share for $99. Order here: {link}",
  },
  "Código de cupón (opcional)": {
    fr: "Code de coupon (optionnel)",
    en: "Coupon code (optional)",
  },
  "Ej. REGRESO10": { fr: "Ex. RETOUR10", en: "E.g. WINBACK10" },
  "Debe existir en Promociones. Se guarda con el envío para contar cuántos pedidos llegan con ese código.": {
    fr: "Il doit exister dans Promotions. Il est gardé avec l'envoi pour compter combien de commandes arrivent avec ce code.",
    en: "It must exist under Promotions. It's saved with the broadcast to count how many orders come in with that code.",
  },
  "Consejo: los envíos suelen responder mejor los viernes entre 4:00 y 6:00 pm.": {
    fr: "Conseil : les envois obtiennent souvent de meilleures réponses le vendredi entre 16 h et 18 h.",
    en: "Tip: broadcasts usually get their best response on Fridays between 4:00 and 6:00 pm.",
  },
  "Segmento: {segment}": {
    fr: "Segment : {segment}",
    en: "Segment: {segment}",
  },
  "Cupón {code}": { fr: "Coupon {code}", en: "Coupon {code}" },
  "{count} pedidos con este cupón": {
    fr: "{count} commandes avec ce coupon",
    en: "{count} orders with this coupon",
  },
  "Todavía no hay clientes en el segmento «Dormidos»: se llena con clientes de la audiencia cuyo último pedido fue hace 21 días o más.": {
    fr: "Il n'y a pas encore de clients dans le segment « Dormants » : il se remplit avec les clients de l'audience dont la dernière commande date de 21 jours ou plus.",
    en: "There are no customers in the “Dormant” segment yet: it fills with audience customers whose last order was 21 or more days ago.",
  },
  "Todavía no hay clientes en el segmento «Frecuentes»: se llena con clientes de la audiencia con 3 pedidos o más.": {
    fr: "Il n'y a pas encore de clients dans le segment « Fidèles » : il se remplit avec les clients de l'audience qui ont 3 commandes ou plus.",
    en: "There are no customers in the “Frequent” segment yet: it fills with audience customers who have 3 or more orders.",
  },
  "Todavía no hay clientes en el segmento «Nuevos»: se llena con cuentas de la audiencia creadas hace 3 días o más que todavía no piden.": {
    fr: "Il n'y a pas encore de clients dans le segment « Nouveaux » : il se remplit avec les comptes de l'audience créés il y a 3 jours ou plus qui n'ont pas encore commandé.",
    en: "There are no customers in the “New” segment yet: it fills with audience accounts created 3 or more days ago that haven't ordered yet.",
  },
});

// Predicción de pedidos para la cocina: la tarjeta «Predicción de
// hoy» del Inicio del Portal, con sus horas, platillos y la nota de
// en qué se basa el cálculo.
Object.assign(STRINGS, {
  "Predicción de hoy": { fr: "Prévision du jour", en: "Today's forecast" },
  "Qué esperar hoy en la cocina: pedidos por hora y platillos a preparar, según tu propio historial.": {
    fr: "À quoi s'attendre aujourd'hui en cuisine : commandes par heure et plats à préparer, selon ton propre historique.",
    en: "What to expect in the kitchen today: orders per hour and dishes to prep, from your own history.",
  },
  "Todas las sucursales": {
    fr: "Toutes les succursales",
    en: "All branches",
  },
  "Pedidos esperados hoy: ~{n}": {
    fr: "Commandes attendues aujourd'hui : ~{n}",
    en: "Expected orders today: ~{n}",
  },
  "Hora pico esperada: {time}": {
    fr: "Heure de pointe attendue : {time}",
    en: "Expected peak hour: {time}",
  },
  "Platillos a preparar": {
    fr: "Plats à préparer",
    en: "Dishes to prep",
  },
  "~{qty} porciones": {
    fr: "~{qty} portions",
    en: "~{qty} servings",
  },
  "Basado en {count} pedidos de las últimas 8 semanas. Con pocos pedidos es una guía aproximada; mejora sola con cada pedido real.": {
    fr: "Basé sur {count} commandes des 8 dernières semaines. Avec peu de commandes, c'est un guide approximatif ; il s'améliore tout seul à chaque vraie commande.",
    en: "Based on {count} orders from the last 8 weeks. With few orders it's an approximate guide; it improves on its own with every real order.",
  },
  "Todavía no hay historial suficiente: la predicción se activa sola cuando entren pedidos.": {
    fr: "Pas encore assez d'historique : la prévision s'active toute seule quand les commandes entreront.",
    en: "Not enough history yet: the forecast turns on by itself as orders come in.",
  },
  "Cargando la predicción…": {
    fr: "Chargement de la prévision…",
    en: "Loading the forecast…",
  },
  "No se pudo cargar la predicción.": {
    fr: "La prévision n'a pas pu se charger.",
    en: "The forecast couldn't be loaded.",
  },
});

Object.assign(STRINGS, {
  // Portal: publicidad impresa (lotes de códigos únicos)
  "Este código ya fue utilizado.": {
    fr: "Ce code a déjà été utilisé.",
    en: "This code has already been used.",
  },
  "Válido hasta el {date}": {
    fr: "Valide jusqu'au {date}",
    en: "Valid until {date}",
  },
  "Pide en: el-mariachi-pedidos.onrender.com": {
    fr: "Commande sur : el-mariachi-pedidos.onrender.com",
    en: "Order at: el-mariachi-pedidos.onrender.com",
  },
  "Publicidad impresa": {
    fr: "Publicité imprimée",
    en: "Print advertising",
  },
  "Códigos únicos de un solo uso para imprimir en volantes o tarjetas y repartir en persona. Nunca se anuncian en la app: el cliente lo escribe en su carrito y solo sirve una vez.": {
    fr: "Des codes uniques à usage unique à imprimer sur des dépliants ou des cartes et à remettre en personne. Ils ne sont jamais annoncés dans l'app : le client l'écrit dans son panier et il ne sert qu'une fois.",
    en: "Unique single-use codes to print on flyers or cards and hand out in person. They're never announced in the app: the customer types it in their cart and it works only once.",
  },
  "Crear un lote de códigos": {
    fr: "Créer un lot de codes",
    en: "Create a batch of codes",
  },
  "Nombre de la campaña": {
    fr: "Nom de la campagne",
    en: "Campaign name",
  },
  "Ej. Volantes de marzo": {
    fr: "Ex. Dépliants de mars",
    en: "E.g. March flyers",
  },
  "Cantidad de códigos": {
    fr: "Nombre de codes",
    en: "Number of codes",
  },
  "Otro": { fr: "Autre", en: "Other" },
  "Prefijo de los códigos": {
    fr: "Préfixe des codes",
    en: "Code prefix",
  },
  "Ej. VOLANTE": { fr: "Ex. VOLANT", en: "E.g. FLYER" },
  "Los códigos salen como PREFIJO-XXXXXX, con letras y números al azar.": {
    fr: "Les codes sortent comme PRÉFIXE-XXXXXX, avec des lettres et des chiffres au hasard.",
    en: "Codes come out as PREFIX-XXXXXX, with random letters and numbers.",
  },
  "Subtotal mínimo (opcional)": {
    fr: "Sous-total minimum (optionnel)",
    en: "Minimum subtotal (optional)",
  },
  "Vigencia (opcional)": {
    fr: "Validité (optionnel)",
    en: "Validity (optional)",
  },
  "Desde": { fr: "Du", en: "From" },
  "Hasta": { fr: "Au", en: "To" },
  "Texto de la tarjeta": {
    fr: "Texte de la carte",
    en: "Card text",
  },
  "Crear el lote": { fr: "Créer le lot", en: "Create the batch" },
  "Creando…": { fr: "Création…", en: "Creating…" },
  "No se pudo crear el lote.": {
    fr: "Le lot n'a pas pu être créé.",
    en: "The batch couldn't be created.",
  },
  "Lote «{name}» creado: {count} códigos únicos listos para imprimir.": {
    fr: "Lot «{name}» créé : {count} codes uniques prêts à imprimer.",
    en: "Batch “{name}” created: {count} unique codes ready to print.",
  },
  "Todavía no hay lotes de publicidad impresa. Crea el primero aquí arriba.": {
    fr: "Il n'y a pas encore de lots de publicité imprimée. Crée le premier ci-dessus.",
    en: "There are no print advertising batches yet. Create the first one above.",
  },
  "No se pudieron cargar los lotes.": {
    fr: "Les lots n'ont pas pu se charger.",
    en: "The batches couldn't be loaded.",
  },
  "{used} de {total} códigos usados": {
    fr: "{used} codes utilisés sur {total}",
    en: "{used} of {total} codes used",
  },
  "{orders} pedidos · {sales} en ventas": {
    fr: "{orders} commandes · {sales} de ventes",
    en: "{orders} orders · {sales} in sales",
  },
  "Imprimir tarjetas": {
    fr: "Imprimer les cartes",
    en: "Print cards",
  },
  "Descargar códigos": {
    fr: "Télécharger les codes",
    en: "Download codes",
  },
  "Generando…": { fr: "Génération…", en: "Generating…" },
  "Descargando…": { fr: "Téléchargement…", en: "Downloading…" },
  "No se pudo generar el PDF de las tarjetas.": {
    fr: "Le PDF des cartes n'a pas pu être généré.",
    en: "The cards PDF couldn't be generated.",
  },
  "No se pudo descargar la lista de códigos.": {
    fr: "La liste de codes n'a pas pu être téléchargée.",
    en: "The code list couldn't be downloaded.",
  },
  "Apagar el lote": { fr: "Éteindre le lot", en: "Turn the batch off" },
  "Encender el lote": { fr: "Allumer le lot", en: "Turn the batch on" },
  "El lote «{name}» quedó apagado: sus códigos ya no aplican en pedidos nuevos.": {
    fr: "Le lot «{name}» est éteint : ses codes ne s'appliquent plus aux nouvelles commandes.",
    en: "The batch “{name}” is off: its codes no longer apply to new orders.",
  },
  "El lote «{name}» quedó activo otra vez.": {
    fr: "Le lot «{name}» est de nouveau actif.",
    en: "The batch “{name}” is active again.",
  },
  "No se pudo cambiar el lote.": {
    fr: "Le lot n'a pas pu être modifié.",
    en: "The batch couldn't be changed.",
  },
  "Escribe el nombre de la campaña.": {
    fr: "Écris le nom de la campagne.",
    en: "Write the campaign name.",
  },
  "La cantidad debe ser entre 10 y 500 códigos.": {
    fr: "Le nombre doit être entre 10 et 500 codes.",
    en: "The quantity must be between 10 and 500 codes.",
  },
  "El prefijo solo puede llevar letras y números (3 a 10 caracteres).": {
    fr: "Le préfixe ne peut contenir que des lettres et des chiffres (3 à 10 caractères).",
    en: "The prefix can only have letters and numbers (3 to 10 characters).",
  },
  "Revisa el subtotal mínimo: escribe un monto como 30.00 o déjalo vacío.": {
    fr: "Vérifie le sous-total minimum : écris un montant comme 30.00 ou laisse-le vide.",
    en: "Check the minimum subtotal: write an amount like 30.00 or leave it empty.",
  },
  "Lote apagado": { fr: "Lot éteint", en: "Batch off" },
});

Object.assign(STRINGS, {
  "{percent}% de descuento en tu pedido en línea": {
    fr: "{percent}% de rabais sur ta commande en ligne",
    en: "{percent}% off your online order",
  },
});

Object.assign(STRINGS, {
  // Cancelación de pedidos por el cliente (seguimiento e historial)
  "Cancelar pedido": {
    fr: "Annuler la commande",
    en: "Cancel order",
  },
  "Cancelar el pedido #{id}": {
    fr: "Annuler la commande n° {id}",
    en: "Cancel order #{id}",
  },
  // Referencias al pedido por su código público («C9D8E»): el
  // identificador principal en pantalla desde la migración 0047.
  "Pedido {code}": { fr: "Commande {code}", en: "Order {code}" },
  " · Pedido {code}": { fr: " · Commande {code}", en: " · Order {code}" },
  "Cancelar el pedido {code}": {
    fr: "Annuler la commande {code}",
    en: "Cancel order {code}",
  },
  "Llamar a El Mariachi al {phone} por tu pedido {code}": {
    fr: "Appeler El Mariachi au {phone} pour ta commande {code}",
    en: "Call El Mariachi at {phone} about your order {code}",
  },
  "Enviar mi queja al restaurante por mi pedido {code}": {
    fr: "Envoyer ma plainte au restaurant pour ma commande {code}",
    en: "Send my complaint to the restaurant about my order {code}",
  },
  "Avisar al restaurante por WhatsApp de tu pedido {code}: se abre WhatsApp con el resumen ya escrito":
    {
      fr: "Prévenir le restaurant par WhatsApp de ta commande {code} : WhatsApp s'ouvre avec le résumé déjà écrit",
      en: "Message the restaurant on WhatsApp about your order {code}: WhatsApp opens with the summary already written",
    },
  "Volver a pedir el pedido {code}: se carga en tu carrito tal como lo pediste": {
    fr: "Commander à nouveau la commande {code} : elle se charge dans ton panier exactement comme tu l'avais commandée",
    en: "Order order {code} again: it loads into your cart exactly as you ordered it",
  },
  "Ver los detalles del pedido {code}": {
    fr: "Voir les détails de la commande {code}",
    en: "See the details of order {code}",
  },
  "Ocultar los detalles del pedido {code}": {
    fr: "Masquer les détails de la commande {code}",
    en: "Hide the details of order {code}",
  },
  // Historial de crédito agrupado por mes
  "1 movimiento": { fr: "1 mouvement", en: "1 movement" },
  "{n} movimientos": { fr: "{n} mouvements", en: "{n} movements" },
  " · Saldo al cierre {amount}": {
    fr: " · Solde à la fin {amount}",
    en: " · Closing balance {amount}",
  },
  // Referencias del personal al pedido por su código público
  "Ya viene el repartidor del pedido {code}": {
    fr: "Le livreur de la commande {code} est en route",
    en: "The courier for order {code} is on the way",
  },
  // Aviso de ventana de preparación de un programado (banda y voz de la cocina)
  "Pedido programado {code}: es hora de prepararlo": {
    fr: "Commande programmée {code} : il est temps de la préparer",
    en: "Scheduled order {code}: it's time to prepare it",
  },
  "Ya viene otro repartidor del pedido {code}": {
    fr: "Un autre livreur est en route pour la commande {code}",
    en: "Another courier is on the way for order {code}",
  },
  "El repartidor canceló el pedido {code}, buscando otro repartidor": {
    fr: "Le livreur a annulé la commande {code} : on cherche un autre livreur",
    en: "The courier cancelled order {code}: looking for another courier",
  },
  // Seguimiento del repartidor exprés dentro de la comanda
  "Delivery Express · Buscando repartidor": {
    fr: "Livraison Express · Recherche d'un livreur",
    en: "Express Delivery · Looking for a courier",
  },
  "Llega al restaurante en aproximadamente {n} min": {
    fr: "Arrive au restaurant dans environ {n} min",
    en: "Arrives at the restaurant in about {n} min",
  },
  "Hora de llegada pendiente": {
    fr: "Heure d'arrivée en attente",
    en: "Arrival time pending",
  },
  "Llegada estimada ahora": {
    fr: "Arrivée estimée maintenant",
    en: "Estimated arrival now",
  },
  "El repartidor llegó por el pedido {code}": {
    fr: "Le livreur est arrivé pour la commande {code}",
    en: "The courier has arrived for order {code}",
  },
  "Prepara la bolsa · El repartidor está cerca": {
    fr: "Préparez le sac · Le livreur est tout près",
    en: "Pack the bag · The courier is nearby",
  },
  "Ver mapa y repartidor": {
    fr: "Voir la carte et le livreur",
    en: "See map and courier",
  },
  "Pedido recogido": { fr: "Commande ramassée", en: "Order picked up" },
  "Última ubicación recibida hace {n} min": {
    fr: "Dernière position reçue il y a {n} min",
    en: "Last location received {n} min ago",
  },
  "Ubicación recibida hace un momento": {
    fr: "Position reçue à l'instant",
    en: "Location received just now",
  },
  "Llamar al repartidor": {
    fr: "Appeler le livreur",
    en: "Call the courier",
  },
  "Código de recogida": {
    fr: "Code de ramassage",
    en: "Pickup code",
  },
  "PIN al llamar: {pin}": {
    fr: "NIP à l'appel : {pin}",
    en: "PIN when calling: {pin}",
  },
  "Sin ubicación del repartidor todavía": {
    fr: "Aucune position du livreur pour l'instant",
    en: "No courier location yet",
  },
  "Repartidor en bicicleta": {
    fr: "Livreur à vélo",
    en: "Courier on a bicycle",
  },
  bicicleta: { fr: "vélo", en: "bicycle" },
  automóvil: { fr: "auto", en: "car" },
  motocicleta: { fr: "moto", en: "motorcycle" },
  furgoneta: { fr: "fourgonnette", en: "van" },
  camión: { fr: "camion", en: "truck" },
  "a pie": { fr: "à pied", en: "on foot" },
  "El cliente aceptó el cambio del pedido {code}": {
    fr: "Le client a accepté le changement de la commande {code}",
    en: "The customer accepted the swap on order {code}",
  },
  "El cliente pidió ayuda o reembolso en el pedido {code}": {
    fr: "Le client a demandé de l'aide ou un remboursement pour la commande {code}",
    en: "The customer asked for help or a refund on order {code}",
  },
  "Agregar {n} minutos al pedido {code}": {
    fr: "Ajouter {n} minutes à la commande {code}",
    en: "Add {n} minutes to order {code}",
  },
  "Repartidor para el pedido {code}": {
    fr: "Livreur pour la commande {code}",
    en: "Courier for order {code}",
  },
  "Foto de confirmación de la entrega del pedido {code}": {
    fr: "Photo de confirmation de la livraison de la commande {code}",
    en: "Delivery confirmation photo for order {code}",
  },
  "Ver toda la información del pedido {code}": {
    fr: "Voir toutes les informations de la commande {code}",
    en: "View all information for order {code}",
  },
  "Ocultar la información del pedido {code}": {
    fr: "Masquer les informations de la commande {code}",
    en: "Hide information for order {code}",
  },
  "Avisar por WhatsApp a {name} (pedido {code}): {hint}. Se abre WhatsApp con el mensaje ya escrito.":
    {
      fr: "Prévenir par WhatsApp {name} (commande {code}) : {hint}. WhatsApp s'ouvre avec le message déjà écrit.",
      en: "Notify {name} on WhatsApp (order {code}): {hint}. WhatsApp opens with the message already written.",
    },
  "Llamar al repartidor {name} al {phone} por el pedido {code}": {
    fr: "Appeler le livreur {name} au {phone} pour la commande {code}",
    en: "Call courier {name} at {phone} about order {code}",
  },
  "Escribir por WhatsApp al repartidor {name} por el pedido {code}: se abre WhatsApp con el mensaje ya escrito.":
    {
      fr: "Écrire sur WhatsApp au livreur {name} pour la commande {code} : WhatsApp s'ouvre avec le message déjà écrit.",
      en: "Message courier {name} on WhatsApp about order {code}: WhatsApp opens with the message already written.",
    },
  "Hola {name}, te escribo de la cocina de Pozolería El Mariachi ({branch}): el pedido {code} ya está listo y te está esperando en la sucursal para entregarlo en {address}. ¿Ya vienes en camino?":
    {
      fr: "Bonjour {name}, je t'écris de la cuisine de Pozolería El Mariachi ({branch}) : la commande {code} est prête et t'attend à la succursale pour la livrer à {address}. Es-tu déjà en route ?",
      en: "Hi {name}, this is the kitchen at Pozolería El Mariachi ({branch}): order {code} is ready and waiting for you at the branch to deliver it to {address}. Are you on your way?",
    },
  "Avisar por SMS que ya llegué al domicilio del pedido {code}": {
    fr: "Prévenir par SMS que je suis arrivé au domicile de la commande {code}",
    en: "Text the customer that I've arrived at the home for order {code}",
  },
  "Elegir la foto de confirmación de la entrega del pedido {code}": {
    fr: "Choisir la photo de confirmation de la livraison de la commande {code}",
    en: "Choose the delivery confirmation photo for order {code}",
  },
  "{action} de confirmación de la entrega del pedido {code}": {
    fr: "{action} de confirmation de la livraison de la commande {code}",
    en: "{action} of delivery confirmation for order {code}",
  },
  "Abrir en Google Maps la ruta a la dirección del pedido {code}": {
    fr: "Ouvrir dans Google Maps l'itinéraire vers l'adresse de la commande {code}",
    en: "Open the route to order {code}'s address in Google Maps",
  },
  // Historial de pedidos del Portal: grupos por día, búsqueda y detalle
  "{n} pedidos": { fr: "{n} commandes", en: "{n} orders" },
  "Estado": { fr: "État", en: "Status" },
  "Detalle del pedido": {
    fr: "Détail de la commande",
    en: "Order details",
  },
  "Completado": { fr: "Terminé", en: "Completed" },
  "Buscar pedido": { fr: "Rechercher une commande", en: "Search orders" },
  "Código del pedido (ej. C9D8E) o su número": {
    fr: "Code de la commande (ex. C9D8E) ou son numéro",
    en: "Order code (e.g. C9D8E) or its number",
  },
  "Resultados de la búsqueda": {
    fr: "Résultats de la recherche",
    en: "Search results",
  },
  "Limpiar búsqueda": {
    fr: "Effacer la recherche",
    en: "Clear search",
  },
  "Buscando…": { fr: "Recherche…", en: "Searching…" },
  "Ver el detalle del pedido {code}": {
    fr: "Voir le détail de la commande {code}",
    en: "View details for order {code}",
  },
  "Fecha y hora": { fr: "Date et heure", en: "Date and time" },
  "Reembolsos de artículos: {amount}": {
    fr: "Remboursements d'articles : {amount}",
    en: "Item refunds: {amount}",
  },
  "Reembolsos por diferencias de cambio: {amount}": {
    fr: "Remboursements de différences d'échange : {amount}",
    en: "Swap difference refunds: {amount}",
  },
  "Diferencias absorbidas por la casa: {amount}": {
    fr: "Différences absorbées par la maison : {amount}",
    en: "Differences absorbed by the house: {amount}",
  },
  "1 pedido": { fr: "1 commande", en: "1 order" },
  "Hora elegida: {time}": {
    fr: "Heure choisie : {time}",
    en: "Chosen time: {time}",
  },
  "Cambio aceptado": { fr: "Échange accepté", en: "Swap accepted" },
  "Cambio rechazado": { fr: "Échange refusé", en: "Swap declined" },
  "Cambio ofrecido, esperando respuesta": {
    fr: "Échange offert, en attente de réponse",
    en: "Swap offered, awaiting a reply",
  },
  "Pedido cancelado": {
    fr: "Commande annulée",
    en: "Order cancelled",
  },
  "Cancelado": {
    fr: "Annulée",
    en: "Cancelled",
  },
  "Todavía no se te cobra nada: si cancelas, el pedido se anula y la cocina no lo prepara. No hay ningún cargo.": {
    fr: "On ne t'a encore rien chargé : si tu annules, la commande est annulée et la cuisine ne la prépare pas. Il n'y a aucuns frais.",
    en: "You haven't been charged anything yet: if you cancel, the order is voided and the kitchen won't prepare it. There is no charge at all.",
  },
  "Tu pedido se pagó en línea. Como estás dentro de los 5 minutos (te quedan {min} min), el reembolso es completo: el total vuelve a tu tarjeta en 5 a 10 días hábiles.": {
    fr: "Ta commande a été payée en ligne. Comme tu es dans les 5 minutes (il te reste {min} min), le remboursement est complet : le total revient sur ta carte dans 5 à 10 jours ouvrables.",
    en: "Your order was paid online. Since you're within the 5 minutes ({min} min left), the refund is full: the total goes back to your card in 5 to 10 business days.",
  },
  "Este pedido NO tiene reembolso: se te cobrará el total completo.": {
    fr: "Cette commande n'a AUCUN remboursement : le total complet te sera chargé.",
    en: "This order has NO refund: you will be charged the full total.",
  },
  "La entrega exprés se cobra por servicio en cuanto se pide y ese cobro no se puede recuperar. Si cancelas, el pedido no sale, pero el cargo queda completo.": {
    fr: "La livraison express est chargée par service dès la commande et ce frais ne peut pas être récupéré. Si tu annules, la commande ne part pas, mais le frais reste complet.",
    en: "Express delivery is charged per service as soon as it's ordered and that charge can't be recovered. If you cancel, the order won't go out, but the charge stays in full.",
  },
  "Ya pasaron los 5 minutos para cancelar con reembolso desde la app y tu pedido ya entró a preparación. Llama al restaurante y con gusto te ayudamos:": {
    fr: "Les 5 minutes pour annuler avec remboursement depuis l'app sont passées et ta commande est déjà en préparation. Appelle le restaurant et on t'aidera avec plaisir :",
    en: "The 5 minutes to cancel with a refund from the app have passed and your order is already being prepared. Call the restaurant and we'll be happy to help:",
  },
  "Llamar al {phone}": {
    fr: "Appeler le {phone}",
    en: "Call {phone}",
  },
  "Sí, cancelar el pedido": {
    fr: "Oui, annuler la commande",
    en: "Yes, cancel the order",
  },
  "Cancelar de todos modos": {
    fr: "Annuler quand même",
    en: "Cancel anyway",
  },
  "No, volver": {
    fr: "Non, revenir",
    en: "No, go back",
  },
  "Cancelando…": {
    fr: "Annulation…",
    en: "Cancelling…",
  },
  "No se pudo cancelar tu pedido. Inténtalo de nuevo.": {
    fr: "Ta commande n'a pas pu être annulée. Réessaie.",
    en: "Your order couldn't be cancelled. Try again.",
  },
  "Cancelaste este pedido y tu reembolso va en camino: el total vuelve a tu tarjeta en 5 a 10 días hábiles.": {
    fr: "Tu as annulé cette commande et ton remboursement est en route : le total revient sur ta carte dans 5 à 10 jours ouvrables.",
    en: "You cancelled this order and your refund is on its way: the total goes back to your card in 5 to 10 business days.",
  },
  "Cancelaste este pedido. Como era entrega exprés, el cobro quedó completo, sin reembolso.": {
    fr: "Tu as annulé cette commande. Comme c'était une livraison express, le frais est resté complet, sans remboursement.",
    en: "You cancelled this order. Since it was express delivery, the charge stayed in full, with no refund.",
  },
  "Cancelaste este pedido. No se te cobró nada.": {
    fr: "Tu as annulé cette commande. On ne t'a rien chargé.",
    en: "You cancelled this order. You weren't charged anything.",
  },
  "Este pedido ya está cancelado.": {
    fr: "Cette commande est déjà annulée.",
    en: "This order is already cancelled.",
  },
  "Este pedido ya se completó y no se puede cancelar.": {
    fr: "Cette commande est déjà terminée et ne peut plus être annulée.",
    en: "This order is already complete and can't be cancelled.",
  },
  "Ya pasaron los 5 minutos para cancelar con reembolso y tu pedido ya entró a preparación. Llama al restaurante al 438-229-5158 o al 514-979-5528 y con gusto te ayudamos.": {
    fr: "Les 5 minutes pour annuler avec remboursement sont passées et ta commande est déjà en préparation. Appelle le restaurant au 438-229-5158 ou au 514-979-5528 et on t'aidera avec plaisir.",
    en: "The 5 minutes to cancel with a refund have passed and your order is already being prepared. Call the restaurant at 438-229-5158 or 514-979-5528 and we'll be happy to help.",
  },
  "No pudimos hacer el reembolso automático de este pedido. Llama al restaurante al 438-229-5158 o al 514-979-5528 y con gusto te ayudamos.": {
    fr: "On n'a pas pu faire le remboursement automatique de cette commande. Appelle le restaurant au 438-229-5158 ou au 514-979-5528 et on t'aidera avec plaisir.",
    en: "We couldn't make the automatic refund for this order. Call the restaurant at 438-229-5158 or 514-979-5528 and we'll be happy to help.",
  },
  "No se pudo completar el reembolso, así que tu pedido no se canceló. Llama al restaurante al 438-229-5158 o al 514-979-5528 y con gusto te ayudamos.": {
    fr: "Le remboursement n'a pas pu être complété, donc ta commande n'a pas été annulée. Appelle le restaurant au 438-229-5158 ou au 514-979-5528 et on t'aidera avec plaisir.",
    en: "The refund couldn't be completed, so your order was not cancelled. Call the restaurant at 438-229-5158 or 514-979-5528 and we'll be happy to help.",
  },
  // Cocina: sección de cancelados del día
  "Cancelados": {
    fr: "Annulées",
    en: "Cancelled",
  },
  // Cocina: sección de programados fuera de ventana (2026-12-14)
  "Programados": {
    fr: "Programmées",
    en: "Scheduled",
  },
  "Pedidos programados para más tarde: entran solos al tablero cuando entra su ventana de preparación.": {
    fr: "Commandes programmées pour plus tard : elles entrent seules au tableau quand leur fenêtre de préparation commence.",
    en: "Orders scheduled for later: they move to the board on their own when their preparation window starts.",
  },
  "Disponible a las {time}": {
    fr: "Disponible à {time}",
    en: "Available at {time}",
  },
  "Este pedido es programado: se puede marcar listo desde las {time}.": {
    fr: "Cette commande est programmée : elle peut être marquée prête à partir de {time}.",
    en: "This is a scheduled order: it can be marked ready from {time}.",
  },
  "Pedidos que los clientes cancelaron hoy: no hay que prepararlos.": {
    fr: "Commandes que les clients ont annulées aujourd'hui : il ne faut pas les préparer.",
    en: "Orders customers cancelled today: do not prepare them.",
  },
  "Reembolsado": {
    fr: "Remboursée",
    en: "Refunded",
  },
  "Cobrado (Exprés)": {
    fr: "Chargée (Express)",
    en: "Charged (Express)",
  },
  "Sin pago": {
    fr: "Sans paiement",
    en: "Not paid",
  },
  "Cancelado a las {time}": {
    fr: "Annulée à {time}",
    en: "Cancelled at {time}",
  },
  // Portal: filas de pedidos del reporte
  "Cancelado · Cobrado (Exprés)": {
    fr: "Annulée · Chargée (Express)",
    en: "Cancelled · Charged (Express)",
  },
  // Bloque del Market y desglose mixto: faltaban en francés e inglés
  "Mariachi Market · Surtido": {
    fr: "Mariachi Market · Préparation",
    en: "Mariachi Market · Picking",
  },
  "Sin impuesto": {
    fr: "Sans taxe",
    en: "No tax",
  },
  "Surtido confirmado · {time}": {
    fr: "Préparation confirmée · {time}",
    en: "Picking confirmed · {time}",
  },
  "Surtido pendiente": {
    fr: "Préparation en attente",
    en: "Picking pending",
  },
  "Surtido ✓ · {time}": {
    fr: "Préparé ✓ · {time}",
    en: "Picked ✓ · {time}",
  },
  "Subtotal restaurante": {
    fr: "Sous-total restaurant",
    en: "Restaurant subtotal",
  },
  "Impuestos: el restaurante sobre su base de siempre; en Mariachi Market cada producto paga según su clase fiscal (los de tasa cero no llevan impuesto). La propina no lleva impuestos.": {
    fr: "Taxes : le restaurant sur sa base habituelle; chez Mariachi Market, chaque produit paie selon sa classe fiscale (ceux à taux zéro n'ont pas de taxe). Le pourboire n'est pas taxé.",
    en: "Taxes: the restaurant on its usual base; at Mariachi Market each product is taxed by its tax class (zero-rated ones carry no tax). The tip isn't taxed.",
  },
  // Cocina e Historial: detalle completo de cancelados (2026-12-17)
  "Reembolsado completo": {
    fr: "Remboursée en entier",
    en: "Refunded in full",
  },
  "Cobrado sin reembolso (Exprés)": {
    fr: "Chargée sans remboursement (Express)",
    en: "Charged, no refund (Express)",
  },
  "Modalidad": {
    fr: "Mode",
    en: "How",
  },
  "Programado para las {time}": {
    fr: "Programmée pour {time}",
    en: "Scheduled for {time}",
  },
  "Pedido creado": {
    fr: "Commande créée",
    en: "Order created",
  },
  "Aceptado por la cocina": {
    fr: "Acceptée par la cuisine",
    en: "Accepted by the kitchen",
  },
  "Nunca aceptado": {
    fr: "Jamais acceptée",
    en: "Never accepted",
  },
  "Comanda impresa": {
    fr: "Bon imprimé",
    en: "Ticket printed",
  },
  "Surtido del Market confirmado": {
    fr: "Préparation du Market confirmée",
    en: "Market picking confirmed",
  },
  "Marcado listo": {
    fr: "Marquée prête",
    en: "Marked ready",
  },
  "Anulado automáticamente: la cocina no lo aceptó en 2 horas": {
    fr: "Annulée automatiquement : la cuisine ne l'a pas acceptée en 2 heures",
    en: "Cancelled automatically: the kitchen didn't accept it within 2 hours",
  },
  "Cancelado por el cliente": {
    fr: "Annulée par le client",
    en: "Cancelled by the customer",
  },
  "Pedido anulado automáticamente · Solo lectura": {
    fr: "Commande annulée automatiquement · Lecture seule",
    en: "Automatically cancelled order · Read only",
  },
  "Pedido cancelado · Solo lectura": {
    fr: "Commande annulée · Lecture seule",
    en: "Cancelled order · Read only",
  },
  "No hay que prepararlo: desde aquí no se acepta, no se reimprime como comanda y no se revive.": {
    fr: "Il ne faut pas la préparer : d'ici, on ne l'accepte pas, on ne la réimprime pas comme bon et on ne la ranime pas.",
    en: "Don't prepare it: from here it can't be accepted, reprinted as a ticket or brought back.",
  },
  "Automático, por no aceptación": {
    fr: "Automatique, faute d'acceptation",
    en: "Automatic, never accepted",
  },
  "Por el cliente": {
    fr: "Par le client",
    en: "By the customer",
  },
  "El surtido no se confirmó antes de la cancelación": {
    fr: "La préparation du Market n'a pas été confirmée avant l'annulation",
    en: "Market picking wasn't confirmed before the cancellation",
  },
  "Línea de tiempo": {
    fr: "Historique",
    en: "Timeline",
  },
  "La app no guarda el motivo de la cancelación: al cliente no se le pide ninguno.": {
    fr: "L'app ne garde pas la raison de l'annulation : on n'en demande aucune au client.",
    en: "The app doesn't keep a reason for the cancellation: the customer isn't asked for one.",
  },
  "Cancelados por el cliente": {
    fr: "Annulées par le client",
    en: "Cancelled by the customer",
  },
  "Pedidos que el cliente canceló y que no fueron venta (sin pago o reembolsados): no cuentan en el resumen, pero al tocarlos se ve todo el detalle. Los cobrados Exprés ya van arriba como venta.": {
    fr: "Commandes que le client a annulées et qui n'ont pas été des ventes (sans paiement ou remboursées) : elles ne comptent pas dans le résumé, mais en les touchant on voit tout le détail. Les Express chargées sont déjà plus haut comme ventes.",
    en: "Orders the customer cancelled that weren't sales (not paid or refunded): they don't count in the summary, but tapping one shows the full detail. Charged Express orders are already above as sales.",
  },
  // Cocina: pestañas del Historial (2026-12-17, los cancelados
  // quedaban enterrados bajo toda la lista de ventas)
  "Todos": {
    fr: "Toutes",
    en: "All",
  },
  "Ventas": {
    fr: "Ventes",
    en: "Sales",
  },
  "Ver todos los pedidos o solo los cancelados": {
    fr: "Voir toutes les commandes ou seulement les annulées",
    en: "See all orders or only the cancelled ones",
  },
  "Sin cancelados en este periodo.": {
    fr: "Aucune annulée dans cette période.",
    en: "No cancelled orders in this period.",
  },
  "Sin pago o reembolsados: no cuentan en el resumen de ventas. Toca uno para ver todo su detalle.": {
    fr: "Sans paiement ou remboursées : elles ne comptent pas dans le résumé des ventes. Touche-en une pour voir tout son détail.",
    en: "Not paid or refunded: they don't count in the sales summary. Tap one to see its full detail.",
  },
  "Toca uno para ver todo su detalle.": {
    fr: "Touche-en une pour voir tout son détail.",
    en: "Tap one to see its full detail.",
  },
  "Ver el detalle del pedido cancelado {code} de {name}": {
    fr: "Voir le détail de la commande annulée {code} de {name}",
    en: "See the detail of cancelled order {code} from {name}",
  },
});
Object.assign(STRINGS, {
  // Perfil del cliente: estado invitado, entrada y foto de perfil
  "Invitado": {
    fr: "Invité",
    en: "Guest",
  },
  "Estás pidiendo como invitado": {
    fr: "Tu commandes comme invité",
    en: "You're ordering as a guest",
  },
  "Iniciar sesión / Crear cuenta": {
    fr: "Se connecter / Créer un compte",
    en: "Log in / Create account",
  },
  "Editar foto": {
    fr: "Modifier la photo",
    en: "Edit photo",
  },
  "Foto de perfil": {
    fr: "Photo de profil",
    en: "Profile photo",
  },
  "Subiendo foto…": {
    fr: "Envoi de la photo…",
    en: "Uploading photo…",
  },
  "Foto guardada.": {
    fr: "Photo enregistrée.",
    en: "Photo saved.",
  },
  "No se pudo guardar la foto. Inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer la photo. Réessaie.",
    en: "Your photo couldn't be saved. Try again.",
  },
});
Object.assign(STRINGS, {
  // Pago incrustado con tarjeta (Payment Element de Stripe): el
  // cliente paga dentro de la app, sin abrir la página de Stripe.
  "Paga ahora aquí mismo con tu tarjeta y tu pedido entra a cocina ya pagado.": {
    fr: "Paie ici même avec ta carte et ta commande entre en cuisine déjà payée.",
    en: "Pay right here with your card and your order goes to the kitchen already paid.",
  },
  "Paga ahora aquí mismo con una tarjeta nueva y tu pedido entra a cocina ya pagado.": {
    fr: "Paie ici même avec une nouvelle carte et ta commande entre en cuisine déjà payée.",
    en: "Pay right here with a new card and your order goes to the kitchen already paid.",
  },
  "Guardar mi tarjeta para la próxima": {
    fr: "Enregistrer ma carte pour la prochaine fois",
    en: "Save my card for next time",
  },
  "Procesando el pago…": {
    fr: "Traitement du paiement…",
    en: "Processing payment…",
  },
  "Confirmando tu pago…": {
    fr: "Confirmation de ton paiement…",
    en: "Confirming your payment…",
  },
  "Paga aquí mismo: los datos de tu tarjeta viajan seguros a Stripe y tu pedido entra pagado, sin salir de la app.": {
    fr: "Paie ici même : les données de ta carte voyagent en sécurité vers Stripe et ta commande entre payée, sans quitter l'app.",
    en: "Pay right here: your card details travel securely to Stripe and your order goes in paid, without leaving the app.",
  },
  "No se pudo completar el pago. Revisa los datos de tu tarjeta o inténtalo de nuevo.": {
    fr: "Le paiement n'a pas pu se terminer. Vérifie les données de ta carte ou réessaie.",
    en: "The payment couldn't be completed. Check your card details or try again.",
  },
  "No se cargó el formulario de pago.": {
    fr: "Le formulaire de paiement ne s'est pas chargé.",
    en: "The payment form didn't load.",
  },
  "El formulario de pago no cargó bien. Puedes pagar en la página segura de Stripe, sin perder tu pedido.": {
    fr: "Le formulaire de paiement ne s'est pas bien chargé. Tu peux payer sur la page sécurisée de Stripe, sans perdre ta commande.",
    en: "The payment form didn't load properly. You can pay on Stripe's secure page without losing your order.",
  },
  "Pagar en la página segura de Stripe": {
    fr: "Payer sur la page sécurisée de Stripe",
    en: "Pay on Stripe's secure page",
  },
});

// Sonido de aviso de comanda nueva (Cocina, migración 0041): el
// dueño elige entre los timbres de la app o su propio archivo, y la
// cocina se arma con un toque cuando el navegador aún no deja sonar.
Object.assign(STRINGS, {
  "Sonido de aviso de comanda nueva": {
    fr: "Son de l'alerte de nouvelle commande",
    en: "New-order alert sound",
  },
  "El cambio vale para todos los aparatos de cocina.": {
    fr: "Le changement vaut pour tous les appareils de cuisine.",
    en: "The change applies to every kitchen device.",
  },
  "Fuerte (actual)": {
    fr: "Fort (actuel)",
    en: "Loud (current)",
  },
  "Campana": {
    fr: "Cloche",
    en: "Bell",
  },
  "Alarma": {
    fr: "Alarme",
    en: "Alarm",
  },
  "Melodía": {
    fr: "Mélodie",
    en: "Melody",
  },
  "Timbre": {
    fr: "Sonnette",
    en: "Doorbell",
  },
  "Sonido propio": {
    fr: "Son personnalisé",
    en: "Custom sound",
  },
  "Escuchar": {
    fr: "Écouter",
    en: "Listen",
  },
  "Elegido": {
    fr: "Choisi",
    en: "Selected",
  },
  "Subir un sonido propio": {
    fr: "Ajouter un son personnalisé",
    en: "Upload a custom sound",
  },
  "Cambiar el archivo": {
    fr: "Changer le fichier",
    en: "Replace the file",
  },
  "Quitar": {
    fr: "Retirer",
    en: "Remove",
  },
  "Audio MP3, WAV, M4A u OGG, hasta 2 MB.": {
    fr: "Audio MP3, WAV, M4A ou OGG, jusqu'à 2 Mo.",
    en: "MP3, WAV, M4A or OGG audio, up to 2 MB.",
  },
  "Tu sonido se subió: ya puedes elegirlo en la lista.": {
    fr: "Ton son a été ajouté : tu peux maintenant le choisir dans la liste.",
    en: "Your sound was uploaded: you can now pick it from the list.",
  },
  "Toca aquí para activar el sonido": {
    fr: "Touche ici pour activer le son",
    en: "Tap here to turn on the sound",
  },
  "Sonido sin activar": {
    fr: "Son non activé",
    en: "Sound not activated",
  },
  "Primero sube tu sonido propio para poder elegirlo.": {
    fr: "Ajoute d'abord ton son personnalisé pour pouvoir le choisir.",
    en: "Upload your custom sound first so you can pick it.",
  },
  "Ese archivo no sirve: sube un audio MP3, WAV, M4A u OGG.": {
    fr: "Ce fichier ne convient pas : ajoute un audio MP3, WAV, M4A ou OGG.",
    en: "That file won't work: upload MP3, WAV, M4A or OGG audio.",
  },
  "No se pudo leer ese archivo de audio. Elige otro.": {
    fr: "Impossible de lire ce fichier audio. Choisis-en un autre.",
    en: "That audio file couldn't be read. Pick another one.",
  },
  "El audio es demasiado grande: usa uno de menos de 2 MB.": {
    fr: "L'audio est trop lourd : utilises-en un de moins de 2 Mo.",
    en: "The audio is too large: use one under 2 MB.",
  },
  "No se pudo cargar el sonido de cocina.": {
    fr: "Impossible de charger le son de la cuisine.",
    en: "The kitchen sound couldn't be loaded.",
  },
});
Object.assign(STRINGS, {
  // Etapa 1 de cocina: botones de sonido con su nombre, conexión,
  // barra de estado, tiempos prometidos y confirmación de recogida.
  "Activar sonido": { fr: "Activer le son", en: "Turn on sound" },
  "Probar sonido": { fr: "Tester le son", en: "Test sound" },
  "Sonido del tablero": { fr: "Son du tableau", en: "Board sound" },
  "El sonido de este aparato ya está activado.": {
    fr: "Le son de cet appareil est déjà activé.",
    en: "This device's sound is already on.",
  },
  "«Probar sonido» suena el aviso elegido tal como suena cuando entra un pedido nuevo.": {
    fr: "« Tester le son » joue l'alerte choisie exactement comme quand une nouvelle commande arrive.",
    en: "“Test sound” plays the chosen alert just like it sounds when a new order comes in.",
  },
  "En línea": { fr: "En ligne", en: "Online" },
  "Sin conexión": { fr: "Hors ligne", en: "Offline" },
  "Sin conexión: los pedidos nuevos no llegarán hasta que vuelva. La app reintenta sola.": {
    fr: "Hors ligne : les nouvelles commandes n'arriveront pas avant le retour de la connexion. L'app réessaie toute seule.",
    en: "Offline: new orders won't arrive until the connection is back. The app keeps retrying on its own.",
  },
  "Recibiendo pedidos": { fr: "Commandes ouvertes", en: "Taking orders" },
  "Pedidos en pausa": { fr: "Commandes en pause", en: "Orders paused" },
  "Etapas de la cocina": { fr: "Étapes de la cuisine", en: "Kitchen stages" },
  "Aceptar y preparar": { fr: "Accepter et préparer", en: "Accept & start" },
  "Marcar listo": { fr: "Marquer prêt", en: "Mark ready" },
  "Confirmar recogida": { fr: "Confirmer la cueillette", en: "Confirm pickup" },
  "¿En cuánto tiempo estará listo?": {
    fr: "Dans combien de temps ce sera prêt ?",
    en: "How long until it's ready?",
  },
  "{n} min": { fr: "{n} min", en: "{n} min" },
  "+{n} min": { fr: "+{n} min", en: "+{n} min" },
  "Listo hacia las {time}": {
    fr: "Prêt vers {time}",
    en: "Ready around {time}",
  },
  "Faltan {n} min": { fr: "Plus que {n} min", en: "{n} min left" },
  "Vencido hace {n} min": {
    fr: "En retard de {n} min",
    en: "{n} min overdue",
  },
  "Agregar {n} minutos al pedido #{id}": {
    fr: "Ajouter {n} minutes à la commande #{id}",
    en: "Add {n} minutes to order #{id}",
  },
  "Escribe el número del pedido tal como se ve en la comanda para confirmar que entregas la bolsa correcta.": {
    fr: "Écris le numéro de la commande tel qu'il apparaît sur le bon pour confirmer que tu remets le bon sac.",
    en: "Type the order number exactly as shown on the ticket to confirm you're handing over the right bag.",
  },
  "Número del pedido": { fr: "Numéro de la commande", en: "Order number" },
  "El número no coincide: revisa la comanda e inténtalo de nuevo.": {
    fr: "Le numéro ne correspond pas : vérifie le bon et réessaie.",
    en: "That number doesn't match: check the ticket and try again.",
  },
  "El número no coincide con el pedido. Revísalo e inténtalo de nuevo.": {
    fr: "Le numéro ne correspond pas à la commande. Vérifie-le et réessaie.",
    en: "That number doesn't match the order. Check it and try again.",
  },
  "Solo se puede dar más tiempo a un pedido en preparación.": {
    fr: "On ne peut ajouter du temps qu'à une commande en préparation.",
    en: "Extra time can only be added to an order in preparation.",
  },
  "Listo hacia las": { fr: "Prêt vers", en: "Ready around" },
  "Comida lista hacia las": {
    fr: "Repas prêt vers",
    en: "Food ready around",
  },
});
Object.assign(STRINGS, {
  "¿Necesitas más tiempo?": {
    fr: "Besoin de plus de temps ?",
    en: "Need more time?",
  },
});
// Etapa 2 de cocina (2026-12-02): «Resolver problema», agotados
// hasta una hora / hasta el cierre, pausa y «Modo ocupado» desde
// cocina, sucursal fija del trabajador, reembolsos del encargado y
// revisión de la bolsa.
Object.assign(STRINGS, {
  "Resolver problema": { fr: "Résoudre un problème", en: "Fix a problem" },
  "Revisión de la bolsa": { fr: "Vérification du sac", en: "Bag check" },
  "Marca cada artículo al meterlo en la bolsa.": {
    fr: "Coche chaque article en le mettant dans le sac.",
    en: "Check each item as you put it in the bag.",
  },
  "Agotado hasta las {hora}": {
    fr: "Épuisé jusqu'à {hora}",
    en: "Sold out until {hora}",
  },
  "Agotado hasta el cierre": {
    fr: "Épuisé jusqu'à la fermeture",
    en: "Sold out until closing",
  },
  "Agotado hasta una hora": {
    fr: "Épuisé jusqu'à une heure précise",
    en: "Sold out until a set time",
  },
  "Se reactiva a las": { fr: "De retour à", en: "Back at" },
  "Marcar agotado": { fr: "Marquer épuisé", en: "Mark sold out" },
  "Sucursal fija de tu cuenta": {
    fr: "Succursale fixe de ton compte",
    en: "Your account's fixed branch",
  },
  "Lo que marques agotado aquí deja de venderse en ESTA sucursal al momento. «Por hoy» se reactiva solo mañana; también puedes agotarlo hasta una hora de hoy o hasta el cierre.": {
    fr: "Ce que tu marques épuisé ici cesse de se vendre dans CETTE succursale aussitôt. « Pour aujourd'hui » revient tout seul demain ; tu peux aussi l'épuiser jusqu'à une heure précise aujourd'hui ou jusqu'à la fermeture.",
    en: "Whatever you mark sold out here stops selling at THIS branch right away. “For today” comes back on its own tomorrow; you can also sell it out until a set time today or until closing.",
  },
  "{name}: agotado hasta el cierre en esta sucursal.": {
    fr: "{name} : épuisé jusqu'à la fermeture dans cette succursale.",
    en: "{name}: sold out until closing at this branch.",
  },
  "{name}: agotado hasta las {hora} en esta sucursal.": {
    fr: "{name} : épuisé jusqu'à {hora} dans cette succursale.",
    en: "{name}: sold out until {hora} at this branch.",
  },
  "Solo el encargado puede reembolsar": {
    fr: "Seul le responsable peut rembourser",
    en: "Only the manager can refund",
  },
  "Reembolsar es solo del encargado: pídele que lo haga desde su sesión.": {
    fr: "Le remboursement est réservé au responsable : demande-lui de le faire depuis sa session.",
    en: "Refunding is the manager's job: ask them to do it from their session.",
  },
  "Solo el encargado puede reembolsar: pide a un administrador que lo haga.": {
    fr: "Seul le responsable peut rembourser : demande à un administrateur de le faire.",
    en: "Only the manager can refund: ask an administrator to do it.",
  },
  "Marcar este platillo como agotado en esta sucursal:": {
    fr: "Marquer ce plat comme épuisé dans cette succursale :",
    en: "Mark this dish as sold out at this branch:",
  },
  "Platillo marcado agotado en esta sucursal.": {
    fr: "Plat marqué épuisé dans cette succursale.",
    en: "Dish marked sold out at this branch.",
  },
  "Pausar pedidos": { fr: "Mettre les commandes en pause", en: "Pause orders" },
  "Reanudar pedidos": { fr: "Reprendre les commandes", en: "Resume orders" },
  "¿Pausar los pedidos nuevos de esta sucursal?": {
    fr: "Mettre en pause les nouvelles commandes de cette succursale ?",
    en: "Pause new orders for this branch?",
  },
  "Sí, pausar": { fr: "Oui, mettre en pause", en: "Yes, pause" },
  "Modo ocupado": { fr: "Mode occupé", en: "Busy mode" },
  activado: { fr: "activé", en: "on" },
  desactivado: { fr: "désactivé", en: "off" },
  "Sucursal fija": { fr: "Succursale fixe", en: "Fixed branch" },
  "Con sucursal fija, su cocina solo opera en esa sucursal.": {
    fr: "Avec une succursale fixe, sa cuisine ne fonctionne que dans cette succursale.",
    en: "With a fixed branch, their kitchen only operates at that branch.",
  },
  "Elige la hora a la que se reactiva.": {
    fr: "Choisis l'heure à laquelle il revient.",
    en: "Pick the time it comes back.",
  },
  "Esa hora ya pasó hoy: elige una hora más tarde o usa «Agotado por hoy».": {
    fr: "Cette heure est déjà passée aujourd'hui : choisis une heure plus tard ou utilise « Épuisé pour aujourd'hui ».",
    en: "That time already passed today: pick a later time or use “Sold out for today”.",
  },
});

Object.assign(STRINGS, {
  // Pedidos históricos de sala (migración 0051): la etiqueta que
  // Cocina y Portal siguen mostrando en un pedido convertido
  // antes de que se retiraran las reservas.
  "{n} personas": { fr: "{n} personnes", en: "{n} people" },
  "Reserva {code}": { fr: "Réservation {code}", en: "Reservation {code}" },
  "Comer aquí": { fr: "À manger sur place", en: "Dine in" },
  "Pagar en sala": { fr: "À payer sur place", en: "Pay at the table" },
  "Listo para servir": { fr: "Prêt à servir", en: "Ready to serve" },
  "Marcar servido": { fr: "Marquer comme servi", en: "Mark served" },
  "Servido": { fr: "Servi", en: "Served" },
  "COMER AQUÍ": { fr: "À MANGER SUR PLACE", en: "DINE IN" },
  "Mesa {table}": { fr: "Table {table}", en: "Table {table}" },
  "Comer aquí · Mesa {table}": {
    fr: "À manger sur place · Table {table}",
    en: "Dine in · Table {table}",
  },
  "Comer aquí, para comer en sala": {
    fr: "À manger sur place, pour manger en salle",
    en: "Dine in, eating in the dining room",
  },
});


// Pulido final (2026-12-04): claves que faltaban en FR/EN —
// textos del cliente (tarjetas de regalo), del cierre mensual
// y errores del servidor que llegaban en español a quien usa
// la app en francés o inglés. Solo se AGREGAN claves: el
// español no cambia en ninguna.
Object.assign(STRINGS, {
  "¡Listo! {name} ya tiene su regalo.": { fr: "C'est fait ! {name} a déjà son cadeau.", en: "Done! {name} has their gift now." },
  "¿Cómo se lo entregamos?": { fr: "Comment on la lui remet ?", en: "How should we deliver it?" },
  "¿De parte de quién?": { fr: "De la part de qui ?", en: "Who is it from?" },
  "¿Te regalaron una? Escribe su código:": { fr: "On t'en a offert une ? Écris son code :", en: "Were you given one? Enter its code:" },
  "«Comer aquí» es solo «Lo antes posible»: la cocina lo prepara en cuanto entra tu pedido.": { fr: "«Sur place», c'est seulement «Le plus tôt possible» : la cuisine le prépare dès que ta commande arrive.", en: "“Eat here” is only “As soon as possible”: the kitchen prepares it as soon as your order comes in." },
  "{n} min": { fr: "{n} min", en: "{n} min" },
  "+ Combo": { fr: "+ Combo", en: "+ Combo" },
  "+{n} min": { fr: "+{n} min", en: "+{n} min" },
  "Al pagar recibes el código para compartirlo tú.": { fr: "En payant, tu reçois le code pour le partager toi-même.", en: "When you pay, you get the code to share it yourself." },
  "Antes de marcar «Entregado», toma la foto de confirmación de la entrega: es la prueba de que el pedido llegó.": { fr: "Avant de marquer «Livré», prends la photo de confirmation de la livraison : c'est la preuve que la commande est arrivée.", en: "Before marking “Delivered”, take the delivery confirmation photo: it's the proof the order arrived." },
  "Cada presentación necesita un nombre distinto.": { fr: "Chaque présentation doit avoir un nom différent.", en: "Each presentation needs a different name." },
  "Canjeada por {name}": { fr: "Échangée par {name}", en: "Redeemed by {name}" },
  "Canjeadas": { fr: "Échangées", en: "Redeemed" },
  "Cargo ligado a su pedido.": { fr: "Frais lié à sa commande.", en: "Charge linked to its order." },
  "Cargo no encontrado.": { fr: "Frais introuvable.", en: "Charge not found." },
  "Cierre aprobado: esa versión queda guardada para siempre.": { fr: "Fermeture approuvée : cette version reste enregistrée pour toujours.", en: "Closing approved: that version is kept forever." },
  "Clave de archivo inválida.": { fr: "Clé de fichier invalide.", en: "Invalid file key." },
  "Combo {variant}": { fr: "Combo {variant}", en: "Combo {variant}" },
  "comisiones": { fr: "commissions", en: "commissions" },
  "Completa la carne de cada taco": { fr: "Complète la viande de chaque taco", en: "Complete the meat for each taco" },
  "Consolidado": { fr: "Consolidé", en: "Consolidated" },
  "Continuar al pago": { fr: "Continuer vers le paiement", en: "Continue to payment" },
  "Continuar": { fr: "Continuer", en: "Continue" },
  "Ahora no": { fr: "Pas maintenant", en: "Not now" },
  "tucorreo@ejemplo.com": { fr: "toncourriel@exemple.com", en: "youremail@example.com" },
  "Crédito por invitar a {name}": { fr: "Crédit pour avoir invité {name}", en: "Credit for inviting {name}" },
  "CSV importado: {created} cargos nuevos, {dup} duplicados ignorados, {linked} ligados a su pedido.": { fr: "CSV importé : {created} nouveaux frais, {dup} doublons ignorés, {linked} liés à leur commande.", en: "CSV imported: {created} new charges, {dup} duplicates ignored, {linked} linked to their order." },
  "Cuenta eliminada por el cliente": { fr: "Compte supprimé par le client", en: "Account deleted by the customer" },
  "Depósito confirmado en el banco.": { fr: "Dépôt confirmé à la banque.", en: "Deposit confirmed at the bank." },
  "Descargar": { fr: "Télécharger", en: "Download" },
  "Descuento de bienvenida · Primer pedido -10%": { fr: "Rabais de bienvenue · Première commande -10 %", en: "Welcome discount · First order -10%" },
  "Distancia de entrega inválida": { fr: "Distance de livraison invalide", en: "Invalid delivery distance" },
  "Ej.: ¡Feliz cumpleaños!": { fr: "Ex. : Joyeux anniversaire !", en: "E.g.: Happy birthday!" },
  "El archivo de ese cierre no está en el almacén.": { fr: "Le fichier de cette fermeture n'est pas dans l'entrepôt.", en: "That closing's file isn't in storage." },
  "El archivo no está en el almacén.": { fr: "Le fichier n'est pas dans l'entrepôt.", en: "The file isn't in storage." },
  "El aviso de «ya llegué» se manda cuando vas en camino con el pedido.": { fr: "L'avis «je suis arrivé» s'envoie quand tu es en route avec la commande.", en: "The “I've arrived” notice is sent when you're on your way with the order." },
  "El cliente aceptó el cambio: {dish} ahora va con {option}.": { fr: "Le client a accepté l'échange : {dish} vient maintenant avec {option}.", en: "The customer accepted the swap: {dish} now comes with {option}." },
  "El cliente ya pidió ayuda o reembolso en esa línea: reembolsa el artículo o habla con él.": { fr: "Le client a déjà demandé de l'aide ou un remboursement sur cette ligne : rembourse l'article ou parle-lui.", en: "The customer already asked for help or a refund on that line: refund the item or talk to them." },
  "El código del cupón solo puede llevar letras, números, guion y guion bajo (3 a 24 caracteres, sin espacios).": { fr: "Le code du coupon ne peut contenir que des lettres, des chiffres, un trait d'union et un trait de soulignement (3 à 24 caractères, sans espaces).", en: "The coupon code can only contain letters, numbers, hyphens and underscores (3 to 24 characters, no spaces)." },
  "El comprador la comparte": { fr: "L'acheteur la partage", en: "The buyer shares it" },
  "El crédito vive en tu cuenta: entra o crea la tuya y la tarjeta se canjea sola.": { fr: "Le crédit vit dans ton compte : connecte-toi ou crée le tien et la carte s'échange toute seule.", en: "The credit lives in your account: sign in or create yours and the card redeems itself." },
  "El formulario de pago todavía está cargando.": { fr: "Le formulaire de paiement est encore en chargement.", en: "The payment form is still loading." },
  "El PDF de ese relevé no está en el almacén.": { fr: "Le PDF de ce relevé n'est pas dans l'entrepôt.", en: "That statement's PDF isn't in storage." },
  "El pedido ya no existe.": { fr: "La commande n'existe plus.", en: "The order no longer exists." },
  "El platillo de la portada ya no está en el menú.": { fr: "Le plat de la couverture n'est plus au menu.", en: "The cover dish is no longer on the menu." },
  "El platillo del banner de oferta ya no está en el menú.": { fr: "Le plat de la bannière d'offre n'est plus au menu.", en: "The offer banner dish is no longer on the menu." },
  "El platillo del banner de portada ya no está en el menú.": { fr: "Le plat de la bannière de couverture n'est plus au menu.", en: "The cover banner dish is no longer on the menu." },
  "El prefijo solo puede llevar letras y números (3 a 10 caracteres, sin espacios).": { fr: "Le préfixe ne peut contenir que des lettres et des chiffres (3 à 10 caractères, sans espaces).", en: "The prefix can only contain letters and numbers (3 to 10 characters, no spaces)." },
  "Elige salsa y bebida": { fr: "Choisis la sauce et la boisson", en: "Choose sauce and drink" },
  "Elige tu carne": { fr: "Choisis ta viande", en: "Choose your meat" },
  "Elige una carne": { fr: "Choisis une viande", en: "Choose a meat" },
  "Elige una fecha válida para el reporte.": { fr: "Choisis une date valide pour le rapport.", en: "Choose a valid date for the report." },
  "Elige una opción de queso": { fr: "Choisis une option de fromage", en: "Choose a cheese option" },
  "Empresa guardada.": { fr: "Entreprise enregistrée.", en: "Company saved." },
  "Empresa no encontrada.": { fr: "Entreprise introuvable.", en: "Company not found." },
  "Entra a tu cuenta para canjearla": { fr: "Connecte-toi à ton compte pour l'échanger", en: "Sign in to your account to redeem it" },
  "Entrega por SMS": { fr: "Envoi par SMS", en: "Sent by SMS" },
  "enviada": { fr: "envoyée", en: "sent" },
  "Error interno.": { fr: "Erreur interne.", en: "Internal error." },
  "Esa dirección está fuera de la zona de entrega (Montréal y alrededores).": { fr: "Cette adresse est hors de la zone de livraison (Montréal et environs).", en: "That address is outside the delivery zone (Montréal and surroundings)." },
  "Esa empresa ya tiene cierres generados: no se puede borrar.": { fr: "Cette entreprise a déjà des fermetures générées : impossible de la supprimer.", en: "That company already has closings generated: it can't be deleted." },
  "Esa hora de recogida ya no está disponible. Elige otra hora o «Lo antes posible».": { fr: "Cette heure de cueillette n'est plus disponible. Choisis une autre heure ou «Le plus tôt possible».", en: "That pickup time is no longer available. Choose another time or “As soon as possible”." },
  "Esa línea no está esperando respuesta del cliente.": { fr: "Cette ligne n'attend pas la réponse du client.", en: "That line isn't waiting for the customer's answer." },
  "Esa línea no está esperando un reembolso.": { fr: "Cette ligne n'attend pas de remboursement.", en: "That line isn't waiting for a refund." },
  "Esa línea no guarda las opciones del cliente.": { fr: "Cette ligne ne garde pas les choix du client.", en: "That line doesn't keep the customer's choices." },
  "Esa línea no tiene un cambio de artículo.": { fr: "Cette ligne n'a pas d'échange d'article.", en: "That line has no item swap." },
  "Esa línea no tiene un cambio en curso.": { fr: "Cette ligne n'a pas d'échange en cours.", en: "That line has no swap in progress." },
  "Esa línea ya está esperando la respuesta del cliente.": { fr: "Cette ligne attend déjà la réponse du client.", en: "That line is already waiting for the customer's answer." },
  "Esa línea ya se reembolsó.": { fr: "Cette ligne a déjà été remboursée.", en: "That line was already refunded." },
  "Esa opción no es parte de este platillo.": { fr: "Cette option ne fait pas partie de ce plat.", en: "That option isn't part of this dish." },
  "Esa opción no es parte de la línea.": { fr: "Cette option ne fait pas partie de la ligne.", en: "That option isn't part of the line." },
  "Esa opinión ya no existe.": { fr: "Cet avis n'existe plus.", en: "That review no longer exists." },
  "Esa portada ya no existe.": { fr: "Cette couverture n'existe plus.", en: "That cover no longer exists." },
  "Esa presentación no es parte de este platillo.": { fr: "Cette présentation ne fait pas partie de ce plat.", en: "That presentation isn't part of this dish." },
  "Esa propina no es una opción válida.": { fr: "Ce pourboire n'est pas une option valide.", en: "That tip isn't a valid option." },
  "Esa sucursal no existe.": { fr: "Cette succursale n'existe pas.", en: "That branch doesn't exist." },
  "Esa sucursal no pertenece a la empresa elegida.": { fr: "Cette succursale n'appartient pas à l'entreprise choisie.", en: "That branch doesn't belong to the chosen company." },
  "Esa tarjeta no tiene un cargo de Stripe que reembolsar.": { fr: "Cette carte n'a pas de frais Stripe à rembourser.", en: "That card has no Stripe charge to refund." },
  "Escribe al menos un correo.": { fr: "Écris au moins un courriel.", en: "Enter at least one email." },
  "Escribe el código de tu tarjeta:": { fr: "Écris le code de ta carte :", en: "Enter your card code:" },
  "Escribe el código del pedido.": { fr: "Écris le code de la commande.", en: "Enter the order code." },
  "Escribe la dirección de entrega completa (número y calle).": { fr: "Écris l'adresse de livraison complète (numéro et rue).", en: "Enter the full delivery address (number and street)." },
  "Escribe un código postal válido (ej. H1X 1S9).": { fr: "Écris un code postal valide (ex. H1X 1S9).", en: "Enter a valid postal code (e.g. H1X 1S9)." },
  "Ese cambio ya no está esperando respuesta.": { fr: "Cet échange n'attend plus de réponse.", en: "That swap is no longer waiting for an answer." },
  "Ese cambio ya se está procesando.": { fr: "Cet échange est déjà en cours de traitement.", en: "That swap is already being processed." },
  "Ese cupón ya no existe.": { fr: "Ce coupon n'existe plus.", en: "That coupon no longer exists." },
  "Ese lote ya no existe.": { fr: "Ce lot n'existe plus.", en: "That batch no longer exists." },
  "Ese pedido está cancelado.": { fr: "Cette commande est annulée.", en: "That order is cancelled." },
  "Ese pedido ya no existe.": { fr: "Cette commande n'existe plus.", en: "That order no longer exists." },
  "Ese platillo ya no está en el menú.": { fr: "Ce plat n'est plus au menu.", en: "That dish is no longer on the menu." },
  "Ese reembolso ya se está procesando.": { fr: "Ce remboursement est déjà en cours de traitement.", en: "That refund is already being processed." },
  "Ese registro no trae archivo adjunto.": { fr: "Cette entrée n'a pas de fichier joint.", en: "That entry has no attached file." },
  "Ese repartidor está desactivado. Actívalo en Portal → Repartidores o elige a otro.": { fr: "Ce livreur est désactivé. Active-le dans Portail → Livreurs ou choisis-en un autre.", en: "That courier is deactivated. Activate them in Portal → Couriers or choose another." },
  "Ese repartidor ya no está en la lista.": { fr: "Ce livreur n'est plus dans la liste.", en: "That courier is no longer on the list." },
  "Ese teléfono no sirve para la prueba: escribe un número válido con su código de país (ej. +1 514 555 1234).": { fr: "Ce numéro ne convient pas pour le test : écris un numéro valide avec son indicatif de pays (ex. +1 514 555 1234).", en: "That phone doesn't work for the test: enter a valid number with its country code (e.g. +1 514 555 1234)." },
  "Esta entrega es exprés: la recoge un repartidor externo y no se puede tomar desde el portal del repartidor.": { fr: "Cette livraison est express : un livreur externe la ramasse et elle ne peut pas être prise depuis le portail du livreur.", en: "This delivery is express: an external courier picks it up and it can't be taken from the courier portal." },
  "Esta entrega es exprés: la recoge un repartidor externo, no se le asigna un repartidor propio.": { fr: "Cette livraison est express : un livreur externe la ramasse, on ne lui assigne pas de livreur maison.", en: "This delivery is express: an external courier picks it up; no in-house courier is assigned." },
  "Esta entrega no está asignada a ti.": { fr: "Cette livraison ne t'est pas assignée.", en: "This delivery isn't assigned to you." },
  "Esta entrega ya no está disponible para tomar. Actualiza la lista.": { fr: "Cette livraison n'est plus disponible à prendre. Actualise la liste.", en: "This delivery is no longer available to take. Refresh the list." },
  "Esta entrega ya salió con su repartidor y no se puede reasignar.": { fr: "Cette livraison est déjà partie avec son livreur et ne peut pas être réassignée.", en: "This delivery already left with its courier and can't be reassigned." },
  "Esta sucursal está fuera de su horario ahora (hoy abre {open}–{close}) y no puede preparar tu entrega. Elige otra sucursal o vuelve dentro del horario.": { fr: "Cette succursale est hors de ses heures en ce moment (aujourd'hui elle ouvre {open}–{close}) et ne peut pas préparer ta livraison. Choisis une autre succursale ou reviens pendant les heures d'ouverture.", en: "This branch is outside its hours right now (today it opens {open}–{close}) and can't prepare your delivery. Choose another branch or come back during opening hours." },
  "Esta sucursal está fuera de su horario ahora (hoy abre {open}–{close}). Elige una hora de recogida dentro del horario.": { fr: "Cette succursale est hors de ses heures en ce moment (aujourd'hui elle ouvre {open}–{close}). Choisis une heure de cueillette dans les heures d'ouverture.", en: "This branch is outside its hours right now (today it opens {open}–{close}). Choose a pickup time within opening hours." },
  "Esta tarjeta todavía se está activando. Vuelve en unos minutos con el mismo enlace.": { fr: "Cette carte est encore en cours d'activation. Reviens dans quelques minutes avec le même lien.", en: "This card is still being activated. Come back in a few minutes with the same link." },
  "Estamos confirmando tu pago. Si ya pagaste, toca «Revisar de nuevo» en un momento.": { fr: "Nous confirmons ton paiement. Si tu as déjà payé, touche «Vérifier à nouveau» dans un moment.", en: "We're confirming your payment. If you already paid, tap “Check again” in a moment." },
  "Este cambio no tiene alternativas ofrecidas.": { fr: "Cet échange n'a pas d'alternatives offertes.", en: "This swap has no alternatives offered." },
  "Este paso ya pasó. Actualiza tus entregas para ver el estado actual.": { fr: "Cette étape est déjà passée. Actualise tes livraisons pour voir l'état actuel.", en: "This step already passed. Refresh your deliveries to see the current state." },
  "Este pedido no está en preparación. Actualiza la cocina.": { fr: "Cette commande n'est pas en préparation. Actualise la cuisine.", en: "This order isn't in preparation. Refresh the kitchen." },
  "Este pedido ya fue aceptado. Actualiza la cocina.": { fr: "Cette commande a déjà été acceptée. Actualise la cuisine.", en: "This order was already accepted. Refresh the kitchen." },
  "Este platillo es del menú original: ocúltalo con el interruptor de «Disponible» en vez de eliminarlo.": { fr: "Ce plat fait partie du menu d'origine : cache-le avec l'interrupteur «Disponible» au lieu de le supprimer.", en: "This dish is from the original menu: hide it with the “Available” switch instead of deleting it." },
  "Este repartidor está desactivado y no puede tomar entregas. El dueño puede activarlo en el Portal.": { fr: "Ce livreur est désactivé et ne peut pas prendre de livraisons. Le propriétaire peut l'activer dans le Portail.", en: "This courier is deactivated and can't take deliveries. The owner can activate them in the Portal." },
  "Excel": { fr: "Excel", en: "Excel" },
  "Factura de Uber guardada.": { fr: "Facture Uber enregistrée.", en: "Uber invoice saved." },
  "Factura guardada, pero quedó marcada «à réviser».": { fr: "Facture enregistrée, mais marquée «à réviser».", en: "Invoice saved, but flagged as “à réviser”." },
  "Factura no encontrada.": { fr: "Facture introuvable.", en: "Invoice not found." },
  "Falta la variable de entorno APP_URL.": { fr: "La variable d'environnement APP_URL est manquante.", en: "The APP_URL environment variable is missing." },
  "Fecha inválida para el reporte.": { fr: "Date invalide pour le rapport.", en: "Invalid date for the report." },
  "Google Places no respondió.": { fr: "Google Places n'a pas répondu.", en: "Google Places didn't respond." },
  "Hay un correo que no se ve válido: {email}": { fr: "Un courriel ne semble pas valide : {email}", en: "One email doesn't look valid: {email}" },
  "Inicia sesión como personal de cocina para hacer esto.": { fr: "Connecte-toi comme personnel de cuisine pour faire ça.", en: "Sign in as kitchen staff to do this." },
  "Inicia sesión como personal para hacer esto.": { fr: "Connecte-toi comme membre du personnel pour faire ça.", en: "Sign in as staff to do this." },
  "Inicia sesión como repartidor para hacer esto.": { fr: "Connecte-toi comme livreur pour faire ça.", en: "Sign in as a courier to do this." },
  "Ir al menú": { fr: "Aller au menu", en: "Go to the menu" },
  "La base de datos no está abierta.": { fr: "La base de données n'est pas ouverte.", en: "The database isn't open." },
  "La cuenta de Stripe no está conectada.": { fr: "Le compte Stripe n'est pas connecté.", en: "The Stripe account isn't connected." },
  "La entrega a domicilio se paga solo con tarjeta en línea. Elige «Tarjeta en línea» para completar tu pedido.": { fr: "La livraison à domicile se paie uniquement par carte en ligne. Choisis «Carte en ligne» pour terminer ta commande.", en: "Home delivery is paid online by card only. Choose “Online card” to complete your order." },
  "La etapa ya cambió. Actualiza la cocina.": { fr: "L'étape a déjà changé. Actualise la cuisine.", en: "The stage already changed. Refresh the kitchen." },
  "La fecha de fin del cupón debe ser después de la de inicio.": { fr: "La date de fin du coupon doit être après celle de début.", en: "The coupon end date must be after the start date." },
  "La fecha de fin del lote debe ser después de la de inicio.": { fr: "La date de fin du lot doit être après celle de début.", en: "The batch end date must be after the start date." },
  "La foto de confirmación se toma al llegar al domicilio, cuando la entrega va en camino.": { fr: "La photo de confirmation se prend à l'arrivée à l'adresse, pendant que la livraison est en route.", en: "The confirmation photo is taken when you arrive at the address, while the delivery is on its way." },
  "La foto es demasiado grande: usa una de menos de 4 MB.": { fr: "La photo est trop grande : utilises-en une de moins de 4 Mo.", en: "The photo is too large: use one under 4 MB." },
  "La primera alternativa ya no está disponible: ofrece el cambio de nuevo.": { fr: "La première alternative n'est plus disponible : propose l'échange à nouveau.", en: "The first alternative is no longer available: offer the swap again." },
  "La ubicación solo se comparte mientras la entrega va en camino.": { fr: "La position n'est partagée que pendant que la livraison est en route.", en: "The location is only shared while the delivery is on its way." },
  "Las portadas cambiaron: vuelve a cargar la lista e inténtalo de nuevo.": { fr: "Les couvertures ont changé : recharge la liste et réessaie.", en: "The covers changed: reload the list and try again." },
  "Las presentaciones de este platillo no se cambian desde el portal; solo sus precios.": { fr: "Les présentations de ce plat ne se changent pas depuis le portail ; seulement leurs prix.", en: "This dish's presentations aren't changed from the portal; only their prices." },
  "Las tarjetas de Crédito Mariachi que los clientes han regalado: su estado, los totales y la anulación con reembolso de las que nadie ha canjeado": { fr: "Les cartes de Crédito Mariachi offertes par les clients : leur état, les totaux et l'annulation avec remboursement de celles que personne n'a échangées", en: "The Crédito Mariachi cards customers have given: their status, the totals, and voiding with a refund for the ones nobody has redeemed" },
  "Le llega por SMS en cuanto se confirme el pago.": { fr: "Elle lui arrive par SMS dès que le paiement est confirmé.", en: "They get it by SMS as soon as the payment is confirmed." },
  "Listos para recoger": { fr: "Prêts à récupérer", en: "Ready for pickup" },
  "llegada": { fr: "arrivée", en: "arrival" },
  "Los platillos elegidos ya no están en el menú: vuelve a elegirlos.": { fr: "Les plats choisis ne sont plus au menu : choisis-les à nouveau.", en: "The chosen dishes are no longer on the menu: choose them again." },
  "Mándale crédito a quien quieras: paga en línea y le llega al instante.": { fr: "Envoie du crédit à qui tu veux : paie en ligne et il le reçoit instantanément.", en: "Send credit to anyone you want: pay online and they get it instantly." },
  "Marketing": { fr: "Marketing", en: "Marketing" },
  "Mensaje": { fr: "Message", en: "Message" },
  "Monto $": { fr: "Montant $", en: "Amount $" },
  "No encontramos esa dirección. Escríbela con número, calle y código postal.": { fr: "Nous n'avons pas trouvé cette adresse. Écris-la avec le numéro, la rue et le code postal.", en: "We couldn't find that address. Write it with number, street and postal code." },
  "No encontramos ese cierre.": { fr: "Nous n'avons pas trouvé cette fermeture.", en: "We couldn't find that closing." },
  "No encontramos ese relevé.": { fr: "Nous n'avons pas trouvé ce relevé.", en: "We couldn't find that statement." },
  "No pudimos confirmar el envío del SMS. Compártele el enlace tú mismo para que no se pierda:": { fr: "Nous n'avons pas pu confirmer l'envoi du SMS. Partage-lui le lien toi-même pour qu'il ne se perde pas :", en: "We couldn't confirm the SMS was sent. Share the link yourself so it isn't lost:" },
  "No puedes apagar la última opción de «{group}» en esta sucursal: apaga el platillo completo en esta sucursal si ya no se vende ahí.": { fr: "Tu ne peux pas éteindre la dernière option de «{group}» dans cette succursale : éteins le plat complet dans cette succursale s'il ne s'y vend plus.", en: "You can't turn off the last option of “{group}” at this branch: turn off the whole dish at this branch if it no longer sells there." },
  "No puedes apagar la última opción de «{group}» en esta sucursal: apaga el platillo completo si ya no se vende ahí.": { fr: "Tu ne peux pas éteindre la dernière option de «{group}» dans cette succursale : éteins le plat complet s'il ne s'y vend plus.", en: "You can't turn off the last option of “{group}” at this branch: turn off the whole dish if it no longer sells there." },
  "No se encontró el cobro de este pedido en Stripe.": { fr: "Le paiement de cette commande est introuvable dans Stripe.", en: "This order's charge wasn't found in Stripe." },
  "No se encontró un pedido con ese código.": { fr: "Aucune commande trouvée avec ce code.", en: "No order was found with that code." },
  "No se pudieron generar suficientes códigos únicos. Inténtalo de nuevo.": { fr: "Impossible de générer assez de codes uniques. Réessaie.", en: "Not enough unique codes could be generated. Try again." },
  "No se pudo abrir la página segura de pago.": { fr: "Impossible d'ouvrir la page de paiement sécurisée.", en: "The secure payment page couldn't be opened." },
  "No se pudo agregar al repartidor.": { fr: "Impossible d'ajouter le livreur.", en: "The courier couldn't be added." },
  "No se pudo anular la tarjeta.": { fr: "Impossible d'annuler la carte.", en: "The card couldn't be voided." },
  "No se pudo aprobar el cierre.": { fr: "Impossible d'approuver la fermeture.", en: "The closing couldn't be approved." },
  "No se pudo asignar la entrega. Actualiza el tablero y vuelve a intentarlo.": { fr: "Impossible d'assigner la livraison. Actualise le tableau et réessaie.", en: "The delivery couldn't be assigned. Refresh the board and try again." },
  "No se pudo borrar el registro.": { fr: "Impossible de supprimer l'entrée.", en: "The entry couldn't be deleted." },
  "No se pudo borrar la empresa.": { fr: "Impossible de supprimer l'entreprise.", en: "The company couldn't be deleted." },
  "No se pudo buscar la dirección de entrega. Revisa la dirección e inténtalo de nuevo.": { fr: "Impossible de chercher l'adresse de livraison. Vérifie l'adresse et réessaie.", en: "The delivery address couldn't be looked up. Check the address and try again." },
  "No se pudo cambiar la portada.": { fr: "Impossible de changer la couverture.", en: "The cover couldn't be changed." },
  "No se pudo canjear la tarjeta.": { fr: "Impossible d'échanger la carte.", en: "The card couldn't be redeemed." },
  "No se pudo confirmar el depósito.": { fr: "Impossible de confirmer le dépôt.", en: "The deposit couldn't be confirmed." },
  "No se pudo crear el cupón.": { fr: "Impossible de créer le coupon.", en: "The coupon couldn't be created." },
  "No se pudo crear el usuario.": { fr: "Impossible de créer l'utilisateur.", en: "The user couldn't be created." },
  "No se pudo crear la empresa.": { fr: "Impossible de créer l'entreprise.", en: "The company couldn't be created." },
  "No se pudo crear la portada.": { fr: "Impossible de créer la couverture.", en: "The cover couldn't be created." },
  "No se pudo crear la tarjeta de regalo.": { fr: "Impossible de créer la carte-cadeau.", en: "The gift card couldn't be created." },
  "No se pudo crear tu cuenta.": { fr: "Impossible de créer ton compte.", en: "Your account couldn't be created." },
  "No se pudo descargar el archivo.": { fr: "Impossible de télécharger le fichier.", en: "The file couldn't be downloaded." },
  "No se pudo descargar el comprobante.": { fr: "Impossible de télécharger le justificatif.", en: "The receipt couldn't be downloaded." },
  "No se pudo eliminar la portada.": { fr: "Impossible de supprimer la couverture.", en: "The cover couldn't be deleted." },
  "No se pudo generar el cierre.": { fr: "Impossible de générer la fermeture.", en: "The closing couldn't be generated." },
  "No se pudo generar el Excel.": { fr: "Impossible de générer le fichier Excel.", en: "The Excel file couldn't be generated." },
  "No se pudo generar el PDF de las tarjetas. Inténtalo de nuevo.": { fr: "Impossible de générer le PDF des cartes. Réessaie.", en: "The cards PDF couldn't be generated. Try again." },
  "No se pudo generar el PDF del relevé mensual.": { fr: "Impossible de générer le PDF du relevé mensuel.", en: "The monthly statement PDF couldn't be generated." },
  "No se pudo generar el PDF del relevé. Inténtalo de nuevo.": { fr: "Impossible de générer le PDF du relevé. Réessaie.", en: "The statement PDF couldn't be generated. Try again." },
  "No se pudo generar el PDF del reporte. Inténtalo de nuevo.": { fr: "Impossible de générer le PDF du rapport. Réessaie.", en: "The report PDF couldn't be generated. Try again." },
  "No se pudo generar el PDF.": { fr: "Impossible de générer le PDF.", en: "The PDF couldn't be generated." },
  "No se pudo generar un código de pedido único.": { fr: "Impossible de générer un code de commande unique.", en: "A unique order code couldn't be generated." },
  "No se pudo guardar el cambio.": { fr: "Impossible d'enregistrer le changement.", en: "The change couldn't be saved." },
  "No se pudo guardar el cierre.": { fr: "Impossible d'enregistrer la fermeture.", en: "The closing couldn't be saved." },
  "No se pudo guardar el cupón.": { fr: "Impossible d'enregistrer le coupon.", en: "The coupon couldn't be saved." },
  "No se pudo guardar el lote.": { fr: "Impossible d'enregistrer le lot.", en: "The batch couldn't be saved." },
  "No se pudo guardar el pedido.": { fr: "Impossible d'enregistrer la commande.", en: "The order couldn't be saved." },
  "No se pudo guardar el platillo.": { fr: "Impossible d'enregistrer le plat.", en: "The dish couldn't be saved." },
  "No se pudo guardar el relevé mensual.": { fr: "Impossible d'enregistrer le relevé mensuel.", en: "The monthly statement couldn't be saved." },
  "No se pudo guardar la empresa.": { fr: "Impossible d'enregistrer l'entreprise.", en: "The company couldn't be saved." },
  "No se pudo guardar la factura.": { fr: "Impossible d'enregistrer la facture.", en: "The invoice couldn't be saved." },
  "No se pudo guardar la foto.": { fr: "Impossible d'enregistrer la photo.", en: "The photo couldn't be saved." },
  "No se pudo guardar tu opinión. Inténtalo de nuevo.": { fr: "Impossible d'enregistrer ton avis. Réessaie.", en: "Your review couldn't be saved. Try again." },
  "No se pudo guardar.": { fr: "Impossible d'enregistrer.", en: "It couldn't be saved." },
  "No se pudo importar el CSV.": { fr: "Impossible d'importer le CSV.", en: "The CSV couldn't be imported." },
  "No se pudo leer esa imagen. Toma la foto de nuevo.": { fr: "Impossible de lire cette image. Reprends la photo.", en: "That image couldn't be read. Take the photo again." },
  "No se pudo leer ningún cargo del CSV: revisa que traiga encabezados y montos.": { fr: "Aucun frais n'a pu être lu du CSV : vérifie qu'il contient des en-têtes et des montants.", en: "No charge could be read from the CSV: check that it has headers and amounts." },
  "No se pudo ligar el cargo.": { fr: "Impossible de lier le frais.", en: "The charge couldn't be linked." },
  "No se pudo preparar el Excel. Inténtalo de nuevo.": { fr: "Impossible de préparer le fichier Excel. Réessaie.", en: "The Excel file couldn't be prepared. Try again." },
  "No se pudo reenviar el SMS. Inténtalo de nuevo.": { fr: "Impossible de renvoyer le SMS. Réessaie.", en: "The SMS couldn't be resent. Try again." },
  "No se pudo registrar la nómina.": { fr: "Impossible d'enregistrer la paie.", en: "The payroll entry couldn't be recorded." },
  "No se pudo reordenar las portadas.": { fr: "Impossible de réordonner les couvertures.", en: "The covers couldn't be reordered." },
  "Nómina de reparto registrada.": { fr: "Paie de livraison enregistrée.", en: "Delivery payroll recorded." },
  "Opción inválida": { fr: "Option invalide", en: "Invalid option" },
  "Operación de Stripe no soportada: {op}": { fr: "Opération Stripe non prise en charge : {op}", en: "Unsupported Stripe operation: {op}" },
  "Otro repartidor ya tomó esta entrega.": { fr: "Un autre livreur a déjà pris cette livraison.", en: "Another courier already took this delivery." },
  "Para encender los avisos SMS falta la conexión completa: Account SID, Auth Token y tu número de Twilio. Guárdalos primero y luego enciende los avisos.": { fr: "Pour allumer les avis SMS, il faut la connexion complète : Account SID, Auth Token et ton numéro Twilio. Enregistre-les d'abord, puis allume les avis.", en: "To turn on SMS notices the full connection is needed: Account SID, Auth Token and your Twilio number. Save them first, then turn on the notices." },
  "PDF": { fr: "PDF", en: "PDF" },
  "Pedido no encontrado.": { fr: "Commande introuvable.", en: "Order not found." },
  "pedidos": { fr: "commandes", en: "orders" },
  "Primero guarda la conexión completa (Account SID, Auth Token y número de Twilio) y luego manda la prueba.": { fr: "Enregistre d'abord la connexion complète (Account SID, Auth Token et numéro Twilio), puis envoie le test.", en: "First save the full connection (Account SID, Auth Token and Twilio number), then send the test." },
  "Primero marca «Llegué al restaurante».": { fr: "Touche d'abord «Je suis arrivé au restaurant».", en: "First tap “I arrived at the restaurant”." },
  "Propina inválida": { fr: "Pourboire invalide", en: "Invalid tip" },
  "Regalar crédito": { fr: "Offrir du crédit", en: "Gift credit" },
  "Registro de paie no encontrado.": { fr: "Entrée de paie introuvable.", en: "Payroll entry not found." },
  "Revisa el Account SID: empieza con «AC» y tiene 34 caracteres. Cópialo tal cual de la consola de Twilio (Console Dashboard).": { fr: "Vérifie le Account SID : il commence par «AC» et compte 34 caractères. Copie-le tel quel depuis la console Twilio (Console Dashboard).", en: "Check the Account SID: it starts with “AC” and has 34 characters. Copy it exactly from the Twilio console (Console Dashboard)." },
  "Revisa el horario: en cada día abierto, la hora de cierre debe ser después de la de apertura.": { fr: "Vérifie l'horaire : chaque jour ouvert, l'heure de fermeture doit être après celle d'ouverture.", en: "Check the schedule: on each open day, the closing time must be after the opening time." },
  "Revisa el número de Twilio: es el número que compraste en Twilio, con código de país (ej. +1 514 555 1234).": { fr: "Vérifie le numéro Twilio : c'est le numéro que tu as acheté chez Twilio, avec l'indicatif du pays (ex. +1 514 555 1234).", en: "Check the Twilio number: it's the number you bought on Twilio, with the country code (e.g. +1 514 555 1234)." },
  "Revisa el teléfono: parece que le faltan dígitos.": { fr: "Vérifie le numéro de téléphone : il semble manquer des chiffres.", en: "Check the phone number: it looks like digits are missing." },
  "Revisa las fechas de vigencia del cupón.": { fr: "Vérifie les dates de validité du coupon.", en: "Check the coupon validity dates." },
  "Revisa las fechas de vigencia del lote.": { fr: "Vérifie les dates de validité du lot.", en: "Check the batch validity dates." },
  "Se devuelve el pago completo a la tarjeta del comprador y la tarjeta deja de servir.": { fr: "Le paiement complet est remboursé sur la carte de l'acheteur et la carte cesse de fonctionner.", en: "The full payment goes back to the buyer's card and the card stops working." },
  "Se guardaron {n} versiones del cierre.": { fr: "{n} versions de la fermeture ont été enregistrées.", en: "{n} closing versions were saved." },
  "Se sumaron {amount} a tu Crédito Mariachi.": { fr: "{amount} ont été ajoutés à ton Crédito Mariachi.", en: "{amount} were added to your Crédito Mariachi." },
  "Selección de preparación inválida": { fr: "Sélection de préparation invalide", en: "Invalid preparation selection" },
  "Sí, anular y reembolsar": { fr: "Oui, annuler et rembourser", en: "Yes, void and refund" },
  "SMS reenviado a {name}.": { fr: "SMS renvoyé à {name}.", en: "SMS resent to {name}." },
  "Solo los pedidos de entrega a domicilio llevan repartidor.": { fr: "Seules les commandes en livraison à domicile ont un livreur.", en: "Only home-delivery orders have a courier." },
  "Solo puedes marcar «Entregado» cuando ya recogiste el pedido y vas en camino.": { fr: "Tu peux marquer «Livré» seulement quand tu as ramassé la commande et que tu es en route.", en: "You can only mark “Delivered” once you've picked up the order and are on your way." },
  "Stripe no devolvió el cliente.": { fr: "Stripe n'a pas retourné le client.", en: "Stripe didn't return the customer." },
  "Stripe no devolvió el cobro.": { fr: "Stripe n'a pas retourné le paiement.", en: "Stripe didn't return the charge." },
  "Stripe no devolvió el cupón.": { fr: "Stripe n'a pas retourné le coupon.", en: "Stripe didn't return the coupon." },
  "Stripe no devolvió el pago.": { fr: "Stripe n'a pas retourné le paiement.", en: "Stripe didn't return the payment." },
  "Stripe no devolvió el reembolso.": { fr: "Stripe n'a pas retourné le remboursement.", en: "Stripe didn't return the refund." },
  "Stripe no devolvió la página de pago.": { fr: "Stripe n'a pas retourné la page de paiement.", en: "Stripe didn't return the payment page." },
  "Stripe no devolvió la página para guardar la tarjeta.": { fr: "Stripe n'a pas retourné la page pour enregistrer la carte.", en: "Stripe didn't return the card-saving page." },
  "Stripe no respondió. Inténtalo de nuevo.": { fr: "Stripe n'a pas répondu. Réessaie.", en: "Stripe didn't respond. Try again." },
  "Tarjeta anulada y pago reembolsado al comprador.": { fr: "Carte annulée et paiement remboursé à l'acheteur.", en: "Card voided and payment refunded to the buyer." },
  "Tarjeta de regalo": { fr: "Carte-cadeau", en: "Gift card" },
  "Tarjeta de regalo de {amount} para {name}": { fr: "Carte-cadeau de {amount} pour {name}", en: "Gift card of {amount} for {name}" },
  "Tarjeta de regalo de {buyer}": { fr: "Carte-cadeau de {buyer}", en: "Gift card from {buyer}" },
  "Taxes $": { fr: "Taxes $", en: "Taxes $" },
  "Todavía no pasan los 10 minutos de espera de este cambio.": { fr: "Les 10 minutes d'attente de cet échange ne sont pas encore écoulées.", en: "The 10-minute wait for this swap hasn't passed yet." },
  "Todavía no recibes este pedido: podrás calificarlo y reportar cómo llegó en cuanto lo tengas.": { fr: "Tu n'as pas encore reçu cette commande : tu pourras la noter et signaler comment elle est arrivée dès que tu l'auras.", en: "You haven't received this order yet: you'll be able to rate it and report how it arrived as soon as you have it." },
  "Todavía no se puede asignar repartidor: la entrega a domicilio solo sale cuando el pago con tarjeta está confirmado.": { fr: "Tu ne peux pas encore assigner de livreur : la livraison à domicile ne part que lorsque le paiement par carte est confirmé.", en: "You can't assign a courier yet: home delivery only leaves once the card payment is confirmed." },
  "Total": { fr: "Total", en: "Total" },
  "Total $": { fr: "Total $", en: "Total $" },
  "Tu cuenta de cocina es de {mine}: no puedes operar en {other}. Pide al encargado que te cambie de sucursal si es un error.": { fr: "Ton compte de cuisine est celui de {mine} : tu ne peux pas opérer à {other}. Demande au responsable de changer ta succursale si c'est une erreur.", en: "Your kitchen account belongs to {mine}: you can't work in {other}. Ask the manager to switch your branch if this is a mistake." },
  "Tu cuenta guarda tus datos, tus direcciones y tu historial; tus pedidos se llenan solos.": { fr: "Ton compte garde tes données, tes adresses et ton historique ; tes commandes se remplissent toutes seules.", en: "Your account keeps your details, your addresses and your history; your orders fill themselves in." },
  "Tu nombre (opcional)": { fr: "Ton nom (optionnel)", en: "Your name (optional)" },
  "Tu saldo ahora es {balance}.": { fr: "Ton solde est maintenant de {balance}.", en: "Your balance is now {balance}." },
  "Volver a mi crédito": { fr: "Retour à mon crédit", en: "Back to my credit" },
  "Volver al menú": { fr: "Retour au menu", en: "Back to the menu" },
  "Ya existe otro cupón con el código «{code}».": { fr: "Un autre coupon avec le code «{code}» existe déjà.", en: "Another coupon with the code “{code}” already exists." },
  "Ya existe un cupón con el código «{code}». Edítalo o usa otro código.": { fr: "Un coupon avec le code «{code}» existe déjà. Modifie-le ou utilise un autre code.", en: "A coupon with the code “{code}” already exists. Edit it or use another code." },
  "Ya existe una factura con esa referencia: no se duplica.": { fr: "Une facture avec cette référence existe déjà : elle ne sera pas dupliquée.", en: "An invoice with that reference already exists: it won't be duplicated." },
  "Ya existe una versión aprobada de este cierre: indica el motivo del ajuste para generar una nueva versión.": { fr: "Une version approuvée de cette fermeture existe déjà : indique le motif de l'ajustement pour générer une nouvelle version.", en: "An approved version of this closing already exists: give the reason for the adjustment to generate a new version." },
  "Ya no quedan códigos sin usar en este lote: no hay tarjetas por imprimir.": { fr: "Il ne reste plus de codes inutilisés dans ce lot : il n'y a pas de cartes à imprimer.", en: "There are no unused codes left in this batch: there are no cards to print." },
});

// ---------- Salsa de las Enchiladas y fotos por opción (0057) ----------

Object.assign(MENU_TEXT, {
  Salsa: { fr: "Sauce", en: "Sauce" },
  Rojas: { fr: "Rouges", en: "Red" },
  Verdes: { fr: "Vertes", en: "Green" },
});

Object.assign(STRINGS, {
  "Fotos por opción": { fr: "Photos par option", en: "Photos per option" },
  "Cada opción de un grupo puede llevar su propia foto: al elegirla en la ficha, el cliente ve esa foto en vez de la del platillo.": {
    fr: "Chaque option d'un groupe peut avoir sa propre photo : quand le client la choisit dans la fiche, il voit cette photo au lieu de celle du plat.",
    en: "Each option in a group can carry its own photo: when the customer picks it in the dish sheet, they see that photo instead of the dish's.",
  },
  "Foto propia de esta opción.": { fr: "Photo propre à cette option.", en: "This option's own photo." },
  "Elegir la foto de la opción {label}": {
    fr: "Choisir la photo de l'option {label}",
    en: "Choose the photo for the {label} option",
  },
  "Foto de la opción «{label}» actualizada: ya es la que ven los clientes al elegirla.": {
    fr: "Photo de l'option «{label}» mise à jour : c'est celle que les clients voient quand ils la choisissent.",
    en: "Photo for the “{label}” option updated: it's the one customers now see when they pick it.",
  },
  "Foto de la opción «{label}» quitada: esa opción vuelve a la foto del platillo.": {
    fr: "Photo de l'option «{label}» retirée : cette option revient à la photo du plat.",
    en: "Photo for the “{label}” option removed: that option goes back to the dish's photo.",
  },
  "No se pudo eliminar el platillo. Inténtalo de nuevo.": {
    fr: "Impossible de supprimer le plat. Réessaie.",
    en: "The dish couldn't be deleted. Try again.",
  },
});

// Registro completo («Crear cuenta», 2026-12-05): la pantalla que
// registra datos, verificación, dirección y tarjeta opcional de
// una vez. Todas sus frases nuevas, en los tres idiomas.
Object.assign(STRINGS, {
  "Paso {step} de {total}": {
    fr: "Étape {step} sur {total}",
    en: "Step {step} of {total}",
  },
  "Verificación": { fr: "Vérification", en: "Verification" },
  "Tu tarjeta": { fr: "Ta carte", en: "Your card" },
  "Ciudad": { fr: "Ville", en: "City" },
  "Regístrate una sola vez con todo: tus datos, tu dirección y, si quieres, tu tarjeta. Después tus pedidos se llenan solos.": {
    fr: "Inscris-toi une seule fois avec tout : tes infos, ton adresse et, si tu veux, ta carte. Ensuite, tes commandes se remplissent toutes seules.",
    en: "Sign up once with everything: your details, your address and, if you like, your card. After that, your orders fill themselves in.",
  },
  "Revisa tu correo: parece incompleto.": {
    fr: "Vérifie ton courriel : il semble incomplet.",
    en: "Check your email: it looks incomplete.",
  },
  "Revisa tu teléfono: elige tu país y escribe tu número.": {
    fr: "Vérifie ton téléphone : choisis ton pays et écris ton numéro.",
    en: "Check your phone: pick your country and enter your number.",
  },
  "La guardamos como tu dirección predeterminada: cuando pidas a domicilio, el pago la llena sola.": {
    fr: "On l'enregistre comme ton adresse par défaut : quand tu commandes en livraison, le paiement la remplit tout seul.",
    en: "We save it as your default address: when you order delivery, checkout fills it in for you.",
  },
  "Busca tu dirección": {
    fr: "Cherche ton adresse",
    en: "Search your address",
  },
  "Calle y número, ciudad…": {
    fr: "Rue et numéro, ville…",
    en: "Street and number, city…",
  },
  "No pudimos ubicar esa dirección. Prueba de nuevo o escríbela a mano.": {
    fr: "On n'a pas pu situer cette adresse. Réessaie ou écris-la à la main.",
    en: "We couldn't locate that address. Try again or type it in by hand.",
  },
  "Elige tu dirección de la lista para guardarla con su código postal, o escríbela completa a mano.": {
    fr: "Choisis ton adresse dans la liste pour l'enregistrer avec son code postal, ou écris-la au complet à la main.",
    en: "Pick your address from the list to save it with its postal code, or type it in full by hand.",
  },
  "Si quieres, guarda tu tarjeta ahora y tus próximos pedidos se pagan en un toque. No se hace ningún cargo: solo queda guardada en tu Billetera.": {
    fr: "Si tu veux, enregistre ta carte maintenant et tes prochaines commandes se paient en un toucher. Aucun frais : elle reste simplement enregistrée dans ton Portefeuille.",
    en: "If you like, save your card now and your next orders pay in one tap. No charge is made: it just stays saved in your Wallet.",
  },
  "Guardar tarjeta": { fr: "Enregistrer la carte", en: "Save card" },
  "Guardando…": { fr: "Enregistrement…", en: "Saving…" },
  "Cargando el formulario…": {
    fr: "Chargement du formulaire…",
    en: "Loading the form…",
  },
  "Tu tarjeta quedó guardada: {brand} •••• {last4}": {
    fr: "Ta carte est enregistrée : {brand} •••• {last4}",
    en: "Your card is saved: {brand} •••• {last4}",
  },
  "Esa tarjeta no quedó guardada. Inténtalo de nuevo.": {
    fr: "Cette carte n'a pas été enregistrée. Réessaie.",
    en: "That card wasn't saved. Try again.",
  },
  "No se pudo guardar la tarjeta. Inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer la carte. Réessaie.",
    en: "The card couldn't be saved. Try again.",
  },
  "No se pudo guardar la tarjeta. Revisa los datos o inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer la carte. Vérifie les infos ou réessaie.",
    en: "The card couldn't be saved. Check the details or try again.",
  },
  "No se pudo guardar la tarjeta en Stripe.": {
    fr: "Impossible d'enregistrer la carte dans Stripe.",
    en: "The card couldn't be saved in Stripe.",
  },
  "No se pudo consultar el guardado de la tarjeta en Stripe.": {
    fr: "Impossible de vérifier l'enregistrement de la carte dans Stripe.",
    en: "The card save couldn't be checked in Stripe.",
  },
  "El guardado de tu tarjeta aún no se completa. Inténtalo de nuevo.": {
    fr: "L'enregistrement de ta carte n'est pas encore terminé. Réessaie.",
    en: "Your card save isn't complete yet. Try again.",
  },
  "La cuenta de Stripe no está conectada": {
    fr: "Le compte Stripe n'est pas connecté",
    en: "The Stripe account isn't connected",
  },
  "Tu banco está confirmando la tarjeta. En unos segundos toca «Revisar mi tarjeta».": {
    fr: "Ta banque confirme la carte. Dans quelques secondes, touche « Vérifier ma carte ».",
    en: "Your bank is confirming the card. In a few seconds, tap “Check my card”.",
  },
  "Revisar mi tarjeta": {
    fr: "Vérifier ma carte",
    en: "Check my card",
  },
  "El formulario de la tarjeta no cargó bien. Puedes seguir sin guardar una tarjeta y agregarla después en tu Billetera.": {
    fr: "Le formulaire de la carte ne s'est pas bien chargé. Tu peux continuer sans enregistrer de carte et l'ajouter plus tard dans ton Portefeuille.",
    en: "The card form didn't load properly. You can continue without saving a card and add it later in your Wallet.",
  },
  "El pago en línea no está disponible en este momento: puedes agregar tu tarjeta después, en tu Billetera.": {
    fr: "Le paiement en ligne n'est pas disponible en ce moment : tu pourras ajouter ta carte plus tard, dans ton Portefeuille.",
    en: "Online payment isn't available right now: you can add your card later, in your Wallet.",
  },
  "Se aplica solo, sin código, sobre el subtotal de tu primer pedido.": {
    fr: "Il s'applique tout seul, sans code, sur le sous-total de ta première commande.",
    en: "It applies on its own, no code needed, to your first order's subtotal.",
  },
  "Ya tenías una cuenta con este correo.": {
    fr: "Tu avais déjà un compte avec ce courriel.",
    en: "You already had an account with this email.",
  },
  "No se creó ninguna cuenta nueva: entraste a tu cuenta de siempre, con tus datos, tus direcciones y tu historial tal como estaban.": {
    fr: "Aucun nouveau compte n'a été créé : tu es entré dans ton compte habituel, avec tes infos, tes adresses et ton historique tels qu'ils étaient.",
    en: "No new account was created: you signed in to your usual account, with your details, addresses and history just as they were.",
  },
  "Entrar a mi cuenta": { fr: "Entrer dans mon compte", en: "Go to my account" },
  "¡Tu cuenta está completa!": {
    fr: "Ton compte est complet !",
    en: "Your account is complete!",
  },
  "Sin dirección guardada": {
    fr: "Aucune adresse enregistrée",
    en: "No saved address",
  },
  "Sin tarjeta guardada — agrégala cuando quieras en tu Billetera.": {
    fr: "Aucune carte enregistrée — ajoute-la quand tu veux dans ton Portefeuille.",
    en: "No saved card — add one whenever you like in your Wallet.",
  },
  "Tu pedido ya quedó en tu historial.": {
    fr: "Ta commande est déjà dans ton historique.",
    en: "Your order is already in your history.",
  },
  "Empezar a pedir": { fr: "Commencer à commander", en: "Start ordering" },
  "¿Ya tienes cuenta? Entra con tu correo:": {
    fr: "Tu as déjà un compte ? Entre avec ton courriel :",
    en: "Already have an account? Sign in with your email:",
  },
  "¿No tienes cuenta? Crea la tuya en un minuto": {
    fr: "Pas de compte ? Crée le tien en une minute",
    en: "No account? Create yours in a minute",
  },
});

Object.assign(STRINGS, {
  // Editor de grupos de opciones del Portal (2026-12-10): la
  // sección «Opciones del platillo» de crear/editar platillo, su
  // «Copiar las opciones de otro platillo» y sus validaciones.
  "Opciones del platillo": { fr: "Options du plat", en: "Dish options" },
  "Los grupos que el cliente elige en la ficha: la carne, la salsa, la verdura… De cada grupo elige una opción (la primera queda marcada y puede cambiarla). Un grupo puede ser OPCIONAL (el cliente lo puede dejar vacío), de VARIAS opciones a la vez, y cada opción puede llevar un costo extra que se suma al precio. Sin grupos, el platillo se agrega tal cual.": {
    fr: "Les groupes que le client choisit sur la fiche : la viande, la sauce, les légumes… Dans chaque groupe, il choisit une option (la première est déjà cochée et il peut la changer). Un groupe peut être OPTIONNEL (le client peut le laisser vide), permettre PLUSIEURS options à la fois, et chaque option peut avoir un coût supplémentaire qui s'ajoute au prix. Sans groupes, le plat s'ajoute tel quel.",
    en: "The groups the customer picks on the dish sheet: the meat, the sauce, the vegetables… From each group they pick one option (the first one is pre-selected and they can change it). A group can be OPTIONAL (the customer can leave it empty), allow SEVERAL options at once, and each option can carry an extra cost that adds to the price. With no groups, the dish is added as-is.",
  },
  "Copiar las opciones de otro platillo": {
    fr: "Copier les options d'un autre plat",
    en: "Copy the options from another dish",
  },
  "Elige un platillo…": { fr: "Choisis un plat…", en: "Choose a dish…" },
  Copiar: { fr: "Copier", en: "Copy" },
  "Esto reemplaza los grupos que ya tienes en este platillo.": {
    fr: "Cela remplace les groupes déjà présents sur ce plat.",
    en: "This replaces the groups already on this dish.",
  },
  "Este platillo no tiene grupos de opciones: el cliente lo agrega tal cual.": {
    fr: "Ce plat n'a aucun groupe d'options : le client l'ajoute tel quel.",
    en: "This dish has no option groups: the customer adds it as-is.",
  },
  "Nombre del grupo {n}": { fr: "Nom du groupe {n}", en: "Name of group {n}" },
  "Ej. Carne": { fr: "Ex. Viande", en: "E.g. Meat" },
  "Subir el grupo «{name}»": {
    fr: "Monter le groupe «{name}»",
    en: "Move the group “{name}” up",
  },
  "Bajar el grupo «{name}»": {
    fr: "Descendre le groupe «{name}»",
    en: "Move the group “{name}” down",
  },
  "Quitar grupo": { fr: "Retirer le groupe", en: "Remove group" },
  "Opción {n} del grupo «{name}»": {
    fr: "Option {n} du groupe «{name}»",
    en: "Option {n} of the group “{name}”",
  },
  "Subir la opción «{name}»": {
    fr: "Monter l'option «{name}»",
    en: "Move the option “{name}” up",
  },
  "Bajar la opción «{name}»": {
    fr: "Descendre l'option «{name}»",
    en: "Move the option “{name}” down",
  },
  "Quitar la opción «{name}»": {
    fr: "Retirer l'option «{name}»",
    en: "Remove the option “{name}”",
  },
  "Nueva opción del grupo «{name}»": {
    fr: "Nouvelle option du groupe «{name}»",
    en: "New option for the group “{name}”",
  },
  "Ej. Al pastor": { fr: "Ex. Al pastor", en: "E.g. Al pastor" },
  "+ Agregar opción": { fr: "+ Ajouter une option", en: "+ Add option" },
  "+ Agregar grupo": { fr: "+ Ajouter un groupe", en: "+ Add group" },
  "Cada grupo de opciones necesita un nombre, como «Carne» o «Salsa».": {
    fr: "Chaque groupe d'options a besoin d'un nom, comme «Viande» ou «Sauce».",
    en: "Each option group needs a name, like “Meat” or “Sauce”.",
  },
  "El grupo «{name}» necesita al menos una opción.": {
    fr: "Le groupe «{name}» a besoin d'au moins une option.",
    en: "The group “{name}” needs at least one option.",
  },
  "El grupo «{name}» trae una opción repetida.": {
    fr: "Le groupe «{name}» contient une option en double.",
    en: "The group “{name}” has a repeated option.",
  },
  "Hay dos grupos de opciones con el mismo nombre.": {
    fr: "Deux groupes d'options portent le même nom.",
    en: "Two option groups share the same name.",
  },
  "Ese nombre de grupo no se puede usar.": {
    fr: "Ce nom de groupe ne peut pas être utilisé.",
    en: "That group name can't be used.",
  },
  "El grupo «{group}» trae una opción repetida: cada opción va una sola vez.": {
    fr: "Le groupe «{group}» contient une option en double : chaque option ne va qu'une seule fois.",
    en: "The group “{group}” has a repeated option: each option appears only once.",
  },
  // Ampliación del modelo de opciones (2026-12-10): los
  // interruptores del editor (obligatorio/opcional, una/varias), el
  // costo extra por opción y los textos de la ficha del cliente
  // para los grupos extendidos.
  "¿Debe elegir?": { fr: "Doit-il choisir ?", en: "Must they choose?" },
  Obligatorio: { fr: "Obligatoire", en: "Required" },
  Opcional: { fr: "Optionnel", en: "Optional" },
  "¿Cuántas puede marcar?": {
    fr: "Combien peut-il cocher ?",
    en: "How many can they check?",
  },
  "Una opción": { fr: "Une option", en: "One option" },
  "Varias opciones": { fr: "Plusieurs options", en: "Several options" },
  "Costo extra de «{name}» en dólares": {
    fr: "Coût supplémentaire de «{name}» en dollars",
    en: "Extra cost of “{name}” in dollars",
  },
  "El costo extra de «{name}» no es un monto válido.": {
    fr: "Le coût supplémentaire de «{name}» n'est pas un montant valide.",
    en: "The extra cost of “{name}” is not a valid amount.",
  },
  "Puedes elegir varias.": {
    fr: "Tu peux en choisir plusieurs.",
    en: "You can pick several.",
  },
  "Opcional: puedes no elegir ninguna.": {
    fr: "Optionnel : tu peux n'en choisir aucune.",
    en: "Optional: you can skip this one.",
  },
  "Elige una opción del grupo «{group}».": {
    fr: "Choisis une option du groupe «{group}».",
    en: "Pick an option from the “{group}” group.",
  },
  "Elige al menos una opción del grupo «{group}».": {
    fr: "Choisis au moins une option du groupe «{group}».",
    en: "Pick at least one option from the “{group}” group.",
  },
  // Motor de modificadores (Etapa 1 del administrador
  // profesional, 2026-12-10): mínimo/máximo, repetición con
  // cantidad, selecciones predeterminadas e incluidas gratis —
  // textos del editor del Portal, de la ficha del cliente y de
  // los errores del servidor al guardar y al pedir.
  "¿Cuántas debe elegir?": {
    fr: "Combien doit-il en choisir ?",
    en: "How many must they pick?",
  },
  "Mínimo del grupo «{name}»": {
    fr: "Minimum du groupe «{name}»",
    en: "Minimum of the “{name}” group",
  },
  "Máximo del grupo «{name}»": {
    fr: "Maximum du groupe «{name}»",
    en: "Maximum of the “{name}” group",
  },
  "Mín.": { fr: "Min.", en: "Min." },
  "Máx.": { fr: "Max.", en: "Max." },
  "¿Puede repetir una opción?": {
    fr: "Peut-il répéter une option ?",
    en: "Can they repeat an option?",
  },
  Sí: { fr: "Oui", en: "Yes" },
  "Máximo por opción": {
    fr: "Maximum par option",
    en: "Maximum per option",
  },
  "Máximo por opción del grupo «{name}»": {
    fr: "Maximum par option du groupe «{name}»",
    en: "Maximum per option of the “{name}” group",
  },
  "¿Cuántas van incluidas gratis?": {
    fr: "Combien sont incluses gratuitement ?",
    en: "How many are included free?",
  },
  "Incluidas gratis del grupo «{name}»": {
    fr: "Incluses gratuitement du groupe «{name}»",
    en: "Included free of the “{name}” group",
  },
  "¿Qué arranca marcado?": {
    fr: "Qu'est-ce qui démarre coché ?",
    en: "What starts out selected?",
  },
  "Automático: la primera opción": {
    fr: "Automatique : la première option",
    en: "Automatic: the first option",
  },
  Ninguna: { fr: "Aucune", en: "None" },
  "Selección predeterminada de «{name}»": {
    fr: "Sélection par défaut de «{name}»",
    en: "Default selection of “{name}”",
  },
  "Selección predeterminada del grupo «{name}»": {
    fr: "Sélection par défaut du groupe «{name}»",
    en: "Default selection of the “{name}” group",
  },
  "El mínimo del grupo «{name}» no es un número válido.": {
    fr: "Le minimum du groupe «{name}» n'est pas un nombre valide.",
    en: "The minimum of the “{name}” group is not a valid number.",
  },
  "El máximo del grupo «{name}» no es un número válido.": {
    fr: "Le maximum du groupe «{name}» n'est pas un nombre valide.",
    en: "The maximum of the “{name}” group is not a valid number.",
  },
  "En el grupo «{name}» el mínimo no puede ser mayor que el máximo.": {
    fr: "Dans le groupe «{name}», le minimum ne peut pas dépasser le maximum.",
    en: "In the “{name}” group, the minimum cannot be greater than the maximum.",
  },
  "El máximo por opción del grupo «{name}» no es un número válido.": {
    fr: "Le maximum par option du groupe «{name}» n'est pas un nombre valide.",
    en: "The maximum per option of the “{name}” group is not a valid number.",
  },
  "Las incluidas gratis del grupo «{name}» no son un número válido.": {
    fr: "Les incluses gratuitement du groupe «{name}» ne sont pas un nombre valide.",
    en: "The included-free count of the “{name}” group is not a valid number.",
  },
  "Los grupos que el cliente elige en la ficha: la carne, la salsa, la verdura… De cada grupo elige una opción (la primera queda marcada y puede cambiarla). Un grupo puede ser OPCIONAL (el cliente lo puede dejar vacío), de VARIAS opciones a la vez, y cada opción puede llevar un costo extra que se suma al precio. Los grupos de varias pueden pedir un MÍNIMO y un MÁXIMO de selecciones, permitir REPETIR una opción con cantidad, traer selecciones ya marcadas e incluir las primeras selecciones GRATIS. Sin grupos, el platillo se agrega tal cual.": {
    fr: "Les groupes que le client choisit dans la fiche : la viande, la sauce, les légumes… De chaque groupe, il choisit une option (la première est cochée et il peut la changer). Un groupe peut être OPTIONNEL (le client peut le laisser vide), permettre PLUSIEURS options à la fois, et chaque option peut avoir un coût supplémentaire qui s'ajoute au prix. Les groupes à plusieurs options peuvent exiger un MINIMUM et un MAXIMUM de sélections, permettre de RÉPÉTER une option avec une quantité, arriver avec des sélections déjà cochées et inclure les premières sélections GRATUITEMENT. Sans groupes, le plat s'ajoute tel quel.",
    en: "The groups the customer picks on the dish sheet: the meat, the sauce, the vegetables… From each group they pick one option (the first one starts out selected and they can change it). A group can be OPTIONAL (the customer can leave it empty), allow SEVERAL options at once, and each option can carry an extra cost added to the price. Multi-option groups can require a MINIMUM and a MAXIMUM of selections, allow REPEATING an option with a quantity, start with selections already made, and include the first selections FREE. With no groups, the dish is added as is.",
  },
  Incluida: { fr: "Incluse", en: "Included" },
  "Incluidas gratis: {free} de {qty}": {
    fr: "Incluses gratuitement : {free} sur {qty}",
    en: "Included free: {free} of {qty}",
  },
  "1 incluida gratis.": {
    fr: "1 incluse gratuitement.",
    en: "1 included free.",
  },
  "{n} incluidas gratis.": {
    fr: "{n} incluses gratuitement.",
    en: "{n} included free.",
  },
  "Elige entre {min} y {max}.": {
    fr: "Choisis entre {min} et {max}.",
    en: "Pick between {min} and {max}.",
  },
  "Elige al menos {min}.": {
    fr: "Choisis au moins {min}.",
    en: "Pick at least {min}.",
  },
  "{n} de {max}": { fr: "{n} sur {max}", en: "{n} of {max}" },
  "Quitar uno de {name}": {
    fr: "Retirer un «{name}»",
    en: "Remove one {name}",
  },
  "Agregar uno de {name}": {
    fr: "Ajouter un «{name}»",
    en: "Add one {name}",
  },
  "Elige al menos una opción en «{group}»": {
    fr: "Choisis au moins une option dans «{group}»",
    en: "Pick at least one option in “{group}”",
  },
  "Elige una opción en «{group}»": {
    fr: "Choisis une option dans «{group}»",
    en: "Pick an option in “{group}”",
  },
  "Elige al menos {n} opciones en «{group}»": {
    fr: "Choisis au moins {n} options dans «{group}»",
    en: "Pick at least {n} options in “{group}”",
  },
  "En «{group}» puedes elegir hasta {n}": {
    fr: "Dans «{group}», tu peux en choisir jusqu'à {n}",
    en: "In “{group}” you can pick up to {n}",
  },
  "Elige al menos {n} opciones del grupo «{group}».": {
    fr: "Choisis au moins {n} options du groupe «{group}».",
    en: "Pick at least {n} options from the “{group}” group.",
  },
  "En el grupo «{group}» puedes elegir hasta {n} opciones.": {
    fr: "Dans le groupe «{group}», tu peux choisir jusqu'à {n} options.",
    en: "In the “{group}” group you can pick up to {n} options.",
  },
  "En el grupo «{group}» puedes elegir hasta {n} opción.": {
    fr: "Dans le groupe «{group}», tu peux choisir jusqu'à {n} option.",
    en: "In the “{group}” group you can pick up to {n} option.",
  },
  "De «{option}» puedes pedir hasta {n} porciones.": {
    fr: "De «{option}», tu peux commander jusqu'à {n} portions.",
    en: "You can order up to {n} portions of “{option}”.",
  },
  "De «{option}» puedes pedir hasta {n} porción.": {
    fr: "De «{option}», tu peux commander jusqu'à {n} portion.",
    en: "You can order up to {n} portion of “{option}”.",
  },
  "En el grupo «{group}» el mínimo no puede ser mayor que el máximo.": {
    fr: "Dans le groupe «{group}», le minimum ne peut pas dépasser le maximum.",
    en: "In the “{group}” group, the minimum cannot be greater than the maximum.",
  },
  "Solo un grupo de varias opciones puede permitir repetir una opción: revisa el grupo «{group}».": {
    fr: "Seul un groupe à plusieurs options peut permettre de répéter une option : vérifie le groupe «{group}».",
    en: "Only a multi-option group can allow repeating an option: check the “{group}” group.",
  },
  "La selección predeterminada «{option}» no es una opción del grupo «{group}».": {
    fr: "La sélection par défaut «{option}» n'est pas une option du groupe «{group}».",
    en: "The default selection “{option}” is not an option of the “{group}” group.",
  },
  "El grupo «{group}» es de una sola opción: solo puede traer una selección predeterminada.": {
    fr: "Le groupe «{group}» est à option unique : il ne peut avoir qu'une seule sélection par défaut.",
    en: "The “{group}” group takes a single option: it can only carry one default selection.",
  },
  "El grupo «{group}» es de una sola opción: no puede llevar mínimo ni máximo.": {
    fr: "Le groupe «{group}» est à option unique : il ne peut pas avoir de minimum ni de maximum.",
    en: "The “{group}” group takes a single option: it cannot carry a minimum or maximum.",
  },
  // Biblioteca de grupos (Etapa 2 del administrador profesional,
  // 2026-12-10): grupos compartidos reutilizables — textos de la
  // sección de biblioteca del Portal, del editor de platillos
  // (vincular, ajustes por platillo, editar el original,
  // desvincular, guardar en la biblioteca) y de los errores del
  // servidor de las acciones de la biblioteca.
  "Biblioteca de grupos": {
    fr: "Bibliothèque de groupes",
    en: "Group library",
  },
  "Los grupos de opciones que se repiten en varios platillos (las carnes, las salsas…) viven aquí una sola vez: se vinculan a cada platillo desde su editor y se editan en este único lugar. Cada platillo puede traer sus propios ajustes encima, sin tocar el original.": {
    fr: "Les groupes d'options qui se répètent dans plusieurs plats (les viandes, les sauces…) vivent ici une seule fois : on les lie à chaque plat depuis son éditeur et on les modifie à cet unique endroit. Chaque plat peut avoir ses propres ajustements par-dessus, sans toucher l'original.",
    en: "The option groups that repeat across dishes (the meats, the sauces…) live here just once: you link them to each dish from its editor and edit them in this single place. Each dish can carry its own adjustments on top, without touching the original.",
  },
  "+ Nuevo grupo": { fr: "+ Nouveau groupe", en: "+ New group" },
  "No se pudo cargar la biblioteca.": {
    fr: "Impossible de charger la bibliothèque.",
    en: "The library could not be loaded.",
  },
  "Todavía no hay grupos en la biblioteca. Crea el primero o guarda aquí un grupo desde el editor de un platillo.": {
    fr: "Il n'y a pas encore de groupes dans la bibliothèque. Crée le premier ou enregistres-y un groupe depuis l'éditeur d'un plat.",
    en: "There are no groups in the library yet. Create the first one, or save a group here from a dish's editor.",
  },
  "Sin platillos vinculados.": {
    fr: "Aucun plat lié.",
    en: "No linked dishes.",
  },
  "Lo usa 1 platillo: {names}.": {
    fr: "Utilisé par 1 plat : {names}.",
    en: "Used by 1 dish: {names}.",
  },
  "Lo usan {n} platillos: {names}.": {
    fr: "Utilisé par {n} plats : {names}.",
    en: "Used by {n} dishes: {names}.",
  },
  "Este grupo tiene platillos vinculados: al intentar eliminarlo, el sistema te dirá cuáles son. Desvincúlalo primero de cada platillo.": {
    fr: "Ce groupe a des plats liés : en essayant de le supprimer, le système te dira lesquels. Délie-le d'abord de chaque plat.",
    en: "This group has linked dishes: when you try to delete it, the system will tell you which ones. Unlink it from each dish first.",
  },
  "¿Eliminar «{name}» de la biblioteca?": {
    fr: "Supprimer «{name}» de la bibliothèque ?",
    en: "Delete “{name}” from the library?",
  },
  "Grupo «{name}» creado en la biblioteca.": {
    fr: "Groupe «{name}» créé dans la bibliothèque.",
    en: "Group “{name}” created in the library.",
  },
  "Grupo «{name}» guardado y aplicado a {n} platillos.": {
    fr: "Groupe «{name}» enregistré et appliqué à {n} plats.",
    en: "Group “{name}” saved and applied to {n} dishes.",
  },
  "Grupo «{name}» guardado en la biblioteca.": {
    fr: "Groupe «{name}» enregistré dans la bibliothèque.",
    en: "Group “{name}” saved in the library.",
  },
  "Grupo «{name}» eliminado de la biblioteca.": {
    fr: "Groupe «{name}» supprimé de la bibliothèque.",
    en: "Group “{name}” deleted from the library.",
  },
  "No se pudo guardar el grupo.": {
    fr: "Impossible d'enregistrer le groupe.",
    en: "The group could not be saved.",
  },
  "No se pudo eliminar el grupo.": {
    fr: "Impossible de supprimer le groupe.",
    en: "The group could not be deleted.",
  },
  "Escribe el nombre interno del grupo.": {
    fr: "Écris le nom interne du groupe.",
    en: "Type the group's internal name.",
  },
  "Escribe el título que verá el cliente.": {
    fr: "Écris le titre que le client verra.",
    en: "Type the title the customer will see.",
  },
  "Grupo nuevo en la biblioteca": {
    fr: "Nouveau groupe dans la bibliothèque",
    en: "New group in the library",
  },
  "Editar «{name}»": { fr: "Modifier «{name}»", en: "Edit “{name}”" },
  "Nombre interno": { fr: "Nom interne", en: "Internal name" },
  "Es el nombre con el que TÚ lo buscas en tu biblioteca; el cliente no lo ve.": {
    fr: "C'est le nom avec lequel TU le cherches dans ta bibliothèque ; le client ne le voit pas.",
    en: "It's the name YOU look it up by in your library; the customer doesn't see it.",
  },
  "Descripción interna": {
    fr: "Description interne",
    en: "Internal description",
  },
  "Título que ve el cliente y sus opciones": {
    fr: "Titre que voit le client et ses options",
    en: "Title the customer sees and its options",
  },
  "Al aplicar, el cambio llega a todos, conservando los ajustes propios de cada platillo.": {
    fr: "En appliquant, le changement arrive à tous, en gardant les ajustements propres à chaque plat.",
    en: "When applied, the change reaches all of them, keeping each dish's own adjustments.",
  },
  "Vincular un grupo de la biblioteca": {
    fr: "Lier un groupe de la bibliothèque",
    en: "Link a group from the library",
  },
  "Un grupo vinculado se edita en un solo lugar (la biblioteca) y el cambio llega a todos los platillos que lo usan. Aquí solo le pones los ajustes propios de este platillo.": {
    fr: "Un groupe lié se modifie à un seul endroit (la bibliothèque) et le changement arrive à tous les plats qui l'utilisent. Ici, tu mets seulement les ajustements propres à ce plat.",
    en: "A linked group is edited in one place (the library) and the change reaches every dish that uses it. Here you only set this dish's own adjustments.",
  },
  "Elige un grupo…": { fr: "Choisis un groupe…", en: "Pick a group…" },
  Vincular: { fr: "Lier", en: "Link" },
  "De la biblioteca · {name}": {
    fr: "De la bibliothèque · {name}",
    en: "From the library · {name}",
  },
  "Editar el original…": {
    fr: "Modifier l'original…",
    en: "Edit the original…",
  },
  Desvincular: { fr: "Délier", en: "Unlink" },
  "Las opciones y su orden se editan en el original (la biblioteca). Aquí ajustas solo este platillo: el título, las reglas, el costo extra de cada opción y qué opciones se ocultan aquí.": {
    fr: "Les options et leur ordre se modifient dans l'original (la bibliothèque). Ici, tu ajustes seulement ce plat : le titre, les règles, le coût supplémentaire de chaque option et quelles options sont masquées ici.",
    en: "The options and their order are edited in the original (the library). Here you adjust only this dish: the title, the rules, each option's extra cost, and which options are hidden here.",
  },
  "Al desvincular, este platillo se queda con una copia propia del grupo tal como se ve aquí; las opciones ocultas no vuelven, y el original de la biblioteca no cambia.": {
    fr: "En déliant, ce plat garde une copie propre du groupe tel qu'il apparaît ici ; les options masquées ne reviennent pas, et l'original de la bibliothèque ne change pas.",
    en: "When you unlink, this dish keeps its own copy of the group as it looks here; hidden options don't come back, and the library original doesn't change.",
  },
  "Sí, desvincular": { fr: "Oui, délier", en: "Yes, unlink" },
  "Ocultar la opción «{name}» en este platillo": {
    fr: "Masquer l'option «{name}» dans ce plat",
    en: "Hide the “{name}” option in this dish",
  },
  Ocultar: { fr: "Masquer", en: "Hide" },
  "Ocultas en este platillo:": {
    fr: "Masquées dans ce plat :",
    en: "Hidden in this dish:",
  },
  "Mostrar la opción «{name}» en este platillo": {
    fr: "Afficher l'option «{name}» dans ce plat",
    en: "Show the “{name}” option in this dish",
  },
  Mostrar: { fr: "Afficher", en: "Show" },
  "Nombre interno en la biblioteca": {
    fr: "Nom interne dans la bibliothèque",
    en: "Internal name in the library",
  },
  "Guardar en la biblioteca": {
    fr: "Enregistrer dans la bibliothèque",
    en: "Save to the library",
  },
  "Editar el grupo compartido «{name}»": {
    fr: "Modifier le groupe partagé «{name}»",
    en: "Edit the shared group “{name}”",
  },
  "Esto es el ORIGINAL de la biblioteca. Lo que cambies aquí no se aplica hasta que elijas una de las dos salidas de abajo.": {
    fr: "Ceci est l'ORIGINAL de la bibliothèque. Ce que tu changes ici ne s'applique pas tant que tu n'as pas choisi l'une des deux sorties ci-dessous.",
    en: "This is the library ORIGINAL. What you change here isn't applied until you pick one of the two ways out below.",
  },
  "Este grupo lo usa 1 platillo: {names}.": {
    fr: "Ce groupe est utilisé par 1 plat : {names}.",
    en: "This group is used by 1 dish: {names}.",
  },
  "Este grupo lo usan {n} platillos: {names}.": {
    fr: "Ce groupe est utilisé par {n} plats : {names}.",
    en: "This group is used by {n} dishes: {names}.",
  },
  "Con «Aplicar a todos» el cambio llega a cada uno, conservando los ajustes propios de cada platillo.": {
    fr: "Avec « Appliquer à tous », le changement arrive à chacun, en gardant les ajustements propres à chaque plat.",
    en: "With “Apply to all”, the change reaches each one, keeping each dish's own adjustments.",
  },
  "Aplicar a todos": { fr: "Appliquer à tous", en: "Apply to all" },
  "Guardar como copia solo en este platillo": {
    fr: "Enregistrer comme copie seulement dans ce plat",
    en: "Save as a copy in this dish only",
  },
  "Un grupo vinculado ya no está en la biblioteca: recarga el menú e inténtalo de nuevo.": {
    fr: "Un groupe lié n'est plus dans la bibliothèque : recharge le menu et réessaie.",
    en: "A linked group is no longer in the library: reload the menu and try again.",
  },
  "No se pudo guardar el grupo compartido.": {
    fr: "Impossible d'enregistrer le groupe partagé.",
    en: "The shared group could not be saved.",
  },
  "No se pudo guardar el grupo en la biblioteca.": {
    fr: "Impossible d'enregistrer le groupe dans la bibliothèque.",
    en: "The group could not be saved to the library.",
  },
  "Un platillo no puede vincular dos veces el mismo grupo de la biblioteca.": {
    fr: "Un plat ne peut pas lier deux fois le même groupe de la bibliothèque.",
    en: "A dish cannot link the same library group twice.",
  },
  "Ese grupo de la biblioteca ya no existe: recarga el menú e inténtalo de nuevo.": {
    fr: "Ce groupe de la bibliothèque n'existe plus : recharge le menu et réessaie.",
    en: "That library group no longer exists: reload the menu and try again.",
  },
  "Ese grupo de la biblioteca ya no está.": {
    fr: "Ce groupe de la bibliothèque n'est plus là.",
    en: "That library group is no longer there.",
  },
  "No se pudo crear el grupo.": {
    fr: "Impossible de créer le groupe.",
    en: "The group could not be created.",
  },
  "Ya hay un grupo en la biblioteca con el nombre interno «{name}».": {
    fr: "Il y a déjà un groupe dans la bibliothèque avec le nom interne «{name}».",
    en: "There is already a group in the library with the internal name “{name}”.",
  },
  "No puedes ocultar todas las opciones del grupo «{group}» en un platillo: deja al menos una visible o desvincula el grupo.": {
    fr: "Tu ne peux pas masquer toutes les options du groupe «{group}» dans un plat : laisse au moins une option visible ou délie le groupe.",
    en: "You can't hide every option of the “{group}” group in a dish: leave at least one visible or unlink the group.",
  },
  "El platillo «{item}» ya tiene un grupo llamado «{group}»: cambia primero el título en ese platillo o en la biblioteca.": {
    fr: "Le plat «{item}» a déjà un groupe appelé «{group}» : change d'abord le titre dans ce plat ou dans la bibliothèque.",
    en: "The dish “{item}” already has a group called “{group}”: change the title in that dish or in the library first.",
  },
  "No se puede eliminar «{name}»: lo usa 1 platillo ({items}). Desvincúlalo primero de cada platillo.": {
    fr: "Impossible de supprimer «{name}» : 1 plat l'utilise ({items}). Délie-le d'abord de chaque plat.",
    en: "Can't delete “{name}”: 1 dish uses it ({items}). Unlink it from each dish first.",
  },
  "No se puede eliminar «{name}»: lo usan {count} platillos ({items}). Desvincúlalo primero de cada platillo.": {
    fr: "Impossible de supprimer «{name}» : {count} plats l'utilisent ({items}). Délie-le d'abord de chaque plat.",
    en: "Can't delete “{name}”: {count} dishes use it ({items}). Unlink it from each dish first.",
  },
});

// Etapa 3 del administrador profesional de menús (artículo
// profesional y precios avanzados): las secciones nuevas del
// editor del Portal (precios por sucursal y modalidad, precio
// promocional con vigencia, nombre y descripción por idioma,
// datos internos con margen), el recorte de la foto a cuadrado,
// el límite por pedido en el carrito y la ficha, y los errores
// del servidor de estos campos.
Object.assign(STRINGS, {
  "De este platillo puedes pedir hasta {limit} por pedido.": {
    fr: "De ce plat, tu peux commander jusqu'à {limit} par commande.",
    en: "You can order up to {limit} of this dish per order.",
  },
  "De «{name}» puedes pedir hasta {limit} por pedido.": {
    fr: "De «{name}», tu peux commander jusqu'à {limit} par commande.",
    en: "You can order up to {limit} of “{name}” per order.",
  },
  "Encuadra la foto": { fr: "Cadre la photo", en: "Frame the photo" },
  "Arrastra la foto para centrar el platillo: la foto del menú es cuadrada y así se verá.": {
    fr: "Fais glisser la photo pour centrer le plat : la photo du menu est carrée et c'est ainsi qu'elle apparaîtra.",
    en: "Drag the photo to center the dish: the menu photo is square and this is how it will look.",
  },
  "Foto por recortar": { fr: "Photo à recadrer", en: "Photo to crop" },
  Acercamiento: { fr: "Zoom", en: "Zoom" },
  "Usar esta foto": {
    fr: "Utiliser cette photo",
    en: "Use this photo",
  },
  "Precios por sucursal": {
    fr: "Prix par succursale",
    en: "Prices by branch",
  },
  "Si una sucursal vende este platillo a otro precio, escríbelo aquí: ese precio manda SOLO en esa sucursal. Vacío = el precio de arriba.": {
    fr: "Si une succursale vend ce plat à un autre prix, écris-le ici : ce prix s'applique SEULEMENT dans cette succursale. Vide = le prix ci-dessus.",
    en: "If a branch sells this dish at a different price, enter it here: that price applies ONLY at that branch. Empty = the price above.",
  },
  "Precios por modalidad": {
    fr: "Prix par mode",
    en: "Prices by fulfillment",
  },
  "Si este platillo cuesta distinto en entrega que en recogida, escríbelo aquí. Vacío = el precio de arriba (o el de la sucursal, si esa sucursal tiene el suyo).": {
    fr: "Si ce plat coûte autrement en livraison qu'en ramassage, écris-le ici. Vide = le prix ci-dessus (ou celui de la succursale, si elle a le sien).",
    en: "If this dish costs differently for delivery than for pickup, enter it here. Empty = the price above (or the branch's own price, if that branch has one).",
  },
  "Entrega a domicilio": {
    fr: "Livraison à domicile",
    en: "Home delivery",
  },
  "Recogida y comer en el local": {
    fr: "Ramassage et sur place",
    en: "Pickup and dine-in",
  },
  "Precio promocional": {
    fr: "Prix promotionnel",
    en: "Promotional price",
  },
  "Un precio especial de este platillo con fecha de inicio y de fin (hora de Montreal). Dentro de esas fechas manda sobre todos los demás precios; fuera, es como si no existiera. Esto es aparte de las Promociones (cupones y 2×1), que siguen igual.": {
    fr: "Un prix spécial pour ce plat, avec une date de début et de fin (heure de Montréal). Pendant ces dates, il l'emporte sur tous les autres prix; en dehors, c'est comme s'il n'existait pas. C'est en plus des Promotions (coupons et 2 pour 1), qui restent inchangées.",
    en: "A special price for this dish with a start and end date (Montreal time). Within those dates it wins over every other price; outside, it's as if it didn't exist. This is separate from Promotions (coupons and BOGO), which stay as they are.",
  },
  Empieza: { fr: "Commence", en: "Starts" },
  Termina: { fr: "Se termine", en: "Ends" },
  "Quitar la promoción": {
    fr: "Retirer la promotion",
    en: "Remove the promotion",
  },
  "Nombre y descripción por idioma": {
    fr: "Nom et description par langue",
    en: "Name and description by language",
  },
  "El nombre y la descripción de arriba son el texto principal (francés). Si escribes la versión en español o en inglés, la ficha del cliente la muestra en su idioma; si la dejas vacía, el cliente ve el principal.": {
    fr: "Le nom et la description ci-dessus sont le texte principal (français). Si tu écris la version en espagnol ou en anglais, la fiche du client l'affiche dans sa langue; si tu la laisses vide, le client voit le principal.",
    en: "The name and description above are the main text (French). If you write the Spanish or English version, the customer's dish page shows it in their language; if you leave it empty, the customer sees the main one.",
  },
  "Nombre en español": { fr: "Nom en espagnol", en: "Name in Spanish" },
  "Nombre en inglés": { fr: "Nom en anglais", en: "Name in English" },
  "Descripción en español": {
    fr: "Description en espagnol",
    en: "Description in Spanish",
  },
  "Descripción en inglés": {
    fr: "Description en anglais",
    en: "Description in English",
  },
  "Datos internos (solo los ves tú)": {
    fr: "Données internes (toi seul les vois)",
    en: "Internal data (only you see this)",
  },
  "El costo, el código interno y el tiempo de preparación NUNCA los ve el cliente: solo salen en este Portal.": {
    fr: "Le coût, le code interne et le temps de préparation ne sont JAMAIS vus par le client : ils n'apparaissent que dans ce Portail.",
    en: "The cost, the internal code and the prep time are NEVER seen by the customer: they only appear in this Portal.",
  },
  "Costo de producción": {
    fr: "Coût de production",
    en: "Production cost",
  },
  "Código interno": { fr: "Code interne", en: "Internal code" },
  "Ej. COC-001": { fr: "Ex. COC-001", en: "E.g. COC-001" },
  "Límite por pedido": {
    fr: "Limite par commande",
    en: "Limit per order",
  },
  "Sin límite": { fr: "Sans limite", en: "No limit" },
  "Preparación (minutos)": {
    fr: "Préparation (minutes)",
    en: "Prep time (minutes)",
  },
  "Ej. 15": { fr: "Ex. 15", en: "E.g. 15" },
  "Margen estimado en «{label}»: {amount} ({percent}%)": {
    fr: "Marge estimée sur «{label}» : {amount} ({percent} %)",
    en: "Estimated margin on “{label}”: {amount} ({percent}%)",
  },
  "Contra el precio base de arriba; es una estimación para ti, no cambia ningún precio.": {
    fr: "Par rapport au prix de base ci-dessus; c'est une estimation pour toi, elle ne change aucun prix.",
    en: "Against the base price above; it's an estimate for you, it doesn't change any price.",
  },
  "Espera un momento: todavía se están cargando los datos del platillo.": {
    fr: "Attends un moment : les données du plat sont encore en train de se charger.",
    en: "Wait a moment: the dish's data is still loading.",
  },
  "Revisa el precio {where} de «{label}»: escribe un monto como 12.50.": {
    fr: "Vérifie le prix {where} de «{label}» : écris un montant comme 12,50.",
    en: "Check the {where} price of “{label}”: enter an amount like 12.50.",
  },
  "por sucursal": { fr: "par succursale", en: "branch" },
  "de recogida": { fr: "de ramassage", en: "pickup" },
  "de entrega": { fr: "de livraison", en: "delivery" },
  promocional: { fr: "promotionnel", en: "promotional" },
  "La promoción necesita la fecha y hora de inicio y de fin.": {
    fr: "La promotion a besoin de la date et l'heure de début et de fin.",
    en: "The promotion needs a start and end date and time.",
  },
  "La promoción debe terminar después de empezar: revisa las fechas.": {
    fr: "La promotion doit se terminer après son début : vérifie les dates.",
    en: "The promotion must end after it starts: check the dates.",
  },
  "Revisa las fechas de la promoción: elige el día y la hora de inicio y de fin.": {
    fr: "Vérifie les dates de la promotion : choisis le jour et l'heure de début et de fin.",
    en: "Check the promotion dates: pick the start and end day and time.",
  },
  "La promoción necesita el precio de al menos una presentación.": {
    fr: "La promotion a besoin du prix d'au moins une présentation.",
    en: "The promotion needs a price for at least one size.",
  },
  "Revisa el costo: escribe un monto como 8.25, o déjalo vacío.": {
    fr: "Vérifie le coût : écris un montant comme 8,25, ou laisse-le vide.",
    en: "Check the cost: enter an amount like 8.25, or leave it empty.",
  },
  "Revisa el límite por pedido: un número entre 1 y 99, o vacío para no limitar.": {
    fr: "Vérifie la limite par commande : un nombre entre 1 et 99, ou vide pour ne pas limiter.",
    en: "Check the per-order limit: a number between 1 and 99, or empty for no limit.",
  },
  "Revisa el tiempo de preparación: minutos entre 1 y 600, o vacío.": {
    fr: "Vérifie le temps de préparation : des minutes entre 1 et 600, ou vide.",
    en: "Check the prep time: minutes between 1 and 600, or empty.",
  },
});
Object.assign(STRINGS, {
  // Administrador de menús, Etapa 7: las cinco pestañas, la
  // Descripción general con buscador y reorden, la edición
  // rápida, el duplicar, los cambios masivos y el indicador del
  // borrador, más los mensajes del reorden en el servidor.
  "Administrador de menús": { fr: "Gestionnaire de menus", en: "Menu manager" },
  "Grupos de modificadores": { fr: "Groupes de modificateurs", en: "Modifier groups" },
  "Borrador y publicación": { fr: "Brouillon et publication", en: "Draft and publishing" },
  "● Cambios sin publicar en el borrador": {
    fr: "● Changements non publiés dans le brouillon",
    en: "● Unpublished changes in the draft",
  },
  "Borrador abierto, sin cambios": {
    fr: "Brouillon ouvert, sans changements",
    en: "Draft open, no changes",
  },
  " · Se publicará solo el {when}": {
    fr: " · Il sera publié tout seul le {when}",
    en: " · It will publish on its own on {when}",
  },
  "Estás editando el BORRADOR: nada de lo que cambies aquí lo ven los clientes hasta que publiques desde el panel de abajo. La disponibilidad por sucursal y los agotados se siguen aplicando al momento, fuera del borrador.": {
    fr: "Tu modifies le BROUILLON : rien de ce que tu changes ici n'est visible pour les clients tant que tu ne publies pas depuis le panneau plus bas. La disponibilité par succursale et les articles épuisés continuent de s'appliquer tout de suite, hors du brouillon.",
    en: "You are editing the DRAFT: nothing you change here is visible to customers until you publish from the panel below. Per-branch availability and sold-out items still apply right away, outside the draft.",
  },
  "Buscar platillo, sección o grupo…": {
    fr: "Rechercher un article, une section ou un groupe…",
    en: "Search for a dish, section or group…",
  },
  "Buscar platillo": { fr: "Rechercher un article", en: "Search for a dish" },
  "Buscar platillo…": { fr: "Rechercher un article…", en: "Search for a dish…" },
  "{count} resultados para «{query}»": {
    fr: "{count} résultats pour « {query} »",
    en: "{count} results for “{query}”",
  },
  "Ningún platillo coincide con la búsqueda.": {
    fr: "Aucun article ne correspond à la recherche.",
    en: "No dish matches the search.",
  },
  "El menú todavía no tiene platillos.": {
    fr: "Le menu n'a pas encore d'articles.",
    en: "The menu has no dishes yet.",
  },
  "Se usa en 1 platillo": { fr: "Utilisé dans 1 article", en: "Used in 1 dish" },
  "Se usa en {count} platillos": {
    fr: "Utilisé dans {count} articles",
    en: "Used in {count} dishes",
  },
  "Abrir": { fr: "Ouvrir", en: "Open" },
  "Arrastra para reordenar": { fr: "Glisse pour réordonner", en: "Drag to reorder" },
  "Subir {name}": { fr: "Monter {name}", en: "Move {name} up" },
  "Bajar {name}": { fr: "Descendre {name}", en: "Move {name} down" },
  "Subir la sección {name}": {
    fr: "Monter la section {name}",
    en: "Move section {name} up",
  },
  "Bajar la sección {name}": {
    fr: "Descendre la section {name}",
    en: "Move section {name} down",
  },
  "Edición rápida": { fr: "Modification rapide", en: "Quick edit" },
  "Precio de {label}": { fr: "Prix de {label}", en: "Price of {label}" },
  "El precio de «{label}» no es un monto válido.": {
    fr: "Le prix de « {label} » n'est pas un montant valide.",
    en: "The price for “{label}” is not a valid amount.",
  },
  "Duplicar": { fr: "Dupliquer", en: "Duplicate" },
  "Duplicando…": { fr: "Duplication…", en: "Duplicating…" },
  "«{name}» se duplicó como «{copy}»: la copia quedó al final de su sección, lista para editar.": {
    fr: "« {name} » a été dupliqué comme « {copy} » : la copie est à la fin de sa section, prête à modifier.",
    en: "“{name}” was duplicated as “{copy}”: the copy is at the end of its section, ready to edit.",
  },
  " La foto no se pudo copiar: súbela desde el editor de la copia.": {
    fr: " La photo n'a pas pu être copiée : téléverse-la depuis l'éditeur de la copie.",
    en: " The photo could not be copied: upload it from the copy's editor.",
  },
  "No se pudo duplicar el platillo. Inténtalo de nuevo.": {
    fr: "Impossible de dupliquer l'article. Réessaie.",
    en: "Could not duplicate the dish. Try again.",
  },
  "El orden del menú se actualizó.": {
    fr: "L'ordre du menu a été mis à jour.",
    en: "The menu order was updated.",
  },
  "El orden quedó guardado en el BORRADOR.": {
    fr: "L'ordre a été enregistré dans le BROUILLON.",
    en: "The order was saved in the DRAFT.",
  },
  "No se pudo guardar el orden. Inténtalo de nuevo.": {
    fr: "Impossible d'enregistrer l'ordre. Réessaie.",
    en: "Could not save the order. Try again.",
  },
  "«{name}» quedó guardado en el BORRADOR: los clientes lo verán cuando publiques.": {
    fr: "« {name} » a été enregistré dans le BROUILLON : les clients le verront quand tu publieras.",
    en: "“{name}” was saved in the DRAFT: customers will see it when you publish.",
  },
  "Vista previa como cliente": { fr: "Aperçu comme client", en: "Preview as a customer" },
  "Vista previa del menú (como lo ven los clientes)": {
    fr: "Aperçu du menu (tel que les clients le voient)",
    en: "Menu preview (as customers see it)",
  },
  "En el menú en vivo cada cambio se guarda al momento: no hay nada pendiente. Si quieres preparar cambios sin que los vean los clientes, crea un borrador en «Descripción general».": {
    fr: "Dans le menu en ligne, chaque changement s'enregistre tout de suite : il n'y a rien en attente. Si tu veux préparer des changements sans que les clients les voient, crée un brouillon dans « Description générale ».",
    en: "On the live menu every change saves right away: there is nothing pending. If you want to prepare changes without customers seeing them, create a draft in “Overview”.",
  },
  "Ir a Menús": { fr: "Aller à Menus", en: "Go to Menus" },
  "Ir a Categorías": { fr: "Aller à Catégories", en: "Go to Categories" },
  "Ir a Grupos de modificadores": {
    fr: "Aller à Groupes de modificateurs",
    en: "Go to Modifier groups",
  },
  "Más": { fr: "Plus", en: "More" },
  "Seleccionar {name}": { fr: "Sélectionner {name}", en: "Select {name}" },
  "Seleccionar todos los de la lista": {
    fr: "Sélectionner tout dans la liste",
    en: "Select all in the list",
  },
  "1 platillo seleccionado": { fr: "1 article sélectionné", en: "1 dish selected" },
  "{count} platillos seleccionados": {
    fr: "{count} articles sélectionnés",
    en: "{count} dishes selected",
  },
  "Cambiar precio": { fr: "Changer le prix", en: "Change price" },
  "Agregar a una sección": { fr: "Ajouter à une section", en: "Add to a section" },
  "Limpiar selección": { fr: "Effacer la sélection", en: "Clear selection" },
  "Cambiar precio en lote": { fr: "Changer le prix en lot", en: "Bulk price change" },
  "Tipo de cambio de precio": {
    fr: "Type de changement de prix",
    en: "Price change type",
  },
  "Por porcentaje": { fr: "Par pourcentage", en: "By percentage" },
  "Precio fijo": { fr: "Prix fixe", en: "Fixed price" },
  "Valor del cambio de precio": {
    fr: "Valeur du changement de prix",
    en: "Price change value",
  },
  "Escribe el porcentaje, por ejemplo 10 para subir o -10 para bajar.": {
    fr: "Écris le pourcentage, par exemple 10 pour augmenter ou -10 pour baisser.",
    en: "Enter the percentage, for example 10 to raise or -10 to lower.",
  },
  "Escribe el precio nuevo, por ejemplo 12.50.": {
    fr: "Écris le nouveau prix, par exemple 12,50.",
    en: "Enter the new price, for example 12.50.",
  },
  "Revisar y aplicar": { fr: "Vérifier et appliquer", en: "Review and apply" },
  "Sí, aplicar": { fr: "Oui, appliquer", en: "Yes, apply" },
  "Precios actualizados en {count} platillos.": {
    fr: "Prix mis à jour dans {count} articles.",
    en: "Prices updated on {count} dishes.",
  },
  "Precios actualizados en {count} platillos del BORRADOR.": {
    fr: "Prix mis à jour dans {count} articles du BROUILLON.",
    en: "Prices updated on {count} dishes in the DRAFT.",
  },
  "Sección de destino": { fr: "Section de destination", en: "Destination section" },
  "Elige la sección de destino.": {
    fr: "Choisis la section de destination.",
    en: "Choose the destination section.",
  },
  "Se agregaron {count} platillos a «{section}» (los que ya estaban no se duplican).": {
    fr: "{count} articles ajoutés à « {section} » (ceux qui y étaient déjà ne sont pas doublés).",
    en: "{count} dishes added to “{section}” (ones already there are not duplicated).",
  },
  "Esos platillos ya estaban en «{section}»: no cambió nada.": {
    fr: "Ces articles étaient déjà dans « {section} » : rien n'a changé.",
    en: "Those dishes were already in “{section}”: nothing changed.",
  },
  "No se pudo agregar a la sección. Inténtalo de nuevo.": {
    fr: "Impossible d'ajouter à la section. Réessaie.",
    en: "Could not add to the section. Try again.",
  },
  "La lista de platillos para reordenar trae repetidos.": {
    fr: "La liste des articles à réordonner contient des doublons.",
    en: "The list of dishes to reorder contains duplicates.",
  },
  "Uno de los platillos a reordenar ya no está en el menú.": {
    fr: "Un des articles à réordonner n'est plus dans le menu.",
    en: "One of the dishes to reorder is no longer on the menu.",
  },
  "Uno de los platillos ya no está en el borrador.": {
    fr: "Un des articles n'est plus dans le brouillon.",
    en: "One of the dishes is no longer in the draft.",
  },
  "Vas a poner el precio de TODAS las presentaciones de {count} platillos en ${value}. ¿Continuar?": {
    fr: "Tu vas mettre le prix de TOUTES les présentations de {count} articles à {value} $. Continuer ?",
    en: "You are about to set the price of ALL sizes of {count} dishes to ${value}. Continue?",
  },
  "Vas a SUBIR {pct}% el precio de todas las presentaciones de {count} platillos. ¿Continuar?": {
    fr: "Tu vas AUGMENTER de {pct} % le prix de toutes les présentations de {count} articles. Continuer ?",
    en: "You are about to RAISE the price of all sizes of {count} dishes by {pct}%. Continue?",
  },
  "Vas a BAJAR {pct}% el precio de todas las presentaciones de {count} platillos. ¿Continuar?": {
    fr: "Tu vas BAISSER de {pct} % le prix de toutes les présentations de {count} articles. Continuer ?",
    en: "You are about to LOWER the price of all sizes of {count} dishes by {pct}%. Continue?",
  },
  "Vas a agregar {count} platillos a la sección «{section}». No se quitarán de las secciones donde ya están. ¿Continuar?": {
    fr: "Tu vas ajouter {count} articles à la section « {section} ». Ils ne seront pas retirés des sections où ils sont déjà. Continuer ?",
    en: "You are about to add {count} dishes to the “{section}” section. They will not be removed from the sections they are already in. Continue?",
  },
  "Se actualizaron {done} platillos, pero {failed} no se pudieron guardar. Revisa esos platillos en su editor.": {
    fr: "{done} articles ont été mis à jour, mais {failed} n'ont pas pu être enregistrés. Vérifie ces articles dans leur éditeur.",
    en: "{done} dishes were updated, but {failed} could not be saved. Check those dishes in their editor.",
  },
  "Esa sección ya no está en el borrador.": {
    fr: "Cette section n'est plus dans le brouillon.",
    en: "That section is no longer in the draft.",
  },
});

// Mariachi Market (Etapa 7): textos de la vista del cliente del
// supermercado (portada, categorías, fichas, carrito Market). Las
// claves que ya existían («Agotado», «Sin resultados para
// «{query}»», «Gana 3%», «Agregar uno», «Quitar uno», «Cerrar»,
// «Quitar») se reutilizan y no se duplican aquí.
Object.assign(STRINGS, {
  "Vista previa": { fr: "Aperçu", en: "Preview" },
  "Buscar en Mariachi Market": {
    fr: "Rechercher dans Mariachi Market",
    en: "Search Mariachi Market",
  },
  // Deslizamiento Inicio ↔ Market (v4, textos aprobados por Brian).
  "Visita nuestra tienda": {
    fr: "Visitez notre boutique",
    en: "Visit our store",
  },
  "Volver al restaurante": {
    fr: "Retour au restaurant",
    en: "Back to the restaurant",
  },
  "Los más vendidos": { fr: "Les plus vendus", en: "Best sellers" },
  "Ofertas de la semana": {
    fr: "Offres de la semaine",
    en: "Deals of the week",
  },
  "Oferta": { fr: "Offre", en: "Deal" },
  "Agregar al carrito": {
    fr: "Ajouter au panier",
    en: "Add to cart",
  },
  "Todo el Market": { fr: "Tout le Market", en: "All of the Market" },
  "Todo": { fr: "Tout", en: "All" },
  "Cargar más": { fr: "Charger plus", en: "Load more" },
  "Resultados para «{query}»": {
    fr: "Résultats pour « {query} »",
    en: "Results for “{query}”",
  },
  "Solo quedan {n}": {
    fr: "Plus que {n} en stock",
    en: "Only {n} left",
  },
  "Subtotal Market": { fr: "Sous-total Market", en: "Market subtotal" },
  "Entrega en {branch}": {
    fr: "Livraison au {branch}",
    en: "Delivery from {branch}",
  },
  "Recoger en {branch}": {
    fr: "À récupérer au {branch}",
    en: "Pickup at {branch}",
  },
  "Los productos de Mariachi Market aún no se pueden pedir: estarán disponibles muy pronto. No se incluyen en este pedido ni en su total.": {
    fr: "Les produits de Mariachi Market ne peuvent pas encore être commandés : ils seront offerts très bientôt. Ils ne sont pas inclus dans cette commande ni dans son total.",
    en: "Mariachi Market products can't be ordered yet: they'll be available very soon. They are not included in this order or its total.",
  },
});

// Área del repartidor, rediseño aprobado 2026-12-17: su propia
// cabecera, la entrega en curso arriba, tarjetas-ruta, llamada al
// cliente de un toque y la alarma verde con la misma tarjeta de la
// lista. Las claves que ya existían («Aceptar entrega», «Entregas
// disponibles», «Entregadas hoy», «Llegué al restaurante», «Recogí
// el pedido», «Entregado», «En vivo», «Ver detalles», «Clave de
// acceso», «Total (ya pagado en línea)»…) se reutilizan tal cual:
// los pasos conservan su nombre y su significado.
Object.assign(STRINGS, {
  "En línea · avisos activados": {
    fr: "En ligne · alertes activées",
    en: "Online · alerts on",
  },
  "En línea · activa los avisos": {
    fr: "En ligne · active les alertes",
    en: "Online · turn on alerts",
  },
  "En línea · avisos bloqueados": {
    fr: "En ligne · alertes bloquées",
    en: "Online · alerts blocked",
  },
  "En línea · instala la app para los avisos": {
    fr: "En ligne · installe l'app pour les alertes",
    en: "Online · install the app for alerts",
  },
  "Ver el estado de los avisos": {
    fr: "Voir l'état des alertes",
    en: "See alert status",
  },
  "Entregadas": { fr: "Livrées", en: "Delivered" },
  "Recorridos": { fr: "Parcourus", en: "Driven" },
  "En curso": { fr: "En cours", en: "In progress" },
  "Tu entrega en curso": {
    fr: "Ta livraison en cours",
    en: "Your delivery in progress",
  },
  "Tus entregas en curso": {
    fr: "Tes livraisons en cours",
    en: "Your deliveries in progress",
  },
  "Lista {elapsed}": { fr: "Prête {elapsed}", en: "Ready {elapsed}" },
  "A recoger": { fr: "À récupérer", en: "Pickup" },
  "A entregar": { fr: "À livrer", en: "Drop-off" },
  "app. {unit}": { fr: "app. {unit}", en: "unit {unit}" },
  "{total} pagado": { fr: "{total} payé", en: "{total} paid" },
  "En camino al cliente": {
    fr: "En route vers le client",
    en: "On the way to the customer",
  },
  "En camino al restaurante": {
    fr: "En route vers le restaurant",
    en: "On the way to the restaurant",
  },
  "Aceptada": { fr: "Acceptée", en: "Accepted" },
  "En el restaurante": { fr: "Au restaurant", en: "At the restaurant" },
  "Ver la entrega": { fr: "Voir la livraison", en: "See the delivery" },
  "Entrega {code}": { fr: "Livraison {code}", en: "Delivery {code}" },
  "Vas aquí": { fr: "Tu vas ici", en: "You're headed here" },
  "{km} km desde {branch}": {
    fr: "{km} km depuis {branch}",
    en: "{km} km from {branch}",
  },
  "El pedido ya está listo en la cocina": {
    fr: "La commande est prête en cuisine",
    en: "The order is ready in the kitchen",
  },
  "Abrir la ruta en Google Maps": {
    fr: "Ouvrir l'itinéraire dans Google Maps",
    en: "Open directions in Google Maps",
  },
  "Ya llegué: avisar por SMS": {
    fr: "Je suis arrivé : prévenir par SMS",
    en: "I'm here: send a text",
  },
  "Foto de confirmación": {
    fr: "Photo de confirmation",
    en: "Confirmation photo",
  },
  "Al llegar, toma la foto del pedido entregado: es ella la que cierra la entrega.": {
    fr: "En arrivant, prends la photo du sac déposé : c'est elle qui ferme la livraison.",
    en: "When you arrive, take a photo of the delivered order: it's what closes the delivery.",
  },
  "Tomar la foto de confirmación": {
    fr: "Prendre la photo",
    en: "Take the photo",
  },
  "El botón se enciende en cuanto tomas la foto": {
    fr: "Le bouton s'allume dès que la photo est prise",
    en: "The button lights up as soon as the photo is taken",
  },
  "Todo tranquilo, {name}": {
    fr: "Tout est calme, {name}",
    en: "All quiet, {name}",
  },
  "Ahora mismo ninguna entrega espera repartidor. En cuanto una cocina marque un pedido listo, tu teléfono suena solo: no tienes que refrescar nada.": {
    fr: "Aucune livraison n'attend de livreur pour le moment. Dès qu'une cuisine marque une commande prête, ton téléphone sonne — tu n'as rien à rafraîchir.",
    en: "No delivery is waiting for a courier right now. As soon as a kitchen marks an order ready, your phone rings on its own — nothing to refresh.",
  },
  "Estoy vigilando las tres sucursales": {
    fr: "Je surveille les trois succursales",
    en: "I'm watching all three branches",
  },
  "Área del repartidor": { fr: "Espace livreur", en: "Courier area" },
  "Elige tu nombre para ver tus entregas. Este teléfono se acordará y no tendrás que hacerlo otra vez.": {
    fr: "Choisis ton nom pour voir tes livraisons. Ce téléphone s'en souviendra, tu n'auras pas à le refaire.",
    en: "Pick your name to see your deliveries. This phone will remember it, so you won't have to do it again.",
  },
  "¿Tu nombre no está aquí? El dueño lo agrega en Portal → Repartidores.": {
    fr: "Ton nom n'est pas là ? Le patron l'ajoute dans Portail → Livreurs.",
    en: "Your name isn't here? The owner adds it in Portal → Couriers.",
  },
  "Entrega nueva · {branch}": {
    fr: "Nouvelle livraison · {branch}",
    en: "New delivery · {branch}",
  },
  "{n} entregas nuevas · {branch}": {
    fr: "{n} nouvelles livraisons · {branch}",
    en: "{n} new deliveries · {branch}",
  },
  "Entrega asignada · {branch}": {
    fr: "Livraison assignée · {branch}",
    en: "Assigned delivery · {branch}",
  },
  "Lista para recoger": {
    fr: "Prête à récupérer",
    en: "Ready for pickup",
  },
  "La cocina te la asignó": {
    fr: "La cuisine te l'a assignée",
    en: "The kitchen assigned it to you",
  },
  "Volver a mis entregas": {
    fr: "Retour à mes livraisons",
    en: "Back to my deliveries",
  },
  "Mascota de El Mariachi en su coche de entregas": {
    fr: "La mascotte d'El Mariachi dans sa voiture de livraison",
    en: "The El Mariachi mascot in its delivery car",
  },
  "Entregada a las {time} · {branch}": {
    fr: "Livrée à {time} · {branch}",
    en: "Delivered at {time} · {branch}",
  },
});

Object.assign(STRINGS, {
  // Horarios especiales por fecha (2026-12-18): el aviso que ve el
  // cliente en Inicio y el editor de feriados del Portal.
  "Horarios especiales que vienen": {
    fr: "Horaires spéciaux à venir",
    en: "Upcoming special hours",
  },
  "Hoy, {date}": { fr: "Aujourd'hui, {date}", en: "Today, {date}" },
  "Fechas especiales y feriados": {
    fr: "Dates spéciales et jours fériés",
    en: "Special dates and holidays",
  },
  "Una fecha de aquí manda entera sobre el horario de la semana ese día: cerrada no recibe ningún pedido, y con horario propio los pedidos «lo antes posible» y los programados de ese día se quedan dentro de esa apertura y ese cierre. El cliente ve las fechas que vienen avisadas en Inicio con dos semanas de anticipación.":
    {
      fr: "Une date d'ici remplace entièrement l'horaire de la semaine ce jour-là : fermée, elle ne reçoit aucune commande; avec son propre horaire, les commandes « le plus tôt possible » et celles programmées ce jour-là restent dans cette ouverture et cette fermeture. Le client voit les dates à venir annoncées à l'accueil deux semaines à l'avance.",
      en: "A date here replaces the weekly hours entirely that day: closed, it takes no orders at all; with its own hours, that day's “as soon as possible” and scheduled orders stay within that opening and closing. Customers see upcoming dates announced on Home two weeks ahead.",
    },
  "Esta sucursal no tiene fechas especiales: corre siempre con su horario de la semana.":
    {
      fr: "Cette succursale n'a pas de dates spéciales : elle suit toujours son horaire de la semaine.",
      en: "This branch has no special dates: it always runs on its weekly hours.",
    },
  "Fecha especial {n}": { fr: "Date spéciale {n}", en: "Special date {n}" },
  "Cerrada el {date}": { fr: "Fermée le {date}", en: "Closed on {date}" },
  "Apertura del {date}": { fr: "Ouverture du {date}", en: "Opening on {date}" },
  "Cierre del {date}": { fr: "Fermeture du {date}", en: "Closing on {date}" },
  "Quitar la fecha {date}": {
    fr: "Retirer la date {date}",
    en: "Remove the date {date}",
  },
  "+ Agregar fecha especial": {
    fr: "+ Ajouter une date spéciale",
    en: "+ Add a special date",
  },
  "Revisa las fechas especiales: cada fecha necesita su día del calendario.":
    {
      fr: "Vérifie les dates spéciales : chaque date a besoin de son jour du calendrier.",
      en: "Check the special dates: each one needs its calendar day.",
    },
  "Revisa las fechas especiales: «{date}» no es una fecha real.": {
    fr: "Vérifie les dates spéciales : « {date} » n'est pas une vraie date.",
    en: "Check the special dates: “{date}” isn't a real date.",
  },
  "Revisa las fechas especiales: la fecha {date} está repetida, deja una sola.":
    {
      fr: "Vérifie les dates spéciales : la date {date} est en double, laisse-en une seule.",
      en: "Check the special dates: {date} appears twice, keep just one.",
    },
  "Revisa las fechas especiales: la fecha {date} trae una hora que no es real.":
    {
      fr: "Vérifie les dates spéciales : la date {date} a une heure qui n'est pas réelle.",
      en: "Check the special dates: {date} has a time that isn't real.",
    },
  "Revisa las fechas especiales: el {date} el cierre debe ser después de la apertura, o marca el día cerrado.":
    {
      fr: "Vérifie les dates spéciales : le {date}, la fermeture doit être après l'ouverture, ou marque le jour fermé.",
      en: "Check the special dates: on {date} closing must be after opening, or mark the day closed.",
    },
  "Hoy todas las sucursales están cerradas. Vuelve otro día.": {
    fr: "Toutes les succursales sont fermées aujourd'hui. Reviens un autre jour.",
    en: "All branches are closed today. Come back another day.",
  },
  "Las tres sucursales cierran hoy; vuelve otro día.": {
    fr: "Toutes les succursales sont fermées aujourd'hui. Reviens un autre jour.",
    en: "All branches are closed today. Come back another day.",
  },
});

Object.assign(STRINGS, {
  // Pedidos sin pagar (2026-12-19): la sección del Portal donde el
  // encargado ve los intentos de tarjeta que Cocina ya no muestra.
  "Pedidos sin pagar": { fr: "Commandes non payées", en: "Unpaid orders" },
  "Intentos de tarjeta sin confirmar y pedidos de «paga al recoger»: anula un duplicado sin que Cocina se entere":
    {
      fr: "Tentatives de carte non confirmées et commandes « paie à la récupération » : annule un doublon sans que la cuisine le voie",
      en: "Unconfirmed card attempts and pay-at-pickup orders: void a duplicate without the kitchen ever seeing it",
    },
  "Abrir Pedidos sin pagar: intentos de tarjeta sin confirmar y duplicados por anular":
    {
      fr: "Ouvrir les commandes non payées : tentatives de carte non confirmées et doublons à annuler",
      en: "Open unpaid orders: unconfirmed card attempts and duplicates to void",
    },
  "Intentos de tarjeta sin confirmar y duplicados por anular; Cocina no los ve":
    {
      fr: "Tentatives de carte non confirmées et doublons à annuler; la cuisine ne les voit pas",
      en: "Unconfirmed card attempts and duplicates to void; the kitchen doesn't see them",
    },
  "Tarjeta sin confirmar": { fr: "Carte non confirmée", en: "Card not confirmed" },
  "Programado {time}": { fr: "Programmé {time}", en: "Scheduled {time}" },
  "Ojo: la cocina ya lo avanzó, así que sigue visible en el tablero.": {
    fr: "Attention : la cuisine l'a déjà fait avancer, donc il reste visible sur le tableau.",
    en: "Careful: the kitchen already moved it along, so it's still on the board.",
  },
  "¿Anular el pedido {code} de {name}? Su tarjeta no se cobró: se cierra su página de pago y se libera lo que apartó. No se le manda ningún mensaje al cliente.":
    {
      fr: "Annuler la commande {code} de {name}? Sa carte n'a pas été débitée : sa page de paiement se ferme et ce qu'elle réservait est libéré. Aucun message n'est envoyé au client.",
      en: "Void order {code} from {name}? Their card wasn't charged: the payment page closes and anything it held is released. The customer gets no message.",
    },
  "¿Anular el pedido {code} de {name}? Este sí está en Cocina y saldrá del tablero al instante. No se le manda ningún mensaje al cliente.":
    {
      fr: "Annuler la commande {code} de {name}? Celle-ci est bien en cuisine et elle quittera le tableau tout de suite. Aucun message n'est envoyé au client.",
      en: "Void order {code} from {name}? This one is in the kitchen and will leave the board right away. The customer gets no message.",
    },
  "Anulando…": { fr: "Annulation…", en: "Voiding…" },
  "Sí, anular": { fr: "Oui, annuler", en: "Yes, void it" },
  "Anular este pedido": { fr: "Annuler cette commande", en: "Void this order" },
  "El pedido {code} quedó anulado. No se cobró nada.": {
    fr: "La commande {code} est annulée. Rien n'a été débité.",
    en: "Order {code} is voided. Nothing was charged.",
  },
  "No se pudieron cargar los pedidos sin pagar.": {
    fr: "Impossible de charger les commandes non payées.",
    en: "The unpaid orders couldn't be loaded.",
  },
  "Estos no salen en Cocina ni hacen sonar nada: el cliente abrió el pago y todavía no se confirma. Si se paga, el pedido entra al tablero y suena una vez; si no, caduca solo a los {n} minutos de creado. Anula aquí un duplicado sin esperar.":
    {
      fr: "Celles-ci n'apparaissent pas en cuisine et ne font rien sonner : le client a ouvert le paiement et il n'est pas encore confirmé. Si le paiement passe, la commande entre sur le tableau et sonne une fois; sinon, elle expire seule {n} minutes après sa création. Annule un doublon ici sans attendre.",
      en: "These don't show up in the kitchen and don't ring anything: the customer opened the payment and it still isn't confirmed. If it gets paid, the order joins the board and rings once; if not, it expires on its own {n} minutes after it was created. Void a duplicate here without waiting.",
    },
  "Ahora mismo no hay ningún intento de tarjeta sin confirmar.": {
    fr: "Il n'y a aucune tentative de carte non confirmée en ce moment.",
    en: "There are no unconfirmed card attempts right now.",
  },
  "Estos son pedidos reales y sí están en Cocina. Anula uno solo si es un duplicado o el cliente ya avisó que no viene.":
    {
      fr: "Celles-ci sont de vraies commandes et elles sont bien en cuisine. Annule-en une seulement si c'est un doublon ou si le client a déjà dit qu'il ne viendra pas.",
      en: "These are real orders and they are in the kitchen. Void one only if it's a duplicate or the customer already said they aren't coming.",
    },
  "No hay pedidos de «paga al recoger» vivos.": {
    fr: "Aucune commande « paie à la récupération » en cours.",
    en: "No pay-at-pickup orders are live.",
  },
  "Un pedido ya pagado nunca se anula desde aquí: si hay que devolver el dinero, eso va por el reembolso.":
    {
      fr: "Une commande déjà payée ne s'annule jamais d'ici : s'il faut rendre l'argent, ça passe par le remboursement.",
      en: "An order that's already paid is never voided from here: if money has to go back, that goes through a refund.",
    },
  "El estado de tu pedido acaba de cambiar. Actualiza la pantalla e inténtalo de nuevo.":
    {
      fr: "L'état de ta commande vient de changer. Actualise l'écran et réessaie.",
      en: "Your order's status just changed. Refresh the screen and try again.",
    },
});

Object.assign(STRINGS, {
  // Trazabilidad del pago (2026-12-19).
  "Pedido El Mariachi {code} · {branch}": {
    fr: "Commande El Mariachi {code} · {branch}",
    en: "El Mariachi order {code} · {branch}",
  },
  "Cobro confirmado": { fr: "Paiement confirmé", en: "Charge confirmed" },
});

Object.assign(STRINGS, {
  "Descartar aviso": { fr: "Ignorer l'alerte", en: "Dismiss alert" },
  "El pedido sigue en «Nuevos»; solo se calla este aviso.": {
    fr: "La commande reste dans « Nouvelles »; seule cette alerte se tait.",
    en: "The order stays in “New”; only this alert goes quiet.",
  },
});

Object.assign(STRINGS, {
  "El pago con tarjeta de este pedido todavía no se confirma: no entra a cocina hasta que Stripe lo confirme.": {
    fr: "Le paiement par carte de cette commande n'est pas encore confirmé : elle n'entre pas en cuisine avant la confirmation de Stripe.",
    en: "This order's card payment isn't confirmed yet: it doesn't enter the kitchen until Stripe confirms it.",
  },
  "Este pedido ya está anulado o cancelado.": { fr: "Cette commande est déjà annulée.", en: "This order is already voided or cancelled." },
  "Este pedido ya está pagado: desde aquí nunca se anula un pago. Si hay que devolver el dinero, eso va por el reembolso.": {
    fr: "Cette commande est déjà payée : on n'annule jamais un paiement d'ici. Si l'argent doit revenir, ça passe par le remboursement.",
    en: "This order is already paid: a payment is never voided from here. If money has to go back, that goes through a refund.",
  },
  "Este pedido no es un pedido sin pagar (su pago ya se resolvió), así que esta vía no lo toca.": {
    fr: "Cette commande n'est pas non payée (son paiement est déjà réglé), donc cette voie n'y touche pas.",
    en: "This isn't an unpaid order (its payment is already settled), so this path won't touch it.",
  },
  "Este pedido ya se completó y no se puede anular desde aquí.": {
    fr: "Cette commande est déjà terminée et ne peut pas être annulée d'ici.",
    en: "This order is already completed and can't be voided from here.",
  },
  "Stripe ya cobró este pedido y su confirmación viene en camino: no se anuló nada. En unos segundos aparecerá pagado en Cocina.": {
    fr: "Stripe a déjà débité cette commande et sa confirmation arrive : rien n'a été annulé. Elle apparaîtra payée en cuisine dans quelques secondes.",
    en: "Stripe already charged this order and its confirmation is on the way: nothing was voided. It'll show up paid in the kitchen in a few seconds.",
  },
  "El estado del pedido acaba de cambiar (pudo pagarse o anularse en este instante). Actualiza la lista antes de intentarlo otra vez.": {
    fr: "L'état de la commande vient de changer (elle a pu être payée ou annulée à l'instant). Actualise la liste avant de réessayer.",
    en: "The order's status just changed (it may have been paid or voided this instant). Refresh the list before trying again.",
  },
});
