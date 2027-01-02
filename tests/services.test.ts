// Fase 5a del plan SaaS: servicios desde el panel, quién hace cada uno y el precio guardado en la cita.

import request from "supertest";
import { createApp } from "../src/api/app";
import { listarBarberosYServicios, listarHorarios, reservarCita } from "../src/api/booking.service";
import { catalogo } from "../src/api/catalog.service";
import { PanelService } from "../src/api/contract";
import { findAppointment, pool, resetDb, setServiceBarbers, updateService } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { filoShopId, seedBarber } from "./setup/shop";

let SHOP: string;
beforeAll(async () => {
  SHOP = await filoShopId();
});
beforeEach(() => resetDb());

// "Ahora" fijo: lunes 30 de noviembre de 2026. El martes 1 de diciembre trabajan Carlos y Andrés.
const NOW = new Date("2026-11-30T12:00:00-05:00");
const MARTES = "2026-12-01";
const reserva = (serviceId: string, barberId = "carlos", hora = "10:00") => ({
  barberId,
  serviceId,
  start: `${MARTES}T${hora}:00-05:00`,
  clientName: "Cliente Demo",
  clientPhone: "3001234567",
});

describe("quién hace cada servicio", () => {
  test("si el barbero no hace el servicio: no hay horas y no se puede reservar (NOT_OFFERED)", async () => {
    await setServiceBarbers(SHOP, "barba", ["andres"]); // solo Andrés hace barba
    expect(await listarHorarios(SHOP, { barberId: "carlos", serviceId: "barba", date: MARTES }, NOW)).toMatchObject({ ok: false, code: "NOT_OFFERED" });
    expect(await reservarCita(SHOP, reserva("barba"), NOW)).toMatchObject({ ok: false, code: "NOT_OFFERED" });
    expect((await reservarCita(SHOP, reserva("barba", "andres"), NOW)).ok).toBe(true);
  });

  test("el catálogo y el agente saben qué hace cada barbero", async () => {
    await setServiceBarbers(SHOP, "barba", ["andres"]);
    const cat = await catalogo(SHOP);
    expect(cat.barbers.find((b) => b.id === "carlos")?.serviceIds).toEqual(["corte", "corte-barba"]);
    expect(cat.barbers.find((b) => b.id === "andres")?.serviceIds).toContain("barba");
    const agente = await listarBarberosYServicios(SHOP);
    expect(agente.data.barberos.find((b) => b.id === "carlos")?.servicios).not.toContain("barba");
  });

  test("un servicio desactivado no se ofrece ni se reserva, y sale del catálogo", async () => {
    await updateService(SHOP, "barba", { active: false });
    expect((await catalogo(SHOP)).services.map((s) => s.id)).not.toContain("barba");
    expect(await reservarCita(SHOP, reserva("barba"), NOW)).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});

describe("precio guardado en la cita", () => {
  test("subir el precio no cambia lo que muestran las citas ya agendadas", async () => {
    const res = await reservarCita(SHOP, reserva("corte"), NOW);
    expect(res.ok).toBe(true);
    await updateService(SHOP, "corte", { priceCOP: 40000 });
    expect((await findAppointment(SHOP, "A001"))?.priceCOP).toBe(25000);
    await reservarCita(SHOP, reserva("corte", "carlos", "11:00"), NOW);
    expect((await findAppointment(SHOP, "A002"))?.priceCOP).toBe(40000);
  });
});

// ---------------------------------------------------------------------------
// API del panel (/panel/api/shops/:slug/services)
// ---------------------------------------------------------------------------

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const PASSWORD = "clave-del-panel-1";
let hash: string;
let NORTE: string;

function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}

async function miembro(email: string, shopId: string, role: "owner" | "staff" = "owner") {
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Persona', $2) RETURNING id`, [email, hash]);
  await pool.query(`INSERT INTO shop_members (shop_id, owner_id, role) VALUES ($1, $2, $3)`, [shopId, rows[0]!.id, role]);
  const agent = request.agent(app);
  expect((await agent.post("/auth/login").send({ email, password: PASSWORD })).status).toBe(200);
  return agent;
}

const S = "/panel/api/shops/filo/services";

describe("API de servicios del panel", () => {
  beforeAll(async () => {
    hash = await hashPassword(PASSWORD);
  });
  beforeEach(async () => {
    const { rows } = await pool.query<{ id: string }>(`INSERT INTO shops (slug, name) VALUES ('norte', 'Barbería Norte') RETURNING id`);
    NORTE = rows[0]!.id;
    await seedBarber(NORTE, "pedro", "Pedro Norte");
  });

  test("lista los servicios con quién los hace; otro dueño 404, sin sesión 401", async () => {
    expect((await request(app).get(S)).status).toBe(401);
    const ana = await miembro("ana@filo.com", SHOP);
    const list = PanelService.array().parse((await ana.get(S)).body);
    expect(list.map((s) => s.id)).toEqual(["barba", "corte", "corte-barba"]);
    expect(list[0]!.barberIds).toEqual(["andres", "carlos", "luis"]);
    const beto = await miembro("beto@norte.com", NORTE);
    expect((await beto.get(S)).status).toBe(404);
    expect((await beto.patch(`${S}/corte`).send({ priceCOP: 1 })).status).toBe(404);
  });

  test("crear: id del nombre, lo hacen todos si no se dice; validaciones de duración y precio", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    const res = await ana.post(S).send({ name: "Corte niño", description: "Hasta 12 años", durationMin: 25, priceCOP: 20000 });
    expect(res.status).toBe(201);
    expect(PanelService.parse(res.body)).toMatchObject({ id: "corte-nino", imageUrl: null, active: true, barberIds: ["andres", "carlos", "luis"] });
    expect((await ana.post(S).send({ name: "Corte", durationMin: 30, priceCOP: 1 })).body.id).toBe("corte-2");
    expect((await ana.post(S).send({ name: "Raro", durationMin: 7, priceCOP: 1 })).status).toBe(400);
    expect((await ana.post(S).send({ name: "Raro", durationMin: 30, priceCOP: -5 })).status).toBe(400);
    expect((await ana.post(S).send({ name: "Raro", durationMin: 30, priceCOP: 1, barberIds: ["pedro"] })).status).toBe(404); // barbero de otra barbería
  });

  test("el catálogo aporta la foto y permite personalizar los datos", async () => {
    const ana = await miembro("ana@example.invalid", SHOP);
    const data = { name: "Perfilado", description: "A tijera", durationMin: 15, priceCOP: 12000 };
    expect((await ana.post(S).send({ ...data, catalogKey: "inventada" })).status).toBe(400);
    const res = await ana.post(S).send({ ...data, catalogKey: "cejas", imageUrl: "/otra.webp" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ...data, imageUrl: "/img/services/cejas.webp" });
    expect(res.body).not.toHaveProperty("catalogKey");
  });

  test("editar: precio, barberos y desactivar; las citas ya agendadas se conservan", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    const cita = await ana.post("/panel/api/shops/filo/appointments").send({
      barberId: "carlos",
      serviceId: "barba",
      start: `${proximoMartes()}T10:00:00-05:00`,
      clientName: "Cliente",
      clientPhone: "3001234567",
    });
    expect(cita.status).toBe(201);

    const res = await ana.patch(`${S}/barba`).send({ priceCOP: 18000, barberIds: ["andres"], active: false });
    expect(res.status).toBe(200);
    expect(PanelService.parse(res.body)).toMatchObject({ priceCOP: 18000, barberIds: ["andres"], active: false, upcomingAppointments: 1 });
    expect((await findAppointment(SHOP, cita.body.id))).toMatchObject({ status: "booked", priceCOP: 15000 });
    expect((await ana.patch(`${S}/no-existe`).send({ active: false })).status).toBe(404);
  });

  test("combos: la demo trae Corte + barba = corte + barba; un combo no incluye otro combo ni a sí mismo", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    const list = PanelService.array().parse((await ana.get(S)).body);
    expect(list.find((s) => s.id === "corte-barba")?.includes).toEqual(["barba", "corte"]);
    expect(list.find((s) => s.id === "corte")?.includes).toEqual([]);

    const nuevo = await ana.post(S).send({ name: "Corte + cejas", durationMin: 40, priceCOP: 30000, includes: ["corte"] });
    expect(nuevo.status).toBe(201);
    expect(nuevo.body.includes).toEqual(["corte"]);
    expect((await ana.post(S).send({ name: "Todo", durationMin: 60, priceCOP: 1, includes: ["corte-barba"] })).status).toBe(400); // combo dentro de combo
    expect((await ana.patch(`${S}/corte`).send({ includes: ["barba"] })).status).toBe(400); // corte ya está en un combo
    expect((await ana.patch(`${S}/corte-barba`).send({ includes: ["corte-barba"] })).status).toBe(400); // a sí mismo
    expect((await ana.patch(`${S}/corte-barba`).send({ includes: ["inventado"] })).status).toBe(404);
    expect((await ana.patch(`${S}/corte-barba`).send({ includes: [] })).body.includes).toEqual([]);
  });

  test("un empleado ve los servicios pero no los cambia", async () => {
    const emp = await miembro("emp@filo.com", SHOP, "staff");
    expect((await emp.get(S)).status).toBe(200);
    expect((await emp.post(S).send({ catalogKey: "cejas", name: "X servicio", durationMin: 30, priceCOP: 1 })).status).toBe(403);
    expect((await emp.patch(`${S}/corte`).send({ priceCOP: 1 })).status).toBe(403);
  });

  test("los servicios de un barbero se cambian desde el barbero; uno nuevo hace todos", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    const res = await ana.patch("/panel/api/shops/filo/barbers/luis").send({ serviceIds: ["corte"] });
    expect(res.status).toBe(200);
    expect(res.body.serviceIds).toEqual(["corte"]);
    expect((await ana.patch("/panel/api/shops/filo/barbers/luis").send({ serviceIds: ["inventado"] })).status).toBe(404);
    const nuevo = await ana.post("/panel/api/shops/filo/barbers").send({ name: "Mario" });
    expect(nuevo.body.serviceIds).toEqual(["barba", "corte", "corte-barba"]);
  });
});
