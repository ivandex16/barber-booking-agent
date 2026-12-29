import { promotionHint, promotionLine } from "../web/src/panel/clientPromotions";

const stamps = { kind: "stamps" as const, name: "Cortes", summary: "", promotionId: "a", stamps: 2, needed: 6,
  rewardSummary: "50 %", rewardOn: "next" as const, ready: false, stampsExpiryMode: "each" as const, expiresOn: "2027-03-03" };
const birthday = { kind: "birthday" as const, name: "Fiesta", summary: "", promotionId: "b", rewardSummary: "20 % de descuento",
  celebration: "2027-03-03", from: "2027-02-28", to: "2027-03-06" };
const today = "2027-02-27";
const ready = { ...stamps, ready: true, stamps: 6 };

test("la próxima visita completa la tarjeta solo con premio al completar", () => {
  const last = { ...stamps, stamps: 5, rewardOn: "completing" as const };
  expect(promotionLine(last, [], today)).toBe("Sellos · lleva 5 de 6. Su próxima visita completa la tarjeta. El próximo vence el 3 de marzo.");
  expect(promotionHint([last], today)).toBe("Su próxima visita completa la tarjeta.");
  expect(promotionHint([{ ...last, rewardOn: "next" }], today)).toBe("Lleva 5 de 6 sellos.");
});

test("la ficha indica el vencimiento del sello o de la tarjeta y distingue los nombres", () => {
  expect(promotionLine(stamps, [stamps], today)).toBe("Sellos · lleva 2 de 6. El próximo vence el 3 de marzo.");
  expect(promotionLine({ ...stamps, stampsExpiryMode: "card" }, [], today)).toBe("Sellos · lleva 2 de 6. La tarjeta vence el 3 de marzo.");
  expect(promotionLine({ ...stamps, expiresOn: null }, [{ ...stamps, promotionId: "c" }], today)).toBe("Cortes · lleva 2 de 6.");
  expect(promotionLine(ready, [], today)).toBe("Sellos · lleva 6 de 6. Ya puede canjear su premio.");
});

test("cumpleaños con y sin días adicionales", () => {
  expect(promotionLine(birthday, [], today)).toBe("Cumpleaños el 3 de marzo · 20 % de descuento, del 28 de febrero al 6 de marzo.");
  expect(promotionLine({ ...birthday, from: birthday.celebration, to: birthday.celebration }, [{ ...birthday, promotionId: "c" }], today))
    .toBe("Fiesta · Cumpleaños el 3 de marzo · 20 % de descuento.");
});

test("el vencimiento solo indica el año si es distinto al actual en Bogotá", () => {
  const card = { ...stamps, stampsExpiryMode: "card" as const, expiresOn: "2027-12-01" };
  expect(promotionLine(card, [], "2026-12-29")).toBe("Sellos · lleva 2 de 6. La tarjeta vence el 1 de diciembre de 2027.");
  expect(promotionLine(card, [], "2027-01-01")).toBe("Sellos · lleva 2 de 6. La tarjeta vence el 1 de diciembre.");
  expect(promotionLine(stamps, [], "2026-12-29")).toBe("Sellos · lleva 2 de 6. El próximo vence el 3 de marzo de 2027.");
});

test("el cumpleaños y cada extremo de su ventana se comparan por separado con el año actual", () => {
  const yearEnd = { ...birthday, celebration: "2026-12-31", from: "2026-12-28", to: "2027-01-03" };
  expect(promotionLine(yearEnd, [], "2026-12-29"))
    .toBe("Cumpleaños el 31 de diciembre · 20 % de descuento, del 28 de diciembre al 3 de enero de 2027.");
  expect(promotionLine(yearEnd, [], "2027-01-01"))
    .toBe("Cumpleaños el 31 de diciembre de 2026 · 20 % de descuento, del 28 de diciembre de 2026 al 3 de enero.");
});

test("en nueva cita tienen prioridad el premio, el cumpleaños en curso y los sellos, en ese orden", () => {
  expect(promotionHint([birthday, ready], birthday.from)).toBe("Ya puede canjear su premio.");
  expect(promotionHint([stamps, birthday], birthday.to)).toBe("Cumpleaños · 20 % de descuento.");
  expect(promotionHint([birthday, stamps], "2027-02-27")).toBe("Lleva 2 de 6 sellos.");
  expect(promotionHint([birthday], "2027-03-07")).toBeNull();
  expect(promotionHint([], birthday.from)).toBeNull();
});
