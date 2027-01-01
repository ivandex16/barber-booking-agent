// Arranca la API HTTP.
// Uso: docker compose up -d && npm run api   ->  http://localhost:3000/barbers

import { createApp } from "./app";
import { closeDb } from "./db";
import { scheduleRetention } from "./retention";
import { setupWhatsApp } from "../whatsapp/setup";

const port = Number(process.env.PORT ?? 3000);

// WhatsApp: simulador (WHATSAPP_SIMULATOR=true), demo pública (=demo), Meta real (variables WHATSAPP_*) o nada. Ver setup.ts.
const whatsapp = setupWhatsApp(port);

const server = createApp({
  whatsappWebhook: whatsapp.webhook,
  whatsappSimulator: whatsapp.simulator,
  onSessionBooked: whatsapp.onSessionBooked,
  onCharged: whatsapp.onCharged,
  onClientChanged: whatsapp.onClientChanged,
  auth: { webUrl: process.env.PUBLIC_WEB_URL },
}).listen(port, (error?: Error) => {
  // Express 5 llama este callback también cuando falla (p. ej. puerto ocupado): hay que revisarlo.
  if (error) {
    const busy = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
    console.error(busy ? `El puerto ${port} está ocupado por otro programa. Usa otro, por ejemplo: $env:PORT=3002; npm run api` : error);
    process.exit(1);
  }
  console.log(`API de la barbería en http://localhost:${port}`);
  scheduleRetention(); // SEC-08: borra los datos personales que ya cumplieron su plazo
  if (whatsapp.mode === "simulator") console.log(`WhatsApp: SIMULADOR en http://localhost:${port}/dev/whatsapp`);
  else if (whatsapp.mode === "demo") console.log(`WhatsApp: DEMO PÚBLICA del simulador en /dev/whatsapp (un visitante por cookie, con límites)`);
  else if (whatsapp.mode === "meta") console.log("WhatsApp: webhook de Meta en POST /webhook/whatsapp");
  else console.log("WhatsApp: desactivado (ver .env.example)");
  if (whatsapp.mode !== "off") {
    console.log(whatsapp.agent ? "WhatsApp: texto libre → agente de Gemini" : "WhatsApp: sin GEMINI_API_KEY, el texto libre recibe el menú");
  }
});

// Ctrl+C (o Docker al detener el contenedor): deja de aceptar peticiones y cierra Postgres.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => {
      void closeDb().then(() => process.exit(0));
    });
  });
}
