-- Esquema de la barbería. Docker lo ejecuta solo la primera vez que arranca el contenedor.
-- Para volver a ejecutarlo: docker compose down -v && docker compose up -d

-- Barberos. work_days: 0 = domingo ... 6 = sábado (igual que en db.ts).
CREATE TABLE barbers (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  work_days SMALLINT[] NOT NULL
);

-- Servicios. Las restricciones CHECK son guardrails en la base: aunque el código falle,
-- Postgres no deja guardar una duración de 0 minutos o un precio negativo.
CREATE TABLE services (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  duration_min INTEGER NOT NULL CHECK (duration_min > 0),
  price_cop    INTEGER NOT NULL CHECK (price_cop >= 0)
);

-- Citas. Cada CHECK repite en la base una regla que Zod ya valida antes (defensa en capas).
-- TIMESTAMPTZ guarda el instante exacto: '10:00-05:00' nunca se confunde con 10:00 UTC.
-- La regla de no cruzar citas del mismo barbero llega en la Parte B (consulta SQL + EXCLUDE).
-- La secuencia es un contador que vive en Postgres: 1, 2, 3... aunque lleguen dos reservas a la vez.
CREATE SEQUENCE appointment_seq;

-- Siguiente id: A001, A002 ... A999, A1000. Ojo: lpad(x, 3) a secas cortaría '1000' a '100'.
CREATE FUNCTION next_appointment_id() RETURNS TEXT LANGUAGE sql AS $$
  SELECT 'A' || lpad(n::text, greatest(3, length(n::text)), '0') FROM nextval('appointment_seq') AS n
$$;

CREATE TABLE appointments(
  id              TEXT PRIMARY KEY DEFAULT next_appointment_id()
                  CHECK (id ~ '^A\d+$' ),
  barber_id       TEXT NOT NULL REFERENCES barbers ( id ),
  service_id      TEXT NOT NULL REFERENCES services(id),
  client_name     TEXT NOT NULL CHECK( CHAR_LENGTH(client_name) >= 2),
  client_phone    TEXT NOT NULL CHECK(client_phone ~ '^3\d{9}$'),
  start_at        TIMESTAMPTZ NOT NULL,
  end_at          TIMESTAMPTZ NOT NULL CHECK( end_at > start_at ),
  status          TEXT NOT NULL DEFAULT 'booked' CHECK(status IN ('booked', 'cancelled')),
  created_at      TIMESTAMPTZ DEFAULT NOW()
);


-- Datos de ejemplo (ficticios).
INSERT INTO barbers (id, name, work_days) VALUES
  ('carlos', 'Carlos', '{2,3,4,5,6}'),
  ('andres', 'Andrés', '{2,3,4,5}'),
  ('luis',   'Luis',   '{3,4,5,6}');

INSERT INTO services (id, name, duration_min, price_cop) VALUES
  ('corte',       'Corte',         30, 25000),
  ('barba',       'Barba',         20, 15000),
  ('corte-barba', 'Corte + barba', 50, 35000);
