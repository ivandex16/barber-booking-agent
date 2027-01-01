// Traduce los códigos de error del servicio (ErrorCode) a códigos HTTP.
// El servicio no sabe nada de HTTP: devuelve { ok: false, code: "CONFLICT", ... }.
// La API decide qué status responde. El agente y el servidor MCP no usan este archivo.

import type { ErrorCode } from "./booking.service";
import type { SessionErrorCode } from "./contract";

/**
 * Status HTTP de cada código (lo escribió ivan):
 *   404 -> no existe (barbero, servicio o cita)
 *   400 -> la fecha no se puede leer
 *   422 -> la petición rompe una regla del negocio y nunca va a funcionar así (fuera de horario, en el pasado)
 *   409 -> choca con lo que ya está guardado (horario ocupado, cita ya cancelada)
 *   410 -> el enlace de reserva existió pero ya no sirve (vencido o usado)
 */
export function httpStatusFor(code: ErrorCode | SessionErrorCode): number {
  switch (code) {
    case "NOT_CHARGED":
    case "NOT_FOUND":
      return 404;
    case "INVALID_INPUT":
      return 400;
    case "DISCOUNT_CAP":
    case "VOID_OLD":
    case "FORBIDDEN":
      return 403;
    case "INVALID_DISCOUNT":
    case "OUTSIDE_HOURS":
      return 422;
    case "IN_PAST":
    case "NOT_STARTED":
    case "NOT_OFFERED":
      return 422;
    case "CONFLICT":
    case "ALREADY_RATED":
    case "CHANGE_CUTOFF":
      return 409;
    case "DISCOUNTS_OFF":
    case "PROMOTION_UNAVAILABLE":
    case "ALREADY_CHARGED":
    case "ALREADY_CANCELLED":
    case "HAS_UPCOMING":
      return 409;
    case "UNAVAILABLE":
      return 503;
    case "SESSION_NOT_FOUND":
      return 404;
    case "SESSION_EXPIRED":
    case "LINK_EXPIRED":
    case "CLIENT_LINK_EXPIRED":
    case "SESSION_USED":
      return 410;
  }
}
