// Fase 4 del plan SaaS: horario por barbero (varios tramos por día), ausencias y barberos inactivos.
// Primero las reglas (booking.service con un "ahora" fijo), después la API del panel.

import request from "supertest";
import { createApp } from "../src/api/app";
import { listarHorarios, reservarCita } from "../src/api/booking.service";
import { catalogo } from "../src/api/catalog.service";
import { AgendaResponse, PanelBarber, ScheduleChangeResponse } from "../src/api/contract";
import { insertTimeOff, pool, replaceHours, resetDb, updateBarber } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { filoShopId, seedBarber } from "./setup/shop";

let SHOP: string;
beforeAll(async () => {
  SHOP = await filoShopId();
});
beforeEach(() => resetDb());

// "Ahora" fijo: lunes 30 de noviembre de 2026, mediodía. El martes 1 de diciembre trabaja Carlos.
const NOW = new Date("2026-11-30T12:00:00-05:00");
const MARTES = "2026-12-01";
const at = (hhmm: string, day = MARTES) => `${day}T${hhmm}:00-05:00`;
const reserva = (start: string, barberId = "carlos") => ({
  barberId,
  serviceId: "corte", // 30 min
  start,
  clientName: "Cliente Demo",
  clientPhone: "3001234567",
});
const MAÑANA_Y_TARDE = [
  { weekday: 2, startMin: 9 * 60, endMin: 12 * 60 },
  { weekday: 2, startMin: 14 * 60, endMin: 19 * 60 },
];

describe("horario por barbero", () => {
  test("día partido (9–12 y 14–19): no ofrece ni acepta horas del almuerzo", async () => {
    await replaceHours(SHOP, "carlos", MAÑANA_Y_TARDE);

    const res = await listarHorarios(SHOP, { barberId: "carlos", serviceId: "corte", date: MARTES }, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.slots).toContain(at("11:30")); // termina justo a las 12:00
    expect(res.data.slots).not.toContain(at("11:40")); // se pasaría del tramo
    expect(res.data.slots).not.toContain(at("12:00"));
    expect(res.data.slots).not.toContain(at("13:30"));
    expect(res.data.slots).toContain(at("14:00"));

    expect(await reservarCita(SHOP, reserva(at("13:00")), NOW)).toMatchObject({ ok: false, code: "OUTSIDE_HOURS" });
    expect(await reservarCita(SHOP, reserva(at("11:45")), NOW)).toMatchObject({ ok: false, code: "OUTSIDE_HOURS" });
    expect((await reservarCita(SHOP, reserva(at("14:00")), NOW)).ok).toBe(true);
  });

  test("un día sin tramos: el barbero no trabaja", async () => {
    await replaceHours(SHOP, "carlos", [{ weekday: 3, startMin: 540, endMin: 1140 }]); // solo miércoles
    expect(await reservarCita(SHOP, reserva(at("10:00")), NOW)).toMatchObject({ ok: false, code: "OUTSIDE_HOURS" });
    const res = await listarHorarios(SHOP, { barberId: "carlos", serviceId: "corte", date: MARTES }, NOW);
    expect(res.ok && res.data.slots).toEqual([]);
  });

  test("dos tramos del mismo día que se pisan: la base los rechaza", async () => {
    await expect(
      replaceHours(SHOP, "carlos", [
        { weekday: 2, startMin: 540, endMin: 720 },
        { weekday: 2, startMin: 700, endMin: 800 },
      ]),
    ).rejects.toMatchObject({ code: "23P01" });
  });

  test("el catálogo deriva los días y el horario de la barbería de los barberos", async () => {
    await replaceHours(SHOP, "luis", [{ weekday: 0, startMin: 8 * 60, endMin: 13 * 60 }]); // Luis abre el domingo temprano
    const cat = await catalogo(SHOP);
    expect(cat.businessHours.days).toContain(0);
    expect(cat.businessHours.open).toBe("08:00");
    expect(cat.barbers.find((b) => b.id === "luis")?.workDays).toEqual([0]);
  });
});

describe("ausencias", () => {
  test("una ausencia quita esas horas y bloquea la reserva", async () => {
    await insertTimeOff(SHOP, { barberId: "carlos", start: new Date(at("10:00")), end: new Date(at("12:00")), reason: "médico" });

    const res = await listarHorarios(SHOP, { barberId: "carlos", serviceId: "corte", date: MARTES }, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.slots).toContain(at("09:30"));
    expect(res.data.slots).not.toContain(at("09:40")); // terminaría 10:10, dentro de la ausencia
    expect(res.data.slots).not.toContain(at("11:00"));
    expect(res.data.slots).toContain(at("12:00"));

    expect(await reservarCita(SHOP, reserva(at("10:30")), NOW)).toMatchObject({ ok: false, code: "OUTSIDE_HOURS" });
    // Andrés no está ausente: a él sí se le puede reservar.
    expect((await reservarCita(SHOP, reserva(at("10:30"), "andres"), NOW)).ok).toBe(true);
  });
});

describe("barbero inactivo", () => {
  test("no aparece en el catálogo ni se le puede reservar", async () => {
    await updateBarber(SHOP, "luis", { active: false });
    expect((await catalogo(SHOP)).barbers.map((b) => b.id)).not.toContain("luis");
    const mie = "2026-12-02";
    expect(await reservarCita(SHOP, reserva(at("10:00", mie), "luis"), NOW)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await listarHorarios(SHOP, { barberId: "luis", serviceId: "corte", date: mie }, NOW)).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
  });
});

// ---------------------------------------------------------------------------
// API del panel (/panel/api/shops/:slug/barbers)
// ---------------------------------------------------------------------------

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const PASSWORD = "clave-del-panel-1";
let hash: string;
let NORTE: string;

/** Próximo martes de verdad (la API usa la hora real). */
function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}
const PROX = proximoMartes();

async function miembro(email: string, shopId: string, role: "owner" | "staff" = "owner") {
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Persona', $2) RETURNING id`, [
    email,
    hash,
  ]);
  await pool.query(`INSERT INTO shop_members (shop_id, owner_id, role) VALUES ($1, $2, $3)`, [shopId, rows[0]!.id, role]);
  const agent = request.agent(app);
  expect((await agent.post("/auth/login").send({ email, password: PASSWORD })).status).toBe(200);
  return agent;
}

const B = "/panel/api/shops/filo/barbers";

describe("API de barberos del panel", () => {
  beforeAll(async () => {
    hash = await hashPassword(PASSWORD);
  });
  beforeEach(async () => {
    const { rows } = await pool.query<{ id: string }>(`INSERT INTO shops (slug, name) VALUES ('norte', 'Barbería Norte') RETURNING id`);
    NORTE = rows[0]!.id;
    await seedBarber(NORTE, "pedro", "Pedro Norte");
  });

  test("lista todos los barberos con su horario; otro dueño recibe 404 y sin sesión 401", async () => {
    expect((await request(app).get(B)).status).toBe(401);
    const ana = await miembro("ana@filo.com", SHOP);
    const res = await ana.get(B);
    expect(res.status).toBe(200);
    const barberos = PanelBarber.array().parse(res.body);
    expect(barberos.map((b) => b.id)).toEqual(["andres", "carlos", "luis"]);
    expect(barberos.find((b) => b.id === "carlos")!.hours).toHaveLength(5);

    const beto = await miembro("beto@norte.com", NORTE);
    expect((await beto.get(B)).status).toBe(404);
    expect((await beto.patch(`${B}/carlos`).send({ active: false })).status).toBe(404);
  });

  test("crear: un segundo 'Carlos' queda como carlos-2, con el horario por defecto", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    const res = await ana.post(B).send({ name: "Carlos", specialty: "Barba" });
    expect(res.status).toBe(201);
    const nuevo = PanelBarber.parse(res.body);
    expect(nuevo).toMatchObject({ id: "carlos-2", name: "Carlos", specialty: "Barba", active: true });
    expect(nuevo.hours.map((h) => h.weekday)).toEqual([2, 3, 4, 5, 6]);
    expect(nuevo.hours[0]).toMatchObject({ start: "09:00", end: "19:00" });
    expect((await ana.post(B).send({ name: "Carlos" })).body.id).toBe("carlos-3");
  });

  test("un empleado (staff) ve los barberos pero no los cambia", async () => {
    const empleado = await miembro("emp@filo.com", SHOP, "staff");
    expect((await empleado.get(B)).status).toBe(200);
    expect((await empleado.post(B).send({ name: "Nuevo" })).status).toBe(403);
    expect((await empleado.put(`${B}/carlos/hours`).send({ hours: [] })).status).toBe(403);
  });

  test("cambiar horario: rechaza tramos que se pisan y avisa las citas que quedan por fuera", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    await ana.post("/panel/api/shops/filo/appointments").send({
      barberId: "carlos",
      serviceId: "corte",
      start: `${PROX}T16:00:00-05:00`,
      clientName: "Cliente de la tarde",
      clientPhone: "3001234567",
    });

    const pisados = { hours: [{ weekday: 2, start: "09:00", end: "13:00" }, { weekday: 2, start: "12:00", end: "15:00" }] };
    expect((await ana.put(`${B}/carlos/hours`).send(pisados)).status).toBe(400);

    const soloMañanas = { hours: [2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "13:00" })) };
    const res = await ana.put(`${B}/carlos/hours`).send(soloMañanas);
    expect(res.status).toBe(200);
    const cambio = ScheduleChangeResponse.parse(res.body);
    expect(cambio.barber.hours.every((h) => h.end === "13:00")).toBe(true);
    expect(cambio.conflicts.map((c) => c.clientName)).toEqual(["Cliente de la tarde"]); // no se cancela sola
  });

  test("desactivar: 409 si tiene citas por delante; sin citas, se desactiva y sale del catálogo", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    const cita = await ana.post("/panel/api/shops/filo/appointments").send({
      barberId: "carlos",
      serviceId: "corte",
      start: `${PROX}T10:00:00-05:00`,
      clientName: "Cliente",
      clientPhone: "3001234567",
    });
    expect(cita.status).toBe(201);

    const bloqueado = await ana.patch(`${B}/carlos`).send({ active: false });
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.error).toBe("HAS_UPCOMING");

    await ana.post(`/panel/api/shops/filo/appointments/${cita.body.id}/cancel`);
    const ok = await ana.patch(`${B}/carlos`).send({ active: false });
    expect(ok.status).toBe(200);
    expect(ok.body.active).toBe(false);
    expect((await catalogo(SHOP)).barbers.map((b) => b.id)).not.toContain("carlos");
    // Sigue en la lista del panel, para poder reactivarlo.
    expect((await ana.get(B)).body.map((b: PanelBarber) => b.id)).toContain("carlos");
  });

  test("ausencias: agregar avisa los choques, aparece en la agenda y se puede quitar", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    await ana.post("/panel/api/shops/filo/appointments").send({
      barberId: "carlos",
      serviceId: "corte",
      start: `${PROX}T10:00:00-05:00`,
      clientName: "Cliente afectado",
      clientPhone: "3001234567",
    });

    const res = await ana
      .post(`${B}/carlos/time-off`)
      .send({ start: `${PROX}T09:00:00-05:00`, end: `${PROX}T13:00:00-05:00`, reason: "Cita médica" });
    expect(res.status).toBe(201);
    const cambio = ScheduleChangeResponse.parse(res.body);
    expect(cambio.conflicts.map((c) => c.clientName)).toEqual(["Cliente afectado"]);
    const ausencia = cambio.barber.timeOff[0]!;
    expect(ausencia.reason).toBe("Cita médica");

    const agenda = AgendaResponse.parse((await ana.get(`/panel/api/shops/filo/agenda?from=${PROX}&to=${PROX}`)).body);
    expect(agenda.timeOff.map((t) => t.id)).toEqual([ausencia.id]);
    expect(agenda.barbers.find((b) => b.id === "carlos")!.hours.length).toBeGreaterThan(0);

    // Fin antes del inicio: 400.
    expect((await ana.post(`${B}/carlos/time-off`).send({ start: `${PROX}T13:00:00-05:00`, end: `${PROX}T09:00:00-05:00` })).status).toBe(400);

    // El dueño de Norte no puede borrarla.
    const beto = await miembro("beto@norte.com", NORTE);
    expect((await beto.delete(`${B}/carlos/time-off/${ausencia.id}`)).status).toBe(404);

    const borrada = await ana.delete(`${B}/carlos/time-off/${ausencia.id}`);
    expect(borrada.status).toBe(200);
    expect(borrada.body.timeOff).toEqual([]);
    expect((await ana.delete(`${B}/carlos/time-off/${ausencia.id}`)).status).toBe(404);
  });
});
