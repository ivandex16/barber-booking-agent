import { PromotionBody, promotionRewardSummary } from "../src/api/contract";
import { clientProgress } from "../src/api/promotions.engine";

const client = { hasConsent: true, birthday: { day: 31, month: 12 } };
const stamps = {
  ...PromotionBody.parse({ name: "Sellos", conditionKind: "visits", conditionValue: 2, stampsExpireMonths: 1,
    stampServiceIds: ["corte"], rewardKind: "percent", rewardValue: 20 }),
  status: "active" as const, id: "p", summary: "Resumen", rewardSummary: "20 % de descuento",
};
const birthday = { ...stamps, conditionKind: "birthday" as const, conditionValue: 3 };
const visit = (day: string, serviceId = "corte", promotionId: string | null = null) =>
  ({ chargedAt: new Date(day + "T23:30:00-05:00"), serviceId, promotionId });
const at = (date: string) => new Date(date + "T12:00:00-05:00");
const visits = [visit("2027-02-08"), visit("2027-01-31"), visit("2027-02-12", "barba")];

test("el sello más antiguo vence al final del mes en Bogotá y el siguiente sigue vigente", () => {
  expect(clientProgress(client, visits, [stamps], new Date("2027-02-28T04:59Z"))[0]).toMatchObject({
    stamps: 2, needed: 2, ready: true, expiresOn: "2027-02-28", stampsExpiryMode: "each",
  });
  expect(clientProgress(client, visits, [stamps], at("2027-02-28"))[0]).toMatchObject({
    stamps: 1, ready: false, expiresOn: "2027-03-08",
  });
  expect(clientProgress(client, visits, [stamps], at("2027-03-08"))).toEqual([]);
});

test("la tarjeta vence entera y se reinicia con el primer sello nuevo", () => {
  const card = { ...stamps, stampsExpiryMode: "card" as const };
  expect(clientProgress(client, visits, [card], at("2027-02-27"))[0]).toMatchObject({
    stamps: 2, expiresOn: "2027-02-28", stampsExpiryMode: "card",
  });
  expect(clientProgress(client, visits, [card], at("2027-02-28"))).toEqual([]);
  expect(clientProgress(client, [...visits, visit("2027-02-28")], [card], at("2027-03-01"))[0])
    .toMatchObject({ stamps: 1, expiresOn: "2027-03-28" });
});

test("canjear reinicia el avance y solo suma si corresponde", () => {
  const redeemed = [...visits, visit("2027-02-14", "corte", "p")];
  const today = at("2027-02-15");
  expect(clientProgress(client, redeemed, [stamps], today)).toEqual([]);
  const rule = { ...stamps, redeemVisitEarnsStamp: true, stampsExpireMonths: null, stampsRewardOn: "completing" as const };
  expect(clientProgress(client, redeemed, [rule], today)[0]).toMatchObject({ stamps: 1, expiresOn: null, ready: false });
});

test("solo fichas autorizadas y promociones personales de sellos o cumpleaños vigentes", () => {
  const today = at("2027-02-15");
  for (const person of [null, { ...client, hasConsent: false }]) {
    expect(clientProgress(person, visits, [stamps], today)).toEqual([]);
  }
  expect(clientProgress(client, visits, [
    { ...stamps, status: "paused" }, { ...stamps, validTo: "2027-02-14" },
    { ...stamps, validFrom: "2027-02-16" }, { ...stamps, conditionKind: "first_visit" },
  ], today)).toEqual([]);
});

test("el aviso empieza 30 días antes de la ventana y termina al cerrar, incluso entre años", () => {
  const check = (date: string) => clientProgress(client, [], [birthday], at(date));
  expect(check("2026-11-27")).toEqual([]);
  expect(check("2026-11-28")[0]).toMatchObject({ celebration: "2026-12-31", from: "2026-12-28", to: "2027-01-03" });
  expect(check("2027-01-03")).toEqual(check("2026-11-28"));
  expect(check("2027-01-04")).toEqual([]);
  expect(clientProgress({ ...client, birthday: null }, [], [birthday], at("2026-12-31"))).toEqual([]);
});

test("el 29 de febrero solo se ajusta en años comunes", () => {
  const person = { ...client, birthday: { day: 29, month: 2 } };
  expect(clientProgress(person, [], [birthday], at("2027-02-28"))[0]).toMatchObject({ celebration: "2027-02-28" });
  expect(clientProgress(person, [], [birthday], at("2028-02-28"))[0]).toMatchObject({ celebration: "2028-02-29" });
  expect(promotionRewardSummary(birthday, {})).toBe("20 % de descuento");
  expect(promotionRewardSummary({ ...birthday, serviceIds: ["corte"] }, { corte: "Corte" })).toBe("20 % de descuento en Corte");
});
