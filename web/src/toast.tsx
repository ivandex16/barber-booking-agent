// Avisos flotantes ("toasts"): "Horario guardado", "No se pudo guardar…".
// Un almacén pequeño fuera de React (toast.success(...) se puede llamar desde cualquier parte,
// incluso desde la caché de TanStack Query) y un <Toaster /> que los dibuja.

import { CircleCheck, CircleX, Info, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export type ToastTone = "success" | "error" | "warning" | "info";

export interface ToastInput {
  title: string;
  description?: string;
}

interface Toast extends ToastInput {
  id: number;
  tone: ToastTone;
  /** ms visible; los errores duran más porque hay que leerlos. */
  duration: number;
}

let toasts: Toast[] = [];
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
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export const toast = {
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
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const left = useRef(t.duration);
  const startedAt = useRef(Date.now());
  const Icon = ICONS[t.tone];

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
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`toast pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised py-3 pr-2 pl-3.5 shadow-[var(--panel-shadow)] ${leaving ? "toast-leave" : "toast-enter"}`}
    >
      <Icon className={`mt-0.5 size-5 shrink-0 ${STYLES[t.tone].icon}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{t.title}</p>
        {t.description && <p className="mt-0.5 text-xs text-muted">{t.description}</p>}
      </div>
      <button
        type="button"
        onClick={() => setLeaving(true)}
        aria-label="Cerrar aviso"
        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-muted hover:bg-surface hover:text-text"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
      {/* Barra que se acaba: cuánto falta para que se cierre. */}
      <span
        className={`toast-progress absolute bottom-0 left-0 h-0.5 ${STYLES[t.tone].bar}`}
        style={{ animationDuration: `${t.duration}ms`, animationPlayState: paused ? "paused" : "running" }}
        aria-hidden="true"
      />
    </div>
  );
}

/** Dónde aparecen: abajo a la derecha en computador; arriba en el celular (abajo están las pestañas). */
export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => toasts, () => toasts);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-3 z-[60] flex flex-col gap-2 sm:inset-x-auto sm:top-auto sm:right-5 sm:bottom-5 sm:w-[380px]"
    >
      {list.map((t) => (
        <ToastCard key={t.id} t={t} />
      ))}
    </div>
  );
}
