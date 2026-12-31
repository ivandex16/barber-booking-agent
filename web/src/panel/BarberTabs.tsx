// Pestañas de un barbero: Horario (tramos por día), Ausencias y Datos (nombre, activo).
// Cambiar el horario o agregar una ausencia nunca cancela citas: si alguna queda por fuera,
// se muestra la lista para que el dueño llame al cliente o la mueva.

import { CalendarOff, Copy, Phone, Plus, Trash2, TriangleAlert } from "lucide-react";
import { imagePath } from "../api/panel";
import { ImagePicker } from "./ImagePicker";
import { useState, type FormEvent } from "react";
import { useMinuteClock } from "./useMinuteClock";
import { DAY_OFF_REASON } from "@contract";
import type { PanelAppointment, PanelBarber, PanelService } from "@contract";
import { addDays, bogotaDateTime, clockLabelWithPeriod, minutesOf, toMinutes, todayInBogota } from "../dates";
import { cop, duration } from "../format";
import { errorText } from "./AuthPages";
import { useDayOff, useAddTimeOff, useRemoveTimeOff, useServices, useSetHours, useUpdateBarber } from "./hooks";
import { DAY_NAMES, fromWeek, timeOffLabel, toWeek, WEEK, weekProblem, type Week } from "./schedule";
import { Badge, Button, Card, Field, FormError, Toggle } from "./ui";

/** Citas que quedaron por fuera de un cambio: el dueño decide qué hacer con cada una. */
function Conflicts({ list, what }: { list: PanelAppointment[]; what: string }) {
  if (list.length === 0) return null;
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-accent/50 bg-accent-container/50 p-4 text-sm">
      <p className="flex items-start gap-2 font-semibold text-on-accent-container">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {list.length === 1 ? "Una cita quedó" : `${list.length} citas quedaron`} {what}. No se cancelaron: avísale al cliente o muévela.
      </p>
      <ul className="flex flex-col gap-1.5">
        {list.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-surface/60 px-3 py-2">
            <span className="tabular-nums">
              {a.start.slice(5, 10).split("-").reverse().join("/")} · {clockLabelWithPeriod(minutesOf(a.start))} · {a.clientName} · {a.serviceName}
            </span>
            {a.clientPhone && (
              <a href={`tel:+57${a.clientPhone}`} className="inline-flex items-center gap-1 font-semibold text-accent">
                <Phone className="size-3.5" aria-hidden="true" />
                Llamar
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Horario
// ---------------------------------------------------------------------------

const timeInput =
  "min-h-10 w-full min-w-0 max-w-[8.5rem] flex-1 rounded-[var(--radius-md)] border border-border bg-surface-raised px-1 text-xs sm:px-3 sm:text-sm text-text tabular-nums focus:border-accent focus:outline-none disabled:opacity-60";

/** Vista rápida de la semana: una barra por día, de 6:00 a. m. a 10:00 p. m., con las horas en que atiende. */
export function WeekPreview({ week }: { week: Week }) {
  const START = 6 * 60;
  const END = 22 * 60;
  const pct = (m: number) => `${((Math.min(END, Math.max(START, m)) - START) / (END - START)) * 100}%`;
  return (
    <div className="flex flex-col gap-3">
      {WEEK.map((d) => (
        <div key={d} className="flex items-center gap-3">
          <span className="w-9 shrink-0 text-xs text-muted">{DAY_NAMES[d]!.slice(0, 3)}</span>
          <div className="relative h-3 flex-1 overflow-hidden rounded-full bg-surface-raised">
            {week[d]!.map((r) =>
              r.start && r.end && r.end > r.start ? (
                <span key={r.start} className="absolute inset-y-0 rounded-full bg-accent" style={{ left: pct(toMinutes(r.start)), right: `calc(100% - ${pct(toMinutes(r.end))})` }} />
              ) : null,
            )}
          </div>
        </div>
      ))}
      <div className="flex justify-between pl-12 text-[11px] text-muted">
        <span>6 a. m.</span>
        <span>2 p. m.</span>
        <span>10 p. m.</span>
      </div>
    </div>
  );
}

export function HoursTab({ slug, barber, canEdit }: { slug: string; barber: PanelBarber; canEdit: boolean }) {
  const [week, setWeek] = useState<Week>(() => toWeek(barber.hours));
  const [error, setError] = useState<string>();
  const [conflicts, setConflicts] = useState<PanelAppointment[]>([]);
  const save = useSetHours(slug, barber.id);
  const dirty = JSON.stringify(fromWeek(week)) !== JSON.stringify(fromWeek(toWeek(barber.hours)));
  const hours = Object.values(week).reduce((sum, ranges) => sum + ranges.reduce((s, r) => s + Math.max(0, toMinutes(r.end) - toMinutes(r.start)), 0), 0) / 60;

  const update = (fn: (w: Week) => void) => {
    const next: Week = Object.fromEntries(WEEK.map((d) => [d, week[d]!.map((r) => ({ ...r }))]));
    fn(next);
    setWeek(next);
  };
  const toggleDay = (d: number) => update((w) => (w[d] = w[d]!.length ? [] : [{ start: "09:00", end: "19:00" }]));
  const addRange = (d: number) =>
    update((w) => {
      const last = w[d]!.at(-1);
      const start = last ? Math.min(toMinutes(last.end) + 60, 23 * 60) : 9 * 60;
      const end = Math.min(start + 4 * 60, 23 * 60 + 55);
      const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      w[d]!.push({ start: hhmm(start), end: hhmm(end) });
    });
  const copyToWorkingDays = (d: number) =>
    update((w) => {
      for (const o of WEEK) if (o !== d && w[o]!.length) w[o] = w[d]!.map((r) => ({ ...r }));
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const sorted: Week = Object.fromEntries(WEEK.map((d) => [d, [...week[d]!].sort((a, b) => toMinutes(a.start) - toMinutes(b.start))]));
    const problem = weekProblem(sorted);
    if (problem) return setError(problem);
    setError(undefined);
    save.mutate(fromWeek(sorted), {
      onSuccess: (res) => {
        setConflicts(res.conflicts);
        setWeek(toWeek(res.barber.hours));
      },
    });
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <Card className="flex flex-col gap-4 lg:col-span-8">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h2 className="text-lg font-semibold">Horario semanal</h2>
              <p className="text-xs text-muted">Bloques de atención de cada día. Deja un hueco para el almuerzo agregando otro bloque.</p>
            </div>
            {canEdit && (
              <Button type="submit" loading={save.isPending} loadingText="Guardando…" disabled={!dirty}>
                Guardar horario
              </Button>
            )}
          </header>
          <ul className="flex flex-col divide-y divide-border">
            {WEEK.map((d) => {
              const ranges = week[d]!;
              const on = ranges.length > 0;
              return (
                <li key={d} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex w-40 shrink-0 items-center gap-3 sm:pt-2">
                    <Toggle checked={on} onChange={() => toggleDay(d)} label={`${DAY_NAMES[d]}: trabaja`} disabled={!canEdit} />
                    <span className={`text-sm ${on ? "font-medium" : "text-muted"}`}>{DAY_NAMES[d]}</span>
                  </div>
                  {!on ? (
                    <span className="text-sm text-muted sm:pt-2.5">No trabaja</span>
                  ) : (
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      {ranges.map((r, i) => (
                        <div key={i} className="flex min-w-0 items-center gap-1 sm:gap-2">
                          <input
                            type="time"
                            step={300}
                            aria-label={`${DAY_NAMES[d]}, bloque ${i + 1}: desde`}
                            className={timeInput}
                            value={r.start}
                            disabled={!canEdit}
                            onChange={(e) => update((w) => (w[d]![i]!.start = e.target.value))}
                          />
                          <span className="shrink-0 text-muted">–</span>
                          <input
                            type="time"
                            step={300}
                            aria-label={`${DAY_NAMES[d]}, bloque ${i + 1}: hasta`}
                            className={timeInput}
                            value={r.end}
                            disabled={!canEdit}
                            onChange={(e) => update((w) => (w[d]![i]!.end = e.target.value))}
                          />
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={`Quitar bloque ${i + 1} del ${DAY_NAMES[d]}`}
                              onClick={() => update((w) => w[d]!.splice(i, 1))}
                              className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-muted hover:bg-surface-raised hover:text-danger"
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ))}
                      {canEdit && (
                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          {ranges.length < 4 && (
                            <button type="button" onClick={() => addRange(d)} className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-accent hover:text-accent-strong">
                              <Plus className="size-3.5" aria-hidden="true" />
                              Agregar bloque
                            </button>
                          )}
                          <button type="button" onClick={() => copyToWorkingDays(d)} className="inline-flex cursor-pointer items-center gap-1 text-xs text-muted hover:text-text">
                            <Copy className="size-3.5" aria-hidden="true" />
                            Copiar a los demás días
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <FormError message={error} />
          <Conflicts list={conflicts} what="por fuera del nuevo horario" />
        </form>
      </Card>
      <Card className="flex flex-col gap-4 lg:col-span-4">
        <header>
          <h2 className="font-semibold">Vista de la semana</h2>
          <p className="text-xs text-muted">{hours ? `${Number.isInteger(hours) ? hours : hours.toFixed(1)} horas a la semana` : "Sin horario: no recibe citas"}</p>
        </header>
        <WeekPreview week={week} />
        {dirty && <p className="text-xs text-accent">Tienes cambios sin guardar.</p>}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ausencias
// ---------------------------------------------------------------------------

export function DayOff({ slug, barber }: { slug: string; barber: PanelBarber }) {
  const today = todayInBogota(useMinuteClock());
  const marked = barber.timeOff.some((t) => t.reason === DAY_OFF_REASON &&
    t.start === bogotaDateTime(today, 0) && t.end === bogotaDateTime(addDays(today, 1), 0));
  const [confirm, setConfirm] = useState(false);
  const change = useDayOff(slug, barber.id);
  return (
    <div className="flex flex-col gap-3">
      {marked ? (
        <div className="flex items-center gap-3">
          <Badge tone="neutral">{DAY_OFF_REASON}</Badge>
          <Button variant="ghost" loading={change.isPending} onClick={() => change.mutate(true)}>Quitar</Button>
        </div>
      ) : confirm ? (
        <Card className="space-y-3">
          <p className="text-sm">Se bloquea su agenda de hoy. Las citas de hoy quedan en la lista para avisarles.</p>
          <div className="flex flex-wrap gap-2">
            <Button loading={change.isPending} onClick={() => change.mutate(false, { onSuccess: () => setConfirm(false) })}>Confirmar falta</Button>
            <Button variant="ghost" disabled={change.isPending} onClick={() => setConfirm(false)}>Cancelar</Button>
          </div>
        </Card>
      ) : (
        <Button className="self-start" variant="ghost" onClick={() => setConfirm(true)}>
          <CalendarOff className="size-4" aria-hidden="true" /> {DAY_OFF_REASON}
        </Button>
      )}
      <FormError message={errorText(change.error)} />
      {marked && <Conflicts list={change.data?.conflicts ?? []} what="dentro de la ausencia" />}
    </div>
  );
}

export function TimeOffTab({ slug, barber, canEdit }: { slug: string; barber: PanelBarber; canEdit: boolean }) {
  const today = todayInBogota();
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [allDay, setAllDay] = useState(true);
  const [fromTime, setFromTime] = useState("09:00");
  const [toTime, setToTime] = useState("13:00");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [conflicts, setConflicts] = useState<PanelAppointment[]>([]);
  const add = useAddTimeOff(slug, barber.id);
  const remove = useRemoveTimeOff(slug, barber.id);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const start = allDay ? bogotaDateTime(fromDate, 0) : bogotaDateTime(fromDate, toMinutes(fromTime));
    const end = allDay ? bogotaDateTime(addDays(toDate, 1), 0) : bogotaDateTime(toDate, toMinutes(toTime));
    if (end <= start) return setError("La ausencia debe terminar después de empezar.");
    setError(undefined);
    add.mutate(
      { start, end, reason: reason.trim() || undefined },
      {
        onSuccess: (res) => {
          setConflicts(res.conflicts);
          setReason("");
        },
      },
    );
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <Card className="flex flex-col gap-4 lg:col-span-7">
        <header>
          <h2 className="text-lg font-semibold">Próximas ausencias</h2>
          <p className="text-xs text-muted">Mientras esté ausente no se ofrecen horas con este barbero.</p>
        </header>
        {barber.timeOff.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-[var(--radius-md)] border border-dashed border-border px-6 py-8 text-center">
            <CalendarOff className="size-6 text-muted" aria-hidden="true" />
            <p className="text-sm text-muted">No tiene ausencias próximas.</p>
          </div>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {barber.timeOff.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-3 text-sm">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium first-letter:uppercase">{timeOffLabel(t)}</span>
                  <span className="text-xs text-muted">{t.reason ?? "Sin motivo"}</span>
                </span>
                {canEdit && (
                  <Button variant="quiet" className="min-h-9 px-3 text-xs" loading={remove.isPending && remove.variables === t.id} onClick={() => remove.mutate(t.id)}>
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Quitar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canEdit && (
        <Card className="lg:col-span-5">
          <form onSubmit={submit} className="flex flex-col gap-4">
            <h2 className="font-semibold">Nueva ausencia</h2>
            <label className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border bg-surface-raised px-3 py-2.5 text-sm">
              Días completos
              <Toggle checked={allDay} onChange={setAllDay} label="Días completos" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Desde" type="date" min={today} value={fromDate} onChange={(e) => (setFromDate(e.target.value), e.target.value > toDate && setToDate(e.target.value))} />
              {!allDay && <Field label="Hora" type="time" step={300} value={fromTime} onChange={(e) => setFromTime(e.target.value)} />}
              <Field label="Hasta" type="date" min={fromDate} value={toDate} onChange={(e) => setToDate(e.target.value)} />
              {!allDay && <Field label="Hora" type="time" step={300} value={toTime} onChange={(e) => setToTime(e.target.value)} />}
            </div>
            <Field label="Motivo (opcional)" value={reason} maxLength={120} placeholder="Vacaciones, cita médica…" onChange={(e) => setReason(e.target.value)} />
            <FormError message={error} />
            <Conflicts list={conflicts} what="dentro de la ausencia" />
            <Button type="submit" loading={add.isPending} loadingText="Agregando…">
              Agregar ausencia
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Datos: nombre, especialidad y activo
// ---------------------------------------------------------------------------

export function DataTab({ slug, barber, canEdit, canEditPhoto }: { canEditPhoto: boolean; slug: string; barber: PanelBarber; canEdit: boolean }) {
  const [name, setName] = useState(barber.name);
  const [specialty, setSpecialty] = useState(barber.specialty ?? "");
  const save = useUpdateBarber(slug, barber.id, { success: "Datos guardados", error: "No se pudieron guardar los datos" });
  const toggle = useUpdateBarber(slug, barber.id, {
    success: (b) => {
      const x = b as PanelBarber;
      return x.active
        ? { title: `${x.name} vuelve a recibir citas` }
        : { title: `${x.name} quedó inactivo`, description: "Ya no aparece en WhatsApp ni en la web. Su historial se conserva." };
    },
    error: "No se pudo cambiar el estado",
  });
  const dirty = name.trim() !== barber.name || specialty.trim() !== (barber.specialty ?? "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ name: name.trim(), specialty: specialty.trim() || null });
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-7">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Datos del barbero</h2>
          <Field label="Nombre" value={name} maxLength={60} disabled={!canEdit} onChange={(e) => setName(e.target.value)} />
          <Field label="Especialidad" value={specialty} maxLength={80} disabled={!canEdit} onChange={(e) => setSpecialty(e.target.value)} />
          <p className="text-xs text-muted">Código interno: {barber.id}</p>
          {canEdit && (
            <Button type="submit" loading={save.isPending} loadingText="Guardando…" disabled={!dirty || name.trim().length < 2} className="self-start">
              Guardar datos
            </Button>
          )}
        </form>
      </Card>

      <div className="flex flex-col gap-6 lg:col-span-5">
      <Card className="flex flex-col gap-4">
        <div>
          <h2 className="font-semibold">Foto</h2>
          <p className="mt-1 text-sm text-muted">Sale en la web de reservas y en la tarjeta de confirmación de WhatsApp.</p>
        </div>
        <ImagePicker slug={slug} path={imagePath.barber(barber.id)} url={barber.photoUrl} name={barber.name} shape="circle" what="La foto" canEdit={canEditPhoto} />
      </Card>

      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{barber.active ? "Recibe citas" : "Inactivo"}</h2>
          <Toggle
            checked={barber.active}
            onChange={(v) => toggle.mutate({ active: v })}
            label="Barbero activo"
            disabled={!canEdit || toggle.isPending || (barber.active && barber.upcomingAppointments > 0)}
          />
        </div>
        <p className="text-sm text-muted">
          {barber.active
            ? barber.upcomingAppointments > 0
              ? `Tiene ${barber.upcomingAppointments} ${barber.upcomingAppointments === 1 ? "cita" : "citas"} por delante: cancélalas o pásalas a otro barbero antes de desactivarlo.`
              : "Al desactivarlo deja de aparecer en WhatsApp y en la web. Su historial se conserva."
            : "Su historial se conserva. Al activarlo vuelve a recibir citas con su horario."}
        </p>
      </Card>
      </div>

      <ServicesCard slug={slug} barber={barber} canEdit={canEdit} />
    </div>
  );
}

/** Qué servicios hace este barbero (los demás no se le pueden reservar). */
function ServicesCard({ slug, barber, canEdit }: { slug: string; barber: PanelBarber; canEdit: boolean }) {
  const services = useServices(slug);
  const save = useUpdateBarber(slug, barber.id, { success: `Servicios de ${barber.name} guardados`, error: "No se pudieron guardar los servicios" });
  const [ids, setIds] = useState<string[]>(barber.serviceIds);
  // Al apagar una parte (Barba) que también está en un combo que hace (Corte + barba): se pregunta.
  const [ask, setAsk] = useState<{ part: PanelService; combos: PanelService[] }>();
  const active = services.data?.filter((s) => s.active) ?? [];
  const dirty = [...ids].sort().join() !== [...barber.serviceIds].sort().join();
  const remove = (remove: string[]) => {
    setAsk(undefined);
    setIds((x) => x.filter((y) => !remove.includes(y)));
  };
  const toggle = (s: PanelService) => {
    if (!ids.includes(s.id)) return setIds((x) => [...x, s.id]);
    const combos = active.filter((c) => c.includes.includes(s.id) && ids.includes(c.id));
    if (combos.length) return setAsk({ part: s, combos });
    remove([s.id]);
  };

  return (
    <Card className="flex flex-col gap-4 lg:col-span-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Servicios que hace</h2>
          <p className="text-xs text-muted">Solo se le pueden reservar estos. Se cambian aquí o desde Servicios.</p>
        </div>
        {canEdit && (
          <Button loading={save.isPending} loadingText="Guardando…" disabled={!dirty} onClick={() => save.mutate({ serviceIds: ids })}>
            Guardar servicios
          </Button>
        )}
      </header>
      {services.isPending && <p className="text-sm text-muted">Cargando servicios…</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {active.map((s) => {
          const on = ids.includes(s.id);
          return (
            <label
              key={s.id}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-md)] border px-3 py-2.5 transition-colors ${on ? "border-accent bg-accent-container/40" : "border-border bg-surface-raised"}`}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{s.name}</span>
                <span className="block text-xs text-muted tabular-nums">
                  {duration(s.durationMin)} · {cop(s.priceCOP)}
                </span>
              </span>
              <Toggle checked={on} onChange={() => toggle(s)} label={`Hace ${s.name}`} disabled={!canEdit} />
            </label>
          );
        })}
      </div>
      {ask && (
        <div role="alert" className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-accent/50 bg-accent-container/50 p-4 text-sm text-on-accent-container">
          <p>
            {barber.name} también hace <strong>{ask.combos.map((c) => c.name).join(", ")}</strong>, que incluye {ask.part.name}. ¿Se lo quitas también?
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => remove([ask.part.id, ...ask.combos.map((c) => c.id)])}>Sí, quitar también</Button>
            <Button variant="ghost" onClick={() => remove([ask.part.id])}>
              No, solo {ask.part.name}
            </Button>
            <Button variant="quiet" onClick={() => setAsk(undefined)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {ids.length === 0 && services.data && <p className="text-xs text-danger">Sin servicios, a este barbero no se le puede reservar nada.</p>}
      <FormError message={errorText(services.error)} />
    </Card>
  );
}
