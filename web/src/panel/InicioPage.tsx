// /panel/:slug/inicio — resumen del día: citas, ingresos esperados, ocupación, "no vino" de la semana,
// próximas citas, citas de la semana, calificaciones y cómo está el equipo hoy.

import { can } from "./permissions";
import { RatingsCard } from "./Ratings";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { ArrowRight, Banknote, CalendarCheck, Gauge, Plus, UserX, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { AgendaResponse } from "@contract";
import { addDays, clockLabelWithPeriod, longDateLabel, minutesOf, nowMinutesInBogota, todayInBogota, toMinutes, weekdayLabel, weekdayOf } from "../dates";
import { cop, duration } from "../format";
import { AppointmentSheet } from "./AppointmentSheet";
import { errorText } from "./AuthPages";
import { useAgenda } from "./hooks";
import { absencesOn, dayStats, noShowsBetween, weekCounts, workingWindows } from "./metrics";
import { NewAppointmentSheet } from "./NewAppointmentSheet";
import { PageBody, PageHeader, PanelFrame } from "./PanelFrame";
import { Avatar, Button, Fab, Card, Empty, FormError, Skeleton } from "./ui";

const mondayOf = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));

/** Indicador que lleva a la agenda donde están esas citas (día o semana). */
function Kpi({
  label,
  icon: Icon,
  value,
  note,
  gold,
  slug,
  search,
}: {
  label: string;
  icon: LucideIcon;
  value: ReactNode;
  note?: ReactNode;
  gold?: boolean;
  slug: string;
  search: { dia?: string; vista?: "dia" | "semana" };
}) {
  return (
    <Link
      to="/panel/$slug/agenda"
      params={{ slug }}
      search={search}
      className="group flex flex-col justify-between gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-4 transition-colors hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-accent lg:p-5"
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted">{label}</h2>
        <Icon className="size-4 text-accent" aria-hidden="true" />
      </header>
      <div>
        <p className={`font-heading text-[28px] leading-8 tabular-nums lg:text-[32px] lg:leading-9 ${gold ? "text-accent" : ""}`}>{value}</p>
        {note && (
          <p className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
            <span>{note}</span>
            <ArrowRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
          </p>
        )}
      </div>
    </Link>
  );
}

/**
 * Día para "Nueva cita": hoy si alguien atiende y aún queda turno; si no, el próximo día con horario
 * (así no se abre en un domingo en que nadie trabaja).
 */
function nextWorkingDay(agenda: AgendaResponse, today: string, nowMin: number): string {
  const team = agenda.barbers.filter((b) => b.active);
  for (let i = 0; i < 7; i++) {
    const date = addDays(today, i);
    const hours = team.flatMap((b) => b.hours.filter((h) => h.weekday === weekdayOf(date)));
    if (hours.length === 0) continue;
    if (i > 0 || hours.some((h) => toMinutes(h.end) > nowMin + 10)) return date;
  }
  return today;
}

export function InicioPage() {
  const { slug } = useParams({ from: "/panel/$slug/inicio" });
  const navigate = useNavigate();
  const today = todayInBogota();
  const monday = mondayOf(today);
  const agenda = useAgenda(slug, monday, addDays(monday, 6));
  const [selectedId, setSelectedId] = useState<string>();
  const selected = agenda.data?.appointments.find((a) => a.id === selectedId);
  const [creating, setCreating] = useState(false);

  return (
    <PanelFrame slug={slug} section="inicio">
      {({ shop }) => {
        const data = agenda.data;
        const reports = data?.openReports;
        const stats = data && dayStats(data, today);
        const now = nowMinutesInBogota();
        const upcoming =
          data?.appointments.filter((a) => a.start.slice(0, 10) === today && a.status === "booked" && minutesOf(a.end) > now).slice(0, 6) ?? [];
        const week = data ? weekCounts(data, monday) : [];
        const max = Math.max(1, ...week.map((d) => d.count));
        const weekTotal = week.reduce((s, d) => s + d.count, 0);
        const team = data?.barbers.filter((b) => b.active) ?? [];

        return (
          <PageBody>
            <PageHeader
              eyebrow={`${longDateLabel(today)} · Hora Bogotá`}
              title="Inicio"
              actions={can(shop, "appointments.create") &&
                <Button className="max-lg:hidden! lg:inline-flex" onClick={() => setCreating(true)} disabled={!data}>
                  <Plus className="size-4" aria-hidden="true" />
                  Nueva cita
                </Button>
              }
            />

            {can(shop, "appointments.no_show") && reports && (
              <Link to="/panel/$slug/agenda" params={{ slug }} search={{ dia: reports.firstDay }}
                className="font-semibold text-accent hover:underline">
                {reports.count} {reports.count === 1 ? "aviso" : "avisos"} de No vino por revisar
              </Link>
            )}
            {agenda.error && <FormError message={errorText(agenda.error)} />}

            <section aria-label="Indicadores del día" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              {!data || !stats ? (
                Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)
              ) : (
                <>
                  <Kpi
                    slug={slug}
                    search={{ dia: today }}
                    label="Citas de hoy"
                    icon={CalendarCheck}
                    value={stats.booked}
                    note={upcoming.length ? `${upcoming.length} por atender` : "Ninguna pendiente"}
                  />
                  <Kpi
                    slug={slug}
                    search={{ dia: today }}
                    label="Ingresos esperados hoy"
                    icon={Banknote}
                    value={cop(stats.expectedCOP)}
                    gold
                    note={stats.hasCharges ? `Cobrado ${cop(stats.chargedCOP)}` : stats.booked ? `Promedio ${cop(Math.round(stats.expectedCOP / stats.booked))} por cita` : "COP"}
                  />
                  <Kpi
                    slug={slug}
                    search={{ dia: today }}
                    label="Ocupación"
                    icon={Gauge}
                    value={stats.occupancy === undefined ? "—" : `${stats.occupancy}%`}
                    note={stats.occupancy === undefined ? "Hoy no trabaja nadie" : `${duration(stats.freeMinutes)} libres en total`}
                  />
                  <Kpi slug={slug} search={{ dia: today, vista: "semana" }} label="No vinieron esta semana" icon={UserX} value={noShowsBetween(data)} note="Lunes a domingo" />
                </>
              )}
            </section>

            <div className="grid gap-6 lg:grid-cols-12">
              <Card className="flex flex-col gap-4 lg:col-span-7">
                <header className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Próximas citas</h2>
                    <p className="text-xs text-muted">Hoy, en orden</p>
                  </div>
                  <Link to="/panel/$slug/agenda" params={{ slug }} search={{}} className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:text-accent-strong">
                    Ver agenda <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </header>
                {!data ? (
                  <Skeleton className="h-48" />
                ) : upcoming.length === 0 ? (
                  <Empty title="No quedan citas por hoy" action={can(shop, "appointments.create") && <Button variant="ghost" onClick={() => setCreating(true)}>Agendar una</Button>}>
                    Las reservas de WhatsApp y de la web aparecen aquí solas.
                  </Empty>
                ) : (
                  <ul className="flex flex-col divide-y divide-border">
                    {upcoming.map((a) => (
                      <li key={a.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(a.id)}
                          className="-mx-3 flex w-[calc(100%+1.5rem)] cursor-pointer items-center justify-between gap-4 rounded-[var(--radius-md)] px-3 py-3.5 text-left transition-colors hover:bg-surface-raised"
                        >
                          <span className="flex min-w-0 items-center gap-4">
                            <span className="w-20 shrink-0 text-sm font-semibold text-accent tabular-nums">{clockLabelWithPeriod(minutesOf(a.start))}</span>
                            <span className="min-w-0">
                              <span className="block truncate font-semibold">{a.clientName}</span>
                              <span className="block truncate text-xs text-muted">
                                {a.serviceName} · {duration(minutesOf(a.end) - minutesOf(a.start))}
                              </span>
                            </span>
                          </span>
                          <span className="hidden shrink-0 items-center gap-2 sm:flex">
                            <Avatar name={a.barberName} size="sm" />
                            <span className="text-xs">{a.barberName}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <div className="flex flex-col gap-6 lg:col-span-5">
                <Card className="flex flex-col gap-4">
                  <header>
                    <h2 className="text-lg font-semibold">Citas de la semana</h2>
                    <p className="text-xs text-muted">
                      {data ? `${weekTotal} ${weekTotal === 1 ? "cita" : "citas"} de lunes a domingo · toca un día para verlo` : "Cargando…"}
                    </p>
                  </header>
                  <div className="grid h-40 grid-cols-7 items-end gap-2 border-b border-border pb-3">
                    {week.map(({ date, count }) => {
                      const isToday = date === today;
                      return (
                        <button
                          key={date}
                          type="button"
                          onClick={() => void navigate({ to: "/panel/$slug/agenda", params: { slug }, search: { dia: date } })}
                          className="group flex h-full cursor-pointer flex-col items-center justify-end gap-2 rounded-[8px] focus-visible:outline-2 focus-visible:outline-accent"
                          aria-label={`${weekdayLabel(date)}: ${count} citas`}
                        >
                          <span className={`text-xs tabular-nums ${isToday ? "font-semibold text-accent" : "text-muted"}`}>{count}</span>
                          <span
                            className={`w-full rounded-[6px] transition-colors ${isToday ? "bg-accent group-hover:bg-accent-strong" : "border border-border bg-surface-raised group-hover:border-accent/60"}`}
                            style={{ height: `${Math.max(6, (count / max) * 100)}%` }}
                          />
                          <span className={`text-xs capitalize ${isToday ? "font-semibold text-accent" : "text-muted"}`}>{isToday ? "Hoy" : weekdayLabel(date)}</span>
                        </button>
                      );
                    })}
                  </div>
                </Card>

                {can(shop, "ratings.view") && <RatingsCard slug={slug} canEdit={can(shop, "profile.manage")} />}

                <Card className="flex flex-col gap-4">
                  <header className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold">Equipo hoy</h2>
                    <Link to="/panel/$slug/barberos" params={{ slug }} className="text-xs text-muted hover:text-text">
                      Ver barberos
                    </Link>
                  </header>
                  {!data ? (
                    <Skeleton className="h-24" />
                  ) : team.length === 0 ? (
                    <p className="text-sm text-muted">No hay barberos activos.</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {team.map((b) => {
                        const works = workingWindows(data, b, today).length > 0 || b.hours.some((h) => h.weekday === weekdayOf(today));
                        const away = absencesOn(data, b.id, today)[0];
                        const count = data.appointments.filter((a) => a.barberId === b.id && a.start.slice(0, 10) === today && a.status === "booked").length;
                        const status = away ? (
                          <span className="text-accent">
                            Ausente {clockLabelWithPeriod(away.w[0])} – {clockLabelWithPeriod(Math.min(away.w[1], 24 * 60 - 1))}
                          </span>
                        ) : works ? (
                          <span className="text-success">
                            En turno · {count} {count === 1 ? "cita" : "citas"}
                          </span>
                        ) : (
                          <span className="text-muted">No trabaja hoy</span>
                        );
                        return (
                          <div key={b.id} className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-border bg-surface-raised p-2.5">
                            <Avatar name={b.name} photoUrl={b.photoUrl} />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium">{b.name}</p>
                              <p className="truncate text-xs">{status}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </div>
            </div>

            {selected && <AppointmentSheet slug={slug} appointment={selected} shop={shop} onClose={() => setSelectedId(undefined)} />}
            {can(shop, "appointments.create") && creating && data && (
              <NewAppointmentSheet
                slug={slug}
                agenda={data}
                initialDate={nextWorkingDay(data, today, nowMinutesInBogota())}
                onClose={() => setCreating(false)}
                onCreated={(appt) => {
                  setCreating(false);
                  void navigate({ to: "/panel/$slug/agenda", params: { slug }, search: { dia: appt.start.slice(0, 10) } });
                }}
              />
            )}
            {can(shop, "appointments.create") && <Fab label="Nueva cita" onClick={() => setCreating(true)} disabled={!data} />}
          </PageBody>
        );
      }}
    </PanelFrame>
  );
}
