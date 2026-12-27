// A7: asistente de WhatsApp con el agente. Agente FALSO: no hay Gemini ni Postgres.
// Se prueba lo que hace NUESTRO código: botones Sí/No, esperar la respuesta, reglas del celular,
// una conversación por cliente, orden de los mensajes y límites.

import type { AppointmentView } from "../src/api/booking.service";
import type { InboundMessage } from "../src/whatsapp/inbound";
import {
  type AgentContext,
  catalogForPrompt,
  channelInstructions,
  CONFIRM_BUTTONS,
  createWhatsAppAssistant,
  LINK_TOOL,
  toWhatsAppText,
} from "../src/whatsapp/assistant";

const FROM = "573001234567";

const text = (body: string, from = FROM, profileName: string | null = "Mateo Pérez"): InboundMessage => ({
  wamid: `wamid.${Math.random()}`,
  from,
  profileName,
  sentAt: new Date(),
  kind: "text",
  text: body,
  originalType: "text",
});
const button = (id: string, from = FROM): InboundMessage => ({
  wamid: `wamid.${Math.random()}`,
  from,
  profileName: "Mateo Pérez",
  sentAt: new Date(),
  kind: "button",
  buttonId: id,
  buttonTitle: id,
  originalType: "interactive",
});

/** Espera a que se cumpla una condición (los turnos del agente corren en segundo plano). */
async function until(cond: () => boolean, ms = 1000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("until: se acabó el tiempo");
    await new Promise((r) => setTimeout(r, 5));
  }
}

/**
 * Arma un asistente cuyo agente responde con `script(texto, ctx)`.
 * El script puede usar ctx.confirm / ctx.guardArgs / ctx.onToolResult como lo haría BookingAgent.
 */
function setup(script: (text: string, ctx: AgentContext) => Promise<string>, extra: Partial<Parameters<typeof createWhatsAppAssistant>[0]> = {}) {
  const sent: Array<{ kind: "text" | "buttons"; to: string; body: string; buttons?: Array<{ id: string }> }> = [];
  const wa = {
    sendText: jest.fn(async (m: { to: string; body: string }) => {
      sent.push({ kind: "text", ...m });
      return { messageId: "t" };
    }),
    sendButtons: jest.fn(async (m: { to: string; body: string; buttons: Array<{ id: string; title: string }> }) => {
      sent.push({ kind: "buttons", ...m });
      return { messageId: "b" };
    }),
  };
  const contexts: AgentContext[] = [];
  const createAgent = jest.fn((ctx: AgentContext) => {
    contexts.push(ctx);
    return { send: (t: string) => script(t, ctx) };
  });
  const assistant = createWhatsAppAssistant({
    wa,
    createAgent,
    findAppointment: async (id) => (id === "A001" ? { clientPhone: "3001234567" } : id === "A002" ? { clientPhone: "3119998877" } : undefined),
    log: () => {},
    ...extra,
  });
  return { assistant, sent, createAgent, contexts };
}

const RESUMEN = "Vas a RESERVAR esta cita:\n  Barbero:  Carlos\n  Servicio: Corte (30 min)";

describe("formato", () => {
  test("**negrita** de Gemini → *negrita* de WhatsApp, viñetas y sin títulos", () => {
    expect(toWhatsAppText("## Horarios\n**Carlos** tiene:\n- 10:00\n* 11:00\n\n\n\nListo")).toBe(
      "Horarios\n*Carlos* tiene:\n• 10:00\n• 11:00\n\nListo",
    );
  });

  test("las instrucciones del canal llevan el celular y el nombre, y piden no preguntar el celular", () => {
    const t = channelInstructions("3001234567", "Mateo");
    expect(t).toContain("3001234567");
    expect(t).toContain("Mateo");
    expect(t).toContain("No se lo pidas");
  });
});

describe("catálogo en el prompt (una llamada menos a Gemini)", () => {
  const data = {
    barberos: [{ id: "carlos", nombre: "Carlos", diasDeTrabajo: [2, 3, 6] }],
    servicios: [{ id: "corte", nombre: "Corte", duracionMin: 30, precioCOP: 25000 }],
  };

  test("catalogForPrompt: ids, días, duración y precio, y pide no llamar listarBarberosYServicios", () => {
    const t = catalogForPrompt(data);
    expect(t).toContain("NO llames listarBarberosYServicios");
    expect(t).toContain("barbero id=carlos: Carlos, trabaja mar, mié, sáb");
    expect(t).toContain("servicio id=corte: Corte, 30 min, $25000 COP");
  });

  test("catalogForPrompt: si el barbero trae su horario en texto (fase 4), usa ese", () => {
    const t = catalogForPrompt({
      ...data,
      barberos: [{ id: "carlos-2", nombre: "Carlos", diasDeTrabajo: [2], horario: "martes de 9:00 a 12:00 y de 14:00 a 19:00" }],
    });
    expect(t).toContain("barbero id=carlos-2: Carlos, trabaja martes de 9:00 a 12:00 y de 14:00 a 19:00");
  });

  test("catalogForPrompt: si el barbero trae sus servicios (fase 5a), los lista", () => {
    const t = catalogForPrompt({ ...data, barberos: [{ id: "luis", nombre: "Luis", diasDeTrabajo: [3], servicios: ["corte"] }] });
    expect(t).toContain("barbero id=luis: Luis, trabaja mié; hace: corte");
  });

  test("el agente recibe el catálogo en sus instrucciones; si falla, sigue sin él", async () => {
    const { assistant, contexts } = setup(async () => "ok", { catalog: async () => catalogForPrompt(data) });
    await assistant.handleText(text("hola"));
    expect(contexts[0]!.extraInstructions).toContain("barbero id=carlos");

    const roto = setup(async () => "ok", { catalog: async () => Promise.reject(new Error("db caída")) });
    await roto.assistant.handleText(text("hola"));
    await roto.assistant.whenIdle(FROM);
    expect(roto.contexts[0]!.extraInstructions).not.toContain("barbero id=");
  });
});

describe("conversación", () => {
  test("texto → agente → respuesta en formato WhatsApp", async () => {
    const { assistant, sent } = setup(async (t) => `Recibí **${t}**`);
    await assistant.handleText(text("¿qué horarios hay el viernes?"));
    await assistant.whenIdle(FROM);
    expect(sent).toEqual([{ kind: "text", to: FROM, body: "Recibí *¿qué horarios hay el viernes?*" }]);
  });

  test("una conversación (un agente) por cliente, y se reutiliza entre mensajes", async () => {
    const { assistant, createAgent } = setup(async () => "ok");
    await assistant.handleText(text("hola"));
    await assistant.handleText(text("¿y el sábado?"));
    await assistant.handleText(text("hola", "573119998877"));
    await assistant.whenIdle(FROM);
    expect(createAgent).toHaveBeenCalledTimes(2);
  });

  test("tras 30 min sin mensajes, la conversación empieza de cero", async () => {
    let t = 0;
    const { assistant, createAgent } = setup(async () => "ok", { now: () => t });
    await assistant.handleText(text("hola"));
    await assistant.whenIdle(FROM);
    t += 31 * 60_000;
    expect(assistant.isActive(FROM)).toBe(false);
    await assistant.handleText(text("hola otra vez"));
    await assistant.whenIdle(FROM);
    expect(createAgent).toHaveBeenCalledTimes(2);
  });

  test("los mensajes de un cliente se atienden en orden, aunque el primero tarde más", async () => {
    const order: string[] = [];
    const { assistant } = setup(async (t) => {
      await new Promise((r) => setTimeout(r, t === "primero" ? 40 : 1));
      order.push(t);
      return t;
    });
    await assistant.handleText(text("primero"));
    await assistant.handleText(text("segundo"));
    await assistant.whenIdle(FROM);
    expect(order).toEqual(["primero", "segundo"]);
  });

  test("mensaje muy largo o número de otro país: no llega al agente", async () => {
    const { assistant, sent, createAgent } = setup(async () => "ok");
    await assistant.handleText(text("a".repeat(501)));
    await assistant.handleText(text("hola", "14155550123"));
    expect(createAgent).not.toHaveBeenCalled();
    expect(sent.map((s) => s.body).join(" ")).toMatch(/muy largo.*Colombia/s);
  });

  test("si el agente tarda, avisa '⏳ Un momento' antes de la respuesta; si es rápido, no", async () => {
    const { assistant, sent } = setup(
      async (t) => {
        await new Promise((r) => setTimeout(r, t === "lento" ? 60 : 1));
        return `respuesta ${t}`;
      },
      { slowNoticeMs: 20 },
    );
    await assistant.handleText(text("rápido"));
    await assistant.whenIdle(FROM);
    await assistant.handleText(text("lento"));
    await assistant.whenIdle(FROM);
    expect(sent.map((s) => s.body)).toEqual(["respuesta rápido", "⏳ Un momento, lo estoy revisando…", "respuesta lento"]);
  });

  test("mientras espera ✅/❌ no manda el aviso de espera", async () => {
    const { assistant, sent } = setup(async (_t, ctx) => ((await ctx.confirm(RESUMEN, "reservarCita")) ? "ok" : "no"), { slowNoticeMs: 20 });
    await assistant.handleText(text("corte"));
    await until(() => sent.length === 1);
    await new Promise((r) => setTimeout(r, 50));
    await assistant.handleButton(button(CONFIRM_BUTTONS.yes.id));
    await assistant.whenIdle(FROM);
    expect(sent.map((s) => s.body).join("|")).not.toContain("Un momento");
  });

  test("límite de mensajes por conversación (cuida el costo de Gemini)", async () => {
    const script = jest.fn(async () => "ok");
    const { assistant, sent } = setup(script, { maxTurns: 2 });
    for (const t of ["1", "2", "3"]) await assistant.handleText(text(t));
    await assistant.whenIdle(FROM);
    expect(script).toHaveBeenCalledTimes(2);
    expect(sent.at(-1)!.body).toContain("menú");
  });
});

describe("demo pública", () => {
  test("con el tope diario agotado no se llama al agente y se ofrece el menú", async () => {
    const script = jest.fn(async () => "hola");
    const { assistant, sent, createAgent } = setup(script, { allowTurn: () => false });
    await assistant.handleText(text("hola"));
    await assistant.whenIdle(FROM);
    expect(script).not.toHaveBeenCalled();
    expect(sent.at(-1)?.body).toContain("ya atendió muchas conversaciones hoy");
    expect(createAgent).toHaveBeenCalledTimes(1); // la conversación existe, pero Gemini no trabajó
  });

  test("forget olvida solo a ese número", async () => {
    const { assistant } = setup(async () => "ok");
    await assistant.handleText(text("hola", FROM));
    await assistant.handleText(text("hola", "573119998877"));
    await assistant.whenIdle(FROM);
    await assistant.whenIdle("573119998877");
    assistant.forget(FROM);
    expect(assistant.isActive(FROM)).toBe(false);
    expect(assistant.isActive("573119998877")).toBe(true);
  });
});

describe("reiniciar la conversación", () => {
  test("si cambia el nombre del perfil, conversación nueva con el nombre nuevo", async () => {
    const { assistant, createAgent, contexts } = setup(async () => "ok");
    await assistant.handleText(text("hola", FROM, "Mateo"));
    await assistant.whenIdle(FROM);
    await assistant.handleText(text("hola", FROM, "Ivan"));
    await assistant.whenIdle(FROM);
    expect(createAgent).toHaveBeenCalledTimes(2);
    expect(contexts[1]!.extraInstructions).toContain("se llama Ivan");
  });

  test("con ✅/❌ pendiente, cambiar el nombre no reinicia (no se pierde la confirmación)", async () => {
    const { assistant, sent, createAgent } = setup(async (_t, ctx) => ((await ctx.confirm(RESUMEN, "reservarCita")) ? "Reservado ✅" : "No"));
    await assistant.handleText(text("corte", FROM, "Mateo"));
    await until(() => sent.length === 1);
    await assistant.handleText(text("sí", FROM, "Ivan"));
    await assistant.whenIdle(FROM);
    expect(createAgent).toHaveBeenCalledTimes(1);
    expect(sent.at(-1)!.body).toBe("Reservado ✅");
  });

  test("reset() (botón Limpiar): olvida todo; lo que el agente esperaba cuenta como no y NO se manda al chat", async () => {
    const { assistant, sent, createAgent } = setup(async (t, ctx) =>
      t === "corte" ? ((await ctx.confirm(RESUMEN, "reservarCita")) ? "Reservado" : "No reservé") : "hola",
    );
    await assistant.handleText(text("corte"));
    await until(() => sent.length === 1);
    assistant.reset();
    await assistant.whenIdle(FROM);
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1); // solo los botones de antes: nada de "No reservé"
    expect(assistant.hasPending(FROM)).toBe(false);
    await assistant.handleText(text("hola de nuevo"));
    await assistant.whenIdle(FROM);
    expect(createAgent).toHaveBeenCalledTimes(2);
  });
});

describe("aviso de privacidad", () => {
  const privacyUrl = "https://reservas.example.invalid/privacidad.html";
  const ending = `Al confirmar aceptas la política de privacidad: ${privacyUrl}\n\n¿Confirmas?`;

  async function confirmMessage(tool: "reservarCita" | "cancelarCita", summary: string, url?: string) {
    const { assistant, sent } = setup(async (_t, ctx) => {
      await ctx.confirm(summary, tool);
      return "";
    }, { privacyUrl: url });
    await assistant.handleText(text("mi cita"));
    await until(() => assistant.hasPending(FROM));
    await assistant.handleButton(button(CONFIRM_BUTTONS.no.id));
    await assistant.whenIdle(FROM);
    expect(sent[0]!.kind).toBe("buttons");
    return sent[0]!.body;
  }

  test("al reservar incluye el enlace antes de la pregunta final", async () => {
    const body = await confirmMessage("reservarCita", RESUMEN, privacyUrl);
    expect(body.endsWith(ending)).toBe(true);
  });

  test("al cancelar omite el aviso aunque haya enlace", async () => {
    const body = await confirmMessage("cancelarCita", "Vas a CANCELAR esta cita:\n  A001", privacyUrl);
    expect(body).toBe("*Vas a CANCELAR esta cita:*\n\nA001\n\n¿Confirmas?");
  });

  test("sin enlace la reserva conserva el formato anterior", async () => {
    const body = await confirmMessage("reservarCita", RESUMEN);
    expect(body).toBe("*Vas a RESERVAR esta cita:*\n\nBarbero:  Carlos\nServicio: Corte (30 min)\n\n¿Confirmas?");
  });

  test("si el resumen es largo, recorta solo el resumen", async () => {
    const body = await confirmMessage("reservarCita", RESUMEN + "x".repeat(2000), privacyUrl);
    expect(body.length).toBeLessThanOrEqual(1024);
    expect(body).toContain("Barbero:  Carlos");
    expect(body.endsWith(ending)).toBe(true);
  });
});

describe("confirmación con botones", () => {
  /** El agente quiere reservar: pide confirmación y responde según el resultado. */
  const reserva = async (_t: string, ctx: AgentContext) => ((await ctx.confirm(RESUMEN, "reservarCita")) ? "Reservado ✅" : "No reservé nada");

  test("manda el resumen con botones ✅ / ❌ y espera; ✅ → el agente sigue con 'sí'", async () => {
    const { assistant, sent } = setup(reserva);
    await assistant.handleText(text("corte con Carlos el martes a las 10"));
    await until(() => sent.length === 1);
    expect(sent[0]).toMatchObject({ kind: "buttons", to: FROM });
    expect(sent[0]!.body).toContain("*Vas a RESERVAR esta cita:*");
    expect(sent[0]!.body).toContain("Barbero:  Carlos");
    expect(sent[0]!.body).toContain("¿Confirmas?");
    expect(sent[0]!.buttons!.map((b) => b.id)).toEqual([CONFIRM_BUTTONS.yes.id, CONFIRM_BUTTONS.no.id]);

    expect(await assistant.handleButton(button(CONFIRM_BUTTONS.yes.id))).toBe(true);
    await assistant.whenIdle(FROM);
    expect(sent.at(-1)!.body).toBe("Reservado ✅");
  });

  test("❌ → el agente recibe 'no'", async () => {
    const { assistant, sent } = setup(reserva);
    await assistant.handleText(text("corte con Carlos"));
    await until(() => sent.length === 1);
    await assistant.handleButton(button(CONFIRM_BUTTONS.no.id));
    await assistant.whenIdle(FROM);
    expect(sent.at(-1)!.body).toBe("No reservé nada");
  });

  test.each([
    ["sí", "Reservado ✅"],
    ["Si!", "Reservado ✅"],
    ["dale", "Reservado ✅"],
    ["no", "No reservé nada"],
  ])("escribir '%s' en vez de tocar el botón también vale", async (respuesta, esperado) => {
    const { assistant, sent } = setup(reserva);
    await assistant.handleText(text("corte con Carlos"));
    await until(() => sent.length === 1);
    await assistant.handleText(text(respuesta));
    await assistant.whenIdle(FROM);
    expect(sent.at(-1)!.body).toBe(esperado);
  });

  test("si escribe otra cosa, cuenta como 'no' y luego se atiende lo nuevo", async () => {
    const { assistant, sent } = setup(async (t, ctx) => (t.startsWith("corte") ? await reserva(t, ctx) : `Sobre: ${t}`));
    await assistant.handleText(text("corte con Carlos"));
    await until(() => sent.length === 1);
    await assistant.handleText(text("mejor con Andrés"));
    await assistant.whenIdle(FROM);
    expect(sent.slice(1).map((s) => s.body)).toEqual(["No reservé nada", "Sobre: mejor con Andrés"]);
  });

  test("sin respuesta en el tiempo límite → cuenta como 'no'", async () => {
    const { assistant, sent } = setup(reserva, { confirmTimeoutMs: 20 });
    await assistant.handleText(text("corte con Carlos"));
    await assistant.whenIdle(FROM);
    expect(sent.at(-1)!.body).toBe("No reservé nada");
  });

  test("botón ✅ viejo (sin nada pendiente): avisa y no hace nada", async () => {
    const { assistant, sent } = setup(reserva);
    expect(await assistant.handleButton(button(CONFIRM_BUTTONS.yes.id))).toBe(true);
    expect(sent[0]!.body).toContain("ya no está activa");
  });

  test("botones que no son de confirmación no son del asistente", async () => {
    const { assistant } = setup(reserva);
    expect(await assistant.handleButton(button("book"))).toBe(false);
  });
});

describe("reglas del celular (el modelo no puede saltárselas)", () => {
  /** Ejecuta guardArgs del primer contexto creado. */
  async function guard(tool: Parameters<AgentContext["guardArgs"]>[0], args: Record<string, unknown>, profileName: string | null = "Mateo Pérez") {
    const { assistant, contexts } = setup(async () => "ok");
    await assistant.handleText(text("hola", FROM, profileName));
    return contexts[0]!.guardArgs(tool, args);
  }

  test("reservarCita: siempre con el celular de quien escribe", async () => {
    const g = await guard("reservarCita", { barberId: "carlos", clientName: "Mateo", clientPhone: "3119998877", consentSource: "panel" });
    expect(g).toEqual({ ok: true, args: { barberId: "carlos", clientName: "Mateo", clientPhone: "3001234567", consentSource: "whatsapp" } });
  });

  test("reservarCita sin nombre: usa el del perfil", async () => {
    const g = await guard("reservarCita", { barberId: "carlos", clientName: "" });
    expect(g.ok && g.args.clientName).toBe("Mateo Pérez");
  });

  test("misCitas: solo las de este celular", async () => {
    expect(await guard("misCitas", { clientPhone: "3119998877" })).toEqual({ ok: true, args: { clientPhone: "3001234567" } });
  });

  test("cancelarCita de otro cliente o que no existe: 'no la encontré' (no revela que existe)", async () => {
    for (const id of ["A002", "A999"]) {
      const g = await guard("cancelarCita", { appointmentId: id });
      expect(g).toEqual({ ok: false, output: { error: "NOT_FOUND", message: expect.stringContaining("No encontré") } });
    }
  });

  test("cancelarCita propia: pasa", async () => {
    expect(await guard("cancelarCita", { appointmentId: "A001" })).toEqual({ ok: true, args: { appointmentId: "A001" } });
  });
});

describe("después de reservar", () => {
  const appt = { id: "A007", clientPhone: "3001234567" } as AppointmentView;

  test("reservarCita OK → onBooked (tarjeta de A6)", async () => {
    const onBooked = jest.fn(async () => {});
    const { assistant, contexts } = setup(async () => "ok", { onBooked });
    await assistant.handleText(text("hola"));
    await contexts[0]!.onToolResult("reservarCita", {}, { ok: true, data: appt });
    expect(onBooked).toHaveBeenCalledWith(appt);
  });

  test("reservarCita con error, u otra herramienta → no manda tarjeta", async () => {
    const onBooked = jest.fn(async () => {});
    const { assistant, contexts } = setup(async () => "ok", { onBooked });
    await assistant.handleText(text("hola"));
    await contexts[0]!.onToolResult("reservarCita", {}, { ok: false, code: "CONFLICT" });
    await contexts[0]!.onToolResult("misCitas", {}, { ok: true, data: [] });
    expect(onBooked).not.toHaveBeenCalled();
  });
});

describe("ofrecer la página de reservas", () => {
  /** Asistente con sendBookingLink falso: los "enlaces" quedan en sent como kind "link". */
  function setupLink(script: (text: string, ctx: AgentContext) => Promise<string>, extra: { maxTurns?: number } = {}) {
    const links: Array<{ body: string; textsBefore: number }> = [];
    const holder: { sent?: unknown[] } = {};
    const base = setup(script, {
      ...extra,
      sendBookingLink: jest.fn(async (_to: string, _name: string | null, body?: string) => {
        links.push({ body: body ?? "", textsBefore: holder.sent!.length });
      }),
    });
    holder.sent = base.sent;
    return { ...base, links };
  }

  test("primera respuesta del agente → botón de la página DESPUÉS del texto, y solo una vez", async () => {
    const { assistant, links } = setupLink(async (t) => `respuesta ${t}`);
    await assistant.handleText(text("¿tienen cupo el sábado?"));
    await assistant.whenIdle(FROM);
    await assistant.handleText(text("¿y el viernes?"));
    await assistant.whenIdle(FROM);
    expect(links).toHaveLength(1);
    expect(links[0]!.textsBefore).toBe(1); // ya se había mandado el texto del agente
  });

  test("el texto de la oferta explica qué hay en la página", async () => {
    const { assistant, links } = setupLink(async () => "ok");
    await assistant.handleText(text("hola, una pregunta"));
    await assistant.whenIdle(FROM);
    expect(links).toHaveLength(1);
    expect(links[0]!.body).toContain("barberos, precios y horarios en pantalla");
  });

  test("si en el primer turno ya se está confirmando una reserva, NO se ofrece la página", async () => {
    const { assistant, sent, links } = setupLink(async (_t, ctx) => ((await ctx.confirm(RESUMEN, "reservarCita")) ? "Reservado" : "No"));
    await assistant.handleText(text("corte con Carlos mañana a las 10"));
    await until(() => sent.length === 1);
    await assistant.handleButton(button(CONFIRM_BUTTONS.yes.id));
    await assistant.whenIdle(FROM);
    expect(links).toHaveLength(0);
  });

  test("si en el primer turno se reservó, NO se ofrece la página", async () => {
    const { assistant, links } = setupLink(async (_t, ctx) => {
      await ctx.onToolResult("reservarCita", {}, { ok: true, data: { id: "A001" } });
      return "Listo";
    });
    await assistant.handleText(text("corte con Carlos mañana a las 10"));
    await assistant.whenIdle(FROM);
    expect(links).toHaveLength(0);
  });

  test(`el agente puede pedirla con ${LINK_TOOL} (aunque ya se haya ofrecido) y el botón va después de su texto`, async () => {
    const { assistant, links, contexts } = setupLink(async (t, ctx) => {
      if (t === "no sé cuál elegir") await ctx.extraTools.find((x) => x.name === LINK_TOOL)!.run();
      return `respuesta ${t}`;
    });
    await assistant.handleText(text("hola, una pregunta"));
    await assistant.whenIdle(FROM);
    await assistant.handleText(text("no sé cuál elegir"));
    await assistant.whenIdle(FROM);
    expect(links).toHaveLength(2);
    expect(links[1]!.body).toContain("Aquí puedes ver barberos");
    expect(contexts[0]!.extraInstructions).toContain(LINK_TOOL);
  });

  test("sin sendBookingLink no hay herramienta de enlace ni ofertas", async () => {
    const { assistant, contexts } = setup(async () => "ok");
    await assistant.handleText(text("hola"));
    await assistant.whenIdle(FROM);
    expect(contexts[0]!.extraTools).toEqual([]);
    expect(contexts[0]!.extraInstructions).toContain("escriba *menú*");
  });

  test("al llegar al límite de mensajes, manda el enlace en vez de solo texto", async () => {
    const { assistant, links } = setupLink(async () => "ok", { maxTurns: 1 });
    await assistant.handleText(text("1"));
    await assistant.whenIdle(FROM);
    await assistant.handleText(text("2"));
    await assistant.whenIdle(FROM);
    expect(links.at(-1)!.body).toContain("Ya hablamos bastante");
  });

  test("hasPending: true solo mientras espera ✅/❌", async () => {
    const { assistant, sent } = setupLink(async (_t, ctx) => ((await ctx.confirm(RESUMEN, "reservarCita")) ? "ok" : "no"));
    expect(assistant.hasPending(FROM)).toBe(false);
    await assistant.handleText(text("corte"));
    await until(() => sent.length === 1);
    expect(assistant.hasPending(FROM)).toBe(true);
    await assistant.handleButton(button(CONFIRM_BUTTONS.no.id));
    await assistant.whenIdle(FROM);
    expect(assistant.hasPending(FROM)).toBe(false);
  });
});
