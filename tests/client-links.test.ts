import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/api/app";
import { cancelarCitaCliente, crearEnlaceCliente, moverCitaCliente, verCitasDelCliente } from "../src/api/client-links.service";
import { ClientCancelResponse, ClientLinkResponse, ClientMoveResponse, UpdateShopProfileBody } from "../src/api/contract";
import { findAppointment, insertAppointment, insertTimeOff, pool, resetDb, withShop } from "../src/api/db";
import { listNotifications } from "../src/api/notifications.service";
import { actualizarPerfil, perfilPanel } from "../src/api/profile.service";
import { DEFAULT_RATE_LIMITS } from "../src/api/rate-limit";
import { deleteExpiredData, eraseClient } from "../src/api/retention";
import { filoShopId, seedBarber, seedService } from "./setup/shop";

const phone = "3100000001";
const at = (day: number, hour: number) => `2038-01-0${day}T${hour}:00:00-05:00`;
const now = new Date(at(5, 12));
let shop: string, token: string, id: string;

async function book(hour: number, clientPhone = phone, shopId = shop) {
  const start = new Date(at(5, hour));
  return insertAppointment({ shopId, clientName: "Laura", clientPhone, barberId: "carlos", serviceId: "corte",
    start, end: new Date(start.getTime() + 1800000) });
}

beforeEach(async () => {
  await resetDb();
  shop = await filoShopId();
  token = (await crearEnlaceCliente(shop, phone, now)).token;
  id = (await book(15)).id;
});

test("solo las propias pendientes y futuras, en orden y sin celular", async () => {
  const near = await book(14);
  await book(11);
  await book(16, "3100000002");
  await pool.query("UPDATE appointments SET status='no_show' WHERE id=$1", [(await book(17)).id]);
  await pool.query("UPDATE appointments SET status='cancelled' WHERE id=$1", [(await book(18)).id]);
  const result = await verCitasDelCliente(token, now);
  expect(result).toMatchObject({ ok: true, data: { shop: { slug: "filo" }, clientName: "Laura",
    appointments: [{ id: near.id, canChange: false }, { id, code: id, canChange: true }] } });
  expect(JSON.stringify(result)).not.toContain(phone);
});

test("RLS, otra barbería y otro celular no revelan la cita", async () => {
  const other = (await pool.query("INSERT INTO shops (name,slug) VALUES ('Norte','norte') RETURNING id")).rows[0].id;
  await seedBarber(other, "carlos", "Carlos");
  await seedService(other, "corte", "Corte", 30, 25000);
  await book(15, phone, other);
  const foreign = await book(16, phone, other);
  await crearEnlaceCliente(other, phone, now);
  const links = await withShop(shop, (db) => db.query("SELECT shop_id FROM client_links"));
  expect(links.rows).toEqual([{ shop_id: shop }]);
  const wrong = await book(17, "3100000002");
  const missing = await cancelarCitaCliente(token, "A999", now);
  expect(missing).toMatchObject({ code: "NOT_FOUND" });
  for (const a of [foreign, wrong]) {
    expect(await cancelarCitaCliente(token, a.id, now)).toEqual(missing);
    expect(await moverCitaCliente(token, a.id, at(6, 10), now)).toEqual(missing);
  }
  expect(await verCitasDelCliente(token, now)).toMatchObject({ data: { appointments: [{ id }] } });
});

test("vence a las 24 horas y se depura como las sesiones", async () => {
  const expiry = new Date(at(6, 12));
  expect(await verCitasDelCliente(token, expiry)).toMatchObject({ code: "CLIENT_LINK_EXPIRED" });
  expect(await cancelarCitaCliente(token, id, expiry)).toMatchObject({ code: "CLIENT_LINK_EXPIRED" });
  await deleteExpiredData(new Date("2038-03-01"));
  expect(await verCitasDelCliente(token, expiry)).toMatchObject({ code: "NOT_FOUND" });
  await crearEnlaceCliente(shop, phone, now);
  await eraseClient(phone, { apply: true, now });
  expect((await pool.query("SELECT 1 FROM client_links")).rowCount).toBe(0);
  await expect(crearEnlaceCliente(shop, "3000000000")).rejects.toThrow(/anonimizadas/);
});

test("el límite es estricto y Ajustes admite de 0 a 2880 minutos", async () => {
  const boundary = new Date(at(5, 13));
  expect((await perfilPanel(shop)).clientChangeCutoffMin).toBe(120);
  for (const n of [-1, 1.5, 2881]) expect(UpdateShopProfileBody.safeParse({ clientChangeCutoffMin: n }).success).toBe(false);
  expect(await cancelarCitaCliente(token, id, boundary)).toMatchObject({ code: "CHANGE_CUTOFF" });
  expect(await moverCitaCliente(token, id, at(6, 10), boundary)).toMatchObject({ code: "CHANGE_CUTOFF" });
  expect((await actualizarPerfil(shop, { clientChangeCutoffMin: 2880 })).clientChangeCutoffMin).toBe(2880);
  await actualizarPerfil(shop, { clientChangeCutoffMin: 0 });
  expect(await cancelarCitaCliente(token, id, boundary)).toMatchObject({ ok: true });
  expect(await cancelarCitaCliente(token, id, boundary)).toMatchObject({ code: "ALREADY_CANCELLED" });
});

async function member(role: string, permissions: string[] = [], barberId: string | null = null) {
  const owner = randomUUID();
  await pool.query("INSERT INTO owners (id,name,email,password_hash) VALUES ($1,'Ana',$2,'scrypt$prueba')",
    [owner, owner + "@example.invalid"]);
  await pool.query("INSERT INTO shop_members (shop_id,owner_id,role,permissions,barber_id) VALUES ($1,$2,$3,$4,$5)",
    [shop, owner, role, permissions, barberId]);
  return owner;
}

test("una cita cobrada no se muestra ni se modifica", async () => {
  const owner = await member("owner");
  await pool.query(`INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by)
    VALUES ($1,$2,25000,25000,$3)`, [shop, id, owner]);
  expect(await verCitasDelCliente(token, now)).toMatchObject({ data: { appointments: [] } });
  expect(await cancelarCitaCliente(token, id, now)).toMatchObject({ code: "ALREADY_CHARGED" });
  expect(await moverCitaCliente(token, id, at(6, 10), now)).toMatchObject({ code: "ALREADY_CHARGED" });
});

test("al mover se conserva el código y se recalculan duración y promoción", async () => {
  await pool.query("UPDATE shops SET promotions_enabled=true WHERE id=$1", [shop]);
  await pool.query(`INSERT INTO promotions (shop_id,name,condition_kind,reward_kind,reward_value,weekdays)
    VALUES ($1,'Miércoles','always','percent',10,'{3}')`, [shop]);
  await pool.query("UPDATE services SET duration_min=40 WHERE id='corte'");
  expect(await moverCitaCliente(token, id, at(6, 10), now)).toMatchObject({
    data: { id, code: id, end: "2038-01-06T10:40:00-05:00", offer: { discountCOP: 2500 } },
  });
  expect((await findAppointment(shop, id))?.offeredDiscountCOP).toBe(2500);
  expect(await moverCitaCliente(token, id, at(7, 10), now)).toMatchObject({ data: { id, offer: null } });
  expect((await findAppointment(shop, id))?.offeredPromotionId).toBeNull();
});

test("una hora inválida conserva la original, un solapamiento consigo misma sí sirve", async () => {
  await book(16, "3100000002");
  await insertTimeOff(shop, { barberId: "carlos", start: new Date(at(5, 17)), end: new Date(at(5, 18)), reason: null });
  for (const [hour, code] of [[16, "CONFLICT"], [17, "OUTSIDE_HOURS"], [19, "OUTSIDE_HOURS"], [11, "IN_PAST"]] as const) {
    expect(await moverCitaCliente(token, id, at(5, hour), now)).toMatchObject({ code });
    expect((await findAppointment(shop, id))?.start).toEqual(new Date(at(5, 15)));
  }
  expect(await moverCitaCliente(token, id, "2038-01-05T15:10:00-05:00", now)).toMatchObject({ ok: true });
});

test("dos cambios a la misma hora dejan intacta la cita que perdió la carrera", async () => {
  const second = await book(16);
  const ids = [id, second.id];
  const changes = await Promise.all(ids.map((code) => moverCitaCliente(token, code, at(6, 10), now)));
  expect(changes.filter((c) => c.ok)).toHaveLength(1);
  const loser = changes.findIndex((c) => !c.ok);
  expect(changes[loser]).toMatchObject({ code: "CONFLICT" });
  expect((await findAppointment(shop, ids[loser]!))?.start).toEqual(new Date(at(5, 15 + loser)));
  expect((await pool.query("SELECT action FROM audit_log")).rows).toEqual([{ action: "appointment.client_move" }]);
});

test("avisos sin autor para agenda y el barbero de la cita, registro enmascarado", async () => {
  const owner = await member("owner");
  const create = await member("staff", ["appointments.create"]);
  const cancel = await member("staff", ["appointments.cancel"]);
  const without = await member("staff");
  const barber = await member("barber", [], "carlos");
  const other = await member("barber", [], "andres");
  await moverCitaCliente(token, id, at(6, 10), now);
  await cancelarCitaCliente(token, id, now);
  for (const account of [owner, create, cancel, barber]) {
    const { notifications } = await listNotifications(shop, account);
    expect(JSON.stringify(notifications)).not.toContain(phone);
    expect(notifications).toMatchObject([
      { appointmentId: id, appointmentDate: "2038-01-06", barberId: "carlos", kind: "appointment.client_cancelled",
        text: "Laura canceló su cita del 6 ene, 10:00 a. m., con Carlos." },
      { appointmentId: id, appointmentDate: "2038-01-06", barberId: "carlos", kind: "appointment.client_moved",
        text: "Laura cambió su cita con Carlos: del 5 ene, 3:00 p. m., al 6 ene, 10:00 a. m." },
    ]);
  }
  for (const account of [without, other]) expect((await listNotifications(shop, account)).unread).toBe(0);
  expect((await pool.query("SELECT actor_id FROM notifications")).rows).toEqual([{ actor_id: null }, { actor_id: null }]);
  expect((await pool.query("SELECT action,owner_id,shop_id,target FROM audit_log ORDER BY id")).rows).toEqual(
    ["move", "cancel"].map((verb) => ({ action: "appointment.client_" + verb, owner_id: null, shop_id: shop, target: id + " 310•••0001" })),
  );
});

test("HTTP valida, responde sin teléfono y llama al gancho una vez por éxito", async () => {
  const onClientChanged = jest.fn();
  const app = request(createApp({ onClientChanged }));
  const link = await crearEnlaceCliente(shop, phone);
  const path = "/client-links/" + link.token;
  const base = path + "/appointments/" + id;
  await app.get("/client-links/" + "x".repeat(43)).expect(404);
  await app.get("/client-links/mal").expect(400);
  const list = await app.get(path).expect(200);
  expect(list.body).toEqual(ClientLinkResponse.parse(list.body));
  await app.post(base + "/move").send({ start: "ayer" }).expect(400);
  const moved = await app.post(base + "/move").send({ start: at(6, 10) }).expect(200);
  expect(moved.body).toEqual(ClientMoveResponse.parse(moved.body));
  expect(onClientChanged).toHaveBeenCalledTimes(1);
  expect(onClientChanged).toHaveBeenCalledWith(expect.objectContaining({ type: "move" }), shop);
  const cancelled = await app.post(base + "/cancel").expect(200);
  expect(cancelled.body).toEqual(ClientCancelResponse.parse(cancelled.body));
  await app.post(base + "/cancel").expect(409);
  expect(onClientChanged).toHaveBeenCalledTimes(2);
});

test("si el barbero no tiene cuenta, el dueño sigue recibiendo ambos avisos", async () => {
  const owner = await member("owner");
  expect((await moverCitaCliente(token, id, at(6, 10), now)).ok).toBe(true);
  expect((await cancelarCitaCliente(token, id, now)).ok).toBe(true);
  expect((await listNotifications(shop, owner)).unread).toBe(2);
});

test("sin nombre usa Un cliente y un fallo del gancho no revierte la cancelación", async () => {
  const owner = await member("owner");
  await pool.query("UPDATE appointments SET client_name='Cliente WhatsApp' WHERE id=$1", [id]);
  const link = await crearEnlaceCliente(shop, phone);
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    const app = request(createApp({ onClientChanged: () => { throw new Error("prueba"); } }));
    await app.post("/client-links/" + link.token + "/appointments/" + id + "/cancel").expect(200);
    expect(log).toHaveBeenCalledWith("[api] onClientChanged falló.");
    expect((await findAppointment(shop, id))?.status).toBe("cancelled");
    expect((await listNotifications(shop, owner)).notifications[0]?.text).toMatch(/^Un cliente canceló/);
  } finally {
    log.mockRestore();
  }
});

test("las tres rutas comparten límite de intentos por IP", async () => {
  const rule = DEFAULT_RATE_LIMITS.rules.find((r) => r.id === "client-links")!;
  const app = request(createApp({ rateLimits: { rules: [{ ...rule, perIp: { limit: 1, windowMs: 60000 } }] } }));
  await app.get("/client-links/mal").expect(400);
  for (const verb of ["cancel", "move"]) await app.post("/client-links/mal/appointments/A001/" + verb).expect(429);
});
