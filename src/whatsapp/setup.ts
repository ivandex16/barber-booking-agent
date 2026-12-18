// Arma la parte de WhatsApp de la API según el entorno. Cuatro modos:
//
//   1. Simulador (WHATSAPP_SIMULATOR=true, nunca en producción): webhook + bot + chat en /dev/whatsapp.
//      No necesita cuenta de Meta: el bot "envía" al simulador y el simulador firma lo que escribes.
//   2. Demo pública (WHATSAPP_SIMULATOR=demo): el mismo simulador abierto en internet, con un visitante
//      por cookie firmada, límites y tope diario de Gemini (demo.ts). Solo si NO hay Meta real configurado.
//   3. Meta real (WHATSAPP_VERIFY_TOKEN + WHATSAPP_APP_SECRET + WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID).
//   4. Nada configurado: la API arranca sin WhatsApp.
//
// En los modos 1 y 2, si hay GEMINI_API_KEY (y WHATSAPP_AGENT no es "off"), el texto libre va al
// agente de Gemini (A7). Sin clave, el bot responde con el menú de botones como antes.

import { randomBytes } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import type { Router } from "express";
import { BookingAgent } from "../agent/agent";
import { listarBarberosYServicios, type AppointmentView } from "../api/booking.service";
import { findAppointment, pool } from "../api/db";
import { crearSesion } from "../api/sessions.service";
import { defaultShopId } from "../api/shops";
import { catalogForPrompt, createWhatsAppAssistant, type WhatsAppAssistant } from "./assistant";
import { barbershopFromEnv, createBookingLinkSender, createBot, type BarbershopInfo, type BookingLinkSender } from "./bot";
import { perfilPublico } from "../api/profile.service";
import { createWhatsAppClient, DEFAULT_API_VERSION, loadWhatsAppConfig } from "./client";
import { renderBookingCard } from "./card";
import { createBookingNotifier } from "./confirmation";
import { createDailyBudget, scheduleDemoCleanup } from "./demo";
import { createWhatsAppSimulator } from "./simulator";
import { createWhatsAppWebhook, webhookConfigFromEnv } from "./webhook";

export interface WhatsAppSetup {
  webhook?: Router;
  simulator?: Router;
  /** Confirmación por WhatsApp al reservar desde la web (A5). */
  onSessionBooked?: (appointment: AppointmentView) => Promise<void>;
  mode: "simulator" | "demo" | "meta" | "off";
  /** Si el texto libre va al agente de Gemini (A7). */
  agent: boolean;
}

/** A7: el asistente con Gemini, o undefined si no hay clave o se apagó con WHATSAPP_AGENT=off. */
function assistantFromEnv(
  env: NodeJS.ProcessEnv,
  wa: Parameters<typeof createWhatsAppAssistant>[0]["wa"],
  onBooked: (appointment: AppointmentView) => Promise<void>,
  sendBookingLink: BookingLinkSender,
  extra: { allowTurn?: () => boolean } = {},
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
    // WhatsApp atiende la barbería por defecto hasta la fase 6 (un número por barbería).
    findAppointment: async (id) => findAppointment(await defaultShopId(), id),
    catalog: async () => catalogForPrompt((await listarBarberosYServicios(await defaultShopId())).data),
    createAgent: ({ confirm, ...options }) =>
      new BookingAgent(ai, model, confirm, (line) => logs && console.info(`[agente] ${line}`), fallback, options),
    ...extra,
  });
}

/** Datos de la barbería por defecto para el bot: lo de Ajustes y, si falta algo, las variables BARBERSHOP_*. */
function shopFromProfile(env: NodeJS.ProcessEnv): () => Promise<BarbershopInfo> {
  const fallback = barbershopFromEnv(env);
  return async () => {
    try {
      const p = await perfilPublico(await defaultShopId());
      return {
        name: p.name,
        address: p.address ?? fallback.address,
        hours: p.hoursText,
        mapsUrl: p.mapsUrl ?? fallback.mapsUrl,
      };
    } catch {
      return fallback; // sin base de datos, el bot sigue respondiendo con lo de las variables
    }
  };
}

export function setupWhatsApp(port: number, env: NodeJS.ProcessEnv = process.env): WhatsAppSetup {
  // La demo nunca convive con el WhatsApp real: si hay Meta configurado, gana Meta.
  const demo = env.WHATSAPP_SIMULATOR === "demo" && !webhookConfigFromEnv(env);
  const simulatorOn = demo || (env.WHATSAPP_SIMULATOR === "true" && env.NODE_ENV !== "production");
  const botDeps = {
    createSession: async (input: { clientPhone: string; clientName?: string | null }) => crearSesion(await defaultShopId(), input),
    webUrl: env.PUBLIC_WEB_URL ?? "http://localhost:5173",
    // Fase 5b: los datos salen de Ajustes (base de datos); las variables BARBERSHOP_* quedan de respaldo.
    shop: shopFromProfile(env),
  };

  if (simulatorOn) {
    // Sin App Secret configurado, se inventa uno por arranque: solo lo conocen el simulador y el webhook.
    const config = webhookConfigFromEnv(env) ?? { verifyToken: "simulator", appSecret: randomBytes(32).toString("hex") };
    // "Limpiar" en el simulador también borra la memoria del agente, para que cada prueba empiece de cero.
    // En la demo solo se olvida al visitante que lo tocó (o al que se fue).
    let assistant: WhatsAppAssistant | undefined;
    const sim = createWhatsAppSimulator({
      appSecret: config.appSecret,
      webhookUrl: `http://127.0.0.1:${port}/webhook/whatsapp`,
      onReset: () => assistant?.reset(),
      onForget: (waId) => assistant?.forget(waId),
      demo: demo ? {} : undefined,
    });
    const wa = createWhatsAppClient(
      { token: "simulator", phoneNumberId: "SIMULATOR", apiVersion: env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION },
      { fetch: sim.fetch, retries: 0 },
    );
    const notify = createBookingNotifier({ wa, shop: botDeps.shop, renderCard: renderBookingCard });
    // Demo: tope diario de turnos de Gemini para toda la demo (DEMO_AGENT_DAILY_TURNS, por defecto 300).
    const budget = demo ? createDailyBudget(Number(env.DEMO_AGENT_DAILY_TURNS) || 300) : undefined;
    assistant = assistantFromEnv(env, wa, notify, createBookingLinkSender({ wa, ...botDeps }), budget ? { allowTurn: budget.take } : {});
    if (demo) scheduleDemoCleanup((sql, params) => pool.query(sql, params));
    return {
      mode: demo ? "demo" : "simulator",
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
