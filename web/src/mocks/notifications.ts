import { http, HttpResponse } from "msw";
import { addDays, todayInBogota } from "../dates";
import { mockAppointments } from "./fixtures";
import { samplePromotionIds } from "./promotions";
import { ReadNotificationsBody, type NotificationsResponse } from "@contract";
import { currentAccount, mockShopAccess } from "./mfa";

const path = "/api/panel/api/shops/:slug/notifications";
type Notices = NotificationsResponse["notifications"];
// Cuentas de prueba: vacia, muchos, nuevo o varios @example.invalid.
const queried = new WeakMap<Notices, number>();
const inboxes = new Map<string, Notices>();

function inbox(slug: unknown) {
  const shop = mockShopAccess(slug);
  if (!shop || currentAccount() === "vacia@example.invalid") return [];
  const key = currentAccount() + ":" + shop.id;
  const existing = inboxes.get(key);
  if (existing) return existing;
  const notices = samplesFor(shop).map((sample, index) => ({
    ...sample, id: crypto.randomUUID(), createdAt: new Date(Date.now() - (index + 1) * 3600000).toISOString(),
    appointmentDate: sample.appointmentDate ?? mockAppointments.find((a) => a.id === sample.appointmentId)?.start.slice(0, 10),
    readAt: index < 3 || currentAccount() === "muchos@example.invalid" ? null : new Date().toISOString(),
  }));
  inboxes.set(key, notices);
  return notices;
}

type Sample = Omit<Notices[number], "id" | "createdAt" | "readAt">;
function samplesFor(shop: NonNullable<ReturnType<typeof mockShopAccess>>): Sample[] {
  if (shop.role === "barber") {
    if (shop.slug !== "sur" || shop.barberId !== "andres") return [];
    const today = todayInBogota();
    const tomorrow = addDays(today, 1);
    const date = new Date(tomorrow + "T12:00:00Z").toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: "UTC" });
    return [
      { kind: "appointment.cancelled", appointmentId: "A037", barberId: "andres", appointmentDate: tomorrow,
        text: `Laura canceló la cita de Felipe · Corte · ${date.replace(" de ", " ")}, 4:00 p. m.` },
      { kind: "appointment.booked", appointmentId: "A036", barberId: "andres", appointmentDate: tomorrow,
        text: `Nueva cita: Nicolás · Corte y barba · ${date.replace(" de ", " ")}, 11:00 a. m.` },
      { kind: "appointment.client_cancelled", appointmentId: "A035", barberId: "andres", appointmentDate: addDays(today, 2),
        text: "Tomás canceló su cita de pasado mañana a las 3:00 p. m. con Andrés." },
      { kind: "appointment.client_moved", appointmentId: "A034", barberId: "andres", appointmentDate: addDays(today, 1),
        text: "Mateo cambió su cita con Andrés de hoy a las 4:00 p. m. para mañana a las 10:00 a. m." },
    ];
  }
  const samples: Sample[] = [
    { kind: "promotion.activated", promotionId: samplePromotionIds.get("Descuento del día"), text: "Ana activó la promoción Descuento del día · $2.000 de descuento." },
    { kind: "promotion.paused", promotionId: samplePromotionIds.get("Sellos"), text: "Ana pausó la promoción Sellos." },
    { kind: "promotion.off", promotionId: samplePromotionIds.get("Martes de barba"), text: "Ana apagó la promoción Martes de barba." },
    { kind: "promotion.deleted", text: "Ana eliminó la promoción Fin de año." },
    { kind: "promotion.updated", promotionId: samplePromotionIds.get("Cumpleaños"), text: "Ana cambió las condiciones de Cumpleaños: 20 % de descuento." },
  ];
  if (shop.role === "owner") {
    samples.unshift(
      { kind: "charge.manual", appointmentId: "A003", text: "Ana dio un descuento puntual de $3.750 (15 %) en Corte. Motivo: Cliente frecuente." },
      { kind: "charge.void", appointmentId: "A006", text: "Ana anuló un cobro de $21.250 (Corte, 29 dic)." },
      { kind: "barber.day_off", barberId: "andres", text: "Ana marcó que Andrés faltó hoy. 5 citas quedaron dentro de la ausencia." },
    );
  }
  if (shop.permissions.includes("ratings.view")) {
    samples.unshift({ kind: "rating.low", appointmentId: "A100", barberId: "carlos",
      text: "Lucía Torres calificó con 2 estrellas su corte con Carlos." });
  }
  samples.push(
    { kind: "promotions.enabled", text: "Ana encendió «Usar promociones». La hoja de cobro vuelve a sugerir descuentos." },
    { kind: "promotions.disabled", text: "Ana apagó «Usar promociones». La hoja de cobro ya no sugiere descuentos." },
  );
  if (shop.permissions.includes("appointments.no_show")) {
    samples.unshift({ kind: "no_show.report", appointmentId: "A005", text: "Andrés avisa que un cliente no vino (9:30 a. m.)." });
  }
  if (shop.role === "owner" || shop.permissions.some((p) => p === "appointments.create" || p === "appointments.cancel")) {
    samples.unshift(
      { kind: "appointment.client_cancelled", appointmentId: "A008", text: "Tomás canceló su cita con Andrés." },
      { kind: "appointment.client_moved", appointmentId: "A009", text: "Mateo cambió la hora de su cita con Andrés." },
    );
  }
  return samples;
}

const unread = (items: Notices) => items.filter((item) => !item.readAt).length;

export const notificationHandlers = [
  http.get(path, ({ params }) => {
    const notifications = inbox(params.slug);
    const count = currentAccount() === "nuevo@example.invalid" ? 1 : currentAccount() === "varios@example.invalid" ? 5 : 0;
    const requests = (queried.get(notifications) ?? 0) + 1;
    queried.set(notifications, requests);
    if (count && requests === 2) {
      notifications.unshift(...notifications.slice(0, count).map((n) => ({
        ...n, id: crypto.randomUUID(), createdAt: new Date().toISOString(), readAt: null,
      })));
    }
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
