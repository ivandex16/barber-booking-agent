-- R7.3. La ficha se identifica siempre dentro de su barbería.
ALTER TABLE shop_members
  DROP CONSTRAINT shop_members_role_check,
  ADD CHECK (role IN ('owner', 'staff', 'barber')),
  ADD COLUMN barber_id TEXT,
  ADD FOREIGN KEY (shop_id, barber_id) REFERENCES barbers (shop_id, id),
  ADD CHECK (CASE WHEN role = 'barber'
    THEN barber_id IS NOT NULL AND permissions = '{}' AND discount_cap_pct IS NULL
    ELSE barber_id IS NULL END);
CREATE UNIQUE INDEX shop_members_barber ON shop_members (shop_id, barber_id) WHERE barber_id IS NOT NULL;

ALTER TABLE member_invitations
  DROP CONSTRAINT member_invitations_role_check,
  ADD CHECK (role IN ('staff', 'barber')),
  ADD COLUMN barber_id TEXT,
  ADD FOREIGN KEY (shop_id, barber_id) REFERENCES barbers (shop_id, id),
  ALTER COLUMN discount_cap_pct DROP NOT NULL,
  ADD CHECK (CASE WHEN role = 'barber'
    THEN barber_id IS NOT NULL AND permissions = '{}' AND discount_cap_pct IS NULL
    ELSE barber_id IS NULL AND discount_cap_pct IS NOT NULL END);

CREATE TABLE no_show_reports (
  shop_id UUID NOT NULL,
  appointment_id TEXT NOT NULL,
  reported_by UUID NOT NULL REFERENCES owners (id),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  resolved_by UUID REFERENCES owners (id),
  resolved_at TIMESTAMPTZ,
  resolution TEXT CHECK (resolution IN ('confirmed', 'dismissed')),
  PRIMARY KEY (shop_id, appointment_id, reported_at),
  FOREIGN KEY (shop_id, appointment_id) REFERENCES appointments (shop_id, id) ON DELETE CASCADE,
  CHECK ((resolved_at IS NULL) = (resolution IS NULL)),
  CHECK (resolved_at IS NOT NULL OR resolved_by IS NULL)
);
CREATE UNIQUE INDEX no_show_open ON no_show_reports (shop_id, appointment_id) WHERE resolved_at IS NULL;
REVOKE DELETE ON no_show_reports FROM app_user, api_user;
GRANT SELECT, INSERT, UPDATE ON no_show_reports TO app_user, api_user;
ALTER TABLE no_show_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON no_show_reports
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON no_show_reports TO api_user USING (true) WITH CHECK (true);
