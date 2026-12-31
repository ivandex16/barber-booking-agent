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

export function resultLine(result?: PromotionResultsResponse["results"][number]) {
  if (!result) return "Sin usos en este periodo";
  const { newClients } = result;
  const line = totalsLine(result);
  if (!newClients) return line;
  return line + (newClients === 1 ? " · 1 cliente nuevo" : ` · ${newClients} clientes nuevos`);
}

export function periodTotal(results: PromotionResultsResponse["results"]) {
  let uses = 0;
  let discount = 0;
  for (const result of results) {
    uses += result.uses;
    discount += result.discountCOP;
  }
  return uses ? `${uses} ${uses === 1 ? "uso" : "usos"} · ${cop(discount)} descontados` : "Sin usos en este periodo";
}

export function manualResultLine(manual: PromotionResultsResponse["manual"]) {
  return manual.uses > 0 ? `${cop(manual.discountCOP)} descontados · ${manual.uses} en total` : null;
}

export function personLine({ name, uses, discountCOP }: NonNullable<PromotionResultsResponse["manual"]["byPerson"]>[number]) {
  return `${name}: ${uses} ${uses === 1 ? "descuento" : "descuentos"} · ${cop(discountCOP)}`;
}

function totalsLine({ uses, discountCOP, totalCOP }: PromotionResultsResponse["manual"]) {
  return `${uses} ${uses === 1 ? "uso" : "usos"} · ${cop(discountCOP)} descontados · ${cop(totalCOP)} cobrados`;
}
