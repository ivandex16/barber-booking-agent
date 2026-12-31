import {
  changeCondition, changeReward, choices, days, fromBody, newForm, patchForm, validateForm, type PromotionForm,
} from "../web/src/panel/promotionForm";

const minimal = { ...newForm("blank"), name: "Descuento", rewardValue: "15" };
const full: PromotionForm = {
  ...newForm("visits"), rewardKind: "fixed_price", rewardValue: "12000",
  serviceIds: ["barba"], barberIds: ["andres"], stampServiceIds: ["corte"],
  validFrom: "2027-01-01", validTo: "2027-01-31", weekdays: [0, 1, 3],
  startMin: "09:30", endMin: "00:00", maxUsesTotal: "50", maxUsesPerClient: "1",
};

describe("Formulario de promociones", () => {
  test.each(["visits", "birthday"] as const)("la plantilla %s pasa el contrato", (key) => {
    const { body } = validateForm(newForm(key));
    expect(body).toMatchObject(key === "visits"
      ? { conditionKind: key, conditionValue: 6, rewardValue: 50, stampsExpireMonths: 12 }
      : { conditionKind: key, conditionValue: 3, rewardValue: 20, stampsExpireMonths: null });
  });

  test.each([
    ["first_visit", { conditionKind: "first_visit", conditionValue: null, rewardValue: 15 }],
    ["win_back", { conditionKind: "win_back", conditionValue: 45, rewardValue: 20 }],
    ["slow_hours", { conditionKind: "always", weekdays: [1, 2, 3, 4], startMin: 840, endMin: 1020, rewardValue: 20 }],
  ] as const)("la plantilla %s se puede guardar sin completar otros campos", (key, expected) => {
    const { body, errors } = validateForm(newForm(key));
    expect(errors).toEqual({});
    expect(body).toMatchObject({ ...expected, rewardKind: "percent" });
  });

  test.each([minimal, full])("ida y vuelta de $name", (form) => {
    const { body } = validateForm(form);
    if (!body) throw new Error("Formulario inválido");
    expect(fromBody(body)).toEqual(form);
    expect(body.startMin).toBe(form.startMin ? 570 : null);
    expect(body.endMin).toBe(form.endMin ? 1440 : null);
  });

  test("cada error se muestra junto a su campo", () => {
    const { errors, body } = validateForm({
      ...full, conditionValue: "1", serviceIds: [], endMin: "08:30", validTo: "2026-12-31",
    });
    expect(body).toBeUndefined();
    expect(Object.keys(errors).sort()).toEqual(["conditionValue", "endMin", "serviceIds", "validTo"]);
  });

  test("al crear, el nombre automático sigue los cambios de condición", () => {
    const birthday = changeCondition(newForm("visits"), "birthday", { rename: true });
    expect(birthday).toMatchObject({ name: "Cumpleaños", conditionValue: "", stampsExpireMonths: "" });
    const discount = changeCondition(birthday, "always", { rename: true });
    expect(discount.name).toBe("Descuento");
    const advance = changeCondition(discount, "advance", { rename: true });
    expect(advance.name).toBe("Reserva anticipada");
    expect(changeCondition(advance, "win_back", { rename: true }).name).toBe("Te extrañamos");
  });

  test("Horas flojas también es un nombre automático", () => {
    expect(changeCondition(newForm("slow_hours"), "first_visit", { rename: true }).name).toBe("Primera visita");
  });

  test.each([
    [" Sellos ", "Cumpleaños"],
    ["Martes de barba", "Martes de barba"],
    ["", ""],
  ])("al crear con el nombre «%s», solo se reemplaza un nombre automático", (name, expected) => {
    expect(changeCondition({ ...newForm("blank"), name }, "birthday", { rename: true }).name).toBe(expected);
  });

  test("al editar se conserva incluso un nombre de plantilla", () => {
    expect(changeCondition(newForm("visits"), "birthday", { rename: false }).name).toBe("Sellos");
  });

  test("dejar las visitas limpia las opciones de sellos", () => {
    const stamps: PromotionForm = { ...full, stampsRewardOn: "completing", redeemVisitEarnsStamp: true, stampsExpiryMode: "card" };
    expect(patchForm(stamps, { stampsExpireMonths: "" })).toEqual({ ...stamps, stampsExpireMonths: "", stampsExpiryMode: "each" });
    expect(validateForm(changeCondition(stamps, "always")).body).toMatchObject({
      conditionValue: null, stampsExpireMonths: null, stampServiceIds: null, stampsRewardOn: "next",
      redeemVisitEarnsStamp: false, stampsExpiryMode: "each",
    });
  });

  test("al quitar el tope, cambiar la condición o el premio solo se limpian las reglas que dejan de aplicar", () => {
    const form: PromotionForm = { ...minimal, maxUsesPerClient: "1", walkInWithClientCap: "deny", discountRounding: 1000 };
    expect(fromBody(validateForm(form).body!)).toEqual(form);
    expect(changeCondition(form, "advance").walkInWithClientCap).toBe("deny");
    expect(changeCondition(form, "birthday")).toMatchObject({ walkInWithClientCap: "allow", discountRounding: 1000 });
    expect(patchForm(form, { maxUsesPerClient: "" }).walkInWithClientCap).toBe("allow");
    expect(changeReward(form, "amount")).toMatchObject({ discountRounding: 1, walkInWithClientCap: "deny" });
  });

  test("la semana empieza el lunes y el domingo conserva el cero de la API", () => {
    expect(days.map((day) => day.id)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });

  test("un inactivo solo se puede desmarcar si ya figuraba en la promoción", () => {
    const items = [{ id: "barba", name: "Barba", active: false }];
    expect(choices(items, null, [])).toEqual([]);
    expect(choices(items, ["barba"], ["barba"])).toMatchObject([{ label: "Barba (inactivo)", disabled: false }]);
    expect(choices(items, ["barba"], [])).toMatchObject([{ disabled: true }]);
  });

  test("todos se guarda como null y elegir requiere una lista", () => {
    expect(validateForm(minimal).body).toMatchObject({ serviceIds: null, barberIds: null });
    const free = changeReward(minimal, "free");
    expect(free.serviceIds).toEqual([]);
    expect(validateForm(free).errors.serviceIds).toBeDefined();
    expect(validateForm({ ...free, serviceIds: ["corte", "barba"] }).body?.serviceIds).toEqual(["barba", "corte"]);
  });
});
