-- R5. La calificación pertenece a la cita y sobrevive a la anulación del cobro.
CREATE TABLE appointment_ratings (
  shop_id UUID NOT NULL,
  appointment_id TEXT NOT NULL,
  stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment TEXT CHECK (char_length(btrim(comment)) BETWEEN 1 AND 500 AND char_length(comment) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, appointment_id),
  FOREIGN KEY (shop_id, appointment_id) REFERENCES appointments (shop_id, id) ON DELETE CASCADE
);
CREATE INDEX appointment_ratings_recent ON appointment_ratings (shop_id, created_at DESC);

CREATE TABLE rating_links (
  token TEXT PRIMARY KEY CHECK (token ~ '^[A-Za-z0-9_-]{43}$'),
  shop_id UUID NOT NULL,
  appointment_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '7 days',
  used_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shop_id, appointment_id),
  FOREIGN KEY (shop_id, appointment_id) REFERENCES appointments (shop_id, id) ON DELETE CASCADE
);

ALTER TABLE appointment_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE rating_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON appointment_ratings
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY shop_isolation ON rating_links
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON appointment_ratings TO api_user USING (true) WITH CHECK (true);
CREATE POLICY api_all ON rating_links TO api_user USING (true) WITH CHECK (true);
REVOKE UPDATE, DELETE ON appointment_ratings, rating_links FROM app_user, api_user;
GRANT SELECT, INSERT ON appointment_ratings, rating_links TO app_user, api_user;
GRANT UPDATE (used_at, sent_at), DELETE ON rating_links TO app_user, api_user;

ALTER TABLE shops ADD COLUMN ask_rating BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE (ask_rating) ON shops TO app_user;

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'promotion.activated', 'promotion.paused', 'promotion.off', 'promotion.updated', 'promotion.deleted',
  'promotions.enabled', 'promotions.disabled', 'no_show.report', 'charge.manual', 'charge.void', 'barber.day_off',
  'appointment.client_cancelled', 'appointment.client_moved', 'rating.low'
));
