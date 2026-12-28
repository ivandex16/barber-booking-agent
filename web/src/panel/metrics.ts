// Números del Inicio, calculados en la web con la agenda de la semana (sin endpoint nuevo).
// Sin React: fáciles de revisar y de probar.

import type { AgendaResponse } from "../../../src/api/contract";
import { addDays, minutesOf, toMinutes, weekdayOf } from "../dates";

type Barber = AgendaResponse["barbers"][number];

/** Minutos de una ausencia que caen dentro del día `date` (0 a 1440). */
function timeOffWindow(t: AgendaResponse["timeOff"][number], date: string): [number, number] | undefined {
  if (t.start.slice(0, 10) > date || t.end <= `${date}T00:00`) return undefined;
  const from = t.start.slice(0, 10) < date ? 0 : minutesOf(t.start);
  const to = t.end.slice(0, 10) > date ? 24 * 60 : minutesOf(t.end);
  return to > from ? [from, to] : undefined;
}

/** Tramos en que el barbero atiende ese día, ya sin sus ausencias. En minutos. */
export function workingWindows(agenda: AgendaResponse, barber: Barber, date: string): Array<[number, number]> {
  if (!barber.active) return [];
  const day = weekdayOf(date);
  let windows: Array<[number, number]> = barber.hours.filter((h) => h.weekday === day).map((h) => [toMinutes(h.start), toMinutes(h.end)]);
  for (const t of agenda.timeOff.filter((x) => x.barberId === barber.id)) {
    const w = timeOffWindow(t, date);
    if (!w) continue;
    windows = windows.flatMap(([a, b]): Array<[number, number]> => {
      if (w[1] <= a || w[0] >= b) return [[a, b]];
      return [
        [a, Math.max(a, w[0])],
        [Math.min(b, w[1]), b],
      ].filter(([x, y]) => y! > x!) as Array<[number, number]>;
    });
  }
  return windows;
}

/** Ausencias del barbero en ese día (para "Ausente 3–5 p. m."). */
export const absencesOn = (agenda: AgendaResponse, barberId: string, date: string) =>
  agenda.timeOff
    .filter((t) => t.barberId === barberId)
    .map((t) => ({ t, w: timeOffWindow(t, date) }))
    .filter((x): x is { t: AgendaResponse["timeOff"][number]; w: [number, number] } => !!x.w);

const live = (agenda: AgendaResponse, date: string) => agenda.appointments.filter((a) => a.start.slice(0, 10) === date && a.status !== "cancelled");

export interface DayStats {
  booked: number;
  expectedCOP: number;
  chargedCOP: number;
  hasCharges: boolean;
  /** 0–100, o undefined si nadie trabaja ese día. */
  occupancy?: number;
  freeMinutes: number;
}

export function dayStats(agenda: AgendaResponse, date: string): DayStats {
  const appts = live(agenda, date).filter((a) => a.status === "booked");
  const charges = agenda.appointments.flatMap((a) => a.charge ?? [])
    .concat(agenda.earlierCharges ?? [])
    .filter((charge) => charge.chargedAt.slice(0, 10) === date);
  let capacity = 0;
  for (const b of agenda.barbers) for (const [a, z] of workingWindows(agenda, b, date)) capacity += z - a;
  const used = appts.reduce((sum, a) => sum + (minutesOf(a.end) - minutesOf(a.start)), 0);
  return {
    booked: appts.length,
    chargedCOP: charges.reduce((sum, c) => sum + c.totalCOP, 0),
    hasCharges: charges.length > 0,
    expectedCOP: appts.reduce((sum, a) => sum + a.priceCOP, 0),
    occupancy: capacity > 0 ? Math.min(100, Math.round((used / capacity) * 100)) : undefined,
    freeMinutes: Math.max(0, capacity - used),
  };
}

/** Citas por día (lunes a domingo) que no se cancelaron. */
export function weekCounts(agenda: AgendaResponse, monday: string): Array<{ date: string; count: number }> {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    return { date, count: live(agenda, date).length };
  });
}

export const noShowsBetween = (agenda: AgendaResponse) => agenda.appointments.filter((a) => a.status === "no_show").length;
