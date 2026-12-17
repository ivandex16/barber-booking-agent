// /panel/:slug/agenda — la agenda del día (una columna por barbero) o de la semana.
// La cabecera, la sesión y las pestañas las pone PanelFrame.
// El día y la vista van en la URL (?dia=…&vista=semana): atrás del navegador y enlaces compartidos funcionan.

import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import type { PanelAppointment } from "@contract";
import { addDays, dayNumber, longDateLabel, monthLabel, todayInBogota, weekdayOf } from "../dates";
import { cop } from "../format";
import { AppointmentSheet } from "./AppointmentSheet";
import { errorText } from "./AuthPages";
import { DayView } from "./DayView";
import { useAgenda } from "./hooks";
import { NewAppointmentSheet } from "./NewAppointmentSheet";
import { PanelFrame } from "./PanelFrame";
import { PanelLoading } from "./PanelHome";
import { Button, FormError } from "./ui";
import { WeekView } from "./WeekView";

/** Lunes de la semana de una fecha. */
const mondayOf = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));

export function AgendaPage() {
  const { slug } = useParams({ from: "/panel/$slug/agenda" });
  const search = useSearch({ from: "/panel/$slug/agenda" });
  const navigate = useNavigate({ from: "/panel/$slug/agenda" });
  const today = todayInBogota();
  const day = search.dia ?? today;
  const view = search.vista ?? "dia";
  const [from, to] = view === "dia" ? [day, day] : [mondayOf(day), addDays(mondayOf(day), 6)];

  const agenda = useAgenda(slug, from, to);
  const [selected, setSelected] = useState<PanelAppointment>();
  const [creating, setCreating] = useState(false);

  const go = (dia: string) => void navigate({ search: (s) => ({ ...s, dia }) });
  const setView = (vista: "dia" | "semana") => void navigate({ search: (s) => ({ ...s, vista }) });
  const step = view === "dia" ? 1 : 7;
  const title =
    view === "dia"
      ? longDateLabel(day)
      : `${dayNumber(from)} – ${dayNumber(to)} de ${monthLabel(to)}`;

  // Resumen del día: citas activas y lo que se espera cobrar.
  const active = agenda.data?.appointments.filter((a) => a.status === "booked") ?? [];
  const expected = active.reduce((sum, a) => sum + a.priceCOP, 0);

  return (
    <PanelFrame slug={slug} section="agenda">
      {() => (
        <>
          <div className="flex flex-col gap-3 px-4 pt-4">
            <div className="flex items-center gap-2">
              <Button variant="ghost" className="px-3 py-2" aria-label={view === "dia" ? "Día anterior" : "Semana anterior"} onClick={() => go(addDays(day, -step))}>
                ‹
              </Button>
              <Button variant="ghost" className="px-3 py-2 text-sm" disabled={day === today} onClick={() => go(today)}>
                Hoy
              </Button>
              <Button variant="ghost" className="px-3 py-2" aria-label={view === "dia" ? "Día siguiente" : "Semana siguiente"} onClick={() => go(addDays(day, step))}>
                ›
              </Button>
              <div className="ml-auto flex rounded-[var(--radius-md)] border border-border p-0.5" role="group" aria-label="Vista">
                {(["dia", "semana"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                    className={`rounded-[calc(var(--radius-md)-2px)] px-3 py-1.5 text-sm font-semibold ${view === v ? "bg-accent text-on-accent" : "text-muted"}`}
                  >
                    {v === "dia" ? "Día" : "Semana"}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <h1 className="font-heading text-2xl leading-none uppercase first-letter:uppercase">{title}</h1>
              {agenda.data && (
                <span className="shrink-0 text-sm text-muted">
                  {active.length} {active.length === 1 ? "cita" : "citas"} · {cop(expected)}
                </span>
              )}
            </div>
          </div>

          <main className="flex-1 px-4 pt-4">
            {agenda.isPending && <PanelLoading />}
            {agenda.error && <FormError message={errorText(agenda.error)} />}
            {agenda.data &&
              (view === "dia" ? (
                <DayView date={day} agenda={agenda.data} today={today} onSelect={setSelected} />
              ) : (
                <WeekView from={from} agenda={agenda.data} today={today} onSelect={setSelected} onOpenDay={(d) => void navigate({ search: { dia: d, vista: "dia" } })} />
              ))}
          </main>

          <div className="fixed right-4 bottom-4 z-30">
            <Button className="px-5 py-4 shadow-[var(--shadow-accent)]" onClick={() => setCreating(true)} disabled={!agenda.data}>
              + Nueva cita
            </Button>
          </div>

          {selected && <AppointmentSheet slug={slug} appointment={selected} onClose={() => setSelected(undefined)} />}
          {creating && agenda.data && (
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
        </>
      )}
    </PanelFrame>
  );
}
