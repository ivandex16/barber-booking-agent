// Tarjeta con lo ya elegido (barbero, servicio...) y un enlace "Cambiar" para volver a ese paso.

import { BarberAvatar } from "./BarberAvatar";

export function ChosenCard({
  label,
  title,
  imageUrl,
  initial,
  onChange,
}: {
  label: string;
  title: string;
  imageUrl?: string | null;
  /** Nombre para la foto (texto alternativo) y su inicial si no hay foto. Por defecto, el título. */
  initial?: string;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-3">
      <BarberAvatar name={initial ?? title} photoUrl={imageUrl} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold tracking-[0.12em] text-muted uppercase">{label}</p>
        <p className="truncate font-heading text-lg uppercase">{title}</p>
      </div>
      <button type="button" onClick={onChange} className="text-sm font-semibold text-accent focus-visible:outline-3 focus-visible:outline-text">
        Cambiar
      </button>
    </div>
  );
}
