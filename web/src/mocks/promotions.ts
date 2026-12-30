// La sesión simulada es de dueño. La agenda y las promociones usan el catálogo de la misma barbería.
import { http, HttpResponse } from "msw";
import {
  MAX_PROMOTIONS, PanelBarber, PanelService, Promotion, PromotionBody, PromotionsEnabledBody, PromotionsResponse, PromotionStatusBody,
  PromotionResultsQuery, PromotionResultsResponse,
  AppointmentPromotions, type ClientDetailResponse, type PanelAppointment, promotionRewardSummary, promotionKind, promotionSummary,
} from "@contract";
import { clientProgress, promotionsFor, withBookingOffer } from "../../../src/api/promotions.engine";
import { clients, catalog, mockAppointments, mockContact, promotionSettings } from "./fixtures";

const shop = "/api/panel/api/shops/:slug";
const base = `${shop}/promotions`;
const names = {
  services: Object.fromEntries(catalog.services.map((s) => [s.id, s.name])),
  barbers: Object.fromEntries(catalog.barbers.map((b) => [b.id, b.name])),
};

function make(body: PromotionBody, status: Promotion["status"], previous?: Promotion) {
  return Promotion.parse({
    ...body, status, id: previous?.id ?? crypto.randomUUID(), createdAt: previous?.createdAt ?? new Date().toISOString(),
    kind: promotionKind(body.conditionKind), summary: promotionSummary(body, names),
  });
}

const promotions = [
  make(PromotionBody.parse({ name: "Descuento del día", conditionKind: "always",
    rewardKind: "amount", rewardValue: 2000, startMin: 540, endMin: 720 }), "active"),
  make(PromotionBody.parse({ name: "Sellos", conditionKind: "visits", conditionValue: 6,
    rewardKind: "percent", rewardValue: 50, stampsExpireMonths: 12, stampsRewardOn: "completing",
    redeemVisitEarnsStamp: true, stampsExpiryMode: "card" }), "active"),
  make(PromotionBody.parse({ name: "Cumpleaños", conditionKind: "birthday", conditionValue: 3,
    rewardKind: "percent", rewardValue: 20, discountRounding: 1000 }), "active"),
  make(PromotionBody.parse({ name: "Martes de barba", conditionKind: "always", weekdays: [2],
    rewardKind: "amount", rewardValue: 5000, serviceIds: ["barba"], maxUsesPerClient: 1, walkInWithClientCap: "deny" }), "off"),
];
const cutOffer = make(PromotionBody.parse({ name: "Corte especial", conditionKind: "always",
  rewardKind: "percent", rewardValue: 20, serviceIds: ["corte"], startMin: 540, endMin: 720 }), "active");
export const offeredIds = new Map([["A010", cutOffer.id]]);
promotions.unshift(cutOffer);
export const redemptions = new Map(mockAppointments.flatMap((a) =>
  a.charge?.promotionSummary ? [[a.id, cutOffer.id] as const] : []));
const order = { active: 0, paused: 1, off: 2 };
const error = (status: number, code: string, message: string) => HttpResponse.json({ error: code, message }, { status });
const invalid = () => error(400, "invalid_arguments", "Revisa los datos del formulario.");
const missing = () => error(404, "NOT_FOUND", "No encontramos esa promoción.");

async function save(request: Request, previous?: Promotion) {
  const parsed = PromotionBody.safeParse(await request.json());
  if (!parsed.success) return invalid();
  if (!previous && promotions.length >= MAX_PROMOTIONS) return error(409, "CONFLICT", "Llegaste al máximo de promociones");
  const body = parsed.data;
  const services = [...(body.serviceIds ?? []), ...(body.stampServiceIds ?? [])];
  if (services.some((id) => !Object.hasOwn(names.services, id))) {
    return error(400, "INVALID_INPUT", "Elige servicios activos de esta barbería.");
  }
  if (body.barberIds?.some((id) => !Object.hasOwn(names.barbers, id))) {
    return error(400, "INVALID_INPUT", "Elige barberos activos de esta barbería.");
  }
  const item = make(body, previous?.status ?? "active", previous);
  if (previous) Object.assign(previous, item);
  else promotions.push(item);
  return HttpResponse.json(item, { status: previous ? 200 : 201 });
}

function chargedVisits(clientId?: string, excludeId?: string) {
  return mockAppointments.flatMap((v) => v.id !== excludeId && v.clientId === clientId && v.charge
    ? [{ serviceId: v.serviceId, chargedAt: new Date(v.charge.chargedAt), promotionId: redemptions.get(v.id) ?? null }] : []);
}

export function mockProgress(client: ClientDetailResponse) {
  if (!promotionSettings.enabled || !client.consent) return [];
  const rules = promotions.map((p) => ({ ...p, rewardSummary: promotionRewardSummary(p, names.services, p.conditionKind !== "visits") }));
  return clientProgress({ hasConsent: true, birthday: client.birthday }, chargedVisits(client.id), rules, new Date());
}

export function mockCalendar(barberId: string, serviceId: string, priceCOP: number, slots: string[], booking = false) {
  if (!promotionSettings.enabled) return [];
  const visits = booking ? chargedVisits(mockContact.clientId) : [];
  const rules = promotions.filter((p) => p.kind === "calendar").map((p) => ({
    ...p, usesTotal: [...redemptions.values()].filter((id) => id === p.id).length,
    maxUsesPerClient: booking ? p.maxUsesPerClient : null,
    usesByClient: visits.filter((v) => v.promotionId === p.id).length,
  })).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const createdAt = new Date();
  return slots.flatMap((start) => {
    const [best] = promotionsFor({ barberId, serviceId, priceCOP, start: new Date(start), createdAt },
      booking ? { hasConsent: true, birthday: null } : null, [], rules, createdAt);
    return best ? [{ start, name: best.name, discountCOP: best.discountCOP, totalCOP: best.totalCOP }] : [];
  });
}

export function mockOffers(a: PanelAppointment) {
  if (a.charge || a.status !== "booked") return [];
  const client = clients.find((c) => c.id === a.clientId);
  const visits = chargedVisits(client?.id, a.id);
  const rules = promotions.map((p) => ({
    ...p, usesTotal: [...redemptions.values()].filter((id) => id === p.id).length,
    usesByClient: visits.filter((v) => v.promotionId === p.id).length,
  })).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const current = promotionSettings.enabled ? promotionsFor(
    { ...a, start: new Date(a.start), createdAt: null },
    client ? { hasConsent: !!client.consent, birthday: client.birthday } : null, visits, rules, new Date(),
  ) : [];
  const saved = rules.find((p) => p.id === offeredIds.get(a.id));
  const offers = saved && a.offered ? withBookingOffer(current, a.priceCOP, {
    promotionId: saved.id, name: saved.name, discountCOP: a.offered.discountCOP,
  }) : current;
  return offers.map((offer) => ({ ...offer, summary:
    saved?.id === offer.promotionId && a.offered && offer.discountCOP <= a.offered.discountCOP
      ? a.offered.summary : rules.find((p) => p.id === offer.promotionId)!.summary }));
}

function mockResults({ from, to }: PromotionResultsQuery) {
  const seen = new Set<string>();
  const manual = { uses: 0, discountCOP: 0, totalCOP: 0 };
  const results = new Map<string, PromotionResultsResponse["results"][number]>();
  const charges = mockAppointments.flatMap(({ id, clientId, charge }) => charge ? [{ id, clientId, ...charge }] : []);
  // El contrato entrega chargedAt en Bogotá. Recorrer también el historial sin descuento.
  charges.sort((a, b) => Date.parse(a.chargedAt) - Date.parse(b.chargedAt) || a.id.localeCompare(b.id));
  for (const charge of charges) {
    const isNew = charge.clientId && !seen.has(charge.clientId);
    if (charge.clientId) seen.add(charge.clientId);
    const promotionId = redemptions.get(charge.id);
    const day = charge.chargedAt.slice(0, 10);
    if (day < from || day > to) continue;
    if (charge.manualReason) {
      manual.uses++;
      manual.discountCOP += charge.discountCOP;
      manual.totalCOP += charge.totalCOP;
    }
    if (!promotionId) continue;
    const result = results.get(promotionId) ?? { promotionId, uses: 0, discountCOP: 0, totalCOP: 0, newClients: 0 };
    result.uses++;
    result.discountCOP += charge.discountCOP;
    result.totalCOP += charge.totalCOP;
    if (isNew) result.newClients++;
    results.set(promotionId, result);
  }
  return PromotionResultsResponse.parse({ from, to, manual, results: [...results.values()] });
}

export const promotionHandlers = [
  http.get(`${base}/results`, ({ request }) => {
    const query = PromotionResultsQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    return query.success ? HttpResponse.json(mockResults(query.data)) : invalid();
  }),
  http.get(`${shop}/appointments/:appointmentId/promotions`, ({ params }) => {
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a) return error(404, "NOT_FOUND", "No existe la cita.");
    return HttpResponse.json(AppointmentPromotions.parse(mockOffers(a)));
  }),
  // Catálogos que necesita la hoja de edición.
  http.get(`${shop}/services`, () => HttpResponse.json(catalog.services.map((s) => PanelService.parse({
    ...s, active: true, upcomingAppointments: 0, includes: s.id === "corte-barba" ? ["corte", "barba"] : [],
    barberIds: catalog.barbers.filter((b) => b.serviceIds.includes(s.id)).map((b) => b.id),
  })))),
  http.get(`${shop}/barbers`, () => HttpResponse.json(catalog.barbers.map((b) => PanelBarber.parse({
    ...b, active: true, upcomingAppointments: 0, hours: [], timeOff: [],
  })))),
  http.get(base, () => HttpResponse.json(PromotionsResponse.parse({
    enabled: promotionSettings.enabled,
    promotions: [...promotions].sort((a, b) => order[a.status] - order[b.status] || b.createdAt.localeCompare(a.createdAt)),
  }))),
  http.post(base, ({ request }) => save(request)),
  http.put(`${base}/enabled`, async ({ request }) => {
    const body = PromotionsEnabledBody.safeParse(await request.json());
    if (!body.success) return invalid();
    promotionSettings.enabled = body.data.enabled;
    return HttpResponse.json(body.data);
  }),
  http.put(`${base}/:id`, ({ request, params }) => {
    const previous = promotions.find((p) => p.id === params.id);
    return previous ? save(request, previous) : missing();
  }),
  http.patch(`${base}/:id/status`, async ({ request, params }) => {
    const body = PromotionStatusBody.safeParse(await request.json());
    if (!body.success) return invalid();
    const item = promotions.find((p) => p.id === params.id);
    if (!item) return missing();
    item.status = body.data.status;
    return HttpResponse.json(Promotion.parse(item));
  }),
];
