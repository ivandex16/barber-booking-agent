import { chargeChoice } from "../web/src/panel/charge";

const best = { name: "Corte", promotionId: "a", kind: "calendar" as const, reason: "Siempre", discountCOP: 5000, totalCOP: 20000 };
const other = { ...best, promotionId: "b", discountCOP: 1000, totalCOP: 24000 };

test("sugiere la primera del motor y permite elegir otra o cobrar sin descuento", () => {
  const offers = [best, other];
  expect(chargeChoice(25000, offers)).toEqual({ offer: best, totalCOP: 20000, label: "Cobrar $20.000" });
  expect(chargeChoice(25000, offers, "b")).toEqual({ offer: other, totalCOP: 24000, label: "Cobrar $24.000" });
  expect(chargeChoice(25000, offers, null)).toEqual({ offer: undefined, totalCOP: 25000, label: "Cobrar $25.000" });
  expect(chargeChoice(25000, [])).toEqual(chargeChoice(25000, offers, null));
  expect(chargeChoice(25000, [{ ...best, totalCOP: 0, discountCOP: 25000 }]).label).toBe("Cobrar $0");
});
