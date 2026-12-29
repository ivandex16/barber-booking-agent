// La sesión simulada es de dueño. La agenda y las promociones usan el catálogo de la misma barbería.
import { http, HttpResponse } from "msw";
import {
  MAX_PROMOTIONS, PanelBarber, PanelService, Promotion, PromotionBody, PromotionsEnabledBody, PromotionsResponse, PromotionStatusBody,
  promotionKind, promotionSummary,
} from "@contract";
import { catalog, promotionSettings } from "./fixtures";

const shop = "/api/panel/api/shops/filo";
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
  make(PromotionBody.parse({ name: "Sellos", conditionKind: "visits", conditionValue: 6,
    rewardKind: "percent", rewardValue: 50, stampsExpireMonths: 12 }), "active"),
  make(PromotionBody.parse({ name: "Cumpleaños", conditionKind: "birthday", conditionValue: 3,
    rewardKind: "percent", rewardValue: 20 }), "paused"),
  make(PromotionBody.parse({ name: "Martes de barba", conditionKind: "always", weekdays: [2],
    rewardKind: "amount", rewardValue: 5000, serviceIds: ["barba"] }), "off"),
];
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
  else promotions.unshift(item);
  return HttpResponse.json(item, { status: previous ? 200 : 201 });
}

export const promotionHandlers = [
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
