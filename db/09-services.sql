-- Fase 5a del plan SaaS: servicios desde el panel.
--   - services.active: un servicio desactivado ya no se ofrece, pero las citas que lo usaron se conservan.
--   - barber_services: qué barberos hacen cada servicio (antes todos hacían todo).
--   - appointments.price_cop: el precio se guarda en la cita al reservar. Si el dueño sube el precio
--     mañana, las citas de ayer siguen mostrando lo que de verdad se cobró.

ALTER TABLE services ADD COLUMN active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE services
  ADD CONSTRAINT services_name_len CHECK (char_length(name) BETWEEN 2 AND 60),
  ADD CONSTRAINT services_description_len CHECK (description IS NULL OR char_length(description) <= 200),
  -- Duración en múltiplos de 5 minutos y hasta 8 horas.
  ADD CONSTRAINT services_duration_step CHECK (duration_min % 5 = 0 AND duration_min <= 480);

-- Precio de cada cita: se copia del servicio al reservar (trigger) y desde ahí no cambia.
ALTER TABLE appointments ADD COLUMN price_cop INTEGER CHECK (price_cop >= 0);
UPDATE appointments a SET price_cop = s.price_cop FROM services s WHERE s.shop_id = a.shop_id AND s.id = a.service_id;
ALTER TABLE appointments ALTER COLUMN price_cop SET NOT NULL;

CREATE FUNCTION set_appointment_price() RETURNS trigger AS $$
BEGIN
  IF NEW.price_cop IS NULL THEN
    SELECT price_cop INTO NEW.price_cop FROM services WHERE shop_id = NEW.shop_id AND id = NEW.service_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER appointments_set_price BEFORE INSERT ON appointments
  FOR EACH ROW EXECUTE FUNCTION set_appointment_price();

CREATE TABLE barber_services (
  shop_id    UUID NOT NULL,
  barber_id  TEXT NOT NULL,
  service_id TEXT NOT NULL,
  PRIMARY KEY (shop_id, barber_id, service_id),
  FOREIGN KEY (shop_id, barber_id) REFERENCES barbers (shop_id, id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id, service_id) REFERENCES services (shop_id, id) ON DELETE CASCADE
);
CREATE INDEX barber_services_service_idx ON barber_services (shop_id, service_id);

-- Lo que había: todos los barberos hacían todos los servicios. La demo queda igual.
INSERT INTO barber_services (shop_id, barber_id, service_id)
SELECT b.shop_id, b.id, s.id FROM barbers b JOIN services s ON s.shop_id = b.shop_id;

-- Igual que el resto de datos de una barbería: RLS (db/05-rls.sql).
GRANT SELECT, INSERT, UPDATE, DELETE ON barber_services TO app_user;
ALTER TABLE barber_services ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON barber_services
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
