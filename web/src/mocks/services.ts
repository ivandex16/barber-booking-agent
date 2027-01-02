import { http, HttpResponse } from "msw";
import { catalogImageUrl, NewServiceBody, PanelService, SERVICE_CATALOG, SetupBody } from "@contract";
import { catalog } from "./fixtures";
import { mockShopAccess } from "./mfa";

const shop = "/api/panel/api/shops/:slug";
const extra = new Map<string, PanelService[]>();
const forbidden = () => HttpResponse.json({ error: "FORBIDDEN", message: "No tienes permiso para esta acción." }, { status: 403 });
const invalid = () => HttpResponse.json({ error: "INVALID_INPUT", message: "Revisa los datos del servicio." }, { status: 400 });

function create(slug: string, data: NewServiceBody) {
  const service = PanelService.parse({
    ...data,
    id: crypto.randomUUID(),
    active: true,
    description: data.description || null,
    imageUrl: data.catalogKey ? catalogImageUrl(data.catalogKey) : null,
    includes: data.includes ?? [],
    barberIds: data.barberIds ?? catalog.barbers.map((b) => b.id),
    upcomingAppointments: 0,
  });
  extra.set(slug, [...(extra.get(slug) ?? []), service]);
  return service;
}

export const serviceHandlers = [
  http.get(`${shop}/services`, ({ params }) => HttpResponse.json([
    ...catalog.services.map((s) => PanelService.parse({
      ...s, active: true, upcomingAppointments: 0, includes: s.id === "corte-barba" ? ["corte", "barba"] : [],
      barberIds: catalog.barbers.filter((b) => b.serviceIds.includes(s.id)).map((b) => b.id),
    })),
    ...(extra.get(String(params.slug)) ?? []),
  ])),
  http.post(`${shop}/services`, async ({ params, request }) => {
    if (!mockShopAccess(params.slug)?.permissions.includes("services.manage")) return forbidden();
    const body = NewServiceBody.safeParse(await request.json());
    return body.success ? HttpResponse.json(create(String(params.slug), body.data), { status: 201 }) : invalid();
  }),
  http.post(`${shop}/setup`, async ({ params, request }) => {
    if (mockShopAccess(params.slug)?.role !== "owner") return forbidden();
    const body = SetupBody.safeParse(await request.json());
    if (!body.success) return invalid();
    for (const s of body.data.services) {
      create(String(params.slug), { ...s, description: SERVICE_CATALOG.find((item) => item.key === s.catalogKey)?.description });
    }
    return HttpResponse.json({ setupDone: true });
  }),
];
