import {
  changeCondition, changeReward, choices, days, fromBody, newForm, validateForm, type PromotionForm,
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

  test("dejar las visitas limpia las opciones de sellos", () => {
    expect(validateForm(changeCondition(full, "always")).body).toMatchObject({
      conditionValue: null, stampsExpireMonths: null, stampServiceIds: null,
    });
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
