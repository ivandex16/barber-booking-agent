-- R7.1. Solo los administradores guardan permisos. El dueño siempre tiene todos.
ALTER TABLE shop_members
  ADD COLUMN permissions TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN discount_cap_pct SMALLINT CHECK (discount_cap_pct BETWEEN 0 AND 100),
  ADD CONSTRAINT owner_permissions CHECK (role <> 'owner' OR (permissions = '{}' AND discount_cap_pct IS NULL));

UPDATE shop_members SET permissions = ARRAY[
  'appointments.create', 'appointments.charge', 'appointments.cancel', 'appointments.no_show',
  'clients.view_phone', 'clients.manage', 'discounts.manual', 'barbers.day_off'
], discount_cap_pct = 20 WHERE role = 'staff';

CREATE TABLE member_invitations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id          UUID NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  email            TEXT NOT NULL CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND char_length(email) <= 254),
  name             TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  role             TEXT NOT NULL CHECK (role = 'staff'),
  permissions      TEXT[] NOT NULL DEFAULT '{}',
  discount_cap_pct SMALLINT NOT NULL CHECK (discount_cap_pct BETWEEN 0 AND 100),
  token_hash       TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by       UUID NOT NULL REFERENCES owners (id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ NOT NULL,
  used_at          TIMESTAMPTZ,
  revoked_at       TIMESTAMPTZ,
  CHECK (expires_at > created_at)
);
CREATE INDEX member_invitations_shop_idx ON member_invitations (shop_id);

REVOKE DELETE ON member_invitations FROM app_user, api_user;
GRANT SELECT, INSERT, UPDATE ON member_invitations TO app_user, api_user;
ALTER TABLE member_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON member_invitations
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY api_all ON member_invitations TO api_user USING (true) WITH CHECK (true);
