-- La 23 quitó DELETE. Las llaves foráneas de cobros y citas protegen las promociones usadas.
GRANT DELETE ON promotions TO app_user, api_user;

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'promotion.activated', 'promotion.paused', 'promotion.off', 'promotion.updated', 'promotion.deleted',
  'promotions.enabled', 'promotions.disabled', 'no_show.report', 'charge.manual', 'charge.void', 'barber.day_off'
));

-- Agilizan la consulta de promociones usadas en cobros u ofrecidas al reservar.
CREATE INDEX appointment_charges_shop_promotion_idx ON appointment_charges (shop_id, promotion_id) WHERE promotion_id IS NOT NULL;
CREATE INDEX appointments_shop_offered_promotion_idx ON appointments (shop_id, offered_promotion_id) WHERE offered_promotion_id IS NOT NULL;
