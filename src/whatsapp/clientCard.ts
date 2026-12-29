import { setTimeout as delay } from "node:timers/promises";
import type { ClientPromotion } from "../api/contract";

export type ClientCard = (phone: string) => Promise<ClientPromotion[]>;
export type Stamps = Extract<ClientPromotion, { kind: "stamps" }>;
const day = new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", day: "numeric", month: "long" });

const keywords = new Set(["sellos", "sello", "tarjeta", "puntos"]);
const fillers = new Set(["mi", "mis", "ver", "quiero", "cuantos", "llevo", "tengo", "consultar", "por", "favor", "la", "el", "de"]);

export function asksForCard(text: string) {
  const words = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length > 5 || words.some((word) => !keywords.has(word) && !fillers.has(word))) return false;
  return words.some((word) => keywords.has(word)) || /\bcuantos llevo\b/.test(words.join(" "));
}

export function hasReward(p: Stamps) {
  return p.ready || (p.rewardOn === "completing" && p.stamps === p.needed - 1);
}

export function stampReward(p: Stamps) {
  return p.rewardSummary.replace(/^(\d+ %) de descuento/, "$1");
}

export function stampExpiry(p: Stamps) {
  if (!p.expiresOn) return "";
  const subject = p.stampsExpiryMode === "card" ? "Tu tarjeta" : "El próximo sello";
  return `${subject} vence el ${day.format(new Date(p.expiresOn))}.`;
}

export function stampNextVisit(p: Stamps) {
  const reward = stampReward(p);
  if (p.ready) return `¡Completaste tu tarjeta! En tu próxima visita tienes ${reward}.`;
  const left = p.needed - p.stamps;
  return hasReward(p)
    ? `Tu próxima visita completa la tarjeta y tiene ${reward}.`
    : `Te ${left === 1 ? "falta" : "faltan"} ${left} para ${reward}.`;
}

export function cardText(shop: string, card: readonly ClientPromotion[]) {
  if (!card.length) {
    return `Todavía no tienes sellos en ${shop}. Se suman cada vez que te atienden. Si quieres agendar, escribe *hola*.`;
  }
  const multiple = card.filter((p) => p.kind === "stamps").length > 1;
  const lines = [`🎟️ *Tu tarjeta en ${shop}*`];
  for (const p of card) {
    if (p.kind === "birthday") {
      lines.push(`🎂 Por tu cumpleaños tienes ${p.rewardSummary} hasta el ${day.format(new Date(p.to))}.`);
      continue;
    }
    const title = multiple ? `*${p.name}* · ` : "";
    const count = p.ready ? "" : `Llevas *${p.stamps} de ${p.needed}* sellos. `;
    const expiry = stampExpiry(p);
    lines.push(title + count + stampNextVisit(p) + (expiry ? (multiple ? " " : "\n") + expiry : ""));
  }
  return lines.join("\n");
}

/** Un dato opcional no debe retrasar el saludo ni la confirmación. */
export async function optionalCardInfo<T>(read: () => Promise<T>): Promise<T | undefined> {
  const controller = new AbortController();
  try {
    return await Promise.race([read(), delay(750, undefined, { signal: controller.signal })]);
  } catch {
    return undefined;
  } finally {
    controller.abort();
  }
}
