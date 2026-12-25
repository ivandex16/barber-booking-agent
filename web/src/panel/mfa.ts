// Lógica de la verificación en dos pasos del panel (SEC-03b), sin React ni Vite.
// Va aparte para poder probarla con el Jest de la raíz (tests/web-mfa.test.ts):
// por eso no importa nada de la web (ni @contract, ni import.meta, ni el cliente HTTP).

/** Lo mínimo de un error de la API que hace falta para decidir qué mostrar (ApiError de api/client.ts). */
export interface ApiErrorLike {
  status: number;
  code: string;
  message: string;
  /** Segundos de espera (cabecera Retry-After), en los 429. */
  retryAfterSec?: number;
}

export function isApiErrorLike(err: unknown): err is ApiErrorLike {
  return typeof err === "object" && err !== null && typeof (err as ApiErrorLike).status === "number" && typeof (err as ApiErrorLike).code === "string";
}

// ---------------------------------------------------------------------------
// Respuesta del login
// ---------------------------------------------------------------------------

/** POST /auth/login con MFA activo: no hay sesión todavía, solo un reto para el segundo paso. */
export interface MfaRequired {
  mfaRequired: true;
  challenge: string;
}

export function isMfaRequired(body: unknown): body is MfaRequired {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as MfaRequired).mfaRequired === true &&
    typeof (body as MfaRequired).challenge === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test((body as MfaRequired).challenge)
  );
}

// ---------------------------------------------------------------------------
// Códigos
// ---------------------------------------------------------------------------

/** Código de la app (6 dígitos) o de recuperación (12 caracteres base32, "ABCD-EFGH-JKLM"). */
export type CodeKind = "app" | "recovery";

/**
 * Deja el código como lo espera la API, o null si no tiene forma de ninguno de los dos.
 * Acepta lo que la gente pega: "123 456", "abcd efgh jklm", "ABCD-EFGH-JKLM ".
 */
export function normalizeCode(raw: string): { code: string; kind: CodeKind } | null {
  const compact = raw.replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{6}$/.test(compact)) return { code: compact, kind: "app" };
  if (/^[A-Z2-7]{12}$/.test(compact)) return { code: compact.replace(/(.{4})(?=.)/g, "$1-"), kind: "recovery" };
  return null;
}

/** La clave para escribir a mano en la app, en grupos de 4 ("JBSW Y3DP EHPK 3PXP"). */
export const groupSecret = (secret: string) => secret.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");

/** Texto que se copia al portapapeles con los códigos de recuperación. */
export function recoveryCodesText(codes: string[]): string {
  return [
    "Códigos de recuperación (verificación en dos pasos)",
    "Cada uno sirve UNA sola vez. Guárdalos en un lugar seguro.",
    "",
    ...codes,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Errores
// ---------------------------------------------------------------------------

/** Solo "no hay sesión" manda al login. Un 401 por código malo o reto vencido NO cierra la sesión. */
export const isSessionExpired = (err: unknown) => isApiErrorLike(err) && err.status === 401 && err.code === "UNAUTHENTICATED";

/** Los dos 429 de la API (bloqueo por intentos fallidos y límite de peticiones) se tratan igual. */
export const isTooManyRequests = (err: unknown) =>
  isApiErrorLike(err) && err.status === 429 && (err.code === "TOO_MANY_ATTEMPTS" || err.code === "RATE_LIMITED" || err.code === "UNKNOWN");

/** Cabecera Retry-After: segundos ("120") o fecha HTTP. null si no viene o no se entiende. */
export function parseRetryAfter(header: string | null | undefined, now: number = Date.now()): number | null {
  if (!header) return null;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Number(value);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000));
}

/** "45 s", "2 min", "15 min". */
export function formatWait(sec: number): string {
  if (sec < 60) return `${Math.max(1, Math.ceil(sec))} s`;
  return `${Math.ceil(sec / 60)} min`;
}

export type MfaAction = "login" | "setup" | "enable" | "disable";

/** Qué hacer con un error del flujo: dónde mostrarlo y si hay que esperar, reiniciar o refrescar. */
export interface MfaErrorView {
  message: string;
  /** El campo al que apunta el mensaje ("form" = arriba del botón). */
  field: "password" | "code" | "form";
  /** 429: segundos hasta poder intentarlo otra vez (el botón queda desactivado). */
  waitSec?: number;
  /** El reto del login venció: volver a correo y contraseña. */
  restart?: boolean;
  /** 409: el estado cambió en otra pestaña o dispositivo: volver a consultar GET /auth/mfa. */
  refreshStatus?: boolean;
  /** 401 UNAUTHENTICATED: la sesión se cerró (solo en Ajustes). */
  sessionExpired?: boolean;
}

const DEFAULT_WAIT_SEC = 60;

export function mfaErrorView(err: unknown, action: MfaAction): MfaErrorView {
  if (!isApiErrorLike(err)) return { field: "form", message: "No pudimos conectarnos. Revisa tu internet e inténtalo de nuevo." };

  if (isTooManyRequests(err)) {
    const waitSec = err.retryAfterSec ?? DEFAULT_WAIT_SEC;
    return { field: "form", waitSec, message: `Demasiados intentos. Intenta de nuevo en ${formatWait(waitSec)}.` };
  }
  if (isSessionExpired(err)) return { field: "form", sessionExpired: true, message: "Tu sesión se cerró. Vuelve a entrar." };

  switch (err.code) {
    case "WRONG_PASSWORD":
      return { field: "password", message: "La contraseña no es correcta." };
    case "MFA_INVALID_CODE":
      // Un código de la app sirve UNA vez: si se acaba de usar para entrar, el mismo no sirve para desactivar.
      return {
        field: "code",
        message:
          action === "disable"
            ? "El código no es válido o ya se usó. Si acabas de entrar con él, espera al siguiente código de la app (cambia cada 30 segundos)."
            : "El código no es válido o ya se usó. Espera al siguiente código de la app y revisa que la hora de tu celular esté bien.",
      };
    case "MFA_CHALLENGE_EXPIRED":
      return { field: "form", restart: true, message: "Pasaron más de 5 minutos. Vuelve a escribir tu correo y contraseña." };
    case "MFA_ALREADY_ENABLED":
      return { field: "form", refreshStatus: true, message: "La verificación en dos pasos ya estaba activada (quizá desde otra pestaña)." };
    case "MFA_NOT_ENABLED":
      return {
        field: "form",
        refreshStatus: true,
        message: action === "enable" ? "Empieza otra vez: pide de nuevo el código QR." : "La verificación en dos pasos ya estaba desactivada.",
      };
    case "MFA_UNAVAILABLE":
      return { field: "form", message: "La verificación en dos pasos no está disponible en este momento." };
    case "invalid_arguments":
      return { field: action === "setup" ? "password" : "code", message: "Revisa lo que escribiste." };
  }
  if (err.status === 503) return { field: "form", message: "La verificación en dos pasos no está disponible en este momento." };
  if (err.status >= 500) return { field: "form", message: "Algo falló de nuestro lado. Inténtalo de nuevo en un momento." };
  return { field: "form", message: err.message };
}
