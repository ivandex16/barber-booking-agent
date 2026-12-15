// A4: el bot. Usa un cliente de WhatsApp falso y una sesión falsa: no toca la red ni la base.

import { BUTTONS, createBot, type BarbershopInfo } from "../src/whatsapp/bot";
import type { InboundMessage } from "../src/whatsapp/inbound";

const shop: BarbershopInfo = { name: "Filo Barber Club", address: "Calle 30 # 8-15, Cartagena", hours: "Martes a sábado, 9 a 7" };
const TOKEN = "t".repeat(43);

function setup() {
  const sent: Array<{ kind: string; m: any }> = [];
  const ok = async () => ({ messageId: "wamid.out" });
  const wa = {
    sendText: jest.fn(async (m: any) => (sent.push({ kind: "text", m }), ok())),
    sendButtons: jest.fn(async (m: any) => (sent.push({ kind: "buttons", m }), ok())),
    sendCtaUrl: jest.fn(async (m: any) => (sent.push({ kind: "cta", m }), ok())),
  };
  const createSession = jest.fn(async () => ({ token: TOKEN, expiresAt: new Date() }));
  const bot = createBot({ wa, createSession, webUrl: "https://reservas.filo.example/", shop, log: () => {} });
  return { bot, sent, wa, createSession };
}

const msg = (over: Partial<InboundMessage>): InboundMessage => ({
  wamid: "wamid.in",
  from: "573001234567",
  profileName: "Mateo Pérez",
  sentAt: new Date(),
  kind: "text",
  text: "hola",
  ...over,
});

describe("saludo", () => {
  test("sin asistente (sin Gemini), cualquier texto → saludo por el primer nombre con los 3 botones", async () => {
    const { bot, sent } = setup();
    await bot(msg({ text: "Buenas, quiero un corte" }));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.kind).toBe("buttons");
    expect(sent[0]!.m.to).toBe("573001234567");
    expect(sent[0]!.m.body).toContain("¡Hola, Mateo! 👋");
    expect(sent[0]!.m.body).toContain("Filo Barber Club");
    expect(sent[0]!.m.buttons.map((b: any) => b.id)).toEqual(["book", "location", "help"]);
  });

  test("sin nombre de perfil → '¡Hola!' sin nombre", async () => {
    const { bot, sent } = setup();
    await bot(msg({ profileName: null }));
    expect(sent[0]!.m.body).toContain("¡Hola! 👋");
  });

  test("los títulos de los botones caben en el límite de Meta (20)", () => {
    for (const b of Object.values(BUTTONS)) expect(b.title.length).toBeLessThanOrEqual(20);
  });
});

describe("Agendar cita", () => {
  test("crea una sesión con el celular local y el nombre, y manda el enlace", async () => {
    const { bot, sent, createSession } = setup();
    await bot(msg({ kind: "button", buttonId: "book", buttonTitle: "Agendar cita" }));
    expect(createSession).toHaveBeenCalledWith({ clientPhone: "3001234567", clientName: "Mateo Pérez" });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.kind).toBe("cta");
    expect(sent[0]!.m.url).toBe(`https://reservas.filo.example/reservar?t=${TOKEN}`); // sin doble "/"
    expect(sent[0]!.m.buttonText).toBe("Reservar cita");
    expect(sent[0]!.m.body).toContain("vence en 30 minutos");
  });

  test("número de otro país → aviso y NO se crea sesión", async () => {
    const { bot, sent, createSession } = setup();
    await bot(msg({ from: "14155550123", kind: "button", buttonId: "book" }));
    expect(createSession).not.toHaveBeenCalled();
    expect(sent[0]!.kind).toBe("text");
    expect(sent[0]!.m.body).toContain("números de Colombia");
  });

  test("si falla crear la sesión, el error sube (el webhook lo registra) y no se manda enlace", async () => {
    const { bot, sent, createSession } = setup();
    createSession.mockRejectedValueOnce(new Error("Postgres caído"));
    await expect(bot(msg({ kind: "button", buttonId: "book" }))).rejects.toThrow("Postgres caído");
    expect(sent).toHaveLength(0);
  });
});

describe("otros botones y mensajes", () => {
  test("Ver ubicación → dirección y horario", async () => {
    const { bot, sent } = setup();
    await bot(msg({ kind: "button", buttonId: "location" }));
    expect(sent[0]!.kind).toBe("text");
    expect(sent[0]!.m.body).toContain("Calle 30 # 8-15");
    expect(sent[0]!.m.body).toContain("Martes a sábado");
  });

  test("Necesito ayuda → cómo hablar con una persona", async () => {
    const { bot, sent } = setup();
    await bot(msg({ kind: "button", buttonId: "help" }));
    expect(sent[0]!.m.body).toContain("una persona del equipo");
  });

  test("botón desconocido (de un mensaje viejo) → vuelve al saludo", async () => {
    const { bot, sent } = setup();
    await bot(msg({ kind: "button", buttonId: "boton-que-ya-no-existe" }));
    expect(sent[0]!.kind).toBe("buttons");
  });

  test("foto o audio → aviso + saludo con botones", async () => {
    const { bot, sent } = setup();
    await bot(msg({ kind: "unsupported", originalType: "audio" }));
    expect(sent[0]!.kind).toBe("buttons");
    expect(sent[0]!.m.body).toContain("solo entiendo mensajes de texto");
  });
});

describe("con asistente de Gemini (A7)", () => {
  function setupWithAssistant(pending = false) {
    const base = setup();
    const assistant = {
      hasPending: jest.fn(() => pending),
      handleButton: jest.fn(async (m: InboundMessage) => m.buttonId === "confirm:yes"),
      handleText: jest.fn(async () => {}),
    };
    const bot = createBot({ wa: base.wa, createSession: base.createSession, webUrl: "https://x.example", shop, assistant, log: () => {} });
    return { ...base, bot, assistant };
  }

  test.each(["hola", "Hola!", "buenas", "Buenos días", "menú", "Menu"])("'%s' → menú con botones (no gasta Gemini)", async (t) => {
    const { bot, sent, assistant } = setupWithAssistant();
    await bot(msg({ text: t }));
    expect(sent[0]!.kind).toBe("buttons");
    expect(sent[0]!.m.body).toContain("También puedes escribirme");
    expect(assistant.handleText).not.toHaveBeenCalled();
  });

  test.each(["corte con Carlos mañana a las 4", "hola, ¿tienen cupo el sábado?", "quiero cancelar mi cita"])(
    "'%s' → agente",
    async (t) => {
      const { bot, sent, assistant } = setupWithAssistant();
      await bot(msg({ text: t }));
      expect(assistant.handleText).toHaveBeenCalledTimes(1);
      expect(sent).toHaveLength(0);
    },
  );

  test("'hola' con un ✅/❌ pendiente → va al asistente (no interrumpe la confirmación)", async () => {
    const { bot, assistant } = setupWithAssistant(true);
    await bot(msg({ text: "hola" }));
    expect(assistant.handleText).toHaveBeenCalledTimes(1);
  });

  test.each(["mándame el link", "Hola, necesito un enlace nuevo para reservar", "pásame la liga porfa"])(
    "'%s' → enlace nuevo directo, sin Gemini",
    async (t) => {
      const { bot, sent, assistant, createSession } = setupWithAssistant();
      await bot(msg({ text: t }));
      expect(createSession).toHaveBeenCalledWith({ clientPhone: "3001234567", clientName: "Mateo Pérez" });
      expect(sent[0]!.kind).toBe("cta");
      expect(assistant.handleText).not.toHaveBeenCalled();
    },
  );

  test("pedido de enlace con ✅/❌ pendiente → lo atiende el asistente", async () => {
    const { bot, sent, assistant } = setupWithAssistant(true);
    await bot(msg({ text: "mándame el link" }));
    expect(assistant.handleText).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(0);
  });

  test("'menú' siempre muestra los botones, aunque haya conversación", async () => {
    const { bot, sent } = setupWithAssistant(true);
    await bot(msg({ text: "menu" }));
    expect(sent[0]!.kind).toBe("buttons");
  });

  test("botón ✅ → lo maneja el asistente; 'Agendar cita' sigue mandando el enlace", async () => {
    const { bot, sent, assistant } = setupWithAssistant();
    await bot(msg({ kind: "button", buttonId: "confirm:yes" }));
    expect(sent).toHaveLength(0);
    await bot(msg({ kind: "button", buttonId: BUTTONS.book.id }));
    expect(assistant.handleButton).toHaveBeenCalledTimes(2);
    expect(sent[0]!.kind).toBe("cta");
  });
});

test("sin asistente, pedir el enlace también lo manda directo", async () => {
  const { bot, sent } = setup();
  await bot(msg({ text: "necesito el link para reservar" }));
  expect(sent[0]!.kind).toBe("cta");
});
