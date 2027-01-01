// Corre UNA vez antes de todas las pruebas: crea desde cero la base barberia_test
// en el mismo Postgres de docker-compose y le aplica db/*.sql. La base de desarrollo no se toca.
// Necesita el contenedor arriba: docker compose up -d

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { strict as assert } from 'node:assert';
import { STAFF_CAP, STAFF_PERMISSIONS } from '../../src/api/permissions';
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
    // Probar la transición 26 → 27 con un administrador anterior, antes del primer resetDb.
    if (file === '27-team.sql') {
      await db.query(`WITH previous AS (
        INSERT INTO owners (email, name, password_hash) VALUES ('previo@example.invalid', 'Previo', 'scrypt$prueba') RETURNING id
      ) INSERT INTO shop_members (shop_id, owner_id, role)
        SELECT shops.id, previous.id, 'staff' FROM shops CROSS JOIN previous WHERE slug = 'filo'`);
    }
    if (file === '32-client-links.sql') {
      await db.query(`INSERT INTO notifications (shop_id,kind,text)
        SELECT id,'promotion.deleted','Anterior' FROM shops WHERE slug = 'filo'`);
    }
    await db.query(readFileSync(join(dir, file), 'utf8'));
    if (file === '32-client-links.sql') {
      const migrated = await db.query(`SELECT s.client_change_cutoff_min, n.kind FROM shops s
        JOIN notifications n ON n.shop_id = s.id WHERE s.slug = 'filo'`);
      assert.deepEqual(migrated.rows, [{ client_change_cutoff_min: 120, kind: 'promotion.deleted' }]);
      await db.query("DELETE FROM notifications WHERE text = 'Anterior'");
    }
    if (file === '27-team.sql') {
      const migrated = await db.query("SELECT permissions, discount_cap_pct FROM shop_members WHERE role = 'staff'");
      assert.deepEqual(migrated.rows, [{ permissions: STAFF_PERMISSIONS, discount_cap_pct: STAFF_CAP }]);
      await db.query("UPDATE shop_members SET permissions = ARRAY['clients.manage'], discount_cap_pct = 12 WHERE role = 'staff'");
    }
    if (file === '33-ratings.sql') {
      assert.equal((await db.query("SELECT ask_rating FROM shops WHERE slug = 'filo'")).rows[0].ask_rating, false);
    }
    if (file === '28-barber-role.sql' || file === '29-notifications.sql') {
      const migrated = await db.query("SELECT permissions, discount_cap_pct, barber_id FROM shop_members WHERE role = 'staff'");
      assert.deepEqual(migrated.rows, [{ permissions: ['clients.manage'], discount_cap_pct: 12, barber_id: null }]);
    }
    if (file === '29-notifications.sql') {
      assert.equal((await db.query("SELECT count(*) FROM notifications")).rows[0].count, "0");
      await db.query("DELETE FROM owners WHERE email = 'previo@example.invalid'");
    }
  }
  // Solo en el Postgres local de pruebas: api_user nace sin contraseña (db/18-api-user.sql).
  await db.query(`ALTER ROLE api_user LOGIN PASSWORD '${API_USER_PASSWORD}'`);
  await db.end();
}
