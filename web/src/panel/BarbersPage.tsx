// /panel/:slug/barberos — los barberos de la barbería: horario, ausencias, activo o no.
// Tocar uno abre su hoja (datos, horario, ausencias). Solo el dueño (rol owner) cambia cosas.

import { useParams } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "./AuthPages";
import { BarberSheet } from "./BarberSheet";
import { useBarbers } from "./hooks";
import { NewBarberSheet } from "./NewBarberSheet";
import { PanelFrame } from "./PanelFrame";
import { PanelLoading } from "./PanelHome";
import { summarizeWeek, timeOffLabel } from "./schedule";
import { Button, FormError } from "./ui";

export function BarbersPage() {
  const { slug } = useParams({ from: "/panel/$slug/barberos" });
  const barbers = useBarbers(slug);
  const [openId, setOpenId] = useState<string>();
  const [creating, setCreating] = useState(false);

  return (
    <PanelFrame slug={slug} section="barberos">
      {({ shop }) => {
        const canEdit = shop.role === "owner";
        const open = barbers.data?.find((b) => b.id === openId);
        return (
          <>
            <div className="flex flex-col gap-1 px-4 pt-4">
              <h1 className="font-heading text-2xl leading-none uppercase">Barberos</h1>
              <p className="text-sm text-muted">
                {canEdit ? "Horario de cada uno, ausencias y quién recibe citas." : "Solo el dueño puede cambiar barberos y horarios."}
              </p>
            </div>

            <main className="flex flex-col gap-3 px-4 pt-4">
              {barbers.isPending && <PanelLoading />}
              {barbers.error && <FormError message={errorText(barbers.error)} />}
              {barbers.data?.length === 0 && <p className="text-muted">Todavía no hay barberos. Agrega el primero.</p>}
              {barbers.data?.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setOpenId(b.id)}
                  className={`flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface px-4 py-3 text-left hover:bg-surface-raised ${b.active ? "" : "opacity-60"}`}
                >
                  <span className="flex items-center gap-2">
                    <span className="font-heading text-lg leading-none uppercase">{b.name}</span>
                    {!b.active && (
                      <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-bold text-muted uppercase">Inactivo</span>
                    )}
                    <span className="ml-auto text-muted" aria-hidden="true">
                      ›
                    </span>
                  </span>
                  {b.specialty && <span className="text-sm text-muted">{b.specialty}</span>}
                  <span className="text-sm">{b.active ? summarizeWeek(b.hours) : "No recibe citas"}</span>
                  {(b.timeOff.length > 0 || b.upcomingAppointments > 0) && (
                    <span className="flex flex-wrap gap-x-3 text-xs text-muted">
                      {b.upcomingAppointments > 0 && (
                        <span>
                          {b.upcomingAppointments} {b.upcomingAppointments === 1 ? "cita" : "citas"} por delante
                        </span>
                      )}
                      {b.timeOff[0] && (
                        <span>
                          Ausente: {timeOffLabel(b.timeOff[0])}
                          {b.timeOff.length > 1 && ` (+${b.timeOff.length - 1})`}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              ))}
            </main>

            {canEdit && (
              <div className="fixed right-4 bottom-4 z-30">
                <Button className="px-5 py-4 shadow-[var(--shadow-accent)]" onClick={() => setCreating(true)} disabled={!barbers.data}>
                  + Agregar barbero
                </Button>
              </div>
            )}

            {open && <BarberSheet slug={slug} barber={open} canEdit={canEdit} onClose={() => setOpenId(undefined)} />}
            {creating && barbers.data && (
              <NewBarberSheet
                slug={slug}
                existing={barbers.data}
                onClose={() => setCreating(false)}
                onCreated={(b) => {
                  setCreating(false);
                  setOpenId(b.id); // sigue con su horario
                }}
              />
            )}
          </>
        );
      }}
    </PanelFrame>
  );
}
