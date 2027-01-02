import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/api/app";
import { createSession } from "../src/api/auth.service";
import { SESSION_COOKIE } from "../src/api/auth.routes";
import { RatingLinkResponse, RatingsResponse, RatingsSummaryResponse } from "../src/api/contract";
import { insertAppointment, pool, resetDb, withShop } from "../src/api/db";
import { DEFAULT_RATE_LIMITS } from "../src/api/rate-limit";
import { claimPendingRating, releasePendingRating } from "../src/api/ratings.service";
import { ERASED_PHONE } from "../src/api/retention";
import { todayInBogota } from "../src/api/time";
import { createShopRuntimes, simulatorLines } from "../src/whatsapp/setup";
import { createWhatsAppSimulator } from "../src/whatsapp/simulator";
import { filoShopId } from "./setup/shop";

const onCharged = jest.fn(async () => {});
const app = createApp({ onCharged });
const base = "/panel/api/shops/filo";
const phone = "3100000001";
const date = "2024-01-05";
const charge = (id: string) => base + "/appointments/" + id + "/charge";
let shop: string;
let owner: Awaited<ReturnType<typeof account>>;

async function account(role = "owner", permissions: string[] = []) {
  const id = randomUUID();
  await pool.query("INSERT INTO owners (id,name,email,password_hash) VALUES ($1,'Ana',$2,'scrypt$prueba')", [id, id + "@example.invalid"]);
  await pool.query(`INSERT INTO shop_members (shop_id,owner_id,role,permissions,barber_id)
    VALUES ($1,$2,$3,$4,$5)`, [shop, id, role, permissions, role === "barber" ? "carlos" : null]);
  const browser = request.agent(app);
  browser.set("Cookie", SESSION_COOKIE + "=" + (await createSession(id, undefined)).token);
  return { browser, id };
}

async function book(hour = 10, clientPhone: string | null = phone) {
  const start = new Date(date + "T" + hour + ":00:00-05:00");
  return insertAppointment({ shopId: shop, clientName: "Laura", clientPhone, barberId: "carlos",
    serviceId: "corte", start, end: new Date(start.getTime() + 1800000) });
}

async function enable() {
  const res = await owner.browser.patch(base + "/profile").send({ askRating: true }).expect(200);
  expect(res.body.askRating).toBe(true);
}

async function paid(hour = 10) {
  const a = await book(hour);
  const response = await owner.browser.post(charge(a.id)).expect(201);
  const { rows: [link] } = await pool.query("SELECT * FROM rating_links WHERE shop_id=$1 AND appointment_id=$2", [shop, a.id]);
  expect(JSON.stringify(response.body).includes(link.token)).toBe(false);
  return { ...a, path: "/ratings/" + link.token, token: link.token as string };
}

beforeEach(async () => {
  await resetDb();
  shop = await filoShopId();
  owner = await account();
  onCharged.mockClear();
});

test("apagado, sin celular o con celular borrado no se pide calificación", async () => {
  expect((await owner.browser.get(base + "/profile")).body.askRating).toBe(false);
  await owner.browser.post(charge((await book()).id)).expect(201);
  await enable();
  for (const a of [await book(11, null), await book(12, ERASED_PHONE)]) await owner.browser.post(charge(a.id)).expect(201);
  expect(onCharged).not.toHaveBeenCalled();
  expect((await pool.query("SELECT count(*) FROM rating_links")).rows[0].count).toBe("0");
  expect((await request(app).get("/shop")).body).not.toHaveProperty("askRating");
});

test("un fallo de envío no revierte el cobro y solo se registra el celular enmascarado", async () => {
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    onCharged.mockRejectedValueOnce(new Error(phone));
    await enable();
    const a = await paid();
    expect(onCharged).toHaveBeenCalledTimes(1);
    expect((await pool.query("SELECT sent_at FROM rating_links")).rows[0].sent_at).toBeNull();
    await request(app).get(a.path).expect(200);
    const output = JSON.stringify(log.mock.calls);
    expect(output).toContain("31****0001");
    expect(output.includes(phone) || output.includes(a.token)).toBe(false);
  } finally { log.mockRestore(); }
});

test("el enlace es de una barbería, vence a los siete días y se usa una sola vez incluso con dos envíos simultáneos", async () => {
  await enable();
  const a = await paid();
  const api = request(app);
  const info = await api.get(a.path).expect(200);
  expect(info.headers["cache-control"]).toBe("no-store");
  expect(RatingLinkResponse.parse(info.body)).toMatchObject({ shop: { slug: "filo" }, rated: false });
  expect(JSON.stringify(info.body).includes(phone) || JSON.stringify(info.body).includes(a.token)).toBe(false);
  await api.get(a.path + "?shop=norte").expect(404);
  await api.post(a.path + "?shop=norte").send({ stars: 1 }).expect(404);
  await api.get("/ratings/" + "x".repeat(43)).expect(404);
  const other = (await pool.query("INSERT INTO shops (name,slug) VALUES ('Norte','norte') RETURNING id")).rows[0].id;
  expect(await withShop(other, async (db) => (await db.query("SELECT * FROM rating_links")).rowCount)).toBe(0);
  for (const body of [{ stars: 0 }, { stars: 6 }, { stars: 1.5 }, { stars: 3, comment: " " }, { stars: 3, comment: "x".repeat(501) }]) {
    await api.post(a.path).send(body).expect(400);
  }
  const results = await Promise.all([1, 2].map(() => api.post(a.path).send({ stars: 4 })));
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)?.body.error).toBe("ALREADY_RATED");
  expect((await api.get(a.path)).body.rated).toBe(true);
  const { rows } = await pool.query("SELECT used_at, sent_at, expires_at-created_at AS ttl FROM rating_links");
  expect(rows[0]).toMatchObject({ used_at: expect.any(Date), sent_at: expect.any(Date), ttl: { days: 7 } });
  const audit = (await pool.query("SELECT owner_id,target FROM audit_log WHERE action='rating.create'")).rows;
  expect(audit).toEqual([{ owner_id: null, target: a.id + " 31****0001" }]);
  await owner.browser.patch(base + "/profile").send({ askRating: false }).expect(200);
  const expired = await book(11);
  await owner.browser.post(charge(expired.id)).expect(201);
  const b = { path: "/ratings/" + "y".repeat(43) };
  await pool.query(`INSERT INTO rating_links (shop_id,appointment_id,token,created_at,expires_at)
    VALUES ($1,$2,$3,now()-interval '8 days',now()-interval '1 day')`, [shop, expired.id, "y".repeat(43)]);
  expect((await api.get(b.path).expect(410)).body.error).toBe("LINK_EXPIRED");
  expect((await api.post(b.path).send({ stars: 3 }).expect(410)).body.error).toBe("LINK_EXPIRED");
  await enable();
  expect(await claimPendingRating(shop, phone)).toBeUndefined();
});

test("anular invalida el enlace pendiente, pero conserva lo ya calificado", async () => {
  await enable();
  const a = await paid();
  await owner.browser.delete(charge(a.id)).expect(200);
  await request(app).post(a.path).send({ stars: 5 }).expect(404);
  await owner.browser.post(charge(a.id)).expect(201);
  await request(app).get(a.path).expect(404);
  const b = await paid(11);
  await request(app).post(b.path).send({ stars: 5 }).expect(201);
  expect((await owner.browser.delete(charge(b.id)).expect(200)).body.rating).toBe(5);
  await owner.browser.post(charge(b.id)).expect(201);
  expect(onCharged).toHaveBeenCalledTimes(3);
  expect((await request(app).post(b.path).send({ stars: 1 }).expect(409)).body.error).toBe("ALREADY_RATED");
});

test("solo dueño y ratings.view ven resumen, lista, ficha, agenda y avisos bajos sin autor", async () => {
  const staff = await account("staff", ["ratings.view", "clients.manage"]);
  const denied = await account("staff", ["clients.manage"]);
  const barber = await account("barber");
  await enable();
  expect((await denied.browser.get(base + "/profile")).body).not.toHaveProperty("askRating");
  await denied.browser.patch(base + "/profile").send({ askRating: false }).expect(403);
  const a = await paid();
  for (const [i, stars] of [2, 1, 3].entries()) {
    const appt = i ? await paid(10 + i) : a;
    await request(app).post(appt.path).send({ stars, comment: "Privado" }).expect(201);
  }
  const day = todayInBogota();
  const list = base + "/ratings?limit=1";
  const summary = base + "/ratings/summary?desde=" + day + "&hasta=" + day;
  for (const { browser } of [owner, staff]) {
    const data = RatingsResponse.parse((await browser.get(list).expect(200)).body);
    expect(data.ratings).toMatchObject([{ clientName: "Laura", stars: 3, comment: "Privado" }]);
    const stats = RatingsSummaryResponse.parse((await browser.get(summary).expect(200)).body);
    expect(stats).toMatchObject({ count: 3, average: 2, byBarber: [{ barberId: "carlos", count: 3, average: 2 }] });
    const notices = (await browser.get(base + "/notifications").expect(200)).body.notifications;
    expect(notices).toHaveLength(2);
    expect(notices[0].kind).toBe("rating.low");
    expect(notices[1].text).toContain("Laura calificó con 2 estrellas");
    expect(JSON.stringify(notices)).not.toContain("Privado");
    expect(JSON.stringify([data, stats, notices]).includes(phone)).toBe(false);
  }
  expect((await pool.query("SELECT actor_id FROM notifications WHERE kind='rating.low'")).rows).toEqual([{ actor_id: null }, { actor_id: null }]);
  await pool.query("UPDATE shop_members SET permissions='{}' WHERE owner_id=$1", [staff.id]);
  for (const { browser } of [denied, barber, staff]) {
    for (const url of [list, summary]) await browser.get(url).expect(403);
    expect((await browser.get(base + "/notifications")).body.unread).toBe(0);
  }
  for (const url of [list, summary]) await owner.browser.get(url.replace("filo", "norte")).expect(404);
  for (const [url, field] of [[base + "/clients/" + a.clientId, "history"], [base + "/agenda?from=" + date + "&to=" + date, "appointments"]] as const) {
    const visible = (await owner.browser.get(url).expect(200)).body[field];
    expect(visible).toContainEqual(expect.objectContaining({ id: a.id, rating: 2 }));
    expect(JSON.stringify((await denied.browser.get(url).expect(200)).body)).not.toContain('"rating"');
  }
});

describe("calificación pendiente", () => {
  async function pending(hour = 10) {
    const a = await paid(hour);
    await pool.query("UPDATE rating_links SET sent_at = NULL WHERE token = $1", [a.token]);
    return a;
  }

  beforeEach(enable);

  test("solo se reclama una vez, incluso con dos mensajes simultáneos", async () => {
    const a = await pending();
    const claims = await Promise.all([claimPendingRating(shop, phone), claimPendingRating(shop, phone)]);
    expect(claims.filter(Boolean)).toEqual([{ token: a.token }]);
    expect(await claimPendingRating(shop, phone)).toBeUndefined();
  });

  test("primero la cita más reciente, aunque se haya cobrado antes", async () => {
    const latest = await pending(11);
    const older = await pending();
    expect(await claimPendingRating(shop, phone)).toEqual({ token: latest.token });
    expect(await claimPendingRating(shop, phone)).toEqual({ token: older.token });
  });

  test("solo la misma barbería puede liberar su enlace y solo antes de usarlo", async () => {
    const a = await pending();
    const other = (await pool.query("INSERT INTO shops (name,slug,ask_rating) VALUES ('Norte','norte',true) RETURNING id")).rows[0].id;
    expect(await claimPendingRating(other, phone)).toBeUndefined();
    expect(await claimPendingRating(shop, "3100000002")).toBeUndefined();
    expect(await claimPendingRating(shop, phone)).toEqual({ token: a.token });
    await releasePendingRating(other, a.token);
    expect(await claimPendingRating(shop, phone)).toBeUndefined();
    await releasePendingRating(shop, a.token);
    expect(await claimPendingRating(shop, phone)).toEqual({ token: a.token });
    await request(app).post(a.path).send({ stars: 5 }).expect(201);
    await releasePendingRating(shop, a.token);
    expect((await pool.query("SELECT sent_at FROM rating_links")).rows[0].sent_at).toBeInstanceOf(Date);
  });

  test.each([
    ["usado", "UPDATE rating_links SET used_at = now()"],
    ["calificado", "INSERT INTO appointment_ratings (shop_id,appointment_id,stars) SELECT shop_id,appointment_id,5 FROM rating_links"],
    ["sin cobro", "DELETE FROM appointment_charges"],
    ["interruptor apagado", "UPDATE shops SET ask_rating = false"],
  ])("no reclama con enlace %s", async (_, sql) => {
    await pending();
    await pool.query(sql);
    expect(await claimPendingRating(shop, phone)).toBeUndefined();
  });

  test("no ofrece el enlace tras borrar el celular", async () => {
    const a = await pending();
    await pool.query("UPDATE appointments SET client_phone = $1 WHERE id = $2", [ERASED_PHONE, a.id]);
    expect(await claimPendingRating(shop, ERASED_PHONE)).toBeUndefined();
  });

  test("la demo omite el enlace y el simulador normal envía el mismo botón que al cobrar", async () => {
    const { token } = await pending();
    const sim = createWhatsAppSimulator({ appSecret: "x", deliver: async () => 200 });
    const lines = simulatorLines(sim.fetch);
    const runtime = (mode: string) => createShopRuntimes({ lines, env: { WHATSAPP_SIMULATOR: mode } });
    const msg = { kind: "text", text: "hola", from: "57" + phone, phoneNumberId: "SIMULATOR",
      wamid: "wamid.in", profileName: null, sentAt: new Date() } as const;
    await runtime("demo").onMessage(msg);
    expect(sim.messages()).toHaveLength(1);
    const rt = runtime("true");
    await rt.onMessage(msg);
    await rt.onCharged({ phone, token }, shop);
    const messages = sim.messages();
    expect(messages).toHaveLength(4);
    expect(messages[2]!.message).toEqual(messages[3]!.message);
  });
});

test("GET y POST comparten el límite por IP", async () => {
  const rule = DEFAULT_RATE_LIMITS.rules.find((r) => r.id === "ratings")!;
  const api = request(createApp({ rateLimits: { rules: [{ ...rule, perIp: { limit: 1, windowMs: 60000 } }] } }));
  await api.get("/ratings/mal").expect(400);
  await api.post("/ratings/mal").expect(429);
});
