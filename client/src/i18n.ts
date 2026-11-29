// Idioma de la interfaz en el cliente: contexto de React sobre las
// tablas compartidas de server/src/i18n.ts. El idioma elegido se
// guarda en el dispositivo (localStorage) y viaja en cada pedido,
// para que los SMS al cliente y la página de pago de Stripe salgan
// en el mismo idioma que eligió al pedir.

import { createContext, useContext } from "react";
import {
isLang,
menuText,
translate,
translateLabelText,
translateServerMessage,
type Lang,
} from "../../server/src/i18n";

export type { Lang };

export interface LangApi {
  lang: Lang;
  setLang: (lang: Lang) => void;
  // Texto de interfaz (clave = texto en español).
  t: (spanish: string, vars?: Record<string, string | number>) => string;
  // Texto del menú (platillo, descripción, opción…).
  tx: (spanish: string) => string;
  // Etiqueta completa de una línea del pedido, como la guardó el
  // servidor («Tacos · 3 de Pastor · Salsas: …»).
  tlabel: (label: string) => string;
  // Mensaje de error que vino del servidor.
  terr: (message: string) => string;
}

export function makeLangApi(lang: Lang, setLang: (lang: Lang) => void): LangApi {
  return {
    lang,
    setLang,
    t: (spanish, vars) => translate(lang, spanish, vars),
    tx: (spanish) => menuText(lang, spanish),
    tlabel: (label) => translateLabelText(lang, label),
    terr: (message) => translateServerMessage(lang, message),
  };
}

export const LangContext = createContext<LangApi>(
  makeLangApi("fr", () => {}),
);

export function useLang(): LangApi {
  return useContext(LangContext);
}

const STORAGE_KEY = "mariachi.lang";

export function initialLang(): Lang {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    // Sin almacenamiento disponible: francés por defecto.
  }
  return "fr";
}

export function persistLang(lang: Lang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // El idioma simplemente no queda guardado en este dispositivo.
  }
}
