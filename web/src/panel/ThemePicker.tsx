// Elegir el tema de colores de la web de reservas, con una vista previa real de cada uno.
// Lo usan Ajustes y el asistente de bienvenida.

import { Check } from "lucide-react";
import type { ThemeId } from "@contract";
import { THEMES } from "../theme/themes";

export function ThemePicker({ value, onChange, disabled, className = "" }: { value: ThemeId; onChange: (t: ThemeId) => void; disabled?: boolean; className?: string }) {
  return (
    <div role="radiogroup" aria-label="Tema" className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${className}`}>
      {THEMES.map((t) => {
        const on = value === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(t.id)}
            className={`relative cursor-pointer overflow-hidden rounded-[var(--radius-md)] border-2 text-left transition-colors disabled:cursor-default ${on ? "border-accent" : "border-border hover:border-muted"}`}
          >
            {/* Vista previa con los colores reales del tema (data-theme en este bloque). */}
            <div data-theme={t.id} className="flex flex-col gap-2 bg-bg p-3 text-text">
              <div className="h-8 rounded-[6px]" style={{ background: "var(--hero-gradient)" }} />
              <div className="flex items-center gap-2">
                <span className="h-6 flex-1 rounded-[6px] border border-border bg-surface" />
                <span className="rounded-[6px] bg-accent px-2 py-1 text-[11px] font-bold text-on-accent">Reservar</span>
              </div>
            </div>
            <span className="flex items-center justify-between gap-2 bg-surface px-3 py-2 text-sm">
              {t.label}
              {on && <Check className="size-4 text-accent" aria-hidden="true" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
