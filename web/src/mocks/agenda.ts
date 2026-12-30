// Los cobros y las fichas comparten las mismas citas en memoria.
import { http, HttpResponse } from "msw";
import { AgendaQuery, AgendaResponse, ChargeBody, DISCOUNTS_OFF_MESSAGE, manualDiscountCOP, PanelAppointment } from "@contract";
import { mockOffers, offeredIds, redemptions } from "./promotions";
import { bogotaDateTime, nowMinutesInBogota, todayInBogota } from "../dates";
import { catalog, mockAppointments, promotionSettings } from "./fixtures";
import { hidePhone, mockOwner } from "./mfa";

const shop = "/api/panel/api/shops/:slug";
const charge = `${shop}/appointments/:appointmentId/charge`;
const error = (status: number, code: string, message: string) => HttpResponse.json({ error: code, message }, { status });

export const agendaHandlers = [
  http.get(`${shop}/agenda`, ({ request, params }) => {
    const { from, to } = AgendaQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    const inRange = (iso: string) => iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;
    return HttpResponse.json(AgendaResponse.parse({
      ...catalog, from, to, timeOff: [],
      barbers: catalog.barbers.map((b) => ({
        ...b, active: true, hours: b.workDays.map((weekday) => ({ weekday, start: "09:00", end: "19:00" })),
      })),
      appointments: mockAppointments.filter((a) => inRange(a.start)).map((a) => hidePhone(params.slug) ? { ...a, clientPhone: null } : a),
      earlierCharges: mockAppointments.flatMap((a) => a.start < from && a.charge && inRange(a.charge.chargedAt) ? [a.charge] : []),
    }));
  }),
  http.post(charge, async ({ params, request }) => {
    const text = await request.text();
    let body: unknown;
    try { body = text ? JSON.parse(text) : undefined; } catch { return error(400, "invalid_arguments", "Revisa el cobro."); }
    const parsed = ChargeBody.safeParse(body);
    if (!parsed.success) return error(400, "invalid_arguments", "Revisa el cobro.");
    const { promotionId, manualDiscount } = parsed.data;
    if (manualDiscount && !mockOwner(params.slug)) {
      return error(403, "FORBIDDEN", "Solo el dueño puede dar un descuento puntual.");
    }
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a) return error(404, "NOT_FOUND", "No existe la cita.");
    if (a.status !== "booked") return error(409, "ALREADY_CANCELLED", "Esa cita ya está cancelada o cerrada.");
    if (a.charge) return error(409, "ALREADY_CHARGED", "Esta cita ya está cobrada.");
    if (new Date(a.start) > new Date()) return error(422, "NOT_STARTED", "La cita todavía no empieza: el cliente aún puede llegar.");
    if (manualDiscount && !promotionSettings.enabled) return error(409, "DISCOUNTS_OFF", DISCOUNTS_OFF_MESSAGE);
    const manual = manualDiscount && manualDiscountCOP(a.priceCOP, manualDiscount);
    if (manual && !manual.ok) return error(422, "INVALID_DISCOUNT", manual.message);
    const offer = promotionId ? mockOffers(a).find((p) => p.promotionId === promotionId) : undefined;
    if (promotionId && !offer) return error(409, "PROMOTION_UNAVAILABLE", "Esta promoción ya no aplica. Revisa la sugerencia.");
    if (offer) redemptions.set(a.id, offer.promotionId);
    const discountCOP = manual?.amount ?? offer?.discountCOP ?? 0;
    a.charge = {
      ...(a.offered && { usedOfferedPromotion: offeredIds.get(a.id) === promotionId }),
      listPriceCOP: a.priceCOP, discountCOP, promotionSummary: offer?.summary ?? null,
      manualReason: manualDiscount?.reason ?? null,
      totalCOP: a.priceCOP - discountCOP, chargedAt: bogotaDateTime(todayInBogota(), nowMinutesInBogota()),
    };
    return HttpResponse.json(PanelAppointment.parse(hidePhone(params.slug) ? { ...a, clientPhone: null } : a), { status: 201 });
  }),
  http.delete(charge, ({ params }) => {
    if (!mockOwner(params.slug)) return error(403, "FORBIDDEN", "Solo el dueño puede anular el cobro.");
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a) return error(404, "NOT_FOUND", "No existe la cita.");
    if (!a.charge) return error(404, "NOT_CHARGED", "Esta cita no tiene un cobro.");
    a.charge = null;
    redemptions.delete(a.id);
    return HttpResponse.json(PanelAppointment.parse(a));
  }),
];
