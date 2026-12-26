// Cabeceras de seguridad de la API (SEC-05). Las de la web van en web/vercel.json.
//
// La API responde JSON e imágenes: no tiene por qué cargar nada ni mostrarse dentro de otra página.
// Excepción: la página del simulador (/dev/whatsapp) trae su propio script y estilo, así que ahí solo se prohíbe
// incrustarla.

import type { NextFunction, Request, Response } from "express";

export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  const simulator = req.path === "/dev/whatsapp" || req.path.startsWith("/dev/whatsapp/");
  res.setHeader("Content-Security-Policy", simulator ? "frame-ancestors 'none'" : "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  // Lo de la cuenta y el panel (datos personales, secreto del segundo paso) no se guarda en ninguna caché.
  if (/^\/(auth|panel)(\/|$)/.test(req.path)) res.setHeader("Cache-Control", "no-store");
  next();
}
