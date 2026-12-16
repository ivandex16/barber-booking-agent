// Pruebas del bucle del agente (src/agent/agent.ts) con un Gemini FALSO.
// No hay red ni API key: el "modelo" es una función que devuelve respuestas que armamos aquí.
// Así probamos lo que hace NUESTRO código con cada respuesta, siempre igual.

import { ApiError, type GoogleGenAI } from '@google/genai';
import { BookingAgent, MAX_STEPS, type AgentOptions } from '../src/agent/agent';
import { countAppointments, findAppointment, resetDb } from '../src/api/db';
import { filoShopId } from './setup/shop';

let SHOP: string; // la barbería de la demo ('filo')
beforeAll(async () => {
  SHOP = await filoShopId();
});

const NOW = new Date('2026-11-30T12:00:00-05:00'); // lunes, mediodía en Bogotá
const MARTES = '2026-12-01';
const RESERVA_OK = {
  barberId: 'carlos',
  serviceId: 'corte',
  start: `${MARTES}T10:00:00-05:00`,
  clientName: 'Cliente Demo',
  clientPhone: '3001234567',
};

// ---------------------------------------------------------------------------
// El Gemini falso
// ---------------------------------------------------------------------------

/** Respuesta en la que el modelo pide usar una herramienta. */
function pideHerramienta(name: string, args: Record<string, unknown>, id = 'call-1') {
  const functionCall = { id, name, args };
  return {
    functionCalls: [functionCall],
    candidates: [{ content: { role: 'model', parts: [{ functionCall }] } }],
  };
}

/** Respuesta final de texto. */
function responde(text: string) {
  return { text, candidates: [{ content: { role: 'model', parts: [{ text }] } }] };
}

/**
 * Crea un agente cuyo Gemini devuelve, en orden, las respuestas de la lista.
 * Un elemento que sea Error se lanza en vez de devolverse (como un 503 real).
 */
function crearAgente(
  respuestas: unknown[],
  opciones: { confirma?: boolean; respaldo?: string; agentOptions?: AgentOptions } = {},
) {
  const generateContent = jest.fn();
  for (const r of respuestas) {
    if (r instanceof Error) generateContent.mockRejectedValueOnce(r);
    else generateContent.mockResolvedValueOnce(r);
  }
  const ai = { models: { generateContent } } as unknown as GoogleGenAI;
  const confirm = jest.fn().mockResolvedValue(opciones.confirma ?? false);
  const agent = new BookingAgent(ai, 'modelo-principal', confirm, () => {}, opciones.respaldo, opciones.agentOptions);
  return { agent, generateContent, confirm };
}

/** Lo último que nuestro código le devolvió al modelo como resultado de una herramienta. */
function resultadoEnviado(generateContent: jest.Mock): unknown {
  // Ojo: el agente pasa su arreglo `history` por referencia, y Jest guarda esa misma referencia.
  // Cuando revisamos, el historial ya trae también la respuesta final del modelo,
  // así que buscamos el último turno que tenga un functionResponse.
  const contents: { parts?: { functionResponse?: { response?: { output?: unknown } } }[] }[] =
    generateContent.mock.calls.at(-1)[0].contents;
  const turno = contents.findLast((c) => c.parts?.[0]?.functionResponse);
  return turno?.parts?.[0]?.functionResponse?.response?.output;
}

// ---------------------------------------------------------------------------

beforeEach(async () => {
  await resetDb();
  // Solo se finge el reloj (Date). Las promesas y los timers siguen siendo reales.
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'],
  });
});
afterEach(() => jest.useRealTimers());

describe('confirmación humana', () => {
  test('si el usuario NO confirma, no se reserva nada y el modelo recibe cancelled_by_user', async () => {
    const { agent, generateContent, confirm } = crearAgente(
      [pideHerramienta('reservarCita', RESERVA_OK), responde('Entendido, no reservé nada.')],
      { confirma: false },
    );

    const texto = await agent.send('resérvame con Carlos el martes a las 10');

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(await countAppointments()).toBe(0);
    expect(resultadoEnviado(generateContent)).toEqual({ cancelled_by_user: true });
    expect(texto).toBe('Entendido, no reservé nada.');
  });

  test('si el usuario confirma, la cita se crea y el resumen dice qué se va a reservar', async () => {
    const { agent, confirm } = crearAgente(
      [pideHerramienta('reservarCita', RESERVA_OK), responde('Listo, tu cita es A001.')],
      { confirma: true },
    );

    await agent.send('resérvame con Carlos el martes a las 10');

    expect(confirm.mock.calls[0][0]).toContain('Vas a RESERVAR');
    expect(await countAppointments()).toBe(1);
    expect(await findAppointment(SHOP, 'A001')).toMatchObject({ id: 'A001', barberId: 'carlos', status: 'booked' });
  });
});

describe('validación antes de ejecutar', () => {
  test('argumentos inválidos: no pide confirmación, no reserva y el modelo recibe el error', async () => {
    const { agent, generateContent, confirm } = crearAgente([
      pideHerramienta('reservarCita', { ...RESERVA_OK, clientPhone: '12345' }),
      responde('Ese celular no parece válido. ¿Me lo confirmas?'),
    ]);

    await agent.send('resérvame, mi cel es 12345');

    expect(confirm).not.toHaveBeenCalled();
    expect(await countAppointments()).toBe(0);
    expect(resultadoEnviado(generateContent)).toMatchObject({ error: 'invalid_arguments' });
  });
});

describe('límite de pasos', () => {
  test(`si el modelo nunca deja de pedir herramientas, se detiene a los ${MAX_STEPS} pasos`, async () => {
    const enBucle = Array.from({ length: MAX_STEPS + 2 }, () => pideHerramienta('listarBarberosYServicios', {}));
    const { agent, generateContent } = crearAgente(enBucle);

    const texto = await agent.send('hola');

    expect(generateContent).toHaveBeenCalledTimes(MAX_STEPS);
    expect(texto).toContain('No pude completar la solicitud');
  });
});

describe('modelo de respaldo', () => {
  test('con un 503 en el primer paso, reintenta con el modelo de respaldo', async () => {
    const { agent, generateContent } = crearAgente(
      [new ApiError({ message: 'high demand', status: 503 }), responde('Hola, ¿en qué te ayudo?')],
      { respaldo: 'modelo-respaldo' },
    );

    const texto = await agent.send('hola');

    expect(texto).toBe('Hola, ¿en qué te ayudo?');
    expect(generateContent.mock.calls[0][0].model).toBe('modelo-principal');
    expect(generateContent.mock.calls[1][0].model).toBe('modelo-respaldo');
  });

  test('un 400 no cambia de modelo: responde con una disculpa', async () => {
    const { agent, generateContent } = crearAgente(
      [new ApiError({ message: 'bad request', status: 400 })],
      { respaldo: 'modelo-respaldo' },
    );

    const texto = await agent.send('hola');

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(texto).toContain('tuve un problema');
  });
});

describe('opciones del canal (A7: WhatsApp)', () => {
  test('extraInstructions se agrega al final del system prompt', async () => {
    const { agent, generateContent } = crearAgente([responde('hola')], {
      agentOptions: { extraInstructions: 'Canal: WhatsApp. Celular 3001234567.' },
    });
    await agent.send('hola');
    const { systemInstruction } = generateContent.mock.calls[0][0].config;
    expect(systemInstruction).toContain('Eres el asistente de reservas');
    expect(systemInstruction.trimEnd().endsWith('Canal: WhatsApp. Celular 3001234567.')).toBe(true);
  });

  test('guardArgs puede bloquear: no pide confirmación, no reserva y el modelo recibe el error', async () => {
    const guardArgs = jest.fn(async () => ({ ok: false as const, output: { error: 'NOT_FOUND', message: 'No es tuya' } }));
    const { agent, generateContent, confirm } = crearAgente(
      [pideHerramienta('reservarCita', RESERVA_OK), responde('No pude.')],
      { confirma: true, agentOptions: { guardArgs } },
    );
    await agent.send('reserva');
    expect(guardArgs).toHaveBeenCalledWith('reservarCita', RESERVA_OK);
    expect(confirm).not.toHaveBeenCalled();
    expect(await countAppointments()).toBe(0);
    expect(resultadoEnviado(generateContent)).toEqual({ error: 'NOT_FOUND', message: 'No es tuya' });
  });

  test('guardArgs puede cambiar los argumentos: el resumen y la reserva usan los nuevos', async () => {
    const guardArgs = async (_n: string, args: Record<string, unknown>) => ({ ok: true as const, args: { ...args, clientPhone: '3119998877' } });
    const { agent, confirm } = crearAgente(
      [pideHerramienta('reservarCita', RESERVA_OK), responde('Listo.')],
      { confirma: true, agentOptions: { guardArgs } },
    );
    await agent.send('reserva');
    expect(confirm.mock.calls[0][0]).toContain('3119998877');
    expect((await findAppointment(SHOP, 'A001'))?.clientPhone).toBe('3119998877');
  });

  test('onToolResult recibe el resultado; si falla, el agente sigue', async () => {
    const onToolResult = jest.fn(async () => {
      throw new Error('WhatsApp caído');
    });
    const { agent } = crearAgente([pideHerramienta('reservarCita', RESERVA_OK), responde('Listo.')], {
      confirma: true,
      agentOptions: { onToolResult },
    });
    expect(await agent.send('reserva')).toBe('Listo.');
    expect(onToolResult).toHaveBeenCalledWith('reservarCita', RESERVA_OK, expect.objectContaining({ ok: true }));
    expect(await countAppointments()).toBe(1);
  });
});
