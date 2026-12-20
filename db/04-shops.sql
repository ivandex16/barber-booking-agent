-- Fase 1 del plan SaaS (PLAN-SAAS.md): varias barberías en la misma base.
-- Cada barbería es una fila de "shops" y todo lo suyo lleva shop_id. Lo que ya existía
-- (la demo) pasa a ser de la barbería 'filo'. Docker lo corre después de 03 (orden alfabético).

-- gen_random_uuid() viene incluida en Postgres desde la versión 13.
CREATE TABLE shops (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- El slug va en las URL (/b/filo/...): minúsculas, números y guiones.
  slug             TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 40),
  name             TEXT NOT NULL CHECK (char_length(name) >= 2),
  timezone         TEXT NOT NULL DEFAULT 'America/Bogota',
  -- Contador de citas de ESTA barbería: A001, A002... (cada barbería empieza en A001).
  appointment_seq  INTEGER NOT NULL DEFAULT 0 CHECK (appointment_seq >= 0),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO shops (slug, name) VALUES ('filo', 'Filo Barber Club');

-- ---------------------------------------------------------------------------
-- 1) shop_id en cada tabla. Primero se agrega, se llena con 'filo' y luego se vuelve obligatorio.
-- ---------------------------------------------------------------------------
ALTER TABLE barbers          ADD COLUMN shop_id UUID REFERENCES shops (id);
ALTER TABLE services         ADD COLUMN shop_id UUID REFERENCES shops (id);
ALTER TABLE appointments     ADD COLUMN shop_id UUID REFERENCES shops (id);
ALTER TABLE booking_sessions ADD COLUMN shop_id UUID REFERENCES shops (id);

UPDATE barbers          SET shop_id = (SELECT id FROM shops WHERE slug = 'filo');
UPDATE services         SET shop_id = (SELECT id FROM shops WHERE slug = 'filo');
UPDATE appointments     SET shop_id = (SELECT id FROM shops WHERE slug = 'filo');
UPDATE booking_sessions SET shop_id = (SELECT id FROM shops WHERE slug = 'filo');

ALTER TABLE barbers          ALTER COLUMN shop_id SET NOT NULL;
ALTER TABLE services         ALTER COLUMN shop_id SET NOT NULL;
ALTER TABLE appointments     ALTER COLUMN shop_id SET NOT NULL;
ALTER TABLE booking_sessions ALTER COLUMN shop_id SET NOT NULL;

-- ---------------------------------------------------------------------------
-- 2) Llaves por barbería: dos barberías pueden tener un barbero 'carlos' o una cita 'A001'.
--    Las llaves foráneas incluyen shop_id: una cita no puede apuntar al barbero de otra barbería.
-- ---------------------------------------------------------------------------
ALTER TABLE appointments     DROP CONSTRAINT appointments_barber_id_fkey;
ALTER TABLE appointments     DROP CONSTRAINT appointments_service_id_fkey;
ALTER TABLE booking_sessions DROP CONSTRAINT booking_sessions_appointment_id_fkey;

ALTER TABLE barbers      DROP CONSTRAINT barbers_pkey,      ADD PRIMARY KEY (shop_id, id);
ALTER TABLE services     DROP CONSTRAINT services_pkey,     ADD PRIMARY KEY (shop_id, id);
ALTER TABLE appointments DROP CONSTRAINT appointments_pkey, ADD PRIMARY KEY (shop_id, id);

ALTER TABLE appointments
  ADD FOREIGN KEY (shop_id, barber_id)  REFERENCES barbers  (shop_id, id),
  ADD FOREIGN KEY (shop_id, service_id) REFERENCES services (shop_id, id);
-- appointment_id es NULL hasta reservar: con MATCH SIMPLE (por defecto) no se revisa mientras sea NULL.
ALTER TABLE booking_sessions
  ADD FOREIGN KEY (shop_id, appointment_id) REFERENCES appointments (shop_id, id);

-- Los ids de barberos y servicios son slugs dentro de su barbería (ej. 'carlos', 'corte-barba').
ALTER TABLE barbers  ADD CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE services ADD CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- ---------------------------------------------------------------------------
-- 3) Id de la cita por barbería: un trigger toma el siguiente número del contador de su barbería.
--    El UPDATE bloquea la fila de la barbería un instante: dos reservas simultáneas no repiten número.
-- ---------------------------------------------------------------------------
UPDATE shops SET appointment_seq = (
  SELECT coalesce(max(substring(id FROM 2)::int), 0) FROM appointments WHERE shop_id = shops.id
);

ALTER TABLE appointments ALTER COLUMN id DROP DEFAULT;
DROP FUNCTION next_appointment_id();
DROP SEQUENCE appointment_seq;

CREATE FUNCTION set_appointment_id() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  n INTEGER;
BEGIN
  IF NEW.id IS NULL THEN
    UPDATE shops SET appointment_seq = appointment_seq + 1 WHERE id = NEW.shop_id RETURNING appointment_seq INTO n;
    -- A001 ... A999, A1000 (igual que antes: lpad a secas cortaría '1000').
    NEW.id := 'A' || lpad(n::text, greatest(3, length(n::text)), '0');
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER appointments_set_id BEFORE INSERT ON appointments
  FOR EACH ROW EXECUTE FUNCTION set_appointment_id();

-- ---------------------------------------------------------------------------
-- 4) Anti-cruce por barbería: mismo barbero = misma barbería Y mismo id.
-- ---------------------------------------------------------------------------
ALTER TABLE appointments DROP CONSTRAINT appointments_no_overlap;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (shop_id WITH =, barber_id WITH =, tstzrange(start_at, end_at) WITH &&)
  WHERE (status = 'booked');

-- Consultas frecuentes: "mis citas" por celular dentro de una barbería.
CREATE INDEX appointments_shop_phone_idx ON appointments (shop_id, client_phone, start_at);
