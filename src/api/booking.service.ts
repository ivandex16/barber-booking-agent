// Reglas de negocio de la barbería. Todo lo determinístico vive aquí, no en el prompt.
// El agente (o más adelante Express o MCP) solo llama estas funciones.
// Desde la Parte B los datos viven en PostgreSQL, así que todas las funciones públicas son async.
// Desde la fase 1 del plan SaaS, todas reciben primero el shopId: cada barbería ve solo lo suyo.

import type { AgendaResponse, PanelAppointment } from "./contract";
import {
  appointmentsBetween,
  appointmentsByPhone,
  bookedForBarber,
  BUSINESS_HOURS,
  findAppointment,
  findBarber,
  findService,
  insertAppointment,
  listBarbers,
  listServices,
  setAppointmentStatus,
  withShop,
  type Appointment,
  type Weekday,
} from "./db";
import { bogotaDateTime, formatBogota, toBogotaParts, weekdayOf } from "./time";

export type ErrorCode =
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "OUTSIDE_HOURS"
  | "IN_PAST"
  | "CONFLICT"
  | "ALREADY_CANCELLED"
  | "NOT_STARTED";

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; message: string };

const fail = (
  code: ErrorCode,
  message: string,
): { ok: false; code: ErrorCode; message: string } => ({
  ok: false,
  code,
  message,
});

/** Lo que ve el modelo de una cita: fechas como texto con offset de Bogotá. */
export interface AppointmentView {
  id: string;
  barber: string;
  service: string;
  priceCOP: number;
  clientName: string;
  clientPhone: string;
  start: string;
  end: string;
  status: Appointment["status"];
}

function toView(a: Appointment): AppointmentView {
  return {
    id: a.id,
    barber: a.barberName,
    service: a.serviceName,
    priceCOP: a.priceCOP,
    clientName: a.clientName,
    clientPhone: a.clientPhone,
    start: formatBogota(a.start),
    end: formatBogota(a.end),
    status: a.status,
  };
}

// ---------------------------------------------------------------------------
// REGLA 2: NO CRUZAR CITAS, ahora en SQL (la escribes tú)
// ---------------------------------------------------------------------------
/**
 * Devuelve true si el intervalo [start, end) del barbero se cruza con alguna
 * cita ACTIVA ('booked') de ese MISMO barbero. Las canceladas no cuentan.
 * Una cita que termina exactamente cuando empieza otra NO se cruza.
 *
 * Es la misma lógica de tu versión en memoria, pero ahora la pregunta se la hacemos a Postgres.
 */
export async function hayCruce(
  shopId: string,
  barberId: string,
  start: Date,
  end: Date,
): Promise<boolean> {
  // EXISTS devuelve una sola fila con true o false. $1, $2 y $3 son parámetros:
  // los valores viajan aparte (nunca pegados en el texto), así no hay inyección SQL.
  const sql = `
    SELECT EXISTS (
      SELECT 1 FROM appointments
        WHERE status = 'booked' and shop_id = $1 and
        barber_id=$2 and $3 < end_at and $4 > start_at
    )AS cruce
  
  `;

  const { rows } = await withShop(shopId, (db) =>
    db.query<{ cruce: boolean }>(sql, [shopId, barberId, start, end]),
  );
  return rows[0]!.cruce;
}

/** Error de Postgres por la restricción EXCLUDE (código 23P01). */
function isExclusionViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "23P01";
}

/** La misma regla en JavaScript, para revisar muchos horarios sin una consulta por cada uno. */
function seCruzan(start: Date, end: Date, citas: Appointment[]): boolean {
  return citas.some((a) => start < a.end && end > a.start);
}

// ---------------------------------------------------------------------------
// Reglas 1, 3 y 4 (horario, pasado, hora de fin)
// ---------------------------------------------------------------------------

/** Regla 1: la cita completa cae dentro del horario de la barbería y del día del barbero. */
function dentroDeHorario(
  barberWorkDays: Weekday[],
  start: Date,
  end: Date,
): string | null {
  const s = toBogotaParts(start);
  const e = toBogotaParts(end);
  const day = weekdayOf(s.date) as Weekday;

  if (!BUSINESS_HOURS.days.includes(day))
    return "La barbería abre de martes a sábado.";
  if (!barberWorkDays.includes(day)) return "Ese barbero no trabaja ese día.";
  if (s.date !== e.date) return "La cita debe empezar y terminar el mismo día.";
  if (
    s.minutes < BUSINESS_HOURS.openMin ||
    e.minutes > BUSINESS_HOURS.closeMin
  ) {
    return "La cita debe quedar completa entre 9:00 y 19:00.";
  }
  if (s.minutes % BUSINESS_HOURS.slotStepMin !== 0)
    return "La hora de inicio debe ir en bloques de 10 minutos.";
  return null;
}

// ---------------------------------------------------------------------------
// Funciones públicas (las que usan las herramientas del agente)
// ---------------------------------------------------------------------------

export async function listarBarberosYServicios(shopId: string) {
  const [barbers, services] = await Promise.all([
    listBarbers(shopId),
    listServices(shopId),
  ]);
  return {
    ok: true as const,
    data: {
      horario: "Martes a sábado, 9:00 a 19:00 (America/Bogota)",
      barberos: barbers.map((b) => ({
        id: b.id,
        nombre: b.name,
        diasDeTrabajo: b.workDays,
      })),
      servicios: services.map((s) => ({
        id: s.id,
        nombre: s.name,
        duracionMin: s.durationMin,
        precioCOP: s.priceCOP,
      })),
      nota: "diasDeTrabajo: 0=domingo, 1=lunes, 2=martes, 3=miércoles, 4=jueves, 5=viernes, 6=sábado",
    },
  };
}

/** Horarios de inicio libres para un barbero, un servicio y una fecha 'YYYY-MM-DD'. */
export async function listarHorarios(
  shopId: string,
  input: { barberId: string; serviceId: string; date: string },
  now: Date = new Date(),
): Promise<
  Result<{ date: string; barber: string; service: string; slots: string[] }>
> {
  const barber = await findBarber(shopId, input.barberId);
  if (!barber)
    return fail("NOT_FOUND", `No existe el barbero '${input.barberId}'.`);
  const service = await findService(shopId, input.serviceId);
  if (!service)
    return fail("NOT_FOUND", `No existe el servicio '${input.serviceId}'.`);

  // Una sola consulta con las citas del día, en vez de preguntarle a Postgres por cada horario.
  const citasDelDia = await bookedForBarber(
    shopId,
    barber.id,
    bogotaDateTime(input.date, BUSINESS_HOURS.openMin),
    bogotaDateTime(input.date, BUSINESS_HOURS.closeMin),
  );

  const slots: string[] = [];
  for (
    let m = BUSINESS_HOURS.openMin;
    m + service.durationMin <= BUSINESS_HOURS.closeMin;
    m += BUSINESS_HOURS.slotStepMin
  ) {
    const start = bogotaDateTime(input.date, m);
    const end = new Date(start.getTime() + service.durationMin * 60_000);
    if (start <= now) continue; // regla 3
    if (dentroDeHorario(barber.workDays, start, end)) continue; // regla 1
    if (seCruzan(start, end, citasDelDia)) continue; // regla 2
    slots.push(formatBogota(start));
  }
  return {
    ok: true,
    data: {
      date: input.date,
      barber: barber.name,
      service: service.name,
      slots,
    },
  };
}

export async function reservarCita(
  shopId: string,
  input: {
    barberId: string;
    serviceId: string;
    start: string;
    clientName: string;
    clientPhone: string;
  },
  now: Date = new Date(),
): Promise<Result<AppointmentView>> {
  const barber = await findBarber(shopId, input.barberId);
  if (!barber)
    return fail("NOT_FOUND", `No existe el barbero '${input.barberId}'.`);
  const service = await findService(shopId, input.serviceId);
  if (!service)
    return fail("NOT_FOUND", `No existe el servicio '${input.serviceId}'.`);

  const start = new Date(input.start);
  if (Number.isNaN(start.getTime()))
    return fail("INVALID_INPUT", "La fecha de inicio no es válida.");
  // Regla 4: el fin se calcula con la duración del servicio; el cliente no lo manda.
  const end = new Date(start.getTime() + service.durationMin * 60_000);

  if (start <= now)
    return fail("IN_PAST", "No se puede reservar en el pasado."); // regla 3
  const fueraDeHorario = dentroDeHorario(barber.workDays, start, end); // regla 1
  if (fueraDeHorario) return fail("OUTSIDE_HOURS", fueraDeHorario);
  if (await hayCruce(shopId, barber.id, start, end)) {
    return fail(
      "CONFLICT",
      "Ese horario ya está ocupado para ese barbero. Consulta otros horarios.",
    ); // regla 2
  }

  try {
    const appointment = await insertAppointment({
      shopId,
      barberId: barber.id,
      serviceId: service.id,
      clientName: input.clientName,
      clientPhone: input.clientPhone,
      start,
      end,
    });
    return { ok: true, data: toView(appointment) };
  } catch (err) {
    // 23P01 = exclusion_violation: otra reserva ganó la carrera entre hayCruce y este INSERT.
    // La restricción EXCLUDE de Postgres la detuvo (db/02-no-overlap.sql).
    if (isExclusionViolation(err)) {
      return fail(
        "CONFLICT",
        "Ese horario ya está ocupado para ese barbero. Consulta otros horarios.",
      );
    }
    throw err; // cualquier otro error (Postgres caído, etc.) no es culpa del cliente
  }
}

/** Regla 5: solo se cancela una cita que exista y esté activa. */
export async function cancelarCita(
  shopId: string,
  input: { appointmentId: string },
): Promise<Result<AppointmentView>> {
  const appointment = await findAppointment(shopId, input.appointmentId);
  if (!appointment)
    return fail("NOT_FOUND", `No existe la cita '${input.appointmentId}'.`);
  if (appointment.status !== "booked")
    return fail(
      "ALREADY_CANCELLED",
      appointment.status === "no_show" ? "Esa cita ya está cerrada: el cliente no vino." : "Esa cita ya estaba cancelada.",
    );
  await setAppointmentStatus(shopId, appointment.id, "cancelled");
  return { ok: true, data: toView({ ...appointment, status: "cancelled" }) };
}

// ---------------------------------------------------------------------------
// Panel del dueño (fase 3 de PLAN-SAAS.md)
// ---------------------------------------------------------------------------

/** Lo que ve el panel de una cita: con ids (para las acciones) además de los nombres. */
export function toPanel(a: Appointment): PanelAppointment {
  return {
    id: a.id,
    barberId: a.barberId,
    barberName: a.barberName,
    serviceId: a.serviceId,
    serviceName: a.serviceName,
    priceCOP: a.priceCOP,
    clientName: a.clientName,
    clientPhone: a.clientPhone,
    start: formatBogota(a.start),
    end: formatBogota(a.end),
    status: a.status,
  };
}

/** Agenda de una barbería entre dos fechas (ambas incluidas): barberos, servicios, horario y citas. */
export async function agenda(shopId: string, from: string, to: string): Promise<AgendaResponse> {
  const [barbers, services, appointments] = await Promise.all([
    listBarbers(shopId),
    listServices(shopId),
    appointmentsBetween(shopId, bogotaDateTime(from, 0), bogotaDateTime(addDays(to, 1), 0)),
  ]);
  return {
    from,
    to,
    businessHours: {
      days: [...BUSINESS_HOURS.days],
      open: hhmm(BUSINESS_HOURS.openMin),
      close: hhmm(BUSINESS_HOURS.closeMin),
      slotStepMin: BUSINESS_HOURS.slotStepMin,
    },
    barbers: barbers.map((b) => ({ id: b.id, name: b.name, workDays: b.workDays })),
    services: services.map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin, priceCOP: s.priceCOP })),
    appointments: appointments.map(toPanel),
  };
}

/** Cita creada desde el panel (cliente que llama o llega): las MISMAS reglas que una reserva del cliente. */
export async function reservarDesdePanel(
  shopId: string,
  input: Parameters<typeof reservarCita>[1],
  now: Date = new Date(),
): Promise<Result<PanelAppointment>> {
  const result = await reservarCita(shopId, input, now);
  if (!result.ok) return result;
  return { ok: true, data: toPanel((await findAppointment(shopId, result.data.id))!) };
}

/** Cancelar desde el panel: igual que cancelarCita, pero devuelve la cita con ids. */
export async function cancelarDesdePanel(shopId: string, appointmentId: string): Promise<Result<PanelAppointment>> {
  const result = await cancelarCita(shopId, { appointmentId });
  if (!result.ok) return result;
  return { ok: true, data: toPanel((await findAppointment(shopId, appointmentId))!) };
}

/** "No vino": solo una cita activa que ya empezó (antes de la hora todavía puede llegar). */
export async function marcarNoVino(shopId: string, appointmentId: string, now: Date = new Date()): Promise<Result<PanelAppointment>> {
  const appointment = await findAppointment(shopId, appointmentId);
  if (!appointment) return fail("NOT_FOUND", `No existe la cita '${appointmentId}'.`);
  if (appointment.status !== "booked") return fail("ALREADY_CANCELLED", "Esa cita ya está cancelada o cerrada.");
  if (appointment.start > now) return fail("NOT_STARTED", "La cita todavía no empieza: el cliente aún puede llegar.");
  await setAppointmentStatus(shopId, appointmentId, "no_show");
  return { ok: true, data: toPanel({ ...appointment, status: "no_show" }) };
}

/** 540 -> "09:00" */
function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** "2026-12-31" + 1 → "2027-01-01" (al mediodía UTC para no cruzar de día por la zona horaria). */
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function misCitas(
  shopId: string,
  input: { clientPhone: string },
): Promise<Result<AppointmentView[]>> {
  const list = await appointmentsByPhone(shopId, input.clientPhone);
  return { ok: true, data: list.map(toView) };
}
