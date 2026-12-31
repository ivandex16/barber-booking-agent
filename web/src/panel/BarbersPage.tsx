// /panel/:slug/barberos — los barberos de la barbería: horario, ausencias, activo o no.
// Tocar uno abre su página (Horario / Ausencias / Datos).

import { can } from "./permissions";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { CalendarOff, ChevronRight, Clock, Plus } from "lucide-react";
import { useState } from "react";
import { errorText } from "./AuthPages";
import { useBarbers } from "./hooks";
import { NewBarberSheet } from "./NewBarberSheet";
import { PageBody, PageHeader, PanelFrame } from "./PanelFrame";
import { summarizeWeek, timeOffLabel } from "./schedule";
import { Avatar, Badge, Button, Fab, Empty, FormError, Skeleton } from "./ui";

export function BarbersPage() {
  const { slug } = useParams({ from: "/panel/$slug/barberos" });
  const navigate = useNavigate();
  const barbers = useBarbers(slug);
  const [creating, setCreating] = useState(false);

  return (
    <PanelFrame slug={slug} section="barberos">
      {({ shop }) => {
        const canEdit = can(shop, "barbers.manage");
        const activeCount = barbers.data?.filter((b) => b.active).length ?? 0;
        return (
          <PageBody>
            <PageHeader
              eyebrow={barbers.data ? `${activeCount} ${activeCount === 1 ? "activo" : "activos"} de ${barbers.data.length}` : "Equipo"}
              title="Barberos"
              actions={
                canEdit && (
                  <Button className="max-lg:hidden! lg:inline-flex" onClick={() => setCreating(true)} disabled={!barbers.data}>
                    <Plus className="size-4" aria-hidden="true" />
                    Agregar barbero
                  </Button>
                )
              }
            />
            {!canEdit && <p className="text-sm text-muted">No tienes permiso para cambiar esto. Pídeselo al dueño.</p>}
            {barbers.error && <FormError message={errorText(barbers.error)} />}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {barbers.isPending && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-44" />)}
              {barbers.data?.map((b) => (
                <Link
                  key={b.id}
                  to="/panel/$slug/barberos/$barberId"
                  params={{ slug, barberId: b.id }}
                  search={{}}
                  className={`group flex flex-col gap-4 rounded-[var(--radius-lg)] border border-border bg-surface p-5 transition-colors hover:border-muted ${b.active ? "" : "opacity-70"}`}
                >
                  <div className="flex items-start gap-3">
                    <Avatar name={b.name} size="lg" photoUrl={b.photoUrl} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-heading text-xl leading-tight uppercase">{b.name}</span>
                      </div>
                      <p className="truncate text-sm text-muted">{b.specialty ?? "Sin especialidad"}</p>
                    </div>
                    <Badge tone={b.active ? "success" : "neutral"}>{b.active ? "Activo" : "Inactivo"}</Badge>
                  </div>
                  <div className="flex flex-col gap-2 border-t border-border pt-4 text-sm">
                    <span className="flex items-center gap-2">
                      <Clock className="size-4 shrink-0 text-accent" aria-hidden="true" />
                      <span className="truncate">{b.active ? summarizeWeek(b.hours) : "No recibe citas"}</span>
                    </span>
                    <span className="flex items-center gap-2 text-muted">
                      <CalendarOff className="size-4 shrink-0" aria-hidden="true" />
                      <span className="truncate first-letter:uppercase">{b.timeOff[0] ? `Ausente: ${timeOffLabel(b.timeOff[0])}${b.timeOff.length > 1 ? ` (+${b.timeOff.length - 1})` : ""}` : "Sin ausencias próximas"}</span>
                    </span>
                  </div>
                  <div className="mt-auto flex items-center justify-between text-xs text-muted">
                    <span>
                      {b.upcomingAppointments} {b.upcomingAppointments === 1 ? "cita" : "citas"} por delante
                    </span>
                    <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>
                </Link>
              ))}
            </div>
            {barbers.data?.length === 0 && (
              <Empty title="Todavía no hay barberos" action={canEdit && <Button onClick={() => setCreating(true)}>Agregar el primero</Button>}>
                Agrega a tu equipo para empezar a recibir citas.
              </Empty>
            )}

            {canEdit && creating && barbers.data && (
              <NewBarberSheet
                slug={slug}
                existing={barbers.data}
                onClose={() => setCreating(false)}
                onCreated={(b) => {
                  setCreating(false);
                  void navigate({ to: "/panel/$slug/barberos/$barberId", params: { slug, barberId: b.id }, search: {} }); // sigue con su horario
                }}
              />
            )}
            {canEdit && <Fab label="Agregar barbero" onClick={() => setCreating(true)} disabled={!barbers.data} />}
          </PageBody>
        );
      }}
    </PanelFrame>
  );
}
