// Simulador de WhatsApp: el flujo completo sin Meta, pasando por el webhook firmado, el bot,
// las sesiones y la API de reservas reales (con Postgres).

import type { Express } from "express";
import request from "supertest";
import { createApp } from "../src/api/app";
import { crearEnlaceCliente } from "../src/api/client-links.service";
import { pool, resetDb } from "../src/api/db";
import { crearSesion } from "../src/api/sessions.service";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { renderStampCard } from "../src/whatsapp/card";
import type { ClientCard } from "../src/whatsapp/clientCard";
import { createBot } from "../src/whatsapp/bot";
import { createWhatsAppClient } from "../src/whatsapp/client";
import { createBookingNotifier } from "../src/whatsapp/confirmation";
import { createWhatsAppSimulator, type SimEntry } from "../src/whatsapp/simulator";
import { createShopRuntimes, simulatorLines } from "../src/whatsapp/setup";
import { createWhatsAppWebhook } from "../src/whatsapp/webhook";
import { filoShopId } from "./setup/shop";

let SHOP: string; // la barbería de la demo ('filo')
beforeAll(async () => {
  SHOP = await filoShopId();
});

const SECRET = "secreto-del-simulador";
const shop = { name: "Filo Barber Club", address: "Calle 30 # 8-15", hours: "Martes a sábado" };

function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}

/** App completa: webhook + bot + simulador. `webhookSecret` distinto simula una firma inválida. */
function setup(webhookSecret = SECRET, clientCard?: ClientCard) {
  let app!: Express;
  const sim = createWhatsAppSimulator({
    appSecret: SECRET,
    // En vez de un POST por red, el webhook firmado entra directo a la misma app.
    deliver: async (raw, signature) =>
      (await request(app).post("/webhook/whatsapp").set("Content-Type", "application/json").set("X-Hub-Signature-256", signature).send(raw)).status,
  });
  const wa = createWhatsAppClient({ token: "sim", phoneNumberId: "SIMULATOR", apiVersion: "v27.0" }, { fetch: sim.fetch, retries: 0, log: () => {} });
  const bot = createBot({ wa, clientCard, renderStampCard, createClientLink: (phone) => crearEnlaceCliente(SHOP, phone),
    createSession: (input) => crearSesion(SHOP, input), webUrl: "http://web.test", shop, log: () => {} });
  const webhook = createWhatsAppWebhook({ verifyToken: "v", appSecret: webhookSecret, onMessage: bot, log: () => {} });
  app = createApp({
    whatsappWebhook: webhook,
    whatsappSimulator: sim.router,
    onSessionBooked: createBookingNotifier({ wa, shop, log: () => {} }),
  });
  return { app, sim };
}

/** Espera (máx. 3 s) hasta que el simulador tenga un mensaje del bot que cumpla la condición. */
async function waitForOut(sim: ReturnType<typeof createWhatsAppSimulator>, match: (e: SimEntry) => boolean): Promise<SimEntry> {
  for (let i = 0; i < 60; i++) {
    const found = sim.messages().find((e) => e.direction === "out" && match(e));
    if (found) return found;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("El bot no respondió a tiempo.");
}

const interactiveType = (e: SimEntry) => (e.message.interactive as { type?: string } | undefined)?.type;

beforeEach(() => resetDb());

test("la página del simulador se sirve en /dev/whatsapp", async () => {
  const { app } = setup();
  const res = await request(app).get("/dev/whatsapp");
  expect(res.status).toBe(200);
  expect(res.text).toContain("Simulador de WhatsApp");
  // El JS de la página va dentro de un template literal de TS: un "\\" mal escapado lo rompe
  // sin que tsc se entere. new Function solo compila el código (no lo ejecuta).
  const script = res.text.split("<script>")[1]!.split("</script>")[0]!;
  expect(() => new Function(script)).not.toThrow();
});

test("flujo completo: hola → botones → Agendar cita → enlace → reservar → confirmación en el chat", async () => {
  const { app, sim } = setup();

  // 1) El cliente escribe "hola"
  const hola = await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", name: "Mateo Pérez", text: "hola" });
  expect(hola.body).toEqual({ ok: true, webhookStatus: 200 });
  const greeting = await waitForOut(sim, (e) => interactiveType(e) === "button");
  expect(JSON.stringify(greeting.message)).toContain("¡Hola, Mateo!");

  // 2) Toca "Agendar cita"
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", name: "Mateo Pérez", button: { id: "book", title: "Agendar cita" } });
  const link = await waitForOut(sim, (e) => interactiveType(e) === "cta_url");
  const url = (link.message.interactive as any).action.parameters.url as string;
  expect(url).toMatch(/^http:\/\/web\.test\/reservar\?t=[A-Za-z0-9_-]{43}$/);
  const token = url.split("t=")[1]!;

  // 3) La sesión existe con el celular local y el nombre del perfil
  const { rows } = await pool.query(`SELECT client_phone, client_name FROM booking_sessions WHERE token = $1`, [token]);
  expect(rows[0]).toEqual({ client_phone: "3001234567", client_name: "Mateo Pérez" });

  // 4) La web reserva con ese token (la misma API)
  const cita = await request(app)
    .post(`/sessions/${token}/appointments`)
    .send({ barberId: "carlos", serviceId: "corte", start: `${proximoMartes()}T10:00:00-05:00` });
  expect(cita.status).toBe(201);
  expect(cita.body).toMatchObject({ clientPhone: "3001234567", clientName: "Mateo Pérez", barber: "Carlos" });

  // 5) A5: llega la confirmación al chat del simulador
  const confirmation = await waitForOut(sim, (e) => e.message.type === "text" && JSON.stringify(e.message).includes("Tu cita quedó agendada"));
  expect(confirmation.message.to).toBe("573001234567");
  expect(JSON.stringify(confirmation.message)).toContain(cita.body.id);
});

test("Mis citas → consultar, mover y cancelar con el mismo enlace y recibir los dos mensajes", async () => {
  let app!: Express;
  const sim = createWhatsAppSimulator({
    appSecret: SECRET,
    deliver: async (raw, signature) =>
      (await request(app).post("/webhook/whatsapp").set("Content-Type", "application/json").set("X-Hub-Signature-256", signature).send(raw)).status,
  });
  const rt = createShopRuntimes({ lines: simulatorLines(sim.fetch), env: { PUBLIC_WEB_URL: "https://web.test" } });
  app = createApp({
    whatsappWebhook: createWhatsAppWebhook({ verifyToken: "v", appSecret: SECRET, onMessage: rt.onMessage }),
    whatsappSimulator: sim.router, onClientChanged: rt.onClientChanged,
  });
  const phone = "3001234567";
  const day = proximoMartes();
  const session = await crearSesion(SHOP, { clientPhone: phone, clientName: "Mateo" });
  const cita = await request(app).post(`/sessions/${session.token}/appointments`)
    .send({ barberId: "carlos", serviceId: "corte", start: `${day}T10:00:00-05:00` }).expect(201);
  await request(app).post("/dev/whatsapp/send").send({ phone, name: "Mateo", text: "mis citas" }).expect(200);
  const link = await waitForOut(sim, (e) => interactiveType(e) === "cta_url");
  const url = new URL((link.message.interactive as any).action.parameters.url);
  expect(url.pathname).toBe("/mis-citas");
  const path = `/client-links/${url.searchParams.get("t")}`;
  const list = await request(app).get(path).expect(200);
  expect(list.body.appointments[0].id).toBe(cita.body.id);
  const base = `${path}/appointments/${cita.body.id}`;
  await request(app).post(base + "/move").send({ start: `${day}T14:30:00-05:00` }).expect(200);
  const moved = await waitForOut(sim, (e) => e.message.type === "text" && JSON.stringify(e.message).includes("Cambiamos tu cita"));
  expect(moved.message.to).toBe("57" + phone);
  const body = (moved.message.text as { body: string }).body;
  expect(body).toContain("*¡Listo!* Cambiamos tu cita.");
  expect(body).toContain("*Corte* con Carlos");
  expect(body).toContain("Martes");
  expect(body).toContain("2:30 p. m.");
  expect(body).toMatch(/Antes: Martes .*10:00 a\. m\./);
  expect(body).toContain("Filo Barber Club");
  expect(body).toContain(`Código de tu cita: *${cita.body.id}*`);
  await request(app).post(base + "/cancel").expect(200);
  const cancelled = await waitForOut(sim, (e) => e.message.type === "text" && JSON.stringify(e.message).includes("Tu cita quedó cancelada."));
  const text = (cancelled.message.text as { body: string }).body;
  expect(text).toContain("*Corte* con Carlos");
  expect(text).toContain("Martes");
  expect(text).toContain("2:30 p. m.");
  expect(text).toContain("Si quieres otra, escribe *hola* y toca *Agendar cita*.");
});

test("A6: con tarjeta, la confirmación llega como imagen y el chat puede mostrarla", async () => {
  let app!: Express;
  const sim = createWhatsAppSimulator({
    appSecret: SECRET,
    deliver: async (raw, signature) =>
      (await request(app).post("/webhook/whatsapp").set("Content-Type", "application/json").set("X-Hub-Signature-256", signature).send(raw)).status,
  });
  const wa = createWhatsAppClient({ token: "sim", phoneNumberId: "SIMULATOR", apiVersion: "v27.0" }, { fetch: sim.fetch, retries: 0, log: () => {} });
  const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  app = createApp({
    whatsappSimulator: sim.router,
    onSessionBooked: createBookingNotifier({ wa, shop, renderCard: async () => fakePng, log: () => {} }),
  });

  const { token } = await crearSesion(SHOP, { clientPhone: "3001234567", clientName: "Mateo" });
  await request(app)
    .post(`/sessions/${token}/appointments`)
    .send({ barberId: "carlos", serviceId: "corte", start: `${proximoMartes()}T10:00:00-05:00` })
    .expect(201);

  const image = await waitForOut(sim, (e) => e.message.type === "image");
  const { id, caption } = image.message.image as { id: string; caption: string };
  expect(caption).toContain("Tu cita quedó agendada");
  const res = await request(app).get(`/dev/whatsapp/media/${id}`).buffer(true);
  expect(res.status).toBe(200);
  expect(res.headers["content-type"]).toBe("image/png");
  expect(new Uint8Array(res.body)).toEqual(fakePng);
});

test("con un secreto distinto, el webhook rechaza la firma (401) y el bot no responde", async () => {
  const { app, sim } = setup("otro-secreto");
  const res = await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", text: "hola" });
  expect(res.body).toEqual({ ok: false, webhookStatus: 401 });
  await new Promise((r) => setTimeout(r, 200));
  expect(sim.messages().filter((e) => e.direction === "out")).toHaveLength(0);
});

test("foto → el bot avisa que solo entiende texto", async () => {
  const { app, sim } = setup();
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", other: "image" });
  const reply = await waitForOut(sim, () => true);
  expect(JSON.stringify(reply.message)).toContain("solo entiendo mensajes de texto");
});

test("Limpiar llama onReset (para que el asistente olvide las conversaciones)", async () => {
  const onReset = jest.fn();
  const sim = createWhatsAppSimulator({ appSecret: SECRET, deliver: async () => 200, onReset });
  const app = createApp({ whatsappSimulator: sim.router });
  await request(app).post("/dev/whatsapp/reset").expect(200);
  expect(onReset).toHaveBeenCalledTimes(1);
});

test("valida lo que se escribe: celular inválido o sin mensaje → 400", async () => {
  const { app } = setup();
  expect((await request(app).post("/dev/whatsapp/send").send({ phone: "123", text: "hola" })).status).toBe(400);
  expect((await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567" })).status).toBe(400);
});

test("/messages filtra por celular y desde un id; /reset limpia", async () => {
  const { app, sim } = setup();
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", text: "hola" });
  await request(app).post("/dev/whatsapp/send").send({ phone: "3009998877", text: "hola" });
  await waitForOut(sim, (e) => e.message.to === "573009998877");

  const mine = (await request(app).get("/dev/whatsapp/messages").query({ phone: "3001234567" })).body as SimEntry[];
  expect(mine.length).toBeGreaterThanOrEqual(2); // lo que escribí + la respuesta
  expect(mine.every((e) => JSON.stringify(e.message).includes("573001234567"))).toBe(true);

  const last = mine.at(-1)!.id;
  expect((await request(app).get("/dev/whatsapp/messages").query({ phone: "3001234567", after: last })).body).toEqual([]);

  await request(app).post("/dev/whatsapp/reset");
  expect((await request(app).get("/dev/whatsapp/messages")).body).toEqual([]);
});

test("R4: sellos responde en el chat con el PNG y el avance al pie", async () => {
  const { app, sim } = setup(SECRET, async () => [{
    kind: "stamps", name: "Cortes", promotionId: "a", summary: "", stamps: 4, needed: 6,
    ready: false, rewardOn: "next", rewardSummary: "50 % de descuento", stampsExpiryMode: "each", expiresOn: null,
  }]);
  await request(app).post("/dev/whatsapp/send").send({ phone: "3001234567", name: "Mateo Pérez", text: "sellos" }).expect(200);
  const image = await waitForOut(sim, (e) => e.message.type === "image");
  const { id, caption } = image.message.image as { id: string; caption: string };
  expect(caption).toContain("Llevas *4 de 6* sellos.");
  const res = await request(app).get(`/dev/whatsapp/media/${id}`).buffer(true).expect(200);
  expect(res.headers["content-type"]).toBe("image/png");
  expect(res.body.toString("hex", 0, 8)).toBe("89504e470d0a1a0a");
});
