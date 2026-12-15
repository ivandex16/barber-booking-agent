// Arma la parte de WhatsApp de la API según el entorno. Tres modos:
//
//   1. Simulador (WHATSAPP_SIMULATOR=true, nunca en producción): webhook + bot + chat en /dev/whatsapp.
//      No necesita cuenta de Meta: el bot "envía" al simulador y el simulador firma lo que escribes.
//   2. Meta real (WHATSAPP_VERIFY_TOKEN + WHATSAPP_APP_SECRET + WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID).
//   3. Nada configurado: la API arranca sin WhatsApp.
//
// En los modos 1 y 2, si hay GEMINI_API_KEY (y WHATSAPP_AGENT no es "off"), el texto libre va al
// agente de Gemini (A7). Sin clave, el bot responde con el menú de botones como antes.

import { randomBytes } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import type { Router } from "express";
import { BookingAgent } from "../agent/agent";
import { listarBarberosYServicios, type AppointmentView } from "../api/booking.service";
import { findAppointment } from "../api/db";
import { crearSesion } from "../api/sessions.service";
import { catalogForPrompt, createWhatsAppAssistant, type WhatsAppAssistant } from "./assistant";
import { barbershopFromEnv, createBookingLinkSender, createBot, type BookingLinkSender } from "./bot";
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
  /** Si el texto libre va al agente de Gemini (A7). */
  agent: boolean;
}

/** A7: el asistente con Gemini, o undefined si no hay clave o se apagó con WHATSAPP_AGENT=off. */
function assistantFromEnv(
  env: NodeJS.ProcessEnv,
  wa: Parameters<typeof createWhatsAppAssistant>[0]["wa"],
  onBooked: (appointment: AppointmentView) => Promise<void>,
  sendBookingLink: BookingLinkSender,
): WhatsAppAssistant | undefined {
  if (!env.GEMINI_API_KEY || env.WHATSAPP_AGENT === "off") return undefined;
  // Mismos reintentos que el CLI: hasta 4 intentos ante 408, 429 y 5xx.
  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY, httpOptions: { retryOptions: { attempts: 4, initialDelay: 1, maxDelay: 8 } } });
  const model = env.GEMINI_MODEL || "gemini-3.8-flash";
  const fallback = env.GEMINI_FALLBACK_MODEL || undefined;
  const logs = env.AGENT_LOGS !== "off";
  return createWhatsAppAssistant({
    wa,
    onBooked,
    sendBookingLink,
    findAppointment,
    catalog: async () => catalogForPrompt((await listarBarberosYServicios()).data),
    createAgent: ({ confirm, ...options }) =>
      new BookingAgent(ai, model, confirm, (line) => logs && console.info(`[agente] ${line}`), fallback, options),
  });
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
    // "Limpiar" en el simulador también borra la memoria del agente, para que cada prueba empiece de cero.
    let assistant: WhatsAppAssistant | undefined;
    const sim = createWhatsAppSimulator({
      appSecret: config.appSecret,
      webhookUrl: `http://127.0.0.1:${port}/webhook/whatsapp`,
      onReset: () => assistant?.reset(),
    });
    const wa = createWhatsAppClient(
      { token: "simulator", phoneNumberId: "SIMULATOR", apiVersion: env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION },
      { fetch: sim.fetch, retries: 0 },
    );
    const notify = createBookingNotifier({ wa, shop: botDeps.shop, renderCard: renderBookingCard });
    assistant = assistantFromEnv(env, wa, notify, createBookingLinkSender({ wa, ...botDeps }));
    return {
      mode: "simulator",
      agent: !!assistant,
      simulator: sim.router,
      webhook: createWhatsAppWebhook({ ...config, onMessage: createBot({ wa, assistant, ...botDeps }) }),
      onSessionBooked: notify,
    };
  }

  const config = webhookConfigFromEnv(env);
  if (!config) return { mode: "off", agent: false };
  const wa = createWhatsAppClient(loadWhatsAppConfig(env));
  const notify = createBookingNotifier({ wa, shop: botDeps.shop, renderCard: renderBookingCard });
  const assistant = assistantFromEnv(env, wa, notify, createBookingLinkSender({ wa, ...botDeps }));
  return {
    mode: "meta",
    agent: !!assistant,
    webhook: createWhatsAppWebhook({ ...config, onMessage: createBot({ wa, assistant, ...botDeps }) }),
    onSessionBooked: notify,
  };
}
