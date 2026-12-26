// SEC-10: lo que no debe salir en los registros y lo que no debe dejar colgada a la API.

import type { GoogleGenAI } from '@google/genai';
import pg from 'pg';
import { createSession, ownerFromSession } from '../src/api/auth.service';
import { hashPassword } from '../src/api/passwords';
import { BookingAgent, type AgentOptions } from '../src/agent/agent';
import { resetDb, rollbackFailed, guardPool, pool } from '../src/api/db';
import { sameSecret } from '../src/whatsapp/signature';
import { extractMessages, WebhookPayload } from '../src/whatsapp/inbound';

beforeEach(() => resetDb());

function agente(generateContent: jest.Mock, options: AgentOptions = {}) {
  const lines: string[] = [];
  const ai = { models: { generateContent } } as unknown as GoogleGenAI;
  const agent = new BookingAgent(ai, 'modelo', async () => true, (l) => lines.push(l), undefined, options);
  return { agent, lines };
}

function pide(name: string, args: Record<string, unknown>) {
  const functionCall = { id: 'c1', name, args };
  return { functionCalls: [functionCall], candidates: [{ content: { role: 'model', parts: [{ functionCall }] } }] };
}
const responde = (text: string) => ({ text, candidates: [{ content: { role: 'model', parts: [{ text }] } }] });

describe('registros del agente', () => {
  const datos = { barberId: 'carlos', serviceId: 'corte', clientName: 'Nombre Secreto', clientPhone: '3009998877' };

  test.each([
    ['una reserva', { ...datos, start: '2099-12-01T10:00:00-05:00' }],
    ['unos datos inválidos', { ...datos, start: 'mañana' }],
  ])('con %s no se anota el nombre ni el celular', async (_caso, args) => {
    const generateContent = jest.fn().mockResolvedValueOnce(pide('reservarCita', args)).mockResolvedValueOnce(responde('listo'));
    const { agent, lines } = agente(generateContent);

    await agent.send('reserva');

    const todo = lines.join('\n');
    expect(todo).toContain('reservarCita ->');
    expect(todo).not.toContain('Nombre Secreto');
    expect(todo).not.toContain('3009998877');
  });
});

describe('tiempo límite de Gemini', () => {
  test('si no responde, se corta la petición y el cliente recibe la disculpa', async () => {
    const generateContent = jest.fn().mockReturnValue(new Promise(() => {}));
    const { agent, lines } = agente(generateContent, { timeoutMs: 50 });

    await expect(agent.send('hola')).resolves.toContain('tuve un problema');

    expect(generateContent.mock.calls[0][0].config.abortSignal.aborted).toBe(true);
    expect(lines.join('\n')).toContain('no respondió en 50 ms');
  });
});

describe('modelo de respaldo', () => {
  test('si el principal no responde a tiempo, contesta el de respaldo', async () => {
    const generateContent = jest
      .fn()
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce(responde('aquí estoy'));
    const ai = { models: { generateContent } } as unknown as GoogleGenAI;
    const agent = new BookingAgent(ai, 'principal', async () => true, () => {}, 'respaldo', { timeoutMs: 50 });

    await expect(agent.send('hola')).resolves.toBe('aquí estoy');

    expect(generateContent.mock.calls.map((c) => c[0].model)).toEqual(['principal', 'respaldo']);
  });
});

describe('cortes de la base', () => {
  test('un error en una conexión en reposo o prestada se anota y no tumba el proceso', () => {
    const lines: string[] = [];
    const target = new pg.Pool();
    guardPool(target, (l) => lines.push(l));
    const client = new pg.Client();

    target.emit('connect', client);

    expect(() => target.emit('error', new Error('terminada'), client)).not.toThrow();
    expect(() => client.emit('error', new Error('terminada'))).not.toThrow();
    expect(lines).toHaveLength(2);
  });

  test('si ni el ROLLBACK responde, la conexión se marca para descartar', async () => {
    await expect(rollbackFailed({ query: jest.fn().mockResolvedValue({}) })).resolves.toBe(false);
    await expect(rollbackFailed({ query: jest.fn().mockRejectedValue(new Error('trabada')) })).resolves.toBe(true);
  });
});

test('un mensaje cuyo contacto viene sin nombre de perfil no se pierde', () => {
  const value = {
    contacts: [{ wa_id: '573001234567', profile: {} }],
    messages: [{ id: 'wamid.1', from: '573001234567', timestamp: '1800000000', type: 'text', text: { body: 'hola' } }],
  };
  const payload = WebhookPayload.parse({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value }] }] });
  const skipped: string[] = [];

  expect(extractMessages(payload, (r) => skipped.push(r))).toMatchObject([{ text: 'hola', profileName: null }]);
  expect(skipped).toEqual([]);
});

describe('sesiones sin uso', () => {
  const dias = (n: number) => new Date(Date.parse('2026-12-01T12:00:00Z') + n * 86_400_000);

  async function sesion() {
    const { rows } = await pool.query(
      "INSERT INTO owners (email, name, password_hash) VALUES ('sesiones@example.invalid', 'Dueño', $1) RETURNING id",
      [await hashPassword('clave-solo-pruebas')],
    );
    return (await createSession(rows[0].id, 'prueba', dias(0))).token;
  }

  test('se cierra si pasan 7 días sin usarla', async () => {
    const token = await sesion();

    await expect(ownerFromSession(token, dias(7.1))).resolves.toBeUndefined();
  });

  test('usarla la mantiene abierta, pero nunca más de 30 días', async () => {
    const token = await sesion();
    for (const d of [6, 12, 18, 24, 29.9]) {
      await expect(ownerFromSession(token, dias(d))).resolves.toMatchObject({ email: 'sesiones@example.invalid' });
    }

    await expect(ownerFromSession(token, dias(30.1))).resolves.toBeUndefined();
  });
});

test('la clave del webhook se compara completa', () => {
  expect(sameSecret('clave', 'clave')).toBe(true);
  expect(sameSecret('clav', 'clave')).toBe(false);
  expect(sameSecret('', 'clave')).toBe(false);
});
