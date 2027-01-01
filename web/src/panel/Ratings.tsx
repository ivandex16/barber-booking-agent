import { Link } from "@tanstack/react-router";
import { Star } from "lucide-react";
import { ratingMonth, starLabel } from "../ratings";
import { useLatestRatings, useRatingsSummary } from "./hooks";
import { Card, Empty, Skeleton } from "./ui";
import { useMinuteClock } from "./useMinuteClock";

export function Stars({ value }: { value: number }) {
  return (
    <span className="flex shrink-0 gap-1" role="img" aria-label={starLabel(value)}>
      {[0, 1, 2, 3, 4].map((index) => (
        <span key={index} className="relative size-4 text-accent">
          <Star aria-hidden="true" className="size-full" />
          <Star aria-hidden="true" className="absolute inset-0 size-full fill-current"
            style={{ clipPath: `inset(0 ${100 * Math.min(1, Math.max(0, index + 1 - value))}% 0 0)` }} />
        </span>
      ))}
    </span>
  );
}

function Average({ average, count }: { average: number | null; count: number }) {
  if (average === null || !count) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <strong className="text-lg">{average.toLocaleString("es-CO", { maximumFractionDigits: 1 })}</strong>
      <Stars value={average} />
      <span className="text-muted">{count} {count === 1 ? "calificación" : "calificaciones"} este mes</span>
    </div>
  );
}

export function BarberRating({ slug, barberId }: { slug: string; barberId: string }) {
  const summary = useRatingsSummary(slug, ratingMonth(useMinuteClock()));
  const stats = summary.data?.byBarber.find((row) => row.barberId === barberId);
  return stats && <Average {...stats} />;
}

export function RatingsCard({ slug, canEdit }: { slug: string; canEdit: boolean }) {
  const summary = useRatingsSummary(slug, ratingMonth(useMinuteClock()));
  const latest = useLatestRatings(slug);
  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Calificaciones</h2>
      {summary.error || latest.error ? (
        <p className="text-sm text-muted">No pudimos cargar las calificaciones.{" "}
          <button className="font-semibold text-accent" onClick={() => { void summary.refetch(); void latest.refetch(); }}>Reintentar</button>
        </p>
      ) : !summary.data || !latest.data ? <Skeleton className="h-24" /> : !latest.data.ratings.length ? (
        <Empty title="Aún no hay calificaciones" action={canEdit && (
          <Link to="/panel/$slug/ajustes" params={{ slug }} className="font-semibold text-accent">Ir a Ajustes</Link>
        )}>
          Activa «Pedir calificación» en Ajustes para enviar un enlace por WhatsApp al cobrar.
        </Empty>
      ) : (
        <>
          {summary.data.count ? <Average {...summary.data} /> : <p className="text-sm text-muted">Sin calificaciones este mes</p>}
          <ul className="divide-y divide-border text-sm">
            {latest.data.ratings.map((row) => (
              <li key={row.appointmentId} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold [overflow-wrap:anywhere]">{row.clientName} <span className="font-normal text-muted">con {row.barberName}</span></p>
                  <Stars value={row.stars} />
                </div>
                {row.comment && <p className="mt-1 line-clamp-2 text-muted [overflow-wrap:anywhere]">{row.comment}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
