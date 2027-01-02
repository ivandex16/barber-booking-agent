// Vista del día: una columna por barbero y una línea de tiempo de apertura a cierre.
// Cada cita se dibuja en su hora y con su duración (1 minuto = PX píxeles).
// Fondo gris = el barbero no atiende (antes de abrir, pausas como el almuerzo); rayas = ausencia.

import type { AgendaResponse, PanelAppointment } from "@contract";
import { clockLabel, clockLabelWithPeriod, minutesOf, nowMinutesInBogota, toMinutes, weekdayOf } from "../dates";
import { PX, touchArea } from "./dayLayout";
import { absencesOn } from "./metrics";
import { appointmentLabel, estadoVisual, STATUS_LABEL, STATUS_STYLE } from "./status";
import { Avatar, ChargeMark } from "./ui";

// Alturas de las líneas de la tarjeta: text-xs (12/16) y hora de 11 px con leading-tight (1,25).
const TEXT_LINE = 16;
const TIME_LINE = Math.ceil(11 * 1.25);
const ONE_LINE = TEXT_LINE + 2; // un píxel de borde arriba y abajo
const TWO_LINES = ONE_LINE + TIME_LINE + 2 * 4; // py-1 en la tarjeta completa

export function DayView({
  date,
  agenda,
  today,
  now,
  onSelect,
}: {
  date: string;
  agenda: AgendaResponse;
  today: string;
  now: Date;
  onSelect: (a: PanelAppointment) => void;
}) {
  const open = toMinutes(agenda.businessHours.open);
  const close = toMinutes(agenda.businessHours.close);
  const height = (close - open) * PX;
  const weekday = weekdayOf(date);
  const shopOpen = agenda.businessHours.days.includes(weekday);
  const hours = Array.from({ length: Math.floor((close - open) / 60) + 1 }, (_, i) => open + i * 60);
  const nowMin = nowMinutesInBogota(now);
  const showNow = date === today && nowMin >= open && nowMin <= close;
  const ofDay = agenda.appointments.filter((a) => a.start.slice(0, 10) === date);
  const y = (m: number) => (m - open) * PX;

  if (agenda.barbers.length === 0) {
    return <p className="text-muted">Todavía no hay barberos en esta barbería.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {!shopOpen && (
        <p className="rounded-[var(--radius-md)] border border-border bg-surface px-4 py-3 text-sm text-muted">Ningún barbero trabaja este día.</p>
      )}
      {/* En el celular las columnas se desplazan de lado; la hora queda fija a la izquierda. */}
      <section className="overflow-x-auto rounded-[var(--radius-lg)] border border-border bg-surface">
        <div className="flex min-w-max">
          {/* Columna de horas */}
          <div className="sticky left-0 z-20 w-16 shrink-0 border-r border-border bg-surface lg:w-20">
            <div className="flex h-16 items-center justify-center border-b border-border bg-surface-raised text-xs text-muted">Hora</div>
            <div className="relative" style={{ height }}>
              {hours.map((m, i) => (
                <span
                  key={m}
                  className={`absolute right-2 text-[10px] whitespace-nowrap text-muted tabular-nums lg:text-[11px] ${i === 0 ? "translate-y-1" : i === hours.length - 1 ? "-translate-y-full" : "-translate-y-1/2"}`}
                  style={{ top: y(m) }}
                >
                  {clockLabelWithPeriod(m)}
                </span>
              ))}
            </div>
          </div>

          {agenda.barbers.map((barber) => {
            const ranges = barber.active
              ? barber.hours
                  .filter((h) => h.weekday === weekday)
                  .map((h) => [toMinutes(h.start), toMinutes(h.end)] as const)
                  .sort((a, b) => a[0] - b[0])
              : [];
            const works = ranges.length > 0;
            const mine = ofDay.filter((a) => a.barberId === barber.id);
            const slots = mine.map((a) => ({ start: minutesOf(a.start), end: minutesOf(a.end) }));
            const booked = mine.filter((a) => a.status === "booked").length;
            const away = absencesOn(agenda, barber.id, date);

            // Huecos con nombre: "Pausa" entre tramos y "No laboral" antes/después, si son lo bastante largos para leerse.
            const gaps: Array<{ from: number; to: number; label: string }> = [];
            if (works) {
              let cursor = open;
              ranges.forEach(([a, b], i) => {
                if (a - cursor >= 40) gaps.push({ from: cursor, to: a, label: i === 0 ? "No laboral" : `Pausa · ${clockLabel(cursor)} – ${clockLabelWithPeriod(a)}` });
                cursor = Math.max(cursor, b);
              });
              if (close - cursor >= 40) gaps.push({ from: cursor, to: close, label: "No laboral" });
            }

            const subline = !barber.active ? (
              <span className="text-muted">Inactivo</span>
            ) : away[0] ? (
              <span className="text-accent">
                Ausencia {clockLabel(away[0].w[0])}–{clockLabelWithPeriod(Math.min(away[0].w[1], 1439))}
              </span>
            ) : !works ? (
              <span className="text-muted">No trabaja</span>
            ) : (
              <span className="text-muted">
                {booked} {booked === 1 ? "cita" : "citas"}
              </span>
            );

            return (
              <div key={barber.id} className="w-48 shrink-0 border-r border-border last:border-r-0 lg:w-auto lg:min-w-52 lg:flex-1">
                <div className="flex h-16 items-center gap-2.5 border-b border-border bg-surface-raised px-3">
                  <Avatar name={barber.name} photoUrl={barber.photoUrl} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{barber.name}</p>
                    <p className="truncate text-xs">{subline}</p>
                  </div>
                </div>
                <div className="relative bg-surface-raised/50" style={{ height }}>
                  {/* Horas en que atiende: fondo oscuro sobre el gris. */}
                  {ranges.map(([a, b]) => {
                    const from = Math.max(open, a);
                    const to = Math.min(close, b);
                    return to > from ? <div key={a} className="absolute inset-x-0 bg-bg" style={{ top: y(from), height: (to - from) * PX }} /> : null;
                  })}
                  {gaps.map((g) => (
                    <div key={g.from} className="absolute inset-x-0 flex items-center justify-center px-2 text-center text-[11px] text-muted" style={{ top: y(g.from), height: (g.to - g.from) * PX }}>
                      {g.label}
                    </div>
                  ))}
                  {!works && (
                    <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">{barber.active ? "No trabaja este día" : "Inactivo"}</div>
                  )}
                  {/* Líneas de cada hora */}
                  {hours.map((m) => (
                    <div key={m} className="absolute inset-x-0 border-t border-border/70" style={{ top: y(m) }} />
                  ))}
                  {away.map(({ t, w }) => {
                    const from = Math.max(open, w[0]);
                    const to = Math.min(close, w[1]);
                    if (to <= from) return null;
                    return (
                      <div
                        key={t.id}
                        className="stripes absolute inset-x-0 z-10 flex items-start overflow-hidden border-y border-border px-2 py-1.5"
                        style={{ top: y(from), height: (to - from) * PX }}
                        title={t.reason ? `Ausente: ${t.reason}` : "Ausente"}
                      >
                        <span className="rounded-[6px] bg-surface px-1.5 py-0.5 text-[11px] text-accent">Ausente{t.reason ? ` · ${t.reason}` : ""}</span>
                      </div>
                    );
                  })}
                  {slots.map((slot, i) => {
                    const a = mine[i]!;
                    const { start, end } = slot;
                    const { top, height, offset, cardHeight } = touchArea(slot, slots, open, close);
                    const compact = cardHeight < TWO_LINES;
                    const timeOnly = cardHeight < ONE_LINE;
                    // En 10 minutos quedan 10 px para la hora. Los bordes laterales no le restan altura.
                    const frame = timeOnly ? "border-x px-1.5" : compact ? "border px-1.5" : "border px-2 py-1";
                    const status = estadoVisual(a, now);
                    const title = appointmentLabel(a, status) + (a.noShowReport ? ` · ${a.noShowReport.reportedBy} avisa que no vino` : "");
                    const { day: styles, time: timeColor } = STATUS_STYLE[status];
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => onSelect(a)}
                        className="group absolute inset-x-1 z-20 cursor-pointer text-left leading-tight focus-visible:outline-none"
                        style={{ top, height }}
                        title={title}
                        aria-label={title}
                      >
                        <span
                          className={`absolute inset-x-0 grid items-center overflow-hidden rounded-[10px] text-left leading-tight transition-colors group-hover:brightness-110 group-focus-visible:outline-2 group-focus-visible:outline-text ${a.noShowReport ? "ring-2 ring-accent" : ""} ${frame} ${styles}`}
                          style={{ top: offset, height: cardHeight }}
                        >
                          {timeOnly ? (
                            <span className={`block text-[10px] leading-none tabular-nums ${timeColor}`}>{clockLabel(start)}{status === "charged" && <ChargeMark />}</span>
                          ) : (
                            <span className="block truncate text-xs/4 font-medium">
                              <span className={`text-[11px] leading-tight font-normal tabular-nums ${timeColor} ${compact ? "" : "block"}`}>
                                {clockLabel(start)}
                                {!compact && ` – ${clockLabelWithPeriod(end)}`}
                                {status === "charged" && <ChargeMark />}
                                {status === "no_show" && ` · ${STATUS_LABEL[status]}`}
                              </span>
                              {compact && " · "}{a.clientName} · {a.serviceName}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                  {showNow && (
                    <div className="pointer-events-none absolute inset-x-0 z-30 border-t-2 border-danger" style={{ top: y(nowMin) }} aria-hidden="true" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
