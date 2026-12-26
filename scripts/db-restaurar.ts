// Recupera una copia en una base NUEVA Y VACÍA (SEC-07). Pasos completos en docs/RESPALDOS.md.
//
//   $env:DATABASE_URL_DESTINO="…"   (la base vacía; no la pegues en ningún chat)
//   npm.cmd run db:restaurar -- --archivo "ruta de la copia"
//
// No pisa nada: si la base de destino ya tiene tablas, se niega.

import { readFile } from "node:fs/promises";
import { askPassphrase, countRows, decryptBackup, pgEnv, restoreInto } from "./respaldo-lib";

async function main() {
  const at = process.argv.indexOf("--archivo");
  const file = at >= 0 ? process.argv[at + 1] : undefined;
  if (!file) throw new Error('Falta --archivo "ruta de la copia".');
  const url = process.env.DATABASE_URL_DESTINO;
  if (!url) throw new Error("Falta DATABASE_URL_DESTINO (la base vacía donde restaurar).");

  const env = pgEnv(url);
  console.log(`Destino: ${env.PGHOST}/${env.PGDATABASE}`);
  if (Object.keys(await countRows(env)).length > 0) throw new Error("Esa base ya tiene tablas. Crea una vacía: aquí no se pisa nada.");

  const backup = decryptBackup(await readFile(file), await askPassphrase("Clave de la copia: "));
  console.log(`Copia de ${backup.source}, sacada el ${backup.takenAt}`);
  await restoreInto(env, backup);
  console.log("Restaurada: están todas las filas.");
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
