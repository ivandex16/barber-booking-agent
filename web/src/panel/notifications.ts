import type { NotificationsResponse, OwnerResponse } from "../../../src/api/contract";
import { addDays, clockLabelWithPeriod, dayNumber, monthLabel, nowMinutesInBogota, todayInBogota } from "../dates";

export type Notice = NotificationsResponse["notifications"][number];
type Shop = Pick<OwnerResponse["shops"][number], "slug" | "role" | "promotionsEnabled">;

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

export function noticeTarget(notice: Pick<Notice, "appointmentId" | "appointmentDate" | "promotionId" | "barberId">, shop: Shop) {
  if (shop.role === "barber") return;
  const params = { slug: shop.slug };
  if (notice.appointmentId) {
    const search = notice.appointmentDate ? { dia: notice.appointmentDate, cita: notice.appointmentId } : {};
    return { to: "/panel/$slug/agenda", params, search } as const;
  }
  if (notice.promotionId && shop.promotionsEnabled) {
    return { to: "/panel/$slug/promociones", params, search: { promo: notice.promotionId } } as const;
  }
  if (notice.barberId) {
    return { to: "/panel/$slug/barberos/$barberId", params: { ...params, barberId: notice.barberId } } as const;
  }
}
