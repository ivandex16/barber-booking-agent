-- SEC-04: un usuario limitado para la API. Hasta ahora entraba como dueño de las tablas.
--
-- api_user solo lee y escribe filas: no crea, borra ni vacía tablas, no cambia permisos ni apaga RLS.
-- El dueño se sigue usando para las migraciones y las copias de seguridad.
-- Nace SIN contraseña (NOLOGIN): se activa a mano, con una que no está en el repositorio (docs/USUARIO-API.md).
-- Es aditiva: no quita nada al dueño, así que volver atrás es volver a poner su cadena en DATABASE_URL.

-- El rol es de todo el servidor (no de una base): puede existir de antes.
DO $$
BEGIN
  CREATE ROLE api_user NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;

-- Para que withShop siga pudiendo hacer SET LOCAL ROLE app_user.
GRANT app_user TO api_user;

GRANT USAGE ON SCHEMA public TO api_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO api_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO api_user;
-- Las tablas de migraciones futuras también.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO api_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO api_user;

-- El registro de acciones se escribe y se depura, pero no se edita.
REVOKE UPDATE ON audit_log FROM api_user;
-- La lista de migraciones es asunto del dueño.
DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    REVOKE ALL ON schema_migrations FROM api_user;
  END IF;
END
$$;

-- El dueño se saltaba RLS; api_user no. Hay tareas de la API que miran todas las barberías (alta, limpieza,
-- borrado de un cliente, enlaces de reserva): para ellas lleva su propia política. Dentro de withShop el rol
-- es app_user, que sigue viendo solo su barbería.
-- Una tabla nueva con RLS necesita la suya (lo comprueba tests/api-user.test.ts).
DO $$
DECLARE t regclass;
BEGIN
  FOR t IN SELECT oid::regclass FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relrowsecurity LOOP
    EXECUTE format('CREATE POLICY api_all ON %s TO api_user USING (true) WITH CHECK (true)', t);
  END LOOP;
END
$$;
