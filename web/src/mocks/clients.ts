// Fichas de la barbería de prueba. Los cambios duran hasta recargar la página.
import { http, HttpResponse } from "msw";
import { ClientDetail, ClientSearchBody, ClientSummary, NewClientBody, ShopProfileResponse, UpdateClientBody } from "@contract";
import { clients, mockAppointments, mockShop, newClient } from "./fixtures";
import { mockProgress } from "./promotions";

const shop = "/api/panel/api/shops/:slug";
const base = `${shop}/clients`;
const now = () => new Date().toISOString();
const consent = () => ({ at: now(), source: "panel" as const });
const invalid = (message = "Revisa los datos del formulario.") =>
  HttpResponse.json({ error: "INVALID_INPUT", message }, { status: 400 });
const missing = () => HttpResponse.json({ error: "NOT_FOUND", message: "No se encontró la ficha del cliente" }, { status: 404 });

function withVisits(client: ClientDetail): ClientDetail {
  const appointments = mockAppointments.filter((a) => a.clientId === client.id).sort((a, b) => a.start.localeCompare(b.start));
  const time = Date.now();
  const upcoming = appointments.filter((a) => Date.parse(a.start) >= time && a.status === "booked");
  const history = appointments.filter((a) => Date.parse(a.start) < time).reverse();
  return { ...client, upcoming, history, visits: appointments.filter((a) => a.charge).length };
}

function detail(client: ClientDetail) {
  return ClientDetail.parse({ ...withVisits(client), promotions: mockProgress(client) });
}

const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const clientHandlers = [
  // El marco del panel también pide el perfil para mostrar el logo.
  http.get(`${shop}/profile`, () => HttpResponse.json(ShopProfileResponse.parse({ ...mockShop, hoursNote: null }))),

  http.post(`${base}/search`, async ({ request }) => {
    const parsed = ClientSearchBody.safeParse(await request.json());
    if (!parsed.success) return invalid();
    const q = parsed.data.q ?? "";
    const digits = q.replace(/[\s-]/g, "");
    const matches = clients.filter((c) => /^\d+$/.test(digits)
      ? c.phone.includes(digits)
      : normalize(c.name).includes(normalize(q)));
    return HttpResponse.json(matches.slice(0, 20).map(withVisits).map((c) => ClientSummary.parse({
      ...c, hasConsent: !!c.consent, lastVisit: c.history.find((a) => a.charge) ?? null,
    })));
  }),

  http.get(`${base}/:clientId`, ({ params }) => {
    const client = clients.find((c) => c.id === params.clientId);
    return client ? HttpResponse.json(detail(client)) : missing();
  }),

  http.post(base, async ({ request }) => {
    const parsed = NewClientBody.safeParse(await request.json());
    if (!parsed.success) return invalid();
    const { name, phone, birthday } = parsed.data;
    if (clients.some((c) => c.phone === phone)) {
      return HttpResponse.json({ error: "CONFLICT", message: "Ya hay una ficha con ese celular" }, { status: 409 });
    }
    const client = ClientDetail.parse({ ...newClient(name, phone), birthday: birthday ?? null, consent: consent() });
    clients.unshift(client);
    return HttpResponse.json(detail(client), { status: 201 });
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
    return HttpResponse.json(detail(client));
  }),
];
