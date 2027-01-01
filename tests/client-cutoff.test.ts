import { cutoffOptions } from "../web/src/panel/clientCutoff";

test("los plazos habituales no se duplican", () => {
  expect(cutoffOptions(120)).toEqual([
    { id: 0, label: "Hasta la hora de la cita" },
    { id: 60, label: "1 hora antes" },
    { id: 120, label: "2 horas antes" },
    { id: 1440, label: "1 día antes" },
  ]);
});

test.each([[1, "1 minuto"], [90, "1 hora y 30 minutos"], [1501, "1 día, 1 hora y 1 minuto"], [2880, "2 días"]])(
  "conserva el plazo guardado de %i minutos", (id, label) => {
    expect(cutoffOptions(id)[4]).toEqual({ id, label: label + " antes" });
  },
);
