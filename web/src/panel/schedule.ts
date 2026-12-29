// Ayudas para mostrar y editar horarios de barberos (fase 4). Sin React: fáciles de probar.

import type { HoursRange, TimeOffResponse } from "../../../src/api/contract";
import { addDays, clockLabelWithPeriod, dayNumber, minutesOf, monthLabel, toMinutes, weekdayLabel } from "../dates";

/** La semana como la piensa una barbería: de lunes a domingo (0 = domingo, igual que la API). */
export const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
export const DAY_NAMES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

export type Range = { start: string; end: string };
export type Week = Record<number, Range[]>;

/** Lista de la API → un arreglo de tramos por día, en orden. */
export function toWeek(hours: HoursRange[]): Week {
  const week: Week = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const h of hours) week[h.weekday]!.push({ start: h.start, end: h.end });
  for (const d of WEEK) week[d]!.sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
  return week;
}

/** Al revés: lo que se manda en PUT …/hours. */
export const fromWeek = (week: Week): HoursRange[] => WEEK.flatMap((weekday) => week[weekday]!.map((r) => ({ weekday, ...r })));

const shortClock = (hhmm: string) => {
  const m = toMinutes(hhmm);
  return `${Math.floor(m / 60)}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""}`;
};
const rangesText = (ranges: Range[]) => ranges.map((r) => `${shortClock(r.start)}–${shortClock(r.end)}`).join(" y ");

/** "Mar a sáb 9–19" · "Lun 9–12 y 14–19; mié a vie 9–19". Días seguidos con el mismo horario se juntan. */
export function summarizeWeek(hours: HoursRange[]): string {
  const week = toWeek(hours);
  const days = WEEK.filter((d) => week[d]!.length > 0);
  if (days.length === 0) return "Sin horario: no recibe citas";
  const parts: string[] = [];
  for (let i = 0; i < days.length; ) {
    const text = rangesText(week[days[i]!]!);
    let j = i;
    while (j + 1 < days.length && WEEK.indexOf(days[j + 1]!) === WEEK.indexOf(days[j]!) + 1 && rangesText(week[days[j + 1]!]!) === text) j++;
    const name = (d: number) => DAY_NAMES[d]!.slice(0, 3).toLowerCase();
    parts.push(`${i === j ? name(days[i]!) : `${name(days[i]!)} a ${name(days[j]!)}`} ${text}`);
    i = j + 1;
  }
  const s = parts.join("; ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Mensaje para el primer problema del horario, o undefined si está bien. */
export function weekProblem(week: Week): string | undefined {
  for (const d of WEEK) {
    const ranges = week[d]!;
    for (const r of ranges) {
      if (!r.start || !r.end) return `${DAY_NAMES[d]}: completa la hora de inicio y de fin.`;
      if (toMinutes(r.start) >= toMinutes(r.end)) return `${DAY_NAMES[d]}: cada tramo debe terminar después de empezar.`;
      if (toMinutes(r.start) % 5 || toMinutes(r.end) % 5) return `${DAY_NAMES[d]}: usa horas en múltiplos de 5 minutos.`;
    }
    for (let i = 1; i < ranges.length; i++) {
      if (toMinutes(ranges[i]!.start) < toMinutes(ranges[i - 1]!.end)) return `${DAY_NAMES[d]}: dos tramos se pisan.`;
    }
  }
  return undefined;
}

const dateLabel = (date: string) => `${weekdayLabel(date)} ${dayNumber(date)} ${monthLabel(date).slice(0, 3)}`;

/** ¿Es una ausencia de días completos (de 00:00 a 00:00)? */
export const isAllDay = (t: Pick<TimeOffResponse, "start" | "end">) => minutesOf(t.start) === 0 && minutesOf(t.end) === 0;

/** "jue 18 dic, 9:00 a. m. – 1:00 p. m." · "jue 18 dic – sáb 20 dic (todo el día)". */
export function timeOffLabel(t: Pick<TimeOffResponse, "start" | "end">): string {
  const from = t.start.slice(0, 10);
  const to = t.end.slice(0, 10);
  if (isAllDay(t)) {
    const last = addDays(to, -1);
    return last === from ? `${dateLabel(from)} (todo el día)` : `${dateLabel(from)} – ${dateLabel(last)} (todo el día)`;
  }
  const a = clockLabelWithPeriod(minutesOf(t.start));
  const b = clockLabelWithPeriod(minutesOf(t.end));
  return from === to ? `${dateLabel(from)}, ${a} – ${b}` : `${dateLabel(from)} ${a} – ${dateLabel(to)} ${b}`;
}
