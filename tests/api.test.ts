// Pruebas de la API HTTP con supertest: hace peticiones reales a la app de Express,
// sin abrir un puerto, contra la base barberia_test.

import request from "supertest";
import { createApp } from "../src/api/app";
import { resetDb } from "../src/api/db";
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

  test("GET /barbers -> 200 con 3 barberos y 3 servicios", async () => {
    const res = await request(app).get("/barbers");
    expect(res.status).toBe(200);
    expect(res.body.barberos).toHaveLength(3);
    expect(res.body.servicios).toHaveLength(3);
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

describe("reservar", () => {
  test("POST /appointments válido -> 201 con la cita A001", async () => {
    const res = await request(app).post("/appointments").send(reserva());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: "A001", barber: "Carlos", status: "booked" });
  });

  test("POST /appointments con celular 12345 -> 400", async () => {
    const res = await request(app).post("/appointments").send(reserva({ clientPhone: "12345" }));
    expect(res.status).toBe(400);
    expect(res.body.details.fieldErrors.clientPhone).toBeDefined();
  });

  test("POST /appointments con JSON roto -> 400 INVALID_JSON", async () => {
    const res = await request(app)
      .post("/appointments")
      .set("Content-Type", "application/json")
      .send("{ esto no es json");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("INVALID_JSON");
  });

  // Estas dependen de httpStatusFor (src/api/http-errors.ts).
  test("misma hora con el mismo barbero dos veces -> la segunda da 409 CONFLICT", async () => {
    const first = await request(app).post("/appointments").send(reserva());
    const second = await request(app).post("/appointments").send(reserva({ clientName: "Otra Persona" }));

    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("CONFLICT");
  });

  test("reservar a las 8:00 (cerrado) -> 422 OUTSIDE_HOURS", async () => {
    const res = await request(app)
      .post("/appointments")
      .send(reserva({ start: `${MARTES}T08:00:00-05:00` }));

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("OUTSIDE_HOURS");
  });

  test("reservar en el pasado -> 422 IN_PAST", async () => {
    const res = await request(app)
      .post("/appointments")
      .send(reserva({ start: "2020-01-07T10:00:00-05:00" }));

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("IN_PAST");
  });
});

describe("cancelar y consultar", () => {
  test("GET /appointments?clientPhone=... -> lista las citas de ese celular", async () => {
    await request(app).post("/appointments").send(reserva());
    const res = await request(app).get("/appointments").query({ clientPhone: "3001234567" });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  test("cancelar A001 recién creada -> 200 y status cancelled", async () => {
    await request(app).post("/appointments").send(reserva());
    const res = await request(app).post("/appointments/A001/cancel");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: "A001", status: "cancelled" });
  });

  test("cancelar A999 (no existe) -> 404 NOT_FOUND", async () => {
    const res = await request(app).post("/appointments/A999/cancel");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("NOT_FOUND");
  });

  test("cancelar dos veces la misma cita -> la segunda da 409 ALREADY_CANCELLED", async () => {
    await request(app).post("/appointments").send(reserva());
    const first = await request(app).post("/appointments/A001/cancel");
    const second = await request(app).post("/appointments/A001/cancel");

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("ALREADY_CANCELLED");
  });

  test("cancelar con un id mal formado -> 400 sin llegar al servicio", async () => {
    const res = await request(app).post("/appointments/hola/cancel");

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_arguments");
  });
});
