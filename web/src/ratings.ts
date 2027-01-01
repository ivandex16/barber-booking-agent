import { todayInBogota } from "./dates";

export function ratingMonth(now: Date) {
  const desde = todayInBogota(now).slice(0, 7) + "-01";
  const last = new Date(desde);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return { desde, hasta: last.toISOString().slice(0, 10) };
}

export const starLabel = (stars: number) =>
  `${stars.toLocaleString("es-CO", { maximumFractionDigits: 1 })} ${stars === 1 ? "estrella" : "estrellas"}`;
