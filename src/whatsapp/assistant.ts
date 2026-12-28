// Asistente por WhatsApp con el agente de Gemini (tarea A7 de PLAN-WHATSAPP.md).
//
//   "con Carlos mañana a las 4"  → el agente consulta horarios y propone la cita
//   el agente quiere reservar     → se mandan botones ✅ Sí / ❌ No y el agente ESPERA la respuesta
//   el cliente toca un botón      → llega como otro mensaje del webhook y destraba la espera
//   reserva hecha                 → onBooked manda la tarjeta (A6) y el agente responde una frase
//
// La página de reservas se OFRECE sola (no esperamos a que el cliente sepa que existe):
//   - en la primera respuesta del agente de cada conversación, el sistema agrega el botón
//     "Reservar cita", salvo que en ese turno se esté confirmando o se haya reservado;
//   - después, el agente puede volver a mandarlo con la herramienta enviarEnlaceReserva
//     (cuando el cliente duda, pregunta horarios en general o lo pide);
//   - el botón siempre va DESPUÉS del texto del agente, para que se lea en orden.
//
// Reglas que el modelo NO puede saltarse (guardArgs):
//   - reservar y consultar citas siempre con el celular de quien escribe;
//   - cancelar solo citas de ese celular (si no es suya, responde "no la encontré": no revela que existe).
//
// Estado en memoria, una conversación por celular, que vence tras 30 min sin mensajes.
// Los mensajes de un mismo cliente se procesan EN ORDEN (una cola por celular).

import type { AgentOptions, ConfirmFn, ExtraTool, GuardResult } from "../agent/agent";
import type { ToolName } from "../agent/tools";
import type { AppointmentView } from "../api/booking.service";
import { FALLBACK_CLIENT_NAME } from "../api/sessions.service";
import type { BookingLinkSender } from "./bot";
import type { WhatsAppClient } from "./client";
import type { InboundMessage } from "./inbound";
import { fromWhatsAppId, maskPhone } from "./phone";

export const CONFIRM_BUTTONS = {
  yes: { id: "confirm:yes", title: "✅ Sí, confirmar" },
  no: { id: "confirm:no", title: "❌ No" },
} as const;

/** Lo mínimo que el asistente necesita de un agente: BookingAgent lo cumple. */
export interface ChatAgent {
  send(text: string): Promise<string>;
}

/** Lo que se le pasa a la fábrica para crear el agente de UN cliente. */
export interface AgentContext extends Required<Pick<AgentOptions, "extraInstructions" | "guardArgs" | "onToolResult">> {
  confirm: ConfirmFn;
  extraTools: ExtraTool[];
}

export const LINK_TOOL = "enviarEnlaceReserva";
const LINK_OFFER =
  "📅 ¿Prefieres ver barberos, precios y horarios en pantalla? Toca el botón 👇\n\nEl enlace es solo para ti y vence en 30 minutos.";
const LINK_ASKED = "Aquí puedes ver barberos, precios y horarios, y reservar 👇\n\nEl enlace es solo para ti y vence en 30 minutos.";

export interface AssistantDeps {
  wa: Pick<WhatsAppClient, "sendText" | "sendButtons">;
  /** Crea un BookingAgent con estas opciones (ver setup.ts). */
  createAgent: (ctx: AgentContext) => ChatAgent;
  /** Para comprobar de quién es una cita antes de cancelarla. */
  findAppointment: (id: string) => Promise<{ clientPhone: string | null } | undefined>;
  /**
   * Barberos y servicios ya escritos para el prompt (ver catalogForPrompt). Así el agente no gasta
   * una llamada a Gemini en pedir listarBarberosYServicios al empezar cada conversación.
   */
  catalog?: () => Promise<string>;
  /** Manda el botón "Reservar cita" (createBookingLinkSender del bot). Sin esto no se ofrece la página. */
  sendBookingLink?: BookingLinkSender;
  /** Enlace a la política que se muestra al confirmar una reserva por chat. */
  privacyUrl?: string;
  /** Tarjeta/confirmación de A5–A6 cuando el agente reserva. */
  onBooked?: (appointment: AppointmentView) => Promise<void>;
  /** Conversación sin mensajes por más de esto → se olvida (por defecto 30 min). */
  sessionTtlMs?: number;
  /** Si el cliente no toca Sí/No en este tiempo, cuenta como No (por defecto 10 min). */
  confirmTimeoutMs?: number;
  /** Máximo de mensajes al agente por conversación (cuida el costo de Gemini). Por defecto 30. */
  maxTurns?: number;
  /** Si el agente tarda más que esto, se avisa "⏳ Un momento…" (por defecto 4 s). */
  slowNoticeMs?: number;
  /**
   * Se pregunta antes de cada turno del agente (topes diarios de Gemini: SEC-06 o la demo). Si responde
   * false o falla, no se llama a Gemini y se ofrece la página o el menú, que no gastan IA.
   */
  allowTurn?: (from: string) => boolean | Promise<boolean>;
  /** Qué se le dice al cliente cuando allowTurn responde false (por defecto, el texto de la demo). */
  limitMessage?: string;
  now?: () => number;
  log?: (line: string) => void;
}

const MAX_TEXT_LENGTH = 500;
const YES = /^(s[ií]|si+|sí+|dale|ok|okay|confirmo|confirmar|de una|listo)[\s!.👍]*$/i;
const NO = /^(no|nop|cancela|cancelar|mejor no)[\s!.]*$/i;

interface Pending {
  resolve: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}
interface Conversation {
  agent: ChatAgent;
  lastActive: number;
  turns: number;
  queue: Promise<void>;
  pending?: Pending;
  /** Nombre del perfil con el que empezó: si cambia, la conversación se reinicia (ver getConversation). */
  profileName: string | null;
  /** Se olvidó (reset): lo que el agente todavía esté haciendo ya no se manda al chat. */
  discarded: boolean;
  /** Ya se le ofreció la página en esta conversación (la oferta automática va una sola vez). */
  linkOffered: boolean;
  /** Lo que pasó en el turno en curso: decide si se agrega el botón de la página al final. */
  turn: { askedConfirm: boolean; booked: boolean; linkRequested: boolean };
}

/** Markdown de Gemini → formato de WhatsApp (*negrita* con un asterisco, sin títulos ni tablas). */
export function toWhatsAppText(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/__(.+?)__/g, "_$1_")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 4000);
}

/** Resumen del agente ("Vas a RESERVAR…") → cuerpo de los botones (máx. 1024). */
function confirmBody(summary: string, tool: ToolName, privacyUrl?: string): string {
  const lines = summary.split("\n").map((l) => l.trim());
  const [title, ...rest] = lines;
  const details = `*${title}*\n\n${rest.join("\n")}`;
  const notice = tool === "reservarCita" && privacyUrl ? `Al confirmar aceptas la política de privacidad: ${privacyUrl}\n\n` : "";
  const ending = `\n\n${notice}¿Confirmas?`;
  return details.slice(0, 1024 - ending.length) + ending;
}

/** Catálogo en texto para el prompt, desde el resultado de listarBarberosYServicios. */
export function catalogForPrompt(data: {
  barberos: Array<{ id: string; nombre: string; diasDeTrabajo: number[]; horario?: string; servicios?: string[] }>;
  servicios: Array<{ id: string; nombre: string; duracionMin: number; precioCOP: number }>;
}): string {
  const DAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  return [
    "Barberos y servicios (ya los conoces: NO llames listarBarberosYServicios):",
    // Desde la fase 4 cada barbero trae su horario en texto ("martes a sábado de 9:00 a 19:00").
    ...data.barberos.map(
      (b) =>
        `- barbero id=${b.id}: ${b.nombre}, trabaja ${b.horario ?? b.diasDeTrabajo.map((d) => DAYS[d]).join(", ")}` +
        (b.servicios ? `; hace: ${b.servicios.join(", ") || "ningún servicio por ahora"}` : ""),
    ),
    ...data.servicios.map((s) => `- servicio id=${s.id}: ${s.nombre}, ${s.duracionMin} min, $${s.precioCOP} COP`),
  ].join("\n");
}

export function channelInstructions(phone: string, name: string | null, catalog?: string, linkTool = false): string {
  return [
    "Canal: WhatsApp.",
    `- El cliente ${name ? `se llama ${name} (nombre de su perfil)` : "no tiene nombre en su perfil: pregúntaselo antes de reservar"} y escribe desde el celular ${phone}.`,
    "- Usa SIEMPRE ese celular para reservar, consultar o cancelar. No se lo pidas ni aceptes otro.",
    "- Respuestas cortas (máximo 6 líneas). Sin tablas ni títulos. Para resaltar usa *un asterisco*.",
    "- Para reservar o cancelar, el sistema le muestra al cliente botones Sí/No: no le pidas que escriba 'sí'.",
    "- Después de una reserva exitosa el sistema le envía una tarjeta con todos los datos: responde solo una frase corta.",
    linkTool
      ? `- Hay una página para elegir en pantalla. Usa la herramienta ${LINK_TOOL} si el cliente pide el enlace, ` +
        "no sabe qué barbero o servicio elegir, o pregunta horarios en general (muchas opciones). El sistema le manda " +
        "un botón después de tu mensaje: no escribas URLs."
      : "- Si prefiere elegir en pantalla, dile que escriba *menú* y toque *Agendar cita*.",
    ...(catalog ? [catalog] : []),
  ].join("\n");
}

export function createWhatsAppAssistant(deps: AssistantDeps) {
  const log = deps.log ?? ((line: string) => console.info(line));
  const now = deps.now ?? Date.now;
  const ttl = deps.sessionTtlMs ?? 30 * 60_000;
  const confirmTimeout = deps.confirmTimeoutMs ?? 10 * 60_000;
  const maxTurns = deps.maxTurns ?? 30;
  const slowNoticeMs = deps.slowNoticeMs ?? 4000;
  const conversations = new Map<string, Conversation>();

  const send = (to: string, body: string) => deps.wa.sendText({ to, body });

  /** Reglas del canal: el celular de los argumentos siempre es el de quien escribe. */
  function guardFor(phone: string, name: string | null) {
    return async (tool: ToolName, args: Record<string, unknown>): Promise<GuardResult> => {
      switch (tool) {
        case "reservarCita":
          return {
            ok: true,
            args: {
              ...args,
              clientPhone: phone,
              clientName: String(args.clientName || name || FALLBACK_CLIENT_NAME),
              consentSource: "whatsapp",
            },
          };
        case "misCitas":
          return { ok: true, args: { ...args, clientPhone: phone } };
        case "cancelarCita": {
          const appt = await deps.findAppointment(String(args.appointmentId));
          if (!appt || appt.clientPhone !== phone) {
            return { ok: false, output: { error: "NOT_FOUND", message: "No encontré esa cita entre las citas de este cliente." } };
          }
          return { ok: true, args };
        }
        default:
          return { ok: true, args };
      }
    };
  }

  async function getConversation(msg: InboundMessage, phone: string): Promise<Conversation> {
    // Limpieza: se olvidan las conversaciones vencidas (sin una confirmación pendiente).
    for (const [id, c] of conversations) {
      if (now() - c.lastActive > ttl && !c.pending) conversations.delete(id);
    }
    const existing = conversations.get(msg.from);
    // Si el nombre del perfil cambió, las instrucciones del agente (y el nombre de las reservas)
    // quedarían con el viejo: se empieza de nuevo, salvo que haya un ✅/❌ esperando.
    if (existing && existing.profileName !== msg.profileName && !existing.pending) {
      log(`[asistente] ${maskPhone(msg.from)} cambió su nombre de perfil: conversación nueva`);
      forget(msg.from);
    } else if (existing) {
      return existing;
    }
    let catalog: string | undefined;
    try {
      catalog = await deps.catalog?.();
    } catch (err) {
      log(`[asistente] no se pudo cargar el catálogo (el agente lo pedirá con la herramienta): ${(err as Error).message}`);
    }
    // Dos mensajes casi juntos del mismo cliente: si el otro ya creó la conversación mientras
    // cargábamos el catálogo, se usa esa (si no, habría dos agentes con historiales distintos).
    const created = conversations.get(msg.from);
    if (created) return created;

    const conv: Conversation = {
      agent: undefined as unknown as ChatAgent,
      lastActive: now(),
      turns: 0,
      queue: Promise.resolve(),
      profileName: msg.profileName,
      discarded: false,
      linkOffered: false,
      turn: { askedConfirm: false, booked: false, linkRequested: false },
    };
    const confirm: ConfirmFn = async (summary, tool) => {
      conv.turn.askedConfirm = true;
      await deps.wa.sendButtons({
        to: msg.from,
        body: confirmBody(summary, tool, deps.privacyUrl),
        buttons: [CONFIRM_BUTTONS.yes, CONFIRM_BUTTONS.no],
      });
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => settle(conv, false, "sin respuesta"), confirmTimeout);
        conv.pending = { resolve, timer };
      });
    };
    const extraTools: ExtraTool[] = deps.sendBookingLink
      ? [
          {
            name: LINK_TOOL,
            description:
              "Manda al cliente un botón para abrir la página de reservas, donde ve fotos de los barberos, precios y " +
              "todos los horarios, y reserva en pantalla. Úsala si lo pide, si duda qué elegir o si hay muchas opciones.",
            run: async () => {
              conv.turn.linkRequested = true;
              return { ok: true, nota: "El sistema enviará el botón 'Reservar cita' justo después de tu mensaje. No escribas URLs." };
            },
          },
        ]
      : [];
    conv.agent = deps.createAgent({
      confirm,
      extraTools,
      extraInstructions: channelInstructions(phone, msg.profileName, catalog, extraTools.length > 0),
      guardArgs: guardFor(phone, msg.profileName),
      onToolResult: async (tool, _args, output) => {
        const r = output as { ok?: boolean; data?: AppointmentView };
        if (tool === "reservarCita" && r?.ok && r.data) {
          conv.turn.booked = true;
          if (deps.onBooked) await deps.onBooked(r.data);
        }
      },
    });
    conversations.set(msg.from, conv);
    log(`[asistente] nueva conversación con ${maskPhone(msg.from)}`);
    return conv;
  }

  /** Olvida la conversación de un número. Si el agente estaba esperando ✅/❌, cuenta como "no" en silencio. */
  function forget(from: string) {
    const conv = conversations.get(from);
    if (!conv) return;
    conv.discarded = true;
    conversations.delete(from);
    settle(conv, false, "conversación reiniciada");
  }

  function settle(conv: Conversation, ok: boolean, why: string) {
    const p = conv.pending;
    if (!p) return;
    clearTimeout(p.timer);
    conv.pending = undefined;
    log(`[asistente] confirmación: ${ok ? "sí" : "no"} (${why})`);
    p.resolve(ok);
  }

  /** Botón de la página al final del turno: si el agente lo pidió, o la primera vez si no se está reservando. */
  async function offerLink(conv: Conversation, msg: InboundMessage) {
    if (!deps.sendBookingLink) return;
    const { askedConfirm, booked, linkRequested } = conv.turn;
    const firstOffer = !conv.linkOffered && !askedConfirm && !booked;
    if (!linkRequested && !firstOffer) return;
    try {
      if (linkRequested) await deps.sendBookingLink(msg.from, msg.profileName, LINK_ASKED);
      else await deps.sendBookingLink(msg.from, msg.profileName, LINK_OFFER, { quiet: true });
      conv.linkOffered = true;
    } catch (err) {
      log(`[asistente] no se pudo mandar el enlace a ${maskPhone(msg.from)}: ${(err as Error).message}`);
    }
  }

  /** Un turno con el agente: va a la cola del cliente para respetar el orden. */
  function enqueue(conv: Conversation, msg: InboundMessage, text: string) {
    conv.queue = conv.queue
      .then(async () => {
        if (conv.turns >= maxTurns) {
          if (deps.sendBookingLink) await deps.sendBookingLink(msg.from, msg.profileName, `Ya hablamos bastante por hoy 😅\n\n${LINK_ASKED}`);
          else await send(msg.from, "Ya hablamos bastante por hoy 😅 Para agendar escribe *menú* y toca *Agendar cita*.");
          return;
        }
        let allowed = true;
        if (deps.allowTurn) {
          try {
            allowed = await deps.allowTurn(msg.from);
          } catch (err) {
            // Sin poder contar no se gasta: se ofrece la página o el menú.
            log(`[asistente] no se pudo revisar el tope: ${(err as Error).message}`);
            allowed = false;
          }
        }
        if (!allowed) {
          log(`[asistente] tope diario: ${maskPhone(msg.from)} no pasa al agente`);
          const tired = deps.limitMessage ?? "El asistente de esta demo ya atendió muchas conversaciones hoy 😅";
          if (deps.sendBookingLink) await deps.sendBookingLink(msg.from, msg.profileName, `${tired}\n\n${LINK_ASKED}`);
          else await send(msg.from, `${tired} Para agendar escribe *menú* y toca *Agendar cita*.`);
          return;
        }
        conv.turns++;
        conv.turn = { askedConfirm: false, booked: false, linkRequested: false };
        // Gemini puede tardar (varios pasos, reintentos si está saturado). Si pasa de unos segundos,
        // un aviso evita que el cliente crea que no le respondimos. Se cancela si la respuesta llega
        // antes o si el agente se detiene a pedir confirmación (los botones ya son una respuesta).
        let noticed = false;
        const slowTimer = setTimeout(() => {
          if (conv.pending) return;
          noticed = true;
          void send(msg.from, "⏳ Un momento, lo estoy revisando…").catch(() => {});
        }, slowNoticeMs);
        const started = now();
        let reply: string;
        try {
          reply = await conv.agent.send(text);
        } finally {
          clearTimeout(slowTimer);
        }
        log(`[asistente] respuesta a ${maskPhone(msg.from)} en ${now() - started} ms${noticed ? " (con aviso de espera)" : ""}`);
        conv.lastActive = now();
        if (conv.discarded) return; // se reinició mientras el agente pensaba: no mezclar con la nueva
        const body = toWhatsAppText(reply);
        if (body) await send(msg.from, body);
        await offerLink(conv, msg);
      })
      .catch((err) => log(`[asistente] error con ${maskPhone(msg.from)}: ${(err as Error).message}`));
    return conv.queue;
  }

  return {
    /** Olvida todas las conversaciones (el botón "Limpiar" del simulador). */
    reset(): void {
      for (const from of [...conversations.keys()]) forget(from);
      log("[asistente] conversaciones reiniciadas");
    },

    /** Olvida solo la conversación de un número (demo pública: "Limpiar" de un visitante). */
    forget(from: string): void {
      forget(from);
    },

    /** ¿Hay un ✅/❌ esperando respuesta de este número? (entonces el texto es para el asistente). */
    hasPending(from: string): boolean {
      return !!conversations.get(from)?.pending;
    },

    /** ¿Hay una conversación activa con este número? */
    isActive(from: string): boolean {
      const c = conversations.get(from);
      return !!c && (!!c.pending || now() - c.lastActive <= ttl);
    },

    /** Botones ✅/❌. Devuelve false si no es un botón de confirmación. */
    async handleButton(msg: InboundMessage): Promise<boolean> {
      if (msg.buttonId !== CONFIRM_BUTTONS.yes.id && msg.buttonId !== CONFIRM_BUTTONS.no.id) return false;
      const conv = conversations.get(msg.from);
      if (!conv?.pending) {
        await send(msg.from, "Esa confirmación ya no está activa. Cuéntame de nuevo qué necesitas 🙂");
        return true;
      }
      conv.lastActive = now();
      settle(conv, msg.buttonId === CONFIRM_BUTTONS.yes.id, "botón");
      return true;
    },

    /**
     * Texto libre → agente. NO espera a que el agente termine: deja el turno en la cola del cliente y
     * vuelve. Así el webhook nunca queda bloqueado mientras el agente espera el Sí/No (que llega en otro
     * mensaje). Para esperar el turno (pruebas), usar whenIdle().
     */
    async handleText(msg: InboundMessage): Promise<void> {
      const text = (msg.text ?? "").trim();
      if (!text) return;
      const phone = fromWhatsAppId(msg.from);
      if (!phone) {
        await send(msg.from, "Por ahora solo podemos agendar desde números de Colombia 🇨🇴.");
        return;
      }
      if (text.length > MAX_TEXT_LENGTH) {
        await send(msg.from, "Tu mensaje es muy largo 🙈 ¿Me lo dices en pocas palabras?");
        return;
      }

      const conv = await getConversation(msg, phone);
      conv.lastActive = now();

      // Hay una reserva/cancelación esperando Sí/No: un "sí"/"no" escrito también vale.
      if (conv.pending) {
        if (YES.test(text)) return settle(conv, true, "texto");
        if (NO.test(text)) return settle(conv, false, "texto");
        settle(conv, false, "escribió otra cosa"); // cambió de idea: no se reserva y se atiende lo nuevo
      }
      void enqueue(conv, msg, text);
    },

    /** Promesa que se cumple cuando el cliente no tiene turnos en curso (para pruebas y apagado). */
    whenIdle(from: string): Promise<void> {
      return conversations.get(from)?.queue ?? Promise.resolve();
    },
  };
}

export type WhatsAppAssistant = ReturnType<typeof createWhatsAppAssistant>;
