import { manualResultLine, periodTotal, resultLine, resultsRange } from "../web/src/panel/promotionResults";

test("los periodos cambian a medianoche de Bogotá e incluyen hoy en los últimos 90 días", () => {
  const now = new Date("2027-01-01T05:00:00Z");
  expect(resultsRange("current", new Date(+now - 1))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  expect(resultsRange("current", now)).toEqual({ from: "2027-01-01", to: "2027-01-01" });
  expect(resultsRange("previous", now)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  expect(resultsRange("last90", now)).toEqual({ from: "2026-10-04", to: "2027-01-01" });
  expect(resultsRange("previous", new Date("2028-03-12T12:00:00Z"))).toEqual({ from: "2028-02-01", to: "2028-02-29" });
});

test("la línea de resultados distingue singular, plural y ausencia de clientes nuevos o de usos", () => {
  const result = { promotionId: "a", uses: 1, discountCOP: 5000, totalCOP: 20000, newClients: 0 };
  expect(resultLine()).toBe("Sin usos en este periodo");
  expect(resultLine(result)).toBe("1 uso · $5.000 descontados · $20.000 cobrados");
  expect(resultLine({ ...result, newClients: 1 })).toBe("1 uso · $5.000 descontados · $20.000 cobrados · 1 cliente nuevo");
  expect(resultLine({ ...result, uses: 12, discountCOP: 84000, totalCOP: 216000, newClients: 3 }))
    .toBe("12 usos · $84.000 descontados · $216.000 cobrados · 3 clientes nuevos");
});

test("el resumen suma usos y descuentos de todas las promociones, sin incluir lo cobrado", () => {
  const first = { promotionId: "a", uses: 1, discountCOP: 5000, totalCOP: 20000, newClients: 1 };
  expect(periodTotal([])).toBe("Sin usos en este periodo");
  expect(periodTotal([first])).toBe("1 uso · $5.000 descontados");
  expect(periodTotal([first, { ...first, promotionId: "b", uses: 41, discountCOP: 625000 }]))
    .toBe("42 usos · $630.000 descontados");
});

test("los descuentos puntuales solo aparecen si se usaron en el periodo", () => {
  expect(manualResultLine({ uses: 0, discountCOP: 0, totalCOP: 0 })).toBeNull();
  expect(manualResultLine({ uses: 1, discountCOP: 3750, totalCOP: 21250 }))
    .toBe("$3.750 descontados · 1 en total");
  expect(manualResultLine({ uses: 2, discountCOP: 7500, totalCOP: 42500 }))
    .toBe("$7.500 descontados · 2 en total");
});
