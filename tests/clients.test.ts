import { STAFF_PERMISSIONS } from "../src/api/permissions";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/api/app";
import { ApiError, ClientDetailResponse, ClientSearchResponse } from "../src/api/contract";
import { pool, resetDb } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { PRIVACY_VERSION } from "../src/api/privacy";
import { formatBogota } from "../src/api/time";
import { filoShopId } from "./setup/shop";

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const base = "/panel/api/shops/filo/clients";
const input = { name: "José Peña", phone: "3001234567", consent: true };
const password = randomUUID();
let hash: string;
let shopId: string;
let agent: ReturnType<typeof request.agent>;

beforeAll(async () => {
  shopId = await filoShopId();
  hash = await hashPassword(password);
});

async function member(shop: string, role: "owner" | "staff") {
  const email = `${randomUUID()}@example.invalid`;
  const { rows } = await pool.query("INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Ana', $2) RETURNING id", [email, hash]);
  const owner = rows[0].id;
  await pool.query("INSERT INTO shop_members (shop_id, owner_id, role, permissions) VALUES ($1, $2, $3, $4)", [shop, owner, role, role === "staff" ? STAFF_PERMISSIONS : []]);
  const browser = request.agent(app);
  await browser.post("/auth/login").send({ email, password }).expect(200);
  return { browser, owner };
}

beforeEach(async () => {
  await resetDb();
  agent = (await member(shopId, "owner")).browser;
});

async function search(q?: string) {
  const res = await agent.post(`${base}/search`).send({ q }).expect(200);
  return ClientSearchResponse.parse(res.body);
}

async function create(body = input) {
  const res = await agent.post(base).send(body).expect(201);
  return ClientDetailResponse.parse(res.body);
}

async function patch(id: string, body: object) {
  const res = await agent.patch(`${base}/${id}`).send(body).expect(200);
  return ClientDetailResponse.parse(res.body);
}

async function error(req: request.Test, status: number) {
  const res = await req.expect(status);
  return ApiError.parse(res.body);
}

test("las cuatro rutas exigen sesión y pertenecer a la barbería", async () => {
  const { rows } = await pool.query("INSERT INTO shops (slug, name) VALUES ('norte', 'Norte') RETURNING id");
  const other = (await member(rows[0].id, "owner")).browser;
  const { id } = await create();
  for (const [browser, status] of [[request.agent(app), 401], [other, 404]] as const) {
    await error(browser.post(`${base}/search`).send({}), status);
    await error(browser.get(`${base}/${id}`), status);
    await error(browser.post(base).send(input), status);
    await error(browser.patch(`${base}/${id}`).send({ name: "Otra" }), status);
  }
  const foreign = "/panel/api/shops/norte/clients";
  expect(ClientSearchResponse.parse((await other.post(`${foreign}/search`).send({}).expect(200)).body)).toEqual([]);
  expect((await error(other.get(`${foreign}/${id}`), 404)).error).toBe("NOT_FOUND");
  expect((await error(other.patch(`${foreign}/${id}`).send({ name: "Otra" }), 404)).error).toBe("NOT_FOUND");
  const own = ClientDetailResponse.parse((await other.post(foreign).send(input).expect(201)).body);
  expect(own.id).not.toBe(id);
});

test("un empleado puede crear, buscar, ver y corregir. El registro identifica al empleado y solo apunta al id", async () => {
  const { browser, owner } = await member(shopId, "staff");
  agent = browser;
  const created = await create({ ...input, name: "  José Peña  " });
  expect(created).toMatchObject({
    name: input.name, phone: input.phone, visits: 0, birthday: null, consent: { source: "panel" }, upcoming: [], history: [],
  });
  expect(await search("José")).toMatchObject([{ id: created.id, hasConsent: true, visits: 0, lastVisit: null }]);
  expect(ClientDetailResponse.parse((await agent.get(`${base}/${created.id}`).expect(200)).body)).toEqual(created);
  expect((await patch(created.id, { name: "  Josefina  " })).name).toBe("Josefina");
  const { rows } = await pool.query("SELECT action, target, owner_id FROM audit_log WHERE action LIKE 'client.%' ORDER BY id");
  expect(rows).toEqual([
    { action: "client.create", target: created.id, owner_id: owner },
    { action: "client.update", target: created.id, owner_id: owner },
  ]);
});

test("busca sin tildes, por parte del celular y con %, _ y barra invertida literales", async () => {
  await create();
  await create({ ...input, name: "Luz 50%", phone: "3100000001" });
  await create({ ...input, name: "Ana_María", phone: "3100000002" });
  await create({ ...input, name: "Sol\\Mar", phone: "3100000003" });
  for (const q of ["jose", "  PENA ", "JoSÉ", "12345", "300 123 4567", "300-123"]) {
    expect((await search(q)).map((c) => c.name)).toEqual([input.name]);
  }
  expect((await search("%")).map((c) => c.name)).toEqual(["Luz 50%"]);
  expect((await search("_")).map((c) => c.name)).toEqual(["Ana_María"]);
  expect((await search("\\")).map((c) => c.name)).toEqual(["Sol\\Mar"]);
  await error(agent.post(`${base}/search`).send({ q: "x".repeat(61) }), 400);
});

test("sin texto ordena por cita más reciente o creación y devuelve como máximo 20", async () => {
  await pool.query(
    `INSERT INTO clients (shop_id, name, phone, created_at)
     SELECT $1, 'Cliente ' || i, (3100000000 + i)::text, now() - i * interval '1 day' FROM generate_series(1, 25) i`,
    [shopId],
  );
  await pool.query(
    `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at)
     VALUES ($1, 'carlos', 'corte', 'Cliente 25', '3100000025', now() - interval '2 hours', now() - interval '1 hour')`,
    [shopId],
  );
  const names = (await search()).map((c) => c.name);
  expect(names).toEqual(["Cliente 25", ...Array.from({ length: 19 }, (_, i) => `Cliente ${i + 1}`)]);
  expect(await search("   ")).toHaveLength(20);
  expect(await search("cliente")).toHaveLength(20);
});

test("visitas completas, historial de las últimas 50 citas pasadas y próximas activas en orden", async () => {
  // 55 pasadas, las dos últimas cancelada y ausente. De tres futuras se cancela la segunda.
  const { rows } = await pool.query(
    `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at, status)
     SELECT $1, 'carlos', 'corte', $2, $3, t, t + interval '30 minutes',
            CASE WHEN i IN (-1, 2) THEN 'cancelled' WHEN i = -2 THEN 'no_show' ELSE 'booked' END
     FROM generate_series(-55, 3) i
     CROSS JOIN LATERAL (SELECT now() + i * interval '1 day' AS t) d WHERE i <> 0
     RETURNING id, client_id, start_at`,
    [shopId, input.name, input.phone],
  );
  rows.sort((a, b) => a.start_at.getTime() - b.start_at.getTime());
  const id = rows[0].client_id;
  expect(await search()).toMatchObject([{ id, visits: 0, lastVisit: null }]);
  // La cita activa más reciente queda sin cobrar. Tampoco suma visitas.
  await pool.query(
    `INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by)
     SELECT shop_id, id, price_cop, price_cop, gen_random_uuid() FROM appointments WHERE shop_id = $1 AND id = ANY($2)`,
    [shopId, rows.slice(0, 52).map((a) => a.id)],
  );
  expect(await search()).toMatchObject([{
    id, visits: 52, hasConsent: false,
    lastVisit: { start: formatBogota(rows[51].start_at), barberName: "Carlos", serviceName: "Corte" },
  }]);
  const detail = ClientDetailResponse.parse((await agent.get(`${base}/${id}`).expect(200)).body);
  expect(detail.visits).toBe(52);
  expect(detail.history[2]?.charge).toBeNull();
  expect(detail.history[3]?.charge).toBeTruthy();
  expect(detail.consent).toBeNull();
  expect(detail.upcoming.map((a) => a.id)).toEqual([rows[55].id, rows[57].id]);
  expect(detail.history.map((a) => a.id)).toEqual(rows.slice(5, 55).reverse().map((a) => a.id));
  expect(detail.history.slice(0, 2).map((a) => a.status)).toEqual(["cancelled", "no_show"]);
  expect([...detail.upcoming, ...detail.history].every((a) => a.clientId === id)).toBe(true);
});

test("crear valida autorización, nombre, celular y cumpleaños", async () => {
  for (const body of [{ consent: undefined }, { consent: false }, { name: " A " }, { name: "x".repeat(61) },
    { phone: "2001234567" }, { birthday: { day: 31, month: 4 } }]) {
    await error(agent.post(base).send({ ...input, ...body }), 400);
  }
  const birthday = { day: 29, month: 2 };
  const res = await agent.post(base).send({ ...input, birthday }).expect(201);
  expect(ClientDetailResponse.parse(res.body).birthday).toEqual(birthday);
  expect(await error(agent.post(base).send(input), 409)).toEqual({ error: "CONFLICT", message: "Ya hay una ficha con ese celular" });
});

test("dos altas simultáneas del mismo celular tienen una sola ganadora", async () => {
  const results = await Promise.all([agent.post(base).send(input), agent.post(base).send(input)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  for (const r of results) {
    if (r.status === 201) ClientDetailResponse.parse(r.body);
    else expect(ApiError.parse(r.body).error).toBe("CONFLICT");
  }
  expect(await search()).toHaveLength(1);
});

test("editar exige un cambio y autorización para el cumpleaños, admite el 29 de febrero y permite quitarlo", async () => {
  const { rows } = await pool.query("INSERT INTO clients (shop_id, name, phone) VALUES ($1, $2, $3) RETURNING id", [shopId, input.name, input.phone]);
  const id = rows[0].id;
  const url = `${base}/${id}`;
  await error(agent.get(`${base}/invalido`), 400);
  await error(agent.patch(`${base}/invalido`).send({ name: "Ana" }), 400);
  await error(agent.patch(url).send({}), 400);
  await error(agent.patch(url).send({ phone: "3101234567" }), 400);
  await error(agent.patch(url).send({ consent: false }), 400);
  await error(agent.patch(url).send({ birthday: { day: 31, month: 2 }, consent: true }), 400);
  const birthday = { day: 29, month: 2 };
  expect(await error(agent.patch(url).send({ birthday }), 400)).toEqual({
    error: "INVALID_INPUT", message: "Para guardar el cumpleaños, el cliente debe autorizar sus datos",
  });
  const updated = await patch(id, { birthday, consent: true });
  expect(updated).toMatchObject({ birthday, consent: { source: "panel" } });
  const version = await pool.query("SELECT consent_version FROM clients WHERE id = $1", [id]);
  expect(version.rows[0].consent_version).toBe(PRIVACY_VERSION);
  expect((await patch(id, { name: "Ana" })).birthday).toEqual(birthday);
  expect((await patch(id, { birthday: null })).birthday).toBeNull();
  expect((await patch(id, { birthday })).birthday).toEqual(birthday);
});

test("la casilla del panel no sustituye una autorización anterior", async () => {
  const { rows } = await pool.query(
    `INSERT INTO clients (shop_id, name, phone, consent_at, consent_source, consent_version)
     VALUES ($1, $2, $3, '2026-01-01T12:00:00Z', 'web', '2026-01-01') RETURNING id`,
    [shopId, input.name, input.phone],
  );
  const id = rows[0].id;
  const detail = await patch(id, { consent: true });
  expect(detail.consent).toEqual({ at: "2026-01-01T12:00:00.000Z", source: "web" });
  const version = await pool.query("SELECT consent_version FROM clients WHERE id = $1", [id]);
  expect(version.rows[0].consent_version).toBe("2026-01-01");
});
