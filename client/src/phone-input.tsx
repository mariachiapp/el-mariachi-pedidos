// ---------- Teléfono internacional del cliente ----------
//
// El cliente elige el país de su número (su «lada») en un selector
// buscable y escribe su número nacional: el valor que viaja y se
// guarda es el número internacional completo («+52 55…», «+1 514…»).
// Mucha clientela de Montréal trae números de otros países y sin la
// lada el número quedaba mal guardado y los SMS nunca llegaban.
//
// Sin dependencias nuevas: los nombres de país salen de
// Intl.DisplayNames en el idioma de la app (es/fr/en) y la bandera se
// calcula del código ISO. La tabla guarda solo ISO, lada y el largo
// típico del número nacional (mín–máx) para validar sin exagerar.

import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "./i18n";

export interface PhoneCountry {
  iso: string;
  dial: string;
  min: number;
  max: number;
}

const C = (iso: string, dial: string, min: number, max: number): PhoneCountry => ({
  iso,
  dial,
  min,
  max,
});

// ISO, lada y largo típico del número nacional (sin la lada).
export const PHONE_COUNTRIES: PhoneCountry[] = [
  C("CA", "1", 10, 10),
  C("MX", "52", 10, 10),
  C("US", "1", 10, 10),
  C("AF", "93", 9, 9),
  C("AL", "355", 9, 9),
  C("DE", "49", 10, 11),
  C("AD", "376", 6, 6),
  C("AO", "244", 9, 9),
  C("SA", "966", 9, 9),
  C("DZ", "213", 9, 9),
  C("AR", "54", 10, 11),
  C("AM", "374", 8, 8),
  C("AU", "61", 9, 9),
  C("AT", "43", 10, 11),
  C("AZ", "994", 9, 9),
  C("BS", "1", 10, 10),
  C("BD", "880", 10, 10),
  C("BB", "1", 10, 10),
  C("BE", "32", 8, 9),
  C("BZ", "501", 7, 7),
  C("BJ", "229", 8, 10),
  C("BO", "591", 8, 8),
  C("BA", "387", 8, 9),
  C("BR", "55", 10, 11),
  C("BG", "359", 8, 9),
  C("BF", "226", 8, 8),
  C("KH", "855", 8, 9),
  C("CM", "237", 9, 9),
  C("CL", "56", 9, 9),
  C("CN", "86", 11, 11),
  C("CY", "357", 8, 8),
  C("CO", "57", 10, 10),
  C("CG", "242", 9, 9),
  C("CD", "243", 9, 9),
  C("KR", "82", 9, 10),
  C("CI", "225", 10, 10),
  C("CR", "506", 8, 8),
  C("HR", "385", 8, 9),
  C("CU", "53", 8, 8),
  C("DK", "45", 8, 8),
  C("DO", "1", 10, 10),
  C("EC", "593", 9, 9),
  C("EG", "20", 10, 10),
  C("SV", "503", 8, 8),
  C("AE", "971", 9, 9),
  C("SK", "421", 9, 9),
  C("SI", "386", 8, 8),
  C("ES", "34", 9, 9),
  C("EE", "372", 7, 8),
  C("ET", "251", 9, 9),
  C("PH", "63", 10, 10),
  C("FI", "358", 9, 10),
  C("FR", "33", 9, 9),
  C("GA", "241", 7, 8),
  C("GE", "995", 9, 9),
  C("GH", "233", 9, 9),
  C("GR", "30", 10, 10),
  C("GD", "1", 10, 10),
  C("GT", "502", 8, 8),
  C("GN", "224", 9, 9),
  C("GQ", "240", 9, 9),
  C("HT", "509", 8, 8),
  C("HN", "504", 8, 8),
  C("HK", "852", 8, 8),
  C("HU", "36", 8, 9),
  C("IN", "91", 10, 10),
  C("ID", "62", 9, 12),
  C("IQ", "964", 10, 10),
  C("IR", "98", 10, 10),
  C("IE", "353", 9, 9),
  C("IS", "354", 7, 7),
  C("IL", "972", 9, 9),
  C("IT", "39", 9, 10),
  C("JM", "1", 10, 10),
  C("JP", "81", 10, 10),
  C("JO", "962", 9, 9),
  C("KZ", "7", 10, 10),
  C("KE", "254", 9, 9),
  C("KW", "965", 8, 8),
  C("LA", "856", 10, 10),
  C("LV", "371", 8, 8),
  C("LB", "961", 7, 8),
  C("LY", "218", 9, 9),
  C("LT", "370", 8, 8),
  C("LU", "352", 9, 9),
  C("MG", "261", 9, 9),
  C("MY", "60", 9, 10),
  C("ML", "223", 8, 8),
  C("MA", "212", 9, 9),
  C("MU", "230", 7, 8),
  C("MR", "222", 8, 8),
  C("MD", "373", 8, 8),
  C("MC", "377", 8, 8),
  C("ME", "382", 8, 8),
  C("MZ", "258", 9, 9),
  C("MM", "95", 8, 10),
  C("NA", "264", 9, 9),
  C("NP", "977", 10, 10),
  C("NI", "505", 8, 8),
  C("NE", "227", 8, 8),
  C("NG", "234", 10, 10),
  C("NO", "47", 8, 8),
  C("NZ", "64", 8, 10),
  C("OM", "968", 8, 8),
  C("NL", "31", 9, 9),
  C("PK", "92", 10, 10),
  C("PS", "970", 9, 9),
  C("PA", "507", 7, 8),
  C("PY", "595", 9, 9),
  C("PE", "51", 9, 9),
  C("PL", "48", 9, 9),
  C("PT", "351", 9, 9),
  C("PR", "1", 10, 10),
  C("QA", "974", 8, 8),
  C("GB", "44", 10, 10),
  C("CF", "236", 8, 8),
  C("CZ", "420", 9, 9),
  C("MK", "389", 8, 8),
  C("RO", "40", 9, 9),
  C("RU", "7", 10, 10),
  C("SN", "221", 9, 9),
  C("RS", "381", 8, 9),
  C("SG", "65", 8, 8),
  C("SY", "963", 9, 9),
  C("LK", "94", 9, 9),
  C("ZA", "27", 9, 9),
  C("SD", "249", 9, 9),
  C("SE", "46", 7, 9),
  C("CH", "41", 9, 9),
  C("SR", "597", 6, 7),
  C("TH", "66", 9, 9),
  C("TW", "886", 9, 9),
  C("TZ", "255", 9, 9),
  C("TD", "235", 8, 8),
  C("TT", "1", 10, 10),
  C("TN", "216", 8, 8),
  C("TR", "90", 10, 10),
  C("UA", "380", 9, 9),
  C("UG", "256", 9, 9),
  C("UY", "598", 8, 9),
  C("UZ", "998", 9, 9),
  C("VE", "58", 10, 10),
  C("VN", "84", 9, 10),
  C("YE", "967", 9, 9),
  C("ZM", "260", 9, 9),
  C("ZW", "263", 9, 9),
];

const BY_ISO = new Map(PHONE_COUNTRIES.map((c) => [c.iso, c]));
const CANADA: PhoneCountry = BY_ISO.get("CA")!;
const BY_DIAL_DESC = [...PHONE_COUNTRIES].sort(
  (a, b) => b.dial.length - a.dial.length,
);
// Los tres países de casi toda la clientela van primero en la lista.
const PINNED_ISOS = ["CA", "MX", "US"];

const COUNTRY_STORAGE_KEY = "mariachi.phoneCountry";

export function flagEmoji(iso: string): string {
  return iso
    .toUpperCase()
    .replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)));
}

export function countryName(iso: string, lang: string): string {
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(iso) ?? iso;
  } catch {
    return iso;
  }
}

function preferredPhoneCountry(): PhoneCountry {
  try {
    const saved = window.localStorage.getItem(COUNTRY_STORAGE_KEY);
    if (saved && BY_ISO.has(saved)) return BY_ISO.get(saved)!;
  } catch {
    // Sin almacenamiento: Canadá por defecto.
  }
  return CANADA;
}

function savePreferredPhoneCountry(iso: string) {
  try {
    window.localStorage.setItem(COUNTRY_STORAGE_KEY, iso);
  } catch {
    // Sin almacenamiento: no pasa nada.
  }
}

function matchByDial(digits: string): {
  country: PhoneCountry;
  national: string;
} | null {
  for (const country of BY_DIAL_DESC) {
    if (!digits.startsWith(country.dial)) continue;
    const national = digits.slice(country.dial.length);
    if (national.length >= country.min - 1 && national.length <= country.max + 1) {
      return { country, national };
    }
  }
  return null;
}

// Separa un valor guardado o escrito en país + número nacional. Un
// número de 10 dígitos (o de 11 empezando en 1) se lee como Canadá,
// que es como la app lo ha guardado siempre.
export function parsePhoneValue(value: string): {
  country: PhoneCountry;
  national: string;
} {
  const raw = (value ?? "").trim();
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return { country: preferredPhoneCountry(), national: "" };
  if (raw.startsWith("+") || digits.length > 11) {
    const match = matchByDial(digits);
    if (match) return match;
  }
  if (digits.length === 10) return { country: CANADA, national: digits };
  if (digits.length === 11 && digits.startsWith("1")) {
    return { country: CANADA, national: digits.slice(1) };
  }
  if (digits.length >= 11) {
    const match = matchByDial(digits);
    if (match) return match;
  }
  return { country: preferredPhoneCountry(), national: digits };
}

export function composePhoneValue(
  country: PhoneCountry,
  national: string,
): string {
  const digits = national.replace(/[^0-9]/g, "");
  return digits ? `+${country.dial}${digits}` : "";
}

// Válido si el número nacional tiene el largo típico de su país y el
// total no pasa de 15 dígitos (el máximo del formato internacional).
export function isValidPhoneValue(value: string): boolean {
  const { country, national } = parsePhoneValue(value);
  return (
    national.length >= country.min &&
    national.length <= country.max &&
    country.dial.length + national.length <= 15
  );
}

function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

export function PhoneInput({
  id,
  value,
  onChange,
  className,
  inputClassName,
  ariaLabel,
  placeholder,
  inputProps,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  // Clases del contenedor (márgenes).
  className?: string;
  // Clases del campo del número, para conservar el estilo de cada formulario.
  inputClassName?: string;
  ariaLabel?: string;
  placeholder?: string;
  inputProps?: Record<string, unknown>;
}) {
  const { lang, t } = useLang();
  // El país y el texto nacional son estado PROPIO del componente: lo
  // que la persona escribe es la fuente de verdad y el campo muestra
  // exactamente eso. Antes el campo se re-derivaba del valor compuesto
  // del padre en cada render (value={parsePhoneValue(value).national})
  // y el parseo de un número a medio escribir — cuya parte nacional
  // aún no alcanza el largo mínimo de su lada — devolvía TODOS los
  // dígitos, lada incluida, como «nacional»: cada tecla sumaba una
  // «1» fantasma al frente. Ahora el valor del padre solo se vuelve a
  // parsear cuando cambia DESDE FUERA (p. ej. se carga el teléfono
  // guardado o se limpia el formulario), nunca cuando es el eco del
  // último onChange de este mismo componente.
  const [initialParsed] = useState(() => parsePhoneValue(value));
  const [countryIso, setCountryIso] = useState(initialParsed.country.iso);
  const [national, setNational] = useState(initialParsed.national);
  const lastEmitted = useRef(value);
  const country = BY_ISO.get(countryIso) ?? CANADA;

  useEffect(() => {
    if (value === lastEmitted.current) return;
    const next = parsePhoneValue(value);
    lastEmitted.current = value;
    setCountryIso(next.country.iso);
    setNational(next.national);
  }, [value]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open ]);

  const names = useMemo(() => {
    const displays = (["es", "fr", "en"] as const).map((l) => {
      try {
        return new Intl.DisplayNames([l], { type: "region" });
      } catch {
        return null;
      }
    });
    const map = new Map<string, string[]>();
    for (const c of PHONE_COUNTRIES) {
      map.set(
        c.iso,
        displays
          .map((d) => {
            try {
              return d?.of(c.iso) ?? "";
            } catch {
              return "";
            }
          })
          .filter(Boolean),
      );
    }
    return map;
  }, []);

  const results = useMemo(() => {
    const ordered = [
      ...PINNED_ISOS.map((iso) => BY_ISO.get(iso)!),
      ...PHONE_COUNTRIES.filter((c) => !PINNED_ISOS.includes(c.iso)).sort(
        (a, b) =>
          countryName(a.iso, lang).localeCompare(countryName(b.iso, lang), lang),
      ),
    ];
    const q = normalizeSearch(query.trim());
    const qDigits = query.replace(/[^0-9]/g, "");
    if (!q && !qDigits) return ordered;
    return ordered.filter((c) => {
      if (qDigits && c.dial.startsWith(qDigits)) return true;
      if (!q) return false;
      if (c.iso.toLowerCase() === q) return true;
      return (names.get(c.iso) ?? []).some((name) =>
        normalizeSearch(name).includes(q),
      );
    });
  }, [query, lang, names]);

  const choose = (next: PhoneCountry) => {
    setCountryIso(next.iso);
    savePreferredPhoneCountry(next.iso);
    setOpen(false);
    setQuery("");
    const composed = composePhoneValue(next, national);
    lastEmitted.current = composed;
    onChange(composed);
  };

  return (
    <div className={className}>
      <div className="flex gap-2">
        <button
          type="button"
          aria-label={t("Elige el país de tu teléfono")}
          onClick={() => setOpen(true)}
          className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--space-surface-alt)] px-3 font-semibold outline-none focus:ring-2 focus:ring-black"
        >
          <span aria-hidden="true" className="text-lg leading-none">
            {flagEmoji(country.iso)}
          </span>
          <span>+{country.dial}</span>
          <svg
            aria-hidden="true"
            viewBox="0 0 12 12"
            className="size-3 opacity-60"
            fill="none"
          >
            <path
              d="M2.5 4.5 6 8l3.5-3.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <input
          {...inputProps}
          id={id}
          aria-label={ariaLabel}
          type="tel"
          autoComplete="tel-national"
          inputMode="tel"
          value={national}
          onChange={(event) => {
            const digits = event.target.value
              .replace(/[^0-9]/g, "")
              .slice(0, 15 - country.dial.length);
            setNational(digits);
            const composed = composePhoneValue(country, digits);
            lastEmitted.current = composed;
            onChange(composed);
          }}
          placeholder={placeholder}
          className={
            inputClassName ??
            "min-h-12 min-w-0 flex-1 rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
          }
        />
      </div>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={t("Elige el país de tu teléfono")}
        >
          <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-2xl bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
            <h3 className="text-xl font-extrabold">
              {t("Elige el país de tu teléfono")}
            </h3>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Buscar país o lada")}
              aria-label={t("Buscar país o lada")}
              autoFocus
              className="mt-3 min-h-12 w-full rounded-lg bg-[var(--space-surface-alt)] px-4 py-2 outline-none placeholder:text-[#9a9a9a] focus:ring-2 focus:ring-black"
            />
            <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
              {results.length ? (
                results.map((c) => (
                  <button
                    key={c.iso}
                    type="button"
                    onClick={() => choose(c)}
                    className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-[var(--space-surface-alt)]"
                  >
                    <span aria-hidden="true" className="text-xl leading-none">
                      {flagEmoji(c.iso)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {countryName(c.iso, lang)}
                    </span>
                    <span className="shrink-0 text-[var(--dim)]">
                      +{c.dial}
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-2 py-4 text-sm text-[var(--dim)]">
                  {t("No se encontró ese país.")}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setQuery("");
              }}
              className="mt-3 flex min-h-12 w-full shrink-0 items-center justify-center rounded-xl bg-[var(--space-surface-alt)] px-4 font-bold"
            >
              {t("Cancelar")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
