// Verificación en dos pasos (SEC-03b). Tablas en db/15-mfa.sql; como las de cuentas, se usan con el Pool directo.
//
// Reglas:
//   - Activar y desactivar exigen la contraseña: una sesión robada no basta para ponerle (ni quitarle) MFA al dueño.
//   - Con MFA, la contraseña sola NO crea sesión: da un reto de 5 minutos que se cambia por sesión con un código.
//   - Un código TOTP no se usa dos veces; uno de recuperación tampoco.
//   - Restablecer la contraseña por correo NO apaga el MFA.

import { createHash, randomBytes } from "node:crypto";
import { clearFailures, KEY_SEP, lockedFor, recordFailure } from "./attempts";
import { fail, tooManyAttempts, type AuthResult } from "./auth.errors";
import { pool, rollbackFailed } from "./db";
import { hashToken, newToken, verifyPassword } from "./passwords";
import { canEncrypt, decryptSecret, encryptSecret } from "./secrets";
import { base32Encode, matchTotp, newTotpSecret, otpauthUrl } from "./totp";

export const MFA_CHALLENGE_TTL_MIN = 5;
export const RECOVERY_CODE_COUNT = 10;
const KEY = "MFA_KEY";

// Los sujetos llevan KEY_SEP: ningún correo escrito en el login puede chocar con ellos.
const codeSubject = (ownerId: string) => `mfa${KEY_SEP}${ownerId}`;
const passwordSubject = (ownerId: string) => `pw${KEY_SEP}${ownerId}`;

const unavailable = () => fail("MFA_UNAVAILABLE", "La verificación en dos pasos no está configurada en el servidor.");
const wrongCode = () => fail("MFA_INVALID_CODE", "El código no es válido. Revisa la hora de tu celular e inténtalo de nuevo.");

/** "ABCD-EFGH-JKLM": 60 bits al azar. Se compara sin guiones ni mayúsculas/minúsculas. */
function newRecoveryCode(): string {
  return base32Encode(randomBytes(8)).slice(0, 12).replace(/(.{4})(?=.)/g, "$1-");
}
const recoveryHash = (code: string) => createHash("sha256").update(code.toUpperCase().replace(/[^A-Z2-7]/g, "")).digest("hex");

export async function mfaStatus(ownerId: string): Promise<{ available: boolean; enabled: boolean; recoveryCodesLeft: number }> {
  const { rows } = await pool.query<{ enabled: boolean; left: number }>(
    `SELECT EXISTS (SELECT 1 FROM owner_mfa WHERE owner_id = $1 AND confirmed_at IS NOT NULL) AS enabled,
            (SELECT count(*)::int FROM mfa_recovery_codes WHERE owner_id = $1 AND used_at IS NULL) AS left`,
    [ownerId],
  );
  return { available: canEncrypt(process.env, KEY), enabled: rows[0]!.enabled, recoveryCodesLeft: rows[0]!.left };
}

export async function hasMfa(ownerId: string): Promise<boolean> {
  const { rowCount } = await pool.query(`SELECT 1 FROM owner_mfa WHERE owner_id = $1 AND confirmed_at IS NOT NULL`, [ownerId]);
  return !!rowCount;
}

/** La contraseña de quien ya tiene sesión, con el mismo tope de intentos que el login. */
async function checkPassword(ownerId: string, password: string, ip: string, now: Date): Promise<AuthResult<null>> {
  const subject = passwordSubject(ownerId);
  const wait = await lockedFor(subject, ip, now);
  if (wait) return tooManyAttempts(wait);
  const { rows } = await pool.query<{ passwordHash: string }>(`SELECT password_hash AS "passwordHash" FROM owners WHERE id = $1`, [ownerId]);
  if (!rows[0] || !(await verifyPassword(password, rows[0].passwordHash))) {
    await recordFailure(subject, ip, now);
    return fail("WRONG_PASSWORD", "La contraseña no es correcta.");
  }
  await clearFailures(subject, ip);
  return { ok: true, data: null };
}

/** Paso 1 para activarlo: genera el secreto (todavía no se exige). */
export async function startMfaSetup(
  owner: { id: string; email: string },
  password: string,
  ip: string,
  now: Date = new Date(),
): Promise<AuthResult<{ secret: string; otpauthUrl: string }>> {
  if (!canEncrypt(process.env, KEY)) return unavailable();
  const checked = await checkPassword(owner.id, password, ip, now);
  if (!checked.ok) return checked;
  const secret = newTotpSecret();
  const { rowCount } = await pool.query(
    `INSERT INTO owner_mfa (owner_id, secret_encrypted) VALUES ($1, $2)
     ON CONFLICT (owner_id) DO UPDATE SET secret_encrypted = EXCLUDED.secret_encrypted, last_step = NULL, created_at = now()
     WHERE owner_mfa.confirmed_at IS NULL`,
    [owner.id, encryptSecret(secret, process.env, KEY)],
  );
  if (!rowCount) return fail("MFA_ALREADY_ENABLED", "La verificación en dos pasos ya está activada.");
  return { ok: true, data: { secret, otpauthUrl: otpauthUrl(owner.email, secret) } };
}

/**
 * Paso 2: con el primer código de la app queda activado. Devuelve los códigos de recuperación (única vez que se ven)
 * y cierra las demás sesiones: quien ya estuviera dentro tendrá que pasar por el segundo paso.
 */
export async function enableMfa(
  ownerId: string,
  code: string,
  currentSessionToken: string,
  ip: string,
  now: Date = new Date(),
): Promise<AuthResult<{ recoveryCodes: string[] }>> {
  if (!canEncrypt(process.env, KEY)) return unavailable();
  const subject = codeSubject(ownerId);
  const wait = await lockedFor(subject, ip, now);
  if (wait) return tooManyAttempts(wait);
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ secret: string; confirmedAt: Date | null }>(
      `SELECT secret_encrypted AS secret, confirmed_at AS "confirmedAt" FROM owner_mfa WHERE owner_id = $1 FOR UPDATE`,
      [ownerId],
    );
    const row = rows[0];
    if (!row || row.confirmedAt) {
      await client.query("ROLLBACK");
      return row
        ? fail("MFA_ALREADY_ENABLED", "La verificación en dos pasos ya está activada.")
        : fail("MFA_NOT_ENABLED", "Primero pide el código para tu app.");
    }
    const step = matchTotp(decryptSecret(row.secret, process.env, KEY), code, now);
    if (step === null) {
      await client.query("ROLLBACK");
      await recordFailure(subject, ip, now);
      return wrongCode();
    }
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
    await client.query(`UPDATE owner_mfa SET confirmed_at = $2, last_step = $3 WHERE owner_id = $1`, [ownerId, now, step]);
    await client.query(`DELETE FROM mfa_recovery_codes WHERE owner_id = $1`, [ownerId]);
    await client.query(`INSERT INTO mfa_recovery_codes (owner_id, code_hash) SELECT $1, unnest($2::text[])`, [ownerId, codes.map(recoveryHash)]);
    await client.query(`DELETE FROM owner_sessions WHERE owner_id = $1 AND token_hash <> $2`, [ownerId, hashToken(currentSessionToken)]);
    await client.query("COMMIT");
    await clearFailures(subject, ip);
    return { ok: true, data: { recoveryCodes: codes } };
  } catch (err) {
    broken = await rollbackFailed(client);
    throw err;
  } finally {
    client.release(broken);
  }
}

/** Gasta un código (TOTP o de recuperación). Las dos consultas son atómicas: el mismo código no pasa dos veces. */
async function useCode(ownerId: string, code: string, now: Date): Promise<boolean> {
  const { rows } = await pool.query<{ secret: string }>(
    `SELECT secret_encrypted AS secret FROM owner_mfa WHERE owner_id = $1 AND confirmed_at IS NOT NULL`,
    [ownerId],
  );
  if (!rows[0]) return false;
  const digits = code.replace(/\s/g, "");
  if (/^\d{6}$/.test(digits)) {
    const step = matchTotp(decryptSecret(rows[0].secret, process.env, KEY), digits, now);
    if (step === null) return false;
    const used = await pool.query(`UPDATE owner_mfa SET last_step = $2 WHERE owner_id = $1 AND (last_step IS NULL OR last_step < $2)`, [ownerId, step]);
    return !!used.rowCount;
  }
  const used = await pool.query(`UPDATE mfa_recovery_codes SET used_at = $3 WHERE owner_id = $1 AND code_hash = $2 AND used_at IS NULL`, [
    ownerId,
    recoveryHash(code),
    now,
  ]);
  return !!used.rowCount;
}

async function checkCode(ownerId: string, code: string, ip: string, now: Date): Promise<AuthResult<null>> {
  const subject = codeSubject(ownerId);
  const wait = await lockedFor(subject, ip, now);
  if (wait) return tooManyAttempts(wait);
  if (!(await useCode(ownerId, code, now))) {
    await recordFailure(subject, ip, now);
    return wrongCode();
  }
  await clearFailures(subject, ip);
  return { ok: true, data: null };
}

/** Tras una contraseña correcta: el "vale" para escribir el código. */
export async function createMfaChallenge(ownerId: string, now: Date = new Date()): Promise<string> {
  const { token, hash } = newToken();
  await pool.query(`DELETE FROM mfa_challenges WHERE expires_at <= $1`, [now]);
  await pool.query(`INSERT INTO mfa_challenges (token_hash, owner_id, expires_at) VALUES ($1, $2, $3)`, [
    hash,
    ownerId,
    new Date(now.getTime() + MFA_CHALLENGE_TTL_MIN * 60_000),
  ]);
  return token;
}

/** Segundo paso del login. Si el código es bueno, el reto se gasta y se puede abrir la sesión. */
export async function verifyMfaChallenge(
  challenge: string,
  code: string,
  ip: string,
  now: Date = new Date(),
): Promise<AuthResult<{ ownerId: string }>> {
  const expired = () => fail("MFA_CHALLENGE_EXPIRED", "Pasó demasiado tiempo. Vuelve a escribir tu correo y contraseña.");
  const { rows } = await pool.query<{ ownerId: string }>(
    `SELECT owner_id AS "ownerId" FROM mfa_challenges WHERE token_hash = $1 AND expires_at > $2`,
    [hashToken(challenge), now],
  );
  const ownerId = rows[0]?.ownerId;
  if (!ownerId) return expired();
  if (!canEncrypt(process.env, KEY)) return unavailable();
  const checked = await checkCode(ownerId, code, ip, now);
  if (!checked.ok) return checked;
  const spent = await pool.query(`DELETE FROM mfa_challenges WHERE token_hash = $1`, [hashToken(challenge)]);
  if (!spent.rowCount) return expired();
  return { ok: true, data: { ownerId } };
}

/** Desactivar: contraseña Y un código (de la app o de recuperación). */
export async function disableMfa(ownerId: string, password: string, code: string, ip: string, now: Date = new Date()): Promise<AuthResult<null>> {
  if (!(await hasMfa(ownerId))) return fail("MFA_NOT_ENABLED", "La verificación en dos pasos no está activada.");
  if (!canEncrypt(process.env, KEY)) return unavailable();
  const password_ = await checkPassword(ownerId, password, ip, now);
  if (!password_.ok) return password_;
  const checked = await checkCode(ownerId, code, ip, now);
  if (!checked.ok) return checked;
  await pool.query(`DELETE FROM mfa_recovery_codes WHERE owner_id = $1`, [ownerId]);
  await pool.query(`DELETE FROM mfa_challenges WHERE owner_id = $1`, [ownerId]);
  await pool.query(`DELETE FROM owner_mfa WHERE owner_id = $1`, [ownerId]);
  return { ok: true, data: null };
}
