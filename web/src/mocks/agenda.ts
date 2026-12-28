// La sesión simulada es de dueño. Los cobros y las fichas comparten las mismas citas en memoria.
import { http, HttpResponse } from "msw";
import { AgendaQuery, AgendaResponse, PanelAppointment } from "@contract";
import { bogotaDateTime, nowMinutesInBogota, todayInBogota } from "../dates";
import { catalog, mockAppointments } from "./fixtures";

const shop = "/api/panel/api/shops/filo";
const charge = `${shop}/appointments/:appointmentId/charge`;
const error = (status: number, code: string, message: string) => HttpResponse.json({ error: code, message }, { status });

export const agendaHandlers = [
  http.get(`${shop}/agenda`, ({ request }) => {
    const { from, to } = AgendaQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    const inRange = (iso: string) => iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;
    return HttpResponse.json(AgendaResponse.parse({
      ...catalog, from, to, timeOff: [],
      barbers: catalog.barbers.map((b) => ({
        ...b, active: true, hours: b.workDays.map((weekday) => ({ weekday, start: "09:00", end: "19:00" })),
      })),
      appointments: mockAppointments.filter((a) => inRange(a.start)),
      earlierCharges: mockAppointments.flatMap((a) => a.start < from && a.charge && inRange(a.charge.chargedAt) ? [a.charge] : []),
    }));
  }),
  http.post(charge, ({ params }) => {
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a) return error(404, "NOT_FOUND", "No existe la cita.");
    if (a.status !== "booked") return error(409, "ALREADY_CANCELLED", "Esa cita ya está cancelada o cerrada.");
    if (a.charge) return error(409, "ALREADY_CHARGED", "Esta cita ya está cobrada.");
    if (new Date(a.start) > new Date()) return error(422, "NOT_STARTED", "La cita todavía no empieza: el cliente aún puede llegar.");
    a.charge = { totalCOP: a.priceCOP, chargedAt: bogotaDateTime(todayInBogota(), nowMinutesInBogota()) };
    return HttpResponse.json(PanelAppointment.parse(a), { status: 201 });
  }),
  http.delete(charge, ({ params }) => {
    const a = mockAppointments.find((item) => item.id === params.appointmentId);
    if (!a) return error(404, "NOT_FOUND", "No existe la cita.");
    if (!a.charge) return error(404, "NOT_CHARGED", "Esta cita no tiene un cobro.");
    a.charge = null;
    return HttpResponse.json(PanelAppointment.parse(a));
  }),
];
