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

-- ---------------------------------------------------------------------------
-- TODO(ivan): tabla appointments
-- ---------------------------------------------------------------------------
-- Columnas (mira la interfaz Appointment en src/api/db.ts):
--   id            texto, llave primaria, formato A001 (pista: CHECK con ~ y una regex)
--   barber_id     texto, obligatorio, debe existir en barbers   (pista: REFERENCES)
--   service_id    texto, obligatorio, debe existir en services
--   client_name   texto, obligatorio, mínimo 2 caracteres         (pista: char_length)
--   client_phone  texto, obligatorio, celular 3 + 9 dígitos       (la misma regex de Zod)
--   start_at      fecha y hora CON zona horaria                   (pista: TIMESTAMPTZ)
--   end_at        igual que start_at, y debe ser mayor que start_at
--   status        texto, obligatorio, por defecto 'booked', solo 'booked' o 'cancelled'
--   created_at    TIMESTAMPTZ, por defecto now()
--
-- Pregunta para pensar: ¿por qué TIMESTAMPTZ y no TIMESTAMP? (recuerda el error de la hora sin offset)



-- Datos de ejemplo (ficticios), los mismos de db.ts.
INSERT INTO barbers (id, name, work_days) VALUES
  ('carlos', 'Carlos', '{2,3,4,5,6}'),
  ('andres', 'Andrés', '{2,3,4,5}'),
  ('luis',   'Luis',   '{3,4,5,6}');

INSERT INTO services (id, name, duration_min, price_cop) VALUES
  ('corte',       'Corte',         30, 25000),
  ('barba',       'Barba',         20, 15000),
  ('corte-barba', 'Corte + barba', 50, 35000);
