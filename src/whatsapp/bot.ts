// El bot de WhatsApp (tarea A4): qué responder a cada mensaje.
//
//   cualquier texto          → saludo con 3 botones: Agendar cita · Ver ubicación · Necesito ayuda
//   botón "Agendar cita"     → crea una sesión (A1) y manda el enlace a la web de reservas
//   botón "Ver ubicación"    → dirección y horario
//   botón "Necesito ayuda"   → cómo hablar con una persona
//   foto, audio, sticker...  → aviso + el saludo con botones
//
// No sabe nada de HTTP ni de Meta: recibe el mensaje ya interpretado (webhook, A3) y usa el cliente (A2).
// Todo lo que necesita se le pasa al crearlo, así las pruebas usan versiones falsas y no tocan la red.
// Más adelante (A7) el texto libre ("con Carlos mañana a las 4") irá al agente de Gemini.

import type { WhatsAppClient } from "./client";
import type { InboundMessage } from "./inbound";
import { fromWhatsAppId, maskPhone } from "./phone";

export const BUTTONS = {
  book: { id: "book", title: "Agendar cita" },
  location: { id: "location", title: "Ver ubicación" },
  help: { id: "help", title: "Necesito ayuda" },
} as const;

export interface BarbershopInfo {
  name: string;
  address: string;
  hours: string;
  mapsUrl?: string;
}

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
  wa: Pick<WhatsAppClient, "sendText" | "sendButtons" | "sendCtaUrl">;
  /** crearSesion de src/api/sessions.service.ts (A1). */
  createSession: (input: { clientPhone: string; clientName?: string | null }) => Promise<{ token: string; expiresAt: Date }>;
  /** Dirección pública de la web de reservas (PUBLIC_WEB_URL). */
  webUrl: string;
  shop: BarbershopInfo;
  log?: (line: string) => void;
}

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] || null;

export function createBot(deps: BotDeps) {
  const log = deps.log ?? ((line: string) => console.info(line));
  const { wa, shop } = deps;

  const greet = (msg: InboundMessage, intro?: string) => {
    const hi = firstName(msg.profileName);
    return wa.sendButtons({
      to: msg.from,
      body: `${intro ? `${intro}\n\n` : ""}¡Hola${hi ? `, ${hi}` : ""}! 👋 Bienvenido a *${shop.name}*.\n\n¿En qué te podemos ayudar?`,
      buttons: [BUTTONS.book, BUTTONS.location, BUTTONS.help],
    });
  };

  const sendBookingLink = async (msg: InboundMessage) => {
    // Las sesiones guardan el celular colombiano (3xxxxxxxxx). Otros países, por ahora no.
    const phone = fromWhatsAppId(msg.from);
    if (!phone) {
      log(`[bot] ${maskPhone(msg.from)} no es un celular colombiano: no se crea sesión`);
      return wa.sendText({
        to: msg.from,
        body: "Por ahora solo podemos agendar desde números de Colombia 🇨🇴. Escríbenos aquí y te ayudamos.",
      });
    }
    const { token } = await deps.createSession({ clientPhone: phone, clientName: msg.profileName });
    log(`[bot] enlace de reserva para ${maskPhone(msg.from)}`);
    return wa.sendCtaUrl({
      to: msg.from,
      body: "Elige tu barbero, servicio y hora en el enlace 👇\n\nEl enlace es solo para ti y vence en 30 minutos.",
      buttonText: "Reservar cita",
      url: `${deps.webUrl.replace(/\/$/, "")}/reservar?t=${token}`,
      footer: shop.name,
    });
  };

  return async function onMessage(msg: InboundMessage): Promise<void> {
    if (msg.kind === "button") {
      switch (msg.buttonId) {
        case BUTTONS.book.id:
          await sendBookingLink(msg);
          return;
        case BUTTONS.location.id:
          await wa.sendText({
            to: msg.from,
            body: `📍 *${shop.name}*\n${shop.address}\n\n🕘 ${shop.hours}${shop.mapsUrl ? `\n\nCómo llegar: ${shop.mapsUrl}` : ""}`,
            previewUrl: !!shop.mapsUrl,
          });
          return;
        case BUTTONS.help.id:
          await wa.sendText({
            to: msg.from,
            body: "Escríbenos tu pregunta aquí mismo y una persona del equipo te responde pronto 🙌\n\nSi quieres agendar, escribe *hola* y toca *Agendar cita*.",
          });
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
    await greet(msg); // texto: por ahora siempre el saludo (A7: agente de Gemini para texto libre)
  };
}
