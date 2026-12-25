-- SEC-03b: verificación en dos pasos (TOTP) para las cuentas de dueño.
-- Como las demás tablas de cuentas (db/06-auth.sql), no son de una barbería: sin RLS y sin permisos para app_user.
-- Solo las usa src/api/mfa.service.ts. Es aditiva: no modifica ni borra nada existente.

-- El secreto compartido con la app autenticadora, cifrado (AES-256-GCM, llave MFA_KEY).
-- confirmed_at NULL = empezó a activarlo pero aún no demostró que su app genera el código: no se exige.
CREATE TABLE owner_mfa (
  owner_id         UUID PRIMARY KEY REFERENCES owners (id) ON DELETE CASCADE,
  secret_encrypted TEXT NOT NULL CHECK (char_length(secret_encrypted) <= 400),
  confirmed_at     TIMESTAMPTZ,
  -- Último paso de 30 s aceptado: un código ya usado no sirve otra vez.
  last_step        BIGINT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Códigos de recuperación (si se pierde el celular). De un solo uso; solo se guarda su SHA-256.
CREATE TABLE mfa_recovery_codes (
  owner_id  UUID NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  used_at   TIMESTAMPTZ,
  PRIMARY KEY (owner_id, code_hash)
);

-- "Ya puso bien la contraseña, falta el código": dura 5 minutos y sirve una vez. Solo el hash.
CREATE TABLE mfa_challenges (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  owner_id   UUID NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX mfa_challenges_owner_idx ON mfa_challenges (owner_id);

REVOKE ALL ON owner_mfa, mfa_recovery_codes, mfa_challenges FROM app_user;
