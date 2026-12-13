// Traduce los códigos de error del servicio (ErrorCode) a códigos HTTP.
// El servicio no sabe nada de HTTP: devuelve { ok: false, code: "CONFLICT", ... }.
// La API decide qué status responde. El agente y el servidor MCP no usan este archivo.

import type { ErrorCode } from "./booking.service";

/**
 * TODO(ivan): devuelve el status HTTP de cada código.
 * Guía rápida de status:
 *   400 Bad Request   -> el cliente mandó datos que no sirven
 *   404 Not Found     -> lo que pide no existe
 *   409 Conflict      -> la petición choca con el estado actual (algo ya ocupado o ya hecho)
 *   422 Unprocessable -> los datos tienen buena forma, pero rompen una regla del negocio
 * Pista: un switch (code) { case "NOT_FOUND": return 404; ... }
 * TypeScript te avisa si te falta algún código cuando la función debe devolver number en todos los casos.
 */
export function httpStatusFor(code: ErrorCode): number {
  void code;
  return 500; // TODO(ivan): borra esto y escribe el switch
}
