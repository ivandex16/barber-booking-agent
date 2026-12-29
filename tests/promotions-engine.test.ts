import { PromotionBody } from "../src/api/contract";
import { promotionsFor, type ChargedVisit, type EnginePromotion, type PromotionClient } from "../src/api/promotions.engine";

const at = (date: string, time = "10:00") => new Date(`${date}T${time}:00-05:00`);
const appointment = {
  serviceId: "barba", barberId: "ana", priceCOP: 25000,
  start: at("2027-01-03", "20:00"), createdAt: at("2027-01-02", "20:00"),
};
const client = { hasConsent: true, birthday: { day: 31, month: 12 } };
const now = at("2030-01-01"); // El cobro tardío no cambia la fecha de referencia.
const promo: EnginePromotion = {
  ...PromotionBody.parse({ name: "Oferta", conditionKind: "always", rewardKind: "percent", rewardValue: 20 }),
  status: "active", id: "p", usesTotal: 0, usesByClient: 0,
};
const stamps: EnginePromotion = { ...promo, conditionKind: "visits", conditionValue: 2, stampsExpireMonths: 12 };
const birthday: EnginePromotion = { ...promo, conditionKind: "birthday", conditionValue: 3 };
const first: EnginePromotion = { ...promo, conditionKind: "first_visit" };
const back: EnginePromotion = { ...promo, conditionKind: "win_back", conditionValue: 15 };
const advance: EnginePromotion = { ...promo, conditionKind: "advance", conditionValue: 24 };
const visit = (date: string, serviceId = "barba", promotionId: string | null = null): ChargedVisit =>
  ({ chargedAt: at(date), serviceId, promotionId });
const recent = visit("2027-01-01");
const check = (changes: Partial<EnginePromotion>, visits: ChargedVisit[] = [], start = appointment.start,
  person: PromotionClient | null = client) =>
  promotionsFor({ ...appointment, start }, person, visits, [{ ...promo, ...changes }], now)[0];

test("alternativas independientes, orden estable en empate y total mínimo cero", () => {
  const result = promotionsFor(appointment, client, [], [
    promo, { ...promo, id: "a", rewardKind: "amount", rewardValue: 5000 },
    { ...first, id: "b", rewardKind: "amount", rewardValue: 30000 },
  ], now);
  expect(result.map((p) => [p.promotionId, p.kind, p.discountCOP, p.totalCOP])).toEqual([
    ["b", "personal", 25000, 0], ["p", "calendar", 5000, 20000], ["a", "calendar", 5000, 20000],
  ]);
  expect(result.every((p) => p.reason.length > 0)).toBe(true);
  expect(promotionsFor({ ...appointment, priceCOP: 103 }, client, [], [promo], now)[0]?.discountCOP).toBe(21);
  expect(promotionsFor({ ...appointment, priceCOP: 0 }, client, [], [promo], now)).toEqual([]);
});

test("el precio fijo debe mejorar el precio reservado", () => {
  const fixed = { ...promo, serviceIds: ["barba"], rewardKind: "fixed_price" as const };
  expect(check({ ...fixed, rewardValue: 20000 })?.totalCOP).toBe(20000);
  expect(check({ ...fixed, rewardValue: 25000 })).toBeUndefined();
  expect(check({ ...fixed, rewardValue: 26000 })).toBeUndefined();
});

test("el porcentaje se redondea al peso o baja al múltiplo elegido sin redondeo previo", () => {
  // El 20 % de 14.999 es 2.999,8. Redondear primero daría 3.000 en los tres casos.
  const offer = (discountRounding: 1 | 100 | 1000, priceCOP = 14999) =>
    promotionsFor({ ...appointment, priceCOP }, client, [], [{ ...promo, discountRounding }], now)[0];
  expect(offer(1)?.discountCOP).toBe(3000);
  expect(offer(100)?.discountCOP).toBe(2900);
  expect(offer(1000)?.discountCOP).toBe(2000);
  expect(offer(1000, 4999)).toBeUndefined();
});

test("el redondeo no altera montos, precios fijos ni servicios gratis", () => {
  const rule = { discountRounding: 1000 as const, serviceIds: ["barba"] };
  expect(check({ ...rule, rewardKind: "amount", rewardValue: 1555 })?.discountCOP).toBe(1555);
  expect(check({ ...rule, rewardKind: "fixed_price", rewardValue: 19999 })?.totalCOP).toBe(19999);
  const free = { ...promo, ...rule, rewardKind: "free" as const, rewardValue: null };
  expect(promotionsFor({ ...appointment, priceCOP: 15555 }, client, [], [free], now)[0]?.totalCOP).toBe(0);
});

test("gratis solo para el servicio y barbero elegidos, combo por id propio", () => {
  const free = { ...promo, serviceIds: ["barba"], barberIds: ["ana"], rewardKind: "free" as const, rewardValue: null };
  expect(check(free)?.totalCOP).toBe(0);
  expect(check({ ...free, barberIds: ["otro"] })).toBeUndefined();
  const combo = { ...appointment, serviceId: "corte-barba" };
  expect(promotionsFor(combo, client, [], [free], now)).toEqual([]);
  expect(promotionsFor(combo, client, [], [{ ...free, serviceIds: [combo.serviceId] }], now)[0]?.totalCOP).toBe(0);
});

test("domingo en Bogotá aunque en UTC sea lunes, fechas inclusivas y hora final excluida", () => {
  const slot = { validFrom: "2027-01-03", validTo: "2027-01-03", weekdays: [0], startMin: 1200, endMin: 1260 };
  expect(check(slot)).toBeDefined();
  expect(check(slot, [], at("2027-01-03", "20:59"))).toBeDefined();
  for (const change of [{ validFrom: "2027-01-04" }, { validTo: "2027-01-02" }, { weekdays: [1] },
    { startMin: 1201, endMin: 1260 }, { startMin: 1140, endMin: 1200 },
    { status: "paused" as const }, { status: "off" as const }]) {
    expect(check(change)).toBeUndefined();
  }
});

test("anticipación desde la creación, al límite, un milisegundo menos y sin fecha", () => {
  expect(check(advance)?.reason).toContain("24 horas");
  for (const createdAt of [null, new Date(appointment.createdAt.getTime() + 1)]) {
    expect(promotionsFor({ ...appointment, createdAt }, null, [], [advance], now)).toEqual([]);
  }
});

test.each([null, { ...client, hasConsent: false }])("D7 solo calendario para %j", (person) => {
  const all = [first, stamps, back, birthday, promo, advance];
  for (const history of [[], [visit("2026-10-01"), visit("2026-11-01")]]) {
    expect(promotionsFor(appointment, person, history, all, now).map((p) => p.kind)).toEqual(["calendar", "calendar"]);
  }
});

test("topes independientes, también sin autorización y con paso configurable", () => {
  const cap = { maxUsesPerClient: 2, maxUsesTotal: 5, usesTotal: 4, usesByClient: 1 };
  expect(check(cap)).toBeDefined();
  expect(check({ ...cap, usesTotal: 5 })).toBeUndefined();
  expect(check({ ...cap, usesByClient: 2 })).toBeUndefined();
  expect(check({ ...cap, usesByClient: 2 }, [], appointment.start, { ...client, hasConsent: false })).toBeUndefined();
  const walkIn = (p: Partial<EnginePromotion>) => check(p, [], appointment.start, null);
  expect(walkIn(cap)).toBeDefined();
  expect(walkIn({ ...cap, walkInWithClientCap: "allow" })).toBeDefined();
  expect(walkIn({ ...cap, walkInWithClientCap: "deny" })).toBeUndefined();
  expect(walkIn({ walkInWithClientCap: "deny" })).toBeDefined();
  expect(walkIn({ ...cap, usesTotal: 5 })).toBeUndefined();
});

test("primera visita y regreso desde el último cobro previo, sin depender del orden", () => {
  expect(check(first)?.reason).toContain("primera");
  expect(check(first, [visit("2027-01-04")])).toBeUndefined();
  expect(check(first, [recent])).toBeUndefined();
  expect(check(back)).toBeUndefined();
  expect(check(back, [visit("2026-12-19")])?.reason).toContain("15 días");
  expect(check(back, [visit("2026-12-20"), visit("2026-10-01")])).toBeUndefined();
});

test("cumpleaños a ambos lados del cambio de año y ficha sin fecha", () => {
  expect(check(birthday)?.reason).toContain("31 de diciembre");
  expect(check(birthday, [], at("2027-01-04"))).toBeUndefined();
  expect(check(birthday, [], at("2026-12-30"), { ...client, birthday: { day: 2, month: 1 } })?.reason).toContain("2 de enero");
  expect(check(birthday, [], appointment.start, { ...client, birthday: null })).toBeUndefined();
});

test("29 de febrero se celebra el 28 solo en año común", () => {
  const leap = (date: string) => check({ ...birthday, conditionValue: 0 }, [], at(date),
    { ...client, birthday: { day: 29, month: 2 } });
  expect(leap("2027-02-28")).toBeDefined();
  expect(leap("2027-03-01")).toBeUndefined();
  expect(leap("2028-02-28")).toBeUndefined();
  expect(leap("2028-02-29")).toBeDefined();
});

test("sellos por servicio, premio siguiente por defecto o al completar si esta cita suma", () => {
  const selected = { ...stamps, stampServiceIds: ["barba"] };
  const mixed = [recent, visit("2026-12-01", "corte-barba")];
  expect(check(selected, mixed)).toBeUndefined();
  expect(check({ ...selected, stampsRewardOn: "next" }, mixed)).toBeUndefined();
  expect(check(stamps, mixed)?.reason).toContain("2 sellos");
  expect(check({ ...selected, stampsRewardOn: "completing" }, mixed)?.reason).toContain("completa");
  expect(check({ ...selected, stampServiceIds: ["corte-barba"], stampsRewardOn: "completing" }, mixed)).toBeUndefined();
});

test("vence en la fecha de la cita, ajusta el fin de mes y respeta null", () => {
  const history = [recent, visit("2026-01-03")];
  expect(check(stamps, history)).toBeUndefined();
  expect(check(stamps, [recent, visit("2026-01-04")])).toBeDefined();
  expect(check({ ...stamps, stampsExpireMonths: null }, history)).toBeDefined();
  const january = [visit("2027-01-31"), visit("2027-02-01")];
  expect(check({ ...stamps, stampsExpireMonths: 1 }, january, at("2027-02-27"))).toBeDefined();
  expect(check({ ...stamps, stampsExpireMonths: 1 }, january, at("2027-02-28"))).toBeUndefined();
});

test("el último canje reinicia incluso si fue otro servicio, no suma y otra promoción no reinicia", () => {
  const history = [recent, visit("2026-11-01"), visit("2026-12-01", "barba", stamps.id), visit("2026-10-01", "barba", stamps.id)];
  expect(check(stamps, history)).toBeUndefined();
  const after = [...history, visit("2026-12-15", "barba", "otra")];
  expect(check({ ...stamps, stampServiceIds: ["barba"] }, [...after, visit("2027-01-02", "corte", stamps.id)])).toBeUndefined();
  expect(check(stamps, after)).toBeDefined();
});

test("el canje puede iniciar la tarjeta si el servicio suma sellos", () => {
  const rule = { ...stamps, stampServiceIds: ["barba"], redeemVisitEarnsStamp: true };
  const history = (service: string) => [recent, visit("2026-12-01", service, stamps.id), visit("2026-11-01")];
  expect(check({ ...rule, redeemVisitEarnsStamp: false }, history("barba"))).toBeUndefined();
  expect(check(rule, history("barba"))?.reason).toContain("2 sellos");
  expect(check(rule, history("corte"))).toBeUndefined();
});

const card: EnginePromotion = { ...stamps, stampsExpireMonths: 1, stampsExpiryMode: "card" };

test("la tarjeta vence completa el último día de febrero aunque queden sellos recientes", () => {
  const history = [visit("2027-02-15"), visit("2027-01-31"), visit("2027-02-10")];
  const expiry = at("2027-02-28");
  expect(check(card, history, at("2027-02-27"))?.reason).toContain("3 sellos");
  expect(check({ ...card, stampsRewardOn: "completing" }, history, expiry)).toBeUndefined();
  expect(check({ ...card, stampsExpiryMode: "each" }, history, expiry)?.reason).toContain("2 sellos");
  expect(check({ ...card, stampsExpireMonths: null }, history, expiry)?.reason).toContain("3 sellos");
});

test.each(["2027-02-28", "2027-03-02"])("un sello el %s abre otra tarjeta al vencer la anterior", (date) => {
  const history = [visit(date), visit("2027-01-31"), visit("2027-02-15")];
  expect(check(card, history, at("2027-03-03"))).toBeUndefined();
  expect(check(card, [visit("2027-03-05"), ...history], at("2027-03-06"))?.reason).toContain("2 sellos");
});
