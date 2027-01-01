import { listarHorarios, anularCobro } from "../src/api/booking.service";
import { createPanelRouter } from "../src/api/panel.routes";
import { createAuthRouter } from "../src/api/auth.routes";
import { INVITABLE, ROLES, MyAppointmentsResponse } from "../src/api/contract";
import { inBarberRange, reportState } from "../web/src/panel/myAppointments";
import { addDays } from "../web/src/dates";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/api/app";
import { createSession } from "../src/api/auth.service";
import { SESSION_COOKIE } from "../src/api/auth.routes";
import { ALL_PERMISSIONS, STAFF_PERMISSIONS, NewInvitationResponse, TeamResponse, OwnerResponse,
  InvitationResponse, MfaRequiredResponse, ClientDetailResponse, ClientSearchResponse } from "../src/api/contract";
import { insertAppointment, pool, resetDb, withShop } from "../src/api/db";
import { hashToken } from "../src/api/passwords";
import { DEFAULT_RATE_LIMITS } from "../src/api/rate-limit";
import { memoryStorage, setStorage } from "../src/api/storage";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { filoShopId } from "./setup/shop";

jest.setTimeout(30000);
const app = createApp({ auth: { webUrl: "https://web.example.invalid/" } });
const base = "/panel/api/shops/filo";
const team = base + "/team";
const invitations = team + "/invitations";
const form = { name: "Ana", email: "ana@example.invalid", role: "staff", permissions: STAFF_PERMISSIONS, discountCapPct: 20 };
const credentials = { name: "Ana Pérez", password: randomUUID() };
let shop: string;
let other: string;

async function account(shopId: string, role = "owner", email = randomUUID() + "@example.invalid") {
  const id = randomUUID();
  await pool.query("INSERT INTO owners (id, name, email, password_hash) VALUES ($1, 'Persona', $2, 'scrypt$prueba')", [id, email]);
  await pool.query("INSERT INTO shop_members (shop_id, owner_id, role) VALUES ($1,$2,$3)", [shopId, id, role]);
  const { token } = await createSession(id, undefined);
  const browser = request.agent(app);
  browser.set("Cookie", SESSION_COOKIE + "=" + token);
  return { browser, id, email };
}

let owner: Awaited<ReturnType<typeof account>>;
beforeEach(async () => {
  await resetDb();
  shop = await filoShopId();
  other = (await pool.query("INSERT INTO shops (slug, name) VALUES ('norte','Norte') RETURNING id")).rows[0].id;
  owner = await account(shop);
  setStorage(memoryStorage());
});
afterAll(() => setStorage(undefined));

async function invite(email = form.email) {
  const response = await owner.browser.post(invitations).send({ ...form, email }).expect(201);
  const { invitation, url } = NewInvitationResponse.parse(response.body);
  expect(url).toMatch(/^https:\/\/web\.example\.invalid\/invitacion\/[\w-]{43}$/);
  const token = url.split("/").pop()!;
  const path = "/auth/invitations/" + token;
  return { ...invitation, token, path, accept: path + "/accept" };
}

test("enlace único, correo normalizado, reemplazo, revocación, vencimiento, RLS y CHECK del dueño", async () => {
  for (const changes of [{ permissions: ["inventado"] }, { role: "owner" }, { discountCapPct: -1 }, { discountCapPct: 101 }]) {
    await owner.browser.post(invitations).send({ ...form, ...changes }).expect(400);
  }
  expect((await owner.browser.post(invitations).send({ ...form, email: owner.email }).expect(409)).body.error).toBe("ALREADY_MEMBER");
  const first = await invite(" ANA@example.invalid ");
  const second = await invite();
  const listing = await owner.browser.get(team).expect(200);
  const data = TeamResponse.parse(listing.body);
  expect(data.invitations).toEqual([expect.objectContaining({ ...form, id: second.id })]);
  expect(data.members[0]).toMatchObject({ permissions: ALL_PERMISSIONS, discountCapPct: null, mfaEnabled: false });
  expect(listing.text).not.toMatch(/token|hash|url|invitacion\//i);
  expect(listing.text).not.toContain(second.token);
  const sql = "SELECT id, expires_at-created_at = interval '48 hours' AS ttl FROM member_invitations WHERE token_hash=$1";
  const args = [hashToken(second.token)];
  expect((await pool.query(sql, args)).rows).toEqual([{ id: second.id, ttl: true }]);
  expect((await withShop(other, (db) => db.query(sql, args))).rows).toEqual([]);
  expect((await withShop(shop, (db) => db.query(sql, args))).rows).toHaveLength(1);
  await owner.browser.delete(invitations + "/" + second.id).expect(204);
  await owner.browser.delete(invitations + "/" + second.id).expect(404);
  const expired = await invite();
  await pool.query("UPDATE member_invitations SET created_at=now()-interval '49 hours', expires_at=now()-interval '1 hour' WHERE id=$1", [expired.id]);
  for (const path of [first.path, second.path, expired.path, "/auth/invitations/ausente"]) {
    const invalid = { error: "INVITATION_INVALID", message: "Este enlace ya no sirve. Pídele uno nuevo al dueño." };
    await request(app).get(path).expect(404, invalid);
    await request(app).post(path + "/accept").send(credentials).expect(404, invalid);
  }
  for (const set of ["permissions='{clients.manage}'", "discount_cap_pct=0"]) {
    await expect(pool.query("UPDATE shop_members SET " + set + " WHERE shop_id=$1", [shop])).rejects.toMatchObject({ code: "23514" });
  }
});

test("máximo 20, incluso en paralelo, y se puede reemplazar al llegar al tope", async () => {
  for (let i = 0; i < 19; i++) await invite(i + "@example.invalid");
  const results = await Promise.all([20, 21].map((i) => owner.browser.post(invitations).send({ ...form, email: i + "@example.invalid" })));
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  await invite("0@example.invalid");
  expect((await owner.browser.get(team)).body.invitations).toHaveLength(20);
});

test("canjear y reemplazar a la vez nunca deja un enlace para un miembro", async () => {
  const ana = await account(other, "owner", form.email);
  const link = await invite();
  const [accepted, replaced] = await Promise.all([
    ana.browser.post(link.accept),
    owner.browser.post(invitations).send(form),
  ]);
  const data = TeamResponse.parse((await owner.browser.get(team).expect(200)).body);
  if (accepted.status === 200) {
    expect(replaced.status).toBe(409);
    expect(replaced.body.error).toBe("ALREADY_MEMBER");
    expect(data.invitations).toHaveLength(0);
  } else {
    expect(accepted.status).toBe(404);
    expect(replaced.status).toBe(201);
    expect(data.invitations).toHaveLength(1);
    expect(data.members).toHaveLength(1);
  }
});

test("cuenta nueva sin barbería extra, canje único, cambios inmediatos, baja y auditoría", async () => {
  const old = await invite();
  await owner.browser.delete(invitations + "/" + old.id).expect(204);
  const link = await invite();
  expect(InvitationResponse.parse((await request(app).get(link.path).expect(200)).body)).toMatchObject({ name: form.name, email: form.email, role: "staff" });
  await request(app).post(link.accept).send({ ...credentials, password: "corta" }).expect(400);
  await request(app).post(link.accept).send({ ...credentials, email: owner.email }).expect(400);
  const staff = request.agent(app);
  const me = OwnerResponse.parse((await staff.post(link.accept).send(credentials).expect(200)).body);
  expect(me.email).toBe(form.email);
  expect(me.shops).toEqual([expect.objectContaining({ id: shop, role: "staff", permissions: STAFF_PERMISSIONS, discountCapPct: 20 })]);
  await staff.post(link.accept).expect(404);
  await request(app).get(link.path).expect(404);
  await owner.browser.delete(invitations + "/" + link.id).expect(404);
  await staff.post(base + "/clients/search").send({}).expect(200);
  await owner.browser.patch(team + "/" + me.id).send({ permissions: [], discountCapPct: 0 }).expect(204);
  expect((await staff.get(base)).body).toMatchObject({ permissions: [], discountCapPct: 0 });
  await staff.post(base + "/clients/search").send({}).expect(403);
  await owner.browser.delete(team + "/" + me.id).expect(204);
  await staff.get("/auth/me").expect(401);
  expect((await pool.query("SELECT 1 FROM shop_members WHERE owner_id=$1", [me.id])).rowCount).toBe(0);
  const actions = await pool.query("SELECT action,target FROM audit_log WHERE action LIKE 'team.%' ORDER BY action,target");
  expect(actions.rows).toEqual(expect.arrayContaining([
    { action: "team.invite", target: old.id }, { action: "team.invite_revoke", target: old.id },
    { action: "team.invite", target: link.id }, { action: "team.join", target: me.id },
    { action: "team.update", target: me.id }, { action: "team.remove", target: me.id },
  ]));
  expect(actions.rows).toHaveLength(6);
});

test("cuenta existente, otro correo, canje concurrente y baja que conserva la otra barbería", async () => {
  const ana = await account(other, "owner", form.email);
  const link = await invite();
  expect((await request(app).post(link.accept).send(credentials).expect(409)).body.error).toBe("ACCOUNT_EXISTS");
  await owner.browser.post(link.accept).expect(403);
  for (const [id, status] of [[owner.id, 403], [ana.id, 404]] as const) {
    await owner.browser.patch(team + "/" + id).send({ permissions: [] }).expect(status);
    await owner.browser.delete(team + "/" + id).expect(status);
  }
  const results = await Promise.all([ana.browser.post(link.accept), ana.browser.post(link.accept)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
  await ana.browser.get(base).expect(200);
  await owner.browser.delete(team + "/" + ana.id).expect(204);
  await ana.browser.get(base).expect(404);
  await ana.browser.get("/panel/api/shops/norte").expect(200);
});

test("ya miembro no consume el enlace y con MFA el canje devuelve un reto sin emitir cookie", async () => {
  const ana = await account(other, "owner", form.email);
  const link = await invite();
  await pool.query("INSERT INTO shop_members (shop_id,owner_id,role) VALUES ($1,$2,'staff')", [shop, ana.id]);
  expect((await ana.browser.post(link.accept).expect(409)).body.error).toBe("ALREADY_MEMBER");
  await owner.browser.delete(team + "/" + ana.id).expect(204);
  await pool.query("INSERT INTO owner_mfa (owner_id,secret_encrypted,confirmed_at) VALUES ($1,'simulado',now())", [ana.id]);
  const response = await ana.browser.post(link.accept).expect(200);
  expect(MfaRequiredResponse.parse(response.body).mfaRequired).toBe(true);
  expect(response.headers["set-cookie"]).toBeUndefined();
  expect((await owner.browser.get(team)).body.members).toContainEqual(expect.objectContaining({ id: ana.id, mfaEnabled: true }));
});

test("los dos límites por IP cuentan aunque cambie el enlace", async () => {
  const limited = createApp({ rateLimits: DEFAULT_RATE_LIMITS });
  for (let n = 0; n <= 10; n++) {
    const path = "/auth/invitations/" + n;
    await request(limited).get(path).expect(n === 10 ? 429 : 404);
    await request(limited).post(path + "/accept").expect(n === 10 ? 429 : 404);
  }
});

test.each(["staff", "owner"])("rutas por permiso con %s, sin la clave y desde otra barbería", async (role) => {
  const allowed = role === "owner" ? owner : await account(shop, role);
  const denied = await account(shop, "staff");
  const foreign = await account(other);
  const phone = "3001234567";
  const perms = (id: string, keys: string[]) => pool.query("UPDATE shop_members SET permissions=$2 WHERE owner_id=$1", [id, keys]);
  const set = async (key: string) => {
    if (role === "staff") await perms(allowed.id, [key]);
    await perms(denied.id, ALL_PERMISSIONS.filter((p) => p !== key));
  };
  type Browser = typeof owner.browser;
  async function check(run: (b: Browser) => request.Test, status = 200) {
    await run(foreign.browser).expect(404);
    const blocked = await run(denied.browser).expect(403);
    expect(blocked.body).toEqual({ error: "FORBIDDEN", message: "No tienes permiso para esta acción. Pídeselo al dueño." });
    const response = await run(allowed.browser).expect(status);
    if (role === "staff") expect(response.text).not.toContain(phone);
    return response.body;
  }

  await set("clients.manage");
  const clients = base + "/clients";
  const client = ClientDetailResponse.parse(await check((b) => b.post(clients).send({ phone, name: "Ana", consent: true }), 201));
  expect(client.phone).toBe(role === "owner" ? phone : null);
  const detail = clients + "/" + client.id;
  await check((b) => b.patch(detail).send({ name: "Anita" }));
  await perms(denied.id, []);
  const search = (b: Browser) => b.post(clients + "/search").send({ q: "Anita" });
  expect(ClientSearchResponse.parse(await check(search))[0]?.phone).toBe(client.phone);

  let d = new Date(todayInBogota() + "T12:00:00Z");
  do d = new Date(d.getTime() + 86400000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  const day = d.toISOString().slice(0, 10);
  const appointments = base + "/appointments";
  await set("appointments.create");
  await search(allowed.browser).expect(200);
  const booking = { barberId: "carlos", serviceId: "corte", start: day + "T10:00:00-05:00", clientPhone: phone, clientName: "Anita" };
  const created = await check((b) => b.post(appointments).send(booking), 201);
  expect(created.clientPhone).toBe(client.phone);
  const agenda = base + "/agenda?from=" + day + "&to=" + day;
  expect((await allowed.browser.get(agenda).expect(200)).body.appointments[0].clientPhone).toBe(client.phone);
  await set("clients.manage");
  expect(ClientDetailResponse.parse(await check((b) => b.get(detail))).upcoming[0]?.clientPhone).toBe(client.phone);
  if (role === "staff") {
    await perms(allowed.id, ["clients.manage", "clients.view_phone"]);
    expect((await allowed.browser.get(detail)).body.phone).toBe(phone);
    expect((await search(allowed.browser)).body[0].phone).toBe(phone);
    expect((await allowed.browser.get(agenda)).body.appointments[0].clientPhone).toBe(phone);
  }
  await set("appointments.cancel");
  await check((b) => b.post(appointments + "/" + created.id + "/cancel"));
  const past = async (days: number) => {
    const start = new Date(Date.now() - days * 86400000);
    const a = await insertAppointment({ shopId: shop, barberId: "carlos", serviceId: "corte",
      clientName: "Ana", clientPhone: phone, start, end: new Date(start.getTime() + 1800000) });
    return appointments + "/" + a.id;
  };
  const noShow = await past(2);
  await set("appointments.no_show");
  await check((b) => b.post(noShow + "/no-show"));
  const charge = await past(1);
  await set("appointments.charge");
  await check((b) => b.get(charge + "/promotions"));
  await check((b) => b.post(charge + "/charge"), 201);

  await set("promotions.results");
  await check((b) => b.get(base + "/promotions/results?from=" + day + "&to=" + day));
  await set("promotions.manage");
  const promo = { name: "Martes de barba", conditionKind: "always", weekdays: [2], rewardKind: "fixed_price",
    rewardValue: 20000, serviceIds: ["barba"] };
  const p = await check((b) => b.post(base + "/promotions").send(promo), 201);
  const url = base + "/promotions/" + p.id;
  await check((b) => b.put(url).send({ ...promo, name: "Martes" }));
  await check((b) => b.patch(url + "/status").send({ status: "paused" }));

  await set("services.manage");
  const service = await check((b) => b.post(base + "/services").send({ name: "Lavado", durationMin: 15, priceCOP: 5000 }), 201);
  await check((b) => b.patch(base + "/services/" + service.id).send({ priceCOP: 6000 }));
  await set("barbers.manage");
  const barber = await check((b) => b.post(base + "/barbers").send({ name: "Mario" }), 201);
  const bar = base + "/barbers/" + barber.id;
  await check((b) => b.patch(bar).send({ name: "Mario Pérez" }));
  await check((b) => b.put(bar + "/hours").send({ hours: [{ weekday: 2, start: "09:00", end: "15:00" }] }));
  await owner.browser.post(appointments).send({ ...booking, barberId: barber.id }).expect(201);
  const off = await check((b) => b.post(bar + "/time-off").send({ start: day + "T10:00:00-05:00", end: day + "T11:00:00-05:00" }), 201);
  expect(off.conflicts[0].clientPhone).toBe(client.phone);
  await check((b) => b.delete(bar + "/time-off/" + off.barber.timeOff[0].id));
  const changed = await check((b) => b.put(bar + "/hours").send({ hours: [] }));
  expect(changed.conflicts[0].clientPhone).toBe(client.phone);
  await set("profile.manage");
  await check((b) => b.patch(base + "/profile").send({ phone: "3004444444" }));
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
  for (const path of [bar + "/photo", base + "/services/" + service.id + "/image", base + "/profile/logo"]) {
    await check((b) => b.put(path).set("Content-Type", "image/jpeg").send(jpeg));
    await check((b) => b.delete(path));
  }
});

test.each([0, 20, 100])("invitar y editar con tope %i", async (discountCapPct) => {
  const access = { permissions: ["discounts.manual", "charges.void", "barbers.day_off"], discountCapPct };
  expect((await owner.browser.post(invitations).send({ ...form, ...access }).expect(201)).body.invitation).toMatchObject(access);
  const { browser, id } = await account(shop, "staff");
  await owner.browser.patch(team + "/" + id).send(access).expect(204);
  expect((await browser.get(base).expect(200)).body).toMatchObject(access);
  for (const invalid of [-1, 101]) await owner.browser.patch(team + "/" + id).send({ discountCapPct: invalid }).expect(400);
});

test("ni todas las claves permiten D2, ni day_off permite modificar el horario", async () => {
  const { browser, id } = await account(shop, "staff");
  await owner.browser.patch(team + "/" + id).send({ permissions: ALL_PERMISSIONS }).expect(204);
  await browser.get(team).expect(403);
  await browser.post(invitations).send(form).expect(403);
  await browser.delete(invitations + "/" + randomUUID()).expect(403);
  await browser.patch(team + "/" + id).send({ permissions: [] }).expect(403);
  await browser.delete(team + "/" + owner.id).expect(403);
  await browser.put(base + "/promotions/enabled").send({ enabled: true }).expect(403);
  await browser.put(base + "/whatsapp").expect(403);
  await browser.delete(base + "/whatsapp").expect(403);
  await browser.post(base + "/setup").expect(403);
  await browser.post(base + "/setup/skip").expect(403);
  await owner.browser.patch(team + "/" + id).send({ permissions: ["appointments.charge"] }).expect(204);
  const charge = base + "/appointments/A001/charge";
  await browser.post(charge).send({ manualDiscount: { kind: "percent", value: 5, reason: "Prueba" } }).expect(403);
  await browser.delete(charge).expect(403);
  await owner.browser.patch(team + "/" + id).send({ permissions: ["barbers.day_off"] }).expect(204);
  await browser.post(base + "/barbers/carlos/time-off").expect(403);
  await browser.delete(base + "/barbers/carlos/time-off/" + randomUUID()).expect(403);
});

describe("El barbero y los avisos", () => {
  const mine = base + "/my/appointments";
  const role = INVITABLE.find((key) => ROLES[key].needsBarber)!;
  const body = { name: "Andrés", role, email: "andres@example.invalid", barberId: "andres" };
  const report = (id: string) => mine + "/" + id + "/no-show-report";
  const action = (id: string) => base + "/appointments/" + id;
  const resolve = (id: string) => action(id) + "/no-show-report/resolve";
  const day = todayInBogota();
  const date = (hour: string) => new Date(day + "T" + hour + ":00-05:00");
  const list = (offset = 0) => mine + "?date=" + addDays(day, offset);

  beforeEach(() => {
    jest.useFakeTimers({ now: date("12:00"), doNotFake: [
      "nextTick", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate",
      "queueMicrotask", "hrtime", "performance",
    ] });
  });
  afterEach(() => { jest.useRealTimers(); });

  async function barber() {
    const person = await account(shop, "staff");
    await pool.query("UPDATE shop_members SET role=$1, barber_id=$2 WHERE owner_id=$3", [role, body.barberId, person.id]);
    return person.browser;
  }
  async function appointment(hour = "10:00", barberId = "andres", offset = 0) {
    const start = new Date(date(hour).getTime() + 86400000 * offset);
    return (await insertAppointment({ shopId: shop, barberId, serviceId: "corte", clientName: "Pedro",
      clientPhone: "3001112222", start, end: new Date(start.getTime() + 600000) })).id;
  }

  test("anular depende del día de cobro en Bogotá, incluso a medianoche", async () => {
    const { browser, id } = await account(shop, "staff");
    const aid = await appointment("10:00", "andres", -1);
    const path = action(aid) + "/charge";
    await owner.browser.post(path).expect(201);
    await browser.delete(path).expect(403);
    await owner.browser.patch(team + "/" + id).send({ permissions: ["charges.void"] }).expect(204);
    const at = (iso: string) => pool.query("UPDATE appointment_charges SET charged_at=$1 WHERE shop_id=$2", [iso, shop]);
    await at("2026-01-21T04:59:59Z");
    expect(await anularCobro(shop, aid, "staff", new Date("2026-01-21T05:00:00Z"))).toMatchObject({ code: "VOID_OLD" });
    await at(day + "T04:59:59Z");
    expect((await browser.delete(path).expect(403)).body.error).toBe("VOID_OLD");
    await owner.browser.delete(path).expect(200);
    await owner.browser.post(path).expect(201);
    await at(day + "T05:00:00Z");
    expect((await browser.delete(path).expect(200)).body.clientPhone).toBeNull();
  });

  test("Faltó hoy bloquea el día y solo permite quitar la marca exacta", async () => {
    const { browser, id } = await account(shop, "staff");
    const bar = base + "/barbers/andres";
    const path = bar + "/day-off";
    await browser.post(path).expect(403);
    await owner.browser.patch(team + "/" + id).send({ permissions: ["barbers.day_off"] }).expect(204);
    const hours = [{ weekday: weekdayOf(day), start: "09:00", end: "17:00" }];
    await owner.browser.put(bar + "/hours").send({ hours }).expect(200);
    await browser.put(bar + "/hours").send({ hours }).expect(403);
    const tomorrow = addDays(day, 1);
    const absence = { start: tomorrow + "T09:00:00-05:00", end: tomorrow + "T17:00:00-05:00", reason: "Viaje" };
    await browser.post(bar + "/time-off").send(absence).expect(403);
    await owner.browser.post(bar + "/time-off").send(absence).expect(201);
    const aid = await appointment("13:00");
    await appointment("13:00", "andres", 1);
    const slots = () => listarHorarios(shop, { barberId: "andres", serviceId: "corte", date: day }, date("08:00"));
    const before = await slots();
    expect(before.ok && before.data.slots.length).toBeGreaterThan(0);
    const result = (await browser.post(path).expect(201)).body;
    expect(result.conflicts).toMatchObject([{ id: aid, clientPhone: null }]);
    expect(result.barber.timeOff).toContainEqual(expect.objectContaining({
      reason: "Faltó hoy", start: day + "T00:00:00-05:00", end: tomorrow + "T00:00:00-05:00",
    }));
    expect(await slots()).toMatchObject({ data: { slots: [] } });
    expect((await browser.post(path).expect(409)).body.message).toBe("Ya está marcado que faltó hoy.");
    expect((await browser.delete(path).expect(200)).body.timeOff).toMatchObject([absence]);
    await browser.delete(path).expect(404);
    await pool.query("UPDATE barbers SET active=false WHERE shop_id=$1 AND id='andres'", [shop]);
    await browser.post(path).expect(404);
  });

  test("el barbero solo tiene acceso a sus dos rutas propias y a los avisos", async () => {
    const browser = await barber();
    let checked = 0;
    for (const router of [createAuthRouter(), createPanelRouter()]) {
      for (const { route } of router.stack) {
        if (!route || !route.path.startsWith("/panel/api/")) continue;
        const url = route.path.replace(":slug", "filo").replace(/:\w+/g, "A001");
        for (const method of Object.keys((route as typeof route & { methods: Record<string, boolean> }).methods) as ("get" | "post" | "patch" | "put" | "delete")[]) {
          const own = (method === "get" && url === mine) || (method === "post" && url === report("A001"));
          const list = method === "get" && url === base + "/notifications";
          const read = method === "post" && url === base + "/notifications/read";
          const req = (own ? owner.browser : browser)[method](url);
          const response = await (read ? req.send({ all: true }) : req);
          expect([method, url, response.status]).toEqual([method, url, list || read ? 200 : 403]);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(30);
  });

  test("solo devuelve sus citas activas y atendidas, sin datos privados", async () => {
    const browser = await barber();
    const id = await appointment();
    const paid = await appointment("09:00");
    await owner.browser.post(action(paid) + "/charge").expect(201);
    const cancelled = await appointment("08:00");
    await owner.browser.post(action(cancelled) + "/cancel").expect(200);
    const absent = await appointment("07:00");
    await owner.browser.post(action(absent) + "/no-show").expect(200);
    const otherBarber = await appointment("10:00", "carlos");
    const tomorrow = await appointment("10:00", "andres", 1);
    const response = await browser.get(list()).expect(200);
    expect(response.text).not.toContain("3001112222");
    const { appointments } = MyAppointmentsResponse.parse(response.body);
    expect(appointments.map((a) => [a.id, a.status])).toEqual([[paid, "attended"], [id, "pending"]]);
    for (const offset of [-1, 0, 7, 8]) {
      const valid = offset === 0 || offset === 7;
      expect(inBarberRange(addDays(day, offset), day)).toBe(valid);
      await browser.get(list(offset)).expect(valid ? 200 : 400);
    }
    expect(reportState(appointments[1]!, date("10:14"))).toBe("waiting");
    expect(reportState(appointments[1]!, date("10:15"))).toBe("ready");
    expect(reportState(appointments[0]!, date("12:00"))).toBe("hidden");
    for (const invalid of [paid, cancelled, absent, otherBarber, tomorrow, await appointment("11:46")]) {
      await browser.post(report(invalid)).expect(409);
    }
    await browser.post(report(id)).expect(200);
    await browser.post(report(id)).expect(409);
    const updated = MyAppointmentsResponse.parse((await browser.get(list())).body);
    expect(reportState(updated.appointments[1]!, date("12:00"))).toBe("sent");
    expect((await withShop(other, (db) => db.query("SELECT * FROM no_show_reports"))).rows).toEqual([]);
    await pool.query("UPDATE shop_members SET barber_id='carlos' WHERE role='barber'");
    expect((await browser.get(list())).body.appointments.map((a: { id: string }) => a.id)).toEqual([otherBarber]);
  });

  test.each(["confirmed", "dismissed", "charge", "cancel"])("resolución %s", async (resolution) => {
    const browser = await barber();
    const id = await appointment();
    await browser.post(report(id)).expect(200);
    const agenda = base + "/agenda?from=" + day + "&to=" + day;
    const open = (await owner.browser.get(agenda)).body;
    expect(open.appointments[0].noShowReport.reportedBy).toBe("Persona");
    expect(open.openReports).toEqual({ count: 1, firstDay: day });
    if (resolution === "charge" || resolution === "cancel") {
      await owner.browser.post(action(id) + "/" + resolution).expect(resolution === "charge" ? 201 : 200);
    } else {
      const staff = await account(shop, "staff");
      await staff.browser.post(resolve(id)).send({ resolution }).expect(403);
      await pool.query("UPDATE shop_members SET permissions=ARRAY['appointments.no_show'] WHERE owner_id=$1", [staff.id]);
      await staff.browser.post(resolve(id)).send({ resolution }).expect(200);
      await staff.browser.post(resolve(id)).send({ resolution }).expect(409);
    }
    const row = (await owner.browser.get(agenda)).body.appointments[0];
    expect(row.noShowReport).toBeNull();
    const audit = await pool.query("SELECT action FROM audit_log WHERE shop_id=$1 AND action LIKE 'no_show.%'", [shop]);
    expect(audit.rows).toContainEqual({ action: "no_show.report" });
    if (resolution === "confirmed" || resolution === "dismissed") {
      expect(audit.rows).toContainEqual({ action: resolution === "confirmed" ? "no_show.confirm" : "no_show.dismiss" });
    }
    expect(row.status).toBe(resolution === "confirmed" ? "no_show" : resolution === "cancel" ? "cancelled" : "booked");
    const result = await pool.query("SELECT resolution, resolved_by FROM no_show_reports WHERE shop_id=$1", [shop]);
    expect(result.rows).toEqual([{ resolution: resolution === "confirmed" ? "confirmed" : "dismissed", resolved_by: expect.any(String) }]);
  });

  test("no permite invitar a un barbero con la ficha desactivada", async () => {
    await withShop(shop, (db) => db.query("UPDATE barbers SET active=false WHERE shop_id=$1 AND id=$2", [shop, body.barberId]));
    const response = await owner.browser.post(invitations).send(body).expect(409);
    expect(response.body.error).toBe("BARBER_UNAVAILABLE");
  });

  test("la invitación exige ficha libre de esta barbería y permisos fijos", async () => {
    await pool.query("INSERT INTO barbers (shop_id,id,name) VALUES ($1,'ajeno','Otro')", [other]);
    for (const extra of [{ barberId: undefined }, { permissions: ["appointments.charge"] }, { discountCapPct: 0 }]) {
      await owner.browser.post(invitations).send({ ...body, ...extra }).expect(400);
    }
    await owner.browser.post(invitations).send({ ...body, barberId: "ajeno" }).expect(409);
    const link = NewInvitationResponse.parse((await owner.browser.post(invitations).send(body).expect(201)).body);
    const duplicate = { ...body, email: "otro@example.invalid" };
    await owner.browser.post(invitations).send(duplicate).expect(409);
    const path = "/auth/invitations/" + link.url.split("/").pop();
    const me = OwnerResponse.parse((await request(app).post(path + "/accept").send(credentials).expect(200)).body);
    expect(me.shops[0]).toMatchObject({ role, barberId: "andres", permissions: [], discountCapPct: null });
    await owner.browser.post(invitations).send(duplicate).expect(409);
    const data = TeamResponse.parse((await owner.browser.get(team)).body);
    expect(data.members.find((m) => m.id === me.id)?.barberName).toBe("Andrés");
    await owner.browser.patch(team + "/" + me.id).send({ permissions: [] }).expect(400);
    await owner.browser.delete(team + "/" + me.id).expect(204);
  });
});
