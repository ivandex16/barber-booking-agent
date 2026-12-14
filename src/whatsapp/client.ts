// Cliente de la WhatsApp Cloud API (Meta). Solo ENVÍA mensajes; recibir es el webhook (A3).
//
// - Se habla con la Graph API con fetch (sin SDK): POST /{versión}/{phone-number-id}/messages.
// - Cada mensaje se valida con Zod ANTES de enviarlo (límites de Meta: botón 20 caracteres, etc.):
//   un error nuestro se ve en el código, no como un 400 críptico de Meta.
// - Reintenta solo lo que puede arreglarse esperando (red, 429, 5xx); un 400 no se reintenta.
// - El token nunca se registra; los teléfonos se registran enmascarados.
//
// Documentación: https://developers.facebook.com/documentation/business-messaging/whatsapp/

import { z } from "zod";
import { maskPhone } from "./phone";

export const DEFAULT_API_VERSION = "v27.0";
const GRAPH_BASE_URL = "https://graph.facebook.com";

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------

export interface WhatsAppConfig {
  /** Token de acceso (temporal de 24 h al empezar; luego un System User token). */
  token: string;
  /** "Phone number ID" del número que envía (no es el número de teléfono). */
  phoneNumberId: string;
  apiVersion: string;
}

/** Lee la configuración del entorno. Si falta algo, dice exactamente qué variable. */
export function loadWhatsAppConfig(env: NodeJS.ProcessEnv = process.env): WhatsAppConfig {
  const missing = ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"].filter((k) => !env[k]);
  if (missing.length) throw new Error(`Faltan variables de entorno de WhatsApp: ${missing.join(", ")} (ver .env.example)`);
  return {
    token: env.WHATSAPP_TOKEN!,
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID!,
    apiVersion: env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION,
  };
}

// ---------------------------------------------------------------------------
// Validación de lo que se envía (límites de Meta)
// ---------------------------------------------------------------------------

/** wa_id: número internacional sin "+", ej. 573001234567. Usa toWhatsAppId() para convertir. */
const WaId = z.string().regex(/^\d{8,15}$/, "El destino debe ser el número internacional sin + (ej. 573001234567)");

const Text = z.object({ to: WaId, body: z.string().min(1).max(4096), previewUrl: z.boolean().optional() });

const ReplyButton = z.object({ id: z.string().min(1).max(256), title: z.string().min(1).max(20) });
const Buttons = z
  .object({
    to: WaId,
    body: z.string().min(1).max(1024),
    buttons: z.array(ReplyButton).min(1).max(3),
    header: z.string().min(1).max(60).optional(),
    footer: z.string().min(1).max(60).optional(),
  })
  .refine((m) => new Set(m.buttons.map((b) => b.id)).size === m.buttons.length, "Los ids de los botones deben ser únicos");

const CtaUrl = z.object({
  to: WaId,
  body: z.string().min(1).max(1024),
  buttonText: z.string().min(1).max(20),
  url: z.url({ protocol: /^https?$/ }),
  header: z.string().min(1).max(60).optional(),
  footer: z.string().min(1).max(60).optional(),
});

const Image = z
  .object({
    to: WaId,
    link: z.url({ protocol: /^https$/ }).optional(), // imagen pública por URL
    mediaId: z.string().min(1).optional(), // o una imagen subida antes a Meta (A6)
    caption: z.string().max(1024).optional(),
  })
  .refine((m) => !!m.link !== !!m.mediaId, "La imagen necesita link o mediaId (solo uno)");

const Template = z.object({ to: WaId, name: z.string().min(1), language: z.string().min(2).default("es") });

export type TextMessage = z.input<typeof Text>;
export type ButtonsMessage = z.input<typeof Buttons>;
export type CtaUrlMessage = z.input<typeof CtaUrl>;
export type ImageMessage = z.input<typeof Image>;
export type TemplateMessage = z.input<typeof Template>;

// ---------------------------------------------------------------------------
// Errores
// ---------------------------------------------------------------------------

/** Error devuelto por la Graph API. `code` es el código de Meta (ej. 131047: fuera de la ventana de 24 h). */
export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
    readonly fbtraceId?: string,
  ) {
    super(message);
    this.name = "WhatsAppApiError";
  }
  /** ¿Vale la pena reintentar? Solo límites de velocidad y fallas del servidor de Meta. */
  get retryable(): boolean {
    return this.status === 429 || this.status >= 500 || this.code === 130429;
  }
}

const GraphErrorBody = z.object({
  error: z.object({ message: z.string(), code: z.number().optional(), fbtrace_id: z.string().optional() }),
});
const SendResponse = z.object({ messages: z.array(z.object({ id: z.string() })).min(1) });
const UploadResponse = z.object({ id: z.string().min(1) });

/** Archivo para subir a Meta (A6: la tarjeta PNG). Meta acepta imágenes JPEG/PNG de hasta 5 MB. */
export interface MediaUpload {
  data: Uint8Array;
  mimeType: "image/png" | "image/jpeg";
  filename: string;
}

// ---------------------------------------------------------------------------
// Cliente
// ---------------------------------------------------------------------------

export interface ClientOptions {
  /** fetch a usar (en las pruebas se pasa uno falso: nunca se llama a Meta de verdad). */
  fetch?: typeof fetch;
  /** Reintentos ante red/429/5xx. Por defecto 2 (3 intentos en total). */
  retries?: number;
  /** Espera base entre reintentos; se duplica en cada intento (backoff exponencial). */
  retryDelayMs?: number;
  timeoutMs?: number;
  log?: (line: string) => void;
}

export interface SendResult {
  /** "wamid..." de Meta: sirve para rastrear el mensaje y para marcar leídos. */
  messageId: string;
}

export function createWhatsAppClient(config: WhatsAppConfig, options: ClientOptions = {}) {
  const doFetch = options.fetch ?? fetch;
  const retries = options.retries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 500;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const log = options.log ?? ((line: string) => console.info(line));
  const base = `${GRAPH_BASE_URL}/${config.apiVersion}/${config.phoneNumberId}`;
  const url = `${base}/messages`;
  const mediaUrl = `${base}/media`;

  /**
   * Hace la petición con reintentos (red caída, 429, 5xx) y backoff exponencial.
   * `label` es lo que sale en el log (el celular enmascarado o "media"): nunca el token.
   */
  async function request<T>(
    kind: string,
    label: string,
    target: string,
    init: () => RequestInit,
    read: (json: unknown) => T,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      try {
        const res = await doFetch(target, { ...init(), signal: AbortSignal.timeout(timeoutMs) });
        const json: unknown = await res.json().catch(() => null);

        if (!res.ok) {
          const parsed = GraphErrorBody.safeParse(json);
          const e = parsed.success ? parsed.data.error : undefined;
          throw new WhatsAppApiError(e?.message ?? `HTTP ${res.status}`, res.status, e?.code, e?.fbtrace_id);
        }

        const result = read(json);
        log(`[whatsapp] ${kind} → ${label} ok ${Date.now() - started} ms`);
        return result;
      } catch (err) {
        // Red caída o timeout: sin respuesta, se puede reintentar. Errores de Meta: según retryable.
        const retryable = err instanceof WhatsAppApiError ? err.retryable : !(err instanceof z.ZodError);
        const detail = err instanceof WhatsAppApiError ? `${err.status}${err.code ? ` code ${err.code}` : ""}` : String(err);
        log(`[whatsapp] ${kind} → ${label} falló (intento ${attempt + 1}): ${detail}`);
        if (!retryable || attempt >= retries) throw err;
        await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** attempt));
      }
    }
  }

  async function post(kind: string, to: string, payload: Record<string, unknown>): Promise<SendResult> {
    const body = JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...payload });
    return request(
      kind,
      maskPhone(to),
      url,
      () => ({ method: "POST", headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" }, body }),
      (json) => ({ messageId: SendResponse.parse(json).messages[0]!.id }),
    );
  }

  // Los métodos son async: si la validación falla, el error llega como promesa rechazada
  // (igual que un error de Meta), y quien llama lo maneja en un solo lugar con try/catch.
  return {
    /** Texto simple. Solo dentro de las 24 h desde el último mensaje del cliente. */
    async sendText(message: TextMessage): Promise<SendResult> {
      const m = Text.parse(message);
      return post("texto", m.to, { type: "text", text: { body: m.body, preview_url: m.previewUrl ?? false } });
    },

    /** Hasta 3 botones de respuesta rápida. Al tocar uno, el webhook recibe su `id`. */
    async sendButtons(message: ButtonsMessage): Promise<SendResult> {
      const m = Buttons.parse(message);
      return post("botones", m.to, {
        type: "interactive",
        interactive: {
          type: "button",
          ...(m.header ? { header: { type: "text", text: m.header } } : {}),
          body: { text: m.body },
          ...(m.footer ? { footer: { text: m.footer } } : {}),
          action: { buttons: m.buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })) },
        },
      });
    },

    /** Un botón que abre un enlace (el de la web de reservas con el token). */
    async sendCtaUrl(message: CtaUrlMessage): Promise<SendResult> {
      const m = CtaUrl.parse(message);
      return post("enlace", m.to, {
        type: "interactive",
        interactive: {
          type: "cta_url",
          ...(m.header ? { header: { type: "text", text: m.header } } : {}),
          body: { text: m.body },
          ...(m.footer ? { footer: { text: m.footer } } : {}),
          action: { name: "cta_url", parameters: { display_text: m.buttonText, url: m.url } },
        },
      });
    },

    /** Imagen por URL pública (https) o por id de un archivo subido a Meta. */
    async sendImage(message: ImageMessage): Promise<SendResult> {
      const m = Image.parse(message);
      return post("imagen", m.to, {
        type: "image",
        image: { ...(m.link ? { link: m.link } : { id: m.mediaId }), ...(m.caption ? { caption: m.caption } : {}) },
      });
    },

    /**
     * Sube un archivo a Meta y devuelve su id, para mandarlo con sendImage({ mediaId }).
     * Sirve cuando la imagen no tiene URL pública (la tarjeta se genera en memoria).
     * multipart/form-data: el Content-Type (con el boundary) lo pone fetch a partir del FormData.
     */
    async uploadMedia(file: MediaUpload): Promise<{ mediaId: string }> {
      if (file.data.byteLength === 0 || file.data.byteLength > 5 * 1024 * 1024) {
        throw new RangeError(`La imagen debe pesar entre 1 byte y 5 MB (pesa ${file.data.byteLength} bytes)`);
      }
      return request(
        "subida",
        "media",
        mediaUrl,
        () => {
          const form = new FormData();
          form.append("messaging_product", "whatsapp");
          form.append("type", file.mimeType);
          form.append("file", new Blob([new Uint8Array(file.data)], { type: file.mimeType }), file.filename);
          return { method: "POST", headers: { Authorization: `Bearer ${config.token}` }, body: form };
        },
        (json) => ({ mediaId: UploadResponse.parse(json).id }),
      );
    },

    /**
     * Plantilla aprobada. Es lo único que se puede enviar FUERA de la ventana de 24 h.
     * Para la primera prueba con el número de Meta sirve la plantilla "hello_world" (idioma "en_US").
     */
    async sendTemplate(message: TemplateMessage): Promise<SendResult> {
      const m = Template.parse(message);
      return post("plantilla", m.to, { type: "template", template: { name: m.name, language: { code: m.language } } });
    },
  };
}

export type WhatsAppClient = ReturnType<typeof createWhatsAppClient>;
