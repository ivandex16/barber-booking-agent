// Datos simulados con la forma EXACTA del contrato. Se validan con .parse() al cargarse:
// si alguien cambia el contrato y no estos datos, la web falla al arrancar con un error claro.

import { ClientDetailResponse, CatalogResponse, PanelAppointment, SlotsResponse, type PublicShop } from "@contract";
import { addDays, bogotaDateTime, nowMinutesInBogota, todayInBogota, weekdayOf } from "../dates";

export const promotionSettings = { enabled: true };

const today = todayInBogota();
const yesterday = addDays(today, -1);
const nextSlot = Math.min(1120, Math.max(690, Math.ceil(nowMinutesInBogota() / 10) * 10));
export const mockContact = { clientId: crypto.randomUUID(), clientName: "José Peña", clientPhone: "3001234567" };
const cut = { barberId: "carlos", barberName: "Carlos", serviceId: "corte", serviceName: "Corte", priceCOP: 25000 };

const discountedCut = { listPriceCOP: cut.priceCOP, discountCOP: 5000, totalCOP: 20000,
  promotionSummary: "20 % de descuento en Corte.", manualReason: null };

// A media mañana se ven los cinco estados en la primera columna, incluidos turnos de 10 y 20 minutos.
function shortSlot(id: string, start: number, duration: number, state: "booked" | "charged" | "no_show" | "cancelled", name?: string) {
  const priceCOP = duration === 10 ? 8000 : 15000;
  const end = bogotaDateTime(today, start + duration);
  const finished = Date.parse(end) <= Date.now();
  return {
    offered: null, noShowReport: id === "A005" ? { reportedBy: "Andrés", reportedAt: bogotaDateTime(today, start + 15) } : null,
    id, barberId: "andres", barberName: "Andrés", priceCOP, start: bogotaDateTime(today, start), end,
    ...(duration === 10 ? { serviceId: "cejas", serviceName: "Cejas" } : { serviceId: "barba", serviceName: "Barba" }),
    ...(name ? { clientId: null, clientName: name, clientPhone: null } : mockContact),
    status: state === "charged" || (state === "no_show" && !finished) ? "booked" : state,
    charge: state === "charged" && finished ? {
      listPriceCOP: priceCOP, discountCOP: 0, promotionSummary: null, manualReason: null, totalCOP: priceCOP, chargedAt: end,
    } : null,
  };
}

export const mockAppointments = PanelAppointment.array().parse([
  {
    ...cut, id: "A011", status: "booked", clientId: null, clientName: "Ana", clientPhone: null, offered: null,
    start: bogotaDateTime(yesterday, 720), end: bogotaDateTime(yesterday, 750),
    charge: { listPriceCOP: cut.priceCOP, totalCOP: 21250, discountCOP: 3750, promotionSummary: null,
      manualReason: "Cliente frecuente", chargedAt: bogotaDateTime(yesterday, 750) },
  },
  shortSlot("A003", 540, 20, "charged"),
  shortSlot("A004", 560, 10, "charged", "Nico"),
  shortSlot("A005", 570, 20, "booked"),
  shortSlot("A006", 590, 10, "booked", "Pablo"),
  shortSlot("A007", 600, 20, "no_show", "Leo"),
  shortSlot("A008", 620, 20, "cancelled", "Tomás"),
  shortSlot("A009", nextSlot, 20, "booked", "Mateo"),
  {
    ...mockContact, ...cut, id: "A010", status: "booked",
    start: bogotaDateTime(yesterday, 660), end: bogotaDateTime(yesterday, 690),
    offered: { summary: discountedCut.promotionSummary, discountCOP: 5000 },
    charge: { listPriceCOP: cut.priceCOP, totalCOP: cut.priceCOP, discountCOP: 0, promotionSummary: null, manualReason: null,
      chargedAt: bogotaDateTime(yesterday, 690), usedOfferedPromotion: false },
  },
  {
    ...mockContact, ...cut, id: "A001", status: "booked", offered: null,
    start: bogotaDateTime(yesterday, 600), end: bogotaDateTime(yesterday, 630),
    charge: { ...discountedCut, chargedAt: bogotaDateTime(yesterday, 630) },
  },
  {
    ...mockContact, ...cut, id: "A002", status: "booked", charge: null, offered: null,
    start: bogotaDateTime(yesterday, 540), end: bogotaDateTime(yesterday, 570),
  },
]);

export function newClient(name: string, phone: string): ClientDetailResponse {
  return {
    id: crypto.randomUUID(), name, phone, createdAt: new Date().toISOString(), birthday: null, consent: null,
    promotions: [], visits: 0, upcoming: [], history: [],
  };
}

const birthday = new Date(addDays(today, 2));
const authorized = { at: new Date().toISOString(), source: "web" as const };
export const clients = ClientDetailResponse.array().parse([
  { ...newClient("Lucía Torres", "3101234567"), birthday: { day: birthday.getUTCDate(), month: birthday.getUTCMonth() + 1 }, consent: authorized },
  { ...newClient("Daniel Ríos", "3111234567"), consent: authorized },
  { ...newClient("Elena López", "3121234567"), birthday: { day: birthday.getUTCDate(), month: birthday.getUTCMonth() + 1 }, consent: authorized },
  newClient("Samuel Ruiz", "3201234567"),
  {
    ...newClient(mockContact.clientName, mockContact.clientPhone),
    id: mockContact.clientId,
  },
]);

// Cobros separados por dos semanas para mantener estable el avance de las fichas de ejemplo.
for (const [index, count] of [2, 6].entries()) {
  const client = clients[index]!;
  for (let i = 0; i < count; i++) {
    const date = addDays(today, -14 * (i + 1) - index);
    const end = bogotaDateTime(date, 630);
    mockAppointments.push(PanelAppointment.parse({
      ...cut, id: "A" + (100 + index * 10 + i), clientId: client.id, clientName: client.name, clientPhone: client.phone,
      status: "booked", start: bogotaDateTime(date, 600), end, offered: null,
      charge: i === count - 1 ? { ...discountedCut, chargedAt: end }
        : { listPriceCOP: cut.priceCOP, discountCOP: 0, totalCOP: cut.priceCOP, promotionSummary: null, manualReason: null, chargedAt: end },
    }));
  }
}

export const catalog = CatalogResponse.parse({
  businessHours: { days: [2, 3, 4, 5, 6], open: "09:00", close: "19:00", slotStepMin: 10 },
  barbers: [
    { id: "andres", name: "Andrés", specialty: "Barba y afeitado", photoUrl: "/img/barbers/andres.webp", workDays: [2, 3, 4, 5], serviceIds: ["barba", "corte", "corte-barba"] },
    { id: "carlos", name: "Carlos", specialty: "Fades y color", photoUrl: "/img/barbers/carlos.webp", workDays: [2, 3, 4, 5, 6], serviceIds: ["barba", "corte", "corte-barba"] },
    { id: "luis", name: "Luis", specialty: "Cortes clásicos", photoUrl: "/img/barbers/luis.webp", workDays: [3, 4, 5, 6], serviceIds: ["corte", "corte-barba"] },
  ],
  services: [
    { id: "barba", name: "Barba", description: "Perfilado, toalla caliente y aceite", imageUrl: "/img/services/barba.webp", durationMin: 20, priceCOP: 15000 },
    { id: "corte", name: "Corte", description: "Corte a máquina y tijera, lavado y peinado", imageUrl: "/img/services/corte.webp", durationMin: 30, priceCOP: 25000 },
    { id: "corte-barba", name: "Corte + barba", description: "Corte completo más arreglo de barba", imageUrl: "/img/services/corte-barba.webp", durationMin: 50, priceCOP: 35000 },
  ],
});

// Una reserva por barbero después de hoy, incluso si se abre la simulación al cierre.
// Son horas que slotsFor ya muestra ocupadas.
const nextCuts = [
  { id: "A020", barberId: "andres", clientName: "Bruno", start: 570 },
  { id: "A021", barberId: "carlos", clientName: "Diego", start: 780 },
  { id: "A022", barberId: "luis", clientName: "Iván", start: 900 },
];
for (const { id, barberId, clientName, start } of nextCuts) {
  const barber = catalog.barbers.find((b) => b.id === barberId)!;
  const date = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1))
    .find((day) => barber.workDays.includes(weekdayOf(day)))!;
  mockAppointments.push(PanelAppointment.parse({
    ...cut, id, barberId, barberName: barber.name, clientId: null, clientName, clientPhone: null,
    status: "booked", start: bogotaDateTime(date, start), end: bogotaDateTime(date, start + 30), offered: null, charge: null,
  }));
}

/**
 * Tokens especiales para probar cada estado sin API (los tokens reales tienen 43 caracteres):
 *   /reservar?t=demo      → sesión válida del cliente "Mateo" (a propósito, ningún barbero se llama así)
 *   /reservar?t=vencido   → 410 SESSION_EXPIRED
 *   /reservar?t=usado     → 410 SESSION_USED
 *   cualquier otro        → 404 SESSION_NOT_FOUND
 */
export const MOCK_TOKENS = { valid: "demo", expired: "vencido", used: "usado" } as const;

/** Hora que siempre responde 409 al reservar, para probar "esa hora se acaba de ocupar". */
export const CONFLICT_TIME = "11:00";

/** Horarios de un día: cada 30 min de 9:00 a 18:30, con algunos "ocupados" que no aparecen. */
export function slotsFor(barberName: string, serviceName: string, date: string) {
  const taken = new Set(["09:30", "13:00", "15:00"]);
  const slots: string[] = [];
  for (let m = 9 * 60; m <= 18 * 60 + 30; m += 30) {
    const hhmm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    if (!taken.has(hhmm)) slots.push(`${date}T${hhmm}:00-05:00`);
  }
  return SlotsResponse.parse({ date, barber: barberName, service: serviceName, slots });
}

/** La barbería de la sesión (fase 5b): la web toma de aquí el nombre, la dirección y el tema. */
export const mockShop: PublicShop = {
  slug: "filo",
  name: "Filo Barber Club",
  address: "Calle 30 # 8-15, Getsemaní, Cartagena (dirección ficticia)",
  mapsUrl: null,
  phone: null,
  whatsapp: null,
  instagram: null,
  tiktok: null,
  about: null,
  hoursText: "Martes a sábado de 9:00 a 19:00",
  theme: "vino",
  photoFrame: "arco",
  logoUrl: null,
};
