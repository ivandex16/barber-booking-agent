import type { ClientPromotion } from "../../../src/api/contract";

const day = new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", day: "numeric", month: "long" });
const fullDay = new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", dateStyle: "long" });
const ready = "Ya puede canjear su premio.";

const completing = "Su próxima visita completa la tarjeta.";
const completesNext = (p: ClientPromotion) =>
  p.kind === "stamps" && p.rewardOn === "completing" && p.stamps === p.needed - 1;

export function promotionLine(p: ClientPromotion, all: readonly ClientPromotion[], today: string) {
  const year = today.slice(0, 4);
  const label = (iso: string) => (iso.slice(0, 4) === year ? day : fullDay).format(new Date(iso));
  const distinguish = all.some((other) => other.kind === p.kind && other.promotionId !== p.promotionId);
  if (p.kind === "birthday") {
    const prefix = distinguish ? p.name + " · " : "";
    const range = p.from === p.to ? "" : `, del ${label(p.from)} al ${label(p.to)}`;
    return `${prefix}Cumpleaños el ${label(p.celebration)} · ${p.rewardSummary}${range}.`;
  }
  const title = distinguish ? p.name : "Sellos";
  const progress = `${title} · lleva ${p.stamps} de ${p.needed}.` + (completesNext(p) ? ` ${completing}` : "");
  if (p.ready) return `${progress} ${ready}`;
  if (!p.expiresOn) return progress;
  const subject = p.stampsExpiryMode === "card" ? "La tarjeta" : "El próximo";
  return `${progress} ${subject} vence el ${label(p.expiresOn)}.`;
}

export function promotionHint(all: readonly ClientPromotion[], today: string) {
  if (all.some((p) => p.kind === "stamps" && p.ready)) return ready;
  if (all.some(completesNext)) return completing;
  const birthday = all.find((p) => p.kind === "birthday" && p.from <= today && today <= p.to);
  if (birthday?.kind === "birthday") return `Cumpleaños · ${birthday.rewardSummary}.`;
  const stamps = all.find((p) => p.kind === "stamps");
  return stamps ? `Lleva ${stamps.stamps} de ${stamps.needed} sellos.` : null;
}
