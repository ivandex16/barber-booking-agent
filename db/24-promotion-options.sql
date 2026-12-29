-- R2, parte 10. Los permisos de la 23 se concedieron sobre toda la tabla.
ALTER TABLE promotions
  ADD COLUMN stamps_reward_on TEXT NOT NULL DEFAULT 'next' CHECK (stamps_reward_on IN ('next', 'completing')),
  ADD COLUMN redeem_visit_earns_stamp BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN stamps_expiry_mode TEXT NOT NULL DEFAULT 'each' CHECK (stamps_expiry_mode IN ('each', 'card')),
  ADD COLUMN walk_in_with_client_cap TEXT NOT NULL DEFAULT 'allow' CHECK (walk_in_with_client_cap IN ('allow', 'deny')),
  ADD COLUMN discount_rounding INT NOT NULL DEFAULT 1 CHECK (discount_rounding IN (1, 100, 1000)),
  ADD CHECK (condition_kind = 'visits' OR
             (stamps_reward_on = 'next' AND NOT redeem_visit_earns_stamp AND stamps_expiry_mode = 'each')),
  ADD CHECK (stamps_expiry_mode <> 'card' OR stamps_expire_months IS NOT NULL),
  ADD CHECK (walk_in_with_client_cap <> 'deny' OR
             (condition_kind IN ('always', 'advance') AND max_uses_per_client IS NOT NULL)),
  ADD CHECK (discount_rounding = 1 OR reward_kind = 'percent');
