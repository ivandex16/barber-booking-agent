// Simulación de la API con MSW. Intercepta fetch en el navegador y responde como lo haría la API real.
// Mientras el carril A avanza, la web se construye contra esto.

import { http, HttpResponse, delay } from "msw";
import { mockCalendar } from "./promotions";
import { ratingHandlers } from "./ratings";
import { clientLinkHandlers } from "./client-links";
import { AppointmentResponse, PhotoFrameId, SessionBookingBody } from "@contract";
import { catalog, CONFLICT_TIME, MOCK_TOKENS, mockShop, slotsFor } from "./fixtures";

const error = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: code, message }, { status });

function sessionError(token: string) {
  if (token === MOCK_TOKENS.expired) return error(410, "SESSION_EXPIRED", "El enlace venció. Pide uno nuevo por WhatsApp.");
  if (token === MOCK_TOKENS.used) return error(410, "SESSION_USED", "Ya reservaste con este enlace.");
  if (token !== MOCK_TOKENS.valid) return error(404, "SESSION_NOT_FOUND", "Ese enlace de reserva no existe.");
  return null;
}

// Solo para revisar marcos y tamaños del equipo en MSW, sin alterar la demo normal.
const preview = new URLSearchParams(window.location.search);
const frame = PhotoFrameId.safeParse(preview.get("marco"));
const shop = frame.success ? { ...mockShop, photoFrame: frame.data } : mockShop;

function previewBarbers() {
  const count = Number(preview.get("barberos"));
  if (!Number.isInteger(count) || count < 1 || count > 10) return catalog.barbers;
  const names = ["Mateo", "Sebastián", "Julián", "Camilo", "Santiago", "David", "Juan José"];
  return Array.from({ length: count }, (_, i) => catalog.barbers[i] ?? {
    ...catalog.barbers[i % catalog.barbers.length]!,
    id: "extra-" + i,
    name: names[i - catalog.barbers.length]!,
  });
}

const barbers = previewBarbers();

export const handlers = [
  ...ratingHandlers,
  ...clientLinkHandlers,
  http.get("/api/shop", () => HttpResponse.json({ ...shop, whatsapp: "3000000000" })),
  http.get("/api/catalog", async () => {
    await delay(300); // latencia realista para ver los estados de carga
    return HttpResponse.json({ ...catalog, barbers });
  }),

  http.get("/api/sessions/:token", async ({ params }) => {
    await delay(200);
    const token = String(params.token);
    return sessionError(token) ?? HttpResponse.json({ clientName: "Mateo", expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(), shop });
  }),

  http.get(/\/api\/(?:panel\/api\/shops\/(?:filo|norte)\/)?slots$/, async ({ request }) => {
    await delay(250);
    const url = new URL(request.url);
    const barber = barbers.find((b) => b.id === url.searchParams.get("barberId"));
    const service = catalog.services.find((s) => s.id === url.searchParams.get("serviceId"));
    const date = url.searchParams.get("date") ?? "";
    if (!barber || !service || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return error(400, "invalid_arguments", "Parámetros inválidos.");
    const result = slotsFor(barber.name, service.name, date);
    if (url.pathname === "/api/slots") {
      const offers = mockCalendar(barber.id, service.id, service.priceCOP, result.slots);
      if (offers.length) result.offers = offers;
    }
    return HttpResponse.json(result);
  }),

  http.post("/api/sessions/:token/appointments", async ({ params, request }) => {
    await delay(500);
    const token = String(params.token);
    const sessionErr = sessionError(token);
    if (sessionErr) return sessionErr;

    const parsed = SessionBookingBody.safeParse(await request.json());
    if (!parsed.success) return error(400, "invalid_arguments", "Datos de la reserva inválidos.");
    const { barberId, serviceId, start } = parsed.data;
    if (start.slice(11, 16) === CONFLICT_TIME) return error(409, "CONFLICT", "Ese horario ya está ocupado para ese barbero.");

    const barber = barbers.find((b) => b.id === barberId)!;
    const service = catalog.services.find((s) => s.id === serviceId)!;
    const end = new Date(new Date(start).getTime() + service.durationMin * 60_000);
    const endBogota = new Date(end.getTime() - 5 * 3_600_000).toISOString().slice(0, 16) + ":00-05:00";
    return HttpResponse.json(
      AppointmentResponse.parse({
        offer: mockCalendar(barberId, serviceId, service.priceCOP, [start], true)[0] ?? null,
        id: "A001",
        barber: barber.name,
        barberPhotoUrl: barber.photoUrl,
        service: service.name,
        priceCOP: service.priceCOP,
        clientName: "Mateo",
        clientPhone: "3001234567",
        start,
        end: endBogota,
        status: "booked",
      }),
      { status: 201 },
    );
  }),
];
