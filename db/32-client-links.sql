-- D1. El enlace se puede reutilizar hasta que venza.
CREATE TABLE client_links (
  token TEXT PRIMARY KEY CHECK (token ~ '^[A-Za-z0-9_-]{43}$'),
  shop_id UUID NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  client_phone TEXT NOT NULL CHECK (client_phone ~ '^3\d{9}$'),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX client_links_shop_phone_idx ON client_links (shop_id, client_phone);

ALTER TABLE client_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON client_links
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON client_links TO api_user USING (true) WITH CHECK (true);
REVOKE UPDATE ON client_links FROM api_user;
GRANT SELECT, INSERT ON client_links TO app_user;
GRANT SELECT, INSERT, DELETE ON client_links TO api_user;

ALTER TABLE shops ADD COLUMN client_change_cutoff_min INT NOT NULL DEFAULT 120
  CHECK (client_change_cutoff_min BETWEEN 0 AND 2880);
GRANT UPDATE (client_change_cutoff_min) ON shops TO app_user;

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'promotion.activated', 'promotion.paused', 'promotion.off', 'promotion.updated', 'promotion.deleted',
  'promotions.enabled', 'promotions.disabled', 'no_show.report', 'charge.manual', 'charge.void', 'barber.day_off',
  'appointment.client_cancelled', 'appointment.client_moved'
));
