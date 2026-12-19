-- Fase 6a del plan SaaS: cada barbería con su propio número de WhatsApp.
-- El webhook es uno solo para toda la plataforma; Meta dice en cada mensaje a qué número llegó
-- (metadata.phone_number_id) y con eso se sabe de qué barbería es.
--
-- Sin RLS a propósito: el webhook tiene que buscar el número ANTES de saber la barbería. Por eso
-- app_user no tiene ningún permiso aquí; solo la API (dueño de las tablas) la lee, desde src/whatsapp/numbers.ts.
-- El token de Meta se guarda cifrado (AES-256-GCM, llave WHATSAPP_TOKEN_KEY): un respaldo de la base filtrado no lo expone.

CREATE TABLE shop_whatsapp (
  shop_id          UUID PRIMARY KEY REFERENCES shops (id) ON DELETE CASCADE,
  phone_number_id  TEXT NOT NULL UNIQUE CHECK (phone_number_id ~ '^[0-9]{6,25}$'),
  display_phone    TEXT CHECK (display_phone IS NULL OR char_length(display_phone) <= 30),
  verified_name    TEXT CHECK (verified_name IS NULL OR char_length(verified_name) <= 120),
  token_encrypted  TEXT NOT NULL CHECK (char_length(token_encrypted) <= 4000),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON shop_whatsapp FROM app_user;
