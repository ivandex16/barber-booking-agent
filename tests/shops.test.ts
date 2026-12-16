// Fase 1 del plan SaaS: varias barberías en la misma base. Ninguna ve ni toca lo de otra.
// Se crea una segunda barbería, "Norte", con su PROPIO barbero 'carlos' y su servicio 'corte'
// (mismos ids que en Filo, a propósito: los ids son por barbería).

import request from "supertest";
import { createApp } from "../src/api/app";
import {
  cancelarCita,
  listarBarberosYServicios,
  listarHorarios,
  misCitas,
  reservarCita,
} from "../src/api/booking.service";
import { findAppointment, insertAppointment, pool, resetDb } from "../src/api/db";
import { crearSesion, reservarConSesion } from "../src/api/sessions.service";
import { findShopBySlug } from "../src/api/shops";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { filoShopId } from "./setup/shop";

const NOW = new Date("2026-11-30T12:00:00-05:00");
const MARTES = "2026-12-01";
const PHONE = "3001234567";

let FILO: string;
let NORTE: string;

async function crearNorte(): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO shops (slug, name) VALUES ('norte', 'Barbería Norte') RETURNING id`);
  const id = rows[0]!.id;
  await pool.query(`INSERT INTO barbers (shop_id, id, name, work_days) VALUES ($1, 'carlos', 'Carlos Norte', '{1,2,3,4,5}')`, [id]);
  await pool.query(`INSERT INTO services (shop_id, id, name, duration_min, price_cop) VALUES ($1, 'corte', 'Corte Norte', 40, 30000)`, [id]);
  return id;
}

const reserva = (clientName = "Cliente Demo") => ({
  barberId: "carlos",
  serviceId: "corte",
  start: `${MARTES}T10:00:00-05:00`,
  clientName,
  clientPhone: PHONE,
});

beforeAll(async () => {
  FILO = await filoShopId();
});
beforeEach(async () => {
  await resetDb();
  NORTE = await crearNorte();
});

describe("datos por barbería", () => {
  test("cada barbería lista solo sus barberos y servicios", async () => {
    const filo = await listarBarberosYServicios(FILO);
    const norte = await listarBarberosYServicios(NORTE);
    expect(filo.data.barberos.map((b) => b.nombre)).toEqual(["Andrés", "Carlos", "Luis"]);
    expect(norte.data.barberos.map((b) => b.nombre)).toEqual(["Carlos Norte"]);
    expect(norte.data.servicios).toEqual([{ id: "corte", nombre: "Corte Norte", duracionMin: 40, precioCOP: 30000 }]);
  });

  test("el mismo barbero 'carlos' a la misma hora en dos barberías: son dos personas, no hay cruce", async () => {
    const a = await reservarCita(FILO, reserva("Ana"), NOW);
    const b = await reservarCita(NORTE, reserva("Beto"), NOW);
    expect(a.ok && b.ok).toBe(true);
    // Cada barbería numera sus citas desde A001.
    expect(a.ok && a.data.id).toBe("A001");
    expect(b.ok && b.data.id).toBe("A001");
    // La duración sale del servicio de SU barbería (Norte: 40 min).
    expect(b.ok && b.data.end).toBe(`${MARTES}T10:40:00-05:00`);
  });

  test("un barbero que solo existe en Filo no sirve en Norte", async () => {
    const res = await reservarCita(NORTE, { ...reserva(), barberId: "andres" }, NOW);
    expect(res).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  test("los horarios de un barbero no dependen de las citas de otra barbería", async () => {
    await reservarCita(FILO, reserva(), NOW);
    const norte = await listarHorarios(NORTE, { barberId: "carlos", serviceId: "corte", date: MARTES }, NOW);
    expect(norte.ok && norte.data.slots).toContain(`${MARTES}T10:00:00-05:00`);
  });

  test("mis citas, buscar y cancelar: el mismo celular y el mismo id no cruzan de barbería", async () => {
    await reservarCita(FILO, reserva(), NOW);
    await reservarCita(NORTE, { ...reserva(), start: `${MARTES}T15:00:00-05:00` }, NOW);

    const enFilo = await misCitas(FILO, { clientPhone: PHONE });
    expect(enFilo.ok && enFilo.data.map((c) => c.barber)).toEqual(["Carlos"]);

    // Cancelar 'A001' en Norte cancela la de Norte, no la de Filo.
    const cancelada = await cancelarCita(NORTE, { appointmentId: "A001" });
    expect(cancelada.ok && cancelada.data.barber).toBe("Carlos Norte");
    expect((await findAppointment(FILO, "A001"))?.status).toBe("booked");
  });
});

describe("la base también lo impide", () => {
  test("una cita no puede apuntar al barbero de otra barbería (llave foránea con shop_id)", async () => {
    await expect(
      insertAppointment({
        shopId: NORTE,
        barberId: "andres", // existe en Filo, no en Norte
        serviceId: "corte",
        clientName: "Cliente Demo",
        clientPhone: PHONE,
        start: new Date(`${MARTES}T10:00:00-05:00`),
        end: new Date(`${MARTES}T10:30:00-05:00`),
      }),
    ).rejects.toMatchObject({ code: "23503" });
  });

  test("dos citas simultáneas en barberías distintas reciben cada una el siguiente número de SU barbería", async () => {
    const [a, b, c] = await Promise.all([
      reservarCita(FILO, reserva(), NOW),
      reservarCita(FILO, { ...reserva(), barberId: "andres" }, NOW),
      reservarCita(NORTE, reserva(), NOW),
    ]);
    const filoIds = [a, b].map((r) => r.ok && r.data.id).sort();
    expect(filoIds).toEqual(["A001", "A002"]);
    expect(c.ok && c.data.id).toBe("A001");
  });
});

describe("sesiones de reserva", () => {
  test("un enlace creado en Norte reserva en Norte", async () => {
    const { token } = await crearSesion(NORTE, { clientPhone: PHONE, clientName: "Beto" }, NOW);
    const res = await reservarConSesion(token, { barberId: "carlos", serviceId: "corte", start: `${MARTES}T10:00:00-05:00` }, NOW);
    expect(res.ok && res.data.barber).toBe("Carlos Norte");
    expect(await findAppointment(FILO, "A001")).toBeUndefined();
  });
});

describe("API: ?shop=<slug>", () => {
  const app = createApp();

  test("sin ?shop responde la barbería por defecto (filo)", async () => {
    const res = await request(app).get("/barbers");
    expect(res.status).toBe(200);
    expect(res.body.barberos).toHaveLength(3);
  });

  test("?shop=norte responde la de Norte", async () => {
    const res = await request(app).get("/catalog?shop=norte");
    expect(res.status).toBe(200);
    expect(res.body.barbers.map((b: { name: string }) => b.name)).toEqual(["Carlos Norte"]);
  });

  test("una barbería que no existe: 404 SHOP_NOT_FOUND", async () => {
    const res = await request(app).get("/barbers?shop=no-existe");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("SHOP_NOT_FOUND");
    expect((await request(app).get("/barbers?shop=Mal%20Slug")).status).toBe(404);
  });

  test("reservar con ?shop=norte guarda la cita en Norte", async () => {
    // La API usa la hora real: un martes futuro (Norte abre de lunes a viernes).
    let d = new Date(`${todayInBogota()}T12:00:00Z`);
    do d = new Date(d.getTime() + 86_400_000);
    while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
    const start = `${d.toISOString().slice(0, 10)}T10:00:00-05:00`;

    const res = await request(app).post("/appointments?shop=norte").send({ ...reserva(), start });
    expect(res.status).toBe(201);
    expect(res.body.barber).toBe("Carlos Norte");
    expect(await findAppointment(FILO, "A001")).toBeUndefined();
    expect(await findShopBySlug("norte")).toMatchObject({ name: "Barbería Norte" });
  });
});
