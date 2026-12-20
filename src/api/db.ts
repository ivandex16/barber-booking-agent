// Acceso a PostgreSQL. Aquí solo vive el SQL "de plomería" (leer, insertar, actualizar).
// Las reglas de negocio siguen en booking.service.ts.
//
// Un Pool guarda varias conexiones abiertas y las reutiliza: abrir una conexión por consulta es lento.
// Todas las consultas usan parámetros ($1, $2...), nunca texto pegado: así no hay inyección SQL.

import pg from 'pg';

const { Pool } = pg;

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = domingo ... 6 = sábado

export interface Barber {
  id: string;
  name: string;
  workDays: Weekday[];
}

export interface Service {
  id: string;
  name: string;
  durationMin: number;
  priceCOP: number;
}

export type AppointmentStatus = 'booked' | 'cancelled';

/** Una cita con el nombre del barbero y los datos del servicio (viene de un JOIN). */
export interface Appointment {
  id: string;
  barberId: string;
  barberName: string;
  serviceId: string;
  serviceName: string;
  priceCOP: number;
  clientName: string;
  clientPhone: string;
  start: Date;
  end: Date;
  status: AppointmentStatus;
}

/** Horario de la barbería: martes a sábado, 9:00 a 19:00 (hora de Bogotá), bloques de 10 minutos. */
export const BUSINESS_HOURS = {
  days: [2, 3, 4, 5, 6] as Weekday[],
  openMin: 9 * 60,
  closeMin: 19 * 60,
  slotStepMin: 10,
} as const;

/** Si no hay DATABASE_URL, usa el Postgres de docker-compose.yml. */
export const DEFAULT_DATABASE_URL = 'postgres://barberia:barberia@localhost:5432/barberia';

export const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL });

/** Cierra las conexiones. Sin esto, Node (o Jest) se queda esperando al terminar. */
export function closeDb(): Promise<void> {
  return pool.end();
}

// ---------------------------------------------------------------------------
// Catálogo: barberos y servicios
// ---------------------------------------------------------------------------

// En SQL las columnas van en snake_case; con "AS" las devolvemos en camelCase para TypeScript.
const BARBER_COLUMNS = `id, name, work_days AS "workDays"`;
const SERVICE_COLUMNS = `id, name, duration_min AS "durationMin", price_cop AS "priceCOP"`;

export async function listBarbers(): Promise<Barber[]> {
  const { rows } = await pool.query<Barber>(`SELECT ${BARBER_COLUMNS} FROM barbers ORDER BY name`);
  return rows;
}

export async function listServices(): Promise<Service[]> {
  const { rows } = await pool.query<Service>(`SELECT ${SERVICE_COLUMNS} FROM services ORDER BY duration_min`);
  return rows;
}

export async function findBarber(id: string): Promise<Barber | undefined> {
  const { rows } = await pool.query<Barber>(`SELECT ${BARBER_COLUMNS} FROM barbers WHERE id = $1`, [id]);
  return rows[0];
}

export async function findService(id: string): Promise<Service | undefined> {
  const { rows } = await pool.query<Service>(`SELECT ${SERVICE_COLUMNS} FROM services WHERE id = $1`, [id]);
  return rows[0];
}

// Catálogo con datos visuales, solo para la web (GET /catalog). Ver src/api/contract.ts.
const CATALOG_BARBER_COLUMNS = `id, name, specialty, photo_url AS "photoUrl", work_days AS "workDays"`;
const CATALOG_SERVICE_COLUMNS = `id, name, description, image_url AS "imageUrl", duration_min AS "durationMin", price_cop AS "priceCOP"`;

export interface CatalogBarberRow extends Barber {
  specialty: string | null;
  photoUrl: string | null;
}

export interface CatalogServiceRow extends Service {
  description: string | null;
  imageUrl: string | null;
}

export async function listCatalogBarbers(): Promise<CatalogBarberRow[]> {
  const { rows } = await pool.query<CatalogBarberRow>(`SELECT ${CATALOG_BARBER_COLUMNS} FROM barbers ORDER BY name`);
  return rows;
}

export async function listCatalogServices(): Promise<CatalogServiceRow[]> {
  const { rows } = await pool.query<CatalogServiceRow>(
    `SELECT ${CATALOG_SERVICE_COLUMNS} FROM services ORDER BY duration_min`,
  );
  return rows;
}

// ---------------------------------------------------------------------------
// Citas
// ---------------------------------------------------------------------------

// Columnas de una cita ya unida (JOIN) con su barbero y su servicio. "a" es el alias de la cita.
const APPOINTMENT_SELECT = `
  SELECT a.id,
         a.barber_id    AS "barberId",
         b.name         AS "barberName",
         a.service_id   AS "serviceId",
         s.name         AS "serviceName",
         s.price_cop    AS "priceCOP",
         a.client_name  AS "clientName",
         a.client_phone AS "clientPhone",
         a.start_at     AS "start",
         a.end_at       AS "end",
         a.status
  FROM %SOURCE% a
  JOIN barbers b ON b.id = a.barber_id
  JOIN services s ON s.id = a.service_id`;

const fromAppointments = APPOINTMENT_SELECT.replace('%SOURCE%', 'appointments');

export async function findAppointment(id: string): Promise<Appointment | undefined> {
  const { rows } = await pool.query<Appointment>(`${fromAppointments} WHERE a.id = $1`, [id]);
  return rows[0];
}

export async function appointmentsByPhone(clientPhone: string): Promise<Appointment[]> {
  const { rows } = await pool.query<Appointment>(
    `${fromAppointments} WHERE a.client_phone = $1 ORDER BY a.start_at`,
    [clientPhone],
  );
  return rows;
}

/** Citas ACTIVAS de un barbero que tocan el intervalo [from, to). Sirve para armar los horarios de un día. */
export async function bookedForBarber(barberId: string, from: Date, to: Date): Promise<Appointment[]> {
  const { rows } = await pool.query<Appointment>(
    `${fromAppointments}
     WHERE a.barber_id = $1 AND a.status = 'booked' AND a.start_at < $3 AND a.end_at > $2
     ORDER BY a.start_at`,
    [barberId, from, to],
  );
  return rows;
}

/** Inserta una cita. El id (A001, A002...) lo pone Postgres con la secuencia appointment_seq. */
export async function insertAppointment(input: {
  barberId: string;
  serviceId: string;
  clientName: string;
  clientPhone: string;
  start: Date;
  end: Date;
}): Promise<Appointment> {
  // WITH ... RETURNING: inserta y, en la misma consulta, devuelve la fila nueva con su JOIN.
  const { rows } = await pool.query<Appointment>(
    `WITH new_row AS (
       INSERT INTO appointments (barber_id, service_id, client_name, client_phone, start_at, end_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *
     )
     ${APPOINTMENT_SELECT.replace('%SOURCE%', 'new_row')}`,
    [input.barberId, input.serviceId, input.clientName, input.clientPhone, input.start, input.end],
  );
  return rows[0]!;
}

export async function setAppointmentStatus(id: string, status: AppointmentStatus): Promise<void> {
  await pool.query(`UPDATE appointments SET status = $2 WHERE id = $1`, [id, status]);
}

// ---------------------------------------------------------------------------
// Solo para pruebas
// ---------------------------------------------------------------------------

/** Borra todas las citas (y sesiones y mensajes de WhatsApp) y reinicia la secuencia (la siguiente vuelve a ser A001). */
export async function resetDb(): Promise<void> {
  // booking_sessions apunta a appointments: se limpian juntas o Postgres no deja hacer TRUNCATE.
  await pool.query(`TRUNCATE appointments, booking_sessions, whatsapp_inbound; ALTER SEQUENCE appointment_seq RESTART WITH 1`);
}

export async function countAppointments(): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM appointments`);
  return rows[0]!.n;
}
