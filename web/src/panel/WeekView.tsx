// Vista de la semana: un bloque por día (lunes a domingo) con sus citas en orden.
// Tocar el día abre la vista de ese día; tocar una cita abre su detalle.

import type { AgendaResponse, PanelAppointment } from "@contract";
import { addDays, clockLabelWithPeriod, dayNumber, minutesOf, weekdayLabel, weekdayOf } from "../dates";
import { StatusBadge } from "./status";

export function WeekView({
  from,
  agenda,
  today,
  onSelect,
  onOpenDay,
}: {
  from: string;
  agenda: AgendaResponse;
  today: string;
  onSelect: (a: PanelAppointment) => void;
  onOpenDay: (date: string) => void;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  return (
    <div className="flex flex-col gap-3">
      {days.map((date) => {
        const list = agenda.appointments.filter((a) => a.start.slice(0, 10) === date);
        const open = agenda.businessHours.days.includes(weekdayOf(date));
        const active = list.filter((a) => a.status === "booked").length;
        return (
          <section key={date} className={`rounded-[var(--radius-md)] border bg-surface ${date === today ? "border-accent" : "border-border"}`}>
            <button type="button" onClick={() => onOpenDay(date)} className="flex w-full items-center justify-between px-4 py-3 text-left">
              <span className="font-heading text-lg uppercase">
                {weekdayLabel(date)} {dayNumber(date)}
                {date === today && <span className="ml-2 text-xs text-accent normal-case">hoy</span>}
              </span>
              <span className="text-sm text-muted">{open ? `${active} ${active === 1 ? "cita" : "citas"} ›` : "Cerrado"}</span>
            </button>
            {list.length > 0 && (
              <ul className="flex flex-col border-t border-border">
                {list.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(a)}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface-raised"
                    >
                      <span className="w-16 shrink-0 font-bold">{clockLabelWithPeriod(minutesOf(a.start))}</span>
                      <span className={`min-w-0 flex-1 truncate ${a.status === "cancelled" ? "text-muted line-through" : ""}`}>
                        {a.clientName} · {a.serviceName} · {a.barberName}
                      </span>
                      {a.status !== "booked" && <StatusBadge status={a.status} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
