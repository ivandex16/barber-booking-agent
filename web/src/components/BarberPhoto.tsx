import { useState } from "react";

/**
 * Foto del barbero. Mientras no existan las fotos generadas con IA (web/public/img/barbers/),
 * o si una no carga, muestra una silueta con los colores del tema.
 */
export function BarberPhoto({ src, alt, className = "" }: { src: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = src && failed !== src;

  return (
    <div className={`overflow-hidden [mask-image:linear-gradient(#000_70%,transparent)] ${className}`}>
      {showImage ? (
        <img src={src} alt={alt} className="size-full object-cover object-top" onError={() => setFailed(src)} draggable={false} />
      ) : (
        <div role="img" aria-label={alt} className="barber-silhouette size-full" />
      )}
    </div>
  );
}
