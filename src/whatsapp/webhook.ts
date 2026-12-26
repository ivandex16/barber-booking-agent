// Webhook de WhatsApp (tarea A3): la puerta por donde Meta nos entrega los mensajes de los clientes.
//
//   GET  /webhook/whatsapp  → verificación: al conectar el webhook en Meta, responde el "challenge"
//   POST /webhook/whatsapp  → mensajes: verifica la firma, responde 200 YA y procesa después
//
// Reglas:
//   1. Sin firma válida → 401. Nadie más que Meta puede hablarle al bot.
//   2. Responder 200 enseguida: si Meta no recibe respuesta rápido, reintenta y duplica.
//   3. Cada mensaje se procesa UNA vez (whatsapp_inbound, por wamid).
//   4. Un error al procesar un mensaje no tumba el webhook ni afecta a los demás.

import express, { Router, type Request, type Response } from "express";
import { maskPhone } from "./phone";
import { extractMessages, recordInbound, WebhookPayload, type InboundMessage } from "./inbound";
import { isValidSignature, sameSecret, SIGNATURE_HEADER } from "./signature";

export interface WebhookOptions {
  /** Texto que tú inventas y pegas también en Meta al configurar el webhook. */
  verifyToken: string;
  /** App Secret de tu app de Meta (Configuración de la app → Básica). Firma los POST. */
  appSecret: string;
  /** Qué hacer con cada mensaje nuevo (el bot, tarea A4). */
  onMessage: (msg: InboundMessage) => Promise<void>;
  /** Para pruebas: reemplaza el registro en la base. */
  recordInbound?: (msg: InboundMessage) => Promise<boolean>;
  log?: (line: string) => void;
  /** Para pruebas: se llama cuando termina de procesar un POST (tras responder 200). */
  onProcessed?: () => void;
}

export function createWhatsAppWebhook(options: WebhookOptions): Router {
  const log = options.log ?? ((line: string) => console.info(line));
  const record = options.recordInbound ?? recordInbound;
  const router = Router();

  // 1) Verificación del webhook (una vez, al conectarlo en Meta).
  router.get("/", (req: Request, res: Response) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && typeof token === "string" && sameSecret(token, options.verifyToken) && typeof challenge === "string") {
      log("[webhook] verificado por Meta");
      res.status(200).type("text/plain").send(challenge);
      return;
    }
    res.sendStatus(403);
  });

  // 2) Mensajes. express.raw: la firma se calcula sobre los bytes EXACTOS; si Express los convierte
  //    a JSON y luego otra vez a texto, cambian espacios u orden y la firma ya no coincide.
  router.post("/", express.raw({ type: "*/*", limit: "1mb" }), (req: Request, res: Response) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!isValidSignature(raw, req.get(SIGNATURE_HEADER), options.appSecret)) {
      log("[webhook] firma inválida: rechazado");
      res.sendStatus(401);
      return;
    }

    let payload: WebhookPayload;
    try {
      const parsed = WebhookPayload.safeParse(JSON.parse(raw.toString("utf8")));
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".") || "(raíz)"}: ${i.code}`).join(", "));
      payload = parsed.data;
    } catch (err) {
      // Firmado por Meta pero con una forma que no conocemos: 200 para que no reintente sin fin.
      // Se registra QUÉ campo no cuadró (nunca los valores: pueden traer teléfonos).
      const why = err instanceof SyntaxError ? "JSON inválido" : (err as Error).message.slice(0, 200);
      log(`[webhook] cuerpo no reconocido: ignorado (${why})`);
      res.sendStatus(200);
      options.onProcessed?.();
      return;
    }

    res.sendStatus(200); // responder YA; lo demás ocurre después

    void (async () => {
      for (const msg of extractMessages(payload, (reason) => log(`[webhook] parte del aviso ignorada: ${reason}`))) {
        try {
          if (!(await record(msg))) {
            log(`[webhook] ${msg.wamid} repetido (Meta lo reenvió): ignorado`);
            continue;
          }
          log(`[webhook] ${msg.kind} de ${maskPhone(msg.from)}`);
          await options.onMessage(msg);
        } catch (err) {
          log(`[webhook] error procesando ${msg.wamid}: ${String(err)}`);
        }
      }
      options.onProcessed?.();
    })();
  });

  return router;
}

/** Lee la configuración del webhook del entorno, o null si falta (la API arranca sin webhook). */
export function webhookConfigFromEnv(env: NodeJS.ProcessEnv = process.env): Pick<WebhookOptions, "verifyToken" | "appSecret"> | null {
  if (!env.WHATSAPP_VERIFY_TOKEN || !env.WHATSAPP_APP_SECRET) return null;
  return { verifyToken: env.WHATSAPP_VERIFY_TOKEN, appSecret: env.WHATSAPP_APP_SECRET };
}
