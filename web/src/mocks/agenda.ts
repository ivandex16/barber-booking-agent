// Los cobros y las fichas comparten las mismas citas en memoria.
import { http, HttpResponse } from "msw";
import { inBarberRange, reportState } from "../panel/myAppointments";
import { type MyAppointment, ResolveReportBody, AgendaQuery, AgendaResponse, ChargeBody, MANUAL_FORBIDDEN, VOID_OLD_MESSAGE, discountCapError, DISCOUNTS_OFF_MESSAGE, manualDiscountCOP, PanelAppointment } from "@contract";
import { manualActors, mockAbsences, mockOffers, offeredIds, redemptions } from "./promotions";
import { addDays, bogotaDateTime, nowMinutesInBogota, todayInBogota } from "../dates";
import { catalog, mockAppointments, promotionSettings } from "./fixtures";
import { mockRating } from "./ratings";
import { hidePhone, mockOwner, mockShopAccess } from "./mfa";

const shop = "/api/panel/api/shops/:slug";
const charge = `${shop}/appointments/:appointmentId/charge`;
const error = (status: number, code: string, message: string) => HttpResponse.json({ error: code, message }, { status });

const today = todayInBogota();
const minute = Math.min(1350, Math.max(90, nowMinutesInBogota()));
function slot(id: string, date: string, start: number, clientName: string, serviceName: string, attended = false): MyAppointment {
  return { id, start: bogotaDateTime(date, start), end: bogotaDateTime(date, start + 30), clientName, serviceName,
    status: attended ? "attended" : "pending", report: null };
}
const schedule = [
  slot("A031", today, minute - 90, "Daniel Pérez", "Corte clásico", true),
  slot("A032", today, minute - 45, "Juan David", "Corte y barba"),
  slot("A033", today, minute + 45, "Santiago", "Perfilado de barba"),
  slot("A034", addDays(today, 1), 600, "Mateo", "Corte clásico"),
  slot("A036", addDays(today, 1), 660, "Nicolás", "Corte y barba"),
];

function personalAgenda(slug: unknown): MyAppointment[] {
  const barberId = mockShopAccess(slug)?.barberId;
  if (slug === "sur" && barberId === "andres") return schedule;
  return mockAppointments.filter((a) => a.barberId === barberId && a.status === "booked")
    .map(({ id, start, end, clientName, serviceName, charge, noShowReport }) => ({
      id, start, end, clientName, serviceName, status: charge ? "attended" : "pending",
      report: noShowReport ? { reportedAt: noShowReport.reportedAt } : null,
    }));
}

export const agendaHandlers = [
  http.get(`${shop}/my/appointments`, ({ request, params }) => {
    const date = new URL(request.url).searchParams.get("date");
    if (!date || !inBarberRange(date, today)) return error(400, "INVALID_INPUT", "Revisa la fecha.");
    const appointments = personalAgenda(params.slug);
    return HttpResponse.json({ appointments: appointments.filter((a) => a.start.startsWith(date)) });
  }),
  http.post(`${shop}/my/appointments/:appointmentId/no-show-report`, ({ params }) => {
    const a = personalAgenda(params.slug).find((item) => item.id === params.appointmentId);
    if (!a || reportState(a, new Date()) !== "ready") return error(409, "CONFLICT", "No puedes avisar sobre esta cita.");
    a.report = { reportedAt: bogotaDateTime(today, nowMinutesInBogota()) };
    if (params.slug !== "sur") {
      const original = mockAppointments.find((item) => item.id === a.id)!;
      original.noShowReport = { reportedBy: original.barberName, ...a.report };
    }
    return HttpResponse.json(a.report);
  }),
  http.post(`${shop}/appointments/:appointmentId/no-show-report/resolve`, async ({ request, params }) => {
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a?.noShowReport) return error(409, "CONFLICT", "El aviso ya no está abierto.");
    if (ResolveReportBody.parse(await request.json()).resolution === "confirmed") a.status = "no_show";
    a.noShowReport = null;
    return HttpResponse.json(PanelAppointment.parse(hidePhone(params.slug) ? { ...a, clientPhone: null } : a));
  }),
  http.get(`${shop}/agenda`, ({ request, params }) => {
    const { from, to } = AgendaQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    const inRange = (iso: string) => iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;
    const open = mockAppointments.filter((a) => a.noShowReport);
    return HttpResponse.json(AgendaResponse.parse({
      openReports: open[0] && { count: open.length, firstDay: open[0].start.slice(0, 10) },
      ...catalog, from, to, timeOff: mockAbsences(params.slug),
      barbers: catalog.barbers.map((b) => ({
        ...b, active: true, hours: b.workDays.map((weekday) => ({ weekday, start: "09:00", end: "19:00" })),
      })),
      appointments: mockAppointments.filter((a) => inRange(a.start)).map((a) => ({
        ...a, rating: mockRating(params.slug, a.id), noShowReport: a.noShowReport ?? null, clientPhone: hidePhone(params.slug) ? null : a.clientPhone,
      })),
      earlierCharges: mockAppointments.flatMap((a) => a.start < from && a.charge && inRange(a.charge.chargedAt) ? [a.charge] : []),
    }));
  }),
  http.post(`${shop}/appointments/:appointmentId/cancel`, ({ params }) => {
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a || a.status !== "booked" || a.charge) return error(409, "CONFLICT", "No se puede cancelar la cita.");
    a.noShowReport = null;
    a.status = "cancelled";
    return HttpResponse.json(PanelAppointment.parse(hidePhone(params.slug) ? { ...a, clientPhone: null } : a));
  }),
  http.post(charge, async ({ params, request }) => {
    const text = await request.text();
    let body: unknown;
    try { body = text ? JSON.parse(text) : undefined; } catch { return error(400, "invalid_arguments", "Revisa el cobro."); }
    const parsed = ChargeBody.safeParse(body);
    if (!parsed.success) return error(400, "invalid_arguments", "Revisa el cobro.");
    const { promotionId, manualDiscount } = parsed.data;
    const access = mockShopAccess(params.slug);
    if (!access?.permissions.includes("appointments.charge")) return error(403, "FORBIDDEN", "No tienes permiso para cobrar.");
    if (manualDiscount && !mockOwner(params.slug) && (!access.permissions.includes("discounts.manual") || access.discountCapPct == null)) {
      return error(403, "FORBIDDEN", MANUAL_FORBIDDEN);
    }
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a) return error(404, "NOT_FOUND", "No existe la cita.");
    if (a.status !== "booked") return error(409, "ALREADY_CANCELLED", "Esa cita ya está cancelada o cerrada.");
    if (a.charge) return error(409, "ALREADY_CHARGED", "Esta cita ya está cobrada.");
    if (new Date(a.start) > new Date()) return error(422, "NOT_STARTED", "La cita todavía no empieza: el cliente aún puede llegar.");
    if (manualDiscount && !promotionSettings.enabled) return error(409, "DISCOUNTS_OFF", DISCOUNTS_OFF_MESSAGE);
    if (manualDiscount && !mockOwner(params.slug)) {
      const message = discountCapError(a.priceCOP, manualDiscount, access?.discountCapPct ?? 0);
      if (message) return error(403, "DISCOUNT_CAP", message);
    }
    const manual = manualDiscount && manualDiscountCOP(a.priceCOP, manualDiscount);
    if (manual && !manual.ok) return error(422, "INVALID_DISCOUNT", manual.message);
    const offer = promotionId ? mockOffers(a).find((p) => p.promotionId === promotionId) : undefined;
    if (promotionId && !offer) return error(409, "PROMOTION_UNAVAILABLE", "Esta promoción ya no aplica. Revisa la sugerencia.");
    if (manual) manualActors.set(a.id, mockOwner(params.slug) ? "Dueño de prueba" : "Ana");
    if (offer) redemptions.set(a.id, offer.promotionId);
    const discountCOP = manual?.amount ?? offer?.discountCOP ?? 0;
    a.noShowReport = null;
    a.charge = {
      ...(a.offered && { usedOfferedPromotion: offeredIds.get(a.id) === promotionId }),
      listPriceCOP: a.priceCOP, discountCOP, promotionSummary: offer?.summary ?? null,
      manualReason: manualDiscount?.reason ?? null,
      totalCOP: a.priceCOP - discountCOP, chargedAt: bogotaDateTime(todayInBogota(), nowMinutesInBogota()),
    };
    return HttpResponse.json(PanelAppointment.parse(access.permissions.includes("clients.view_phone") ? a : { ...a, clientPhone: null }), { status: 201 });
  }),
  http.delete(charge, ({ params }) => {
    const access = mockShopAccess(params.slug);
    if (!access?.permissions.includes("charges.void")) return error(403, "FORBIDDEN", "No tienes permiso para anular cobros.");
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a) return error(404, "NOT_FOUND", "No existe la cita.");
    if (!a.charge) return error(404, "NOT_CHARGED", "Esta cita no tiene un cobro.");
    if (!mockOwner(params.slug) && a.charge.chargedAt.slice(0, 10) !== todayInBogota()) {
      return error(403, "VOID_OLD", VOID_OLD_MESSAGE);
    }
    a.charge = null;
    manualActors.delete(a.id);
    redemptions.delete(a.id);
    return HttpResponse.json(PanelAppointment.parse(access.permissions.includes("clients.view_phone") ? a : { ...a, clientPhone: null }));
  }),
];
