// Fase 6a del plan SaaS: cada barbería con su número de WhatsApp.
//   - El token se guarda cifrado y nunca vuelve al navegador.
//   - El dueño lo conecta desde el panel (se verifica con Meta antes de guardar).
//   - Cada mensaje lo atiende el bot de la barbería dueña del número al que llegó.

import request from "supertest";
import { createApp } from "../src/api/app";
import { WhatsAppStatus } from "../src/api/contract";
import { pool, resetDb } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { decryptSecret, encryptSecret } from "../src/api/secrets";
import { saveNumber, setVerifier, type NumberVerifier } from "../src/whatsapp/numbers";
import { createShopRuntimes, metaLines, simulatorLines } from "../src/whatsapp/setup";
import { createWhatsAppSimulator } from "../src/whatsapp/simulator";
import type { InboundMessage } from "../src/whatsapp/inbound";
import type { AppointmentView } from "../src/api/booking.service";

const KEY = "llave-de-prueba-de-32-caracteres-o-mas!!";
const PASSWORD = "clave-del-panel-1";
const W = "/panel/api/shops/filo/whatsapp";
const TOKEN = "EAAG-token-de-prueba-0123456789";
const app = createApp({ auth: { mailer: { send: async () => {} } } });
let hash: string;
let NORTE: string;

const okVerifier: NumberVerifier = async () => ({ ok: true, displayPhone: "+57 300 1234567", verifiedName: "Filo Barber Club" });

async function miembro(email: string, slug: string, role: "owner" | "staff" = "owner") {
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Persona', $2) RETURNING id`, [email, hash]);
  await pool.query(`INSERT INTO shop_members (shop_id, owner_id, role) SELECT id, $1, $2 FROM shops WHERE slug = $3`, [rows[0]!.id, role, slug]);
  const agent = request.agent(app);
  expect((await agent.post("/auth/login").send({ email, password: PASSWORD })).status).toBe(200);
  return agent;
}

const ENV_KEYS = ["WHATSAPP_TOKEN_KEY", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TOKEN"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
});
beforeEach(async () => {
  await resetDb();
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO shops (slug, name) VALUES ('norte', 'Barbería Norte') RETURNING id`);
  NORTE = rows[0]!.id;
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.WHATSAPP_TOKEN_KEY = KEY;
  setVerifier(okVerifier);
});
afterAll(async () => {
  setVerifier(undefined);
  for (const k of ENV_KEYS) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
});

describe("cifrado del token", () => {
  test("ida y vuelta; con otra llave o alterado no se lee", () => {
    const stored = encryptSecret(TOKEN);
    expect(stored).not.toContain(TOKEN);
    expect(stored).not.toBe(encryptSecret(TOKEN)); // IV aleatorio: dos cifrados del mismo texto no se parecen
    expect(decryptSecret(stored)).toBe(TOKEN);
    expect(() => decryptSecret(stored, { WHATSAPP_TOKEN_KEY: "otra-llave-distinta-de-32-caracteres!!" })).toThrow();
    const [v, iv, tag, data] = stored.split(".");
    const tampered = [v, iv, tag, (data![0] === "A" ? "B" : "A") + data!.slice(1)].join(".");
    expect(() => decryptSecret(tampered)).toThrow();
  });
});

describe("panel → Ajustes → WhatsApp", () => {
  test("conectar: verifica con Meta, guarda cifrado y nunca devuelve el token", async () => {
    const owner = await miembro("dueno@filo.co", "filo");
    expect(WhatsAppStatus.parse((await owner.get(W)).body)).toMatchObject({ connected: false, source: null, canConnect: true });

    const res = await owner.put(W).send({ phoneNumberId: "123456789012345", token: TOKEN });
    expect(res.status).toBe(200);
    expect(WhatsAppStatus.parse(res.body)).toMatchObject({
      connected: true,
      source: "panel",
      phoneNumberId: "123456789012345",
      displayPhone: "+57 300 1234567",
      verifiedName: "Filo Barber Club",
    });
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
    const { rows } = await pool.query(`SELECT token_encrypted FROM shop_whatsapp`);
    expect(rows[0].token_encrypted).not.toContain(TOKEN);
    expect(decryptSecret(rows[0].token_encrypted)).toBe(TOKEN);

    expect((await owner.delete(W)).body).toMatchObject({ connected: false });
    expect((await pool.query(`SELECT 1 FROM shop_whatsapp`)).rowCount).toBe(0);
  });

  test("Meta rechaza el token → 400 con el motivo, y no se guarda nada", async () => {
    setVerifier(async () => ({ ok: false, reason: "REJECTED", message: "Meta no aceptó ese Phone number ID o ese token." }));
    const owner = await miembro("dueno@filo.co", "filo");
    const res = await owner.put(W).send({ phoneNumberId: "123456789012345", token: TOKEN });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("Meta no aceptó");
    expect((await pool.query(`SELECT 1 FROM shop_whatsapp`)).rowCount).toBe(0);
  });

  test("datos mal escritos → 400 sin preguntarle a Meta", async () => {
    const verifier = jest.fn(okVerifier);
    setVerifier(verifier);
    const owner = await miembro("dueno@filo.co", "filo");
    expect((await owner.put(W).send({ phoneNumberId: "+57 300", token: TOKEN })).status).toBe(400);
    expect((await owner.put(W).send({ phoneNumberId: "123456789012345", token: "corto" })).status).toBe(400);
    expect(verifier).not.toHaveBeenCalled();
  });

  test("el mismo número no puede quedar en dos barberías", async () => {
    await saveNumber(NORTE, { phoneNumberId: "123456789012345", token: TOKEN, displayPhone: null, verifiedName: null });
    const owner = await miembro("dueno@filo.co", "filo");
    const res = await owner.put(W).send({ phoneNumberId: "123456789012345", token: TOKEN });
    expect(res.status).toBe(409);
  });

  test("sin WHATSAPP_TOKEN_KEY no se puede conectar (503) y el panel lo sabe", async () => {
    delete process.env.WHATSAPP_TOKEN_KEY;
    const owner = await miembro("dueno@filo.co", "filo");
    expect((await owner.get(W)).body.canConnect).toBe(false);
    expect((await owner.put(W).send({ phoneNumberId: "123456789012345", token: TOKEN })).status).toBe(503);
  });

  test("el número de las variables (demo) se muestra conectado solo en la barbería por defecto", async () => {
    process.env.WHATSAPP_PHONE_NUMBER_ID = "999000111222";
    process.env.WHATSAPP_TOKEN = TOKEN;
    const owner = await miembro("dueno@filo.co", "filo");
    expect((await owner.get(W)).body).toMatchObject({ connected: true, source: "platform", phoneNumberId: "999000111222" });
    const otro = await miembro("dueno@norte.co", "norte");
    expect((await otro.get("/panel/api/shops/norte/whatsapp")).body).toMatchObject({ connected: false });
    expect((await otro.put("/panel/api/shops/norte/whatsapp").send({ phoneNumberId: "999000111222", token: TOKEN })).status).toBe(409);
  });

  test("permisos: empleado ve pero no cambia; sin sesión 401", async () => {
    expect((await request(app).get(W)).status).toBe(401);
    const staff = await miembro("staff@filo.co", "filo", "staff");
    expect((await staff.get(W)).status).toBe(200);
    expect((await staff.put(W).send({ phoneNumberId: "123456789012345", token: TOKEN })).status).toBe(403);
    expect((await staff.delete(W)).status).toBe(403);
  });
});

describe("cada mensaje lo atiende la barbería del número", () => {
  /** Graph API falsa: guarda a qué número y con qué token se envió cada mensaje. */
  function fakeGraph() {
    const sent: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
    const fetchFn = (async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith("/media")) return new Response(JSON.stringify({ id: "MEDIA_1" }), { status: 200, headers: { "Content-Type": "application/json" } });
      sent.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") ?? "", body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(JSON.stringify({ messages: [{ id: "wamid.out" }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    return { sent, fetchFn };
  }
  const hola = (phoneNumberId: string | null): InboundMessage => ({
    wamid: `wamid.${Math.random()}`,
    from: "573001234567",
    phoneNumberId,
    profileName: "Mateo",
    sentAt: new Date(),
    kind: "text",
    text: "hola",
  });
  const env = { PUBLIC_WEB_URL: "https://reservas.test" } as NodeJS.ProcessEnv;
  const quiet = () => {};

  test("número de Norte → responde Norte, desde su número y con su token", async () => {
    await saveNumber(NORTE, { phoneNumberId: "111111111111", token: "token-de-norte-0123456789", displayPhone: null, verifiedName: null });
    const { sent, fetchFn } = fakeGraph();
    const rt = createShopRuntimes({ lines: metaLines(env, fetchFn), env, createAgent: () => undefined, log: quiet });
    await rt.onMessage(hola("111111111111"));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toContain("/111111111111/messages");
    expect(sent[0]!.auth).toBe("Bearer token-de-norte-0123456789");
    expect(JSON.stringify(sent[0]!.body)).toContain("Barbería Norte");
  });

  test("número de las variables → la barbería por defecto (la demo de siempre); número desconocido → se ignora", async () => {
    const { sent, fetchFn } = fakeGraph();
    const metaEnv = { ...env, WHATSAPP_PHONE_NUMBER_ID: "999000111222", WHATSAPP_TOKEN: "token-de-la-demo-0123456789" };
    const rt = createShopRuntimes({ lines: metaLines(metaEnv, fetchFn), env: metaEnv, createAgent: () => undefined, log: quiet });
    await rt.onMessage(hola("999000111222"));
    expect(JSON.stringify(sent[0]!.body)).toContain("Filo Barber Club");
    await rt.onMessage(hola("555555555555"));
    expect(sent).toHaveLength(1);
  });

  test("la confirmación de una reserva web sale del número de la barbería del enlace", async () => {
    await saveNumber(NORTE, { phoneNumberId: "111111111111", token: "token-de-norte-0123456789", displayPhone: null, verifiedName: null });
    const { sent, fetchFn } = fakeGraph();
    const rt = createShopRuntimes({ lines: metaLines(env, fetchFn), env, createAgent: () => undefined, log: quiet });
    const cita = { id: "A001", barber: "Pedro", barberPhotoUrl: null, service: "Corte", priceCOP: 20000, clientName: "Mateo", clientPhone: "3001234567", start: "2026-12-22T10:00:00-05:00", end: "2026-12-22T10:30:00-05:00", status: "booked" } as AppointmentView;
    await rt.onSessionBooked(cita, NORTE);
    expect(sent.some((s) => s.url.includes("/111111111111/"))).toBe(true);
    const filo = (await pool.query<{ id: string }>(`SELECT id FROM shops WHERE slug = 'filo'`)).rows[0]!.id;
    sent.length = 0;
    await rt.onSessionBooked(cita, filo); // Filo no tiene número conectado (ni variables): no se envía nada
    expect(sent).toHaveLength(0);
  });

  test("calificar usa un botón de la línea de la barbería y señala si no hay línea", async () => {
    await saveNumber(NORTE, { phoneNumberId: "111111111111", token: TOKEN, displayPhone: null, verifiedName: null });
    const { sent, fetchFn } = fakeGraph();
    const rt = createShopRuntimes({ lines: metaLines(env, fetchFn), env, log: quiet });
    const event = { phone: "3100000001", token: "x".repeat(43) };
    await rt.onCharged(event, NORTE);
    expect(sent[0]!.url).toContain("/111111111111/messages");
    expect(sent[0]!.body).toMatchObject({ type: "interactive", interactive: { type: "cta_url",
      action: { parameters: { display_text: "Calificar", url: expect.stringContaining("/calificar?t=" + event.token) } } } });
    const filo = (await pool.query("SELECT id FROM shops WHERE slug='filo'")).rows[0].id;
    await expect(rt.onCharged(event, filo)).rejects.toThrow("WhatsApp");
    expect(sent).toHaveLength(1);
  });

  test("el cambio sale de Norte, sin línea solo registra y un fallo de envío no se propaga", async () => {
    await saveNumber(NORTE, { phoneNumberId: "111111111111", token: TOKEN, displayPhone: null, verifiedName: null });
    const { sent, fetchFn } = fakeGraph();
    const log = jest.fn();
    const lines = metaLines(env, fetchFn);
    const rt = createShopRuntimes({ lines, env, log });
    const appointment: AppointmentView = { id: "A003", barber: "Pedro", barberPhotoUrl: null, service: "Corte", priceCOP: 20000,
      clientName: "Mateo", clientPhone: "3001234567", start: "2026-12-22T10:00:00-05:00", end: "2026-12-22T10:30:00-05:00", status: "booked", offer: null };
    const event = { type: "move", appointment, previousStart: "2026-12-21T09:00:00-05:00" } as const;
    await rt.onClientChanged(event, NORTE);
    expect(sent[0]!.url).toContain("/111111111111/messages");
    expect(sent[0]!.body).toMatchObject({ type: "text", text: { body: expect.stringContaining("Barbería Norte") } });
    const filo = (await pool.query("SELECT id FROM shops WHERE slug = 'filo'")).rows[0].id;
    await rt.onClientChanged(event, filo);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("no tiene WhatsApp"));
    const line = await lines.byShop(NORTE);
    jest.spyOn(line!.wa, "sendText").mockRejectedValueOnce(new Error("fuera de las 24 horas"));
    await expect(rt.onClientChanged(event, NORTE)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("no se pudo avisar"));
    expect(sent).toHaveLength(1);
  });

  test("simulador: ?shop=norte le escribe al número de Norte", async () => {
    const sim = createWhatsAppSimulator({ appSecret: "x", deliver: async () => 200 });
    const rt = createShopRuntimes({ lines: simulatorLines(sim.fetch), env, createAgent: () => undefined, log: quiet });
    await rt.onMessage(hola("SIM-norte"));
    await rt.onMessage(hola("SIMULATOR"));
    const out = sim.messages().filter((e) => e.direction === "out");
    expect(out.map((e) => e.line)).toEqual(["SIM-norte", "SIMULATOR"]);
    expect(JSON.stringify(out[0]!.message)).toContain("Barbería Norte");
    expect(JSON.stringify(out[1]!.message)).toContain("Filo Barber Club");
  });
});
