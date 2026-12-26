// Corre UNA vez antes de todas las pruebas: crea desde cero la base barberia_test
// en el mismo Postgres de docker-compose y le aplica db/*.sql. La base de desarrollo no se toca.
// Necesita el contenedor arriba: docker compose up -d

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { API_USER_PASSWORD, TEST_DATABASE_URL } from './test-db-url';

export default async function globalSetup(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  const dbName = url.pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(`Por seguridad, la base de pruebas debe terminar en _test (llegó '${dbName}').`);
  }

  // 1) Conectados a la base "postgres" (la de administración), borramos y creamos la de pruebas.
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  try {
    await admin.connect();
  } catch (err) {
    throw new Error(
      `No pude conectar a Postgres en ${url.host}. ¿Está arriba? Corre: docker compose up -d\n${String(err)}`,
    );
  }
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  // 2) Conectados a la base nueva, aplicamos los mismos .sql que usa Docker, en orden.
  const db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  const dir = join(__dirname, '..', '..', 'db');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.query(readFileSync(join(dir, file), 'utf8'));
  }
  // Solo en el Postgres local de pruebas: api_user nace sin contraseña (db/18-api-user.sql).
  await db.query(`ALTER ROLE api_user LOGIN PASSWORD '${API_USER_PASSWORD}'`);
  await db.end();
}
