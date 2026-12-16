// Leer y escribir cookies sin instalar cookie-parser (son dos funciones cortas).

import type { Request } from "express";

/** Lee una cookie del encabezado Cookie. undefined si no está o viene mal codificada. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** ¿La petición llegó por HTTPS? Detrás de Render/Vercel lo dice X-Forwarded-Proto. */
export function isHttps(req: Request): boolean {
  const proto = req.headers["x-forwarded-proto"];
  return req.secure || (typeof proto === "string" && proto.split(",")[0]!.trim() === "https");
}

/**
 * Set-Cookie seguro por defecto: HttpOnly (el JavaScript de la página no la lee), SameSite=Lax (otro sitio
 * no la manda en un POST) y Secure detrás de HTTPS. maxAgeSec = 0 la borra.
 */
export function serializeCookie(name: string, value: string, opts: { maxAgeSec: number; secure: boolean }): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${opts.maxAgeSec}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(opts.secure ? ["Secure"] : []),
  ].join("; ");
}
