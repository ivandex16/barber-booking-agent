// Hoja de un barbero: tres pestañas — Horario (tramos por día), Ausencias y Datos (nombre, activo).
// Cambiar el horario o agregar una ausencia nunca cancela citas: si alguna queda por fuera,
// se muestra la lista para que el dueño llame al cliente o la mueva.

import { useState, type FormEvent } from "react";
import type { PanelAppointment, PanelBarber } from "@contract";
import { addDays, bogotaDateTime, clockLabelWithPeriod, minutesOf, toMinutes, todayInBogota } from "../dates";
import { errorText } from "./AuthPages";
import { useAddTimeOff, useRemoveTimeOff, useSetHours, useUpdateBarber } from "./hooks";
import { DAY_NAMES, fromWeek, summarizeWeek, timeOffLabel, toWeek, WEEK, weekProblem, type Week } from "./schedule";
import { Button, Field, FormError, Sheet } from "./ui";

type Tab = "horario" | "ausencias" | "datos";

export function BarberSheet({ slug, barber, canEdit, onClose }: { slug: string; barber: PanelBarber; canEdit: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("horario");
  return (
    <Sheet title={barber.name} onClose={onClose}>
      <div className="flex rounded-[var(--radius-md)] border border-border p-0.5" role="tablist" aria-label="Secciones del barbero">
        {(["horario", "ausencias", "datos"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`flex-1 rounded-[calc(var(--radius-md)-2px)] px-3 py-1.5 text-sm font-semibold capitalize ${tab === t ? "bg-accent text-on-accent" : "text-muted"}`}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "horario" && <HoursTab slug={slug} barber={barber} canEdit={canEdit} />}
      {tab === "ausencias" && <TimeOffTab slug={slug} barber={barber} canEdit={canEdit} />}
      {tab === "datos" && <DataTab slug={slug} barber={barber} canEdit={canEdit} />}
    </Sheet>
  );
}

/** Citas que quedaron por fuera de un cambio: el dueño decide qué hacer con cada una. */
function Conflicts({ list, what }: { list: PanelAppointment[]; what: string }) {
  if (list.length === 0) return null;
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-accent/40 bg-accent-soft px-4 py-3 text-sm">
      <p className="font-bold">
        {list.length === 1 ? "Una cita quedó" : `${list.length} citas quedaron`} {what}. No se cancelaron: avísale al cliente o muévela.
      </p>
      <ul className="flex flex-col gap-1">
        {list.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-2">
            <span>
              {a.start.slice(5, 10).split("-").reverse().join("/")} {clockLabelWithPeriod(minutesOf(a.start))} · {a.clientName} · {a.serviceName}
            </span>
            <a href={`tel:${a.clientPhone}`} className="font-semibold text-accent">
              Llamar
            </a>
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
  "w-[6.5rem] rounded-[var(--radius-md)] border border-border bg-surface px-2 py-2 text-sm text-text focus:border-accent focus:outline-none disabled:opacity-60";

function HoursTab({ slug, barber, canEdit }: { slug: string; barber: PanelBarber; canEdit: boolean }) {
  const [week, setWeek] = useState<Week>(() => toWeek(barber.hours));
  const [error, setError] = useState<string>();
  const [conflicts, setConflicts] = useState<PanelAppointment[]>([]);
  const [saved, setSaved] = useState(false);
  const save = useSetHours(slug, barber.id);
  const dirty = JSON.stringify(fromWeek(week)) !== JSON.stringify(fromWeek(toWeek(barber.hours)));

  const update = (fn: (w: Week) => void) => {
    const next: Week = Object.fromEntries(WEEK.map((d) => [d, week[d]!.map((r) => ({ ...r }))]));
    fn(next);
    setWeek(next);
    setSaved(false);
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
        setSaved(true);
      },
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="text-sm text-muted">{summarizeWeek(barber.hours)}</p>
      <ul className="flex flex-col divide-y divide-border rounded-[var(--radius-md)] border border-border">
        {WEEK.map((d) => {
          const ranges = week[d]!;
          return (
            <li key={d} className="flex flex-col gap-2 px-3 py-3">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 font-semibold">
                  <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={ranges.length > 0} disabled={!canEdit} onChange={() => toggleDay(d)} />
                  {DAY_NAMES[d]}
                </label>
                {ranges.length === 0 && <span className="text-sm text-muted">No trabaja</span>}
                {canEdit && ranges.length > 0 && (
                  <button type="button" onClick={() => copyToWorkingDays(d)} className="ml-auto text-xs font-semibold text-accent">
                    Copiar a los demás días
                  </button>
                )}
              </div>
              {ranges.map((r, i) => (
                <div key={i} className="flex items-center gap-2 pl-6">
                  <input
                    type="time"
                    step={300}
                    aria-label={`${DAY_NAMES[d]}, tramo ${i + 1}: desde`}
                    className={timeInput}
                    value={r.start}
                    disabled={!canEdit}
                    onChange={(e) => update((w) => (w[d]![i]!.start = e.target.value))}
                  />
                  <span className="text-muted">a</span>
                  <input
                    type="time"
                    step={300}
                    aria-label={`${DAY_NAMES[d]}, tramo ${i + 1}: hasta`}
                    className={timeInput}
                    value={r.end}
                    disabled={!canEdit}
                    onChange={(e) => update((w) => (w[d]![i]!.end = e.target.value))}
                  />
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Quitar tramo ${i + 1} del ${DAY_NAMES[d]}`}
                      onClick={() => update((w) => w[d]!.splice(i, 1))}
                      className="px-2 text-xl leading-none text-muted hover:text-danger"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {canEdit && ranges.length > 0 && ranges.length < 4 && (
                <button type="button" onClick={() => addRange(d)} className="self-start pl-6 text-xs font-semibold text-accent">
                  + Agregar tramo (ej. después del almuerzo)
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <FormError message={error ?? errorText(save.error)} />
      <Conflicts list={conflicts} what="por fuera del nuevo horario" />
      {saved && conflicts.length === 0 && <p className="text-sm text-success">Horario guardado.</p>}
      {canEdit && (
        <Button type="submit" loading={save.isPending} disabled={!dirty}>
          Guardar horario
        </Button>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Ausencias
// ---------------------------------------------------------------------------

function TimeOffTab({ slug, barber, canEdit }: { slug: string; barber: PanelBarber; canEdit: boolean }) {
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
    <div className="flex flex-col gap-4">
      {barber.timeOff.length === 0 ? (
        <p className="text-sm text-muted">No tiene ausencias próximas.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-[var(--radius-md)] border border-border">
          {barber.timeOff.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold">{timeOffLabel(t)}</span>
                {t.reason && <span className="text-muted">{t.reason}</span>}
              </span>
              {canEdit && (
                <Button variant="ghost" className="px-3 py-1.5 text-xs" loading={remove.isPending && remove.variables === t.id} onClick={() => remove.mutate(t.id)}>
                  Quitar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <FormError message={errorText(remove.error)} />

      {canEdit && (
        <form onSubmit={submit} className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-border p-3">
          <span className="font-semibold">Nueva ausencia</span>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
            Días completos
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Desde" type="date" min={today} value={fromDate} onChange={(e) => (setFromDate(e.target.value), e.target.value > toDate && setToDate(e.target.value))} />
            {!allDay && <Field label="Hora" type="time" step={300} value={fromTime} onChange={(e) => setFromTime(e.target.value)} />}
            <Field label="Hasta" type="date" min={fromDate} value={toDate} onChange={(e) => setToDate(e.target.value)} />
            {!allDay && <Field label="Hora" type="time" step={300} value={toTime} onChange={(e) => setToTime(e.target.value)} />}
          </div>
          <Field label="Motivo (opcional)" value={reason} maxLength={120} placeholder="Vacaciones, cita médica…" onChange={(e) => setReason(e.target.value)} />
          <FormError message={error ?? errorText(add.error)} />
          <Conflicts list={conflicts} what="dentro de la ausencia" />
          <Button type="submit" loading={add.isPending}>
            Agregar ausencia
          </Button>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Datos: nombre, especialidad y activo
// ---------------------------------------------------------------------------

function DataTab({ slug, barber, canEdit }: { slug: string; barber: PanelBarber; canEdit: boolean }) {
  const [name, setName] = useState(barber.name);
  const [specialty, setSpecialty] = useState(barber.specialty ?? "");
  const [saved, setSaved] = useState(false);
  const save = useUpdateBarber(slug, barber.id);
  const toggle = useUpdateBarber(slug, barber.id);
  const dirty = name.trim() !== barber.name || specialty.trim() !== (barber.specialty ?? "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ name: name.trim(), specialty: specialty.trim() || null }, { onSuccess: () => setSaved(true) });
  };

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Nombre" value={name} maxLength={60} disabled={!canEdit} onChange={(e) => (setName(e.target.value), setSaved(false))} />
        <Field label="Especialidad" value={specialty} maxLength={80} disabled={!canEdit} onChange={(e) => (setSpecialty(e.target.value), setSaved(false))} />
        <p className="text-xs text-muted">Código interno: {barber.id}</p>
        <FormError message={errorText(save.error)} />
        {saved && !dirty && <p className="text-sm text-success">Datos guardados.</p>}
        {canEdit && (
          <Button type="submit" loading={save.isPending} disabled={!dirty || name.trim().length < 2}>
            Guardar datos
          </Button>
        )}
      </form>

      <div className="flex flex-col gap-2 border-t border-border pt-4">
        <span className="font-semibold">{barber.active ? "Recibe citas" : "Inactivo: no recibe citas"}</span>
        <p className="text-sm text-muted">
          {barber.active
            ? barber.upcomingAppointments > 0
              ? `Tiene ${barber.upcomingAppointments} ${barber.upcomingAppointments === 1 ? "cita" : "citas"} por delante: cancélalas o pásalas a otro barbero antes de desactivarlo.`
              : "Al desactivarlo deja de aparecer en WhatsApp y en la web. Su historial se conserva."
            : "Su historial se conserva. Al activarlo vuelve a recibir citas con su horario."}
        </p>
        <FormError message={errorText(toggle.error)} />
        {canEdit && (
          <Button
            variant={barber.active ? "danger" : "primary"}
            loading={toggle.isPending}
            disabled={barber.active && barber.upcomingAppointments > 0}
            onClick={() => toggle.mutate({ active: !barber.active })}
          >
            {barber.active ? "Desactivar barbero" : "Activar barbero"}
          </Button>
        )}
      </div>
    </div>
  );
}
