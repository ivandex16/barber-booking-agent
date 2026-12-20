-- Fase 5a (cont.): combos. Un servicio puede incluir otros ("Corte + barba" incluye "Corte" y "Barba").
-- Solo sirve para avisar en el panel: si a un barbero le quitas "Barba", te pregunta si también le quitas
-- los combos que la incluyen. No cambia ninguna regla de reserva.

CREATE TABLE service_components (
  shop_id      UUID NOT NULL,
  service_id   TEXT NOT NULL, -- el combo
  component_id TEXT NOT NULL, -- lo que incluye
  PRIMARY KEY (shop_id, service_id, component_id),
  CHECK (service_id <> component_id),
  FOREIGN KEY (shop_id, service_id) REFERENCES services (shop_id, id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id, component_id) REFERENCES services (shop_id, id) ON DELETE CASCADE
);

-- La demo: "Corte + barba" incluye "Corte" y "Barba" (en las barberías que tengan esos tres).
INSERT INTO service_components (shop_id, service_id, component_id)
SELECT c.shop_id, 'corte-barba', part.id
FROM services c
JOIN services part ON part.shop_id = c.shop_id AND part.id IN ('corte', 'barba')
WHERE c.id = 'corte-barba';

GRANT SELECT, INSERT, UPDATE, DELETE ON service_components TO app_user;
ALTER TABLE service_components ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON service_components
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
