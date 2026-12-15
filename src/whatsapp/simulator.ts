// Simulador de WhatsApp para desarrollo: un chat en el navegador que reemplaza a Meta.
//
//   Tú escribes en el chat → se arma un webhook con la MISMA forma que el de Meta, se FIRMA con el
//   App Secret y entra por POST /webhook/whatsapp → firma, idempotencia y bot reales (A3, A4).
//   El bot responde con el cliente real (A2) → el fetch del simulador guarda el mensaje en la
//   conversación en vez de llamar a Meta → el chat lo muestra.
//
// Así se prueba todo el flujo sin cuenta de Meta, sin token y sin gastar mensajes.
// Solo se activa con WHATSAPP_SIMULATOR=true y nunca con NODE_ENV=production (ver setup.ts).

import express, { Router } from "express";
import { z } from "zod";
import { toWhatsAppId } from "./phone";
import { signPayload, SIGNATURE_HEADER } from "./signature";
import { SIMULATOR_PAGE } from "./simulator-page";

export interface SimEntry {
  id: number;
  at: string;
  /** "in": lo que escribió el cliente (tú). "out": lo que respondió el bot. */
  direction: "in" | "out";
  /** El JSON tal cual: el que se enviaría a Meta ("out") o el resumen de lo escrito ("in"). */
  message: Record<string, unknown>;
}

export interface SimulatorOptions {
  appSecret: string;
  /** Entrega un webhook firmado. Por defecto lo POSTea a webhookUrl; en las pruebas va directo a la app. */
  deliver?: (rawBody: string, signature: string) => Promise<number>;
  webhookUrl?: string;
  /** Teléfono que "recibe" (el número de la barbería), solo para mostrarlo. */
  businessNumber?: string;
  /** Se llama al pulsar "Limpiar" (ej. para que el asistente olvide las conversaciones). */
  onReset?: () => void;
}

const SendBody = z
  .object({
    phone: z.string().regex(/^3\d{9}$/, "Celular colombiano de 10 dígitos"),
    name: z.string().trim().max(60).optional(),
    text: z.string().trim().min(1).max(4096).optional(),
    button: z.object({ id: z.string().min(1), title: z.string().min(1) }).optional(),
    /** Tipo no soportado para probar el aviso del bot (ej. "image", "audio"). */
    other: z.enum(["image", "audio", "sticker"]).optional(),
  })
  .refine((b) => [b.text, b.button, b.other].filter(Boolean).length === 1, "Manda text, button u other (solo uno)");

export function createWhatsAppSimulator(options: SimulatorOptions) {
  const log: SimEntry[] = [];
  let seq = 0;
  const push = (direction: SimEntry["direction"], message: Record<string, unknown>) => {
    const entry = { id: ++seq, at: new Date().toISOString(), direction, message };
    log.push(entry);
    return entry;
  };

  /** Archivos "subidos a Meta" (A6: la tarjeta PNG). Se sirven en GET /media/:id para el chat. */
  const media = new Map<string, { type: string; data: Buffer }>();
  let mediaSeq = 0;

  /** fetch que reemplaza a la Graph API: guarda lo que el bot "envía" y responde como Meta. */
  const fetchImpl: typeof fetch = async (url, init) => {
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });

    // POST /{phone-number-id}/media (multipart): se guarda el archivo y se devuelve un id, como Meta.
    if (String(url).endsWith("/media")) {
      const file = (init?.body as FormData).get("file") as Blob;
      const id = `sim-media-${++mediaSeq}`;
      media.set(id, { type: file.type || "application/octet-stream", data: Buffer.from(await file.arrayBuffer()) });
      return json({ id });
    }

    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    const entry = push("out", body);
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

  router.get("/", (_req, res) => {
    res.type("html").send(SIMULATOR_PAGE);
  });

  /** Conversación con un número (o todas), desde el id `after` en adelante. */
  router.get("/messages", (req, res) => {
    const after = Number(req.query.after ?? 0);
    const wa = typeof req.query.phone === "string" && /^3\d{9}$/.test(req.query.phone) ? toWhatsAppId(req.query.phone) : null;
    res.json(
      log.filter(
        (e) => e.id > after && (!wa || (e.direction === "out" ? e.message.to === wa : e.message.from === wa)),
      ),
    );
  });

  /** El "cliente" escribe o toca un botón: se arma el webhook de Meta, se firma y se entrega. */
  router.post("/send", async (req, res) => {
    const parsed = SendBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_arguments", details: z.flattenError(parsed.error) });
      return;
    }
    const { phone, name, text, button, other } = parsed.data;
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
                metadata: { display_phone_number: options.businessNumber ?? "SIMULADOR", phone_number_id: "SIMULATOR" },
                contacts: [{ wa_id: from, profile: { name: name || "Cliente" } }],
                messages: [message],
              },
            },
          ],
        },
      ],
    };

    push("in", { from, name: name || null, text, button, other });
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

  router.post("/reset", (_req, res) => {
    log.length = 0;
    media.clear();
    options.onReset?.();
    res.json({ ok: true });
  });

  return { router, fetch: fetchImpl, messages: () => [...log] };
}
