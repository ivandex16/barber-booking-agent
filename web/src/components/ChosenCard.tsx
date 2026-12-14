// Tarjeta con lo ya elegido (barbero, servicio...) y un enlace "Cambiar" para volver a ese paso.

import { useState } from "react";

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
  /** Letra del cuadrito si no hay foto. Por defecto, la primera del título. */
  initial?: string;
  onChange: () => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-3">
      <div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-[var(--radius-sm)] bg-surface-raised font-heading text-lg text-accent">
        {imageUrl && !failed ? (
          <img src={imageUrl} alt="" className="size-full object-cover object-top" onError={() => setFailed(true)} />
        ) : (
          (initial ?? title[0])
        )}
      </div>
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
