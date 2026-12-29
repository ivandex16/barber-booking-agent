import { offeredNotice, offerLabel } from "../web/src/wizard/offer";

test("precio de reserva y servicio gratis", () => {
  expect(offerLabel({ name: "Corte especial", totalCOP: 20000 })).toBe("Corte especial · $20.000");
  expect(offerLabel({ name: "Regalo", totalCOP: 0 })).toBe("Regalo · $0");
});

test.each(["Martes de barba", "Martes de barba."])("aviso de la oferta omitida: %s", (summary) => {
  expect(offeredNotice({ summary, discountCOP: 5000 })).toBe("Al reservar se le mostró Martes de barba · $5.000.");
});
