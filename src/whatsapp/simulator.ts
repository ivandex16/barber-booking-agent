// Simulador de WhatsApp para desarrollo: un chat en el navegador que reemplaza a Meta.
//
//   Tú escribes en el chat → se arma un webhook con la MISMA forma que el de Meta, se FIRMA con el
//   App Secret y entra por POST /webhook/whatsapp → firma, idempotencia y bot reales (A3, A4).
//   El bot responde con el cliente real (A2) → el fetch del simulador guarda el mensaje en la
//   conversación en vez de llamar a Meta → el chat lo muestra.
//
// Así se prueba todo el flujo sin cuenta de Meta, sin token y sin gastar mensajes.
// Desarrollo: WHATSAPP_SIMULATOR=true (nunca con NODE_ENV=production). Demo pública en internet:
// WHATSAPP_SIMULATOR=demo, con un visitante por cookie firmada y límites (ver demo.ts y setup.ts).

import { randomBytes } from "node:crypto";
import express, { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  createRateLimiter,
  createVisitorCookies,
  createVisitorRegistry,
  DEMO_COOKIE,
  randomDemoPhone,
  readCookie,
  type VisitorCookies,
} from "./demo";
import { toWhatsAppId } from "./phone";
import { signPayload, SIGNATURE_HEADER } from "./signature";
import { simulatorPage } from "./simulator-page";

export interface SimEntry {
  id: number;
  at: string;
  /** "in": lo que escribió el cliente (tú). "out": lo que respondió el bot. */
  direction: "in" | "out";
  /** El JSON tal cual: el que se enviaría a Meta ("out") o el resumen de lo escrito ("in"). */
  message: Record<string, unknown>;
  /** El número "de la barbería" de la conversación (fase 6a): SIMULATOR o SIM-<slug>. */
  line: string;
}

/** Número simulado de cada barbería: sin ?shop es la barbería por defecto (como siempre). */
export const simulatorLine = (shop?: string | null) => (shop ? `SIM-${shop}` : "SIMULATOR");
const ShopSlug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);

export interface SimulatorOptions {
  appSecret: string;
  /** Entrega un webhook firmado. Por defecto lo POSTea a webhookUrl; en las pruebas va directo a la app. */
  deliver?: (rawBody: string, signature: string) => Promise<number>;
  webhookUrl?: string;
  /** Teléfono que "recibe" (el número de la barbería), solo para mostrarlo. */
  businessNumber?: string;
  /** Se llama al pulsar "Limpiar" (ej. para que el asistente olvide las conversaciones). */
  onReset?: () => void;
  /** Demo: se olvidó UN visitante ("Limpiar" o inactividad). Recibe su wa_id (57399…). */
  onForget?: (waId: string) => void;
  /** Activa la demo pública. Sin esto, el simulador es el de desarrollo de siempre. */
  demo?: DemoOptions;
}

export interface DemoOptions {
  /** Firma de las cookies. Por defecto un secreto nuevo en cada arranque. */
  cookies?: VisitorCookies;
  /** Mensajes por visitante en cada ventana (por defecto 20 cada 10 min). */
  messagesPerWindow?: number;
  windowMs?: number;
  /** Visitantes a la vez (por defecto 200) y minutos sin actividad para olvidarlos (por defecto 30). */
  maxVisitors?: number;
  idleMs?: number;
  /** Imágenes guardadas (tarjetas). Al pasar el tope se borran las más viejas. Por defecto 50. */
  maxMedia?: number;
  /** Largo máximo de un mensaje (por defecto 500, igual que el asistente). */
  maxTextLength?: number;
  now?: () => number;
}

const SendBody = z
  .object({
    phone: z.string().regex(/^3\d{9}$/, "Celular colombiano de 10 dígitos"),
    name: z.string().trim().max(60).optional(),
    text: z.string().trim().min(1).max(4096).optional(),
    button: z.object({ id: z.string().min(1), title: z.string().min(1) }).optional(),
    /** Tipo no soportado para probar el aviso del bot (ej. "image", "audio"). */
    other: z.enum(["image", "audio", "sticker"]).optional(),
    /** Barbería a la que se le escribe (slug). Sin esto, la barbería por defecto. */
    shop: ShopSlug.optional(),
  })
  .refine((b) => [b.text, b.button, b.other].filter(Boolean).length === 1, "Manda text, button u other (solo uno)");

/** Máximo de mensajes guardados en la demo (entre todos los visitantes). */
const DEMO_MAX_ENTRIES = 5000;

export function createWhatsAppSimulator(options: SimulatorOptions) {
  const demo = options.demo;
  let log: SimEntry[] = [];
  let seq = 0;
  const push = (direction: SimEntry["direction"], message: Record<string, unknown>, line: string) => {
    const entry = { id: ++seq, at: new Date().toISOString(), direction, message, line };
    log.push(entry);
    if (demo && log.length > DEMO_MAX_ENTRIES) log.splice(0, log.length - DEMO_MAX_ENTRIES);
    return entry;
  };
  /** ¿El mensaje es de la conversación con este wa_id? (lo que escribió o lo que le respondieron) */
  const belongsTo = (e: SimEntry, wa: string, line?: string) =>
    (!line || e.line === line) && (e.direction === "out" ? e.message.to === wa : e.message.from === wa);
  /** La barbería pedida en ?shop= (o ninguna: la de siempre). */
  const lineOf = (req: Request) => {
    const shop = ShopSlug.safeParse(req.query.shop);
    return simulatorLine(shop.success ? shop.data : null);
  };

  /** Archivos "subidos a Meta" (A6: la tarjeta PNG). Se sirven en GET /media/:id para el chat. */
  const media = new Map<string, { type: string; data: Buffer }>();
  let mediaSeq = 0;
  const maxMedia = demo ? (demo.maxMedia ?? 50) : Infinity;

  // --- Demo pública: visitantes, límites y olvido -------------------------------------------
  const cookies = demo ? (demo.cookies ?? createVisitorCookies()) : undefined;
  const limiter = createRateLimiter({ limit: demo?.messagesPerWindow ?? 20, windowMs: demo?.windowMs ?? 10 * 60_000, now: demo?.now });
  const forgetVisitor = (phone: string) => {
    const wa = toWhatsAppId(phone);
    log = log.filter((e) => !belongsTo(e, wa));
    limiter.forget(phone);
    options.onForget?.(wa);
  };
  const visitors = createVisitorRegistry({
    maxVisitors: demo?.maxVisitors ?? 200,
    idleMs: demo?.idleMs ?? 30 * 60_000,
    onEvict: forgetVisitor,
    now: demo?.now,
  });
  /** El celular del visitante según su cookie firmada (null si no tiene una válida). */
  const visitorOf = (req: Request) => cookies?.decode(readCookie(req.headers.cookie, DEMO_COOKIE)) ?? null;
  /** Demo: responde 401 si no hay cookie válida (la página se recarga y recibe una nueva). */
  const requireVisitor = (req: Request, res: Response): string | null => {
    visitors.sweep();
    const phone = visitorOf(req);
    if (!phone) res.status(401).json({ error: "NO_VISITOR", message: "Recarga la página para empezar una conversación nueva." });
    return phone;
  };

  /** fetch que reemplaza a la Graph API: guarda lo que el bot "envía" y responde como Meta. */
  const fetchImpl: typeof fetch = async (url, init) => {
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });

    // POST /{phone-number-id}/media (multipart): se guarda el archivo y se devuelve un id, como Meta.
    if (String(url).endsWith("/media")) {
      const file = (init?.body as FormData).get("file") as Blob;
      // En la demo el id no se puede adivinar: la tarjeta lleva el nombre y la cita de otro visitante.
      const id = demo ? `sim-media-${randomBytes(12).toString("hex")}` : `sim-media-${++mediaSeq}`;
      media.set(id, { type: file.type || "application/octet-stream", data: Buffer.from(await file.arrayBuffer()) });
      while (media.size > maxMedia) media.delete(media.keys().next().value!);
      return json({ id });
    }

    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    // .../v27.0/<phone_number_id>/messages: desde qué "número" respondió el bot.
    const line = /\/v[\d.]+\/([^/]+)\/messages$/.exec(String(url))?.[1] ?? "SIMULATOR";
    const entry = push("out", body, line);
    return new Response(
      JSON.stringify({ messaging_product: "whatsapp", contacts: [{ input: body.to, wa_id: body.to }], messages: [{ id: `wamid.sim.out.${entry.id}` }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const deliver =
    options.deliver ??
    (async (raw: string, signature: string) => {
      if (!options.webhookUrl) throw new Error("Falta webhookUrl");
      const res = await fetch(options.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", [SIGNATURE_HEADER]: signature },
        body: raw,
      });
      return res.status;
    });

  const router = Router();
  router.use(express.json());

  router.get("/", (req, res) => {
    if (!demo || !cookies) {
      res.type("html").send(simulatorPage(null));
      return;
    }
    // Demo: si no trae una cookie válida, se le da un celular nuevo. Dura un día en su navegador.
    visitors.sweep();
    const phone = visitorOf(req) ?? randomDemoPhone();
    visitors.touch(phone);
    const https = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.setHeader(
      "Set-Cookie",
      `${DEMO_COOKIE}=${encodeURIComponent(cookies.encode(phone))}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax${https ? "; Secure" : ""}`,
    );
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(simulatorPage({ phone, messagesPerWindow: demo.messagesPerWindow ?? 20 }));
  });

  /** Conversación con un número (o todas), desde el id `after` en adelante. En la demo, solo la propia. */
  router.get("/messages", (req, res) => {
    const after = Number(req.query.after ?? 0);
    const line = lineOf(req);
    let wa: string | null;
    if (demo) {
      const phone = requireVisitor(req, res);
      if (!phone) return;
      wa = toWhatsAppId(phone);
    } else {
      wa = typeof req.query.phone === "string" && /^3\d{9}$/.test(req.query.phone) ? toWhatsAppId(req.query.phone) : null;
    }
    res.json(log.filter((e) => e.id > after && e.line === line && (!wa || belongsTo(e, wa))));
  });

  /** El "cliente" escribe o toca un botón: se arma el webhook de Meta, se firma y se entrega. */
  router.post("/send", async (req, res) => {
    if (demo) {
      // El celular sale de la cookie, no del body: así nadie escribe "como" otro visitante.
      const phone = requireVisitor(req, res);
      if (!phone) return;
      const text = (req.body as { text?: unknown } | undefined)?.text;
      if (typeof text === "string" && text.trim().length > (demo.maxTextLength ?? 500)) {
        res.status(400).json({ error: "TEXT_TOO_LONG", message: `Máximo ${demo.maxTextLength ?? 500} caracteres.` });
        return;
      }
      const allowed = limiter.take(phone);
      if (!allowed.ok) {
        const retryAfterSec = Math.ceil(allowed.retryAfterMs / 1000);
        res.setHeader("Retry-After", String(retryAfterSec));
        res.status(429).json({ error: "RATE_LIMITED", retryAfterSec, message: `Vas muy rápido: espera ${retryAfterSec} s.` });
        return;
      }
      visitors.touch(phone);
      req.body = { ...(req.body as object), phone };
    }
    const parsed = SendBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_arguments", details: z.flattenError(parsed.error) });
      return;
    }
    const { phone, name, text, button, other, shop } = parsed.data;
    const line = simulatorLine(shop);
    const from = toWhatsAppId(phone);
    const wamid = `wamid.sim.in.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
    const timestamp = String(Math.floor(Date.now() / 1000));

    const message = text
      ? { from, id: wamid, timestamp, type: "text", text: { body: text } }
      : button
        ? { from, id: wamid, timestamp, type: "interactive", interactive: { type: "button_reply", button_reply: button } }
        : { from, id: wamid, timestamp, type: other };

    const payload = {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "SIMULATOR_WABA",
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                metadata: { display_phone_number: options.businessNumber ?? "SIMULADOR", phone_number_id: line },
                contacts: [{ wa_id: from, profile: { name: name || "Cliente" } }],
                messages: [message],
              },
            },
          ],
        },
      ],
    };

    push("in", { from, name: name || null, text, button, other }, line);
    const raw = JSON.stringify(payload);
    const status = await deliver(raw, signPayload(raw, options.appSecret));
    res.json({ ok: status === 200, webhookStatus: status });
  });

  /** La imagen subida, para que el chat la muestre (<img src="media/sim-media-1">). */
  router.get("/media/:id", (req, res) => {
    const file = media.get(req.params.id);
    if (!file) {
      res.status(404).json({ error: "NOT_FOUND" });
      return;
    }
    res.type(file.type).send(file.data);
  });

  router.post("/reset", (req, res) => {
    if (demo) {
      // Demo: "Limpiar" borra solo tu conversación (y lo que el agente recordaba de ti).
      const phone = requireVisitor(req, res);
      if (!phone) return;
      const wa = toWhatsAppId(phone);
      log = log.filter((e) => !belongsTo(e, wa));
      options.onForget?.(wa);
      res.json({ ok: true });
      return;
    }
    log.length = 0;
    media.clear();
    options.onReset?.();
    res.json({ ok: true });
  });

  return { router, fetch: fetchImpl, messages: () => [...log], visitors: () => visitors.size() };
}
