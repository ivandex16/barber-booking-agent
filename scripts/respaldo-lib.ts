// Piezas de las copias de seguridad (SEC-07): cifrado, conexión y llamadas a las herramientas de Postgres.
//
// pg_dump y pg_restore se usan desde el contenedor local (docker compose up -d db): no hay que instalar nada.
// La copia sin cifrar nunca toca el disco: va de pg_dump a la memoria y de ahí, cifrada, al archivo.

import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

export const CONTAINER = process.env.BACKUP_CONTAINER || "barberia-db";
export const MIN_PASSPHRASE = 12;

const MAGIC = Buffer.from("FILOBK1\n");
const key = (passphrase: string, salt: Buffer) => scryptSync(passphrase, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export interface Backup {
  /** Filas por tabla al sacar la copia: sirven para comprobar la restauración. */
  counts: Record<string, number>;
  takenAt: string;
  source: string;
  dump: Buffer;
}

/** AES-256-GCM: sin la clave no se lee, y un archivo alterado o cortado se rechaza. */
export function encryptBackup(backup: Backup, passphrase: string): Buffer {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`La clave de la copia debe tener al menos ${MIN_PASSPHRASE} caracteres.`);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(passphrase, salt), iv);
  const header = JSON.stringify({ counts: backup.counts, takenAt: backup.takenAt, source: backup.source });
  const body = Buffer.concat([cipher.update(`${header}\n`), cipher.update(backup.dump), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function decryptBackup(file: Buffer, passphrase: string): Backup {
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Ese archivo no es una copia de este proyecto.");
  let at = MAGIC.length;
  const take = (n: number) => file.subarray(at, (at += n));
  const salt = take(16);
  const iv = take(12);
  const tag = take(16);
  let plain: Buffer;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(passphrase, salt), iv);
    decipher.setAuthTag(tag);
    plain = Buffer.concat([decipher.update(file.subarray(at)), decipher.final()]);
  } catch {
    throw new Error("La clave no es correcta o el archivo está dañado.");
  }
  const end = plain.indexOf(10);
  const header = JSON.parse(plain.subarray(0, end).toString("utf8")) as Omit<Backup, "dump">;
  return { ...header, dump: plain.subarray(end + 1) };
}

/** DATABASE_URL → variables de libpq. Así la contraseña no aparece en la lista de procesos ni en los mensajes. */
export function pgEnv(url: string): Record<string, string> {
  const u = new URL(url);
  return {
    // El "pooler" de Neon no sirve para pg_dump: se usa la conexión directa.
    PGHOST: u.hostname.replace("-pooler.", "."),
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    PGSSLMODE: u.searchParams.get("sslmode") || "prefer",
  };
}

export interface RunResult {
  code: number;
  stdout: Buffer;
  stderr: string;
}

/** Corre una herramienta de Postgres dentro del contenedor, con las variables dadas. */
export function inContainer(args: string[], env: Record<string, string> = {}, input?: Buffer): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    // "-e NOMBRE" sin valor: Docker lo toma del entorno de este proceso.
    const forward = Object.keys(env).flatMap((name) => ["-e", name]);
    const child = spawn("docker", ["exec", "-i", ...forward, CONTAINER, ...args], { env: { ...process.env, ...env } });
    const out: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString("utf8")));
    child.on("error", () => reject(new Error("No pude ejecutar Docker. ¿Está abierto Docker Desktop?")));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(out), stderr: err }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

const COUNT_SQL = `SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text
  FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`;

export async function countRows(env: Record<string, string>): Promise<Record<string, number>> {
  const res = await inContainer(["psql", "-X", "-At", "-F", "|", "-v", "ON_ERROR_STOP=1", "-c", COUNT_SQL], env);
  if (res.code !== 0) throw new Error(`No pude leer la base: ${res.stderr.trim()}`);
  return Object.fromEntries(
    res.stdout
      .toString("utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [table, n] = line.trim().split("|");
        return [table!, Number(n)];
      }),
  );
}

/** Pide la clave sin mostrarla. BACKUP_PASSPHRASE evita la pregunta (para automatizar). */
export async function askPassphrase(question: string): Promise<string> {
  if (process.env.BACKUP_PASSPHRASE) return process.env.BACKUP_PASSPHRASE;
  const input = process.stdin;
  if (!input.isTTY) throw new Error("No hay terminal para pedir la clave (usa BACKUP_PASSPHRASE).");
  process.stdout.write(question);
  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let typed = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return done(() => resolve(typed));
        if (ch === "\u0003") return done(() => reject(new Error("Cancelado.")));
        if (ch === "\u007f" || ch === "\b") typed = typed.slice(0, -1);
        else typed += ch;
      }
    };
    const done = (finish: () => void) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      finish();
    };
    input.on("data", onData);
  });
}

/** Restaura en una base que ya existe y está vacía, y compara las filas con las que tenía al copiarla. */
export async function restoreInto(env: Record<string, string>, backup: Backup) {
  // Los roles (db/05-rls.sql y 18-api-user.sql) viven en el servidor, no dentro de la copia.
  for (const name of ["app_user", "api_user"]) {
    const role = `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${name}') THEN CREATE ROLE ${name} NOLOGIN; END IF; END $$`;
    const made = await inContainer(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-c", role], env);
    if (made.code !== 0) throw new Error(made.stderr.trim());
  }
  const restore = await inContainer(["pg_restore", "--no-owner", "-d", env.PGDATABASE!], env, backup.dump);
  const restored = await countRows(env);
  const wrong = Object.entries(backup.counts).filter(([table, n]) => restored[table] !== n);
  for (const [table, n] of Object.entries(backup.counts)) console.log(`  ${table}: ${restored[table] ?? "falta"} de ${n}`);
  if (restore.code !== 0) console.log(`Avisos de pg_restore:\n${restore.stderr.trim().slice(0, 2000)}`);
  if (wrong.length) throw new Error(`No coinciden: ${wrong.map(([table]) => table).join(", ")}. Revisa los avisos.`);
}
