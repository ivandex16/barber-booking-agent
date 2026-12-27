// Borra los datos de un cliente que lo pide (SEC-08, Ley 1581).
//
//   npm.cmd run datos:borrar -- --celular 3XXXXXXXXX               (solo muestra qué se haría)
//   npm.cmd run datos:borrar -- --celular 3XXXXXXXXX --confirmar   (lo hace: no se puede deshacer)
//
// Usa DATABASE_URL (.env). Para otra base: $env:DATABASE_URL="…" en PowerShell antes del comando.

import { closeDb } from "../src/api/db";
import { eraseClient } from "../src/api/retention";

const at = process.argv.indexOf("--celular");
const phone = at >= 0 ? (process.argv[at + 1] ?? "") : "";
const apply = process.argv.includes("--confirmar");

const url = new URL(process.env.DATABASE_URL ?? "postgres://sin-configurar/");
console.log(`Base: ${url.hostname}${url.pathname}`);

try {
  const r = await eraseClient(phone, { apply });
  console.log(apply ? "Hecho:" : "Simulacro (no se cambió nada). Con --confirmar se haría:");
  console.log(`  fichas borradas: ${r.clients}`);
  console.log(`  citas anonimizadas: ${r.appointments} (por venir: ${r.upcoming})`);
  console.log(`  enlaces de reserva borrados: ${r.bookingSessions}`);
  console.log(`  registros de mensajes borrados: ${r.inbound}`);
  if (r.upcoming) console.log("Ojo: avisa a la barbería, esas citas quedarán sin nombre ni celular.");
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
