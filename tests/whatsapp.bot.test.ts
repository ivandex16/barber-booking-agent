// A4: el bot. Usa un cliente de WhatsApp falso y una sesión falsa: no toca la red ni la base.

import type { ClientPromotion } from "../src/api/contract";
import { cardText, type Stamps } from "../src/whatsapp/clientCard";
import { BUTTONS, createBot, LINK_LIMIT_TEXT, type BarbershopInfo, type BotDeps } from "../src/whatsapp/bot";
import type { InboundMessage } from "../src/whatsapp/inbound";

const shop: BarbershopInfo = { name: "Filo Barber Club", address: "Calle 30 # 8-15, Cartagena", hours: "Martes a sábado, 9 a 7" };
const TOKEN = "t".repeat(43);

function setup(options: Pick<BotDeps, "pendingRating" | "releaseRating" | "assistant"> = {}) {
  const sent: Array<{ kind: string; m: any }> = [];
  const ok = async () => ({ messageId: "wamid.out" });
  const wa = {
    sendText: jest.fn(async (m: any) => (sent.push({ kind: "text", m }), ok())),
    sendButtons: jest.fn(async (m: any) => (sent.push({ kind: "buttons", m }), ok())),
    sendCtaUrl: jest.fn(async (m: any) => (sent.push({ kind: "cta", m }), ok())),
  };
  const createSession = jest.fn(async () => ({ token: TOKEN, expiresAt: new Date() }));
  const createClientLink = jest.fn(async () => ({ token: TOKEN }));
  const allowLink = jest.fn(async () => true);
  const log = jest.fn();
  const bot = createBot({ wa, createSession, createClientLink, allowLink, webUrl: "https://reservas.filo.example/", shop, log, ...options });
  return { bot, sent, wa, createSession, createClientLink, allowLink, log };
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
    expect(sent[0]!.m.buttons).toEqual([BUTTONS.book, BUTTONS.location, { id: "my_appointments", title: "Mis citas" }]);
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

describe("calificación pendiente", () => {
  test("hola recibe primero el saludo y luego el botón personal", async () => {
    const pendingRating = jest.fn(async () => ({ token: TOKEN }));
    const { bot, sent } = setup({ pendingRating });
    await bot(msg({}));
    expect(pendingRating).toHaveBeenCalledWith("3001234567");
    expect(sent).toMatchObject([
      { kind: "buttons", m: { body: expect.stringContaining("¡Hola") } },
      { kind: "cta", m: { to: "573001234567", buttonText: "Calificar", url: "https://reservas.filo.example/calificar?t=" + TOKEN } },
    ]);
  });

  test("espera a que se resuelva la confirmación y omite celulares extranjeros", async () => {
    let pending = false;
    const assistant = {
      hasPending: () => pending,
      handleText: async () => { pending = true; },
      handleButton: async () => { pending = false; return true; },
    };
    const pendingRating = jest.fn(async () => ({ token: TOKEN }));
    const { bot, sent } = setup({ pendingRating, assistant });
    await bot(msg({ from: "14155550123" }));
    await bot(msg({ text: "Corte mañana" }));
    expect(pendingRating).not.toHaveBeenCalled();
    await bot(msg({ kind: "button", buttonId: "confirm:yes" }));
    expect(sent.at(-1)!.m.buttonText).toBe("Calificar");
  });

  test.each(["reclamar", "enviar", "liberar"])("un fallo al %s conserva el saludo y protege el enlace", async (step) => {
    const error = new Error("Meta /calificar?t=" + TOKEN);
    const pendingRating = jest.fn(async () => ({ token: TOKEN }));
    const releaseRating = jest.fn(async () => {});
    const { bot, sent, wa, log } = setup({ pendingRating, releaseRating });
    if (step === "reclamar") pendingRating.mockRejectedValueOnce(error);
    else wa.sendCtaUrl.mockRejectedValueOnce(error);
    if (step === "liberar") releaseRating.mockRejectedValueOnce(error);
    await bot(msg({}));
    expect(sent).toMatchObject([{ kind: "buttons", m: { body: expect.stringContaining("¡Hola") } }]);
    if (step === "reclamar") expect(releaseRating).not.toHaveBeenCalled();
    else expect(releaseRating).toHaveBeenCalledWith(TOKEN);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("57******4567"));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Meta|calificar\?|573001234567|t{43}/);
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

describe("Mis citas", () => {
  test("el botón manda el enlace personal con la barbería y su vigencia", async () => {
    const { bot, sent, createClientLink, createSession, allowLink } = setup();
    await bot(msg({ kind: "button", buttonId: "my_appointments" }));
    expect(allowLink).toHaveBeenCalledWith("3001234567");
    expect(createClientLink).toHaveBeenCalledWith("3001234567");
    expect(createSession).not.toHaveBeenCalled();
    expect(sent).toEqual([{ kind: "cta", m: {
      to: "573001234567", buttonText: "Ver mis citas", footer: shop.name,
      url: `https://reservas.filo.example/mis-citas?t=${TOKEN}`, body: expect.stringContaining("vence en 24 horas"),
    } }]);
  });

  test("un número extranjero no consume cupo y el tope impide crear el enlace", async () => {
    const { bot, sent, allowLink, createClientLink } = setup();
    await bot(msg({ text: "mis citas", from: "14155550123" }));
    expect(sent[0]!.m.body).toContain("números de Colombia");
    expect(allowLink).not.toHaveBeenCalled();
    allowLink.mockResolvedValueOnce(false);
    await bot(msg({ text: "mis citas" }));
    expect(sent[1]!.m.body).toBe(LINK_LIMIT_TEXT);
    expect(createClientLink).not.toHaveBeenCalled();
  });

  test("si falla la creación, avisa sin registrar datos privados", async () => {
    const { bot, sent, createClientLink, log } = setup();
    createClientLink.mockRejectedValueOnce(new Error(`3001234567 ${TOKEN}`));
    await bot(msg({ text: "mis citas" }));
    expect(sent[0]!.m.body).toContain("Inténtalo más tarde");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("57******4567"));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(new RegExp(`3001234567|${TOKEN}`));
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
    const clientCard = jest.fn(async () => []);
    const hasActiveStamps = jest.fn(async () => true);
    const base = setup();
    const assistant = {
      hasPending: jest.fn(() => pending),
      handleButton: jest.fn(async (m: InboundMessage) => m.buttonId === "confirm:yes"),
      handleText: jest.fn(async () => {}),
    };
    const bot = createBot({ wa: base.wa, createSession: base.createSession, createClientLink: base.createClientLink,
      webUrl: "https://x.example", shop, assistant, clientCard, hasActiveStamps, log: () => {} });
    return { ...base, bot, assistant, clientCard, hasActiveStamps };
  }

  test.each(["mis citas", "mis reservas", "ver mis citas", "cancelar", "cancelar mi cita", "cambiar",
    "cambiar mi cita", "cambiar la hora", "mover mi cita", " ¿MÍS   CITAS?! "])("%s pide el enlace sin Gemini", async (text) => {
    const { bot, sent, assistant } = setupWithAssistant();
    await bot(msg({ text }));
    expect(sent[0]!.m.buttonText).toBe("Ver mis citas");
    expect(assistant.handleText).not.toHaveBeenCalled();
  });

  test.each(["ayuda", "necesito ayuda", "Hablar con una persona!"])("%s conserva la ayuda", async (text) => {
    const { bot, sent, assistant } = setupWithAssistant();
    await bot(msg({ text }));
    expect(sent[0]!.m.body).toContain("una persona del equipo");
    expect(assistant.handleText).not.toHaveBeenCalled();
  });

  test.each(["mis citas", "cancelar", "ayuda"])("con confirmación pendiente, %s va al asistente", async (text) => {
    const { bot, sent, assistant } = setupWithAssistant(true);
    await bot(msg({ text }));
    expect(assistant.handleText).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(0);
  });

  test.each(["sellos", "sello", "MI TARJETA", "tarjeta", "puntos", "¿CUÁNTOS llevo?", "cuantos sellos", "mis sellos", "ver mis sellos por favor"])(
    "%s consulta solo el celular del remitente", async (text) => {
      const { bot, sent, assistant, clientCard } = setupWithAssistant();
      await bot(msg({ text }));
      expect(clientCard).toHaveBeenCalledWith("3001234567");
      expect(sent[0]!.m.body).toContain("Todavía no tienes sellos en Filo Barber Club");
      expect(assistant.handleText).not.toHaveBeenCalled();
    },
  );

  test("enlace de mis sellos va al pedido de enlace", async () => {
    const { bot, sent, clientCard, assistant } = setupWithAssistant();
    await bot(msg({ text: "enlace de mis sellos" }));
    expect(clientCard).not.toHaveBeenCalled();
    expect(assistant.handleText).not.toHaveBeenCalled();
    expect(sent[0]!.kind).toBe("cta");
  });

  test.each([
    "sello de la cita", "el sello de mi cita", "sello en la cita", "¿Puedo pagar con tarjeta?",
    "Quiero saber si el sello de la cita cuenta", "¿Puedo pagar con tarjeta de crédito?",
    "quiero ver mis sellos por favor", "cuantos tengo", "sellos",
  ])(
    "otro pedido o confirmación pendiente → asistente (%s)", async (text) => {
      const { bot, clientCard, assistant } = setupWithAssistant(text === "sellos");
      await bot(msg({ text }));
      expect(clientCard).not.toHaveBeenCalled();
      expect(assistant.handleText).toHaveBeenCalledTimes(1);
    },
  );

  test("número extranjero y consulta fallida", async () => {
    const { bot, sent, clientCard } = setupWithAssistant();
    await bot(msg({ text: "sellos", from: "14155550123" }));
    expect(sent[0]!.m.body).toContain("números de Colombia");
    expect(clientCard).not.toHaveBeenCalled();
    clientCard.mockRejectedValueOnce(new Error("interno"));
    await bot(msg({ text: "sellos" }));
    expect(sent[1]!.m.body).toBe("No pudimos consultar tu tarjeta ahora. Intenta de nuevo más tarde.");
  });

  test("solo anuncia sellos activos, incluso si falla la consulta conserva los tres botones", async () => {
    const { bot, sent, hasActiveStamps } = setupWithAssistant();
    hasActiveStamps.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error());
    for (let i = 0; i < 3; i++) await bot(msg({}));
    expect(sent.map(({ m }) => m.body.includes("Escribe *sellos*"))).toEqual([true, false, false]);
    for (const { m } of sent) expect(m.buttons).toEqual(Object.values(BUTTONS));
  });

  test.each(["hola", "Hola!", "buenas", "Buenos días", "menú", "Menu"])("'%s' → menú con botones (no gasta Gemini)", async (t) => {
    const { bot, sent, assistant } = setupWithAssistant();
    await bot(msg({ text: t }));
    expect(sent[0]!.kind).toBe("buttons");
    expect(sent[0]!.m.body).toContain("También puedes escribirme");
    expect(assistant.handleText).not.toHaveBeenCalled();
  });

  test.each(["corte con Carlos mañana a las 4", "hola, ¿tienen cupo el sábado?", "quiero cancelar mi cita", "cancela la cita A003 por favor"])(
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

describe("imagen de la tarjeta", () => {
  const stamps: Stamps = { kind: "stamps", promotionId: "a", name: "Cortes", summary: "", stamps: 4, needed: 6,
    ready: false, rewardOn: "next", rewardSummary: "50 % de descuento", stampsExpiryMode: "each", expiresOn: null };
  const birthday: ClientPromotion = { kind: "birthday", name: "Fiesta", promotionId: "b", summary: "",
    rewardSummary: "20 %", celebration: "2027-03-09", from: "2027-03-06", to: "2027-03-12" };
  function imageBot(card: ClientPromotion[], images = true) {
    const { wa, createSession, createClientLink } = setup();
    const uploadMedia = jest.fn().mockResolvedValue({ mediaId: "png" });
    const sendImage = jest.fn().mockResolvedValue({ messageId: "out" });
    const renderStampCard = jest.fn().mockResolvedValue(new Uint8Array([1]));
    const log = jest.fn();
    const bot = createBot({ shop, wa: images ? { ...wa, uploadMedia, sendImage } : wa, webUrl: "https://web.test",
      createSession, createClientLink, clientCard: async () => card, renderStampCard: images ? renderStampCard : undefined, log });
    return { run: () => bot(msg({ text: "sellos" })), renderStampCard, uploadMedia, sendImage, log, sendText: wa.sendText };
  }

  test("imagen de la primera promoción de sellos, pie con todas", async () => {
    const card = [birthday, stamps, { ...stamps, name: "Barbas", promotionId: "c" }];
    const bot = imageBot(card);
    await bot.run();
    expect(bot.renderStampCard).toHaveBeenCalledWith(stamps, shop, "Mateo");
    expect(bot.uploadMedia).toHaveBeenCalledWith({ data: new Uint8Array([1]), mimeType: "image/png", filename: "sellos.png" });
    expect(bot.sendImage).toHaveBeenCalledWith({ to: "573001234567", mediaId: "png", caption: cardText(shop.name, card) });
    expect(bot.sendText).not.toHaveBeenCalled();
  });

  test("sin sellos, sin dependencias o con pie demasiado largo solo responde texto", async () => {
    for (const card of [[], [birthday], [stamps], [{ ...stamps, rewardSummary: "x".repeat(1025) }]]) {
      const bot = imageBot(card, card[0] !== stamps);
      await bot.run();
      expect(bot.renderStampCard).not.toHaveBeenCalled();
      expect(bot.sendImage).not.toHaveBeenCalled();
      expect(bot.sendText).toHaveBeenCalledWith({ to: "573001234567", body: cardText(shop.name, card) });
    }
  });

  test.each(["renderStampCard", "uploadMedia", "sendImage"] as const)("si falla %s conserva el texto y protege el registro", async (stage) => {
    const bot = imageBot([stamps]);
    bot[stage].mockRejectedValueOnce(new Error("Mateo 4 de 6"));
    await bot.run();
    expect(bot.sendText).toHaveBeenCalledTimes(1);
    expect(bot.sendText).toHaveBeenCalledWith({ to: "573001234567", body: cardText(shop.name, [stamps]) });
    expect(bot.log).toHaveBeenCalledWith(expect.stringContaining("57******4567"));
    expect(JSON.stringify(bot.log.mock.calls)).not.toMatch(/Mateo|4 de 6|573001234567/);
  });
});
