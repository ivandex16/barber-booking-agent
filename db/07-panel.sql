-- Fase 3 del plan SaaS: agenda del panel.
--   - Nuevo estado 'no_show' ("no vino"): la cita pasó y el cliente no llegó. Sirve para la agenda y,
--     más adelante, para saber qué clientes suelen faltar. Igual que 'cancelled', no ocupa el horario
--     (el EXCLUDE anti-cruce solo cuenta las 'booked').
--   - Índice para leer la agenda de una barbería por rango de fechas.

ALTER TABLE appointments DROP CONSTRAINT appointments_status_check;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_status_check CHECK (status IN ('booked', 'cancelled', 'no_show'));

CREATE INDEX appointments_shop_start_idx ON appointments (shop_id, start_at);
