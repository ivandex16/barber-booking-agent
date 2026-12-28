// A1: sesiones de reserva con token (el enlace que manda el bot de WhatsApp).

import pg from "pg";
import { TEST_DATABASE_URL } from "./setup/test-db-url";
import request from "supertest";
import { createApp } from "../src/api/app";
import { AppointmentResponse, SessionResponse } from "../src/api/contract";
import { reservarCita } from "../src/api/booking.service";
import { countAppointments, pool, resetDb, withShop } from "../src/api/db";
import { crearSesion, FALLBACK_CLIENT_NAME, leerSesion, reservarConSesion, SESSION_TTL_MIN } from "../src/api/sessions.service";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { filoShopId } from "./setup/shop";

let SHOP: string; // la barbería de la demo ('filo')
beforeAll(async () => {
  SHOP = await filoShopId();
});

const app = createApp();

function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}
const MARTES = proximoMartes();
const PHONE = "3001234567";
const NO_EXISTE = "z".repeat(43);

const cuerpo = (hora = "10:00") => ({ barberId: "carlos", serviceId: "corte", start: `${MARTES}T${hora}:00-05:00` });
const sesion = (clientName: string | null = "Andrés") => crearSesion(SHOP, { clientPhone: PHONE, clientName });
/** Una sesión creada hace 31 min: ya venció. */
const sesionVencida = () =>
  crearSesion(SHOP, { clientPhone: PHONE, clientName: "Andrés" }, new Date(Date.now() - (SESSION_TTL_MIN + 1) * 60_000));

beforeEach(() => resetDb());

describe("crearSesion", () => {
  test("la base sigue rechazando sesiones sin celular", async () => {
    await expect(pool.query(
      "INSERT INTO booking_sessions (shop_id, token, expires_at) VALUES ($1, $2, now() + interval '30 minutes')",
      [SHOP, NO_EXISTE],
    )).rejects.toMatchObject({ code: "23502", column: "client_phone" });
  });

  test("token de 43 caracteres base64url que vence en 30 min", async () => {
    const now = new Date();
    const { token, expiresAt } = await crearSesion(SHOP, { clientPhone: PHONE }, now);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt.getTime() - now.getTime()).toBe(SESSION_TTL_MIN * 60_000);
  });

  test("dos sesiones nunca tienen el mismo token", async () => {
    const tokens = await Promise.all(Array.from({ length: 20 }, () => sesion()));
    expect(new Set(tokens.map((t) => t.token)).size).toBe(20);
  });

  test.each([
    ["  Andrés   Pérez ", "Andrés Pérez"],
    ["A", null],
    ["   ", null],
    [null, null],
  ])("limpia el nombre del perfil de WhatsApp: %j -> %j", async (entrada, esperado) => {
    const { token } = await sesion(entrada);
    const leida = await leerSesion(token);
    expect(leida.ok && leida.data.clientName).toBe(esperado);
  });
});

describe("GET /sessions/:token", () => {
  test("200 con el nombre del cliente (sin teléfono)", async () => {
    const { token } = await sesion();
    const res = await request(app).get(`/sessions/${token}`);
    expect(res.status).toBe(200);
    expect(SessionResponse.parse(res.body).clientName).toBe("Andrés");
    expect(JSON.stringify(res.body)).not.toContain(PHONE);
  });

  test.each([
    ["token con formato inválido", () => "abc", 400, "invalid_arguments"],
    ["token que no existe", async () => NO_EXISTE, 404, "SESSION_NOT_FOUND"],
    ["sesión vencida", async () => (await sesionVencida()).token, 410, "SESSION_EXPIRED"],
  ])("%s -> %i", async (_caso, getToken, status, error) => {
    const res = await request(app).get(`/sessions/${await getToken()}`);
    expect(res.status).toBe(status);
    expect(res.body.error).toBe(error);
  });
});

describe("POST /sessions/:token/appointments", () => {
  test("201: reserva con el teléfono y nombre de la sesión y la marca como usada", async () => {
    const { token } = await sesion();
    const res = await request(app).post(`/sessions/${token}/appointments`).send(cuerpo());
    expect(res.status).toBe(201);
    const cita = AppointmentResponse.parse(res.body);
    expect(cita).toMatchObject({ clientPhone: PHONE, clientName: "Andrés", barber: "Carlos" });

    const { rows } = await pool.query(`SELECT appointment_id, used_at FROM booking_sessions WHERE token = $1`, [token]);
    expect(rows[0].appointment_id).toBe(cita.id);
    expect(rows[0].used_at).not.toBeNull();
  });

  test("la web rechaza walkIn y la sesión conserva sus datos para reservar", async () => {
    const { token } = await sesion();
    const url = `/sessions/${token}/appointments`;
    await request(app).post(url).send({ ...cuerpo(), walkIn: true }).expect(400);
    const res = await request(app).post(url).send(cuerpo()).expect(201);
    expect(AppointmentResponse.parse(res.body)).toMatchObject({ clientPhone: PHONE, clientName: "Andrés" });
  });

  test("ignora teléfono y nombre si la web los manda", async () => {
    const { token } = await sesion();
    const res = await request(app)
      .post(`/sessions/${token}/appointments`)
      .send({ ...cuerpo(), clientPhone: "3009999999", clientName: "Intruso" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ clientPhone: PHONE, clientName: "Andrés" });
  });

  test("sin nombre en la sesión usa el nombre por defecto", async () => {
    const { token } = await sesion(null);
    const res = await request(app).post(`/sessions/${token}/appointments`).send(cuerpo());
    expect(res.body.clientName).toBe(FALLBACK_CLIENT_NAME);
  });

  test("el mismo enlace no sirve dos veces -> 410 SESSION_USED", async () => {
    const { token } = await sesion();
    await request(app).post(`/sessions/${token}/appointments`).send(cuerpo("10:00"));
    const res = await request(app).post(`/sessions/${token}/appointments`).send(cuerpo("11:00"));
    expect(res.status).toBe(410);
    expect(res.body.error).toBe("SESSION_USED");
    expect(await countAppointments()).toBe(1);

    const get = await request(app).get(`/sessions/${token}`);
    expect(get.body.error).toBe("SESSION_USED");
  });

  test("hora ocupada -> 409 y la sesión NO se gasta: puede elegir otra hora", async () => {
    const otro = await crearSesion(SHOP, { clientPhone: "3007654321", clientName: "Otro" });
    await request(app).post(`/sessions/${otro.token}/appointments`).send(cuerpo("10:00"));

    const { token } = await sesion();
    const ocupada = await request(app).post(`/sessions/${token}/appointments`).send(cuerpo("10:00"));
    expect(ocupada.status).toBe(409);
    expect(ocupada.body.error).toBe("CONFLICT");

    const otraHora = await request(app).post(`/sessions/${token}/appointments`).send(cuerpo("10:30"));
    expect(otraHora.status).toBe(201);
  });

  test("si falla marcar el enlace como usado, la cita tampoco queda guardada (todo o nada)", async () => {
    const { token } = await sesion();
    // Simula una falla justo en el UPDATE used_at (lo último que hace reservarConSesion).
    // Crear un disparador es cosa del dueño, no de api_user (SEC-04).
    const owner = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 1 });
    await owner.query(`
      CREATE FUNCTION falla_used_at() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'falla simulada al marcar la sesión'; END $$;
      CREATE TRIGGER falla_used_at BEFORE UPDATE OF used_at ON booking_sessions
        FOR EACH ROW EXECUTE FUNCTION falla_used_at();`);
    try {
      await expect(reservarConSesion(token, cuerpo("10:00"))).rejects.toThrow("falla simulada");
    } finally {
      await owner.query(`DROP TRIGGER falla_used_at ON booking_sessions; DROP FUNCTION falla_used_at();`);
      await owner.end();
    }
    // Ni cita ni enlace gastado: antes la cita quedaba guardada y el enlace seguía sirviendo.
    expect(await countAppointments()).toBe(0);
    const { rows } = await pool.query(`SELECT used_at, appointment_id FROM booking_sessions WHERE token = $1`, [token]);
    expect(rows[0]).toEqual({ used_at: null, appointment_id: null });

    // El mismo enlace sigue sirviendo y ahora sí reserva (una sola cita).
    const ok = await request(app).post(`/sessions/${token}/appointments`).send(cuerpo("10:00"));
    expect(ok.status).toBe(201);
    expect(await countAppointments()).toBe(1);
  });

  test("reservarCita con la transacción de otro: un cruce no la deja abortada (SAVEPOINT) y sin client confirma sola", async () => {
    // Sin client (agente de WhatsApp, MCP): la cita se confirma sola, como antes.
    const sola = await reservarCita(SHOP, { ...cuerpo("09:00"), clientName: "Sin tx", clientPhone: PHONE });
    expect(sola.ok).toBe(true);
    expect(await countAppointments()).toBe(1);

    const resultado = await withShop(SHOP, async (tx) => {
      // Una cita insertada en ESTA transacción (aún sin confirmar): la revisión de cruces, que corre
      // en otra conexión, no la ve, así que el choque lo detecta Postgres (EXCLUDE) en el INSERT.
      const primera = await reservarCita(SHOP, { ...cuerpo("11:00"), clientName: "Ana", clientPhone: PHONE }, new Date(), tx);
      const choque = await reservarCita(SHOP, { ...cuerpo("11:00"), clientName: "Beto", clientPhone: "3009998877" }, new Date(), tx);
      // La transacción sigue viva después del error: se puede seguir consultando.
      const { rows } = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM appointments`);
      return { primera, choque, n: rows[0]!.n };
    });
    expect(resultado.primera.ok).toBe(true);
    expect(resultado.choque).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(resultado.n).toBe(2);
    expect(await countAppointments()).toBe(2); // la de las 9:00 y la de Ana; la de Beto no
  });

  test("doble clic: dos POST a la vez con el mismo token crean UNA sola cita", async () => {
    const { token } = await sesion();
    const [a, b] = await Promise.all([
      request(app).post(`/sessions/${token}/appointments`).send(cuerpo("10:00")),
      request(app).post(`/sessions/${token}/appointments`).send(cuerpo("11:00")),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 410]);
    expect(await countAppointments()).toBe(1);
  });

  test.each([
    ["sesión vencida", async () => (await sesionVencida()).token, cuerpo(), 410, "SESSION_EXPIRED"],
    ["token que no existe", async () => NO_EXISTE, cuerpo(), 404, "SESSION_NOT_FOUND"],
    ["body sin hora", async () => (await sesion()).token, { barberId: "carlos", serviceId: "corte" }, 400, "invalid_arguments"],
  ])("%s -> %i y no crea cita", async (_caso, getToken, body, status, error) => {
    const res = await request(app).post(`/sessions/${await getToken()}/appointments`).send(body);
    expect(res.status).toBe(status);
    expect(res.body.error).toBe(error);
    expect(await countAppointments()).toBe(0);
  });
});
