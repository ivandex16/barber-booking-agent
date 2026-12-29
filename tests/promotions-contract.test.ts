import { PromotionBody, promotionKind, promotionSummary } from "../src/api/contract";

const base = { name: "Descuento", conditionKind: "always", rewardKind: "percent", rewardValue: 50 } as const;
const parse = (fields: object) => PromotionBody.parse({ ...base, ...fields });
function invalid(fields: object, key: string) {
  const result = PromotionBody.safeParse({ ...base, ...fields });
  expect(result.success).toBe(false);
  if (!result.success) expect(result.error.issues.map((i) => i.path[0])).toContain(key);
}

test.each([
  ["visits", 2, 50], ["birthday", 0, 15], ["win_back", 15, 365], ["advance", 1, 720],
] as const)("%s exige su valor dentro del rango", (conditionKind, min, max) => {
  for (const conditionValue of [min, max]) parse({ conditionKind, conditionValue });
  for (const conditionValue of [undefined, null, min - 1, max + 1, min + 0.5]) invalid({ conditionKind, conditionValue }, "conditionValue");
});

test.each(["always", "first_visit"])("%s no lleva valor", (conditionKind) => {
  expect(parse({ conditionKind }).conditionValue).toBeNull();
  invalid({ conditionKind, conditionValue: 0 }, "conditionValue");
});

test("premios, servicios elegidos y pesos enteros", () => {
  for (const rewardValue of [1, 100]) parse({ rewardValue });
  for (const rewardValue of [undefined, 0, 101]) invalid({ rewardValue }, "rewardValue");
  parse({ rewardKind: "amount", rewardValue: 1 });
  for (const rewardValue of [undefined, 0, -1, 1.5, 2147483648]) invalid({ rewardKind: "amount", rewardValue }, "rewardValue");
  for (const rewardKind of ["free", "fixed_price"]) {
    const rewardValue = rewardKind === "free" ? null : 0;
    parse({ rewardKind, rewardValue, serviceIds: ["barba"] });
    invalid({ rewardKind, rewardValue }, "serviceIds");
    invalid({ rewardKind, rewardValue: -1, serviceIds: ["barba"] }, "rewardValue");
  }
  invalid({ rewardKind: "fixed_price", rewardValue: null, serviceIds: ["corte"] }, "rewardValue");
  invalid({ rewardKind: "free", rewardValue: 0, serviceIds: ["corte"] }, "rewardValue");
});

test("nombre, vigencia, franja, límites y sellos indican el campo que hay que corregir", () => {
  expect(parse({ name: "  Sí  ", startMin: 0, endMin: 1440 }).name).toBe("Sí");
  for (const name of [" a ", "a".repeat(61)]) invalid({ name }, "name");
  invalid({ validFrom: "2026-01-02", validTo: "2026-01-01" }, "validTo");
  invalid({ validFrom: "2026-02-29" }, "validFrom");
  invalid({ startMin: 5 }, "endMin");
  invalid({ endMin: 10 }, "startMin");
  for (const endMin of [599, 600, 1441]) invalid({ startMin: 600, endMin }, "endMin");
  invalid({ startMin: -1, endMin: 60 }, "startMin");
  invalid({ maxUsesTotal: 0 }, "maxUsesTotal");
  invalid({ maxUsesPerClient: -1 }, "maxUsesPerClient");
  invalid({ stampServiceIds: ["barba"] }, "stampServiceIds");
  invalid({ stampsExpireMonths: 12 }, "stampsExpireMonths");
  for (const stampsExpireMonths of [0, 37]) invalid({ conditionKind: "visits", conditionValue: 2, stampsExpireMonths }, "stampsExpireMonths");
});

test("las listas no admiten vacíos y se ordenan sin duplicados", () => {
  const visits = { conditionKind: "visits", conditionValue: 6 };
  for (const key of ["stampServiceIds", "serviceIds", "barberIds", "weekdays"]) invalid({ ...visits, [key]: [] }, key);
  for (const day of [-1, 7]) invalid({ weekdays: [day] }, "weekdays");
  const ids = ["b", "a", "b"];
  expect(parse({ ...visits, serviceIds: ids, stampServiceIds: ids, barberIds: ids, weekdays: [6, 0, 6, 2] }))
    .toMatchObject({ serviceIds: ["a", "b"], stampServiceIds: ["a", "b"], barberIds: ["a", "b"], weekdays: [0, 2, 6] });
});

const names = {
  services: { a: "Corte", b: "Barba", c: "Cejas" },
  barbers: { a: "Andrés", b: "Carlos", c: "Luis" },
};
const summary = (fields: object) => promotionSummary(parse(fields), names);

test("las reglas opcionales conservan el comportamiento anterior y solo se resumen los cambios", () => {
  expect(parse({})).toMatchObject({ stampsRewardOn: "next", redeemVisitEarnsStamp: false,
    stampsExpiryMode: "each", walkInWithClientCap: "allow", discountRounding: 1 });
  expect(promotionSummary(base, names)).toBe(summary({}));
  expect(summary({ conditionKind: "visits", conditionValue: 6, stampsRewardOn: "completing",
    redeemVisitEarnsStamp: true, stampsExpireMonths: 12, stampsExpiryMode: "card", discountRounding: 1000 }))
    .toBe("Al completar 6 visitas, 50 % de descuento en cualquier servicio, el premio llega en la 6.ª visita, el canje suma un sello a la tarjeta nueva, los sellos vencen todos juntos, descuento redondeado hacia abajo a $1.000.");
  for (const condition of [{ conditionKind: "always" }, { conditionKind: "advance", conditionValue: 1 }]) {
    expect(summary({ ...condition, maxUsesPerClient: 2, walkInWithClientCap: "deny", discountRounding: 100 }))
      .toContain("no aplica a clientes de paso, descuento redondeado hacia abajo a $100. Máximo 2 veces por cliente.");
    invalid({ ...condition, maxUsesTotal: 3, walkInWithClientCap: "deny" }, "walkInWithClientCap");
  }
});

test("las opciones inválidas señalan la regla que hay que corregir", () => {
  const visits = { conditionKind: "visits", conditionValue: 3 };
  for (const [key, value] of Object.entries({ stampsRewardOn: "later", redeemVisitEarnsStamp: 1,
    stampsExpiryMode: "all", walkInWithClientCap: "maybe", discountRounding: 10 })) {
    invalid({ ...visits, stampsExpireMonths: 1, [key]: value }, key);
  }
  invalid({ stampsRewardOn: "completing" }, "stampsRewardOn");
  invalid({ redeemVisitEarnsStamp: true }, "redeemVisitEarnsStamp");
  invalid({ stampsExpiryMode: "card" }, "stampsExpiryMode");
  invalid({ ...visits, stampsExpiryMode: "card" }, "stampsExpiryMode");
  for (const condition of [visits, { conditionKind: "first_visit" }, { conditionKind: "birthday", conditionValue: 0 },
    { conditionKind: "win_back", conditionValue: 30 }]) {
    invalid({ ...condition, maxUsesPerClient: 1, walkInWithClientCap: "deny" }, "walkInWithClientCap");
  }
  for (const rewardKind of ["amount", "fixed_price", "free"]) {
    invalid({ rewardKind, rewardValue: rewardKind === "free" ? null : 500, serviceIds: ["a"], discountRounding: 100 }, "discountRounding");
  }
});

test("la clasificación y las frases cubren las seis condiciones y los cuatro premios", () => {
  for (const kind of ["always", "advance"] as const) expect(promotionKind(kind)).toBe("calendar");
  for (const kind of ["visits", "birthday", "first_visit", "win_back"] as const) expect(promotionKind(kind)).toBe("personal");
  expect(summary({ conditionKind: "visits", conditionValue: 6 }))
    .toBe("Al completar 6 visitas, 50 % de descuento en cualquier servicio.");
  expect(summary({ conditionKind: "birthday", conditionValue: 3, rewardValue: 20 }))
    .toBe("En su cumpleaños (3 días antes o después), 20 % de descuento en cualquier servicio.");
  expect(summary({ conditionKind: "birthday", conditionValue: 0 })).toMatch(/^En su cumpleaños, /);
  expect(summary({ weekdays: [2], rewardKind: "fixed_price", rewardValue: 20000, serviceIds: ["b"] }))
    .toBe("Los martes, Barba a $20.000.");
  expect(summary({ conditionKind: "advance", conditionValue: 24, rewardKind: "amount", rewardValue: 5000,
    serviceIds: ["a", "b"], barberIds: ["a"] }))
    .toBe("Si reserva con 24 horas de anticipación, $5.000 de descuento en Corte y Barba, con Andrés.");
  expect(summary({ conditionKind: "first_visit", rewardKind: "free", rewardValue: null, serviceIds: ["c"] }))
    .toBe("En su primera visita, Cejas gratis.");
  expect(summary({ conditionKind: "win_back", conditionValue: 60, rewardValue: 15, maxUsesPerClient: 1 }))
    .toBe("Si no viene hace 60 días, 15 % de descuento en cualquier servicio. Máximo 1 vez por cliente.");
});

test("listas, rangos de días, horas, fechas y ambos límites", () => {
  expect(summary({ conditionKind: "first_visit", serviceIds: ["a", "b", "c"], barberIds: ["a", "b", "c"],
    weekdays: [1, 2, 3, 4], startMin: 540, endMin: 720, validFrom: "2027-01-01", validTo: "2027-01-31",
    maxUsesTotal: 8, maxUsesPerClient: 1 }))
    .toBe("En su primera visita, 50 % de descuento en Corte, Barba y Cejas, con Andrés, Carlos y Luis, de lunes a jueves, de 9:00 a. m. a 12:00 m., del 1 al 31 de enero de 2027. Máximo 8 veces en total y 1 vez por cliente.");
  expect(summary({ barberIds: ["a", "b"], weekdays: [5, 6, 0], startMin: 840, endMin: 1440 }))
    .toBe("De viernes a domingo, 50 % de descuento en cualquier servicio, con Andrés y Carlos, de 2:00 p. m. a 12:00 a. m.");
  expect(summary({ validFrom: "2027-01-05" })).toContain("desde el 5 de enero de 2027");
  expect(summary({ validTo: "2027-02-02" })).toContain("hasta el 2 de febrero de 2027");
});
