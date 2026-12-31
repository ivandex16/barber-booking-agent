import { http, HttpResponse } from "msw";
import { mockAppointments } from "./fixtures";
import { samplePromotionIds } from "./promotions";
import { ReadNotificationsBody, type NotificationsResponse } from "@contract";
import { currentAccount, mockShopAccess } from "./mfa";

const path = "/api/panel/api/shops/:slug/notifications";
type Notices = NotificationsResponse["notifications"];
const inboxes = new Map<string, Notices>();

function inbox(slug: unknown) {
  const shop = mockShopAccess(slug);
  if (!shop || shop.role === "barber") return [];
  const key = currentAccount() + ":" + shop.id;
  const existing = inboxes.get(key);
  if (existing) return existing;
  const samples: Omit<Notices[number], "id" | "createdAt" | "readAt">[] = [
    { kind: "promotion.activated", promotionId: samplePromotionIds.get("Descuento del día"), text: "Promoción activa: Descuento del día · $2.000 de descuento." },
    { kind: "promotion.paused", promotionId: samplePromotionIds.get("Sellos"), text: "Se pausó la promoción Sellos." },
    { kind: "promotion.off", promotionId: samplePromotionIds.get("Martes de barba"), text: "Se apagó la promoción Martes de barba." },
    { kind: "promotion.updated", promotionId: samplePromotionIds.get("Cumpleaños"), text: "Cambiaron las condiciones de Cumpleaños: 20 % de descuento." },
  ];
  if (shop.role === "owner") {
    samples.unshift(
      { kind: "charge.manual", appointmentId: "A003", text: "Ana dio un descuento puntual de $3.750 (15 %) en Corte. Motivo: Cliente frecuente." },
      { kind: "charge.void", appointmentId: "A006", text: "Ana anuló un cobro de $21.250 (Corte, 29 dic)." },
      { kind: "barber.day_off", barberId: "andres", text: "Ana marcó que Andrés faltó hoy. 5 citas quedaron dentro de la ausencia." },
    );
  } else {
    samples.push(
      { kind: "promotions.enabled", text: "Se encendió «Usar promociones»." },
      { kind: "promotions.disabled", text: "Se apagó «Usar promociones»." },
    );
  }
  if (shop.permissions.includes("appointments.no_show")) {
    samples.unshift({ kind: "no_show.report", appointmentId: "A005", text: "Andrés avisa que un cliente no vino (9:30 a. m.)." });
  }
  const notices = samples.map((sample, index) => ({
    ...sample, id: crypto.randomUUID(), createdAt: new Date(Date.now() - (index + 1) * 3600000).toISOString(),
    appointmentDate: mockAppointments.find((a) => a.id === sample.appointmentId)?.start.slice(0, 10),
    readAt: index < 3 ? null : new Date().toISOString(),
  }));
  inboxes.set(key, notices);
  return notices;
}

const unread = (items: Notices) => items.filter((item) => !item.readAt).length;

export const notificationHandlers = [
  http.get(path, ({ params }) => {
    const notifications = inbox(params.slug);
    return HttpResponse.json({ unread: unread(notifications), notifications });
  }),
  http.post(path + "/read", async ({ params, request }) => {
    const parsed = ReadNotificationsBody.safeParse(await request.json());
    if (!parsed.success) return HttpResponse.json({ error: "invalid_arguments", message: "Revisa los avisos." }, { status: 400 });
    const items = inbox(params.slug);
    for (const item of items) {
      if ("all" in parsed.data || parsed.data.ids.includes(item.id)) item.readAt ??= new Date().toISOString();
    }
    return HttpResponse.json({ unread: unread(items) });
  }),
];
