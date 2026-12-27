// Fase 3 del plan SaaS: API de la agenda del panel. El dueño de Filo administra Filo;
// el dueño de Norte no puede ver ni tocar nada de Filo (y al revés).

import request from "supertest";
import { createApp } from "../src/api/app";
import { AgendaResponse, PanelAppointment } from "../src/api/contract";
import { findAppointment, insertAppointment, pool, resetDb } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { filoShopId, seedBarber, seedService } from "./setup/shop";

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const PASSWORD = "clave-del-panel-1";

let FILO: string;
let NORTE: string;
let hash: string;

/** Próximo martes (Filo abre de martes a sábado y Carlos trabaja ese día). */
function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}
const MARTES = proximoMartes();
const MIERCOLES = new Date(Date.parse(`${MARTES}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Crea un dueño de la barbería y devuelve un navegador con su sesión abierta. */
async function dueño(email: string, shopId: string) {
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Dueño', $2) RETURNING id`, [email, hash]);
  await pool.query(`INSERT INTO shop_members (shop_id, owner_id, role) VALUES ($1, $2, 'owner')`, [shopId, rows[0]!.id]);
  const agent = request.agent(app);
  expect((await agent.post("/auth/login").send({ email, password: PASSWORD })).status).toBe(200);
  return agent;
}

const cita = (overrides: Record<string, unknown> = {}) => ({
  barberId: "carlos",
  serviceId: "corte",
  start: `${MARTES}T10:00:00-05:00`,
  clientName: "Cliente que llamó",
  clientPhone: "3001234567",
  ...overrides,
});

beforeAll(async () => {
  FILO = await filoShopId();
  hash = await hashPassword(PASSWORD); // una vez: scrypt es lento a propósito
});
beforeEach(async () => {
  await resetDb();
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO shops (slug, name) VALUES ('norte', 'Barbería Norte') RETURNING id`);
  NORTE = rows[0]!.id;
  await seedBarber(NORTE, "carlos", "Carlos Norte");
  await seedService(NORTE, "corte", "Corte Norte", 30, 1);
});

describe("acceso", () => {
  test("sin sesión: 401; la barbería de otro dueño: 404", async () => {
    expect((await request(app).get(`/panel/api/shops/filo/agenda?from=${MARTES}&to=${MARTES}`)).status).toBe(401);
    const beto = await dueño("beto@example.invalid", NORTE);
    expect((await beto.get(`/panel/api/shops/filo/agenda?from=${MARTES}&to=${MARTES}`)).status).toBe(404);
    expect((await beto.post("/panel/api/shops/filo/appointments").send(cita())).status).toBe(404);
  });
});

describe("agenda", () => {
  test("trae barberos, servicios, horario y solo las citas del rango y de MI barbería", async () => {
    const ana = await dueño("ana@example.invalid", FILO);
    await ana.post("/panel/api/shops/filo/appointments").send(cita());
    await ana.post("/panel/api/shops/filo/appointments").send(cita({ start: `${MIERCOLES}T11:00:00-05:00` }));
    const beto = await dueño("beto@example.invalid", NORTE);
    await beto.post("/panel/api/shops/norte/appointments").send(cita());

    const res = await ana.get(`/panel/api/shops/filo/agenda?from=${MARTES}&to=${MARTES}`);
    expect(res.status).toBe(200);
    const agenda = AgendaResponse.parse(res.body); // cumple el contrato
    expect(agenda.barbers.map((b) => b.name)).toEqual(["Andrés", "Carlos", "Luis"]);
    expect(agenda.services).toHaveLength(3);
    expect(agenda.businessHours).toMatchObject({ open: "09:00", close: "19:00" });
    expect(agenda.appointments).toEqual([
      expect.objectContaining({ id: "A001", clientId: expect.any(String), barberId: "carlos", barberName: "Carlos", clientName: "Cliente que llamó", status: "booked" }),
    ]);

    const semana = await ana.get(`/panel/api/shops/filo/agenda?from=${MARTES}&to=${MIERCOLES}`);
    expect(semana.body.appointments.map((a: { id: string }) => a.id)).toEqual(["A001", "A002"]);
  });

  test("rango inválido o de más de 31 días: 400", async () => {
    const ana = await dueño("ana@example.invalid", FILO);
    expect((await ana.get(`/panel/api/shops/filo/agenda?from=${MIERCOLES}&to=${MARTES}`)).status).toBe(400);
    expect((await ana.get(`/panel/api/shops/filo/agenda?from=2026-01-01&to=2026-03-01`)).status).toBe(400);
    expect((await ana.get(`/panel/api/shops/filo/agenda`)).status).toBe(400);
  });
});

describe("crear cita desde el panel", () => {
  test("201 con la cita; ocupa el horario (las mismas reglas que una reserva del cliente)", async () => {
    const ana = await dueño("ana@example.invalid", FILO);
    const res = await ana.post("/panel/api/shops/filo/appointments").send(cita());
    expect(res.status).toBe(201);
    const created = PanelAppointment.parse(res.body);
    expect(created).toMatchObject({ id: "A001", serviceName: "Corte", end: `${MARTES}T10:30:00-05:00` });
    const client = await pool.query("SELECT id FROM clients WHERE shop_id = $1 AND phone = $2", [FILO, created.clientPhone]);
    expect(created.clientId).toBe(client.rows[0].id);

    const slots = await ana.get(`/panel/api/shops/filo/slots?barberId=carlos&serviceId=corte&date=${MARTES}`);
    expect(slots.body.slots).not.toContain(`${MARTES}T10:00:00-05:00`);

    const cruce = await ana.post("/panel/api/shops/filo/appointments").send(cita({ start: `${MARTES}T10:10:00-05:00` }));
    expect(cruce.status).toBe(409);
    const pasado = await ana.post("/panel/api/shops/filo/appointments").send(cita({ start: "2020-01-07T10:00:00-05:00" }));
    expect(pasado.status).toBe(422);
  });
});

describe("cancelar y 'no vino'", () => {
  test("cancelar: queda cancelada; otra vez da 409", async () => {
    const ana = await dueño("ana@example.invalid", FILO);
    await ana.post("/panel/api/shops/filo/appointments").send(cita());
    const res = await ana.post("/panel/api/shops/filo/appointments/A001/cancel");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("cancelled");
    expect((await ana.post("/panel/api/shops/filo/appointments/A001/cancel")).status).toBe(409);
  });

  test("'no vino' antes de la hora: 422; después de la hora: queda no_show", async () => {
    const ana = await dueño("ana@example.invalid", FILO);
    await ana.post("/panel/api/shops/filo/appointments").send(cita());
    const temprano = await ana.post("/panel/api/shops/filo/appointments/A001/no-show");
    expect(temprano.status).toBe(422);
    expect(temprano.body.error).toBe("NOT_STARTED");

    // Una cita de ayer (se inserta directo: la API no deja reservar en el pasado).
    const ayer = new Date(Date.now() - 86_400_000);
    const pasada = await insertAppointment({
      shopId: FILO, barberId: "andres", serviceId: "barba", clientName: "No llegó", clientPhone: "3009998877",
      start: ayer, end: new Date(ayer.getTime() + 20 * 60_000),
    });
    const res = await ana.post(`/panel/api/shops/filo/appointments/${pasada.id}/no-show`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("no_show");
    // Una cita cerrada ya no se cancela.
    const cancelar = await ana.post(`/panel/api/shops/filo/appointments/${pasada.id}/cancel`);
    expect(cancelar.status).toBe(409);
    expect(cancelar.body.message).toContain("no vino");
  });

  test("el dueño de Norte no puede cancelar la A001 de Filo (aunque Norte no tenga A001)", async () => {
    const ana = await dueño("ana@example.invalid", FILO);
    await ana.post("/panel/api/shops/filo/appointments").send(cita());
    const beto = await dueño("beto@example.invalid", NORTE);
    expect((await beto.post("/panel/api/shops/norte/appointments/A001/cancel")).status).toBe(404);
    expect((await beto.post("/panel/api/shops/filo/appointments/A001/cancel")).status).toBe(404);
    expect((await findAppointment(FILO, "A001"))?.status).toBe("booked");
  });
});
