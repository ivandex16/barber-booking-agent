import { newForm, validateForm } from "../web/src/panel/promotionForm";
import { firstStepWithErrors, previewPrice, stepErrors, stepOf } from "../web/src/panel/promotionSteps";

describe("Pasos de la promoción", () => {
  test("cada campo tiene su paso", () => {
    const groups = [
      ["name", "conditionKind", "conditionValue", "stampServiceIds", "stampsExpireMonths",
        "stampsRewardOn", "redeemVisitEarnsStamp", "stampsExpiryMode"],
      ["rewardKind", "rewardValue", "serviceIds", "barberIds", "discountRounding"],
      ["validFrom", "validTo", "weekdays", "startMin", "endMin", "maxUsesTotal", "maxUsesPerClient", "walkInWithClientCap"],
    ];
    expect(groups.flat().sort()).toEqual(Object.keys(newForm("blank")).sort());
    groups.forEach((keys, index) => keys.forEach((key) => expect(stepOf(key)).toBe(index + 1)));
    expect(stepOf("desconocido")).toBe(3);
  });

  test("filtra y ordena errores aunque lleguen desordenados", () => {
    const errors = { endMin: "fin", serviceIds: "elige", name: "nombre", rewardValue: "valor" };
    expect(stepErrors(errors, 2)).toEqual({ serviceIds: "elige", rewardValue: "valor" });
    expect(firstStepWithErrors(errors)).toBe(1);
    expect(firstStepWithErrors({ endMin: "fin", serviceIds: "elige" })).toBe(2);
    expect(firstStepWithErrors({ endMin: "fin" })).toBe(3);
    expect(firstStepWithErrors({})).toBeUndefined();
  });
});

describe("Precio de muestra", () => {
  const body = validateForm(newForm("visits")).body!;
  const corte = { id: "corte", active: true, priceCOP: 25355 };
  const barba = { id: "barba", active: true, priceCOP: 12000 };
  const catalog = [{ id: "combo", active: false, priceCOP: 30000 }, corte, barba];

  test("respeta el orden elegido, omite inactivos y usa el catálogo para Todos", () => {
    expect(previewPrice({ ...body, serviceIds: ["combo", "barba", "corte"] }, catalog))
      .toEqual({ service: barba, price: 12000, final: 6000 });
    expect(previewPrice(body, catalog)?.service).toBe(corte);
    expect(previewPrice({ ...body, serviceIds: ["combo"] }, catalog)).toBeNull();
    expect(previewPrice(body, [])).toBeNull();
  });

  test.each([[1, 12677], [100, 12755], [1000, 13355]] as const)("redondea el descuento a %i", (discountRounding, final) => {
    expect(previewPrice({ ...body, discountRounding }, catalog)?.final).toBe(final);
  });

  test("limita el descuento y omite precios sin beneficio", () => {
    expect(previewPrice({ ...body, rewardKind: "amount", rewardValue: 30000 }, catalog)?.final).toBe(0);
    expect(previewPrice({ ...body, rewardKind: "free", rewardValue: null }, catalog)?.final).toBe(0);
    expect(previewPrice({ ...body, rewardKind: "fixed_price", rewardValue: 5000 }, catalog)?.final).toBe(5000);
    expect(previewPrice({ ...body, rewardKind: "fixed_price", rewardValue: 30000 }, catalog)).toBeNull();
    expect(previewPrice({ ...body, rewardValue: 1, discountRounding: 1000 }, catalog)).toBeNull();
  });
});
