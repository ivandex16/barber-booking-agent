import {
  badgeLabel, idsToMarkOnClose, newNotices, noticeSnapshot, noticeTarget, noticeTime, noticeTitle, type Notice,
} from "../web/src/panel/notifications";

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

test("los avisos del barbero abren Mis citas en el día indicado o en hoy fuera del rango", () => {
  const now = new Date("2027-01-02T02:00:00Z"); // En Bogotá aún es 1 de enero.
  const to = "/panel/$slug/mis-citas";
  for (const kind of ["appointment.booked", "appointment.cancelled", "appointment.client_moved", "appointment.client_cancelled"] as const) {
    const target = (appointmentDate?: string) => noticeTarget({ ...appointment, kind, appointmentDate }, { ...shop, role: "barber" }, now);
    for (const dia of ["2027-01-02", "2027-01-08"]) {
      expect(target(dia)).toEqual({ to, params, search: { dia } });
    }
    for (const date of ["2026-12-31", "2027-01-09", undefined]) {
      expect(target(date)).toEqual({ to, params, search: { dia: "2027-01-01" } });
    }
  }
});

test("la cancelación del panel no abre la agenda del dueño ni del equipo", () => {
  for (const role of ["owner", "staff"] as const) {
    expect(noticeTarget({ ...appointment, kind: "appointment.cancelled" }, { ...shop, role })).toBeUndefined();
  }
});

test("el administrador puede consultar promociones y fichas desde sus avisos", () => {
  const deleted = { kind: "promotion.deleted" } as const;
  expect(noticeTarget(deleted, shop)).toEqual({ to: "/panel/$slug/promociones", params, search: {} });
  expect(noticeTarget(deleted, { ...shop, promotionsEnabled: false })).toBeUndefined();
  expect(noticeTarget(promotion, shop)).toEqual({ to: "/panel/$slug/promociones", params, search: { promo: promotion.promotionId } });
  expect(noticeTarget(barber, shop)).toEqual({ to: "/panel/$slug/barberos/$barberId", params: { ...params, ...barber } });
  expect(noticeTarget({}, shop)).toBeUndefined();
  expect(noticeTarget(promotion, { ...shop, promotionsEnabled: false })).toBeUndefined();
  for (const notice of [promotion, deleted, barber, appointment]) {
    expect(noticeTarget(notice, { ...shop, role: "barber" })).toBeUndefined();
  }
});

test("cada tipo tiene un título corto", () => {
  const kinds: Notice["kind"][] = [
    "promotion.activated", "promotion.paused", "promotion.off", "promotion.updated", "promotion.deleted", "promotions.enabled",
    "promotions.disabled", "no_show.report", "charge.manual", "charge.void", "barber.day_off",
  ];
  expect(kinds.map(noticeTitle)).toEqual([
    "Promoción activada", "Promoción pausada", "Promoción apagada", "Promoción editada", "Promoción eliminada", "Promociones encendidas",
    "Promociones apagadas", "Cliente no vino", "Descuento puntual", "Cobro anulado", "Ausencia registrada",
  ]);
});

const sample: Notice = { id: "a", kind: "promotions.enabled", text: "Se encendieron.", createdAt: "2026-12-31T15:00:00Z", readAt: null };

test("la foto conserva el orden de cada grupo y excluye los avisos que llegan después", () => {
  const read = { ...sample, id: "d", readAt: sample.createdAt };
  const items = [read, { ...sample, id: "c" }, { ...read, id: "b" }, sample];
  const snapshot = noticeSnapshot(items);
  items.unshift({ ...sample, id: "e" });
  expect(snapshot).toEqual({ fresh: ["c", "a"], older: ["d", "b"] });
  expect(idsToMarkOnClose(snapshot, items)).toEqual(["c", "a"]);
});

test("al cerrar solo se marcan los mostrados que siguen sin leer", () => {
  const next = { ...sample, id: "b" };
  const snapshot = noticeSnapshot([next, sample]);
  const read = { ...sample, readAt: sample.createdAt };
  expect(idsToMarkOnClose(snapshot, [next, read])).toEqual(["b"]);
  expect(idsToMarkOnClose(snapshot, [{ ...next, readAt: sample.createdAt }, read])).toEqual([]);
  expect(idsToMarkOnClose(snapshot, [read])).toEqual([]);
});

test("sin avisos nuevos al abrir no se marca nada al cerrar", () => {
  const older = { ...sample, id: "b", readAt: sample.createdAt };
  expect(idsToMarkOnClose(noticeSnapshot([older]), [sample, older])).toEqual([]);
  expect(idsToMarkOnClose(noticeSnapshot([]), [])).toEqual([]);
});

test("la primera carga es silenciosa y al cambiar de barbería empieza de cero", () => {
  const first = newNotices(undefined, "filo", [sample]);
  expect(first.fresh).toEqual([]);
  const other = newNotices(first.history, "norte", [{ ...sample, id: "otra" }]);
  expect(other.fresh).toEqual([]);
  expect(other.history.ids).toEqual(new Set(["otra"]));
});

test("solo salen los nuevos sin leer, en el orden de la lista", () => {
  const next = { ...sample, id: "b" };
  const read = { ...sample, id: "c", readAt: sample.createdAt };
  const { history } = newNotices(undefined, "filo", [sample]);
  expect(newNotices(history, "filo", [read, sample]).fresh).toEqual([]);
  expect(newNotices(history, "filo", [next, read, sample]).fresh).toEqual([next]);
  const empty = newNotices(undefined, "filo", []);
  const batch = newNotices(empty.history, "filo", [next, read, sample]);
  expect(batch.fresh).toEqual([next, sample]);
  const later = newNotices(batch.history, "filo", []);
  expect(newNotices(later.history, "filo", [sample]).fresh).toEqual([]);
});
