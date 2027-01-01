// Perfil de la barbería (fase 5b de PLAN-SAAS.md): nombre, dirección, contacto, redes, horario en
// palabras y tema de colores. Lo editan los dueños en Ajustes; lo leen la web de reservas y el bot.

import { describirSemana } from "./booking.service";
import type { PublicShop, ShopProfileResponse, UpdateShopProfileBody } from "./contract";
import { listBarbers, listHours, type HoursRange } from "./db";
import { findShopProfile, updateShopProfile } from "./shops";

/**
 * Horario de la barbería armado con el de sus barberos activos: por cada día, desde el primero
 * que abre hasta el último que cierra. "Martes a sábado de 9:00 a 19:00".
 */
export async function horarioEnPalabras(shopId: string): Promise<string> {
  const [barbers, hours] = await Promise.all([listBarbers(shopId), listHours(shopId)]);
  const active = new Set(barbers.map((b) => b.id));
  const byDay = new Map<number, Pick<HoursRange, "weekday" | "startMin" | "endMin">>();
  for (const h of hours.filter((x) => active.has(x.barberId))) {
    const cur = byDay.get(h.weekday);
    byDay.set(h.weekday, {
      weekday: h.weekday,
      startMin: Math.min(cur?.startMin ?? h.startMin, h.startMin),
      endMin: Math.max(cur?.endMin ?? h.endMin, h.endMin),
    });
  }
  if (byDay.size === 0) return "Pronto publicamos el horario.";
  const text = describirSemana([...byDay.values()]);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export async function perfilPanel(shopId: string): Promise<ShopProfileResponse> {
  const row = (await findShopProfile(shopId))!;
  return { ...row, hoursText: row.hoursNote ?? (await horarioEnPalabras(shopId)) };
}

/** Lo que ve cualquiera (web de reservas, bot): sin el texto crudo del horario. */
export async function perfilPublico(shopId: string): Promise<PublicShop> {
  const { askRating: _ask, hoursNote: _hoursNote, clientChangeCutoffMin: _cutoff, ...rest } = await perfilPanel(shopId);
  return rest;
}

export async function actualizarPerfil(shopId: string, input: UpdateShopProfileBody): Promise<ShopProfileResponse> {
  await updateShopProfile(shopId, input);
  return perfilPanel(shopId);
}
