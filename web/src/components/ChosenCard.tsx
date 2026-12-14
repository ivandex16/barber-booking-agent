// Tarjeta con lo ya elegido (barbero, servicio...) y enlaces "Cambiar" para volver a esos pasos.

import { BarberAvatar } from "./BarberAvatar";

export function ChosenCard({
  label,
  title,
  imageUrl,
  initial,
  actions,
}: {
  label: string;
  title: string;
  imageUrl?: string | null;
  /** Nombre para la foto (texto alternativo) y su inicial si no hay foto. Por defecto, el título. */
  initial?: string;
  /** Uno o más enlaces. Con uno se muestra "Cambiar"; con varios, "Cambiar barbero", etc. */
  actions: { label: string; onClick: () => void }[];
}) {
  return (
    <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-3">
      <BarberAvatar name={initial ?? title} photoUrl={imageUrl} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold tracking-[0.12em] text-muted uppercase">{label}</p>
        <p className="truncate font-heading text-lg uppercase">{title}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            onClick={a.onClick}
            className={`font-semibold text-accent focus-visible:outline-3 focus-visible:outline-text ${actions.length > 1 ? "text-xs" : "text-sm"}`}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}
