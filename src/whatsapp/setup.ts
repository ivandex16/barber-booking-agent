// Arma la parte de WhatsApp de la API según el entorno. Tres modos:
//
//   1. Simulador (WHATSAPP_SIMULATOR=true, nunca en producción): webhook + bot + chat en /dev/whatsapp.
//      No necesita cuenta de Meta: el bot "envía" al simulador y el simulador firma lo que escribes.
//   2. Meta real (WHATSAPP_VERIFY_TOKEN + WHATSAPP_APP_SECRET + WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID).
//   3. Nada configurado: la API arranca sin WhatsApp.

import { randomBytes } from "node:crypto";
import type { Router } from "express";
import type { AppointmentView } from "../api/booking.service";
import { crearSesion } from "../api/sessions.service";
import { barbershopFromEnv, createBot } from "./bot";
import { createWhatsAppClient, DEFAULT_API_VERSION, loadWhatsAppConfig } from "./client";
import { renderBookingCard } from "./card";
import { createBookingNotifier } from "./confirmation";
import { createWhatsAppSimulator } from "./simulator";
import { createWhatsAppWebhook, webhookConfigFromEnv } from "./webhook";

export interface WhatsAppSetup {
  webhook?: Router;
  simulator?: Router;
  /** Confirmación por WhatsApp al reservar desde la web (A5). */
  onSessionBooked?: (appointment: AppointmentView) => Promise<void>;
  mode: "simulator" | "meta" | "off";
}

export function setupWhatsApp(port: number, env: NodeJS.ProcessEnv = process.env): WhatsAppSetup {
  const simulatorOn = env.WHATSAPP_SIMULATOR === "true" && env.NODE_ENV !== "production";
  const botDeps = {
    createSession: crearSesion,
    webUrl: env.PUBLIC_WEB_URL ?? "http://localhost:5173",
    shop: barbershopFromEnv(env),
  };

  if (simulatorOn) {
    // Sin App Secret configurado, se inventa uno por arranque: solo lo conocen el simulador y el webhook.
    const config = webhookConfigFromEnv(env) ?? { verifyToken: "simulator", appSecret: randomBytes(32).toString("hex") };
    const sim = createWhatsAppSimulator({ appSecret: config.appSecret, webhookUrl: `http://127.0.0.1:${port}/webhook/whatsapp` });
    const wa = createWhatsAppClient(
      { token: "simulator", phoneNumberId: "SIMULATOR", apiVersion: env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION },
      { fetch: sim.fetch, retries: 0 },
    );
    return {
      mode: "simulator",
      simulator: sim.router,
      webhook: createWhatsAppWebhook({ ...config, onMessage: createBot({ wa, ...botDeps }) }),
      onSessionBooked: createBookingNotifier({ wa, shop: botDeps.shop, renderCard: renderBookingCard }),
    };
  }

  const config = webhookConfigFromEnv(env);
  if (!config) return { mode: "off" };
  const wa = createWhatsAppClient(loadWhatsAppConfig(env));
  return {
    mode: "meta",
    webhook: createWhatsAppWebhook({ ...config, onMessage: createBot({ wa, ...botDeps }) }),
    onSessionBooked: createBookingNotifier({ wa, shop: botDeps.shop, renderCard: renderBookingCard }),
  };
}
