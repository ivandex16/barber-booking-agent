// Pruebas de las reglas de negocio (src/api/booking.service.ts).
// Sin Gemini: llamamos las funciones directamente, como lo haría el agente.

import {
  cancelarCita,
  hayCruce,
  listarHorarios,
  reservarCita,
} from "../src/api/booking.service";
import { insertAppointment, resetDb, setAppointmentStatus } from "../src/api/db";
import { filoShopId } from "./setup/shop";

let SHOP: string; // la barbería de la demo ('filo')
beforeAll(async () => {
  SHOP = await filoShopId();
});

// "Ahora" fijo: lunes 30 de noviembre de 2026, mediodía en Bogotá.
// Así las pruebas dan lo mismo hoy, mañana o dentro de un año.
const NOW = new Date("2026-11-30T12:00:00-05:00");
const MARTES = "2026-12-01"; // la barbería abre; trabajan Carlos y Andrés

/** Arma los datos de una reserva. Solo pasas lo que cambia en cada prueba. */
function reserva(overrides: Partial<Parameters<typeof reservarCita>[1]> = {}) {
  return {
    barberId: "carlos",
    serviceId: "corte", // 30 minutos
    start: `${MARTES}T10:00:00-05:00`,
    clientName: "Cliente Demo",
    clientPhone: "3001234567",
    ...overrides,
  };
}

// Cada prueba empieza sin citas y con el id en A001 (TRUNCATE en Postgres).
beforeEach(() => resetDb());

describe("reservarCita", () => {
  test("reserva válida: devuelve la cita con id A001 y la hora de fin calculada", async () => {
    const res = await reservarCita(SHOP, reserva(), NOW);

    expect(res.ok).toBe(true);
    if (!res.ok) return; // le dice a TypeScript que de aquí en adelante res.data existe
    expect(res.data.id).toBe("A001");
    expect(res.data.end).toBe(`${MARTES}T10:30:00-05:00`); // corte = 30 min
  });

  test("regla 1: a las 8:00 la barbería está cerrada -> OUTSIDE_HOURS", async () => {
    const res = await reservarCita(SHOP, 
      reserva({ start: `${MARTES}T08:00:00-05:00` }),
      NOW,
    );

    expect(res).toMatchObject({ ok: false, code: "OUTSIDE_HOURS" });
  });

  test("regla 3: una hora que ya pasó -> IN_PAST", async () => {
    const despues = new Date(`${MARTES}T15:00:00-05:00`); // "ahora" es el martes a las 3 pm
    const res = await reservarCita(SHOP, 
      reserva({ start: `${MARTES}T10:00:00-05:00` }),
      despues,
    );

    expect(res).toMatchObject({ ok: false, code: "IN_PAST" });
  });
});

// ---------------------------------------------------------------------------
// REGLA 2: NO CRUZAR CITAS (las escribes tú)
// Cambia cada test.todo('...') por test('...', () => { ... }).
// Pista: reserva la primera cita con await reservarCita(reserva(), NOW) y luego prueba la segunda.
// Para cancelar usa await cancelarCita({ appointmentId: 'A001' }).
// ---------------------------------------------------------------------------
describe("regla 2: no cruzar citas", () => {
  test("10:00-10:30 y luego 10:30-11:00 con el mismo barbero: las dos se reservan", async () => {
    const first = await reservarCita(SHOP, reserva(), NOW);
    const second = await reservarCita(SHOP, 
      reserva({ start: `${MARTES}T10:30:00-05:00` }),
      NOW,
    );
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
  });

  test("10:30-11:00 y luego 10:00-10:30 con el mismo barbero: las dos se reservan", async () => {
    const first = await reservarCita(SHOP, 
      reserva({ start: `${MARTES}T10:30:00-05:00` }),
      NOW,
    );
    const second = await reservarCita(SHOP, reserva(), NOW);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
  });

  test("10:00-10:30 y luego 10:20 con el mismo barbero: la segunda da CONFLICT", async () => {
    const first = await reservarCita(SHOP, reserva(), NOW);
    const second = await reservarCita(SHOP, 
      reserva({ start: `${MARTES}T10:20:00-05:00` }),
      NOW,
    );

    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false, code: "CONFLICT" });
  });
  test("Carlos a las 10:00 y Andrés a las 10:00: las dos se reservan", async () => {
    const resCarlos = await reservarCita(SHOP, reserva(), NOW);
    const resAndres = await reservarCita(SHOP, reserva({ barberId: "andres" }), NOW);
    expect(resCarlos.ok).toBe(true);
    expect(resAndres.ok).toBe(true);
  });

  test("si se cancela la cita de las 10:00, otra persona puede reservar a las 10:00", async () => {
    const res = await reservarCita(SHOP, reserva(), NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const cancelAppointment = await cancelarCita(SHOP, { appointmentId: res.data.id });
    expect(cancelAppointment.ok).toBe(true);
    if (!cancelAppointment.ok) return;

    const reBooking = await reservarCita(SHOP, reserva(), NOW);
    expect(reBooking.ok).toBe(true);
  });
  test("listarHorarios ya no ofrece las 10:00 después de reservarla", async () => {
    const res = await reservarCita(SHOP, reserva(), NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const listScheduler = await listarHorarios(SHOP, 
      {
        barberId: "carlos",
        serviceId: "corte",
        date: MARTES,
      },
      NOW,
    );

    expect(listScheduler.ok).toBe(true);
    if (!listScheduler.ok) return;
    const list = listScheduler.data.slots;

    expect(list).not.toContain(`${MARTES}T10:00:00-05:00`);
  });
});

// ---------------------------------------------------------------------------
// Dos reservas al MISMO tiempo (carrera). reservarCita primero pregunta (hayCruce) y luego inserta:
// si las dos preguntan antes de que alguna inserte, las dos ven "libre" y las dos se guardan.
// La defensa final es una restricción EXCLUDE en Postgres (db/02-no-overlap.sql).
// ---------------------------------------------------------------------------
describe("reservas simultáneas", () => {
  const cita = () => ({
    shopId: SHOP,
    barberId: "carlos",
    serviceId: "corte",
    clientName: "Cliente Demo",
    clientPhone: "3001234567",
    start: new Date(`${MARTES}T10:00:00-05:00`),
    end: new Date(`${MARTES}T10:30:00-05:00`),
  });

  test("Postgres rechaza una cita cruzada aunque el código no la revise (error 23P01)", async () => {
    // insertAppointment no llama a hayCruce: simula que las dos reservas pasaron la revisión a la vez.
    await insertAppointment(cita());
    await expect(
      insertAppointment({ ...cita(), start: new Date(`${MARTES}T10:20:00-05:00`), end: new Date(`${MARTES}T10:50:00-05:00`) }),
    ).rejects.toMatchObject({ code: "23P01" });
  });

  test("las canceladas no cuentan para la restricción", async () => {
    const first = await insertAppointment(cita());
    await setAppointmentStatus(SHOP, first.id, "cancelled");
    await expect(insertAppointment(cita())).resolves.toMatchObject({ status: "booked" });
  });

  test("dos reservas a la vez para el mismo barbero y hora: una se guarda y la otra da CONFLICT", async () => {
    const [a, b] = await Promise.all([
      reservarCita(SHOP, reserva({ clientName: "Ana" }), NOW),
      reservarCita(SHOP, reserva({ clientName: "Beto" }), NOW),
    ]);

    expect([a, b].filter((r) => r.ok)).toHaveLength(1);
    expect([a, b].find((r) => !r.ok)).toMatchObject({ ok: false, code: "CONFLICT" });
  });
});
