import { http, HttpResponse } from "msw";
import { RatingBody, RatingLinkResponse, RatingsQuery, RatingsResponse, RatingsSummaryQuery, RatingsSummaryResponse } from "@contract";
import { mockAppointments, mockShop } from "./fixtures";
import { mockShopAccess } from "./mfa";

const link = "/api/ratings/:token";
const panel = "/api/panel/api/shops/:slug/ratings";
const appointment = mockAppointments.find((a) => a.id === "A010")!;
function entry(a: typeof appointment, stars: number, comment: string | null) {
  return { appointmentId: a.id, barberId: a.barberId, barberName: a.barberName, clientName: a.clientName,
    serviceName: a.serviceName, stars, comment, createdAt: new Date().toISOString() };
}
const ratings = [
  entry(mockAppointments.find((a) => a.id === "A001")!, 5, "Me gustó mucho el corte."),
  entry(mockAppointments.find((a) => a.id === "A100")!, 2, "Tuve que esperar más de lo previsto."),
  entry(mockAppointments.find((a) => a.id === "A110")!, 4, "Muy buena atención."),
];
const error = (status: number, error: string, message: string) => HttpResponse.json({ error, message }, { status });
function invalid(token: unknown) {
  if (token === "vencido") return error(410, "LINK_EXPIRED", "Este enlace venció.");
  if (token !== "ok" && token !== "usado") return error(404, "NOT_FOUND", "Ese enlace no existe.");
}
const rated = (token: unknown) => token === "usado" || ratings.some((r) => r.appointmentId === appointment.id);
const allowed = (slug: unknown) => mockShopAccess(slug)?.permissions.includes("ratings.view");
const denied = () => error(403, "FORBIDDEN", "No tienes permiso para ver calificaciones.");
export const mockRating = (slug: unknown, id: string) =>
  allowed(slug) ? ratings.find((r) => r.appointmentId === id)?.stars : undefined;

function stats(rows: typeof ratings) {
  return { count: rows.length, average: rows.length ? rows.reduce((n, r) => n + r.stars, 0) / rows.length : null };
}

export const ratingHandlers = [
  http.get(link, ({ params }) => invalid(params.token) ?? HttpResponse.json(RatingLinkResponse.parse({
    shop: mockShop, barber: appointment.barberName, service: appointment.serviceName, start: appointment.start, rated: rated(params.token),
  }))),
  http.post(link, async ({ params, request }) => {
    const failure = invalid(params.token);
    if (failure) return failure;
    const body = RatingBody.safeParse(await request.json());
    if (!body.success) return error(400, "invalid_arguments", "Revisa la calificación.");
    if (rated(params.token)) return error(409, "ALREADY_RATED", "Ya recibimos tu calificación.");
    ratings.unshift(entry(appointment, body.data.stars, body.data.comment ?? null));
    return HttpResponse.json({ rated: true }, { status: 201 });
  }),
  http.get(panel, ({ params, request }) => {
    if (!allowed(params.slug)) return denied();
    const { limit } = RatingsQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    return HttpResponse.json(RatingsResponse.parse({ ratings: ratings.slice(0, limit) }));
  }),
  http.get(panel + "/summary", ({ params, request }) => {
    if (!allowed(params.slug)) return denied();
    const { desde, hasta } = RatingsSummaryQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    const rows = ratings.filter((r) => {
      const day = new Date(Date.parse(r.createdAt) - 5 * 3600000).toISOString().slice(0, 10);
      return day >= desde && day <= hasta;
    });
    const byBarber = [...new Set(rows.map((r) => r.barberId))].map((barberId) => {
      const matches = rows.filter((r) => r.barberId === barberId);
      return { barberId, barberName: matches[0]!.barberName, ...stats(matches) };
    });
    return HttpResponse.json(RatingsSummaryResponse.parse({ ...stats(rows), byBarber }));
  }),
];
