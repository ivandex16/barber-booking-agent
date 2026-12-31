import { badgeLabel, noticeTarget, noticeTime } from "../web/src/panel/notifications";

test("la campana oculta el cero y limita el contador visible", () => {
  expect([0, 1, 9, 10, 100].map(badgeLabel)).toEqual(["", "1", "9", "9+", "9+"]);
});

test("el día, el año y la hora se calculan en Bogotá", () => {
  const now = new Date("2027-01-01T04:50:00Z");
  expect(noticeTime("2026-12-31T14:30:00Z", now)).toBe("Hoy, 9:30 a. m.");
  expect(noticeTime("2026-12-30T21:15:00Z", now)).toBe("Ayer, 4:15 p. m.");
  expect(noticeTime("2026-12-29T14:30:00Z", now)).toBe("29 dic, 9:30 a. m.");
  expect(noticeTime("2026-01-01T04:30:00Z", now)).toBe("31 dic 2025, 11:30 p. m.");
  expect(noticeTime(now.toISOString(), new Date("2027-01-01T05:00:00Z"))).toBe("Ayer, 11:50 p. m.");
});

const shop = { slug: "filo", role: "staff", promotionsEnabled: true } as const;
const params = { slug: shop.slug };
const appointment = { appointmentId: "A005", appointmentDate: "2026-12-30" };
const promotion = { promotionId: "00000000-0000-4000-8000-000000000001" };
const barber = { barberId: "andres" };

test("la agenda abre la cita de ese día o muestra hoy si ya no existe", () => {
  const to = "/panel/$slug/agenda";
  expect(noticeTarget(appointment, shop)).toEqual({ to, params, search: { dia: "2026-12-30", cita: "A005" } });
  expect(noticeTarget({ appointmentId: "A005" }, shop)).toEqual({ to, params, search: {} });
});

test("el administrador puede consultar promociones y fichas desde sus avisos", () => {
  expect(noticeTarget(promotion, shop)).toEqual({ to: "/panel/$slug/promociones", params, search: { promo: promotion.promotionId } });
  expect(noticeTarget(barber, shop)).toEqual({ to: "/panel/$slug/barberos/$barberId", params: { ...params, ...barber } });
  expect(noticeTarget({}, shop)).toBeUndefined();
  expect(noticeTarget(promotion, { ...shop, promotionsEnabled: false })).toBeUndefined();
  for (const notice of [promotion, barber, appointment]) {
    expect(noticeTarget(notice, { ...shop, role: "barber" })).toBeUndefined();
  }
});
