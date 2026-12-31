import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays } from "../dates";

export function DaySelector({ day, today, go, step = 1, min, max }: {
  day: string; today: string; go: (day: string) => void; step?: number; min?: string; max?: string;
}) {
  const nav = "flex size-10 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-muted hover:bg-surface-raised disabled:cursor-default disabled:opacity-40";
  return (
    <div className="flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-1">
      <button type="button" className={nav} aria-label={step === 1 ? "Día anterior" : "Semana anterior"}
        disabled={day === min} onClick={() => go(addDays(day, -step))}>
        <ChevronLeft className="size-4" aria-hidden="true" />
      </button>
      <button type="button" disabled={day === today} onClick={() => go(today)}
        className="h-10 cursor-pointer rounded-[var(--radius-sm)] px-3 text-sm font-semibold hover:bg-surface-raised disabled:cursor-default disabled:text-muted">
        Hoy
      </button>
      <button type="button" className={nav} aria-label={step === 1 ? "Día siguiente" : "Semana siguiente"}
        disabled={day === max} onClick={() => go(addDays(day, step))}>
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
