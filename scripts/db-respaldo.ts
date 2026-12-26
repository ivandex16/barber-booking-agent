// Saca una copia CIFRADA de la base (SEC-07).
//
//   npm run db:respaldo
//
// Usa DATABASE_URL. Para Neon, en PowerShell antes del comando: $env:DATABASE_URL="…" (no la pegues en ningún chat).
// Guarda en <tu carpeta de usuario>/respaldos-filo (o BACKUP_DIR), fuera del proyecto.
// Las fotos subidas (Object Storage) no van en esta copia.

import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { askPassphrase, countRows, encryptBackup, inContainer, MIN_PASSPHRASE, pgEnv } from "./respaldo-lib";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Falta DATABASE_URL.");
  const env = pgEnv(url);
  console.log(`Base: ${env.PGHOST}/${env.PGDATABASE}`);

  const passphrase = await askPassphrase(`Clave de la copia (mínimo ${MIN_PASSPHRASE} caracteres): `);
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`La clave debe tener al menos ${MIN_PASSPHRASE} caracteres.`);
  if (!process.env.BACKUP_PASSPHRASE && (await askPassphrase("Repítela: ")) !== passphrase) throw new Error("Las claves no coinciden.");

  const counts = await countRows(env);
  const dump = await inContainer(["pg_dump", "--format=custom"], env);
  if (dump.code !== 0 || dump.stdout.length === 0) throw new Error(`pg_dump falló: ${dump.stderr.trim()}`);

  const takenAt = new Date().toISOString();
  const dir = process.env.BACKUP_DIR || path.join(homedir(), "respaldos-filo");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `filo-${env.PGHOST!.split(".")[0]}-${takenAt.replace(/[:.]/g, "-")}.bak`);
  const encrypted = encryptBackup({ counts, takenAt, source: `${env.PGHOST}/${env.PGDATABASE}`, dump: dump.stdout }, passphrase);
  await writeFile(file, encrypted, { flag: "wx" });

  console.log(`Copia cifrada: ${file} (${Math.ceil(encrypted.length / 1024)} KB, ${Object.keys(counts).length} tablas)`);
  console.log("Una copia no probada no cuenta. Compruébala con:");
  // En PowerShell, "npm" se come el "--"; "npm.cmd" no.
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  console.log(`  ${npm} run db:probar-copia -- --archivo "${file}"`);
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
