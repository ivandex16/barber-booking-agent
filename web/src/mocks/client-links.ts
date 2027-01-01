import { http, HttpResponse } from "msw";
import { ClientCancelResponse, ClientLinkResponse, ClientMoveBody, ClientMoveResponse } from "@contract";
import { catalog, CONFLICT_TIME, mockShop } from "./fixtures";

const base = "/api/client-links/:token";
const route = base + "/appointments/:id";
const valid = "citas";
const cutoff = 120 * 60_000;
const duration = 30 * 60_000;
const bogota = (ms: number) => new Date(ms - 5 * 3_600_000).toISOString().slice(0, 16) + ":00-05:00";
const barber = catalog.barbers.find((b) => b.id === "carlos")!;
const appointments = [1, 48, 96].map((hours, i) => {
  const start = Date.now() + hours * 3_600_000;
  const id = "A00" + (i + 1);
  return { id, code: id, barberId: barber.id, barber: barber.name, barberPhotoUrl: barber.photoUrl,
    serviceId: "corte", service: "Corte", priceCOP: 25000, start: bogota(start), end: bogota(start + duration) };
});

const error = (status: number, error: string, message: string) => HttpResponse.json({ error, message }, { status });
const canChange = (start: string) => Date.parse(start) - Date.now() > cutoff;
function linkError(token: unknown) {
  if (token === "vencido") return error(410, "CLIENT_LINK_EXPIRED", "El enlace venció. Escribe *mis citas* por WhatsApp para pedir otro.");
  if (token !== valid && token !== "vacio") return error(404, "NOT_FOUND", "Ese enlace no existe.");
}

function change(token: unknown, id: unknown, start?: string) {
  const invalid = linkError(token);
  if (invalid) return invalid;
  const a = appointments.find((item) => item.id === id);
  if (!a || token !== valid) return error(404, "NOT_FOUND", "No encontramos esa cita.");
  if (!canChange(a.start)) return error(409, "CHANGE_CUTOFF", "Ya no se puede cambiar por aquí. Escríbenos por WhatsApp.");
  if (!start) {
    appointments.splice(appointments.indexOf(a), 1);
    return HttpResponse.json(ClientCancelResponse.parse({ id, status: "cancelled" }));
  }
  const ms = Date.parse(start);
  if (ms <= Date.now()) return error(422, "IN_PAST", "No se puede reservar en el pasado.");
  if (bogota(ms).slice(11, 16) === CONFLICT_TIME || appointments.some((item) =>
    item !== a && ms < Date.parse(item.end) && ms + duration > Date.parse(item.start))) {
    return error(409, "CONFLICT", "Ese horario ya está ocupado para ese barbero.");
  }
  a.start = bogota(ms);
  a.end = bogota(ms + duration);
  return HttpResponse.json(ClientMoveResponse.parse({ ...a, canChange: canChange(a.start), offer: null }));
}

export const clientLinkHandlers = [
  http.get(base, ({ params }) => linkError(params.token) ?? HttpResponse.json(ClientLinkResponse.parse({
    shop: mockShop, clientName: "Laura",
    appointments: params.token !== valid ? [] : appointments.filter((a) => Date.parse(a.start) > Date.now())
      .sort((a, b) => a.start.localeCompare(b.start)).map((a) => ({ ...a, canChange: canChange(a.start) })),
  }))),
  http.post(route + "/cancel", ({ params }) => change(params.token, params.id)),
  http.post(route + "/move", async ({ params, request }) => {
    const body = ClientMoveBody.safeParse(await request.json());
    return body.success ? change(params.token, params.id, body.data.start) : error(400, "invalid_arguments", "Hora inválida.");
  }),
];
