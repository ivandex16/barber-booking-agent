// Arma la app de Express sin arrancar el servidor.
// Así las pruebas (supertest) usan la misma app sin abrir un puerto.

import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { LOCAL_UPLOADS_DIR } from "./storage";
import { createAuthRouter, type AuthRouterOptions } from "./auth.routes";
import { createPanelRouter } from "./panel.routes";
import { rateLimit, type RateLimitConfig } from "./rate-limit";
import { createRouter, type RouterOptions } from "./routes";
import { TeamError } from "./team.service";
import { securityHeaders } from "./security-headers";

export interface AppOptions extends RouterOptions {
  /** Webhook de WhatsApp (src/whatsapp/webhook.ts). Si no se pasa, la ruta no existe. */
  whatsappWebhook?: Router;
  /** Simulador de WhatsApp (solo desarrollo, src/whatsapp/simulator.ts) en /dev/whatsapp. */
  whatsappSimulator?: Router;
  /** Cuentas de dueño y panel (correo para "olvidé mi contraseña", dirección de la web). */
  auth?: AuthRouterOptions;
  /**
   * Límite de peticiones (SEC-02). Sin pasarlo usa los de producción, salvo con NODE_ENV=test (las pruebas
   * hacen decenas de registros y logins desde la misma IP); las pruebas del límite pasan su propia configuración.
   */
  rateLimits?: RateLimitConfig | false;
  /** Cuántos proxies hay delante (ver TRUST_PROXY en docs/DESPLIEGUE.md). Por defecto 1: el balanceador de Render. */
  trustProxy?: number;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  // req.ip sale del X-Forwarded-For contando desde la derecha: solo se confía en los N proxies propios.
  app.set("trust proxy", options.trustProxy ?? (Number(process.env.TRUST_PROXY) || 1));
  app.disable("x-powered-by");
  app.use(securityHeaders);
  // El webhook va ANTES de express.json(): necesita el body crudo para verificar la firma de Meta.
  if (options.whatsappWebhook) app.use("/webhook/whatsapp", options.whatsappWebhook);
  if (options.whatsappSimulator) app.use("/dev/whatsapp", options.whatsappSimulator);
  const limits = options.rateLimits ?? (process.env.NODE_ENV === "test" ? false : undefined);
  if (limits !== false) app.use(rateLimit(limits));
  app.use(express.json()); // lee el body JSON de POST

  app.use(createRouter(options));
  app.use(createAuthRouter(options.auth));
  app.use(createPanelRouter(options.auth?.webUrl, options.onCharged));
  // Fotos guardadas en la carpeta local (desarrollo, sin Neon Object Storage). Con S3 la carpeta no existe y no sirve nada.
  app.use("/uploads", express.static(LOCAL_UPLOADS_DIR, { fallthrough: true, index: false, dotfiles: "deny", maxAge: "1y", immutable: true }));

  // Ruta que no existe.
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "NOT_FOUND", message: "Esa ruta no existe." });
  });

  // Errores no esperados. Express 5 también atrapa los de funciones async.
  // Nunca devolvemos el stack ni el mensaje interno al cliente: solo al log.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof TeamError) {
      res.status(err.status).json({ error: err.code, message: err.message });
      return;
    }
    const status = (err as { status?: number }).status;
    if (status === 400) {
      // JSON mal formado en el body
      res.status(400).json({ error: "INVALID_JSON", message: "El body no es un JSON válido." });
      return;
    }
    if (status === 413) {
      res.status(413).json({ error: "TOO_LARGE", message: "El archivo es muy pesado (máximo 1 MB)." });
      return;
    }
    // Los errores de Postgres pueden incluir filas completas. Nunca registrar enlaces ni correos.
    if (/^\/(?:client-links|ratings)\//i.test(_req.path)) {
      console.error("[api] error inesperado en enlace privado");
    } else if (/^\/auth\/invitations|^\/panel\/api\/shops\/[^/]+\/team/i.test(_req.path)) {
      console.error("[api] error inesperado en equipo");
    } else {
      console.error("[api] error inesperado:", err);
    }
    res.status(500).json({ error: "INTERNAL", message: "Error interno. Intenta de nuevo." });
  });

  return app;
}
