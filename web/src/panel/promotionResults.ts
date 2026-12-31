import type { PromotionResultsQuery, PromotionResultsResponse } from "../../../src/api/contract";
import { addDays, todayInBogota } from "../dates";
import { cop } from "../format";

export type Period = "current" | "previous" | "last90";
export const periods: { id: Period; label: string }[] = [
  { id: "current", label: "Este mes" },
  { id: "previous", label: "Mes pasado" },
  { id: "last90", label: "Últimos 90 días" },
];

export function resultsRange(period: Period, now = new Date()): PromotionResultsQuery {
  const today = todayInBogota(now);
  if (period === "last90") return { from: addDays(today, -89), to: today };
  const first = today.slice(0, 8) + "01";
  if (period === "current") return { from: first, to: today };
  const to = addDays(first, -1);
  return { from: to.slice(0, 8) + "01", to };
}

export const periodText = { current: "este mes", previous: "el mes pasado", last90: "en 90 días" };

export function resultLines(period: Period, result?: PromotionResultsResponse["results"][number]) {
  const when = periodText[period];
  if (!result?.uses) return { title: `Sin usos ${when}` };
  const { uses, discountCOP, totalCOP, newClients } = result;
  const clients = newClients === 1 ? "1\u00a0cliente nuevo" : `${newClients}\u00a0clientes nuevos`;
  return {
    title: `${uses} ${uses === 1 ? "uso" : "usos"} ${when}`,
    discount: `${cop(discountCOP)}\u00a0descontados`,
    details: `${cop(totalCOP)}\u00a0cobrados` + (newClients ? ` · ${clients}` : ""),
  };
}

export function periodTotal(results: PromotionResultsResponse["results"]) {
  let uses = 0;
  let discount = 0;
  for (const result of results) {
    uses += result.uses;
    discount += result.discountCOP;
  }
  return { uses, discount: cop(discount) };
}

export function manualResultLine(manual: PromotionResultsResponse["manual"]) {
  return manual.uses > 0 ? { discount: cop(manual.discountCOP), count: `${manual.uses} en total` } : null;
}

export function personLine({ name, uses, discountCOP }: NonNullable<PromotionResultsResponse["manual"]["byPerson"]>[number]) {
  return `${name}: ${uses} ${uses === 1 ? "descuento" : "descuentos"} · ${cop(discountCOP)}`;
}
