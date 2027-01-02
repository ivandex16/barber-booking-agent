import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/api/app";
import { SESSION_COOKIE } from "../src/api/auth.routes";
import { createSession } from "../src/api/auth.service";
import { cancelarCita, reservarCita } from "../src/api/booking.service";
import { crearSesion, reservarConSesion } from "../src/api/sessions.service";
import { NotificationsResponse, type NotificationKind } from "../src/api/contract";
import { insertAppointment, pool, resetDb, withShop } from "../src/api/db";
import { type Role } from "../src/api/permissions";
import { bogotaDateTime, todayInBogota } from "../src/api/time";
import { filoShopId } from "./setup/shop";

const app = createApp();
const base = "/panel/api/shops/filo";
const path = base + "/notifications";
const read = path + "/read";
const promotions = base + "/promotions";
const form = { name: "Martes de barba", conditionKind: "always", weekdays: [2], rewardKind: "amount",
  rewardValue: 5000, serviceIds: ["barba"] };
const discount = (value: number) => ({ manualDiscount: { kind: "percent", value, reason: "Cliente frecuente" } });
let shop: string;

async function account(role: Role, name: string, permissions: string[] = [], barberId = "andres") {
  const id = randomUUID();
  await pool.query("INSERT INTO owners (id, name, email, password_hash) VALUES ($1,$2,$3,'scrypt$prueba')",
    [id, name, id + "@example.invalid"]);
  await pool.query(
    `INSERT INTO shop_members (shop_id, owner_id, role, permissions, barber_id, discount_cap_pct)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [shop, id, role, permissions, role === "barber" ? barberId : null, role === "staff" ? 20 : null],
  );
  const { token } = await createSession(id, undefined);
  const browser = request.agent(app);
  browser.set("Cookie", SESSION_COOKIE + "=" + token);
  const inbox = async () => NotificationsResponse.parse((await browser.get(path).expect(200)).body);
  return { id, browser, inbox };
}

type Person = Awaited<ReturnType<typeof account>>;
let owner: Person, ana: Person, other: Person, barber: Person;
beforeEach(async () => {
  await resetDb();
  shop = await filoShopId();
  owner = await account("owner", "Luis");
  ana = await account("staff", "Ana", ["appointments.no_show", "appointments.charge", "charges.void",
    "discounts.manual", "promotions.manage", "barbers.day_off"]);
  other = await account("staff", "Lina");
  barber = await account("barber", "Cuenta distinta");
});

async function appointment(clientName = "Pedro", barberId = "andres", start = bogotaDateTime(todayInBogota(), 570)) {
  return insertAppointment({ shopId: shop, barberId, serviceId: "corte", clientName,
    clientPhone: "3001112222", start, end: new Date(start.getTime() + 1800000) });
}

// Comprobar también filas sin destinatarios y entregas a cuentas sin acceso a la lista.
async function deliveries(...expected: [NotificationKind, Person | null, Person[]][]) {
  const { rows } = await pool.query(
    `SELECT n.kind, n.actor_id, array_agg(r.owner_id ORDER BY r.owner_id) AS recipients
     FROM notifications n LEFT JOIN notification_recipients r ON r.shop_id=n.shop_id AND r.notification_id=n.id
     WHERE n.shop_id=$1 GROUP BY n.shop_id,n.id ORDER BY n.created_at`, [shop],
  );
  expect(rows).toEqual(expected.map(([kind, actor, people]) => ({
    kind, actor_id: actor?.id ?? null, recipients: people.map((person) => person.id).sort(),
  })));
}

test("promociones: excluye al actor, al barbero, la edición apagada y los estados repetidos", async () => {
  const created = (await owner.browser.post(promotions).send(form).expect(201)).body;
  const url = promotions + "/" + created.id;
  const status = (value: string) => ana.browser.patch(url + "/status").send({ status: value }).expect(200);
  await Promise.all([status("paused"), status("paused")]);
  const edited = (await ana.browser.put(url).send({ ...form, rewardValue: 4000 }).expect(200)).body;
  await status("active");
  await status("off");
  await owner.browser.put(url).send(form).expect(200);
  await owner.browser.patch(promotions + "/" + randomUUID() + "/status").send({ status: "off" }).expect(404);
  await deliveries(["promotion.activated", owner, [ana, other]], ["promotion.paused", ana, [owner, other]],
    ["promotion.updated", ana, [owner, other]], ["promotion.activated", ana, [owner, other]],
    ["promotion.off", ana, [owner, other]]);
  expect((await owner.inbox()).notifications.map((n) => n.text)).toEqual([
    "Ana apagó la promoción Martes de barba.",
    `Ana activó la promoción Martes de barba · ${edited.summary}`,
    `Ana cambió las condiciones de Martes de barba: ${edited.summary}`,
    "Ana pausó la promoción Martes de barba.",
  ]);
  expect((await ana.inbox()).notifications).toEqual([expect.objectContaining({
    text: `Luis activó la promoción Martes de barba · ${created.summary}`, promotionId: created.id, readAt: null,
  })]);
});

test("solo quien administra promociones puede borrar y el aviso conserva el nombre sin enlazar la promoción", async () => {
  const create = async () => promotions + "/" + (await owner.browser.post(promotions).send(form).expect(201)).body.id;
  const url = await create();
  await other.browser.delete(url).expect(403);
  await barber.browser.delete(url).expect(403);
  await ana.browser.delete(url).expect(204);
  await owner.browser.delete(await create()).expect(204);
  await deliveries(["promotion.activated", owner, [ana, other]], ["promotion.deleted", ana, [owner, other]],
    ["promotion.activated", owner, [ana, other]], ["promotion.deleted", owner, [ana, other]]);
  const notices = (await owner.inbox()).notifications;
  expect(notices).toMatchObject([{ kind: "promotion.deleted", text: "Ana eliminó la promoción Martes de barba." }]);
  expect(notices[0]).not.toHaveProperty("promotionId");
  expect((await ana.inbox()).notifications[0]?.text).toBe("Luis eliminó la promoción Martes de barba.");
});

test("Usar promociones avisa una vez por cambio a los dos administradores", async () => {
  for (const enabled of [false, true, true, false]) {
    await owner.browser.put(promotions + "/enabled").send({ enabled }).expect(200);
  }
  expect((await ana.inbox()).notifications.map((n) => n.text)).toEqual([
    "Luis apagó «Usar promociones». La hoja de cobro ya no sugiere descuentos.",
    "Luis encendió «Usar promociones». La hoja de cobro vuelve a sugerir descuentos.",
  ]);
  await deliveries(["promotions.enabled", owner, [ana, other]], ["promotions.disabled", owner, [ana, other]]);
});

test("No vino usa la ficha y la hora local, solo para dueño y administrador autorizado", async () => {
  jest.useFakeTimers({ now: bogotaDateTime(todayInBogota(), 720), doNotFake: [
    "nextTick", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate",
    "queueMicrotask", "hrtime", "performance",
  ] });
  try {
    const a = await appointment();
    const url = base + "/my/appointments/" + a.id + "/no-show-report";
    await barber.browser.post(url).expect(200);
    await barber.browser.post(url).expect(409);
    await deliveries(["no_show.report", barber, [owner, ana]]);
    const notice = (await owner.inbox()).notifications[0]!;
    expect(notice.appointmentId).toBe(a.id);
    expect(notice.text).toContain(a.barberName);
    expect(notice.text).toContain("9:30");
    expect(notice.text).not.toMatch(/Pedro|3001112222|Cuenta distinta/);
    expect((await other.inbox()).unread).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test("la fecha de la cita es la de Bogotá y se omite si la cita ya no existe", async () => {
  const start = bogotaDateTime("2026-12-29", 21 * 60);
  const a = await insertAppointment({ shopId: shop, barberId: "andres", serviceId: "corte", clientName: "Pedro",
    clientPhone: "3001112222", start, end: new Date(start.getTime() + 1800000) });
  await pool.query(
    `WITH inserted AS (
       INSERT INTO notifications (shop_id,kind,text,appointment_id)
       VALUES ($1,'charge.void','A',$2), ($1,'charge.void','B','A99999') RETURNING shop_id,id
     ) INSERT INTO notification_recipients (shop_id,notification_id,owner_id) SELECT shop_id,id,$3 FROM inserted`,
    [shop, a.id, owner.id],
  );
  const { notifications } = await owner.inbox();
  expect(notifications).toHaveLength(2);
  expect(notifications.find((n) => n.appointmentId === a.id)?.appointmentDate).toBe("2026-12-29");
  expect(notifications.find((n) => n.appointmentId === "A99999")).not.toHaveProperty("appointmentDate");
});

const slot = { barberId: "andres", serviceId: "corte", start: "2038-01-05T10:00:00-05:00" };
const contact = { clientName: "Laura", clientPhone: "3001112222" };

async function checkOtherShop() {
  const { rows } = await pool.query("INSERT INTO shops (slug,name) VALUES ('norte','Norte') RETURNING id");
  await withShop(rows[0].id, async (db) => {
    expect((await db.query("SELECT id FROM notifications")).rows).toEqual([]);
    expect((await db.query("SELECT notification_id FROM notification_recipients")).rows).toEqual([]);
  });
}

test.each([["Pedro", "Pedro"], ["Cliente WhatsApp", "Un cliente"]])(
  "la cancelación del agente avisa solo a dueño, equipo autorizado y barbero (%s)", async (clientName, name) => {
    const create = await account("staff", "María", ["appointments.create"]);
    const cancel = await account("staff", "José", ["appointments.cancel"]);
    await account("barber", "Carlos", [], "carlos");
    const a = await appointment(clientName);
    const input = { appointmentId: a.id };
    expect(await cancelarCita(shop, input)).toMatchObject({ ok: true });
    expect(await cancelarCita(shop, input)).toMatchObject({ code: "ALREADY_CANCELLED" });
    await deliveries(["appointment.client_cancelled", null, [owner, create, cancel, barber]]);
    const { notifications } = await barber.inbox();
    expect(notifications).toMatchObject([{ kind: "appointment.client_cancelled", appointmentId: a.id, barberId: "andres" }]);
    expect(notifications[0]!.text).toContain(`${name} canceló su cita del `);
    expect(notifications[0]!.text).toContain(`, con ${a.barberName}.`);
    expect(notifications[0]!.text).not.toMatch(/3001112222|Cliente WhatsApp/);
    await checkOtherShop();
  },
);

test("cancelar una cita cobrada o inexistente no deja avisos", async () => {
  const a = await appointment("Pedro", "andres", new Date(Date.now() - 86400000));
  await owner.browser.post(base + "/appointments/" + a.id + "/charge").send({}).expect(201);
  expect(await cancelarCita(shop, { appointmentId: a.id })).toMatchObject({ code: "ALREADY_CHARGED" });
  expect(await cancelarCita(shop, { appointmentId: "A99999" })).toMatchObject({ code: "NOT_FOUND" });
  await deliveries();
});

test.each(["Luis", "Laura"])("si %s cancela desde el panel solo recibe el aviso el barbero asignado", async (name) => {
  const staff = await account("staff", "Laura", ["appointments.cancel"]);
  const actor = name === "Luis" ? owner : staff;
  await account("barber", "Carlos", [], "carlos");
  const a = await appointment("Pedro", "andres", new Date(slot.start));
  await actor.browser.post(base + "/appointments/" + a.id + "/cancel").expect(200);
  await deliveries(["appointment.cancelled", actor, [barber]]);
  const { notifications } = await barber.inbox();
  expect(notifications).toMatchObject([{ kind: "appointment.cancelled", appointmentId: a.id, barberId: "andres",
    appointmentDate: "2038-01-05" }]);
  expect(notifications[0]!.text.replace(/\s/g, " ")).toBe(`${name} canceló la cita de Pedro · Corte · 5 ene, 10:00 a. m.`);
  await pool.query("UPDATE shop_members SET barber_id='luis' WHERE shop_id=$1 AND owner_id=$2", [shop, barber.id]);
  expect((await barber.inbox()).notifications).toEqual([]);
  await checkOtherShop();
});

test("el panel cancela sin guardar avisos para un barbero sin cuenta", async () => {
  const a = await appointment("Pedro", "carlos");
  const result = await owner.browser.post(base + "/appointments/" + a.id + "/cancel").expect(200);
  expect(result.body.status).toBe("cancelled");
  await deliveries();
});

test("la reserva web solo avisa al barbero asignado, sin celular ni precio y con aislamiento por barbería", async () => {
  const carlos = await account("barber", "Carlos", [], "carlos");
  const { token } = await crearSesion(shop, contact);
  const result = await reservarConSesion(token, slot);
  if (!result.ok) throw new Error(result.code);
  const inbox = await barber.inbox();
  expect(inbox).toMatchObject({ unread: 1, notifications: [{ kind: "appointment.booked", barberId: "andres",
    appointmentId: result.data.id, appointmentDate: "2038-01-05",
    text: expect.stringMatching(/^Nueva cita: Laura · Corte · 5 ene, 10:00 a\.\s*m\.$/) }] });
  expect(JSON.stringify(inbox)).not.toContain(contact.clientPhone);
  for (const person of [owner, ana, other, carlos]) expect((await person.inbox()).notifications).toEqual([]);
  await checkOtherShop();
});

test.each([
  [contact, "Laura"],
  [{ walkIn: true, clientName: "Pedro" }, "Pedro"],
  [{ walkIn: true }, "Un cliente"],
] as const)("el panel avisa al barbero con el nombre disponible (%#)", async (body, name) => {
  const response = await owner.browser.post(base + "/appointments").send({ ...slot, ...body }).expect(201);
  const { notifications } = await barber.inbox();
  expect(notifications).toMatchObject([{ kind: "appointment.booked", appointmentId: response.body.id }]);
  expect(notifications[0]!.text).toContain(`Nueva cita: ${name} · Corte ·`);
  expect(notifications[0]!.text).not.toContain(contact.clientPhone);
});

test("una sesión sin nombre de perfil no presenta el nombre genérico de WhatsApp como real", async () => {
  const { token } = await crearSesion(shop, { clientPhone: contact.clientPhone });
  expect((await reservarConSesion(token, slot)).ok).toBe(true);
  expect((await barber.inbox()).notifications[0]?.text).toContain("Nueva cita: Un cliente · Corte ·");
});

test("sin cuenta del barbero se reserva sin insertar avisos", async () => {
  expect((await reservarCita(shop, { ...slot, ...contact, barberId: "carlos" })).ok).toBe(true);
  await deliveries();
});

test("dos reservas del agente para la misma hora dejan un solo aviso y los rechazos no agregan otro", async () => {
  const book = (clientName: string) => reservarCita(shop, { ...slot, ...contact, clientName });
  const results = await Promise.all([book("Laura"), book("Pedro")]);
  const winner = results.find((r) => r.ok);
  if (!winner) throw new Error("Falta la reserva");
  expect(results.filter((r) => !r.ok)).toMatchObject([{ code: "CONFLICT" }]);
  expect(await book("Ana")).toMatchObject({ code: "CONFLICT" });
  expect(await reservarCita(shop, { ...slot, ...contact }, new Date(slot.start))).toMatchObject({ code: "IN_PAST" });
  expect((await barber.inbox()).notifications).toMatchObject([{ kind: "appointment.booked", appointmentId: winner.data.id,
    text: expect.stringContaining(winner.data.clientName) }]);
});

test("al revertir la transacción externa desaparecen tanto la reserva como el aviso", async () => {
  await expect(withShop(shop, async (tx) => {
    const result = await reservarCita(shop, { ...slot, ...contact }, new Date(), tx);
    if (!result.ok) throw new Error(result.code);
    expect((await tx.query("SELECT appointment_id FROM notifications")).rows).toEqual([{ appointment_id: result.data.id }]);
    throw new Error("Fallo posterior");
  })).rejects.toThrow("Fallo posterior");
  await deliveries();
  expect((await pool.query("SELECT id FROM appointments WHERE shop_id = $1", [shop])).rows).toEqual([]);
});

test("el barbero solo ve y marca los avisos de su cuenta y ficha actuales", async () => {
  const own = randomUUID(), foreign = randomUUID(), previous = randomUUID(), promo = randomUUID();
  await pool.query(
    `INSERT INTO notifications (shop_id,id,kind,barber_id,text) VALUES
     ($1,$2,'appointment.client_moved','andres','A'), ($1,$3,'appointment.client_cancelled','andres','B'),
     ($1,$4,'appointment.client_cancelled','carlos','C'), ($1,$5,'promotion.off',NULL,'D')`,
    [shop, own, foreign, previous, promo],
  );
  await pool.query(
    `INSERT INTO notification_recipients (shop_id,notification_id,owner_id) VALUES
     ($1,$2,$6), ($1,$2,$7), ($1,$3,$7), ($1,$4,$6), ($1,$5,$6)`,
    [shop, own, foreign, previous, promo, barber.id, owner.id],
  );
  expect(await barber.inbox()).toMatchObject({ unread: 1, notifications: [{ id: own }] });
  await barber.browser.post(read).send({ ids: [foreign, previous] }).expect(200, { unread: 1 });
  await barber.browser.post(read).send({ all: true }).expect(200, { unread: 0 });
  expect((await barber.inbox()).notifications[0]?.readAt).not.toBeNull();
  expect((await owner.inbox()).unread).toBe(2);
  expect((await pool.query("SELECT notification_id FROM notification_recipients WHERE read_at IS NOT NULL")).rows)
    .toEqual([{ notification_id: own }]);
});

test("los avisos de otra barbería siguen ocultos al barbero", async () => {
  await pool.query("INSERT INTO shops (slug,name) VALUES ('norte','Norte')");
  await barber.browser.get(path.replace("/filo/", "/norte/")).expect(404);
  await barber.browser.post(read.replace("/filo/", "/norte/")).send({ all: true }).expect(404);
});

test("descuento y anulación: solo acciones válidas del administrador, sin datos del cliente", async () => {
  await pool.query("UPDATE shops SET promotions_enabled=true WHERE id=$1", [shop]);
  const start = new Date(Date.now() - 86400000);
  const a = await insertAppointment({ shopId: shop, barberId: "andres", serviceId: "corte", clientName: "Pedro",
    clientPhone: "3001112222", start, end: new Date(start.getTime() + 1800000) });
  const url = base + "/appointments/" + a.id + "/charge";
  await ana.browser.post(url).send(discount(21)).expect(403);
  await owner.browser.post(url).send(discount(25)).expect(201);
  await pool.query("UPDATE appointment_charges SET charged_at=now()-interval '1 day' WHERE shop_id=$1", [shop]);
  await ana.browser.delete(url).expect(403);
  await owner.browser.delete(url).expect(200);
  await deliveries();
  expect((await ana.browser.post(url).send(discount(15)).expect(201)).body.clientPhone).toBeNull();
  await ana.browser.delete(url).expect(200);
  await deliveries(["charge.manual", ana, [owner]], ["charge.void", ana, [owner]]);
  const { notifications } = await owner.inbox();
  expect(notifications[0]!.text).toMatch(/Ana anuló.*\$21\.250.*Corte, \d+/);
  expect(notifications[1]!.text).toContain("Ana dio un descuento puntual de $3.750 (15 %) en Corte. Motivo: Cliente frecuente");
  for (const item of notifications) {
    expect(item.appointmentId).toBe(a.id);
    expect(item.text).not.toMatch(/Pedro|3001112222/);
  }
});

test("Faltó hoy cuenta las citas y excluye al dueño como actor, la marca repetida y quitar la falta", async () => {
  const a = await appointment();
  const url = base + "/barbers/andres/day-off";
  await owner.browser.post(url).expect(201);
  await owner.browser.delete(url).expect(200);
  await ana.browser.post(url).expect(201);
  await ana.browser.post(url).expect(409);
  await ana.browser.delete(url).expect(200);
  await deliveries(["barber.day_off", ana, [owner]]);
  expect((await owner.inbox()).notifications[0]).toMatchObject({
    barberId: "andres", text: expect.stringContaining("Ana marcó que " + a.barberName + " faltó hoy. 1 cita quedó"),
  });
});

test("leer por id y leer todo respetan persona, barbería y fecha de primera lectura", async () => {
  const north = (await pool.query("INSERT INTO shops (slug,name) VALUES ('norte','Norte') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO shop_members (shop_id,owner_id,role) VALUES ($1,$2,'owner')", [north, ana.id]);
  const first = randomUUID(), second = randomUUID(), foreign = randomUUID();
  await pool.query(
    `INSERT INTO notifications (shop_id,id,kind,text) VALUES
     ($1,$3,'promotion.off','A'), ($1,$4,'promotion.off','B'), ($1,$5,'promotion.off','C'), ($2,$3,'promotion.off','D')`,
    [shop, north, first, second, foreign],
  );
  await pool.query(
    `INSERT INTO notification_recipients (shop_id,notification_id,owner_id) VALUES
     ($1,$3,$6), ($1,$4,$6), ($1,$3,$7), ($1,$5,$7), ($2,$3,$6)`,
    [shop, north, first, second, foreign, ana.id, other.id],
  );
  for (const body of [{ ids: [] }, { ids: ["inválido"] }, { ids: Array(101).fill(first) },
    { all: false }, { all: true, ids: [first] }, { all: true, ownerId: other.id }]) {
    await ana.browser.post(read).send(body).expect(400);
  }
  await ana.browser.post(read).send({ ids: [foreign] }).expect(200, { unread: 2 });
  await ana.browser.post(read).send({ ids: [first, foreign] }).expect(200, { unread: 1 });
  const readAt = async () => (await ana.inbox()).notifications.find((item) => item.id === first)!.readAt;
  const initial = await readAt();
  expect(initial).not.toBeNull();
  await ana.browser.post(read).send({ all: true }).expect(200, { unread: 0 });
  expect(await readAt()).toBe(initial);
  expect((await other.inbox()).unread).toBe(2);
  expect((await ana.browser.get(path.replace("filo", "norte")).expect(200)).body.unread).toBe(1);
  await withShop(north, async (db) => {
    for (const table of ["notifications", "notification_recipients"]) {
      expect((await db.query("SELECT shop_id FROM " + table)).rows).toEqual([{ shop_id: north }]);
    }
  });
});

test("solo últimos 30 días, los 100 más recientes y contador completo", async () => {
  await pool.query(
    `WITH inserted AS (
       INSERT INTO notifications (shop_id,kind,text,created_at)
       SELECT $1,'charge.void',i::text,now() - i * interval '1 minute' FROM generate_series(1,101) i
       RETURNING shop_id,id
     ) INSERT INTO notification_recipients (shop_id,notification_id,owner_id) SELECT shop_id,id,$2 FROM inserted`,
    [shop, owner.id],
  );
  await pool.query(
    `WITH old AS (
       INSERT INTO notifications (shop_id,kind,text,created_at)
       VALUES ($1,'promotion.off','Viejo', now() - interval '31 days') RETURNING shop_id,id
     ) INSERT INTO notification_recipients (shop_id,notification_id,owner_id) SELECT shop_id,id,$2 FROM old`,
    [shop, ana.id],
  );
  expect(await ana.inbox()).toEqual({ notifications: [], unread: 0 });
  const list = await owner.inbox();
  expect(list.unread).toBe(101);
  expect(list.notifications.map((n) => n.text)).toEqual(Array.from({ length: 100 }, (_, i) => String(i + 1)));
  await owner.browser.post(read).send({ all: true }).expect(200, { unread: 0 });
});

test.each(["DELETE FROM notifications", "DELETE FROM notification_recipients",
  "UPDATE notification_recipients SET owner_id = owner_id", "UPDATE notifications SET text = text"])(
  "api_user y app_user sin permiso para %s", async (sql) => {
    await expect(pool.query(sql)).rejects.toMatchObject({ code: "42501" });
    await expect(withShop(shop, (db) => db.query(sql))).rejects.toMatchObject({ code: "42501" });
  },
);
