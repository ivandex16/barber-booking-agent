// Pruebas de la API HTTP con supertest: hace peticiones reales a la app de Express,
// sin abrir un puerto, contra la base barberia_test.

import request from "supertest";
import { createApp } from "../src/api/app";
import { reservarCita } from "../src/api/booking.service";
import { filoShopId } from "./setup/shop";
import { pool, resetDb } from "../src/api/db";
import { todayInBogota, weekdayOf } from "../src/api/time";

const app = createApp();

// La API usa la hora real (no podemos pasarle "now"), así que buscamos el próximo martes de verdad.
function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}
const MARTES = proximoMartes();

/** Body de una reserva válida. Solo pasas lo que cambia. */
function reserva(overrides: Record<string, unknown> = {}) {
  return {
    barberId: "carlos",
    serviceId: "corte",
    start: `${MARTES}T10:00:00-05:00`,
    clientName: "Cliente Demo",
    clientPhone: "3001234567",
    ...overrides,
  };
}

beforeEach(() => resetDb());

describe("lectura", () => {
  test("GET /health -> 200 cuando Postgres responde", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  test("GET /slots con fecha inválida -> 400 sin llegar al servicio", async () => {
    const res = await request(app)
      .get("/slots")
      .query({ barberId: "carlos", serviceId: "corte", date: "mañana" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_arguments");
  });

  test("ruta que no existe -> 404 en JSON", async () => {
    const res = await request(app).get("/no-existe");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("NOT_FOUND");
  });
});

// SEC-01: estas rutas eran públicas y sin sesión (cualquiera cancelaba A001 o listaba las citas de un celular).
// Ya no existen: reservar solo se hace con el enlace de sesión o desde el panel (con login).
describe("rutas públicas de citas (SEC-01): ya no existen", () => {
  const crear = async () => {
    const r = await reservarCita(await filoShopId(), reserva() as Parameters<typeof reservarCita>[1]);
    if (!r.ok) throw new Error(r.message);
    return r.data;
  };

  test("POST /appointments anónimo -> 404 y no crea ninguna cita", async () => {
    const res = await request(app).post("/appointments").send(reserva());
    expect(res.status).toBe(404);
    const lista = await request(app).get("/appointments").query({ clientPhone: "3001234567" });
    expect(lista.status).toBe(404);
    expect(JSON.stringify(lista.body)).not.toContain("Cliente Demo");
  });

  test("GET /appointments?clientPhone=... anónimo -> 404 sin datos del cliente", async () => {
    await crear();
    const res = await request(app).get("/appointments").query({ clientPhone: "3001234567" });
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toMatch(/Cliente Demo|3001234567/);
  });

  test("POST /appointments/A001/cancel anónimo -> 404 y la cita sigue activa", async () => {
    const cita = await crear();
    for (const url of ["/appointments/A001/cancel", `/appointments/${cita.id}/cancel?shop=filo`]) {
      expect((await request(app).post(url)).status).toBe(404);
    }
    const { rows } = await pool.query(`SELECT status FROM appointments WHERE id = $1`, [cita.id]);
    expect(rows[0].status).toBe("booked");
  });

  test("GET /barbers (vista del agente) ya no es pública", async () => {
    expect((await request(app).get("/barbers")).status).toBe(404);
  });
});
