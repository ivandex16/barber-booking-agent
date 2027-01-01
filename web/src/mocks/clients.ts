// Fichas de la barbería de prueba. Los cambios duran hasta recargar la página.
import { http, HttpResponse } from "msw";
import { ClientDetailResponse, ClientSearchBody, ClientSearchResponse, NewClientBody, ShopProfileResponse, UpdateClientBody, UpdateShopProfileBody } from "@contract";
import { clients, mockAppointments, mockShop, newClient } from "./fixtures";
import { mockRating } from "./ratings";
import { hidePhone, mockShopAccess } from "./mfa";
import { mockProgress } from "./promotions";

const shop = "/api/panel/api/shops/:slug";
const base = `${shop}/clients`;
const now = () => new Date().toISOString();
const consent = () => ({ at: now(), source: "panel" as const });
const invalid = (message = "Revisa los datos del formulario.") =>
  HttpResponse.json({ error: "INVALID_INPUT", message }, { status: 400 });
const missing = () => HttpResponse.json({ error: "NOT_FOUND", message: "No se encontró la ficha del cliente" }, { status: 404 });

function withVisits(client: ClientDetailResponse): ClientDetailResponse {
  const appointments = mockAppointments.filter((a) => a.clientId === client.id).sort((a, b) => a.start.localeCompare(b.start));
  const time = Date.now();
  const upcoming = appointments.filter((a) => Date.parse(a.start) >= time && a.status === "booked");
  const history = appointments.filter((a) => Date.parse(a.start) < time).reverse();
  return { ...client, upcoming, history, visits: appointments.filter((a) => a.charge).length };
}

function detail(client: ClientDetailResponse, slug: unknown) {
  const data = withVisits(client);
  data.history = data.history.map((a) => ({ ...a, rating: mockRating(slug, a.id) }));
  if (hidePhone(slug)) {
    data.phone = null;
    data.history = data.history.map((a) => ({ ...a, clientPhone: null }));
    data.upcoming = data.upcoming.map((a) => ({ ...a, clientPhone: null }));
  }
  return ClientDetailResponse.parse({ ...data, promotions: mockProgress(client) });
}

const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const profiles = new Map<string, ShopProfileResponse>();
const profile = (slug: string) => profiles.get(slug) ?? ShopProfileResponse.parse({ ...mockShop, slug, hoursNote: null, askRating: false, clientChangeCutoffMin: 120 });

export const clientHandlers = [
  // El marco del panel también pide el perfil para mostrar el logo.
  http.get(`${shop}/profile`, ({ params }) => {
    const { askRating, ...rest } = profile(String(params.slug));
    return HttpResponse.json(mockShopAccess(params.slug)?.permissions.includes("profile.manage") ? { ...rest, askRating } : rest);
  }),
  http.patch(`${shop}/profile`, async ({ params, request }) => {
    const slug = String(params.slug);
    if (!mockShopAccess(slug)?.permissions.includes("profile.manage")) return HttpResponse.json({ error: "FORBIDDEN" }, { status: 403 });
    const changes = UpdateShopProfileBody.parse(await request.json());
    const next = ShopProfileResponse.parse({ ...profile(slug), ...changes });
    profiles.set(slug, next);
    return HttpResponse.json(next);
  }),

  http.post(`${base}/search`, async ({ request, params }) => {
    const parsed = ClientSearchBody.safeParse(await request.json());
    if (!parsed.success) return invalid();
    const q = parsed.data.q ?? "";
    const digits = q.replace(/[\s-]/g, "");
    const matches = clients.filter((c) => /^\d+$/.test(digits)
      ? c.phone?.includes(digits)
      : normalize(c.name).includes(normalize(q)));
    return HttpResponse.json(matches.slice(0, 20).map(withVisits).map((c) => ClientSearchResponse.element.parse({
      ...c, phone: hidePhone(params.slug) ? null : c.phone, hasConsent: !!c.consent, lastVisit: c.history.find((a) => a.charge) ?? null,
    })));
  }),

  http.get(`${base}/:clientId`, ({ params }) => {
    const client = clients.find((c) => c.id === params.clientId);
    return client ? HttpResponse.json(detail(client, params.slug)) : missing();
  }),

  http.post(base, async ({ request, params }) => {
    const parsed = NewClientBody.safeParse(await request.json());
    if (!parsed.success) return invalid();
    const { name, phone, birthday } = parsed.data;
    if (clients.some((c) => c.phone === phone)) {
      return HttpResponse.json({ error: "CONFLICT", message: "Ya hay una ficha con ese celular" }, { status: 409 });
    }
    const client = ClientDetailResponse.parse({ ...newClient(name, phone), birthday: birthday ?? null, consent: consent() });
    clients.unshift(client);
    return HttpResponse.json(detail(client, params.slug), { status: 201 });
  }),

  http.patch(`${base}/:clientId`, async ({ params, request }) => {
    const parsed = UpdateClientBody.safeParse(await request.json());
    if (!parsed.success) return invalid();
    const client = clients.find((c) => c.id === params.clientId);
    if (!client) return missing();
    const { consent: accepted, ...changes } = parsed.data;
    if (changes.birthday && !client.consent && !accepted) {
      return invalid("Para guardar el cumpleaños, el cliente debe autorizar sus datos");
    }
    Object.assign(client, changes);
    if (accepted && !client.consent) client.consent = consent();
    return HttpResponse.json(detail(client, params.slug));
  }),
];
