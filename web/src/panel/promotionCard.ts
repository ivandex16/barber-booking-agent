import { promotionDays, promotionRewardSummary, promotionTime, type PromotionBody } from "../../../src/api/contract";

function schedule({ weekdays, startMin, endMin }: PromotionBody) {
  const parts = [];
  if (weekdays) parts.push(promotionDays(weekdays));
  if (startMin !== null && endMin !== null) {
    const start = promotionTime(startMin);
    const end = promotionTime(endMin);
    const suffix = start.match(/ [ap]\. m\.$/)?.[0];
    const from = suffix && end.endsWith(suffix) ? start.slice(0, -suffix.length) : start;
    parts.push(`de ${from} a ${end}`);
  }
  return parts;
}

export function promotionPhrase(p: PromotionBody, services: Record<string, string>, includeSchedule = false) {
  const reward = promotionRewardSummary(p, services, true);
  const n = p.conditionValue;
  let phrase: string;
  switch (p.conditionKind) {
    case "visits":
      phrase = p.stampsRewardOn === "completing"
        ? `La visita ${n} tiene ${reward}`
        : `Con ${n} sellos, la siguiente visita tiene ${reward}`;
      break;
    case "birthday": phrase = `${reward} en su cumpleaños`; break;
    case "first_visit": phrase = `${reward} en su primera visita`; break;
    case "win_back": phrase = `${reward} si no viene hace ${n} días`; break;
    case "advance": phrase = `${reward} si reserva con ${n} ${n === 1 ? "hora" : "horas"} de anticipación`; break;
    case "always": phrase = reward; break;
  }
  if (includeSchedule || p.conditionKind === "always") phrase = [phrase, ...schedule(p)].join(", ");
  return phrase.charAt(0).toUpperCase() + phrase.slice(1).replace(/\.?$/, ".");
}
