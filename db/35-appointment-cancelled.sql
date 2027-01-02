-- Cancelación desde el panel para el barbero de la cita.
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'promotion.activated', 'promotion.paused', 'promotion.off', 'promotion.updated', 'promotion.deleted',
  'promotions.enabled', 'promotions.disabled', 'no_show.report', 'charge.manual', 'charge.void', 'barber.day_off',
  'appointment.client_cancelled', 'appointment.client_moved', 'rating.low', 'appointment.booked', 'appointment.cancelled'
));
