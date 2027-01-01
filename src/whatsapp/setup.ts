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
//
// Fase 6a: un número por barbería. Cada mensaje trae el número al que llegó (phone_number_id) y con eso
// se busca la "línea": barbería + cliente de WhatsApp de ese número. Cada línea tiene su propio bot y su
// propio asistente (barberos, datos y memoria de esa barbería):
//   - Meta: los números que pegaron los dueños (shop_whatsapp) y, para la barbería por defecto,
//     el de las variables WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_TOKEN (la demo de siempre).
//   - Simulador: "SIMULATOR" es la barbería por defecto y "SIM-<slug>" cualquier otra (/dev/whatsapp?shop=<slug>).

import { createHash, randomBytes } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import type { Router } from "express";
import { BookingAgent } from "../agent/agent";
import { listarBarberosYServicios, type AppointmentView } from "../api/booking.service";
import { findAppointment, pool } from "../api/db";
import type { OnCharged } from "../api/ratings.service";
import { crearEnlaceCliente, type ClientChangedEvent } from "../api/client-links.service";
import { haySellosActivos, promocionesDeCita, tarjetaDeCliente } from "../api/promotions.service";
import { crearSesion } from "../api/sessions.service";
import { defaultShopId, findShopById, findShopBySlug } from "../api/shops";
import { createUsageLimits, type UsageLimits } from "../api/usage";
import { catalogForPrompt, createWhatsAppAssistant, type AssistantDeps, type WhatsAppAssistant } from "./assistant";
import { barbershopFromEnv, createBookingLinkSender, createBot, type BarbershopInfo } from "./bot";
import { perfilPublico } from "../api/profile.service";
import { createWhatsAppClient, DEFAULT_API_VERSION, type WhatsAppClient } from "./client";
import { renderBookingCard, renderStampCard } from "./card";
import { clientChangeText, createBookingNotifier } from "./confirmation";
import { createDailyBudget, scheduleDemoCleanup } from "./demo";
import type { InboundMessage } from "./inbound";
import { numberByPhoneId, numberByShop, onNumbersChanged } from "./numbers";
import { fromWhatsAppId, maskPhone, toWhatsAppId } from "./phone";
import { createWhatsAppSimulator, simulatorLine } from "./simulator";
import { createWhatsAppWebhook, webhookConfigFromEnv } from "./webhook";

export interface WhatsAppSetup {
  webhook?: Router;
  simulator?: Router;
  /** Confirmación por WhatsApp al reservar desde la web (A5), desde el número de esa barbería. */
  onSessionBooked?: (appointment: AppointmentView, shopId: string) => Promise<void>;
  onCharged?: OnCharged;
  onClientChanged?: ShopRuntimes["onClientChanged"];
  mode: "simulator" | "demo" | "meta" | "off";
  /** Si el texto libre va al agente de Gemini (A7). */
  agent: boolean;
}

/** Un número de WhatsApp y la barbería que atiende. */
export interface Line {
  shopId: string;
  phoneNumberId: string;
  wa: WhatsAppClient;
  /** Cambia si cambia el token: así un token nuevo arma un bot nuevo. */
  key: string;
}

export interface LineDirectory {
  byPhoneNumberId(phoneNumberId: string): Promise<Line | undefined>;
  byShop(shopId: string): Promise<Line | undefined>;
}

/** SEC-06: lo que se le dice a un cliente cuando se llegó a un tope de mensajes al agente. */
const AGENT_LIMIT_TEXT = "Por hoy ya no puedo seguir atendiéndote con el asistente 😅";

type AgentFactory = (shopId: string) => AssistantDeps["createAgent"] | undefined;

/** A7: el creador de agentes de Gemini, o undefined si no hay clave o se apagó con WHATSAPP_AGENT=off. */
function agentFactoryFromEnv(env: NodeJS.ProcessEnv): AgentFactory {
  if (!env.GEMINI_API_KEY || env.WHATSAPP_AGENT === "off") return () => undefined;
  // Mismos reintentos que el CLI: hasta 4 intentos ante 408, 429 y 5xx.
  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY, httpOptions: { retryOptions: { attempts: 4, initialDelay: 1, maxDelay: 8 } } });
  const model = env.GEMINI_MODEL || "gemini-3.8-flash";
  const fallback = env.GEMINI_FALLBACK_MODEL || undefined;
  const logs = env.AGENT_LOGS !== "off";
  return (shopId) =>
    ({ confirm, ...options }) =>
      new BookingAgent(ai, model, confirm, (line) => logs && console.info(`[agente] ${line}`), fallback, { ...options, shopId });
}

/** Datos de una barbería para el bot: lo de Ajustes; la por defecto, con las variables BARBERSHOP_* de respaldo. */
function shopFromProfile(env: NodeJS.ProcessEnv, shopId: string): () => Promise<BarbershopInfo> {
  return async () => {
    const fallback = shopId === (await defaultShopId().catch(() => null)) ? barbershopFromEnv(env) : { name: "la barbería", address: "", hours: "" };
    try {
      const p = await perfilPublico(shopId);
      return { name: p.name, logoUrl: p.logoUrl, address: p.address ?? fallback.address, hours: p.hoursText, mapsUrl: p.mapsUrl ?? fallback.mapsUrl };
    } catch {
      return fallback; // sin base de datos, el bot sigue respondiendo con lo de las variables
    }
  };
}

const fingerprint = (token: string) => createHash("sha256").update(token).digest("hex").slice(0, 12);

/** Simulador: líneas de mentira que "envían" al chat de /dev/whatsapp. */
export function simulatorLines(simFetch: typeof fetch, apiVersion = DEFAULT_API_VERSION): LineDirectory {
  const clients = new Map<string, WhatsAppClient>();
  const line = (shopId: string, phoneNumberId: string): Line => {
    let wa = clients.get(phoneNumberId);
    if (!wa) clients.set(phoneNumberId, (wa = createWhatsAppClient({ token: "simulator", phoneNumberId, apiVersion }, { fetch: simFetch, retries: 0 })));
    return { shopId, phoneNumberId, wa, key: `${shopId}|${phoneNumberId}` };
  };
  return {
    async byPhoneNumberId(id) {
      if (id === simulatorLine()) return line(await defaultShopId(), id);
      const slug = /^SIM-(.+)$/.exec(id)?.[1];
      const shop = slug ? await findShopBySlug(slug) : undefined;
      return shop && line(shop.id, id);
    },
    async byShop(shopId) {
      if (shopId === (await defaultShopId())) return line(shopId, simulatorLine());
      const shop = await findShopById(shopId);
      return shop && line(shop.id, simulatorLine(shop.slug));
    },
  };
}

/** Meta: los números de los dueños (base de datos) y el de las variables para la barbería por defecto. */
export function metaLines(env: NodeJS.ProcessEnv, fetchFn?: typeof fetch): LineDirectory {
  const apiVersion = env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION;
  const clients = new Map<string, WhatsAppClient>();
  const line = (shopId: string, phoneNumberId: string, token: string): Line => {
    const key = `${shopId}|${phoneNumberId}|${fingerprint(token)}`;
    let wa = clients.get(key);
    if (!wa) clients.set(key, (wa = createWhatsAppClient({ token, phoneNumberId, apiVersion }, fetchFn ? { fetch: fetchFn } : {})));
    return { shopId, phoneNumberId, wa, key };
  };
  onNumbersChanged(() => clients.clear());
  const envNumber = env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_TOKEN ? { id: env.WHATSAPP_PHONE_NUMBER_ID, token: env.WHATSAPP_TOKEN } : null;
  return {
    async byPhoneNumberId(id) {
      const n = await numberByPhoneId(id);
      if (n) return line(n.shopId, n.phoneNumberId, n.token);
      if (envNumber && id === envNumber.id) return line(await defaultShopId(), envNumber.id, envNumber.token);
      return undefined;
    },
    async byShop(shopId) {
      const n = await numberByShop(shopId);
      if (n) return line(n.shopId, n.phoneNumberId, n.token);
      if (envNumber && shopId === (await defaultShopId())) return line(shopId, envNumber.id, envNumber.token);
      return undefined;
    },
  };
}

export interface ShopRuntimes {
  onMessage: (msg: InboundMessage) => Promise<void>;
  onSessionBooked: (appointment: AppointmentView, shopId: string) => Promise<void>;
  onCharged: OnCharged;
  onClientChanged: (event: ClientChangedEvent, shopId: string) => Promise<void>;
  /** Simulador: "Limpiar" olvida todas las conversaciones de todas las barberías (o las de un cliente). */
  reset: () => void;
  forget: (waId: string) => void;
  agent: boolean;
}

/**
 * Un bot por línea (barbería + número), creado la primera vez que se usa. Cada uno con su sesión de
 * reserva, sus datos de Ajustes, su catálogo para el agente y su memoria de conversaciones.
 */
export function createShopRuntimes(options: {
  lines: LineDirectory;
  env: NodeJS.ProcessEnv;
  /** Si el mensaje no trae phone_number_id (pruebas viejas), a cuál número se asume que llegó. */
  defaultPhoneNumberId?: string;
  createAgent?: AgentFactory;
  allowTurn?: () => boolean;
  /** Topes por celular, barbería y SaaS (SEC-06). La demo no los usa: trae los suyos. */
  limits?: UsageLimits;
  log?: (line: string) => void;
}): ShopRuntimes {
  const { lines, env, limits } = options;
  const log = options.log ?? ((line: string) => console.info(line));
  const makeAgent = options.createAgent ?? agentFactoryFromEnv(env);
  const webUrl = env.PUBLIC_WEB_URL ?? "http://localhost:5173";
  const cache = new Map<string, { bot: (msg: InboundMessage) => Promise<void>; notify: (a: AppointmentView) => Promise<void>; assistant?: WhatsAppAssistant }>();
  onNumbersChanged(() => cache.clear());

  const runtime = (line: Line) => {
    let rt = cache.get(line.key);
    if (rt) return rt;
    const { shopId, wa } = line;
    const botDeps = {
      createClientLink: (phone: string) => crearEnlaceCliente(shopId, phone),
      log,
      createSession: (input: { clientPhone: string; clientName?: string | null }) => crearSesion(shopId, input),
      webUrl,
      shop: shopFromProfile(env, shopId),
      ...(env.WHATSAPP_SIMULATOR === "demo" ? {} : {
        renderStampCard,
        clientCard: (phone: string) => tarjetaDeCliente(shopId, phone),
        hasActiveStamps: () => haySellosActivos(shopId),
      }),
      ...(limits ? { allowLink: (phone: string) => limits.bookingLink(shopId, phone) } : {}),
    };
    const notify = createBookingNotifier({
      wa, shop: botDeps.shop, renderCard: renderBookingCard, clientCard: botDeps.clientCard,
      async eligibleRewards(id) {
        const offers = await promocionesDeCita(shopId, id);
        return offers.ok ? offers.data.map((p) => p.promotionId) : [];
      },
    });
    const createAgent = makeAgent(shopId);
    const assistant = createAgent
      ? createWhatsAppAssistant({
          wa,
          onBooked: notify,
          privacyUrl: `${webUrl.replace(/\/$/, "")}/privacidad.html`,
          sendBookingLink: createBookingLinkSender({ wa, ...botDeps }),
          findAppointment: (id) => findAppointment(shopId, id),
          catalog: async () => catalogForPrompt((await listarBarberosYServicios(shopId)).data),
          createAgent,
          ...(options.allowTurn ? { allowTurn: options.allowTurn } : {}),
          ...(limits
            ? { allowTurn: (from: string) => limits.agentTurn(shopId, fromWhatsAppId(from) ?? from), limitMessage: AGENT_LIMIT_TEXT }
            : {}),
        })
      : undefined;
    rt = { bot: createBot({ wa, assistant, ...botDeps }), notify, assistant };
    cache.set(line.key, rt);
    return rt;
  };

  return {
    agent: !!makeAgent("probe"),
    async onMessage(msg) {
      const phoneNumberId = msg.phoneNumberId ?? options.defaultPhoneNumberId;
      const line = phoneNumberId ? await lines.byPhoneNumberId(phoneNumberId) : undefined;
      if (!line) return log(`[whatsapp] mensaje para un número que no es de ninguna barbería (${phoneNumberId ?? "sin número"}): ignorado`);
      await runtime(line).bot(msg);
    },
    async onSessionBooked(appointment, shopId) {
      const line = await lines.byShop(shopId).catch(() => undefined);
      if (!line) return log(`[whatsapp] la barbería de la cita ${appointment.id} no tiene WhatsApp conectado: no se confirma por ahí`);
      await runtime(line).notify(appointment);
    },
    async onCharged({ phone, token }, shopId) {
      const line = await lines.byShop(shopId);
      if (!line) throw new Error("La barbería no tiene WhatsApp conectado.");
      await line.wa.sendCtaUrl({
        to: toWhatsAppId(phone),
        body: "¿Cómo te fue? Califica tu experiencia de 1 a 5 estrellas. El enlace es solo para ti y vence en 7 días.",
        buttonText: "Calificar",
        url: webUrl.replace(/\/$/, "") + "/calificar?t=" + token,
      });
    },
    async onClientChanged(event, shopId) {
      const { id, clientPhone } = event.appointment;
      try {
        const line = await lines.byShop(shopId);
        if (!line) return log(`[whatsapp] la barbería de la cita ${id} no tiene WhatsApp conectado: no se avisa el cambio`);
        const name = event.type === "move" ? (await shopFromProfile(env, shopId)()).name : "";
        // El enlace dura 24 h desde el pedido. Si Meta ya cerró la ventana, el cambio sigue guardado.
        await line.wa.sendText({ to: toWhatsAppId(clientPhone), body: clientChangeText(event, name) });
      } catch {
        log(`[whatsapp] no se pudo avisar el cambio de ${id} a ${maskPhone(clientPhone)}`);
      }
    },
    reset: () => cache.forEach((rt) => rt.assistant?.reset()),
    forget: (waId) => cache.forEach((rt) => rt.assistant?.forget(waId)),
  };
}

export function setupWhatsApp(port: number, env: NodeJS.ProcessEnv = process.env): WhatsAppSetup {
  // La demo nunca convive con el WhatsApp real: si hay Meta configurado, gana Meta.
  const demo = env.WHATSAPP_SIMULATOR === "demo" && !webhookConfigFromEnv(env);
  const simulatorOn = demo || (env.WHATSAPP_SIMULATOR === "true" && env.NODE_ENV !== "production");

  if (simulatorOn) {
    // Sin App Secret configurado, se inventa uno por arranque: solo lo conocen el simulador y el webhook.
    const config = webhookConfigFromEnv(env) ?? { verifyToken: "simulator", appSecret: randomBytes(32).toString("hex") };
    // "Limpiar" en el simulador también borra la memoria del agente, para que cada prueba empiece de cero.
    // En la demo solo se olvida al visitante que lo tocó (o al que se fue).
    let runtimes: ShopRuntimes | undefined;
    const sim = createWhatsAppSimulator({
      appSecret: config.appSecret,
      webhookUrl: `http://127.0.0.1:${port}/webhook/whatsapp`,
      onReset: () => runtimes?.reset(),
      onForget: (waId) => runtimes?.forget(waId),
      demo: demo ? {} : undefined,
    });
    // Demo: tope diario de turnos de Gemini para toda la demo (DEMO_AGENT_DAILY_TURNS, por defecto 300).
    const budget = demo ? createDailyBudget(Number(env.DEMO_AGENT_DAILY_TURNS) || 300) : undefined;
    runtimes = createShopRuntimes({
      lines: simulatorLines(sim.fetch, env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION),
      env,
      defaultPhoneNumberId: simulatorLine(),
      allowTurn: budget?.take,
      ...(demo ? {} : { limits: createUsageLimits(env) }),
    });
    if (demo) scheduleDemoCleanup((sql, params) => pool.query(sql, params));
    return {
      mode: demo ? "demo" : "simulator",
      agent: runtimes.agent,
      simulator: sim.router,
      webhook: createWhatsAppWebhook({ ...config, onMessage: runtimes.onMessage }),
      onSessionBooked: runtimes.onSessionBooked,
      onCharged: runtimes.onCharged,
      onClientChanged: runtimes.onClientChanged,
    };
  }

  // Meta: basta el webhook (verify token + App Secret). Los números salen de la base y, si están, de las variables.
  const config = webhookConfigFromEnv(env);
  if (!config) return { mode: "off", agent: false };
  const runtimes = createShopRuntimes({
    lines: metaLines(env),
    env,
    defaultPhoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || undefined,
    limits: createUsageLimits(env),
  });
  return {
    mode: "meta",
    agent: runtimes.agent,
    webhook: createWhatsAppWebhook({ ...config, onMessage: runtimes.onMessage }),
    onSessionBooked: runtimes.onSessionBooked,
    onCharged: runtimes.onCharged,
    onClientChanged: runtimes.onClientChanged,
  };
}
