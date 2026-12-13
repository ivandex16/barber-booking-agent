// Traduce los códigos de error del servicio (ErrorCode) a códigos HTTP.
// El servicio no sabe nada de HTTP: devuelve { ok: false, code: "CONFLICT", ... }.
// La API decide qué status responde. El agente y el servidor MCP no usan este archivo.

import type { ErrorCode } from "./booking.service";

/**
 * Status HTTP de cada código (lo escribió ivan):
 *   404 -> no existe (barbero, servicio o cita)
 *   400 -> la fecha no se puede leer
 *   422 -> la petición rompe una regla del negocio y nunca va a funcionar así (fuera de horario, en el pasado)
 *   409 -> choca con lo que ya está guardado (horario ocupado, cita ya cancelada)
 */
export function httpStatusFor(code: ErrorCode): number {
  switch (code) {
    case "NOT_FOUND":
      return 404;
    case "INVALID_INPUT":
      return 400;
    case "OUTSIDE_HOURS":
      return 422;
    case "IN_PAST":
      return 422;
    case "CONFLICT":
      return 409;
    case "ALREADY_CANCELLED":
      return 409;
  }
}
