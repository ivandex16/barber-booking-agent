// Bloqueo por intentos fallidos (SEC-03a), compartido por el login, el segundo paso (MFA) y "escribe tu contraseña".
//
// Dos topes en la misma ventana:
//   - por pareja "sujeto + IP": quien se equivoca se bloquea a sí mismo, no al dueño de la cuenta;
//   - por sujeto, más alto: para quien rota IP.
//
// Usa la tabla login_failures (db/06-auth.sql). Su columna `email` es texto y guarda `sujeto` + KEY_SEP + huella de la IP
// (o solo el sujeto en filas viejas). KEY_SEP es un carácter de control que un correo nunca trae; login() rechaza los que
// lo traigan para que nadie fabrique filas ajenas.

import { createHash } from "node:crypto";
import { pool } from "./db";

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MIN = 15;
/** Fallos de un mismo sujeto desde CUALQUIER IP en la ventana: pasado esto se cierra (rotar IP no sirve). */
export const LOGIN_EMAIL_CEILING = 30;

export const KEY_SEP = "\u0001";
const WINDOW_MS = LOGIN_WINDOW_MIN * 60_000;
/** Cada cuánto (como máximo) se borran los fallos viejos de TODOS, incluidos los correos inventados que no vuelven. */
const PURGE_EVERY_MS = 60_000;
let lastPurge = 0;

const ipTag = (ip: string) => createHash("sha256").update(ip).digest("hex").slice(0, 16);
const pairOf = (subject: string, ip: string) => `${subject}${KEY_SEP}${ipTag(ip)}`;

/** Segundos que faltan para poder intentar otra vez, o null si no está bloqueado. */
export async function lockedFor(subject: string, ip: string, now: Date = new Date()): Promise<number | null> {
  const since = new Date(now.getTime() - WINDOW_MS);
  const { rows } = await pool.query<{ pairN: number; pairOldest: Date | null; totalN: number; totalOldest: Date | null }>(
    `SELECT count(*) FILTER (WHERE email = $2)::int AS "pairN", min(at) FILTER (WHERE email = $2) AS "pairOldest",
            count(*)::int AS "totalN", min(at) AS "totalOldest"
     FROM login_failures WHERE (email = $1 OR starts_with(email, $3)) AND at > $4`,
    [subject, pairOf(subject, ip), `${subject}${KEY_SEP}`, since],
  );
  const f = rows[0]!;
  const oldest = f.pairN >= LOGIN_MAX_FAILURES ? f.pairOldest : f.totalN >= LOGIN_EMAIL_CEILING ? f.totalOldest : null;
  return oldest ? Math.max(1, Math.ceil((oldest.getTime() + WINDOW_MS - now.getTime()) / 1000)) : null;
}

export async function recordFailure(subject: string, ip: string, now: Date = new Date()): Promise<void> {
  const since = new Date(now.getTime() - WINDOW_MS);
  await pool.query(`INSERT INTO login_failures (email, at) VALUES ($1, $2)`, [pairOf(subject, ip), now]);
  // Se limpia sola.
  await pool.query(`DELETE FROM login_failures WHERE (email = $1 OR starts_with(email, $2)) AND at < $3`, [subject, `${subject}${KEY_SEP}`, since]);
  // Un atacante puede mandar correos inventados que nunca vuelven: sin esto la tabla crece sin fin (SEC-02).
  if (now.getTime() - lastPurge >= PURGE_EVERY_MS) {
    lastPurge = now.getTime();
    await pool.query(`DELETE FROM login_failures WHERE at < $1`, [since]);
  }
}

/** Al acertar: limpia los fallos de ESTA pareja (y los viejos sin IP); los de otras IP siguen contando contra el techo. */
export async function clearFailures(subject: string, ip: string): Promise<void> {
  await pool.query(`DELETE FROM login_failures WHERE email = $1 OR email = $2`, [subject, pairOf(subject, ip)]);
}
