// Foto pequeña y cuadrada del barbero. Si no hay foto (o no carga), muestra su inicial.
// La usan la tarjeta "Tu barbero" (pasos 2–3) y el ticket de "¡Listo!".

import { useState } from "react";

export function BarberAvatar({ name, photoUrl, className = "size-11" }: { name: string; photoUrl?: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const showPhoto = photoUrl && failed !== photoUrl;
  return (
    <div
      className={`grid shrink-0 place-items-center overflow-hidden rounded-[var(--radius-sm)] bg-surface-raised font-heading text-lg text-accent ${className}`}
    >
      {showPhoto ? (
        <img src={photoUrl} alt={`Foto de ${name}`} className="size-full object-cover object-top" onError={() => setFailed(photoUrl)} />
      ) : (
        <span aria-hidden="true">{name[0]}</span>
      )}
    </div>
  );
}
