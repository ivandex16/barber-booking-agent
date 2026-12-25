-- Topes de uso de WhatsApp (SEC-06): cuánto puede gastar en Gemini y cuántos enlaces de reserva puede pedir cada quien.
--
-- Un contador por clave y ventana. Vive en la base para que un reinicio del servidor no lo ponga en cero.
-- La clave no guarda celulares: lleva una huella (ver src/api/usage.ts). Las filas vencidas se borran solas.

CREATE TABLE usage_counters (
  key          TEXT        NOT NULL CHECK (char_length(key) <= 120),
  window_start TIMESTAMPTZ NOT NULL,
  count        INTEGER     NOT NULL CHECK (count > 0),
  expires_at   TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (key, window_start)
);

-- Solo la API (dueña de las tablas) los toca: el rol de las barberías no tiene por qué.
REVOKE ALL ON usage_counters FROM app_user;
