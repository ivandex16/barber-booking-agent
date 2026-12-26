// Mensajes ENTRANTES de WhatsApp: convierte el JSON del webhook de Meta en algo simple para el bot,
// y registra cada mensaje para no procesarlo dos veces.
//
// Forma del webhook (resumida):
// { object: "whatsapp_business_account",
//   entry: [{ changes: [{ field: "messages", value: {
//     metadata: { phone_number_id },
//     contacts: [{ wa_id, profile: { name } }],
//     messages: [{ id: "wamid...", from, timestamp, type: "text", text: { body } }
//              | { ..., type: "interactive", interactive: { type: "button_reply", button_reply: { id, title } } }],
//     statuses: [...]   ← avisos de "enviado / entregado / leído" de NUESTROS mensajes: se ignoran
//   } }] }] }

import { z } from "zod";
import { pool } from "../api/db";

export interface InboundMessage {
  /** Id del mensaje en WhatsApp ("wamid..."): clave de idempotencia. */
  wamid: string;
  /** Quién escribe: número internacional sin + (ej. 573001234567). */
  from: string;
  /** A qué número le escribió (metadata.phone_number_id): dice de qué barbería es el mensaje (fase 6a). */
  phoneNumberId?: string | null;
  /** Nombre del perfil de WhatsApp, si Meta lo manda. */
  profileName: string | null;
  sentAt: Date;
  kind: "text" | "button" | "unsupported";
  /** kind "text": lo que escribió. */
  text?: string;
  /** kind "button": el id que pusimos al botón (ej. "book") y su título. */
  buttonId?: string;
  buttonTitle?: string;
  /** kind "unsupported": tipo original (image, audio, sticker...). */
  originalType?: string;
}

// Esquema tolerante: Meta agrega campos con el tiempo; solo se exige lo que se usa.
// Desde 2026 algunos avisos traen contactos sin wa_id (solo user_id) y mensajes sin "from":
// se aceptan y luego se ignoran, en vez de rechazar el webhook entero.
const Message = z.object({
  id: z.string(),
  from: z.string().optional(),
  timestamp: z.string(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  interactive: z
    .object({
      type: z.string(),
      button_reply: z.object({ id: z.string(), title: z.string() }).optional(),
    })
    .optional(),
});
const Change = z.object({
  field: z.string(),
  value: z.object({
    metadata: z.object({ phone_number_id: z.string() }).optional(),
    contacts: z.array(z.object({ wa_id: z.string().optional(), profile: z.object({ name: z.string().optional() }).optional() })).optional(),
    messages: z.array(Message).optional(),
  }),
});
type Change = z.infer<typeof Change>;
/**
 * Cada cambio se valida por separado: uno con forma rara (un aviso de estado, una alerta de la cuenta)
 * no tumba a los demás. Los que no se entienden quedan fuera y se avisan con `onSkip` (extractMessages).
 */
export const WebhookPayload = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({ changes: z.array(z.unknown()) })),
});
export type WebhookPayload = z.infer<typeof WebhookPayload>;

/** Extrae los mensajes de un webhook. Un mismo POST puede traer varios (o ninguno: solo estados). */
export function extractMessages(payload: WebhookPayload, onSkip?: (reason: string) => void): InboundMessage[] {
  const out: InboundMessage[] = [];
  for (const entry of payload.entry) {
    for (const raw of entry.changes) {
      const parsed = Change.safeParse(raw);
      if (!parsed.success) {
        // Solo los nombres de los campos (nunca los valores: pueden traer teléfonos).
        onSkip?.(parsed.error.issues.map((i) => `${i.path.join(".") || "(raíz)"}: ${i.code}`).join(", "));
        continue;
      }
      const change: Change = parsed.data;
      if (change.field !== "messages") continue;
      const names = new Map(change.value.contacts?.filter((c) => c.wa_id).map((c) => [c.wa_id!, c.profile?.name ?? null]));
      for (const m of change.value.messages ?? []) {
        if (!m.from) {
          onSkip?.(`mensaje ${m.type} sin "from"`);
          continue;
        }
        const base = {
          wamid: m.id,
          from: m.from,
          phoneNumberId: change.value.metadata?.phone_number_id ?? null,
          profileName: names.get(m.from) ?? null,
          sentAt: new Date(Number(m.timestamp) * 1000),
        };
        if (m.type === "text" && m.text) {
          out.push({ ...base, kind: "text", text: m.text.body });
        } else if (m.type === "interactive" && m.interactive?.button_reply) {
          out.push({ ...base, kind: "button", buttonId: m.interactive.button_reply.id, buttonTitle: m.interactive.button_reply.title });
        } else {
          out.push({ ...base, kind: "unsupported", originalType: m.type });
        }
      }
    }
  }
  return out;
}

/**
 * Registra un mensaje entrante. Devuelve true si es NUEVO (hay que procesarlo) y false si ya se había
 * recibido (Meta lo reenvió). ON CONFLICT DO NOTHING lo hace atómico: dos POST simultáneos con el
 * mismo wamid no pueden ganar los dos.
 */
export async function recordInbound(msg: Pick<InboundMessage, "wamid" | "from">): Promise<boolean> {
  const { rowCount } = await pool.query(
    `INSERT INTO whatsapp_inbound (wamid, from_phone) VALUES ($1, $2) ON CONFLICT (wamid) DO NOTHING`,
    [msg.wamid, msg.from],
  );
  return rowCount === 1;
}
