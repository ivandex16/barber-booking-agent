// R2. El motor recibe solo los datos necesarios para calcular cada alternativa de cobro.
import { promotionKind, type AppointmentPromotions, type Birthday, type ClientPromotion, type Promotion, type PromotionBody } from "./contract";
import { toBogotaParts, weekdayOf } from "./time";

export type PromotionAppointment = {
  serviceId: string;
  barberId: string;
  priceCOP: number;
  start: Date;
  createdAt: Date | null;
};
export type PromotionClient = { hasConsent: boolean; birthday: Birthday | null };
export type ChargedVisit = { serviceId: string; chargedAt: Date; promotionId: string | null };
type VisitDay = ChargedVisit & { day: Date };
export type EnginePromotion = PromotionBody & Pick<Promotion, "id" | "status"> & {
  usesTotal: number;
  usesByClient: number;
};

const dayMs = 86_400_000;
const birthdayLabel = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "long", timeZone: "UTC" });

// Fechas civiles de Bogotá representadas a medianoche UTC para operar con días completos.
// El día 29 de febrero y los vencimientos a fin de mes se ajustan al último día disponible.
function calendarDay(year: number, month: number, day: number) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Date.UTC(year, month - 1, Math.min(day, last));
}

function birthdayWindow(birthday: Birthday | null, date: number, margin: number, ahead = 0) {
  if (!birthday) return;
  const { day, month } = birthday;
  const year = new Date(date).getUTCFullYear();
  for (const y of [year - 1, year, year + 1]) {
    const celebration = calendarDay(y, month, day);
    const from = celebration - margin * dayMs;
    const to = celebration + margin * dayMs;
    if (date <= to && from <= date + ahead * dayMs) return { celebration, from, to };
  }
}

function expiresOn(day: Date, months: number) {
  return calendarDay(day.getUTCFullYear(), day.getUTCMonth() + 1 + months, day.getUTCDate());
}

// Las visitas llegan por hora de cobro. La tarjeta se reinicia antes de contar el sello del canje.
function stampCount(p: PromotionBody & { id: string }, visits: readonly VisitDay[], date: number) {
  const earns = (id: string) => !p.stampServiceIds || p.stampServiceIds.includes(id);
  const { stampsExpireMonths: months, stampsExpiryMode, redeemVisitEarnsStamp } = p;
  let stamps = 0;
  let expiry = Infinity;
  for (const visit of visits) {
    if (visit.promotionId === p.id) {
      stamps = 0;
      expiry = Infinity;
      if (!redeemVisitEarnsStamp) continue;
    }
    if (!earns(visit.serviceId)) continue;
    const { day } = visit;
    if (months !== null) {
      if (stampsExpiryMode === "each") {
        const end = expiresOn(day, months);
        if (date >= end) continue;
        if (!stamps) expiry = end;
      } else if (!stamps || day.getTime() >= expiry) {
        stamps = 0;
        expiry = expiresOn(day, months);
      }
    }
    stamps++;
  }
  return { stamps: date >= expiry ? 0 : stamps, expiry, earns };
}

function stampReason(p: EnginePromotion, visits: readonly VisitDay[], date: number, serviceId: string) {
  const { stamps, earns } = stampCount(p, visits, date);
  const n = p.conditionValue!;
  if (stamps >= n) return `Ya reunió ${stamps} sellos.`;
  if (p.stampsRewardOn === "completing" && stamps === n - 1 && earns(serviceId)) {
    return `Con esta visita completa ${n} sellos.`;
  }
}

function reasonFor(p: EnginePromotion, appointment: PromotionAppointment, client: PromotionClient | null,
  visits: readonly VisitDay[], date: number) {
  const n = p.conditionValue!;
  switch (p.conditionKind) {
    case "always": return "La promoción está vigente para este servicio y barbero en el horario de la cita.";
    case "advance":
      if (appointment.createdAt && appointment.start.getTime() - appointment.createdAt.getTime() >= n * 3_600_000) {
        return `Reservó con al menos ${n} ${n === 1 ? "hora" : "horas"} de anticipación.`;
      }
      return;
    case "birthday": {
      const window = birthdayWindow(client?.birthday ?? null, date, n);
      if (window) return `Celebra su cumpleaños el ${birthdayLabel.format(window.celebration)}.`;
      return;
    }
    case "visits": return stampReason(p, visits, date, appointment.serviceId);
    case "first_visit": return visits.length === 0 ? "Es su primera visita." : undefined;
    case "win_back": {
      if (!visits.length) return;
      const last = visits[visits.length - 1]!;
      const days = (date - last.day.getTime()) / dayMs;
      if (days >= n) return `Han pasado ${days} días desde su última visita.`;
    }
  }
}

function discount(p: EnginePromotion, price: number) {
  switch (p.rewardKind) {
    case "amount": return Math.min(price, p.rewardValue!);
    case "percent": {
      const exact = price * p.rewardValue! / 100;
      const step = p.discountRounding;
      return step === 1 ? Math.round(exact) : Math.floor(exact / step) * step;
    }
    case "fixed_price": return price - p.rewardValue!;
    case "free": return price;
  }
}

function visitDays(visitas: readonly ChargedVisit[]) {
  return visitas
    .map((v) => ({ ...v, day: new Date(toBogotaParts(v.chargedAt).date) }))
    .sort((a, b) => a.chargedAt.getTime() - b.chargedAt.getTime());
}

const isoDay = (day: number) => new Date(day).toISOString().slice(0, 10);

export function clientProgress(
  ficha: PromotionClient | null, visitas: readonly ChargedVisit[],
  promociones: readonly (PromotionBody & Pick<Promotion, "id" | "status" | "summary"> & { rewardSummary: string })[],
  hoy: Date,
): ClientPromotion[] {
  if (!ficha?.hasConsent) return [];
  const { date } = toBogotaParts(hoy);
  const today = Date.parse(date);
  const visits = visitDays(visitas);
  const results: ClientPromotion[] = [];
  for (const p of promociones) {
    if (p.status !== "active" || (p.validFrom && date < p.validFrom) || (p.validTo && date > p.validTo)) continue;
    const base = { promotionId: p.id, name: p.name, summary: p.summary };
    const n = p.conditionValue!;
    if (p.conditionKind === "visits") {
      const { stamps, expiry } = stampCount(p, visits, today);
      if (stamps) results.push({
        ...base, kind: "stamps", stamps, needed: n, ready: stamps >= n,
        rewardSummary: p.rewardSummary, rewardOn: p.stampsRewardOn,
        stampsExpiryMode: p.stampsExpiryMode, expiresOn: Number.isFinite(expiry) ? isoDay(expiry) : null,
      });
    } else if (p.conditionKind === "birthday") {
      const window = birthdayWindow(ficha.birthday, today, n, 30);
      if (window) results.push({
        ...base, kind: "birthday", rewardSummary: p.rewardSummary,
        celebration: isoDay(window.celebration), from: isoDay(window.from), to: isoDay(window.to),
      });
    }
  }
  return results;
}

/** La promesa de la reserva compite con los descuentos actuales, nunca se suma. */
export function withBookingOffer(current: AppointmentPromotions, priceCOP: number,
  saved: { promotionId: string; name: string; discountCOP: number }): AppointmentPromotions {
  const discountCOP = Math.min(saved.discountCOP, priceCOP);
  const index = current.findIndex((p) => p.promotionId === saved.promotionId);
  if (!discountCOP || (index >= 0 && current[index]!.discountCOP > discountCOP)) return current;
  const result = [...current];
  result[index < 0 ? result.length : index] = {
    ...saved, kind: "calendar", reason: "Se le mostró al reservar.", discountCOP, totalCOP: priceCOP - discountCOP,
  };
  return result.sort((a, b) => b.discountCOP - a.discountCOP);
}

/** Las visitas recibidas son todas las ya cobradas antes de este cobro, incluso si la cita ya empezó. */
export function promotionsFor(
  cita: PromotionAppointment, ficha: PromotionClient | null, visitas: readonly ChargedVisit[],
  promociones: readonly EnginePromotion[], _ahora: Date,
): AppointmentPromotions {
  const { date, minutes } = toBogotaParts(cita.start);
  const weekday = weekdayOf(date);
  const appointmentDay = Date.parse(date);
  const previous = ficha?.hasConsent ? visitDays(visitas) : [];
  const results: AppointmentPromotions = [];
  for (const p of promociones) {
    if (p.status !== "active") continue;
    const kind = promotionKind(p.conditionKind);
    if (kind === "personal" && !ficha?.hasConsent) continue;
    if (p.serviceIds && !p.serviceIds.includes(cita.serviceId)) continue;
    if (p.barberIds && !p.barberIds.includes(cita.barberId)) continue;
    if ((p.validFrom && date < p.validFrom) || (p.validTo && date > p.validTo)) continue;
    if (p.weekdays && !p.weekdays.includes(weekday)) continue;
    if (p.startMin !== null && (minutes < p.startMin || minutes >= p.endMin!)) continue;
    if (p.maxUsesTotal !== null && p.usesTotal >= p.maxUsesTotal) continue;
    if (p.maxUsesPerClient !== null && (ficha ? p.usesByClient >= p.maxUsesPerClient : p.walkInWithClientCap === "deny")) continue;

    const discountCOP = discount(p, cita.priceCOP);
    if (discountCOP <= 0) continue;
    const reason = reasonFor(p, cita, ficha, previous, appointmentDay);
    if (reason) results.push({
      promotionId: p.id, name: p.name, kind, reason, discountCOP, totalCOP: cita.priceCOP - discountCOP,
    });
  }
  // El orden estable conserva el desempate de la consulta. Cada total parte del precio original.
  return results.sort((a, b) => b.discountCOP - a.discountCOP);
}
