// Cuánto se guardan los datos personales (SEC-08, Ley 1581) y cómo se borran.
//
//   - Registro de mensajes de WhatsApp (celular, sin el texto): solo sirve para no procesar dos veces un reenvío de
//     Meta, que reintenta hasta 7 días.
//   - Enlaces de reserva (celular y nombre): después de vencidos ya no abren nada.
//   - Sesiones de dueños y enlaces de "olvidé mi contraseña" vencidos.
//   - Registro de acciones de los dueños (con IP): 12 meses.
//   - Avisos del panel para dueños y empleados: 90 días.
//   - Las citas se conservan: son el historial de la barbería. Si un cliente pide que borren sus datos,
//     eraseClient() las anonimiza.
//
// Los plazos están publicados en web/public/privacidad.html: si cambian aquí, cambian allá.

import { audit } from "./audit";
import { pool, rollbackFailed } from "./db";

export { PRIVACY_VERSION, type ConsentSource } from "./privacy";

export const INBOUND_DAYS = 8;
export const BOOKING_SESSION_DAYS = 30;
export const OWNER_TOKEN_DAYS = 7;
export const AUDIT_DAYS = 365;
export const NOTIFICATION_DAYS = 90;
const EVERY_MS = 6 * 3_600_000;

/** Con qué queda una cita anonimizada (la tabla exige nombre y celular válidos). */
export const ERASED_NAME = "Cliente eliminado";
export const ERASED_PHONE = "3000000000";

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

export async function deleteExpiredData(now: Date = new Date()) {
  const run = async (sql: string, days: number) => (await pool.query(sql, [daysBefore(now, days)])).rowCount ?? 0;
  return {
    inbound: await run(`DELETE FROM whatsapp_inbound WHERE received_at < $1`, INBOUND_DAYS),
    bookingSessions: await run(`DELETE FROM booking_sessions WHERE expires_at < $1`, BOOKING_SESSION_DAYS)
      + await run(`DELETE FROM client_links WHERE expires_at < $1`, BOOKING_SESSION_DAYS),
    ownerSessions: await run(`DELETE FROM owner_sessions WHERE expires_at < $1`, OWNER_TOKEN_DAYS),
    passwordResets: await run(`DELETE FROM password_resets WHERE expires_at < $1`, OWNER_TOKEN_DAYS),
    auditEntries: await run(`DELETE FROM audit_log WHERE at < $1`, AUDIT_DAYS),
    notifications: (await pool.query<{ deleted: number }>(
      `SELECT public.delete_old_notifications($1) AS deleted`, [daysBefore(now, NOTIFICATION_DAYS)],
    )).rows[0]!.deleted,
  };
}

/** Limpia al arrancar y cada 6 horas. Si falla, se registra y se intenta en la siguiente vuelta. */
export function scheduleRetention(log: (line: string) => void = (line) => console.info(line)): () => void {
  const sweep = () =>
    deleteExpiredData()
      .then((n) => {
        if (Object.values(n).some(Boolean)) {
          log(`[retención] borrados: ${n.inbound} mensajes, ${n.bookingSessions} enlaces, ${n.ownerSessions} sesiones, ${n.passwordResets} restablecimientos, ${n.auditEntries} registros de acciones, ${n.notifications} avisos`);
        }
      })
      .catch((err) => log(`[retención] no se pudo limpiar: ${(err as Error).message}`));
  void sweep();
  const timer = setInterval(sweep, EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * Atiende la solicitud de un cliente de borrar sus datos, en todas las barberías: elimina sus enlaces y registros de
 * mensajes, desenlaza y anonimiza sus citas y elimina sus fichas. Sin `apply` solo cuenta (no cambia nada).
 */
export async function eraseClient(phone: string, { apply = false, now = new Date() }: { apply?: boolean; now?: Date } = {}) {
  if (!/^3\d{9}$/.test(phone) || phone === ERASED_PHONE) {
    throw new Error("Escribe un celular colombiano de 10 dígitos (3xxxxxxxxx).");
  }
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    // Primero los enlaces: apuntan a las citas.
    const sessions = await client.query(`DELETE FROM booking_sessions WHERE client_phone = $1`, [phone]);
    const links = await client.query(`DELETE FROM client_links WHERE client_phone = $1`, [phone]);
    const inbound = await client.query(`DELETE FROM whatsapp_inbound WHERE from_phone = $1`, [`57${phone}`]);
    const upcoming = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM appointments WHERE client_phone = $1 AND status = 'booked' AND start_at > $2`,
      [phone, now],
    );
    const appointments = await client.query(`UPDATE appointments SET client_id = NULL, client_name = $2, client_phone = $3 WHERE client_phone = $1`, [
      phone,
      ERASED_NAME,
      ERASED_PHONE,
    ]);
    const clients = await client.query(`DELETE FROM clients WHERE phone = $1`, [phone]);
    await client.query(apply ? "COMMIT" : "ROLLBACK");
    // Sin celular ni nombre: solo consta que se atendió una solicitud.
    if (apply) await audit({ action: "client.erase" });
    return {
      clients: clients.rowCount ?? 0,
      appointments: appointments.rowCount ?? 0,
      upcoming: upcoming.rows[0]!.n,
      bookingSessions: (sessions.rowCount ?? 0) + (links.rowCount ?? 0),
      inbound: inbound.rowCount ?? 0,
    };
  } catch (err) {
    broken = await rollbackFailed(client);
    throw err;
  } finally {
    client.release(broken);
  }
}
