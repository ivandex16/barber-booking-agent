import { pool, withShop, type Db } from "./db";
import { formatPesos, type NotificationKind, type NotificationsResponse, type Promotion, type ReadNotificationsBody } from "./contract";
import type { Permission, Role } from "./permissions";
import { TIME_ZONE, todayInBogota } from "./time";

export type Actor = { id: string; name: string; role: Role };
type Member = { id: string; role: Role; permissions: Permission[] };

function recipients(team: Member[], kind: NotificationKind, actor: Actor) {
  return team.filter((member) => {
    if (member.id === actor.id || member.role === "barber") return false;
    if (kind === "no_show.report") return member.role === "owner" || member.permissions.includes("appointments.no_show");
    if (kind.startsWith("promotions.")) return member.role === "staff";
    if (kind.startsWith("promotion.")) return member.role === "staff" || actor.role !== "owner";
    return member.role === "owner" && actor.role !== "owner";
  }).map((member) => member.id);
}

// Antes de withShop: app_user no puede consultar el equipo. Se conserva la audiencia de ese momento.
export async function prepareNotice(shopId: string, actor: Actor | undefined, kind: NotificationKind) {
  if (!actor || (actor.role === "owner" && (kind.startsWith("charge.") || kind === "barber.day_off"))) return;
  const { rows } = await pool.query<Member>(
    "SELECT owner_id AS id, role, permissions FROM shop_members WHERE shop_id = $1", [shopId],
  );
  const ids = recipients(rows, kind, actor);
  if (ids.length) return { actor, ids };
}

export type Audience = { actor: Actor | null; ids: string[] } | undefined;

// Consultamos el equipo antes de withShop y elegimos al barbero al bloquear la cita.
export async function prepareClientChange(shopId: string) {
  const { rows } = await pool.query<Member & { barber_id: string | null }>(
    "SELECT owner_id AS id, role, permissions, barber_id FROM shop_members WHERE shop_id = $1", [shopId],
  );
  return function clientChangeAudience(barberId: string): Audience {
    const ids = rows.filter((m) => {
      if (m.role === "barber") return m.barber_id === barberId;
      return m.role === "owner" || m.permissions.includes("appointments.create") || m.permissions.includes("appointments.cancel");
    }).map((m) => m.id);
    return { actor: null, ids };
  };
}

export async function preparePanelCancellation(shopId: string, actor: Actor) {
  const { rows } = await pool.query<{ id: string; barber_id: string }>(
    "SELECT owner_id AS id, barber_id FROM shop_members WHERE shop_id = $1 AND role = 'barber'", [shopId],
  );
  return (barberId: string): Audience => ({
    actor, ids: rows.filter((m) => m.barber_id === barberId).map((m) => m.id),
  });
}

export async function prepareBooked(shopId: string, barberId: string) {
  const { rows } = await pool.query<{ id: string }>(
    "SELECT owner_id AS id FROM shop_members WHERE shop_id = $1 AND role = 'barber' AND barber_id = $2",
    [shopId, barberId],
  );
  return { actor: null, ids: rows.map((m) => m.id) };
}

export async function prepareLowRating(shopId: string): Promise<Audience> {
  const { rows } = await pool.query<Member>(
    "SELECT owner_id AS id, role, permissions FROM shop_members WHERE shop_id = $1", [shopId],
  );
  const ids = rows.filter((m) => m.role === "owner" || (m.role === "staff" && m.permissions.includes("ratings.view")))
    .map((m) => m.id);
  return { actor: null, ids };
}

type Event =
  | { kind: "appointment.booked" | "appointment.cancelled"; appointmentId: string; barberId: string; clientName: string | null; service: string; start: Date }
  | { kind: "rating.low"; appointmentId: string; barberId: string; barberName: string; clientName: string; service: string; stars: number }
  | ({ appointmentId: string; barberId: string; barberName: string; clientName: string | null; start: Date } &
     ({ kind: "appointment.client_cancelled" } | { kind: "appointment.client_moved"; newStart: Date }))
  | { kind: "promotion.activated" | "promotion.paused" | "promotion.off" | "promotion.updated"; promotion: Promotion }
  | { kind: "promotion.deleted"; promotionName: string }
  | { kind: "promotions.enabled" | "promotions.disabled" }
  | { kind: "no_show.report"; appointmentId: string; barberName: string; start: Date }
  | { kind: "charge.manual"; appointmentId: string; service: string; amount: number; price: number; reason: string }
  | { kind: "charge.void"; appointmentId: string; service: string; total: number; chargedAt: Date }
  | { kind: "barber.day_off"; barberId: string; barberName: string; count: number };

const hour = new Intl.DateTimeFormat("es-CO", { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true });
const day = new Intl.DateTimeFormat("es-CO", { timeZone: TIME_ZONE, day: "numeric", month: "short" });
const percent = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

const when = (date: Date) => `${day.format(date).replace(" de ", " ")}, ${hour.format(date)}`;

function message(e: Event, name: string): string {
  switch (e.kind) {
    case "appointment.booked":
      return `Nueva cita: ${e.clientName || "Un cliente"} · ${e.service} · ${when(e.start)}`;
    case "appointment.cancelled":
      return `${name} canceló la cita de ${e.clientName || "Un cliente"} · ${e.service} · ${when(e.start)}`;
    case "rating.low":
      return `${e.clientName || "Un cliente"} calificó con ${e.stars} ${e.stars === 1 ? "estrella" : "estrellas"} su ${e.service.toLowerCase()} con ${e.barberName}.`;
    case "appointment.client_cancelled":
      return `${e.clientName || "Un cliente"} canceló su cita del ${when(e.start)}, con ${e.barberName}.`;
    case "appointment.client_moved":
      return `${e.clientName || "Un cliente"} cambió su cita con ${e.barberName}: del ${when(e.start)}, al ${when(e.newStart)}`;
    case "promotion.activated": return `${name} activó la promoción ${e.promotion.name} · ${e.promotion.summary}`;
    case "promotion.paused": return `${name} pausó la promoción ${e.promotion.name}.`;
    case "promotion.off": return `${name} apagó la promoción ${e.promotion.name}.`;
    case "promotion.updated": return `${name} cambió las condiciones de ${e.promotion.name}: ${e.promotion.summary}`;
    case "promotion.deleted": return `${name} eliminó la promoción ${e.promotionName}.`;
    case "promotions.enabled": return `${name} encendió «Usar promociones». La hoja de cobro vuelve a sugerir descuentos.`;
    case "promotions.disabled": return `${name} apagó «Usar promociones». La hoja de cobro ya no sugiere descuentos.`;
    case "no_show.report": return `${e.barberName} avisa que un cliente no vino (${hour.format(e.start)}).`;
    case "charge.manual":
      return `${name} dio un descuento puntual de ${formatPesos(e.amount)} (${percent.format(100 * e.amount / e.price)} %) en ${e.service}. Motivo: ${e.reason}`;
    case "charge.void": return `${name} anuló un cobro de ${formatPesos(e.total)} (${e.service}, ${day.format(e.chargedAt)}).`;
    case "barber.day_off":
      return `${name} marcó que ${e.barberName} faltó hoy. ${e.count === 1 ? "1 cita quedó" : e.count + " citas quedaron"} dentro de la ausencia.`;
  }
}

export async function notify(db: Db, shopId: string, event: Event, audience: Audience) {
  if (!audience?.ids.length) return;
  const chars = Array.from(message(event, audience.actor?.name ?? ""));
  const text = chars.length > 300 ? chars.slice(0, 299).join("") + "…" : chars.join("");
  await db.query(
    `WITH notice AS (
       INSERT INTO notifications (shop_id, kind, actor_id, text, appointment_id, promotion_id, barber_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING shop_id, id
     )
     INSERT INTO notification_recipients (shop_id, notification_id, owner_id)
     SELECT shop_id, id, unnest($8::uuid[]) FROM notice`,
    [shopId, event.kind, audience.actor?.id ?? null, text, "appointmentId" in event ? event.appointmentId : null,
      "promotion" in event ? event.promotion.id : null, "barberId" in event ? event.barberId : null, audience.ids],
  );
}

const inbox = `FROM notification_recipients r JOIN notifications n
  ON n.shop_id = r.shop_id AND n.id = r.notification_id`;
// Una cuenta puede volver a la barbería con otro rol o vinculada a otra ficha.
const addressed = (ratings: boolean) => `r.shop_id = $1 AND r.owner_id = $2
  AND (${ratings} OR n.kind <> 'rating.low')
  AND ($3::text IS NULL OR (n.barber_id = $3 AND n.kind IN (
    'appointment.client_cancelled', 'appointment.client_moved', 'appointment.booked', 'appointment.cancelled'
  )))`;
const recipient = (ratings: boolean) => `WHERE ${addressed(ratings)} AND n.created_at >= now() - interval '30 days'`;

export function listNotifications(shopId: string, ownerId: string, barberId?: string, ratings = false): Promise<NotificationsResponse> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<{
      id: string; kind: NotificationKind; text: string; created_at: Date; read_at: Date | null; unread: number;
      appointment_id: string | null; start_at: Date | null; promotion_id: string | null; barber_id: string | null;
    }>(
      `SELECT n.id, n.kind, n.text, n.created_at, r.read_at, n.appointment_id, a.start_at, n.promotion_id, n.barber_id,
              (count(*) FILTER (WHERE r.read_at IS NULL) OVER ())::int AS unread
       ${inbox} LEFT JOIN appointments a ON a.shop_id = n.shop_id AND a.id = n.appointment_id
       ${recipient(ratings)} ORDER BY n.created_at DESC, n.id DESC LIMIT 100`, [shopId, ownerId, barberId],
    );
    return {
      unread: rows[0]?.unread ?? 0,
      notifications: rows.map((r) => ({
        id: r.id, kind: r.kind, text: r.text, createdAt: r.created_at.toISOString(), readAt: r.read_at?.toISOString() ?? null,
        ...(r.appointment_id && { appointmentId: r.appointment_id }),
        ...(r.start_at && { appointmentDate: todayInBogota(r.start_at) }),
        ...(r.promotion_id && { promotionId: r.promotion_id }),
        ...(r.barber_id && { barberId: r.barber_id }),
      })),
    };
  });
}

export function readNotifications(shopId: string, ownerId: string, body: ReadNotificationsBody, barberId?: string, ratings = false) {
  return withShop(shopId, async (db) => {
    await db.query(
      `UPDATE notification_recipients r SET read_at = now()
       FROM notifications n
       WHERE n.shop_id = r.shop_id AND n.id = r.notification_id AND ${addressed(ratings)} AND r.read_at IS NULL
         AND ($4::uuid[] IS NULL OR r.notification_id = ANY($4))`,
      [shopId, ownerId, barberId, "ids" in body ? body.ids : null],
    );
    const { rows } = await db.query<{ unread: number }>(
      `SELECT count(*)::int AS unread ${inbox} ${recipient(ratings)} AND r.read_at IS NULL`, [shopId, ownerId, barberId],
    );
    return rows[0]!;
  });
}
