// Acceso a PostgreSQL. Aquí solo vive el SQL "de plomería" (leer, insertar, actualizar).
// Las reglas de negocio siguen en booking.service.ts.
//
// Un Pool guarda varias conexiones abiertas y las reutiliza: abrir una conexión por consulta es lento.
// Todas las consultas usan parámetros ($1, $2...), nunca texto pegado: así no hay inyección SQL.
//
// Fase 1 del plan SaaS: cada función recibe shopId, TODAS las consultas filtran por shop_id y corren dentro
// de withShop (Row Level Security, db/05-rls.sql). Dos barreras: si una consulta olvida el WHERE,
// Postgres igual solo devuelve las filas de esa barbería.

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

/** booked = activa · cancelled = cancelada · no_show = pasó y el cliente no vino (db/07-panel.sql). */
export type AppointmentStatus = 'booked' | 'cancelled' | 'no_show';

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

/** Lo que necesitan las funciones de abajo: un Pool o un cliente dentro de una transacción. */
export type Db = Pick<pg.PoolClient, 'query'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Corre `fn` en una transacción "de una barbería" (Row Level Security, db/05-rls.sql):
 *   - SET LOCAL ROLE app_user: un rol sin permiso para saltarse las políticas;
 *   - app.shop_id = shopId: las políticas solo dejan ver y escribir filas de esa barbería.
 * Todo es LOCAL a la transacción, así funciona con el pooler de Neon (PgBouncer en modo transacción),
 * que reparte cada transacción en una conexión distinta. Al terminar, la conexión vuelve limpia al Pool.
 */
export async function withShop<T>(shopId: string, fn: (db: Db) => Promise<T>): Promise<T> {
  // El uuid va dentro del texto (una sola ida a Postgres en vez de tres): por eso se valida antes.
  if (!UUID.test(shopId)) throw new Error(`shopId inválido: '${shopId}'`);
  const client = await pool.connect();
  try {
    await client.query(`BEGIN; SET LOCAL ROLE app_user; SELECT set_config('app.shop_id', '${shopId}', true)`);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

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

export async function listBarbers(shopId: string): Promise<Barber[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Barber>(`SELECT ${BARBER_COLUMNS} FROM barbers WHERE shop_id = $1 ORDER BY name`, [
      shopId,
    ]);
    return rows;
  });
}

export async function listServices(shopId: string): Promise<Service[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Service>(
      `SELECT ${SERVICE_COLUMNS} FROM services WHERE shop_id = $1 ORDER BY duration_min`,
      [shopId],
    );
    return rows;
  });
}

export async function findBarber(shopId: string, id: string): Promise<Barber | undefined> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Barber>(`SELECT ${BARBER_COLUMNS} FROM barbers WHERE shop_id = $1 AND id = $2`, [
      shopId,
      id,
    ]);
    return rows[0];
  });
}

export async function findService(shopId: string, id: string): Promise<Service | undefined> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Service>(`SELECT ${SERVICE_COLUMNS} FROM services WHERE shop_id = $1 AND id = $2`, [
      shopId,
      id,
    ]);
    return rows[0];
  });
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

export async function listCatalogBarbers(shopId: string): Promise<CatalogBarberRow[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<CatalogBarberRow>(
      `SELECT ${CATALOG_BARBER_COLUMNS} FROM barbers WHERE shop_id = $1 ORDER BY name`,
      [shopId],
    );
    return rows;
  });
}

export async function listCatalogServices(shopId: string): Promise<CatalogServiceRow[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<CatalogServiceRow>(
      `SELECT ${CATALOG_SERVICE_COLUMNS} FROM services WHERE shop_id = $1 ORDER BY duration_min`,
      [shopId],
    );
    return rows;
  });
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
  JOIN barbers b ON b.shop_id = a.shop_id AND b.id = a.barber_id
  JOIN services s ON s.shop_id = a.shop_id AND s.id = a.service_id`;

const fromAppointments = APPOINTMENT_SELECT.replace('%SOURCE%', 'appointments');

export async function findAppointment(shopId: string, id: string): Promise<Appointment | undefined> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Appointment>(`${fromAppointments} WHERE a.shop_id = $1 AND a.id = $2`, [shopId, id]);
    return rows[0];
  });
}

export async function appointmentsByPhone(shopId: string, clientPhone: string): Promise<Appointment[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Appointment>(
      `${fromAppointments} WHERE a.shop_id = $1 AND a.client_phone = $2 ORDER BY a.start_at`,
      [shopId, clientPhone],
    );
    return rows;
  });
}

/** Citas ACTIVAS de un barbero que tocan el intervalo [from, to). Sirve para armar los horarios de un día. */
export async function bookedForBarber(shopId: string, barberId: string, from: Date, to: Date): Promise<Appointment[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Appointment>(
      `${fromAppointments}
       WHERE a.shop_id = $1 AND a.barber_id = $2 AND a.status = 'booked' AND a.start_at < $4 AND a.end_at > $3
       ORDER BY a.start_at`,
      [shopId, barberId, from, to],
    );
    return rows;
  });
}

/** Todas las citas (de cualquier estado) que empiezan en [from, to). La agenda del panel. */
export async function appointmentsBetween(shopId: string, from: Date, to: Date): Promise<Appointment[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Appointment>(
      `${fromAppointments} WHERE a.shop_id = $1 AND a.start_at >= $2 AND a.start_at < $3 ORDER BY a.start_at, b.name`,
      [shopId, from, to],
    );
    return rows;
  });
}

/** Inserta una cita. El id (A001, A002... por barbería) lo pone el trigger de db/04-shops.sql. */
export async function insertAppointment(input: {
  shopId: string;
  barberId: string;
  serviceId: string;
  clientName: string;
  clientPhone: string;
  start: Date;
  end: Date;
}): Promise<Appointment> {
  return withShop(input.shopId, async (db) => {
    // WITH ... RETURNING: inserta y, en la misma consulta, devuelve la fila nueva con su JOIN.
    const { rows } = await db.query<Appointment>(
      `WITH new_row AS (
         INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *
       )
       ${APPOINTMENT_SELECT.replace('%SOURCE%', 'new_row')}`,
      [input.shopId, input.barberId, input.serviceId, input.clientName, input.clientPhone, input.start, input.end],
    );
    return rows[0]!;
  });
}

export async function setAppointmentStatus(shopId: string, id: string, status: AppointmentStatus): Promise<void> {
  return withShop(shopId, async (db) => {
    await db.query(`UPDATE appointments SET status = $3 WHERE shop_id = $1 AND id = $2`, [shopId, id, status]);
  });
}

// ---------------------------------------------------------------------------
// Solo para pruebas
// ---------------------------------------------------------------------------

/**
 * Borra todas las citas (y sesiones y mensajes de WhatsApp), reinicia los contadores (la siguiente vuelve
 * a ser A001) y deja solo la barbería 'filo' con sus datos de ejemplo (las pruebas crean otras).
 */
export async function resetDb(): Promise<void> {
  // booking_sessions apunta a appointments: se limpian juntas o Postgres no deja hacer TRUNCATE.
  await pool.query(`TRUNCATE appointments, booking_sessions, whatsapp_inbound`);
  await pool.query(`TRUNCATE owner_sessions, password_resets, login_failures, shop_members, owners`);
  await pool.query(`DELETE FROM barbers WHERE shop_id <> (SELECT id FROM shops WHERE slug = 'filo')`);
  await pool.query(`DELETE FROM services WHERE shop_id <> (SELECT id FROM shops WHERE slug = 'filo')`);
  await pool.query(`DELETE FROM shops WHERE slug <> 'filo'`);
  await pool.query(`UPDATE shops SET appointment_seq = 0`);
}

export async function countAppointments(): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM appointments`);
  return rows[0]!.n;
}
