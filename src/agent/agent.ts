// Bucle del agente con Gemini (SDK @google/genai) y confirmación humana en código.
//
// Por cada mensaje del usuario:
//   1. Se manda a Gemini el historial + las declaraciones de herramientas.
//   2. Si responde con texto, se termina.
//   3. Si pide herramientas: se validan con Zod; si son reservarCita/cancelarCita
//      se muestra un resumen y solo se ejecutan si el usuario escribe "sí".
//   4. Los resultados vuelven al modelo y se repite, con un máximo de MAX_STEPS pasos.

import { ApiError, GoogleGenAI, type Content, type FunctionCall, type GenerateContentResponse, type Part } from '@google/genai';
import { findAppointment, findBarber, findService } from '../api/db';
import { defaultShopId } from '../api/shops';
import { TIME_ZONE, todayInBogota } from '../api/time';
import { functionDeclarations, REQUIRES_CONFIRMATION, runTool, validateArgs, type ToolName } from './tools';

export const MAX_STEPS = 6;
/** SEC-10: lo máximo que se espera cada respuesta de Gemini (con sus reintentos incluidos). */
export const GEMINI_TIMEOUT_MS = 25_000;

/** SEC-10: Gemini no contestó a tiempo. */
class GeminiTimeoutError extends Error {
  constructor(limitMs: number) {
    super(`Gemini no respondió en ${limitMs} ms`);
  }
}

/** Muestra el resumen al usuario y devuelve true solo si confirma. La implementa el CLI. */
export type ConfirmFn = (summary: string, tool: ToolName) => Promise<boolean>;
/** Recibe una línea de log (herramientas, validación, tiempos, tokens). */
export type LogFn = (line: string) => void;

/** Resultado de guardArgs: los argumentos (quizá ajustados) o un error que recibe el modelo. */
export type GuardResult =
  | { ok: true; args: Record<string, unknown> }
  | { ok: false; output: { error: string; message: string } };

/**
 * Herramienta propia de un canal (ej. WhatsApp: mandar el enlace de la web). No cambia datos de
 * reservas, así que no pide confirmación ni pasa por guardArgs. Sin argumentos.
 */
export interface ExtraTool {
  name: string;
  description: string;
  run: () => Promise<unknown>;
}

/**
 * Extensiones opcionales del agente. El CLI no usa ninguna; WhatsApp (A7) las usa todas.
 */
export interface AgentOptions {
  /** Barbería de la conversación (plan SaaS). Sin él, la barbería por defecto (DEFAULT_SHOP_SLUG). */
  shopId?: string;
  /** Herramientas que solo existen en este canal. */
  extraTools?: ExtraTool[];
  /** Texto que se agrega al final del system prompt (ej. "el cliente escribe desde el celular 300…"). */
  extraInstructions?: string;
  /**
   * Revisa los argumentos YA validados por Zod antes de pedir confirmación y ejecutar.
   * Sirve para imponer reglas que el modelo no debe poder saltarse (ej. solo citas de este celular).
   */
  guardArgs?: (name: ToolName, args: Record<string, unknown>) => Promise<GuardResult>;
  /** Se llama después de ejecutar una herramienta (ej. reservarCita OK → mandar la tarjeta). Sus errores solo van al log. */
  onToolResult?: (name: ToolName, args: Record<string, unknown>, output: unknown) => void | Promise<void>;
  /** Tiempo límite de cada llamada a Gemini. Por defecto GEMINI_TIMEOUT_MS; las pruebas usan uno corto. */
  timeoutMs?: number;
}

/**
 * Qué pasó con una herramienta, para el log: "ok" o el código del error. Nunca los argumentos ni la
 * respuesta completa: traen el nombre y el celular del cliente (SEC-10).
 */
function outcome(output: unknown): string {
  const o = (output ?? {}) as { ok?: unknown; error?: unknown; cancelled_by_user?: unknown };
  if (o.cancelled_by_user) return 'cancelada';
  if (typeof o.error === 'string') return `error ${o.error}`;
  return o.ok === false ? 'error' : 'ok';
}

// ---------------------------------------------------------------------------
// System prompt: fecha y hora de HOY calculadas en Bogotá (no con toISOString, que da UTC).
// ---------------------------------------------------------------------------
export function buildSystemPrompt(now: Date = new Date()): string {
  const fechaLarga = new Intl.DateTimeFormat('es-CO', {
    timeZone: TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
  const hora = new Intl.DateTimeFormat('es-CO', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);

  return [
    'Eres el asistente de reservas de una barbería ficticia. Respondes en español, de forma breve y amable.',
    `Hoy es ${fechaLarga} (${todayInBogota(now)}) y son las ${hora}. Zona horaria: ${TIME_ZONE} (UTC-05:00).`,
    'Interpreta "hoy", "mañana", "el viernes", etc. a partir de esa fecha.',
    'Cada barbero tiene su propio horario (puede ser distinto cada día y tener pausas): está en listarBarberosYServicios.',
    'Reglas:',
    '- Nunca inventes horarios, IDs ni precios: consúltalos con las herramientas.',
    '- Usa listarBarberosYServicios para conocer los IDs antes de consultar horarios o reservar.',
    '- Para reservar necesitas barbero, servicio, hora (de listarHorarios), nombre y celular del cliente. Pide lo que falte.',
    '- Nunca asumas el servicio ni el barbero: si el cliente no lo dijo, pregúntale antes de consultar horarios.',
    '- Si dos barberos se llaman igual (ej. carlos y carlos-2) y el cliente solo dice el nombre, pregúntale cuál (por su especialidad u horario).',
    '- Cada barbero hace solo los servicios de su lista "servicios": no ofrezcas ni reserves otro con él; sugiere un barbero que sí lo haga.',
    '- Las fechas van como YYYY-MM-DD y las horas como ISO con offset, ej. 2026-11-25T15:30:00-05:00.',
    '- Si una herramienta devuelve un error, explícalo con palabras simples y propone una alternativa.',
    '- Si el resultado es cancelled_by_user, el cliente no confirmó: no insistas, pregunta qué quiere cambiar.',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Resumen legible para la confirmación humana
// ---------------------------------------------------------------------------
function formatFechaHora(iso: string): string {
  return new Intl.DateTimeFormat('es-CO', {
    timeZone: TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export async function buildConfirmationSummary(
  shopId: string,
  name: ToolName,
  args: Record<string, unknown>,
): Promise<string> {
  if (name === 'reservarCita') {
    const barber = await findBarber(shopId, String(args.barberId));
    const service = await findService(shopId, String(args.serviceId));
    return [
      'Vas a RESERVAR esta cita:',
      `  Barbero:  ${barber?.name ?? String(args.barberId)}`,
      `  Servicio: ${service?.name ?? String(args.serviceId)}${service ? ` (${service.durationMin} min)` : ''}`,
      `  Fecha:    ${formatFechaHora(String(args.start))}`,
      `  Precio:   ${service ? `$${service.priceCOP.toLocaleString('es-CO')} COP` : 'desconocido'}`,
      `  Cliente:  ${String(args.clientName)} (${String(args.clientPhone ?? 'sin celular')})`,
    ].join('\n');
  }
  if (name === 'cancelarCita') {
    const a = await findAppointment(shopId, String(args.appointmentId));
    if (!a) return `Vas a CANCELAR la cita ${String(args.appointmentId)}.`;
    return [
      `Vas a CANCELAR la cita ${a.id}:`,
      `  Barbero:  ${a.barberName}`,
      `  Servicio: ${a.serviceName}`,
      `  Fecha:    ${formatFechaHora(a.start.toISOString())}`,
      `  Cliente:  ${a.clientName} (${a.clientPhone ?? 'sin celular'})`,
    ].join('\n');
  }
  return `Vas a ejecutar ${name}.`;
}

// ---------------------------------------------------------------------------
// El agente
// ---------------------------------------------------------------------------
export class BookingAgent {
  private history: Content[] = [];
  /** Modelo en uso. Solo cambia una vez: del principal al de respaldo, y se queda ahí. */
  private activeModel: string;
  private usingFallback = false;

  constructor(
    private readonly ai: GoogleGenAI,
    model: string,
    private readonly confirm: ConfirmFn,
    private readonly log: LogFn = () => {},
    private readonly fallbackModel?: string,
    private readonly options: AgentOptions = {},
  ) {
    this.activeModel = model;
  }

  /** Procesa un mensaje del usuario y devuelve la respuesta final del agente. */
  async send(userText: string): Promise<string> {
    const checkpoint = this.history.length; // para deshacer el turno si Gemini falla
    this.history.push({ role: 'user', parts: [{ text: userText }] });

    try {
      for (let step = 1; step <= MAX_STEPS; step++) {
        const res = await this.generate(step);
        const calls = res.functionCalls ?? [];
        const modelContent = res.candidates?.[0]?.content;

        if (calls.length === 0) {
          const text = res.text ?? '';
          this.history.push(modelContent ?? { role: 'model', parts: [{ text }] });
          return text.trim() || '(El modelo no devolvió texto.)';
        }

        // Guardamos el contenido del modelo TAL CUAL llegó: trae las thoughtSignature
        // que Gemini necesita para continuar el razonamiento en el siguiente paso.
        this.history.push(modelContent ?? { role: 'model', parts: calls.map((c) => ({ functionCall: c })) });

        // Todas las respuestas de este paso van juntas en un solo turno 'user'.
        const responses: Part[] = [];
        for (const call of calls) {
          const output = await this.handleCall(call);
          responses.push({ functionResponse: { id: call.id, name: call.name, response: { output } } });
        }
        this.history.push({ role: 'user', parts: responses });
      }

      const fallback = 'No pude completar la solicitud en pocos pasos. ¿Puedes decírmelo de otra forma?';
      this.history.push({ role: 'model', parts: [{ text: fallback }] });
      this.log(`límite de ${MAX_STEPS} pasos alcanzado`);
      return fallback;
    } catch (err) {
      this.history.length = checkpoint; // el turno fallido no queda a medias en el historial
      this.log(`error de Gemini: ${err instanceof Error ? err.message : String(err)}`);
      return 'Lo siento, tuve un problema para responder. ¿Lo intentamos de nuevo?';
    }
  }

  /**
   * Llama a Gemini. Los reintentos con backoff exponencial los hace el SDK (retryOptions en cli.ts).
   * Si aun así el modelo está saturado (429 o 5xx) o no contesta a tiempo, se pasa al modelo de respaldo, pero SOLO:
   *   - en el paso 1 del turno (todavía no hay functionCall de este turno en el historial), y
   *   - una vez por sesión (después no se vuelve a cambiar).
   * Si falla a mitad del bucle, no se cambia de modelo: el error sube y send() responde con una disculpa.
   */
  private async generate(step: number): Promise<GenerateContentResponse> {
    try {
      return await this.callModel(this.activeModel, step);
    } catch (err) {
      const slow = err instanceof GeminiTimeoutError;
      const canFallBack = step === 1 && !this.usingFallback && !!this.fallbackModel && (slow || isOverloaded(err));
      if (!canFallBack) throw err;
      this.log(
        `modelo ${this.activeModel} no disponible (${slow ? 'sin respuesta a tiempo' : `HTTP ${(err as ApiError).status}`}); ` +
          `usando modelo de respaldo ${this.fallbackModel} el resto de la sesión`,
      );
      this.usingFallback = true;
      this.activeModel = this.fallbackModel!;
      this.stripThoughtSignatures();
      return await this.callModel(this.activeModel, step);
    }
  }

  private async callModel(model: string, step: number): Promise<GenerateContentResponse> {
    const t0 = Date.now();
    // El abortSignal corta la petición; la carrera garantiza que dejamos de esperar aunque el SDK siga reintentando.
    const limit = this.options.timeoutMs ?? GEMINI_TIMEOUT_MS;
    const abort = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const expired = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        abort.abort();
        reject(new GeminiTimeoutError(limit));
      }, limit);
    });
    const request = this.ai.models.generateContent({
      model,
      contents: this.history,
      config: {
        abortSignal: abort.signal,
        systemInstruction: this.options.extraInstructions
          ? `${buildSystemPrompt()}\n${this.options.extraInstructions}`
          : buildSystemPrompt(),
        tools: [
          {
            functionDeclarations: [
              ...functionDeclarations,
              ...(this.options.extraTools ?? []).map((t) => ({
                name: t.name,
                description: t.description,
                parametersJsonSchema: { type: 'object', properties: {} },
              })),
            ],
          },
        ],
      },
    });
    const res = await Promise.race([request, expired]).finally(() => clearTimeout(timer));
    const u = res.usageMetadata;
    this.log(
      `paso ${step} [${model}]: ${Date.now() - t0} ms, tokens in=${u?.promptTokenCount ?? '?'} out=${u?.candidatesTokenCount ?? '?'} total=${u?.totalTokenCount ?? '?'}`,
    );
    return res;
  }

  /**
   * Las thoughtSignature son del modelo que las generó. Al cambiar de modelo se quitan del
   * historial (y las partes de razonamiento interno), para que el respaldo no reciba firmas ajenas.
   * Los textos, functionCall y functionResponse se conservan, así no se pierde la conversación.
   */
  private stripThoughtSignatures(): void {
    this.history = this.history
      .map((c) => ({
        ...c,
        parts: (c.parts ?? []).filter((p) => !p.thought).map(({ thoughtSignature: _sig, ...rest }) => rest),
      }))
      .filter((c) => c.parts.length > 0);
  }

  /** Valida, pide confirmación si hace falta y ejecuta una llamada a herramienta. */
  private async handleCall(call: FunctionCall): Promise<unknown> {
    const name = call.name ?? '';
    const extra = this.options.extraTools?.find((t) => t.name === name);
    if (extra) {
      const output = await extra.run();
      this.log(`${name} -> ${outcome(output)}`);
      return output;
    }
    const v = validateArgs(name, call.args);
    if (!v.ok) {
      this.log(`${name} -> validación FALLÓ`);
      return v.output; // el modelo recibe el error y puede corregirse; no se ejecuta nada
    }

    // Reglas del canal (ej. WhatsApp: solo citas del celular que escribe). Van antes de confirmar,
    // así el resumen que ve el cliente ya muestra los datos que de verdad se van a usar.
    let args = v.args;
    if (this.options.guardArgs) {
      const g = await this.options.guardArgs(v.name, args);
      if (!g.ok) {
        this.log(`${v.name} -> bloqueada: ${g.output.error}`);
        return g.output;
      }
      args = g.args;
    }

    const shopId = this.options.shopId ?? (await defaultShopId());
    if (REQUIRES_CONFIRMATION.has(v.name)) {
      const ok = await this.confirm(await buildConfirmationSummary(shopId, v.name, args), v.name);
      if (!ok) {
        this.log(`${v.name} -> cancelada por el usuario`);
        return { cancelled_by_user: true };
      }
    }

    const t0 = Date.now();
    const output = await runTool(shopId, v.name, args);
    this.log(`${v.name} -> ${outcome(output)} en ${Date.now() - t0} ms`);
    if (this.options.onToolResult) {
      try {
        await this.options.onToolResult(v.name, args, output);
      } catch (err) {
        this.log(`onToolResult(${v.name}) falló: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return output;
  }
}

/** 429 (cuota/saturación) o 5xx (servidor): vale la pena intentar con otro modelo. Un 400 no. */
function isOverloaded(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 429 || err.status >= 500);
}
