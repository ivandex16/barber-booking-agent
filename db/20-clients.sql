-- R1, parte 3. Una ficha por barbería y celular. Las citas conservan el nombre usado al reservar.
CREATE TABLE clients (
  shop_id         UUID NOT NULL REFERENCES shops (id),
  id              UUID NOT NULL DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL CHECK (char_length(name) >= 2),
  phone           TEXT NOT NULL CHECK (phone ~ '^3\d{9}$'),
  birth_day       SMALLINT,
  birth_month     SMALLINT CHECK (birth_month BETWEEN 1 AND 12),
  consent_at      TIMESTAMPTZ,
  consent_source  TEXT CHECK (consent_source IN ('web', 'whatsapp', 'panel')),
  consent_version TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, id),
  UNIQUE (shop_id, phone),
  CHECK (num_nonnulls(consent_at, consent_source, consent_version) IN (0, 3)),
  CHECK ((birth_day IS NULL) = (birth_month IS NULL)),
  CHECK (birth_day IS NULL OR consent_at IS NOT NULL),
  CHECK (birth_day BETWEEN 1 AND CASE
    WHEN birth_month = 2 THEN 29
    WHEN birth_month IN (4, 6, 9, 11) THEN 30
    ELSE 31 END)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON clients TO app_user, api_user;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON clients
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON clients TO api_user USING (true) WITH CHECK (true);

ALTER TABLE appointments
  ADD COLUMN client_id UUID,
  ADD FOREIGN KEY (shop_id, client_id) REFERENCES clients (shop_id, id);
CREATE INDEX appointments_shop_client_idx ON appointments (shop_id, client_id, start_at);

-- El celular y la barbería determinan la ficha, incluso si el INSERT trae otro client_id.
CREATE FUNCTION set_appointment_client() RETURNS trigger AS $$
BEGIN
  IF NEW.client_phone IS NULL OR NEW.client_phone IN ('', '3000000000') THEN
    NEW.client_id := NULL;
    RETURN NEW;
  END IF;

  -- DO UPDATE devuelve el id también cuando otra reserva acaba de crear la ficha.
  INSERT INTO clients (shop_id, name, phone)
  VALUES (NEW.shop_id, NEW.client_name, NEW.client_phone)
  ON CONFLICT (shop_id, phone) DO UPDATE
    SET name = CASE WHEN clients.name = 'Cliente WhatsApp' AND EXCLUDED.name <> 'Cliente WhatsApp'
                    THEN EXCLUDED.name ELSE clients.name END
  RETURNING id INTO NEW.client_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER appointments_set_client BEFORE INSERT ON appointments
  FOR EACH ROW EXECUTE FUNCTION set_appointment_client();

-- Relleno de citas anteriores: sin autorización. Preferir el último nombre real.
INSERT INTO clients (shop_id, phone, name, created_at)
SELECT DISTINCT ON (shop_id, client_phone)
       shop_id, client_phone, client_name,
       min(coalesce(created_at, start_at)) OVER (PARTITION BY shop_id, client_phone)
FROM appointments
WHERE client_phone IS NOT NULL AND client_phone NOT IN ('', '3000000000')
ORDER BY shop_id, client_phone, (client_name = 'Cliente WhatsApp'),
         coalesce(created_at, start_at) DESC, start_at DESC, id DESC;

UPDATE appointments a SET client_id = c.id
FROM clients c
WHERE a.shop_id = c.shop_id AND a.client_phone = c.phone;
