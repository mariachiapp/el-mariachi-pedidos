// Pantalla «Ahora sirviendo»: el tablero de la TV del restaurante,
// como el de las cadenas grandes. Es una página más de la misma app
// (se abre con ?vista=pantalla, sin sesión: solo muestra CÓDIGOS de
// pedidos para recoger o de «Comer aquí», ningún dato del cliente).
// La sucursal se elige una vez en el propio televisor y queda
// guardada en ese aparato; el tablero se refresca solo cada 3
// segundos (React Query pausa el sondeo con la pestaña oculta y lo
// retoma al volver, y refresca al recuperar el foco), mantiene la
// pantalla encendida con Wake Lock y puede sonar un timbre SUAVE
// —solo si el personal lo activa con un toque, como mandan los
// navegadores— cuando un código nuevo cae en «Listo».

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BRANCHES, type Branch } from "../../server/src/catalog";
import { api } from "./api";
import { useLang, type Lang } from "./i18n";
import logoImg from "./assets/logo-wordmark.jpg";

const BOARD_BRANCH_KEY = "mariachi.board.branch";

// El nombre corto de la sucursal (la misma regla del selector de
// Inicio: sin número cívico ni tipo de vía), para el encabezado.
function shortBranchName(branch: string): string {
  const match = branch.match(
    /^\s*\d+\s+(?:boulevard|boul\.?|rue|avenue|av\.?|chemin|blvd\.?)\s+(.+)$/i,
  );
  return match?.[1] ?? branch;
}

function loadBoardBranch(): Branch | null {
  try {
    const saved = window.localStorage.getItem(BOARD_BRANCH_KEY);
    if (saved && (BRANCHES as readonly string[]).includes(saved)) {
      return saved as Branch;
    }
  } catch {
    // Sin almacenamiento: se elige en cada visita.
  }
  return null;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

type BoardEntry = { code: string; state: "preparing" | "ready"; kind: "llevar" | "sala" };

export function ServingBoardView() {
  const { t, lang, setLang } = useLang();
  const [branch, setBranch] = useState<Branch | null>(loadBoardBranch);
  const [soundOn, setSoundOn] = useState(false);
  const audioRef = useRef<AudioContext | null>(null);
  // Códigos que ACABAN de caer en «Listo» (laten unos segundos) y
  // el conjunto anterior de listos, para detectar los nuevos.
  const [freshCodes, setFreshCodes] = useState<ReadonlySet<string>>(new Set());
  const prevReadyRef = useRef<ReadonlySet<string>>(new Set());
  // La primera foto de una sucursal NO late: laten solo los
  // códigos que caen en «Listo» con el tablero ya abierto.
  const boardSeenRef = useRef(false);
  const freshTimersRef = useRef<number[]>([]);

  const boardQuery = useQuery({
    queryKey: ["serving-board", branch],
    queryFn: () => api.getServingBoard({ branch: branch as Branch }),
    enabled: branch != null,
    refetchInterval: 3000,
    refetchOnWindowFocus: true,
  });
  const orders: BoardEntry[] = boardQuery.data?.orders ?? [];
  const preparing = orders.filter((order) => order.state === "preparing");
  const ready = orders.filter((order) => order.state === "ready");

  // Pantalla encendida mientras el tablero vive (el mismo patrón
  // del repartidor en ruta): el sistema suelta el bloqueo al
  // ocultar la página y al volver se pide otra vez. Sin soporte,
  // el tablero sigue igual.
  useEffect(() => {
    let sentinel: WakeLockSentinelLike | null = null;
    let disposed = false;
    const request = async () => {
      try {
        const wakeLock = (
          navigator as Navigator & {
            wakeLock?: {
              request: (
                type: "screen",
              ) => Promise<WakeLockSentinelLike>;
            };
          }
        ).wakeLock;
        if (!wakeLock) return;
        sentinel = await wakeLock.request("screen");
        if (disposed) {
          void sentinel.release().catch(() => {});
        }
      } catch {
        // Sin bloqueo disponible: el tablero sigue igual.
      }
    };
    void request();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void request();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, []);

  // Timbre suave propio (dos notas de seno, volumen bajo): NUNCA
  // la cadena fuerte de la cocina. El contexto nace con el toque
  // de «Activar sonido»; sin ese toque, el tablero es silencioso.
  const playSoftChime = () => {
    const ctx = audioRef.current;
    if (!ctx || !soundOn) return;
    try {
      if (ctx.state !== "running") void ctx.resume();
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
      master.connect(ctx.destination);
      for (const [offset, freq] of [
        [0, 1318.5],
        [0.14, 1760],
      ] as const) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = freq;
        osc.connect(master);
        osc.start(now + offset);
        osc.stop(now + offset + 0.3);
      }
    } catch {
      // Sin audio disponible: el destello visual sigue avisando.
    }
  };

  // Detectar los códigos que acaban de quedar listos: laten y, si
  // el sonido está activado, suena el timbre suave una sola vez.
  useEffect(() => {
    if (boardQuery.data === undefined) return;
    const readyNow = new Set(ready.map((order) => order.code));
    if (!boardSeenRef.current) {
      boardSeenRef.current = true;
      prevReadyRef.current = readyNow;
      return;
    }
    const fresh = [...readyNow].filter(
      (code) => !prevReadyRef.current.has(code),
    );
    prevReadyRef.current = readyNow;
    if (fresh.length === 0) return;
    setFreshCodes((current) => new Set([...current, ...fresh]));
    playSoftChime();
    const timer = window.setTimeout(() => {
      setFreshCodes((current) => {
        const next = new Set(current);
        for (const code of fresh) next.delete(code);
        return next;
      });
    }, 2600);
    freshTimersRef.current.push(timer);
    // playSoftChime se lee del ref de estado en cada corrida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready.map((order) => order.code).join(",")]);

  useEffect(
    () => () => {
      for (const timer of freshTimersRef.current) {
        window.clearTimeout(timer);
      }
    },
    [],
  );

  const toggleSound = () => {
    if (soundOn) {
      setSoundOn(false);
      return;
    }
    try {
      if (!audioRef.current) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (Ctor) audioRef.current = new Ctor();
      }
      if (audioRef.current?.state !== "running") {
        void audioRef.current?.resume();
      }
    } catch {
      // Sin audio en este navegador: el botón no prende nada.
      return;
    }
    setSoundOn(true);
  };

  const chooseBranch = (next: Branch) => {
    try {
      window.localStorage.setItem(BOARD_BRANCH_KEY, next);
    } catch {
      // Sin almacenamiento: la elección vive en esta visita.
    }
    prevReadyRef.current = new Set();
    boardSeenRef.current = false;
    setBranch(next);
  };

  const changeBranch = () => {
    try {
      window.localStorage.removeItem(BOARD_BRANCH_KEY);
    } catch {
      // Sin almacenamiento: basta con volver al selector.
    }
    prevReadyRef.current = new Set();
    boardSeenRef.current = false;
    setBranch(null);
  };

  const cornerControls = (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="group"
        aria-label={t("Idioma")}
        className="flex overflow-hidden rounded-full bg-[var(--space-surface-alt)] text-xs font-bold"
      >
        {(["fr", "es", "en"] as Lang[]).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={lang === option}
            onClick={() => setLang(option)}
            className={
              "min-h-9 px-2.5 uppercase " +
              (lang === option ? "bg-black text-white" : "text-[var(--dim)]")
            }
          >
            {option}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={toggleSound}
        aria-pressed={soundOn}
        className={
          "flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold " +
          (soundOn
            ? "bg-[#e6f7ee] text-[#067647]"
            : "bg-[var(--space-surface-alt)] text-[var(--dim)]")
        }
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M11 5L6.5 9H3v6h3.5L11 19z" />
          <path d="M15 9.5a4 4 0 0 1 0 5M17.5 7a7.5 7.5 0 0 1 0 10" />
        </svg>
        {soundOn ? t("Sonido activado") : t("Activar sonido")}
      </button>
      {branch ? (
        <button
          type="button"
          onClick={changeBranch}
          className="min-h-9 rounded-full bg-[var(--space-surface-alt)] px-3 text-xs font-bold text-[var(--dim)]"
        >
          {t("Cambiar sucursal")}
        </button>
      ) : null}
    </div>
  );

  if (!branch) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--bg)] font-[family-name:var(--font-sans)] text-[var(--text)]">
        <header className="flex items-center justify-between gap-3 px-5 pt-5 sm:px-8">
          <img
            src={logoImg}
            alt="Mariachi Delivery"
            className="h-10 w-auto sm:h-12"
            draggable={false}
          />
          {cornerControls}
        </header>
        <main className="flex flex-1 flex-col items-center justify-center px-5 pb-16">
          <h1 className="text-center text-3xl font-extrabold tracking-tight sm:text-5xl">
            {t("Ahora sirviendo")}
          </h1>
          <p className="mt-3 text-center text-lg text-[var(--dim)] sm:text-2xl">
            {t("Elige tu sucursal")}
          </p>
          <div className="mt-10 flex w-full max-w-3xl flex-col gap-4">
            {BRANCHES.map((candidate) => (
              <button
                key={candidate}
                type="button"
                onClick={() => chooseBranch(candidate)}
                className="flex min-h-20 items-center justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-6 py-4 text-left shadow-[0_2px_16px_rgba(0,0,0,0.05)] transition hover:border-[var(--accent)] sm:min-h-24"
              >
                <span>
                  <span className="block text-2xl font-extrabold sm:text-3xl">
                    {shortBranchName(candidate)}
                  </span>
                  <span className="mt-0.5 block text-sm text-[var(--dim)] sm:text-base">
                    {candidate} · Montréal
                  </span>
                </span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-7 w-7 shrink-0 text-[var(--accent)]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 5l7 7-7 7" />
                </svg>
              </button>
            ))}
          </div>
        </main>
      </div>
    );
  }

  const chipBase =
    "board-chip relative flex items-center justify-center rounded-2xl font-extrabold tabular-nums tracking-[0.08em]";

  return (
    <div
      data-testid="serving-board"
      className="flex min-h-dvh flex-col bg-[var(--bg)] font-[family-name:var(--font-sans)] text-[var(--text)]"
    >
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pt-5 sm:px-8">
        <img
          src={logoImg}
          alt="Mariachi Delivery"
          className="h-10 w-auto shrink-0 sm:h-12"
          draggable={false}
        />
        <div className="min-w-36 flex-1">
          <h1 className="truncate text-xl font-extrabold leading-tight tracking-tight sm:text-3xl">
            {t("Ahora sirviendo")}
          </h1>
          <p className="truncate text-sm font-semibold text-[var(--dim)] sm:text-lg">
            {shortBranchName(branch)} · Montréal
          </p>
        </div>
        {cornerControls}
      </header>

      <main className="grid flex-1 grid-cols-1 gap-5 px-5 pb-6 pt-5 sm:px-8 lg:grid-cols-2 lg:gap-8">
        {/* En el teléfono manda «Listo»: va primero; en la TV las
            dos columnas viven lado a lado (Listo a la derecha). */}
        <section
          aria-label={t("¡Listo para recoger!")}
          className="order-1 flex min-h-0 flex-col lg:order-2"
        >
          <div className="flex items-baseline gap-3">
            <h2 className="text-2xl font-extrabold tracking-tight text-[var(--accent)] sm:text-4xl">
              {t("¡Listo para recoger!")}
            </h2>
            <span className="text-xl font-bold tabular-nums text-[var(--accent)]/60 sm:text-3xl">
              {ready.length}
            </span>
          </div>
          <div className="mt-4 flex-1 rounded-3xl bg-[#fdf1f1] p-4 sm:p-5">
            {ready.length === 0 ? (
              <p className="flex h-full min-h-24 items-center justify-center text-center text-base font-semibold text-[var(--dim)] sm:text-xl">
                {t("Cuando un pedido esté listo, su código aparece aquí.")}
              </p>
            ) : (
              <ul className="flex flex-wrap content-start gap-x-3 gap-y-5 pb-2 sm:gap-x-4 sm:gap-y-6">
                {ready.map((order) => (
                  <li
                    key={order.code}
                    data-board-code={order.code}
                    data-board-state="ready"
                    className={
                      chipBase +
                      " bg-[var(--accent)] px-5 py-3 text-white shadow-[0_6px_20px_rgba(163,22,33,0.25)] text-[clamp(1.9rem,4.2vw,3.6rem)] leading-none" +
                      (freshCodes.has(order.code) ? " board-chip-fresh" : "")
                    }
                  >
                    {order.code}
                    {order.kind === "sala" ? (
                      <span className="absolute -bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-black px-2 py-0.5 text-[11px] font-bold tracking-normal text-white">
                        <span aria-hidden="true">🍽️</span>
                        {t("Aquí")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section
          aria-label={t("Preparando")}
          className="order-2 flex min-h-0 flex-col lg:order-1"
        >
          <div className="flex items-baseline gap-3">
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-4xl">
              {t("Preparando")}
            </h2>
            <span className="text-xl font-bold tabular-nums text-[var(--dim)] sm:text-3xl">
              {preparing.length}
            </span>
          </div>
          <div className="mt-4 flex-1 rounded-3xl bg-[var(--space-surface-alt)] p-4 sm:p-5">
            {preparing.length === 0 ? (
              <p className="flex h-full min-h-24 items-center justify-center text-center text-base font-semibold text-[var(--dim)] sm:text-xl">
                {t("Aún no hay pedidos en preparación.")}
              </p>
            ) : (
              <ul className="flex flex-wrap content-start gap-x-3 gap-y-5 pb-2 sm:gap-x-4 sm:gap-y-6">
                {preparing.map((order) => (
                  <li
                    key={order.code}
                    data-board-code={order.code}
                    data-board-state="preparing"
                    className={
                      chipBase +
                      " border border-[var(--border)] bg-white px-5 py-3 text-[var(--text)] text-[clamp(1.6rem,3.4vw,3rem)] leading-none"
                    }
                  >
                    {order.code}
                    {order.kind === "sala" ? (
                      <span className="absolute -bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-black px-2 py-0.5 text-[11px] font-bold tracking-normal text-white">
                        <span aria-hidden="true">🍽️</span>
                        {t("Aquí")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
