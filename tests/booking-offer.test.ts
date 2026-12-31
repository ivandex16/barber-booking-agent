import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/api/app";
import { agenda, cobrarCita, listarHorarios, reservarCita, reservarDesdePanel, type Result } from "../src/api/booking.service";
import { AppointmentResponse, PromotionBody, SlotsResponse } from "../src/api/contract";
import { pool, resetDb, withShop } from "../src/api/db";
import { cambiarEstadoPromocion, guardarPromocion, habilitarPromociones, promocionesDeCita } from "../src/api/promotions.service";
import { crearSesion } from "../src/api/sessions.service";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { filoShopId, seedBarber, seedService } from "./setup/shop";

const app = createApp();
const phone = "3001234567";
const nextDay = (date: string) => new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
let date = nextDay(todayInBogota());
while (weekdayOf(date) !== 2) date = nextDay(date);
const start = (time: string) => `${date}T${time}:00-05:00`;
const service = { barberId: "carlos", serviceId: "corte" };
const form = { name: "Mañanas", conditionKind: "always", rewardKind: "amount", rewardValue: 5000 };
let shop: string;
beforeAll(async () => { shop = await filoShopId(); });
beforeEach(async () => {
  await resetDb();
  await habilitarPromociones(shop, true);
});

function data<T>(result: Result<T>) {
  if (!result.ok) throw new Error(result.message);
  return result.data;
}
const promo = async (fields: object = {}, id?: string) =>
  data(await guardarPromocion(shop, PromotionBody.parse({ ...form, ...fields }), id));
const slots = async (fields: object = {}) =>
  SlotsResponse.parse((await request(app).get("/slots").query({ ...service, date, ...fields }).expect(200)).body);
const suggestions = async (id: string) => data(await promocionesDeCita(shop, id));
const charge = async (id: string, promotionId: string | null) =>
  data(await cobrarCita(shop, id, randomUUID(), { role: "owner", permissions: [], discountCapPct: null }, { promotionId }, new Date(start("19:00"))));
const panel = async (time: string) => data(await reservarDesdePanel(shop, {
  ...service, start: start(time), clientName: "Prueba", clientPhone: phone,
}));
async function book(time = "10:00") {
  const { token } = await crearSesion(shop, { clientPhone: phone });
  const response = await request(app).post(`/sessions/${token}/appointments`).send({ ...service, start: start(time) }).expect(201);
  return AppointmentResponse.parse(response.body);
}

test("solo horas libres de la franja, barbero y día elegidos, nunca personales ni de otra barbería", async () => {
  await promo({ conditionKind: "first_visit", rewardValue: 10000 });
  await promo({ weekdays: [2], startMin: 600, endMin: 660, barberIds: ["carlos"] });
  await panel("10:30");
  const result = await slots();
  expect(result.offers?.map((o) => o.start)).toEqual(["10:00", "10:10", "10:20"].map(start).filter((s) => result.slots.includes(s)));
  expect(result.offers).toContainEqual({ start: start("10:00"), name: form.name, discountCOP: 5000, totalCOP: 20000 });
  expect((await slots({ barberId: "andres" })).offers).toBeUndefined();
  expect((await slots({ date: nextDay(date) })).offers).toBeUndefined();
  expect(data(await listarHorarios(shop, { ...service, date }))).not.toHaveProperty("offers");
  const other = (await pool.query("INSERT INTO shops (slug, name, promotions_enabled) VALUES ('norte', 'Norte', true) RETURNING id")).rows[0].id;
  await seedBarber(other, "carlos", "Carlos");
  await seedService(other, "corte", "Corte", 30, 25000);
  expect((await slots({ shop: "norte" })).offers).toBeUndefined();
  expect((await book()).offer?.discountCOP).toBe(5000);
  await habilitarPromociones(shop, false);
  expect(await slots()).not.toHaveProperty("offers");
  expect((await book("11:00")).offer).toBeNull();
});

test("anticipación y tope total agotado después de reservar", async () => {
  await promo({ conditionKind: "advance", conditionValue: 720, rewardValue: 15000 });
  const p = await promo({ conditionKind: "advance", conditionValue: 1, maxUsesTotal: 1 });
  expect((await slots()).offers?.[0]?.discountCOP).toBe(5000);
  const a = await book();
  await charge((await panel("09:00")).id, p.id);
  expect((await slots()).offers).toBeUndefined();
  expect((await book("12:00")).offer).toBeNull();
  expect(await suggestions(a.id)).toMatchObject([{ promotionId: p.id, discountCOP: 5000 }]);
});

test("la ficha de la sesión determina el tope individual, incluso si se excluye al cliente de paso", async () => {
  const p = await promo({ maxUsesPerClient: 1, walkInWithClientCap: "deny" });
  await charge((await panel("09:00")).id, p.id);
  expect((await slots()).offers?.length).toBeGreaterThan(0);
  expect((await book()).offer).toBeNull();
  expect((await agenda(shop, date, date)).appointments.every((a) => a.offered === null)).toBe(true);
});

test("no se acepta un precio ni promoción y las otras vías no guardan oferta", async () => {
  const p = await promo();
  const { token } = await crearSesion(shop, { clientPhone: phone });
  for (const extra of [{ priceCOP: 1 }, { promotionId: p.id }, { offer: {} }, { discountCOP: 10 }, { totalCOP: 1 }]) {
    await request(app).post(`/sessions/${token}/appointments`).send({ ...service, start: start("10:00"), ...extra }).expect(400);
  }
  const a = await panel("09:00");
  expect(a.offered).toBeNull();
  expect((await charge(a.id, p.id)).charge).not.toHaveProperty("usedOfferedPromotion");
  expect(data(await reservarCita(shop, { ...service, start: start("10:00"), clientName: "Prueba", clientPhone: phone })).offer).toBeNull();
  expect((await agenda(shop, date, date)).appointments.every((a) => !a.offered)).toBe(true);
});

test("edición, pausa, apagado e interruptor conservan la frase y el descuento ofrecidos", async () => {
  const p = await promo({ barberIds: ["carlos"], serviceIds: ["corte"] });
  const a = await book();
  expect(a.offer).toEqual({ name: form.name, discountCOP: 5000, totalCOP: 20000 });
  await promo({ rewardValue: 1000 }, p.id);
  const saved = [{ promotionId: p.id, discountCOP: 5000, kind: "calendar", reason: "Se le mostró al reservar." }];
  expect(await suggestions(a.id)).toMatchObject(saved);
  for (const state of ["paused", "off"] as const) {
    await cambiarEstadoPromocion(shop, p.id, state);
    expect(await suggestions(a.id)).toMatchObject(saved);
  }
  await promo({ rewardValue: 9000 });
  await habilitarPromociones(shop, false);
  expect(await suggestions(a.id)).toMatchObject(saved);
  const paid = await charge(a.id, p.id);
  expect(paid.offered).toEqual({ summary: p.summary, discountCOP: 5000 });
  expect(paid.charge).toMatchObject({ promotionSummary: p.summary, totalCOP: 20000, usedOfferedPromotion: true });
  expect((await agenda(shop, date, date)).appointments[0]).toEqual(paid);
});

test("si la misma mejora solo se ofrece una vez, con la frase nueva", async () => {
  const p = await promo();
  const a = await book();
  const better = await promo({ rewardValue: 8000 }, p.id);
  expect(await suggestions(a.id)).toMatchObject([{ promotionId: p.id, discountCOP: 8000 }]);
  expect((await charge(a.id, p.id)).charge).toMatchObject({ promotionSummary: better.summary, totalCOP: 17000, usedOfferedPromotion: true });
});

test("los sellos ganan sin sumar y el cobro sin promoción también conserva lo mostrado", async () => {
  const p = await promo();
  const stamps = await promo({ conditionKind: "visits", conditionValue: 2, rewardValue: 10000 });
  await charge((await panel("09:00")).id, null);
  const a = await book();
  const paid = await charge(a.id, null);
  expect(paid.charge).toMatchObject({ promotionSummary: null, totalCOP: 25000, usedOfferedPromotion: false });
  const b = await book("11:00");
  expect(b.offer?.discountCOP).toBe(5000);
  expect(await suggestions(b.id)).toMatchObject([{ promotionId: stamps.id, totalCOP: 15000 }, { promotionId: p.id }]);
  const other = await charge(b.id, stamps.id);
  expect(other.charge).toMatchObject({ totalCOP: 15000, usedOfferedPromotion: false });
  for (const item of [paid, other]) expect(item.offered).toEqual({ summary: p.summary, discountCOP: 5000 });
});

test("la migración exige una oferta completa y un descuento entre 1 y el precio", async () => {
  const p = await promo();
  const a = await panel("10:00");
  for (const values of [[null, "Texto", 1], [p.id, null, 1], [p.id, "Texto", null], [p.id, "Texto", 0], [p.id, "Texto", 25001]]) {
    await expect(withShop(shop, (db) => db.query(
      `UPDATE appointments SET offered_promotion_id = $3, offered_promotion_summary = $4, offered_discount_cop = $5
       WHERE shop_id = $1 AND id = $2`, [shop, a.id, ...values],
    ))).rejects.toMatchObject({ code: "23514" });
  }
});
