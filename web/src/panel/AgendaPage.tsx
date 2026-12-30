// /panel/:slug/agenda — la agenda del día (una columna por barbero) o de la semana.
// El día y la vista van en la URL (?dia=…&vista=semana): atrás del navegador y enlaces compartidos funcionan.

import { can } from "./permissions";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { addDays, dayNumber, longDateLabel, monthLabel, todayInBogota, weekdayOf } from "../dates";
import { cop } from "../format";
import { AppointmentSheet } from "./AppointmentSheet";
import { errorText } from "./AuthPages";
import { DayView } from "./DayView";
import { useAgenda } from "./hooks";
import { NewAppointmentSheet } from "./NewAppointmentSheet";
import { PageBody, PanelFrame } from "./PanelFrame";
import { Button, FormError, Segmented, Skeleton } from "./ui";
import { STATUS_LABEL, STATUS_STYLE, type VisualStatus } from "./status";
import { useMinuteClock } from "./useMinuteClock";
import { WeekView } from "./WeekView";

/** Lunes de la semana de una fecha. */
const mondayOf = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));

export function AgendaPage() {
  const { slug } = useParams({ from: "/panel/$slug/agenda" });
  const search = useSearch({ from: "/panel/$slug/agenda" });
  const navigate = useNavigate({ from: "/panel/$slug/agenda" });
  const now = useMinuteClock();
  const today = todayInBogota(now);
  const day = search.dia ?? today;
  const view = search.vista ?? "dia";
  const [from, to] = view === "dia" ? [day, day] : [mondayOf(day), addDays(mondayOf(day), 6)];

  const agenda = useAgenda(slug, from, to);
  const [selectedId, setSelectedId] = useState<string>();
  const selected = agenda.data?.appointments.find((a) => a.id === selectedId);
  const [creating, setCreating] = useState(false);

  const go = (dia: string) => void navigate({ search: (s) => ({ ...s, dia }) });
  const setView = (vista: "dia" | "semana") => void navigate({ search: (s) => ({ ...s, vista }) });
  const step = view === "dia" ? 1 : 7;
  const title = view === "dia" ? longDateLabel(day) : `${dayNumber(from)} – ${dayNumber(to)} de ${monthLabel(to)}`;

  // Resumen: citas activas y lo que se espera cobrar.
  const active = agenda.data?.appointments.filter((a) => a.status === "booked") ?? [];
  const expected = active.reduce((sum, a) => sum + a.priceCOP, 0);

  const navBtn = "flex size-9 cursor-pointer items-center justify-center rounded-[8px] text-muted hover:bg-surface-raised hover:text-text";

  return (
    <PanelFrame slug={slug} section="agenda">
      {({ shop }) => (
        <PageBody>
          <header className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-3 lg:gap-5">
              <h1 className="font-heading text-[32px] leading-9 uppercase lg:text-[40px] lg:leading-[44px]">Agenda</h1>
              <div className="flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-1">
                <button type="button" className={navBtn} aria-label={view === "dia" ? "Día anterior" : "Semana anterior"} onClick={() => go(addDays(day, -step))}>
                  <ChevronLeft className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={day === today}
                  onClick={() => go(today)}
                  className="h-9 cursor-pointer rounded-[8px] px-3 text-xs font-semibold hover:bg-surface-raised disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent"
                >
                  Hoy
                </button>
                <button type="button" className={navBtn} aria-label={view === "dia" ? "Día siguiente" : "Semana siguiente"} onClick={() => go(addDays(day, step))}>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </button>
              </div>
              {/* La fecha: al tocarla se abre el calendario del navegador. */}
              <label className="relative inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border border-border bg-surface px-3.5 hover:border-muted">
                <CalendarDays className="size-4 text-accent" aria-hidden="true" />
                <span className="text-xs font-medium first-letter:uppercase">{title}</span>
                <input
                  type="date"
                  aria-label="Elegir fecha"
                  value={day}
                  onChange={(e) => e.target.value && go(e.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {agenda.data && (
                <span className="rounded-[var(--radius-md)] border border-border bg-surface px-3.5 py-2 text-xs font-medium tabular-nums">
                  {active.length} {active.length === 1 ? "cita" : "citas"} · <strong className="text-accent">{cop(expected)}</strong>
                </span>
              )}
              <Segmented
                label="Vista de agenda"
                value={view}
                onChange={setView}
                options={[
                  { id: "dia", label: "Día" },
                  { id: "semana", label: "Semana" },
                ]}
              />
              {can(shop, "appointments.create") && <div className="hidden lg:block">
                <Button onClick={() => setCreating(true)} disabled={!agenda.data}>
                  <Plus className="size-4" aria-hidden="true" />
                  Nueva cita
                </Button>
              </div>}
            </div>
          </header>

          <ul aria-label="Estados de las citas" className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
            {(Object.keys(STATUS_LABEL) as VisualStatus[]).map((status) => (
              <li key={status} className="flex items-center gap-1.5">
                <span aria-hidden="true" className={`h-3 w-4 rounded-sm border ${STATUS_STYLE[status].day}`} />
                {STATUS_LABEL[status]}
              </li>
            ))}
          </ul>

          {agenda.isPending && <Skeleton className="h-[480px]" />}
          {agenda.error && <FormError message={errorText(agenda.error)} />}
          {agenda.data &&
            (view === "dia" ? (
              <DayView date={day} agenda={agenda.data} today={today} now={now} onSelect={(a) => setSelectedId(a.id)} />
            ) : (
              <WeekView from={from} agenda={agenda.data} today={today} now={now} onSelect={(a) => setSelectedId(a.id)} onOpenDay={(d) => void navigate({ search: { dia: d, vista: "dia" } })} />
            ))}

          {/* Celular: botón flotante sobre las pestañas. */}
          {can(shop, "appointments.create") && <div className="fixed right-4 bottom-20 z-30 lg:hidden">
            <Button className="px-5 shadow-[var(--panel-shadow)]" onClick={() => setCreating(true)} disabled={!agenda.data}>
              <Plus className="size-4" aria-hidden="true" />
              Nueva cita
            </Button>
          </div>}

          {selected && <AppointmentSheet slug={slug} appointment={selected} shop={shop} onClose={() => setSelectedId(undefined)} />}
          {can(shop, "appointments.create") && creating && agenda.data && (
            <NewAppointmentSheet
              slug={slug}
              agenda={agenda.data}
              initialDate={day < today ? today : day}
              onClose={() => setCreating(false)}
              onCreated={(appt) => {
                setCreating(false);
                go(appt.start.slice(0, 10)); // muestra el día de la cita nueva
              }}
            />
          )}
        </PageBody>
      )}
    </PanelFrame>
  );
}
