// /panel/:slug/servicios — los servicios de la barbería: duración, precio, quién los hace y si se ofrecen.
// Tocar uno abre su hoja para editarlo.

import { can } from "./permissions";
import { useParams } from "@tanstack/react-router";
import { Clock, Layers, Plus, Scissors, Users } from "lucide-react";
import { useState } from "react";
import type { PanelService } from "@contract";
import { cop, duration } from "../format";
import { errorText } from "./AuthPages";
import { useBarbers, useServices } from "./hooks";
import { PageBody, PageHeader, PanelFrame } from "./PanelFrame";
import { ServiceSheet } from "./ServiceSheet";
import { Badge, Button, Fab, Empty, FormError, Skeleton } from "./ui";

export function ServicesPage() {
  const { slug } = useParams({ from: "/panel/$slug/servicios" });
  const services = useServices(slug);
  const barbers = useBarbers(slug);
  const [editing, setEditing] = useState<PanelService | "new">();

  return (
    <PanelFrame slug={slug} section="servicios">
      {({ shop }) => {
        const canEdit = can(shop, "services.manage");
        const nameOf = (id: string) => barbers.data?.find((b) => b.id === id)?.name ?? id;
        const active = services.data?.filter((s) => s.active).length ?? 0;
        const open = editing === "new" ? undefined : services.data?.find((s) => s.id === editing?.id);
        return (
          <PageBody>
            <PageHeader
              eyebrow={services.data ? `${active} ${active === 1 ? "servicio activo" : "servicios activos"}` : "Lo que ofreces"}
              title="Servicios"
              actions={
                canEdit && (
                  <Button className="max-lg:hidden! lg:inline-flex" onClick={() => setEditing("new")} disabled={!services.data || !barbers.data}>
                    <Plus className="size-4" aria-hidden="true" />
                    Nuevo servicio
                  </Button>
                )
              }
            />
            {!canEdit && <p className="text-sm text-muted">No tienes permiso para cambiar esto. Pídeselo al dueño.</p>}
            <FormError message={errorText(services.error ?? barbers.error)} />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {services.isPending && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-44" />)}
              {services.data?.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setEditing(s)}
                  className={`flex cursor-pointer flex-col gap-4 rounded-[var(--radius-lg)] border border-border bg-surface p-5 text-left transition-colors hover:border-muted ${s.active ? "" : "opacity-70"}`}
                >
                  <div className="flex items-start gap-3">
                    {s.imageUrl ? (
                      <img src={s.imageUrl} alt="" className="size-11 shrink-0 rounded-[var(--radius-md)] border border-border object-cover" />
                    ) : (
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-accent-container text-on-accent-container">
                        <Scissors className="size-5" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-heading text-xl leading-tight uppercase">{s.name}</p>
                      <p className="line-clamp-2 text-sm text-muted">{s.description ?? "Sin descripción"}</p>
                    </div>
                    {!s.active && <Badge>Inactivo</Badge>}
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
                    <span className="inline-flex items-center gap-1.5 text-sm text-muted">
                      <Clock className="size-4 text-accent" aria-hidden="true" />
                      {duration(s.durationMin)}
                    </span>
                    <span className="font-heading text-2xl leading-none text-accent tabular-nums">{cop(s.priceCOP)}</span>
                  </div>
                  {s.includes.length > 0 && (
                    <span className="flex items-center gap-1.5 text-xs text-muted">
                      <Layers className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                      Combo: {s.includes.map((id) => services.data?.find((x) => x.id === id)?.name ?? id).join(" + ")}
                    </span>
                  )}
                  <span className="flex items-start gap-1.5 text-xs text-muted">
                    <Users className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                    {s.barberIds.length === 0 ? (
                      <span className="text-danger">Ningún barbero lo hace: no se puede reservar</span>
                    ) : (
                      <span className="line-clamp-2">{s.barberIds.map(nameOf).join(", ")}</span>
                    )}
                  </span>
                </button>
              ))}
            </div>
            {services.data?.length === 0 && (
              <Empty title="Todavía no hay servicios" action={canEdit && <Button onClick={() => setEditing("new")}>Crear el primero</Button>}>
                Sin servicios tus clientes no pueden reservar.
              </Empty>
            )}

            {editing && barbers.data && (
              <ServiceSheet
                slug={slug}
                service={open}
                services={services.data ?? []}
                barbers={barbers.data}
                canEdit={canEdit}
                canEditPhoto={can(shop, "profile.manage")}
                onClose={() => setEditing(undefined)}
              />
            )}
            {canEdit && <Fab label="Nuevo servicio" onClick={() => setEditing("new")} disabled={!services.data || !barbers.data} />}
          </PageBody>
        );
      }}
    </PanelFrame>
  );
}
