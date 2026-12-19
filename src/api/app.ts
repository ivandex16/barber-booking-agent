// Arma la app de Express sin arrancar el servidor.
// Así las pruebas (supertest) usan la misma app sin abrir un puerto.

import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { LOCAL_UPLOADS_DIR } from "./storage";
import { createAuthRouter, type AuthRouterOptions } from "./auth.routes";
import { createPanelRouter } from "./panel.routes";
import { createRouter, type RouterOptions } from "./routes";

export interface AppOptions extends RouterOptions {
  /** Webhook de WhatsApp (src/whatsapp/webhook.ts). Si no se pasa, la ruta no existe. */
  whatsappWebhook?: Router;
  /** Simulador de WhatsApp (solo desarrollo, src/whatsapp/simulator.ts) en /dev/whatsapp. */
  whatsappSimulator?: Router;
  /** Cuentas de dueño y panel (correo para "olvidé mi contraseña", dirección de la web). */
  auth?: AuthRouterOptions;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  // El webhook va ANTES de express.json(): necesita el body crudo para verificar la firma de Meta.
  if (options.whatsappWebhook) app.use("/webhook/whatsapp", options.whatsappWebhook);
  if (options.whatsappSimulator) app.use("/dev/whatsapp", options.whatsappSimulator);
  app.use(express.json()); // lee el body JSON de POST

  app.use(createRouter({ onSessionBooked: options.onSessionBooked }));
  app.use(createAuthRouter(options.auth));
  app.use(createPanelRouter());
  // Fotos guardadas en la carpeta local (desarrollo, sin Neon Object Storage). Con S3 la carpeta no existe y no sirve nada.
  app.use("/uploads", express.static(LOCAL_UPLOADS_DIR, { fallthrough: true, index: false, dotfiles: "deny", maxAge: "1y", immutable: true }));

  // Ruta que no existe.
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "NOT_FOUND", message: "Esa ruta no existe." });
  });

  // Errores no esperados. Express 5 también atrapa los de funciones async.
  // Nunca devolvemos el stack ni el mensaje interno al cliente: solo al log.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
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
    console.error("[api] error inesperado:", err);
    res.status(500).json({ error: "INTERNAL", message: "Error interno. Intenta de nuevo." });
  });

  return app;
}
