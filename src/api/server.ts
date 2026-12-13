// Arranca la API HTTP.
// Uso: docker compose up -d && npm run api   ->  http://localhost:3000/barbers

import { createApp } from "./app";
import { closeDb } from "./db";

const port = Number(process.env.PORT ?? 3000);
const server = createApp().listen(port, () => {
  console.log(`API de la barbería en http://localhost:${port}`);
});

// Ctrl+C (o Docker al detener el contenedor): deja de aceptar peticiones y cierra Postgres.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => {
      void closeDb().then(() => process.exit(0));
    });
  });
}
