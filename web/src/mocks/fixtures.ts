// Datos simulados con la forma EXACTA del contrato. Se validan con .parse() al cargarse:
// si alguien cambia el contrato y no estos datos, la web falla al arrancar con un error claro.

import { CatalogResponse, PanelAppointment, SlotsResponse, type PublicShop } from "@contract";
import { addDays, bogotaDateTime, todayInBogota } from "../dates";

export const promotionSettings = { enabled: false };

const yesterday = addDays(todayInBogota(), -1);
export const mockContact = { clientId: crypto.randomUUID(), clientName: "José Peña", clientPhone: "3001234567" };
const cut = { barberId: "carlos", barberName: "Carlos", serviceId: "corte", serviceName: "Corte", priceCOP: 25000 };

export const mockAppointments = PanelAppointment.array().parse([
  {
    ...mockContact, ...cut, id: "A001", status: "booked",
    start: bogotaDateTime(yesterday, 600), end: bogotaDateTime(yesterday, 630),
    charge: { totalCOP: cut.priceCOP, chargedAt: bogotaDateTime(yesterday, 630) },
  },
  {
    ...mockContact, ...cut, id: "A002", status: "booked", charge: null,
    start: bogotaDateTime(yesterday, 540), end: bogotaDateTime(yesterday, 570),
  },
]);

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
  theme: "mafia",
  logoUrl: null,
};
