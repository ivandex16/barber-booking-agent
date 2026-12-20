// Crea una sesión de reserva a mano e imprime el enlace, sin pasar por WhatsApp.
// Sirve para probar la web (carril B) contra la API real antes de tener el bot (A4).
//
//   npx tsx --env-file-if-exists=.env scripts/new-session.ts 3001234567 "Mateo"
//   (usa un nombre de cliente que no sea el de un barbero, para no confundirlos en pantalla)

import { closeDb } from "../src/api/db";
import { crearSesion } from "../src/api/sessions.service";
import { defaultShopId } from "../src/api/shops";

const [phone, ...nameParts] = process.argv.slice(2);
if (!phone || !/^3\d{9}$/.test(phone)) {
  console.error('Uso: scripts/new-session.ts <celular 3xxxxxxxxx> ["Nombre"]');
  process.exit(1);
}

const webUrl = process.env.PUBLIC_WEB_URL ?? "http://localhost:5173";
const { token, expiresAt } = await crearSesion(await defaultShopId(), { clientPhone: phone, clientName: nameParts.join(" ") || null });
console.log(`Enlace: ${webUrl}/reservar?t=${token}`);
console.log(`Vence:  ${expiresAt.toLocaleString("es-CO", { timeZone: "America/Bogota" })}`);
await closeDb();
