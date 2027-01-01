// El bot de WhatsApp (tarea A4): qué responder a cada mensaje.
//
//   "hola", "menú"...        → saludo con 3 botones: Agendar cita · Ver ubicación · Mis citas
//                              ("hola" también a mitad de una conversación, salvo que haya un ✅/❌ pendiente)
//   "mándame el enlace"...   → enlace nuevo directo, sin pasar por Gemini (ej. el de la página vencida)
//   otro texto (A7)          → asistente con el agente de Gemini ("con Carlos mañana a las 4"),
//                              si está configurado; si no, el saludo
//   botones ✅ Sí / ❌ No     → confirmación que el asistente está esperando
//   botón "Agendar cita"     → crea una sesión (A1) y manda el enlace a la web de reservas
//   botón "Ver ubicación"    → dirección y horario
//   "Mis citas"              → enlace personal para ver, cancelar o mover citas
//   "ayuda" o botón antiguo  → cómo hablar con una persona
//   foto, audio, sticker...  → aviso + el saludo con botones
//
// No sabe nada de HTTP ni de Meta: recibe el mensaje ya interpretado (webhook, A3) y usa el cliente (A2).
// Todo lo que necesita se le pasa al crearlo, así las pruebas usan versiones falsas y no tocan la red.

import { asksForCard, cardText, optionalCardInfo, type ClientCard, type Stamps } from "./clientCard";
import type { WhatsAppAssistant } from "./assistant";
import type { WhatsAppClient } from "./client";
import type { InboundMessage } from "./inbound";
import { fromWhatsAppId, maskPhone } from "./phone";

export const BUTTONS = {
  book: { id: "book", title: "Agendar cita" },
  location: { id: "location", title: "Ver ubicación" },
  appointments: { id: "my_appointments", title: "Mis citas" },
} as const;

export interface BarbershopInfo {
  name: string;
  address: string;
  hours: string;
  mapsUrl?: string;
  logoUrl?: string | null;
}

/**
 * De dónde salen los datos de la barbería: un objeto fijo (pruebas) o una función que los lee
 * de la base cada vez (fase 5b: el dueño los cambia en Ajustes y el bot los usa sin reiniciar).
 */
export type ShopSource = BarbershopInfo | (() => Promise<BarbershopInfo>);

export const resolveShop = (source: ShopSource): Promise<BarbershopInfo> =>
  typeof source === "function" ? source() : Promise.resolve(source);

/** Datos de la barbería (ficticia). Se pueden cambiar por variables de entorno sin tocar código. */
export function barbershopFromEnv(env: NodeJS.ProcessEnv = process.env): BarbershopInfo {
  return {
    name: env.BARBERSHOP_NAME || "Filo Barber Club",
    address: env.BARBERSHOP_ADDRESS || "Calle 30 # 8-15, Getsemaní, Cartagena (dirección ficticia)",
    hours: env.BARBERSHOP_HOURS || "Martes a sábado, 9:00 a. m. a 7:00 p. m.",
    mapsUrl: env.BARBERSHOP_MAPS_URL || undefined,
  };
}

export interface BotDeps {
  createClientLink: (phone: string) => Promise<{ token: string }>;
  clientCard?: ClientCard;
  pendingRating?: (phone: string) => Promise<{ token: string } | undefined>;
  releaseRating?: (token: string) => Promise<void>;
  renderStampCard?: (p: Stamps, shop: BarbershopInfo, firstName: string | null) => Promise<Uint8Array>;
  hasActiveStamps?: () => Promise<boolean>;
  /** SEC-06: tope de enlaces por celular. Sin esto no hay tope (la demo tiene sus propios límites). */
  allowLink?: (phone: string) => Promise<boolean>;
  wa: Pick<WhatsAppClient, "sendText" | "sendButtons" | "sendCtaUrl"> & Partial<Pick<WhatsAppClient, "uploadMedia" | "sendImage">>;
  /** crearSesion de src/api/sessions.service.ts (A1). */
  createSession: (input: { clientPhone: string; clientName?: string | null }) => Promise<{ token: string; expiresAt: Date }>;
  /** Dirección pública de la web de reservas (PUBLIC_WEB_URL). */
  webUrl: string;
  shop: ShopSource;
  /** A7: el asistente con Gemini para el texto libre. Sin esto, todo texto recibe el saludo. */
  assistant?: Pick<WhatsAppAssistant, "hasPending" | "handleButton" | "handleText">;
  log?: (line: string) => void;
}

/** Saludos y pedidos de menú: muestran los botones en vez de ir al agente. */
const GREETING = /^(hola+|holi|buenas|buen d[ií]a|buenos d[ií]as|buenas tardes|buenas noches|hey|hi|hello|ey)[\s!.¡,]*$/i;
const MENU = /^(men[uú]|inicio|opciones|empezar)[\s!.]*$/i;
/** Pide un enlace ("mándame el link", "necesito un enlace nuevo para reservar"): se manda sin IA. */
const LINK_REQUEST = /\b(enlace|link|liga)\b/i;
const MY_APPOINTMENTS = /^(?:ver mis citas|mis citas|mis reservas|cancelar|cambiar|cancelar mi cita|cambiar mi cita|cambiar la hora|mover mi cita)$/;
const HELP = /^(?:ayuda|necesito ayuda|hablar con una persona)$/;
const HELP_TEXT = "Escríbenos tu pregunta aquí mismo y una persona del equipo te responde pronto 🙌\n\nSi quieres agendar, escribe *hola* y toca *Agendar cita*.";

const COLOMBIA_ONLY = "Por ahora solo podemos agendar desde números de Colombia 🇨🇴. Escríbenos aquí y te ayudamos.";
const DEFAULT_LINK_BODY = "Elige tu barbero, servicio y hora en el enlace 👇\n\nEl enlace es solo para ti y vence en 30 minutos.";

/** `quiet`: enlace que el cliente no pidió; si ya llegó al tope, no se le dice nada. */
export type BookingLinkSender = (to: string, profileName: string | null, body?: string, options?: { quiet?: boolean }) => Promise<void>;

export const LINK_LIMIT_TEXT = "Ya te mandé varios enlaces 🙂 Usa el último que recibiste; si ya venció, pide otro más tarde.";

type LinkDeps = Pick<BotDeps, "webUrl" | "shop" | "log" | "allowLink"> & { wa: Pick<WhatsAppClient, "sendText" | "sendCtaUrl"> };

/** Ambos enlaces consumen el mismo cupo por celular (SEC-06). */
async function phoneForLink(deps: LinkDeps, to: string, quiet = false) {
  const phone = fromWhatsAppId(to);
  if (!phone) {
    deps.log?.(`[bot] ${maskPhone(to)} no es un celular colombiano: no se crea enlace`);
    await deps.wa.sendText({ to, body: COLOMBIA_ONLY });
    return;
  }
  if (deps.allowLink && !(await deps.allowLink(phone))) {
    deps.log?.(`[bot] tope de enlaces para ${maskPhone(to)}`);
    if (!quiet) await deps.wa.sendText({ to, body: LINK_LIMIT_TEXT });
    return;
  }
  return phone;
}

function createClientLinkSender(deps: LinkDeps & Pick<BotDeps, "createClientLink">) {
  return async (to: string) => {
    try {
      const phone = await phoneForLink(deps, to);
      if (!phone) return;
      const { token } = await deps.createClientLink(phone);
      await deps.wa.sendCtaUrl({
        to,
        body: "Aquí puedes ver tus citas, cancelarlas o cambiar la hora 👇\n\nEl enlace es solo para ti y vence en 24 horas.",
        buttonText: "Ver mis citas",
        url: `${deps.webUrl.replace(/\/$/, "")}/mis-citas?t=${token}`,
        footer: (await resolveShop(deps.shop)).name,
      });
    } catch {
      deps.log?.(`[bot] no se pudo enviar el enlace de Mis citas a ${maskPhone(to)}`);
      await deps.wa.sendText({ to, body: "No pudimos enviarte el enlace de tus citas. Inténtalo más tarde." });
    }
  };
}

/**
 * Crea una sesión (A1) y manda el botón "Reservar cita" con el enlace a la web.
 * La usan el menú ("Agendar cita"), los pedidos de enlace y el asistente (A7).
 */
export function createBookingLinkSender(
  deps: LinkDeps & Pick<BotDeps, "createSession">,
): BookingLinkSender {
  const log = deps.log ?? ((line: string) => console.info(line));
  return async (to, profileName, body = DEFAULT_LINK_BODY, options = {}) => {
    const phone = await phoneForLink({ ...deps, log }, to, options.quiet);
    if (!phone) return;
    const { token } = await deps.createSession({ clientPhone: phone, clientName: profileName });
    log(`[bot] enlace de reserva para ${maskPhone(to)}`);
    await deps.wa.sendCtaUrl({
      to,
      body,
      buttonText: "Reservar cita",
      url: `${deps.webUrl.replace(/\/$/, "")}/reservar?t=${token}`,
      footer: (await resolveShop(deps.shop)).name,
    });
  };
}

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] || null;

export function ratingButton(to: string, webUrl: string, token: string) {
  return {
    to,
    body: "¿Cómo te fue? Califica tu experiencia de 1 a 5 estrellas. El enlace es solo para ti y vence en 7 días.",
    buttonText: "Calificar",
    url: webUrl.replace(/\/$/, "") + "/calificar?t=" + token,
  };
}

export function createBot(deps: BotDeps) {
  const log = deps.log ?? ((line: string) => console.info(line));
  const { wa } = deps;

  const greet = async (msg: InboundMessage, intro?: string) => {
    const hi = firstName(msg.profileName);
    const shop = await resolveShop(deps.shop);
    const stamps = deps.clientCard && deps.hasActiveStamps && await optionalCardInfo(deps.hasActiveStamps);
    return wa.sendButtons({
      to: msg.from,
      body:
        `${intro ? `${intro}\n\n` : ""}¡Hola${hi ? `, ${hi}` : ""}! 👋 Bienvenido a *${shop.name}*.\n\n¿En qué te podemos ayudar?` +
        (deps.assistant ? "\n\nTambién puedes escribirme, por ejemplo: _corte con Carlos el viernes a las 4_." : "") +
        (stamps ? "\n\nEscribe *sellos* para ver tu tarjeta." : ""),
      buttons: [BUTTONS.book, BUTTONS.location, BUTTONS.appointments],
    });
  };

  const sendLink = createBookingLinkSender({ ...deps, log });
  const sendClientLink = createClientLinkSender({ ...deps, log });
  const sendBookingLink = (msg: InboundMessage) => sendLink(msg.from, msg.profileName);

  async function respond(msg: InboundMessage): Promise<void> {
    if (msg.kind === "button") {
      if (deps.assistant && (await deps.assistant.handleButton(msg))) return; // ✅ / ❌ de una confirmación
      switch (msg.buttonId) {
        case BUTTONS.book.id:
          await sendBookingLink(msg);
          return;
        case BUTTONS.location.id: {
          const shop = await resolveShop(deps.shop);
          await wa.sendText({
            to: msg.from,
            body: `📍 *${shop.name}*\n${shop.address}\n\n🕘 ${shop.hours}${shop.mapsUrl ? `\n\nCómo llegar: ${shop.mapsUrl}` : ""}`,
            previewUrl: !!shop.mapsUrl,
          });
          return;
        }
        case BUTTONS.appointments.id:
          await sendClientLink(msg.from);
          return;
        case "help": // botón de los saludos anteriores
          await wa.sendText({ to: msg.from, body: HELP_TEXT });
          return;
        default:
          await greet(msg); // botón viejo o desconocido: volver al inicio
          return;
      }
    }
    if (msg.kind === "unsupported") {
      await greet(msg, "Por ahora solo entiendo mensajes de texto y los botones 🙂");
      return;
    }
    const text = (msg.text ?? "").trim();
    // Con un ✅/❌ pendiente, el texto es para el asistente (puede ser "sí", "no" o un cambio de idea).
    const pending = deps.assistant?.hasPending(msg.from) ?? false;
    if (!pending) {
      const command = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/^[¿¡]+|[\p{P}]+$/gu, "").trim().replace(/\s+/g, " ");
      if (MY_APPOINTMENTS.test(command)) return sendClientLink(msg.from);
      if (HELP.test(command)) {
        await wa.sendText({ to: msg.from, body: HELP_TEXT });
        return;
      }
    }
    if (!pending && deps.clientCard && asksForCard(text)) {
      const phone = fromWhatsAppId(msg.from);
      let body = COLOMBIA_ONLY;
      if (phone) {
        try {
          const [shop, card] = await Promise.all([resolveShop(deps.shop), deps.clientCard(phone)]);
          body = cardText(shop.name, card);
          const stamps = card.find((p) => p.kind === "stamps");
          if (stamps && deps.renderStampCard && wa.uploadMedia && wa.sendImage && body.length <= 1024) {
            try {
              const data = await deps.renderStampCard(stamps, shop, firstName(msg.profileName));
              const { mediaId } = await wa.uploadMedia({ data, mimeType: "image/png", filename: "sellos.png" });
              await wa.sendImage({ to: msg.from, mediaId, caption: body });
              return;
            } catch {
              log(`[bot] no se pudo enviar la tarjeta en imagen a ${maskPhone(msg.from)}, se envía el texto`);
            }
          }
        } catch {
          body = "No pudimos consultar tu tarjeta ahora. Intenta de nuevo más tarde.";
        }
      }
      await wa.sendText({ to: msg.from, body });
      return;
    }
    if (!pending && LINK_REQUEST.test(text)) {
      await sendBookingLink(msg);
      return;
    }
    const wantsMenu = MENU.test(text) || (GREETING.test(text) && !pending);
    if (!deps.assistant || wantsMenu) {
      await greet(msg);
      return;
    }
    await deps.assistant.handleText(msg); // texto libre → agente de Gemini (A7)
  }

  return async function onMessage(msg: InboundMessage): Promise<void> {
    await respond(msg);
    try {
      if (!deps.pendingRating || deps.assistant?.hasPending(msg.from)) return;
      const phone = fromWhatsAppId(msg.from);
      if (!phone) return;
      const link = await deps.pendingRating(phone);
      if (!link) return;
      try {
        await wa.sendCtaUrl(ratingButton(msg.from, deps.webUrl, link.token));
      } catch {
        await deps.releaseRating?.(link.token);
        log(`[bot] no se pudo enviar la calificación a ${maskPhone(msg.from)}`);
      }
    } catch {
      log(`[bot] no se pudo gestionar la calificación de ${maskPhone(msg.from)}`);
    }
  };
}
