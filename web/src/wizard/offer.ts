import { cop } from "../format";

export function offerLabel(offer: { name: string; totalCOP: number }) {
  return `${offer.name} · ${cop(offer.totalCOP)}`;
}

export function offeredNotice(offered: { summary: string; discountCOP: number }) {
  return `Al reservar se le mostró ${offered.summary.replace(/\.$/, "")} · ${cop(offered.discountCOP)}.`;
}
