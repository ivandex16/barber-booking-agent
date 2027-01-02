-- El CHECK sin nombre de db/11-shop-profile.sql recibe el nombre shops_theme_check.
-- La migración corre en una transacción. El CHECK anterior no admite vino.
ALTER TABLE shops DROP CONSTRAINT IF EXISTS shops_theme_check;
UPDATE shops SET theme = 'vino' WHERE theme = 'mafia';

ALTER TABLE shops
  ALTER COLUMN theme SET DEFAULT 'vino',
  ADD CONSTRAINT shops_theme_check CHECK (theme IN ('vino', 'bosque', 'violeta', 'rosa', 'acero', 'oro', 'menta', 'electrico', 'clasico')),
  ADD COLUMN photo_frame TEXT NOT NULL DEFAULT 'arco'
    CHECK (photo_frame IN ('arco', 'tarjeta', 'visor', 'capsula', 'diagonal', 'contorno', 'boleto'));

-- api_user ya tiene UPDATE sobre la tabla (db/18-api-user.sql).
GRANT UPDATE (photo_frame) ON shops TO app_user;
