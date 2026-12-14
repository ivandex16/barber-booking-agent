// Arranca la API HTTP.
// Uso: docker compose up -d && npm run api   ->  http://localhost:3000/barbers

import { createApp } from "./app";
import { closeDb } from "./db";
import { createWhatsAppWebhook, webhookConfigFromEnv } from "../whatsapp/webhook";

// Webhook de WhatsApp: solo si están WHATSAPP_VERIFY_TOKEN y WHATSAPP_APP_SECRET.
// Por ahora solo registra lo que llega; el bot (A4) se conecta aquí.
const webhookConfig = webhookConfigFromEnv();
const whatsappWebhook = webhookConfig
  ? createWhatsAppWebhook({
      ...webhookConfig,
      onMessage: async (msg) => {
        console.info(`[whatsapp] mensaje recibido (${msg.kind}); el bot llega en A4`);
      },
    })
  : undefined;

const port = Number(process.env.PORT ?? 3000);
const server = createApp({ whatsappWebhook }).listen(port, () => {
  console.log(`API de la barbería en http://localhost:${port}`);
  console.log(whatsappWebhook ? "Webhook de WhatsApp en POST /webhook/whatsapp" : "Webhook de WhatsApp desactivado (faltan WHATSAPP_VERIFY_TOKEN / WHATSAPP_APP_SECRET)");
});

// Ctrl+C (o Docker al detener el contenedor): deja de aceptar peticiones y cierra Postgres.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => {
      void closeDb().then(() => process.exit(0));
    });
  });
}
