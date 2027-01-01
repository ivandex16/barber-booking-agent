// Confirmación por WhatsApp cuando el cliente reserva desde la web (tarea A5 de PLAN-WHATSAPP.md).
//
// Flujo: la web hace POST /sessions/:token/appointments → la API guarda la cita y responde 201 →
// DESPUÉS, sin hacer esperar a la web, se manda este mensaje al celular de la sesión.
//
// A6: si hay generador de tarjeta (card.ts), el mensaje es la tarjeta "CITA AGENDADA" en PNG con el
// texto como pie de foto. Si la tarjeta falla (render, subida o envío), se manda el texto solo.
//
// Reglas:
//   - si el envío falla, la cita NO se cae: ya está guardada; solo se registra el error;
//   - es un mensaje de texto libre (no plantilla) porque el cliente nos escribió hace menos de 30 min
//     (lo que dura la sesión): estamos dentro de la ventana de 24 h de WhatsApp.

import type { AppointmentView } from "../api/booking.service";
import type { ClientChangedEvent } from "../api/client-links.service";
import { FALLBACK_CLIENT_NAME } from "../api/sessions.service";
import { weekdayOf } from "../api/time";
import { resolveShop, type BarbershopInfo, type ShopSource } from "./bot";
import { hasReward, optionalCardInfo, type ClientCard } from "./clientCard";
import type { WhatsAppClient } from "./client";
import { maskPhone, toWhatsAppId } from "./phone";

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** "2026-12-15T10:00:00-05:00" → "Martes 15 de diciembre". La fecha ya viene en hora de Bogotá. */
export function formatDay(bogotaDateTime: string): string {
  const date = bogotaDateTime.slice(0, 10);
  const [, month, day] = date.split("-").map(Number);
  const weekday = WEEKDAYS[weekdayOf(date)]!;
  return `${weekday[0]!.toUpperCase()}${weekday.slice(1)} ${day} de ${MONTHS[month! - 1]}`;
}

/** "2026-12-15T14:30:00-05:00" → "2:30 p. m." (formato colombiano). */
export function formatTime(bogotaDateTime: string): string {
  const [h, m] = bogotaDateTime.slice(11, 16).split(":").map(Number);
  const suffix = h! < 12 ? "a. m." : "p. m.";
  const h12 = h! % 12 === 0 ? 12 : h! % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** 25000 → "$25.000" (igual que la web). Sin Intl para no depender de los datos de idioma de Node. */
export function formatCop(value: number): string {
  return "$" + String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** El texto que recibe el cliente. Usa *negrita* de WhatsApp. */
export function confirmationText(appt: AppointmentView, shop: BarbershopInfo, stampLine?: string): string {
  const name = appt.clientName === FALLBACK_CLIENT_NAME ? null : appt.clientName.trim().split(/\s+/)[0];
  return [
    `✅ *¡Listo${name ? `, ${name}` : ""}!* Tu cita quedó agendada.`,
    "",
    `✂️ *${appt.service}* con ${appt.barber}`,
    `📅 ${formatDay(appt.start)}`,
    `🕐 ${formatTime(appt.start)} – ${formatTime(appt.end)}`,
    `💵 ${formatCop(appt.priceCOP)}`,
    `📍 ${shop.name} · ${shop.address}`,
    ...(stampLine ? [stampLine] : []),
    "",
    `Código de tu cita: *${appt.id}*`,
    "¿Necesitas cambiarla o cancelarla? Escribe *mis citas*.",
  ].join("\n");
}

export function clientChangeText({ type, appointment: appt, previousStart }: ClientChangedEvent, shopName: string): string {
  const details = [
    `✂️ *${appt.service}* con ${appt.barber}`,
    `📅 ${formatDay(appt.start)}`,
    `🕐 ${formatTime(appt.start)} – ${formatTime(appt.end)}`,
  ];
  if (type === "cancel") {
    return ["❌ Tu cita quedó cancelada.", "", ...details, "", "Si quieres otra, escribe *hola* y toca *Agendar cita*."].join("\n");
  }
  return [
    "🔄 *¡Listo!* Cambiamos tu cita.",
    "",
    ...details,
    `Antes: ${formatDay(previousStart)}, ${formatTime(previousStart)}`,
    `📍 ${shopName}`,
    "",
    `Código de tu cita: *${appt.id}*`,
  ].join("\n");
}

export interface BookingNotifierDeps {
  clientCard?: ClientCard;
  eligibleRewards?: (appointmentId: string) => Promise<string[]>;
  wa: Pick<WhatsAppClient, "sendText"> & Partial<Pick<WhatsAppClient, "uploadMedia" | "sendImage">>;
  shop: ShopSource;
  /** renderBookingCard de card.ts. Sin esto (o sin uploadMedia/sendImage) se manda solo texto. */
  renderCard?: (appt: AppointmentView, shop: BarbershopInfo) => Promise<Uint8Array>;
  log?: (line: string) => void;
}

/**
 * Devuelve la función que la API llama después de cada reserva hecha con un enlace de WhatsApp.
 * Nunca lanza: un fallo de WhatsApp no debe parecer un fallo de la reserva.
 */
export function createBookingNotifier(deps: BookingNotifierDeps) {
  const log = deps.log ?? ((line: string) => console.log(line));
  return async function onSessionBooked(appt: AppointmentView): Promise<void> {
    const to = toWhatsAppId(appt.clientPhone);
    const shop = await resolveShop(deps.shop).catch(() => undefined);
    if (!shop) return log(`[whatsapp] no se pudieron leer los datos de la barbería para ${appt.id}`);
    const { clientCard, eligibleRewards } = deps;
    const stampLine = clientCard && await optionalCardInfo(async () => {
      const stamps = (await clientCard(appt.clientPhone)).filter((p) => p.kind === "stamps");
      const first = stamps[0];
      if (!first) return;
      const rewards = stamps.filter(hasReward);
      if (rewards.length) {
        // El servicio, la fecha o los topes pueden impedir el canje en esta cita.
        const ids = await eligibleRewards?.(appt.id);
        if (!ids || rewards.some((p) => ids.includes(p.promotionId))) return "🎟️ En esta visita puedes usar tu premio.";
      }
      return `🎟️ Llevas ${first.stamps} de ${first.needed} sellos.`;
    });
    const text = confirmationText(appt, shop, stampLine);
    const { uploadMedia, sendImage } = deps.wa;

    if (deps.renderCard && uploadMedia && sendImage) {
      try {
        const png = await deps.renderCard(appt, shop);
        const { mediaId } = await uploadMedia({ data: png, mimeType: "image/png", filename: `cita-${appt.id}.png` });
        await sendImage({ to, mediaId, caption: text });
        log(`[whatsapp] tarjeta de ${appt.id} enviada a ${maskPhone(to)}`);
        return;
      } catch (err) {
        log(`[whatsapp] la tarjeta de ${appt.id} falló, se manda solo texto: ${(err as Error).message}`);
      }
    }

    try {
      await deps.wa.sendText({ to, body: text });
      log(`[whatsapp] confirmación de ${appt.id} enviada a ${maskPhone(to)}`);
    } catch (err) {
      log(`[whatsapp] no se pudo enviar la confirmación de ${appt.id} a ${maskPhone(to)}: ${(err as Error).message}`);
    }
  };
}
