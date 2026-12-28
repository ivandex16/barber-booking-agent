// Vista de la semana: siete días (lunes a domingo) con sus citas en orden.
// En computador son siete columnas; en el celular, una lista. Tocar el día abre su vista; tocar una cita, su detalle.

import type { AgendaResponse, PanelAppointment } from "@contract";
import { addDays, clockLabelWithPeriod, dayNumber, minutesOf, weekdayLabel, weekdayOf } from "../dates";
import { StatusBadge } from "./status";
import { ChargeMark } from "./ui";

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
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-7 lg:gap-2">
      {days.map((date) => {
        const list = agenda.appointments.filter((a) => a.start.slice(0, 10) === date).sort((a, b) => a.start.localeCompare(b.start));
        const open = agenda.businessHours.days.includes(weekdayOf(date));
        const active = list.filter((a) => a.status === "booked").length;
        const isToday = date === today;
        return (
          <section
            key={date}
            className={`flex flex-col rounded-[var(--radius-md)] border bg-surface lg:min-h-[420px] ${isToday ? "border-accent" : "border-border"} ${open ? "" : "opacity-70"}`}
          >
            <button
              type="button"
              onClick={() => onOpenDay(date)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 border-b border-border px-4 py-3 text-left hover:bg-surface-raised lg:flex-col lg:items-start lg:px-3"
            >
              <span className="flex items-baseline gap-2">
                <span className={`text-xs font-medium capitalize ${isToday ? "text-accent" : "text-muted"}`}>{isToday ? "Hoy" : weekdayLabel(date)}</span>
                <span className="font-heading text-2xl leading-none">{dayNumber(date)}</span>
              </span>
              <span className="text-xs text-muted">{open ? `${active} ${active === 1 ? "cita" : "citas"}` : "Cerrado"}</span>
            </button>
            {list.length > 0 ? (
              <ul className="flex flex-col gap-1 p-2">
                {list.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(a)}
                      className={`flex w-full cursor-pointer flex-col gap-0.5 rounded-[8px] border-l-2 px-2.5 py-2 text-left text-xs transition-colors hover:bg-surface-raised ${
                        a.status === "booked" ? "border-accent bg-accent-container/40" : a.status === "no_show" ? "border-danger bg-danger-container/40" : "border-border text-muted"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold whitespace-nowrap tabular-nums">{clockLabelWithPeriod(minutesOf(a.start))}{a.charge && <ChargeMark />}</span>
                        {a.status !== "booked" && <StatusBadge status={a.status} />}
                      </span>
                      <span className={`truncate ${a.status === "cancelled" ? "line-through" : ""}`}>{a.clientName}</span>
                      <span className="truncate text-muted">
                        {a.serviceName} · {a.barberName}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              open && <p className="hidden p-3 text-xs text-muted lg:block">Sin citas</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
