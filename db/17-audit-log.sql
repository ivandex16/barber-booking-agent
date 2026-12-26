-- Registro de acciones (SEC-07): quién hizo qué en el panel y en la cuenta, cuándo y desde qué IP.
-- No guarda contraseñas, códigos, tokens ni datos de los clientes. Es aditiva: no modifica nada existente.
-- Sin llaves foráneas: el registro se conserva aunque la cuenta o la barbería se borren.

CREATE TABLE audit_log (
  id       BIGSERIAL PRIMARY KEY,
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  owner_id UUID,
  shop_id  UUID,
  action   TEXT NOT NULL CHECK (char_length(action) <= 60),
  target   TEXT CHECK (char_length(target) <= 120),
  ip       TEXT CHECK (char_length(ip) <= 64)
);
CREATE INDEX audit_log_shop_idx ON audit_log (shop_id, at);
CREATE INDEX audit_log_owner_idx ON audit_log (owner_id, at);

-- Solo la API (dueña de las tablas): el rol de las barberías no lo lee ni lo cambia.
REVOKE ALL ON audit_log FROM app_user;
REVOKE ALL ON SEQUENCE audit_log_id_seq FROM app_user;
