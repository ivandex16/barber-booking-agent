// A7 de punta a punta: simulador → webhook firmado → bot → asistente → BookingAgent → Postgres.
// Gemini es FALSO (respuestas armadas aquí): no hay red ni API key.

import type { GoogleGenAI } from "@google/genai";
import type { Express } from "express";
import request from "supertest";
import { BookingAgent } from "../src/agent/agent";
import { createApp } from "../src/api/app";
import { crearEnlaceCliente } from "../src/api/client-links.service";
import { countAppointments, findAppointment, pool, resetDb } from "../src/api/db";
import { PRIVACY_VERSION } from "../src/api/privacy";
import { crearSesion } from "../src/api/sessions.service";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { CONFIRM_BUTTONS, createWhatsAppAssistant } from "../src/whatsapp/assistant";
import { createBookingLinkSender, createBot } from "../src/whatsapp/bot";
import { createWhatsAppClient } from "../src/whatsapp/client";
import { createBookingNotifier } from "../src/whatsapp/confirmation";
import { createWhatsAppSimulator, type SimEntry } from "../src/whatsapp/simulator";
import { createWhatsAppWebhook } from "../src/whatsapp/webhook";
import { filoShopId } from "./setup/shop";

let SHOP: string; // la barbería de la demo ('filo')
beforeAll(async () => {
  SHOP = await filoShopId();
});

const SECRET = "secreto-e2e";
const shop = { name: "Filo Barber Club", address: "Calle 30 # 8-15", hours: "Martes a sábado" };

function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}

/** Gemini falso: devuelve las respuestas en orden. */
function fakeGemini(...respuestas: unknown[]) {
  const generateContent = jest.fn();
  for (const r of respuestas) generateContent.mockResolvedValueOnce(r);
  return { ai: { models: { generateContent } } as unknown as GoogleGenAI, generateContent };
}
const pide = (name: string, args: Record<string, unknown>) => {
  const functionCall = { id: "c1", name, args };
  return { functionCalls: [functionCall], candidates: [{ content: { role: "model", parts: [{ functionCall }] } }] };
};
const responde = (text: string) => ({ text, candidates: [{ content: { role: "model", parts: [{ text }] } }] });

function setup(ai: GoogleGenAI) {
  let app!: Express;
  const sim = createWhatsAppSimulator({
    appSecret: SECRET,
    deliver: async (raw, sig) =>
      (await request(app).post("/webhook/whatsapp").set("Content-Type", "application/json").set("X-Hub-Signature-256", sig).send(raw)).status,
  });
  const wa = createWhatsAppClient({ token: "sim", phoneNumberId: "SIM", apiVersion: "v27.0" }, { fetch: sim.fetch, retries: 0, log: () => {} });
  const notify = createBookingNotifier({ wa, shop, log: () => {} });
  const assistant = createWhatsAppAssistant({
    wa,
    findAppointment: (id) => findAppointment(SHOP, id),
    onBooked: notify,
    privacyUrl: "http://web.test/privacidad.html",
    sendBookingLink: createBookingLinkSender({ wa, createSession: (input) => crearSesion(SHOP, input), webUrl: "http://web.test", shop, log: () => {} }),
    createAgent: ({ confirm, ...options }) => new BookingAgent(ai, "fake", confirm, () => {}, undefined, options),
    log: () => {},
  });
  const bot = createBot({ wa, assistant, createClientLink: (phone) => crearEnlaceCliente(SHOP, phone),
    createSession: (input) => crearSesion(SHOP, input), webUrl: "http://web.test", shop, log: () => {} });
  app = createApp({ whatsappWebhook: createWhatsAppWebhook({ verifyToken: "v", appSecret: SECRET, onMessage: bot, log: () => {} }), whatsappSimulator: sim.router });
  return { app, sim };
}

async function waitForOut(sim: ReturnType<typeof createWhatsAppSimulator>, match: (e: SimEntry) => boolean): Promise<SimEntry> {
  for (let i = 0; i < 80; i++) {
    const found = sim.messages().find((e) => e.direction === "out" && match(e));
    if (found) return found;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("No llegó el mensaje esperado. Mensajes: " + JSON.stringify(sim.messages(), null, 1));
}
const json = (e: SimEntry) => JSON.stringify(e.message);

beforeEach(() => resetDb());

test("texto libre → botones Sí/No → ✅ → cita con el celular de quien escribe + confirmación en el chat", async () => {
  const start = `${proximoMartes()}T10:00:00-05:00`;
  // El modelo intenta reservar con OTRO celular: la regla del canal lo corrige.
  const { ai, generateContent } = fakeGemini(
    pide("reservarCita", { barberId: "carlos", serviceId: "corte", start, clientName: "Mateo", clientPhone: "3119998877" }),
    responde("¡Listo, **Mateo**! Te esperamos."),
  );
  const { app, sim } = setup(ai);

  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", name: "Mateo Pérez", text: "corte con Carlos el martes a las 10" }).expect(200);

  // 1) Llegan los botones con el resumen, y todavía no hay cita
  const confirm = await waitForOut(sim, (e) => json(e).includes(CONFIRM_BUTTONS.yes.id));
  expect(json(confirm)).toContain("Vas a RESERVAR");
  expect(json(confirm)).toContain("http://web.test/privacidad.html");
  expect(json(confirm)).toContain("3001234567");
  expect(await countAppointments()).toBe(0);

  // 2) El cliente toca ✅
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", button: CONFIRM_BUTTONS.yes }).expect(200);

  // 3) Respuesta del agente (en formato WhatsApp) + la confirmación de A5
  await waitForOut(sim, (e) => json(e).includes("¡Listo, *Mateo*! Te esperamos."));
  await waitForOut(sim, (e) => json(e).includes("Tu cita quedó agendada"));
  const cita = await findAppointment(SHOP, "A001");
  expect(cita).toMatchObject({ clientPhone: "3001234567", barberId: "carlos" });

  const { rows } = await pool.query("SELECT consent_at, consent_source, consent_version FROM clients WHERE shop_id = $1 AND phone = $2", [
    SHOP, "3001234567",
  ]);
  expect(rows).toEqual([{ consent_at: expect.any(Date), consent_source: "whatsapp", consent_version: PRIVACY_VERSION }]);

  // El system prompt llevaba las reglas del canal
  expect(generateContent.mock.calls[0][0].config.systemInstruction).toContain("Canal: WhatsApp.");
  // Se estaba reservando: no se ofreció la página
  expect(sim.messages().some((e) => json(e).includes("cta_url"))).toBe(false);
});

test("pregunta suelta → respuesta del agente y DESPUÉS el botón de la página (el cliente no sabía que existía)", async () => {
  const { ai } = fakeGemini(responde("Sí, el sábado Carlos tiene cupo desde las 9:00."));
  const { app, sim } = setup(ai);
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", name: "Mateo", text: "¿tienen cupo el sábado?" });

  const link = await waitForOut(sim, (e) => json(e).includes("cta_url"));
  const answer = sim.messages().find((e) => e.direction === "out" && json(e).includes("Carlos tiene cupo"))!;
  expect(answer.id).toBeLessThan(link.id); // primero la respuesta, luego el botón
  expect(json(link)).toMatch(/http:\/\/web\.test\/reservar\?t=[A-Za-z0-9_-]{43}/);
  expect(json(link)).toContain("en pantalla");
});

test("'Hola, necesito un enlace nuevo para reservar' (botón de la página vencida) → enlace directo, sin Gemini", async () => {
  const { ai, generateContent } = fakeGemini();
  const { app, sim } = setup(ai);
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", text: "Hola, necesito un enlace nuevo para reservar" });
  await waitForOut(sim, (e) => json(e).includes("cta_url"));
  expect(generateContent).not.toHaveBeenCalled();
});

test("❌ → no se reserva nada", async () => {
  const start = `${proximoMartes()}T10:00:00-05:00`;
  const { ai } = fakeGemini(
    pide("reservarCita", { barberId: "carlos", serviceId: "corte", start, clientName: "Mateo", clientPhone: "3001234567" }),
    responde("Entendido, no reservé nada."),
  );
  const { app, sim } = setup(ai);
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", text: "corte con Carlos el martes a las 10" });
  await waitForOut(sim, (e) => json(e).includes(CONFIRM_BUTTONS.no.id));
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", button: CONFIRM_BUTTONS.no });
  await waitForOut(sim, (e) => json(e).includes("no reservé nada"));
  expect(await countAppointments()).toBe(0);
});

test("'hola' sigue mostrando el menú (sin llamar a Gemini)", async () => {
  const { ai, generateContent } = fakeGemini();
  const { app, sim } = setup(ai);
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", text: "hola" });
  await waitForOut(sim, (e) => json(e).includes("Agendar cita"));
  expect(generateContent).not.toHaveBeenCalled();
});
