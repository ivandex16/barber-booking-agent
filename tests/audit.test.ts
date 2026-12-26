// SEC-07: registro de acciones.
import request from "supertest";
import { createApp } from "../src/api/app";
import { audit } from "../src/api/audit";
import { pool, resetDb } from "../src/api/db";
import { AUDIT_DAYS, deleteExpiredData } from "../src/api/retention";

jest.setTimeout(30_000);

const app = createApp({ auth: { mailer: { send: async () => {} }, webUrl: "http://web.test" } });
const ANA = { name: "Ana Pérez", email: "ana@example.invalid", password: "una-clave-larga-1", shopName: "Barbería Norte" };

beforeEach(async () => {
  await resetDb();
});

const entries = async () => (await pool.query(`SELECT action, owner_id, shop_id, target, ip FROM audit_log ORDER BY id`)).rows;

test("anota el registro, el login y los cambios del panel, sin secretos", async () => {
  const agent = request.agent(app);
  const owner = (await agent.post("/auth/register").send(ANA).expect(201)).body;
  await agent.post("/auth/login").send({ email: ANA.email, password: ANA.password }).expect(200);
  const base = `/panel/api/shops/${owner.shops[0].slug}`;
  await agent.post(`${base}/barbers`).send({ name: "Pedro" }).expect(201);
  await agent.patch(`${base}/profile`).send({ address: "Calle 1 # 2-3" }).expect(200);

  const rows = await entries();
  expect(rows.map((r) => r.action)).toEqual(["account.register", "login", "barber.create", "profile.update"]);
  expect(rows.every((r) => r.owner_id === owner.id && r.ip)).toBe(true);
  expect(rows[2]).toMatchObject({ shop_id: owner.shops[0].id, target: "pedro" });
  expect(rows[3]!.target).toBe("address"); // qué campos, no qué valores
  expect(JSON.stringify(rows)).not.toContain(ANA.password);
  expect(JSON.stringify(rows)).not.toContain("Calle 1");
});

test("lo que falla no se anota", async () => {
  const agent = request.agent(app);
  const owner = (await agent.post("/auth/register").send(ANA).expect(201)).body;
  await request(app).post("/auth/login").send({ email: ANA.email, password: "otra-clave-mala-9" }).expect(401);
  await agent.patch(`/panel/api/shops/${owner.shops[0].slug}/barbers/nadie`).send({ name: "Nadie" }).expect(404);
  expect((await entries()).map((r) => r.action)).toEqual(["account.register"]);
});

test("el rol de las barberías no lo puede leer", async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN; SET LOCAL ROLE app_user");
    await expect(client.query("SELECT 1 FROM audit_log")).rejects.toThrow(/permission denied/);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("si el registro falla, no lanza", async () => {
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  await expect(audit({ action: "x".repeat(100) })).resolves.toBeUndefined();
  expect(error).toHaveBeenCalled();
  error.mockRestore();
});

test("se borra a los 12 meses", async () => {
  await audit({ action: "reciente" });
  await pool.query(`INSERT INTO audit_log (at, action) VALUES (now() - make_interval(days => $1), 'vieja')`, [AUDIT_DAYS + 1]);
  expect((await deleteExpiredData()).auditEntries).toBe(1);
  expect((await entries()).map((r) => r.action)).toEqual(["reciente"]);
});
