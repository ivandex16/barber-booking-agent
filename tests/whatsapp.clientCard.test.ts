import { cardText } from "../src/whatsapp/clientCard";

const card = { kind: "stamps" as const, promotionId: "a", name: "Cortes", summary: "",
  stamps: 4, needed: 6, ready: false, rewardOn: "next" as const, rewardSummary: "50 % de descuento en cualquier servicio",
  stampsExpiryMode: "each" as const, expiresOn: "2027-03-03" };

test("avance, premio y vencimiento individual o de la tarjeta", () => {
  expect(cardText("Filo", [card])).toBe(
    "🎟️ *Tu tarjeta en Filo*\nLlevas *4 de 6* sellos. Te faltan 2 para 50 % en cualquier servicio.\nEl próximo sello vence el 3 de marzo.",
  );
  expect(cardText("Filo", [{ ...card, stampsExpiryMode: "card" }])).toContain("Tu tarjeta vence el 3 de marzo.");
  const last = cardText("Filo", [{ ...card, stamps: 5, expiresOn: null }]);
  expect(last).toContain("Te falta 1 para");
  expect(last).not.toContain("vence");
});

test("premio al completar y tarjeta completa, distinguidas por nombre", () => {
  const result = cardText("Filo", [
    { ...card, stamps: 5, rewardOn: "completing" },
    { ...card, name: "Barbas", promotionId: "b", stamps: 6, ready: true },
  ]);
  expect(result.split("\n")).toHaveLength(3);
  expect(result).toContain("*Cortes* · Llevas *5 de 6* sellos. Tu próxima visita completa la tarjeta y tiene 50 % en cualquier servicio.");
  expect(result).toContain("*Barbas* · ¡Completaste tu tarjeta! En tu próxima visita tienes 50 % en cualquier servicio.");
});

test("cumpleaños sin sellos y respuesta común sin avance", () => {
  expect(cardText("Filo", [{ kind: "birthday", name: "Fiesta", promotionId: "p", summary: "", rewardSummary: "20 %",
    celebration: "2027-03-09", from: "2027-03-06", to: "2027-03-12" }]))
    .toContain("🎂 Por tu cumpleaños tienes 20 % hasta el 12 de marzo.");
  expect(cardText("Filo", [])).toBe("Todavía no tienes sellos en Filo. Se suman cada vez que te atienden. Si quieres agendar, escribe *hola*.");
});
