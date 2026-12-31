import { canVoid, chargeChoice, discountLine, manualCharge } from "../web/src/panel/charge";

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

const form = { kind: "percent" as const, value: "15", reason: "  Cliente frecuente  " };

test("el descuento puntual envía solo el valor y motivo recortado, sin promoción ni total", () => {
  const choice = manualCharge(25000, form);
  expect(choice.label).toBe("Cobrar $21.250");
  expect(choice.body).toEqual({ promotionId: null, manualDiscount: { kind: "percent", value: 15, reason: "Cliente frecuente" } });
  expect(manualCharge(25009, form).label).toBe("Cobrar $21.258");
  expect(manualCharge(25000, { ...form, value: "100" }).label).toBe("Cobrar $0");
  expect(manualCharge(25000, { ...form, kind: "amount", value: "5000" }).label).toBe("Cobrar $20.000");
});

test.each(["0", "101", "2.5", "", "-3", "2e1"])("impide cobrar un porcentaje inválido (%s)", (value) => {
  const choice = manualCharge(25000, { ...form, value });
  expect(choice.body).toBeUndefined();
  expect(choice.valueError).toBeTruthy();
});

test("muestra los errores del contrato cuando el descuento supera el precio o no llega al peso", () => {
  const choice = manualCharge(25000, { ...form, kind: "amount", value: "25001" });
  expect(choice.valueError).toBe("El descuento no puede superar el precio de la cita.");
  expect(choice.body).toBeUndefined();
  expect(manualCharge(5, form).valueError).toBe("El descuento debe ser de al menos un peso.");
});

test.each(["ab", "  ab  ", "   ", "a".repeat(121)])("exige un motivo válido después de recortarlo (%s)", (reason) => {
  const choice = manualCharge(25000, { ...form, reason });
  expect(choice.reasonError).toBe("El motivo debe tener entre 3 y 120 caracteres.");
  expect(choice.body).toBeUndefined();
  expect(choice.label).toBe("Cobrar $21.250");
});

test("la cita cobrada identifica el descuento puntual o la promoción", () => {
  expect(discountLine({ listPriceCOP: 25000, manualReason: "Cliente frecuente", promotionSummary: null }))
    .toBe("Antes $25.000 · Descuento puntual: Cliente frecuente");
  expect(discountLine({ listPriceCOP: 25000, manualReason: null, promotionSummary: "20 % en Corte" }))
    .toBe("Antes $25.000 · 20 % en Corte");
});

test("límite en el formulario y anulación según Bogotá", () => {
  for (const kind of ["percent", "amount"] as const) {
    const value = kind === "percent" ? 20 : 5000;
    const form = { kind, value: String(value), reason: "Prueba" };
    expect(manualCharge(25000, form, 20).body).toBeDefined();
    expect(manualCharge(25000, { ...form, value: String(value + 1) }, 20).body).toBeUndefined();
  }
  const now = new Date("2026-01-21T05:00:00Z");
  const yesterday = "2026-01-21T04:59:59Z";
  expect(canVoid({ role: "staff", permissions: ["charges.void"] }, yesterday, now)).toBe(false);
  expect(canVoid({ role: "staff", permissions: ["charges.void"] }, now.toISOString(), now)).toBe(true);
  expect(canVoid({ role: "staff", permissions: [] }, now.toISOString(), now)).toBe(false);
  expect(canVoid({ role: "owner", permissions: [] }, yesterday, now)).toBe(true);
});
