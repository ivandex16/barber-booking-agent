// Pruebas de los esquemas Zod (src/agent/tools.ts).
// validateArgs solo valida: no ejecuta nada ni llama a Gemini.

import { executeTool, validateArgs } from '../src/agent/tools';
import { appointments, resetDb } from '../src/api/db';

const MARTES = '2026-12-01';
const RESERVA_OK = {
  barberId: 'carlos',
  serviceId: 'corte',
  start: `${MARTES}T10:00:00-05:00`,
  clientName: 'Cliente Demo',
  clientPhone: '3001234567',
};

// ---------------------------------------------------------------------------
// LOS 13 CASOS DE try:tools (los pasas tú)
// test.each recibe una tabla: cada fila es un caso y Jest corre la misma prueba con cada una.
// %s en el título se reemplaza por el primer valor de la fila.
// Cada fila: [título, herramienta, argumentos, ¿debe pasar?]
// Pista: para variar RESERVA_OK usa { ...RESERVA_OK, clientPhone: '12345' }.
// ---------------------------------------------------------------------------
const casos: [string, string, unknown, boolean][] = [
  ['listar catálogo', 'listarBarberosYServicios', {}, true],
  ['fecha "mañana"', 'listarHorarios', { barberId: 'carlos', serviceId: 'corte', date: 'mañana' }, false],
  // TODO(ivan): los otros 11 casos de scripts/try-tools.ts
];

describe('validateArgs', () => {
  test.each(casos)('%s', (_titulo, herramienta, args, debePasar) => {
    const v = validateArgs(herramienta, args);
    expect(v.ok).toBe(debePasar);
  });

  test('una herramienta inexistente dice unknown_tool', () => {
    const v = validateArgs('borrarTodo', {});
    expect(v).toMatchObject({ ok: false, output: { error: 'unknown_tool' } });
  });
});

describe('executeTool', () => {
  beforeEach(() => resetDb());

  test('si la validación falla, no llega al servicio: no se crea ninguna cita', () => {
    const out = executeTool('reservarCita', { ...RESERVA_OK, clientPhone: '12345' });

    expect(out).toMatchObject({ error: 'invalid_arguments' });
    expect(appointments).toHaveLength(0);
  });
});
