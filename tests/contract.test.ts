// Fase 0: la API cumple el contrato de src/api/contract.ts.
// Si una respuesta real no pasa .parse(), la web (que usa esos tipos) se rompería al integrar.

import request from "supertest";
import { createApp } from "../src/api/app";
import type { AppointmentView } from "../src/api/booking.service";
import {
  AppointmentResponse,
  CatalogResponse,
  SessionBookingBody,
  SessionToken,
  SlotsResponse,
} from "../src/api/contract";
import { pool, resetDb } from "../src/api/db";
import { todayInBogota, weekdayOf } from "../src/api/time";

const app = createApp();

function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}
const MARTES = proximoMartes();
const TOKEN = "a".repeat(43);

beforeEach(() => resetDb());

// Chequeo en tiempo de compilación: lo que devuelve el servicio debe caber en el contrato.
// Si alguien cambia AppointmentView y no el contrato (o al revés), `npm run typecheck` falla.
const _appointmentCabeEnContrato = (v: AppointmentView): AppointmentResponse => v;
void _appointmentCabeEnContrato;

describe("GET /catalog", () => {
  test("cumple CatalogResponse y trae los datos visuales", async () => {
    const res = await request(app).get("/catalog");
    expect(res.status).toBe(200);
    const catalog = CatalogResponse.parse(res.body);

    expect(catalog.businessHours).toEqual({ days: [2, 3, 4, 5, 6], open: "09:00", close: "19:00", slotStepMin: 10 });
    expect(catalog.barbers).toHaveLength(3);
    expect(catalog.services).toHaveLength(3);
    expect(catalog.barbers.find((b) => b.id === "carlos")).toMatchObject({
      specialty: "Fades y color",
      photoUrl: "/img/barbers/carlos.webp",
    });
  });

  test("GET /barbers (lo que ve el agente): sin fotos ni descripciones; desde la fase 4 trae el horario en texto", async () => {
    const res = await request(app).get("/barbers");
    expect(Object.keys(res.body.barberos[0]).sort()).toEqual(["diasDeTrabajo", "horario", "id", "nombre", "servicios"]);
    expect(res.body.barberos.find((b: { id: string }) => b.id === "carlos").horario).toBe("martes a sábado de 9:00 a 19:00");
    expect(Object.keys(res.body.servicios[0]).sort()).toEqual(["duracionMin", "id", "nombre", "precioCOP"]);
  });
});

describe("respuestas existentes que la web va a usar", () => {
  test("GET /slots cumple SlotsResponse", async () => {
    const res = await request(app).get("/slots").query({ barberId: "carlos", serviceId: "corte", date: MARTES });
    expect(res.status).toBe(200);
    const slots = SlotsResponse.parse(res.body);
    expect(slots.slots[0]).toBe(`${MARTES}T09:00:00-05:00`);
  });

  test("POST /appointments responde con la forma de AppointmentResponse", async () => {
    const res = await request(app).post("/appointments").send({
      barberId: "carlos",
      serviceId: "corte",
      start: `${MARTES}T10:00:00-05:00`,
      clientName: "Cliente Demo",
      clientPhone: "3001234567",
    });
    expect(res.status).toBe(201);
    expect(AppointmentResponse.parse(res.body).id).toBe("A001");
  });
});

describe("esquemas de entrada del contrato", () => {
  test.each([
    ["token de 43 caracteres base64url", TOKEN, true],
    ["token corto", "abc", false],
    ["token con caracteres no permitidos", "+".repeat(43), false],
  ])("SessionToken: %s", (_caso, token, valido) => {
    expect(SessionToken.safeParse(token).success).toBe(valido);
  });

  test("SessionBookingBody no acepta teléfono ni nombre: salen de la sesión", () => {
    const parsed = SessionBookingBody.parse({
      barberId: "carlos",
      serviceId: "corte",
      start: `${MARTES}T10:00:00-05:00`,
      clientPhone: "3001234567",
      clientName: "Intruso",
    });
    expect(parsed).toEqual({ barberId: "carlos", serviceId: "corte", start: `${MARTES}T10:00:00-05:00` });
  });
});

describe("restricciones de las tablas nuevas (03-whatsapp.sql)", () => {
  const insertSession = (overrides: Record<string, unknown> = {}) => {
    const s = {
      token: TOKEN,
      client_phone: "3001234567",
      expires_at: new Date(Date.now() + 30 * 60_000),
      used_at: null,
      ...overrides,
    };
    // Desde db/04-shops.sql cada sesión es de una barbería: la de la demo ('filo').
    return pool.query(
      `INSERT INTO booking_sessions (token, shop_id, client_phone, expires_at, used_at)
       VALUES ($1, (SELECT id FROM shops WHERE slug = 'filo'), $2, $3, $4)`,
      [s.token, s.client_phone, s.expires_at, s.used_at],
    );
  };

  test("una sesión válida se guarda", async () => {
    await expect(insertSession()).resolves.toBeDefined();
  });

  test.each([
    ["token con formato inválido", { token: "corto" }],
    ["teléfono con prefijo 57", { client_phone: "573001234567" }],
    ["vence antes de crearse", { expires_at: new Date(Date.now() - 60_000) }],
    ["marcada usada sin cita", { used_at: new Date() }],
  ])("Postgres rechaza: %s", async (_caso, overrides) => {
    await expect(insertSession(overrides)).rejects.toMatchObject({ code: "23514" }); // check_violation
  });

  test("whatsapp_inbound ignora un wamid repetido", async () => {
    const insert = () =>
      pool.query(
        `INSERT INTO whatsapp_inbound (wamid, from_phone) VALUES ('wamid.X', '573001234567') ON CONFLICT DO NOTHING`,
      );
    expect((await insert()).rowCount).toBe(1);
    expect((await insert()).rowCount).toBe(0);
  });

  test("resetDb también limpia las tablas nuevas", async () => {
    await insertSession();
    await resetDb();
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM booking_sessions`);
    expect(rows[0].n).toBe(0);
  });
});
