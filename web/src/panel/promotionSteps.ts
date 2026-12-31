import { promotionDiscount, type PromotionBody } from "../../../src/api/contract";
import type { FieldErrors, PromotionForm } from "./promotionForm";

export type Step = 1 | 2 | 3;

const fields: Record<keyof PromotionForm, Step> = {
  name: 1, conditionKind: 1, conditionValue: 1, stampServiceIds: 1, stampsExpireMonths: 1,
  stampsRewardOn: 1, redeemVisitEarnsStamp: 1, stampsExpiryMode: 1,
  rewardKind: 2, rewardValue: 2, serviceIds: 2, barberIds: 2, discountRounding: 2,
  validFrom: 3, validTo: 3, weekdays: 3, startMin: 3, endMin: 3, maxUsesTotal: 3,
  maxUsesPerClient: 3, walkInWithClientCap: 3,
};

export function stepOf(field: string): Step {
  return Object.hasOwn(fields, field) ? fields[field as keyof PromotionForm] : 3;
}

export function stepErrors(errors: FieldErrors, step: Step): FieldErrors {
  return Object.fromEntries(Object.entries(errors).filter(([field]) => stepOf(field) === step));
}

export function firstStepWithErrors(errors: FieldErrors) {
  const steps = Object.keys(errors).map(stepOf);
  return ([1, 2, 3] as const).find((step) => steps.includes(step));
}

export function previewPrice<T extends { id: string; active: boolean; priceCOP: number }>(
  body: PromotionBody, services: readonly T[],
) {
  const active = services.filter((item) => item.active);
  const service = body.serviceIds === null ? active[0]
    : body.serviceIds.map((id) => active.find((item) => item.id === id)).find((item) => item !== undefined);
  if (!service) return null;
  const price = service.priceCOP;
  const discount = promotionDiscount(body, price);
  return discount > 0 ? { service, price, final: price - discount } : null;
}
