-- Fase 0 del plan WhatsApp + web (PLAN-WHATSAPP.md). Solo AGREGA: no cambia nada de 01 ni 02.
-- Docker ejecuta este archivo después de 02-no-overlap.sql (orden alfabético), y solo con volumen vacío:
--   docker compose down -v && docker compose up -d
-- Las pruebas lo aplican solas en barberia_test (tests/setup/global-setup.ts).

-- ---------------------------------------------------------------------------
-- 1) Datos visuales para la web. Son opcionales (NULL): el agente y el MCP no los usan.
-- ---------------------------------------------------------------------------
ALTER TABLE barbers
  ADD COLUMN specialty TEXT,
  ADD COLUMN photo_url TEXT;

ALTER TABLE services
  ADD COLUMN description TEXT,
  ADD COLUMN image_url  TEXT;

-- Datos ficticios. Las rutas apuntan a web/public/img (las imágenes llegan en el carril B).
UPDATE barbers SET specialty = 'Fades y color',       photo_url = '/img/barbers/carlos.webp' WHERE id = 'carlos';
UPDATE barbers SET specialty = 'Barba y afeitado',    photo_url = '/img/barbers/andres.webp' WHERE id = 'andres';
UPDATE barbers SET specialty = 'Cortes clásicos',     photo_url = '/img/barbers/luis.webp'   WHERE id = 'luis';

UPDATE services SET description = 'Corte a máquina y tijera, lavado y peinado',   image_url = '/img/services/corte.webp'       WHERE id = 'corte';
UPDATE services SET description = 'Perfilado, toalla caliente y aceite',          image_url = '/img/services/barba.webp'       WHERE id = 'barba';
UPDATE services SET description = 'Corte completo más arreglo de barba',          image_url = '/img/services/corte-barba.webp' WHERE id = 'corte-barba';

-- ---------------------------------------------------------------------------
-- 2) Sesiones de reserva: el enlace que se manda por WhatsApp lleva un token.
--    La web nunca envía el teléfono: lo toma de aquí. Un solo uso y vence en 30 min.
-- ---------------------------------------------------------------------------
CREATE TABLE booking_sessions (
  token          TEXT PRIMARY KEY CHECK (token ~ '^[A-Za-z0-9_-]{43}$'), -- 32 bytes en base64url
  client_phone   TEXT NOT NULL CHECK (client_phone ~ '^3\d{9}$'),
  client_name    TEXT CHECK (client_name IS NULL OR char_length(client_name) >= 2),
  expires_at     TIMESTAMPTZ NOT NULL,
  used_at        TIMESTAMPTZ,
  appointment_id TEXT REFERENCES appointments (id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at > created_at),
  -- Usada <=> tiene cita: no puede quedar "usada" sin cita ni con cita sin marcarse usada.
  CHECK ((used_at IS NULL) = (appointment_id IS NULL))
);

-- ---------------------------------------------------------------------------
-- 3) Idempotencia del webhook: Meta puede mandar el mismo mensaje más de una vez.
--    INSERT ... ON CONFLICT DO NOTHING: si ya existe el wamid, ese mensaje no se procesa otra vez.
-- ---------------------------------------------------------------------------
CREATE TABLE whatsapp_inbound (
  wamid       TEXT PRIMARY KEY,
  from_phone  TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
