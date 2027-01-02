import { notify, prepareBooked, prepareClientChange, prepareNotice, preparePanelCancellation, type Actor, type Audience } from "./notifications.service";
// Reglas de negocio de la barbería. Todo lo determinístico vive aquí, no en el prompt.
// El agente (o más adelante Express o MCP) solo llama estas funciones.
// Desde la Parte B los datos viven en PostgreSQL, así que todas las funciones públicas son async.
// Desde la fase 1 del plan SaaS, todas reciben primero el shopId: cada barbería ve solo lo suyo.

import { accountNames, type OwnerShop } from "./auth.service";
import { promocionParaCobrar } from "./promotions.service";
import type { ConsentSource } from "./privacy";
import { discountCapError, MANUAL_FORBIDDEN, VOID_OLD_MESSAGE, DISCOUNTS_OFF_MESSAGE, manualDiscountCOP, type ChargeBody } from "./contract";
import { WALK_IN_NAME, type MyAppointment, type Role, type AgendaResponse, type AppointmentResponse, type PanelAppointment } from "./contract";
import {
  appointmentsBetween,
  appointmentsByPhone,
  bookedForBarber,
  DEFAULT_HOURS,
  deleteCharge,
  earlierAppointmentCharges,
  insertCharge,
  lockAppointment,
  findBarber,
  findService,
  insertAppointment,
  listBarbers,
  listHours,
  listServices,
  setAppointmentStatus,
  SLOT_STEP_MIN,
  timeOffBetween,
  withShop,
  type Appointment,
  type AppointmentContact,
  type Db,
  type Barber,
  type HoursRange,
  type Service,
} from "./db";
import { createRatingLink, sendRatingLink, type ChargedEvent, type OnCharged } from "./ratings.service";
import { todayInBogota, bogotaDateTime, formatBogota, toBogotaParts, weekdayOf } from "./time";

export type ErrorCode =
  | "NOT_FOUND"
  | "ALREADY_RATED"
  | "LINK_EXPIRED"
  | "CLIENT_LINK_EXPIRED"
  | "CHANGE_CUTOFF"
  | "INVALID_INPUT"
  | "OUTSIDE_HOURS"
  | "IN_PAST"
  | "CONFLICT"
  | "ALREADY_CANCELLED"
  | "ALREADY_CHARGED"
  | "FORBIDDEN"
  | "VOID_OLD"
  | "DISCOUNT_CAP"
  | "INVALID_DISCOUNT"
  | "DISCOUNTS_OFF"
  | "PROMOTION_UNAVAILABLE"
  | "NOT_CHARGED"
  | "NOT_STARTED"
  | "HAS_UPCOMING"
  | "NOT_OFFERED"
  /** Falta configurar algo en el servidor o un servicio externo (Meta) no responde. */
  | "UNAVAILABLE";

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
export interface AppointmentView<Phone extends string | null = string> {
  offer: AppointmentResponse["offer"];
  id: string;
  barber: string;
  /** Foto del barbero: la usa la tarjeta de WhatsApp (card.ts). */
  barberPhotoUrl: string | null;
  service: string;
  priceCOP: number;
  clientName: string;
  clientPhone: Phone;
  start: string;
  end: string;
  status: Appointment["status"];
}

export function toView<Phone extends string | null>(a: Appointment, clientPhone: Phone): AppointmentView<Phone> {
  return {
    offer: null,
    id: a.id,
    barber: a.barberName,
    barberPhotoUrl: a.barberPhotoUrl,
    service: a.serviceName,
    priceCOP: a.priceCOP,
    clientName: a.clientName,
    clientPhone,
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
  tx?: Db,
  excludeId?: string,
): Promise<boolean> {
  // EXISTS devuelve una sola fila con true o false. $1, $2 y $3 son parámetros:
  // los valores viajan aparte (nunca pegados en el texto), así no hay inyección SQL.
  const sql = `
    SELECT EXISTS (
      SELECT 1 FROM appointments
        WHERE status = 'booked' and shop_id = $1 and
        barber_id=$2 and $3 < end_at and $4 > start_at AND id IS DISTINCT FROM $5
    )AS cruce
  
  `;

  const read = (db: Db) => db.query<{ cruce: boolean }>(sql, [shopId, barberId, start, end, excludeId ?? null]);
  const { rows } = await (tx ? read(tx) : withShop(shopId, read));
  return rows[0]!.cruce;
}

/** Error de Postgres por la restricción EXCLUDE (código 23P01). */
export function isExclusionViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "23P01";
}

/** La misma regla en JavaScript, para revisar muchos horarios sin una consulta por cada uno. */
function seCruzan(start: Date, end: Date, citas: Appointment[]): boolean {
  return citas.some((a) => start < a.end && end > a.start);
}

// ---------------------------------------------------------------------------
// Reglas 1, 3 y 4 (horario, pasado, hora de fin)
// ---------------------------------------------------------------------------

/**
 * Regla 1 (fase 4): la cita completa cae dentro de UN tramo del horario del barbero ese día
 * y no toca ninguna de sus ausencias. `ranges` son los tramos de ese día; `timeOff`, las ausencias.
 */
function dentroDeHorario(
  ranges: Array<Pick<HoursRange, "startMin" | "endMin">>,
  timeOff: Array<{ start: Date; end: Date }>,
  start: Date,
  end: Date,
): string | null {
  const s = toBogotaParts(start);
  const e = toBogotaParts(end);
  if (s.date !== e.date) return "La cita debe empezar y terminar el mismo día.";
  if (ranges.length === 0) return "Ese barbero no trabaja ese día.";
  if (!ranges.some((r) => s.minutes >= r.startMin && e.minutes <= r.endMin)) {
    return `Ese día el barbero atiende ${describirTramos(ranges)}: la cita debe quedar completa dentro de ese horario.`;
  }
  if (s.minutes % SLOT_STEP_MIN !== 0) return `La hora de inicio debe ir en bloques de ${SLOT_STEP_MIN} minutos.`;
  if (timeOff.some((t) => start < t.end && end > t.start)) return "El barbero no está disponible a esa hora (ausencia).";
  return null;
}

/** 570 → "9:30" */
const hora = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;

/** [{540,720},{840,1140}] → "de 9:00 a 12:00 y de 14:00 a 19:00" */
export function describirTramos(ranges: Array<Pick<HoursRange, "startMin" | "endMin">>): string {
  return ranges.map((r) => `de ${hora(r.startMin)} a ${hora(r.endMin)}`).join(" y ");
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** El horario de la semana en texto, juntando los días iguales: "martes a sábado de 9:00 a 19:00". */
export function describirSemana(ranges: Array<Pick<HoursRange, "weekday" | "startMin" | "endMin">>): string {
  if (ranges.length === 0) return "sin horario";
  const porDia = new Map<number, string>();
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const delDia = ranges.filter((r) => r.weekday === d);
    if (delDia.length) porDia.set(d, describirTramos(delDia));
  }
  // Días seguidos (lunes → domingo) con el mismo horario se juntan: "martes a sábado".
  const pos = (d: number) => (d + 6) % 7; // lunes = 0 ... domingo = 6
  const orden = [1, 2, 3, 4, 5, 6, 0].filter((d) => porDia.has(d));
  const partes: string[] = [];
  for (let i = 0; i < orden.length; ) {
    let j = i;
    while (
      j + 1 < orden.length &&
      pos(orden[j + 1]!) === pos(orden[j]!) + 1 &&
      porDia.get(orden[j + 1]!) === porDia.get(orden[i]!)
    ) j++;
    const dias = i === j ? DIAS[orden[i]!] : `${DIAS[orden[i]!]} a ${DIAS[orden[j]!]}`;
    partes.push(`${dias} ${porDia.get(orden[i]!)}`);
    i = j + 1;
  }
  return partes.join("; ");
}

/**
 * Horario "de la barbería" para la web y la agenda: se deriva de los barberos activos
 * (días en que alguien trabaja, la primera apertura y el último cierre). Sin horarios, el de antes.
 */
export async function horarioDeLaBarberia(shopId: string, barbers?: Barber[]) {
  const [hours, active] = await Promise.all([listHours(shopId), barbers ?? listBarbers(shopId)]);
  const ids = new Set(active.map((b) => b.id));
  const mine = hours.filter((h) => ids.has(h.barberId));
  if (mine.length === 0) {
    return { days: [...DEFAULT_HOURS.days], open: hhmm(DEFAULT_HOURS.startMin), close: hhmm(DEFAULT_HOURS.endMin), slotStepMin: SLOT_STEP_MIN };
  }
  return {
    days: [...new Set(mine.map((h) => h.weekday))].sort((a, b) => a - b),
    open: hhmm(Math.min(...mine.map((h) => h.startMin))),
    close: hhmm(Math.max(...mine.map((h) => h.endMin))),
    slotStepMin: SLOT_STEP_MIN,
  };
}

// ---------------------------------------------------------------------------
// Funciones públicas (las que usan las herramientas del agente)
// ---------------------------------------------------------------------------

export async function listarBarberosYServicios(shopId: string) {
  const [barbers, services, hours] = await Promise.all([
    listBarbers(shopId),
    listServices(shopId),
    listHours(shopId),
  ]);
  return {
    ok: true as const,
    data: {
      horario: "Cada barbero tiene su horario (ver cada uno). Hora de Bogotá.",
      barberos: barbers.map((b) => ({
        id: b.id,
        nombre: b.name,
        diasDeTrabajo: b.workDays,
        horario: describirSemana(hours.filter((h) => h.barberId === b.id)),
        // Desde la fase 5a no todos hacen todo: solo se le puede reservar lo que hace.
        servicios: b.serviceIds,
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

/**
 * El barbero y el servicio de una consulta o reserva: los dos activos, y el barbero tiene que hacer
 * ese servicio (barber_services). Mismo chequeo para listar horas y para reservar.
 */
async function barberYServicio(shopId: string, barberId: string, serviceId: string, tx?: Db): Promise<Result<{ barber: Barber; service: Service }>> {
  const [barber, service] = await Promise.all([findBarber(shopId, barberId, tx), findService(shopId, serviceId, tx)]);
  if (!barber || !barber.active) return fail("NOT_FOUND", `No existe el barbero '${barberId}'.`);
  if (!service || !service.active) return fail("NOT_FOUND", `No existe el servicio '${serviceId}'.`);
  if (!barber.serviceIds.includes(service.id)) return fail("NOT_OFFERED", `${barber.name} no hace ${service.name}. Elige otro servicio u otro barbero.`);
  return { ok: true, data: { barber, service } };
}

/** Horarios de inicio libres para un barbero, un servicio y una fecha 'YYYY-MM-DD'. */
export async function listarHorarios(
  shopId: string,
  input: { barberId: string; serviceId: string; date: string },
  now: Date = new Date(),
): Promise<
  Result<{ date: string; barber: string; service: string; slots: string[] }>
> {
  const found = await barberYServicio(shopId, input.barberId, input.serviceId);
  if (!found.ok) return found;
  const { barber, service } = found.data;

  // Tres consultas para todo el día (tramos, ausencias, citas), en vez de una por cada hora posible.
  const dayStart = bogotaDateTime(input.date, 0);
  const dayEnd = bogotaDateTime(input.date, 24 * 60);
  const [ranges, timeOff, citasDelDia] = await Promise.all([
    listHours(shopId, { barberId: barber.id, weekday: weekdayOf(input.date) }),
    timeOffBetween(shopId, dayStart, dayEnd, barber.id),
    bookedForBarber(shopId, barber.id, dayStart, dayEnd),
  ]);

  const slots: string[] = [];
  for (const r of ranges) {
    // Desde el primer bloque de 10 min dentro del tramo, mientras el servicio quepa antes de que termine.
    for (let m = Math.ceil(r.startMin / SLOT_STEP_MIN) * SLOT_STEP_MIN; m + service.durationMin <= r.endMin; m += SLOT_STEP_MIN) {
      const start = bogotaDateTime(input.date, m);
      const end = new Date(start.getTime() + service.durationMin * 60_000);
      if (start <= now) continue; // regla 3
      if (dentroDeHorario(ranges, timeOff, start, end)) continue; // regla 1 (ausencias incluidas)
      if (seCruzan(start, end, citasDelDia)) continue; // regla 2
      slots.push(formatBogota(start));
    }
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

export const FALLBACK_CLIENT_NAME = "Cliente WhatsApp";

export function knownName(name: string | null) {
  const value = name?.trim();
  return !value || value === FALLBACK_CLIENT_NAME || value === WALK_IN_NAME ? null : value;
}

type BookingInput = {
  barberId: string;
  serviceId: string;
  start: string;
  clientName: string;
};

export async function reservarCita(
  shopId: string,
  input: BookingInput & { clientPhone: string; consentSource?: ConsentSource },
  now: Date = new Date(),
  tx?: Db,
  audience?: Audience,
): Promise<Result<AppointmentView>> {
  if (!input.clientPhone) return fail("INVALID_INPUT", "El celular es obligatorio.");
  const result = await guardarCita(shopId, input, now, tx, audience);
  return result.ok ? { ok: true, data: toView(result.data, input.clientPhone) } : result;
}

export const horarioOcupado = () => fail("CONFLICT", "Ese horario ya está ocupado para ese barbero. Consulta otros horarios.");

/** Al mover, el intervalo anterior de esa misma cita no cuenta como cruce. */
export async function validarHorario(
  shopId: string, input: Omit<BookingInput, "clientName">, now: Date, tx?: Db, excludeId?: string,
): Promise<Result<{ start: Date; end: Date }>> {
  const found = await barberYServicio(shopId, input.barberId, input.serviceId, tx);
  if (!found.ok) return found;
  const { barber, service } = found.data;

  const start = new Date(input.start);
  if (Number.isNaN(start.getTime()))
    return fail("INVALID_INPUT", "La fecha de inicio no es válida.");
  // Regla 4: el fin se calcula con la duración del servicio; el cliente no lo manda.
  const end = new Date(start.getTime() + service.durationMin * 60_000);

  if (start <= now)
    return fail("IN_PAST", "No se puede reservar en el pasado."); // regla 3
  const [ranges, timeOff] = await Promise.all([
    listHours(shopId, { barberId: barber.id, weekday: weekdayOf(toBogotaParts(start).date) }, tx),
    timeOffBetween(shopId, start, end, barber.id, tx),
  ]);
  const fueraDeHorario = dentroDeHorario(ranges, timeOff, start, end); // regla 1
  if (fueraDeHorario) return fail("OUTSIDE_HOURS", fueraDeHorario);
  if (await hayCruce(shopId, barber.id, start, end, tx, excludeId)) return horarioOcupado();
  return { ok: true, data: { start, end } };
}

/** Solo reservarDesdePanel admite un celular nulo. */
async function guardarCita(
  shopId: string, input: BookingInput & AppointmentContact, now: Date = new Date(), tx?: Db,
  audience?: Audience,
): Promise<Result<Appointment>> {
  const recipients = audience ?? await prepareBooked(shopId, input.barberId);
  const save = async (db: Db): Promise<Result<Appointment>> => {
    const slot = await validarHorario(shopId, input, now, db);
    if (!slot.ok) return slot;

    // Si otra reserva gana la carrera, la transacción ajena debe poder seguir usándose.
    if (tx) await db.query("SAVEPOINT reservar_cita");
    let a: Appointment;
    try {
      a = await insertAppointment({ ...input, shopId, ...slot.data }, db);
    } catch (err) {
      if (tx) await db.query("ROLLBACK TO SAVEPOINT reservar_cita");
      if (tx && isExclusionViolation(err)) return horarioOcupado();
      throw err;
    }
    if (tx) await db.query("RELEASE SAVEPOINT reservar_cita");
    await notify(db, shopId, { kind: "appointment.booked", appointmentId: a.id, barberId: a.barberId,
      clientName: knownName(a.clientName), service: a.serviceName, start: a.start }, recipients);
    return { ok: true, data: a };
  };
  if (tx) return save(tx);
  try {
    return await withShop(shopId, save);
  } catch (err) {
    if (isExclusionViolation(err)) return horarioOcupado();
    throw err;
  }
}

export async function barberAppointments(shopId: string, barberId: string, date: string):
  Promise<Result<{ appointments: MyAppointment[] }>> {
  const today = todayInBogota();
  if (date < today || date > addDays(today, 7)) return fail("INVALID_INPUT", "Elige entre hoy y los próximos 7 días.");
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<{
      id: string; start: Date; end: Date; clientName: string; serviceName: string; attended: boolean; reported: Date | null;
    }>(
      `SELECT a.id, a.start_at AS start, a.end_at AS "end", a.client_name AS "clientName",
              s.name AS "serviceName", c.charged_at IS NOT NULL AS attended, r.reported_at AS reported
       FROM appointments a JOIN services s ON s.shop_id=a.shop_id AND s.id=a.service_id
       LEFT JOIN appointment_charges c ON c.shop_id=a.shop_id AND c.appointment_id=a.id
       LEFT JOIN no_show_reports r ON r.shop_id=a.shop_id AND r.appointment_id=a.id AND r.resolved_at IS NULL
       WHERE a.shop_id=$1 AND a.barber_id=$2 AND a.status='booked' AND a.start_at >= $3 AND a.start_at < $4
       ORDER BY a.start_at`, [shopId, barberId, bogotaDateTime(date, 0), bogotaDateTime(addDays(date, 1), 0)],
    );
    return { ok: true, data: { appointments: rows.map<MyAppointment>(({ id, start, end, clientName, serviceName, attended, reported }) => ({
      id, start: formatBogota(start), end: formatBogota(end), clientName, serviceName,
      status: attended ? "attended" : "pending",
      report: reported ? { reportedAt: formatBogota(reported) } : null,
    })) } };
  });
}

export async function reportNoShow(shopId: string, id: string, barberId: string, actor: string, sender?: Actor) {
  const audience = await prepareNotice(shopId, sender, "no_show.report");
  return withShop<Result<{ reportedAt: string }>>(shopId, async (db) => {
    const a = await lockAppointment(db, shopId, id);
    if (!a || a.barberId !== barberId) return fail("CONFLICT", "Esta cita no está en tu agenda.");
    const now = new Date();
    if (todayInBogota(a.start) !== todayInBogota(now)) return fail("CONFLICT", "Solo puedes avisar sobre citas de hoy.");
    if (a.status !== "booked" || a.chargedAt) return fail("CONFLICT", "La cita ya se cobró, se canceló o se marcó como No vino.");
    if (now.getTime() - a.start.getTime() < 15 * 60_000) return fail("CONFLICT", "Espera 15 minutos desde la hora de la cita.");
    const { rows } = await db.query<{ reported_at: Date }>(
      `INSERT INTO no_show_reports (shop_id, appointment_id, reported_by)
       VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING reported_at`, [shopId, id, actor],
    );
    if (!rows[0]) return fail("CONFLICT", "Ya hay un aviso por revisar.");
    await notify(db, shopId, { kind: "no_show.report", appointmentId: id, barberName: a.barberName, start: a.start }, audience);
    return { ok: true, data: { reportedAt: formatBogota(rows[0].reported_at) } };
  });
}

// Se llama siempre con la cita bloqueada. Una cancelación externa puede no tener actor del panel.
async function closeReport(db: Db, shopId: string, id: string, resolution: "confirmed" | "dismissed", actor?: string) {
  const result = await db.query(
    `UPDATE no_show_reports SET resolution=$3, resolved_by=$4, resolved_at=clock_timestamp()
     WHERE shop_id=$1 AND appointment_id=$2 AND resolved_at IS NULL`, [shopId, id, resolution, actor],
  );
  return !!result.rowCount;
}

/** Reglas de estado compartidas por el panel y el enlace, tras lockAppointment. */
export function activeAppointmentError(a: Appointment) {
  if (a.status !== "booked") {
    return fail("ALREADY_CANCELLED", a.status === "no_show"
      ? "Esa cita ya está cerrada: el cliente no vino." : "Esa cita ya estaba cancelada.");
  }
  if (a.chargedAt) return fail("ALREADY_CHARGED", "Esta cita ya está cobrada.");
}

export async function cancelLocked(db: Db, shopId: string, a: Appointment, actor?: string) {
  await closeReport(db, shopId, a.id, "dismissed", actor);
  await setAppointmentStatus(db, shopId, a.id, "cancelled");
  return { ...a, status: "cancelled" as const };
}

type ChargeAccess = Pick<OwnerShop, "role" | "permissions" | "discountCapPct">;

type AppointmentAction =
  | { type: "cancel"; actor?: Actor }
  | { type: "dismiss"; actor: string }
  | { type: "no_show"; now: Date; actor?: string; requireReport: boolean }
  | { type: "charge"; link?: ChargedEvent; now: Date; chargedBy: string; access: ChargeAccess; body: ChargeBody; sender?: Actor }
  | { type: "void"; role: Role; now: Date; sender?: Actor };

/** La cita es el punto común de bloqueo, incluso cuando aún no existe una fila de cobro. */
async function changeAppointment(shopId: string, id: string, action: AppointmentAction): Promise<Result<Appointment>> {
  let cap: number | null = null;
  if (action.type === "charge" && action.body.manualDiscount && action.access.role !== "owner") {
    cap = action.access.discountCapPct;
    if (!action.access.permissions.includes("discounts.manual") || cap == null) return fail("FORBIDDEN", MANUAL_FORBIDDEN);
  }
  const cancellationAudience = action.type !== "cancel" ? undefined
    : action.actor ? await preparePanelCancellation(shopId, action.actor) : await prepareClientChange(shopId);
  const audience = action.type === "void" ? await prepareNotice(shopId, action.sender, "charge.void")
    : action.type === "charge" && action.body.manualDiscount ? await prepareNotice(shopId, action.sender, "charge.manual")
    : undefined;
  return withShop<Result<Appointment>>(shopId, async (db) => {
    const a = await lockAppointment(db, shopId, id);
    if (!a) return fail("NOT_FOUND", `No existe la cita '${id}'.`);
    if (action.type === "dismiss") {
      if (!await closeReport(db, shopId, id, "dismissed", action.actor)) return fail("CONFLICT", "El aviso ya no está abierto.");
      return { ok: true, data: a };
    }
    if (action.type === "void") {
      if (!a.chargedAt) return fail("NOT_CHARGED", "Esta cita no tiene un cobro.");
      if (action.role !== "owner" && todayInBogota(a.chargedAt) !== todayInBogota(action.now)) {
        return fail("VOID_OLD", VOID_OLD_MESSAGE);
      }
      await deleteCharge(db, shopId, id);
      await db.query("DELETE FROM rating_links WHERE shop_id = $1 AND appointment_id = $2 AND used_at IS NULL", [shopId, id]);
      await notify(db, shopId, {
        kind: "charge.void", appointmentId: id, service: a.serviceName, total: a.totalCOP!, chargedAt: a.chargedAt,
      }, audience);
      return { ok: true, data: { ...a, chargedAt: null, totalCOP: null, listPriceCOP: null, discountCOP: null, promotionSummary: null, manualReason: null } };
    }
    const invalid = activeAppointmentError(a);
    if (invalid) return invalid;
    if (action.type === "cancel") {
      const cancelled = await cancelLocked(db, shopId, a, action.actor?.id);
      const notice = { appointmentId: id, barberId: a.barberId, clientName: knownName(a.clientName), start: a.start };
      await notify(db, shopId, action.actor
        ? { ...notice, kind: "appointment.cancelled", service: a.serviceName }
        : { ...notice, kind: "appointment.client_cancelled", barberName: a.barberName },
      cancellationAudience?.(a.barberId));
      return { ok: true, data: cancelled };
    }
    if (a.start > action.now) {
      return fail("NOT_STARTED", "La cita todavía no empieza: el cliente aún puede llegar.");
    }
    if (action.type === "charge") {
      const { promotionId, manualDiscount } = action.body;
      let manual = null;
      if (manualDiscount) {
        const { rows } = await db.query("SELECT 1 FROM shops WHERE id = $1 AND promotions_enabled", [shopId]);
        if (!rows.length) return fail("DISCOUNTS_OFF", DISCOUNTS_OFF_MESSAGE);
        if (cap !== null) {
          const message = discountCapError(a.priceCOP, manualDiscount, cap);
          if (message) return fail("DISCOUNT_CAP", message);
        }
        const discount = manualDiscountCOP(a.priceCOP, manualDiscount);
        if (!discount.ok) return fail("INVALID_DISCOUNT", discount.message);
        manual = { discountCOP: discount.amount, reason: manualDiscount.reason };
      }
      const offer = promotionId ? await promocionParaCobrar(db, shopId, a, promotionId) : null;
      if (promotionId && !offer) {
        return fail("PROMOTION_UNAVAILABLE", "Esta promoción ya no aplica. Revisa la sugerencia.");
      }
      action.link = await createRatingLink(db, shopId, a);
      const charge = await insertCharge(db, shopId, a, action.chargedBy, offer, manual);
      await closeReport(db, shopId, id, "dismissed", action.chargedBy);
      if (manual) await notify(db, shopId, {
        kind: "charge.manual", appointmentId: id, service: a.serviceName,
        amount: manual.discountCOP, price: a.priceCOP, reason: manual.reason,
      }, audience);
      return { ok: true, data: { ...a, ...charge, chargedPromotionId: offer?.promotionId ?? null } };
    }
    const closed = await closeReport(db, shopId, id, "confirmed", action.actor);
    if (action.requireReport && !closed) return fail("CONFLICT", "El aviso ya no está abierto.");
    await setAppointmentStatus(db, shopId, id, "no_show");
    return { ok: true, data: { ...a, status: "no_show" } };
  });
}

/** Regla 5: solo se cancela una cita activa y sin cobrar. */
export async function cancelarCita(
  shopId: string,
  input: { appointmentId: string },
): Promise<Result<AppointmentView<string | null>>> {
  const result = await changeAppointment(shopId, input.appointmentId, { type: "cancel" });
  return result.ok ? { ok: true, data: toView(result.data, result.data.clientPhone) } : result;
}

// ---------------------------------------------------------------------------
// Panel del dueño (fase 3 de PLAN-SAAS.md)
// ---------------------------------------------------------------------------

/** Lo que ve el panel de una cita: con ids (para las acciones) además de los nombres. */
export function toPanel(a: Appointment): PanelAppointment {
  return {
    ...(a.rating && { rating: a.rating }),
    noShowReport: null,
    offered: a.offeredSummary !== null && a.offeredDiscountCOP !== null
      ? { summary: a.offeredSummary, discountCOP: a.offeredDiscountCOP } : null,
    charge: a.chargedAt && a.totalCOP !== null && a.listPriceCOP !== null && a.discountCOP !== null ? {
      ...(a.offeredPromotionId && { usedOfferedPromotion: a.chargedPromotionId === a.offeredPromotionId }),
      totalCOP: a.totalCOP, chargedAt: formatBogota(a.chargedAt), listPriceCOP: a.listPriceCOP,
      discountCOP: a.discountCOP, promotionSummary: a.promotionSummary, manualReason: a.manualReason,
    } : null,
    clientId: a.clientId,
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
  const rangeStart = bogotaDateTime(from, 0);
  const rangeEnd = bogotaDateTime(addDays(to, 1), 0);
  const [all, services, appointments, hours, timeOff, earlier, reports] = await Promise.all([
    listBarbers(shopId, { includeInactive: true }),
    listServices(shopId),
    appointmentsBetween(shopId, rangeStart, rangeEnd),
    listHours(shopId),
    timeOffBetween(shopId, rangeStart, rangeEnd),
    earlierAppointmentCharges(shopId, rangeStart, rangeEnd),
    // Inicio cuenta también avisos que siguen pendientes al cambiar de semana.
    withShop(shopId, (db) => db.query<{ count: number; first: Date }>(
      `SELECT count(*)::int AS count, min(a.start_at) AS first
       FROM no_show_reports r JOIN appointments a ON a.shop_id=r.shop_id AND a.id=r.appointment_id
       WHERE r.shop_id=$1 AND r.resolved_at IS NULL HAVING count(*) > 0`, [shopId],
    )),
  ]);
  // owners es global. Resolver únicamente nombres de quienes avisaron en esta agenda.
  const reporters = appointments.flatMap((a) => a.reportedBy ? [a.reportedBy] : []);
  const names = await accountNames(reporters);
  const earlierCharges = earlier.map((c) => ({ totalCOP: c.totalCOP, chargedAt: formatBogota(c.chargedAt) }));
  // Columnas: los activos, y un inactivo solo si tiene citas en el rango (para no esconder su historial).
  const conCitas = new Set(appointments.map((a) => a.barberId));
  const barbers = all.filter((b) => b.active || conCitas.has(b.id));
  return {
    from,
    to,
    businessHours: await horarioDeLaBarberia(shopId, all.filter((b) => b.active)),
    barbers: barbers.map((b) => ({
      id: b.id,
      name: b.name,
      active: b.active,
      photoUrl: b.photoUrl,
      workDays: b.workDays,
      serviceIds: b.serviceIds,
      hours: hours
        .filter((h) => h.barberId === b.id)
        .map((h) => ({ weekday: h.weekday, start: hhmm(h.startMin), end: hhmm(h.endMin) })),
    })),
    services: services.map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin, priceCOP: s.priceCOP })),
    appointments: appointments.map((a) => ({
      ...toPanel(a),
      noShowReport: a.reportedBy && a.reportedAt
        ? { reportedBy: names.get(a.reportedBy)!, reportedAt: formatBogota(a.reportedAt) } : null,
    })),
    ...(reports.rows[0] && { openReports: { count: reports.rows[0].count, firstDay: todayInBogota(reports.rows[0].first) } }),
    ...(earlierCharges.length ? { earlierCharges } : {}),
    timeOff: timeOff.map((t) => ({
      id: t.id,
      barberId: t.barberId,
      start: formatBogota(t.start),
      end: formatBogota(t.end),
      reason: t.reason,
    })),
  };
}

/** Cita creada desde el panel (cliente que llama o llega): las MISMAS reglas que una reserva del cliente. */
export async function reservarDesdePanel(
  shopId: string,
  input: BookingInput & AppointmentContact,
  now: Date = new Date(),
): Promise<Result<PanelAppointment>> {
  const result = await guardarCita(shopId, input, now);
  return result.ok ? { ok: true, data: toPanel(result.data) } : result;
}

async function changeFromPanel(shopId: string, id: string, action: AppointmentAction): Promise<Result<PanelAppointment>> {
  const result = await changeAppointment(shopId, id, action);
  return result.ok ? { ok: true, data: toPanel(result.data) } : result;
}

export function cancelarDesdePanel(shopId: string, appointmentId: string, actor: Actor) {
  return changeFromPanel(shopId, appointmentId, { type: "cancel", actor });
}

export function marcarNoVino(shopId: string, appointmentId: string, now = new Date(), actor?: string, requireReport = false) {
  return changeFromPanel(shopId, appointmentId, { type: "no_show", now, actor, requireReport });
}

export function dismissReport(shopId: string, id: string, actor: string) {
  return changeFromPanel(shopId, id, { type: "dismiss", actor });
}

export async function cobrarCita(
  shopId: string, appointmentId: string, chargedBy: string, access: ChargeAccess, body: ChargeBody, now = new Date(), sender?: Actor,
  onCharged?: OnCharged,
) {
  const action: AppointmentAction = { type: "charge", chargedBy, access, body, now, sender };
  const result = await changeFromPanel(shopId, appointmentId, action);
  if (result.ok && action.link) void sendRatingLink(shopId, action.link, onCharged);
  return result;
}

export function anularCobro(shopId: string, appointmentId: string, role: Role, now = new Date(), sender?: Actor) {
  return changeFromPanel(shopId, appointmentId, { type: "void", role, now, sender });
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
  return { ok: true, data: list.map((a) => toView(a, input.clientPhone)) };
}
