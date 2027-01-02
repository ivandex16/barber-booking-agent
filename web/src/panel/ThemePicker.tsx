// Ajustes y el asistente de bienvenida comparten las mismas opciones de aspecto.
import { Check, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import type { PhotoFrameId, ThemeId } from "@contract";
import { THEMES } from "../theme/themes";

type PickerProps<T> = {
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
};

function Picker<T extends string>({
  label, options, preview, value, onChange, disabled, className = "",
}: PickerProps<T> & {
  label: string;
  options: readonly { id: T; label: string }[];
  preview: (id: T) => ReactNode;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`grid gap-3 ${className}`}>
      {options.map((t) => {
        const on = value === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(t.id)}
            className={`relative cursor-pointer overflow-hidden rounded-[var(--radius-md)] border-2 bg-surface text-left transition-colors disabled:cursor-default ${on ? "border-accent" : "border-border hover:border-muted"}`}
          >
            {preview(t.id)}
            <span className="flex items-center justify-between gap-1 px-2 py-2 text-sm">
              {t.label}
              {on && <Check className="size-4 shrink-0 text-accent" aria-hidden="true" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function ThemePicker({ className = "", ...props }: PickerProps<ThemeId>) {
  return (
    <Picker
      {...props}
      label="Tema"
      options={THEMES}
      className={`grid-cols-1 sm:grid-cols-2 ${className}`}
      preview={(id) => (
        <div data-theme={id} className="flex flex-col gap-2 bg-bg p-3 text-text">
          <div className="h-8 rounded-[var(--radius-sm)]" style={{ background: "var(--hero-gradient)" }} />
          <div className="flex items-center gap-2">
            <span className="h-6 flex-1 rounded-[var(--radius-sm)] border border-border bg-surface" />
            <span className="h-6 w-1/3 rounded-[var(--radius-sm)] bg-accent" />
          </div>
        </div>
      )}
    />
  );
}

const frames = [
  { id: "arco", label: "Original (arco)", shape: "rounded-t-full" },
  { id: "tarjeta", label: "Tarjeta", shape: "rounded-[var(--radius-md)] border border-accent" },
  { id: "visor", label: "Visor", shape: "outline-2 outline-offset-2 outline-dashed outline-accent" },
  { id: "capsula", label: "Cápsula", shape: "rounded-full border-2 border-accent" },
  { id: "diagonal", label: "Diagonal", shape: "[clip-path:polygon(0_0,100%_0,100%_84%,0_100%)]" },
  { id: "contorno", label: "Contorno", shape: "rounded-[var(--radius-sm)] shadow-[4px_4px_var(--accent)]" },
  { id: "boleto", label: "Boleto", shape: "rounded-[var(--radius-sm)] after:absolute after:inset-x-0 after:bottom-3 after:border-t after:border-dashed" },
] as const;

export function FramePicker(props: PickerProps<PhotoFrameId> & { theme: ThemeId }) {
  return (
    <Picker
      {...props}
      label="Marco de la foto"
      options={frames}
      className="grid-cols-2"
      preview={(id) => (
        <div data-theme={props.theme} aria-hidden="true" className="grid place-items-center bg-bg py-3 text-accent">
          <span className={`relative grid h-14 w-10 place-items-center bg-surface-raised ${frames.find((frame) => frame.id === id)?.shape}`}>
            <UserRound className="size-6" />
          </span>
        </div>
      )}
    />
  );
}
