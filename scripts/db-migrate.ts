// Aplica los archivos db/*.sql que falten en una base de datos (ej. Neon, en producción).
//
//   DATABASE_URL="postgres://…neon.tech/neondb?sslmode=require" npx tsx scripts/db-migrate.ts
//   (PowerShell: $env:DATABASE_URL="…"; npx tsx scripts/db-migrate.ts)
//
// En local no hace falta: Docker corre db/*.sql solo la primera vez que crea el volumen.
//
// Cómo funciona:
//   - Guarda en la tabla schema_migrations qué archivos ya se aplicaron, y aplica solo los nuevos, en orden.
//   - Cada archivo va en una transacción: si falla a la mitad, no queda aplicado a medias.
//   - Si la base ya tiene las tablas pero no schema_migrations (ej. la de Docker), se niega a correr,
//     porque volvería a crear lo que ya existe. Con --baseline marca todos los archivos como aplicados
//     sin ejecutarlos, para empezar a llevar la cuenta desde ahí.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL (la cadena de conexión de Neon).");
  process.exit(1);
}
const baseline = process.argv.includes("--baseline");
const dir = path.resolve(process.cwd(), "db");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const client = new pg.Client({ connectionString: url });

// Muestra a qué base se conecta, sin la contraseña.
const safe = new URL(url);
console.log(`Base: ${safe.hostname}/${safe.pathname.slice(1)} (usuario ${safe.username})`);

async function migrate(): Promise<boolean> {
  const { rows: hasTable } = await client.query(`SELECT to_regclass('public.schema_migrations') AS t, to_regclass('public.barbers') AS b`);
  const firstRun = hasTable[0].t === null;
  const hasSchema = hasTable[0].b !== null;

  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);

  if (firstRun && hasSchema) {
    if (!baseline) {
      await client.query("DROP TABLE schema_migrations");
      console.error(
        "Esta base ya tiene las tablas pero no lleva la cuenta de migraciones.\n" +
          "Si ya tiene TODOS los archivos de db/ aplicados, corre otra vez con --baseline.",
      );
      return false;
    }
    for (const f of files) await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [f]);
    console.log(`Baseline: ${files.length} archivos marcados como aplicados, sin ejecutarlos.`);
  }

  const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
  const applied = new Set(rows.map((r) => r.name));
  const pending = files.filter((f) => !applied.has(f));
  if (pending.length === 0) console.log("Nada pendiente: la base está al día.");

  for (const f of pending) {
    const sql = readFileSync(path.join(dir, f), "utf8");
    const t0 = Date.now();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [f]);
      await client.query("COMMIT");
      console.log(`✅ ${f} (${Date.now() - t0} ms)`);
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(`❌ ${f}: ${(err as Error).message}`);
      return false;
    }
  }
  return true;
}

await client.connect();
try {
  if (!(await migrate())) process.exitCode = 1;
} finally {
  await client.end();
}
