import { estadoVisual } from "../web/src/panel/visualStatus";

const end = "2026-12-28T10:00:00-05:00";
const appointment = { status: "booked", start: "2026-12-28T09:40:00-05:00", end, charge: null } as const;
const charge = { listPriceCOP: 15000, discountCOP: 0, promotionSummary: null, manualReason: null, totalCOP: 15000, chargedAt: "2026-12-28T09:50:00-05:00" };
const later = new Date("2026-12-28T10:30:00-05:00");

test("una cita futura y una en curso siguen reservadas hasta el final exacto", () => {
  expect(estadoVisual(appointment, new Date("2026-12-28T09:00:00-05:00"))).toBe("booked");
  expect(estadoVisual(appointment, Date.parse(end) - 1)).toBe("booked");
  expect(estadoVisual(appointment, new Date(end))).toBe("to_charge");
  expect(estadoVisual(appointment, later)).toBe("to_charge");
});

test("el cobro tiene prioridad tanto durante el turno como al terminar", () => {
  expect(estadoVisual({ ...appointment, charge }, new Date(charge.chargedAt))).toBe("charged");
  expect(estadoVisual({ ...appointment, charge }, later)).toBe("charged");
});

test.each(["no_show", "cancelled"] as const)("%s prevalece sobre el fin del turno y cualquier cobro", (status) => {
  expect(estadoVisual({ ...appointment, status }, later)).toBe(status);
  expect(estadoVisual({ ...appointment, status, charge }, later)).toBe(status);
});
