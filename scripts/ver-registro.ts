// Muestra las últimas acciones del registro (SEC-07). Solo lee.
//
//   npm.cmd run auditoria:ver
//   npm.cmd run auditoria:ver -- --barberia filo --limite 100
//
// Usa DATABASE_URL (para Neon, ver docs/RESPALDOS.md: la cadena se pone en la terminal, no en un chat).

import { pool } from "../src/api/db";

const arg = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
};

async function main() {
  const limit = Math.min(Math.max(Number(arg("limite")) || 50, 1), 1000);
  const { rows } = await pool.query(
    `SELECT to_char(a.at AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD HH24:MI') AS "hora (Colombia)",
            o.email AS cuenta, s.slug AS barberia, a.action AS accion, a.target AS sobre, a.ip
     FROM audit_log a LEFT JOIN owners o ON o.id = a.owner_id LEFT JOIN shops s ON s.id = a.shop_id
     WHERE $1::text IS NULL OR s.slug = $1
     ORDER BY a.at DESC, a.id DESC LIMIT $2`,
    [arg("barberia") ?? null, limit],
  );
  if (rows.length) console.table(rows);
  else console.log("No hay acciones registradas.");
}

main()
  .catch((err) => {
    console.error((err as Error).message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
