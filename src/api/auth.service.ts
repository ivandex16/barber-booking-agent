// Cuentas de dueño (fase 2 del plan SaaS): registro, login, sesiones y "olvidé mi contraseña".
// Estas tablas no son de una barbería (db/06-auth.sql), por eso aquí se usa el Pool directo y no withShop.
//
// Reglas:
//   - Las contraseñas solo se guardan como hash scrypt (passwords.ts). Los tokens, solo como SHA-256.
//   - Login: el mismo error si el correo no existe o si la contraseña está mal (no revela qué correos tienen cuenta).
//   - Bloqueo de login (SEC-03a): LOGIN_MAX_FAILURES fallos cada LOGIN_WINDOW_MIN minutos por pareja correo + IP (quien se
//     equivoca se bloquea a sí mismo, no al dueño), y un techo más alto por correo (LOGIN_EMAIL_CEILING) para quien rota IP.
//   - Restablecer la contraseña cierra TODAS las sesiones de ese dueño.

import { createHash } from "node:crypto";
import { pool } from "./db";
import { dummyHash, hashPassword, hashToken, newToken, verifyPassword } from "./passwords";

export const SESSION_DAYS = 30;
export const RESET_TTL_MIN = 60;
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MIN = 15;
/** Fallos de un mismo correo desde CUALQUIER IP en la ventana: pasado esto se cierra el login de ese correo (rotar IP no sirve). */
export const LOGIN_EMAIL_CEILING = 30;

/**
 * login_failures.email guarda `correo` (filas viejas) o `correo` + KEY_SEP + huella de la IP. Sin migración: la columna es texto.
 * KEY_SEP es un carácter de control que un correo nunca trae; login() rechaza los que lo traigan para que nadie fabrique filas ajenas.
 */
const KEY_SEP = "\u0001";
const ipTag = (ip: string) => createHash("sha256").update(ip).digest("hex").slice(0, 16);

export type AuthErrorCode = "EMAIL_TAKEN" | "INVALID_CREDENTIALS" | "TOO_MANY_ATTEMPTS" | "INVALID_RESET_TOKEN";
export type AuthResult<T> = { ok: true; data: T } | { ok: false; code: AuthErrorCode; message: string; retryAfterSec?: number };

const fail = (code: AuthErrorCode, message: string, retryAfterSec?: number) =>
  ({ ok: false, code, message, ...(retryAfterSec ? { retryAfterSec } : {}) }) as const;

export interface OwnerShop {
  id: string;
  slug: string;
  name: string;
  role: "owner" | "staff";
  /** false = recién creada, falta el alta guiada (fase 7a, db/14-shop-setup.sql). */
  setupDone: boolean;
}
export interface OwnerView {
  id: string;
  name: string;
  email: string;
  shops: OwnerShop[];
}

/** Cada cuánto (como máximo) se borran los fallos viejos de TODOS los correos, incluidos los inventados que no vuelven. */
const PURGE_EVERY_MS = 60_000;
let lastPurge = 0;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** "Barbería Los Ángeles" → "barberia-los-angeles" (máx. 40, como el CHECK de shops.slug). */
export function slugify(text: string): string {
  const slug = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita tildes
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36)
    .replace(/-+$/g, "");
  return slug || "barberia";
}

/** Crea el dueño, su barbería (con un slug libre) y lo hace "owner". Todo o nada (transacción). */
export async function register(input: {
  name: string;
  email: string;
  password: string;
  shopName: string;
}): Promise<AuthResult<{ ownerId: string; shop: OwnerShop }>> {
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password); // antes de abrir la transacción: tarda
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const exists = await client.query(`SELECT 1 FROM owners WHERE email = $1`, [email]);
    if (exists.rowCount) {
      await client.query("ROLLBACK");
      return fail("EMAIL_TAKEN", "Ya hay una cuenta con ese correo. Inicia sesión o recupera tu contraseña.");
    }
    const { rows: owner } = await client.query<{ id: string }>(
      `INSERT INTO owners (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id`,
      [email, input.name.trim(), passwordHash],
    );

    // Slug libre: barberia-norte, barberia-norte-2, barberia-norte-3...
    const base = slugify(input.shopName);
    const { rows: taken } = await client.query<{ slug: string }>(
      `SELECT slug FROM shops WHERE slug = $1 OR slug LIKE $1 || '-%'`,
      [base],
    );
    const used = new Set(taken.map((r) => r.slug));
    let slug = base;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;

    const { rows: shop } = await client.query<{ id: string; slug: string; name: string }>(
      `INSERT INTO shops (slug, name) VALUES ($1, $2) RETURNING id, slug, name`,
      [slug, input.shopName.trim()],
    );
    await client.query(`INSERT INTO shop_members (shop_id, owner_id, role) VALUES ($1, $2, 'owner')`, [shop[0]!.id, owner[0]!.id]);
    await client.query("COMMIT");
    return { ok: true, data: { ownerId: owner[0]!.id, shop: { ...shop[0]!, role: "owner", setupDone: false } } };
  } catch (err) {
    await client.query("ROLLBACK");
    // Dos registros con el mismo correo al mismo tiempo: el UNIQUE detiene al segundo.
    if ((err as { code?: string }).code === "23505" && String((err as { constraint?: string }).constraint).startsWith("owners_email")) {
      return fail("EMAIL_TAKEN", "Ya hay una cuenta con ese correo. Inicia sesión o recupera tu contraseña.");
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Revisa correo y contraseña, con límite de intentos por pareja correo + IP y un techo por correo.
 * `ip` es la IP del cliente (req.ip); sin ella todos cuentan como la misma.
 */
export async function login(emailInput: string, password: string, now: Date = new Date(), ip = "sin-ip"): Promise<AuthResult<{ ownerId: string }>> {
  const email = normalizeEmail(emailInput);
  if (email.includes(KEY_SEP)) return fail("INVALID_CREDENTIALS", "Correo o contraseña incorrectos.");
  const pairKey = `${email}${KEY_SEP}${ipTag(ip)}`;
  const pairPrefix = `${email}${KEY_SEP}`;
  const windowMs = LOGIN_WINDOW_MIN * 60_000;
  const since = new Date(now.getTime() - windowMs);

  // Límite ANTES de revisar la contraseña: pasado el límite ni la correcta entra (si no, el atacante sabría cuándo acertó).
  const { rows: failures } = await pool.query<{ pairN: number; pairOldest: Date | null; totalN: number; totalOldest: Date | null }>(
    `SELECT count(*) FILTER (WHERE email = $2)::int AS "pairN", min(at) FILTER (WHERE email = $2) AS "pairOldest",
            count(*)::int AS "totalN", min(at) AS "totalOldest"
     FROM login_failures WHERE (email = $1 OR starts_with(email, $3)) AND at > $4`,
    [email, pairKey, pairPrefix, since],
  );
  const f = failures[0]!;
  const locked = f.pairN >= LOGIN_MAX_FAILURES ? f.pairOldest : f.totalN >= LOGIN_EMAIL_CEILING ? f.totalOldest : null;
  if (locked) {
    const retryAfterSec = Math.max(1, Math.ceil((locked.getTime() + windowMs - now.getTime()) / 1000));
    return fail("TOO_MANY_ATTEMPTS", `Demasiados intentos. Espera ${Math.ceil(retryAfterSec / 60)} min o recupera tu contraseña.`, retryAfterSec);
  }

  const { rows } = await pool.query<{ id: string; passwordHash: string }>(
    `SELECT id, password_hash AS "passwordHash" FROM owners WHERE email = $1`,
    [email],
  );
  const owner = rows[0];
  // Si el correo no existe, igual se calcula un scrypt: así tarda lo mismo y no delata qué correos existen.
  const ok = await verifyPassword(password, owner?.passwordHash ?? (await dummyHash()));
  if (!owner || !ok) {
    await pool.query(`INSERT INTO login_failures (email, at) VALUES ($1, $2)`, [pairKey, now]);
    await pool.query(`DELETE FROM login_failures WHERE (email = $1 OR starts_with(email, $2)) AND at < $3`, [email, pairPrefix, since]); // se limpia sola
    // Un atacante puede mandar correos inventados que nunca vuelven: sin esto la tabla crece sin fin (SEC-02).
    if (now.getTime() - lastPurge >= PURGE_EVERY_MS) {
      lastPurge = now.getTime();
      await pool.query(`DELETE FROM login_failures WHERE at < $1`, [since]);
    }
    return fail("INVALID_CREDENTIALS", "Correo o contraseña incorrectos.");
  }
  // Entrar bien limpia los fallos de ESTA pareja (y los viejos sin IP); los de otras IP siguen contando contra el techo.
  await pool.query(`DELETE FROM login_failures WHERE email = $1 OR email = $2`, [email, pairKey]);
  return { ok: true, data: { ownerId: owner.id } };
}

/** Abre una sesión: devuelve el token para la cookie (en la base solo queda su hash). */
export async function createSession(ownerId: string, userAgent: string | undefined, now: Date = new Date()) {
  const { token, hash } = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  await pool.query(
    `INSERT INTO owner_sessions (token_hash, owner_id, created_at, expires_at, user_agent) VALUES ($1, $2, $3, $4, $5)`,
    [hash, ownerId, now, expiresAt, userAgent?.slice(0, 200) ?? null],
  );
  return { token, expiresAt };
}

export async function deleteSession(token: string): Promise<void> {
  await pool.query(`DELETE FROM owner_sessions WHERE token_hash = $1`, [hashToken(token)]);
}

/** Barberías que administra un dueño. */
export async function shopsOf(ownerId: string): Promise<OwnerShop[]> {
  const { rows } = await pool.query<OwnerShop>(
    `SELECT s.id, s.slug, s.name, m.role, s.setup_done_at IS NOT NULL AS "setupDone" FROM shop_members m JOIN shops s ON s.id = m.shop_id
     WHERE m.owner_id = $1 ORDER BY s.name`,
    [ownerId],
  );
  return rows;
}

/** El dueño de una sesión válida (no vencida), con sus barberías. undefined si no hay sesión. */
export async function ownerFromSession(token: string | undefined, now: Date = new Date()): Promise<OwnerView | undefined> {
  if (!token) return undefined;
  const { rows } = await pool.query<{ id: string; name: string; email: string }>(
    `SELECT o.id, o.name, o.email FROM owner_sessions s JOIN owners o ON o.id = s.owner_id
     WHERE s.token_hash = $1 AND s.expires_at > $2`,
    [hashToken(token), now],
  );
  const owner = rows[0];
  if (!owner) return undefined;
  return { ...owner, shops: await shopsOf(owner.id) };
}

/**
 * "Olvidé mi contraseña": si el correo tiene cuenta, crea un enlace de un solo uso (1 hora).
 * Devuelve el token para mandarlo por correo, o null si no hay cuenta (la ruta responde igual en los dos casos).
 */
export async function requestPasswordReset(emailInput: string, now: Date = new Date()): Promise<{ token: string; name: string; email: string } | null> {
  const email = normalizeEmail(emailInput);
  const { rows } = await pool.query<{ id: string; name: string }>(`SELECT id, name FROM owners WHERE email = $1`, [email]);
  const owner = rows[0];
  if (!owner) return null;
  const { token, hash } = newToken();
  await pool.query(
    `INSERT INTO password_resets (token_hash, owner_id, created_at, expires_at) VALUES ($1, $2, $3, $4)`,
    [hash, owner.id, now, new Date(now.getTime() + RESET_TTL_MIN * 60_000)],
  );
  return { token, name: owner.name, email };
}

/** Cambia la contraseña con el enlace. Lo gasta y cierra todas las sesiones de ese dueño. */
export async function resetPassword(token: string, password: string, now: Date = new Date()): Promise<AuthResult<{ ownerId: string }>> {
  const passwordHash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // FOR UPDATE: dos clics al mismo enlace no lo usan dos veces.
    const { rows } = await client.query<{ ownerId: string }>(
      `SELECT owner_id AS "ownerId" FROM password_resets
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2 FOR UPDATE`,
      [hashToken(token), now],
    );
    const reset = rows[0];
    if (!reset) {
      await client.query("ROLLBACK");
      return fail("INVALID_RESET_TOKEN", "El enlace no es válido o ya venció. Pide uno nuevo.");
    }
    await client.query(`UPDATE owners SET password_hash = $2 WHERE id = $1`, [reset.ownerId, passwordHash]);
    await client.query(`UPDATE password_resets SET used_at = $2 WHERE token_hash = $1`, [hashToken(token), now]);
    await client.query(`DELETE FROM owner_sessions WHERE owner_id = $1`, [reset.ownerId]);
    // Restablecer por correo limpia TODOS los fallos del dueño (también los de otras IP): es la salida si alguien lo bloqueó.
    await client.query(
      `DELETE FROM login_failures WHERE email = (SELECT email FROM owners WHERE id = $1) OR starts_with(email, (SELECT email FROM owners WHERE id = $1) || $2)`,
      [reset.ownerId, KEY_SEP],
    );
    await client.query("COMMIT");
    return { ok: true, data: { ownerId: reset.ownerId } };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
