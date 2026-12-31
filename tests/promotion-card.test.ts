import { PromotionBody } from "../src/api/contract";
import { promotionPhrase } from "../web/src/panel/promotionCard";

function phrase(fields: Partial<PromotionBody>) {
  const body = PromotionBody.parse({
    name: "Oferta", rewardKind: "percent", rewardValue: 20, conditionKind: "always", ...fields,
  });
  return promotionPhrase(body, { corte: "corte" });
}

test("distingue cuándo corresponde el premio sin añadir las reglas de sellos", () => {
  const visits = { conditionKind: "visits", conditionValue: 6, rewardValue: 50, stampsExpireMonths: 12 } as const;
  expect(phrase(visits)).toBe("Con 6 sellos, la siguiente visita tiene 50 % de descuento.");
  expect(phrase({ ...visits, stampsRewardOn: "completing" })).toBe("La visita 6 tiene 50 % de descuento.");
});

test("resume la condición principal sin fechas, límites ni barberos", () => {
  expect(phrase({ conditionKind: "birthday", conditionValue: 3, maxUsesTotal: 4, barberIds: ["ana"] }))
    .toBe("20 % de descuento en su cumpleaños.");
  expect(phrase({ conditionKind: "first_visit", rewardValue: 15 })).toBe("15 % de descuento en su primera visita.");
  expect(phrase({ conditionKind: "win_back", conditionValue: 45 })).toBe("20 % de descuento si no viene hace 45 días.");
  expect(phrase({ conditionKind: "advance", conditionValue: 1 })).toBe("20 % de descuento si reserva con 1 hora de anticipación.");
  expect(phrase({ conditionKind: "advance", conditionValue: 24 })).toContain("24 horas de anticipación.");
});

test("resuelve servicios y evita repetir el punto y el indicador de la tarde", () => {
  expect(phrase({ rewardKind: "free", rewardValue: null, serviceIds: ["corte"] })).toBe("Corte gratis.");
  expect(phrase({ rewardKind: "amount", rewardValue: 2000, weekdays: [1, 2, 3, 4], startMin: 840, endMin: 1020 }))
    .toBe("$2.000 de descuento, de lunes a jueves, de 2:00 a 5:00 p. m.");
  expect(phrase({ startMin: 540, endMin: 780 })).toBe("20 % de descuento, de 9:00 a. m. a 1:00 p. m.");
  expect(phrase({ weekdays: [2] })).toBe("20 % de descuento, los martes.");
});
