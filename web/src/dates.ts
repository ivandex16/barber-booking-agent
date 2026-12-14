// Fechas en la zona de la barbería (America/Bogota), sin librerías.
// Una fecha "de calendario" se maneja como texto YYYY-MM-DD; así no la mueve la zona horaria del celular.

export const TIME_ZONE = "America/Bogota";

/** Hoy en Bogotá como YYYY-MM-DD (en-CA formatea justo así). */
export function todayInBogota(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** "2026-12-31" + 1 → "2027-01-01". Se calcula al mediodía UTC para no cruzar de día por la zona. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = domingo … 6 = sábado (igual que workDays en la API). */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", ...opts });
const weekdayShort = fmt({ weekday: "short" });
const monthLong = fmt({ month: "long" });
const longDate = fmt({ weekday: "long", day: "numeric", month: "long" });

/** "mar" */
export const weekdayLabel = (date: string) => weekdayShort.format(new Date(`${date}T12:00:00Z`)).replace(".", "");
/** "diciembre" */
export const monthLabel = (date: string) => monthLong.format(new Date(`${date}T12:00:00Z`));
/** "martes, 15 de diciembre" */
export const longDateLabel = (date: string) => longDate.format(new Date(`${date}T12:00:00Z`));
/** "15" */
export const dayNumber = (date: string) => String(Number(date.slice(8, 10)));

/** "09:00" → 540 */
export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** 540 → "09:00" */
export const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** 870 → "2:30" (12 h sin a. m./p. m.: la pantalla ya agrupa en Mañana y Tarde). */
export function clockLabel(min: number): string {
  const h = Math.floor(min / 60) % 12 || 12;
  return `${h}:${String(min % 60).padStart(2, "0")}`;
}

/** 870 → "2:30 p. m." */
export const clockLabelWithPeriod = (min: number) => `${clockLabel(min)} ${min < 12 * 60 ? "a. m." : "p. m."}`;

/** Instante con offset de Bogotá que espera la API: ("2026-12-15", 600) → "2026-12-15T10:00:00-05:00" */
export const bogotaDateTime = (date: string, min: number) => `${date}T${toHHMM(min)}:00-05:00`;

/** Minutos del día de un instante de la API: "2026-12-15T10:30:00-05:00" → 630 */
export const minutesOf = (instant: string) => toMinutes(instant.slice(11, 16));

/** Minutos que ya pasaron hoy en Bogotá. */
export function nowMinutesInBogota(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  return toMinutes(parts);
}
