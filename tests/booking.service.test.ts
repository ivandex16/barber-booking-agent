// Pruebas de las reglas de negocio (src/api/booking.service.ts).
// Sin Gemini: llamamos las funciones directamente, como lo haría el agente.

import { cancelarCita, hayCruce, listarHorarios, reservarCita } from '../src/api/booking.service';
import { resetDb } from '../src/api/db';

// "Ahora" fijo: lunes 30 de noviembre de 2026, mediodía en Bogotá.
// Así las pruebas dan lo mismo hoy, mañana o dentro de un año.
const NOW = new Date('2026-11-30T12:00:00-05:00');
const MARTES = '2026-12-01'; // la barbería abre; trabajan Carlos y Andrés

/** Arma los datos de una reserva. Solo pasas lo que cambia en cada prueba. */
function reserva(overrides: Partial<Parameters<typeof reservarCita>[0]> = {}) {
  return {
    barberId: 'carlos',
    serviceId: 'corte', // 30 minutos
    start: `${MARTES}T10:00:00-05:00`,
    clientName: 'Cliente Demo',
    clientPhone: '3001234567',
    ...overrides,
  };
}

// Cada prueba empieza sin citas y con el id en A001.
beforeEach(() => resetDb());

describe('reservarCita', () => {
  test('reserva válida: devuelve la cita con id A001 y la hora de fin calculada', () => {
    const res = reservarCita(reserva(), NOW);

    expect(res.ok).toBe(true);
    if (!res.ok) return; // le dice a TypeScript que de aquí en adelante res.data existe
    expect(res.data.id).toBe('A001');
    expect(res.data.end).toBe(`${MARTES}T10:30:00-05:00`); // corte = 30 min
  });

  test('regla 1: a las 8:00 la barbería está cerrada -> OUTSIDE_HOURS', () => {
    const res = reservarCita(reserva({ start: `${MARTES}T08:00:00-05:00` }), NOW);

    expect(res).toMatchObject({ ok: false, code: 'OUTSIDE_HOURS' });
  });

  test('regla 3: una hora que ya pasó -> IN_PAST', () => {
    const despues = new Date(`${MARTES}T15:00:00-05:00`); // "ahora" es el martes a las 3 pm
    const res = reservarCita(reserva({ start: `${MARTES}T10:00:00-05:00` }), despues);

    expect(res).toMatchObject({ ok: false, code: 'IN_PAST' });
  });
});

// ---------------------------------------------------------------------------
// REGLA 2: NO CRUZAR CITAS (las escribes tú)
// Cambia cada test.todo('...') por test('...', () => { ... }).
// Pista: reserva la primera cita con reservarCita(reserva(), NOW) y luego prueba la segunda.
// Para cancelar usa cancelarCita({ appointmentId: 'A001' }).
// ---------------------------------------------------------------------------
describe('regla 2: no cruzar citas', () => {
  test.todo('10:00-10:30 y luego 10:30-11:00 con el mismo barbero: las dos se reservan');
  test.todo('10:00-10:30 y luego 10:15 con el mismo barbero: la segunda da CONFLICT');
  test.todo('Carlos a las 10:00 y Andrés a las 10:00: las dos se reservan');
  test.todo('si se cancela la cita de las 10:00, otra persona puede reservar a las 10:00');
  test.todo('listarHorarios ya no ofrece las 10:00 después de reservarla');
});

