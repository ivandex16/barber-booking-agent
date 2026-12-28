-- R2, parte 2. Un cobro por cita. Al limpiar la demo se borra también su cobro.
CREATE TABLE appointment_charges (
  shop_id           UUID NOT NULL,
  appointment_id    TEXT NOT NULL,
  list_price_cop    INT NOT NULL CHECK (list_price_cop >= 0),
  discount_cop      INT NOT NULL DEFAULT 0 CHECK (discount_cop >= 0),
  total_cop         INT NOT NULL CHECK (total_cop >= 0),
  promotion_id      UUID,
  promotion_summary TEXT,
  charged_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  charged_by        UUID NOT NULL,
  PRIMARY KEY (shop_id, appointment_id),
  FOREIGN KEY (shop_id, appointment_id) REFERENCES appointments (shop_id, id) ON DELETE CASCADE,
  CHECK (total_cop = list_price_cop - discount_cop),
  CHECK ((promotion_id IS NULL) = (promotion_summary IS NULL))
);

-- Inicio suma por fecha de cobro, incluso si la cita fue en otra semana.
CREATE INDEX appointment_charges_shop_date_idx ON appointment_charges (shop_id, charged_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON appointment_charges TO app_user, api_user;
ALTER TABLE appointment_charges ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON appointment_charges
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON appointment_charges TO api_user USING (true) WITH CHECK (true);
