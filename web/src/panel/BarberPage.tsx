// /panel/:slug/barberos/:barberId — un barbero: Horario, Ausencias y Datos (?tab=… en la URL).

import { can } from "./permissions";
import { BarberRating } from "./Ratings";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { errorText } from "./AuthPages";
import { DayOff, DataTab, HoursTab, TimeOffTab } from "./BarberTabs";
import { useBarbers } from "./hooks";
import { DesktopNoticeBell, PageBody, PanelFrame } from "./PanelFrame";
import { Avatar, Badge, Empty, FormError, Segmented, Skeleton } from "./ui";

type Tab = "horario" | "ausencias" | "datos";

export function BarberPage() {
  const { slug, barberId } = useParams({ from: "/panel/$slug/barberos/$barberId" });
  const { tab = "horario" } = useSearch({ from: "/panel/$slug/barberos/$barberId" });
  const navigate = useNavigate({ from: "/panel/$slug/barberos/$barberId" });
  const barbers = useBarbers(slug);

  return (
    <PanelFrame slug={slug} section="barberos">
      {({ shop }) => {
        const canEdit = can(shop, "barbers.manage");
        const barber = barbers.data?.find((b) => b.id === barberId);
        return (
          <PageBody>
            <header className="flex flex-col gap-4 border-b border-border pb-6 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex items-center gap-4">
                <Link
                  to="/panel/$slug/barberos"
                  params={{ slug }}
                  aria-label="Volver a barberos"
                  className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-border bg-surface text-muted hover:border-muted hover:text-text"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                </Link>
                {barber ? (
                  <>
                    <Avatar name={barber.name} size="lg" photoUrl={barber.photoUrl} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-3">
                        <h1 className="truncate font-heading text-[28px] leading-8 uppercase lg:text-[32px] lg:leading-9">{barber.name}</h1>
                        <Badge tone={barber.active ? "success" : "neutral"}>{barber.active ? "Activo" : "Inactivo"}</Badge>
                      </div>
                      <p className="text-sm text-muted">
                        {barber.specialty ?? "Sin especialidad"} · {barber.upcomingAppointments} {barber.upcomingAppointments === 1 ? "cita próxima" : "citas próximas"}
                      </p>
                      {can(shop, "ratings.view") && <BarberRating slug={slug} barberId={barber.id} />}
                    </div>
                  </>
                ) : (
                  barbers.isPending && <Skeleton className="h-14 w-64" />
                )}
              </div>
              <div className="contents lg:flex lg:items-center lg:gap-3">
                <DesktopNoticeBell />
                {barber && (
                  <Segmented<Tab>
                    label="Secciones del barbero"
                    value={tab}
                    onChange={(t) => void navigate({ search: { tab: t }, replace: true })}
                    options={[
                      { id: "horario", label: "Horario" },
                      { id: "ausencias", label: "Ausencias" },
                      { id: "datos", label: "Datos" },
                    ]}
                  />
                )}
              </div>
            </header>

            {barbers.error && <FormError message={errorText(barbers.error)} />}
            {barbers.data && !barber && <Empty title="Ese barbero no existe">Puede que lo hayan renombrado o que el enlace esté mal.</Empty>}
            {barber?.active && (canEdit || can(shop, "barbers.day_off")) && (
              <DayOff key={`day-off-${barber.id}`} slug={slug} barber={barber} />
            )}
            {!canEdit && barber && <p className="text-sm text-muted">Para cambiar el horario, otras ausencias o los datos, pídele permiso al dueño.</p>}
            {/* key: si cambia el barbero, los formularios empiezan de cero con sus datos. */}
            {barber && tab === "horario" && <HoursTab key={barber.id} slug={slug} barber={barber} canEdit={canEdit} />}
            {barber && tab === "ausencias" && <TimeOffTab key={barber.id} slug={slug} barber={barber} canEdit={canEdit} />}
            {barber && tab === "datos" && <DataTab canEditPhoto={can(shop, "profile.manage")} key={barber.id} slug={slug} barber={barber} canEdit={canEdit} />}
          </PageBody>
        );
      }}
    </PanelFrame>
  );
}
