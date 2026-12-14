// Prueba manual del cliente de WhatsApp contra Meta (necesita las variables WHATSAPP_* en .env).
//
//   Primera prueba (funciona aunque el número nunca te haya escrito):
//     npx tsx --env-file=.env scripts/whatsapp-send.ts 3001234567 plantilla
//   Después de escribirle "hola" al número de prueba desde tu WhatsApp (abre la ventana de 24 h):
//     npx tsx --env-file=.env scripts/whatsapp-send.ts 3001234567 texto
//     npx tsx --env-file=.env scripts/whatsapp-send.ts 3001234567 botones
//     npx tsx --env-file=.env scripts/whatsapp-send.ts 3001234567 enlace

import { createWhatsAppClient, loadWhatsAppConfig, WhatsAppApiError } from "../src/whatsapp/client";
import { toWhatsAppId } from "../src/whatsapp/phone";

const [phone, kind = "plantilla"] = process.argv.slice(2);
if (!phone) {
  console.error("Uso: scripts/whatsapp-send.ts <celular 3xxxxxxxxx> [plantilla|texto|botones|enlace]");
  process.exit(1);
}

const wa = createWhatsAppClient(loadWhatsAppConfig());
const to = toWhatsAppId(phone);
const web = process.env.PUBLIC_WEB_URL ?? "http://localhost:5173";

const senders = {
    plantilla: () => wa.sendTemplate({ to, name: "hello_world", language: "en_US" }),
    texto: () => wa.sendText({ to, body: "Hola 👋 Prueba del cliente de WhatsApp de Filo Barber Club." }),
    botones: () =>
      wa.sendButtons({
        to,
        body: "¡Hola! 👋 Bienvenido a Filo Barber Club. ¿En qué te podemos ayudar?",
        buttons: [
          { id: "book", title: "Agendar cita" },
          { id: "location", title: "Ver ubicación" },
          { id: "help", title: "Necesito ayuda" },
        ],
      }),
    enlace: () =>
      wa.sendCtaUrl({ to, body: "Elige tu barbero, servicio y hora aquí:", buttonText: "Reservar", url: `${web}/reservar?t=prueba` }),
};
const send = senders[kind as keyof typeof senders];
if (!send) {
  console.error(`Tipo desconocido: ${kind}. Usa: ${Object.keys(senders).join(", ")}`);
  process.exit(1);
}

try {
  const res = await send();
  console.log(`Enviado (${kind}). id: ${res.messageId}`);
} catch (err) {
  if (err instanceof WhatsAppApiError) {
    console.error(`Meta respondió ${err.status}${err.code ? ` (código ${err.code})` : ""}: ${err.message}`);
    if (err.code === 131047) console.error("→ Fuera de la ventana de 24 h: escríbele primero al número de prueba o usa 'plantilla'.");
    if (err.code === 131030) console.error("→ Tu número no está en la lista de destinatarios permitidos del número de prueba (paso 3 de la guía).");
    if (err.status === 401) console.error("→ Token vencido o inválido: los tokens temporales duran 24 h.");
  } else {
    console.error(err);
  }
  process.exit(1);
}
