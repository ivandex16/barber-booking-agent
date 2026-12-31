import { notify, prepareNotice, type Actor } from "./notifications.service";
// Barberos desde el panel (fase 4 de PLAN-SAAS.md): crear, editar, activar/desactivar,
// horario por día (varios tramos) y ausencias. Todo pasa por withShop (RLS) vía db.ts.
//
// Reglas:
//   - El id se genera del nombre: "Carlos" → carlos; si ya existe, carlos-2 (dos "Carlos" pueden convivir).
//   - Un barbero nuevo arranca con el horario por defecto (martes a sábado, 9:00–19:00).
//   - No se desactiva un barbero con citas activas por delante: primero hay que moverlas o cancelarlas.
//   - Cambiar el horario o agregar una ausencia SÍ se permite aunque deje citas por fuera: se devuelven
//     esas citas (conflicts) para que el dueño avise a los clientes. Bloquearlo dejaría al dueño sin salida.

import { slugify } from "./auth.service";
import { DAY_OFF_REASON } from "./contract";
import { todayInBogota, bogotaDateTime, formatBogota, toBogotaParts, weekdayOf } from "./time";
import type { HoursRange, NewBarberBody, PanelAppointment, PanelBarber, TimeOffBody, UpdateBarberBody } from "./contract";
import {
  assignAllServices,
  barberIds,
  DEFAULT_HOURS,
  deleteTimeOff,
  findBarber,
  insertBarber,
  insertTimeOff,
  listBarbers,
  listHours,
  replaceHours,
  serviceIds,
  setBarberServices,
  timeOffBetween,
  upcomingForBarber,
  updateBarber,
  withShop,
  type Appointment,
} from "./db";
import { toPanel, type Result } from "./booking.service";

const fail = (code: "NOT_FOUND" | "CONFLICT" | "HAS_UPCOMING", message: string) => ({ ok: false as const, code, message });

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const FAR_FUTURE = new Date("9999-12-31T00:00:00Z");

/** Especialidad (no está en el tipo Barber de db.ts: solo la usan el catálogo y el panel). */
async function specialtyOf(shopId: string, id: string): Promise<string | null> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<{ specialty: string | null }>(`SELECT specialty FROM barbers WHERE shop_id = $1 AND id = $2`, [shopId, id]);
    return rows[0]?.specialty ?? null;
  });
}

/** Un barbero tal como lo ve el panel: horario, ausencias que no han terminado y citas por delante. */
async function panelBarber(shopId: string, id: string, now: Date): Promise<PanelBarber | undefined> {
  const barber = await findBarber(shopId, id);
  if (!barber) return undefined;
  const [hours, timeOff, upcoming, specialty] = await Promise.all([
    listHours(shopId, { barberId: id }),
    timeOffBetween(shopId, now, FAR_FUTURE, id),
    upcomingForBarber(shopId, id, now),
    specialtyOf(shopId, id),
  ]);
  return {
    id: barber.id,
    name: barber.name,
    specialty,
    photoUrl: barber.photoUrl,
    active: barber.active,
    hours: hours.map((h) => ({ weekday: h.weekday, start: hhmm(h.startMin), end: hhmm(h.endMin) })),
    timeOff: timeOff.map((t) => ({ id: t.id, barberId: t.barberId, start: formatBogota(t.start), end: formatBogota(t.end), reason: t.reason })),
    upcomingAppointments: upcoming.length,
    serviceIds: barber.serviceIds,
  };
}

/** Todos los barberos (activos e inactivos), en orden de nombre. */
export async function listarBarberosPanel(shopId: string, now: Date = new Date()): Promise<PanelBarber[]> {
  const barbers = await listBarbers(shopId, { includeInactive: true });
  return Promise.all(barbers.map(async (b) => (await panelBarber(shopId, b.id, now))!));
}

/** Crea un barbero con un id libre (carlos, carlos-2...) y el horario por defecto. */
export async function crearBarbero(shopId: string, input: NewBarberBody, now: Date = new Date()): Promise<Result<PanelBarber>> {
  const taken = new Set(await barberIds(shopId));
  const base = slugify(input.name);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  await insertBarber(shopId, { id, name: input.name.trim(), specialty: input.specialty?.trim() || null });
  await assignAllServices(shopId, id); // arranca haciendo todos los servicios activos
  await replaceHours(
    shopId,
    id,
    DEFAULT_HOURS.days.map((weekday) => ({ weekday, startMin: DEFAULT_HOURS.startMin, endMin: DEFAULT_HOURS.endMin })),
  );
  return { ok: true, data: (await panelBarber(shopId, id, now))! };
}

export async function actualizarBarbero(
  shopId: string,
  id: string,
  input: UpdateBarberBody,
  now: Date = new Date(),
): Promise<Result<PanelBarber>> {
  const barber = await findBarber(shopId, id);
  if (!barber) return fail("NOT_FOUND", `No existe el barbero '${id}'.`);
  if (input.active === false && barber.active) {
    const upcoming = await upcomingForBarber(shopId, id, now);
    if (upcoming.length > 0) {
      return fail(
        "HAS_UPCOMING",
        `${barber.name} tiene ${upcoming.length} ${upcoming.length === 1 ? "cita" : "citas"} por delante. Cancélalas o pásalas a otro barbero antes de desactivarlo.`,
      );
    }
  }
  if (input.serviceIds) {
    const known = new Set(await serviceIds(shopId));
    const unknown = input.serviceIds.find((s) => !known.has(s));
    if (unknown) return fail("NOT_FOUND", `No existe el servicio '${unknown}'.`);
  }
  await updateBarber(shopId, id, {
    name: input.name?.trim(),
    specialty: input.specialty === undefined ? undefined : input.specialty?.trim() || null,
    active: input.active,
  });
  if (input.serviceIds) await setBarberServices(shopId, id, [...new Set(input.serviceIds)]);
  return { ok: true, data: (await panelBarber(shopId, id, now))! };
}

/** ¿La cita cabe en el horario (algún tramo de su día) y no toca ninguna ausencia? */
function fits(a: Appointment, ranges: Array<{ weekday: number; startMin: number; endMin: number }>, timeOff: Array<{ start: Date; end: Date }>) {
  const s = toBogotaParts(a.start);
  const e = toBogotaParts(a.end);
  const day = weekdayOf(s.date);
  const inHours = ranges.some((r) => r.weekday === day && s.minutes >= r.startMin && e.minutes <= r.endMin && s.date === e.date);
  return inHours && !timeOff.some((t) => a.start < t.end && a.end > t.start);
}

/** Citas activas por delante que ya no caben en el horario o chocan con una ausencia. */
async function conflictsFor(shopId: string, id: string, now: Date): Promise<PanelAppointment[]> {
  const [upcoming, hours, timeOff] = await Promise.all([
    upcomingForBarber(shopId, id, now),
    listHours(shopId, { barberId: id }),
    timeOffBetween(shopId, now, FAR_FUTURE, id),
  ]);
  return upcoming.filter((a) => !fits(a, hours, timeOff)).map(toPanel);
}

/** Reemplaza el horario de la semana. Devuelve las citas que quedaron por fuera (no se cancelan solas). */
export async function cambiarHorario(
  shopId: string,
  id: string,
  hours: HoursRange[],
  now: Date = new Date(),
): Promise<Result<{ barber: PanelBarber; conflicts: PanelAppointment[] }>> {
  if (!(await findBarber(shopId, id))) return fail("NOT_FOUND", `No existe el barbero '${id}'.`);
  await replaceHours(
    shopId,
    id,
    hours.map((h) => ({ weekday: h.weekday, startMin: toMin(h.start), endMin: toMin(h.end) })),
  );
  return { ok: true, data: { barber: (await panelBarber(shopId, id, now))!, conflicts: await conflictsFor(shopId, id, now) } };
}

/** Agrega una ausencia. Devuelve las citas activas que caen dentro (para avisarles a esos clientes). */
export async function agregarAusencia(
  shopId: string,
  id: string,
  input: TimeOffBody,
  now: Date = new Date(),
): Promise<Result<{ barber: PanelBarber; conflicts: PanelAppointment[] }>> {
  if (!(await findBarber(shopId, id))) return fail("NOT_FOUND", `No existe el barbero '${id}'.`);
  await insertTimeOff(shopId, { barberId: id, start: new Date(input.start), end: new Date(input.end), reason: input.reason || null });
  return { ok: true, data: { barber: (await panelBarber(shopId, id, now))!, conflicts: await conflictsFor(shopId, id, now) } };
}

// Serializar las marcas sobre la ficha para que dos peticiones simultáneas no dupliquen la ausencia.
async function cambiarFalta(shopId: string, id: string, now: Date, add: boolean, actor?: Actor) {
  const audience = await prepareNotice(shopId, actor, "barber.day_off");
  const start = bogotaDateTime(todayInBogota(now), 0);
  const end = new Date(start.getTime() + 86_400_000);
  return withShop(shopId, async (db) => {
    const active = await db.query<{ name: string }>("SELECT name FROM barbers WHERE shop_id=$1 AND id=$2 AND active FOR UPDATE", [shopId, id]);
    if (!active.rowCount) return fail("NOT_FOUND", "No se encontró el barbero activo.");
    const args = [shopId, id, start, end, DAY_OFF_REASON];
    const exact = "shop_id=$1 AND barber_id=$2 AND start_at=$3 AND end_at=$4 AND reason=$5";
    if (add) {
      const existing = await db.query(`SELECT 1 FROM barber_time_off WHERE ${exact}`, args);
      if (existing.rowCount) return fail("CONFLICT", "Ya está marcado que faltó hoy.");
      await db.query("INSERT INTO barber_time_off (shop_id, barber_id, start_at, end_at, reason) VALUES ($1,$2,$3,$4,$5)", args);
      if (audience) {
        const { rows } = await db.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM appointments WHERE shop_id=$1 AND barber_id=$2
           AND status='booked' AND start_at >= $3 AND start_at < $4`, [shopId, id, start, end],
        );
        await notify(db, shopId, {
          kind: "barber.day_off", barberId: id, barberName: active.rows[0]!.name, count: rows[0]!.count,
        }, audience);
      }
    } else {
      const removed = await db.query(`DELETE FROM barber_time_off WHERE ${exact}`, args);
      if (!removed.rowCount) return fail("NOT_FOUND", "Esa ausencia no existe.");
    }
    return { ok: true as const, start, end };
  });
}

export async function marcarFalta(shopId: string, id: string, now = new Date(), actor?: Actor) {
  const result = await cambiarFalta(shopId, id, now, true, actor);
  if (!result.ok) return result;
  const appointments = await upcomingForBarber(shopId, id, result.start);
  const conflicts = appointments.filter((a) => a.start < result.end).map(toPanel);
  return { ok: true as const, data: { barber: (await panelBarber(shopId, id, now))!, conflicts } };
}

export async function quitarFalta(shopId: string, id: string, now = new Date()) {
  const result = await cambiarFalta(shopId, id, now, false);
  if (!result.ok) return result;
  return { ok: true as const, data: (await panelBarber(shopId, id, now))! };
}

export async function borrarAusencia(shopId: string, id: string, timeOffId: string, now: Date = new Date()): Promise<Result<PanelBarber>> {
  if (!(await deleteTimeOff(shopId, id, timeOffId))) return fail("NOT_FOUND", "Esa ausencia no existe.");
  const barber = await panelBarber(shopId, id, now);
  return barber ? { ok: true, data: barber } : fail("NOT_FOUND", `No existe el barbero '${id}'.`);
}
