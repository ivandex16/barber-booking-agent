import { can } from "./permissions";
import { todayInBogota } from "../dates";
import { discountCapError, ChargeBody, manualDiscountCOP, type AppointmentPromotions, type PanelAppointment } from "../../../src/api/contract";
import { cop } from "../format";

/** El motor entrega primero el mayor descuento y resuelve los empates por antigüedad. */
export function chargeChoice(priceCOP: number, offers: AppointmentPromotions, selected?: string | null) {
  const offer = selected === undefined ? offers[0] : offers.find((p) => p.promotionId === selected);
  const totalCOP = offer?.totalCOP ?? priceCOP;
  return { offer, totalCOP, label: `Cobrar ${cop(totalCOP)}` };
}

type Manual = NonNullable<ChargeBody["manualDiscount"]>;
export type ManualForm = { kind: Manual["kind"]; value: string; reason: string };

export function manualCharge(priceCOP: number, form: ManualForm, cap: number | null = null) {
  const value = /^\d+$/.test(form.value.trim()) ? Number(form.value) : NaN;
  const manualDiscount = { ...form, value };
  const parsed = ChargeBody.safeParse({ promotionId: null, manualDiscount });
  const reasonError = parsed.error?.issues.find((i) => i.path.at(-1) === "reason")?.message;

  const capError = cap === null ? undefined : discountCapError(priceCOP, manualDiscount, cap);
  let valueError: string | undefined;
  let label = "Cobrar";
  if (!Number.isSafeInteger(value) || value < 1) {
    valueError = "Escribe un número entero mayor que cero.";
  } else if (capError) {
    valueError = capError;
  } else if (form.kind === "percent" && value > 100) {
    valueError = "El porcentaje no puede superar el 100 %.";
  } else {
    const discount = manualDiscountCOP(priceCOP, manualDiscount);
    if (discount.ok) label = `Cobrar ${cop(priceCOP - discount.amount)}`;
    else valueError = discount.message;
  }
  return { label, valueError, reasonError, body: valueError ? undefined : parsed.data };
}

export function canVoid(shop: Parameters<typeof can>[0], chargedAt: string, now: Date) {
  return can(shop, "charges.void") && (shop.role === "owner" || todayInBogota(new Date(chargedAt)) === todayInBogota(now));
}

export function discountLine(charge: Pick<NonNullable<PanelAppointment["charge"]>, "listPriceCOP" | "manualReason" | "promotionSummary">) {
  const detail = charge.manualReason ? `Descuento puntual: ${charge.manualReason}` : charge.promotionSummary;
  return `Antes ${cop(charge.listPriceCOP)} · ${detail}`;
}
