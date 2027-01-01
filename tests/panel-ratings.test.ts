import { ratingMonth, starLabel } from "../web/src/ratings";
import { noticeTarget, ratingTarget } from "../web/src/panel/notifications";

test("el mes de Bogotá cambia a las cinco UTC y cuenta el día bisiesto", () => {
  expect(ratingMonth(new Date("2027-01-01T04:59:59Z"))).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
  expect(ratingMonth(new Date("2027-01-01T05:00:00Z"))).toEqual({ desde: "2027-01-01", hasta: "2027-01-31" });
  expect(ratingMonth(new Date("2028-02-21T18:00:00Z"))).toEqual({ desde: "2028-02-01", hasta: "2028-02-29" });
});

test("las estrellas se leen en singular, plural y con coma decimal", () => {
  expect([1, 2, 3.67, 5].map(starLabel)).toEqual(["1 estrella", "2 estrellas", "3,7 estrellas", "5 estrellas"]);
});

const notice = { kind: "rating.low", appointmentId: "A100", appointmentDate: "2026-12-24" } as const;
const shop = { slug: "filo", role: "owner" as const, permissions: [], promotionsEnabled: false };
const home = { to: "/panel/$slug/inicio", params: { slug: "filo" } };

test("el aviso abre la ficha de la cita exacta", async () => {
  const agenda = jest.fn(async () => ({ appointments: [{ id: "A001", clientId: "otro" }, { id: "A100", clientId: "lucia" }] }));
  expect(await ratingTarget(notice, shop, agenda)).toEqual({
    to: "/panel/$slug/clientes/$clientId", params: { slug: "filo", clientId: "lucia" },
  });
  expect(agenda).toHaveBeenCalledWith("filo", notice.appointmentDate, notice.appointmentDate);
});

test("sin permiso, fecha, ficha o conexión se abre Inicio", async () => {
  const agenda = jest.fn(async () => ({ appointments: [{ id: "A100", clientId: null }] }));
  expect(noticeTarget(notice, shop)).toEqual(home);
  expect(await ratingTarget(notice, { ...shop, role: "staff", permissions: ["ratings.view"] }, agenda)).toEqual(home);
  expect(await ratingTarget({}, shop, agenda)).toEqual(home);
  expect(agenda).not.toHaveBeenCalled();
  expect(await ratingTarget(notice, shop, agenda)).toEqual(home);
  expect(await ratingTarget(notice, shop, async () => { throw new Error(); })).toEqual(home);
});
