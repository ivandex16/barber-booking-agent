// SEC-06: topes de mensajes al agente y de enlaces de reserva.
import { pool, resetDb } from "../src/api/db";
import { createUsageLimits } from "../src/api/usage";
import { createWhatsAppAssistant } from "../src/whatsapp/assistant";
import { createBookingLinkSender, LINK_LIMIT_TEXT } from "../src/whatsapp/bot";

const SHOP = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const PHONE = "3001234567";
const PHONE_2 = "3007654321";
/** 10:00 a. m. en Bogotá. */
const NOON = Date.parse("2026-03-10T15:00:00Z");
const clock = (start = NOON) => {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
};
const limits = (env: Record<string, string>, c = clock()) => createUsageLimits(env, c.now);
const counters = async () => (await pool.query<{ key: string; count: number }>(`SELECT key, count FROM usage_counters ORDER BY key`)).rows;

beforeEach(resetDb);

describe("mensajes al agente", () => {
  test("tope por celular: no afecta a otro celular ni a otra barbería", async () => {
    const l = limits({ AGENT_DAILY_PER_PHONE: "2" });
    expect(await l.agentTurn(SHOP, PHONE)).toBe(true);
    expect(await l.agentTurn(SHOP, PHONE)).toBe(true);
    expect(await l.agentTurn(SHOP, PHONE)).toBe(false);
    expect(await l.agentTurn(SHOP, PHONE_2)).toBe(true);
    expect(await l.agentTurn(OTHER, PHONE)).toBe(true);
  });

  test("tope por barbería y tope de todo el SaaS", async () => {
    const byShop = limits({ AGENT_DAILY_PER_SHOP: "1" });
    expect(await byShop.agentTurn(SHOP, PHONE)).toBe(true);
    expect(await byShop.agentTurn(SHOP, PHONE_2)).toBe(false);
    expect(await byShop.agentTurn(OTHER, PHONE)).toBe(true);

    await resetDb();
    const global = limits({ AGENT_DAILY_GLOBAL: "1" });
    expect(await global.agentTurn(SHOP, PHONE)).toBe(true);
    expect(await global.agentTurn(OTHER, PHONE_2)).toBe(false);
  });

  test("un rechazo no le gasta cupo a la barbería ni al SaaS", async () => {
    const l = limits({ AGENT_DAILY_PER_PHONE: "1" });
    await l.agentTurn(SHOP, PHONE);
    await l.agentTurn(SHOP, PHONE);
    await l.agentTurn(SHOP, PHONE);
    expect((await counters()).map((r) => r.count)).toEqual([1, 1, 1]);
  });

  test("el día es el de Bogotá y los contadores viejos se borran", async () => {
    const c = clock(Date.parse("2026-03-11T04:00:00Z")); // 11 p. m. del día 10 en Bogotá
    const l = limits({ AGENT_DAILY_PER_PHONE: "1" }, c);
    expect(await l.agentTurn(SHOP, PHONE)).toBe(true);
    c.advance(30 * 60_000);
    expect(await l.agentTurn(SHOP, PHONE)).toBe(false);
    c.advance(31 * 60_000); // ya es el día 11 en Bogotá
    expect(await l.agentTurn(SHOP, PHONE)).toBe(true);
    expect(await counters()).toHaveLength(3); // las del día 10 ya no están
  });

  test("no se guarda el celular y un valor inválido usa el de por defecto", async () => {
    const l = limits({ AGENT_DAILY_PER_PHONE: "0", AGENT_DAILY_PER_SHOP: "abc" });
    expect(await l.agentTurn(SHOP, PHONE)).toBe(true);
    expect(JSON.stringify(await counters())).not.toContain(PHONE);
  });

  test("muchos mensajes a la vez no se pasan del tope", async () => {
    const l = limits({ AGENT_DAILY_PER_PHONE: "5" });
    const results = await Promise.all(Array.from({ length: 20 }, () => l.agentTurn(SHOP, PHONE)));
    expect(results.filter(Boolean)).toHaveLength(5);
  });
});

describe("enlaces de reserva", () => {
  test("3 por hora y 10 por día", async () => {
    const c = clock();
    const l = limits({}, c);
    let sent = 0;
    for (let hour = 0; hour < 5; hour++) {
      for (let i = 0; i < 5; i++) if (await l.bookingLink(SHOP, PHONE)) sent++;
      if (hour === 0) expect(sent).toBe(3);
      c.advance(3_600_000);
    }
    expect(sent).toBe(10);
  });

  function sender(allow: boolean) {
    const createSession = jest.fn(async () => ({ token: "t".repeat(43), expiresAt: new Date() }));
    const wa = { sendText: jest.fn(async (_m: { to: string; body: string }) => ({})), sendCtaUrl: jest.fn(async () => ({})) };
    const send = createBookingLinkSender({
      wa: wa as never,
      createSession,
      webUrl: "http://web.test",
      shop: { name: "Filo", address: "", hours: "" },
      allowLink: async () => allow,
      log: () => {},
    });
    return { send, wa, createSession };
  }

  test("sobre el tope no se crea sesión y se avisa; si el cliente no lo pidió, silencio", async () => {
    const { send, wa, createSession } = sender(false);
    await send(`57${PHONE}`, "Ana");
    expect(wa.sendText).toHaveBeenCalledWith({ to: `57${PHONE}`, body: LINK_LIMIT_TEXT });
    await send(`57${PHONE}`, "Ana", "Mira", { quiet: true });
    expect(wa.sendText).toHaveBeenCalledTimes(1);
    expect(createSession).not.toHaveBeenCalled();
    expect(wa.sendCtaUrl).not.toHaveBeenCalled();
  });
});

describe("asistente sobre el tope", () => {
  test.each([
    ["responde que no", async () => false],
    [
      "no se puede revisar",
      async () => {
        throw new Error("sin base");
      },
    ],
  ])("si %s, no se llama a Gemini", async (_name, allowTurn) => {
    const send = jest.fn(async () => "hola");
    const sent: string[] = [];
    const assistant = createWhatsAppAssistant({
      wa: {
        sendText: (async (m: { body: string }) => void sent.push(m.body)) as never,
        sendButtons: (async () => {}) as never,
      },
      createAgent: () => ({ send }),
      findAppointment: async () => undefined,
      allowTurn,
      limitMessage: "Tope de hoy.",
      log: () => {},
    });
    const from = `57${PHONE}`;
    await assistant.handleText({ wamid: "w1", from, profileName: "Ana", kind: "text", text: "quiero un corte" } as never);
    await assistant.whenIdle(from);
    expect(send).not.toHaveBeenCalled();
    expect(sent[0]).toContain("Tope de hoy.");
  });
});
