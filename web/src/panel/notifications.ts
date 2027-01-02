import type { NotificationsResponse, OwnerResponse, PanelAppointment } from "../../../src/api/contract";
import { can } from "./permissions";
import { barberDay } from "./myAppointments";
import { addDays, clockLabelWithPeriod, dayNumber, monthLabel, nowMinutesInBogota, todayInBogota } from "../dates";

export type Notice = NotificationsResponse["notifications"][number];
export type NoticeSnapshot = { fresh: string[]; older: string[] };

export function noticeSnapshot(notices: Notice[]): NoticeSnapshot {
  const snapshot: NoticeSnapshot = { fresh: [], older: [] };
  for (const notice of notices) {
    const group = notice.readAt ? snapshot.older : snapshot.fresh;
    group.push(notice.id);
  }
  return snapshot;
}

export function idsToMarkOnClose(snapshot: NoticeSnapshot, notices: Notice[]) {
  const unread = new Set(notices.filter((notice) => !notice.readAt).map((notice) => notice.id));
  return snapshot.fresh.filter((id) => unread.has(id));
}

type Shop = Pick<OwnerResponse["shops"][number], "slug" | "role" | "promotionsEnabled">;

const titles: Record<Notice["kind"], string> = {
  "appointment.booked": "Cita nueva",
  "appointment.cancelled": "Cita cancelada",
  "rating.low": "Calificación baja",
  "appointment.client_cancelled": "Cita cancelada",
  "appointment.client_moved": "Cita cambiada",
  "promotion.activated": "Promoción activada",
  "promotion.paused": "Promoción pausada",
  "promotion.off": "Promoción apagada",
  "promotion.deleted": "Promoción eliminada",
  "promotion.updated": "Promoción editada",
  "promotions.enabled": "Promociones encendidas",
  "promotions.disabled": "Promociones apagadas",
  "no_show.report": "Cliente no vino",
  "charge.manual": "Descuento puntual",
  "charge.void": "Cobro anulado",
  "barber.day_off": "Ausencia registrada",
};

export const noticeTitle = (kind: Notice["kind"]) => titles[kind];

export type NoticeHistory = { scope: string; ids: ReadonlySet<string> };

// La API ya los entrega del más reciente al más antiguo.
export function newNotices(previous: NoticeHistory | undefined, scope: string, notices: Notice[]) {
  const seen = previous?.scope === scope ? previous.ids : undefined;
  const fresh = seen ? notices.filter((n) => !n.readAt && !seen.has(n.id)) : [];
  const ids = new Set(seen);
  for (const notice of notices) ids.add(notice.id);
  return { fresh, history: { scope, ids } };
}

export const badgeLabel = (unread: number) => unread > 9 ? "9+" : unread > 0 ? String(unread) : "";

export function noticeTime(createdAt: string, now: Date) {
  const instant = new Date(createdAt);
  const date = todayInBogota(instant);
  const today = todayInBogota(now);
  const year = date.slice(0, 4) === today.slice(0, 4) ? "" : " " + date.slice(0, 4);
  const day = date === today ? "Hoy" : date === addDays(today, -1) ? "Ayer"
    : `${dayNumber(date)} ${monthLabel(date).slice(0, 3)}${year}`;
  return `${day}, ${clockLabelWithPeriod(nowMinutesInBogota(instant))}`;
}

// El aviso solo identifica la cita. Buscamos su ficha al tocarlo, nunca al listar los avisos.
export async function ratingTarget(
  notice: Pick<Notice, "appointmentId" | "appointmentDate">,
  shop: Pick<OwnerResponse["shops"][number], "slug" | "role" | "permissions">,
  agenda: (slug: string, from: string, to: string) => Promise<{ appointments: Pick<PanelAppointment, "id" | "clientId">[] }>,
) {
  const { appointmentId, appointmentDate } = notice;
  const { slug } = shop;
  if (appointmentId && appointmentDate && can(shop, "clients.manage")) {
    const day = await agenda(slug, appointmentDate, appointmentDate).catch(() => undefined);
    const clientId = day?.appointments.find((a) => a.id === appointmentId)?.clientId;
    if (clientId) return { to: "/panel/$slug/clientes/$clientId", params: { slug, clientId } } as const;
  }
  return { to: "/panel/$slug/inicio", params: { slug } } as const;
}

export function noticeTarget(notice: Partial<Pick<Notice, "kind" | "appointmentId" | "appointmentDate" | "promotionId" | "barberId">>, shop: Shop, now?: Date) {
  const params = { slug: shop.slug };
  const barberOnly = notice.kind === "appointment.booked" || notice.kind === "appointment.cancelled";
  if (shop.role === "barber") {
    if (!barberOnly && notice.kind !== "appointment.client_cancelled" && notice.kind !== "appointment.client_moved") return;
    const dia = barberDay(notice.appointmentDate, todayInBogota(now));
    return { to: "/panel/$slug/mis-citas", params, search: { dia } } as const;
  }
  if (barberOnly) return;
  if (notice.kind === "rating.low") return { to: "/panel/$slug/inicio", params } as const;
  if (notice.appointmentId) {
    const search = notice.appointmentDate ? { dia: notice.appointmentDate, cita: notice.appointmentId } : {};
    return { to: "/panel/$slug/agenda", params, search } as const;
  }
  if (notice.kind === "promotion.deleted" && shop.promotionsEnabled) {
    return { to: "/panel/$slug/promociones", params, search: {} } as const;
  }
  if (notice.promotionId && shop.promotionsEnabled) {
    return { to: "/panel/$slug/promociones", params, search: { promo: notice.promotionId } } as const;
  }
  if (notice.barberId) {
    return { to: "/panel/$slug/barberos/$barberId", params: { ...params, barberId: notice.barberId } } as const;
  }
}
