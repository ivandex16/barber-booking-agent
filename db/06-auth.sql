-- Fase 2 del plan SaaS: cuentas de dueño (correo + contraseña) y sesiones del panel.
-- Estas tablas NO son de una barbería (un dueño puede tener varias): no llevan RLS y app_user no tiene
-- permisos sobre ellas. Solo las usa src/api/auth.service.ts.

CREATE TABLE owners (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Siempre en minúsculas (el código lo normaliza): así UNIQUE no deja Ana@x.com y ana@x.com.
  email         TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND char_length(email) <= 254),
  name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  -- "scrypt$N$r$p$sal$hash": nunca la contraseña, ni cifrada de forma reversible.
  password_hash TEXT NOT NULL CHECK (password_hash LIKE 'scrypt$%'),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Quién administra qué barbería. owner = dueño; staff = empleado (permisos menores, fases siguientes).
CREATE TABLE shop_members (
  shop_id    UUID NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  owner_id   UUID NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (shop_id, owner_id)
);
CREATE INDEX shop_members_owner_idx ON shop_members (owner_id);

-- Sesiones del panel. La cookie lleva un token al azar; aquí solo se guarda su SHA-256:
-- si alguien copia la base, no puede usar las sesiones.
CREATE TABLE owner_sessions (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  owner_id   UUID NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  user_agent TEXT,
  CHECK (expires_at > created_at)
);
CREATE INDEX owner_sessions_owner_idx ON owner_sessions (owner_id);

-- "Olvidé mi contraseña": enlace de un solo uso que vence en 1 hora. También solo el hash.
CREATE TABLE password_resets (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  owner_id   UUID NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  CHECK (expires_at > created_at)
);

-- Intentos de login fallidos (límite: 5 cada 15 min por correo). En la base y no en memoria:
-- sobrevive a reinicios y sirve aunque haya varias instancias de la API.
CREATE TABLE login_failures (
  email TEXT NOT NULL,
  at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX login_failures_email_idx ON login_failures (email, at);
