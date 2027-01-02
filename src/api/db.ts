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
import type { NewClientBody, UpdateClientBody } from './contract';
import { PRIVACY_VERSION, type ConsentSource } from './privacy';

const { Pool } = pg;

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = domingo ... 6 = sábado

export interface Barber {
  id: string;
  name: string;
  /** false = ya no atiende (no se ofrece ni se le reserva), pero conserva su historial. */
  active: boolean;
  /** Días con al menos un tramo en barber_hours (se calcula, no se guarda). */
  workDays: Weekday[];
  /** Servicios ACTIVOS que hace (barber_services, db/09-services.sql). */
  serviceIds: string[];
  /** Foto (db/03-whatsapp.sql; se sube desde el panel desde la fase 5c). */
  photoUrl: string | null;
}

/** Un tramo de horario: el barbero atiende ese día de startMin a endMin (minutos desde las 00:00). */
export interface HoursRange {
  barberId: string;
  weekday: Weekday;
  startMin: number;
  endMin: number;
}

export interface TimeOff {
  id: string;
  barberId: string;
  start: Date;
  end: Date;
  reason: string | null;
}

export interface Service {
  id: string;
  name: string;
  durationMin: number;
  priceCOP: number;
  /** false = ya no se ofrece; las citas que lo usaron se conservan. */
  active: boolean;
}

/** booked = activa · cancelled = cancelada · no_show = pasó y el cliente no vino (db/07-panel.sql). */
export type AppointmentStatus = 'booked' | 'cancelled' | 'no_show';

/** Una cita de paso no identifica al cliente ni registra autorización. */
export type AppointmentContact =
  | { clientPhone: string; consentSource?: ConsentSource }
  | { clientPhone: null; consentSource?: never };

/** Una cita con el nombre del barbero y los datos del servicio (viene de un JOIN). */
export interface Appointment {
  id: string;
  clientId: string | null;
  barberId: string;
  barberName: string;
  /** Foto del barbero (para la tarjeta de WhatsApp). */
  barberPhotoUrl: string | null;
  serviceId: string;
  serviceName: string;
  priceCOP: number;
  clientName: string;
  clientPhone: string | null;
  start: Date;
  end: Date;
  status: AppointmentStatus;
  listPriceCOP: number | null;
  discountCOP: number | null;
  promotionSummary: string | null;
  manualReason: string | null;
  chargedPromotionId: string | null;
  offeredPromotionId: string | null;
  offeredSummary: string | null;
  offeredDiscountCOP: number | null;
  totalCOP: number | null;
  rating?: number | null;
  chargedAt: Date | null;
}

/** Las citas empiezan en bloques de 10 minutos (9:00, 9:10, 9:20...). */
export const SLOT_STEP_MIN = 10;

/**
 * Horario por defecto de un barbero nuevo: martes a sábado, 9:00 a 19:00 (el horario fijo de antes).
 * Desde la fase 4 cada barbero tiene el suyo en barber_hours; esto solo es el punto de partida.
 */
export const DEFAULT_HOURS = { days: [2, 3, 4, 5, 6] as Weekday[], startMin: 9 * 60, endMin: 19 * 60 };

/** Si no hay DATABASE_URL, usa el Postgres de docker-compose.yml. */
export const DEFAULT_DATABASE_URL = 'postgres://barberia:barberia@localhost:5432/barberia';

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
  // SEC-10: sin límites, una base que no contesta deja las peticiones esperando para siempre.
  connectionTimeoutMillis: 10_000, // alcanza para que Neon despierte
  query_timeout: 15_000,
});
guardPool(pool);

/**
 * SEC-10: si la base corta una conexión (Neon se duerme o reinicia), pg emite 'error'. Sin quien lo atienda,
 * Node tumba la API. Aquí solo se anota: el Pool descarta esa conexión y abre otra cuando haga falta.
 */
export function guardPool(target: pg.Pool, log: (line: string) => void = (line) => console.error(line)): void {
  target.on('error', (err) => log(`[base] se cortó una conexión en reposo: ${err.message}`));
  // Mientras una conexión está prestada a una transacción, el Pool no la escucha.
  target.on('connect', (client) => client.on('error', (err) => log(`[base] se cortó una conexión en uso: ${err.message}`)));
}

/**
 * Deshace la transacción. Devuelve true si ni eso respondió: esa conexión quedó trabada y hay que
 * descartarla (client.release(true)) en vez de devolverla al Pool.
 */
export function rollbackFailed(client: Pick<pg.PoolClient, 'query'>): Promise<boolean> {
  return client.query('ROLLBACK').then(
    () => false,
    () => true,
  );
}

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
  let broken = false;
  try {
    await client.query(`BEGIN; SET LOCAL ROLE app_user; SELECT set_config('app.shop_id', '${shopId}', true)`);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    broken = await rollbackFailed(client);
    throw err;
  } finally {
    client.release(broken);
  }
}

/** Cierra las conexiones. Sin esto, Node (o Jest) se queda esperando al terminar. */
export async function closeDb(): Promise<void> {
  await Promise.all([pool.end(), adminPool?.end()]);
}

// ---------------------------------------------------------------------------
// Catálogo: barberos y servicios
// ---------------------------------------------------------------------------

// En SQL las columnas van en snake_case; con "AS" las devolvemos en camelCase para TypeScript.
// workDays se calcula de barber_hours: los días que tienen al menos un tramo.
const WORK_DAYS = `COALESCE((SELECT array_agg(DISTINCT h.weekday ORDER BY h.weekday) FROM barber_hours h
                    WHERE h.shop_id = barbers.shop_id AND h.barber_id = barbers.id), '{}') AS "workDays"`;
// serviceIds: los servicios activos que hace (barber_services).
const SERVICE_IDS = `COALESCE((SELECT array_agg(bs.service_id ORDER BY bs.service_id) FROM barber_services bs
                      JOIN services sv ON sv.shop_id = bs.shop_id AND sv.id = bs.service_id AND sv.active
                      WHERE bs.shop_id = barbers.shop_id AND bs.barber_id = barbers.id), '{}') AS "serviceIds"`;
const BARBER_COLUMNS = `id, name, active, photo_url AS "photoUrl", ${WORK_DAYS}, ${SERVICE_IDS}`;
const SERVICE_COLUMNS = `id, name, duration_min AS "durationMin", price_cop AS "priceCOP", active`;

/** Barberos de la barbería. Por defecto solo los activos (los que se ofrecen a los clientes). */
export async function listBarbers(shopId: string, opts: { includeInactive?: boolean } = {}): Promise<Barber[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Barber>(
      `SELECT ${BARBER_COLUMNS} FROM barbers WHERE shop_id = $1 ${opts.includeInactive ? "" : "AND active"} ORDER BY name, id`,
      [shopId],
    );
    return rows;
  });
}

/** Servicios de la barbería. Por defecto solo los activos (los que se ofrecen). */
export async function listServices(shopId: string, opts: { includeInactive?: boolean } = {}): Promise<Service[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Service>(
      `SELECT ${SERVICE_COLUMNS} FROM services WHERE shop_id = $1 ${opts.includeInactive ? "" : "AND active"} ORDER BY duration_min, name`,
      [shopId],
    );
    return rows;
  });
}

function inShop<T>(shopId: string, tx: Db | undefined, read: (db: Db) => Promise<T>) {
  return tx ? read(tx) : withShop(shopId, read);
}

export async function findBarber(shopId: string, id: string, tx?: Db): Promise<Barber | undefined> {
  return inShop(shopId, tx, async (db) => {
    const { rows } = await db.query<Barber>(`SELECT ${BARBER_COLUMNS} FROM barbers WHERE shop_id = $1 AND id = $2`, [
      shopId,
      id,
    ]);
    return rows[0];
  });
}

export async function findService(shopId: string, id: string, tx?: Db): Promise<Service | undefined> {
  return inShop(shopId, tx, async (db) => {
    const { rows } = await db.query<Service>(`SELECT ${SERVICE_COLUMNS} FROM services WHERE shop_id = $1 AND id = $2`, [
      shopId,
      id,
    ]);
    return rows[0];
  });
}

// Catálogo con datos visuales, solo para la web (GET /catalog). Ver src/api/contract.ts.
const CATALOG_BARBER_COLUMNS = `id, name, active, specialty, photo_url AS "photoUrl", ${WORK_DAYS}, ${SERVICE_IDS}`;
const CATALOG_SERVICE_COLUMNS = `id, name, description, image_url AS "imageUrl", duration_min AS "durationMin", price_cop AS "priceCOP", active`;

export interface CatalogBarberRow extends Barber {
  specialty: string | null;
}

export interface CatalogServiceRow extends Service {
  description: string | null;
  imageUrl: string | null;
}

export async function listCatalogBarbers(shopId: string): Promise<CatalogBarberRow[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<CatalogBarberRow>(
      `SELECT ${CATALOG_BARBER_COLUMNS} FROM barbers WHERE shop_id = $1 AND active ORDER BY name, id`,
      [shopId],
    );
    return rows;
  });
}

export async function listCatalogServices(shopId: string): Promise<CatalogServiceRow[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<CatalogServiceRow>(
      `SELECT ${CATALOG_SERVICE_COLUMNS} FROM services WHERE shop_id = $1 AND active ORDER BY duration_min, name`,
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
         b.photo_url    AS "barberPhotoUrl",
         a.service_id   AS "serviceId",
         s.name         AS "serviceName",
         a.price_cop    AS "priceCOP",
         a.client_id    AS "clientId",
         rat.stars AS rating,
         a.client_name  AS "clientName",
         a.client_phone AS "clientPhone",
         a.start_at     AS "start",
         a.end_at       AS "end",
         a.offered_promotion_id AS "offeredPromotionId", a.offered_promotion_summary AS "offeredSummary",
         a.offered_discount_cop AS "offeredDiscountCOP", ch.promotion_id AS "chargedPromotionId",
         ch.list_price_cop AS "listPriceCOP", ch.discount_cop AS "discountCOP", ch.promotion_summary AS "promotionSummary",
         ch.manual_reason AS "manualReason", ch.total_cop AS "totalCOP", ch.charged_at AS "chargedAt",
         a.status
  FROM %SOURCE% a
  LEFT JOIN appointment_ratings rat ON rat.shop_id = a.shop_id AND rat.appointment_id = a.id
  LEFT JOIN appointment_charges ch ON ch.shop_id = a.shop_id AND ch.appointment_id = a.id
  JOIN barbers b ON b.shop_id = a.shop_id AND b.id = a.barber_id
  JOIN services s ON s.shop_id = a.shop_id AND s.id = a.service_id`;

const fromAppointments = APPOINTMENT_SELECT.replace('%SOURCE%', 'appointments');

// ---------------------------------------------------------------------------
// Clientes (R1)
// ---------------------------------------------------------------------------

interface ClientSearchRow {
  id: string;
  name: string;
  phone: string;
  hasConsent: boolean;
  visits: number;
  lastStart: Date | null;
  barberName: string | null;
  serviceName: string | null;
}

export async function searchClients(shopId: string, q: string): Promise<ClientSearchRow[]> {
  // LIKE debe buscar los caracteres que escribió el usuario, incluso %, _ y la barra invertida.
  const compact = q.replace(/[\s-]/g, '');
  const byPhone = /^\d+$/.test(compact);
  const text = byPhone ? compact : q.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const pattern = '%' + text.replace(/[\\%_]/g, '\\$&') + '%';
  const field = byPhone
    ? 'c.phone'
    : `lower(regexp_replace(normalize(c.name, NFD) COLLATE "C", '[\u0300-\u036f]', '', 'g'))`;

  return withShop(shopId, async (db) => {
    // Ordenar por la última cita de cualquier estado. Solo las cobradas cuentan como visitas.
    const { rows } = await db.query<ClientSearchRow>(
      `SELECT c.id, c.name, c.phone, c.consent_at IS NOT NULL AS "hasConsent",
              coalesce(v.visits, 0) AS visits, v.start_at AS "lastStart",
              b.name AS "barberName", s.name AS "serviceName"
       FROM clients c
       LEFT JOIN LATERAL (
         SELECT a.start_at, a.barber_id, a.service_id, (count(*) OVER ())::int AS visits
         FROM appointments a
         JOIN appointment_charges ch ON ch.shop_id = a.shop_id AND ch.appointment_id = a.id
         WHERE a.shop_id = c.shop_id AND a.client_id = c.id
         ORDER BY a.start_at DESC, a.id DESC LIMIT 1
       ) v ON true
       LEFT JOIN barbers b ON b.shop_id = c.shop_id AND b.id = v.barber_id
       LEFT JOIN services s ON s.shop_id = c.shop_id AND s.id = v.service_id
       WHERE c.shop_id = $1 AND ($2::text IS NULL OR ${field} LIKE $2 ESCAPE '\\')
       ORDER BY coalesce((SELECT max(a.start_at) FROM appointments a
                          WHERE a.shop_id = c.shop_id AND a.client_id = c.id), c.created_at) DESC, c.id
       LIMIT 20`,
      [shopId, text ? pattern : null],
    );
    return rows;
  });
}

interface ClientRow {
  id: string;
  name: string;
  phone: string;
  birthDay: number | null;
  birthMonth: number | null;
  consentAt: Date | null;
  consentSource: ConsentSource | null;
  createdAt: Date;
  visits: number;
}

export async function findClient(shopId: string, id: string): Promise<ClientRow | undefined> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<ClientRow>(
      `SELECT c.id, c.name, c.phone, c.birth_day AS "birthDay", c.birth_month AS "birthMonth",
              c.consent_at AS "consentAt", c.consent_source AS "consentSource", c.created_at AS "createdAt",
              (SELECT count(*)::int FROM appointments a
               JOIN appointment_charges ch ON ch.shop_id = a.shop_id AND ch.appointment_id = a.id
               WHERE a.shop_id = c.shop_id AND a.client_id = c.id) AS visits
       FROM clients c WHERE c.shop_id = $1 AND c.id = $2`,
      [shopId, id],
    );
    return rows[0];
  });
}

export async function clientAppointments(shopId: string, id: string, now: Date) {
  return withShop(shopId, async (db) => {
    const sql = `${fromAppointments} WHERE a.shop_id = $1 AND a.client_id = $2`;
    const params = [shopId, id, now];
    const upcoming = await db.query<Appointment>(
      `${sql} AND a.status = 'booked' AND a.start_at >= $3 ORDER BY a.start_at, a.id`, params,
    );
    const history = await db.query<Appointment>(
      `${sql} AND a.start_at < $3 ORDER BY a.start_at DESC, a.id DESC LIMIT 50`, params,
    );
    return { upcoming: upcoming.rows, history: history.rows };
  });
}

export async function insertClient(shopId: string, input: NewClientBody): Promise<string> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO clients (shop_id, name, phone, birth_day, birth_month, consent_at, consent_source, consent_version)
       VALUES ($1, $2, $3, $4, $5, now(), 'panel', $6) RETURNING id`,
      [shopId, input.name, input.phone, input.birthday?.day, input.birthday?.month, PRIVACY_VERSION],
    );
    return rows[0]!.id;
  });
}

export async function updateClient(shopId: string, id: string, input: UpdateClientBody): Promise<boolean> {
  return withShop(shopId, async (db) => {
    // Omitir birthday conserva el dato. Enviar null borra día y mes.
    const result = await db.query(
      `UPDATE clients SET name = coalesce($3, name),
         birth_day = CASE WHEN $4 THEN $5 ELSE birth_day END,
         birth_month = CASE WHEN $4 THEN $6 ELSE birth_month END,
         consent_at = CASE WHEN $7 AND consent_at IS NULL THEN now() ELSE consent_at END,
         consent_source = CASE WHEN $7 AND consent_at IS NULL THEN 'panel' ELSE consent_source END,
         consent_version = CASE WHEN $7 AND consent_at IS NULL THEN $8 ELSE consent_version END
       WHERE shop_id = $1 AND id = $2`,
      [shopId, id, input.name, input.birthday !== undefined, input.birthday?.day, input.birthday?.month,
       input.consent === true, PRIVACY_VERSION],
    );
    return result.rowCount === 1;
  });
}

export async function findAppointment(shopId: string, id: string, tx?: Db): Promise<Appointment | undefined> {
  const read = async (db: Db) => {
    const { rows } = await db.query<Appointment>(`${fromAppointments} WHERE a.shop_id = $1 AND a.id = $2`, [shopId, id]);
    return rows[0];
  };
  return tx ? read(tx) : withShop(shopId, read);
}

/** Tras esperar por el bloqueo, una consulta nueva ya ve el cobro que pudo confirmar otra transacción. */
export async function lockAppointment(db: Db, shopId: string, id: string) {
  const lock = await db.query('SELECT id FROM appointments WHERE shop_id = $1 AND id = $2 FOR UPDATE', [shopId, id]);
  return lock.rowCount ? findAppointment(shopId, id, db) : undefined;
}

export async function appointmentsByPhone(shopId: string, clientPhone: string, upcoming?: { db: Db; now: Date }): Promise<Appointment[]> {
  return inShop(shopId, upcoming?.db, async (db) => {
    const { rows } = await db.query<Appointment>(
      `${fromAppointments} WHERE a.shop_id = $1 AND a.client_phone = $2
       AND ($3::timestamptz IS NULL OR (a.status = 'booked' AND ch.charged_at IS NULL AND a.start_at > $3))
       ORDER BY a.start_at`,
      [shopId, clientPhone, upcoming?.now ?? null],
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

// ---------------------------------------------------------------------------
// Horarios y ausencias de los barberos (fase 4, db/08-schedules.sql)
// ---------------------------------------------------------------------------

const HOURS_COLUMNS = `barber_id AS "barberId", weekday, start_min AS "startMin", end_min AS "endMin"`;

/** Tramos de horario. Con barberId, solo los de ese barbero; con weekday, solo los de ese día. */
export async function listHours(shopId: string, filter: { barberId?: string; weekday?: number } = {}, tx?: Db): Promise<HoursRange[]> {
  return inShop(shopId, tx, async (db) => {
    const { rows } = await db.query<HoursRange>(
      `SELECT ${HOURS_COLUMNS} FROM barber_hours
       WHERE shop_id = $1 AND ($2::text IS NULL OR barber_id = $2) AND ($3::smallint IS NULL OR weekday = $3)
       ORDER BY barber_id, weekday, start_min`,
      [shopId, filter.barberId ?? null, filter.weekday ?? null],
    );
    return rows;
  });
}

/** Reemplaza TODO el horario de un barbero (en una transacción: o queda el nuevo completo, o el viejo). */
export async function replaceHours(
  shopId: string,
  barberId: string,
  hours: Array<{ weekday: number; startMin: number; endMin: number }>,
): Promise<void> {
  await withShop(shopId, async (db) => {
    await db.query(`DELETE FROM barber_hours WHERE shop_id = $1 AND barber_id = $2`, [shopId, barberId]);
    for (const h of hours) {
      await db.query(
        `INSERT INTO barber_hours (shop_id, barber_id, weekday, start_min, end_min) VALUES ($1, $2, $3, $4, $5)`,
        [shopId, barberId, h.weekday, h.startMin, h.endMin],
      );
    }
  });
}

const TIME_OFF_COLUMNS = `id, barber_id AS "barberId", start_at AS "start", end_at AS "end", reason`;

/** Ausencias que tocan [from, to). Con barberId, solo las de ese barbero. */
export async function timeOffBetween(shopId: string, from: Date, to: Date, barberId?: string, tx?: Db): Promise<TimeOff[]> {
  return inShop(shopId, tx, async (db) => {
    const { rows } = await db.query<TimeOff>(
      `SELECT ${TIME_OFF_COLUMNS} FROM barber_time_off
       WHERE shop_id = $1 AND ($2::text IS NULL OR barber_id = $2) AND start_at < $4 AND end_at > $3
       ORDER BY start_at`,
      [shopId, barberId ?? null, from, to],
    );
    return rows;
  });
}

export async function insertTimeOff(
  shopId: string,
  input: { barberId: string; start: Date; end: Date; reason: string | null },
): Promise<TimeOff> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<TimeOff>(
      `INSERT INTO barber_time_off (shop_id, barber_id, start_at, end_at, reason) VALUES ($1, $2, $3, $4, $5)
       RETURNING ${TIME_OFF_COLUMNS}`,
      [shopId, input.barberId, input.start, input.end, input.reason],
    );
    return rows[0]!;
  });
}

/** Borra una ausencia de un barbero. true si existía (y era de esta barbería, por RLS). */
export async function deleteTimeOff(shopId: string, barberId: string, id: string): Promise<boolean> {
  return withShop(shopId, async (db) => {
    const { rowCount } = await db.query(`DELETE FROM barber_time_off WHERE shop_id = $1 AND barber_id = $2 AND id = $3`, [
      shopId,
      barberId,
      id,
    ]);
    return (rowCount ?? 0) > 0;
  });
}

export async function insertBarber(shopId: string, input: { id: string; name: string; specialty: string | null }): Promise<void> {
  await withShop(shopId, (db) =>
    db.query(`INSERT INTO barbers (shop_id, id, name, specialty) VALUES ($1, $2, $3, $4)`, [shopId, input.id, input.name, input.specialty]),
  );
}

export async function updateBarber(
  shopId: string,
  id: string,
  input: { name?: string; specialty?: string | null; active?: boolean },
): Promise<void> {
  await withShop(shopId, (db) =>
    db.query(
      `UPDATE barbers SET name = COALESCE($3, name),
                          specialty = CASE WHEN $4::boolean THEN $5 ELSE specialty END,
                          active = COALESCE($6, active)
       WHERE shop_id = $1 AND id = $2`,
      [shopId, id, input.name ?? null, input.specialty !== undefined, input.specialty ?? null, input.active ?? null],
    ),
  );
}

/**
 * Cambia la foto de un barbero, la imagen de un servicio o el logo (fase 5c, db/12-media.sql).
 * Devuelve la URL que había (para borrar el archivo viejo), o undefined si no existe (o es de otra barbería).
 */
export async function setMediaUrl(
  shopId: string,
  target: { kind: "barber" | "service"; id: string } | { kind: "logo" },
  url: string | null,
): Promise<{ previous: string | null } | undefined> {
  const [table, column, idCol] =
    target.kind === "barber" ? ["barbers", "photo_url", "id"] : target.kind === "service" ? ["services", "image_url", "id"] : ["shops", "logo_url", null];
  return withShop(shopId, async (db) => {
    // FOR UPDATE: dos subidas a la vez no se pisan la URL vieja.
    const where = idCol ? `shop_id = $1 AND ${idCol} = $2` : `id = $1`;
    const params = idCol ? [shopId, (target as { id: string }).id] : [shopId];
    const { rows } = await db.query<{ url: string | null }>(`SELECT ${column} AS url FROM ${table} WHERE ${where} FOR UPDATE`, params);
    if (!rows[0]) return undefined;
    await db.query(`UPDATE ${table} SET ${column} = $${params.length + 1} WHERE ${where}`, [...params, url]);
    return { previous: rows[0].url };
  });
}

// ---------------------------------------------------------------------------
// Servicios desde el panel (fase 5a, db/09-services.sql)
// ---------------------------------------------------------------------------

export interface ServiceRow extends Service {
  description: string | null;
  imageUrl: string | null;
  /** Barberos (de cualquier estado) que lo hacen. */
  barberIds: string[];
  /** Si es un combo: los servicios que incluye (db/10-service-components.sql). */
  includes: string[];
}

/** Todos los servicios con descripción y quién los hace (panel). */
export async function listServicesForPanel(shopId: string): Promise<ServiceRow[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<ServiceRow>(
      `SELECT ${SERVICE_COLUMNS}, description, image_url AS "imageUrl",
              COALESCE((SELECT array_agg(bs.barber_id ORDER BY bs.barber_id) FROM barber_services bs
                        WHERE bs.shop_id = services.shop_id AND bs.service_id = services.id), '{}') AS "barberIds",
              COALESCE((SELECT array_agg(sc.component_id ORDER BY sc.component_id) FROM service_components sc
                        WHERE sc.shop_id = services.shop_id AND sc.service_id = services.id), '{}') AS "includes"
       FROM services WHERE shop_id = $1 ORDER BY active DESC, duration_min, name`,
      [shopId],
    );
    return rows;
  });
}

export async function insertService(
  shopId: string,
  input: { id: string; name: string; description: string | null; imageUrl: string | null; durationMin: number; priceCOP: number },
): Promise<void> {
  await withShop(shopId, (db) =>
    db.query(`INSERT INTO services (shop_id, id, name, description, duration_min, price_cop, image_url) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
      shopId,
      input.id,
      input.name,
      input.description,
      input.durationMin,
      input.priceCOP,
      input.imageUrl,
    ]),
  );
}

export async function updateService(
  shopId: string,
  id: string,
  input: { name?: string; description?: string | null; durationMin?: number; priceCOP?: number; active?: boolean },
): Promise<void> {
  await withShop(shopId, (db) =>
    db.query(
      `UPDATE services SET name = COALESCE($3, name),
                           description = CASE WHEN $4::boolean THEN $5 ELSE description END,
                           duration_min = COALESCE($6, duration_min),
                           price_cop = COALESCE($7, price_cop),
                           active = COALESCE($8, active)
       WHERE shop_id = $1 AND id = $2`,
      [
        shopId,
        id,
        input.name ?? null,
        input.description !== undefined,
        input.description ?? null,
        input.durationMin ?? null,
        input.priceCOP ?? null,
        input.active ?? null,
      ],
    ),
  );
}

/** Reemplaza quién hace un servicio (borra y vuelve a insertar en una sola transacción). */
export async function setServiceBarbers(shopId: string, serviceId: string, barberIds: string[]): Promise<void> {
  await withShop(shopId, async (db) => {
    await db.query(`DELETE FROM barber_services WHERE shop_id = $1 AND service_id = $2`, [shopId, serviceId]);
    if (barberIds.length) {
      await db.query(
        `INSERT INTO barber_services (shop_id, barber_id, service_id) SELECT $1, unnest($3::text[]), $2`,
        [shopId, serviceId, barberIds],
      );
    }
  });
}

/** Reemplaza lo que incluye un combo. */
export async function setServiceComponents(shopId: string, serviceId: string, componentIds: string[]): Promise<void> {
  await withShop(shopId, async (db) => {
    await db.query(`DELETE FROM service_components WHERE shop_id = $1 AND service_id = $2`, [shopId, serviceId]);
    if (componentIds.length) {
      await db.query(`INSERT INTO service_components (shop_id, service_id, component_id) SELECT $1, $2, unnest($3::text[])`, [
        shopId,
        serviceId,
        componentIds,
      ]);
    }
  });
}

/** Reemplaza los servicios que hace un barbero. */
export async function setBarberServices(shopId: string, barberId: string, ids: string[]): Promise<void> {
  await withShop(shopId, async (db) => {
    await db.query(`DELETE FROM barber_services WHERE shop_id = $1 AND barber_id = $2`, [shopId, barberId]);
    if (ids.length) {
      await db.query(`INSERT INTO barber_services (shop_id, barber_id, service_id) SELECT $1, $2, unnest($3::text[])`, [shopId, barberId, ids]);
    }
  });
}

/** Un barbero nuevo hace todos los servicios activos (el dueño lo ajusta después). */
export async function assignAllServices(shopId: string, barberId: string): Promise<void> {
  await withShop(shopId, (db) =>
    db.query(
      `INSERT INTO barber_services (shop_id, barber_id, service_id)
       SELECT $1, $2, id FROM services WHERE shop_id = $1 AND active ON CONFLICT DO NOTHING`,
      [shopId, barberId],
    ),
  );
}

export async function serviceIds(shopId: string): Promise<string[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM services WHERE shop_id = $1`, [shopId]);
    return rows.map((r) => r.id);
  });
}

/** Cuántas citas activas por delante usan cada servicio. */
export async function upcomingByService(shopId: string, from: Date): Promise<Map<string, number>> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<{ id: string; n: number }>(
      `SELECT service_id AS id, count(*)::int AS n FROM appointments
       WHERE shop_id = $1 AND status = 'booked' AND start_at >= $2 GROUP BY service_id`,
      [shopId, from],
    );
    return new Map(rows.map((r) => [r.id, r.n]));
  });
}

/** Ids de barberos ya usados en la barbería (para generar uno libre: carlos, carlos-2...). */
export async function barberIds(shopId: string): Promise<string[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM barbers WHERE shop_id = $1`, [shopId]);
    return rows.map((r) => r.id);
  });
}

/** Citas ACTIVAS de un barbero desde `from` (para avisar antes de desactivarlo o cambiar su horario). */
export async function upcomingForBarber(shopId: string, barberId: string, from: Date): Promise<Appointment[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Appointment>(
      `${fromAppointments} WHERE a.shop_id = $1 AND a.barber_id = $2 AND a.status = 'booked' AND a.start_at >= $3 ORDER BY a.start_at`,
      [shopId, barberId, from],
    );
    return rows;
  });
}

/** Cobros en [from, to) de citas anteriores al rango. No hace falta cargar su historial. */
export async function earlierAppointmentCharges(shopId: string, from: Date, to: Date) {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<{ totalCOP: number; chargedAt: Date }>(
      `SELECT ch.total_cop AS "totalCOP", ch.charged_at AS "chargedAt"
       FROM appointment_charges ch
       JOIN appointments a ON a.shop_id = ch.shop_id AND a.id = ch.appointment_id
       WHERE ch.shop_id = $1 AND ch.charged_at >= $2 AND ch.charged_at < $3 AND a.start_at < $2`,
      [shopId, from, to],
    );
    return rows;
  });
}

/** Todas las citas (de cualquier estado) que empiezan en [from, to). La agenda del panel. */
type AgendaRow = Appointment & { reportedBy: string | null; reportedAt: Date | null };
export async function appointmentsBetween(shopId: string, from: Date, to: Date): Promise<AgendaRow[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<AgendaRow>(
      `SELECT a.*, r.reported_by AS "reportedBy", r.reported_at AS "reportedAt"
       FROM (${fromAppointments} WHERE a.shop_id = $1 AND a.start_at >= $2 AND a.start_at < $3) a
       LEFT JOIN no_show_reports r ON r.shop_id=$1 AND r.appointment_id=a.id AND r.resolved_at IS NULL
       ORDER BY a.start, a."barberName"`,
      [shopId, from, to],
    );
    return rows;
  });
}

/** Inserta una cita. El id (A001, A002... por barbería) lo pone el trigger de db/04-shops.sql. */
/**
 * Inserta una cita. Con `tx` (el client de un withShop que ya está abierto) el INSERT va dentro de ESA
 * transacción: se confirma o se deshace junto con lo demás que haga quien llama (ej. reservarConSesion,
 * que además marca el enlace como usado). Sin `tx`, abre su propio withShop, como siempre.
 */
export async function insertAppointment(
  input: AppointmentContact & {
    shopId: string;
    barberId: string;
    serviceId: string;
    clientName: string;
    start: Date;
    end: Date;
  },
  tx?: Db,
): Promise<Appointment> {
  const run = async (db: Db) => {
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
    const appointment = rows[0]!;
    if (input.consentSource) {
      // En la misma transacción, solo la primera autorización de la ficha que eligió el trigger.
      await db.query(
        `UPDATE clients SET consent_at = now(), consent_source = $3, consent_version = $4
         WHERE shop_id = $1 AND consent_at IS NULL AND id = $2`,
        [input.shopId, appointment.clientId, input.consentSource, PRIVACY_VERSION],
      );
    }
    return appointment;
  };
  // El tx ya viene de un withShop: RLS ya está puesto (rol app_user + app.shop_id de esa barbería).
  return tx ? run(tx) : withShop(input.shopId, run);
}

export async function setAppointmentStatus(db: Db, shopId: string, id: string, status: AppointmentStatus): Promise<void> {
  await db.query(`UPDATE appointments SET status = $3 WHERE shop_id = $1 AND id = $2`, [shopId, id, status]);
}

export async function insertCharge(
  db: Db, shopId: string, appointment: Appointment, chargedBy: string,
  offer: { promotionId: string; discountCOP: number; summary: string } | null,
  manual: { discountCOP: number; reason: string } | null,
) {
  const discountCOP = manual?.discountCOP ?? offer?.discountCOP ?? 0;
  const { rows } = await db.query<{
    chargedAt: Date; listPriceCOP: number; discountCOP: number; totalCOP: number;
    promotionSummary: string | null; manualReason: string | null;
  }>(
    `INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by,
                                     discount_cop, promotion_id, promotion_summary, manual_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING charged_at AS "chargedAt", list_price_cop AS "listPriceCOP", discount_cop AS "discountCOP",
               total_cop AS "totalCOP", promotion_summary AS "promotionSummary", manual_reason AS "manualReason"`,
    [shopId, appointment.id, appointment.priceCOP, appointment.priceCOP - discountCOP, chargedBy,
      discountCOP, offer?.promotionId ?? null, offer?.summary ?? null, manual?.reason ?? null],
  );
  const row = rows[0];
  if (!row) throw new Error('No se pudo registrar el cobro.');
  return row;
}

export async function deleteCharge(db: Db, shopId: string, id: string) {
  await db.query('DELETE FROM appointment_charges WHERE shop_id = $1 AND appointment_id = $2', [shopId, id]);
}

// ---------------------------------------------------------------------------
// Solo para pruebas
// ---------------------------------------------------------------------------

let adminPool: pg.Pool | undefined;

/**
 * Borra todas las citas (y sesiones y mensajes de WhatsApp), reinicia los contadores (la siguiente vuelve
 * a ser A001) y deja solo la barbería 'filo' con sus datos de ejemplo (las pruebas crean otras).
 */
export async function resetDb(): Promise<void> {
  // Vaciar tablas es cosa del dueño: las pruebas entran como api_user y le pasan ADMIN_DATABASE_URL.
  const adminUrl = process.env.ADMIN_DATABASE_URL;
  if (adminUrl && !adminPool) {
    adminPool = new Pool({ connectionString: adminUrl, max: 1 });
    guardPool(adminPool);
  }
  const client = await (adminPool ?? pool).connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    await seedDb(client);
    await client.query('COMMIT');
  } catch (err) {
    broken = await rollbackFailed(client);
    throw err;
  } finally {
    client.release(broken);
  }
}

async function seedDb(db: pg.PoolClient): Promise<void> {
  // Son pocas filas. DELETE evita recrear los archivos de cada tabla y sus índices.
  // Primero los hijos: las sesiones y los cobros apuntan a citas, y las citas a clientes y promociones.
  await db.query(`
    DELETE FROM notification_recipients;
    DELETE FROM notifications;
    DELETE FROM no_show_reports;
    DELETE FROM appointment_charges;
    DELETE FROM booking_sessions;
    DELETE FROM client_links;
    DELETE FROM appointments;
    DELETE FROM promotions;
    DELETE FROM clients;
    DELETE FROM whatsapp_inbound;
    DELETE FROM owner_mfa;
    DELETE FROM mfa_recovery_codes;
    DELETE FROM mfa_challenges;
    DELETE FROM owner_sessions;
    DELETE FROM password_resets;
    DELETE FROM login_failures;
    DELETE FROM usage_counters;
    DELETE FROM member_invitations;
    DELETE FROM shop_members;
    DELETE FROM owners;
    DELETE FROM shop_whatsapp;
    DELETE FROM audit_log;
    DELETE FROM barber_services;
    DELETE FROM service_components;
    DELETE FROM barber_hours;
    DELETE FROM barber_time_off;
  `);
  await db.query(`DELETE FROM barbers WHERE shop_id <> (SELECT id FROM shops WHERE slug = 'filo')`);
  await db.query(`DELETE FROM services WHERE shop_id <> (SELECT id FROM shops WHERE slug = 'filo')`);
  await db.query(`DELETE FROM shops WHERE slug <> 'filo'`);
  // Filo vuelve a sus 3 barberos, activos y con el horario de la demo (las pruebas lo cambian).
  await db.query(`DELETE FROM barbers WHERE id NOT IN ('carlos', 'andres', 'luis')`);
  await db.query(`UPDATE barbers SET active = true`);
  // Servicios de la demo: activos, con su precio, y todos los barberos los hacen.
  await db.query(`DELETE FROM services WHERE id NOT IN ('corte', 'barba', 'corte-barba')`);
  await db.query(
    `UPDATE services s SET active = true, name = d.name, duration_min = d.duration, price_cop = d.price
     FROM (VALUES ('corte', 'Corte', 30, 25000), ('barba', 'Barba', 20, 15000), ('corte-barba', 'Corte + barba', 50, 35000)) AS d (id, name, duration, price)
     WHERE s.id = d.id`,
  );
  await db.query(
    `INSERT INTO service_components (shop_id, service_id, component_id)
     SELECT shop_id, 'corte-barba', id FROM services WHERE id IN ('corte', 'barba')`,
  );
  await db.query(`INSERT INTO barber_services (shop_id, barber_id, service_id) SELECT b.shop_id, b.id, s.id FROM barbers b JOIN services s ON s.shop_id = b.shop_id`);
  await db.query(
    `INSERT INTO barber_hours (shop_id, barber_id, weekday, start_min, end_min)
     SELECT b.shop_id, b.id, d, 540, 1140 FROM barbers b
     JOIN (VALUES ('carlos', '{2,3,4,5,6}'::int[]), ('andres', '{2,3,4,5}'::int[]), ('luis', '{3,4,5,6}'::int[])) AS demo (id, days)
       ON demo.id = b.id, unnest(demo.days) AS d`,
  );
  await db.query(`UPDATE shops SET appointment_seq = 0, logo_url = NULL, promotions_enabled = false, client_change_cutoff_min = DEFAULT`);
  await db.query(`UPDATE barbers SET photo_url = '/img/barbers/' || id || '.webp'`);
  await db.query(`UPDATE services SET image_url = '/img/services/' || id || '.webp'`);
  // Perfil de la demo (db/11-shop-profile.sql) como recién instalada.
  await db.query(
    `UPDATE shops SET name = 'Filo Barber Club', address = 'Calle 30 # 8-15, Getsemaní, Cartagena (dirección ficticia)',
            maps_url = NULL, phone = NULL, whatsapp = NULL, instagram = NULL, tiktok = NULL, about = NULL,
            hours_note = NULL, theme = 'vino', photo_frame = 'arco'
     WHERE slug = 'filo'`,
  );
}

export async function countAppointments(): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM appointments`);
  return rows[0]!.n;
}
