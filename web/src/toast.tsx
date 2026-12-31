// Avisos flotantes ("toasts"): "Horario guardado", "No se pudo guardar…".
// Un almacén pequeño fuera de React (toast.success(...) se puede llamar desde cualquier parte,
// incluso desde la caché de TanStack Query) y un <Toaster /> que los dibuja.

import { CircleCheck, CircleX, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export type ToastTone = "success" | "error" | "warning" | "info";

export interface ToastInput {
  title: string;
  description?: string;
  icon?: LucideIcon;
  danger?: boolean;
  onOpen?: () => void;
}

interface Toast extends ToastInput {
  id: number;
  tone: ToastTone;
  /** ms visible; los errores duran más porque hay que leerlos. */
  duration: number;
}

let toasts: Toast[] = [];
let notices: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function push(tone: ToastTone, input: ToastInput | string): number {
  const t = typeof input === "string" ? { title: input } : input;
  const id = nextId++;
  const duration = tone === "error" ? 7000 : tone === "warning" ? 6000 : 4000;
  // Máximo 4 a la vez: el más viejo se va.
  toasts = [...toasts, { ...t, id, tone, duration }].slice(-4);
  emit();
  return id;
}

export function dismissToast(id: number) {
  notices = notices.filter((t) => t.id !== id);
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export const toast = {
  notices(cards: ToastInput[]) {
    const batch = cards.map((card): Toast => ({ ...card, id: nextId++, tone: "info", duration: 8000 }));
    notices = [...batch, ...notices].slice(0, 3);
    emit();
  },
  clearNotices() {
    if (!notices.length) return;
    notices = [];
    emit();
  },
  success: (t: ToastInput | string) => push("success", t),
  error: (t: ToastInput | string) => push("error", t),
  warning: (t: ToastInput | string) => push("warning", t),
  info: (t: ToastInput | string) => push("info", t),
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const ICONS = { success: CircleCheck, error: CircleX, warning: TriangleAlert, info: Info };
const STYLES: Record<ToastTone, { icon: string; bar: string }> = {
  success: { icon: "text-success", bar: "bg-success" },
  error: { icon: "text-danger", bar: "bg-danger" },
  warning: { icon: "text-accent", bar: "bg-accent" },
  info: { icon: "text-muted", bar: "bg-muted" },
};

function ToastCard({ t }: { t: Toast }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const paused = hover || focus;
  const [leaving, setLeaving] = useState(false);
  const left = useRef(t.duration);
  const startedAt = useRef(Date.now());
  const Icon = t.icon ?? ICONS[t.tone];
  const style = t.danger ? STYLES.error : t.onOpen ? STYLES.warning : STYLES[t.tone];

  // Se cierra solo; con el mouse encima (o el foco dentro) se pausa, para poder leerlo.
  useEffect(() => {
    if (paused) return;
    startedAt.current = Date.now();
    const id = window.setTimeout(() => setLeaving(true), left.current);
    return () => {
      window.clearTimeout(id);
      left.current -= Date.now() - startedAt.current;
    };
  }, [paused]);

  useEffect(() => {
    if (!leaving) return;
    const id = window.setTimeout(() => dismissToast(t.id), 180);
    return () => window.clearTimeout(id);
  }, [leaving, t.id]);

  return (
    <div
      role={t.tone === "error" ? "alert" : "status"}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false); }}
      className={`toast pointer-events-auto relative flex w-full shrink-0 items-start gap-3 overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised py-3 pr-2 pl-3.5 shadow-[var(--panel-shadow)] ${leaving ? "toast-leave" : "toast-enter"}`}
    >
      {t.onOpen && (
        <button type="button" aria-label={t.title} className="absolute inset-0 cursor-pointer rounded-[var(--radius-md)] focus-visible:-outline-offset-2"
          onClick={() => { dismissToast(t.id); t.onOpen?.(); }} />
      )}
      <Icon className={`mt-0.5 size-5 shrink-0 ${style.icon}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{t.title}</p>
        {t.description && <p className={`mt-0.5 text-muted ${t.onOpen ? "line-clamp-2 text-sm wrap-anywhere" : "text-xs"}`}>{t.description}</p>}
      </div>
      <button
        type="button"
        onClick={() => setLeaving(true)}
        aria-label="Cerrar aviso"
        className="relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-muted hover:bg-surface hover:text-text"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
      {/* Barra que se acaba: cuánto falta para que se cierre. */}
      <span
        className={`toast-progress pointer-events-none absolute bottom-0 left-0 h-0.5 ${style.bar}`}
        style={{ animationDuration: `${t.duration}ms`, animationPlayState: paused ? "paused" : "running" }}
        aria-hidden="true"
      />
    </div>
  );
}

/** Dónde aparecen: abajo a la derecha en computador; arriba en el celular (abajo están las pestañas). */
export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => toasts, () => toasts);
  const cards = useSyncExternalStore(subscribe, () => notices, () => notices);
  // En celulares bajos, si coinciden ambos grupos, cada uno puede desplazarse sin tapar al otro.
  const shared = list.length && cards.length ? "max-lg:max-h-[calc((100dvh-6rem-env(safe-area-inset-bottom))/2)] max-lg:overflow-y-auto" : "";
  return (
    <>
      <div aria-live="polite"
        className={`pointer-events-none fixed inset-x-3 top-3 z-[60] flex flex-col gap-2 lg:inset-x-auto lg:top-auto lg:right-5 lg:bottom-5 lg:w-[min(380px,calc(100vw-42rem))] ${shared}`}>
        {list.map((t) => <ToastCard key={t.id} t={t} />)}
      </div>
      {/* Menú de 248 px en escritorio y pestañas de 4 rem en celular. */}
      <div aria-live="polite"
        className={`pointer-events-none fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[60] flex flex-col gap-2 lg:right-auto lg:bottom-5 lg:left-[calc(248px+var(--space-5))] lg:w-[380px] ${shared}`}>
        {cards.map((t) => <ToastCard key={t.id} t={t} />)}
      </div>
    </>
  );
}
