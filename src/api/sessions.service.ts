// Sesiones de reserva (tarea A1 de PLAN-WHATSAPP.md).
//
// Cuando el cliente toca "Agendar cita" en WhatsApp, el bot crea una sesión y le manda un enlace
// con el token: https://<web>/reservar?t=<token>. La web nunca conoce el teléfono: lo toma de aquí.
//
// Reglas:
//   - el token es aleatorio (32 bytes) y no se puede adivinar;
//   - vence a los 30 minutos;
//   - sirve para UNA sola reserva. Si la hora estaba ocupada, la sesión no se gasta y puede intentar otra.

import { randomBytes } from "node:crypto";
import { guardarOferta } from "./promotions.service";
import { FALLBACK_CLIENT_NAME, reservarCita, type AppointmentView, type ErrorCode } from "./booking.service";
import { prepareBooked } from "./notifications.service";
import type { SessionBookingBody, SessionErrorCode, SessionResponse } from "./contract";
import { pool, withShop } from "./db";
import { perfilPublico } from "./profile.service";

export const SESSION_TTL_MIN = 30;

/** Nombre que se usa en la cita si WhatsApp no mandó el nombre del perfil. */
export { FALLBACK_CLIENT_NAME };

export type SessionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode | SessionErrorCode; message: string };

const fail = (code: ErrorCode | SessionErrorCode, message: string) =>
  ({ ok: false, code, message }) as const;

interface SessionRow {
  shopId: string;
  clientPhone: string;
  clientName: string | null;
  expiresAt: Date;
  usedAt: Date | null;
}

const SESSION_COLUMNS = `shop_id AS "shopId", client_phone AS "clientPhone", client_name AS "clientName",
                         expires_at AS "expiresAt", used_at AS "usedAt"`;

/** El nombre del perfil de WhatsApp puede venir vacío, con espacios o con 1 letra. */
function cleanName(name: string | null | undefined): string | null {
  const n = name?.trim().replace(/\s+/g, " ") ?? "";
  return n.length >= 2 ? n.slice(0, 60) : null;
}

/** Revisa si una sesión sirve para reservar. Devuelve el error o null si está bien. */
function checkUsable(row: SessionRow | undefined, now: Date) {
  if (!row) return fail("SESSION_NOT_FOUND", "Ese enlace de reserva no existe.");
  if (row.usedAt) return fail("SESSION_USED", "Ya reservaste con este enlace. Escríbenos por WhatsApp para otra cita.");
  if (row.expiresAt <= now) return fail("SESSION_EXPIRED", "El enlace venció. Pide uno nuevo por WhatsApp.");
  return null;
}

/** Crea una sesión para un cliente de una barbería. La llama el bot de WhatsApp (tarea A4). */
export async function crearSesion(
  shopId: string,
  input: { clientPhone: string; clientName?: string | null },
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url"); // 43 caracteres [A-Za-z0-9_-]
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MIN * 60_000);
  // created_at = now (no NOW() de Postgres): así las pruebas pueden crear sesiones "del pasado"
  // y el CHECK expires_at > created_at se sigue cumpliendo.
  await withShop(shopId, (db) =>
    db.query(
      `INSERT INTO booking_sessions (token, shop_id, client_phone, client_name, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [token, shopId, input.clientPhone, cleanName(input.clientName), expiresAt, now],
    ),
  );
  return { token, expiresAt };
}

/**
 * De qué barbería es un enlace. Es la ÚNICA consulta de sesiones fuera de withShop: todavía no se sabe
 * la barbería (la dice la sesión). La hace el dueño de las tablas, que no está sujeto a RLS. El token es
 * secreto (32 bytes al azar), así que conocerlo ya es la autorización.
 */
export async function sessionShop(token: string): Promise<string | undefined> {
  const { rows } = await pool.query<{ shopId: string }>(`SELECT shop_id AS "shopId" FROM booking_sessions WHERE token = $1`, [
    token,
  ]);
  return rows[0]?.shopId;
}

async function readSession(token: string): Promise<SessionRow | undefined> {
  const shopId = await sessionShop(token);
  if (!shopId) return undefined;
  const { rows } = await withShop(shopId, (db) =>
    db.query<SessionRow>(`SELECT ${SESSION_COLUMNS} FROM booking_sessions WHERE token = $1`, [token]),
  );
  return rows[0];
}

/** GET /sessions/:token → lo que la web necesita para saludar al cliente. */
export async function leerSesion(token: string, now: Date = new Date()): Promise<SessionResult<SessionResponse>> {
  const row = await readSession(token);
  const error = checkUsable(row, now);
  if (error) return error;
  return {
    ok: true,
    data: { clientName: row!.clientName, expiresAt: row!.expiresAt.toISOString(), shop: await perfilPublico(row!.shopId) },
  };
}

/**
 * POST /sessions/:token/appointments → reserva con los datos de la sesión y la marca como usada.
 *
 * Concurrencia: si llegan dos POST con el mismo token a la vez (doble clic, dos pestañas),
 * SELECT ... FOR UPDATE bloquea la fila de la sesión. El segundo espera a que el primero
 * termine, ve used_at lleno y recibe SESSION_USED. Así un enlace nunca crea dos citas.
 */
export async function reservarConSesion(
  token: string,
  body: SessionBookingBody,
  now: Date = new Date(),
): Promise<SessionResult<AppointmentView>> {
  const shopId = await sessionShop(token);
  if (!shopId) return checkUsable(undefined, now)!;

  const audience = await prepareBooked(shopId, body.barberId);
  // withShop: la transacción ya es "de la barbería del enlace" (RLS). Si algo lanza un error, hace ROLLBACK.
  return withShop(shopId, async (client) => {
    const { rows } = await client.query<SessionRow>(
      `SELECT ${SESSION_COLUMNS} FROM booking_sessions WHERE token = $1 FOR UPDATE`,
      [token],
    );
    const row = rows[0];
    const error = checkUsable(row, now);
    if (error) return error; // solo se leyó: el COMMIT no cambia nada

    // Las reglas de negocio siguen en booking.service.ts (horario, pasado, cruces).
    // La barbería sale de la sesión: el enlace solo sirve para reservar en la barbería que lo creó.
    // Se le pasa `client`: la cita se inserta en ESTA transacción, junto con el UPDATE de abajo.
    // Si el UPDATE falla, el ROLLBACK de withShop deshace también la cita (todo o nada).
    // row.shopId === shopId: la fila se leyó con RLS de esta barbería, así que el INSERT también corre con ella.
    const result = await reservarCita(
      row!.shopId,
      {
        ...body,
        clientName: row!.clientName ?? FALLBACK_CLIENT_NAME,
        clientPhone: row!.clientPhone,
        consentSource: "web",
      },
      now,
      client,
      audience,
    );
    // Hora ocupada, fuera de horario... La sesión NO se gasta: el cliente elige otra hora.
    if (!result.ok) return result;

    result.data.offer = await guardarOferta(client, shopId, result.data.id);
    await client.query(`UPDATE booking_sessions SET used_at = $2, appointment_id = $3 WHERE token = $1`, [
      token,
      now,
      result.data.id,
    ]);
    return result;
  });
}
