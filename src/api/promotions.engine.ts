// R2. El motor recibe solo los datos necesarios para calcular cada alternativa de cobro.
import { promotionKind, type AppointmentPromotions, type Birthday, type Promotion, type PromotionBody } from "./contract";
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
  stampsRewardOn?: "next" | "completing"; // Por defecto, en la siguiente visita.
  walkInWithClientCap?: "allow" | "deny"; // Por defecto, se permite sin conteo individual.
  redeemVisitEarnsStamp?: boolean;
  stampsExpiryMode?: "each" | "card";
  discountRounding?: 1 | 100 | 1000;
};

const dayMs = 86_400_000;
const birthdayLabel = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "long", timeZone: "UTC" });

// Fechas civiles de Bogotá representadas a medianoche UTC para operar con días completos.
// El día 29 de febrero y los vencimientos a fin de mes se ajustan al último día disponible.
function calendarDay(year: number, month: number, day: number) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Date.UTC(year, month - 1, Math.min(day, last));
}

function birthdayReason(birthday: Birthday | null, date: number, margin: number) {
  if (!birthday) return;
  const { day, month } = birthday;
  const year = new Date(date).getUTCFullYear();
  for (const y of [year - 1, year, year + 1]) {
    const celebration = calendarDay(y, month, day);
    if (Math.abs(celebration - date) <= margin * dayMs) {
      return `Celebra su cumpleaños el ${birthdayLabel.format(celebration)}.`;
    }
  }
}

function expiresOn(day: Date, months: number) {
  return calendarDay(day.getUTCFullYear(), day.getUTCMonth() + 1 + months, day.getUTCDate());
}

// Las visitas llegan por hora de cobro. La tarjeta se reinicia antes de contar el sello del canje.
function stampReason(p: EnginePromotion, visits: readonly VisitDay[], date: number, serviceId: string) {
  const earns = (id: string) => !p.stampServiceIds || p.stampServiceIds.includes(id);
  const { stampsExpireMonths: months, stampsExpiryMode = "each", redeemVisitEarnsStamp = false } = p;
  let stamps = 0;
  let cardExpiry = Infinity;
  for (const visit of visits) {
    if (visit.promotionId === p.id) {
      stamps = 0;
      cardExpiry = Infinity;
      if (!redeemVisitEarnsStamp) continue;
    }
    if (!earns(visit.serviceId)) continue;
    const { day } = visit;
    if (months !== null) {
      if (stampsExpiryMode === "each") {
        if (date >= expiresOn(day, months)) continue;
      } else if (!stamps || day.getTime() >= cardExpiry) {
        stamps = 0;
        cardExpiry = expiresOn(day, months);
      }
    }
    stamps++;
  }
  if (date >= cardExpiry) stamps = 0;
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
    case "birthday": return birthdayReason(client?.birthday ?? null, date, n);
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
      const step = p.discountRounding ?? 1;
      return step === 1 ? Math.round(exact) : Math.floor(exact / step) * step;
    }
    case "fixed_price": return price - p.rewardValue!;
    case "free": return price;
  }
}

/** Los topes usan todos los canjes. Solo los cobros anteriores a la cita cuentan como historial. */
export function promotionsFor(
  cita: PromotionAppointment, ficha: PromotionClient | null, visitas: readonly ChargedVisit[],
  promociones: readonly EnginePromotion[], _ahora: Date,
): AppointmentPromotions {
  const { date, minutes } = toBogotaParts(cita.start);
  const weekday = weekdayOf(date);
  const appointmentDay = Date.parse(date);
  const previous = ficha?.hasConsent ? visitas.filter((v) => v.chargedAt < cita.start)
    .map((v) => ({ ...v, day: new Date(toBogotaParts(v.chargedAt).date) }))
    .sort((a, b) => a.chargedAt.getTime() - b.chargedAt.getTime()) : [];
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
