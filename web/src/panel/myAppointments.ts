import type { MyAppointment } from "../../../src/api/contract";
import { addDays, todayInBogota } from "../dates";

export function inBarberRange(day: string, today: string) {
  return day >= today && day <= addDays(today, 7);
}

export function barberDay(day: string | undefined, today: string) {
  return day && inBarberRange(day, today) ? day : today;
}

export function reportState(a: MyAppointment, now: Date) {
  if (a.status === "attended" || a.start.slice(0, 10) !== todayInBogota(now)) return "hidden";
  if (a.report) return "sent";
  return now.getTime() >= Date.parse(a.start) + 15 * 60_000 ? "ready" : "waiting";
}
