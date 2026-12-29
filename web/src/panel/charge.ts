import type { AppointmentPromotions } from "../../../src/api/contract";
import { cop } from "../format";

/** El motor entrega primero el mayor descuento y resuelve los empates por antigüedad. */
export function chargeChoice(priceCOP: number, offers: AppointmentPromotions, selected?: string | null) {
  const offer = selected === undefined ? offers[0] : offers.find((p) => p.promotionId === selected);
  const totalCOP = offer?.totalCOP ?? priceCOP;
  return { offer, totalCOP, label: `Cobrar ${cop(totalCOP)}` };
}
