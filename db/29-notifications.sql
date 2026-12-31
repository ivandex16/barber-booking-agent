-- R8. Las referencias del aviso sobreviven a la eliminación de la cita, promoción o ficha.
CREATE TABLE notifications (
  shop_id UUID NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN (
    'promotion.activated', 'promotion.paused', 'promotion.off', 'promotion.updated',
    'promotions.enabled', 'promotions.disabled', 'no_show.report', 'charge.manual', 'charge.void', 'barber.day_off'
  )),
  actor_id UUID REFERENCES owners (id) ON DELETE SET NULL,
  text TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 300),
  appointment_id TEXT,
  promotion_id UUID,
  barber_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (shop_id, id)
);

CREATE TABLE notification_recipients (
  shop_id UUID NOT NULL,
  notification_id UUID NOT NULL,
  owner_id UUID NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ,
  PRIMARY KEY (shop_id, notification_id, owner_id),
  FOREIGN KEY (shop_id, notification_id) REFERENCES notifications (shop_id, id) ON DELETE CASCADE
);
CREATE INDEX notification_recipients_owner ON notification_recipients (shop_id, owner_id, read_at);

-- La migración 18 da permisos amplios por defecto, incluso sobre tablas nuevas.
REVOKE UPDATE, DELETE ON notifications, notification_recipients FROM app_user, api_user;
GRANT SELECT, INSERT ON notifications, notification_recipients TO app_user, api_user;
GRANT UPDATE (read_at) ON notification_recipients TO app_user, api_user;

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON notifications
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON notifications TO api_user USING (true) WITH CHECK (true);

ALTER TABLE notification_recipients ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON notification_recipients
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON notification_recipients TO api_user USING (true) WITH CHECK (true);
