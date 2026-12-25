// Resultado de las operaciones de cuenta (login, restablecer, MFA): o datos, o un código que la ruta traduce a HTTP.

export type AuthErrorCode =
  | "EMAIL_TAKEN"
  | "INVALID_CREDENTIALS"
  | "TOO_MANY_ATTEMPTS"
  | "INVALID_RESET_TOKEN"
  | "WRONG_PASSWORD"
  | "MFA_INVALID_CODE"
  | "MFA_CHALLENGE_EXPIRED"
  | "MFA_ALREADY_ENABLED"
  | "MFA_NOT_ENABLED"
  | "MFA_UNAVAILABLE";

export type AuthResult<T> = { ok: true; data: T } | { ok: false; code: AuthErrorCode; message: string; retryAfterSec?: number };

export const fail = (code: AuthErrorCode, message: string, retryAfterSec?: number) =>
  ({ ok: false, code, message, ...(retryAfterSec ? { retryAfterSec } : {}) }) as const;

export const tooManyAttempts = (retryAfterSec: number) =>
  fail("TOO_MANY_ATTEMPTS", `Demasiados intentos. Espera ${Math.ceil(retryAfterSec / 60)} min o recupera tu contraseña.`, retryAfterSec);
