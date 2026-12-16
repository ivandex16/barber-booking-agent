-- Fase 1b del plan SaaS: Row Level Security (RLS). Segunda barrera después del WHERE shop_id del código:
-- aunque una consulta lo olvide, Postgres solo devuelve y deja tocar las filas de la barbería en curso.
--
-- Cómo funciona (ver withShop en src/api/db.ts): cada operación de una barbería corre en una transacción que
--   1) cambia al rol app_user (SET LOCAL ROLE): no es dueño de las tablas ni tiene BYPASSRLS;
--   2) marca la barbería: set_config('app.shop_id', '<uuid>', true).
-- Todo es LOCAL a la transacción: con el pooler de Neon (PgBouncer) las transacciones cambian de conexión.
-- Si app.shop_id no está puesto, las políticas no dejan ver nada (falla cerrado, no abierto).

-- El rol es de todo el servidor (no de una base): puede existir de antes (otra base, otra corrida de pruebas).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;
  END IF;
END
$$;

-- El usuario que corre la API debe poder hacer SET ROLE app_user.
GRANT app_user TO CURRENT_USER;

GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON barbers, services, appointments, booking_sessions TO app_user;
-- shops no tiene RLS (son datos públicos: slug y nombre). app_user solo puede leerla y mover el contador
-- de citas (lo hace el trigger set_appointment_id al reservar).
GRANT SELECT ON shops TO app_user;
GRANT UPDATE (appointment_seq) ON shops TO app_user;

-- La barbería en curso, o NULL si no hay (NULLIF: set_config con '' no debe romper el ::uuid).
CREATE FUNCTION current_shop_id() RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.shop_id', true), '')::uuid
$$;

ALTER TABLE barbers          ENABLE ROW LEVEL SECURITY;
ALTER TABLE services         ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments     ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_sessions ENABLE ROW LEVEL SECURITY;

-- USING: qué filas se ven (SELECT, UPDATE, DELETE). WITH CHECK: qué filas se pueden escribir (INSERT, UPDATE).
CREATE POLICY shop_isolation ON barbers
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY shop_isolation ON services
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY shop_isolation ON appointments
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY shop_isolation ON booking_sessions
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
