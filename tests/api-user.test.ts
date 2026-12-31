// SEC-04: la API entra como api_user (db/18-api-user.sql). El resto de la suite ya prueba que le alcanza;
// aquí, lo que NO debe poder hacer.
import { pool, resetDb, withShop } from "../src/api/db";
import { filoShopId } from "./setup/shop";

beforeAll(async () => {
  await resetDb();
});

test("es api_user, sin poderes de administrador", async () => {
  const { rows } = await pool.query(
    `SELECT rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = current_user`,
  );
  expect(rows).toEqual([{ rolname: "api_user", rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false }]);
});

test.each([
  "DROP TABLE appointments",
  "TRUNCATE appointments",
  "TRUNCATE appointment_charges",
  "TRUNCATE promotions",
  "CREATE TABLE intrusa (id int)",
  "ALTER TABLE barbers DISABLE ROW LEVEL SECURITY",
  "DROP POLICY shop_isolation ON barbers",
  "CREATE ROLE intruso",
  "UPDATE audit_log SET action = 'otra'",
])("no puede: %s", async (sql) => {
  await expect(pool.query(sql)).rejects.toThrow(/permission denied|must be owner/);
});

test("la migración 31 permite eliminar promociones a los dos roles de la aplicación", async () => {
  const { rows } = await pool.query(
    "SELECT has_table_privilege('api_user', 'promotions', 'DELETE') AS api, has_table_privilege('app_user', 'promotions', 'DELETE') AS app",
  );
  expect(rows).toEqual([{ api: true, app: true }]);
});

test("fuera de withShop ve todas las barberías; dentro, solo la suya", async () => {
  const all = await pool.query(`SELECT count(*)::int AS n FROM barbers`);
  expect(all.rows[0].n).toBeGreaterThan(0);
  const other = await withShop("00000000-0000-0000-0000-000000000000", (db) => db.query(`SELECT * FROM barbers`));
  expect(other.rows).toEqual([]);
  const own = await withShop(await filoShopId(), (db) => db.query(`SELECT * FROM barbers`));
  expect(own.rows.length).toBe(all.rows[0].n);
});

test("toda tabla con RLS tiene la política de api_user", async () => {
  const { rows } = await pool.query(
    `SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relrowsecurity
       AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND p.policyname = 'api_all')`,
  );
  expect(rows).toEqual([]);
});
