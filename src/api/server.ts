// Arranca la API HTTP.
// Uso: docker compose up -d && npm run api   ->  http://localhost:3000/barbers

import { createApp } from "./app";
import { closeDb } from "./db";
import { crearSesion } from "./sessions.service";
import { barbershopFromEnv, createBot } from "../whatsapp/bot";
import { createWhatsAppClient, loadWhatsAppConfig } from "../whatsapp/client";
import { createWhatsAppWebhook, webhookConfigFromEnv } from "../whatsapp/webhook";

// WhatsApp: el webhook necesita WHATSAPP_VERIFY_TOKEN y WHATSAPP_APP_SECRET; el bot, además,
// WHATSAPP_TOKEN y WHATSAPP_PHONE_NUMBER_ID para responder. Sin eso, la API arranca sin WhatsApp.
const webhookConfig = webhookConfigFromEnv();
const whatsappWebhook = webhookConfig
  ? createWhatsAppWebhook({
      ...webhookConfig,
      onMessage: createBot({
        wa: createWhatsAppClient(loadWhatsAppConfig()),
        createSession: crearSesion,
        webUrl: process.env.PUBLIC_WEB_URL ?? "http://localhost:5173",
        shop: barbershopFromEnv(),
      }),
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
