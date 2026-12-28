-- R2, parte 3. Las promociones se pueden apagar y reactivar sin perder el historial de cobros.
ALTER TABLE shops ADD COLUMN promotions_enabled BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE (promotions_enabled) ON shops TO app_user;

CREATE TABLE promotions (
  shop_id              UUID NOT NULL REFERENCES shops (id),
  id                   UUID NOT NULL DEFAULT gen_random_uuid(),
  name                 TEXT NOT NULL CHECK (char_length(btrim(name)) >= 2 AND char_length(name) <= 60),
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'off')),
  condition_kind       TEXT NOT NULL,
  condition_value      INT,
  reward_kind          TEXT NOT NULL,
  reward_value         INT,
  service_ids          TEXT[],
  barber_ids           TEXT[],
  valid_from           DATE,
  valid_to             DATE,
  weekdays             SMALLINT[],
  start_min            INT,
  end_min              INT,
  max_uses_total       INT CHECK (max_uses_total >= 1),
  max_uses_per_client  INT CHECK (max_uses_per_client >= 1),
  stamp_service_ids    TEXT[],
  stamps_expire_months INT CHECK (stamps_expire_months BETWEEN 1 AND 36),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, id),

  -- IS TRUE rechaza también NULL cuando falta un valor obligatorio.
  CHECK ((CASE condition_kind
    WHEN 'always'      THEN condition_value IS NULL
    WHEN 'first_visit' THEN condition_value IS NULL
    WHEN 'visits'      THEN condition_value BETWEEN 2 AND 50
    WHEN 'birthday'    THEN condition_value BETWEEN 0 AND 15
    WHEN 'win_back'    THEN condition_value BETWEEN 15 AND 365
    WHEN 'advance'     THEN condition_value BETWEEN 1 AND 720
    ELSE false END) IS TRUE),
  CHECK ((CASE reward_kind
    WHEN 'percent'     THEN reward_value BETWEEN 1 AND 100
    WHEN 'amount'      THEN reward_value > 0
    WHEN 'fixed_price' THEN reward_value >= 0
    WHEN 'free'        THEN reward_value IS NULL
    ELSE false END) IS TRUE),
  CHECK (reward_kind NOT IN ('fixed_price', 'free') OR service_ids IS NOT NULL),
  CHECK (condition_kind = 'visits' OR (stamp_service_ids IS NULL AND stamps_expire_months IS NULL)),
  CHECK (valid_from <= valid_to),
  CHECK ((start_min IS NULL) = (end_min IS NULL)),
  CHECK (start_min >= 0 AND start_min < end_min AND end_min <= 1440),
  CHECK (cardinality(service_ids) > 0 AND array_ndims(service_ids) = 1 AND array_position(service_ids, NULL) IS NULL),
  CHECK (cardinality(barber_ids) > 0 AND array_ndims(barber_ids) = 1 AND array_position(barber_ids, NULL) IS NULL),
  CHECK (cardinality(stamp_service_ids) > 0 AND array_ndims(stamp_service_ids) = 1 AND array_position(stamp_service_ids, NULL) IS NULL),
  CHECK (cardinality(weekdays) > 0 AND array_ndims(weekdays) = 1 AND array_position(weekdays, NULL) IS NULL
         AND 0 <= ALL(weekdays) AND 6 >= ALL(weekdays))
);
CREATE INDEX promotions_shop_status_idx ON promotions (shop_id, status);

-- db/18 concede DELETE en tablas nuevas por defecto.
REVOKE DELETE ON promotions FROM app_user, api_user;
GRANT SELECT, INSERT, UPDATE ON promotions TO app_user, api_user;
ALTER TABLE promotions ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON promotions
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON promotions TO api_user USING (true) WITH CHECK (true);

ALTER TABLE appointment_charges
  ADD FOREIGN KEY (shop_id, promotion_id) REFERENCES promotions (shop_id, id);
