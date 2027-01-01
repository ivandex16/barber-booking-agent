import { randomBytes } from "node:crypto";
import { auditClientChange } from "./audit";
import {
  activeAppointmentError, cancelLocked, horarioOcupado, isExclusionViolation, toView, validarHorario,
  type AppointmentView, type ErrorCode, type Result,
} from "./booking.service";
import type { ClientAppointment, ClientCancelResponse, ClientLinkResponse, ClientMoveResponse } from "./contract";
import { appointmentsByPhone, lockAppointment, pool, withShop, type Appointment, type Db } from "./db";
import { notify, prepareClientChange } from "./notifications.service";
import { guardarOferta } from "./promotions.service";
import { ERASED_PHONE } from "./retention";
import { FALLBACK_CLIENT_NAME } from "./sessions.service";

export const CLIENT_LINK_TTL_H = 24;

export async function crearEnlaceCliente(shopId: string, clientPhone: string, now = new Date()) {
  if (clientPhone === ERASED_PHONE) throw new Error("Ese celular está reservado para citas anonimizadas.");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + CLIENT_LINK_TTL_H * 3_600_000);
  await withShop(shopId, (db) => db.query(
    `INSERT INTO client_links (token, shop_id, client_phone, expires_at, created_at) VALUES ($1,$2,$3,$4,$5)`,
    [token, shopId, clientPhone, expiresAt, now],
  ));
  return { token, expiresAt };
}

type Link = ClientLinkResponse["shop"] & {
  phone: string; expires: Date; cutoff: number; clientName: string | null;
};
const missing = { ok: false, code: "NOT_FOUND", message: "Ese enlace no existe." } as const;

// Antes de RLS solo se consulta la barbería, igual que en sessionShop.
async function linkShop(token: string): Promise<string | undefined> {
  const { rows } = await pool.query("SELECT shop_id FROM client_links WHERE token = $1", [token]);
  return rows[0]?.shop_id;
}

async function readLink(db: Db, token: string, now: Date): Promise<Result<Link>> {
  const { rows: [link] } = await db.query<Link>(
    `SELECT l.client_phone AS phone, l.expires_at AS expires, s.client_change_cutoff_min AS cutoff,
            s.slug, s.name, s.address, s.theme, c.name AS "clientName"
     FROM client_links l JOIN shops s ON s.id = l.shop_id
     LEFT JOIN clients c ON c.shop_id = l.shop_id AND c.phone = l.client_phone
     WHERE l.token = $1`, [token],
  );
  if (!link || link.phone === ERASED_PHONE) return missing;
  if (link.expires <= now) return {
    ok: false, code: "CLIENT_LINK_EXPIRED", message: "El enlace venció. Escribe *mis citas* por WhatsApp para pedir otro.",
  };
  return { ok: true, data: link };
}

const knownName = (name: string | null) => name === FALLBACK_CLIENT_NAME ? null : name?.trim() || null;
const canChange = (start: Date, now: Date, cutoff: number) => start.getTime() - now.getTime() > cutoff * 60_000;

function clientView(a: Appointment, now: Date, cutoff: number): ClientAppointment {
  const { id, barber, barberPhotoUrl, service, priceCOP, start, end } = toView(a, null);
  return { id, code: id, barber, barberId: a.barberId, barberPhotoUrl, service, serviceId: a.serviceId,
    priceCOP, start, end, canChange: canChange(a.start, now, cutoff) };
}

export async function verCitasDelCliente(token: string, now = new Date()): Promise<Result<ClientLinkResponse>> {
  const shopId = await linkShop(token);
  if (!shopId) return missing;
  return withShop(shopId, async (db) => {
    const link = await readLink(db, token, now);
    if (!link.ok) return link;
    const { phone, clientName, cutoff, slug, name, address, theme } = link.data;
    const list = await appointmentsByPhone(shopId, phone, { db, now });
    return { ok: true, data: {
      shop: { slug, name, address, theme }, clientName: knownName(clientName),
      appointments: list.map((a) => clientView(a, now, cutoff)),
    } };
  });
}

// El teléfono viaja solo al gancho interno, nunca en data (la respuesta HTTP).
export type ClientChangedEvent = { type: "cancel" | "move"; appointment: AppointmentView; previousStart: string };
type ChangeResult = { ok: false; code: ErrorCode; message: string }
  | { ok: true; data: ClientCancelResponse | ClientMoveResponse; event: ClientChangedEvent; shopId: string };

async function change(token: string, id: string, now: Date, start?: string): Promise<ChangeResult> {
  const shopId = await linkShop(token);
  if (!shopId) return missing;
  const clientChangeAudience = await prepareClientChange(shopId);
  try {
    const result = await withShop<ChangeResult>(shopId, async (db) => {
      const link = await readLink(db, token, now);
      if (!link.ok) return link;
      const { phone, cutoff } = link.data;
      const a = await lockAppointment(db, shopId, id);
      if (!a || a.clientPhone !== phone) return { ok: false, code: "NOT_FOUND", message: "No encontramos esa cita." };
      const invalid = activeAppointmentError(a);
      if (invalid) return invalid;
      if (!canChange(a.start, now, cutoff)) return {
        ok: false, code: "CHANGE_CUTOFF", message: "Ya no se puede cambiar por aquí. Escríbenos por WhatsApp.",
      };
      const audience = clientChangeAudience(a.barberId);
      const notice = { appointmentId: id, barberId: a.barberId, barberName: a.barberName,
        clientName: knownName(a.clientName), start: a.start };
      const previousStart = toView(a, phone).start;
      if (start === undefined) {
        const cancelled = await cancelLocked(db, shopId, a);
        await notify(db, shopId, { ...notice, kind: "appointment.client_cancelled" }, audience);
        return { ok: true, shopId, data: { id, status: "cancelled" },
          event: { type: "cancel", appointment: toView(cancelled, phone), previousStart } };
      }
      const slot = await validarHorario(shopId, { barberId: a.barberId, serviceId: a.serviceId, start }, now, db, id);
      if (!slot.ok) return slot;
      const moved = { ...a, ...slot.data };
      // Si ya no aplica ninguna promoción, guardarOferta devuelve null sin escribir.
      await db.query(
        `UPDATE appointments SET start_at = $3, end_at = $4, offered_promotion_id = NULL,
           offered_promotion_summary = NULL, offered_discount_cop = NULL WHERE shop_id = $1 AND id = $2`,
        [shopId, id, moved.start, moved.end],
      );
      const offer = await guardarOferta(db, shopId, id);
      await notify(db, shopId, { ...notice, kind: "appointment.client_moved", newStart: moved.start }, audience);
      return { ok: true, shopId, data: { ...clientView(moved, now, cutoff), offer },
        event: { type: "move", appointment: { ...toView(moved, phone), offer }, previousStart } };
    });
    if (result.ok) await auditClientChange(shopId, id, result.event.appointment.clientPhone, result.event.type);
    return result;
  } catch (err) {
    if (isExclusionViolation(err)) return horarioOcupado();
    throw err;
  }
}

export function cancelarCitaCliente(token: string, appointmentId: string, now = new Date()) {
  return change(token, appointmentId, now);
}

export function moverCitaCliente(token: string, appointmentId: string, start: string, now = new Date()) {
  return change(token, appointmentId, now, start);
}
