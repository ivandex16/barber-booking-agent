import { manualResultLine, periodTotal, resultLines, resultsRange } from "../web/src/panel/promotionResults";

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
  expect(resultLines("current")).toEqual({ title: "Sin usos este mes" });
  expect(resultLines("previous", { ...result, uses: 0 })).toEqual({ title: "Sin usos el mes pasado" });
  expect(resultLines("current", result)).toEqual({
    title: "1 uso este mes", discount: "$5.000\u00a0descontados", details: "$20.000\u00a0cobrados",
  });
  expect(resultLines("previous", { ...result, newClients: 1 })).toEqual({
    title: "1 uso el mes pasado", discount: "$5.000\u00a0descontados", details: "$20.000\u00a0cobrados · 1\u00a0cliente nuevo",
  });
  expect(resultLines("last90", { ...result, uses: 12, discountCOP: 84000, totalCOP: 216000, newClients: 3 }))
    .toEqual({ title: "12 usos en 90 días", discount: "$84.000\u00a0descontados", details: "$216.000\u00a0cobrados · 3\u00a0clientes nuevos" });
});

test("el resumen suma usos y descuentos de todas las promociones, sin incluir lo cobrado", () => {
  const first = { promotionId: "a", uses: 1, discountCOP: 5000, totalCOP: 20000, newClients: 1 };
  expect(periodTotal([])).toEqual({ uses: 0, discount: "$0" });
  expect(periodTotal([first])).toEqual({ uses: 1, discount: "$5.000" });
  expect(periodTotal([first, { ...first, promotionId: "b", uses: 41, discountCOP: 625000 }]))
    .toEqual({ uses: 42, discount: "$630.000" });
});

test("los descuentos puntuales solo aparecen si se usaron en el periodo", () => {
  expect(manualResultLine({ uses: 0, discountCOP: 0, totalCOP: 0 })).toBeNull();
  expect(manualResultLine({ uses: 1, discountCOP: 3750, totalCOP: 21250 }))
    .toEqual({ discount: "$3.750", count: "1 en total" });
  expect(manualResultLine({ uses: 2, discountCOP: 7500, totalCOP: 42500 }))
    .toEqual({ discount: "$7.500", count: "2 en total" });
});
