// Restaura una copia en una base LOCAL de usar y tirar y comprueba que están todas las filas (SEC-07).
//
//   npm.cmd run db:probar-copia -- --archivo "C:\\…\\respaldos-filo\\filo-….bak"   (--conservar para no borrarla)
//
// Solo escribe en el contenedor local: nunca en Neon. La base restaurada tiene datos reales, por eso se borra al final.

import { readFile } from "node:fs/promises";
import { askPassphrase, decryptBackup, inContainer, restoreInto } from "./respaldo-lib";

const DB = "barberia_restaurada";
const LOCAL = { PGHOST: "localhost", PGUSER: "barberia", PGPASSWORD: "barberia" };

async function admin(sql: string) {
  const res = await inContainer(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-d", "postgres", "-c", sql], LOCAL);
  if (res.code !== 0) throw new Error(res.stderr.trim());
}

async function main() {
  const at = process.argv.indexOf("--archivo");
  const file = at >= 0 ? process.argv[at + 1] : undefined;
  if (!file) throw new Error('Falta --archivo "ruta de la copia".');

  const backup = decryptBackup(await readFile(file), await askPassphrase("Clave de la copia: "));
  console.log(`Copia de ${backup.source}, sacada el ${backup.takenAt}`);

  await admin(`DROP DATABASE IF EXISTS ${DB}`);
  await admin(`CREATE DATABASE ${DB}`);
  try {
    await restoreInto({ ...LOCAL, PGDATABASE: DB }, backup);
    console.log("La copia se restaura y están todas las filas.");
  } finally {
    if (process.argv.includes("--conservar")) console.log(`Queda en la base local "${DB}". Tiene datos reales: bórrala al terminar.`);
    else await admin(`DROP DATABASE IF EXISTS ${DB}`);
  }
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
