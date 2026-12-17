// Vista del día: una columna por barbero y una línea de tiempo de apertura a cierre.
// Cada cita se dibuja en su hora y con su duración (1 minuto = PX píxeles).
// Fondo gris = el barbero no trabaja a esa hora; rayas = ausencia (fase 4: horario por barbero).

import type { AgendaResponse, PanelAppointment } from "@contract";
import { clockLabel, clockLabelWithPeriod, minutesOf, nowMinutesInBogota, toMinutes, weekdayOf } from "../dates";

const PX = 1.4; // píxeles por minuto: 10 h de agenda ≈ 840 px

export function DayView({
  date,
  agenda,
  today,
  onSelect,
}: {
  date: string;
  agenda: AgendaResponse;
  today: string;
  onSelect: (a: PanelAppointment) => void;
}) {
  const open = toMinutes(agenda.businessHours.open);
  const close = toMinutes(agenda.businessHours.close);
  const height = (close - open) * PX;
  const weekday = weekdayOf(date);
  const shopOpen = agenda.businessHours.days.includes(weekday);
  const hours = Array.from({ length: (close - open) / 60 + 1 }, (_, i) => open + i * 60);
  const nowMin = nowMinutesInBogota();
  const showNow = date === today && nowMin >= open && nowMin <= close;
  const ofDay = agenda.appointments.filter((a) => a.start.slice(0, 10) === date);

  /** Parte de una ausencia que cae en este día, en minutos y recortada a la línea de tiempo. */
  const timeOffOfDay = (barberId: string) =>
    agenda.timeOff
      .filter((t) => t.barberId === barberId && t.start.slice(0, 10) <= date && t.end > `${date}T00:00`)
      .map((t) => ({
        id: t.id,
        reason: t.reason,
        from: Math.max(open, t.start.slice(0, 10) < date ? 0 : minutesOf(t.start)),
        to: Math.min(close, t.end.slice(0, 10) > date ? 24 * 60 : minutesOf(t.end)),
      }))
      .filter((t) => t.to > t.from);

  if (agenda.barbers.length === 0) {
    return <p className="text-muted">Todavía no hay barberos en esta barbería.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {!shopOpen && (
        <p className="rounded-[var(--radius-md)] border border-border bg-surface px-4 py-3 text-sm text-muted">
          La barbería no abre este día.
        </p>
      )}
      {/* En el celular las columnas se desplazan de lado; la hora queda fija a la izquierda. */}
      <div className="overflow-x-auto rounded-[var(--radius-md)] border border-border">
        <div className="flex min-w-max">
          <div className="sticky left-0 z-10 w-12 shrink-0 border-r border-border bg-bg">
            <div className="h-10 border-b border-border" />
            <div className="relative" style={{ height }}>
              {hours.map((m) => (
                <span key={m} className="absolute right-1 -translate-y-1/2 text-[11px] text-muted" style={{ top: (m - open) * PX }}>
                  {clockLabel(m)}
                </span>
              ))}
            </div>
          </div>

          {agenda.barbers.map((barber) => {
            const ranges = barber.hours.filter((h) => h.weekday === weekday);
            const works = barber.active && ranges.length > 0;
            const mine = ofDay.filter((a) => a.barberId === barber.id);
            const away = timeOffOfDay(barber.id);
            return (
              <div key={barber.id} className="w-44 shrink-0 border-r border-border last:border-r-0">
                <div className="flex h-10 items-center justify-between gap-1 border-b border-border px-2">
                  <span className="truncate text-sm font-bold">{barber.name}</span>
                  {!barber.active ? (
                    <span className="shrink-0 text-[11px] text-muted">Inactivo</span>
                  ) : (
                    !works && <span className="shrink-0 text-[11px] text-muted">No trabaja</span>
                  )}
                </div>
                <div className="relative bg-surface/60" style={{ height }}>
                  {/* Horas en que atiende: fondo normal sobre el gris. */}
                  {barber.active &&
                    ranges.map((r) => {
                      const from = Math.max(open, toMinutes(r.start));
                      const to = Math.min(close, toMinutes(r.end));
                      return to > from ? <div key={r.start} className="absolute inset-x-0 bg-bg" style={{ top: (from - open) * PX, height: (to - from) * PX }} /> : null;
                    })}
                  {away.map((t) => (
                    <div
                      key={t.id}
                      className="absolute inset-x-0 z-10 flex items-start overflow-hidden border-y border-border px-2 py-1 text-[11px] text-muted"
                      style={{
                        top: (t.from - open) * PX,
                        height: (t.to - t.from) * PX,
                        backgroundImage: "repeating-linear-gradient(135deg, var(--border) 0 2px, transparent 2px 10px)",
                      }}
                      title={t.reason ? `Ausente: ${t.reason}` : "Ausente"}
                    >
                      <span className="rounded bg-bg/90 px-1">Ausente{t.reason ? ` · ${t.reason}` : ""}</span>
                    </div>
                  ))}
                  {hours.map((m) => (
                    <div key={m} className="absolute inset-x-0 border-t border-border/60" style={{ top: (m - open) * PX }} />
                  ))}
                  {showNow && (
                    <div className="absolute inset-x-0 z-10 border-t-2 border-danger" style={{ top: (nowMin - open) * PX }} aria-hidden="true" />
                  )}
                  {mine.map((a) => {
                    const start = minutesOf(a.start);
                    const end = minutesOf(a.end);
                    const styles = {
                      booked: "border-accent bg-accent-soft",
                      cancelled: "border-border bg-surface text-muted line-through opacity-70",
                      no_show: "border-danger bg-danger/10 text-muted",
                    }[a.status];
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => onSelect(a)}
                        className={`absolute inset-x-1 z-20 overflow-hidden rounded-[8px] border-l-4 px-2 py-1 text-left text-xs leading-tight ${styles}`}
                        style={{ top: (start - open) * PX + 1, height: Math.max(26, (end - start) * PX - 2) }}
                        title={`${clockLabelWithPeriod(start)} · ${a.clientName} · ${a.serviceName}`}
                      >
                        <span className="block font-bold">
                          {clockLabel(start)} {a.clientName}
                        </span>
                        <span className="block truncate opacity-80">{a.serviceName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
