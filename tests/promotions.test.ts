import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/api/app";
import { OwnerResponse, Promotion, PromotionsResponse } from "../src/api/contract";
import { pool, resetDb, withShop } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { filoShopId, seedBarber, seedService } from "./setup/shop";

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const base = "/panel/api/shops/filo/promotions";
const otherBase = "/panel/api/shops/norte/promotions";
const form = { name: "Martes de barba", conditionKind: "always", weekdays: [2], rewardKind: "fixed_price",
  rewardValue: 20000, serviceIds: ["barba"] };
const password = randomUUID();
let hash: string;
let shopId: string;
let owner: ReturnType<typeof request.agent>;

async function member(shop: string, role: "owner" | "staff") {
  const email = `${randomUUID()}@example.invalid`;
  const { rows } = await pool.query("INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Prueba', $2) RETURNING id", [email, hash]);
  await pool.query("INSERT INTO shop_members (shop_id, owner_id, role) VALUES ($1, $2, $3)", [shop, rows[0].id, role]);
  const agent = request.agent(app);
  await agent.post("/auth/login").send({ email, password }).expect(200);
  return agent;
}

beforeAll(async () => {
  hash = await hashPassword(password);
  shopId = await filoShopId();
});
beforeEach(async () => {
  await resetDb();
  owner = await member(shopId, "owner");
});

const create = async (fields: object = {}) => Promotion.parse((await owner.post(base).send({ ...form, ...fields }).expect(201)).body);
const list = async () => PromotionsResponse.parse((await owner.get(base).expect(200)).body);
const state = async (id: string, status: string) =>
  Promotion.parse((await owner.patch(`${base}/${id}/status`).send({ status }).expect(200)).body);

test("crear, reemplazar sin cambiar el estado, apagar y reactivar. Registro por id", async () => {
  const p = await create();
  expect(p).toMatchObject({ ...form, status: "active", kind: "calendar", summary: "Los martes, Barba a $20.000." });
  const url = `${base}/${p.id}`;
  expect((await state(p.id, "paused")).status).toBe("paused");
  const changes = { name: "Sellos", conditionKind: "visits", conditionValue: 6, rewardKind: "percent", rewardValue: 50,
    maxUsesTotal: 80, maxUsesPerClient: 2, validFrom: "2027-01-01", validTo: "2027-01-31",
    startMin: 540, endMin: 720, barberIds: ["andres"], stampServiceIds: ["corte-barba"], stampsExpireMonths: 12 };
  const edited = Promotion.parse((await owner.put(url).send(changes).expect(200)).body);
  expect(edited).toMatchObject({ ...changes, id: p.id, createdAt: p.createdAt, status: "paused", kind: "personal",
    serviceIds: null, weekdays: null });
  expect((await list()).promotions).toEqual([edited]);
  expect((await pool.query("SELECT updated_at > created_at AS changed FROM promotions")).rows[0].changed).toBe(true);
  expect((await state(p.id, "off")).status).toBe("off");
  expect((await state(p.id, "active")).status).toBe("active");
  await owner.delete(url).expect(404);
  const log = await pool.query("SELECT action, target FROM audit_log WHERE action LIKE 'promotion.%' ORDER BY id");
  expect(log.rows).toEqual(["create", "status", "update", "status", "status"].map((action) => ({ action: "promotion." + action, target: p.id })));
});

test("el interruptor se refleja en la sesión y no altera la lista ordenada por estado y fecha", async () => {
  const enabled = async () => OwnerResponse.parse((await owner.get("/auth/me").expect(200)).body).shops[0]?.promotionsEnabled;
  expect(await enabled()).toBe(false);
  expect(await list()).toEqual({ enabled: false, promotions: [] });
  const first = await create();
  const paused = await state((await create()).id, "paused");
  const off = await state((await create()).id, "off");
  const last = await create();
  for (const value of [true, false]) {
    await owner.put(base + "/enabled").send({ enabled: value }).expect(200, { enabled: value });
    expect(await enabled()).toBe(value);
    expect(await list()).toEqual({ enabled: value, promotions: [last, first, paused, off] });
  }
  expect((await pool.query("SELECT shop_id FROM audit_log WHERE action = 'promotions.enabled'")).rows)
    .toEqual([{ shop_id: shopId }, { shop_id: shopId }]);
});

test("sin sesión 401, empleado solo lee y los cuerpos e ids inválidos se rechazan", async () => {
  await request(app).get(base).expect(401);
  const p = await create();
  const staff = await member(shopId, "staff");
  expect(PromotionsResponse.parse((await staff.get(base).expect(200)).body).promotions).toEqual([p]);
  const url = `${base}/${p.id}`;
  await staff.post(base).send(form).expect(403);
  await staff.put(url).send(form).expect(403);
  await staff.patch(url + "/status").send({ status: "off" }).expect(403);
  await staff.put(base + "/enabled").send({ enabled: true }).expect(403);
  await owner.put(base + "/enabled").send({ enabled: 1 }).expect(400);
  await owner.post(base).send({ ...form, serviceIds: [] }).expect(400);
  await owner.put(base + "/mal").send(form).expect(400);
  await owner.patch(url + "/status").send({ status: "deleted" }).expect(400);
});

test("otra barbería no ve la promoción ni puede cambiarla. RLS también protege la consulta sin filtro", async () => {
  const p = await create();
  const otherId = (await pool.query("INSERT INTO shops (slug, name) VALUES ('norte', 'Norte') RETURNING id")).rows[0].id;
  const other = await member(otherId, "owner");
  await other.get(base).expect(404);
  await other.get(otherBase).expect(200, { enabled: false, promotions: [] });
  await other.put(otherBase + "/" + p.id).send(form).expect(404);
  await other.patch(otherBase + "/" + p.id + "/status").send({ status: "off" }).expect(404);
  expect((await withShop(otherId, (db) => db.query("SELECT * FROM promotions"))).rows).toEqual([]);
  expect((await pool.query("SELECT id FROM promotions")).rows).toEqual([{ id: p.id }]);
  await expect(withShop(shopId, (db) => db.query("DELETE FROM promotions"))).rejects.toMatchObject({ code: "42501" });
  await seedBarber(otherId, "otro", "Otro");
  await seedService(otherId, "otro", "Otro", 30, 10000);
  for (const fields of [{ serviceIds: ["otro"] }, { barberIds: ["otro"] },
    { conditionKind: "visits", conditionValue: 5, stampServiceIds: ["otro"] }]) {
    expect((await owner.post(base).send({ ...form, ...fields }).expect(400)).body.error).toBe("INVALID_INPUT");
  }
});

test("nombres actuales, combos explícitos e inactivos que solo se pueden conservar", async () => {
  await seedBarber(shopId, "prueba", "Juan");
  const fields = { ...form, barberIds: ["prueba"], conditionKind: "visits", conditionValue: 4, stampServiceIds: ["corte"] };
  const p = await create(fields);
  await pool.query("UPDATE services SET active = false, name = 'Perfilado' WHERE shop_id = $1 AND id IN ('barba', 'corte')", [shopId]);
  await pool.query("UPDATE barbers SET active = false, name = 'Pedro' WHERE shop_id = $1 AND id = 'prueba'", [shopId]);
  expect((await list()).promotions[0]?.summary).toContain("Perfilado a $20.000, con Pedro");
  const saved = await owner.put(base + "/" + p.id).send({ ...fields, name: "Nuevo nombre" }).expect(200);
  expect(Promotion.parse(saved.body)).toMatchObject({ serviceIds: ["barba"], barberIds: ["prueba"], stampServiceIds: ["corte"] });
  const active = await create({ serviceIds: ["corte-barba"] });
  for (const extra of [{ serviceIds: ["barba"] }, { barberIds: ["prueba"] },
    { conditionKind: "visits", conditionValue: 2, stampServiceIds: ["corte"] }]) {
    const body = { ...form, serviceIds: ["corte-barba"], ...extra };
    expect((await owner.post(base).send(body).expect(400)).body.error).toBe("INVALID_INPUT");
    expect((await owner.put(base + "/" + active.id).send(body).expect(400)).body.error).toBe("INVALID_INPUT");
  }
});

test("dos altas con 99 apagadas solo permiten una más", async () => {
  await pool.query(
    `INSERT INTO promotions (shop_id, name, status, condition_kind, reward_kind, reward_value)
     SELECT $1, 'Prueba', 'off', 'always', 'percent', 10 FROM generate_series(1, 99)`, [shopId],
  );
  const results = await Promise.all([owner.post(base).send(form), owner.post(base).send(form)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)?.body).toEqual({ error: "CONFLICT", message: "Llegaste al máximo de promociones" });
  expect((await list()).promotions).toHaveLength(100);
});

test("la base rechaza combinaciones inválidas incluso sin pasar por Zod", async () => {
  const sql = `INSERT INTO promotions (shop_id, name, condition_kind, condition_value, reward_kind, reward_value,
    service_ids, weekdays, start_min, end_min, stamps_expire_months) VALUES ($1,'Prueba',$2,$3,$4,$5,$6,$7,$8,$9,$10)`;
  const valid = { condition: "always", value: null, reward: "percent", amount: 10, services: null,
    days: null, start: null, end: null, expiry: null };
  for (const change of [
    { condition: "visits" }, { condition: "birthday", value: 16 }, { amount: null }, { reward: "free", amount: null },
    { reward: "fixed_price" }, { services: [] }, { days: [7] }, { start: 10 }, { start: 100, end: 60 }, { expiry: 12 },
  ]) {
    const args = [shopId, ...Object.values({ ...valid, ...change })];
    await expect(pool.query(sql, args)).rejects.toMatchObject({ code: "23514" });
  }
});

test("el cobro exige una promoción de su barbería", async () => {
  await pool.query(
    `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, start_at, end_at)
     VALUES ($1, 'carlos', 'corte', 'Prueba', now() - interval '1 hour', now())`, [shopId],
  );
  await expect(pool.query(
    `INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by, promotion_id, promotion_summary)
     SELECT shop_id, id, price_cop, price_cop, gen_random_uuid(), gen_random_uuid(), 'Prueba' FROM appointments`,
  )).rejects.toMatchObject({ code: "23503" });
});
